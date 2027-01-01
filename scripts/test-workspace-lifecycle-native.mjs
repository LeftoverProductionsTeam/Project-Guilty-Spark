import {privateCaptureEnv} from "./workshop-drive.mjs";
import {campaignProfileArgs,checkCampaignProfile,readExportPayload} from './native-qa-export.mjs';
import { seedQaPlayer, adapterFlags, confirmQaAdapter, windowsResources, intensivePressure, capturePlan, assertQaOutputPath, beginQaStorage, waitForQaExit, stopQaProcess } from './native-qa-storage.mjs';
// Opt-in real desktop acceptance. Separate WebViews, native ownership and disk
// journals; never substitutes IPC responses or touches the user's projects.
import fs from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {inflateSync} from 'node:zlib';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {chromium,expect as assertion} from '@playwright/test';
import {chooseTool,openDrawer,openStudioMenu,revealPagedControl,createMultiplayerMap} from '../tests/ui/helpers/navigation.ts';
const [source,destination,nativeMap,invaderDirectory]=process.argv.slice(2);
async function checkOfflineInvader(page,restart,invoke,root) {
  const expect=assertion.configure({timeout:12000});
  const source=path.resolve('tools/invader');
  const sha=async p=>crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
  const id='e53229f0d65c0ec0df5ce70f77ab690776fc9e2eb720ba0c221dd4470f8deef4';
  const file='invader-info.exe';
  expect(await sha(path.join(source,file))).toBe(id);
  const preferences=async()=>{
    await chooseTool(page,'Settings & tools');
    await page.getByRole('tab',{name:'Games & tools',exact:true}).click();
    await page.getByRole('tab',{name:'Preferences',exact:true}).click();
    const folder=page.getByRole('textbox',{name:'Invader utilities',exact:true});
    await revealPagedControl(folder);
    return folder;
  };
  const saved=async()=>(await invoke(page,'bootstrap')).settings.invaderDirectory;
  const apply=async folder=>{
    await page.getByRole('button',{name:'Apply preferences',exact:true}).click();
    await expect.poll(saved).toBe(folder);
  };
  const consoleCheck=async folder=>{
    console.log('Checking selected installation',path.basename(folder));
    await chooseTool(page,'Online');
    await page.getByRole('button',{name:'Runtime adapters',exact:true}).click();
    const runtime=page.getByRole('combobox',{name:'Runtime adapter',exact:true});
    await runtime.selectOption('haloCustomEdition');
    await page.getByText('Advanced · installed tool identity & separate launchers',{exact:true}).click();
    const card=page.locator('.gs-tool-shelf:visible .gs-tool-card').filter({hasText:'Invader · read-only info'});
    await expect(card).toHaveCount(1);
    const inventory=await invoke(page,'toolchain_inventory',{runtimeId:'haloCustomEdition'});
    const info=inventory.find(x=>x.id==='invaderInfo');
    expect(info?.available).toBe(true);
    const binary=path.join(folder,file);
    expect(await fs.realpath(info.executable)).toBe(await fs.realpath(binary));
    expect(await sha(binary)).toBe(id);
    await card.getByRole('button',{name:'Run safe info (-i)',exact:true}).click();
    const output=page.locator('[aria-label="Integrated tool inspection result"]');
    await expect(output).toContainText('Exit code: 0');
    await expect(output.locator('code')).toHaveText(id);
    await expect(output.locator('pre')).toContainText('Invader 0.55.0.r4134.33518109');
    console.log('Invader Info verified in Spark',path.basename(folder),id);
  };
  const folder=await preferences();
  await folder.fill(source);
  await page.getByRole('combobox',{name:'Official Editing Kit family',exact:true}).selectOption('legacyHek');
  const before=await saved();
  console.log('Checking Invader copy in Preferences');
  await page.getByRole('button',{name:'Make offline copy',exact:true}).click();
  await expect(folder).toHaveValue(/[\\/]tool-cache[\\/]invader[\\/][a-f0-9]{24}$/);
  const cache=await folder.inputValue();
  expect(await saved()).toBe(before);
  const parent=path.join(root,'library','tool-cache','invader');
  expect(await fs.realpath(path.dirname(cache))).toBe(await fs.realpath(parent));
  const manifest=JSON.parse(await fs.readFile(path.join(cache,'cache-manifest.json'),'utf8'));
  expect(manifest.immutableCacheId.slice(0,24)).toBe(path.basename(cache));
  const names=['invader-info.exe','invader-build.exe','invader-extract.exe','GPLv3.txt','LICENSE.md'];
  for(const entry of await fs.readdir(path.join(source,'licenses'),{recursive:true,withFileTypes:true})){
    if(entry.isFile())names.push(path.relative(source,path.join(entry.parentPath,entry.name)));
  }
  expect(manifest.files.map(f=>f.filename).sort()).toEqual(names.sort());
  const identity=crypto.createHash('sha256');
  for(const item of manifest.files){
    expect(await sha(path.join(source,item.filename))).toBe(item.sha256);
    const copy=path.join(cache,item.filename);
    expect(await sha(copy)).toBe(item.sha256);
    expect((await fs.stat(copy)).size).toBe(item.bytes);
    const size=Buffer.alloc(8);
    size.writeBigUInt64LE(BigInt(item.bytes));
    identity.update(item.filename).update(item.sha256).update(size);
  }
  expect(identity.digest('hex')).toBe(manifest.immutableCacheId);
  await apply(cache);
  page=await restart();
  expect(await saved()).toBe(cache);
  await consoleCheck(cache);
  const restore=await preferences();
  await expect(restore).toHaveValue(cache);
  await restore.fill(source);
  await apply(source);
  page=await restart();
  expect(await saved()).toBe(source);
  await consoleCheck(source);
  expect(await fs.readdir(parent)).toEqual([path.basename(cache)]);
  return {sha:id,files:names.length,cacheId:manifest.immutableCacheId,restarted:true,restored:true};
}

function campaignCase(name){
  if(name==='mcc-h2-pickup-play')return {folder:'lockout-host',mode:'halo2_mcc',game:'halo2',file:'lockout'};
  if(name==='mcc-h2-play')return {folder:'halo2',mode:'halo2_mcc',game:'halo2',file:'03a_oldmombasa'};
  if(name==='mcc-h3-play')return {folder:'halo3',mode:'halo3_mcc',game:'halo3',file:'010_jungle'};
  if(name==='mcc-odst-play')return {folder:'odst',mode:'halo3odst',game:'halo3odst',file:'sc100'};
}
const worldTracing=process.env.SPARK_QA_WORLD_TRACING;
if(worldTracing!==undefined&&(!['ray','path'].includes(worldTracing)||source==='--installed'||
    process.env.SPARK_LIFECYCLE_RUNTIME_CATALOG!=='1'||process.env.SPARK_CHECK_DIRECT_PLAY!=='1'))
  throw Error('SPARK_QA_WORLD_TRACING requires ray or path with the runtime catalog and Direct Play desktop checks');
if(['--first-contact','--firing-groups','--campaign-scenes','--scene-actor','--scene-mix','--scene-pair','--first-contact-pair'].includes(source)){
  if(destination||process.argv.length!==3)throw Error('Run '+source+' by itself');
  const {verifyFirstContact}=await import('./first-contact.mjs');
  await verifyFirstContact(stageCopiedCampaign,source);
  process.exit(0);
}
if(source==='--route-play'){
  if(destination||Object.keys(process.env).some(key=>key.startsWith('SPARK_SQUAD_')&&process.env[key]))throw Error('Use route play by itself');
  const {verifyPatrolPlay}=await import('./cargo.mjs');
  await verifyPatrolPlay(async(context,run)=>{
    const proof=JSON.parse(await fs.readFile(path.join(context.directory,'patrol.json'),'utf8'));
    await verifyCopiedCampaign(context,run,{output:path.join(context.directory,'owned_original.map'),sha256:proof.sha256,
      commandPoints:proof.points,patrolGeometry:proof.geometry},path.resolve('D:/Project Forerunner/Latest'),context.env.SPARK_CE_PICKUP_MAP);
  });
  process.exit(0);
}
// Run installed acceptance without rebuilding or retaining a second application.
const splitGuardian=process.env.SPARK_QA_GUARDIAN_SPLIT==='1';
const guardianPayload=splitGuardian?'f27cc106871c55dca2202be7fb2b4aa93c26987bec68e432737279cfe5b8e866':'dc29b6cfc975b86f9c8c015684ffdb0f9de50688fe0f5cb02e117973068b07cc';
const guardianDetail='e029a274f3b91006de578fec1d6e012a201cf7a187569f483f3cf9b87535b929';
const privateCandidate=source==='--candidate';
const patrol=destination==='ce-ground-patrol';
if(privateCandidate&&!patrol&&destination!=='ce-surface-view'&&destination!=='ce-surface-groups'&&destination!=='mcc-spawn-copy'&&
    !(destination==='ce-scenery'&&process.env.SPARK_QA_ZANZIBAR_SIGN==='1'))
  throw Error('Private candidate acceptance requires the MCC spawn copy, CE ground patrol, CE surface view, CE split surface or Zanzibar sign fixture.');
if (source==='--installed'||privateCandidate) {
  const weather=destination==='ce-weather';
  const formats=destination==='ce-formats';
  const workshopOnly=destination==='ce-workshop';
  const lod=workshopOnly||destination==='ce-lod';
  const delivery=destination==='ce-delivery';
  const reduced=delivery||formats||lod||destination==='ce-reduced';
  const pair=reduced||destination==='ce-pair';
  const custom=pair||destination==='ce-custom';
  const tagRoundtrip=destination==='ce-tag-roundtrip';
  const weaponRoundtrip=destination==='ce-weapon-roundtrip';
  const pickup=tagRoundtrip||weaponRoundtrip||destination==='ce-pickup';
  const h2Revision=destination==='mcc-h2-pickup-play'||destination==='mcc-h2-pickups'||destination==='mcc-h2-revision'||destination==='mcc-h2-play';
  const h2=h2Revision||destination==='mcc-h2-crate'||destination==='mcc-h2-loadout';
  const campaign=campaignCase(destination);
  const sequential=destination==='mcc-campaign-revisions';
  const placements=h2||sequential||campaign!==undefined||destination==='mcc-paired-edits'||destination==='mcc-crates'||destination==='mcc-placements';
  const cameraRange=destination==='camera-range';
  const performanceTake=destination==='actor-performance'||cameraRange;
  const toolCopy=destination==='invader-copy';
  const mapDrop=destination==='ce-drop';
  const ceView=destination==='ce-view';
  const ceInterface=destination==='ce-interface';
  const ceServer=destination==='ce-server';
  const bindPose=destination==='demo-bind-pose',demo=destination==='demo-scenery'||bindPose;
  const axes=destination==='forge-axis';
  const layout=destination==='forge-layout';
  const glass=destination==='window-glass';
  const playConverted=destination==='ce-mcc-play';
  const convert=playConverted||destination==='ce-mcc-weapon';
  const rename=convert||destination==='mcc-tag-rename';
  const findings=destination==='mcc-tool-findings';
  const mccSpawns=findings||rename||destination==='mcc-spawn-copy';
  const moves=destination==='ce-placements';
  const copyPair=destination==='ce-copy-pair';
  const sourcePickup=destination==='ce-source-pickup';
  const vehicles=destination==='ce-vehicles';
  const surfaceView=destination==='ce-surface-view';
  const splitPad=destination==='ce-surface-groups';
  const surface=surfaceView||splitPad||destination==='ce-surface';
  const contact=surface||reduced||destination==='ce-contact';
  const transfer=destination==='ce-transfer';
  const lodView=destination==='ce-lod-view';
  const scenery=transfer||lodView||contact||destination==='ce-scenery';
  const sourceRoundtrip=destination==='ce-arena-sources';
  const brushRoundtrip=destination==='ce-arena-brushes';
  const preflightOnly=destination==='ce-workshop-preflight';
  const branch=destination==='ce-workshop-branch';
  const terrain=destination==='ce-terrain';
  const cave=destination==='ce-cave';
  const drive=cave||terrain||branch||preflightOnly||destination==='ce-workshop-drive';
  const groupedVehicles=process.env.SPARK_QA_VEHICLE_GROUP==='1';
  if(process.env.SPARK_QA_GROUP_RETRY==='1'&&!groupedVehicles)throw Error('Grouped retry requires SPARK_QA_VEHICLE_GROUP=1.');
  if(groupedVehicles&&destination!=='ce-workshop-drive')throw Error('Use ce-workshop-drive for grouped vehicle replacement.');
  const arenaPowerups=destination==='ce-arena-powerups';
  const flagPair=destination==='ce-ctf-pair';
  const ctf=flagPair||destination==='ce-arena-ctf';
  const groups=destination==='ce-objective-groups';
  const arena=groups||ctf||arenaPowerups||drive||brushRoundtrip||sourceRoundtrip||destination==='ce-arena';
  const materials=destination==='ce-materials';
  const driveJoin=destination==='ce-joined-drive';
  const walkJoin=driveJoin||destination==='ce-joined-walk';
  const playJoin=walkJoin||destination==='ce-joined-play';
  const compileJoin=playJoin||destination==='ce-joined-build';
  const paintJoin=compileJoin||destination==='ce-joined-paint';
  const joinedMaterials=paintJoin||destination==='ce-joined-materials';
  const local=copyPair||materials||arena||scenery||vehicles||sourcePickup||moves||pickup||custom||destination==='ce-local';
  const squadCopy=destination==='ce-squad-copy';
  const roundPlay=['firefight-room-play','firefight-supplies','survival-supplies','survival-sets','survival-timeout','survival-door','survival-revision','survival-room','survival-materials','survival-shader','survival-shader-coop','survival-wave-edit','survival-wave-join','survival-working-start'].includes(destination);
  const room=destination==='firefight-room';
  const zones=room||destination==='firefight-zones';
  const traced=destination==='ce-path'||destination==='ce-ray';
  const ce=patrol||weather||local||traced;
  if(!roundPlay&&!zones&&!squadCopy&&!ce&&!joinedMaterials&&!placements&&!mccSpawns&&!performanceTake&&!toolCopy&&!mapDrop&&!ceView&&!ceInterface&&!ceServer&&!demo&&!axes&&!glass&&!layout&&destination!=='pickup-layout') throw Error('Choose firefight-supplies, survival-supplies, survival-sets, survival-timeout, survival-door, survival-revision, survival-room, survival-materials, survival-shader, survival-shader-coop, survival-wave-edit, survival-wave-join, survival-working-start, firefight-room-play, firefight-room, firefight-zones, ce-squad-copy, ce-copy-pair, ce-local, ce-materials, ce-joined-materials, ce-joined-paint, ce-joined-build, ce-joined-play, ce-joined-walk, ce-joined-drive, ce-arena, ce-arena-ctf, ce-ctf-pair, ce-objective-groups, ce-arena-powerups, ce-arena-sources, ce-arena-brushes, ce-workshop-preflight, ce-workshop-drive, ce-workshop-branch, ce-terrain, ce-cave, ce-contact, ce-surface, ce-surface-view, ce-surface-groups, ce-reduced, ce-delivery, ce-formats, ce-lod, ce-lod-view, ce-transfer, ce-workshop, ce-placements, ce-scenery, ce-vehicles, ce-source-pickup, ce-pickup, ce-tag-roundtrip, ce-weapon-roundtrip, ce-custom, ce-pair, ce-weather, ce-path, ce-ray, ce-mcc-weapon, ce-mcc-play, mcc-tag-rename, mcc-tool-findings, mcc-spawn-copy, mcc-h2-play, mcc-h3-play, mcc-odst-play, mcc-campaign-revisions, mcc-paired-edits, mcc-placements, mcc-crates, mcc-h2-revision, mcc-h2-pickups, mcc-h2-pickup-play, mcc-h2-crate, mcc-h2-loadout, camera-range, actor-performance, invader-copy, ce-drop, ce-view, ce-interface, ce-server, demo-scenery, demo-bind-pose, forge-axis, forge-layout, window-glass or pickup-layout');
  const {withDevelopmentWorkspace,runDevelopmentCommand}=await import('./native-qa-storage.mjs');
  await withDevelopmentWorkspace('desktop-playtest',async context=>{
    const buildRoot=privateCandidate
      ?await (await import('./desktop.mjs')).verifiedPrivateDesktop(context)
      :path.resolve('Latest');
    const app=path.join(buildRoot,'GuiltySpark.exe');
    const metadata=JSON.parse(await fs.readFile(path.join(buildRoot,'BUILD.json'),'utf8'));
    const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const sha=await digest(app);
    if(!metadata.sourceCommit||metadata.files.find(item=>item.file==='GuiltySpark.exe')?.sha256!==sha)
      throw Error('Installed Spark does not match its build receipt');
    const directory=path.join(context.directory,'acceptance');
    if(campaign){
      await fs.mkdir(path.join(context.directory,campaign.folder));
      await fs.mkdir(path.join(context.directory,campaign.folder,'maps_'+campaign.mode));
    }
    const map=ceInterface?path.resolve('Runtimes/Halo Custom Edition/maps/ui.map'):demo?path.resolve('Runtimes/Zombie Apocalypse Halo Demo PC/maps/bloodgulch.map'):(mccSpawns&&!convert)||zones?path.resolve(process.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection',zones?'halo1/maps/a10.map':'halo1/maps/bloodgulch.map')
      :path.resolve('Runtimes/Halo Custom Edition/maps',joinedMaterials?'timberland.map':weather?'beavercreek.map':'bloodgulch.map');
    const original=mapDrop||ceView||ceInterface||ceServer||demo||performanceTake||axes||ce||joinedMaterials||mccSpawns||zones?await digest(map):null;
    const sidewinder=path.join(path.dirname(map),'sidewinder.map');
    const pickupSha=pickup||transfer||joinedMaterials?await digest(sidewinder):null;
    const installed=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER||'D:/Project Forerunner/Latest');
    if(roundPlay){
      console.log(JSON.stringify({suite:destination,revision:metadata.sourceCommit,sha}));
      return verifyNativeRound(context,runDevelopmentCommand,app,sha,installed,digest,destination);
    }
    const privateVariant=custom&&!pair&&process.env.SPARK_QA_LEGACY_PRIVATE50==='1';
    const runtime=privateVariant||h2Revision?path.join(context.directory,'custom-runtime'):installed;
    if(h2Revision){
      await fs.mkdir(runtime);await fs.mkdir(path.join(runtime,'maps'));
      await stageInstalledRuntime(installed,runtime,digest);
    }
    if(privateVariant){
      const candidate='D:/Project Forerunner/build/windows64/halo.exe';
      const pin='d7781c2cf61cd1fe09c2bcac97c7019c907ea2eada474082fa471a38ae538198'; // private 156fb65145
      const prior='ed787bebfd0a20da3cb480720982e4d89b8c73a353d691546e344eded0ae7b18';
      const observed=await digest(candidate);
      if(observed!==pin&&observed!==prior)throw Error('Private Forerunner candidate changed. Expected '+pin+', found '+observed);
      await fs.mkdir(runtime);
      await fs.mkdir(path.join(runtime,'maps'));
      // Spark supplies the CE resource banks from the separately registered installation.
      for(const file of ['forerunner.exe','SDL3.dll','openxr_loader.dll','maps/ui.map']){
        const input=file==='forerunner.exe'?candidate:path.join(installed,file);
        const output=path.join(runtime,file);
        const expected=file==='forerunner.exe'?observed:await digest(input);
        await fs.copyFile(input,output,fs.constants.COPYFILE_EXCL);
        if(await digest(output)!==expected)throw Error('Private runtime staging mismatch for '+file);
      }
    }
    const runtimeSha=ceView||ce||playJoin||h2Revision||playConverted?await digest(path.join(runtime,'forerunner.exe')):undefined;
    if(custom&&!reduced&&!privateVariant&&runtimeSha!=='6f67f9624ad766ddab1fd04a1679a3144609ab630efe25cc971cc0ca8fc75e4d')
      throw Error('Review the Forerunner CE vehicle rule contract before changing the e7b4d4a913 fixture.');
    console.log(JSON.stringify({suite:destination,revision:metadata.sourceCommit,sha,original,runtime:runtimeSha}));
    const env={...context.env,SPARK_QA_GENERATED_PLAYER:'',SPARK_LIFECYCLE_LAUNCH_ONLY:'1',...(patrol||weather||local?{
      SPARK_LIFECYCLE_LIGHTMAP_TAGS:'extract',SPARK_LIFECYCLE_RECOVER_CE:'1',SPARK_LIFECYCLE_FORERUNNER:patrol?'':runtime,
      ...(local?{SPARK_LIFECYCLE_CE_LOCAL:'1',SPARK_CE_COPY_PAIR:copyPair?'1':'0',SPARK_CE_MATERIALS:materials?'1':'0',SPARK_LIFECYCLE_CE_MOVES:moves?'1':'0',SPARK_CE_SOURCE_PICKUP:sourcePickup?'1':'0',SPARK_LIFECYCLE_CE_VEHICLES:vehicles?'1':'0',SPARK_CE_TAG_ROUNDTRIP:tagRoundtrip?'1':weaponRoundtrip?'weapon':'0',SPARK_CE_PICKUP_SHA:pickup?pickupSha:'',SPARK_CE_TRANSFER_SHA:transfer?pickupSha:'',SPARK_LIFECYCLE_CE_CUSTOM:custom?'1':'0',SPARK_LIFECYCLE_CE_PAIR:pair?'1':'0',SPARK_QA_EXPECTED_RUNTIME:runtimeSha}:
        patrol?{SPARK_LIFECYCLE_PATROL:'1'}:{SPARK_LIFECYCLE_WEATHER:'1',SPARK_LIFECYCLE_RENDERERS:'d3d11'})
    }:joinedMaterials?{SPARK_LIFECYCLE_JOINED_MATERIALS:'1',SPARK_LIFECYCLE_JOINED_PAINT:paintJoin?'1':'0',SPARK_QA_MEGAWORLD_BASE:map,SPARK_QA_MEGAWORLD_DONOR:sidewinder,
      SPARK_QA_MEGAWORLD_COMPILE:'0',SPARK_QA_MEGAWORLD_TARGET:'',SPARK_QA_MEGAWORLD_TERRAIN:'0',
      SPARK_QA_MEGAWORLD_ROUTES:'0',SPARK_QA_MEGAWORLD_THREE_ROUTES:'0',SPARK_QA_ATLAS_LAYOUT:'0'
    }:traced?{}:zones?{SPARK_LIFECYCLE_FIREFIGHT_WAVES:'1',SPARK_CHECK_ZONE_RELOAD:room?'room':'1'}:mccSpawns?{SPARK_MCC_SPAWN_COPY:map,SPARK_CHECK_MCC_RECIPIENT:privateCandidate?'1':'0',SPARK_QA_TOOL_FINDINGS:findings?'1':'0'}:placements?{SPARK_LIFECYCLE_PLACEMENT_CASE:destination,
        SPARK_QA_CLICK_PLACEMENT:destination==='mcc-paired-edits'&&process.env.SPARK_QA_CLICK_PLACEMENT==='1'?'1':'0',
        ...(campaign?{SPARK_QA_CAMPAIGN_SET:path.join(context.directory,campaign.folder,'maps_'+campaign.mode)}:{}),
        ...(h2Revision?{SPARK_QA_H2_REVIEW:runtime,SPARK_QA_EXPECTED_RUNTIME:runtimeSha}:{}),SPARK_LIFECYCLE_MCC_PLACEMENTS:process.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection'}:performanceTake?{SPARK_LIFECYCLE_ACTOR_PERFORMANCE:cameraRange?'range':'1'}:toolCopy?{SPARK_CHECK_INVADER_COPY:'1'}:ceServer?{SPARK_CHECK_CE_SERVER:'1'}:ceInterface?{SPARK_CHECK_CE_INTERFACE:'1'}:ceView?{SPARK_CHECK_CE_VIEW:'1',SPARK_LIFECYCLE_FORERUNNER:runtime}:mapDrop?{SPARK_CHECK_CE_DROP:'1'}:demo?{SPARK_CHECK_DEMO_SCENERY:'1',SPARK_QA_BIND_POSE:bindPose?'1':''}:axes?{SPARK_CHECK_FORGE_AXIS:'1'}:glass?{SPARK_CHECK_WINDOW_GLASS:'1'}:layout?{SPARK_CHECK_FORGE_LAYOUT:'1'}:{SPARK_CHECK_PICKUP_SHELF:'1',SPARK_CHECK_MONITOR_ROWS:'1'})};
    const donor=path.join(runtime,'maps_ce/be_native.map');
    const donorSha=traced||squadCopy?await digest(donor):null;
    const traceAdmission=async()=>{
      // 993b847c Direct Play 1280x720: whole desktop peak plus largest interval,
      // and combined editor/game job commit above the existing emergency floor.
      const sample=await windowsResources([context.directory],context.commandGuard);
      const ray=destination==='ce-ray';
      intensivePressure(sample,true,0,true,ray?1160+447:1121+406);
      if(Math.min(sample.ram,sample.commit)<5120+(ray?8876:7160))
        throw Error('Not enough headroom for the editor plus traced gameplay '+JSON.stringify(sample));
    };
    if(scenery||arena){
      const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
      await fs.access(path.join(kit,'tool.exe'));
      if(groupedVehicles){
        env.SPARK_QA_VEHICLE_GROUP='1';
        if(process.env.SPARK_QA_GROUP_RETRY==='1')env.SPARK_QA_GROUP_RETRY='1';
      }
      if(drive)env.SPARK_CE_WORKSHOP_DRIVE=cave?'cave':terrain?'terrain':preflightOnly?'preflight':branch?'branch':'1';
      if(groups)env.SPARK_CE_ARENA_GROUPS='1';
      if(ctf)env.SPARK_CE_ARENA_CTF=flagPair?'pair':'1';
      if(arenaPowerups)env.SPARK_CE_ARENA_POWERUPS='1';
      if(brushRoundtrip)env.SPARK_CE_ARENA_BRUSHES='1';
      if(sourceRoundtrip)env.SPARK_CE_ARENA_SOURCES='1';
      if(arena)env.SPARK_LIFECYCLE_CE_ARENA=kit;
      else env.SPARK_LIFECYCLE_CE_SCENERY=kit;
      env.SPARK_LIFECYCLE_SIGN=destination==='ce-scenery'&&process.env.SPARK_QA_ZANZIBAR_SIGN==='1'
        ?path.join(process.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection','halo2','h2_maps_win64_dx11','zanzibar.map'):'';
      if(env.SPARK_LIFECYCLE_SIGN&&process.env.SPARK_QA_GUARDIAN_TRANSFER==='1')
        env.SPARK_LIFECYCLE_GUARDIAN=path.join(process.env.SPARK_MCC_PLACEMENT_ROOT||'D:/Games/SteamLibrary/steamapps/common/Halo The Master Chief Collection','halo3/maps/guardian.map');
      env.SPARK_LIFECYCLE_CE_CONTACT=contact?'1':'0';
      env.SPARK_LIFECYCLE_CE_SURFACE=surface?'1':'0';
      env.SPARK_LIFECYCLE_CE_SURFACE_VIEW=surfaceView||splitPad?'1':'0';
      env.SPARK_LIFECYCLE_CE_SURFACE_GROUPS=splitPad?'1':'0';
      env.SPARK_LIFECYCLE_CE_REDUCED=reduced?'1':'0';
      if(delivery)env.SPARK_QA_PAD_DELIVERY='1';
      env.SPARK_LIFECYCLE_CE_WORKSHOP_ONLY=workshopOnly?'1':'0';
      env.SPARK_LIFECYCLE_CE_LOD=lod?'1':'0';
      env.SPARK_LIFECYCLE_CE_LOD_VIEW=lodView?'1':'0';
      env.SPARK_LIFECYCLE_CE_FORMATS=formats?'1':'0';
    }
    if(traced||squadCopy){
      if(donorSha!=='bce7a0a352338c9e34b94cfae0cf84bcd950b4d5052dff33887369f8a41f4d90')
        throw Error('Check the CE campaign donor identity before reusing the fixture.');
      const tags=path.join(context.directory,'tags');
      const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
      await fs.access(path.join(kit,'tool.exe'));
      if(traced){
        await traceAdmission();
        env.SPARK_QA_GENERATED_PLAYER=await campaignTestPlayer(context,runDevelopmentCommand,runtime,runtimeSha);
      }
      await fs.mkdir(tags);
      await runDevelopmentCommand(path.resolve('tools/invader/invader-extract.exe'),
        ['-n','-m',path.dirname(donor),'-t',tags,donor],context);
      if(squadCopy){
        const play=process.env.SPARK_SQUAD_PLAY==='1';
        const reversePatrol=process.env.SPARK_SQUAD_PASSAGE==='reverse';
        const passage=reversePatrol||process.env.SPARK_SQUAD_PASSAGE==='1';
        const crossing=passage||process.env.SPARK_SQUAD_CROSSING==='1';
        const allied=process.env.SPARK_SQUAD_PATROL==='allied';
        const marines=allied||process.env.SPARK_SQUAD_PATROL==='marines';
        if(marines&&!passage)throw Error('Use the Marine patrol with a fitted passage.');
        const combat=process.env.SPARK_SQUAD_COMBAT==='1';
        const retry=process.env.SPARK_SQUAD_RETRY==='1';
        if(retry&&(!play||combat||crossing||process.env.SPARK_SQUAD_REVISION==='1'))throw Error('Choose only squad Play and Retry for the timed objective.');
        const swap=process.env.SPARK_SQUAD_LOCAL_WEAPON==='1';
        const walk=process.env.SPARK_SQUAD_WALK;
        const wingWalk=process.env.SPARK_SQUAD_WING==='1';
        const gradeGuest=process.env.SPARK_SQUAD_GRADE==='guest';
        const gradeWalk=gradeGuest||process.env.SPARK_SQUAD_GRADE==='1';
        if(gradeWalk&&wingWalk)throw Error('Choose either the grade or the flat wing.');
        if((wingWalk||gradeWalk)&&(play||walk||crossing||combat||process.env.SPARK_SQUAD_REWARD==='1'||process.env.SPARK_SQUAD_COOP==='1'))throw Error('Run wing traversal alone.');
        if(walk&&!['1','joined','guest','row','regroup','expiry'].includes(walk))throw Error('Choose 1, joined, guest, regroup, expiry or row for the entrance check.');
        if(walk&&(play||combat||crossing||retry||swap||process.env.SPARK_SQUAD_COOP==='1'||process.env.SPARK_SQUAD_REVISION==='1'))throw Error('Use walk-in alone for the private campaign entrance test.');
        const kitWeapon=process.env.SPARK_SQUAD_KIT_WEAPON==='1';
        if(kitWeapon&&walk!=='row')throw Error('Check shared fight weapons with the paired row entrance.');
        const partial=!!walk||swap||process.env.SPARK_SQUAD_PARTIAL==='1';
        const arrival=partial||process.env.SPARK_SQUAD_ARRIVAL==='1';
        const transfer=arrival||process.env.SPARK_SQUAD_TRANSFER==='1';
        const reward=transfer||process.env.SPARK_SQUAD_REWARD==='1';
        if(reward&&!walk&&(!play||combat||crossing||retry||process.env.SPARK_SQUAD_REVISION==='1'))throw Error('Choose only squad Play and Reward for the solo campaign supply check.');
        const renderHandoff=process.env.SPARK_SQUAD_HANDOFF==='render';
        const handoff=renderHandoff||process.env.SPARK_SQUAD_HANDOFF==='1';
        if(handoff&&(!play||combat||retry||crossing||reward||walk||process.env.SPARK_SQUAD_REVISION==='1'))throw Error('Use the solo squad Play fixture for mission handoff.');
        const single=process.env.SPARK_SQUAD_SINGLE==='1';
        if(single&&(play||walk||combat||crossing||reward||retry||handoff||process.env.SPARK_SQUAD_CREW==='1'||process.env.SPARK_SQUAD_COOP==='1'||process.env.SPARK_SQUAD_REVISION==='1'))
          throw Error('Use SPARK_SQUAD_SINGLE alone for the standalone import check.');
        const crew=process.env.SPARK_SQUAD_CREW==='1';
        if(crew&&(play||walk||combat||crossing||reward||retry||handoff||process.env.SPARK_SQUAD_COOP==='1'||process.env.SPARK_SQUAD_REVISION==='1'))
          throw Error('Use SPARK_SQUAD_CREW alone for the private AI seating and selective exit check.');
        const garage=process.env.SPARK_SQUAD_GARAGE==='1';
        const switches=process.env.SPARK_SQUAD_PUZZLE==='switch';
        const furnished=switches||process.env.SPARK_SQUAD_PUZZLE==='room';
        const puzzle=furnished||process.env.SPARK_SQUAD_PUZZLE==='1';
        if(puzzle&&(garage||crew||single||play||walk||combat||crossing||reward||retry||handoff||process.env.SPARK_SQUAD_COOP==='1'||process.env.SPARK_SQUAD_REVISION==='1'))
          throw Error('Run campaign puzzle copies as a separate solo check.');
        if(garage&&!crew)throw Error('Garage acceptance requires the isolated Pelican crew.');
        if(garage||puzzle){
          const {nativeStandaloneBaseline,nativeTagPath}=await import('./native-standalone-baseline.mjs');
          const baseline={},invader=path.resolve('tools/invader');
          const door='levels/a10/devices/doors/door small/door small.device_machine';
          // Resolve the exact kit roots and their dependencies without overwriting CE tags.
          const roots=[door];
          if(switches)roots.push('levels/b30/devices/interior tech objects/holo control/holo control.device_control');
          await nativeStandaloneBaseline({context,kit,archive:path.join(kit,'HCEEK.7z'),invader,report:baseline,
            additionalRoots:roots,prepareOnly:true,onPrepared:async({root,tags:source,run})=>{
              const manifest=new Map(baseline.source.manifest.map(r=>[r.path.toLowerCase(),r]));
              // Invader already follows all ordinary references recursively.
              const needed=new Set(roots),queries=new Set(roots);
              for(const tag of queries){
                const result=await run(path.join(invader,'invader-dependency.exe'),['-t','tags','-r',tag.replaceAll('/','\\')],{cwd:root});
                if(/ERROR:|Failed to/i.test(result.stdout+result.stderr))throw Error('Door dependency read failed: '+tag);
                for(const file of result.stdout.split(/\r?\n/).filter(Boolean)){
                  const id=nativeTagPath(file.replace(/ \[BROKEN\]$/,'')).toLowerCase();
                  const mapped=baseline.nativeModelClassBindings[id];
                  if(mapped)queries.add(mapped);
                  needed.add(mapped??id);
                }
              }
              let added=0;
              for(const tag of needed){
                const item=manifest.get(tag.toLowerCase());
                if(!item)throw Error('Unverified door dependency: '+tag);
                const file=path.join(tags,item.path);
                await fs.mkdir(path.dirname(file),{recursive:true});
                try{await fs.copyFile(path.join(source,item.path),file,fs.constants.COPYFILE_EXCL);}
                catch(e){if(e.code==='EEXIST')continue;throw e;}
                assertion(await digest(file)).toBe(item.sha256);
                added++;
              }
              console.log('Garage door inputs',JSON.stringify({door,sha256:manifest.get(door).sha256,added,dependencies:needed.size-1}));
            }});
          assertion(baseline.originalInputsUnchanged).toBe(true);
        }
        const editorPair=play&&(crossing||combat||retry||arrival);
        if(combat&&(crossing||process.env.SPARK_SQUAD_COOP==='1'||process.env.SPARK_SQUAD_REVISION==='1'))throw Error('Use the original opposing squads for the private paired combat check.');
        if(process.env.SPARK_SQUAD_COOP==='1'&&(play||!crossing))throw Error('Use the co-op trace with the patrol fixture after editor exit.');
        if(combat&&!play)await reviewedActorChecker(runtime);
        if(play){
          env.SPARK_QA_GENERATED_PLAYER=await campaignTestPlayer(context,runDevelopmentCommand,runtime,await digest(path.join(runtime,'forerunner.exe')));
          const sample=await windowsResources([context.directory],context.commandGuard);
          const players=editorPair?2:1;
          intensivePressure(sample,true,0,true,442+players*(419+273));
          if(Math.min(sample.ram,sample.commit)<5120+3371+players*2550)throw Error('Not enough headroom for the editor and campaign together.');
        }
        await context.beginRendering('editor');
        try{
          await runDevelopmentCommand(process.execPath,['scripts/release/smoke-windows.mjs',app,metadata.sourceCommit,directory],context,
            {env:{...env,SPARK_SQUAD_SINGLE:single?'1':'0',SPARK_SQUAD_CREW:crew?'1':'0',SPARK_SQUAD_PUZZLE:puzzle?'1':'0',SPARK_SQUAD_FURNISHED:furnished?'1':'0',SPARK_SQUAD_SWITCH_MAP:switches?donor:'',SPARK_SQUAD_GARAGE:garage?'1':'0',SPARK_SQUAD_GARAGE_COPY:garage&&process.env.SPARK_SQUAD_GARAGE_COPY==='1'?'1':'0',SPARK_SQUAD_HANDOFF:renderHandoff?'render':handoff?'1':'0',SPARK_SQUAD_WALK:walk||'0',SPARK_SQUAD_KIT_WEAPON:kitWeapon?'1':'0',SPARK_SQUAD_LOCAL_WEAPON:swap?'1':'0',SPARK_SQUAD_PARTIAL:partial?'1':'0',SPARK_SQUAD_ARRIVAL:arrival?'1':'0',SPARK_SQUAD_TRANSFER:transfer?'1':'0',SPARK_SQUAD_REWARD:reward?'1':'0',SPARK_SQUAD_RETRY:retry?'1':'0',SPARK_SQUAD_COMBAT:process.env.SPARK_SQUAD_COMBAT==='1'?'1':'0',SPARK_SQUAD_CROSSING:crossing?'1':'0',SPARK_SQUAD_PATROL:allied?'allied':marines?'marines':'',SPARK_SQUAD_PASSAGE:reversePatrol?'reverse':passage?'1':'0',...(play?{SPARK_SQUAD_PLAY:'1',SPARK_SQUAD_REVISION:process.env.SPARK_SQUAD_REVISION==='1'?'1':'0',SPARK_SQUAD_FORERUNNER_PROFILE:'1',SPARK_SQUAD_ENGINE:runtime,
              SPARK_QA_EXPECTED_RUNTIME:await digest(path.join(runtime,'forerunner.exe')),SPARK_SQUAD_MAP:map}:{}),SPARK_WORKSHOP_SET:'1',SPARK_SPAWNER:'1',SPARK_SPAWNER_TAGS:tags,SPARK_SPAWNER_KIT:kit,SPARK_AUTHORED_CE_DONOR:donorSha,SPARK_COPY_CE:'1'}});
          const receipt=JSON.parse(await fs.readFile(path.join(directory,'startup.json'),'utf8'));
          if((walk==='expiry'&&!receipt.squadCopy?.expiry)||(['regroup','row','expiry'].includes(walk)&&!receipt.squadCopy?.regroup)||(walk&&!receipt.squadCopy?.walkArea)||(crossing&&!receipt.squadCopy?.crossing)||!receipt.complete||receipt.executableSha256!==sha||single!==!!receipt.squadCopy?.single||receipt.squadCopy?.encounters!==(single?1:transfer?2:4)||!receipt.squadCopy.sha256)
            throw Error('Missing compiled squad copy evidence');
          assertion(!!receipt.squadCopy.gradeGuest).toBe(gradeGuest);
          assertion(!!receipt.squadCopy.gradeWalk).toBe(gradeWalk);
          assertion(!!receipt.squadCopy.wingWalk).toBe(wingWalk);
          if(passage!==!!receipt.squadCopy.passage||reversePatrol!==!!receipt.squadCopy.reversePatrol)throw Error('Missing passage patrol evidence.');
          if(marines!==!!receipt.squadCopy.marinePatrol||allied!==!!receipt.squadCopy.alliedPatrol)throw Error('Patrol actor mismatch.');
          if(crew!==!!receipt.squadCopy.crew)throw Error('AI crew fixture does not match the requested test.');
          assertion(receipt.squadCopy.puzzles?.length??0).toBe(puzzle?3:0);
          assertion(receipt.squadCopy.furnished).toBe(furnished);
          if(switches){
            assertion(receipt.squadCopy.switchImport.sourceSha256).toBe(donorSha);
            assertion(new Set(receipt.squadCopy.puzzles.map(p=>p.control)).size).toBe(3);
          }
          assertion(receipt.squadCopy.kitWeapon).toBe(kitWeapon?'forerunner/be_native/technology_grunt':undefined);
          if(garage||puzzle){
            const machine=path.join(tags,'levels/a10/devices/doors/door small/door small.device_machine');
            assertion(await digest(machine)).toBe('7ba01243af80e594f284992b39b4125095e39e7f4c702c8c87674b6c19fabdf8');
          }
          assertion(!!receipt.squadCopy.crew?.garage).toBe(garage);
          console.log(JSON.stringify(receipt.squadCopy));
          if(play){
            if(process.env.SPARK_SQUAD_REVISION==='1'){
              const revised=receipt.squadPlay;
              if(!revised?.sha256||!revised.build||revised.health!==175||revised.sha256===receipt.squadCopy.sha256||revised.build===receipt.squadCopy.build)
                throw Error('Play did not compile and load the revised squad.');
            }else if(receipt.squadPlay?.sha256!==receipt.squadCopy.sha256||receipt.squadPlay?.build!==receipt.squadCopy.build)
              throw Error('Play did not launch the exact validated campaign.');
            if(handoff&&receipt.squadPlay?.destination?.sha256!==donorSha)throw Error('Missing linked mission readback');
            if(renderHandoff&&receipt.squadPlay?.destination?.frames?.length!==2)throw Error('Missing destination frame samples');
            if(editorPair&&!receipt.squadPlay?.twoPlayers)throw Error('Missing editor co-op readback');
            if(swap&&receipt.squadPlay?.fightSupply?.pickup?.nativePath!=='weapons/pistol/pistol')throw Error('Missing destination pistol reward');
            if(reward&&!receipt.squadPlay?.fightSupply)throw Error('Missing first-stage supply sighting');
            if(retry&&!receipt.squadPlay?.restored)throw Error('Missing checkpoint restore');
            if(combat&&!receipt.squadPlay?.observedDown)throw Error('Missing host and guest combat readback');
            console.log(JSON.stringify(receipt.squadPlay));
          }else await verifyCopiedCampaign(context,runDevelopmentCommand,receipt.squadCopy,runtime,map);
        }finally{
          if(await digest(donor)!==donorSha)throw Error('Original campaign fixture changed');
        }
        return;
      }
      Object.assign(env,{SPARK_LIFECYCLE_RUNTIME_CATALOG:'1',SPARK_CHECK_DIRECT_PLAY:'1',
        SPARK_LIFECYCLE_FORERUNNER:runtime,SPARK_QA_EXPECTED_RUNTIME:runtimeSha,SPARK_QA_PLAY_PLAYER:'1',
        SPARK_DIRECT_PLAY_TAGS:tags,SPARK_DIRECT_PLAY_HEK:kit,SPARK_AUTHORED_CE_DONOR:donorSha,SPARK_QA_WORLD_TRACING:destination.slice(3)});
      await traceAdmission();
    }
    if(compileJoin){
      const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
      await fs.access(path.join(kit,'tool.exe'));
      Object.assign(env,{SPARK_QA_MEGAWORLD_COMPILE:'1',SPARK_QA_MEGAWORLD_TARGET:'chupathingyCe',
        SPARK_LOGIC_KIT:kit,SPARK_LOGIC_TAGS:path.join(directory,'assembly-base-tags'),SPARK_QA_JOINED_PLAY:playJoin?'1':'0',SPARK_QA_JOINED_WALK:walkJoin?'1':'0',SPARK_QA_JOINED_DRIVE:driveJoin?'1':'0',
        ...(playJoin?{SPARK_LIFECYCLE_FORERUNNER:runtime,SPARK_QA_EXPECTED_RUNTIME:runtimeSha}:{})});
    }
    if(rename){
      const output=convert&&!playConverted?path.join(context.directory,'converted','mcc_maps'):null;
      if(output)await fs.mkdir(output,{recursive:true});
      const resources=convert?await Promise.all(['bitmaps.map','loc.map','sounds.map'].map(async name=>{
        const file=path.join(path.dirname(map),name);return [file,await digest(file)];
      })):[];
      const {nativeStandaloneBaseline}=await import('./native-standalone-baseline.mjs');
      const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
      const invader=path.resolve('tools/invader'),baseline={};
      try{
        await nativeStandaloneBaseline({context,kit,archive:path.join(kit,'HCEEK.7z'),invader,report:baseline,
          prepareOnly:true,onPrepared:async({tags})=>{
            await context.beginRendering(playConverted?'large':'editor');
            if(playConverted){
              const sample=await windowsResources([context.directory],context.commandGuard);
              intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
            }
            await runDevelopmentCommand(process.execPath,[process.argv[1],app,directory],context,
              {env:{...env,SPARK_CE_MCC_PLAY:playConverted?installed:'',SPARK_QA_EXPECTED_RUNTIME:runtimeSha,SPARK_MCC_RENAME_TAGS:tags,SPARK_MCC_RENAME_KIT:kit,SPARK_CE_MCC_OUTPUT:output??''}});
          }});
      }finally{
        for(const [file,expected] of [[map,original],...resources,...(playConverted?[[path.join(installed,'forerunner.exe'),runtimeSha]]:[])])if(await digest(file)!==expected)
          throw Error('Original map or resource changed: '+path.basename(file));
      }
      const result=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
      assertion(result).toMatchObject({complete:true,appSha256:sha,rename:{original,verified:true}});
      assertion(baseline.originalInputsUnchanged).toBe(true);
      console.log(JSON.stringify({suite:destination,rename:result.rename,files:baseline.source.files,
        archive:baseline.source.archiveSha256,manifest:baseline.source.manifestSha256}));
      if(playConverted)assertion(result.rename.play).toMatchObject({runtime:runtimeSha,game:result.rename.copy,stopped:true});
      else if(convert)await verifyConvertedWeapon(context,runDevelopmentCommand,installed,digest,result.rename);
      return;
    }
    await context.beginRendering('editor');
    try {
      await runDevelopmentCommand(process.execPath,[process.argv[1],app,directory,...(mapDrop||ceView||ceInterface||ceServer||demo||zones||performanceTake?[map]:axes||ce||compileJoin?[map,path.resolve('tools/invader')]:[])],context,{env});
    } finally {
      if((pickupSha&&await digest(sidewinder)!==pickupSha)||(original&&await digest(map)!==original)||(traced&&await digest(donor)!==donorSha))throw Error('Original CE fixture changed');
    }
    const result=JSON.parse(await fs.readFile(path.join(directory,'acceptance.json'),'utf8'));
    if(h2Revision&&(!result.placements?.[0]?.changed?.receipt||await digest(path.join(runtime,'forerunner.exe'))!==runtimeSha))
      throw Error('Incomplete Halo 2 revision check');
    if(findings){
      const proof=result.toolFindings;
      if(!result.complete||result.appSha256!==sha||proof?.map!==original||proof.checked!==4||proof.shown<proof.checked)
        throw Error('Missing installed external tool findings or map identity');
      console.log(JSON.stringify({suite:destination,revision:metadata.sourceCommit,proof}));
      return;
    }
    if(mccSpawns){
      if(!result.complete||result.appSha256!==sha||result.spawnCopy?.original!==original||
        result.spawnCopy?.copy===original||result.spawnCopy?.vehicle?.mask!==(result.spawnCopy?.originalMask^1)||
        result.spawnCopy?.pickup?.excluded!=='Race')throw Error('Missing installed MCC13 spawn copy evidence');
      console.log(JSON.stringify({suite:destination,spawnCopy:result.spawnCopy}));
      return;
    }
    if(paintJoin){
      if(!result.complete || result.appSha256!==sha || !result.crossingPaint?.undoRedo || !result.crossingPaint.reopened ||
          result.crossingPaint.before===result.crossingPaint.after || result.ceLocal)throw Error('Missing installed terrain change evidence');
      if(compileJoin&&(!result.crossingBuild?.sha256||result.crossingBuild.materials?.length!==2||!result.crossingBuild.walkSamples))
        throw Error('Missing native terrain material or clearance readback');
      if(playJoin&&(result.crossingPlay?.runtimeSha!==runtimeSha||result.crossingPlay.cache!==result.crossingBuild.sha256||!result.crossingPlay.frameSha))
        throw Error('Missing rendered CE crossing evidence');
      if(walkJoin&&(!result.crossingPlay.trip?.returned||result.crossingPlay.cache===result.crossingPlay.copy))
        throw Error('Missing independent traversal or private map identity');
      if(driveJoin){
        const drive=result.crossingDrive;
        if(!drive?.trip?.returned||drive.trip.seat!==0||!drive.trip.vehicle||!drive.trip.tag||!drive.frameSha||
          drive.cache!==result.crossingBuild.sha256||drive.unchangedBuildId!==result.crossingPlay.unchangedBuildId||
          drive.copy===drive.cache||drive.copy===result.crossingPlay.copy||drive.runtimeSha!==runtimeSha)
          throw Error('Missing seated driving evidence or private copy identity');
      }
      console.log(JSON.stringify({suite:destination,crossingPaint:result.crossingPaint,crossingBuild:result.crossingBuild,crossingPlay:result.crossingPlay,crossingDrive:result.crossingDrive}));
      return;
    }
    if(joinedMaterials){
      const proof=result.joinedMaterials;
      if(!result.complete||result.appSha256!==sha||result.ceLocal||!proof?.base?.hit||!proof.donor?.hit||proof.sourceTag!==proof.donor.path||
          proof.base.sha256!==original||proof.donor.sha256!==pickupSha||proof.base.projectId===proof.donor.projectId)
        throw Error('Missing installed joined material ownership evidence');
      console.log(JSON.stringify({suite:destination,joinedMaterials:proof}));
      return;
    }
    if(preflightOnly){
      if(!result.complete||result.appSha256!==sha||!result.precision?.cleared||result.precision.volumes?.length!==2||
        result.precision.kit!=='vehicles/warthog/mp_warthog'||result.ceLocal)
        throw Error('Missing installed kit or correction evidence, or unexpected game session');
      console.log(JSON.stringify({suite:destination,precision:result.precision}));
      return;
    }
    if(workshopOnly){
      if(!result.complete||result.appSha256!==sha||result.workshop?.placed?.length!==2||result.ceLocal)
        throw Error('Missing installed Workshop placement or unexpected game session');
      console.log(JSON.stringify({suite:destination,workshop:result.workshop}));
      return;
    }
    if(brushRoundtrip&&Object.keys(result.ceLocal?.arena?.brushes??{}).length!==6)
      throw Error('Missing native brush collision and material evidence');
    if(sourceRoundtrip&&(!result.ceLocal?.arena?.sources?.jms||!(Math.abs(result.ceLocal.arena.rampArea-24)<.05)))
      throw Error('Missing exported JMS or compiled ramp footprint');
    if(branch&&(result.ceLocal?.workshop?.starts!==4||!result.ceLocal?.workshop?.visibility?.pvs||
        result.ceLocal?.drive?.crossings?.length!==2||result.ceLocal?.drive?.onFoot?.crossings?.length!==4))
      throw Error('Missing compiled visibility or physical branch traversal');
    if(terrain&&(result.ceLocal?.workshop?.starts!==4||!result.ceLocal?.workshop?.ridge?.length||!result.ceLocal?.workshop?.paint||
        result.ceLocal?.drive?.crossings?.length!==2||!result.ceLocal?.drive?.terrain))
      throw Error('Missing native terrain collision, source readback or two-way ridge crossing');
    if(cave&&(result.ceLocal?.workshop?.starts!==4||result.ceLocal?.workshop?.cave?.clearLanes!==12||
        !result.ceLocal?.drive?.cave||!result.ceLocal?.tagBrowser?.returned||result.ceLocal.drive.crossings?.length!==4))
      throw Error('Missing native cave bore, rim, walking or played-cache browsing evidence');
    if(drive&&!cave&&!terrain&&!branch&&(result.ceLocal?.workshop?.starts!==4||!result.ceLocal?.workshop?.collisionTriangles||
        result.ceLocal?.drive?.crossings?.length!==4||result.ceLocal?.drive?.onFoot?.crossings?.length!==4||
        (groupedVehicles?result.ceLocal?.workshop?.vehicles?.length!==2||!result.ceLocal?.drive?.slayerSamples:
          !result.ceLocal?.diagnostics?.hiddenOnRevision)))throw Error('Missing native Workshop route, return trip or revision evidence');
    if(arenaPowerups&&(!result.ceLocal?.arena?.camouflage||!result.ceLocal.arena.powerups))
      throw Error('Missing native pickup placement or live camouflage evidence');
    if(ctf&&!flagPair&&result.ceLocal?.capture?.finish?.score!==1)throw Error('Missing native CTF capture');
    if(flagPair&&(result.ceLocal?.arena?.clients?.length!==2||result.ceLocal?.capture?.peers?.length!==2))throw Error('No two-player CE flag evidence');
    if(ctf&&(result.ceLocal?.arena?.ctf!==8||result.ceLocal.arena.flags.length!==2||!result.ceLocal.arena.collisionTriangles))throw Error('Missing compiled flag formation or native CTF spawn');
    if(groups&&(result.ceLocal?.ceCopies?.length!==3||!result.ceLocal.ceCopies[2].edit||result.ceLocal?.kingWalk?.links?.length!==2||!result.ceLocal?.kingWalk?.score||!result.ceLocal?.groups?.rows||!result.ceLocal?.mode?.endsWith('king')))throw Error('Missing compiled objectives or King playtest');
    if(arena&&!drive&&!ctf&&!groups&&(result.ceLocal?.arena?.starts!==32||!result.ceLocal?.arena?.collisionTriangles||!result.ceLocal?.arena?.weapon))
      throw Error('Missing arena BSP, player starts or weapon readback');
    if(surface&&result.ceLocal?.padFrames?.length!==2)throw Error('Missing native red and blue pad comparisons');
    if(contact&&(!result.ceLocal?.scenery?.standing||!result.ceLocal?.revision?.scenery?.standing))
      throw Error('Both private matches must confirm collision height');
    if(lodView&&(!result.ceLocal?.lodView?.comparison?.far||result.ceLocal.lodView.frames.length!==2))
      throw Error('Missing rendered near and far model comparison');
    if(transfer&&(!result.ceLocal?.scenery?.standing||result.ceLocal.scenery.near?.switchPixels!==225||
        result.ceLocal.scenery.near?.renderTriangles!==4352||result.ceLocal.scenery.collisionTriangles!==12||
        result.ceLocal.donorSha!==pickupSha))throw Error('Missing transferred detail pair or native contact');
    if(destination==='ce-scenery'&&process.env.SPARK_QA_ZANZIBAR_SIGN==='1'){
      if(process.env.SPARK_QA_SIGN_PAIR==='1'){
        if(!result.ceLocal?.signPeers?.matched)throw Error('Missing host and guest contact evidence');
      }else if(process.env.SPARK_QA_SIGN_VIEW==='1'&&!result.ceLocal?.signFrames?.center)
        throw Error('No matched sign frame comparison');
      const versions=[result.ceLocal,result.ceLocal?.revision];
      const signs=versions.map(version=>{
        const sign=version?.scenery?.extraModels?.filter(m=>m.savedArtwork);
        if(sign?.length!==1||!version.cache||version.cache!==version.gameSha256||
            sign[0].cacheSha256!==version.cache||!sign[0].placement||!sign[0].physics?.surfaceSamples)
          throw Error('Missing linked Zanzibar scenery evidence for the exact CE map revision');
        return sign[0];
      });
      if(versions[0].cache===versions[1].cache || signs[0].sourceSha256===signs[1].sourceSha256 ||
          signs.some((s,i)=>!(/^[a-f0-9]{64}$/.test(s.sourceSha256)) ||
            s.savedArtwork.image.payloadSha256!==['ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312',process.env.SPARK_QA_GUARDIAN_TRANSFER==='1'?guardianPayload:'b9333b607c88a74d3fe3794d7d6924aad12c85c38f73aeef1fc27200dd9b1aeb'][i] ||
            s.placement.position?.length!==3 || s.placement.position.some((x,j)=>
              !Number.isFinite(x)||Math.abs(x-signs[0].placement.position[j])>.001)))
        throw Error('Expected two distinct CE builds with the same sign placement and the specified source and replacement textures');
    }
    if(scenery&&!transfer&&!lodView&&(!result.ceLocal?.scenery?.collisionTriangles||!result.ceLocal?.revision?.scenery?.collisionTriangles))
      throw Error('Missing compiled scenery evidence');
    if(copyPair&&(result.ceLocal?.clients?.length!==2||!result.ceLocal.cache||result.ceLocal.cache!==result.ceLocal.gameSha256))throw Error('Missing paired copy evidence');
    if(sourcePickup&&(!result.ceLocal?.sourcePickup?.confirmed||!result.ceLocal.sourcePickup.collection))
      throw Error('Missing CE source pickup readback and live confirmation');
    if(vehicles&&(result.ceLocal?.vehicle?.observed?.count==null||result.ceLocal?.revision?.vehicle?.observed?.count==null))
      throw Error('Missing live vehicle evidence');
    if(moves&&(!result.ceLocal?.placements?.spawn?.tick||!result.ceLocal?.revision?.placements?.spawn?.tick))
      throw Error('Missing moved CE spawn in the native session');
    if(tagRoundtrip&&(!result.ceLocal?.tagRoundtrip?.editedSha||
        result.ceLocal.tagRoundtrip.editedSha===pickupSha||!result.ceLocal?.tagRoundtrip?.compiledRadius||
        !result.ceLocal?.tagRoundtrip?.position||result.ceLocal.donorSha!==pickupSha))
      throw Error('Missing typed tag export, extraction, compilation or live tag evidence');
    if(weaponRoundtrip&&(!result.ceLocal?.tagRoundtrip?.editedSha||
        result.ceLocal.tagRoundtrip.editedSha===pickupSha||result.ceLocal.donorSha!==pickupSha||
        result.ceLocal.tagRoundtrip.compiled?.readyTime!==0.625||result.ceLocal.tagRoundtrip.compiled?.autoaimRange!==8.25||
        result.ceLocal.pickup?.firstTick==null))throw Error('Missing live imported weapon or native field readback');
    if(pickup&&!tagRoundtrip&&!weaponRoundtrip&&(result.ceLocal?.donorSha!==pickupSha||result.ceLocal?.pickup?.firstTick==null||result.ceLocal?.revision?.pickup?.firstTick==null))throw Error('Missing live CE pickup evidence');
    if(lod&&[result.ceLocal?.scenery,result.ceLocal?.revision?.scenery].some(row=>
        !row?.lod || row.near?.renderTriangles!==4352 || row.near?.switchPixels!==192 ||
        row.near?.sourceSha256!==row.lod.nearSha256 || row.sourceSha256!==row.lod.farSha256))
      throw Error('Missing compiled near and far models or cutoffs in one of the two CE maps');
    if(formats&&(!result.ceLocal?.scenery?.reduction?.sourceSha256 ||
      result.ceLocal.scenery.extraModels?.length!==3 || result.ceLocal.revision?.scenery?.extraModels?.length!==3))
      throw Error('Missing GLB, separate glTF, static FBX or CE JMS evidence');
    if(delivery){
      assertion(result.ceLocal?.delivery?.conflictPreserved).toBe(true);
      assertion(result.ceLocal.delivery.receipts.map(r=>[r.top,r.cache,r.peers.length])).toEqual([
        [5,result.ceLocal.revision.cache,2],[4,result.ceLocal.cache,2]]);
    }
    if(reduced&&(!result.ceLocal?.guestPid||result.ceLocal?.revision?.peers?.length!==2||
      !(result.ceLocal?.scenery?.reduction?.originalTriangles>4096)||!(result.ceLocal.scenery.renderTriangles<=4096)))
      throw Error('Missing high-poly platform or paired revision evidence');
    if(pair&&!reduced&&(!result.ceLocal?.guestPid||result.ceLocal?.revision?.score!==60||result.ceLocal.revision.peers?.length!==2||result.ceLocal.peers?.some(p=>p.ids?.length!==2)))throw Error('Missing paired loadouts');
    if(materials&&(!result.ceLocal?.materials?.compiledBitmap||!Number.isSafeInteger(result.ceLocal.materials.lens)||Object.keys(result.ceLocal.materials.files).length<2))
      throw Error('Missing native shader, lens or image evidence');
    if(custom&&(!result.ceLocal?.gameTypeSha256||!result.ceLocal?.score||result.ceLocal.peers?.length!==2))throw Error('Missing Private50 evidence');
    if(splitPad){
      const first=result.ceLocal.scenery,second=result.ceLocal.revision.scenery;
      if(!first.secondSurface?.seamU||!second.secondSurface?.seamU||first.artwork!==second.secondSurface.artwork||
        second.artwork!==first.secondSurface.artwork||first.artwork===second.artwork||
        result.ceLocal.padFrames.some(f=>f.review?.sha!==f.cache||f.review?.comparison?.halves?.length!==2))
        throw Error('Missing compiled seam or swapped material views for both revisions');
    }
    if(surfaceView) {
      const frames=result.ceLocal?.padFrames;
      if(frames?.length!==2||frames.some(frame=>!frame.review?.comparison?.samples||frame.review.sha!==frame.cache))
        throw Error('Missing paired camera evidence for a compiled surface');
      const {comparePadLighting}=await import('../tests/ui/helpers/ceRecordedView.mjs');
      const gains=frames.map((frame,i)=>comparePadLighting(i?'blue':'red',frame.review));
      if(!gains.every(gain=>gain.improved))
        throw Error('CE pad lighting needs lower RGB and brightness errors for both revisions: '+JSON.stringify(gains));
      result.ceLocal.padLighting=gains;
    }
    if(!result.complete||result.appSha256!==sha||(local?!result.ceLocal?.stopped||result.ceLocal.originalSha!==original||result.ceLocal.runtimeSha!==runtimeSha:
        zones?result.zoneReload?.original!==original||result.zoneReload?.assignments?.length!==(room?1:2)||(room&&!result.zoneReload?.source):
        cameraRange?result.cameraRange?.sourceSha!==original||!result.cameraRange?.docked||result.cameraRange?.keys!==2:
        performanceTake?result.actorPerformance?.sourceSha!==original||!(result.actorPerformance?.poses>1)||!result.actorPerformance?.restarted:
        toolCopy?result.scope!==destination||!result.toolCopy?.restarted||!result.toolCopy?.restored||result.toolCopy?.files!==27:
        ceServer?result.scope!==destination||result.ceServer?.sourceSha!==original||!result.ceServer?.restarted||!result.ceServer?.bundle||result.ceServer?.matches!==2:
        ceInterface?result.scope!==destination||result.ceInterface?.sourceSha!==original||!result.ceInterface?.restarted||result.ceInterface?.frames?.length!==3:
        ceView?result.scope!==destination||result.ceView?.runtime!==runtimeSha||result.ceView?.sha!==original||!result.ceView?.savedKeys||!result.ceView?.comparison?.samples:
        mapDrop?result.scope!==destination||result.mapDrop?.sourceSha!==original||!result.mapDrop?.draws?.sky||!result.mapDrop?.lightmaps:
        demo?result.scope!==destination||result.demoScenery?.sourceSha!==original||!result.demoScenery?.restarted||result.demoScenery?.picks?.length!==2:
        axes?result.forgeAxes?.sourceSha!==original||!result.forgeAxes?.restarted||!result.forgeAxes?.undoRedo:
        layout?!result.forgeLayout?.sameRow||!result.forgeLayout.restored:
        glass?!result.windowGlass?.restored||!result.windowGlass.shortcut:
        placements?result.scope!==destination||result.placements?.length!==(h2||campaign?1:sequential||destination==='mcc-crates'?2:3):traced?!result.tracedPlay?.length:patrol?!result.patrol?.reopened:weather?!result.particles?.captures?.length:result.pickups?.length!==3))
      throw Error('Incomplete installed acceptance');
    if(splitPad&&!result.ceLocal.pan?.panned){
      console.log('Split surface receipts',JSON.stringify(result.ceLocal));
      throw Error('Missing native middle-button pan evidence: '+(result.ceLocal.pan?.error??'no movement recorded'));
    }
    if(campaign)await verifyCampaignCopy(campaign,context,runDevelopmentCommand,installed,env.SPARK_LIFECYCLE_MCC_PLACEMENTS,result.placements[0]);
    // Opt in only for a complete two-revision sign run. Promote the tested
    // executable under this lease rather than rebuilding after QA disposal.
    if(privateCandidate&&destination==='ce-scenery'&&process.env.SPARK_PROMOTE_LAYERED_SCENERY==='1'){
      const proof=result.ceLocal;
      if(!splitGuardian||!proof?.signFrames||proof.layeredExport?.detail!==guardianDetail||
        proof.layeredExport.repeat!==6||!proof.stopped||!result.complete||result.errors?.length)
        throw Error('Missing layered scenery export or gameplay acceptance');
      const git=async(...args)=>(await promisify(execFile)('git',args,{windowsHide:true})).stdout.trim();
      if(await git('rev-parse','HEAD')!==metadata.sourceCommit||await git('status','--porcelain')||await digest(app)!==sha)
        throw Error('Candidate changed during scenery verification');
      const {promoteValidatedPlaytest}=await import('./native-qa-storage.mjs');
      console.log('Verified CE detail promotion',JSON.stringify(await promoteValidatedPlaytest(buildRoot)));
    }
    console.log(JSON.stringify({suite:destination,cameraRange:result.cameraRange,actorPerformance:result.actorPerformance,toolCopy:result.toolCopy,ceInterface:result.ceInterface,ceView:result.ceView,mapDrop:result.mapDrop,demoScenery:result.demoScenery,forgeAxes:result.forgeAxes,forgeLayout:result.forgeLayout,windowGlass:result.windowGlass,zoneReload:result.zoneReload,placements:result.placements,ceLocal:result.ceLocal,traces:result.tracedPlay,cache:result.particles?.cache,captures:result.particles?.captures,pickups:result.pickups?.length}));
  });
  process.exit(0);
}
if(!source||!destination)throw Error('Use: test-workspace-lifecycle-native <embedded exe> <fresh evidence directory>');
const root=path.resolve(destination),expect=assertion.configure({timeout:45000});
const detachMethod=process.env.SPARK_LIFECYCLE_DETACH_METHOD??'pointer';
if(!['pointer','button'].includes(detachMethod))throw Error('Detach method must be pointer or button');
const assetReuse=process.env.SPARK_LIFECYCLE_ASSET_REUSE==='1';
const weaponHudOnly=process.env.SPARK_LIFECYCLE_HUD_WEAPON==='1';
const counterHudOnly=process.env.SPARK_LIFECYCLE_HUD_COUNTER==='1';
const hudOnly=counterHudOnly||weaponHudOnly||process.env.SPARK_LIFECYCLE_HUD==='1';
const patrolTest=process.env.SPARK_LIFECYCLE_PATROL==='1';
const weatherTest=process.env.SPARK_LIFECYCLE_WEATHER==='1';
const ceLocal=process.env.SPARK_LIFECYCLE_CE_LOCAL==='1';
const ceMaterials=ceLocal&&process.env.SPARK_CE_MATERIALS==='1';
const ceArena=ceLocal&&process.env.SPARK_LIFECYCLE_CE_ARENA;
const ceGroups=ceArena&&process.env.SPARK_CE_ARENA_GROUPS==='1';
const ceFlagPair=ceArena&&process.env.SPARK_CE_ARENA_CTF==='pair';
const ceCtf=ceFlagPair||ceArena&&process.env.SPARK_CE_ARENA_CTF==='1';
const cePowerups=ceArena&&process.env.SPARK_CE_ARENA_POWERUPS==='1';
const cePreflight=ceArena&&process.env.SPARK_CE_WORKSHOP_DRIVE==='preflight';
const ceBranch=ceArena&&process.env.SPARK_CE_WORKSHOP_DRIVE==='branch';
const ceRise=ceBranch&&process.env.SPARK_BRANCH_RISE==='1';
const branchInset=(ceRise?10.875:11)/8;
const ceTerrain=ceArena&&process.env.SPARK_CE_WORKSHOP_DRIVE==='terrain';
const ceCave=ceArena&&process.env.SPARK_CE_WORKSHOP_DRIVE==='cave';
const ceVehicleGroup=ceArena&&process.env.SPARK_QA_VEHICLE_GROUP==='1';
const ceDrive=ceCave||ceTerrain||cePreflight||ceBranch||(ceArena&&process.env.SPARK_CE_WORKSHOP_DRIVE==='1');
const ceScenery=ceLocal&&process.env.SPARK_LIFECYCLE_CE_SCENERY;
const ceTransfer=!!ceScenery&&!!process.env.SPARK_CE_TRANSFER_SHA;
const ceLodView=!!ceScenery&&process.env.SPARK_LIFECYCLE_CE_LOD_VIEW==='1';
const signPair=!!process.env.SPARK_LIFECYCLE_SIGN && process.env.SPARK_QA_SIGN_PAIR==='1';
const signView=signPair||!!process.env.SPARK_LIFECYCLE_SIGN && process.env.SPARK_QA_SIGN_VIEW==='1';
const ceContact=!!ceScenery&&process.env.SPARK_LIFECYCLE_CE_CONTACT==='1';
const ceSurface=ceContact&&process.env.SPARK_LIFECYCLE_CE_SURFACE==='1';
const ceSplitPad=ceSurface&&process.env.SPARK_LIFECYCLE_CE_SURFACE_GROUPS==='1';
const ceCopyPair=ceLocal&&process.env.SPARK_CE_COPY_PAIR==='1';
const ceSourcePickup=ceLocal&&process.env.SPARK_CE_SOURCE_PICKUP==='1';
const ceVehicles=ceLocal&&process.env.SPARK_LIFECYCLE_CE_VEHICLES==='1';
const ceMoves=ceLocal&&process.env.SPARK_LIFECYCLE_CE_MOVES==='1';
const cePickup=ceLocal&&!!process.env.SPARK_CE_PICKUP_SHA;
const ceTagRoundtrip=cePickup&&process.env.SPARK_CE_TAG_ROUNDTRIP==='1';
const ceWeaponRoundtrip=cePickup&&process.env.SPARK_CE_TAG_ROUNDTRIP==='weapon';
const ceCustom=process.env.SPARK_LIFECYCLE_CE_CUSTOM==='1';
const cePair=ceCustom&&process.env.SPARK_LIFECYCLE_CE_PAIR==='1';
const ceReduced=ceContact&&cePair&&process.env.SPARK_LIFECYCLE_CE_REDUCED==='1';
const ceDelivery=ceReduced&&process.env.SPARK_QA_PAD_DELIVERY==='1';
const particleTest=weatherTest||process.env.SPARK_LIFECYCLE_PARTICLES==='1';
const impactTest=process.env.SPARK_LIFECYCLE_IMPACTS==='1';
const lightingSource=process.env.SPARK_LIFECYCLE_LIGHTMAP_TAGS;
const hudSourceTags=lightingSource||process.env.SPARK_LIFECYCLE_HUD_TAGS;
const vrReloadMarker=process.env.SPARK_LIFECYCLE_VR_RELOAD_MARKER==='1';
const hudCrosshair=process.env.SPARK_LIFECYCLE_HUD_CROSSHAIR==='1';
const hudRemove=process.env.SPARK_LIFECYCLE_HUD_CROSSHAIR_REMOVE==='1'||process.env.SPARK_LIFECYCLE_HUD_STATIC_REMOVE==='1';
const hudScalars=process.env.SPARK_LIFECYCLE_HUD_SCALARS==='1';
const nativeOnly=process.env.SPARK_LIFECYCLE_NATIVE_ONLY==='1';
const walkthroughOnly=process.env.SPARK_LIFECYCLE_WALKTHROUGH==='1';
const launchOnly=walkthroughOnly||process.env.SPARK_LIFECYCLE_LAUNCH_ONLY==='1'||process.env.SPARK_LIFECYCLE_PROJECT_SWITCH==='1';
const previewOnly=process.env.SPARK_LIFECYCLE_PREVIEW_ONLY==='1';
const vehiclePreview=process.env.SPARK_LIFECYCLE_VEHICLES==='1';
if(vehiclePreview&&(!nativeOnly||!previewOnly))throw Error('Vehicle source fidelity uses the existing read-only native preview workflow');
const contextOnly=process.env.SPARK_LIFECYCLE_TAG_CONTEXTS==='1';
if(contextOnly&&(!nativeOnly||previewOnly))throw Error('Native asset-context acceptance requires native-only mode and its own small bounded run');
const contextReadOnly=process.env.SPARK_LIFECYCLE_CONTEXT_READ_ONLY==='1';
if(contextReadOnly&&!contextOnly)throw Error('Read-only asset contexts require the explicit native asset-context mode');
const readOnly=previewOnly||contextReadOnly;
const expectedCacheVersion=Number(process.env.SPARK_LIFECYCLE_CACHE_VERSION??'13');
if(![5,6,7,13,609].includes(expectedCacheVersion)||expectedCacheVersion!==13&&!readOnly||previewOnly&&!nativeOnly)throw Error('Other native cache families require explicit read-only preview acceptance');
const profilePreview=process.env.SPARK_LIFECYCLE_PROFILE==='1';
if(profilePreview&&!nativeOnly)throw Error('Preview profiling requires native-only mode');
const profileSettle=Number(process.env.SPARK_LIFECYCLE_PROFILE_SETTLE??'0');
if(![0,30].includes(profileSettle)||profileSettle&&!profilePreview)throw Error('Optional non-forced-GC preview settling sample requires profiling and exactly30 seconds');
const geometryOnly=process.env.SPARK_LIFECYCLE_GEOMETRY==='1';
const logicOnly=process.env.SPARK_LIFECYCLE_LOGIC==='1';
const goldenTitle=process.env.SPARK_GOLDEN_MAP_TITLE;
if(goldenTitle&&!logicOnly)throw Error('Use the existing native logic lifecycle for the Golden Map');
const rebuildOnly=process.env.SPARK_LIFECYCLE_LIVE_REBUILD==='1';
if(rebuildOnly&&!logicOnly)throw Error('Live Rebuild acceptance uses the existing native logic lifecycle');
// MegaWorld-only acceptance uses the source-creation path, not the door benchmark.
const crossRuntime=process.env.SPARK_LOGIC_CROSS_RUNTIME==='1'||process.env.SPARK_QA_MEGAWORLD_ONLY==='1';
if(crossRuntime&&!logicOnly)throw Error('Cross-runtime asset acceptance uses the existing native logic workflow');
if(process.env.SPARK_QA_MEGAWORLD_ONLY==='1'&&![process.env.SPARK_QA_RUNTIME_ROOT,process.env.SPARK_QA_MEGAWORLD_BASE,process.env.SPARK_QA_MEGAWORLD_DONOR].every(Boolean))throw Error('MegaWorld native acceptance requires the explicit owned runtime root and both source map paths');
if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'&&process.env.SPARK_QA_MEGAWORLD_TERRAIN==='1')throw Error('The legacy four-unit route fixture cannot be combined with the six-unit terrain fixture; use SPARK_QA_MEGAWORLD_THREE_ROUTES with terrain instead');
if(process.env.SPARK_QA_MEGAWORLD_THREE_ROUTES==='1'&&process.env.SPARK_QA_MEGAWORLD_TERRAIN!=='1')throw Error('The three-route terrain fixture requires its source-profile terrain mode');
if(logicOnly&&(geometryOnly||nativeOnly||previewOnly||contextOnly))throw Error('Native logic authoring requires its own bounded run');
const repeatedEdits=process.env.SPARK_LIFECYCLE_REPEAT_EDITS??'';
if(!['','20','50'].includes(repeatedEdits)||repeatedEdits&&!nativeOnly)throw Error('Repeated native acceptance requires native-only mode and exactly20 or50 edits');
const editCount=Number(repeatedEdits||0);
const memoryAcceptance=process.env.SPARK_LIFECYCLE_MEMORY==='1';
if(memoryAcceptance&&(!nativeOnly||readOnly))throw Error('Memory lifecycle acceptance requires the real editable native app mode');
if(nativeOnly&&!nativeMap)throw Error('Native-only acceptance requires an owned map');
const inputInfo=nativeMap&&nativeMap!=='-'?await fs.stat(path.resolve(nativeMap)):null;
if(inputInfo&&!inputInfo.isFile())throw Error('Native acceptance input must be an existing owned cache');
if((previewOnly||contextOnly)&&(!inputInfo||inputInfo.size>128*1024*1024))throw Error('The small native preview/context test requires a cache within128MiB; use the full reserved native workflow for larger fixtures');
// Restoring and re-applying retain two more source revisions (2.03 GiB measured total on Prisoner).
// Five edited tags plus private CE renderer files reached 2.42 GiB on Beaver Creek.
// The pair shares data but retains two native caches during revision staging.
const reservationBytes=(ceCopyPair||cePair||cePickup||ceMoves||ceVehicles||ceSourcePickup||ceScenery||ceArena)?4*1024**3:ceLocal||weatherTest||(lightingSource&&process.env.SPARK_LIFECYCLE_LIGHTMAP_RESTORE==='1')?3*1024**3:assetReuse||hudSourceTags?2*1024**3:hudOnly?1024**3:rebuildOnly?4*1024**3:(previewOnly||contextOnly||geometryOnly&&process.env.SPARK_GEOMETRY_HANDOFF_ONLY==='1')?1024**3:logicOnly?2*1024**3:4*1024**3;
await fs.mkdir(await assertQaOutputPath(root,{reservationBytes}));
const app=path.join(root,'application','GuiltySpark-workspace-lifecycle.exe');
const report={schemaVersion:1,appSha256:crypto.createHash('sha256').update(await fs.readFile(path.resolve(source))).digest('hex'),mockedIpc:false,detachMethod,scope:patrolTest?'ce-ground-patrol':assetReuse?'native-three-map-assets':weatherTest?'native-weather':particleTest?'native-particles':impactTest?'native-projectile-impacts':lightingSource?'native-lightmap-source':hudSourceTags?'native-hud-source':weaponHudOnly?'native-hud-weapon-meter':hudOnly?'native-hud-layout':walkthroughOnly?'native-guided-walkthrough':process.env.SPARK_LIFECYCLE_PROJECT_SWITCH==='1'?'native-project-switching':launchOnly?'native-layout-only':geometryOnly?'native-geometry-roundtrip':logicOnly?'native-logic-roundtrip':contextOnly?'native-asset-contexts':previewOnly?'native-source-preview':nativeOnly?'native-edit-only':'workspace-lifecycle',physicalMonitorDisconnectTested:false,physicalSecondaryMonitorTransferTested:false,cases:[],errors:[],complete:false};
const finishStorage=await beginQaStorage(root,{workflow:geometryOnly?'native-geometry-roundtrip':logicOnly?'native-logic-roundtrip':contextOnly?'native-asset-contexts':previewOnly?'native-source-preview':repeatedEdits?`native-${editCount}-edits`:nativeOnly?'native-edit-export':'workspace-lifecycle',appSha256:report.appSha256,reservationBytes,nativeAllocation:process.env.SPARK_LIFECYCLE_FIRST_ROOM==='1'});
await finishStorage.createScratch('application');
await fs.copyFile(path.resolve(source),app,fs.constants.COPYFILE_EXCL);
const creatorLibrary=await finishStorage.createScratch('library');
const creatorIdentity=ceDelivery?await fs.lstat(creatorLibrary,{bigint:true}):null;
await finishStorage.createScratch('webview');
if(nativeOnly&&!readOnly)await finishStorage.createScratch('independent-native-tags');
if(logicOnly||process.env.SPARK_LIFECYCLE_JOINED_PAINT==='1'&&process.env.SPARK_QA_MEGAWORLD_COMPILE==='1')await finishStorage.createScratch('independent-native-tags');
if(logicOnly&&crossRuntime){await finishStorage.createScratch('donor-inputs');await finishStorage.createScratch('native-output');}
if(geometryOnly)await finishStorage.createScratch('independent-model-tags');
if(process.env.SPARK_QA_MEGAWORLD_COMPILE==='1')await finishStorage.createScratch('assembly-donor-tags');
if(process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe')await finishStorage.createScratch('assembly-base-tags');
if(process.env.SPARK_LIFECYCLE_SEAM_ROUTES==='1')await finishStorage.createScratch('seam-donor-tags');
// Forerunner Settings creates the native files. Only the disposable player's
// selection pointer is written here, using the saved_game_files.c layout.
async function campaignTestPlayer(context,run,engine,expectedHash){
  const existing=path.resolve(engine,'../playtest-data/saves');
  try{await fs.access(path.join(existing,'z/lastprof.txt'));return '';}
  catch(error){if(error.code!=='ENOENT')throw error;}
  const dir=await assertQaOutputPath(path.join(context.directory,'campaign-player'),{reservationBytes:0});
  await fs.mkdir(dir);
  for(const name of ['maps','logs','cache','saves'])await fs.mkdir(path.join(dir,name));
  for(const name of ['maps/ui.map','forerunner.exe','SDL3.dll','openxr_loader.dll']){
    const source=path.join(engine,name),target=path.join(dir,name);
    await fs.copyFile(source,target,fs.constants.COPYFILE_EXCL);
    const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    if(await digest(target)!==(name==='forerunner.exe'?expectedHash:await digest(source)))
      throw Error('Campaign profile runtime changed: '+name);
  }
  const env=privateCaptureEnv(dir,'d3d11','','',path.join(dir,'logs'),true);
  for(const key of Object.keys(env))if(/^HALO_(NETWORK_TEST|PATHTRACE|SCREENSHOT)/.test(key))delete env[key];
  Object.assign(env,{HALO_MENU_OPEN:'chupathingy/main_menu',HALO_TEST_INPUT:'menu:wait',HALO_EXIT_AFTER:'12',
    HALO_DISPLAY_MODE:'windowed',HALO_NET_JOIN_FROM_CLIPBOARD:'never'});
  await context.beginRendering('large');
  await run(path.join(dir,'forerunner.exe'),[],{...context,deadlineSeconds:32},{cwd:dir,env,stdio:'ignore'});
  const saves=path.join(dir,'saves'),players=await fs.readdir(path.join(saves,'u/UDATA'),{withFileTypes:true});
  if(players.length!==1||!players[0].isDirectory()||!/^[a-f0-9]{12}$/i.test(players[0].name))
    throw Error('Forerunner did not create one isolated campaign test player.');
  // Settings does not remember a selection when launched directly.
  const pointer=Buffer.alloc(256);
  pointer.write('u:\\UDATA\\'+players[0].name+'\\','ascii');
  await fs.writeFile(path.join(saves,'z/lastprof.txt'),pointer,{flag:'wx'});
  return saves;
}

const runOwned=async(...args)=>{const pending=promisify(execFile)(...args);if(pending.child)await finishStorage.trackProcess(pending.child);return pending;};
const interrupt=async()=>{try{await finishStorage.interrupt();}finally{process.exit(130);}};
process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt);
let child,browser,main,debugPort;
const invoke=(page,command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
const pages=()=>browser.contexts().flatMap(context=>context.pages()).filter(page=>page.url().includes('tauri.localhost'));
async function launchNative(library='library',profile='webview'){
  const started=performance.now();
  if(!report.applicationIcon){
    const readback=await runOwned('pwsh.exe',['-NoProfile','-File',path.resolve('scripts/verify-app-icon.ps1'),'-Executable',app,'-ExpectedIco',path.resolve('src-tauri/icons/icon.ico'),'-OutputPng',path.join(root,'application-icon.png')],{windowsHide:true,timeout:30000});
    report.applicationIcon=JSON.parse(readback.stdout);expect(report.applicationIcon.matchesExpectedMonitor).toBe(true);
  }
  const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));
  debugPort=port;
  const packageProfile=process.env.SPARK_QA_LOCAL_PACKAGE==='1'?path.join(root,'recipient'):null;
  // Reserve the legacy alias as an ordinary empty folder before Windows
  // starts its cache writer. Otherwise it may recreate a junction on exit.
  if(packageProfile)for(const dir of ['Local/Microsoft/Windows/INetCache/Content.IE5','Roaming','LocalLow/MCC/Config'])
    await fs.mkdir(path.join(packageProfile,'AppData',dir),{recursive:true});
  child=spawn(app,[],{windowsHide:true,stdio:packageProfile?['ignore','ignore','inherit']:'ignore',env:{...process.env,...(packageProfile?{USERPROFILE:packageProfile}:{}),GUILTY_SPARK_DATA_DIR:path.join(root,library),WEBVIEW2_USER_DATA_FOLDER:path.join(root,profile),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}${adapterFlags}`}});
  await finishStorage.trackProcess(child);
  await expect.poll(()=>child.exitCode===null?fetch(`http://127.0.0.1:${port}/json/version`).then(r=>r.ok,()=>false):true).toBe(true);
  if(child.exitCode!==null)throw Error('Desktop exited before WebView connection: '+child.exitCode);
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  try{await expect.poll(()=>pages().length).toBeGreaterThan(0);}
  catch(error){report.startupPages=await Promise.all(browser.contexts().flatMap(context=>context.pages()).map(async page=>({url:page.url(),title:await page.title().catch(()=>''),body:(await page.locator('body').innerText().catch(()=>'')).slice(0,1200)})));throw error;}
  main=pages()[0];main.on('pageerror',error=>report.errors.push(String(error)));
  await confirmQaAdapter(pages()[0],report);
  if(profilePreview){
    const windowMs=performance.now()-started;
    if(!report.previewProfile)report.previewProfile={appWindowMs:windowMs,conditions:'Fresh application/profile; OS file cache not cleared; same embedded app, source, settings and readiness checks',calls:[]};
    else(report.previewProfile.restarts??=[]).push({appWindowMs:windowMs,pid:child.pid});
  }
}
async function nextPage(before){let page;await expect.poll(()=>{page=pages().find(page=>!before.has(page));return !!page;}).toBe(true);page.on('pageerror',error=>report.errors.push(String(error)));page.on('close',()=>{(report.closedWindows??=[]).push({url:page.url(),completedCases:report.cases.length,at:new Date().toISOString()});});await expect(page.getByRole('button',{name:'Close window',exact:true})).toHaveCount(1);
  // WebView controls can mount while native construction is still applying its
  // saved placement. Wait for registration before testing a subsequent move.
  const label=await page.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  await expect.poll(async()=>(await invoke(page,'workspace_window_inventory')).some(window=>window.label===label)).toBe(true);
  return page;}
async function state(page,id){const status=await invoke(page,'read_workspace_history',{projectId:id});return {...status,project:status.history?.snapshots.find(s=>s.key===status.history.head.current)?.project};}
async function checkSignGroupShaders(zip,shaderFile){
  const info=JSON.parse(Buffer.from(zip['source.json']).toString('utf8'));
  expect(info.impactMaterial).toBeNull();
  expect(info.collisionImpacts).toEqual(['stone','ice']);
  expect(info.physicsTags).toHaveLength(2);
  expect(info.pending).not.toContain('physics material assignment');
  const jms=Buffer.from(zip['physics/base superhigh.jms']).toString().split(/\r?\n/);
  expect(Number(jms[8])).toBe(2);
  const shaderPath=path.join(root,shaderFile);
  for(const [index,impact] of ['stone','ice'].entries()){
    const material=jms[9+index*2];
    expect(material).toBe(info.collisionMaterialNames[index]);
    const tag='tags/shaders/'+material+'.shader_model';
    expect(info.physicsTags[index]).toBe(tag);
    await fs.writeFile(shaderPath,zip[tag],{flag:'wx'});
    try{
      const fields=await runOwned(path.resolve('tools/invader/invader-edit.exe'),
        ['-t',root,'-V','-G','base_map','-G','material_type',shaderFile],{windowsHide:true,timeout:15000});
      expect(fields.stdout.trim().replaceAll('\\','/').split(/\r?\n/)).toEqual(['matched',info.bitmapTag.slice(5),impact]);
    }finally{await fs.unlink(shaderPath);}
  }
}

async function checkZanzibarSign(main,dialog,retain=false,textureOnly=false){
  const timeout=30000;
  const placed=retain&&!textureOnly;
  await dialog.getByRole('button',{name:placed?/^Placements /:/^Tags /}).click({timeout});
  if(!placed)await dialog.getByLabel('Tag type').selectOption('rigid-models',{timeout});
  await dialog.getByLabel('Search this map').fill('no_swimming');
  const rows=dialog.locator('.edition-list button');
  const sign=placed?rows.filter({hasText:/Scenery 26 · no_swimming$/i}):
    rows.filter({has:main.locator('span').filter({hasText:/[\\/]no_swimming[\\/]no_swimming$/i})});
  await expect(sign).toHaveCount(1);
  await sign.click();
  const panel=dialog.getByRole('region',{name:'Model preview'});
  const action=name=>panel.getByRole('button',{name,exact:true});
  await action('Preview textured model').click();
  await expect(panel).toContainText('Image 1 of 5',{timeout});
  if(textureOnly){
    await action('Copy texture for CE').click();
    await expect(action('Clear copy')).toBeVisible();
    return;
  }
  const canvas=panel.locator('[aria-label="Textured model"] canvas');
  // Sample the presented WebView image, not a WebGL draw buffer which
  // may have been discarded. Keep the pixels in memory only.
  const sample=async()=>{
    const png=await canvas.screenshot({type:'png',timeout});
    return main.evaluate(async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),v=>v.charCodeAt(0));
      const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const out=document.createElement('canvas');out.width=image.width;out.height=image.height;
      const ctx=out.getContext('2d');ctx.drawImage(image,0,0);image.close();
      const data=ctx.getImageData(0,0,out.width,out.height).data;
      let gold=0;
      const colors=new Set();
      for(let i=0;i<data.length;i+=4){
        const r=data[i],g=data[i+1],b=data[i+2];
        if(r>200&&g>135&&g<225&&r>g+25&&b<120)gold++;
        colors.add((r>>4)*256+(g>>4)*16+(b>>4));
      }
      return {gold,colors:colors.size};
    },png.toString('base64'));
  };
  await expect.poll(async()=>(await sample()).colors,{timeout}).toBeGreaterThan(8);
  const before=await sample();
  await action('Show collision').click();
  await expect(panel).toContainText('24 triangles',{timeout});
  await expect.poll(async()=>(await sample()).gold,{timeout}).toBeGreaterThan(before.gold+10);
  const outlined=await sample();
  await action('Hide collision').click();
  await expect.poll(async()=>(await sample()).gold,{timeout}).toBeLessThan(before.gold+10);
  await action('Next image').click();
  await expect(panel).toContainText('Image 2 of 5',{timeout});
  const ceBitmap=await readExportPayload(main,action('Export CE bitmap tag'),'shader_e2df00c9_2.bitmap',true);
  expect(ceBitmap.toString('ascii',36,40)).toBe('bitm');
  const entry=ceBitmap.length-48;
  expect([4,6,12,20].map(offset=>ceBitmap.readUInt16BE(entry+offset))).toEqual([128,256,14,6]);
  const payload=ceBitmap.subarray(172,ceBitmap.length-112);
  expect(crypto.createHash('sha256').update(payload).digest('hex')).toBe('ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312');
  const imageLabel=await panel.locator('canvas[aria-label^="Image 2 of "]').getAttribute('aria-label');
  const zipName='h2_'+imageLabel.slice('Image 2 of '.length)+'_2_ce_source.zip';
  const {unzipSync}=await import('three/addons/libs/fflate.module.js');
  await panel.getByLabel('CE impact material').selectOption('metal_thin');
  const archive=unzipSync(await readExportPayload(main,action('Export Halo CE source ZIP'),zipName,true));
  const manifest=JSON.parse(Buffer.from(archive['source.json']).toString('utf8'));
  expect(manifest.bitmapTag).toBe('tags/bitmaps/'+manifest.renderMaterials[0]+'.bitmap');
  expect(Buffer.from(archive[manifest.bitmapTag]).equals(ceBitmap)).toBe(true);
  // Read the actual exported tag with the native kit independently of Spark's parser.
  const tagFile='sign_'+crypto.randomUUID().slice(0,8)+'.bitmap';
  const tagPath=path.join(root,tagFile);
  await fs.writeFile(tagPath,ceBitmap,{flag:'wx'});
  try{
    const editor=path.resolve('tools/invader/invader-edit.exe');
    const read=async(...args)=>(await runOwned(editor,['-t',root,...args,tagFile],
      {windowsHide:true,timeout:15000})).stdout.trim();
    expect(await read('-V')).toBe('matched');
    const fields=['width','height','format','mipmap_count'];
    const layout=async()=>(await read(...fields.flatMap(key=>['-G','bitmap_data[0].'+key]))).split(/\r?\n/);
    const expected=['128','256','dxt1','6'];
    expect(await layout()).toEqual(expected);
    // Force the kit to reserialize only the disposable copy, then compare every mip.
    const fade=Number(await read('-G','detail_fade_factor'))===0.25?0.5:0.25;
    await read('-S','detail_fade_factor',String(fade));
    expect(Number(await read('-G','detail_fade_factor'))).toBe(fade);
    expect(await read('-V')).toBe('matched');
    expect(await layout()).toEqual(expected);
    const revised=await fs.readFile(tagPath);
    expect(revised.readUInt32BE(112)).toBe(payload.length);
    expect(revised.subarray(172,172+payload.length).equals(payload)).toBe(true);
  }finally{await fs.unlink(tagPath);}
  expect(manifest.shaderTag).toBe('tags/shaders/'+manifest.renderMaterials[0]+'.shader_model');
  expect(manifest.impactMaterial).toBe('metal_thin');
  expect(manifest.physicsTags).toHaveLength(2);
  for(const name of manifest.physicsTags)expect(Buffer.from(archive[name]).equals(archive[manifest.shaderTag])).toBe(true);
  const shaderFile=tagFile.replace(/\.bitmap$/,'.shader_model');
  const shaderPath=path.join(root,shaderFile);
  await fs.writeFile(shaderPath,archive[manifest.shaderTag],{flag:'wx'});
  try{
    const fields=await runOwned(path.resolve('tools/invader/invader-edit.exe'),
      ['-t',root,'-V','-G','base_map','-G','material_type',shaderFile],{windowsHide:true,timeout:15000});
    expect(fields.stdout.trim().replaceAll('\\','/').split(/\r?\n/)).toEqual(['matched',manifest.bitmapTag.slice(5),'metal_thin']);
  }finally{await fs.unlink(shaderPath);}
  expect(Buffer.from(archive[manifest.texture]).subarray(128).equals(payload)).toBe(true);
  if(retain){
    await panel.getByText('Collision group materials',{exact:true}).click();
    await action('Show collision groups').click();
    await action('Group 2').click();
    await expect(panel).toContainText('Group 2 · 12 triangles',{timeout});
    await panel.getByLabel('Impact for group 2',{exact:true}).selectOption('ice');
    await action('Show all groups').click();
    await expect(panel).toContainText('24 triangles',{timeout});
    await panel.getByLabel('CE impact material').selectOption('');
    await panel.getByLabel('Fill unassigned groups').selectOption('stone');
    const first=panel.getByLabel('Impact for group 1',{exact:true});
    await expect(first).toHaveValue('stone');
    await expect(panel.getByLabel('Impact for group 2',{exact:true})).toHaveValue('ice');
    const grouped=unzipSync(await readExportPayload(main,action('Export Halo CE source ZIP'),zipName,true));
    await checkSignGroupShaders(grouped,shaderFile);
    // Restore the existing metal/ice fixture before the placement and revision checks.
    await first.selectOption('');
    await panel.getByLabel('CE impact material').selectOption('metal_thin');
  }
  let modelZip,modelObj;
  if(placed){
    const placement=panel.getByLabel('Placement for copy and export',{exact:true});
    await placement.selectOption('exact');
    modelObj=await readExportPayload(main,action('Save textured Spark OBJ with collision'),'h2_no_swimming_e2de00c8_dds.obj',true);
    await placement.selectOption('rotation');
    modelZip=await readExportPayload(main,action('Export ZIP with collision'),zipName.replace('_ce_source.zip','_collision.zip'),true);
    const metadata=JSON.parse(Buffer.from(unzipSync(modelZip)['source.json']).toString());
    expect(metadata.collision).toMatchObject({linkedInObj:true,groupOverrides:{1:'ice'}});
    expect(metadata.cePlacement.rotation[0]).toBeCloseTo(-1.36534,5);
    expect(metadata.cePlacement.position).toBeUndefined();
  }
  await action('Copy model, collision & texture for CE').click();
  await expect(panel).toContainText('Includes collision geometry',{timeout});
  await expect(panel).toContainText('_2.dds',{timeout});
  await expect(action('Clear copy')).toBeVisible();
  if(retain)return {modelZip,modelObj};
  await action('Clear copy').click();
  await action('Clear model').click();
  await expect(action('Clear model')).toHaveCount(0);
  await dialog.getByLabel('Tag type',{exact:true}).selectOption({value:''},{timeout});
  await expect(dialog.getByLabel('Search this map')).toHaveValue('');
  await dialog.getByRole('button',{name:/^Placements /}).click();
  step('Zanzibar sign preview, collision overlay, alternate bitmap and in-window copies',{before,outlined});
}
function step(name,data={}){report.cases.push({name,...data});console.log(JSON.stringify({passed:name}));}
async function storageSample(phase){
  const overview=await invoke(main,'storage_overview'),folders=[];
  for(const folder of overview.folders.filter(folder=>['Projects & preserved originals','Existing native jobs'].includes(folder.label))){
    folders.push(await invoke(main,'storage_measure_folder',{folderId:folder.id}));
  }
  const process=JSON.parse((await promisify(execFile)('pwsh.exe',['-NoProfile','-File',path.resolve('scripts/profile-process-tree.ps1'),'-RootProcessId',String(child.pid)],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout);
  const row={phase,folders,process,at:new Date().toISOString()};(report.storageSamples??=[]).push(row);await physicalSample(phase);return row;
}
async function physicalSample(phase){
  const meter=process.env.SPARK_LIFECYCLE_PHYSICAL_METER,directory=process.env.SPARK_LIFECYCLE_PHYSICAL_OUTPUT;
  if(!meter)return;
  if(!directory)throw Error('Physical meter requires a separate bounded evidence directory');
  await fs.mkdir(await assertQaOutputPath(path.resolve(directory),{reservationBytes:0}),{recursive:true});
  const output=path.join(path.resolve(directory),`${String(report.physicalSamples?.length??0).padStart(3,'0')}-${phase}.jsonl`);
  // Read-only scanner writes only its bounded evidence outside the measured run.
  await promisify(execFile)(path.resolve(meter),[root,output],{windowsHide:true,timeout:30000});
  const rows=(await fs.readFile(output,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  const measured=rows.find(row=>row.type==='root-summary');
  expect(measured.errors).toBe(0);
  (report.physicalSamples??=[]).push({phase,allocatedBytes:measured.uniqueAllocatedFileBytes,files:measured.files,at:new Date().toISOString(),evidence:output});
}
async function openProject(page,title){await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();await expect(page.locator('.runtime-dock-heading>span').first()).toHaveText(title);await expect(page.locator('.forge-viewport canvas')).toBeVisible();}
const panel=page=>page.getByRole('region',{name:'Inspector panel',exact:true});
const x=page=>panel(page).getByRole('spinbutton',{name:'Position X',exact:true}).first();
async function inspector(page,select=false){
  if(select){await openDrawer(page,'Build tools');await page.getByRole('region',{name:'Build tools panel',exact:true}).locator('.forge-tree-select').first().click();}
  if(!new URL(page.url()).searchParams.has('panel'))await openDrawer(page,'Inspector');
  await panel(page).getByRole('button',{name:'Properties',exact:true}).click();await expect(x(page)).toBeVisible();
}
async function setX(page,value){await x(page).fill(String(value));await x(page).press('Tab');}
async function acknowledged(page,id,value){await expect.poll(async()=>{const s=await state(page,id);return s.project?.quickForge.geometry[0]?.position[0];}).toBe(value);return state(page,id);}
// Exercise the installed file picker with actual H1A output. An isolated
// open triangle lies entirely on Room B's floor in Workshop coordinates.
async function checkToolOverlay(page,brush){
  const cwd=await finishStorage.createScratch('wrl-check');
  const models=path.join(cwd,'data/levels/qa/models');
  await fs.mkdir(models,{recursive:true});
  await fs.mkdir(path.join(cwd,'tags'));
  let jms="8200\n0\n1\nframe\n-1\n-1\n0\t0\t0\t1\n0\t0\t0\n1\n+sky\n<none>\n0\n1\n__unnamed\n3\n";
  for(const p of [[2600,100,0],[2900,100,0],[2600,400,0]])jms+="0\n"+p.join('\t')+"\n0\t0\t1\n-1\n0\n0\n0\n0\n";
  await fs.writeFile(path.join(models,'probe.jms'),jms+"1\n0\n0\n0\t1\t2\n",{flag:'wx'});
  const failure=await runOwned(path.join(process.env.SPARK_LOGIC_KIT,'tool.exe'),
    ['-data_dir','data','-tags_dir','tags','-game_root_dir','.','structure','levels\\qa','probe','true'],
    {cwd,windowsHide:true,timeout:20000}).catch(e=>e);
  expect((failure.stdout+failure.stderr).match(/edge #\d+ is open/ig)).toHaveLength(3);
  const diagnostics=page.locator('.forge-build-diagnostics').first();
  if(!await diagnostics.evaluate(el=>el.open))await diagnostics.locator(':scope > summary').click({timeout:5000});
  const top=page.getByRole('button',{name:'Maximize top',exact:true});
  if(await top.isVisible())await top.click({timeout:5000});
  const input=diagnostics.locator('input[accept=".wrl"]');
  await input.setInputFiles(path.join(models,'probe_errors.wrl'),{timeout:5000});
  const group=diagnostics.locator('details[aria-label="WRL source brush association"]');
  await group.locator('summary').click({timeout:6000});
  const inspect=group.getByRole('button',{name:'Inspect '+brush.name+' (3)',exact:true});
  await expect(inspect).toBeVisible({timeout:5000});
  const perspective=page.locator('.bsp-view canvas').first();
  const redPixels=async()=>{
    const pixels=await perspective.screenshot({timeout:6000});
    return page.evaluate(async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);image.close();
      const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let count=0;
      for(let i=0;i<data.length;i+=4)if(data[i]>135&&data[i]>data[i+1]*1.8&&data[i]>data[i+2]*1.8)count++;
      return count;
    },pixels.toString('base64'));
  };
  await expect(perspective).toBeVisible();
  await diagnostics.getByRole('button',{name:'Hide errors',exact:true}).click({timeout:5000});
  const hidden=await redPixels();
  await diagnostics.getByRole('button',{name:'Frame errors',exact:true}).click({timeout:5000});
  const framed=await redPixels();
  console.log('Workshop error pixels',JSON.stringify({hidden,framed}));
  expect(framed).toBeGreaterThan(hidden);
  await inspect.click();
  await expect(page.getByLabel('Volume name',{exact:true})).toHaveValue(brush.name,{timeout:7000});
  step('H1A open edges mapped to the named Workshop volume at 1/100 scale');
}
// Only the shared Forerunner QA player may seed an isolated Spark library.
// Never import checkpoints, global player settings or online identities.
async function reviewedActorChecker(engine){
  // Run Forerunner's existing checker in place. No runtime or tool files are installed by Spark.
  // Leftover Production's, LeftoverProductionsTeam/Project-Forerunner, 1f539c49e06ed94f883aec6d9af54614cdb02c04.
  const checker=path.resolve(engine,'../tools/forerunner_actor_check.py');
  const python=process.env.SPARK_QA_PYTHON;
  if(!python||!path.isAbsolute(python))throw Error('Select a local Python executable with SPARK_QA_PYTHON.');
  await fs.access(python);
  const bytes=await fs.readFile(checker,'utf8');
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  // Same author and repository, 05913608922126c5fd421a40cbb11aa136a5d898 adds local checkpoint parsing.
  if(digest!=='b0800d7f1119a31a27433b2f0bb54c9be81fcb223fa1bb2ad8aedefcd31acbc5'&&
    digest!=='37c25d4d653b4cecd28c8b86eb3a32f706e13a984e1c7be0c39bd4c389d5d008')
    throw Error('Review the changed Forerunner actor checker before using it.');
  return {checker,python,digest};
}

async function receiveSoloRevision(engine,revision){
  await chooseTool(main,'Online');
  const browse=async()=>main.getByRole('button',{name:'Browse games',exact:true}).click();
  await browse();
  await main.getByRole('button',{name:'Share this project’s build',exact:true}).click();
  const share=main.locator('section.map-export');
  await share.getByLabel('Map export runtime').selectOption('openCe');
  await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
  const zipFile=share.locator('code').filter({hasText:/\.zip$/});
  await expect(zipFile).toBeVisible({timeout:60000});
  const zip=(await zipFile.innerText()).trim();
  const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const archiveSha=await digest(zip);
  step('Created campaign mod ZIP '+archiveSha);
  await close(main,'save');await waitForQaExit(child);await browser.close();
  for(const dir of ['guest-library','guest-webview'])await finishStorage.createScratch(dir);
  await launchNative('guest-library','guest-webview');
  const boot=await invoke(main,'bootstrap');
  expect(boot.entries).toHaveLength(0);
  await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,preferredHalo:'openCe'}});
  const [received]=await invoke(main,'import_paths',{paths:[zip]});
  expect(received.project.id).not.toBe(revision.projectId);
  expect(received.inspection.sha256).toBe(revision.gameSha256);
  const {name,version,scenarioType}=received.inspection.header;
  expect({version,scenarioType}).toEqual({version:609,scenarioType:0});
  step('Fresh recipient library imported the same playable solo cache');
  const runtime=await finishStorage.createScratch('asset-runtime');
  await fs.mkdir(path.join(runtime,'maps'));
  const executable=path.basename(await companionExecutable(engine));
  for(const file of [executable,'SDL3.dll','openxr_loader.dll','maps/ui.map']){
    const dest=path.join(runtime,file),src=path.join(engine,file);
    await fs.copyFile(src,dest,fs.constants.COPYFILE_EXCL);
    expect(await digest(dest)).toBe(await digest(src));
  }
  const registration=await registerCePlaytest(runtime,executable,'recipient-solo');
  const profile=path.join(root,'guest-library','runtime-state',registration.id);
  await seedQaPlayer(root,engine,registration.id,'guest-library');
  await fs.writeFile(path.join(profile,'config.toml'),'[debug]\nhidden_window = true\nexit_after = 30.0\nupdate_answer = "never"\n[display]\nmode = "windowed"\nwindow_size = "640x480"\nmax_fps = 30\n[audio]\nenabled = false\n',{flag:'wx'});
  await main.reload();
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="'+received.project.id+'"]').click();
  await chooseTool(main,'Online');
  await browse();
  const panel=main.locator('details.compact-invitation').filter({hasText:'Shared map'});
  await panel.locator('summary').click();
  await panel.getByRole('button',{name:'Use open map',exact:true}).click();
  const install=panel.getByRole('button',{name:'Install campaign',exact:true});
  try{
    await install.click({timeout:15000});
    await expect(panel.getByText('Installed '+name+'.',{exact:false})).toBeVisible();
    const installed=path.join(runtime,'maps_ce',name+'.map');
    expect(await digest(installed)).toBe(revision.gameSha256);
    step('Shared map installed the exact cache in the recipient runtime');
    await panel.getByRole('button',{name:'Install & play',exact:true}).click();
    await expect(panel.getByText('Forerunner opened.',{exact:false})).toBeVisible();
    const log=()=>fs.readFile(path.join(profile,'logs','debug.txt'),'utf8').catch(()=>'');
    await expect.poll(log,{timeout:45000,intervals:[1000]}).toContain('spark-playtest-ready-v1 '+name+'@ce '+revision.gameSha256);
    expect(await digest(zip)).toBe(archiveSha);
    expect(await digest(installed)).toBe(revision.gameSha256);
    step('Recipient Install & play reached the shared revision first tick '+revision.gameSha256);
  }catch(error){
    const log=await fs.readFile(path.join(profile,'logs','debug.txt'),'utf8').catch(()=>'');
    throw Error((await panel.innerText())+' '+String(error).slice(0,500)+' '+log.split(/\r?\n/).filter(line=>/startup map|spark-playtest|failed to load/i.test(line)).slice(-6).join(' '));
  }finally{
    // Only the disposable runtime is launched with a bounded native exit.
    // Let it flush its logs before the scratch directory is sealed.
    const query="@(Get-Process -Name forerunner,halo -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq $env:SPARK_RECEIVER_EXE}).Count";
    await expect.poll(async()=> (await runOwned('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],{
      env:{...process.env,SPARK_RECEIVER_EXE:registration.executable},windowsHide:true,timeout:10000
    })).stdout.trim(),{timeout:55000,intervals:[3500]}).toBe('0');
  }
}
async function registerCePlaytest(runtime,executable,id){
  const ce=path.dirname(path.dirname(path.resolve(nativeMap)));
  const registration={id,runtimeId:'openCe',root:runtime,executable:path.join(runtime,executable),dataRoot:runtime,version:null,networkVersion:null};
  await invoke(main,'register_runtime',{registration:{id:'recipient-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
  return reviewRuntime(registration);
}
async function reviewRuntime(registration){
  await invoke(main,'register_runtime',{registration});
  const {executableSha256,dependencySha256,capabilities}=await invoke(main,'inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256:process.env.SPARK_QA_EXPECTED_RUNTIME});
  await invoke(main,'register_runtime',{registration:{...registration,reviewedCompanion:{executableSha256,dependencySha256,capabilities}}});
  return registration;
}
async function companionExecutable(engine){
  const file=path.join(engine,'forerunner.exe');
  try{await fs.access(file);return file;}
  catch(error){if(error.code!=='ENOENT')throw error;return path.join(engine,'halo.exe');}
}
// Only use complete item snapshots. Partial traces cannot prove absence.
// Runtime tags omit extensions and item coordinates are printed to 0.01 units.
function nativeItemFrames(log){
  const frames=[];
  let items=[];
  for(const line of log.split(/\r?\n/)){
    const m=line.match(/network test: item (\d+) (\d+) ([-.\d]+) ([-.\d]+) ([-.\d]+) (-?\d+) ([01]) (.+)$/);
    if(m){
      items.push({tick:+m[1],id:+m[2],pos:m.slice(3,6).map(Number),holder:+m[6],
        tag:m[8].trim().toLowerCase().replaceAll('\\','/').replace(/\.weapon$/,'')});
      continue;
    }
    const end=line.match(/network test: items (\d+) (\d+)/);
    if(!end)continue;
    const tick=+end[1];
    if(items.length!==+end[2]||items.some(i=>i.tick!==tick)||new Set(items.map(i=>i.id)).size!==items.length)
      throw Error('Incomplete item snapshot at tick '+tick);
    frames.push({tick,items});
    items=[];
  }
  if(items.length)throw Error('Truncated item snapshot');
  return frames;
}

function roundActors(log,role){
  const rows=[...log.matchAll(/network test: actor (\d+) (host|local|client) (\w+) (\w+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([01]) /g)]
    .filter(m=>role?m[2]===role:m[2]!=='client')
    .map(m=>({tick:+m[1],id:m[3],definition:m[4],pos:m.slice(5,8).map(Number),alive:+m[8]>0&&m[10]==='0'})).sort((a,b)=>a.tick-b.tick);
  const seen=new Map();
  for(const row of rows)if(row.alive){
    if(!seen.has(row.id))seen.set(row.id,row);
    seen.get(row.id).lastAliveTick=row.tick;
  }
  return [...seen.values()].map(row=>({...row,death:rows.find(r=>r.id===row.id&&r.tick>row.tick&&!r.alive)?.tick}));
}

function compareRoundPeers(matched,copies,release,peerRelease,late=false){
  // Both actor traces sample every three ticks. Item snapshots are once per
  // second, and local object indices need not match across peers.
  for(const [i,actor] of matched.entries()){
    assertion(Math.abs(copies[i].tick-actor.tick)).toBeLessThanOrEqual(3);
    assertion(Math.abs(copies[i].death-actor.death)).toBeLessThanOrEqual(3);
  }
  if(!late){
    assertion(Math.abs(release.first.tick-peerRelease.first.tick)).toBeLessThanOrEqual(30);
    assertion(Math.hypot(...release.first.pos.map((v,i)=>v-peerRelease.first.pos[i]))).toBeLessThan(0.25);
  }
}

// A later wave may reuse the same formation. Bind each spawn only inside
// its wave, then check the event against the last death in its group.
function matchRoundWaves(first,counts,positions){
  const total=counts.reduce((n,c)=>n+c,0);
  assertion(first).toHaveLength(total);
  assertion(positions).toHaveLength(total);
  const waves=[];
  let offset=0,cleared=0;
  for(const count of counts){
    const incoming=first.slice(offset,offset+count);
    const group=positions.slice(offset,offset+count).map(p=>incoming.find(r=>
      Math.hypot(p[0]-r.pos[0],p[1]-r.pos[1])<0.375&&Math.abs(p[2]-r.pos[2])<0.5));
    assertion(group.every(r=>r&&r.tick>cleared&&r.death>r.tick)).toBe(true);
    cleared=Math.max(...group.map(r=>r.death));
    offset+=count;
    waves.push(group);
  }
  assertion(new Set(waves.flat().map(r=>r.id)).size).toBe(total);
  return waves;
}

function checkRoundRelease(log,pickup,waves,clear){
  const final=waves[clear-1].reduce((a,b)=>a.death>b.death?a:b);
  return verifyWavePickup(log,pickup,[final,...waves.slice(clear).flat()]);
}

function verifyLatePickup(host,guest,hostRelease,remaining){
  const frames=nativeItemFrames(guest).filter(f=>f.tick>0&&f.items.length).sort((a,b)=>a.tick-b.tick);
  const drops=frames.map(f=>f.items.filter(i=>i.tag===hostRelease.first.tag));
  console.log('Late supply observations',JSON.stringify({samples:frames.length,first:frames[0]?.tick,drop:drops.find(d=>d.length),last:drops.at(-1)}));
  assertion(frames.length).toBeGreaterThan(1);
  assertion(drops.every(d=>d.length===1&&d[0].holder===-1)).toBe(true);
  assertion(new Set(drops.flat().map(i=>i.id)).size).toBe(1);
  const first=drops[0][0],last=frames.at(-1).tick;
  assertion(first.tick).toBeGreaterThan(hostRelease.first.tick);
  assertion(first.tick).toBeLessThan(remaining[0].tick);
  assertion(last).toBeGreaterThanOrEqual(Math.max(...remaining.map(m=>m.death)));
  // The weapon falls between release and connection. Compare the two views
  // on the same simulation ticks, including after the final enemy dies.
  const shared=new Map();
  for(const f of nativeItemFrames(host)){
    if(f.tick<first.tick||f.tick>last)continue;
    const items=f.items.filter(i=>i.tag===first.tag);
    assertion(items).toHaveLength(1);
    assertion(items[0]).toMatchObject({holder:-1,id:hostRelease.first.id});
    shared.set(f.tick,items[0]);
  }
  let maxDistance=0;
  for(const [drop] of drops){
    const reference=shared.get(drop.tick);
    assertion(reference).toBeDefined();
    const distance=Math.hypot(...reference.pos.map((v,i)=>v-drop.pos[i]));
    maxDistance=Math.max(maxDistance,distance);
    assertion(distance).toBeLessThan(0.25);
  }
  assertion(new Set(frames.map(f=>f.tick)).size).toBe(shared.size);
  return {pickup:hostRelease.pickup,first,last,hostAtJoin:shared.get(first.tick),ticks:shared.size,maxDistance};
}

function verifyRoomPeers(host,guest,matched,hostRelease,name,counts,positions,clear,late=false){
  if(late){
    const offset=counts.slice(0,clear).reduce((sum,count)=>sum+count,0);
    matched=matched.slice(offset);
    counts=counts.slice(clear);
    positions=positions.slice(offset);
  }
  const clients=roundActors(guest,'client');
  const playerFrames=log=>log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')&&l.includes(' player 0: (')&&l.includes(' player 1: ('))
    .map(line=>({tick:Number(line.match(/network test: tick (\d+)/)?.[1]),local:Number(line.match(/\| local ([01]) camera/)?.[1]),
      players:[...line.matchAll(/ player ([01]): \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\//g)].map(m=>({id:+m[1],x:+m[2],y:+m[3],hp:+m[5]}))}))
    .sort((a,b)=>a.tick-b.tick);
  const [a,b]=[host,guest].map(playerFrames);
  console.log('Co-op room observations',JSON.stringify({host:[a[0],a.at(-1)],guest:[b[0],b.at(-1)],clients:clients.slice(0,5)}));
  assertion(guest).toContain('renderer=bgfx-d3d11');
  assertion(guest.toLowerCase()).toContain(name.toLowerCase());
  const death=Math.max(...matched.map(m=>m.death));
  for(const frames of [a,b]){
    assertion(frames.length).toBeGreaterThan(1);
    assertion(frames[0].tick).toBeLessThan(matched[0].tick);
    assertion(frames.at(-1).tick).toBeGreaterThan(death);
    assertion(new Set(frames.map(f=>f.local)).size).toBe(1);
    assertion(frames.every(f=>f.players.length===2&&f.players.every(p=>p.hp>0))).toBe(true);
    if(late)assertion(frames[0].tick).toBeGreaterThan(hostRelease.first.tick);
    else for(const y of [3,4.5])assertion(frames[0].players.some(p=>Math.hypot(p.x+1,p.y-y)<0.3)).toBe(true);
  }
  assertion([a[0].local,b[0].local].sort()).toEqual([0,1]);
  if(late){
    const byTick=new Map(a.map(f=>[f.tick,f]));
    const paired=b.filter(f=>byTick.has(f.tick));
    const health=f=>f.players.map(p=>[p.id,p.hp]).sort((x,y)=>x[0]-y[0]);
    const samples=paired.map(f=>({tick:f.tick,host:health(byTick.get(f.tick)),guest:health(f)}));
    console.log('Paired body health',JSON.stringify({samples:samples.length,first:samples[0],last:samples.at(-1),
      disagreements:samples.filter(s=>JSON.stringify(s.host)!==JSON.stringify(s.guest)).map(s=>s.tick)}));
    assertion(samples[0].tick).toBeLessThan(matched[0].tick);
    assertion(samples.at(-1).tick).toBeGreaterThan(death);
    assertion(samples.at(-1).guest).toEqual(samples.at(-1).host);
  }
  const guestWaves=matchRoundWaves(clients,counts,positions);
  const copies=matched.map(actor=>{
    const copy=clients.find(c=>c.id===actor.id);
    assertion(copy?.definition).toBe(actor.definition);
    assertion(copy.death).toBeGreaterThan(copy.tick);
    assertion(Math.hypot(...copy.pos.map((v,i)=>v-actor.pos[i]))).toBeLessThan(0.375);
    return copy;
  });
  assertion(copies).toEqual(guestWaves.flat());
  const release=late?verifyLatePickup(host,guest,hostRelease,copies):checkRoundRelease(guest,hostRelease.pickup,guestWaves,clear);
  compareRoundPeers(matched,copies,hostRelease,release,late);
  return {host:a[0].local,guest:b[0].local,through:Math.min(a.at(-1).tick,b.at(-1).tick),copies,release};
}

function verifyWavePickup(log,pickup,matched,victory=false){
  const frames=nativeItemFrames(log);
  const tag=pickup.tag.toLowerCase().replace(/\.weapon$/,'');
  const grouped=pickup.grouped===true&&!victory;
  if(grouped)assertion(tag).toMatch(/^gs_assets_.*\/weapons\/needler\/needler$/);
  else assertion(tag).toBe(victory?'weapons/assault rifle/assault rifle':'weapons/shotgun/shotgun');
  const [lead,...reinforcements]=matched;
  const before=frames.filter(f=>f.tick>0&&f.tick<lead.death&&f.items.length);
  const all=frames.flatMap(f=>f.items.filter(i=>i.tag===tag)).sort((a,b)=>a.tick-b.tick);
  const drops=grouped?all.filter(i=>Math.hypot(i.pos[0]-pickup.position[0],i.pos[1]-pickup.position[1])<0.25):all;
  if(grouped){
    assertion(new Set(all.map(i=>i.id)).size).toBe(2);
    assertion(all[0].tick).toBeGreaterThanOrEqual(lead.death);
  }
  console.log('Supply trace',JSON.stringify({samples:frames.length,first:before[0]?.tick,lastBefore:before.at(-1)?.tick,
    release:drops[0],last:drops.at(-1)?.tick,lead,reinforcements}));
  assertion(before.length).toBeGreaterThan(0);
  assertion(before.at(-1).tick).toBeGreaterThanOrEqual(lead.tick-30);
  assertion(drops.length).toBeGreaterThan(0);
  const first=drops[0];
  assertion(first.tick).toBeGreaterThanOrEqual(lead.death);
  if(victory){
    // The native controller holds the cleared state for 60 ticks before victory.
    assertion(first.tick).toBeGreaterThanOrEqual(lead.death+57);
    assertion(first.tick).toBeLessThanOrEqual(lead.death+93);
  }else{
    assertion(reinforcements.length).toBeGreaterThan(0);
    assertion(first.tick).toBeLessThanOrEqual(Math.min(...reinforcements.map(r=>r.tick)));
  }
  assertion(first.holder).toBe(-1);
  assertion(Math.hypot(first.pos[0]-pickup.position[0],first.pos[1]-pickup.position[1])).toBeLessThan(0.25);
  assertion(Math.abs(first.pos[2]-pickup.position[2])).toBeLessThan(0.5);
  assertion(new Set(drops.map(i=>i.id)).size).toBe(1);
  assertion(drops.at(-1).tick).toBeGreaterThanOrEqual(Math.max(...matched.map(r=>r.death)));
  return {pickup,first,lastBefore:before.at(-1).tick,last:drops.at(-1).tick};
}

async function stageInstalledRuntime(engine,dir,hash){
  for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll','maps/ui.map']){
    const input=path.join(engine,name),target=path.join(dir,name);
    const expected=await hash(input);
    await fs.copyFile(input,target,fs.constants.COPYFILE_EXCL);
    assertion(await hash(target)).toBe(expected);
  }
}

async function verifyConvertedWeapon(context,run,installed,hash,receipt){
  const dir=path.join(context.directory,'converted'),logs=path.join(dir,'logs');
  const file=path.join(dir,'mcc_maps','bloodgulch.map');
  assertion(await hash(file)).toBe(receipt.copy);
  for(const folder of ['maps','logs','cache','saves'])await fs.mkdir(path.join(dir,folder));
  await stageInstalledRuntime(installed,dir,hash);
  const exe=path.join(dir,'forerunner.exe'),runtime=await hash(exe);
  await context.beginRendering('large');
  const sample=await windowsResources([dir],context.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  const env=privateCaptureEnv(dir,'d3d11','mcc_maps\\bloodgulch:slayer','',logs,true);
  for(const key of Object.keys(env))if(key.startsWith('HALO_PATHTRACE_'))delete env[key];
  Object.assign(env,{HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_NET_COOP_PUBLIC:'false',
    HALO_NET_LIST_GAMES:'false',HALO_NETWORK_TEST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_DISPLAY_MODE:'windowed',HALO_NETWORK_TEST_ITEMS:'1',HALO_SCREENSHOT_LIMIT:'2'});
  const trace=path.join(logs,'session.log'),stream=await fs.open(trace,'wx');
  try{
    await run(exe,[],{...context,deadlineSeconds:48},{cwd:dir,env,stdio:['ignore',stream.fd,stream.fd]});
  }finally{
    await stream.close();
    assertion(await hash(file)).toBe(receipt.copy);
    assertion(await hash(path.join(installed,'forerunner.exe'))).toBe(runtime);
    console.log('Converted map session',runtime,(await fs.readFile(trace,'utf8')).split(/\r?\n/)
      .filter(l=>/renderer=|failed|error|network test: tick|bloodgulch/i.test(l)).slice(-6).map(l=>l.slice(0,168)));
  }
  const debug=await fs.readFile(path.join(logs,'debug.txt'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
  const stdout=await fs.readFile(trace,'utf8'),log=stdout+'\n'+debug;
  assertion(log).toContain('renderer=bgfx-d3d11');
  const snapshots=nativeItemFrames(stdout.includes('network test: items ')?stdout:debug);
  const items=snapshots.flatMap(f=>f.items),changed=items.filter(i=>i.tag===receipt.to);
  console.log('Converted item paths',snapshots.length,[...new Set(items.map(i=>i.tag))].slice(0,25));
  assertion(items.some(i=>i.tag===receipt.from)).toBe(false);
  assertion(new Set(changed.map(i=>i.tick)).size).toBeGreaterThan(1);
  const positions=[...log.matchAll(/network test: tick (\d+) player 0: \(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\//g)]
    .filter(m=>+m[5]>0).map(m=>({tick:+m[1],pos:m.slice(2,5).map(Number)})).sort((a,b)=>a.tick-b.tick);
  assertion(positions.length).toBeGreaterThan(1);
  const moved=Math.max(...positions.map(p=>Math.hypot(p.pos[0]-positions[0].pos[0],p.pos[1]-positions[0].pos[1])));
  assertion(moved).toBeGreaterThan(.5);
  const frame=path.join(logs,'frame00180.bmp'),bmp=await fs.readFile(frame);
  assertion(bmp.toString('ascii',0,2)).toBe('BM');
  assertion([bmp.readInt32LE(18),Math.abs(bmp.readInt32LE(22)),bmp.readUInt16LE(28)]).toEqual([640,480,32]);
  const offset=bmp.readUInt32LE(10),colors=new Set();
  assertion(bmp.length).toBe(offset+640*480*4);
  for(let y=120;y<360;y+=4)for(let x=100;x<540;x+=4)colors.add(bmp.readUInt32LE(offset+(640*y+x)*4)&0xffffff);
  assertion(colors.size).toBeGreaterThan(32);
  console.log('Converted weapon in play',JSON.stringify({runtime,copy:receipt.copy,first:changed[0],last:changed.at(-1),
    snapshots:snapshots.length,spawn:positions[0],final:positions.at(-1),moved,frame:await hash(frame),colors:colors.size}));
}

// One guarded installed run. Only the verified map and mode leave the editor
// fixture, and only for a private game under the same disposable workspace.
async function verifyNativeRound(context,run,app,sha,engine,hash,suite){
  const door=suite==='survival-door';
  const revise=suite==='survival-revision';
  const sets=suite==='survival-sets',timeout=door||revise||suite==='survival-timeout';
  const late=suite==='survival-wave-join';
  const midPreset=late||suite==='survival-wave-edit',paired=midPreset||suite==='survival-shader-coop';
  const recovery=suite==='survival-materials',carry=suite==='survival-shader-coop'||suite==='survival-shader',transfer=recovery||carry||suite==='survival-room';
  const workingStart=suite==='survival-working-start';
  const move=suite==='firefight-room-play',survival=midPreset||transfer||sets||timeout||workingStart||suite==='survival-supplies';
  const expectedMode=survival?'zombieSurvival':'firefight';
  const kit=path.resolve(process.env.SPARK_DIRECT_PLAY_HEK||'D:/Games/SteamLibrary/steamapps/common/HCEEK');
  const output=path.join(context.directory,'ff'),dir=path.join(context.directory,'round');
  const manual=move&&context.env.SPARK_QA_ROUND_ZIP==='manual';
  const story=move&&context.env.SPARK_QA_ROUND_ZIP==='mission';
  const separate=manual||story;
  const files=separate?await fs.mkdtemp(path.join(context.directory,'prepared-')):path.join(dir,'mcc_maps'),logs=path.join(dir,'logs');
  await fs.mkdir(dir);
  for(const folder of ['maps','mcc_maps','logs','cache','saves'])await fs.mkdir(path.join(dir,folder));
  const exe=path.join(dir,'forerunner.exe');
  await stageInstalledRuntime(engine,dir,hash);
  const runtime=await hash(exe);
  await context.beginRendering('editor');
  const env={...context.env};
  if(Object.keys(env).some(key=>key.startsWith('SPARK_NATIVE_')&&env[key]))throw Error('Use an isolated round without other native fixture settings');
  Object.assign(env,{SPARK_NATIVE_MODE_CREATOR:'1',SPARK_NATIVE_FIREFIGHT_FACING:'1',
    SPARK_PRIVATE_MODE_HANDOFF:files});
  if(move)Object.assign(env,{SPARK_NATIVE_WAVE_ZONES:'1',SPARK_NATIVE_MOVE_ROUND:'1'});
  else Object.assign(env,{SPARK_NATIVE_WAVE_PICKUP:'1',SPARK_NATIVE_ZOMBIE_AUTHORING:survival?'1':'0'});
  if(transfer)env.SPARK_NATIVE_ROOM_TRANSFER='1';
  const groupWeapon=process.env.SPARK_QA_ROOM_WEAPON==='1';
  const pasteWeapon=process.env.SPARK_QA_ROOM_WEAPON==='paste';
  if(groupWeapon||pasteWeapon){
    assertion(suite).toBe('survival-shader-coop');
    env.SPARK_NATIVE_ROOM_WEAPON=pasteWeapon?'paste':'1';
  }
  if(paired)env.SPARK_NATIVE_ROOM_PAIR='1';
  if(midPreset)env.SPARK_NATIVE_WAVE_PRESET='middle';
  if(late)env.SPARK_NATIVE_LATE_JOIN='1';
  if(recovery||carry)env.SPARK_NATIVE_ROOM_SURFACE=carry?'carry':'1';
  if(workingStart)env.SPARK_NATIVE_WORKING_START='1';
  if(move&&env.SPARK_QA_ROUND_ZIP==='1')env.SPARK_NATIVE_EXPORT_ROUND='1';
  if(manual)env.SPARK_NATIVE_MANUAL_ZIP='1';
  if(story)Object.assign(env,{SPARK_NATIVE_BLACK_ECHO_REVIEW:'1',SPARK_NATIVE_BLACK_ECHO_INTRO_REVIEW:'1',
    SPARK_NATIVE_BLACK_ECHO_SCENE_REVIEW:'1',SPARK_NATIVE_STORY_ZIP:'1'});
  if(sets)env.SPARK_NATIVE_SURVIVAL_SETS='1';
  if(timeout)env.SPARK_NATIVE_SURVIVAL_TIMEOUT='1';
  if(revise)env.SPARK_NATIVE_REVISE_LIMIT='1';
  let report;
  try{
    await run(process.execPath,['scripts/test-firefight-native.mjs',app,output,kit,path.join(kit,'HCEEK.7z'),path.resolve('tools/invader')],context,{env});
  }finally{
    const text=await fs.readFile(path.join(output,'acceptance.json'),'utf8').catch(()=>null);
    if(text){
      report=JSON.parse(text);
      if(!report.complete)console.log('Round build stopped',report.nativeBlackEcho?.stage,report.error?.slice(0,650),report.stack?.slice(-500),report.nativeBuild?.blockers);
    }
  }
  assertion(report).toMatchObject({complete:true,appSha256:sha,savedRestart:true,
    ...(move?{zoneRouting:{roomMove:true,undoRedo:true}}:{survivalConnection:{saveReopen:true,nativeReadback:true}}),
    nativeBuild:{status:'validated'},sourcePreparation:{originalInputsUnchanged:true},staleConfig:{blocked:true,noCompilerStarted:true,previousGoodMapUnchanged:true}});
  assertion(await hash(app)).toBe(sha);
  const {nativeCounts,cacheSha256,nativePositions,nativeFacings}=report.independentReadback;
  const {mode,receiptSha256}=report.modeExport;
  if(env.SPARK_NATIVE_EXPORT_ROUND==='1'){
    assertion(report.scriptExports).toMatchObject({zipCompiled:true,parent:report.nativeBuild.build.sha256,copy:cacheSha256});
    console.log('Compiled ZIP',JSON.stringify(report.scriptExports));
  }
  if(workingStart){
    assertion(report.workingStart).toMatchObject({initial:[-1,3,0.1],revised:[-2.5,3,0.1],compiledStart:[-2.5,3,0.1],
      parent:report.nativeBuild.build.sha256,copy:cacheSha256});
    assertion(cacheSha256).not.toBe(report.workingStart.parent);
  }
  assertion(mode).toMatchObject({cacheSha256,mode:expectedMode,cacheVersion:13,scenarioType:0});
  assertion(nativeCounts).toEqual(midPreset?[1,2,1,2,2]:sets?[1]:[1,2]);
  const clear=midPreset?4:1;
  if(midPreset){
    assertion(report.midPreset.undoRedo).toBe(true);
    const [insert,replace]=report.midPreset.stages;
    assertion(insert).toMatchObject({clear:3,counts:[1,2,1,2]});
    assertion(replace).toMatchObject({clear,counts:nativeCounts,script:report.preparation.sourceSha256});
    assertion(insert.script).not.toBe(replace.script);
    assertion(report.survivalConnection.links.map(r=>r.event)).toEqual(Array(2).fill({kind:'waveCleared',wave:clear}));
  }
  if(paired)assertion(report.playerStarts).toEqual([[-1,3,0.1],[-1,4.5,0.1]]);
  if(transfer){
    assertion(report.roomTransfer).toMatchObject({undoRedo:true,reopened:true,sourceUnchanged:true});
    assertion(report.roomTransfer.source).not.toBe(report.roomTransfer.destination);
    if(recovery){
      assertion(report.recovery).toMatchObject({cancelled:true,retried:true,originalVerified:true,
        replacement:'levels/test/tutorial/shaders/example_tutorial_metal_floor'});
      assertion(report.recovery.compiled).toBeGreaterThan(0);
      console.log('Recovered material',JSON.stringify(report.recovery));
    }else if(carry){
      assertion(report.recovery.originalVerified).toBe(true);
      assertion(report.recovery.importedShader).toMatch(/^gs_assets_/);
      assertion(report.recovery.compiled).toBeGreaterThanOrEqual(2);
      console.log('Transferred material',JSON.stringify(report.recovery));
    }
    assertion(report.survivalConnection.links.map(r=>r.event)).toEqual(Array(groupWeapon?3:2).fill({kind:'waveCleared',wave:1}));
  }
  const names=await fs.readdir(files);
  assertion(names).toHaveLength(2);
  assertion(names).toContain(mode.fileName);
  const metadata=names.find(name=>name.endsWith('.json'));
  assertion(metadata).toBeTruthy();
  const map=path.join(files,mode.fileName);
  const intact=async()=>{
    assertion(await hash(map)).toBe(cacheSha256);
    assertion(await hash(path.join(files,metadata))).toBe(receiptSha256);
    assertion(await hash(exe)).toBe(runtime);
  };
  await intact();
  const proof={suite,runtime,cacheSha256,receiptSha256,source:move?report.roomSourceSha256:report.preparation.sourceSha256,nativePositions,nativeFacings};
  let pickup,reward;
  if(!move){
    assertion(report.survivalConnection.pickups).toHaveLength(sets||groupWeapon?2:1);
    [pickup,reward]=report.survivalConnection.pickups;
    if(pasteWeapon){
      assertion(report.clipboardReward).toEqual({cancelled:true,undoRedo:true,source:'weapons/pistol/pistol',target:'weapons/shotgun/shotgun',position:[2,-3,.2]});
      report.clipboardReward.position.forEach((value,axis)=>assertion(pickup.position[axis]).toBeCloseTo(value,4));
      proof.clipboardReward=report.clipboardReward;
    }
    if(groupWeapon){
      assertion(report.groupWeapon.undoRedo).toBe(true);
      const tag=report.groupWeapon.nativePath.replaceAll('\\','/')+'.weapon';
      assertion(tag).toMatch(/^gs_assets_.*\/weapons\/needler\/needler\.weapon$/);
      assertion(pickup.name).not.toBe(reward.name);
      assertion(pickup.position).not.toEqual(reward.position);
      for(const row of [pickup,reward])assertion(row).toMatchObject({startsHidden:true,tag});
      pickup={...pickup,grouped:true};
      reward={...reward,grouped:true};
      proof.groupWeapon=report.groupWeapon;
    }else assertion(pickup).toMatchObject({startsHidden:true,tag:'weapons/shotgun/shotgun.weapon'});
    if(timeout){
      if(revise){
        assertion(report.limitChanges.map(r=>r.ms)).toEqual([3000,7000,5000]);
        assertion(new Set(report.limitChanges.map(r=>r.sha256)).size).toBe(3);
        assertion(report.limitChanges.at(-1).sha256).toBe(proof.source);
        console.log('Prepared revisions',JSON.stringify(report.limitChanges));
      }
      assertion(report.survivalConnection.doorPosition).toEqual([0,3,0]);
      assertion(report.survivalConnection.connection.event).toEqual({kind:'survivalEnded',victory:false});
      assertion(report.survivalConnection.links.map(r=>r.event)).toEqual([{kind:'waveCleared',wave:1}]);
    }else if(sets){
      assertion(reward).toMatchObject({startsHidden:true,tag:'weapons/assault rifle/assault rifle.weapon'});
      assertion(report.survivalConnection.connection.event).toEqual({kind:'survivalEnded',victory:true});
      assertion(report.survivalConnection.links.map(r=>r.event)).toEqual(Array(2).fill({kind:'waveCleared',round:3,wave:1}));
    }else assertion(report.survivalConnection.connection.event).toEqual({kind:'waveCleared',wave:clear});
  }
  console.log('Native round export',JSON.stringify({...proof,pickup,reward}));
  await context.beginRendering('large');
  const sample=await windowsResources([dir],context.commandGuard);
  const clients=paired?2:1;
  intensivePressure(sample,true,0,true,clients*capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+clients*2550)throw Error('Insufficient room for the selected campaign clients');
  if(story)assertion(report.nativeBlackEcho).toMatchObject({complete:true,undoRedo:true,saveRestart:true,storyZip:{matchesIndependentHud:true}});
  const build=story?report.nativeBlackEchoBuild:report.nativeBuild;
  const name=story?path.win32.basename(build.sources.scenarioPath):path.basename(mode.fileName,'.map');
  let zipMap,zipHash;
  if(separate){
    const {nativeTagPath}=await import('./native-standalone-baseline.mjs');
    const {unzipSync}=await import('three/addons/libs/fflate.module.js');
    const archive=path.join(output,story?'mission.zip':'manual.zip'),zip=unzipSync(await fs.readFile(archive));
    const meta=JSON.parse(Buffer.from(zip['READ_ME_FIRST.json']).toString('utf8'));
    if(story){
      assertion(await hash(archive)).toBe(report.nativeBlackEcho.storyZip.sha256);
      assertion(meta).toMatchObject({activation:'mission',startCommand:'(wake gs_mission)'});
      assertion(meta.campaignEventsOnLoad).toBe(true);
      assertion([...meta.sourceFiles].sort()).toEqual(['gs_bootstrap.hsc','gs_logic.hsc','gs_mission.hsc']);
    }else assertion(meta).toMatchObject({activation:'none',startCommand:null,sourceFiles:['gs_firefight.hsc']});
    const sources=build.sources,relative=nativeTagPath(sources.scenarioPath+'.scenario');
    const scenario=relative.slice(0,-9).replaceAll('/','\\');
    assertion(path.win32.basename(scenario)).toBe(name);
    const staging=path.join(context.directory,'zip-stage');
    const origin=await fs.realpath(path.join(sources.directory,'tags'));
    const owned=await fs.realpath(path.join(output,'library','jobs',build.build.id));
    assertion(origin.startsWith(owned+path.sep)).toBe(true);
    const tags=path.join(staging,'tags'),scripts=path.join(staging,'zip-data',path.dirname(relative),'scripts');
    await fs.mkdir(scripts,{recursive:true});
    await fs.mkdir(path.join(staging,'maps'));
    for(const file of meta.sourceFiles){
      const body=zip[meta.scriptDirectory+'/'+file];
      if(!story)assertion(crypto.createHash('sha256').update(body).digest('hex')).toBe(report.scriptExports.bodySha256);
      await fs.writeFile(path.join(scripts,file),body,{flag:'wx'});
    }
    await fs.cp(origin,tags,{recursive:true,errorOnExist:true,force:false,filter:async p=>{
      if((await fs.lstat(p)).isSymbolicLink())throw Error('Unexpected link in private tags');
      return true;
    }});
    const compiler=path.join(kit,'tool.exe'),toolHash=await hash(compiler);
    assertion(toolHash).toBe('c492789e96dbe845891e0c0973bfb526a21230f570559e6f9fb695b8d2ca0afa');
    const invader=tool=>path.resolve('tools/invader/invader-'+tool+'.exe');
    await run(invader('script'),['-t','tags','-d','zip-data','-E','-g','mcc-cea',scenario],context,{cwd:staging});
    // H1A must retain the compiled scenario, not compile the ZIP a second time.
    await fs.mkdir(path.join(staging,'data'));
    await run(compiler,['-data_dir','data','-tags_dir','tags','-game_root_dir','.','build-cache-file',scenario,'classic','none'],context,{cwd:staging});
    assertion(await hash(compiler)).toBe(toolHash);
    const built=path.join(staging,'maps',name+'.map');
    zipHash=await hash(built);
    assertion(zipHash).not.toBe(build.build.sha256);
    const readback=path.join(staging,'readback');
    await fs.mkdir(readback);
    await run(invader('extract'),['-s',relative,'-t',readback,built],context,{cwd:staging});
    const namesFile=path.join(staging,'scripts.txt'),out=await fs.open(namesFile,'wx');
    try{await run(invader('edit'),['-t',readback,...(story?campaignProfileArgs:[]),'-G','scripts[*].name','-G','scripts[*].script_type','-G','encounters[*].name',relative],context,{cwd:staging,stdio:['ignore',out.fd,'inherit']});}
    finally{await out.close();}
    const compiled=await fs.readFile(namesFile,'utf8');
    const lines=compiled.split(/\r?\n/);
    if(story){
      assertion(report.nativeBlackEcho.revisedLoadout).toBeTruthy();
      const profile=checkCampaignProfile(lines,report.nativeBlackEcho.revisedLoadout);
      assertion(profile).toEqual(report.nativeBlackEcho.compiledLoadout);
      assertion(lines.filter(l=>l==='startup')).toHaveLength(2);
      for(const id of ['gs_mission','gs_bootstrap','gs_logic_init','be_marines'])assertion(lines.filter(l=>l===id)).toHaveLength(1);
      assertion(lines).not.toContain('gs_mission_bootstrap');
    }else{
      for(const id of ['gs_firefight','gs_ff_reset','gs_w01_g01','gs_w02_g01','continuous'])assertion(lines).toContain(id);
      assertion(compiled).not.toMatch(/startup|bootstrap/i);
    }
    const folder=path.join(dir,'mcc_maps');
    zipMap=path.join(folder,name+'.map');
    await fs.copyFile(built,zipMap,fs.constants.COPYFILE_EXCL);
    assertion(await hash(zipMap)).toBe(zipHash);
    console.log(story?'Mission ZIP readback':'Manual ZIP readback',JSON.stringify({zip:await hash(archive),zipHash,compiled}));
  }
  const game=privateCaptureEnv(dir,'d3d11','mcc_maps\\'+name+':coop','',logs,true);
  for(const key of Object.keys(game))if(key.startsWith('HALO_PATHTRACE_'))delete game[key];
  Object.assign(game,{HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_NET_COOP_PUBLIC:'false',
    HALO_NET_LIST_GAMES:'false',HALO_NETWORK_TEST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_DISPLAY_MODE:'windowed',HALO_TEST_INPUT:'',HALO_NETWORK_TEST_AIM_AI:'1',
    HALO_NETWORK_TEST_ACTORS:'0.1',HALO_NETWORK_TEST_SHOOT:'0',HALO_NETWORK_TEST_KILL:'0',
    HALO_NETWORK_TEST_LOCAL_PLAYERS:'1',HALO_EXIT_AFTER:'24',HALO_SCREENSHOT_LIMIT:'2'});
  if(story)Object.assign(game,{HALO_NETWORK_TEST_AIM_AI:'0',HALO_EXIT_AFTER:'32'});
  if(!move)game.HALO_NETWORK_TEST_ITEMS='1';
  if(sets)game.HALO_EXIT_AFTER='31';
  if(timeout){
    // Forerunner ignores keys held over the menu-to-game transition until
    // released. Re-press forward every other second through the crossing.
    Object.assign(game,{HALO_NETWORK_TEST_AIM_AI:'0',HALO_EXIT_AFTER:door?'29':'19',HALO_VIRTUAL_GAMEPADS:'1',
      HALO_TEST_INPUT:'menu:'+(door?[...Array(7).fill('wait,hold:W'),...Array(7).fill('wait,hold:S')]:Array(10).fill('wait,hold:W')).join(',')});
  }
  async function launch(file,args,env=game,cwd=dir){
    const target=path.join(logs,file),stream=await fs.open(target,'wx');
    const diagnostics=await fs.open(target+'.stderr','wx');
    try{await run(path.join(cwd,'forerunner.exe'),args,{...context,deadlineSeconds:late?105:paired?64:48},{cwd,env,stdio:['ignore',stream.fd,diagnostics.fd]});}
    finally{
      await Promise.all([stream.close(),diagnostics.close()]);
      const tail=await fs.readFile(target+'.stderr','utf8');
      console.log(file,tail.split(/\r?\n/).filter(line=>/relay_sweep|firefight|error|failed|network test: tick|renderer=/.test(line)).slice(-8).map(l=>l.slice(0,180)));
    }
    return fs.readFile(target,'utf8');
  }
  if(!separate){
    const check=JSON.parse(await launch('check.log',['--spark-check-map',path.relative(dir,map)]));
    console.log('Forerunner map admission',check);
    assertion(check).toMatchObject({mode:expectedMode,cacheVersion:13,scenarioType:0});
  }
  async function readSession(trace,file,env){
    return trace+'\n'+await fs.readFile(path.join(logs,file+'.stderr'),'utf8')+'\n'+
      await fs.readFile(path.join(env.HALO_LOG_ROOT,'debug.txt'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
  }
  let guestLog,trace;
  if(paired){
    const guest=path.join(context.directory,'round-guest');
    await fs.mkdir(guest);
    for(const folder of ['logs','cache','saves'])await fs.mkdir(path.join(guest,folder));
    // System Link briefly selects the stock lobby level before applying
    // the authored MCC scenario. Keep it private and verify both copies.
    const stock=path.join(engine,'maps','carousel.map'),lobby=path.join(dir,'maps','carousel.map');
    const stockHash=await hash(stock);
    await fs.copyFile(stock,lobby,fs.constants.COPYFILE_EXCL);
    assertion(await hash(lobby)).toBe(stockHash);
    for(const file of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
      const source=path.join(dir,file),target=path.join(guest,file);
      await fs.copyFile(source,target,fs.constants.COPYFILE_EXCL);
      assertion(await hash(target)).toBe(await hash(source));
    }
    // Each process owns its profile, logs and cache. Both consume the exact
    // same checked private file set. Never advertise or fetch a missing map.
    Object.assign(game,{HALO_NETWORK_TEST:'host:mcc_maps\\'+name+':coop',HALO_NET_BROADCAST:'127.0.0.232',
      HALO_NET_MAP_DOWNLOADS:'never',HALO_NET_MAP_DOWNLOADS_FROM_HOST:'off',
      HALO_NET_COOP_ENEMIES_MODE:'none',HALO_NETWORK_TEST_START:late?'5':'12',HALO_EXIT_AFTER:late?'90':'46'});
    const join={...game,HALO_NETWORK_TEST:'direct:127.0.0.231:5150',HALO_NET_ADDRESS:'127.0.0.232',HALO_NET_BROADCAST:'127.0.0.231',
      HALO_SAVE_ROOT:path.join(guest,'saves'),HALO_CACHE_ROOT:path.join(guest,'cache'),HALO_CONFIG_FILE:path.join(guest,'config.toml'),
      HALO_SCREENSHOT_DIR:path.join(guest,'logs'),HALO_LOG_ROOT:path.join(guest,'logs')};
    const hostSession=launch('session.log',[]);
    let ended=false;
    hostSession.then(()=>{ended=true;},()=>{ended=true;});
    async function startGuest(){
      if(late){
        // Trigger a real mid-session connection from a host observation.
        // Windows may defer file change notifications until the handle closes.
        const limit=Date.now()+79000;
        let cue;
        while(!ended&&Date.now()<limit){
          await new Promise(resolve=>setTimeout(resolve,1000));
          const stream=await fs.readFile(path.join(logs,'session.log.stderr'),'utf8')
            .catch(e=>{if(e.code==='ENOENT')return '';throw e;});
          cue=stream.replaceAll('\\','/').match(/network test: item (\d+) \d+ [-.\d]+ [-.\d]+ [-.\d]+ -1 [01] weapons\/shotgun\/shotgun\b/i);
          if(cue)break;
        }
        if(!cue||ended)throw Error('No live shotgun release to start the late guest');
        console.log('Launching guest after host shotgun sample',cue[1]);
        join.HALO_EXIT_AFTER='24';
      }
      return launch('guest.log',[],join,guest);
    }
    const peers=await Promise.allSettled([hostSession,startGuest()]);
    await intact();
    for(const file of [stock,lobby])assertion(await hash(file)).toBe(stockHash);
    assertion(await hash(path.join(guest,'forerunner.exe'))).toBe(runtime);
    for(const peer of peers)if(peer.status==='rejected')throw peer.reason;
    guestLog=await readSession(peers[1].value,'guest.log',join);
    trace=peers[0].value;
  }else trace=await launch('session.log',[]);
  await intact();
  const log=await readSession(trace,'session.log',game);
  if(paired)for(const [role,text] of [['host',log],['guest',guestLog]]){
    const events=[...new Set(text.split(/\r?\n/).filter(l=>!l.includes('network test: tick ')&&/hosting |direct target|lobby|joining|connecting|refused|reject|map missing|network test: (host status|starting|join|error|cannot)|firefight|survival_supply_gate|disconnected|connection lost/i.test(l)))];
    console.log('Round lobby',role,JSON.stringify(events.slice(-22).map(l=>l.slice(0,200))));
    if(!text.includes('network test: tick '))console.log('No gameplay samples for',role);
  }
  const first=roundActors(log,paired?'host':null);
  console.log('Live starts',JSON.stringify(first.slice(0,6)),log.split(/\r?\n/).filter(l=>/director disabled|relay_sweep|renderer=/.test(l)).slice(0,6));
  assertion(log.includes('renderer=bgfx-d3d11')).toBe(true);
  assertion(log.toLowerCase().includes(name.toLowerCase())).toBe(true);
  if(story){
    assertion(await hash(zipMap)).toBe(zipHash);
    assertion(log.replaceAll('/','\\')).toContain('loaded mcc_maps\\'+name);
    console.log('Mission observations',log.split(/\r?\n/).filter(l=>/objective complete|be_marines|gs_mission|script error/i.test(l)).slice(0,12));
    assertion(first).toHaveLength(2);
    for(const actor of first)assertion(Math.hypot(actor.pos[0]+4,actor.pos[1]+2)).toBeLessThan(1.5);
    console.log('Mission rescue started',JSON.stringify({runtime,zipHash,first}));
    return;
  }
  assertion(/authored script (gs_firefight|gs_ff_reset|gs_ff_bootstrap) found; built-in director disabled/.test(log)).toBe(true);
  if(manual){
    assertion(await hash(zipMap)).toBe(zipHash);
    assertion(log.replaceAll('/','\\')).toContain('loaded mcc_maps\\'+name);
    const ticks=[...log.matchAll(/network test: tick (\d+) player 0: .*? h([\d.]+)\//g)].filter(m=>+m[2]>0).map(m=>+m[1]);
    assertion(Math.min(...ticks)).toBeLessThanOrEqual(60);
    assertion(Math.max(...ticks)).toBeGreaterThanOrEqual(360);
    assertion(log).not.toMatch(/network test: actor \d+ /);
    console.log('Manual round inactive',JSON.stringify({runtime,zipHash,samples:ticks.length,last:Math.max(...ticks)}));
    return;
  }
  if(workingStart){
    const start=[...log.matchAll(/network test: tick (\d+) player 0: \(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\//g)]
      .map(m=>({tick:+m[1],x:+m[2],y:+m[3],z:+m[4],health:+m[5]})).filter(p=>p.health>0).sort((a,b)=>a.tick-b.tick)[0];
    console.log('Runtime start',JSON.stringify({start,...report.workingStart}));
    assertion(start).toBeDefined();
    assertion(start.tick).toBeLessThanOrEqual(60);
    const [x,y,z]=report.workingStart.compiledStart;
    assertion(Math.hypot(start.x-x,start.y-y)).toBeLessThan(0.15);
    assertion(Math.abs(start.z-z)).toBeLessThan(0.3);
  }
  if(timeout){
    assertion(first).toHaveLength(1);
    const [actor]=first;
    const frames=nativeItemFrames(log).sort((a,b)=>a.tick-b.tick);
    const items=frames.flatMap(f=>f.items);
    const clearDrops=items.filter(i=>i.tag==='weapons/shotgun/shotgun');
    const samples=[...log.matchAll(/network test: tick (\d+) player 0: \(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\//g)]
      .map(m=>({tick:+m[1],x:+m[2],y:+m[3],z:+m[4],health:+m[5]})).sort((a,b)=>a.tick-b.tick);
    const players=[...new Map(samples.map(p=>[p.tick,p])).values()];
    console.log('Timeout samples',JSON.stringify({actor,players:players.slice(0,16),clearDrops:clearDrops.length,frames:frames.length}));
    assertion(clearDrops).toHaveLength(0);
    assertion(items.length).toBeGreaterThan(0);
    const end=actor.tick+(revise?150:90);
    function checkPassage(){
      const waiting=players.filter(p=>p.tick>=actor.tick&&p.tick<end-3&&p.x>-0.8);
      const crossed=players.find(p=>p.x>0.4);
      assertion(waiting.length).toBeGreaterThanOrEqual(2);
      assertion(waiting.every(p=>p.x<0&&Math.abs(p.x-waiting[0].x)<0.05)).toBe(true);
      assertion(crossed).toBeTruthy();
      assertion(crossed.tick).toBeGreaterThanOrEqual(end-3);
      assertion(crossed.tick).toBeLessThanOrEqual(revise?end+50:end+90);
      if(revise)assertion(waiting.some(p=>p.tick>=actor.tick+120)).toBe(true);
      assertion(players.filter(p=>p.tick<=crossed.tick).every(p=>p.health>0&&Math.abs(p.y-3)<0.15&&Math.abs(p.z)<0.3)).toBe(true);
      assertion(frames.at(-1).tick).toBeGreaterThanOrEqual(crossed.tick);
      assertion(actor.lastAliveTick).toBeGreaterThanOrEqual(end-3);
      assertion(actor.death??Infinity).toBeGreaterThan(end-3);
      console.log('Native timeout verified',JSON.stringify({...proof,actor,waiting,crossed}));
      if(!door)return;
      const far=players.find(p=>p.tick>=crossed.tick&&p.x>1);
      assertion(far).toBeTruthy();
      const back=players.find(p=>p.tick>far.tick&&p.x<-.5);
      assertion(back).toBeTruthy();
      assertion(players.filter(p=>p.tick>=crossed.tick&&p.tick<=back.tick)
        .every(p=>p.health>0&&Math.abs(p.y-3)<.2&&Math.abs(p.z)<.3)).toBe(true);
      console.log('Return crossing',JSON.stringify({far,back}));
    }
    if(!door)return checkPassage();
    // Both sessions use this exact verified export. A missed movement sample
    // must fail the group without losing the independent death check.
    let passageFailure;
    try{checkPassage();}catch(error){passageFailure=error;console.error('Passage failed',error.message);}
    await intact();
    {
      assertion(report.survivalConnection.gateGroup).toBe(0);
      const name=report.survivalConnection.doorName;
      assertion(name).toMatch(/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/);
      // Read the live machine and round state. The only stimulus is a player
      // death during wave one. Neither cue sets the door or the round result.
      const logDir=path.join(dir,'defeat');
      await fs.mkdir(logDir);
      const listener=net.createServer();
      await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
      const port=listener.address().port;
      await new Promise(resolve=>listener.close(resolve));
      const position='(device_get_position '+name+')';
      Object.assign(game,{HALO_EXIT_AFTER:'16',HALO_LOG_ROOT:logDir,HALO_TEST_INPUT:'',
        HALO_TELNET_CONSOLE:'true',HALO_TELNET_CONSOLE_PORT:String(port),
        HALO_NETWORK_TEST_CUES:[
          '2.5 (print "spark_observer_ready")',
          '2.9 (if (and (= gs_ff_state 2) (= gs_ff_wave 1) (< '+position+' 0.05)) (print "spark_gate_closed"))',
          '3.3 (unit_kill (unit (list_get (players) 0)))',
          '3.9 (if (and (= gs_ff_failure 3) (= gs_ff_state 5)) (print "spark_player_defeated"))',
          '4.6 (if (and (= gs_ff_failure 3) (> '+position+' 0.9)) (print "spark_gate_open"))',
          '5.6 (if (and (= gs_ff_failure 3) (> '+position+' 0.9)) (print "spark_gate_open"))',
        ].join('|')});
      // Local, receive-only observer. No console commands or user profile.
      let socket,retry,transcript='';
      const deadline=performance.now()+10000;
      function connect(){
        socket=net.connect(port,'127.0.0.1');
        socket.once('error',error=>{
          if(error.code==='ECONNREFUSED'&&performance.now()<deadline)retry=setTimeout(connect,200);
        });
        socket.on('data',data=>{transcript=(transcript+data.toString()).slice(-32768);});
      }
      let defeat;
      retry=setTimeout(connect,250);
      try{defeat=await launch('defeat.log',[]);}
      finally{clearTimeout(retry);socket?.destroy();}
      await intact();
      defeat+='\n'+await fs.readFile(path.join(logs,'defeat.log.stderr'),'utf8');
      if(!defeat.includes('network test: cue at tick'))
        defeat+='\n'+await fs.readFile(path.join(logDir,'debug.txt'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
      const markers=transcript.split(/\r?\n/).map(s=>s.trim()).filter(s=>/^spark_(gate_closed|player_defeated|gate_open)$/.test(s));
      const events=defeat.split(/\r?\n/).filter(s=>s.includes('network test: cue at tick')).slice(0,5);
      console.log('Defeat evidence',JSON.stringify({name,markers,events,consoleTail:transcript.slice(-700)}));
      assertion(markers.slice(0,3)).toEqual(['spark_gate_closed','spark_player_defeated','spark_gate_open']);
      assertion(events.filter(line=>line.includes('unit_kill'))).toHaveLength(1);
      assertion(defeat).toContain('built-in director disabled');
      const items=nativeItemFrames(defeat);
      assertion(items.length).toBeGreaterThan(0);
      assertion(items.flatMap(f=>f.items).some(item=>item.tag==='weapons/shotgun/shotgun')).toBe(false);
    }
    if(passageFailure)throw passageFailure;
    return;
  }
  if(sets){
    assertion(first).toHaveLength(4);
    const [x,y,z]=nativePositions[0];
    for(const [i,actor] of first.entries()){
      assertion(Math.hypot(actor.pos[0]-x,actor.pos[1]-y)).toBeLessThan(0.375);
      assertion(Math.abs(actor.pos[2]-z)).toBeLessThan(0.5);
      assertion(actor.death).toBeGreaterThan(actor.tick);
      // 60 ticks of post-clear feedback and a 900 ms intermission, sampled every three ticks.
      if(i)assertion(actor.tick-first[i-1].death).toBeGreaterThanOrEqual(84);
    }
    const release=verifyWavePickup(log,pickup,first.slice(2));
    const victory=verifyWavePickup(log,reward,first.slice(3),true);
    assertion(victory.first.tick).toBeGreaterThan(release.first.tick);
    console.log('Native set transition verified',JSON.stringify({...proof,first,release,victory}));
    return;
  }
  const waves=matchRoundWaves(first,nativeCounts,nativePositions),matched=waves.flat();
  const release=move?undefined:checkRoundRelease(log,pickup,waves,clear);
  const peers=paired?verifyRoomPeers(log,guestLog,matched,release,name,nativeCounts,nativePositions,clear,late):undefined;
  if(groupWeapon){
    const second=checkRoundRelease(log,reward,waves,clear);
    const guest=checkRoundRelease(guestLog,reward,matchRoundWaves(peers.copies,nativeCounts,nativePositions),clear);
    assertion(second.first.id).not.toBe(release.first.id);
    assertion(guest.first.id).not.toBe(peers.release.first.id);
    compareRoundPeers(matched,peers.copies,second,guest);
    proof.secondPickup={host:second,guest};
  }
  console.log('Native round verified',JSON.stringify({...proof,matched,release,peers}));
}

// The ODST companion takes a file set, not a CE --spark-map receipt.
// Exercise the saved copy in a disposable installation, never in the user's MCC folders.
// An opening-view check uses the same two real records as the small-offset
// case. Move them to opposite sides of the documented native start so that
// window captures can be reviewed for the actual change, not just level load.
function campaignView(title,side=process.env.SPARK_QA_PROP_VIEW){
  if(!side)return;
  if(!['left','right'].includes(side)||!['halo3','halo3odst'].includes(title))throw Error('Choose left or right in an H3 or ODST campaign check');
  const odst=title==='halo3odst';
  const [x,y,z,degrees]=odst?[128.47,-39.55,7.56,147.7]:[-9.14,175.69,4.76,-129.8];
  const angle=degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const pose=(ahead,lateral,height)=>[x+ahead*c-lateral*s,y+ahead*s+lateral*c,z+height].map(Math.fround);
  if(odst){
    if(side==='right')return {side,Scenery:pose(2.7,-1.1,.12),Crates:pose(4.6,1.9,.16),
      intermediate:'9e7e4cf1f3ca20cb4c2025fe71b2bfaed8304bc249df642c17da6264c99f1e5a',
      sha:'c6f8e53d40a9d7e342b397b73caee9fb8d43d462b74a1f28368fd89f47b7350c'};
    return {side,Scenery:pose(2.7,1.1,.12),Crates:pose(4.6,-1.9,.16),
      sha:'191c0de8b6c861b6f863fd7655df2333c3a8e93ff727ab307543402b35728d6a'};
  }
  return side==='left'
    ? {side,Scenery:pose(1.1,.35,.55),Crates:pose(1.8,-.65,.30),
      sha:'23b1eab6665fa0b3bee3f8f3b2158d1aa16bf19f730338956da4b1e6c3e2d99b'}
    : {side,Scenery:pose(.65,-.16,.69),Crates:pose(1.8,.65,.30),
      sha:'82b57f2bac28d3c8733969dbaafdfd1480319c824191aa201318ff8f36da49d3'};
}

// Verify every byte of these fresh XYZ-only revisions in bounded blocks.
// Compare against the source poses independently read by the map inspector.
async function checkViewBytes(source,copy,changes){
  const offsets=[],a=Buffer.alloc(256*1024),b=Buffer.alloc(a.length);
  const left=await fs.open(source,'r');
  try{
    const right=await fs.open(copy,'r');
    try{
      const size=(await left.stat()).size;
      assertion((await right.stat()).size).toBe(size);
      assertion(size%4).toBe(0);
      for(let start=0;start<size;start+=a.length){
        const n=Math.min(size-start,a.length);
        for(const [file,buffer] of [[left,a],[right,b]])assertion((await file.read(buffer,0,n,start)).bytesRead).toBe(n);
        if(a.subarray(0,n).equals(b.subarray(0,n)))continue;
        for(let i=0;i<n;i+=4){
          if(a.readUInt32LE(i)===b.readUInt32LE(i))continue;
          if(offsets.length>=6)throw Error('Unexpected campaign changes');
          offsets.push({at:start+i,before:a.readFloatLE(i),after:b.readFloatLE(i)});
        }
      }
    }finally{await right.close();}
  }finally{await left.close();}
  assertion(offsets).toHaveLength(3*changes.length);
  for(const change of changes){
    const start=offsets.findIndex(r=>r.after===change.after[0]&&r.before===change.before[0]);
    assertion(start===0||start===3).toBe(true);
    assertion(offsets.slice(start,start+3)).toEqual(change.after.map((after,i)=>({at:offsets[start].at+4*i,before:change.before[i],after})));
  }
  return offsets.map(o=>o.at);
}

// Independent reader of Milenko's item telemetry in ChupathingyCE
// https://github.com/ChupathingyCE/chupathingyce/commit/44f90160c8d4a3b370747280f2c7eeeb861dd58a
// Used at f901146bd0d360575d3b602ae7c751ab5a0723ca through Forerunner Preview.
// The original MCC Lockout scenario has two placements of collection 93 and
// one of 94. Require their actual positions, not just a sword somewhere.
function lockoutContact(log){
  const items=[],ticks=[],targets=[];
  for(const line of log.split(/\r?\n/)){
    const tick=line.match(/network test: tick (\d+) player 0: .* player 1: (.+?) \|.*\| local ([01]) camera/);
    if(tick)ticks.push({tick:+tick[1],player:tick[2],local:+tick[3]});
    const target=line.match(/last player stands on weapon ([0-9a-f]+) \(([0-9a-f]+)\)/i);
    if(target)targets.push({id:parseInt(target[1],16)&65535,weapon:(parseInt(target[2],16)&65535).toString(16)});
    const hit=line.match(/network test: item (\d+) (\d+) ([-.\d]+) ([-.\d]+) ([-.\d]+) (-?\d+) \d (.*)$/);
    if(hit)items.push({tick:+hit[1],id:+hit[2],xyz:hit.slice(3,6).map(Number),holder:+hit[6],path:hit[7].trim()});
  }
  const drops=[[-3.47,6.43,-7.95],[6.77,-2.59,-5.84],[4.30,-8.73,-11.15]].map(point=>
    items.find(it=>it.tick<60&&it.holder===-1&&Math.hypot(...it.xyz.map((v,i)=>v-point[i]))<.35));
  const taken=drops.slice(0,2).flatMap(drop=>{
    if(!drop)return [];
    // objects.c advances the iterator before logging its absolute_index.
    // The targeted datum uses the zero-based slot. Holders are already zero-based.
    const target=targets.find(t=>t.id+1===drop.id);
    if(!target)return [];
    const carried=t=>t.player.split(' ').some(w=>w.startsWith(target.weapon+':'));
    if(!ticks.some(t=>t.tick<60&&t.player.startsWith('('))||ticks.some(t=>t.tick<60&&carried(t)))return [];
    const contact=items.find(it=>it.tick>=60&&it.tick<=240&&it.id===drop.id&&it.path===drop.path&&it.holder>=0);
    const inventory=contact&&ticks.find(t=>Math.abs(t.tick-contact.tick)<=30&&t.tick>=60&&carried(t));
    return inventory?[{...contact,weapon:target.weapon,inventoryTick:inventory.tick}]:[];
  });
  return {ticks:ticks.length,last:ticks.at(-1)?.tick,local:ticks.at(-1)?.local,drops,targets,taken};
}

async function verifyLockoutPair({dir,mode,context,run,files,copy,revision,hash,pin}){
  const guest=path.join(context.directory,'lockout-guest');
  const isolated=[...files,[copy,copy,revision]];
  await fs.mkdir(guest);
  for(const [,target,sha] of isolated){
    const relative=path.relative(dir,target);
    if(path.isAbsolute(relative)||relative.startsWith('..'))throw Error('Unexpected guest file');
    const dest=path.join(guest,relative);
    await fs.mkdir(path.dirname(dest),{recursive:true});
    await assertQaOutputPath(dest,{reservationBytes:(await fs.stat(target)).size});
    await fs.copyFile(target,dest,fs.constants.COPYFILE_EXCL);
    assertion(await hash(dest)).toBe(sha);
  }
  for(const name of ['logs','cache','saves'])await fs.mkdir(path.join(guest,name));
  const sample=await windowsResources([dir,guest],context.commandGuard);
  intensivePressure(sample,true,0,true,2*capturePlan(sample.vram,true).planned);
  // Forerunner's rendered two-player Lockout receipt peaked at 3149.4 MiB.
  if(Math.min(sample.ram,sample.commit)<5120+2*3150)throw Error('Insufficient headroom for two Lockout clients');
  const ip=['127.0.0.217','127.0.0.218'];
  const results=await Promise.allSettled([dir,guest].map(async(cwd,i)=>{
    const logs=path.join(cwd,'logs'),env=privateCaptureEnv(cwd,'bgfx','lockout','',logs,true);
    delete env.HALO_PATHTRACE_SCENE;delete env.HALO_PATHTRACE_TEXTURES;
    Object.assign(env,{HALO_PACK_MENUS:mode,HALO_H2_FONTS:path.join(cwd,'h2_fonts'),HALO_CONFIG_PATH:env.HALO_CONFIG_FILE,
      HALO_DISPLAY_MODE:'windowed',HALO_CONSOLE_LOG:'all',HALO_NET_ADDRESS:ip[i],HALO_NET_BROADCAST:ip[1-i],
      HALO_NET_LIST_GAMES:'false',HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',
      HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
      HALO_NETWORK_TEST:i?'join':'host:lockout',HALO_NETWORK_TEST_START:'12',HALO_TEST_INPUT:i?'bot:17':'bot:7',
      // At 2 s the 3 s pre-pickup inventory grant is skipped. This leaves
      // both of the edited floor weapons available for a real Action press.
      HALO_NETWORK_TEST_ITEMS:'1',HALO_NETWORK_TEST_PICKUP:'2',HALO_NETWORK_TEST_PICKUP_WEAPON:'energy_blade',
      HALO_SCREENSHOT_EVERY:'180',HALO_SCREENSHOT_LIMIT:'6',HALO_SCREENSHOT_WINDOW:'1',HALO_EXIT_AFTER:'54'});
    const file=path.join(logs,'trace.log'),stream=await fs.open(file,'wx');
    let trace='',contact;
    try{
      await run(path.join(cwd,'forerunner-odst.exe'),['--mode='+mode],{...context,deadlineSeconds:90},
        {cwd,env,stdio:['ignore',stream.fd,stream.fd]});
    }finally{
      await stream.close();
      trace=await fs.readFile(file,'utf8');
      const lines=trace.split(/\r?\n/);
      const setup=lines.filter(l=>/files \(mcc|h2 level: lockout: a direct level|network test: spawn [012] |bgfx: lockout .*frames/i.test(l));
      contact=lockoutContact(trace);
      console.log('Lockout client',i,JSON.stringify({setup:setup.slice(0,7).map(l=>l.slice(0,240)),
        ...contact}));
    }
    const sets=[...trace.matchAll(/halo2: the player's Halo 2 files \(mcc, asked for\) are in ([^;\r\n]+)/gi)];
    assertion([...new Set(sets.map(m=>m[1].trim()))]).toEqual(['maps_'+mode]);
    assertion(/h2 level: lockout: a direct level .* from d:[\\/]maps_halo2[\\/]lockout\.map/i.test(trace)).toBe(true);
    assertion(/bgfx: lockout .*? in [1-9]\d* frames; 0 vertex buffers bgfx would not make/.test(trace)).toBe(true);
    assertion(trace).not.toContain('the last player takes a second weapon');
    assertion(contact.local).toBe(i);
    assertion(contact.ticks).toBeGreaterThan(3);
    assertion(contact.last).toBeGreaterThan(240);
    return contact;
  }));
  for(const [source,target,sha] of isolated){
    assertion(await hash(source)).toBe(sha);
    assertion(await hash(target)).toBe(sha);
    assertion(await hash(path.join(guest,path.relative(dir,target)))).toBe(sha);
  }
  const contacts=results.map(result=>{if(result.status==='rejected')throw result.reason;return result.value;});
  for(const contact of contacts){
    assertion(contact.drops.map(o=>o?.path.split(/[\\/]/).at(-1))).toEqual(['energy_blade','energy_blade','battle_rifle']);
    assertion(contact.taken.length,'Guest picked up the same sword that spawned on a rifle pad').toBeGreaterThan(0);
  }
  assertion(contacts[0].taken.some(a=>contacts[1].taken.some(b=>a.id===b.id&&a.holder===b.holder&&a.weapon===b.weapon&&a.path===b.path))).toBe(true);
  console.log('Lockout shared pickup',pin.level,revision,JSON.stringify(contacts));
}

async function verifyCampaignCopy({folder,game:title,mode,file:mission},context,run,installed,mccRoot,edit){
  const h2=title==='halo2',h3=title==='halo3',set='maps_'+mode;
  const ark=path.join(installed,'Ark'),maps=path.join(mccRoot,title,h2?'h2_maps_win64_dx11':'maps');
  const dir=path.join(context.directory,folder),level=path.join(dir,set);
  const logs=path.join(dir,'logs'),exe=path.join(dir,'forerunner-odst.exe');
  const {createReadStream}=await import('node:fs');
  async function hash(file){
    const h=crypto.createHash('sha256');
    for await(const chunk of createReadStream(file))h.update(chunk);
    return h.digest('hex');
  }
  const source=path.join(maps,mission+'.map'),copy=path.join(level,mission+'.map');
  const view=campaignView(title);
  if(view){
    assertion(edit.view).toBe(view.side);
    if(view.intermediate)assertion(edit.intermediate).toBe(view.intermediate);
    assertion(edit.changes.map(change=>change.after)).toEqual([view.Scenery,view.Crates]);
    assertion(await checkViewBytes(source,copy,edit.changes)).toEqual(edit.offsets);
  }
  assertion(edit.sha).not.toBe(edit.original);
  const lockout=h2&&mission==='lockout';
  assertion(edit).toMatchObject(lockout?{file:'lockout',game:'halo2',objects:198,links:9,
    original:'97d034dca2109adde65e56c0ab78ee56f72045b56bf9b3200f304d5e1ff4c61e',
    sha:'e7e875a1af80173d3c4fb30c8aa53f87d87be3b7dab81ded1c05ceafeeea232b',
    changed:{revision:'d0353e1e8ee8e69505ef4a18f268aa3cef94fb348f09681d408adbbc50c4c575'}}:h2?{file:mission,game:title,objects:1570,
    original:'395ad7bccefdb3d50950dc911e8adeee770a75e6ad109c3979d6a641fd648475',
    sha:'104587d6b8025d4ee194ab9181de16df85ae44a1a969847cef3a6cba2ecdede8',
    changed:{revision:'278e65da802f3a51f9bc2d2d19a8f44100b69e7ea802e72851e520e700a84ee6',old:0,value:0.75}}:h3?{file:'010_jungle',game:'halo3',objects:883,
    sha:view?view.sha:'bf076b068c499b44dcd787e9af0a003a49168d8ef2825a50c37d5a0bef4e3a55',
    original:'4498e75a9e75fa71c7f5d07925402344c3611d4a01fe98d3309924c74afe1c6d'}:{file:'sc100',game:'halo3odst',objects:466,
    original:'284caa64ac538634fa298b9abb89abeb8f7d0f582b0150a2c9548954e2abd263',
    sha:view?view.sha:'d9fb5c0dad2d27f6d898939ff43ed5790efaece5dd3504856dab99eb233c67cb'});
  assertion(await hash(source)).toBe(edit.original);
  // Use the first copy. Its sword and rifle drops are unambiguous.
  const revision=h2&&!lockout?edit.changed.revision:edit.sha;
  // Forerunner port/linux/src/ark_component.h, ChupathingyCE f901146bd0d360575d3b602ae7c751ab5a0723ca.
  // Retain the accepted level 12 fixture. Use only matched executable/notice
  // pairs from Forerunner eb05ef639c3dd730d2798b8d079c29527aa16c04 (29)
  // and da63c6c612adba8ac7b38bdfb5369ea5303aa051 (35).
  // A private companion can exercise this specific two-client acceptance
  // before promotion. Require the same pinned payload and notice as installed.
  const preview=lockout&&process.env.SPARK_QA_LOCKOUT_PREVIEW;
  const companion=preview?path.resolve(preview):path.join(ark,'forerunner-odst.exe');
  if(preview&&!process.env.SPARK_QA_LOCKOUT_NOTICES)throw Error('Include the matching private companion notices.');
  const notices=preview?path.resolve(process.env.SPARK_QA_LOCKOUT_NOTICES):path.join(ark,'odst','THIRD-PARTY-NOTICES.txt');
  const pins=[
    // Forerunner 13ab96f18f05067c13be7599e3e664bb92bf0445 adds single-weapon lookup.
    {level:65,exe:'dc6ccbcbdcf1e13e419d1541d306ed132c708cae0c0cca32799bbdc601373b89',
      notices:'39308a168b09fbdedf8851954b3512831a9f6143312ed871d10800a8579eae86'},
    // Forerunner 8198b197e7cee007fcfd876d61e26da9b91dc99d, same Ark base, network stamp 4.
    {level:64,exe:'6b340835314f5fa33d30893efe1abf756f94c77aea9ae9dd0a701c78dc38cbcd',
      notices:'d48489426c53dc8a75ff9fa53b02faffb584fa08782f0197c1ddf58d8aed530f'},
    {level:12,exe:'c1df9d555b7ee813af446d50dea96d4e67e44301e1609c4a119f221f2a884766',
      notices:'4109fb9bafd7da663f78df5757c89b8c40506063b2898e1b2be1ad88aedd92ba'},
    {level:29,exe:'d757d12becf17556ec26e24c2aa4286d6e37a1808e61c095f199ca0e8c9cf2b5',
      notices:'10b018d00651113f1c8e8b3b15112498c46536c4e387984d55f2a257940a1d71'},
    {level:35,exe:'7b816a852387063c365c389d0445d20d1ec97dae7d41eb71d7c6e858d69f40d0',
      notices:'ff8530f0c0c202fa21a92d387820efd210913bf4a8d9ceaa69a4586c4820fdc9'},
    // Forerunner 0e7dc613ebd3722f07f3a2a0e186f0f82a91306a, same Ark base.
    {level:55,exe:'217b3c74fb0e09bf40f8f58ccf59894deeaae16dd5d62e27b696a6b5be13380e',
      notices:'b0efa00689e5616b793f97d63f05a461022d74afde925f953c76776169f1d902'},
  ];
  if(!(await fs.lstat(companion)).isFile())throw Error('Expected the reviewed Ark companion file');
  const installedHash=await hash(companion);
  const pin=pins.find(p=>p.exe===installedHash);
  if(!pin)throw Error('Unverified campaign companion. Check the installed Forerunner release and matching notices.');
  const files=[
    [companion,exe,pin.exe],
    [path.join(ark,'SDL3.dll'),path.join(dir,'SDL3.dll'),'1f98969319302a100931f4385e5918a0bd53ab07773040682d22e7edb54858c0'],
    [notices,path.join(dir,'THIRD-PARTY-NOTICES.txt'),pin.notices],
  ];
  const dependencies=h2?['shared.map','single_player_shared.map','mainmenu.map','textures.dat']:['shared.map','campaign.map'];
  for(const name of dependencies){
    const file=path.join(maps,name);
    files.push([file,path.join(level,name),await hash(file)]);
  }
  assertion(await hash(copy)).toBe(revision);
  for(const folder of [logs,path.join(dir,'cache'),path.join(dir,'saves'),...(h2?[]:[path.join(level,'info')]),
    path.join(dir,'assets_halo'),path.join(dir,'assets_halo','maps')])await fs.mkdir(folder);
  // Ark uses its own installed menu backdrop before starting a mission.
  files.push([path.join(ark,'assets_halo','maps','bloodgulch.map'),path.join(dir,'assets_halo','maps','bloodgulch.map'),
    '50fe52406f075d975e24100a65b26ff696458023dd3509878953052ab0ef858f']);
  if(h2){
    // Ark cannot construct the MCC campaign menu without its matching font table.
    const fonts=path.join(maps,'..','h2_fonts'),staged=path.join(dir,'h2_fonts');
    await fs.mkdir(staged);
    const names=(await fs.readFile(path.join(fonts,'font_table.txt'),'utf8')).trim().split(/\r?\n/);
    for(const name of new Set(['font_table.txt',...names])){
      if(!/^(?:font_table\.txt|[a-zA-Z0-9_]+-\d+)$/.test(name))throw Error('Unexpected Halo 2 font name');
      const input=path.join(fonts,name);
      files.push([input,path.join(staged,name),await hash(input)]);
    }
  }else for(const name of ['halo3.campaign',mission+'.mapinfo']){
    const input=path.join(maps,'info',name);
    files.push([input,path.join(level,'info',name),await hash(input)]);
  }
  for(const [file,target,sha] of files){
    const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.isSymbolicLink()||await hash(file)!==sha)throw Error('Unverified campaign input '+path.basename(file));
    await assertQaOutputPath(target,{reservationBytes:stat.size});
    await fs.copyFile(file,target,fs.constants.COPYFILE_EXCL);
    assertion(await hash(target)).toBe(sha);
  }
  await context.beginRendering('large');
  const sample=await windowsResources([dir],context.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  if(lockout){
    assertion(pin.level,'The Halo 2 pickup test requires the corrected Ark companion').toBe(65);
    try{
      return await verifyLockoutPair({dir,mode,context,run,files,copy,revision,hash,pin});
    }finally{
      assertion(await hash(source)).toBe(edit.original);
    }
  }
  // Peak job commit for each installed title, including scene entry.
  // Forerunner TEST_EVIDENCE.md measured 5047 MiB on Outskirts, 4480.2 on Sierra 117.
  const clientMiB=h2?5047:h3?4481:2858;
  if(Math.min(sample.ram,sample.commit)<5120+clientMiB)throw Error('Insufficient room for the private campaign client');
  if(view)console.log('Temporary campaign captures',logs);
  const game=privateCaptureEnv(dir,'bgfx','','',logs,true);
  for(const key of Object.keys(game))if(/^HALO_(NETWORK_TEST|TEST_INPUT|PATHTRACE|SCREENSHOT)/.test(key))delete game[key];
  if(h3)game.HALO_H3_MENUS='mcc';
  delete game.HALO_FILES_SET;
  if(h2){
    // Pinned Ark h2_menu.c accepts native screen IDs, including the full scenario name.
    delete game.HALO_H3_START_MISSION;
    Object.assign(game,{HALO_H2_FONTS:path.join(dir,'h2_fonts'),HALO_TEST_FRONT_END:'1',
      ...(process.env.SPARK_QA_H2_SKIP_OPENING==='1'?{HALO_TEST_COMMANDS_FRONT_END:'1',HALO_TEST_COMMANDS:'L90:@skip;L195:@skip'}:{}),
      HALO_H2_MENU:'1',HALO_H2_START_SCREEN:'0',HALO_H2_CAMPAIGN:'1',HALO_H2_BETA_MENU:'0',HALO_H2_ALL_LEVELS:'1',
      HALO_H2_MENU_PATH:'campaign,restart_solo_campaign,scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa,!'});
  }else game.HALO_H3_START_MISSION=mission;
  Object.assign(game,{HALO_UPDATE_AUTO:'false',HALO_NET_LIST_GAMES:'false',HALO_PACK_MENUS:mode,HALO_CONFIG_PATH:game.HALO_CONFIG_FILE,
    HALO_DISPLAY_MODE:'windowed',HALO_CONSOLE_LOG:'all',HALO_EXIT_AFTER:h2?'68':'80',HALO_NET_ONLINE:'false',
    HALO_SCREENSHOT_DIR:logs,HALO_SCREENSHOT_EVERY:'300',HALO_SCREENSHOT_LIMIT:'7',HALO_SCREENSHOT_WINDOW:'1',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false'});
  if(view)game.HALO_EXIT_AFTER='58';
  console.log(title+' private captures',logs);
  const stdout=await fs.open(path.join(logs,'stdout.log'),'wx'),stderr=await fs.open(path.join(logs,'stderr.log'),'wx');
  let log='';
  try{
    await run(exe,['--mode='+mode],{...context,deadlineSeconds:105},{cwd:dir,env:game,stdio:['ignore',stdout.fd,stderr.fd]});
  }finally{
    await stdout.close();await stderr.close();
    for(const file of ['stdout.log','stderr.log','debug.txt']){
      log+=await fs.readFile(path.join(logs,file),'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return '';});
      log+='\n';
    }
    const lines=log.split(/\r?\n/);
    const selected=[...new Set(lines.filter(l=>/maps_halo3|010_jungle is a|bgfx: 010_jungle.*frames|a direct level|read by ODST|BSP 1 \(|player 0|level ready|128\.47|tick 9\b|checkpoint|starting mission|player.*spawn|sc100.*ready|spawn.*player|odst_pod|truck_cab_large|bgfx: sc100.*frames/i.test(l)))];
    console.log(title+' launch trace',JSON.stringify([...selected.slice(0,23),...selected.slice(-5),...lines.slice(-6)].map(l=>l.slice(0,260))));
    console.log(title+' mission events',JSON.stringify(lines.filter(l=>/check.?point|tick\s*[=: ]\s*\d+|training0|ready in|h3 (?:hs|script|save):|player.*(body|alive)/i.test(l)&&!l.includes("is corrected:")).slice(-18).map(l=>l.slice(0,210))));
    if(h2){
      const play=[...new Set(lines.filter(l=>/test command at tick|h2 save:|h2 script print:.*(?:skip|end|begin|start|mission|player)|h2.*(?:player|chief).*leaf|h2.*(?:plasma_pistol|plasma pistol).*0\.75/i.test(l)))];
      console.log('Outskirts player',JSON.stringify(play.slice(-24).map(l=>l.slice(0,210))));
      const events=[...new Set(lines.filter(l=>/maps_halo2|h2 menu path:|h2 menu: .*(?:opened|not made|font_table|no h2_fonts|profile taken|available|campaign options|could not|attract)|h2 level: 03a_oldmombasa|h2 menu: starting|03a_oldmombasa.*frames|checkpoint.*tick|h2 (?:ai|campaign):.*tick|player start |player.*(?:spawn|leaf)|h2.*difficulty/i.test(l)))];
      console.log('Outskirts events',JSON.stringify([...events.slice(0,30),...events.slice(-15)].map(l=>l.slice(0,280))));
    }
    if(h3)console.log('Sierra 117 events',JSON.stringify([...new Set(lines.filter(l=>/h3 campaign: tick|player start 0|structure BSP .*player|h3 campaign: .* places |checkpoint|010_jungle.*frames|files \(mcc\)/i.test(l)))].slice(0,20).map(l=>l.slice(0,280))));
    assertion(await hash(source)).toBe(edit.original);
    assertion(await hash(copy)).toBe(revision);
    for(const [file,target,sha] of files){
      assertion(await hash(file)).toBe(sha);
      assertion(await hash(target)).toBe(sha);
    }
  }
  // Ark reports the selected real file set separately from its virtual D: path.
  // Reject another root or mission even when it would render a similar scene.
  const roots=[...log.matchAll(h2?/halo2: the player's Halo 2 files \(mcc, asked for\) are in ([^;\r\n]+)/gi:h3?/halo3: the player's Halo 3 files \(mcc, asked for\) are in ([^;\r\n]+)/gi:/halo3odst: the player's Halo 3: ODST files \(mcc\) are in ([^;\r\n]+)/gi)];
  assertion([...new Set(roots.map(m=>m[1].trim()))]).toEqual([set]);
  assertion((await fs.readdir(level)).sort()).toEqual([mission+'.map',...dependencies,...(h2?[]:['info'])].sort());
  if(h2){
    assertion(/h2 level: 03a_oldmombasa: a direct level .* from d:[\\/]maps_halo2[\\/]03a_oldmombasa\.map/i.test(log),'Outskirts virtual level path').toBe(true);
    assertion(/h2 menu: starting scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa at difficulty 1\b/i.test(log)).toBe(true);
    assertion(log.includes("h2 save: checkpoint at tick 3 written to the profile's savegame_h2.bin")).toBe(true);
    if(process.env.SPARK_QA_H2_SKIP_OPENING==='1'){
      assertion(/test command at tick \d+: @skip/.test(log)).toBe(true);
      // A later profile save is separate from the cinematic's opening checkpoint.
      assertion(/h2 save: checkpoint at tick [1-9]\d{2,} written to the profile's savegame_h2.bin/.test(log)).toBe(true);
    }
  }else if(h3){
    assertion(/h3 level: 010_jungle: a direct level .* from d:[\\/]maps_halo3[\\/]010_jungle\.map/i.test(log),'Sierra 117 virtual level path').toBe(true);
    assertion(log.includes('player start 0 at -9.14 175.69 4.76 facing -129.8')).toBe(true);
    assertion(/structure BSP 1 \(levels\\solo\\010_jungle\\010_bsp_010; .*player's start -9\.1 175\.7 4\.8 is in it/.test(log)).toBe(true);
    const events=log.split(/\r?\n/);
    for(const [squad,count] of [['sq_johnson_marines',4],['sq_arbiter',1],['sq_marines',4]]){
      const spawn='h3 campaign: enc_chief_crater places '+squad+': '+count+' of them';
      assertion(events.some(line=>line.includes(spawn)&&line.endsWith('at tick 11')),spawn).toBe(true);
    }
    for(const tick of [55,173,340]){
      const saved='h3 campaign: checkpoint: the game saved at tick '+tick+'; the scripts kept with it (clock '+tick+', zone set 1,';
      assertion(log.includes(saved),saved).toBe(true);
    }
  }else{
    assertion(/h3 level: sc100: a direct level .* from d:[\\/]maps_halo3[\\/]sc100\.map/i.test(log),'ODST virtual level path').toBe(true);
    assertion(log.includes("sc100 is a Halo 3: ODST map: read by ODST's layouts")).toBe(true);
    assertion(/structure BSP 1 \(levels\\atlas\\sc100\\h100_060; .*player's start 128\.5 -39\.6 7\.6 is in it/.test(log)).toBe(true);
    // A selected starting point alone does not show that campaign logic advanced.
    assertion(log.includes('h3 campaign: tick 1: sc100_mission: progress gp_current_scene = 100')).toBe(true);
    for(const [index,count] of [2,4,4,4].entries()){
      const drop='h3 campaign: cs_phantom_drop places Training01_Squad0'+index+': '+count+' of them';
      assertion(log.split(/\r?\n/).some(line=>line.includes(drop)&&line.endsWith('at tick 3')),drop).toBe(true);
    }
    assertion(log.includes('player start 0 at 128.47 -39.55 7.56 facing 147.7')).toBe(true);
  }
  const frames=Number(log.match(new RegExp('bgfx: '+mission+' .*? in (\\d+) frames; 0 vertex buffers bgfx would not make'))?.[1]);
  assertion(frames).toBeGreaterThan(0);
  const captures=[];
  for(const file of (await fs.readdir(logs)).filter(file=>/\.bmp$/i.test(file)).sort()){
    const bitmap=await fs.readFile(path.join(logs,file));
    assertion(bitmap.toString('ascii',0,2)).toBe('BM');
    assertion(bitmap.readInt32LE(18)).toBe(640);
    assertion(Math.abs(bitmap.readInt32LE(22))).toBe(480);
    captures.push({file,sha:crypto.createHash('sha256').update(bitmap).digest('hex')});
  }
  const checkpointRequest=h3?undefined:log.split(/\r?\n/).find(line=>/checkpoint.*tick 9\b|tick 9\b.*checkpoint/i.test(line));
  console.log(title+' private campaign render',JSON.stringify({sha:revision,frames,component:pin.exe,patchLevel:pin.level,notices:pin.notices,captures,...(h2?{}:h3?{savedTicks:[55,173,340]}:{checkpointRequest:checkpointRequest??null})}));
  assertion(new Set(captures.map(c=>c.sha)).size).toBeGreaterThan(1);
  // Rendering and even a checkpoint request cannot prove that a save completed.
  // Review actual captures for the HUD before recording player acceptance.
}

// Uses Addison Bair's timed cue interface in LeftoverProductionsTeam/Project-Forerunner,
// port/linux/game/network_test.c, 1a20d89b9d57376247d55270134fece87d793a42.
function garageCues({garage:{name,copy},passenger}){
  if(copy){
    assertion(copy.vehicle).toMatch(/^garage_vehicle_\d+$/);
    assertion(copy.name).toMatch(/^gs_obj_[0-9a-f]{12}$/);
    assertion(copy.name).not.toBe(name);
  }
  const next=copy?.vehicle??'crew_transport';
  assertion(passenger).toMatch(/^[a-z0-9_]{1,31}$/i);
  assertion(name).toMatch(/^gs_obj_[0-9a-f]{12}$/);
  // First cycle is entirely authored. Reboard one Marine for the second.
  // Never set door travel or the authored rule state.
  const travel=(door,open)=>'('+(open?'>':'<')+' (device_get_position '+door+') '+(open?'0.9':'0.05')+')';
  const cue=(seconds,label,open)=>{
    const second=label==='again';
    const state=copy?'(and '+travel(name,open&&!second)+' '+travel(copy.name,open&&second)+')':travel(name,open);
    return seconds+' (if '+state+' (print "garage_'+label+'"))';
  };
  return [
      cue(2.5,'before',false),
      cue(6.5,'both',true),cue(10.5,'last',true),
      cue(15,'empty',false),cue(17,'rest',false),
      '18 (vehicle_load_magic (unit '+next+') "P-riderLF" (ai_actors '+passenger+'))',
      cue(21,'again',true),
      '22 (vehicle_unload '+next+' "p-riderlf")',
      cue(26,'closed',false)
  ];
}

// Read-only probes via the same private runtime console used by the garage
// check. The map, not the probes, sets the counters and controls the doors.
function puzzleCues(puzzles,furnished=false){
  for(const [field,prefix] of [['door','obj'],['area','tv'],['counter','var']]){
    assertion(new Set(puzzles.map(row=>row[field])).size).toBe(3);
    for(const row of puzzles)assertion(row[field]).toMatch(new RegExp('^gs_'+prefix+'_[0-9a-f]{12}$'));
  }
  const cues=[];
  const check=(time,test,label)=>cues.push(time+' (if '+test+' (print "puzzle_'+label+'"))');
  const all=(get)=>'(and '+puzzles.map(get).join(' ')+')';
  if(puzzles[0].control){
    assertion(new Set(puzzles.map(p=>p.control)).size).toBe(3);
    for(const p of puzzles)assertion(p.control).toMatch(/^gs_obj_[0-9a-f]{12}$/);
    const positions=(field,open)=>all((p,i)=>'('+(open===i?'>':'<')+' (device_get_position '+p[field]+') '+(open===i?'0.9':'0.1')+')');
    const groups=open=>all((p,i)=>'('+(open===i?'>':'<')+' (device_group_get '+p.control.replace('gs_obj_','gs_dg_')+') '+(open===i?'0.9':'0.1')+')');
    check(1,positions('door',-1),'closed');
    check(1.5,positions('control',-1),'idle');
    check(2,all(p=>'(> (device_get_power '+p.control+') 0.9)'),'panels_on');
    check(3,all(p=>'(> (device_get_power '+p.door+') 0.9)'),'doors_on');
    check(3.2,groups(-1),'groups_idle');
    check(3.3,positions('door',-1),'approached');
    check(5,'(player_action_test_action)','use');
    check(5.5,groups(1),'group');
    // Independent position readings distinguish a changed target from motion,
    // and expose any unintended movement by the two untouched copies.
    for(const p of puzzles){
      cues.push('5.7 (inspect (device_group_get '+p.control.replace('gs_obj_','gs_dg_')+'))');
      for(const id of [p.control,p.door])cues.push('5.8 (inspect (device_get_position '+id+'))');
    }
    cues.sort((a,b)=>parseFloat(a)-parseFloat(b));
    check(6,positions('control',1),'pressed');
    check(7,positions('door',1),'opened');
    for(const p of puzzles)for(const id of [p.control,p.door])cues.push('7.5 (inspect (device_get_position '+id+'))');
    check(9,all((p,i)=>'(= '+p.counter+' '+[1,4,7][i]+')'),'sequences');
    return cues;
  }
  check(1.5,all(p=>'(= '+p.counter+' 0)'),'start');
  check(2,all(p=>'(> (device_get_power '+p.door+') 0.9)'),'powered');
  check(2.5,all((p,i)=>{
    const present='(volume_test_objects '+p.area+' (players))';
    return i===1?present:'(not '+present+')';
  }),'areas');
  for(const [i,p] of puzzles.entries()){
    check(5+i,'(= '+p.counter+' '+[1,4,7][i]+')','result_'+i);
  }
  check(8,all((p,i)=>'('+(i===1?'<':'>')+' (device_get_power '+p.door+') '+(i===1?'0.1':'0.9')+')'),'doors');
  check(10,all((p,i)=>'(= '+p.counter+' '+[1,4,7][i]+')'),'stable');
  if(furnished){
    check(18,all((p,i)=>'(= '+p.counter+' '+[4,4,7][i]+')'),'entered');
    check(19,all((p,i)=>'('+(i===2?'>':'<')+' (device_get_power '+p.door+') '+(i===2?'0.9':'0.1')+')'),'visited_doors');
  }
  return cues;
}

function checkSwitchMotion(output,markers){
  // A panel can return before the 6 s / 7 s diagnostic cues. Require an
  // actual closed → fully open → closed cycle, including both untouched rooms.
  const steady=markers.filter(m=>m!=='puzzle_pressed'&&m!=='puzzle_opened');
  assertion(steady).toEqual(['puzzle_closed','puzzle_idle','puzzle_panels_on','puzzle_doors_on','puzzle_groups_idle','puzzle_approached','puzzle_use','puzzle_group','puzzle_sequences']);
  const values=output.slice(output.indexOf('puzzle_group'),output.indexOf('puzzle_sequences'))
    .split(/\r?\n/).map(s=>s.trim()).filter(s=>/^-?\d+\.\d+$/.test(s)).map(Number);
  // Native inspect order at 5.7 s, 5.8 s, 7.5 s. Each pair is panel then door.
  assertion(values).toEqual([0,1,0, 0,0,1,1,0,0, 0,0,0,0,0,0]);
  console.log('Player activated one switch and its linked door. Both returned to rest.',values);
}

function checkPuzzles(log,puzzles,output,furnished=false){
  const cues=puzzleCues(puzzles,furnished);
  const trace=[...new Set(log.match(/network test: cue at tick [^\r\n]+/g))];
  const markers=output.split(/\r?\n/).map(line=>line.trim()).filter(line=>line.startsWith('puzzle_'));
  console.log('Campaign puzzle readback',JSON.stringify({trace,markers,tail:output.slice(-700)}));
  assertion(trace).toHaveLength(cues.length);
  for(const [i,cue] of cues.entries())assertion(trace[i].endsWith(cue.slice(cue.indexOf(' ')))).toBe(true);
  if(puzzles[0].control){
    const approach=[...log.matchAll(/network test: tick (\d+) player 0: \(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\//g)]
      .map(m=>m.slice(1).map(Number)).filter(([t])=>t<=210);
    console.log('Panel approach',JSON.stringify(approach.slice(0,7)),output.slice(output.indexOf('puzzle_closed')).slice(-1500));
    assertion(approach.some(([t,x,y,z,h])=>t<=45&&Math.abs(Math.hypot(x,y)-2.75)<.05&&Math.abs(z)<.5&&h>0)).toBe(true);
    assertion(approach.some(([t,x,y,z,h])=>t>=90&&t<=120&&Math.hypot(x,y)<.7&&Math.abs(z)<.5&&h>0)).toBe(true);
    return checkSwitchMotion(output,markers);
  }
  assertion(markers).toEqual(['puzzle_start','puzzle_powered','puzzle_areas','puzzle_result_0','puzzle_result_1','puzzle_result_2','puzzle_doors','puzzle_stable',...(furnished?['puzzle_entered','puzzle_visited_doors']:[])]);
  if(furnished){
    const track=[...log.matchAll(/network test: tick (\d+) player 0: \(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\//g)]
      .map(m=>m.slice(1).map(Number)).filter(([tick,x,y,z,h])=>tick<=570&&h>0&&Math.abs(y)<4.5&&Math.abs(z)<.5);
    const start=track.find(([t,x])=>t>=270&&t<=300&&Math.abs(x)<5.5);
    const entered=track.find(([t,x])=>t>300&&x< -10.375&&x> -21.375);
    console.log('Furnished room crossing',JSON.stringify({start,entered,track:track.slice(0,20)}));
    assertion(start).toBeDefined();
    assertion(entered).toBeDefined();
  }
  return {markers};
}

async function observeCampaign(env,cues,seconds,buttonFile){
  let sent=false,sendError;
  if(buttonFile)env.HALO_TEST_INPUT_FILE=buttonFile;
  const listener=net.createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  Object.assign(env,{HALO_EXIT_AFTER:String(seconds),HALO_TELNET_CONSOLE:'true',HALO_TELNET_CONSOLE_PORT:String(port),
    HALO_NETWORK_TEST_CUES:cues.join('|')});
  let socket,retry,transcript='',closed=false;
  const deadline=performance.now()+12000;
  function connect(){
    socket=net.connect(port,'127.0.0.1');
    socket.on('error',error=>{
      if(!closed&&error.code==='ECONNREFUSED'&&performance.now()<deadline)retry=setTimeout(connect,200);
    });
    socket.on('data',data=>{
      transcript=(transcript+data.toString()).slice(-32768);
      // Send Use only after live idle readback, independent of map load time.
      if(buttonFile&&!sent&&transcript.split(/\r?\n/).some(line=>line.trim()==='puzzle_idle')){
        sent=true;
        try{writeFileSync(buttonFile,'hold:W,wait,key:E,wait',{flag:'wx'});}
        catch(error){sendError=error;}
      }
    });
  }
  retry=setTimeout(connect,250);
  return ()=>{
    closed=true;clearTimeout(retry);socket?.destroy();
    if(sendError)throw sendError;
    if(buttonFile)console.log('Switch Use sent after live idle',sent);
    return transcript;
  };
}

async function stageCopiedCampaign(context,build,engine,bankMap){
  const output=await assertQaOutputPath(path.resolve(build.output),{reservationBytes:0});
  const map=path.basename(output,'.map');
  const hash=async file=>{
    const input=await fs.open(file,'r');
    try{
      const sha=crypto.createHash('sha256');
      for await(const chunk of input.createReadStream({autoClose:false}))sha.update(chunk);
      return sha.digest('hex');
    }finally{await input.close();}
  };
  const dir=path.join(context.directory,'squad-game');
  await fs.mkdir(dir);
  for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(dir,name));
  const banks={};
  for(const name of ['bitmaps.map','sounds.map','loc.map'])banks[name]=await hash(path.join(path.dirname(bankMap),name));
  const {files,copy}=await privateCeFiles({output},{map,cache:build.sha256},banks,hash,map,{data:dir,engine,nativeMap:bankMap});
  const runtime=await hash(path.join(engine,'forerunner.exe'));
  for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
    const input=path.join(engine,name);
    await copy(input,path.join(dir,name),name==='forerunner.exe'?runtime:await hash(input));
  }
  const logs=path.join(dir,'logs');
  const env=privateCaptureEnv(dir,'d3d11',map+'@ce:coop','',logs,true);
  for(const key of Object.keys(env))if(key.startsWith('HALO_PATHTRACE_'))delete env[key];
  Object.assign(env,{HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',HALO_TEST_INPUT:'menu:wait',
    HALO_NETWORK_TEST_ACTORS:'0.2',HALO_EXIT_AFTER:build.crossing?'62':'18',HALO_SCREENSHOT_LIMIT:'2'});
  return {output,map,hash,dir,banks,files,copy,runtime,logs,env};
}
async function verifyCopiedCampaign(context,run,build,engine,bankMap){
  const {output,map,hash,dir,banks,files,copy,runtime,logs,env}=await stageCopiedCampaign(context,build,engine,bankMap);
  if(build.commandPoints)Object.assign(env,{HALO_NETWORK_TEST_ACTORS:'0.05',HALO_EXIT_AFTER:'28',HALO_NETWORK_TEST_SHOOT:'0',HALO_NETWORK_TEST_KILL:'0'});
  if(build.crew)console.log('Crew cache',build.sha256);
  if(build.single||build.crew||build.kitWeapon)Object.assign(env,{HALO_NETWORK_TEST_ACTORS:'0.1',HALO_NETWORK_TEST_ITEMS:'1'});
  if(build.gradeWalk)Object.assign(env,{HALO_TEST_INPUT:'menu:'+[
    ...Array(8).fill('wait'),...Array(11).fill('hold:W'),...Array(12).fill('hold:S'),'wait'].join(','),HALO_EXIT_AFTER:'36'});
  if(build.wingWalk)Object.assign(env,{HALO_TEST_INPUT:'menu:'+[
    ...Array(8).fill('wait'),...Array(25).fill('hold:W'),'wait'].join(','),HALO_EXIT_AFTER:'36'});
  if(build.walkArea)Object.assign(env,{HALO_TEST_INPUT:'menu:'+[
    ...Array(8).fill('wait'),...Array(7).fill('hold:W'),'wait'].join(','),HALO_NETWORK_TEST_ACTORS:'0.1',HALO_EXIT_AFTER:'22'});
  const combat=process.env.SPARK_SQUAD_COMBAT==='1';
  const guestWalk=!!build.walkArea&&['guest','row','regroup','expiry'].includes(process.env.SPARK_SQUAD_WALK);
  const paired=build.gradeGuest||guestWalk||combat||process.env.SPARK_SQUAD_COOP==='1';
  if(paired&&!build.gradeGuest&&!guestWalk&&!combat&&!build.crossing)throw Error('Co-op requires the joined-room patrol fixture.');
  // Compare the authored roster. Default per-player growth creates a second
  // copy of the patrol and changes both its identity and its behavior.
  if(paired&&build.passage)env.HALO_NET_COOP_ENEMIES_MODE='none';
  const peers=[{cwd:dir,env}];
  if(paired){
    const guest=path.join(context.directory,'squad-guest');
    await fs.mkdir(guest);
    for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(guest,name));
    for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
      const original=path.join(dir,name);
      await copy(original,path.join(guest,name),await hash(original));
    }
    env.HALO_NETWORK_TEST='host:'+map+'@ce:coop';
    env.HALO_NETWORK_TEST_START='9';
    env.HALO_NET_BROADCAST='127.0.0.232';
    // The armored Marine was still walking home at tick 1686. Give the
    // copied squad time to finish and sample both peers on the same ticks.
    env.HALO_EXIT_AFTER=build.gradeGuest?'49':build.expiry?'42':guestWalk?'36':combat?'46':build.alliedPatrol?'102':'72';
    if(build.alliedPatrol)env.HALO_NETWORK_TEST_ACTORS='0.034';
    if(guestWalk||build.gradeGuest)Object.assign(env,{HALO_TEST_INPUT:'menu:wait',HALO_NET_COOP_PUBLIC:'false'});
    // A menu input script returns before Forerunner applies its ordinary trigger input.
    if(combat||build.regroup)Object.assign(env,{HALO_TEST_INPUT:'',HALO_NETWORK_TEST_AIM_AI:'1',HALO_NETWORK_TEST_ACTORS:'0.1',
      HALO_NETWORK_TEST_SHOOT:'0',HALO_NETWORK_TEST_KILL:'0',HALO_NET_COOP_PUBLIC:'false'});
    peers.push({cwd:guest,env:{...env,
      ...(build.gradeGuest?{HALO_TEST_INPUT:'menu:'+[
        ...Array(16).fill('wait'),...Array(11).fill('hold:W'),...Array(12).fill('hold:S'),'wait'].join(',')}:{}),
      ...(guestWalk?{HALO_NETWORK_TEST_AIM_AI:'0',HALO_TEST_INPUT:'menu:'+[
        ...Array(build.regroup?20:16).fill('wait'),...Array(7).fill('hold:W'),'wait'].join(',')}:{}),
      HALO_NET_ADDRESS:'127.0.0.232',HALO_NET_BROADCAST:'127.0.0.231',
      HALO_NETWORK_TEST:'join',HALO_SAVE_ROOT:path.join(guest,'saves'),HALO_SCREENSHOT_DIR:path.join(guest,'logs'),
      HALO_LOG_ROOT:path.join(guest,'logs'),HALO_CONFIG_FILE:path.join(guest,'config.toml'),HALO_CACHE_ROOT:path.join(guest,'cache')}});
  }
  await context.beginRendering('large');
  const sample=await windowsResources([dir],context.commandGuard);
  intensivePressure(sample,true,0,true,peers.length*capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+peers.length*2550)throw Error('Insufficient headroom for the selected campaign players');
  if(build.switchImport)env.HALO_KEY_ACTION='E';
  if(build.furnished&&!build.switchImport)env.HALO_TEST_INPUT='menu:'+[
    ...Array(14).fill('wait'),...Array(8).fill('hold:S'),'wait'].join(',');
  // HALO_EXIT_AFTER includes campaign loading. Allow the two post-entry
  // observations at simulation seconds 18 and 19 to run before shutdown.
  const endObserver=build.puzzles?await observeCampaign(env,puzzleCues(build.puzzles,build.furnished),build.furnished&&!build.switchImport?34:24,
    build.switchImport?path.join(dir,'switch-input.txt'):undefined):
    build.crew?.garage?await observeCampaign(env,garageCues(build.crew),37):undefined;
  let garageOutput;
  const runs=await Promise.allSettled(peers.map(async({cwd,env})=>{
    const file=path.join(cwd,'logs','session.log');
    const stream=await fs.open(file,'wx');
    try{
      await run(path.join(cwd,'forerunner.exe'),[],{...context,deadlineSeconds:paired?(build.alliedPatrol?117:87):build.crossing?75:build.crew?.garage||build.furnished?50:42},
        {cwd,env,stdio:['ignore',stream.fd,stream.fd]});
    }finally{
      await stream.close();
      const trace=await fs.readFile(file,'utf8');
      console.log(trace.split(/\r?\n/).filter(l=>/cannot|failed|error|network test: (actors |tick )|Custom Edition map/i.test(l)).slice(-6));
    }
    const debug=await fs.readFile(path.join(cwd,'logs','debug.txt'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
    const output=await fs.readFile(file,'utf8');
    // Both streams can contain the same complete simulation, starting again at tick zero.
    if(build.commandPoints&&output.includes('network test: actor ')){
      // Map admission may be written only to debug.txt. Keep its metadata, never its duplicate positions.
      return output+'\n'+debug.split(/\r?\n/).filter(line=>!line.includes('network test: actor ')).join('\n');
    }
    return output+'\n'+debug;
  })).finally(()=>{garageOutput=endObserver?.();});
  for(const [name,sha]of files)assertion(await hash(name)).toBe(sha);
  for(const result of runs)if(result.status==='rejected')throw result.reason;
  if(build.commandPoints)return checkCampaignTrace(runs[0].value,map,build,runtime,null);
  // Capture both paths even if one side lacks a complete crossing.
  const traces=await Promise.allSettled(runs.map(async({value},i)=>checkCampaignTrace(value,map,build,runtime,paired?(i?'client':'host'):null,garageOutput)));
  for(const trace of traces)if(trace.status==='rejected')throw trace.reason;
  const reports=traces.map(trace=>trace.value);
  if(paired)assertion(reports[0].local).not.toBe(reports[1].local);
  if(build.gradeGuest){
    const [host,guest]=reports;
    const other=new Map(guest.route.map(p=>[p.tick,p]));
    const common=host.route.filter(p=>other.has(p.tick));
    const errors=common.map(p=>{const q=other.get(p.tick);return Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);});
    console.log('Grade peer comparison',common.length,Math.max(...errors));
    assertion(common.length).toBeGreaterThan(10);
    assertion(Math.max(...errors)).toBeLessThan(1);
    for(const outbound of [true,false])assertion(common.some(p=>(p.tick<host.farTick)===outbound&&p.x>8&&p.x<12)).toBe(true);
  }
  if(build.expiry){
    const reloads=[...runs[0].value.matchAll(/co-op: reverted (\d+) ticks, clock kept at (\d+)/g)]
      .map(m=>({rewound:+m[1],tick:+m[2]})).sort((a,b)=>a.tick-b.tick);
    const reload=reloads.find(r=>r.rewound>=60&&r.tick>=reports[0].first.tick+60);
    console.log('Campaign reverts',JSON.stringify(reloads));
    console.log('Checkpoint notices',runs[0].value.split(/\r?\n/).filter(l=>/checkpoint|revert|game lost|game over/i.test(l)).slice(-12));
    assertion(reload,'Expected campaign checkpoint after the two-second deadline').toBeDefined();
    const attempts=reports.map(({retry})=>{
      const before=retry.track.filter(p=>p.tick<reload.tick).at(-1);
      const after=retry.track.find(p=>p.tick>reload.tick&&p.health>0);
      const restarted=retry.spawns.filter(a=>a.tick>reload.tick&&a.tick<=reload.tick+30);
      console.log('Restored campaign',JSON.stringify({before,after,first:restarted.slice(0,3)}));
      assertion(before.pos[0]-after.pos[0]).toBeGreaterThan(1);
      assertion(after.tick-reload.tick).toBeLessThanOrEqual(30);
      assertion(restarted.length).toBeGreaterThan(0);
      return {after,restarted};
    });
    assertion(Math.abs(attempts[0].after.pos[0]-attempts[1].after.pos[0])).toBeLessThan(1);
    assertion(attempts[0].restarted.some(a=>attempts[1].restarted.some(b=>b.definition===a.definition&&
      Math.abs(a.tick-b.tick)<=3&&Math.hypot(...a.pos.map((n,j)=>n-b.pos[j]))<0.5))).toBe(true);
  }
  if(guestWalk){
    const [host,client]=reports;
    assertion(host.first.definition).toBe(client.first.definition);
    assertion(Math.abs(host.first.tick-client.first.tick)).toBeLessThanOrEqual(30);
    assertion(Math.abs(host.entered.tick-client.entered.tick)).toBeLessThanOrEqual(30);
    console.log('Guest entrance observed on both peers',JSON.stringify(reports.map(({local,entered,first})=>({local,entered,first}))));
  }
  if(combat){
    const {checker,python,digest}=await reviewedActorChecker(engine);
    const liveHits=new Map(),agreements=new Map();
    const report=path.join(dir,'comparison.json');
    for(const [i,result] of runs.entries()){
      const changes=new Map();
      for(const m of result.value.matchAll(/network test: actor (\d+) (?:host|client) (\w+) (\w+) [-.\d]+ [-.\d]+ [-.\d]+ ([-.\d]+) ([-.\d]+) ([01]) /g)){
        const id=m[2]+'/'+m[3],track=changes.get(id)??[];
        if(!track.length||+m[1]>track.at(-1)[0]&&(+m[6]!==track.at(-1)[2]||+m[4]<track.at(-1)[1]))track.push([+m[1],+m[4],+m[6]]);
        changes.set(id,track);
        const tick=+m[1],body=+m[4];
        // Require the same living actor to have lost health on both peers at the same tick.
        // Exclude duplicate lines in debug.txt, corpses and first sightings already injured.
        if(+m[6]||body<=0||track[0][2]||tick<=track[0][0]||body>=track[0][1])continue;
        const key=id+'@'+tick;
        if(!i)liveHits.set(key,body);
        else if(liveHits.get(key)===body&&!agreements.has(id))agreements.set(id,{tick,body});
      }
      console.log('Observed vitality',i,JSON.stringify([...changes].slice(0,16).map(([id,t])=>[id,t[0],t.at(-1)])));
    }
    console.log('Shared nonlethal damage',JSON.stringify({digest,units:agreements.size,examples:[...agreements].slice(0,4)}));
    await run(python,['-I','-B',checker,...peers.map(p=>path.join(p.cwd,'logs','session.log')),'--require-damage','--json',report],
      {...context,deadlineSeconds:20},{cwd:dir});
    const result=JSON.parse(await fs.readFile(report,'utf8'));
    assertion(result.verdict).toBe('PASS');
    for(const field of ['damaged_units','deaths'])assertion(result.stats[field].common).toBeGreaterThan(0);
    assertion(agreements.size,'Expected shared nonlethal damage before death').toBeGreaterThan(0);
  }
  if(paired&&build.crossing){
    const [host,guest]=reports;
    const matches=[];
    for(const a of host.routes){
      const b=guest.routes.find(track=>track[0].id===a[0].id&&track[0].definition===a[0].definition);
      if(!b)continue;
      const distances=[];
      const peerTicks=new Map(b.map(row=>[row.tick,row]));
      for(const p of a){
        const q=peerTicks.get(p.tick);
        if(q)distances.push(Math.hypot(...q.pos.map((v,i)=>v-p.pos[i])));
      }
      if(distances.length)matches.push({id:a[0].id,samples:distances.length,maxError:Math.max(...distances)});
    }
    console.log('Co-op round trips',matches);
    assertion(matches.some(m=>m.samples>=100&&m.maxError<1),'Expected matching host and guest patrol across both rooms').toBe(true);
  }
  for(const {cwd} of peers){
    const logs=path.join(cwd,'logs');
    const frame=path.join(logs,'frame00180.bmp'),bmp=await fs.readFile(frame);
    assertion(bmp.toString('ascii',0,2)).toBe('BM');
    assertion([bmp.readInt32LE(18),Math.abs(bmp.readInt32LE(22)),bmp.readUInt16LE(28)]).toEqual([640,480,32]);
    const colors=new Set();
    for(let i=bmp.readUInt32LE(10);i+4<=bmp.length;i+=64)colors.add(bmp.readUInt32LE(i)&0xffffff);
    assertion(colors.size).toBeGreaterThan(32);
    console.log(JSON.stringify({compiled:build.sha256,frame:await hash(frame),colors:colors.size}));
  }
}

// Original Spark checks against native telemetry (no runtime code copied).
// Leftover Production's, LeftoverProductionsTeam/Project-Forerunner, network_actors.c
// 5c3266fc173f144cfafcdc424643dbe7b7ff061a and 474545a4756d6a17ae6910f0d9913f87ca6c9965.
// Vehicle item rows: Milenko, ChupathingyCE/chupathingyce #761, 44f90160c8d4a3b370747280f2c7eeeb861dd58a.
function checkCrewTrace(log,{crew,names},garageOutput){
  const {driver,passenger,vehicle,driverSeat,passengerSeat,vehiclePath}=crew;
  assertion([driver,passenger,vehicle].every(v=>typeof v==='string'&&v.trim())).toBe(true);
  const roles=[driver,passenger].map(n=>names.indexOf(n));
  assertion(roles.every(i=>i>=0)&&roles[0]!==roles[1],'Expected distinct named crew encounters').toBe(true);
  const controls=new Map(),frames=new Map(),items=[];
  for(const m of log.matchAll(/network test: ai control (\d+) ([0-9a-f]{8}) [^\r\n]*? encounter (-?\d+)\b/g)){
    const role=roles.indexOf(+m[3]);
    if(role!==-1)controls.set(m[1]+'/'+m[2],role);
  }
  const normalize=p=>p.trim().replaceAll('\\','/').toLowerCase().replace(/\.vehicle$/,'');
  for(const m of log.matchAll(/network test: item (\d+) (\d+) [-.\d]+ [-.\d]+ [-.\d]+ -?\d+ [01] ([^\r\n]+)/g)){
    if(vehiclePath)items.push({tick:+m[1],slot:+m[2],path:normalize(m[3])});
  }
  const actorLines=log.split(/\r?\n/).filter(line=>line.includes('network test: actor '));
  console.log('Crew samples',JSON.stringify({control:[...controls].slice(0,2),first:actorLines.slice(0,2),during:actorLines.slice(13,15),last:actorLines.slice(-2)}));
  // Only join records sampled in the same tick. Unrelated bipeds and other
  // crews must not supply the second seat or the later dismount.
  for(const m of log.matchAll(/network test: actor (\d+) (?:local|host) ([0-9a-f]{8}) [0-9a-f]{8} [-.\d]+ [-.\d]+ [-.\d]+ ([-.\d]+) [-.\d]+ ([01]) ([0-9a-f]{8}) (-?\d+) [01]\b/g)){
    const role=controls.get(m[1]+'/'+m[2]);
    if(role===undefined||!(+m[3]>0)||m[4]!=='0')continue;
    const pair=frames.get(+m[1])??[];
    if(pair[role]&&pair[role].id!==m[2])throw Error('Use one AI per assigned seat.');
    pair[role]={id:m[2],parent:m[5],seat:+m[6]};
    frames.set(+m[1],pair);
  }
  const changes=[];
  let boarded,previous,lastTogether;
  for(const [tick,[d,p]] of frames){
    const key=JSON.stringify([d,p]);
    if(key!==previous){changes.push({tick,driver:d,passenger:p});previous=key;}
    if(!d||!p||d.id===p.id)continue;
    if(!boarded){
      if(d.parent==='ffffffff'||p.parent!==d.parent||d.seat<0||p.seat<0||d.seat===p.seat)continue;
      if(driverSeat!=null&&d.seat!==driverSeat||passengerSeat!=null&&p.seat!==passengerSeat)continue;
      boarded={tick,driver:d,passenger:p};
      lastTogether=tick;
      continue;
    }
    if(tick<=lastTogether||tick-lastTogether>7)throw Error('Missing consecutive crew samples from tick '+lastTogether+' to '+tick);
    if(d.id!==boarded.driver.id||p.id!==boarded.passenger.id||d.parent!==boarded.driver.parent||d.seat!==boarded.driver.seat)
      throw Error('Crew or driver seat changed before selective exit: '+JSON.stringify(changes.slice(-4)));
    if(p.parent==='ffffffff'&&p.seat===-1){
      // Four seconds at 30 ticks/s, allowing up to half a second for boarding
      // and sampling. Require time actually observed in both seats.
      const seatedTicks=lastTogether-boarded.tick;
      assertion(seatedTicks,'Expected at least 3.5 seconds seated: '+JSON.stringify(changes.slice(-5))).toBeGreaterThanOrEqual(105);
      const slot=parseInt(d.parent,16)&0xffff;
      const transport=items.filter(i=>i.slot===slot&&i.tick>=boarded.tick&&i.tick<=tick);
      if(transport.length)assertion(transport.every(i=>i.path===normalize(vehiclePath)),
        'Unexpected vehicle at native parent slot: '+JSON.stringify(transport.slice(0,4))).toBe(true);
      const proof={crew,boarded,seatedTicks,exited:{tick,driver:d,passenger:p},slot,observedVehiclePath:transport[0]?.path??null};
      if(crew.garage){
        // The runtime mirrors its console to debug.txt. Collapse only identical cues.
        const cues=[...new Map([...log.matchAll(/network test: cue at tick (\d+): ([^\r\n]+)/g)].map(m=>[m[0],{tick:+m[1],command:m[2]}])).values()];
        const markers=garageOutput.split(/\r?\n/).map(s=>s.trim()).filter(s=>/^garage_\w+$/.test(s));
        console.log('Garage observations',JSON.stringify({changes:changes.slice(-6),markers,cues,tail:garageOutput.slice(-480)}));
        assertion(cues).toHaveLength(9);
        const [before,both,last,empty,rest,load,again,leave,closed]=cues;
        const next=crew.garage.copy?.vehicle??'crew_transport';
        assertion(load.command).toContain('vehicle_load_magic (unit '+next+') "P-riderLF" (ai_actors '+passenger+')');
        assertion(leave.command).toContain('vehicle_unload '+next+' "p-riderlf"');
        assertion(d.seat).toBeGreaterThan(1);
        const after=Array.from(frames).filter(([t])=>t>last.tick);
        const left=after.find(([,pair])=>pair[0]?.id===d.id&&pair[1]?.id===p.id&&
          pair.every(person=>person.parent==='ffffffff'&&person.seat===-1));
        console.log('Last exit samples',JSON.stringify({left,last:after.at(-1)}));
        assertion(left,'The second Marine must leave after the eight-second ride').toBeDefined();
        assertion(left[0]-boarded.tick).toBeGreaterThanOrEqual(225);
        assertion(before.tick).toBeLessThan(boarded.tick);
        assertion(both.tick).toBeGreaterThan(boarded.tick);
        assertion(both.tick).toBeLessThan(lastTogether);
        assertion(last.tick).toBeGreaterThan(tick);
        const sample=t=>[...frames].find(([time])=>time>=t&&time<=t+6)?.[1];
        assertion(sample(last.tick)).toEqual([d,p]);
        assertion(left[0]).toBeLessThan(empty.tick);
        for(const t of [empty.tick,rest.tick])assertion(sample(t)).toEqual(left[1]);
        const nextRider=sample(again.tick)?.[1];
        assertion(nextRider).toBeDefined();
        if(crew.garage.copy){
          assertion(nextRider.parent).not.toBe('ffffffff');
          const nextSlot=parseInt(nextRider.parent,16)&0xffff;
          assertion(nextSlot).not.toBe(slot);
          assertion(items.some(i=>i.slot===nextSlot&&i.tick>=load.tick&&i.tick<leave.tick&&i.path===normalize(vehiclePath))).toBe(true);
          assertion(sample(again.tick)).toEqual([left[1][0],{...boarded.passenger,parent:nextRider.parent}]);
          proof.copiedSlot=nextSlot;
        }else assertion(sample(again.tick)).toEqual([left[1][0],boarded.passenger]);
        assertion(sample(closed.tick)).toEqual(left[1]);
        assertion(markers).toEqual(['garage_before','garage_both','garage_last','garage_empty','garage_rest','garage_again','garage_closed']);
        proof.garage={markers,exit:left[0],ticks:cues.map(c=>c.tick)};
      }
      console.log('Selective AI exit',JSON.stringify(proof));
      return proof;
    }
    lastTogether=tick;
    if(p.parent!==boarded.passenger.parent||p.seat!==boarded.passenger.seat)
      throw Error('Passenger moved into another seat: '+JSON.stringify(changes.slice(-4)));
  }
  throw Error('No live selective exit: '+JSON.stringify({crew,roles,controls:controls.size,changes:changes.slice(-10),items:items.slice(0,4)}));
}

// Join the current inventory slot to the same living unit, item and holder
// in one simulation tick. Peer-local object indices can differ.
function checkStageWeapons(log,role,actors,groups,path){
  const held=new Map(),equipped=[],samples=[];
  for(const m of log.matchAll(/network test: item (\d+) (\d+) [-.\d]+ [-.\d]+ [-.\d]+ (-?\d+) [01] ([^\r\n]+)/g)){
    if(+m[3]>=0)held.set(m[1]+'/'+m[2]+'/'+m[3],m[4].trim().replaceAll('\\','/').toLowerCase().replace(/\.weapon$/,''));
  }
  const alive=new Set(actors.map(a=>a.tick+'/'+a.id));
  for(const m of log.matchAll(/network test: unit weapons (\d+) (host|client) ([0-9a-f]{8}) ((?:[0-9a-f]{8} ){4})current ([0-3])\b/g)){
    if(m[2]!==role||!alive.has(m[1]+'/'+m[3]))continue;
    const slot=groups.findIndex(group=>group.has(m[3]));
    if(slot===-1||equipped[slot])continue;
    const weapon=m[4].split(' ')[+m[5]];
    if(weapon==='ffffffff')continue;
    const tag=held.get(m[1]+'/'+(parseInt(weapon,16)&65535)+'/'+(parseInt(m[3],16)&65535));
    const sample={tick:+m[1],id:m[3],weapon,tag};
    if(samples.length<4||tag)samples.push(sample);
    if(tag===path)equipped[slot]=sample;
  }
  console.log('Transferred fight weapons',JSON.stringify({role,equipped,samples:samples.slice(-5),held:[...held].slice(0,5)}));
  for(const i of [0,1])assertion(equipped[i]?.tag,role+' stage '+(i+1)+' equipped weapon').toBe(path);
  assertion(equipped[0].id).not.toBe(equipped[1].id);
  assertion(equipped[0].tick).toBeLessThan(equipped[1].tick);
  return equipped;
}

function checkCampaignTrace(log,map,build,runtime,role,garageOutput){
  const marker=log.split(/\r?\n/).find(l=>l.toLowerCase().includes('custom edition map '+map.toLowerCase()+'@ce:')&&/\d+ tags, \d+ model parts/.test(l));
  const ticks=[...log.matchAll(/network test: tick (\d+) player 0: \([-\d.]+ [-\d.]+ [-\d.]+\) h([\d.]+)\//g)]
    .filter(m=>Number(m[2])>0).map(m=>Number(m[1]));
  const actorRows=[...log.matchAll(/network test: actor (\d+) (?:host|local|client) (\w+) (\w+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([-.\d]+) ([01]) /g)]
    .filter(m=>!role||m[0].includes(' '+role+' '));
  const actors=actorRows.filter(m=>+m[7]>0&&m[9]==='0').map(m=>({tick:+m[1],id:m[2],definition:m[3],pos:m.slice(4,7).map(Number)}));
  if(build.commandPoints){
    assertion(marker).toBeTruthy();
    assertion(log.includes('renderer=bgfx-d3d11')).toBe(true);
    assertion(ticks.some(t=>t>=90)).toBe(true);
    const [start,mid,end]=build.commandPoints;
    const samples=actorRows.map(m=>({tick:+m[1],id:m[2],type:m[3],pos:m.slice(4,7).map(Number),alive:+m[7]>0&&m[9]==='0'}));
    const controlled=[...log.matchAll(/network test: ai control (\d+) ([0-9a-f]{8}) [^\r\n]*? encounter 0\b/g)];
    const ids=new Set(controlled.map(m=>m[2]));
    console.log('Patrol samples',JSON.stringify({ids:[...ids],points:build.commandPoints,rows:samples.filter((_,i)=>i%30===0).slice(0,16)}));
    const close=(row,point)=>Math.hypot(...point.map((v,i)=>v-row.pos[i]))<0.45;
    // The runtime interleaves all world bipeds. Follow one native encounter unit, including death samples.
    const actor=samples.find(row=>ids.has(row.id)&&row.tick<=90&&row.alive&&close(row,start));
    const rows=samples.filter(row=>row.id===actor?.id);
    const targets=new Map();
    for(const [,tick,id,state,target] of log.matchAll(/network test: ai control (\d+) (\w+) ([^\r\n]*?) target ([-.\d]+ [-.\d]+ [-.\d]+)/g)){
      if(id===actor?.id){
        const key=target+' '+state.match(/action \d+/)?.[0];
        if(!targets.has(key))targets.set(key,{first:tick});
        Object.assign(targets.get(key),{last:tick,state});
      }
    }
    console.log('PATROL_TARGETS',JSON.stringify({geometry:build.patrolGeometry,targets:[...targets].slice(-6)}));
    const first=rows.findIndex(row=>row.tick<=90&&row.alive&&close(row,start));
    assertion(first,'Missing living actor at the authored start').toBeGreaterThanOrEqual(0);
    let middle=false;
    for(let i=first+1;i<rows.length;i++){
      const prev=rows[i-1],row=rows[i];
      if(row.tick===prev.tick&&row.alive&&row.type===prev.type&&row.pos.every((v,j)=>v===prev.pos[j]))continue;
      assertion(row.alive&&row.type===prev.type&&row.tick>prev.tick&&row.tick-prev.tick<=7,JSON.stringify({prev,row})).toBe(true);
      assertion(Math.hypot(...row.pos.map((v,j)=>v-prev.pos[j]))).toBeLessThan(.7);
      if(close(row,mid))middle=true;
      if(middle&&close(row,end)){
        assertion(ids.has(row.id),'Missing native encounter ownership').toBe(true);
        console.log('PATROL_PLAY',JSON.stringify({runtime,sha256:build.sha256,actor:row.id,first:rows[first],end:row,samples:i-first+1}));
        return;
      }
    }
    throw Error('Patrol missed '+(middle?'endpoint':'midpoint')+' '+JSON.stringify({last:rows.at(-1),nearest:build.commandPoints.map(point=>Math.min(...rows.map(row=>Math.hypot(...point.map((v,i)=>v-row.pos[i])))))}));
  }
  const groups=[build.starts.slice(0,2).flat(),build.starts.slice(2).flat()];
  // Compare both groups at the same early simulation instant, before traversal could mimic a duplicate.
  const near=[...new Set(actors.filter(a=>a.tick>0&&a.tick<=90).map(a=>a.tick))]
    .map(tick=>groups.map(starts=>actors.find(a=>a.tick===tick&&starts.some(p=>Math.hypot(...p.map((x,i)=>x-a.pos[i]))<2))))
    .find(pair=>pair[0]&&pair[1]&&pair[0].id!==pair[1].id);
  console.log(JSON.stringify({runtime,marker,tick:ticks.at(-1),firstActors:actors.slice(0,4),near}));
  assertion(marker).toBeTruthy();
  assertion(log.includes('renderer=bgfx-d3d11')).toBe(true);
  assertion(ticks.some(t=>t>=90)).toBe(true);
  if(build.single){
    const controls=new Set(),items=new Map();
    for(const m of log.matchAll(/network test: ai control (\d+) ([0-9a-f]{8}) [^\r\n]*? encounter 0\b/g))controls.add(m[1]+'/'+m[2]);
    for(const m of log.matchAll(/network test: item (\d+) (\d+) [-.\d]+ [-.\d]+ [-.\d]+ (-?\d+) [01] ([^\r\n]+)/g)){
      if(+m[3]>=0)items.set(m[1]+'/'+m[2]+'/'+m[3],m[4].trim().replaceAll('\\','/').toLowerCase().replace(/\.weapon$/,''));
    }
    const spawned=new Set(actors.filter(a=>a.tick>0&&a.tick<=90&&build.starts[0].some(p=>Math.hypot(...p.map((x,i)=>x-a.pos[i]))<2)).map(a=>a.id));
    for(const m of log.matchAll(/network test: unit weapons (\d+) (?:host|local) ([0-9a-f]{8}) ((?:[0-9a-f]{8} ){4})current ([0-3])\b/g)){
      const id=m[2],weapon=m[3].split(' ')[+m[4]];
      if(!spawned.has(id)||!controls.has(m[1]+'/'+id)||weapon==='ffffffff'||!actors.some(a=>a.id===id&&a.tick===+m[1]))continue;
      const tag=items.get(m[1]+'/'+(parseInt(weapon,16)&65535)+'/'+(parseInt(id,16)&65535));
      if(tag===build.single.weapon){
        console.log('Equipped squad weapon',JSON.stringify({tick:+m[1],id,weapon,tag}));
        return;
      }
    }
    throw Error('No live squad weapon match '+JSON.stringify({spawned:[...spawned],controls:controls.size,items:[...items].slice(0,8),slots:log.split(/\r?\n/).filter(l=>l.includes('unit weapons')).slice(0,3)}));
  }
  if(build.wingWalk||build.gradeWalk){
    const lines=log.split(/\r?\n/).filter(s=>s.includes('network test: tick ')&&(!role||s.includes(' player 1: (')));
    const local=role?Number(lines.at(-1)?.match(/\| local ([01]) camera/)?.[1]):0;
    assertion([0,1]).toContain(local);
    const walker=role==='host'?1-local:local;
    const samples=lines.flatMap(line=>[...line.matchAll(/ player ([01]): \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\//g)]
      .map(m=>({tick:Number(line.match(/network test: tick (\d+)/)?.[1]),slot:+m[1],x:+m[2],y:+m[3],z:+m[4],health:+m[5]}))).filter(p=>p.tick>0);
    const track=samples.filter(p=>p.slot===walker);
    console.log('Wing route',JSON.stringify(track.slice(0,30)));
    if(build.gradeWalk){
      const far=track.findIndex(p=>p.x>=15&&Math.abs(p.z-1)<.1);
      assertion(far).toBeGreaterThan(0);
      assertion(track[0].x).toBeLessThan(3);
      const back=track.findIndex((p,i)=>i>far&&p.x<6);
      assertion(back).toBeGreaterThan(far);
      const route=track.slice(0,back+1);
      for(const leg of [route.slice(0,far),route.slice(far)])
        assertion(leg.some(p=>p.x>8&&p.x<12&&p.z>0&&p.z<1)).toBe(true);
      for(const [i,p] of route.entries()){
        assertion(p.health).toBeGreaterThan(0);
        assertion(Math.abs(p.y)).toBeLessThan(2);
        assertion(Math.abs(p.z-Math.max(0,Math.min(1,(p.x-8)/4)))).toBeLessThan(.15);
        if(!i)continue;
        const prev=route[i-1];
        assertion(p.tick).toBeGreaterThan(prev.tick);
        assertion(p.tick-prev.tick).toBeLessThanOrEqual(30);
        assertion(Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)).toBeLessThan(3);
      }
      console.log('Grade round trip',role,route[0],route[far],route[back]);
      if(role){
        const idle=samples.filter(p=>p.slot!==walker&&p.tick<=route[back].tick);
        assertion(idle.length).toBeGreaterThan(10);
        assertion(idle.every(p=>p.x<6&&p.health>0)).toBe(true);
        return {local,route,farTick:route[far].tick};
      }
    }else{
    const finish=track.findIndex(p=>p.y>=38);
    assertion(finish).toBeGreaterThan(0);
    assertion(Math.abs(track[0].y)).toBeLessThan(4);
    const route=track.slice(0,finish+1);
    for(const [i,p] of route.entries()){
      assertion(p.health).toBeGreaterThan(0);
      assertion(Math.abs(p.x)).toBeLessThan(2);
      assertion(Math.abs(p.z)).toBeLessThan(1);
      if(!i)continue;
      const prev=route[i-1];
      assertion(p.tick).toBeGreaterThan(prev.tick);
      assertion(p.tick-prev.tick).toBeLessThanOrEqual(30);
      assertion(Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)).toBeLessThan(3);
    }
    console.log('Crossed direct join, fitted portal and far room', [6,27.875,38].map(y=>route.find(p=>p.y>=y)));
    }
  }
  if(build.puzzles)return checkPuzzles(log,build.puzzles,garageOutput,build.furnished);
  if(build.crew)return checkCrewTrace(log,build,garageOutput);
  if(build.walkArea){
    const {position,dimensions}=build.walkArea;
    const samples=log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')&&(!role||l.includes(' player 0: (')&&l.includes(' player 1: (')));
    const local=role?Number(samples.at(-1)?.match(/\| local ([01]) camera/)?.[1]):0;
    assertion([0,1]).toContain(local);
    const walker=role==='host'?1-local:local;
    const rows=samples.flatMap(line=>{
      const tick=Number(line.match(/network test: tick (\d+)/)?.[1]);
      return [...line.matchAll(/ player ([01]): \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\//g)]
        .map(m=>({tick,slot:+m[1],pos:m.slice(2,5).map(Number),health:+m[5]}));
    });
    const track=rows.filter(p=>p.slot===walker)
      .filter(p=>p.tick>0).sort((a,b)=>a.tick-b.tick)
      .filter((p,i,list)=>!i||p.tick!==list[i-1].tick);
    const inside=p=>p.pos.every((x,i)=>Math.abs(x-position[i])<=dimensions[i]/2);
    const entered=track.find(inside);
    actors.sort((a,b)=>a.tick-b.tick);
    const nearStart=(a,index)=>build.starts[index].some(p=>Math.hypot(...p.map((x,i)=>x-a.pos[i]))<2);
    const first=build.regroup?actors.find(a=>nearStart(a,1)):actors[0];
    // Keep the equipment evidence independent from the guest crossing check.
    if(build.kitWeapon){
      const firstIds=new Set(actors.filter(a=>a.tick>0&&a.tick<=90&&nearStart(a,0)).map(a=>a.id));
      const nextIds=new Set(actors.filter(a=>nearStart(a,1)&&!firstIds.has(a.id)).map(a=>a.id));
      console.log('Fight at the entrance',role,log.split(/\r?\n/).filter(line=>/network test: tick (330|360|390) player/.test(line)).slice(0,3));
      checkStageWeapons(log,role,actors,[firstIds,nextIds],build.kitWeapon);
    }
    const initial=build.regroup?actors.filter(a=>nearStart(a,0)&&a.tick<entered?.tick):[];
    const ids=new Set(initial.map(a=>a.id));
    const deaths=actorRows.filter(m=>m[9]==='1'&&ids.has(m[2])).map(m=>+m[1]).sort((a,b)=>a-b);
    if(build.regroup)console.log('Regroup',JSON.stringify({role,initial:initial[0],ids:[...ids],death:deaths[0],first}));
    console.log('Campaign entrance',JSON.stringify({role,local,walker,position,dimensions,track:track.slice(0,20),first}));
    assertion(entered,'Expected a sampled player inside the entrance').toBeDefined();
    const outside=track.filter(p=>p.tick<entered.tick);
    assertion(outside.length).toBeGreaterThan(1);
    assertion(outside.every(p=>!inside(p)&&p.health>0)&&entered.health>0).toBe(true);
    if(role){
      const host=rows.filter(p=>p.slot!==walker&&p.tick>0&&p.tick<=entered.tick);
      assertion(host.length).toBeGreaterThan(1);
      assertion(host.every(p=>p.pos[0]<8&&!inside(p))).toBe(true);
    }
    if(role||process.env.SPARK_SQUAD_WALK==='joined'){
      assertion(position[0]-dimensions[0]/2).toBeGreaterThan(8);
      assertion(track[0].pos[0]).toBeLessThan(4);
      assertion(entered.pos[0]).toBeGreaterThan(8);
      for(let i=1;i<=outside.length;i++){
        assertion(track[i].tick-track[i-1].tick).toBeLessThanOrEqual(30);
        assertion(Math.hypot(...track[i].pos.map((v,j)=>v-track[i-1].pos[j]))).toBeLessThan(3);
      }
    }
    assertion(first?.tick).toBeGreaterThan(outside.at(-1).tick);
    assertion(first.tick).toBeLessThanOrEqual(entered.tick+30);
    if(build.regroup){
      assertion(initial[0]?.tick).toBeLessThan(deaths[0]);
      assertion(deaths[0]).toBeLessThan(outside.at(-1).tick);
      assertion(ids.has(first.id)).toBe(false);
    }else assertion(nearStart(first,0)).toBe(true);
    const retry=build.expiry?{track,spawns:actors.filter(a=>nearStart(a,1))}:undefined;
    if(retry)console.log('Wave samples',JSON.stringify(retry.spawns.filter((a,i)=>!i||a.tick!==retry.spawns[i-1].tick).filter((_,i)=>i%10===0)));
    if(retry)console.log('Guest checkpoint track',JSON.stringify(track.filter(p=>p.tick>=entered.tick)));
    return {local,entered,first,retry};
  }
  assertion(near,'Expected living actors at both authored spawn groups on the same early tick').toBeDefined();
  let local;
  let routes=[];
  if(role){
    const paired=log.split(/\r?\n/).filter(line=>line.includes('network test: tick ')&&line.includes(' player 0: (')&&line.includes(' player 1: ('));
    console.log(role,'two-player ticks',paired.length,paired.at(-1));
    assertion(paired.length).toBeGreaterThan(5);
    local=Number(paired.at(-1).match(/\| local ([01]) camera/)?.[1]);
    assertion([0,1]).toContain(local);
  }
  if(build.crossing){
    // Tie both sides of the passage to one continuously observed living unit.
    const tracks=new Map();
    for(const actor of actors){
      if(!tracks.has(actor.id))tracks.set(actor.id,[]);
      const track=tracks.get(actor.id);
      // Some runtime builds mirror the console log in debug.txt.
      if(!track.length||actor.tick>track.at(-1).tick)track.push(actor);
    }
    // Mirror only the test axis for a patrol starting in the copied room at X=20.
    const x=actor=>build.reversePatrol?20-actor.pos[0]:actor.pos[0];
    const candidates=[...tracks.values()].filter(t=>t[0].tick<=30&&x(t[0])<4);
    if(build.passage)console.log('Passage travel',role,candidates.map(t=>({
      id:t[0].id,first:t[0].tick,last:t.at(-1).tick,furthest:Math.max(...t.map(x)),end:x(t.at(-1))
    })));
    if(build.passage&&role!=='client'){
      const squad=build.names.indexOf(build.reversePatrol?'gs_patrol_2_copy1':'gs_patrol_2');
      assertion(squad).toBe(build.reversePatrol?3:1);
      const controls=[...log.matchAll(/network test: ai control (\d+) (\w+) [^\r\n]*? encounter (\d+)\b/g)]
        .filter(m=>Number(m[3])===squad);
      console.log('Passage orders',controls.filter((_,i)=>i%30===0).slice(0,10).map(m=>m[0]));
      const teams=new Set(controls.map(m=>m[0].match(/actor_team (-?\d+) body_team (-?\d+)/)?.slice(1).join('/')));
      console.log('Patrol actor/body teams',role,[...teams]);
      if(build.marinePatrol)assertion([...teams]).toEqual(['2/2']);
      assertion(candidates).toHaveLength(1);
      assertion(controls.some(m=>+m[1]<=30&&m[2]===candidates[0][0].id),'Patrolling encounter at start').toBe(true);
    }
    console.log('Patrol travel',JSON.stringify(candidates.map(t=>[t[0].id,t.filter((_,i)=>i%(build.alliedPatrol?30:5)===0).map(a=>a.pos.map(v=>+v.toFixed(2)))]).slice(0,6)));
    const nearDoor=build.passage?8:7.94, insideFarRoom=build.passage?13:10;
    routes=candidates.filter(track=>{
      let outbound=false,far=false,inbound=false;
      for(let i=1;i<track.length;i++){
        const a=track[i-1],b=track[i];
        if(b.tick<=a.tick||b.tick-a.tick>7||Math.hypot(...a.pos.map((n,j)=>n-b.pos[j]))>1.5)return false;
        if(Math.abs(b.pos[1]+(build.passage?0:2))>2||Math.abs(b.pos[2])>1)return false;
        if(build.passage&&(b.definition!==a.definition||b.id!==a.id))return false;
        if(x(a)<nearDoor&&x(b)>=nearDoor)outbound=true;
        if(outbound&&x(b)>=insideFarRoom)far=true;
        if(far&&x(a)>=nearDoor&&x(b)<nearDoor)inbound=true;
        if(inbound&&x(b)<=3){
          if(build.passage)console.log('Returned to patrol room',role,b.id,b.tick,b.pos);
          return true;
        }
      }
      return false;
    });
    assertion(routes[0],'No continuous outbound and return patrol between rooms').toBeDefined();
    console.log('Round trip actors',role,routes.map(t=>t[0].id));
  }
  return {local,routes};
}

async function captureCeView(page,map,engine,restart){
  const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const sha=await hash(map);
  expect(sha).toBe('81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c');
  const {settings}=await invoke(page,'bootstrap');
  await invoke(page,'save_settings',{settings:{...settings,onboardingCompleted:true,autoBuild:false,resourceDirectory:path.dirname(map)}});
  const [opened]=await invoke(page,'import_paths',{paths:[map]});
  expect(opened.inspection.sha256).toBe(sha);
  await page.reload();
  await chooseTool(page,'Map library');
  const card=page.locator('.map-card[data-project-id="'+opened.project.id+'"]');
  await expect(card).toBeVisible({timeout:12000});
  await card.click();
  await chooseTool(page,'Machinima');
  await expect(page.getByTestId('director-stage')).toBeVisible({timeout:15000});
  const {data,files,copy}=await privateCeFiles({output:map},{map:'bloodgulch',cache:sha},
    opened.project.source.resourceSha256,hash,'bloodgulch',{engine,nativeMap:map});
  const dir=await finishStorage.createScratch('ce-camera');
  for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(dir,name));
  for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
    const src=path.join(engine,name);
    await copy(src,path.join(dir,name),await hash(src));
  }
  const logs=path.join(dir,'logs');
  const env=privateCaptureEnv(dir,'d3d11','bloodgulch@ce:slayer','',logs,true);
  delete env.HALO_PATHTRACE_SCENE;
  delete env.HALO_PATHTRACE_TEXTURES;
  Object.assign(env,{HALO_DATA_ROOT:data,HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',
    HALO_NET_MAP_DOWNLOAD:'false',HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',
    HALO_CONSOLE_LOG:'all',HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',
    HALO_TEST_INPUT:'menu:wait',HALO_EXIT_AFTER:'18',HALO_SCREENSHOT_EVERY:'150',HALO_SCREENSHOT_LIMIT:'3',
    HALO_NET_RECORD_MY_GAMES:'true',HALO_NET_RECORD_PLAYER_VIEW:'true'});
  const sample=await windowsResources([data],finishStorage.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2550)throw Error('Insufficient headroom for one rendered client');
  const exe=path.join(dir,'forerunner.exe'),runtime=await hash(exe);
  const run=await runOwned(exe,[],{cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:42000,maxBuffer:16000000});
  const log=run.stdout+run.stderr+await fs.readFile(path.join(logs,'debug.txt'),'utf8').catch(()=>''),bmp=path.join(logs,'frame00300.bmp');
  console.log('CE rendered reference',runtime,log.split(/\r?\n/).filter(l=>/\.hrec|network test: tick .*player 0:/.test(l)).slice(-3));
  expect(log).toMatch(/Custom Edition map bloodgulch@ce: [1-9]\d* tags, [1-9]\d* model parts/i);
  expect(log).toContain('renderer=bgfx-d3d11');
  for(const [file,expected] of files)expect(await hash(file)).toBe(expected);
  const {reviewRecordedFrame}=await import('../tests/ui/helpers/ceRecordedView.mjs');
  const review=await reviewRecordedFrame({page,roots:[data,dir],sha,bmp,projectId:opened.project.id,restart,state});
  return {runtime,frame:await hash(bmp),...review};
}

async function privateCeFiles(build,proof,banks,hash,map='bloodgulch',fixture={}){
  const expect=assertion;
  const data=fixture.data??await finishStorage.createScratch('private-match-data');
  const engine=fixture.engine??path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER);
  const files=[];
  async function copy(input,output,sha,tracked=files){
    expect(sha).toMatch(/^[a-f0-9]{64}$/i);
    await fs.copyFile(input,output,fs.constants.COPYFILE_EXCL);
    expect(await hash(output)).toBe(sha);
    tracked.push([output,sha]);
  }
  expect(map).toMatch(/^[a-zA-Z0-9_-]+$/);
  expect(path.basename(build.output)).toBe(map+'.map');
  expect(proof.map).toBe(map);
  for(const name of ['maps','maps_ce'])await fs.mkdir(path.join(data,name));
  const ui=path.join(engine,'maps/ui.map');
  await copy(ui,path.join(data,'maps/ui.map'),await hash(ui));
  for(const name of ['bitmaps.map','sounds.map','loc.map'])
    await copy(path.join(path.dirname(fixture.nativeMap??nativeMap),name),path.join(data,'maps_ce',name),banks[name]);
  await copy(build.output,path.join(data,'maps_ce',map+'.map'),proof.cache);
  return {data,engine,files,copy};
}


// Use a shared color patch in both stock bitmaps. Pick the same normalized
// coordinates once, before import, independently of the final game frames.
// This keeps the footprint inside the flag cloth at every valid player start.
async function verifyServerPlan(page,map,restart){
  const {unzipSync}=await import('three/addons/libs/fflate.module.js');
  const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  const directory=path.dirname(map),gameRoot=path.dirname(directory);
  const sourceSha=sha(await fs.readFile(map)),second=path.join(directory,'sidewinder.map');
  const secondSha=sha(await fs.readFile(second));
  expect(sourceSha).toBe('81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c');
  const boot=await invoke(page,'bootstrap');
  await invoke(page,'save_settings',{settings:{...boot.settings,autoBuild:false,onboardingCompleted:true,resourceDirectory:directory}});
  await invoke(page,'register_runtime',{registration:{id:crypto.randomUUID(),runtimeId:'haloCustomEdition',root:gameRoot,
    executable:path.join(gameRoot,'haloce.exe'),dataRoot:gameRoot,version:null,networkVersion:null}});
  const [{project,inspection}]=await invoke(page,'import_paths',{paths:[map]});
  expect(inspection.sha256).toBe(sourceSha);
  await page.reload();
  const enter=async()=>{
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+project.id+'"]').click({timeout:15000});
    await page.locator('[data-map-tab-id="'+project.id+'"]').waitFor({state:'attached',timeout:20000});
    await chooseTool(page,'Creator Studio');
    await page.getByRole('tab',{name:'Halo server',exact:true}).click();
    const pane=page.locator('.creator-studio:visible .gs-multiplayer-workbench');
    const action=name=>pane.getByRole('button',{name,exact:true});
    const config=action('Export CE init.txt for review');
    const bundle=action('Export private session ZIP');
    await expect(config).toBeDisabled();
    await expect(pane.getByLabel('Multiplayer target runtime')).toHaveValue('haloCustomEdition');
    await action('Scan installed CE maps').click();
    for(const name of ['bloodgulch','sidewinder'])
      await pane.locator('#gs-ce-map-names option[value="'+name+'"]').waitFor({state:'attached',timeout:90000});
    return {pane,action,config,bundle,rows:pane.locator('.gs-match-row')};
  };
  const initial=await enter();
  const title='CE rotation QA';
  await initial.pane.getByLabel('Server name',{exact:true}).fill(title);
  await expect(initial.pane.getByRole('checkbox',{name:/Request public listing/})).not.toBeChecked();
  for(const [i,name] of ['bloodgulch','sidewinder'].entries()){
    await initial.action('Add match').click();
    const field=initial.rows.nth(i).locator('input[list="gs-ce-map-names"]');
    if(i===0){
      await field.fill('a10');
      await expect(initial.config).toBeDisabled();
      await expect(initial.bundle).toBeDisabled();
    }
    await field.fill(name);
  }
  const variant=initial.rows.nth(1).locator('input[list="gs-ce-variant-names"]');
  await variant.fill('Team Slayer');
  await variant.press('Tab');
  await expect(initial.config).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(variant).toHaveValue('slayer');
  await page.keyboard.press('Control+y');
  await expect(variant).toHaveValue('Team Slayer');
  const lab=async()=>{
    await page.getByRole('tab',{name:'Playtest lab',exact:true}).click();
    return page.locator('.creator-studio:visible');
  };
  const studio=await lab();
  await studio.getByRole('button',{name:'Add test',exact:true}).click();
  const original=studio.locator('.studio-record').first();
  await expect(original.getByLabel('Test ID',{exact:true})).toHaveValue('QA-001');
  await original.getByLabel('Runtime / build',{exact:true}).fill('Stock CE private rotation');
  const outcome=original.getByLabel('Manual outcome');
  await expect(original.getByLabel(/Evidence \/ screenshot/)).toHaveValue('');
  await expect(outcome.locator('option[value="pass"]')).toHaveJSProperty('disabled',true);
  await original.getByLabel(/Reproduction, symptoms/).fill('Review files only. No game session started.');
  await outcome.selectOption('blocked');
  await original.getByRole('button',{name:'Stamp manual test date'}).click();
  const stamp=await original.locator('time').getAttribute('datetime');
  expect(stamp).toBeTruthy();
  await original.getByRole('button',{name:'Test again',exact:true}).click();
  const repeat=studio.locator('.studio-record').nth(1);
  await repeat.getByLabel('Runtime / build',{exact:true}).fill('CE follow-up');
  await repeat.getByLabel('Runtime / build',{exact:true}).press('Tab');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.runtime-dock-save')).toHaveText('Saved');
  page=await restart();
  const {pane,action,config,bundle,rows}=await enter();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator('input[list="gs-ce-variant-names"]')).toHaveValue('Team Slayer');
  await pane.locator('summary').filter({hasText:'Preview init.txt'}).click();
  const preview=await pane.locator('pre').filter({hasText:'sv_mapcycle_begin'}).textContent();
  const text=await readExportPayload(page,config,'guilty-spark-ce-init-REVIEW.txt');
  expect(text.replace(/\r\n/g,'\n')).toBe(preview.replace(/\r\n/g,'\n'));
  expect(text.split('\r\n').filter(row=>row&&!row.startsWith('//'))).toEqual([
    'sv_name "'+title+'"','sv_maxplayers 8','sv_public 0','sv_mapcycle_add bloodgulch slayer',
    'sv_mapcycle_add sidewinder "Team Slayer"','sv_mapcycle_begin']);
  const manifest=await readExportPayload(page,action('Export session plan JSON'),'guilty-spark-multiplayer-handoff.json');
  const plan=JSON.parse(manifest);
  expect(plan).toMatchObject({serverStarted:false,firewallModified:false,nativeGameTypeFilesWritten:false,
    status:'READY_FOR_MANUAL_CHECK',server:{name:title,publicListing:false}});
  expect(plan.verifiedMaps.map(m=>[m.map.toLowerCase(),m.sha256])).toEqual([['bloodgulch',sourceSha],['sidewinder',secondSha]]);
  const zip=await readExportPayload(page,bundle,'guilty-spark-ce-private-session-REVIEW.zip',true);
  let count=0,size=0;
  const files=unzipSync(zip,{filter:entry=>{
    size+=entry.originalSize;
    if(++count>3||size>zip.length)throw Error('Unexpected review ZIP content');
    return true;
  }});
  expect(Object.keys(files).sort()).toEqual(['README_FIRST.md','SESSION_MANIFEST.json','server/REVIEW_init.txt']);
  expect(Buffer.from(files['server/REVIEW_init.txt']).toString('utf8')).toBe(text);
  expect(Buffer.from(files['SESSION_MANIFEST.json']).toString('utf8')).toBe(manifest);
  expect(sha(await fs.readFile(second))).toBe(secondSha);
  const reopened=await lab();
  await expect(reopened.locator('.studio-record')).toHaveCount(2);
  const report=JSON.parse(await readExportPayload(page,reopened.getByRole('button',{name:'Export evidence JSON',exact:true}),
    'guilty-spark-creator-evidence.json'));
  expect(report.project.sourceSha256).toBe(sourceSha);
  expect(report.liveGameVerifiedAutomatically).toBe(false);
  expect(report.server.rotation).toEqual(plan.server.rotation);
  expect(report.playtests).toMatchObject([
    {caseId:'QA-001',target:'Stock CE private rotation',verdict:'blocked',manuallyReported:true,performedAt:stamp,
      notes:'Review files only. No game session started.'},
    {caseId:'QA-001',target:'CE follow-up',verdict:'notRun',performedAt:'',notes:'',evidence:''}
  ]);
  expect(report.playtests[0].id).not.toBe(report.playtests[1].id);
  return {sourceSha,secondSha,restarted:true,undoRedo:true,manualOutcomes:report.playtests.map(row=>row.verdict),config:sha(text),plan:sha(manifest),bundle:sha(zip),matches:2};
}

async function exportGroupedPad(page,{library,asset,mesh,output}){
  await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="'+library.id+'"]').click({timeout:15000});
  await chooseTool(page,'Asset workshop');
  const workshop=page.locator('.workshop-page:visible');
  await workshop.locator('button.asset-item').filter({has:page.getByText(asset.name,{exact:true})}).click({timeout:15000});
  const file='gs_asset_'+asset.id.slice(0,8);
  const download=(name,extension)=>readExportPayload(page,workshop.getByRole('button',{name,exact:true}),file+extension);
  const obj=await download('Export selected mesh OBJ','.obj');
  const {verifyOwnObjSerialization}=await import('../src/haloObjRoundTrip.ts');
  const result=verifyOwnObjSerialization(mesh,obj);
  expect(result.triangles).toBe(20);
  expect(result.textureCoordinates).toBe(result.vertices);
  expect(result.normals).toBe(result.vertices);
  expect([...obj.matchAll(/^usemtl (.+)$/gm)].map(m=>m[1])).toEqual(asset.materials);
  const jms=await download('Export selected mesh JMS source','.jms');
  const lines=jms.trimEnd().split(/\r?\n/);
  expect(lines[0]).toBe('8200');
  expect(lines[8]).toBe('2');
  expect(lines[9]).toBe(asset.materials[0]);
  expect(lines[11]).toBe(asset.materials[0]+'_1');
  expect(lines.at(-61)).toBe('20');
  for(let t=0;t<20;t++)expect(lines.at(-59+t*3)).toBe(t<10?'0':'1');
  const names=workshop.locator('details').filter({hasText:'Changed material names'});
  await names.locator('summary').click({timeout:5000});
  await expect(names).toContainText(asset.materials[1]+' → '+lines[11]);
  await fs.writeFile(output,obj,{flag:'wx'});
  step('Asset Workshop exported separate OBJ and JMS surfaces',{...result,materials:asset.materials,jms:[lines[9],lines[11]]});
}

// Read the rendered OrbitControls target and camera before and after real
// WebView input. A zoom, object drag or rotation cannot satisfy this check.
async function middleButtonPan(page,canvas){
  const camera=()=>canvas.evaluate(el=>JSON.parse(el.dataset.gsCamera));
  const start=await canvas.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    for(const u of [.38,.61,.48,.3,.55])for(const v of [.42,.57,.32,.68]){
      const x=rect.left+rect.width*u,y=rect.top+rect.height*v;
      if([0,.5,1].every(t=>document.elementFromPoint(x+t*42,y+t*20)===el))return {x,y};
    }
  });
  if(!start)throw Error('No unobstructed viewport for a middle-button drag.');
  const {x,y}=start;
  await page.mouse.move(x,y);
  const before=await camera();
  expect(before.target).toHaveLength(3);
  const delta=(a,b)=>a.map((v,i)=>v-b[i]);
  await page.mouse.down({button:'middle'});
  try{await page.mouse.move(x+42,y+20,{steps:8});}
  finally{await page.mouse.up({button:'middle'});}
  await expect.poll(async()=>Math.hypot(...delta((await camera()).target,before.target)),{timeout:5000}).toBeGreaterThan(.0001);
  const after=await camera();
  const moved=delta(after.position,before.position),panned=delta(after.target,before.target);
  expect(Math.hypot(...delta(moved,panned))).toBeLessThan(.0001);
  expect(Math.abs(after.quaternion.reduce((sum,q,i)=>sum+q*before.quaternion[i],0))).toBeCloseTo(1,4);
  await expect(page.locator('.runtime-dock-save')).toHaveText('Saved');
  return {position:before.position,target:before.target,moved,panned,rotation:after.quaternion};
}

async function padArtworkUv(opened){
  const tags=['flag_red','flags_blue'].map(name=>{
    const rows=opened.inspection.tags.filter(tag=>tag.class==='bitm'&&
      tag.path.replaceAll('\\','/').toLowerCase()==='weapons/flag/bitmaps/'+name);
    expect(rows).toHaveLength(1);
    return rows[0];
  });
  const {decodeHaloDds}=await import('../src/haloDds.ts');
  const requests=tags.map(t=>({bitmapTagId:t.id,imageIndex:0}));
  const result=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:opened.project.id,requests});
  const images=tags.map(t=>{
    const row=result.items.find(r=>r.bitmapTagId===t.id);
    if(!row?.preview)throw Error('Flag texture unavailable: '+row?.error);
    expect(row.preview.sourceSha256).toBe(opened.inspection.sha256);
    const bytes=Buffer.from(row.preview.ddsBase64,'base64');
    return decodeHaloDds(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
  });
  let best;
  for(let y=1;y<15;y++)for(let x=1;x<15;x++){
    let score=255;
    for(const [i,{width,height,pixels}] of images.entries()){
      for(let dy=0;dy<=8;dy++)for(let dx=0;dx<=8;dx++){
        const p=4*(Math.floor((x+dx/8)*width/16)+width*Math.floor((y+dy/8)*height/16));
        score=Math.min(score,pixels[p+2*i]-Math.max(pixels[p+1],pixels[p+2-2*i]));
      }
    }
    if(!best||score>best.score)best={x,y,score};
  }
  console.log('Flag artwork reference UV',best);
  expect(best.score).toBeGreaterThan(24);
  return (_,u,v)=>'vt '+((best.x+.25+.5*u)/16)+' '+(1-(best.y+.75-.5*v)/16);
}

// A stationary player looking down at a contact-tested pad provides a
// surface-only comparison. Do not count a texture upload or a map load.
async function verifyPadCaptures(first,second,proof,banks,hash,detail=false){
  const {data,engine,files,copy}=await privateCeFiles(first,proof,banks,hash);
  const staged=path.join(data,'maps_ce/bloodgulch.map');
  const results=[],frames=[];
  const pair=!detail&&process.env.SPARK_LIFECYCLE_CE_SURFACE_VIEW==='1';
  const reviewed=new Set();
  for(const [i,build] of [first,detail?first:second].entries()){
    if(i&&!detail){
      expect(await hash(staged)).toBe(proof.cache);
      const previous=path.join(data,'original-surface.bin');
      await fs.rename(staged,previous);
      files.find(([file])=>file===staged)[0]=previous;
      expect(path.basename(build.output)).toBe('bloodgulch.map');
      await copy(build.output,staged,proof.revision.cache);
    }
    const dir=await finishStorage.createScratch('pad-view-'+i);
    for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(dir,name));
    for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
      const src=path.join(engine,name);
      await copy(src,path.join(dir,name),name==='forerunner.exe'?proof.runtimeSha:await hash(src));
    }
    const logs=path.join(dir,'logs');
    const env=privateCaptureEnv(dir,'d3d11','bloodgulch@ce:slayer','',logs,true);
    delete env.HALO_PATHTRACE_SCENE;
    delete env.HALO_PATHTRACE_TEXTURES;
    Object.assign(env,{HALO_DATA_ROOT:data,HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',
      HALO_NET_MAP_DOWNLOAD:'false',HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',
      HALO_CONSOLE_LOG:'all',HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',
      HALO_TEST_INPUT:'menu:'+Array(22).fill('aim:0:900').join(','),
      HALO_MOUSE_VERTICAL_SENSITIVITY:'1',HALO_EXIT_AFTER:'18',
      HALO_SCREENSHOT_EVERY:'150',HALO_SCREENSHOT_LIMIT:'4'});
    if(signView){
      // Keep the camera still through frame 300, then press into the sign,
      // sidestep in opposite directions on each revision and walk past.
      env.HALO_TEST_INPUT='menu:'+[
        ...Array(16).fill('wait'),...Array(4).fill('hold:W'),
        i?'hold:A':'hold:D',...Array(4).fill('hold:W'),'wait',
      ].join(',');
      env.HALO_EXIT_AFTER='29';
    }
    if(detail)Object.assign(env,{HALO_TEST_INPUT:'menu:wait',HALO_FULL_MODEL_DETAIL:i?'true':'false',HALO_MODEL_DETAIL:'stock'});
    if(pair)Object.assign(env,{HALO_NET_RECORD_MY_GAMES:'true',HALO_NET_RECORD_PLAYER_VIEW:'true'});
    const sample=await windowsResources([data],finishStorage.commandGuard);
    intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
    if(Math.min(sample.ram,sample.commit)<5120+2550)throw Error('Insufficient headroom for one rendered client');
    const run=await runOwned(path.join(dir,'forerunner.exe'),[],{cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:42000,maxBuffer:16000000});
    const log=run.stdout+run.stderr;
    const debug=(await Promise.all(['debug.old.txt','debug.txt'].map(name=>
      fs.readFile(path.join(logs,name),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;})))).join('\n');
    const marker=(debug+'\n'+log).match(/Custom Edition map bloodgulch@ce: [1-9]\d* tags, [1-9]\d* model parts/i)?.[0];
    const view=[...log.matchAll(/network test: tick (\d+) player 0: \((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\/.*? a-?\d+\/(-?\d+) f-?\d+ l-?\d+\/(-?\d+).*? thr([\d.]+)/g)]
      .map(match=>match.slice(1).map(Number));
    // first_person_camera.c uses aiming_vector. The independently animated
    // looking_vector stops at -45 degrees even with the camera at -85.
    const resting=view.filter(([tick,x,y,z,h,aimPitch,,throttle])=>tick>=90&&Math.abs(z-4)<.025&&h>0&&
      throttle===0&&(detail||signView ? Math.abs(x-66)<.03&&Math.abs(y+120)<.03&&Math.abs(aimPitch)<5 :
        Math.abs(x-66)<47.5&&Math.abs(y+120)<57.5&&aimPitch<=-80));
    console.log('Surface view',i,marker,view.slice(-2),log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')).at(-1)?.slice(0,230));
    expect(marker).toBeTruthy();
    expect(log).toContain('renderer=bgfx-d3d11');
    const file=path.join(logs,'frame00300.bmp');
    const bmp=await fs.readFile(file);
    expect(bmp.toString('ascii',0,2)).toBe('BM');
    const width=bmp.readInt32LE(18),height=Math.abs(bmp.readInt32LE(22)),offset=bmp.readUInt32LE(10);
    expect([width,height,bmp.readUInt16LE(28)]).toEqual([640,480,32]);
    expect(bmp.length).toBe(offset+width*height*4);
    if(detail||signView)frames.push(bmp);
    // Left of the weapon and crosshair, away from HUD and screen edges.
    let red=0,blue=0,total=0;
    for(let y=160;y<320;y++)for(let x=120;x<270;x++){
      const p=offset+4*(y*width+x),b=bmp[p],g=bmp[p+1],r=bmp[p+2];
      if(r>Math.max(g,b)+24)red++;
      if(b>Math.max(g,r)+24)blue++;
      total++;
    }
    const result={cache:build.sha256,frame:await hash(file),red,blue,total,resting:resting.length,last:resting.at(-1)};
    if(signView){
      const sign=(i?proof.revision:proof).scenery.extraModels.find(m=>m.savedArtwork);
      const [sx,sy]=sign.placement.position;
      const pose=resting.filter(([tick])=>tick<=300).at(-1);
      expect(pose?.[0]).toBeGreaterThanOrEqual(270);
      const aim=log.split(/\r?\n/).find(line=>line.includes('network test: tick '+pose[0]+' player 0:'))?.match(/ a(-?\d+)\/(-?\d+)/);
      expect(aim).toBeTruthy();
      result.camera={tick:pose[0],position:pose.slice(1,4),yaw:Number(aim[1]),pitch:Number(aim[2])};
      const track=view.filter(([t])=>t>=300);
      console.log('Sign walk',JSON.stringify(track.map(([t,x,y,z,h,,,thr])=>[t,x,y,z,h,thr])));
      const pushing=track.filter(([,x,y,z,h,,,thr])=>thr>.8&&h>0&&Math.abs(z-4)<.025&&
        Math.abs(y-sy)<.035&&sx-x>.05&&sx-x<.36);
      expect(pushing.length).toBeGreaterThanOrEqual(2);
      const first=pushing[0],last=pushing.at(-1);
      expect(last[0]-first[0]).toBeGreaterThanOrEqual(30);
      expect(Math.max(...pushing.map(p=>p[1]))-Math.min(...pushing.map(p=>p[1]))).toBeLessThan(.025);
      const passed=track.find(([t,x,y,z,h,,,thr])=>t>last[0]&&thr>.8&&h>0&&
        Math.abs(z-4)<.025&&Math.abs(y-sy)>.45&&x>sx+.5);
      expect(passed).toBeDefined();
      const segment=track.filter(([t])=>t>=first[0]&&t<=passed[0]);
      expect(segment.every(([t,x,y,z,h],j)=>h>0&&Math.abs(z-4)<.025&&
        (!j||t-segment[j-1][0]<=30)&&(Math.abs(y-sy)>.15||x<sx))).toBe(true);
      result.contact={first,last,passed,clearance:sx-last[1],lateral:passed[2]-sy};
    }
    console.log('Pad pixels',JSON.stringify(result));
    results.push(result);
    expect(resting.length).toBeGreaterThanOrEqual(2);
    expect(resting.at(-1)[0]-resting[0][0]).toBeGreaterThanOrEqual(30);
    for(const row of resting)expect(Math.hypot(row[1]-resting[0][1],row[2]-resting[0][2])).toBeLessThan(.025);
    expect(await hash(staged)).toBe(build.sha256);
    if(pair){
      // Compare the exact compiled cache, with the same resource banks as the player saw.
      const {settings}=await invoke(main,'bootstrap');
      await invoke(main,'save_settings',{settings:{...settings,onboardingCompleted:true,resourceDirectory:path.dirname(staged)}});
      const [imported]=await invoke(main,'import_paths',{paths:[staged]});
      expect(imported.inspection.sha256).toBe(build.sha256);
      // Collision readback already opened this build. A self-contained CE cache
      // needs no resource binding. Verify that at both tag and image level.
      const source=imported.project.source;
      expect(source.sha256).toBe(build.sha256);
      expect(imported.inspection.header.version).toBe(609);
      for(const key of ['bitmaps.map','sounds.map','loc.map']){
        expect(await hash(path.join(path.dirname(staged),key))).toBe(banks[key]);
        if(key in source.resourceSha256)expect(source.resourceSha256[key]).toBe(banks[key]);
      }
      expect(imported.inspection.tags.some(t=>t.external)).toBe(false);
      const bytes=await fs.readFile(staged);
      const start=bytes.readUInt32LE(16),end=start+bytes.readUInt32LE(20);
      let embedded=0;
      for(const tag of imported.inspection.tags.filter(t=>t.class==='bitm')){
        const count=bytes.readUInt32LE(tag.dataOffset+96);
        if(!count)continue;
        const table=start+bytes.readUInt32LE(tag.dataOffset+100)-0x40440000;
        if(table<start||table+count*48>end||end>bytes.length)throw Error('Invalid CE bitmap image table');
        for(let image=table;image<table+count*48;image+=48){
          if(bytes.readUInt16LE(image+14)&0x100)throw Error('Expected embedded pixel data for '+tag.path);
          embedded++;
        }
      }
      console.log('Verified embedded CE images',embedded);
      expect(embedded).toBeGreaterThan(0);
      const projectId=imported.project.id;
      const expectedHash=await invoke(main,'hrec_map_identity',{projectId,expectedSha:build.sha256});
      await main.reload();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+projectId+'"]').click({timeout:15000});
      await chooseTool(main,'Machinima');
      const {reviewRecordedFrame}=await import('../tests/ui/helpers/ceRecordedView.mjs');
      const placed=imported.project.scene.filter(o=>o.tagId===(i?proof.revision:proof).scenery.tagId);
      expect(placed).toHaveLength(1);
      result.review=await reviewRecordedFrame({page:main,roots:[data,dir],sha:build.sha256,bmp:file,projectId,
        pad:{expectedHash,reviewed,objectId:placed[0].id,colour:i?'blue':'red',
          seamX:ceSplitPad?(await import('../tests/ui/helpers/ceScenery.ts')).padSeamX:undefined}});
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await state(main,projectId)).history?.head.dirty).toBe(false);
      await chooseTool(main,'Map library');
    }
  }
  for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
  if(signView){
    const [a,b]=frames;
    const offset=a.readUInt32LE(10);
    expect(b.readUInt32LE(10)).toBe(offset);
    const changed=(x,y)=>{
      const at=offset+4*(640*y+x);
      return Math.max(...[0,1,2].map(k=>Math.abs(a[at+k]-b[at+k])))>32;
    };
    let center=0,control=0;
    for(let y=135;y<345;y++)for(let x=240;x<400;x++){
      if(Math.hypot(x-320,y-240)<22)continue;
      if(changed(x,y))center++;
      if(changed(x-190,y))control++;
    }
    expect(results[1].camera).toEqual(results[0].camera);
    expect(results[0].contact.lateral*results[1].contact.lateral).toBeLessThan(0);
    expect(Math.abs(results[0].contact.clearance-results[1].contact.clearance)).toBeLessThan(.025);
    console.log('Sign view pixels',{center,control});
    expect(center).toBeGreaterThan(Math.max(300,control*4));
    return {center,control,frames:results};
  }
  if(detail){
    const {compareLodFrames}=await import('../tests/ui/helpers/ceLodPixels.mjs');
    const comparison=compareLodFrames(...frames);
    console.log('Rendered detail comparison',JSON.stringify(comparison));
    return {comparison,frames:results};
  }
  if(ceSplitPad){
    // Per-half game and editor samples replace the single-colour test.
    expect(results[0].cache).not.toBe(results[1].cache);
    const [a,b]=results.map(r=>r.review.shot);
    for(const key of ['eye','forward','up'])for(let j=0;j<3;j++)expect(a[key][j]).toBeCloseTo(b[key][j],3);
    expect(a.fov).toBeCloseTo(b.fov,3);
    return results;
  }
  for(const [i,{red,blue,total}] of results.entries()){
    const [wanted,other]=i?[blue,red]:[red,blue];
    expect(wanted).toBeGreaterThan(total*.10);
    expect(wanted).toBeGreaterThan(other*3);
  }
  return results;
}

// Feed the Workshop preview to the host only, after Stop releases the editor's
// local client. Both peers share one verified data folder and no profile files.
// A continuous floor, a ceiling and no intervening collision are required on
// each side of the welded cuts. Use the compiled collision triangles only.
function collisionHeights(positions,indices,x,y){
  const heights=[];
  for(let i=0;i<indices.length;i+=3){
    const [[a,b,c],[u,v,w],[r,s,t]]=[0,1,2].map(j=>positions.slice(indices[i+j]*3,indices[i+j]*3+3));
    const area=(u-a)*(s-b)-(v-b)*(r-a);
    if(Math.abs(area)<1e-7)continue;
    const q=((x-a)*(s-b)-(y-b)*(r-a))/area, p=((u-a)*(y-b)-(v-b)*(x-a))/area;
    if(q>=-1e-6&&p>=-1e-6&&p+q<=1.000001)heights.push(c+q*(w-c)+p*(t-c));
  }
  return heights;
}

function checkTerrainPaint({renderMesh:mesh,tags}){
  const surfaces=tags.filter(t=>t.class==='senv');
  function shader(path){
    const tag=surfaces.find(t=>t.path.toLowerCase().replaceAll('\\','/')==='levels/test/bloodgulch/shaders/'+path);
    expect(tag,path).toBeTruthy();
    return tag.id;
  }
  const grass=shader('blood ground'),metal=shader('cap_metal');
  expect(mesh?.materialRanges?.length).toBeGreaterThan(0);
  const areas={west:0,east:0,metal:0};
  for(const {shaderTagId,indexStart,indexCount} of mesh.materialRanges){
    for(let i=indexStart;i<indexStart+indexCount;i+=3){
      const [[x,y,z],[u,v,w],[a,b,c]]=[0,1,2].map(k=>{
        const q=mesh.indices[i+k]*3;
        return mesh.positions.slice(q,q+3);
      });
      const area=Math.abs((u-x)*(b-y)-(v-y)*(a-x))*.5;
      const top=Math.min(z,w,c)>-.01&&Math.max(z,w,c)<1;
      if(shaderTagId===grass){
        expect(top&&area>1e-7,'Paint reached a wall or underside').toBe(true);
        const cx=(x+u+a)/3,cy=(y+v+b)/3;
        const dx=cx<0?Math.floor(cx/1.5)+1:(Math.floor(cx/2)+.5)*2/1.5+.5;
        expect(Math.hypot(dx,Math.floor(cy/1.5)),'Paint escaped the selected cells').toBeLessThanOrEqual(2.00001);
        areas[cx<0?'west':'east']+=area;
      }else if(top&&area>1e-7){
        expect(shaderTagId).toBe(metal);
        areas.metal+=area;
      }
    }
  }
  // Projected footprint, independent of subdivisions and changes in elevation.
  expect(areas.west).toBeCloseTo(9*1.5*1.5,2);
  expect(areas.east).toBeCloseTo(3*2*1.5,2);
  expect(areas.metal).toBeCloseTo(12*(12+16)-29.25,2);
  return {areas,grass,metal};
}

// Independently sample the compiled BSP on both sides of each lip and
// through the bore. The twelve-sided cross section has a piecewise-linear
// floor and roof, the same as the authored mesh, rather than a cylinder.
function checkCaveRoute({positions,indices}){
  const lanes=[-1.5,-.5,.5,1.5];
  const axes=positions.map((_,i)=>positions[3*Math.floor(i/3)+(i+1)%3]);
  const floors=[],openings=[],rims=[];
  for(const y of lanes){
    const rise=Math.abs(y)*.6*(1-Math.cos(Math.PI/6))/2.25;
    const bottom=.22+rise, roof=1.42-rise;
    for(const x of [-10,-8.05,-7.95,-7.05,-6.95,-6.05,-5.95,-3,-.03,0,.03,3,5.95,6.05,6.95,7.05,7.95,8.05,10]){
      const inside=Math.abs(x)<6;
      const expected=inside?bottom:Math.abs(x)<7?.2:Math.abs(x)<8?.1:0;
      const zs=collisionHeights(positions,indices,x,y);
      const label='Native cave at '+[x,y]+' found '+zs.join(', ');
      expect(zs.some(z=>Math.abs(z-expected)<.006),label).toBe(true);
      expect(zs.some(z=>Math.abs(z-(inside?roof:8))<.006),label).toBe(true);
      expect(zs.some(z=>z>expected+.006&&z<expected+.99),label).toBe(false);
      floors.push([x,y,expected]);
    }
    for(const z of [.4,.8,1.1]){
      const xs=collisionHeights(axes,indices,y,z);
      expect(xs.some(x=>Math.abs(x+20)<.01)&&xs.some(x=>Math.abs(x-20)<.01)).toBe(true);
      expect(xs.some(x=>Math.abs(x)<19.99),'Cave has an interior barrier at '+[y,z]).toBe(false);
      openings.push([y,z]);
    }
  }
  for(const y of [-5.25,5.25]){
    const xs=collisionHeights(axes,indices,y,.82);
    for(const x of [-6,6]){
      expect(xs.some(value=>Math.abs(value-x)<.006),'Missing rim '+[x,y]).toBe(true);
      rims.push([x,y]);
    }
  }
  // Sample the six upper and six lower faces at their midpoints,
  // once on each side of the join and once on the plane itself.
  let seamFaces=0;
  for(let i=0;i<6;i++){
    const angle=(i+.5)*Math.PI/6;
    const y=4.5*Math.cos(angle)*Math.cos(Math.PI/12);
    const height=.6*Math.sin(angle)*Math.cos(Math.PI/12);
    for(const x of [-.03,0,.03]){
      const zs=collisionHeights(positions,indices,x,y);
      for(const z of [.82-height,.82+height]){
        expect(zs.some(hit=>Math.abs(hit-z)<.006),'Missing shell at '+[x,y,z]+' found '+zs).toBe(true);
        seamFaces++;
      }
    }
  }
  return {floorSamples:floors.length,clearLanes:openings.length,seamFaces,rims};
}

function checkTerrainRoute(mesh){
  const {positions,indices}=mesh;
  const ridge=[];
  for(const [x,y,expected] of [[-5,0,0],[-1.5,0,.6667],[-.05,0,.7472],[0,0,.75],[.05,0,.7463],
    [2,0,.6019],[6,0,0],[0,-3,.6667],[0,3,.4167]]){
    const heights=collisionHeights(positions,indices,x,y);
    const label='CE ridge at '+x+', '+y+' got '+heights.join(', ');
    const floor=heights.filter(z=>z>-1&&z<2);
    expect(floor.length,label).toBeGreaterThan(0);
    expect(floor.every(z=>Math.abs(z-expected)<.012),label).toBe(true);
    expect(heights.some(z=>z>=8.99),label).toBe(true);
    ridge.push([x,y,floor[0]]);
  }
  // No buried perimeter triangles should survive along the welded profile.
  for(let i=0;i<indices.length;i+=3){
    const tri=indices.slice(i,i+3);
    if(tri.every(v=>Math.abs(positions[3*v])<.0002)&&tri.some(v=>Math.abs(positions[3*v+1])<5.999))
      throw Error('A vertical barrier remains at the terrain seam');
  }
  return ridge;
}

function checkWorkshopRoute({positions,indices}) {
  const probes=[];
  for(const x of [5,7.8,8.2,14,19.8,20.2,28])probes.push([x,0]);
  for(const y of [5.8,6.2,7.55,7.95,14,21.9])probes.push([28,y]);
  for(const x of [28.1,36,42.05,42.45,43.8,44.2,52])probes.push([x,22]);
  if(ceBranch){
    // Probe both shoulders across the arch and each side of the two cuts.
    for(const shift of [-2.5,0,2.5]){
      for(const y of [5.9,6.1,7.275,7.475,12,16,20,22])probes.push([28+shift,y]);
      for(const x of [28,30,34,39,42.525,42.725,43.9,44.1])probes.push([x,22+shift]);
    }
  }
  for(const [x,y] of probes){
    const heights=collisionHeights(positions,indices,x,y);
    const label='CE collision at '+x+', '+y+': '+heights.join(', ');
    // Each ramp spans 10.875 units, with a level landing at half height.
    const run=(n)=>Math.max(0,Math.min(10.875,n));
    const floor=ceRise?(run(y-6)+run(x-33.125))/21.75:0;
    expect(heights.some(z=>Math.abs(z-floor)<.005),label).toBe(true);
    expect(heights.some(z=>z>=floor+2.995),label).toBe(true);
    expect(heights.every(z=>Math.abs(z-floor)<.005||z>=floor+2.995),label).toBe(true);
  }
  return probes.length;
}

// Walk the copy Spark actually staged. Leave the product's input path alone.
// Stop that session before handing the same hash to the hidden Workshop driver.
async function playFromLanding(build,world,verified,shared,drive=false){
  const hash=async file=>{
    const stream=await fs.open(file,'r');
    try{
      const h=crypto.createHash('sha256');
      for await(const b of stream.createReadStream({autoClose:false}))h.update(b);
      return h.digest('hex');
    }finally{await stream.close();}
  };
  const status=()=>invoke(main,'runtime_rebuild_status');
  const runtimeSha=process.env.SPARK_QA_EXPECTED_RUNTIME;
  const current=async()=>invoke(main,'project_build_history',{id:world.id});
  const before=await current();
  expect(build.sha256).toBe(verified.sha256);
  expect(await hash(build.output)).toBe(build.sha256);
  expect(verified.routePoints).toHaveLength(2);
  await chooseTool(main,'Level editor');
  const bar=main.locator('.viewport-toolbar:visible');
  const start=bar.getByRole('combobox',{name:'Playtest start',exact:true});
  await expect(start).toBeEnabled({timeout:30000});
  await expect(start).toHaveValue('-1');
  await start.selectOption('0');
  const bring=bar.getByRole('checkbox',{name:'Bring a Warthog',exact:true});
  if(drive){
    await expect(bring).not.toBeChecked();
    await bring.check();
    await expect(bring).toBeChecked();
  }
  const play=bar.getByRole('button',{name:'Play crossing',exact:true});
  await expect(play).toBeEnabled();
  const sample=await windowsResources([root],finishStorage.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2550)throw Error('Insufficient headroom for one rendered client');
  await finishStorage.beginRendering?.('large');
  let running;
  const started=performance.now();
  try{
    await play.click({timeout:10000});
    await expect.poll(async()=>{
      const error=bar.locator('.forge-play-status[role="alert"]');
      if(await error.count())throw Error('Play crossing blocked: '+await error.innerText());
      const s=await status();
      if(s?.error||s?.phase==='failed')throw Error(s.error||s.detail);
      if(!s?.gameSha256||s.id===shared.session)return false;
      const wait=s.crossing?.progress;
      if(!(drive?wait?.lastPosition:wait?.started)){
        if(performance.now()-started>40000)throw Error('No living start on the landing '+JSON.stringify(s.crossing)+' '+s.consoleTail.slice(-1450));
        return false;
      }
      running=s;
      return true;
    },{timeout:75000,intervals:[750,1200]}).toBe(true);
    expect(running).toMatchObject({projectId:world.id,phase:'running',compiledBuildId:build.id,compiledSha256:build.sha256,
      localPair:false,localMatch:true,crossing:{mapSha256:running.gameSha256,choice:{route:'primary',fromDonor:false,drive}}});
    expect(running.gameSha256).not.toBe(build.sha256);
    expect(running.engineSha256['engine/forerunner.exe']).toBe(runtimeSha);
    expect(running.stagedMap).toBe('timberland');
    expect((await current()).builds).toEqual(before.builds);
    const [from,to]=running.crossing.path;
    const player=running.crossing.player;
    for(let axis=0;axis<3;axis++){
      expect(to[axis]).toBeCloseTo(verified.routePoints[1][axis],3);
      expect(Math.abs(from[axis]-verified.routePoints[0][axis])).toBeLessThan(drive?2.1:.6);
      expect(Math.abs(running.crossing.progress.lastPosition[axis]-player[axis])).toBeLessThan(.3);
    }
    if(drive){
      expect(running.crossing.warthog).toBeGreaterThanOrEqual(0);
      expect(Math.hypot(from[0]-player[0],from[1]-player[1])).toBeCloseTo(Math.hypot(2.26,.07),3);
    }else{
      expect(running.crossing.warthog).toBeNull();
      expect(player).toEqual(from);
    }
    const base=path.join(root,'library','runtime-playtests');
    const dirs=(await fs.readdir(base,{withFileTypes:true})).filter(d=>d.isDirectory()&&!d.isSymbolicLink()&&/^[0-9a-f-]{36}$/.test(d.name));
    expect(dirs).toHaveLength(1);
    const staged=path.join(base,dirs[0].name,'data','maps_ce',path.basename(build.output));
    expect(await fs.realpath(staged)).toBe(await fs.realpath(base)+path.sep+path.relative(base,staged));
    expect(await hash(staged)).toBe(running.gameSha256);
    const proof={map:running.stagedMap,cache:running.gameSha256};
    if(!shared.fixture){
      shared.fixture=await privateCeFiles({output:staged},proof,running.ceResourceSha256,hash,proof.map);
      shared.banks=running.ceResourceSha256;
    }else{
      // The first client has exited. Reuse its checked UI and CE banks,
      // retiring just the previous map in the current run's own scratch.
      expect(drive).toBe(true);
      expect(running.ceResourceSha256).toEqual(shared.banks);
      const {data,files,copy}=shared.fixture;
      const [old,sha]=files.at(-1);
      expect(data).toBe(path.join(root,'private-match-data'));
      expect(old).toBe(path.join(data,'maps_ce',proof.map+'.map'));
      expect(await fs.realpath(old)).toBe(path.join(await fs.realpath(root),'private-match-data','maps_ce',proof.map+'.map'));
      const info=await fs.lstat(old);
      expect(info.isFile()&&info.nlink===1).toBe(true);
      expect(await hash(old)).toBe(sha);
      for(const [file,identity] of files.slice(0,-1))expect(await hash(file)).toBe(identity);
      await fs.unlink(old);
      files.pop();
      await copy(staged,old,proof.cache);
    }
    shared.session=running.id;
    console.log('Landing loaded',JSON.stringify({build:build.id,ms:Math.round(performance.now()-started),crossing:running.crossing}));
    await bar.getByRole('button',{name:'Stop playtest',exact:true}).click({timeout:10000});
    await expect.poll(status,{timeout:20000}).toMatchObject({id:running.id,phase:'stopped',processId:null});
  }finally{
    const still=await status().catch(()=>null);
    if(still?.projectId===world.id&&!['failed','stopped'].includes(still.phase))
      await invoke(main,'runtime_rebuild_stop',{sessionId:still.id});
  }
  expect(await hash(build.output)).toBe(build.sha256);
  const proof={map:running.stagedMap,cache:running.gameSha256,runtimeSha,crossingPath:running.crossing.path,crossingVehicle:drive};
  const trip=await verifyWorkshopDrive(null,proof,running.ceResourceSha256,hash,shared.fixture);
  expect(await hash(build.output)).toBe(build.sha256);
  return {runtimeSha,cache:build.sha256,copy:running.gameSha256,unchangedBuildId:build.id,
    starts:running.crossing.starts,vehicleSlot:running.crossing.warthog,frameSha:trip.frameSha,trip};
}

async function playPaintedCrossing(build,verified){
  // Only the newly validated map is available in the private CE directory.
  // Use the same renderer setup and original resource banks as Workshop.
  const hash=async input=>{
    const file=await fs.open(input,'r');
    try{
      const digest=crypto.createHash('sha256');
      for await(const block of file.createReadStream({autoClose:false}))digest.update(block);
      return digest.digest('hex');
    }finally{await file.close();}
  };
  const runtimeSha=process.env.SPARK_QA_EXPECTED_RUNTIME;
  expect(build.status).toBe('validated');
  expect(build.sha256).toBe(verified.sha256);
  expect(await hash(build.output)).toBe(build.sha256);
  const banks={};
  for(const name of ['bitmaps.map','sounds.map','loc.map'])banks[name]=await hash(path.join(path.dirname(nativeMap),name));
  const map=path.basename(nativeMap,'.map');
  expect(map).toBe('timberland');
  const {data,engine,files,copy}=await privateCeFiles(build,{map,cache:verified.sha256},banks,hash,map);
  const dir=await finishStorage.createScratch('private-match-host');
  for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(dir,name));
  for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
    const src=path.join(engine,name);
    await copy(src,path.join(dir,name),name==='forerunner.exe'?runtimeSha:await hash(src));
  }
  const logs=path.join(dir,'logs');
  const env=privateCaptureEnv(dir,'d3d11',map+'@ce:slayer','',logs,true);
  delete env.HALO_PATHTRACE_SCENE;
  delete env.HALO_PATHTRACE_TEXTURES;
  Object.assign(env,{HALO_DATA_ROOT:data,HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',HALO_TEST_INPUT:'menu:wait',
    HALO_EXIT_AFTER:'18',HALO_SCREENSHOT_LIMIT:'2'});
  await finishStorage.beginRendering?.('large');
  const sample=await windowsResources([data],finishStorage.commandGuard);
  intensivePressure(sample,true,0,true,capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2550)throw Error('Insufficient headroom for one rendered client');
  const run=await runOwned(path.join(dir,'forerunner.exe'),[],{cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:42000,maxBuffer:16000000});
  const debug=await fs.readFile(path.join(logs,'debug.txt'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
  const log=run.stdout+'\n'+run.stderr+'\n'+debug;
  const marker=log.match(/Custom Edition map timberland@ce: [1-9]\d* tags, [1-9]\d* model parts/i)?.[0];
  const positions=[...log.matchAll(/network test: tick (\d+) player 0: \((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\//g)]
    .map(row=>row.slice(1).map(Number)).filter(row=>row.every(Number.isFinite)&&row[0]>=90&&row[4]>0);
  expect(marker).toBeTruthy();
  expect(log).toContain('renderer=bgfx-d3d11');
  expect(new Set(positions.map(row=>row[0])).size).toBeGreaterThan(1);
  const frame=path.join(logs,'frame00180.bmp'),bmp=await fs.readFile(frame);
  expect(bmp.toString('ascii',0,2)).toBe('BM');
  expect([bmp.readInt32LE(18),Math.abs(bmp.readInt32LE(22)),bmp.readUInt16LE(28)]).toEqual([640,480,32]);
  const offset=bmp.readUInt32LE(10);
  expect(bmp.length).toBe(offset+640*480*4);
  const colors=new Set();
  for(let y=120;y<360;y+=4)for(let x=100;x<540;x+=4)colors.add(bmp.readUInt32LE(offset+(640*y+x)*4)&0xffffff);
  expect(colors.size).toBeGreaterThan(32);
  for(const [file,sha]of files)expect(await hash(file)).toBe(sha);
  return {runtimeSha,cache:verified.sha256,marker,tick:positions.at(-1)[0],frameSha:await hash(frame),colors:colors.size,traversalVerified:false};
}

// Reopen the exact generated arena as an imported map. The first launch
// should validate a copy. Changing only private rules must reuse its ID.
// Compare effect expiry and reacquisition on the same stationary living
// player. A spawn table alone cannot demonstrate that an item respawned.
function pickupTiming(samples,log,seconds){
  const repeat=seconds*30, duration=4*30, through=repeat+duration+120;
  for(const row of log.matchAll(/network test: tick (\d+) player 0: \(([^)]+)\) h([\d.]+)\/[\d.]+( camo)? g\d+\/\d+[^\r\n|]*? d(\d+)\b/g)){
    const tick=Number(row[1]);
    if(!tick||tick>through)continue;
    const sample={position:row[2],alive:Number(row[3])>0&&row[5]==='0',active:!!row[4]};
    if(samples.has(tick))expect(sample).toEqual(samples.get(tick));
    samples.set(tick,sample);
  }
  if(!samples.has(through))return;
  const active=[];
  for(let tick=30;tick<=through;tick+=30){
    const sample=samples.get(tick);
    expect(sample?.alive,'living player at '+tick).toBe(true);
    expect(sample.position).toBe(samples.get(30).position);
    if(sample.active)active.push(tick);
    if(tick!==duration&&tick!==repeat&&tick!==repeat+duration)
      expect(sample.active,'camouflage at '+tick).toBe(tick<duration||(tick>repeat&&tick<repeat+duration));
  }
  return {duration:4,respawn:seconds,active,through};
}

async function checkPickupBatch(main,id,build,runtimeSha,status,hash){
  const {project,inspection}=await invoke(main,'open_project',{id});
  expect(inspection.sha256).toBe(build.sha256);
  expect(project.tagEdits).toHaveLength(0);
  const collections=new Set(inspection.tags.filter(t=>t.class==='itmc'&&
    t.path.replaceAll('\\','/').toLowerCase().startsWith('spark/powerups/')).map(t=>t.id));
  const markers=inspection.objects.filter(o=>o.kind==='Netgame item'&&collections.has(o.tagId));
  expect(markers).toHaveLength(32);
  const indices=markers.map(o=>Number(o.id.split('-').at(-1))).sort((a,b)=>a-b);
  const keys=indices.map(i=>'pickup-'+i+'-seconds');
  const scenario=inspection.tags.find(t=>t.class==='scnr'&&t.path===inspection.scenarioPath);
  const expected=keys.map(fieldKey=>({tagId:scenario.id,fieldKey,value:13}));
  await main.reload();
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="'+id+'"]').click();
  await chooseTool(main,'Level editor');
  await openDrawer(main,'Objects');
  const list=main.getByRole('region',{name:'Objects panel',exact:true});
  await list.getByLabel('Search scene objects',{exact:true}).fill('spark/powerups/');
  await list.getByRole('button',{name:'Edit matching item spawns',exact:true}).click();
  const group=main.getByRole('group',{name:'Selected pickups',exact:true});
  const delay=group.getByRole('spinbutton',{name:'Selected pickup respawn (seconds)',exact:true});
  await revealPagedControl(delay);
  await expect(delay).toHaveValue('9');
  await delay.fill('13');await delay.press('Enter');
  const edits=async()=>(await state(main,id)).project.tagEdits;
  await expect.poll(edits).toHaveLength(32);
  await main.keyboard.press('Control+z');
  await expect.poll(edits).toHaveLength(0);
  await main.keyboard.press('Control+y');
  await expect.poll(edits).toEqual(expect.arrayContaining(expected));
  await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await state(main,id)).history.head.dirty).toBe(false);
  const saved=await invoke(main,'open_project',{id});
  expect(saved.project.tagEdits).toHaveLength(32);
  expect(saved.project.tagEdits).toEqual(expect.arrayContaining(expected));
  expect(saved.inspection.tags.find(t=>t.id===scenario.id).fields.filter(f=>keys.includes(f.key)&&f.value===9)).toHaveLength(32);
  const bar=main.locator('.viewport-toolbar:visible');
  await bar.getByRole('checkbox',{name:'Check pickups',exact:true}).check({timeout:15000});
  const samples=new Map();
  let running,timing;
  try{
    await bar.getByRole('button',{name:'Play',exact:true}).click();
    await expect.poll(async()=>{
      const alert=bar.locator('.forge-play-status[role="alert"]');
      if(await alert.count())throw Error(await alert.innerText());
      const session=await status();
      if(session?.projectId!==id)return false;
      if(session.phase==='failed')throw Error(session.error||session.detail);
      timing=pickupTiming(samples,session.consoleTail??'',13);
      if(!timing||!session.gameSha256||session.phase!=='running')return false;
      running=session;
      return true;
    },{timeout:120000,intervals:[350,500]}).toBe(true);
    expect(running.engineSha256['engine/forerunner.exe']).toBe(runtimeSha);
    expect(running.pickupRules.filter(row=>row.confirmed&&row.seconds===13).map(row=>row.index)).toEqual(indices);
    const copy=(await invoke(main,'project_build_history',{id})).builds.find(row=>row.id===running.gameBuildId);
    expect(copy).toMatchObject({target:'ce-direct',status:'validated',sha256:running.gameSha256});
    expect(copy.sha256).not.toBe(build.sha256);
    expect(await hash(copy.output)).toBe(copy.sha256);
    expect(await hash(build.output)).toBe(build.sha256);
    await bar.getByRole('button',{name:'Stop playtest',exact:true}).click();
    await expect.poll(status,{timeout:20000}).toMatchObject({id:running.id,phase:'stopped',processId:null});
    return {indices,source:build.sha256,copy:copy.sha256,timing};
  }finally{
    const current=await status();
    if(current?.projectId===id&&!['stopped','failed'].includes(current.phase))
      await invoke(main,'runtime_rebuild_stop',{sessionId:current.id});
  }
}

async function checkCeCopyPair(main,opened,originalSha,parent,hash){
    report.scope='ce-copy-pair';
    const runtimeSha=process.env.SPARK_QA_EXPECTED_RUNTIME;
    expect(opened.inspection.sha256).toBe(parent.sha256);
    expect(opened.inspection.tags.some(tag=>tag.external)).toBe(false);
  expect(opened.inspection.header.version).toBe(609);
  expect(opened.project.activeBuildTarget??null).toBeNull();
  const id=opened.project.id;
  const starts=opened.inspection.objects.filter(o=>o.kind==='Player spawn');
  expect(starts).toHaveLength(72);
  const reopen=async()=>{
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    await chooseTool(main,'Level editor');
  };
  await reopen();
  const bar=main.locator('.viewport-toolbar:visible');
  const play=bar.getByRole('button',{name:'Play',exact:true});
  const fix=bar.getByRole('button',{name:'Edit player start',exact:true});
  const mode='Capture the Flag';
  const pair=async()=>{
    await bar.getByLabel('Private match game type',{exact:true}).selectOption({label:mode},{timeout:30000});
    await bar.getByRole('checkbox',{name:'Two players on this PC',exact:true}).check();
  };
  await pair();
  await expect(play).toBeEnabled();
  await openDrawer(main,'Objects');
  const list=main.getByRole('complementary',{name:'World Outliner',exact:true});
  await list.getByLabel('Search scene objects').fill('Player spawn');
  const group=list.getByRole('button',{name:'Edit matching player spawns',exact:true});
  if(!await group.isVisible())await list.locator('summary[aria-label="Player spawns folder"]').click();
  await group.click();
  await openDrawer(main,'Inspector');
  const panel=main.getByRole('region',{name:'Inspector panel',exact:true});
  const fields=panel.getByRole('group',{name:'Selected player starts',exact:true});
  await expect(fields).toContainText('all 72 selected starts');
  const ctf=fields.getByRole('checkbox',{name:mode,exact:true});
  await revealPagedControl(ctf);
  await ctf.uncheck();
  await fields.getByRole('button',{name:'Apply game modes',exact:true}).click();
  await expect(play).toBeDisabled();
  await expect(fix).toHaveAttribute('title',/two player starts/);
  await main.keyboard.press('Control+z');
  await expect(play).toBeEnabled();
  await main.keyboard.press('Control+y');
  await expect(play).toBeDisabled();
  const expected=[];
  for(const [team,index] of [[0,0],[1,6]]){
    // Adjacent rows 0 and 1 are both at Red base. Use the original Blue
    // base for the other player, not just the next excluded placement.
    const start=starts.find(s=>s.id==='spawn-'+index);
    if(team===0)await fix.click();
    else{
      await openDrawer(main,'Objects');
      await list.getByLabel('Search scene objects').fill('Player spawn');
      await list.locator('.object-row[data-object-id="'+start.id+'"] button.object-name').click();
      await list.getByRole('button',{name:'Selected properties',exact:true}).click();
    }
    const rule=panel.getByRole('group',{name:'Player start',exact:true});
    const teamField=rule.getByLabel('Spawn team',{exact:true});
    await revealPagedControl(teamField);
    await expect(teamField).toHaveValue(String(team));
    const flag=rule.getByRole('checkbox',{name:mode,exact:true});
    await expect(flag).not.toBeChecked();
    const x=panel.getByRole('spinbutton',{name:'Position X',exact:true});
    await revealPagedControl(x);
    expect(Number(await x.inputValue())).toBeCloseTo(start.position[0],4);
    const shifted=Math.fround(Math.fround(start.position[0])+0.125);
    await x.fill(String(shifted));
    await x.press('Enter');
    await revealPagedControl(flag);
    await flag.check();
    expected.push({team,id:start.id,x:shifted,y:Math.fround(start.position[1])});
    if(!team)await expect(play).toBeDisabled();
  }
  await expect(fix).toHaveCount(0);
  await expect(play).toBeEnabled();
  await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await state(main,id)).history.head.dirty).toBe(false);
  await reopen();
  await pair();
  await expect(play).toBeEnabled();
  step('Repaired missing CTF starts after batch Undo and Redo, saved and reopened for two players');
  const status=()=>invoke(main,'runtime_rebuild_status');
  const evidence=report.ceLocal={originalSha,parent:parent.sha256,runtimeSha,stopped:false};
  await finishStorage.beginRendering?.('large');
  await admitTwoPlayers();
  try{
    await play.click();
    // The engine sets gameSha256 only after both map reads, the requested
    // stock mode, both clients' scores and the private map digest agree.
    // Startup lines can roll out of the UI log before the next sample.
    let live,phase;
    await expect.poll(async()=>{
      const error=bar.locator('.forge-play-status[role="alert"]');
      if(await error.count())throw Error(await error.innerText());
      const session=await status();
      if(!session||session.projectId!==id)return false;
      if(session.error||['failed','stopped'].includes(session.phase))throw Error(session.error||session.detail);
      if(phase!==session.phase){
        phase=session.phase;
        console.log('CE pair',phase,session.detail,session.gameSha256);
      }
      if(phase!=='running'||!session.gameSha256)return false;
      live=session;
      return true;
    },{timeout:90000,intervals:[750,1200]}).toBe(true);
    expect(live.detail).toContain('Two players · '+opened.inspection.header.name+' · ctf · build '+live.gameSha256.slice(0,8)+' verified.');
    expect(live).toMatchObject({runtimeId:'openCe',localMatch:true,localPair:true,campaignPair:false,
      stockMode:'ctf',gameTypeId:null,compiledSha256:live.gameSha256,compiledBuildId:live.gameBuildId});
    expect(live.engineSha256['engine/forerunner.exe']).toBe(runtimeSha);
    expect(live.guestProcessId).toBeGreaterThan(0);
    expect(live.processId).not.toBe(live.guestProcessId);
    const {builds}=await invoke(main,'project_build_history',{id});
    expect(builds).toHaveLength(1);
    const [build]=builds;
    expect(build).toMatchObject({target:'ce-direct',id:live.gameBuildId,status:'validated',sha256:live.gameSha256});
    expect(await hash(build.output)).toBe(live.gameSha256);
    expect(live.gameSha256).not.toBe(parent.sha256);
    const bytes=await fs.readFile(build.output);
    const eligible=[];
    for(const row of starts){
      const at=row.sourceOffset;
      expect(Number.isSafeInteger(at)).toBe(true);
      const modes=[20,22,24,26].map(i=>bytes.readUInt16LE(at+i));
      const entry=expected.find(e=>e.id===row.id);
      if(!entry){expect(modes.sort()).toEqual([2,3,4,5]);continue;}
      expect(modes).toEqual([12,0,0,0]);
      expect(bytes.readUInt16LE(at+16)).toBe(entry.team);
      expect(bytes.readFloatLE(at)).toBe(entry.x);
      expect(bytes.readFloatLE(at+4)).toBe(entry.y);
      eligible.push(at);
    }
    expect(eligible).toHaveLength(2);
    console.log('Read back both eligible CTF starts',expected);
    const clients=pairedCtfStarts(live.consoleTail,eligible,bytes,p=>[bytes.readFloatLE(p),bytes.readFloatLE(p+4)]);
    expect(await hash(opened.project.source.preservedPath)).toBe(parent.sha256);
    expect(await hash(parent.output)).toBe(parent.sha256);
    Object.assign(evidence,{clients,expected,cache:build.sha256,gameSha256:live.gameSha256});
    await bar.getByRole('button',{name:'Stop playtest',exact:true}).click();
    await expect.poll(status,{timeout:20000}).toMatchObject({id:live.id,phase:'stopped',processId:null,guestProcessId:null});
    evidence.stopped=true;
    step('Both private clients saw the two repaired starts on the edited CE copy',{clients});
  }catch(error){
    const view=await status();
    if(view?.projectId===id)console.error('Pair evidence',view.detail,view.consoleTail?.split('\n--- Private second player ---\n')
      .map(log=>log.split(/\r?\n/).filter(line=>line.includes('network test: tick ')).at(-1)?.slice(0,420)));
    throw error;
  }finally{
    const current=await status();
    if(current?.projectId===id&&!['stopped','failed'].includes(current.phase))
      await invoke(main,'runtime_rebuild_stop',{sessionId:current.id});
  }
}

async function verifyImportedCeModes(main, importedId, mapSha, runtimeSha, hash){
  const status=()=>invoke(main,'runtime_rebuild_status');
  const history=async()=>(await invoke(main,'project_build_history',{id:importedId})).builds;
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="'+importedId+'"]').click();
  await chooseTool(main,'Level editor');
  const bar=main.locator('.viewport-toolbar:visible');
  const selector=bar.getByLabel('Private match game type',{exact:true});
  await expect(selector).toBeEnabled({timeout:30000});
  expect(await history()).toHaveLength(0);
  async function startWords(file,start){
    const handle=await fs.open(file,'r');
    try{
      const buffer=Buffer.alloc(12);
      expect(Number.isSafeInteger(start.sourceOffset)).toBe(true);
      const {bytesRead}=await handle.read(buffer,0,12,start.sourceOffset+16);
      expect(bytesRead).toBe(12);
      const [team,bsp,...modes]=[0,2,4,6,8,10].map(at=>buffer.readUInt16LE(at));
      return {team,bsp,modes};
    }finally{await handle.close();}
  }
  async function reviseWeaponAndSpawn(){
    const {inspection}=await invoke(main,'open_project',{id:importedId});
    expect(inspection.sha256).toBe(mapSha);
    const weapon=inspection.tags.find(t=>t.class==='weap'&&!t.external&&
      t.fields.some(f=>f.key==='bounding-radius'&&Number.isFinite(f.value)&&f.value>0));
    if(!weapon)throw Error('The imported arena needs an editable weapon radius.');
    const before=weapon.fields.find(f=>f.key==='bounding-radius').value;
    const after=before===0.25?0.375:0.25;
    await chooseTool(main,'Tag editor');
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(weapon.path);
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
    const name=weapon.path.replaceAll('\\','/').split('/').pop();
    await main.locator('.tag-row').filter({has:main.getByText(name,{exact:true})}).click();
    const radius=main.getByRole('spinbutton',{name:'Bounding radius',exact:true});
    const savedValue=await radius.inputValue();
    await radius.fill(String(after));
    await radius.press('Tab');
    await main.keyboard.press('Control+z');
    await expect(radius).toHaveValue(savedValue);
    await main.keyboard.press('Control+y');
    await expect(radius).toHaveValue(String(after));
    await main.keyboard.press('Control+s');
    await expect.poll(async()=>{
      const {project}=await invoke(main,'open_project',{id:importedId});
      return project.tagEdits.find(edit=>edit.tagId===weapon.id&&edit.fieldKey==='bounding-radius')?.value;
    }).toBe(after);
    await chooseTool(main,'Level editor');
    await expect(bar.getByRole('button',{name:'Play changes',exact:true})).toBeVisible({timeout:15000});
    const start=inspection.objects.find(row=>row.kind==='Player spawn');
    expect(start,'A native player start is required for the revised arena').toBeTruthy();
    await openDrawer(main,'Objects');
    const objects=main.getByRole('region',{name:'Objects panel',exact:true});
    await objects.getByLabel('Search scene objects',{exact:true}).fill(start.name);
    await objects.getByRole('button',{name:start.name,exact:true}).click();
    await openDrawer(main,'Inspector');
    const field=main.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('spinbutton',{name:'Position X',exact:true});
    await revealPagedControl(field);
    const position=[start.position[0]+0.25,...start.position.slice(1)];
    await field.fill(String(position[0]));
    await field.press('Tab');
    const current=async()=>(await state(main,importedId)).project.scene.find(row=>row.id===start.id)?.position;
    await expect.poll(current).toEqual(position);
    await main.keyboard.press('Control+z');
    await expect.poll(current).toEqual(start.position);
    await main.keyboard.press('Control+y');
    await expect.poll(current).toEqual(position);
    const original=await startWords((await history())[0].output,start);
    expect([0,1]).toContain(original.team);
    expect(original.modes).toEqual([12,0,0,0]);
    const rules=main.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('group',{name:'Player start',exact:true});
    const team=rules.getByLabel('Spawn team',{exact:true});
    await revealPagedControl(team);
    await expect(team).toHaveValue(String(original.team));
    await team.selectOption(String(1-original.team));
    const race=rules.getByRole('checkbox',{name:'Race',exact:true});
    await race.uncheck();
    await main.keyboard.press('Control+z');
    await expect(race).toBeChecked();
    await expect(team).toHaveValue(String(1-original.team));
    await main.keyboard.press('Control+y');
    await expect(race).not.toBeChecked();
    await main.keyboard.press('Control+s');
    await expect.poll(async()=>(await state(main,importedId)).history.head.dirty).toBe(false);
    const reopened=await invoke(main,'open_project',{id:importedId});
    expect(reopened.project.scene.find(row=>row.id===start.id)?.position).toEqual(position);
    expect(reopened.inspection.objects.find(row=>row.id===start.id)?.position).toEqual(start.position);
    const prefix='start-'+start.id.slice('spawn-'.length)+'-';
    const value=suffix=>reopened.project.tagEdits.find(e=>e.fieldKey===prefix+suffix)?.value;
    const modes=[0,1,2,3].map(i=>value('mode-'+i));
    expect([...modes].sort()).toEqual([1,2,3,4]);
    expect(value('team')).toBe(1-original.team);
    return {path:weapon.path,before,after,spawn:{id:start.id,before:start.position,position,rotation:start.rotation,
      original,expected:{team:value('team'),bsp:original.bsp,modes}}};
  }
  const sessions=[];
  try{
    for(const [label,mode] of [['Race','race'],['Oddball','oddball'],['Team Slayer','team_slayer']]){
      const edit=sessions.length===2?await reviseWeaponAndSpawn():null;
      await selector.selectOption({label});
      const action=bar.getByRole('button',{name:sessions.length?'Play changes':'Play',exact:true});
      await expect(action).toBeEnabled({timeout:15000});
      await action.click();
      let playing;
      await expect.poll(async()=>{
        const alert=bar.locator('.forge-play-status[role="alert"]');
        if(await alert.count())throw Error(await alert.innerText());
        const current=await status();
        if(current?.projectId!==importedId||current.id===sessions.at(-1)?.id)return false;
        if(current.phase==='failed')throw Error(current.error||current.detail);
        if(current.phase!=='running'||!current.gameSha256)return false;
        playing=current;
        return true;
      },{timeout:120000,intervals:[750,1200]}).toBe(true);
      expect(playing).toMatchObject({localMatch:true,stockMode:mode,localPair:false,compiledSha256:playing.gameSha256});
      expect(playing.engineSha256['engine/forerunner.exe']).toBe(runtimeSha);
      const builds=await history();
      expect(builds).toHaveLength(edit?2:1);
      expect(builds[0]).toMatchObject({target:'ce-existing',sha256:mapSha,status:'validated'});
      expect(await hash(builds[0].output)).toBe(mapSha);
      const active=builds.at(-1);
      expect(active).toMatchObject({id:playing.gameBuildId,sha256:playing.gameSha256,status:'validated'});
      if(edit){
        expect(active.target).toBe('ce-direct');
        expect(active.sha256).not.toBe(mapSha);
        expect(await hash(active.output)).toBe(active.sha256);
        const {inspection}=await invoke(main,'open_built_map',{projectId:importedId,buildId:active.id});
        expect(inspection.sha256).toBe(active.sha256);
        const changed=inspection.tags.find(t=>t.class==='weap'&&t.path===edit.path);
        expect(changed.fields.find(f=>f.key==='bounding-radius').value).toBeCloseTo(edit.after,6);
        const moved=inspection.objects.find(row=>row.id===edit.spawn.id);
        expect(moved).toMatchObject({kind:'Player spawn',position:edit.spawn.position,rotation:edit.spawn.rotation});
        expect(await startWords(active.output,moved)).toEqual(edit.spawn.expected);
        expect(await startWords(builds[0].output,moved)).toEqual(edit.spawn.original);
      }else if(sessions.length)expect(active.id).toBe(sessions[0].buildId);
      sessions.push({id:playing.id,mode,buildId:active.id,sha256:active.sha256,edit});
    }
    await bar.getByRole('button',{name:'Stop playtest',exact:true}).click();
    await expect.poll(status,{timeout:20000}).toMatchObject({id:sessions.at(-1).id,phase:'stopped',processId:null});
    return sessions;
  }finally{
    const current=await status();
    if(current?.projectId===importedId&&!['stopped','failed'].includes(current.phase))
      await invoke(main,'runtime_rebuild_stop',{sessionId:current.id});
  }
}

async function verifyWorkshopDrive(build,proof,banks,hash,fixture){
  const {driveWorkshopRoute,captureWorkshopFlag,flagScoreReceipt,walkKingGroups}=await import('./workshop-drive.mjs');
  const {data,engine,files:inputs,copy}=fixture??await privateCeFiles(build,proof,banks,hash,proof.map);
  const files=inputs.slice();
  const dir=await finishStorage.createScratch(proof.crossingVehicle?'private-drive-host':'private-match-host');
  for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(dir,name));
  for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
    const src=path.join(engine,name);
    await copy(src,path.join(dir,name),name==='forerunner.exe'?proof.runtimeSha:await hash(src),files);
  }
  const file=path.join(dir,'control.txt');
  if(Buffer.byteLength('follow:'+file)>=256)throw Error('The private driver input path exceeds the supported length.');
  await fs.writeFile(file,'wait\n',{flag:'wx'});
  const capture=proof.arena?.flags;
  const env=privateCaptureEnv(dir,'d3d11',proof.map+(capture?'@ce:ctf':proof.groups?'@ce:king':'@ce:slayer'),'',path.join(dir,'logs'),true);
  for(const key of Object.keys(env))if(/^HALO_(PATHTRACE|SCREENSHOT)_/.test(key))delete env[key];
  Object.assign(env,{HALO_DATA_ROOT:data,HALO_NET_ADDRESS:'127.0.0.231',HALO_NET_BROADCAST:'127.0.0.231',
    HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
    HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
    HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',HALO_EXIT_AFTER:ceBranch?'125':'77',HALO_MOUSE_SENSITIVITY:'1',
    HALO_NETWORK_TEST_ITEMS:'1',HALO_NETWORK_TEST_ACTORS:'0.5',HALO_VIRTUAL_GAMEPADS:'1',HALO_TEST_INPUT:'follow:'+file});
  if(capture)Object.assign(env,{HALO_NETWORK_TEST_SCORE:'1',HALO_NETWORK_TEST_ITEMS:'0.2',HALO_NETWORK_TEST_ACTORS:'0.1'});
  const paired=!!capture&&!!ceFlagPair;
  let guestDir,guestEnv;
  if(paired){
    guestDir=await finishStorage.createScratch('private-match-guest');
    for(const name of ['saves','logs','cache'])await fs.mkdir(path.join(guestDir,name));
    for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
      const src=path.join(engine,name);
      await copy(src,path.join(guestDir,name),name==='forerunner.exe'?proof.runtimeSha:await hash(src),files);
    }
    Object.assign(env,{HALO_NETWORK_TEST:'host:'+proof.map+'@ce:ctf',HALO_NETWORK_TEST_START:'9',
      HALO_NET_BROADCAST:'127.0.0.232',HALO_NET_MAP_DOWNLOADS:'never',HALO_NET_MAP_DOWNLOADS_FROM_HOST:'off',
      HALO_NET_LIST_GAMES:'false',HALO_NETWORK_TEST_PUBLIC:'false',HALO_NETWORK_TEST_LOCAL_PLAYERS:'1'});
    guestEnv={...env,HALO_NETWORK_TEST:'join',HALO_NETWORK_TEST_SCORE:'0',HALO_TEST_INPUT:'menu:wait',
      HALO_NET_ADDRESS:'127.0.0.232',HALO_NET_BROADCAST:'127.0.0.231',
      HALO_CONFIG_FILE:path.join(guestDir,'config.toml'),HALO_LOG_ROOT:path.join(guestDir,'logs'),
      HALO_CACHE_ROOT:path.join(guestDir,'cache'),HALO_SAVE_ROOT:path.join(guestDir,'saves')};
  }
  // The first periodic request can occur at frame zero. Reserve the
  // second for the required frame 90, as in the CE capture check above.
  if(proof.crossingPath)Object.assign(env,{HALO_SCREENSHOT_DIR:path.join(dir,'logs'),HALO_SCREENSHOT_EVERY:'90',HALO_SCREENSHOT_LIMIT:'2'});
  const sample=await windowsResources([data],finishStorage.commandGuard);
  const clients=paired?2:1;
  intensivePressure(sample,true,0,true,clients*capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2550*clients)throw Error('Insufficient headroom for the private gameplay session');
  // Run the exact cache after the editor releases its game. Keep automated input
  // out of the product launch, and bind both boarding and crossings to one body.
  const pending=promisify(execFile)(path.join(dir,'forerunner.exe'),[],{
    cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:ceBranch?132000:84000,maxBuffer:16000000});
  const game=pending.child;
  let output='';
  const alive=()=>game.exitCode===null&&game.signalCode===null&&!game.killed;
  const done=pending.then(()=>null,error=>error);
  for(const pipe of [game.stdout,game.stderr])pipe.on('data',chunk=>{output+=chunk;});
  let guest,guestDone,guestLog='';
  const guestAlive=()=>guest&&guest.exitCode===null&&guest.signalCode===null&&!guest.killed;
  try{
    await finishStorage.trackProcess(game);
    if(paired){
      const peer=promisify(execFile)(path.join(guestDir,'forerunner.exe'),[],{
        cwd:guestDir,env:guestEnv,windowsHide:true,encoding:'utf8',timeout:84000,maxBuffer:16000000});
      guest=peer.child;
      guestDone=peer.then(()=>null,error=>error);
      for(const pipe of [guest.stdout,guest.stderr])pipe.on('data',chunk=>{guestLog+=chunk;});
      await finishStorage.trackProcess(guest);
    }
    if(capture){
      const trip=await captureWorkshopFlag({flags:capture,paired,append:line=>fs.appendFile(file,line),log:()=>output,alive:()=>alive()&&(!paired||guestAlive())});
      if(paired){
        const host=flagScoreReceipt(output,trip.scorer,trip);
        expect(host?.tick).toBe(trip.finish.tick);
        await expect.poll(()=>flagScoreReceipt(guestLog,1-trip.scorer,trip),{timeout:8000}).toBeTruthy();
        const peer=flagScoreReceipt(guestLog,1-trip.scorer,trip);
        expect(peer.teams).toEqual(host.teams);
        expect(peer.scores).toEqual(host.scores);
        for(const [folder,log] of [[dir,output],[guestDir,guestLog]]){
          expect(log).toContain('renderer=bgfx-d3d11');
          const debug=await fs.readFile(path.join(folder,'logs/debug.txt'),'utf8');
          expect(debug+log).toContain('Custom Edition map '+proof.map+'@ce:');
        }
        trip.peers=[host,peer];
      }
      for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
      return trip;
    }
    if(proof.groups){
      const trip=await walkKingGroups({groups:proof.groups,append:line=>fs.appendFile(file,line),log:()=>output,alive});
      expect(output).toContain('renderer=bgfx-d3d11');
      const debug=await fs.readFile(path.join(dir,'logs/debug.txt'),'utf8');
      expect(debug+output).toContain('Custom Edition map '+proof.map+'@ce:');
      for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
      return trip;
    }
    const expectedWarthog=proof.workshop?.vehicles?.[0]?.nativePath;
    const trip=await driveWorkshopRoute({expectedWarthog,crossingPath:proof.crossingPath,crossingVehicle:proof.crossingVehicle,cave:!!ceCave,terrain:!!ceTerrain,branch:!!ceBranch,branchInset,append:line=>fs.appendFile(file,line),log:()=>output,alive});
    if(proof.crossingPath){
      expect(trip.returned).toBe(true);
      // CE writes the tag/model receipt to its private debug log, while
      // player samples and the renderer identity arrive on the console.
      const debug=(await Promise.all(['debug.old.txt','debug.txt'].map(name=>
        fs.readFile(path.join(dir,'logs',name),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;})))).join('\n');
      const marker=(debug+'\n'+output).split(/\r?\n/).find(line=>
        line.includes('Custom Edition map '+proof.map+'@ce:') && /: [1-9]\d* tags, [1-9]\d* model parts/.test(line));
      expect(marker).toBeTruthy();
      console.log('Joined terrain return',JSON.stringify({marker,trip}));
      expect(output).toContain('renderer=bgfx-d3d11');
      const frame=path.join(dir,'logs','frame00090.bmp'),bmp=await fs.readFile(frame);
      expect(bmp.toString('ascii',0,2)).toBe('BM');
      expect([bmp.readInt32LE(18),Math.abs(bmp.readInt32LE(22)),bmp.readUInt16LE(28)]).toEqual([640,480,32]);
      const offset=bmp.readUInt32LE(10),colors=new Set();
      expect(bmp.length).toBe(offset+640*480*4);
      for(let y=120;y<360;y+=4)for(let x=100;x<540;x+=4)colors.add(bmp.readUInt32LE(offset+(640*y+x)*4)&0xffffff);
      expect(colors.size).toBeGreaterThan(32);
      for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
      return {...trip,colors:colors.size,frameSha:await hash(frame)};
    }
    if(ceCave){
      expect(trip.cave).toBe(true);
      expect(trip.crossings.map(x=>[x.x,x.direction])).toEqual([[-6,'out'],[6,'out'],[6,'back'],[-6,'back']]);
    }else if(ceTerrain){
      expect(trip.terrain).toBe(true);
      expect(trip.crossings.map(c=>c.direction)).toEqual(['out','back']);
    }else if(ceVehicleGroup){
      expect(trip.tag).toBe(expectedWarthog);
      const end=output.lastIndexOf('network test: items ');
      expect(end).toBeGreaterThan(0);
      const frames=nativeItemFrames(output.slice(0,output.indexOf('\n',end))).filter(f=>f.tick>0);
      expect(frames.length).toBeGreaterThan(2);
      for(const f of frames){
        const hogs=f.items.filter(item=>item.tag===expectedWarthog);
        expect(hogs).toHaveLength(1);
        expect(hogs[0].id).toBe(parseInt(trip.vehicle,16)&0xffff);
      }
      trip.slayerSamples=frames.length;
    }else expect(trip.tag).toBe('vehicles/warthog/mp_warthog');
    for(const leg of ceCave||ceTerrain?[]:[trip,trip.onFoot]){
      if(ceBranch){
        const north=6+branchInset,east=44-branchInset;
        const path=leg===trip?[[1,north,1],[0,east,1]]:
          [[0,east,-1],[1,north,-1],[1,north,1],[0,east,1]];
        if(ceRise){
          expect(leg.last.position[2]).toBeGreaterThanOrEqual(.98);
          if(leg===trip)expect(leg.first.position[2]).toBeLessThan(.75);
          else expect(leg.crossings[1].after.position[2]).toBeLessThan(.15);
        }
        expect(leg.crossings.map(c=>[c.axis,c.plane,c.sign])).toEqual(path);
      }else expect(leg.crossings.map(c=>c.x)).toEqual([8,20,20,8]);
      expect(leg.body).toBe(trip.body);
    }
    for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
    return trip;
  }catch(error){
    if(paired)console.error('Peer CTF result',guestLog.split(/\r?\n/).filter(s=>/network test: (tick|game)|error:/i.test(s)).slice(-2));
    if(capture)console.error('CTF diagnostics',output.split(/\r?\n/).filter(s=>/network test: (tick|game|item .*flag)/i.test(s)).slice(0,7));
    console.error('Workshop driver diagnostics',output.split(/\r?\n/).filter(s=>
      /network test: (body|tick|boarding|seated)|follow:|warthog|error|failed/i.test(s)).slice(-14));
    throw error;
  }finally{
    if(guestAlive())guest.kill();
    if(alive())game.kill();
    await Promise.all([done,guestDone]);
  }
}

// A creator revision and a recipient ZIP must never share a staging directory.
// Only the isolated recipient profile can register these disposable destinations.
async function sharePadRevision(projectId,build,top,hash){
  const exported=await invoke(main,'storage_export_map',{projectId,buildId:build.id,runtimeId:'openCe',share:true});
  expect(exported).toMatchObject({sha256:build.sha256,cacheVersion:609});
  const zip=await fs.realpath(exported.shareZip);
  expect(path.relative(await fs.realpath(path.join(root,'library','Mods')),zip)).not.toMatch(/^(\.\.|[A-Za-z]:|[\\/])/);
  expect(await hash(exported.output)).toBe(build.sha256);
  expect((await fs.stat(exported.credits)).size).toBeGreaterThan(0);
  const archive=await hash(zip);
  console.log('Packaged CE platform',top,build.sha256,archive);
  return {build,top,zip,archive,output:await fs.realpath(exported.output)};
}

async function retireDeliveryScratch(dir){
  if(!ceDelivery||path.dirname(dir)!==root||!/^(library|delivery-[45]-(data|host|guest))$/.test(path.basename(dir)))
    throw Error('Expected an owned delivery scratch directory');
  const {sealQaScratch,disposeQaScratch}=await import('./native-qa-storage.mjs');
  const seal=await sealQaScratch(root,dir);
  const retired=await disposeQaScratch(root,seal,{ownerFinished:true});
  console.log('Retired delivery scratch',path.basename(dir),retired.bytes);
}

async function receivePadRevisions(versions,proof,rules,banks,hash){
  const engine=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER);
  expect(versions.map(v=>v.top)).toEqual([4,5]);
  expect(versions.map(v=>v.build.sha256)).toEqual([proof.cache,proof.revision.cache]);
  expect(versions[0].archive).not.toBe(versions[1].archive);
  await close(main,'save');await waitForQaExit(child);await browser.close();
  // Only exports cross the handoff. The private editor process is stopped,
  // and the original CE map and tool inputs live outside this temporary library.
  const library=await fs.lstat(creatorLibrary,{bigint:true});
  expect(creatorLibrary).toBe(path.join(root,'library'));
  expect([library.dev,library.ino]).toEqual([creatorIdentity.dev,creatorIdentity.ino]);
  const mods=await fs.realpath(path.join(creatorLibrary,'Mods'));
  for(const item of versions){
    const {build,output}=item;
    expect(build.id).toMatch(/^[0-9a-f-]{36}$/);
    const job=path.join(root,'library','jobs',build.id);
    expect(await fs.realpath(build.output)).toBe(path.join(await fs.realpath(job),'output','bloodgulch.map'));
    expect(path.dirname(output)).toBe(path.dirname(item.zip));
    expect(path.dirname(path.dirname(output))).toBe(mods);
    expect(await hash(output)).toBe(build.sha256);
    expect(await hash(item.zip)).toBe(item.archive);
    const handoff=await finishStorage.createScratch('handoff-'+item.top);
    const host=path.join(handoff,'bloodgulch.map'),zip=path.join(handoff,path.basename(item.zip));
    await fs.copyFile(output,host,fs.constants.COPYFILE_EXCL);
    await fs.copyFile(item.zip,zip,fs.constants.COPYFILE_EXCL);
    expect(await hash(host)).toBe(build.sha256);
    expect(await hash(zip)).toBe(item.archive);
    item.build={...build,output:host};item.zip=zip;
  }
  await retireDeliveryScratch(creatorLibrary);
  for(const dir of ['guest-library','guest-webview'])await finishStorage.createScratch(dir);
  await launchNative('guest-library','guest-webview');
  const boot=await invoke(main,'bootstrap');
  expect(boot.entries).toHaveLength(0);
  await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,preferredHalo:'openCe'}});
  const [earlier,revised]=versions;
  for(const item of [revised,earlier]){
    expect(await hash(item.zip)).toBe(item.archive);
    const [received]=await invoke(main,'import_paths',{paths:[item.zip]});
    expect(received.inspection.sha256).toBe(item.build.sha256);
    expect(received.inspection.header).toMatchObject({version:609,scenarioType:1,name:'bloodgulch'});
    item.id=received.project.id;
    item.data=await finishStorage.createScratch('recipient-pad-'+item.top);
    await fs.mkdir(path.join(item.data,'maps'));
    await stageInstalledRuntime(engine,item.data,hash);
    item.installed=path.join(item.data,'maps_ce/bloodgulch.map');
  }
  expect(earlier.id).not.toBe(revised.id);
  const profile=item=>'recipient-pad-'+item.top;
  for(const item of [earlier,revised])await registerCePlaytest(item.data,'forerunner.exe',profile(item));
  async function activate(item){
    await chooseTool(main,'Settings & tools');
    await main.getByRole('tab',{name:'Games & tools',exact:true}).click({timeout:12000});
    const tools=main.locator('.games-tools-page');
    const select=tools.getByLabel('Community engine flavor',{exact:true});
    if(!await select.isVisible()){
      await tools.locator('button.halo-runtime-card').filter({has:main.getByText('Forerunner',{exact:true})}).click({timeout:12000});
    }
    for(const version of versions){
      await expect(select.locator('option[value="'+profile(version)+'"]')).toContainText(path.basename(version.data),{timeout:12000});
    }
    await select.selectOption(profile(item));
    await expect(select).toHaveValue(profile(item),{timeout:12000});
    console.log('Selected recipient profile',profile(item));
  }
  async function install(item,target){
    const request={projectId:item.id,expectedSha256:item.build.sha256,runtimeId:'openCe'};
    const checked=await invoke(main,'check_shared_multiplayer_map',request);
    expect(checked.registrationId).toBe(profile(target));
    expect(checked.executableSha256).toBe(proof.runtimeSha);
    expect(await fs.realpath(checked.dataRoot)).toBe(await fs.realpath(target.data));
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+item.id+'"]').click({timeout:15000});
    await chooseTool(main,'Online');
    await main.getByRole('button',{name:'Browse games',exact:true}).click();
    const panel=main.locator('details.compact-invitation').filter({hasText:'Shared map'});
    if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
    await panel.getByRole('button',{name:'Use open map',exact:true}).click();
    await panel.getByLabel('Shared map runtime').selectOption('openCe',{timeout:10000});
    try{
      await panel.getByRole('button',{name:'Set up for invitation',exact:true}).click({timeout:20000});
      await expect(panel).toContainText(item===target?'bloodgulch is ready':'A different map already has this name',{timeout:30000});
    }catch(error){console.log('Recipient setup',await panel.innerText());throw error;}
    expect(await hash(target.installed)).toBe(target.build.sha256);
    for(const file of ['bitmaps.map','sounds.map','loc.map'])
      expect(await hash(path.join(target.data,'maps_ce',file))).toBe(banks[file]);
    console.log('Shared map',item.top,'in folder',target.top,item===target?'ready':'conflict preserved');
  }
  await main.reload();
  await activate(revised);
  await install(revised,revised);
  await install(earlier,revised);
  await activate(earlier);
  await install(earlier,earlier);
  const receipts=[];
  for(const item of [revised,earlier]){
    await activate(item);
    // A repeat install in the selected profile must reuse the same cache.
    const original=await fs.stat(item.installed,{bigint:true});
    await install(item,item);
    const reused=await fs.stat(item.installed,{bigint:true});
    expect([reused.ino,reused.mtimeNs]).toEqual([original.ino,original.mtimeNs]);
    const cache=item.build.sha256;
    expect(await hash(item.installed)).toBe(cache);
    const peers=await verifyCustomPeers(item.build,rules,{...proof,cache},banks,hash,item);
    expect(await hash(item.installed)).toBe(cache);
    expect(await hash(item.build.output)).toBe(cache);
    expect(await hash(item.zip)).toBe(item.archive);
    receipts.push({cache,archive:item.archive,top:item.top,peers});
  }
  expect(await hash(revised.installed)).toBe(revised.build.sha256);
  return {conflictPreserved:true,receipts};
}

async function verifyCustomPeers(build,rules,proof,banks,hash,recipient){
  const contact=signPair&&rules===null;
  if(!contact)expect(rules.stem).toBe('gs_private50');
  const prefix=recipient?'delivery-'+recipient.top+'-':'private-match-';
  const fixture=recipient?{data:await finishStorage.createScratch(prefix+'data')}:{};
  const {data,engine,files,copy}=await privateCeFiles(build,proof,banks,hash,'bloodgulch',fixture);
  if(recipient)expect(await fs.realpath(data)).not.toBe(await fs.realpath(recipient.data));
  const peers=[],ip=['127.0.0.231','127.0.0.232'];
  for(const i of [0,1]){
    const dir=await finishStorage.createScratch(prefix+(i?'guest':'host'));
    for(const name of ['saves','logs','cache','saves/gametypes'])await fs.mkdir(path.join(dir,name));
    for(const name of ['forerunner.exe','SDL3.dll','openxr_loader.dll']){
      const src=path.join(engine,name);
      await copy(src,path.join(dir,name),name==='forerunner.exe'?proof.runtimeSha:await hash(src));
    }
    if(!i&&!contact){
      const file=path.join(dir,'saves/gametypes',rules.stem+'.toml');
      await fs.writeFile(file,rules.text,{flag:'wx'});
      expect(await hash(file)).toBe(proof.gameTypeSha256);
      files.push([file,proof.gameTypeSha256]);
    }
    const env=privateCaptureEnv(dir,'d3d11','bloodgulch@ce','',path.join(dir,'logs'),true);
    delete env.HALO_PATHTRACE_SCENE;
    delete env.HALO_PATHTRACE_TEXTURES;
    Object.assign(env,{HALO_DATA_ROOT:data,HALO_NET_ADDRESS:ip[i],HALO_NET_BROADCAST:ip[1-i],
      HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',
      HALO_NET_JOIN_FROM_CLIPBOARD:'never',HALO_NET_HOST_PUBLIC:'false',HALO_CONSOLE_LOG:'all',
      HALO_CUSTOM_EDITION:'true',HALO_DISPLAY_MODE:'windowed',
      HALO_NETWORK_TEST:i?'join':contact?'host:bloodgulch@ce:ctf':'host:bloodgulch@ce:file:'+rules.stem,HALO_NETWORK_TEST_START:'9',
      HALO_TEST_INPUT:i?'bot:17':'bot:7',HALO_EXIT_AFTER:'36',HALO_MAX_FPS:'15',
      HALO_SCREENSHOT_EVERY:'90',HALO_SCREENSHOT_LIMIT:'6'});
    if(contact)Object.assign(env,{
      HALO_NET_MAP_DOWNLOADS:'never',HALO_NET_MAP_DOWNLOADS_FROM_HOST:'off',HALO_NET_LIST_GAMES:'false',
      HALO_NETWORK_TEST_PUBLIC:'false',HALO_NETWORK_TEST_LOCAL_PLAYERS:'1',
      HALO_TEST_INPUT:'menu:'+[...Array(19).fill('wait'),...Array(5).fill('hold:W'),'wait'].join(','),
    });
    if(recipient){
      delete env.HALO_TEST_INPUT;
      if(i)env.HALO_DATA_ROOT=recipient.data;
    }
    peers.push({cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:16000000});
  }
  // The editor stays open. Reserve two additional clients based on the measured
  // 2549.2 MiB private Blood Gulch peak and the existing large capture budget.
  const sample=await windowsResources([data],finishStorage.commandGuard);
  intensivePressure(sample,true,0,true,2*capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2*2550)throw Error('Insufficient headroom for two rendered players');
  const runs=await Promise.allSettled(peers.map(opts=>runOwned(path.join(opts.cwd,'forerunner.exe'),[],opts)));
  const results=[];
  // CE's cache_files.c writes the tag/model receipt via error(_error_silent)
  // to debug.txt. platform_log emits the rule selector and gameplay ticks.
  const inspected=await Promise.all(runs.map(async (run,i)=>{
    if(run.status==='rejected')return {problem:run.reason};
    const dir=path.join(peers[i].cwd,'logs');
    const debug=(await Promise.all(['debug.old.txt','debug.txt'].map(name=>
      fs.readFile(path.join(dir,name),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;})))).join('\n');
    const log=run.value.stdout+run.value.stderr;
    const cacheMarker=(debug+'\n'+log).match(/Custom Edition map bloodgulch@ce: [1-9]\d* tags, [1-9]\d* model parts \([1-9]\d* bytes of model data\)/i)?.[0];
    const ticks=log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')&&l.includes(' player 0: (')&&l.includes(' player 1: (')&&(contact||l.includes('| playing to 50 |')));
    const frames=(await fs.readdir(dir)).filter(name=>/^frame\d+\.bmp$/.test(name)).sort();
    if(contact){
      const raw=log.split(/\r?\n/).filter(l=>l.includes('network test: tick '));
      console.log('Sign spawn',i,raw.length,raw[Math.floor(raw.length/2)],raw.at(-1));
    }
    console.log('Custom peer',i,cacheMarker,frames,ticks.length,ticks.at(-1),
      (debug+'\n'+log).split(/\r?\n/).filter(l=>/game types: loaded|network test: game|Custom Edition map |failed to|error:|joining/i.test(l)).slice(-6));
    return {cacheMarker,ticks,log,frames};
  }));
  for(const [i,result] of inspected.entries()){
    if(result.problem)throw result.problem;
    const {cacheMarker,ticks,log}=result;
    expect(cacheMarker).toBeTruthy();
    expect(log).toContain('renderer=bgfx-d3d11');
    if(contact){
      expect(log).toMatch(i?/network test: joining/i:/network test: game \d+, ctf/i);
    }else if(!i){
      expect(log).toContain(proof.mode);
      expect(log).toContain(proof.selector);
    }else{
      expect(log).not.toContain('game types: loaded '+rules.stem+'.toml');
      expect(await fs.readdir(path.join(peers[i].cwd,'saves/gametypes'))).not.toContain(rules.stem+'.toml');
    }
    expect(ticks.length).toBeGreaterThanOrEqual(5);
    const local=Number(ticks.at(-1).match(/\| local ([01]) camera/)?.[1]);
    expect([0,1]).toContain(local);
    if(recipient){
      // Both processes must independently report both living bodies on this version's pad.
      const stable=ticks.filter(line=>[0,1].every(p=>{
        const hit=line.split(' player '+p+': ')[1]?.match(/^\((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\//);
        if(!hit)return false;
        const [x,y,z,health]=hit.slice(1).map(Number);
        return health>0&&Math.abs(x-66)<47.5&&Math.abs(y+120)<57.5&&Math.abs(z-recipient.top)<.025;
      })).map(line=>Number(line.match(/network test: tick (\d+)/)[1])).filter(t=>t>=90);
      expect(stable.length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...stable)-Math.min(...stable)).toBeGreaterThanOrEqual(30);
      console.log('Delivered platform',recipient.top,local,Math.min(...stable),Math.max(...stable));
    }else for(const p of [0,1])expect(new Set(ticks.map(l=>l.split('player '+p+': (')[1].split(')')[0])).size).toBeGreaterThan(1);
    const frame=path.join(peers[i].cwd,'logs/frame00360.bmp'),pixels=await fs.readFile(frame);
    expect(pixels.toString('ascii',0,2)).toBe('BM');
    expect(new Set(pixels.subarray(pixels.readUInt32LE(10))).size).toBeGreaterThan(40);
    results.push({local,cacheMarker,samples:ticks.length,first:ticks[0],last:ticks.at(-1),frame:await hash(frame)});
  }
  expect(results[0].local).not.toBe(results[1].local);
  for(const [file,sha] of files)expect(await hash(file)).toBe(sha);
  // Both owned processes exited and their checked frame hashes are in results.
  if(contact)return verifySignContact(inspected,results,proof);
  if(recipient)for(const dir of [...peers.map(peer=>peer.cwd),data])await retireDeliveryScratch(dir);
  return results;
}

// Compare independently logged bodies, not just the local camera or host result.
// Network tick reporting may be offset between peers, so require overlapping
// stationary intervals and compare the same slots throughout the observation.
function verifySignContact(inspected,results,proof){
  const sign=proof.scenery.extraModels.find(m=>m.savedArtwork);
  const [sx,sy]=sign.placement.position;
  const traces=inspected.map(({ticks},i)=>{
    const rows=ticks.map(line=>{
      const tick=Number(line.match(/network test: tick (\d+)/)[1]);
      const bodies=[0,1].map(slot=>{
        const fields=line.split(' player '+slot+': ')[1]?.split(' player ')[0];
        const m=fields?.match(/^\(([-.\d]+) ([-.\d]+) ([-.\d]+)\) h([.\d]+)\/.*? thr([.\d]+)/);
        return m?m.slice(1).map(Number):[];
      });
      return {tick,bodies};
    }).filter(({bodies})=>bodies.every(([,,z,h])=>h>0&&Math.abs(z-4)<.025));
    console.log('Sign peer track',i,JSON.stringify(rows.filter((r,j)=>j%2===0).map(({tick,bodies})=>
      [tick,...bodies.map(([x,y,,,power])=>[x,y,power])])));
    const start=rows.find(({bodies})=>bodies.every(([x])=>Math.abs(x-66)<.03));
    expect(start).toBeDefined();
    const blocked=start.bodies.findIndex(([,y])=>Math.abs(y-sy)<.03);
    expect(blocked).toBeGreaterThanOrEqual(0);
    expect(start.bodies[1-blocked][1]).toBeCloseTo(sy-30,1);
    const moving=rows.filter(({tick,bodies})=>tick>start.tick&&bodies[blocked][4]>.8);
    const hits=moving.filter(({bodies})=>{
      const [x,y]=bodies[blocked];
      return Math.abs(sx-x-.2107)<.025&&Math.abs(y-sy)<.035;
    });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const first=hits[0].tick,last=hits.at(-1).tick;
    expect(last-first).toBeGreaterThanOrEqual(30);
    expect(hits.every((r,j)=>!j||r.tick-hits[j-1].tick<=30)).toBe(true);
    const clear=hits.find(({bodies})=>{
      const [x,y]=bodies[1-blocked];
      return x>sx+.5&&Math.abs(y-sy+30)<.04;
    });
    expect(clear).toBeDefined();
    return {local:results[i].local,blocked,first,last,x:clear.bodies[blocked][0],clearX:clear.bodies[1-blocked][0],frame:results[i].frame};
  });
  expect(traces[0].blocked).toBe(traces[1].blocked);
  expect(Math.abs(traces[0].x-traces[1].x)).toBeLessThan(.025);
  const overlap=Math.min(...traces.map(t=>t.last))-Math.max(...traces.map(t=>t.first));
  expect(overlap).toBeGreaterThanOrEqual(30);
  const matched={matched:true,cache:proof.cache,overlap,traces};
  console.log('Sign synchronized contact',JSON.stringify(matched));
  return matched;
}

async function admitTwoPlayers(){
  const sample=await windowsResources([destination],finishStorage.commandGuard);
  intensivePressure(sample,true,0,true,2*capturePlan(sample.vram,true).planned);
  if(Math.min(sample.ram,sample.commit)<5120+2*2550)throw Error('Insufficient headroom for both players');
}

function pairedCtfStarts(consoleTail,eligible,bytes,vector){
  const logs=consoleTail.split('\n--- Private second player ---\n');
  expect(logs).toHaveLength(2);
  const clients=logs.map((log,i)=>{
    const rows=log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')&&l.includes(' player 0: (')&&l.includes(' player 1: ('));
    for(const row of rows){
      const local=row.match(/\| local ([01]) camera/)?.[1];
      const limit=row.match(/\| playing to (\d+) \|/)?.[1];
      if(local===undefined||limit===undefined)continue;
      const positions=[...row.matchAll(/ player ([01]): \((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\//g)];
      if(positions.length!==2||positions.some(m=>!(Number(m[5])>0)))continue;
      const players=positions.map(m=>{
        const start=eligible.find(p=>Math.hypot(...vector(p).slice(0,2).map((v,j)=>v-Number(m[2+j])))<.02);
        return {slot:+m[1],team:start==null?-1:bytes.readUInt16LE(start+16),position:m.slice(2,4).map(Number)};
      }).sort((a,b)=>a.slot-b.slot);
      if(players.some(p=>p.team===-1)||players[0].team===players[1].team)continue;
      return {role:i?'guest':'host',local:+local,limit:+limit,tick:+row.match(/tick (\d+)/)[1],players};
    }
    throw Error('Expected both living players on opposite CTF starts. '+rows.slice(-1));
  });
  const [host,guest]=clients;
  expect(host.local).not.toBe(guest.local);
  expect(host.limit).toBe(guest.limit);
  expect(host.players).toEqual(guest.players);
  return clients;
}

// The engine prints map/rules identity once. Preserve those lines across the
// rolling tails while keeping the two players and two build revisions isolated.
function observedPair(){
  let id;
  const startup=[new Map(),new Map()];
  const separator='\n--- Private second player ---\n';
  return view=>{
    id??=view.id;
    expect(view.id).toBe(id);
    const logs=(view.consoleTail??'').split(separator);
    expect(logs.length).toBeLessThanOrEqual(2);
    return logs.map((text,i)=>{
      for(const marker of ['Custom Edition map bloodgulch@ce: ','game types: loaded gs_private50.toml as Private50','network test: game 1, file:gs_private50','network test: enemy vehicle entry at tick 30: ']){
        const line=text.split(/\r?\n/).find(row=>row.includes(marker));
        if(line)startup[i].set(marker,line.slice(0,512));
      }
      return [...startup[i].values(),text].join('\n');
    }).join(separator);
  };
}

// Inspect the freshly compiled cache rather than relying on donor tag IDs.
// Each player must actually carry both requested weapons in their local inventory.
async function checkPlayedLoadouts(main,projectId,build,consoleTail,goal=50){
  const {inspection}=await invoke(main,'open_built_map',{projectId,buildId:build.id});
  expect(inspection.sha256).toBe(build.sha256);
  const weapons=['shotgun','pistol'].map(name=>{
    const tags=inspection.tags.filter(t=>t.class==='weap'&&t.path.toLowerCase().replaceAll('\\','/')==='weapons/'+name+'/'+name);
    expect(tags).toHaveLength(1);
    expect(tags[0].id).toEqual(expect.any(Number));
    return tags[0].id&0xffff;
  });
  const logs=consoleTail.split('\n--- Private second player ---\n');
  expect(logs).toHaveLength(2);
  const results=logs.map((log,i)=>{
    expect(log).toContain('Custom Edition map bloodgulch@ce: ');
    if(i)expect(log).not.toContain('game types: loaded gs_private50.toml');
    const enemyEntry=goal===50?'enabled':'disabled';
    expect(log).toContain('network test: enemy vehicle entry at tick 30: '+enemyEntry);
    const ticks=log.split(/\r?\n/).filter(l=>l.includes('network test: tick ')&&l.includes(' player 0: (')&&l.includes(' player 1: (')&&l.includes('| playing to '+goal+' |'));
    const slots=ticks.map(line=>{
      const local=line.match(/\| local ([01]) camera/)?.[1];
      const segment=line.split(' player '+local+': (')[1]?.split(/ player \d+: | \| /)[0]??'';
      const ids=[...segment.matchAll(/\s([0-9a-f]{1,4}):(-?\d+)(?=\s|$)/gi)].map(m=>parseInt(m[1],16));
      return {local,tick:Number(line.match(/tick (\d+)/)?.[1]),ids};
    });
    console.log('Local equipment',i,weapons,slots.slice(0,3),ticks[0]);
    const match=slots.find(row=>row.local&&row.tick>0&&row.ids.length===2&&row.ids.every((id,index)=>id===weapons[index]));
    expect(match).toBeTruthy();
    return {...match,role:i?'guest':'host',enemyEntry};
  });
  expect(results[0].local).not.toBe(results[1].local);
  return results;
}

// Exercise the real replace-session path while both original clients are live.
async function arenaSourceFiles(job,hash,drive=false) {
  const files=job.sources;
  expect(job.blockers).toEqual([]);
  expect(files).toBeTruthy();
  const jms=await hash(files.jmsPath);
  expect(jms).toBe(files.jmsSha256);
  const document=JSON.parse(await fs.readFile(files.documentPath,'utf8'));
  if(ceCave){
    expect(document.spawns).toHaveLength(4);
    expect(document.geometry).toHaveLength(0);
    const brushes=document.workshop.brushes;
    expect(brushes).toHaveLength(29);
    expect(brushes.filter(b=>b.role==='solid')).toHaveLength(28);
    expect(brushes.filter(b=>b.role==='space')).toHaveLength(1);
    expect(brushes.filter(b=>b.name.includes(' · rim '))).toHaveLength(24);
  }else if(ceTerrain){
    const tiles=document.geometry.filter(b=>b.kind==='terrain');
    expect(document.spawns).toHaveLength(4);
    expect(tiles).toHaveLength(2);
    for(const tile of tiles){
      expect(tile.steps).toBe(16);
      expect(tile.heights).toHaveLength(289);
    }
    for(let i=0;i<=16;i++)expect(tiles[0].heights[i*17+16]).toBe(tiles[1].heights[16-i]);
    const grass=document.materials.find(m=>m.shaderPath?.toLowerCase().replaceAll('\\','/')==='levels/test/bloodgulch/shaders/blood ground');
    expect(grass).toBeTruthy();
    expect(tiles.map(t=>t.terrainMaterials.filter(id=>id===grass.id).length)).toEqual([36,12]);
    expect(tiles[0].heights[8*17+16]).toBe(.75);
    expect(tiles[1].heights[2*17+8]).toBeCloseTo(.6019,4);
  }else if(drive){
    expect(document.spawns).toHaveLength(4);
    expect(document.workshop.portals).toHaveLength(4);
    expect(document.workshop.portals.slice(0,2).map(p=>p.points.map(v=>v[0]))).toEqual([[8,8,8,8],[20,20,20,20]]);
    if(ceVehicleGroup){
      expect(document.placements).toMatchObject([
        {tagClass:'vehi',name:'Driver',vehicleSpawnFlags:0xf07},
        {tagClass:'vehi',name:'Reserve',vehicleSpawnFlags:0xe0e},
      ]);
    }else expect(document.placements).toMatchObject([{tagClass:'vehi',tagPath:'vehicles/warthog/mp_warthog'}]);
  }else{
    const ramp=document.geometry.find(row=>row.id==='ramp');
    expect(ramp.dimensions).toEqual([4,6,2]);
    expect(document.spawns).toHaveLength(32);
  }
  const plan=JSON.parse(await fs.readFile(files.scenarioPlanPath,'utf8'));
  expect(plan).toEqual(files.commands);
  expect(plan.some(command=>command.phase==='structure')).toBe(true);
  const manifest=JSON.parse(await fs.readFile(path.join(files.directory,'source-export.json'),'utf8'));
  expect(manifest.jmsSha256).toBe(jms);
  expect(manifest.sourceSha256).toBe(files.sourceSha256);
  return {jms,source:files.sourceSha256,plan:await hash(files.scenarioPlanPath),
    document:await hash(files.documentPath),fingerprint:job.projectFingerprint,commands:plan.length};
}

// The authored slope grows from 3 x 6 to 4 x 6. Test the native surface,
// independent of compiler triangle order, splits or winding.
function rampFootprint(mesh){
  let area=0;
  for(let i=0;i<mesh.indices.length;i+=3){
    const vertices=[0,1,2].map(j=>{
      const at=mesh.indices[i+j]*3;
      return mesh.positions.slice(at,at+3);
    });
    if(!vertices.every(([x,y,z])=>Math.abs(x)<=2.005&&y>=-1.005&&y<=5.005&&Math.abs(z-0.02-(y+1)/3)<.005))continue;
    const [[x,y],[u,v],[p,q]]=vertices;
    area+=Math.abs((u-x)*(q-y)-(v-y)*(p-x))/2;
  }
  expect(Math.abs(area-24)).toBeLessThan(.05);
  return area;
}

// Compare the saved dimensions to the actual collision polygons. Native
// triangulation may split a face or fan across concave step sides.
async function checkArenaBrushes(inspection,job,brushes) {
  const document=JSON.parse(await fs.readFile(job.sources.documentPath,'utf8'));
  const {indices,positions}=inspection.mesh;
  const triangles=[];
  for(let i=0;i<indices.length;i+=3)triangles.push([0,1,2].map(j=>{
    const at=indices[i+j]*3;
    return positions.slice(at,at+3);
  }));
  const report={};
  for(const brush of brushes){
    const {id,kind,position,dimensions}=brush;
    const saved=document.geometry.find(row=>row.id===id);
    expect(saved).toMatchObject({kind,rotation:[0,0,0]});
    for(const axis of [0,1,2]){
      expect(saved.position[axis]).toBeCloseTo(position[axis],4);
      expect(saved.dimensions[axis]).toBeCloseTo(dimensions[axis],4);
    }
    const material=document.materials.find(row=>row.id===saved.materialId);
    expect(material?.shaderPath).toBeTruthy();
    const shader=material.shaderPath.toLowerCase().replaceAll('\\','/');
    const tag=inspection.tags.find(t=>t.class==='senv'&&t.path.replaceAll('\\','/').toLowerCase()===shader);
    expect(tag,shader).toBeTruthy();
    const ranges=inspection.renderMesh?.materialRanges.filter(r=>r.shaderTagId===tag.id&&r.indexCount>0);
    expect(ranges?.length,shader+' must supply actual BSP faces').toBeGreaterThan(0);
    const min=position.map((v,i)=>v-dimensions[i]/2),max=position.map((v,i)=>v+dimensions[i]/2);
    const faces={};
    const measure=(name,axis,constant,expected,within=()=>true)=>{
      const u=(axis+1)%3,v=(axis+2)%3;
      let area=0;
      for(const tri of triangles){
        if(!tri.every(p=>p.every((coord,i)=>coord>=min[i]-.004&&coord<=max[i]+.004)
          &&Math.abs(p[axis]-(typeof constant==='number'?constant:constant(p)))<.004&&within(p)))continue;
        const [a,b,c]=tri;
        area+=((b[u]-a[u])*(c[v]-a[v])-(b[v]-a[v])*(c[u]-a[u]))/2;
      }
      expect(Math.abs(Math.abs(area)-expected),kind+' '+name+' projected area '+area+' expected '+expected)
        .toBeLessThan(Math.max(.004,expected*.001));
      faces[name]=Number(Math.abs(area).toFixed(4));
    };
    const [w,d,h]=dimensions;
    measure('bottom',2,min[2],w*d);
    measure('back',1,max[1],w*h);
    if(kind==='stairs'){
      expect(saved.steps).toBe(4);
      for(let k=0;k<saved.steps;k++){
        const y=min[1]+k*d/saved.steps,z=min[2]+k*h/saved.steps;
        measure('tread'+k,2,z+h/saved.steps,w*d/saved.steps,p=>p[1]>=y-.004&&p[1]<=y+d/saved.steps+.004);
        measure('riser'+k,1,y,w*h/saved.steps,p=>p[2]>=z-.004&&p[2]<=z+h/saved.steps+.004);
      }
    }else if(kind==='ramp'){
      measure('slope',2,p=>min[2]+(p[1]-min[1])*h/d,w*d);
    }else{
      measure('top',2,max[2],w*d);
      measure('front',1,min[1],w*h);
    }
    const side=kind==='ramp'?d*h/2:kind==='stairs'?d*h*(saved.steps+1)/(2*saved.steps):d*h;
    measure('left',0,min[0],side);
    measure('right',0,max[0],side);
    report[kind]={dimensions,position,shader,faces};
  }
  expect(Object.keys(report).sort()).toEqual(['floor','platform','ramp','room','stairs','wall']);
  return report;
}

function weaponFields(weapon){
  expect(weapon).toBeTruthy();
  return {readyTime:weapon.fields.find(f=>f.key==='ready-time').value,autoaimRange:weapon.fields.find(f=>f.key==='autoaim-range').value};
}

function pickupState(project,donorSha,revision){
  const settings={respawnSeconds:revision?70:45,levitate:revision,pickupModes:[revision?'slayer':'allGames']};
  expect(project.nativeAssetImports).toHaveLength(1);
  const [binding]=project.nativeAssetImports;
  expect(binding).toMatchObject({tagClass:'weap',sourceSha256:donorSha});
  expect(binding.tagPath.replaceAll('\\','/')).toMatch(/^weapons\/shotgun\/shotgun$/i);
  expect(binding.fileCount).toBeGreaterThan(1);
  const placed=project.scene.filter(o=>o.sourceModel?.projectId===binding.sourceProjectId&&o.sourceModel?.tagId===binding.tagId);
  expect(placed).toHaveLength(1);
  expect(placed[0].sourceModel).toMatchObject({sourceSha256:donorSha,pickup:settings});
  return {objectId:placed[0].id,nativePath:binding.nativePath.replaceAll('\\','/').toLowerCase(),files:binding.fileCount,
    receipt:binding.receiptSha256,position:placed[0].position,settings};
}

async function observeImportedPickup(main,bar,status,session,state){
  let item;
  await expect.poll(async()=>{
    const view=await status();
    if(view?.phase!=='running'||view.id!==session.id)throw Error(view?.error||view?.detail||'Pickup session closed');
    item=view.pickupTypes?.find(row=>row.nativePath===state.nativePath);
    return item?.firstTick??-1;
  },{timeout:25000,intervals:[500,1000]}).toBeGreaterThanOrEqual(0);
  await expect(bar.getByText(/1\s*\/\s*1.*(?:pickup|item)|(?:pickup|item).*1\s*\/\s*1/i).first()).toBeVisible({timeout:10000});
  return {...state,firstTick:item.firstTick};
}

async function revisePickup(main,bar,projectId,first,proof,status,read,hash,donorSha){
  const {reviseImportedPickup}=await import('../tests/ui/helpers/importedPickup.ts');
  await reviseImportedPickup(main);
  const state=pickupState((await read()).project,donorSha,true);
  const {firstTick,...initial}=proof.pickup;
  expect(state).toEqual({...initial,settings:state.settings}); // same donor and position
  const {second}=await playCeRevision(main,bar,projectId,first,proof,status,hash);
  proof.revision.pickup=await observeImportedPickup(main,bar,status,second,state);
  return second;
}

async function checkSavedPlacements(read,expected) {
  const {project}=await read();
  for(const {id,position,rotation} of expected){
    const row=project.scene.find(object=>object.id===id);
    expect(row.position.map(Math.fround),id).toEqual(position.map(Math.fround));
    expect(row.rotation.map(Math.fround),id).toEqual(rotation.map(Math.fround));
  }
}

async function checkVehicleRules(main,bar,session,build,expected,status){
  const {verifyCompiledVehicleModes}=await import('../tests/ui/helpers/cePlacements.ts');
  const compiled=await verifyCompiledVehicleModes(build.output,expected);
  let observed;
  await expect.poll(async()=>{
    const view=await status();
    if(view?.phase!=='running'||view.id!==session.id||view.gameSha256!==build.sha256)
      throw Error(view?.error||'Vehicle check no longer matches this playtest.');
    observed=view.vehicleTypes?.find(row=>row.nativePath===compiled.nativePath);
    return observed?.count??-1;
  },{timeout:25000,intervals:[500,1000]}).toBeGreaterThanOrEqual(0);
  expect(observed.firstTick).toBeGreaterThan(0);
  const report=bar.locator('.forge-combat-report').filter({hasText:'Vehicles ·'});
  const summary=report.locator('summary');
  await expect(summary).toContainText('Vehicles · '+observed.count,{timeout:10000});
  if(await report.getAttribute('open')===null)await summary.click();
  await expect(report.getByTitle(compiled.nativePath,{exact:true})).toContainText(observed.count+' at ');
  await summary.click();
  return {compiled,observed};
}

// Reuse the first compiled arena for the kit-free edit. Compare the same
// placement against its already measured live roster, without another rebuild.
async function verifyCopiedVehicle(main,id,build,first,baseline,runtimeSha,status,hash){
  const {editVehicleModes}=await import('../tests/ui/helpers/cePlacements.ts');
  const opened=await invoke(main,'open_project',{id});
  expect(opened.inspection.sha256).toBe(build.sha256);
  expect(opened.project.activeBuildTarget??null).toBeNull();
  await main.reload();
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="'+id+'"]').click();
  const rule=await editVehicleModes(main,opened,false,first.id);
  const {editMapPickup,verifyCopiedPickup}=await import('../tests/ui/helpers/cePlacements.ts');
  const pickup=await editMapPickup(main,opened);
  expect(rule.originalMask).toBe(first.mask);
  expect(rule.nativePath).toBe(first.nativePath);
  const saved=await invoke(main,'open_project',{id});
  expect(saved.project.tagEdits).toContainEqual({tagId:rule.tagId,fieldKey:rule.fieldKey,value:rule.mask});
  expect(saved.project.tagEdits).toContainEqual({tagId:rule.tagId,fieldKey:'pickup-'+pickup.index+'-seconds',value:pickup.after});
  const bar=main.locator('.viewport-toolbar:visible');
  await bar.getByRole('checkbox',{name:'Check spawns',exact:true}).check({timeout:15000});
  try{
    await bar.getByRole('button',{name:'Play',exact:true}).click();
    let session;
    await expect.poll(async()=>{
      const alert=bar.locator('.forge-play-status[role="alert"]');
      if(await alert.count())throw Error(await alert.innerText());
      const current=await status();
      if(current?.projectId!==id)return false;
      if(current.phase==='failed')throw Error(current.error||current.detail);
      if(current.phase!=='running'||!current.gameSha256)return false;
      session=current;
      return true;
    },{timeout:120000,intervals:[750,1200]}).toBe(true);
    expect(session.engineSha256['engine/forerunner.exe']).toBe(runtimeSha);
    const copy=(await invoke(main,'project_build_history',{id})).builds.find(row=>row.id===session.gameBuildId);
    expect(copy).toMatchObject({status:'validated',target:'ce-direct',sha256:session.gameSha256});
    expect(await hash(copy.output)).toBe(copy.sha256);
    expect(copy.sha256).not.toBe(build.sha256);
    const result=await checkVehicleRules(main,bar,session,copy,rule,status);
    await expect.poll(async()=>{
      const current=await status();
      return current?.id===session.id&&current.gameSha256===copy.sha256
        ? current.pickupRules?.find(row=>row.index===pickup.index) : undefined;
    },{timeout:15000}).toMatchObject({seconds:pickup.after,confirmed:true});
    await expect(bar.locator('.forge-combat-report summary').filter({hasText:'Pickup settings'}))
      .toContainText('1/1 matched');
    expect(result.observed.count-baseline.observed.count).toBe((rule.mask&1)-(first.mask&1));
    expect(await hash(build.output)).toBe(build.sha256);
    await bar.getByRole('button',{name:'Stop playtest',exact:true}).click();
    await expect.poll(status,{timeout:20000}).toMatchObject({id:session.id,phase:'stopped',processId:null});
    return {...result,sha256:copy.sha256,source:build.sha256,pickup:await verifyCopiedPickup(copy.output,pickup)};
  }finally{
    const current=await status();
    if(current?.projectId===id&&!['stopped','failed'].includes(current.phase))
      await invoke(main,'runtime_rebuild_stop',{sessionId:current.id});
  }
}

async function checkNativeStart(session,actual,originals,status){
  const edited=actual.filter(row=>row.id.startsWith('spawn-'));
  const initial=originals.filter(row=>row.kind==='Player spawn');
  expect(edited.length).toBe(initial.length);
  const sample=/network test: tick ([1-9]\d*) player 0: \((-?\d+\.\d+) (-?\d+\.\d+) (-?\d+\.\d+)\) h(\d+\.\d+)\//;
  let match;
  await expect.poll(async()=>{
    const view=await status();
    expect(view).toMatchObject({id:session.id,phase:'running',gameSha256:session.gameSha256});
    match=[session.consoleTail,view.consoleTail].flatMap(log=>(log??'').split(/\r?\n/))
      .map(line=>line.match(sample)).find(found=>found&&Number(found[5])>0);
    return !!match;
  },{timeout:15000,intervals:[500,1000]}).toBe(true);
  const [tick,x,y,z,health]=match.slice(1).map(Number);
  const xy=row=>Math.hypot(row.position[0]-x,row.position[1]-y);
  const nearest=edited.reduce((a,b)=>xy(a)<xy(b)?a:b);
  const spawn={tick,position:[x,y,z],health,nearest:nearest.id,edited:nearest.position,xyError:xy(nearest),
    originalDistance:Math.min(...initial.map(xy))};
  console.log('Live player position',JSON.stringify(spawn));
  // Use XY since the player settles vertically. This proves location, not a row ID.
  expect(spawn.xyError).toBeLessThan(0.02);
  expect(spawn.originalDistance).toBeGreaterThan(0.1);
  return {count:actual.length,spawn,objects:actual.filter(row=>!row.id.startsWith('spawn-'))};
}

// One thin custom pad spans all 72 random starts in Blood Gulch. Only the pad
// changes elevation on the second build. A hovering spawn or the stock floor
// must not pass as a player standing on authored scenery.
async function observedPadHeight(status,build,expected,originals,compiled){
  const reference=ceSurface && process.env.SPARK_LIFECYCLE_CE_SURFACE_VIEW==='1'
    ? (await import('../tests/ui/helpers/ceScenery.ts')).padReference(originals) : null;
  const previous=new Map(originals.filter(o=>o.kind==='Player spawn').map(o=>[o.id,o.position]));
  const starts=compiled.objects.filter(o=>o.kind==='Player spawn');
  expect(starts).toHaveLength(72);
  expect(previous.size).toBe(starts.length);
  for(const {id,position:[x,y,z]} of starts){
    const original=previous.get(id);
    const target=reference?.position??original;
    expect(Math.hypot(x-target[0],y-target[1])).toBeLessThan(0.0001);
    expect(z-original[2]).toBeCloseTo(6,3);
    expect(z).toBeGreaterThan(expected.position[2]+0.8);
    expect(Math.abs(x-expected.position[0])).toBeLessThan(24*expected.scale[0]-0.5);
    expect(Math.abs(y-expected.position[1])).toBeLessThan(29*expected.scale[1]-0.5);
  }
  const seen=new Map();
  await expect.poll(async()=>{
    const game=await status();
    if(game?.phase!=='running'||game.gameSha256!==build.sha256)throw Error(game?.error||'Pad test lost the running map.');
    // Never combine guest ticks with the host when checking a start position.
    const host=game.consoleTail.split('\n--- Private second player ---\n',1)[0];
    for(const match of host.matchAll(/network test: tick (\d+) player 0: \((-?\d+\.\d+) (-?\d+\.\d+) (-?\d+\.\d+)\) h(\d+\.\d+)\//g)){
      const [tick,x,y,z,health]=match.slice(1).map(Number);
      if(tick>=90)seen.set(tick,{tick,x,y,z,health});
    }
    return seen.size>1 && Math.max(...seen.keys())-Math.min(...seen.keys())>=30;
  },{timeout:30000,intervals:[500,800]}).toBe(true);
  const samples=[...seen.values()].sort((a,b)=>a.tick-b.tick);
  const first=samples[0],second=samples.at(-1);
  console.log('Forerunner standing samples',JSON.stringify({first,second,top:expected.position[2]}));
  const start=starts.find(o=>Math.hypot(first.x-o.position[0],first.y-o.position[1])<0.025);
  expect(start).toBeTruthy();
  for(const sample of [first,second]){
    expect(sample.health).toBeGreaterThan(0);
    expect(Math.hypot(sample.x-start.position[0],sample.y-start.position[1])).toBeLessThan(0.025);
    expect(Math.abs(sample.z-expected.position[2])).toBeLessThan(0.025);
  }
  expect(second.tick-first.tick).toBeGreaterThanOrEqual(30);
  expect(Math.abs(second.z-first.z)).toBeLessThan(0.005);
  return {start:start.id,spawn:start.position,first,second};
}

// The server alone cannot demonstrate guest contact. Require the local
// player on each trace standing still on this build's raised platform.
async function checkPairedPad(status,session,build,top){
  const rows=[new Map(),new Map()];
  await expect.poll(async()=>{
    const view=await status();
    expect(view).toMatchObject({id:session.id,phase:'running',localPair:true,
      gameBuildId:build.id,gameSha256:build.sha256,gameTypeSha256:session.gameTypeSha256});
    const traces=view.consoleTail.split('\n--- Private second player ---\n');
    expect(traces).toHaveLength(2);
    for(const [i,trace] of traces.entries()){
      for(const line of trace.split(/\r?\n/)){
        const tick=Number(line.match(/network test: tick (\d+) /)?.[1]);
        const local=line.match(/\| local ([01]) camera/)?.[1];
        if(!local||!(tick>=90)||!line.includes('| playing to 50 |')||
            !line.includes(' player 0: (')||!line.includes(' player 1: ('))continue;
        const hit=line.split(' player '+local+': ')[1]?.match(/^\((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\//);
        if(!hit)continue;
        const [x,y,z,health]=hit.slice(1).map(Number);
        if(Math.abs(z-top)<.025&&health>0&&Math.abs(x-66)<47.5&&Math.abs(y+120)<57.5)
          rows[i].set(tick,{tick,local,x,y,z,health});
      }
    }
    // Forerunner logs at the first tick crossing each native second.
    return rows.every(r=>r.size>=2&&Math.max(...r.keys())-Math.min(...r.keys())>=30);
  },{timeout:30000,intervals:[400,750]}).toBe(true);
  const readings=rows.map((ticks,i)=>{
    const data=[...ticks.values()].sort((a,b)=>a.tick-b.tick);
    const first=data[0],last=data.at(-1);
    expect(last.tick-first.tick).toBeGreaterThanOrEqual(30);
    expect(last.local).toBe(first.local);
    expect(Math.hypot(first.x-last.x,first.y-last.y,first.z-last.z)).toBeLessThan(.025);
    return {role:i?'guest':'host',first,last};
  });
  expect(readings[0].first.local).not.toBe(readings[1].first.local);
  console.log('Both clients standing on compiled OBJ',build.sha256,JSON.stringify(readings));
  return readings;
}

async function playCeRevision(main,bar,projectId,first,proof,status,hash){
  const again=bar.getByRole('button',{name:'Play changes',exact:true});
  await expect(again).toBeEnabled({timeout:15000});
  expect(await status()).toMatchObject({id:first.id,phase:'running'});
  const observe=observedPair();
  await again.click();
  let second;
  await expect.poll(async()=>{
    const error=bar.locator('.forge-play-status[role="alert"]');
    if(await error.count())throw Error('Play changes blocked: '+await error.innerText());
    const view=await status();
    if(view?.phase==='failed'||view?.error)throw Error(view.error||view.detail);
    if(!view||view.id===first.id)return false;
    const consoleTail=ceReduced?observe(view):view.consoleTail;
    if(view.phase!=='running')return false;
    second={...view,consoleTail};
    return true;
  },{timeout:180000,intervals:[1000,1600]}).toBe(true);
  expect(second).toMatchObject({projectId,localMatch:true,localPair:ceReduced,gameSha256:second.compiledSha256,
    gameBuildId:second.compiledBuildId,engineSha256:first.engineSha256});
  expect(second.processId).toBeGreaterThan(0);
  expect(second.gameBuildId).not.toBe(first.gameBuildId);
  expect(second.sourceFingerprint).not.toBe(first.sourceFingerprint);
  expect(second.gameSha256).not.toBe(first.gameSha256);
  const build=(await invoke(main,'project_build_history',{id:projectId})).builds.find(b=>b.id===second.gameBuildId);
  expect(build).toMatchObject({status:'validated',target:'gbx-custom',sha256:second.gameSha256});
  expect(await hash(build.output)).toBe(second.gameSha256);
  proof.revision={sessionId:second.id,cache:build.sha256,gameSha256:second.gameSha256,buildId:build.id};
  if(ceReduced){
    expect(second.guestProcessId).toBeGreaterThan(0);
    expect(second.guestProcessId).not.toBe(second.processId);
    expect(second.gameTypeSha256).toBe(first.gameTypeSha256);
    proof.revision.peers=await checkPairedPad(status,second,build,5);
  }
  return {second,build};
}

function hasSeatReceipts(log){
  const peers=log.split('\n--- Private second player ---\n');
  if(peers.length!==2)return false;
  for(const [index,text] of peers.entries()){
    if(text.includes('network test: enemy vehicle entry at tick 30: '))continue;
    const later=[...text.matchAll(/network test: tick (\d+) /g)].some(m=>Number(m[1])>30);
    if(later)throw Error((index?'Guest':'Host')+' advanced past tick 30 without reporting enemy vehicle entry. Rule execution unverified.');
    return false;
  }
  return true;
}

async function revisePair(main,bar,projectId,first,proof,status,read,hash){
  await chooseTool(main,'Creator Studio');
  await main.getByRole('tab',{name:'Halo server',exact:true}).click();
  const entry=main.locator('.creator-studio:visible .gs-multiplayer-workbench details.gs-gametype')
    .filter({has:main.locator('summary strong').filter({hasText:/^Private50$/})});
  await expect(entry).toHaveCount(1);
  if(!(await entry.evaluate(e=>e.open)))await entry.locator(':scope > summary').click();
  const score=entry.getByRole('spinbutton',{name:'Score goal',exact:true});
  const group=entry.locator('.gs-match-options');
  if(!(await group.evaluate(el=>el.open)))await group.locator(':scope > summary').click();
  const seats=entry.getByRole('combobox',{name:'Enemy vehicle entry',exact:true});
  await expect(seats).toHaveValue('true');
  await seats.selectOption('false');
  await expect(score).toHaveValue('50');
  await score.fill('60');
  await score.press('Enter');
  await main.keyboard.press('Control+s');
  await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible({timeout:30000});
  const {forerunnerGameType}=await import('../src/multiplayerSetup.ts');
  const {server}=(await read()).project.studio;
  const updated=server.gameTypes.find(game=>game.id===proof.gameTypeId);
  expect(updated?.scoreLimit).toBe(60);
  expect(updated.matchOptions['vehicles.enemy_vehicle_entry']).toBe(false);
  const parsed=forerunnerGameType(updated,server.runtime);
  if('error' in parsed)throw Error(parsed.error);
  const gameTypeSha256=crypto.createHash('sha256').update(parsed.text).digest('hex');
  expect(gameTypeSha256).not.toBe(first.gameTypeSha256);
  await chooseTool(main,'Level editor');
  const again=bar.getByRole('button',{name:'Play changes',exact:true});
  await expect(again).toBeEnabled({timeout:15000});
  await expect(bar.getByRole('checkbox',{name:'Two players on this PC',exact:true})).toBeChecked();
  expect(await status()).toMatchObject({id:first.id,phase:'running',gameTypeSha256:first.gameTypeSha256});
  await again.click();
  let second;
  const observe=observedPair();
  await expect.poll(async()=>{
    const error=bar.locator('.forge-play-status[role="alert"]');
    if(await error.count())throw Error('Play changes blocked: '+await error.innerText());
    const view=await status();
    if(view?.phase==='failed'||view?.error)throw Error(view.error||view.detail);
    if(!view||view.id===first.id)return false;
    const consoleTail=observe(view);
    if(view.phase!=='running'||!hasSeatReceipts(consoleTail))return false;
    second={...view,consoleTail};
    return true;
  },{timeout:180000,intervals:[1000,1600]}).toBe(true);
  expect(second).toMatchObject({projectId,localPair:true,gameTypeId:first.gameTypeId,gameTypeSha256,
    gameSha256:second.compiledSha256,gameBuildId:second.compiledBuildId});
  expect(second.gameBuildId).not.toBe(first.gameBuildId);
  // The rule file is independent of all compiled CE map inputs.
  expect(second.sourceFingerprint).toBe(first.sourceFingerprint);
  expect(second.engineSha256).toEqual(first.engineSha256);
  expect(second.processId).toBeGreaterThan(0);
  expect(second.guestProcessId).toBeGreaterThan(0);
  const trace=second.consoleTail.split('\n--- Private second player ---\n');
  expect(trace).toHaveLength(2);
  expect(trace[0]).toContain('loaded gs_private50.toml as Private50 (engine 3, score 60)');
  for(const text of trace)expect(text).toContain('| playing to 60 |');
  const build=(await invoke(main,'project_build_history',{id:projectId})).builds.find(b=>b.id===second.gameBuildId);
  expect(build).toMatchObject({status:'validated',target:'gbx-custom',sha256:second.gameSha256});
  expect(await hash(build.output)).toBe(second.gameSha256);
  proof.revision={id:second.id,gameTypeSha256,cache:build.sha256,buildId:build.id,score:60,
    peers:await checkPlayedLoadouts(main,projectId,build,second.consoleTail,60)};
  console.log('Revised both players',JSON.stringify(proof.revision));
  return second;
}

async function verifyCreatorMatch(build,exported){
  const pair=JSON.parse(await fs.readFile(exported.modeMetadata,'utf8'));
  expect(pair).toMatchObject({cacheSha256:build.sha256,mode:'multiplayer',cacheVersion:13,scenarioType:1});
  const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const evidence={cache:build.sha256,mode:await digest(exported.modeMetadata),zip:await digest(exported.shareZip)};
  const base=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER),dir=await finishStorage.createScratch('creator-game');
  const leaf=path.basename(exported.output),name=path.basename(leaf,'.map');
  expect(leaf).toBe(pair.fileName);
  for(const folder of ['maps','mcc_maps','logs','saves'])await fs.mkdir(path.join(dir,folder));
  for(const file of ['maps/ui.map','forerunner.exe','openxr_loader.dll','SDL3.dll'])await fs.copyFile(path.join(base,file),path.join(dir,file));
  for(const file of [exported.output,exported.modeMetadata])await fs.copyFile(file,path.join(dir,'mcc_maps',path.basename(file)));
  const exe=path.join(dir,'forerunner.exe'),staged=path.join('mcc_maps',leaf);
  expect(await digest(path.join(dir,staged))).toBe(build.sha256);
  evidence.runtime=await digest(exe);
  const selector='mcc_maps\\'+name,shots=path.join(dir,'logs');
  const conquest=process.env.SPARK_LIFECYCLE_CONQUEST==='1';
  if(conquest){
    console.log('Packaged Conquest requirements',pair.requiredNativeFeatures);
    if(process.env.SPARK_LIFECYCLE_REWARD==='1')expect(pair.requiredNativeFeatures).toContain('mode.conquest_awards.v1');
    expect(pair.requiredNativeFeatures).toEqual(expect.arrayContaining(['mode.conquest_outputs.v1','mode.conquest_locks.v1']));
  }
  const env=privateCaptureEnv(dir,'d3d11',selector+(conquest?':team_king':':slayer'),'creator.obj',shots,true);
  const opts={cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:16000000};
  const validation=JSON.parse((await runOwned(exe,['--spark-check-map',staged],opts)).stdout);
  expect(validation).toMatchObject({mode:'multiplayer',cacheVersion:13,scenarioType:1});
  evidence.validated=true;
  const simulationOnly=process.env.SPARK_LIFECYCLE_SIMULATION_ONLY==='1';
  if(simulationOnly){
    if(!conquest||process.env.SPARK_LIFECYCLE_KING_PAIR!=='1')throw Error('Simulation check requires two Conquest peers');
    evidence.rendered=false;
  }else if(finishStorage.beginRendering)await finishStorage.beginRendering('capture');
  else {
    // The source-only parent owns the monitored editor lease. Recheck
    // incremental free memory with the editor still open before launch.
    const sample=await windowsResources([dir],finishStorage.commandGuard);
    intensivePressure(sample,true,0,true,capturePlan(sample.vram).planned);
  }
  if(conquest&&process.env.SPARK_LIFECYCLE_KING_PAIR==='1'){
    const sample=await windowsResources([dir],finishStorage.commandGuard);
    intensivePressure(sample,true,0,!simulationOnly,simulationOnly?0:2*capturePlan(sample.vram).planned);
    const guest=await finishStorage.createScratch('king-guest');
    for(const folder of ['maps','mcc_maps','logs','saves'])await fs.mkdir(path.join(guest,folder));
    for(const file of ['maps/ui.map','forerunner.exe','openxr_loader.dll','SDL3.dll',staged,path.join('mcc_maps',path.basename(exported.modeMetadata))]){
      await fs.copyFile(path.join(dir,file),path.join(guest,file));
      expect(await digest(path.join(guest,file))).toBe(await digest(path.join(dir,file)));
    }
    const scoreCheck=process.env.SPARK_LIFECYCLE_SCORE_CHECK==='1';
    const litPickup=process.env.SPARK_LIFECYCLE_LIT_PICKUP==='1';
    const compactMatch=process.env.SPARK_LIFECYCLE_CONNECTED_MATCH==='1';
    if(litPickup){
      const soloShots=path.join(dir,'logs','slayer');
      await fs.mkdir(soloShots);
      const solo=privateCaptureEnv(dir,'d3d11',selector+':slayer','slayer.obj',soloShots,true);
      Object.assign(solo,{HALO_NETWORK_TEST_ITEMS:'1',HALO_TEST_INPUT:'look:7',HALO_EXIT_AFTER:'16',HALO_MAX_FPS:'15',HALO_SCREENSHOT_EVERY:'90'});
      const check=await runOwned(exe,[],{...opts,env:solo});
      const log=(check.stdout+check.stderr).replaceAll('\\','/');
      expect(log).toContain('network test: game 1, slayer');
      expect(log).toContain('renderer=bgfx-d3d11');
      for(const gun of ['shotgun','flamethrower']){
        const samples=log.split(/\r?\n/).filter(l=>l.includes('network test: item ')&&l.endsWith(' weapons/'+gun+'/'+gun));
        console.log('Slayer item',gun,samples.length,samples[0]);
        expect(samples.length).toBeGreaterThan(2);
      }
    }
    const peers=[dir,guest],addresses=['127.0.0.231','127.0.0.232'];
    const runs=await Promise.allSettled(peers.map(async(folder,i)=>{
      const environment=privateCaptureEnv(folder,'d3d11',selector,'creator.obj',path.join(folder,'logs'),true);
      // Keep simulation speed unchanged. Observe several ticket drains after the unlock.
      if(litPickup)environment.HALO_NETWORK_TEST_ITEMS='1';
      if(simulationOnly)Object.assign(environment,{HALO_NULL_RENDERER:'1',HALO_SCREENSHOT_EVERY:'0'});
      else if(compactMatch)Object.assign(environment,{HALO_MAX_FPS:'15',HALO_SCREENSHOT_EVERY:'90'});
      Object.assign(environment,{HALO_NET_ADDRESS:addresses[i],HALO_NET_BROADCAST:addresses[1-i],
        HALO_NET_MAP_SHARE:'false',HALO_NET_MAP_SEED:'false',HALO_NET_MAP_DOWNLOAD:'false',HALO_NET_JOIN_FROM_CLIPBOARD:'false',
        HALO_NETWORK_TEST:i?'join':'host:'+selector+':team_king',HALO_NETWORK_TEST_START:'9',
        HALO_TEST_INPUT:scoreCheck?'look:7':i?'bot:19':'bot:7',HALO_EXIT_AFTER:litPickup?'39':'34'});
      const result=await runOwned(path.join(folder,'forerunner.exe'),[],{...opts,cwd:folder,env:environment,timeout:60000});
      const trace=result.stdout+result.stderr;
      const ticks=trace.split('\n').filter(line=>line.includes('network test: tick ')&&line.includes('player 0: (')&&line.includes('player 1: ('));
      console.log('Team King peer',i,ticks.length,ticks.at(-1),trace.split('\n').filter(l=>/team_king|failed to|error:|conquest|mcc: loaded|joining/i.test(l)).slice(-8));
      return {trace,ticks};
    }));
    evidence.peers=[];
    for(const [i,result] of runs.entries()){
      if(result.status==='rejected')throw result.reason;
      const {trace,ticks}=result.value;
      if(!simulationOnly)expect(trace).toContain('renderer=bgfx-d3d11');
      expect(trace).toContain('mcc: loaded '+selector+' (');
      expect(ticks.length).toBeGreaterThanOrEqual(5);
      // Player slots follow join order. The host can be player 1.
      const local=Number(ticks.at(-1).match(/\| local ([01]) camera/)?.[1]);
      expect([0,1]).toContain(local);
      expect(ticks.filter(line=>line.includes('local '+local+' camera')).length).toBeGreaterThanOrEqual(5);
      if(!scoreCheck)for(const player of [0,1])expect(new Set(ticks.map(line=>line.split('player '+player+': (')[1].split(')')[0])).size).toBeGreaterThan(1);
      let frameHash=null;
      if(!simulationOnly){
        const frame=path.join(peers[i],'logs',compactMatch?'frame00360.bmp':'frame00720.bmp');
        const pixels=await fs.readFile(frame);
        expect(pixels.toString('ascii',0,2)).toBe('BM');
        expect(new Set(pixels.subarray(pixels.readUInt32LE(10))).size).toBeGreaterThan(40);
        frameHash=await digest(frame);
      }
      // Older peers only report individual time on hill. Keep native team
      // telemetry separate so movement cannot be counted as a ticket award.
      if(litPickup){
        const items=trace.replaceAll('\\','/').split(/\r?\n/).filter(l=>l.includes('network test: item ')&&l.endsWith(' weapons/shotgun/shotgun'));
        const excluded=trace.split(/\r?\n/).find(l=>l.includes('network test: spawn 1 '));
        if(!i)expect(excluded).toMatch(/network test: spawn 1 \S+ 2,0,0,0 30 /);
        expect(trace.replaceAll('\\','/').split(/\r?\n/).filter(l=>l.includes('network test: item ')&&l.endsWith(' weapons/flamethrower/flamethrower'))).toEqual([]);
        const spawn=trace.split(/\r?\n/).find(l=>l.includes('network test: spawn 0 '));
        console.log('Pickup',i,spawn,items.length,items[0],items.at(-1));
        if(!i)expect(spawn).toMatch(/network test: spawn 0 \S+ 2,4,0,0 17 /);
        expect(items.filter(l=>/ -1 [01] weapons\/shotgun\/shotgun$/.test(l)).length).toBeGreaterThan(2);
        const scene=await fs.readFile(path.join(peers[i],'creator.obj'),'utf8');
        expect(scene).not.toContain('# missing_lightmap_uv ');
        const pages=[...new Set(Array.from(scene.matchAll(/^# material .*? lightmap ([0-9a-f]{8}) (\d+) /gm),m=>m[1]+'-'+m[2]).filter(key=>!key.startsWith('ffffffff-')))].sort();
        expect(pages.length).toBeGreaterThan(0);
        const lights=[];
        for(const key of pages){
          const bytes=await fs.readFile(path.join(peers[i],'creator.obj-'+key+'.tga'));
          expect(bytes.length).toBe(18+4*bytes.readUInt16LE(12)*bytes.readUInt16LE(14));
          expect(bytes.subarray(18).some((v,k)=>k%4!==3&&v>0)).toBeTruthy();
          lights.push([key,crypto.createHash('sha256').update(bytes).digest('hex')]);
        }
        if(exported.gpuPage){
          const {key,width,height,pixels}=exported.gpuPage;
          expect(pages).toContain(key);
          const tga=await fs.readFile(path.join(peers[i],'creator.obj-'+key+'.tga'));
          expect([tga.readUInt16LE(12),tga.readUInt16LE(14)]).toEqual([width,height]);
          const mismatch=flip=>{
            let errors=0;
            for(let k=0;k<width*height;k++){
              const p=18+4*(flip?(height-1-Math.floor(k/width))*width+k%width:k);
              const rgb=(tga[p]>>3)|((tga[p+1]>>2)<<5)|((tga[p+2]>>3)<<11);
              if(rgb!==pixels.readUInt16LE(k*2))errors++;
            }
            return errors;
          };
          const errors=Math.min(mismatch(false),mismatch(true));
          console.log('MCC peer RGB565',i,key,width*height,errors);
          expect(errors).toBe(0);
        }
        console.log('Peer lightmaps',i,lights);
        if(i)expect(lights).toEqual(evidence.lights);
        else evidence.lights=lights;
      }
      const conquestTrace=trace.split(/\r?\n/).filter(line=>line.includes('network test: conquest tick='));
      evidence.peers.push({role:i?'guest':'host',local,samples:ticks.length,frame:frameHash,conquestTrace});
    }
    evidence.rendered=!simulationOnly;
    expect(evidence.peers.map(p=>p.local).sort()).toEqual([0,1]);
    expect(runs[0].value.trace).toContain('network test: game 1, team_king');
    if(scoreCheck){
      console.log('Stationary capture',JSON.stringify({...evidence,peers:evidence.peers.map(p=>({...p,conquestTrace:p.conquestTrace.slice(-2)}))}));
      const [host,guest]=evidence.peers.map(p=>p.conquestTrace);
      if(process.env.SPARK_LIFECYCLE_COUNTER==='1'){
        const owned=host.find(line=>/hill=0 owner=[01] /.test(line));
        expect(owned,'Neither team took hill 0. Check eligible starts and the hill boundaries.').toBeTruthy();
        const team=Number(owned?.match(/owner=([01]) /)?.[1]);
        expect([0,1]).toContain(team);
        const timed=host.findLast(line=>line.includes('hill=1 ')&&line.includes('locked=0 '));
        const captureSample=Number(owned.match(/tick=(\d+)/)?.[1]);
        const unlock=Number(timed?.match(/unlock_tick=(\d+)/)?.[1]);
        const award=Number(timed?.match(/award_ticks=(-?\d+),(-?\d+)/)?.[1+team]);
        console.log('Counter timing',JSON.stringify({team,captureSample,unlock,award}));
        expect(host.some(line=>line.includes('hill=1 ')&&line.includes('locked=1 '))).toBeTruthy();
        expect(unlock-captureSample).toBeGreaterThanOrEqual(31);
        expect(unlock-captureSample).toBeLessThanOrEqual(64);
        expect(award-unlock).toBeGreaterThanOrEqual(0);
        expect(award-unlock).toBeLessThanOrEqual(3);
        expect(host.at(-1)).toContain(team?'awards=0,1 ':'awards=1,0 ');
        const scores=trace=>trace.filter(line=>line.includes('hill=0 owner='+team+' ')).map(line=>{
          const [,tick,a,b]=line.match(/tick=(\d+).*tickets=(\d+),(\d+)/);
          return {tick:Number(tick),tickets:[Number(a),Number(b)]};
        });
        const server=scores(host),peer=scores(guest);
        const agreed=server.filter(s=>s.tick>award&&s.tickets[team]===100&&s.tickets[1-team]<100&&
          peer.some(p=>Math.abs(p.tick-s.tick)<=2&&p.tickets.join()===s.tickets.join()));
        expect(agreed.length).toBeGreaterThanOrEqual(3);
        if(litPickup){
          const changes=server.filter((s,i)=>i&&s.tickets.join()!==server[i-1].tickets.join());
          const samples=changes.map(s=>({
            tick:s.tick,tickets:s.tickets,
            observed:peer.find(p=>p.tick>=s.tick-2&&p.tickets.join()===s.tickets.join())?.tick
          }));
          console.log('Ticket changes',JSON.stringify(samples));
          expect(samples.length).toBeGreaterThanOrEqual(5);
          for(const sample of samples)expect(sample.observed-sample.tick).toBeLessThanOrEqual(32);
        }
        expect(peer.at(-1).tickets).toEqual(server.at(-1).tickets);
        step('Timed counter unlock and one award to the capturing team with peer ticket agreement',agreed.at(-1));
        return evidence;
      }
      expect(host.some(line=>line.includes('hill=0 owner=1 '))).toBeTruthy();
      expect(host.some(line=>/hill=1 .*locked=0 unlock_tick=\d+/.test(line))).toBeTruthy();
      expect(host.some(line=>line.includes('awards=0,1 '))).toBeTruthy();
      expect(guest.some(line=>line.includes('hill=0 owner=1 '))).toBeTruthy();
      expect(guest.some(line=>/tickets=\d{1,2},100/.test(line))).toBeTruthy();
      const last=trace=>trace.at(-1)?.match(/tickets=(\d+,\d+)/)?.[1];
      expect(last(host)).toMatch(/^\d{1,2},100$/);
      expect(last(guest)).toBe(last(host));
      expect(host.at(-1)).toContain('awards=0,1 ');
      step('Stationary Blue capture unlocked hill 1 and awarded one point with peer ticket change');
      return evidence;
    }
    step(simulationOnly?'Two Team King clients moved on the exported map with rendering disabled':'Private Team King peers rendered the exported pair and moved in the shared match',evidence);
    return evidence;
  }
  const {stdout,stderr}=await runOwned(exe,[],opts),log=stdout+stderr;
  if(conquest){
    console.log('Team King launch',log.split('\n').filter(l=>/conquest|team_king|gs_hill/i.test(l)).slice(-12));
    expect(log).toContain('network test: game 1, team_king');
  }
  evidence.events=log.split('\n').filter(l=>/scene capture|renderer=|failed to load|player.*spawn|game time|network test/i.test(l)).slice(-12).map(l=>l.slice(0,250));
  expect(log).toContain('renderer=bgfx-d3d11');
  expect(log).not.toContain('(incomplete capture)');
  expect(log).toContain('mcc: loaded '+selector+' (');
  expect(log).toContain('scene capture: '+name+' BSP 0,');
  const positions=Array.from(log.matchAll(/network test: tick (\d+) player 0: \(([^)]+)\)/g));
  if(conquest)console.log('King player samples',positions.length,evidence.events.slice(-2));
  expect(new Set(positions.map(m=>m[2])).size).toBeGreaterThan(1);
  evidence.tick=Number(positions.at(-1)[1]);
  evidence.scene=log.split('\n').find(l=>l.includes('scene capture: '+name+' BSP 0,'))?.trim();
  const frame=path.join(shots,'frame00360.bmp');
  const pixels=await fs.readFile(frame);
  expect(pixels.toString('ascii',0,2)).toBe('BM');
  expect(pixels.readUInt32LE(2)).toBe(pixels.length);
  expect(pixels.length).toBe(pixels.readUInt32LE(10)+640*480*4);
  evidence.frame=await digest(frame);
  step('Private creator export and Forerunner local match capture',evidence);
  return evidence;
}
async function close(page,choice){
  if(new URL(page.url()).searchParams.has('director')){
    await page.getByRole('button',{name:'Close Recording Director',exact:true}).click({timeout:5000});
    await expect.poll(()=>page.isClosed()).toBe(true);
    return;
  }
  await page.getByRole('button',{name:'Close window',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Save changes before closing?',exact:true});
  await expect.poll(async()=>page.isClosed()||await review.isVisible().catch(()=>false)).toBe(true);
  if(!page.isClosed()){
    if(choice!=='save')throw Error('Unexpected unsaved changes while closing the native test window');
    await review.getByRole('button',{name:'Save changes',exact:true}).click();
  }
  await expect.poll(()=>page.isClosed()).toBe(true);
}
async function independentNativeWindows(id){
  const original=main,orb=page=>page.getByRole('button',{name:'Toggle workspace navigation',exact:true});
  await original.getByRole('tab',{name:'C59 map A',exact:true}).click();await inspector(original);await expect(x(original)).toHaveValue('1.5');
  const originLabel=await original.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  await invoke(original,'focus_workspace_window',{label:originLabel});await expect.poll(()=>original.evaluate(()=>document.hasFocus())).toBe(true);
  const tab=original.getByRole('tab',{name:'C59 map A',exact:true}),count=pages().length;
  const lift=async()=>{
    const start=await tab.boundingBox(),strip=await original.locator('.map-tabs').boundingBox(),height=await original.evaluate(()=>innerHeight);
    const cx=start.x+start.width/2,endY=Math.min(height-48,Math.max(start.y+130,strip.y+strip.height+96));
    await original.evaluate(()=>{window.__nativeTearEvents=[];window.__nativeTearRecord=event=>{window.__nativeTearEvents.push({x:event.clientX,y:event.clientY,buttons:event.buttons});window.__nativeTearEvents=window.__nativeTearEvents.slice(-12);};window.addEventListener('pointermove',window.__nativeTearRecord);});
    try{await original.mouse.move(cx,start.y+start.height/2);await original.mouse.down();await original.mouse.move(cx,endY,{steps:10});await original.mouse.move(cx+1,endY+1);report.independentWindowDrag={start,strip,endY,events:await original.evaluate(()=>window.__nativeTearEvents)};}
    finally{await original.evaluate(()=>window.removeEventListener('pointermove',window.__nativeTearRecord));}
  };
  const history=await state(original,id);await lift();await expect(original.locator('[data-tab-drag-phase=ready]')).toBeVisible();
  await original.screenshot({path:path.join(root,'tab-lift.png')});await original.keyboard.press('Escape');await original.mouse.up();
  expect(pages().length).toBe(count);expect((await state(original,id)).history.head).toEqual(history.history.head);await expect(tab).toBeVisible();
  let before=new Set(pages());await lift();await original.mouse.up();
  await original.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,clientX:300,clientY:180})));
  let editor=await nextPage(before);await inspector(editor);expect(pages().length).toBe(count+1);await expect(tab).toHaveCount(0);
  expect((await state(editor,id)).writable).toBe(true);expect((await state(original,id)).writable).toBe(false);
  await chooseTool(original,'Map library');before=new Set(pages());const work=await original.getByRole('button',{name:'Open work and workspace windows',exact:true}).boundingBox();
  await original.mouse.move(work.x+work.width/2,work.y+work.height/2);await original.mouse.down();await original.mouse.move(work.x+work.width/2,work.y+130,{steps:10});await original.mouse.up();
  const independent=await nextPage(before);await chooseTool(independent,'Features & workflows');
  for(const page of [original,editor,independent])await expect(orb(page)).toHaveAttribute('aria-expanded','false');
  await orb(original).click();await expect(orb(original)).toHaveAttribute('aria-expanded','true');
  // Force an ordinary shared appearance update too; transient menus must not
  // follow it, while the intentionally shared color must reach every window.
  await chooseTool(editor,'Settings & tools');await editor.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await editor.getByLabel('Monitor eye color',{exact:true}).fill('#f07abb');
  for(const page of [original,editor,independent])await expect.poll(()=>page.locator('html').evaluate(root=>getComputedStyle(root).getPropertyValue('--gs-monitor-eye-color').trim())).toBe('#f07abb');
  await expect(orb(original)).toHaveAttribute('aria-expanded','true');for(const page of [editor,independent])await expect(orb(page)).toHaveAttribute('aria-expanded','false');
  await orb(editor).click();await expect(orb(editor)).toHaveAttribute('aria-expanded','true');await expect(orb(independent)).toHaveAttribute('aria-expanded','false');
  await original.keyboard.press('Escape');await expect(orb(original)).toHaveAttribute('aria-expanded','false');await expect(orb(editor)).toHaveAttribute('aria-expanded','true');
  await editor.keyboard.press('Escape');await orb(independent).click();await expect(orb(original)).toHaveAttribute('aria-expanded','false');await expect(orb(editor)).toHaveAttribute('aria-expanded','false');await independent.keyboard.press('Escape');
  await expect(original.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');await expect(independent.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','features');
  const portrait=original.locator('[data-spark-emblem="app-monitor"]');await expect(portrait).toBeVisible();
  const portraitSource=await portrait.getAttribute('src');await expect(original.locator('.gs-spark-eye')).toBeVisible();
  expect(await portrait.evaluate(image=>image.complete&&image.naturalWidth===256&&image.naturalHeight===256)).toBe(true);
  // The native image is displayed through img-src self; do not weaken the
  // app's connect-src policy or add a rendering context to read it back.
  expect(portraitSource).toContain('/assets/icon-');
  const png=await fs.readFile(path.resolve('src-tauri/icons/icon.png'));
  await fs.writeFile(path.join(root,'monitor-source.png'),png,{flag:'wx'});
  await fs.writeFile(path.join(root,'monitor-source.json'),JSON.stringify({pngSha256:crypto.createHash('sha256').update(png).digest('hex'),capture:'Permanent application portrait served to the native WebView; no 3D header capture or source reads'}),{flag:'wx'});
  await original.screenshot({path:path.join(root,'monitor-pink.png')});
  await editor.getByLabel('Monitor eye color',{exact:true}).fill('#57dfff');
  for(const page of [original,editor,independent])await expect.poll(()=>page.locator('html').evaluate(root=>getComputedStyle(root).getPropertyValue('--gs-monitor-eye-color').trim())).toBe('#57dfff');
  expect(await portrait.getAttribute('src')).toBe(portraitSource);await expect(original.locator('.gs-spark-capture')).toHaveCount(0);
  await orb(original).hover();await original.screenshot({path:path.join(root,'monitor-glow.png')});
  const thirdLabel=await independent.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  await invoke(independent,'plugin:window|minimize',{label:thirdLabel});await expect.poll(()=>invoke(editor,'plugin:window|is_minimized',{label:thirdLabel})).toBe(true);
  await expect(orb(original)).toHaveAttribute('aria-expanded','false');await expect(editor.getByLabel('Monitor eye color',{exact:true})).toBeVisible();
  await invoke(editor,'plugin:window|unminimize',{label:thirdLabel});await invoke(independent,'plugin:window|maximize',{label:thirdLabel});await expect.poll(()=>invoke(independent,'plugin:window|is_maximized',{label:thirdLabel})).toBe(true);
  await invoke(independent,'plugin:window|unmaximize',{label:thirdLabel});
  const inventory=await invoke(original,'workspace_window_inventory'),beforeFailed=await state(editor,id);
  const refused=await invoke(editor,'open_project_window',{id,workspace:'unsupported-route',another:true}).then(()=>'',String);
  expect(refused).not.toBe('');expect((await invoke(original,'workspace_window_inventory')).map(w=>w.label).sort()).toEqual(inventory.map(w=>w.label).sort());
  expect((await state(editor,id)).history.head).toEqual(beforeFailed.history.head);expect((await state(editor,id)).writable).toBe(true);
  await editor.keyboard.press('F1');await expect(editor.getByRole('dialog',{name:'A familiar spark of possibility.',exact:true})).toBeVisible();
  for(const page of [original,independent])await expect(page.getByRole('dialog')).toHaveCount(0);
  await editor.keyboard.press('Escape');await editor.getByRole('button',{name:'Toggle workspace navigation',exact:true}).focus();await editor.keyboard.press('ArrowDown');
  await expect(orb(editor)).toHaveAttribute('aria-expanded','true');await expect(orb(original)).toHaveAttribute('aria-expanded','false');await expect(orb(independent)).toHaveAttribute('aria-expanded','false');
  await editor.keyboard.press('Escape');await expect(orb(editor)).toBeFocused();await editor.keyboard.press('F6');expect(await editor.evaluate(()=>!!document.activeElement?.closest('main.main-content'))).toBe(true);
  expect((await state(editor,id)).history.head).toEqual(beforeFailed.history.head);
  step('Native keyboard Help, workspace-menu arrows and F6 focus stay local without changing the shared source or Undo head',{windows:3,sourceUnchanged:true});
  await chooseTool(editor,'Level editor');await inspector(editor);await setX(editor,1.75);await acknowledged(editor,id,1.75);
  await editor.keyboard.press('Control+z');await expect(x(editor)).toHaveValue('1.5');await editor.keyboard.press('Control+y');await expect(x(editor)).toHaveValue('1.75');await editor.keyboard.press('Control+s');
  await original.locator('.gs-view-menu>summary').click();await original.getByRole('button',{name:'Save workspace windows',exact:true}).click();
  let layout;await expect.poll(async()=>{try{layout=await invoke(original,'read_workspace_layout');return layout.windows.length;}catch{return 0;}}).toBeGreaterThanOrEqual(3);
  expect(layout.windows.filter(w=>w.ownedDocuments?.includes(id))).toHaveLength(1);
  report.windowIndependence={nativeWindows:inventory.map(w=>({label:w.label,workspace:w.workspace,project:w.project,writable:w.writable})),cancelledDrag:true,duplicatePointerUpCreatedOneWindow:true,invalidRouteRefused:refused,singleWriter:true,sharedAppearanceOnly:true,cachedPortraitUnchanged:true,savedLayoutWindows:layout.windows.length};
  step('Three actual native windows keep Monitor menus, navigation and controls independent; eye tint shares appearance without recapturing its portrait; cancelled, duplicate and refused handoffs preserve one writer',report.windowIndependence);
  await close(original,'save');expect(editor.isClosed()).toBe(false);expect(independent.isClosed()).toBe(false);expect((await state(editor,id)).writable).toBe(true);
  await setX(editor,2);await acknowledged(editor,id,2);await editor.keyboard.press('Control+s');await expect.poll(async()=>(await state(editor,id)).history.head.dirty).toBe(false);const saved=await state(editor,id),pid=child.pid;
  for(const page of [...pages()].reverse())if(!page.isClosed())await close(page,'save');
  await waitForQaExit(child);await browser.close();await launchNative();
  await main.locator('.gs-view-menu>summary').click();await main.getByRole('button',{name:'Restore workspace windows',exact:true}).click();
  await expect.poll(()=>pages().length).toBeGreaterThanOrEqual(3);
  await expect.poll(()=>{editor=pages().find(page=>new URL(page.url()).searchParams.get('project')===id);return !!editor;}).toBe(true);await expect(editor.locator('.forge-viewport canvas')).toBeVisible();await inspector(editor);
  await expect(x(editor)).toHaveValue('2');const restored=await state(editor,id);expect(restored.history.head).toEqual(saved.history.head);expect(restored.writable).toBe(true);
  for(const page of pages())await expect(orb(page)).toHaveAttribute('aria-expanded','false');
  const after=await invoke(editor,'workspace_window_inventory');expect(after.filter(w=>w.project===id&&w.writable)).toHaveLength(1);expect(after.some(w=>w.project===null&&w.workspace==='features')).toBe(true);
  await expect.poll(()=>editor.locator('html').evaluate(root=>getComputedStyle(root).getPropertyValue('--gs-monitor-eye-color').trim())).toBe('#57dfff');
  await expect(editor.locator('[data-spark-emblem="app-monitor"]')).toBeVisible();expect(await editor.locator('[data-spark-emblem="app-monitor"]').getAttribute('src')).toBe(portraitSource);
  await expect(editor.locator('.gs-spark-capture')).toHaveCount(0);
  report.windowIndependence.restart={stoppedPid:pid,restartedPid:child.pid,restoredWindows:after.length,historyPreserved:true,sourcePreserved:true,menusClosed:true,eyeTintPreserved:true,cachedPortraitReused:true};
  step('Detached native editor keeps editing after the original closes; normal application restart restores the saved independent layout and exact source/Undo head',report.windowIndependence.restart);
}
// Independent cache-byte comparison: model UV normalization is separate from
// each material's own UV scale. No proprietary content is retained in evidence.
async function nativeVehiclePreview(opened,originalHash){
  const encoded=await fs.readFile(path.resolve(nativeMap));let bytes=encoded;
  const xbox=expectedCacheVersion===5;
  if(xbox&&opened.inspection.header.compressed){
    const declared=encoded.readUInt32LE(8);if(declared<2048||declared>128*1024**2)throw Error('Vehicle source exceeds the bounded readback budget');
    const body=inflateSync(encoded.subarray(2048),{maxOutputLength:declared-2048});
    if(body.length!==declared-2048)throw Error('Vehicle source decompression differs from its declared size');
    bytes=Buffer.concat([encoded.subarray(0,2048),body]);
  }
  const u32=at=>{if(!Number.isSafeInteger(at)||at<0||at+4>bytes.length)throw Error('Vehicle readback escapes source');return bytes.readUInt32LE(at);};
  const f32=at=>{u32(at);const value=bytes.readFloatLE(at);if(!Number.isFinite(value))throw Error('Invalid source vehicle float');return value;};
  const tagStart=u32(expectedCacheVersion===6?0x5ec:0x10),tagEnd=tagStart+u32(expectedCacheVersion===6?0x2c4:0x14);
  const address=expectedCacheVersion===6?0x4bf10000:expectedCacheVersion===13?u32(tagStart)-40:xbox?0x803a6000:0x40440000;
  const pointer=(raw,length)=>{const at=tagStart+raw-address;if(!Number.isSafeInteger(at)||at<tagStart||at+length>tagEnd||tagEnd>bytes.length)throw Error('Vehicle pointer escapes native tag region');return at;};
  const block=(at,stride,limit)=>{const count=u32(at);if(count>limit)throw Error('Vehicle block exceeds source bound');return[count?pointer(u32(at+4),count*stride):0,count];};
  const rawStart=u32(tagStart+20),rawSize=u32(tagStart+28);if(!xbox&&rawStart+rawSize>bytes.length)throw Error('Vehicle vertices escape source');
  // Independently recover the source secondary stream, including its original
  // non-unit incident vectors. This does not use the Rust reader under test.
  const scenarioSource=opened.inspection.tags.find(tag=>tag.class==='scnr'&&tag.path===opened.inspection.scenarioPath)?.dataOffset;
  if(!Number.isSafeInteger(scenarioSource))throw Error('Native source scenario is unavailable');
  const [bspRows,bspCount]=block(scenarioSource+0x5a4,32,16),expectedIncident=[],expectedIncidentRanges=[],expectedShaderPermutations=[];
  const fraction=(value,bits)=>{const sign=1<<(bits-1);return Math.fround(Math.fround((value&(sign-1))/(sign-1))-(value&sign?1:0));};
  for(let bi=0;bi<bspCount;bi++){
    const row=bspRows+bi*32,begin=u32(row),size=u32(row+4),address=u32(row+8);
    const bspPointer=(raw,n)=>{const at=begin+raw-address;if(!Number.isSafeInteger(at)||at<begin||at+n>begin+size||begin+size>bytes.length)throw Error('Radiosity stream escapes source BSP');return at;};
    const sourceBlock=(at,stride,limit)=>{const n=u32(at);if(n>limit)throw Error('Radiosity block exceeds bound');return[n?bspPointer(u32(at+4),n*stride):0,n];};
    const body=bspPointer(u32(begin),648),[lightmaps,lightmapCount]=sourceBlock(body+0x104,32,256);
    for(let l=0;l<lightmapCount;l++){
      const lm=lightmaps+l*32,page=bytes.readInt16LE(lm),[materials,materialCount]=sourceBlock(lm+20,256,2048);
      for(let j=0;j<materialCount;j++){
        const m=materials+j*256,n=u32(m+180);if(!n||!u32(m+24))continue;if(n>100000||expectedIncident.length+n*3>3_000_000)throw Error('Radiosity aggregate exceeds bound');
        const compressed=xbox&&bytes.readUInt16LE(m+176)===1,stride=compressed?32:56,secondaryStride=compressed?8:20;let start=null;
        if(page>=0){
          if(compressed){const length=u32(m+236),at=bspPointer(u32(m+248),length);if(u32(m+200)===n&&n*(stride+secondaryStride)<=length)start=at+n*stride;}
          else if(expectedCacheVersion===13){const pool=u32(begin+8),poolSize=u32(begin+4),offset=u32(m+204);if(u32(m+200)===n&&offset+n*20<=poolSize&&pool+poolSize<=begin)start=pool+offset;}
          else if(n*76<=u32(m+216))start=bspPointer(u32(m+228),n*76)+n*56;
        }
        const incident=[];if(start!==null)for(let i=0;i<n;i++){const at=start+i*secondaryStride,raw=compressed?u32(at):null;incident.push(...(compressed?[fraction(raw,11),fraction(raw>>>11,11),fraction(raw>>>22,10)]:[f32(at),f32(at+4),f32(at+8)]));}
        for(const value of(start===null?Array(n*3).fill(0):incident))expectedIncident.push(value);expectedIncidentRanges.push(start!==null);expectedShaderPermutations.push(bytes.readUInt16LE(m+16));
      }
    }
  }
  const sourceMesh=opened.inspection.renderMesh,actualIncident=sourceMesh?.incidentRadiosity;
  expect(actualIncident,'Native BSP must retain source incident radiosity').toBeDefined();expect(actualIncident.length).toBe(expectedIncident.length);expect(actualIncident.length).toBe(sourceMesh.positions.length);
  let incidentMismatches=0,nonzeroIncident=0;for(let k=0;k<expectedIncident.length;k++){if(Math.abs(actualIncident[k]-expectedIncident[k])>0.000001)incidentMismatches++;if(actualIncident[k]!==0)nonzeroIncident++;}
  expect(incidentMismatches).toBe(0);expect(nonzeroIncident).toBeGreaterThan(0);expect(sourceMesh.materialRanges.map(range=>!!range.hasIncidentRadiosity)).toEqual(expectedIncidentRanges);expect(sourceMesh.materialRanges.map(range=>range.shaderPermutation)).toEqual(expectedShaderPermutations);
  const incidentReadback={coordinates:expectedIncident.length,validatedRanges:expectedIncidentRanges.filter(Boolean).length,nonzeroCoordinates:nonzeroIncident,mismatches:incidentMismatches,originalMagnitudeRetained:true,lightingParityAccepted:false};
  // Verify real authored levels from the original bytes, independently of the
  // Rust span calculation. One vehicle bitmap keeps the transaction bounded.
  const mipSource=(await invoke(main,'open_project',{id:opened.project.id})).project.source;
  const bitmap=opened.inspection.tags.find(tag=>tag.class==='bitm'&&/^vehicles[\\/]warthog[\\/]bitmaps[\\/]warthog$/i.test(tag.path));
  expect(bitmap,'Original Warthog diffuse bitmap').toBeTruthy();
  const pinnedInputs=[],handles=[];
  const sha=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
  async function openPinned(file,pin){
    const handle=await fs.open(file,'r');handles.push(handle);const size=(await handle.stat()).size;
    const hash=async()=>{const digest=crypto.createHash('sha256');for await(const part of handle.createReadStream({start:0,autoClose:false}))digest.update(part);return digest.digest('hex');};
    expect(await hash(),'Original resource pin').toBe(pin);pinnedInputs.push({hash,pin});
    const range=async(at,length)=>{if(!Number.isSafeInteger(at)||!Number.isSafeInteger(length)||at<0||length<0||length>16*1024**2||at+length>size)throw Error('Independent texture read exceeds original span');const out=Buffer.alloc(length);let n=0;while(n<length){const read=await handle.read(out,n,length-n,at+n);if(!read.bytesRead)throw Error('Truncated original resource');n+=read.bytesRead;}return out;};
    return{range,size};
  }
  let mipReadback;
  try{
    let width,height,format,levels,payload;
    if(expectedCacheVersion===13){
      const folder=mipSource.resourceDirectory,filename=opened.inspection.header.name+'.imeta';
      const imetaFile=await openPinned(path.join(folder,filename),mipSource.resourceSha256[filename]);
      if(imetaFile.size>8+8192*328)throw Error('Independent imeta exceeds bound');const imeta=await imetaFile.range(0,imetaFile.size);
      const parts=bitmap.path.replaceAll('\\','/').toLowerCase().split('/'),key='hce_'+parts.slice(0,-1).map(p=>p[0]).join('')+'_'+parts.at(-1).replaceAll(' ','_')+'_0';
      const entries=(data)=>{const n=data.readUInt32LE(0);if(n>8192||8+n*328>data.length)throw Error('Independent MCC index exceeds bound');return Array.from({length:n},(_,i)=>data.subarray(8+i*328,8+(i+1)*328));};
      const rows=entries(imeta).filter(row=>row.toString('ascii',0,row.indexOf(0))===key);expect(rows).toHaveLength(1);const row=rows[0];
      width=row.readUInt32LE(268);height=row.readUInt32LE(272);levels=row.readUInt32LE(280);const encoding=row.readUInt32LE(288),size=row.readUInt32LE(308),address=row.readUInt32LE(312);
      expect(row.readUInt32LE(276)).toBe(1);expect(row.readUInt32LE(284)).toBe(1);expect([70,12,13]).toContain(encoding);format='DXT1';
      let matches=0;
      for(const file of ['common.ipak','inplace1.ipak','inplace2.ipak'].filter(file=>mipSource.resourceSha256[file])){
        const pack=await openPinned(path.join(folder,file),mipSource.resourceSha256[file]),n=(await pack.range(0,4)).readUInt32LE(0);if(!n||n>65536)throw Error('Independent MCC chunk count exceeds bound');
        const offsets=await pack.range(4,n*4),chunks=[];let logical=0;
        for(let i=0;i<n;i++){const begin=offsets.readUInt32LE(i*4),end=i+1<n?offsets.readUInt32LE((i+1)*4):pack.size,length=(await pack.range(begin,4)).readUInt32LE(0);if(!length||length>8*1024**2||end<=begin+4||end-begin>8*1024**2)throw Error('Independent MCC chunk span invalid');chunks.push({begin:begin+4,packed:end-begin-4,length,logical});logical+=length;}
        const read=async(at,length)=>{if(length>16*1024**2||at<0||at+length>logical)throw Error('Independent MCC logical span invalid');const out=Buffer.alloc(length);let copied=0;for(const chunk of chunks){const begin=Math.max(at,chunk.logical),end=Math.min(at+length,chunk.logical+chunk.length);if(end<=begin)continue;const raw=inflateSync(await pack.range(chunk.begin,chunk.packed),{maxOutputLength:chunk.length});expect(raw.length).toBe(chunk.length);raw.copy(out,begin-at,begin-chunk.logical,end-chunk.logical);copied+=end-begin;}expect(copied).toBe(length);return out;};
        const count=(await read(0,8)).readUInt32LE(0);if(count>8192)throw Error('Independent pack index exceeds bound');const index=await read(0,8+count*328);
        for(const candidate of entries(index).filter(candidate=>candidate.subarray(0,256).equals(row.subarray(0,256))&&[268,272,276,280,284,288,308,312].every(offset=>candidate.readUInt32LE(offset)===row.readUInt32LE(offset)))){matches++;const pict=await read(address,58);expect(pict.toString('ascii',6,10)).toBe('TCIP');expect(pict.readUInt32LE(16)).toBe(width);expect(pict.readUInt32LE(20)).toBe(height);payload=await read(address+58,size);}
      }
      expect(matches).toBe(1);
    }else{
      let record,bank,pixelsEntry;
      if(bitmap.external||bytes.readUInt16LE(pointer(u32(bitmap.dataOffset+100),48)+14)&0x100){
        bank=await openPinned(path.join(mipSource.resourceDirectory,'bitmaps.map'),mipSource.resourceSha256['bitmaps.map']);
        const head=await bank.range(0,16),count=head.readUInt32LE(12),tableAt=head.readUInt32LE(8),paths=head.readUInt32LE(4);if(count>65536)throw Error('Independent resource index exceeds bound');
        const table=await bank.range(tableAt,count*12),entries=[];
        for(let i=0;i<count;i++){const row=i*12,name=await bank.range(paths+table.readUInt32LE(row),Math.min(1025,bank.size-paths-table.readUInt32LE(row))),nul=name.indexOf(0);if(nul<0)throw Error('Unterminated independent resource path');entries.push({name:name.toString('utf8',0,nul).replaceAll('\\','/').toLowerCase(),size:table.readUInt32LE(row+4),at:table.readUInt32LE(row+8)});}
        const sourcePath=bitmap.path.replaceAll('\\','/').toLowerCase(),key=expectedCacheVersion===609?sourcePath+'__pixels':sourcePath+'_0';const found=entries.filter(entry=>entry.name===key);expect(found).toHaveLength(1);pixelsEntry=found[0];
        if(bitmap.external){
          const table=pointer(u32(tagStart),u32(tagStart+12)*32),index=u32(table+bitmap.index*32+20),entry=entries[index];expect(entry.name).toBe(sourcePath);
          const body=await bank.range(entry.at,entry.size),images=body.readUInt32LE(100);expect(body.readUInt32LE(96)).toBeGreaterThan(0);if(images<108||images+48>body.length)throw Error('Indexed bitmap body invalid');record=body.subarray(images,images+48);
        }
      }
      if(!record){const body=bitmap.dataOffset;record=bytes.subarray(pointer(u32(body+100),48),pointer(u32(body+100),48)+48);}
      width=record.readUInt16LE(4);height=record.readUInt16LE(6);levels=record.readUInt16LE(20)+1;expect(record.readUInt16LE(10)).toBe(0);expect(record.readUInt16LE(12)).toBe(14);format='DXT1';
      const at=record.readUInt32LE(24),size=record.readUInt32LE(28);if(size>16*1024**2)throw Error('Independent bitmap image exceeds bound');
      if(bank){if(at<pixelsEntry.at||at+size>pixelsEntry.at+pixelsEntry.size)throw Error('Independent bitmap image escapes exact resource entry');payload=await bank.range(at,size);}
      else{if(at<2048||at+size>bytes.length)throw Error('Independent internal image escapes original cache');payload=bytes.subarray(at,at+size);}
    }
    const expected=[];let offset=0,w=width,h=height;
    if(width>4096||height>4096||levels<2||levels>17)throw Error('Original vehicle mip chain exceeds bounds');
    for(let level=0;level<levels;level++){
      if(xbox&&(w<4||h<4))break;const size=Math.ceil(w/4)*Math.ceil(h/4)*8;if(offset+size>payload.length)throw Error('Original vehicle mip bytes are truncated');
      expected.push({level,width:w,height:h,pixels:payload.subarray(offset,offset+size)});offset+=size;w=Math.max(1,w>>1);h=Math.max(1,h>>1);
    }
    expect(expected.length).toBeGreaterThan(1);
    const requests=expected.map(row=>({bitmapTagId:bitmap.id,imageIndex:0,mipLevel:row.level}));
    const response=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:opened.project.id,requests});expect(response.sourceSha256).toBe(originalHash);expect(response.items).toHaveLength(expected.length);
    for(let k=0;k<expected.length;k++){const wanted=expected[k],item=response.items[k],preview=item.preview;expect(item.error).toBeNull();expect(item.mipLevel).toBe(k);expect(preview).toBeTruthy();expect(preview.mipLevel).toBe(k);expect(preview.mipLevels).toBe(expected.length);if(expectedCacheVersion!==13)expect(preview.nativeMipmaps).toBe(levels-1);else{
      const record=pointer(u32(bitmap.dataOffset+100),48),nativeLevels=bytes.readUInt16LE(record+20),agree=bytes.readUInt16LE(record+4)===width&&bytes.readUInt16LE(record+6)===height&&bytes.readUInt16LE(record+8)===1&&bytes.readUInt16LE(record+10)===0&&bytes.readUInt16LE(record+12)===14&&levels<=nativeLevels+1;
      expect(agree,'Stock Warthog pack must match its native sampler metadata').toBe(true);expect(preview.nativeMipmaps).toBe(nativeLevels);
    }expect(preview.width).toBe(wanted.width);expect(preview.height).toBe(wanted.height);expect(preview.format).toBe(format);expect(preview.sourceSha256).toBe(originalHash);expect(Buffer.from(preview.ddsBase64,'base64').subarray(128).equals(wanted.pixels),'Original authored mip bytes '+k).toBe(true);}
    const invalid=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:opened.project.id,requests:[{bitmapTagId:bitmap.id,imageIndex:0,mipLevel:16}]});expect(invalid.items[0].preview).toBeNull();expect(invalid.items[0].error).toBeTruthy();
    const badDuplicate=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:opened.project.id,requests:[requests[0],requests[0]]}).then(()=>'',String);expect(badDuplicate).toContain('unique');
    await chooseTool(main,'Tag editor');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(bitmap.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('bitm');await main.locator('.tag-row').filter({has:main.locator('strong').filter({hasText:/^warthog$/i})}).click();
    const contexts=main.getByRole('tablist',{name:'Asset contexts',exact:true});await contexts.getByRole('tab',{name:'Materials',exact:true}).click();
    const detail=main.getByRole('combobox',{name:'Original texture detail',exact:true}),pixels=main.getByLabel('Verified original bitmap pixels',{exact:true});await expect(detail.locator('option')).toHaveCount(expected.length);
    const level=expected.length-2;await detail.selectOption(String(level));await expect(pixels).toHaveAttribute('data-mip-level',String(level));await expect(pixels).toHaveAttribute('data-source-sha256',originalHash);await expect(pixels).toHaveAttribute('width',String(expected[level].width));
    const {decodeHaloDds}=await import('../src/haloDds.ts'),dds=Buffer.from(response.items[level].preview.ddsBase64,'base64'),rgba=decodeHaloDds(dds.buffer.slice(dds.byteOffset,dds.byteOffset+dds.byteLength));
    const canvasHash=await pixels.evaluate(async canvas=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data)),v=>v.toString(16).padStart(2,'0')).join(''));expect(canvasHash).toBe(sha(rgba.pixels));
    await main.screenshot({path:path.join(root,'native-vehicle-original-mip.png')});
    await contexts.getByRole('tab',{name:'Properties',exact:true}).click();await contexts.getByRole('tab',{name:'Materials',exact:true}).click();await expect(detail).toHaveValue(String(level));
    await detail.selectOption('0');await expect(pixels).toHaveAttribute('data-mip-level','0');
    mipReadback={bitmapPath:bitmap.path,bitmapTagId:bitmap.id,format,sourceDeclaredLevels:levels,levels:expected.map(row=>({level:row.level,width:row.width,height:row.height,bytes:row.pixels.length,sha256:sha(row.pixels)})),originalMipBytesMatched:true,nativeControlSelection:level,canvasRgbaSha256:canvasHash,retainedAfterContextSwitch:true,generatedMipmapsUsed:false,gameParityAccepted:false};
    if(expectedCacheVersion===13){
      const tag=opened.inspection.tags.find(t=>t.class==='bitm'&&/^ui[\\/]hud[\\/]bitmaps[\\/]combined[\\/]hud_unit_backgrounds$/i.test(t.path));
      expect(tag,'Original MCC mismatched-size bitmap fixture').toBeTruthy();
      const count=u32(tag.dataOffset+96);expect(count).toBeGreaterThan(8);const record=pointer(u32(tag.dataOffset+100),count*48)+8*48;
      const nativeDimensions=[bytes.readUInt16LE(record+4),bytes.readUInt16LE(record+6)];expect(nativeDimensions).toEqual([512,128]);
      const index=await openPinned(path.join(mipSource.resourceDirectory,'bloodgulch.imeta'),mipSource.resourceSha256['bloodgulch.imeta']);
      if(index.size>8+8192*328)throw Error('Independent mismatched image index exceeds bound');const table=await index.range(0,index.size),entries=table.readUInt32LE(0),key='hce_uhbc_hud_unit_backgrounds_8',rows=[];
      if(entries>8192||8+entries*328>table.length)throw Error('Independent mismatched index escapes its source');
      for(let n=0;n<entries;n++){const at=8+n*328,z=table.indexOf(0,at);if(z<at||z>=at+256)throw Error('Independent MCC image name invalid');if(table.toString('ascii',at,z)===key)rows.push(table.subarray(at,at+328));}
      expect(rows).toHaveLength(1);const packedDimensions=[rows[0].readUInt32LE(268),rows[0].readUInt32LE(272)];expect(packedDimensions).toEqual([256,64]);
      const response=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:opened.project.id,requests:[{bitmapTagId:tag.id,imageIndex:8,mipLevel:0}]});
      expect(response.items[0].error).toBeNull();const preview=response.items[0].preview;expect(preview).toBeTruthy();expect(preview.nativeMipmaps).toBeUndefined();expect([preview.width,preview.height]).toEqual(packedDimensions);expect(preview.sourceSha256).toBe(originalHash);
      await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(tag.path);const exactRow=main.locator('.tag-row').filter({has:main.locator('strong').filter({hasText:/^hud_unit_backgrounds$/i})});await expect(exactRow).toHaveCount(1);await exactRow.click();
      await main.getByRole('tablist',{name:'Asset contexts',exact:true}).getByRole('tab',{name:'Materials',exact:true}).click();
      const image=main.getByLabel('Verified original bitmap pixels',{exact:true});await expect(image).toHaveAttribute('data-image-index','0');
      for(let n=1;n<=8;n++){const next=main.getByRole('button',{name:'Next bitmap image',exact:true});await expect(next).toBeEnabled();await next.click();await expect(image).toHaveAttribute('data-image-index',String(n));}
      await expect(image).toHaveAttribute('width','256');await expect(image).toHaveAttribute('height','64');await expect(image).toHaveAttribute('data-source-sha256',originalHash);
      const raw=Buffer.from(preview.ddsBase64,'base64'),decoded=decodeHaloDds(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
      const presented=Uint8Array.from(await image.evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data)));
      expect(presented.length).toBe(decoded.pixels.length);let maxAlphaError=0,maxPremultipliedRgbError=0,unassociatedRgbDifferences=0;
      // Canvas stores premultiplied alpha. Invisible RGB and its rounding on
      // readback are not source corruption; compare alpha and visible colour.
      for(let at=0;at<presented.length;at+=4){const a=decoded.pixels[at+3],b=presented[at+3];maxAlphaError=Math.max(maxAlphaError,Math.abs(a-b));for(let k=0;k<3;k++){if(decoded.pixels[at+k]!==presented[at+k])unassociatedRgbDifferences++;maxPremultipliedRgbError=Math.max(maxPremultipliedRgbError,Math.abs(Math.round(decoded.pixels[at+k]*a/255)-Math.round(presented[at+k]*b/255)));}}
      const displayed={sourceRgbaSha256:sha(decoded.pixels),canvasRgbaSha256:sha(presented),maxAlphaError,maxPremultipliedRgbError,unassociatedRgbDifferences};
      mipReadback.mccMismatchedPack={tag:tag.path,imageIndex:8,nativeDimensions,packedDimensions,nativeSamplerCountUnavailable:true,actualNextImageClicks:8,...displayed,validPackedPreviewRetained:maxAlphaError===0&&maxPremultipliedRgbError<=1};
      console.log('MCC_PACK_PRESENTATION',JSON.stringify(displayed));
      expect(maxAlphaError).toBe(0);expect(maxPremultipliedRgbError).toBeLessThanOrEqual(1);
      await main.screenshot({path:path.join(root,'native-mcc-unaligned-bitmap.png')});
    }
    for(const input of pinnedInputs)expect(await input.hash(),'Original resource unchanged after mip requests').toBe(input.pin);
  }finally{for(const handle of handles)await handle.close();}
  const seen=new Set(),results=[];
  for(const vehicle of opened.inspection.tags.filter(tag=>tag.class==='vehi')){
    const reference=vehicle.references.find(ref=>ref.label==='Model'&&ref.class===(xbox?'mode':'mod2'));
    const model=reference&&opened.inspection.tags.find(tag=>tag.id===reference.targetId&&tag.class===(xbox?'mode':'mod2'));
    if(!model||seen.has(model.id)||!/^vehicles[\\/](?:r?warthog|scorpion|ghost|banshee)[\\/]/i.test(model.path))continue;
    seen.add(model.id);const at=model.dataOffset;if(!Number.isSafeInteger(at)||at<tagStart||at+232>tagEnd)throw Error('Vehicle model has no bounded native body');
    const scales=[f32(at+48),f32(at+52)].map(value=>value===0?1:value),selected=new Set();
    const [regions,regionCount]=block(at+196,76,32),[geometries,geometryCount]=block(at+208,48,256);
    for(let region=0;region<regionCount;region++){
      const [permutations,count]=block(regions+region*76+64,88,32);if(!count)continue;
      for(const offset of[72,70,68,66,64]){const index=bytes.readUInt16LE(permutations+offset);if(index<geometryCount){selected.add(index);break;}}
    }
    if(!selected.size&&geometryCount)selected.add(0);
    const expected=[],sourceParts=[];
    for(const index of[...selected].sort((a,b)=>a-b)){
      const [parts,count]=block(geometries+index*48+36,xbox?104:132,32);
      for(let part=0;part<count;part++){
        const record=parts+part*(xbox?104:132),n=u32(record+88),stripTriangles=u32(record+72);if(!stripTriangles||!n)continue;
        if(stripTriangles>1_000_000)throw Error('Vehicle source strip exceeds its readback bound');
        const offset=u32(record+100);if(n>65535||!xbox&&offset+n*68>rawSize)throw Error('Vehicle UVs escape native vertices');
        let vertexStart=rawStart+offset;
        if(xbox){
          if(bytes.readUInt16LE(record+84)!==5)throw Error('Vehicle source does not declare compressed Xbox vertices');
          vertexStart=pointer(u32(pointer(offset,12)+4),n*32);
        }
        for(let vertex=0;vertex<n;vertex++)for(let axis=0;axis<2;axis++){
          let coordinate;
          if(xbox){const value=bytes.readUInt16LE(vertexStart+vertex*32+24+axis*2);coordinate=Math.fround(Math.fround((value&32767)/32767)-(value&32768?1:0));}
          else coordinate=f32(vertexStart+vertex*68+48+axis*4);
          expected.push(Math.fround(coordinate*scales[axis]));
        }
        const stripBytes=(stripTriangles+2)*2,stripOffset=u32(record+76),stripStart=xbox?pointer(stripOffset,stripBytes):rawStart+rawSize+stripOffset;
        if(stripStart<0||stripStart+stripBytes>bytes.length||!xbox&&rawSize+stripOffset+stripBytes>u32(tagStart+32))throw Error('Vehicle source strip escapes native model data');
        let previous=[],triangleCount=0;
        for(let sample=0;sample<stripTriangles+2;sample++){
          const vertex=bytes.readUInt16LE(stripStart+sample*2);if(vertex===65535){previous=[];continue;}if(vertex>=n)throw Error('Vehicle source strip references an invalid vertex');
          if(previous.length===2&&new Set([...previous,vertex]).size===3)triangleCount++;
          previous.push(vertex);if(previous.length>2)previous.shift();
        }
        if(triangleCount)sourceParts.push({geometry:index,part,shaderSlot:bytes.readUInt16LE(record+4),triangles:triangleCount});
      }
    }
    const actual=await invoke(main,'preview_owned_object_model',{projectId:opened.project.id,tagId:vehicle.id,sourceSha256:originalHash});
    const objectAt=vehicle.dataOffset;
    if(!Number.isSafeInteger(objectAt)||objectAt<tagStart||objectAt+20>tagEnd)throw Error('Vehicle lighting header escapes source');
    const objectLighting={tagClass:vehicle.class,radius:f32(objectAt+4),offset:[f32(objectAt+8),f32(objectAt+12),f32(objectAt+16)],brighten:!!(bytes.readUInt16LE(objectAt+2)&4),castsShadow:!(bytes.readUInt16LE(objectAt+2)&1)};
    expect(actual.mesh.objectLighting.tagClass).toBe(vehicle.class);expect(opened.inspection.modelMeshes[vehicle.id]?.objectLighting).toEqual(actual.mesh.objectLighting);expect(opened.inspection.modelMeshes[vehicle.id]?.changeColors).toEqual(actual.mesh.changeColors);
    expect(actual.mesh.objectLighting.castsShadow).toBe(objectLighting.castsShadow);expect(actual.mesh.objectLighting.brighten).toBe(objectLighting.brighten);expect(Math.fround(actual.mesh.objectLighting.radius)).toBe(objectLighting.radius);expect(actual.mesh.objectLighting.offset.map(Math.fround)).toEqual(objectLighting.offset);
    expect(actual.sourceSha256).toBe(originalHash);expect(actual.mesh.uvs.length).toBe(expected.length);expect(expected.length).toBeGreaterThan(0);
    const mismatches=actual.mesh.uvs.reduce((sum,value,index)=>sum+(Math.abs(value-expected[index])>1e-6*Math.max(1,Math.abs(expected[index]))?1:0),0);
    const [sourceShaders,shaderCount]=block(at+220,32,256),sourceShaderReferences=[];
    for(let slot=0;slot<shaderCount;slot++){
      const reference=sourceShaders+slot*32,id=u32(reference+12),nativeClass=bytes.subarray(reference,reference+4).toString('ascii').split('').reverse().join('');
      const sourceTag=opened.inspection.tags.find(tag=>tag.id===id);expect(sourceTag?.class,'Original vehicle material reference '+slot).toBe(nativeClass);
      sourceShaderReferences.push({slot,id,class:nativeClass,path:sourceTag.path});
    }
    const expectedByShader=new Map(),actualByShader=new Map(),unsupportedSourceParts=[];
    for(const part of sourceParts){
      const reference=sourceShaderReferences[part.shaderSlot];if(!reference)throw Error('Vehicle source part has no shader slot');
      if(reference.class==='ligh')unsupportedSourceParts.push({...part,shaderClass:reference.class,shaderPath:reference.path});
      else expectedByShader.set(reference.id,(expectedByShader.get(reference.id)??0)+part.triangles);
    }
    for(const range of actual.mesh.materialRanges)actualByShader.set(range.shaderTagId,(actualByShader.get(range.shaderTagId)??0)+range.indexCount/3);
    expect([...actualByShader].sort((a,b)=>a[0]-b[0]),'Every supported native triangle retains its exact original shader').toEqual([...expectedByShader].sort((a,b)=>a[0]-b[0]));
    expect(actual.mesh.indices.length/3,'Original triangle-strip topology').toBe(sourceParts.reduce((sum,part)=>sum+part.triangles,0));
    const sourceUnassignedTriangles=unsupportedSourceParts.reduce((sum,part)=>sum+part.triangles,0);
    expect((actual.mesh.indices.length-actual.mesh.materialRanges.reduce((sum,range)=>sum+range.indexCount,0))/3).toBe(sourceUnassignedTriangles);
    const materialOrder=[];
    for(const id of new Set(actual.mesh.materialRanges.map(range=>range.shaderTagId))){
      const shader=opened.inspection.tags.find(tag=>tag.id===id);expect(shader,'Actual vehicle shader identity').toBeTruthy();
      expect(sourceShaderReferences.some(ref=>ref.id===id&&ref.class===shader.class),'Actual material belongs to the original model').toBe(true);
      if(shader.class==='smet'){
        const body=shader.dataOffset;if(!Number.isSafeInteger(body)||body<tagStart||body+260>tagEnd)throw Error('Vehicle meter escapes native source');
        const flags=bytes.readUInt16LE(body+40),bitmapId=u32(body+88),sources=[216,218,220,222,224].map(offset=>bytes.readUInt16LE(body+offset));
        const meter={flags,gradientMin:[0,1,2].map(i=>f32(body+124+i*4)),gradientMax:[0,1,2].map(i=>f32(body+136+i*4)),background:[0,1,2].map(i=>f32(body+148+i*4)),flash:[0,1,2].map(i=>f32(body+160+i*4)),tint:[0,1,2].map(i=>f32(body+172+i*4)),meterTransparency:f32(body+184),backgroundTransparency:f32(body+188),sources};
        expect(shader.shaderPreview?.kind).toBe('meter');
        // Rust serializes shortest round-trippable f32 decimals. Compare the
        // exact original 32-bit values, not their unequal JS double spellings.
        const actualMeter=shader.shaderPreview?.meter;expect(actualMeter).toBeTruthy();
        const normalized={...actualMeter};for(const key of['gradientMin','gradientMax','background','flash','tint'])normalized[key]=normalized[key].map(Math.fround);
        for(const key of['meterTransparency','backgroundTransparency'])normalized[key]=Math.fround(normalized[key]);
        expect(normalized).toEqual(meter);
        expect(shader.references.find(ref=>ref.label==='Base map')?.targetId).toBe(bitmapId);
        expect(shader.shaderPreview.twoSided).toBe(!!(flags&2));expect(shader.shaderPreview.decal).toBe(!!(flags&1));
        const [functions,count]=block(objectAt+344,360,4),c=functions+720;
        expect(count).toBe(4);expect([1,35]).toContain(bytes.readUInt16LE(objectAt+800));
        expect(bytes.readUInt16LE(c+10)).toBe(0);expect(bytes.readUInt16LE(c+12)).toBe(3);
        for(const offset of[20,24,56])expect(f32(c+offset)).toBe(0);
        for(const offset of[28,30,32,34,36,38])expect(bytes.readUInt16LE(c+offset)).toBe(0);
        expect(f32(c+40)).toBe(0);expect(f32(c+44)).toBe(1);
        expect(actual.mesh.stationaryFunctionValues[2]).toBe(0);
        expect(opened.inspection.modelMeshes[vehicle.id]?.stationaryFunctionValues).toEqual(actual.mesh.stationaryFunctionValues);
        materialOrder.push({shaderPath:shader.path,shaderClass:'smet',meter,bitmapId,stationaryFunctionC:0,liveTelemetry:false});
      }
      if(shader.class==='sgla'){
        const body=shader.dataOffset;if(!Number.isSafeInteger(body)||body<tagStart||body+480>tagEnd)throw Error('Vehicle glass escapes native source');
        const tint=[0,1,2].map(i=>f32(body+0x54+i*4)),tintId=u32(body+0x64+12);
        expect(shader.shaderPreview?.glassTint,'Native vehicle glass tint').toEqual(tint);
        const tintRef=shader.references.find(ref=>ref.label==='Background tint map');
        if(tintId===0xffffffff){expect(tintRef).toBeUndefined();expect(shader.shaderPreview?.glassTintScale??null).toBeNull();}
        else{expect(tintRef?.targetId).toBe(tintId);const scale=f32(body+0x60);expect(shader.shaderPreview?.glassTintScale).toBe(scale===0?1:scale);}
        const nativeReflection=shader.shaderPreview.reflection;
        if(nativeReflection){
          expect(nativeReflection.perpendicularBrightness).toBe(f32(body+0x8c));expect(nativeReflection.parallelBrightness).toBe(f32(body+0x9c));
          expect(nativeReflection.perpendicularTint).toEqual([0x90,0x94,0x98].map(offset=>f32(body+offset)));
          expect(nativeReflection.parallelTint).toEqual([0xa0,0xa4,0xa8].map(offset=>f32(body+offset)));
        }
        materialOrder.push({shaderPath:shader.path,shaderClass:'sgla',glassTint:tint,glassTintMapId:tintId===0xffffffff?null:tintId,reflectionType:bytes.readUInt16LE(body+0x8a),nativeReflection});
      }
      if(shader.class!=='soso'){
        if(shader.shaderPreview)expect(shader.shaderPreview.detailAfterReflection,'Other shader flags are not model detail order').toBe(false);
        continue;
      }
      const body=shader.dataOffset;if(!Number.isSafeInteger(body)||body<tagStart||body+440>tagEnd)throw Error('Vehicle shader body escapes native source');
      const flags=bytes.readUInt16LE(body+40),detailAfterReflection=!!(flags&1);
      expect(shader.shaderPreview?.detailAfterReflection,'Native detail/reflection order for '+shader.path).toBe(detailAfterReflection);
      expect(shader.shaderPreview?.alphaTest,'Native model cutout/decal rule for '+shader.path).toBe((flags&12)===0);
      expect(shader.shaderPreview?.alphaBlended,'Native model fractional decal alpha for '+shader.path).toBe(!!(flags&8));
      materialOrder.push({shaderPath:shader.path,flags,detailAfterReflection,alphaTest:shader.shaderPreview.alphaTest,alphaBlended:shader.shaderPreview.alphaBlended});
    }
    let materialAcceptance='native-shader-source-readback';
    if(expectedCacheVersion===6&&/^vehicles[\\/]rwarthog[\\/]rwarthog$/i.test(model.path)){
      // This preserved zombie carrier deliberately references lights, not
      // materials. Geometry/UV recovery cannot establish rendered fidelity.
      expect(sourceShaderReferences).toHaveLength(15);expect(sourceShaderReferences.every(ref=>ref.class==='ligh'&&ref.path==='effects\\lights\\coop teleport')).toBe(true);
      expect(actual.mesh.materialRanges).toHaveLength(0);expect(materialOrder).toHaveLength(0);
      materialAcceptance='unsupported-original-non-shader-references';
    }else expect(materialOrder.length).toBeGreaterThan(0);
    results.push({vehicleId:vehicle.id,vehiclePath:vehicle.path,modelPath:model.path,baseMapUvScale:scales,coordinates:expected.length,mismatches,vertices:actual.mesh.positions.length/3,triangles:actual.mesh.indices.length/3,unassignedTriangles:sourceUnassignedTriangles,unsupportedSourceParts,sourceShaderReferences,materialAcceptance,materialOrder,objectLighting,expectedUvSha256:crypto.createHash('sha256').update(JSON.stringify(expected)).digest('hex')});
  }
  expect(results.some(row=>/vehicles[\\/]warthog[\\/]warthog$/i.test(row.modelPath))).toBe(true);
  expect(results.filter(row=>row.baseMapUvScale.some(value=>Math.abs(value-1)>.001)).length).toBeGreaterThanOrEqual(2);
  // Independently read the original cube layout and compare every returned
  // face/level. Resource handles stay read-only and are rehashed before close.
  const cubeIds=[...new Set(results.flatMap(row=>row.sourceShaderReferences.flatMap(ref=>{
    const id=opened.inspection.tags.find(tag=>tag.id===ref.id)?.shaderPreview?.reflection?.bitmapTagId;return id==null?[]:[id];
  })))],cubeReadback=[],cubeHandlesStart=handles.length,cubePinsStart=pinnedInputs.length,banks=new Map();
  const cubeBank=async()=>{
    const mcc=!!mipSource.resourceSha256['mcc-textures'];
    const directory=mcc?path.join(path.dirname(path.dirname(mipSource.resourceDirectory)),'maps'):mipSource.resourceDirectory;
    const filename=path.join(directory,'bitmaps.map'),pin=mipSource.resourceSha256[mcc?'mcc-shared-bitmaps.map':'bitmaps.map'];
    if(!banks.has(filename))banks.set(filename,await openPinned(filename,pin));return banks.get(filename);
  };
  try{
    for(const id of cubeIds){
      const tag=opened.inspection.tags.find(tag=>tag.id===id&&tag.class==='bitm');expect(tag).toBeTruthy();
      let record,bank,entries;
      const readEntries=async()=>{
        if(entries)return;bank=await cubeBank();const header=await bank.range(0,16),n=header.readUInt32LE(12),table=await bank.range(header.readUInt32LE(8),n*12);if(!n||n>65536)throw Error('Independent cube resource index exceeds bound');entries=[];
        for(let i=0;i<n;i++){const at=i*12,nameAt=header.readUInt32LE(4)+table.readUInt32LE(at),name=await bank.range(nameAt,Math.min(1025,bank.size-nameAt)),zero=name.indexOf(0);if(zero<0)throw Error('Unterminated cube resource name');entries.push({name:name.toString('utf8',0,zero).replaceAll('\\','/').toLowerCase(),size:table.readUInt32LE(at+4),at:table.readUInt32LE(at+8)});}
      };
      if(tag.external){
        await readEntries();const table=pointer(u32(tagStart),u32(tagStart+12)*32),index=u32(table+tag.index*32+20),entry=entries[index];expect(entry.name).toBe(tag.path.replaceAll('\\','/').toLowerCase());
        const body=await bank.range(entry.at,entry.size),images=body.readUInt32LE(100);if(images<108||images+48>body.length)throw Error('Independent cube resource metadata escapes body');record=body.subarray(images,images+48);
      }else{const at=pointer(u32(tag.dataOffset+100),48);record=bytes.subarray(at,at+48);}
      const width=record.readUInt16LE(4),height=record.readUInt16LE(6),nativeMipmaps=record.readUInt16LE(20),encoding=record.readUInt16LE(12),flags=record.readUInt16LE(14),start=record.readUInt32LE(24),declared=record.readUInt32LE(28);
      expect(record.readUInt16LE(10)).toBe(2);expect(width).toBe(height);if(!width||width>1024||nativeMipmaps>10||declared>16*1024**2)throw Error('Independent cube layout exceeds bound');
      const formats={0:['A8',1],1:['Y8',1],3:['A8Y8',2],6:['R5G6B5',2],8:['A1R5G5B5',2],9:['A4R4G4B4',2],10:['BGRX8',4],11:['BGRA8',4],14:['DXT1',8],15:['DXT3',16],16:['DXT5',16]},layout=formats[encoding];if(!layout)throw Error('Independent cube encoding unavailable');
      const[format,stride]=layout,compressed=encoding>=14,spans=[];let edge=width,offset=0,rgba=0;
      for(let level=0;level<=nativeMipmaps;level++){if(xbox&&compressed&&edge<4&&level>0)break;const size=compressed?Math.ceil(edge/4)**2*stride:edge**2*stride;spans.push({width:edge,size,offset});offset+=size;rgba+=edge**2*4*6;edge=Math.max(1,edge>>1);}
      const faceStride=xbox?Math.ceil(offset/128)*128:offset;if(faceStride*6>declared||rgba>16*1024**2)throw Error('Independent original cube span exceeds budget');
      let payload;
      if(flags&0x100){
        await readEntries();const wanted=tag.path.replaceAll('\\','/').toLowerCase()+(expectedCacheVersion===609?'__pixels':'_0'),matches=entries.filter(entry=>entry.name===wanted);expect(matches).toHaveLength(1);const entry=matches[0];if(start<entry.at||start+declared>entry.at+entry.size)throw Error('Independent cube pixels escape exact resource entry');payload=await bank.range(start,declared);
      }else{if(start<2048||start+declared>bytes.length)throw Error('Independent cube pixels escape original cache');payload=bytes.subarray(start,start+declared);}
      const response=await invoke(main,'preview_owned_reflection_cube',{projectId:opened.project.id,bitmapTagId:id,sourceSha256:originalHash,includeMips:true});
      expect(response.sourceSha256).toBe(originalHash);expect(response.bitmapTagId).toBe(id);const levels=[response.faces,...(response.mipFaces??[])];expect(levels).toHaveLength(spans.length);const hashes=[];
      for(let level=0;level<spans.length;level++){
        const span=spans[level];expect(levels[level]).toHaveLength(6);const faces=[];
        for(let face=0;face<6;face++){
          const nativeFace=xbox?(face===1?2:face===2?1:face):face,at=xbox?nativeFace*faceStride+span.offset:span.offset*6+face*span.size;
          let expected=payload.subarray(at,at+span.size);
          if(flags&8){if(!xbox||compressed||span.width&(span.width-1))throw Error('Invalid independent cube swizzle');const linear=Buffer.alloc(expected.length);for(let y=0;y<span.width;y++)for(let x=0;x<span.width;x++){let address=0;for(let bit=0;(1<<bit)<span.width;bit++){address|=((x>>bit)&1)<<(bit*2);address|=((y>>bit)&1)<<(bit*2+1);}expected.copy(linear,(y*span.width+x)*stride,address*stride,(address+1)*stride);}expected=linear;}
          const image=levels[level][face],dds=Buffer.from(image.ddsBase64,'base64');expect(image).toMatchObject({bitmapTagId:id,imageIndex:0,width:span.width,height:span.width,mipLevel:level,mipLevels:spans.length,nativeMipmaps,format,sourceSha256:originalHash});expect(dds.readUInt32LE(12)).toBe(span.width);expect(dds.readUInt32LE(16)).toBe(span.width);expect(dds.subarray(128).equals(expected),'Exact original cube '+id+' level '+level+' face '+face).toBe(true);faces.push(sha(expected));
        }
        hashes.push({level,width:span.width,faces});
      }
      cubeReadback.push({bitmapTagId:id,path:tag.path,format,nativeMipmaps,levels:spans.length,rgbaBytes:rgba,originalFaces:hashes,sourceSha256:originalHash,resourceSha256:response.resourceSha256});
    }
    for(const input of pinnedInputs.slice(cubePinsStart))expect(await input.hash(),'Original cube resource unchanged').toBe(input.pin);
  }finally{for(const handle of handles.slice(cubeHandlesStart))await handle.close();}
  expect(cubeReadback.length,'Representative vehicle original reflection cubes').toBeGreaterThan(0);
  report.vehiclePreview={sourceSha256:originalHash,cacheVersion:expectedCacheVersion,incidentReadback,mipReadback,cubeReadback,models:results,independentCacheByteReadback:true,gameParityAccepted:false};
  await chooseTool(main,'Tag editor');
  // The recovered Demo mod retains two Warthog-derived carrier objects,
  // rather than a stock Scorpion. Inspect those exact original objects.
  for(const name of(expectedCacheVersion===6?['warthog','rwarthog']:['warthog','scorpion'])){
    const row=results.find(row=>new RegExp('vehicles[\\\\/]'+name+'[\\\\/]','i').test(row.modelPath));if(!row)throw Error('Vehicle fixture lacks '+name);
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(row.vehiclePath);
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('vehi');
    await main.locator('.tag-row').click();
    const preview=main.getByRole('region',{name:'Actual model preview',exact:true}).locator('.native-model-preview');
    await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:90000});
    await expect(preview).toHaveAttribute('data-model-ready','true',{timeout:90000});
    row.preview=await preview.evaluate(element=>({...element.dataset}));
    expect(Number(row.preview.modelTextureWarnings),'Original native vehicle mip chains complete').toBe(0);
    const originalMips=JSON.parse(row.preview.modelOriginalMips);for(const texture of originalMips){expect(texture.generated,'Source model texture must not generate replacement levels').toBe(false);expect(texture.levels).toBeGreaterThan(0);}
    if(name==='warthog'){
      const shaderIds=opened.inspection.tags.filter(t=>row.sourceShaderReferences.some(ref=>ref.id===t.id)&&t.references.some(ref=>ref.targetId===mipReadback.bitmapTagId&&ref.label==='Base map')).map(t=>t.id);
      expect(shaderIds.length,'Warthog original base-image shader').toBeGreaterThan(0);
      for(const shader of shaderIds)expect(originalMips.find(t=>t.shader===shader)?.levels,'Original Warthog GPU levels').toBe(mipReadback.levels.length);
    }
    row.originalGpuMips=originalMips;
    const originalCubes=JSON.parse(row.preview.modelOriginalCubeMips);
    expect(originalCubes).toHaveLength(Number(row.preview.modelReflections));
    const requiredCubeIds=[...new Set(row.sourceShaderReferences.flatMap(ref=>{const id=opened.inspection.tags.find(t=>t.id===ref.id)?.shaderPreview?.reflection?.bitmapTagId;return id==null?[]:[id];}))];
    for(const id of requiredCubeIds){const expected=cubeReadback.find(cube=>cube.bitmapTagId===id),textures=originalCubes.filter(cube=>cube.bitmapTagId===id);expect(textures.length,'Original vehicle cube bound to preview').toBeGreaterThan(0);for(const texture of textures)expect(texture).toMatchObject({levels:expected.levels,generated:false,rgbaBytes:expected.rgbaBytes});}
    row.originalGpuCubeMips=originalCubes;
    const camera=JSON.parse(await preview.locator('canvas').getAttribute('data-gs-preview-camera'));
    expect(camera.sourceHash,'Camera belongs to this native map').toBe(originalHash);
    for(const vector of[camera.position,camera.target]){expect(vector).toHaveLength(3);expect(vector.every(Number.isFinite)).toBe(true);}
    row.previewCamera=camera;
    await main.screenshot({path:path.join(root,'native-vehicle-'+name+'.png')});
    expect(Number(row.preview.modelMissingShaders),'All supported source materials are available').toBe(0);
    const meters=JSON.parse(row.preview.modelMeterInputs);expect(meters).toHaveLength(row.materialOrder.filter(m=>m.shaderClass==='smet').length);
    for(const meter of meters)expect(meter).toMatchObject({inputs:[1,1,0,1,0],scope:'stationary-source-preview'});
    row.nativeMeterPreview=meters;
    expect(Number(row.preview.modelUnassignedTriangles),'Native source material coverage').toBe(row.unassignedTriangles);
    expect(Number(row.preview.modelMaterialGaps)).toBe(row.unassignedTriangles>0?1:0);
    if(row.unassignedTriangles>0)await expect(preview.getByRole('status',{name:'Model material coverage',exact:true})).toContainText(`${row.unassignedTriangles} triangles use inspection shading`);
    if(row.materialAcceptance==='unsupported-original-non-shader-references')expect(row.unassignedTriangles).toBe(row.triangles);
  }
  for(const row of results)expect(row.mismatches,'Actual native UV coordinates for '+row.modelPath).toBe(0);
  expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(originalHash);

  const warthog=results.find(row=>/vehicles[\\/]warthog[\\/]/i.test(row.modelPath));
  const placed=warthog&&opened.project.scene.find(object=>object.visible&&object.tagId===warthog.vehicleId);
  if(expectedCacheVersion!==6)expect(placed,'Stock source fixture must contain a placed Warthog').toBeTruthy();
  if(placed){
    const {sampleIncidentRadiosity}=await import('../src/haloLightmap.ts');
    const probeOrigin=expectedCacheVersion===5||expectedCacheVersion===13?[29.137,-90.8342,1]:[placed.position[0],placed.position[1],placed.position[2]+1];
    const beforeProbe=performance.now(),probe=sampleIncidentRadiosity(sourceMesh,probeOrigin);const probeMs=performance.now()-beforeProbe;
    if(expectedCacheVersion===5||expectedCacheVersion===13){
      expect(probe,'Verified Blood Gulch source probe must find its native floor').toBeTruthy();
      const expected=expectedCacheVersion===5?[.615502118235366,.11620920145640734,.6790058523294471]:[.627102307245265,.11677092284058391,.6790837674489463];
      for(let axis=0;axis<3;axis++)expect(Math.abs(probe.incident[axis]-expected[axis])).toBeLessThan(.000001);
      expect(Math.abs(probe.point[2]-.2853357008287968)).toBeLessThan(.000001);
    }
    report.vehiclePreview.incidentReadback.probe={scope:'production CPU source sampler on actual native IPC geometry; not applied model lighting',origin:probeOrigin,result:probe,milliseconds:probeMs};
    await chooseTool(main,'Level editor');await openDrawer(main,'Objects');
    await main.getByRole('textbox',{name:'Search scene objects',exact:true}).fill(placed.name);
    await main.locator('.object-list .object-name').filter({hasText:placed.name}).first().click();
    for(const label of['Objects','Object tags']){const close=main.getByRole('button',{name:'Close '+label,exact:true});if(await close.isVisible())await close.click();}
    await main.keyboard.press('f');
    const worldCanvas=main.locator('.world-layout canvas');
    // Drawer close/resizing is asynchronous. A two-frame screenshot can still
    // capture the old drawing buffer; require the real complete viewport.
    await expect.poll(()=>worldCanvas.evaluate(node=>{const r=node.getBoundingClientRect(),v=node.closest('.viewport').getBoundingClientRect();return Math.abs(r.width-v.width)<2&&Math.abs(r.height-v.height)<2&&Math.abs(node.width/node.height-r.width/r.height)<.01;})).toBe(true);
    const target=[placed.position[0],placed.position[1],placed.position[2]+.3];
    await expect.poll(()=>worldCanvas.evaluate((node,target)=>{const camera=JSON.parse(node.dataset.gsCamera??'null');return camera?.target?.every((n,k)=>Math.abs(n-target[k])<.001)??false;},target)).toBe(true);
    await expect.poll(()=>worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsObjectLighting??'null')?.pending),{timeout:90000}).toBe(false);
    const appliedLighting=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsObjectLighting??'null'));
    report.vehiclePreview.appliedLighting={...appliedLighting,scope:'Actual World source-pinned lighting; native unit/item centre, scenery averaging separate'};
    expect(appliedLighting.sourceSha256).toBe(originalHash);
    const vehicleLighting=appliedLighting.lights.find(light=>light.id===placed.id)??null;
    if(expectedCacheVersion===5||expectedCacheVersion===609){expect(appliedLighting.reason).toBeNull();expect(vehicleLighting,'Actual World Warthog must receive verified native lightmap/diffuse illumination').toBeTruthy();}
    if(expectedCacheVersion===13){expect(appliedLighting.probed).toBeGreaterThan(0);expect(vehicleLighting,'Matching MCC pack/native source must supply placed-Warthog lighting').toBeTruthy();}
    if(vehicleLighting)for(const field of['ambient','primary','bounce','reflection','point'])expect(vehicleLighting[field].every(Number.isFinite)).toBe(true);
    report.vehiclePreview.appliedLighting={...appliedLighting,lights:undefined,vehicle:vehicleLighting,scope:'Actual native World component with source-pinned diffuse mip/lightmap samples; default-pose centre only, not game parity'};
    const framedViewport=await worldCanvas.evaluate(node=>{const r=node.getBoundingClientRect();return{width:r.width,height:r.height,bufferWidth:node.width,bufferHeight:node.height,camera:JSON.parse(node.dataset.gsCamera)};});
    await main.screenshot({path:path.join(root,'native-vehicle-world-warthog.png')});
    report.vehiclePreview.placedVehicle={id:placed.id,position:placed.position,rotation:placed.rotation,sourceSkyLightingChecked:true,framedThroughUi:true,framedViewport,gameParityAccepted:false};
    // Inspect the actual vehicle through normal user camera controls. Keep the
    // preceding F-frame intact for comparison; no evidence image is cropped.
    await main.keyboard.press('Escape');
    const rect=await worldCanvas.boundingBox();if(!rect)throw Error('World canvas has no native bounds');
    await main.mouse.move(rect.x+rect.width*.7,rect.y+rect.height*.5);
    const distance=camera=>Math.hypot(...camera.position.map((n,k)=>n-camera.target[k]));
    const beforeDistance=distance(framedViewport.camera);
    for(let k=0;k<24;k++){await main.mouse.wheel(0,-400);await main.waitForTimeout(35);}
    await expect.poll(async()=>distance(await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsCamera)))).toBeLessThan(beforeDistance*.35);
    const worldMips=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsOriginalMips));
    for(const texture of worldMips){expect(texture.generated).toBe(false);expect(texture.levels).toBeGreaterThan(0);}
    const floorShader=opened.inspection.tags.find(t=>t.references?.some(ref=>ref.targetId===mipReadback.bitmapTagId&&ref.label==='Base map'));
    expect(worldMips.find(t=>t.shader===floorShader?.id)?.levels,'World retains the source Warthog original levels').toBe(mipReadback.levels.length);
    report.vehiclePreview.placedVehicle.originalGpuMips=worldMips;
    const worldCubes=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsOriginalCubeMips));
    for(const texture of worldCubes){expect(texture.generated).toBe(false);expect(texture.levels).toBeGreaterThan(0);expect(texture.rgbaBytes).toBeGreaterThan(0);}
    for(const id of new Set(warthog.sourceShaderReferences.flatMap(ref=>{const id=opened.inspection.tags.find(t=>t.id===ref.id)?.shaderPreview?.reflection?.bitmapTagId;return id==null?[]:[id];}))){const expected=cubeReadback.find(cube=>cube.bitmapTagId===id),textures=worldCubes.filter(cube=>cube.bitmapTagId===id);expect(textures.length,'Original Warthog reflection bound in World').toBeGreaterThan(0);for(const texture of textures)expect(texture).toMatchObject({levels:expected.levels,generated:false,rgbaBytes:expected.rgbaBytes});}
    report.vehiclePreview.placedVehicle.originalGpuCubeMips=worldCubes;
    const closeupCamera=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsCamera));
    for(let axis=0;axis<3;axis++)expect(Math.abs(closeupCamera.target[axis]-framedViewport.camera.target[axis])).toBeLessThan(.001);
    const shadows=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsObjectShadows??'null'));expect(shadows).toBeTruthy();expect(shadows.cached).toBeLessThanOrEqual(8);expect(shadows.textureBytes).toBeLessThanOrEqual(524288);
    if(vehicleLighting&&warthog.objectLighting.castsShadow){expect(shadows.drawn,'Source-lit Warthog must have a native silhouette shadow').toBeGreaterThan(0);expect(shadows.refused).toBe(0);}
    report.vehiclePreview.placedVehicle.nativeShadows=shadows;
    await main.screenshot({path:path.join(root,'native-vehicle-world-closeup.png')});
    report.vehiclePreview.placedVehicle.wheelZoom={beforeDistance,afterDistance:distance(closeupCamera),camera:closeupCamera,actualMouseWheel:true};
    if(process.env.SPARK_LIFECYCLE_CONTEXT_LOSS==='1'){
      await main.waitForTimeout(400);
      const beforeResetCamera=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsCamera));
      const boundary=await main.evaluate(()=>performance.now()),canvasHandle=await worldCanvas.elementHandle();if(!canvasHandle)throw Error('Native recovery canvas missing');
      await worldCanvas.evaluate(async node=>{
        const gl=node.getContext('webgl2'),extension=gl?.getExtension('WEBGL_lose_context');if(!gl||!extension)throw Error('Native WebGL context-loss test is unavailable');
        const event=name=>new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error(name+' was not delivered')),5000);node.addEventListener(name,()=>{clearTimeout(timeout);resolve(true);},{once:true});});
        const lost=event('webglcontextlost');extension.loseContext();await lost;
        // Let the loss event finish dispatching before requesting restoration.
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const restored=event('webglcontextrestored');extension.restoreContext();await restored;
        // Require a fresh frame's stats rather than accepting pre-reset data.
        delete node.dataset.gsObjectShadows;
      });
      await expect.poll(()=>worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsObjectShadows??'null')?.drawn),{timeout:30000}).toBe(shadows.drawn);
      expect(await canvasHandle.evaluate(node=>node.isConnected)).toBe(true);
      const restored=await worldCanvas.evaluate(node=>({camera:JSON.parse(node.dataset.gsCamera),shadows:JSON.parse(node.dataset.gsObjectShadows),mips:JSON.parse(node.dataset.gsOriginalMips),cubes:JSON.parse(node.dataset.gsOriginalCubeMips),contextLost:node.getContext('webgl2')?.isContextLost()}));
      expect(restored.contextLost).toBe(false);expect(restored.camera.target).toEqual(beforeResetCamera.target);expect(restored.camera.position).toEqual(beforeResetCamera.position);expect(restored.shadows.refused).toBe(0);expect(restored.shadows.textureBytes).toBeLessThanOrEqual(524288);
      expect(restored.mips).toEqual(worldMips);expect(restored.cubes).toEqual(worldCubes);
      const reads=await main.evaluate(start=>performance.getEntriesByType('measure').filter(entry=>entry.startTime>=start&&entry.name.startsWith('spark.ipc.preview_owned_')).map(entry=>entry.name),boundary);expect(reads).toEqual([]);
      // The original close-up PNG remains lossless; the extra recovery overview uses
      // a direct JPEG capture to keep the unchanged QA evidence budget bounded.
      await main.screenshot({path:path.join(root,'native-vehicle-world-restored.jpg'),type:'jpeg',quality:90});report.vehiclePreview.placedVehicle.contextRecovery={...restored,beforeResetCamera,newNativePreviewReads:reads.length,sameCanvas:true,actualWebViewGpuReset:true};
    }
    if(expectedCacheVersion===13){
      const canvasHandle=await worldCanvas.elementHandle();if(!canvasHandle)throw Error('Native World canvas missing');
      await openStudioMenu(main);const runtime=main.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(runtime);const original=await runtime.inputValue(),choices=[];
      for(const value of['haloCustomEdition','chupathingyCe',original]){
        await runtime.selectOption(value);await expect(runtime).toHaveValue(value);await main.keyboard.press('Escape');
        expect(await canvasHandle.evaluate(node=>node.isConnected)).toBe(true);
        const state=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsObjectLighting));expect(state.sourceSha256).toBe(originalHash);expect(state.applied).toBe(appliedLighting.applied);expect(state.pending).toBe(false);
        const camera=await worldCanvas.evaluate(node=>JSON.parse(node.dataset.gsCamera));expect(camera.target).toEqual(closeupCamera.target);choices.push({runtime:value,sourceSha256:state.sourceSha256,applied:state.applied});
        await openStudioMenu(main);await revealPagedControl(runtime);
      }
      await main.keyboard.press('Escape');report.vehiclePreview.placedVehicle.hostRuntimeSwitch={original,choices,sameCanvas:true,sourceLightingPreserved:true,noGameLaunched:true};
    }
  }
  step('Actual native vehicle previews preserve authored model UV scales, source materials and original bytes',report.vehiclePreview);
}

async function projectDirectories(){return fs.readdir(path.join(root,'library/projects')).catch(error=>{if(error.code==='ENOENT')return[];throw error;});}
async function nativeMemoryLifecycle(){
  const original=await fs.readFile(path.resolve(nativeMap)),hash=crypto.createHash('sha256').update(original).digest('hex');
  const began=performance.now(),rows=[];
  async function openTags(opened){
    await main.reload();await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${opened.project.id}"]`).click();await chooseTool(main,'Tag editor');
    const pistol=opened.inspection.tags.find(tag=>tag.class==='weap'&&tag.path.replaceAll('\\','/').endsWith('weapons/pistol/pistol'));
    if(!pistol)throw Error('Native memory fixture needs the actual pistol');
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
    await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^pistol$/})}).click();
    const radius=main.getByRole('spinbutton',{name:'Bounding radius',exact:true});await expect(radius).toBeVisible();return{radius,pistol};
  }
  for(let index=0;index<20;index++){
    const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});await openTags(opened);
    const entries=(await invoke(main,'bootstrap')).entries;expect(entries).toHaveLength(1);expect(entries[0].sessionOnly).toBe(true);
    expect(await fs.realpath(opened.project.source.preservedPath)).toBe(await fs.realpath(path.resolve(nativeMap)));
    await main.getByRole('button',{name:'Close map '+opened.project.title,exact:true}).click();
    await expect(main.getByRole('tablist',{name:'Open maps',exact:true})).toHaveCount(0);
    await expect.poll(async()=>(await invoke(main,'bootstrap')).entries.length).toBe(0);expect(await projectDirectories()).toEqual([]);
    rows.push({cycle:index+1,sparkProjectDirectories:0,savedCopies:0});
  }
  const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});let {radius,pistol}=await openTags(opened);
  await radius.fill('0.123');await radius.press('Tab');
  await main.getByRole('button',{name:'Close map '+opened.project.title,exact:true}).click();
  let dialog=main.getByRole('dialog',{name:'Save changes before closing?',exact:true});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(radius).toHaveValue('0.123');expect(await projectDirectories()).toEqual([]);
  await main.getByRole('button',{name:'Close window',exact:true}).click();dialog=main.getByRole('dialog',{name:'Save changes before closing?',exact:true});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect(main.isClosed()).toBe(false);await expect(radius).toHaveValue('0.123');
  const before=new Set(pages());await main.locator(`[data-map-tab-id="${opened.project.id}"] [role="tab"]`).click({button:'right'});await main.getByRole('menuitem',{name:'Move to another window',exact:true}).click();
  const child=await nextPage(before);await chooseTool(child,'Tag editor');const childRadius=child.getByRole('spinbutton',{name:'Bounding radius',exact:true});
  await child.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);await child.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');await child.locator('.tag-row').filter({has:child.locator('strong',{hasText:/^pistol$/})}).click();
  await expect(childRadius).toHaveValue('0.123');expect((await state(main,opened.project.id)).writable).toBe(false);expect((await state(child,opened.project.id)).writable).toBe(true);
  await child.keyboard.press('Control+z');await expect(childRadius).not.toHaveValue('0.123');await child.keyboard.press('Control+y');await expect(childRadius).toHaveValue('0.123');
  await child.getByRole('button',{name:'Return map to workspace',exact:true}).click();await expect.poll(async()=>(await state(main,opened.project.id)).writable).toBe(true);await close(child);await expect(radius).toHaveValue('0.123');expect(await projectDirectories()).toEqual([]);
  await main.getByRole('button',{name:'Close map '+opened.project.title,exact:true}).click();dialog=main.getByRole('dialog',{name:'Save changes before closing?',exact:true});await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(main.getByRole('tablist',{name:'Open maps',exact:true})).toHaveCount(0);const file=path.join(root,'library/projects',opened.project.id,'project.gsproject');
  const saved=await fs.readFile(file);expect((JSON.parse(saved).tagEdits.find(edit=>edit.tagId===pistol.id&&edit.fieldKey==='bounding-radius'))?.value).toBe(.123);
  expect(await fs.stat(path.join(root,'library/projects',opened.project.id,'source.map')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})).toBe(false);
  ({radius}=await openTags(await invoke(main,'open_project',{id:opened.project.id})));await radius.fill('0.456');await radius.press('Tab');
  await main.getByRole('button',{name:'Close map '+opened.project.title,exact:true}).click();dialog=main.getByRole('dialog',{name:'Save changes before closing?',exact:true});await dialog.getByRole('button',{name:'Discard changes',exact:true}).click();await expect(main.getByRole('tablist',{name:'Open maps',exact:true})).toHaveCount(0);expect(await fs.readFile(file)).toEqual(saved);
  ({radius}=await openTags(await invoke(main,'open_project',{id:opened.project.id})));await expect(radius).toHaveValue('0.123');await main.getByRole('button',{name:'Close map '+opened.project.title,exact:true}).click();await expect(main.getByRole('tablist',{name:'Open maps',exact:true})).toHaveCount(0);
  expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(hash);
  report.memoryLifecycle={rows,milliseconds:performance.now()-began,actualNativeSource:true,mockedIpc:false,noSavedMapCopies:true,cancelRetainedEdit:true,windowCloseCancel:true,ramWindowHandoffAndUndoRedo:true,explicitSaveAndDiscardReopen:true,originalSourceUnchanged:true};
  step('Twenty actual map inspect/close cycles create no project copies; RAM window handoff, Cancel, explicit Save and Discard/reopen preserve source and history',report.memoryLifecycle);
}
async function nativeTagAnimation(opened){
      const actor=opened.inspection.tags.find(tag=>tag.class==='bipd'&&tag.references.some(ref=>ref.label==='Animation graph'));
      if(!actor)throw Error('Native animation acceptance requires a real biped with its own graph');
      await chooseTool(main,'Tag editor');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(actor.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('bipd');await main.locator('.tag-row').click();
      const area=main.getByRole('region',{name:'Actual model preview',exact:true}),preview=area.locator('.native-model-preview');
      await expect(preview).toHaveAttribute('data-model-ready','true',{timeout:90000});
      const canvas=area.locator('canvas');await canvas.evaluate(element=>window.c71PreviewCanvas=element);
      await main.getByRole('tab',{name:'Animation',exact:true}).click();
      const animate=area.getByRole('checkbox',{name:'Native animation',exact:true});await animate.check();
      await expect.poll(async()=>Number(await preview.getAttribute('data-native-animation-count')),{timeout:90000}).toBeGreaterThan(0);
      const clipCount=Number(await preview.getAttribute('data-native-animation-count'));
      const frame=()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsAnimation??'null'));
      await expect.poll(async()=>(await frame())?.source).toBe('verified-skeletal-animation');
      const initial=await frame();expect(initial.bones).toBeGreaterThan(0);expect(initial.frames).toBeGreaterThan(1);expect(initial.samplePosition.every(Number.isFinite)).toBe(true);await expect.poll(async()=>(await frame())?.time).toBeGreaterThan(initial.time+.1);
      await area.getByRole('button',{name:'Pause model animation',exact:true}).click();await expect.poll(async()=>(await frame())?.playing).toBe(false);
      const paused=await frame();await main.waitForTimeout(150);expect((await frame()).time).toBe(paused.time);
      await main.getByRole('tab',{name:'Materials',exact:true}).click();await main.getByRole('tab',{name:'Animation',exact:true}).click();expect((await frame()).time).toBe(paused.time);
      await area.getByRole('button',{name:'Play model animation',exact:true}).click();await expect.poll(async()=>(await frame())?.time).toBeGreaterThan(paused.time);
      await main.screenshot({path:path.join(root,'native-tag-animation.png')});
      await animate.uncheck();await expect.poll(()=>canvas.evaluate(element=>element.dataset.gsAnimation??null)).toBeNull();
      expect(await canvas.evaluate(element=>element===window.c71PreviewCanvas)).toBe(true);
      report.tagAnimation={actorPath:actor.path,clips:clipCount,bones:initial.bones,source:initial.source,pausedTime:paused.time,sameCanvas:true,gameplayAccepted:false};
      step('Actual Tag Inspector plays and pauses the selected biped native skeleton/animation, then restores its static model without replacing the viewport');
}
async function nativeMachinimaCapture(opened){
 const id=opened.project.id,sourceSha=opened.project.source.sha256;
 await chooseTool(main,'Machinima');const stage=main.getByTestId('director-stage'),view=stage.locator('.world-layout'),canvas=view.locator('canvas');
 await expect(canvas).toBeVisible();await expect.poll(async()=>Number(await view.getAttribute('data-source-shaders')),{timeout:120000}).toBeGreaterThan(0);await expect.poll(()=>view.getAttribute('data-pending-materials'),{timeout:120000}).toBe('0');await expect.poll(()=>view.getAttribute('data-material-loading'),{timeout:120000}).toBe('false');await expect.poll(()=>view.getAttribute('data-reflection-loading'),{timeout:120000}).toBe('false');
 // Frame a real source subject with the existing camera-key controls. The first
 // start is hidden in player view; an outside-map overview may correctly see
 // only occluding BSP walls, which cannot prove retained subject appearance.
 const subject=opened.project.scene.filter(object=>object.kind==='Player spawn')[1];expect(subject,'A visible native player-start subject is required').toBeTruthy();
 await openDrawer(main,'Camera keys');const capture=main.getByRole('button',{name:'Capture camera key',exact:true}),keys=main.getByRole('list',{name:'Camera keyframes',exact:true});await expect(capture).toBeEnabled();await capture.click();await expect(keys.getByRole('button')).toHaveCount(1);await keys.getByRole('button').first().click();
 await openDrawer(main,'Lens & composition');
 // NumberField commits the displayed six-decimal camera precision.
 const position=subject.position.map((value,index)=>Number((value+(index===2?1.1:0)).toFixed(6))),target=subject.position.map((value,index)=>Number((value+(index===2?.3:0)).toFixed(6)));
 for(const [prefix,values] of [['Camera',position],['Target',target]])for(const [index,axis]of ['X','Y','Z'].entries()){const field=main.getByRole('spinbutton',{name:prefix+' '+axis,exact:true});await field.fill(String(values[index]));await field.press('Tab');}
 await expect.poll(()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsDirector??'null')?.position)).toEqual(position);
 await canvas.evaluate(element=>window.__captureCanvas=element);
 const shaderIds=await view.getAttribute('data-source-shader-ids');await main.evaluate(()=>{window.__GS_PROFILE__=true;performance.clearMeasures();});
 const green=main.getByRole('checkbox',{name:'Greenscreen capture',exact:true});await expect(green).not.toBeChecked();await green.check();
 await expect.poll(()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsDirector??'null')?.greenScreen)).toBe(true);
 await main.keyboard.press('Control+z');await expect(green).not.toBeChecked();await main.keyboard.press('Control+y');await expect(green).toBeChecked();
 const pixels=await canvas.evaluate(async element=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const copy=document.createElement('canvas');copy.width=element.width;copy.height=element.height;const ctx=copy.getContext('2d');ctx.drawImage(element,0,0);const data=ctx.getImageData(0,0,copy.width,copy.height).data;let green=0,colored=0;for(let i=0;i<data.length;i+=4){if(data[i]<5&&data[i+1]>250&&data[i+2]<5)green++;else if(data[i+3]>250&&Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>12)colored++;}return{green,colored,total:data.length/4,width:copy.width,height:copy.height};});
 report.machinimaCapture={stage:'native pixel check',subjectId:subject.id,position,target,pixels};await main.screenshot({path:path.join(root,'native-machinima-greenscreen.png')});
 expect(pixels.green/pixels.total).toBeGreaterThan(.5);expect(pixels.colored).toBeGreaterThan(10);
 await green.uncheck();await expect.poll(()=>canvas.evaluate(element=>JSON.parse(element.dataset.gsDirector??'null')?.greenScreen)).toBe(false);
 expect(await canvas.evaluate(element=>element===window.__captureCanvas)).toBe(true);expect(await view.getAttribute('data-source-shader-ids')).toBe(shaderIds);
 const reloads=await main.evaluate(()=>performance.getEntriesByType('measure').filter(entry=>/^spark.ipc.preview_owned_/.test(entry.name)).map(entry=>entry.name));expect(reloads).toEqual([]);
 await green.check();await openDrawer(main,'Camera keys');await expect(capture).toBeEnabled();await capture.click();await expect(keys.getByRole('button')).toHaveCount(2);await main.keyboard.press('Control+s');await expect.poll(async()=>(await state(main,id)).history?.head.dirty).toBe(false);
 const saved=(await state(main,id)).project;expect(saved.studio.machinima.greenScreen).toBe(true);expect(saved.studio.shots).toHaveLength(2);expect(saved.source.sha256).toBe(sourceSha);
 const pid=child.pid;for(const page of [...pages()].reverse())if(!page.isClosed())await close(page,'save');await waitForQaExit(child);await browser.close();await launchNative();expect(child.pid).not.toBe(pid);
 await chooseTool(main,'Map library');await main.locator('.map-card[data-project-id="'+id+'"]').click();await chooseTool(main,'Machinima');await openDrawer(main,'Lens & composition');await expect(main.getByRole('checkbox',{name:'Greenscreen capture',exact:true})).toBeChecked();await openDrawer(main,'Camera keys');
 const reopenedKeys=main.getByRole('list',{name:'Camera keyframes',exact:true});await expect(reopenedKeys.getByRole('button')).toHaveCount(2);await main.keyboard.press('Control+z');await expect(reopenedKeys.getByRole('button')).toHaveCount(1);await main.keyboard.press('Control+y');await expect(reopenedKeys.getByRole('button')).toHaveCount(2);await main.keyboard.press('Control+s');await reopenedKeys.getByRole('button').first().click();
 await expect.poll(()=>main.getByTestId('director-stage').locator('canvas').evaluate(element=>JSON.parse(element.dataset.gsDirector??'null')?.position)).toEqual(position);
 expect((await state(main,id)).project.studio.shots).toEqual(saved.studio.shots);expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(sourceSha);
 report.machinimaCapture={...report.machinimaCapture,stage:'accepted editor capture',cacheVersion:expectedCacheVersion,sourceSha256:sourceSha,sameCanvasOnToggle:true,previewReloadsOnToggle:reloads.length,fullProcessRestart:true,cameraKeyUndoRedoSaveReopen:true,editorCaptureOnly:true,nativeGameCameraAccepted:false};
 step('Actual native source supports greenscreen capture with retained subject materials, editor camera keys, Undo/Redo, Save and full-process restart',report.machinimaCapture);
}
async function reviewNativeScene(id,label,requireNormalExit=false,receipt=report.logicRoundTrip){
      // Explicit, bounded operator review of the existing installed-tool UI.
      // Process launch/exit never asserts game loading or trigger traversal.
      const testScene=main.locator('.runtime-dock').getByRole('button',{name:/^Test Scene/});
      // The dock resolves real source/tool readiness asynchronously on reopen.
      // A setup action remains clickable to explain missing prerequisites.
      await expect(testScene).toContainText('Ready');await testScene.click();
      const dialog=main.getByRole('dialog',{name:'Open Standalone scene test',exact:true});await expect(dialog).toBeVisible();
      await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Open tool',exact:true}).click();
      let game;await expect.poll(async()=>{game=(await invoke(main,'runtime_tool_processes')).find(p=>p.projectId===id&&p.actionId==='testScene');return !!game;}).toBe(true);
      const trial={label,projectId:id,processId:game.processId,executable:game.executable,executableSha256:game.executableSha256,tagsDirectory:game.tagsDirectory,gameLoaded:null,gameplayVerified:false,startedAt:new Date().toISOString()};
      await fs.writeFile(path.join(root,`logic-${label}-game-review.json`),JSON.stringify(trial,null,2),{flag:'wx'});console.log('NATIVE_GAME_REVIEW',JSON.stringify(trial));
      await expect.poll(async()=>{game=(await invoke(main,'runtime_tool_processes')).find(p=>p.processId===trial.processId);return game?.status;},{timeout:180000,intervals:[1000,2500]}).not.toBe('running');
      const diagnostics=[];
      for(const name of ['debug.txt','reports/debug.txt']){
        const file=path.join(path.dirname(trial.tagsDirectory),name),info=await fs.lstat(file).catch(()=>null);
        if(!info?.isFile()||info.isSymbolicLink()||info.size>4*1024**2)continue;
        const bytes=await fs.readFile(file);diagnostics.push({file:name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),tail:bytes.subarray(-65536).toString('utf8')});
      }
      // Preserve the actual failed exit and bounded native diagnostics before
      // disposal too. A failed game must never leave only a launch receipt.
      const result={...trial,status:game?.status??'unknown',exitCode:game?.exitCode??null,closedAt:new Date().toISOString(),diagnostics};
      // Retain the actual native failure before asserting; a rejected exit
      // must not throw away the diagnostics we just collected.
      if(label==='control')receipt.controlTrial=result;
      else receipt.standaloneProcessTrial=result;
      if(requireNormalExit)expect(game?.exitCode,'Close the observed game normally; a process exit is not gameplay acceptance').toBe(0);
      step(`Installed Standalone ${label} process observed; scene loading and gameplay require separate visual evidence`,result);return result;
}
try{
  await physicalSample('before-launch');
  await launchNative();
  const boot=await invoke(main,'bootstrap');await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
  if(launchOnly){expect(path.resolve(boot.dataDirectory)).toBe(path.join(root,'library'));await expect(main.locator('#root')).not.toBeEmpty();step('Actual embedded app starts with its isolated library and no mocked IPC',{url:main.url()});}
  if(process.env.SPARK_LIFECYCLE_JOINED_MATERIALS==='1'){
    const baseFile=process.env.SPARK_QA_MEGAWORLD_BASE,donorFile=process.env.SPARK_QA_MEGAWORLD_DONOR;
    const compile=process.env.SPARK_QA_MEGAWORLD_COMPILE==='1';
    const target=process.env.SPARK_QA_MEGAWORLD_TARGET;
    if(!launchOnly||logicOnly||!baseFile||!donorFile||(compile?
        process.env.SPARK_LIFECYCLE_JOINED_PAINT!=='1'||target!=='chupathingyCe'||!invaderDirectory||nativeMap!==baseFile||
        process.env.SPARK_LOGIC_TAGS!==path.join(root,'assembly-base-tags')||!process.env.SPARK_LOGIC_KIT:!!target))
      throw Error('Use an isolated joined preview or the installed CE terrain build profile');
    report.scope='native-ce-joined-materials';
    const {nativeMegaWorldCreation,nativeConnectionControl,verifyJoinedMaterialOwners}=await import('./native-logic-roundtrip.mjs');
    const call=(command,args)=>invoke(main,command,args);
    const gameRoot=path.dirname(path.dirname(baseFile));
    if(process.env.SPARK_QA_JOINED_WALK==='1')await registerCePlaytest(process.env.SPARK_LIFECYCLE_FORERUNNER,'forerunner.exe','landing-review');
    else await call('register_runtime',{registration:{id:crypto.randomUUID(),runtimeId:'haloCustomEdition',root:gameRoot,
      executable:path.join(gameRoot,'haloce.exe'),dataRoot:gameRoot,version:null,networkVersion:null}});
    await main.reload();
    // Keep this profile separate from the full cross-runtime build suite.
    const receipt=report.joinedMaterialCreation={};
    main=await nativeMegaWorldCreation({page:main,call,receipt,expect,baseFile,donorFile,root,run:runOwned,invader:invaderDirectory});
    const {project:world}=await call('open_project',{id:receipt.projectId});
    expect(world.bspAssembly).toEqual(receipt.plan);
    await (await nativeConnectionControl(main,'button','Preview joined seam & clearance')).click();
    const construction=main.getByRole('region',{name:'Construction panel',exact:true});
    await expect(construction.locator('.bsp-assembly')).toContainText(
      world.bspAssembly.terrainSeam ? 'Road preview checked from side to side' : 'Source clearance checked at',{timeout:45000});
    step('Reopened the joined terrain and checked road clearance', {projectId:world.id});
    await expect(main.getByTestId('assembly-source-status')).toHaveAttribute('data-joined-triangles',/^[1-9]\d*$/);
    await construction.getByRole('button',{name:'Close Construction',exact:true}).click();
    await expect(construction).toBeHidden();
    expect(world.bspAssembly.terrainSeam).toBeTruthy();
    if(process.env.SPARK_LIFECYCLE_JOINED_PAINT==='1'){
      const paint=await verifyJoinedMaterialOwners({page:main,world,call,expect,paint:true});
      await main.reload();
      await main.getByRole('button',{name:'Close new map',exact:true}).click();
      await main.locator('.map-card').filter({has:main.getByRole('heading',{name:world.title,exact:true})}).click();
      await chooseTool(main,'Level editor');
      await expect(main.getByTestId('assembly-source-status')).toHaveAttribute('data-joined-triangles',/^[1-9]\d*$/,{timeout:45000});
      const reopened=(await call('open_project',{id:world.id})).project.bspAssembly;
      expect(reopened.terrainSeam.donorShaderPath).toBe(paint.after);
      report.crossingPaint={...paint,reopened:true};
      step('Changed the imported ground projection, applied, saved, undid, redid and reopened',report.crossingPaint);
      if(compile){
        const {verifyPaintedCrossing}=await import('./native-logic-roundtrip.mjs');
        report.crossingBuild=await verifyPaintedCrossing({page:main,call,world,root,receipt,paint,run:runOwned,invader:invaderDirectory,expect});
        step('Compiled the CE crossing and checked both native terrain textures, collision surfaces and route clearance',report.crossingBuild);
        if(process.env.SPARK_QA_JOINED_PLAY==='1'){
          const current=(await call('open_project',{id:world.id})).project;
          const build=current.builds.findLast(b=>b.status==='validated'&&b.sha256===report.crossingBuild.sha256);
          if(process.env.SPARK_QA_JOINED_WALK==='1'){
            const shared={};
            report.crossingPlay=await playFromLanding(build,current,report.crossingBuild,shared);
            step('Started the selected landing without rebuilding and walked its private map copy out and back',report.crossingPlay);
            if(process.env.SPARK_QA_JOINED_DRIVE==='1'){
              console.log('Walking evidence',JSON.stringify(report.crossingPlay));
              report.crossingDrive=await playFromLanding(build,current,report.crossingBuild,shared,true);
              step('Reused the same build, boarded the private Warthog and drove out and back',report.crossingDrive);
            }
          }else{
            report.crossingPlay=await playPaintedCrossing(build,report.crossingBuild);
            step('Forerunner rendered the rebuilt CE map and advanced with a living player',report.crossingPlay);
          }
        }
      }
    }else{
      report.joinedMaterials=await verifyJoinedMaterialOwners({page:main,world,call,expect});
      await expect(construction).toBeHidden();
      const source=main.getByTestId('assembly-material-source');
      await source.getByRole('button',{name:'Open source material',exact:true}).click();
      const chosenTag=main.locator('.tag-row.selected:visible');
      await expect(chosenTag).toHaveAttribute('aria-pressed','true',{timeout:45000});
      const pathShown=(await chosenTag.getAttribute('title')).replaceAll('\\','/').toLowerCase();
      expect(pathShown).toBe(report.joinedMaterials.donor.path);
      report.joinedMaterials.sourceTag=pathShown;
      expect((await call('open_project',{id:world.id})).project.bspAssembly).toEqual(receipt.plan);
      step('Material Lens identified the same shader ID in Timberland and Sidewinder by source after reopening the joined world',report.joinedMaterials);
    }
  }




  if(process.env.SPARK_LIFECYCLE_FULLSCREEN_DRAWERS==='1'){
    if(!launchOnly||!nativeMap)throw Error('Use an isolated launch and an owned map');
    report.scope='fullscreen-drawers';
    const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(main,'Level editor');
    await expect(main.getByTestId('viewport')).toBeVisible();
    if(process.env.SPARK_LIFECYCLE_VERIFY_VIEWPORT==='1'){
      const label=await main.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
      const size=width=>invoke(main,'plugin:window|set_size',{label,value:{Logical:{width,height:width===3840?2160:800}}});
      const loaded=()=>expect(main.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"]:visible')).toBeVisible();
      await loaded();
      for(const width of [900,1280,1920,2560,3440,3840,1280]){
        await size(width);
        await expect.poll(async()=>Math.abs((await invoke(main,'plugin:window|inner_size',{label})).width/
          await invoke(main,'plugin:window|scale_factor',{label})-width)).toBeLessThan(3);
        await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
        const metrics=await main.getByTestId('viewport').evaluate(el=>{
          const rect=el.getBoundingClientRect();
          return {width:innerWidth,height:innerHeight,viewport:Math.round(rect.width),overflow:document.documentElement.scrollWidth-innerWidth};
        });
        console.log('Window',width,metrics);
        expect(metrics.viewport).toBeGreaterThan(metrics.width*.35);
        expect(metrics.overflow).toBeLessThanOrEqual(1);
      }
      const outliner=main.getByRole('region',{name:'Objects panel',exact:true});
      if(!await outliner.isVisible())await openDrawer(main,'Objects');
      const object=outliner.locator('.object-row .object-name:visible').first();
      if(!await object.isVisible())await outliner.locator('details:has(.object-row) > summary').first().click();
      await object.click();
      if(!await panel(main).isVisible())await openDrawer(main,'Inspector');
      const inspect=panel(main);
      await inspect.getByRole('tab',{name:'Details',exact:true}).click();
      await inspect.getByLabel('Inspector drawer options',{exact:true}).click();
      const mipData=main.locator('canvas[data-gs-original-mips]:visible').first();
      await expect.poll(async()=>JSON.parse(await mipData.getAttribute('data-gs-original-mips')??'[]').some(m=>m.levels>1&&!m.generated)).toBe(true);
      console.log('Viewport mip chains',await mipData.getAttribute('data-gs-original-mips'));
      await inspect.getByLabel('Inspector size',{exact:true}).fill('379');
      await inspect.getByLabel('Collapse empty Details when docked').check();
      await inspect.getByLabel('Inspector drawer options',{exact:true}).click();
      await main.getByRole('button',{name:'Deselect object',exact:true}).click();
      await expect(inspect).toBeHidden();
      await object.click();
      await expect(inspect).toBeVisible();
      step('Docked Inspector collapses on deselection and restores with the next object');
      const thumbnails=main.locator('.library-asset-preview img');
      const library=main.locator('.viewport-asset-library:visible');
      if(!await library.isVisible())await openDrawer(main,'Asset Library');
      await expect(thumbnails.first()).toBeVisible();
      const saved=()=>main.evaluate(async()=>{
        const db=await new Promise((resolve,reject)=>{
          const request=indexedDB.open('spark-model-previews');
          request.onsuccess=()=>resolve(request.result);
          request.onerror=()=>reject(request.error);
        });
        try{
          if(!db.objectStoreNames.contains('cards'))return 0;
          return await new Promise(resolve=>{
            const request=db.transaction('cards').objectStore('cards').count();
            request.onsuccess=()=>resolve(request.result);
          });
        }finally{db.close();}
      });
      await expect.poll(saved,{timeout:12000}).toBeGreaterThan(0);
      console.log('Cached thumbnails',await saved());
      await main.reload();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
      await chooseTool(main,'Level editor');
      await loaded();
      if(!await library.isVisible())await openDrawer(main,'Asset Library');
      await expect(main.locator('.library-asset-preview[data-preview-source="disk"] img').first()).toBeVisible();
      step('Persistent model thumbnail hit after reopening the source');
      if(!await inspect.isVisible())await openDrawer(main,'Inspector');
      await inspect.getByLabel('Inspector drawer options',{exact:true}).click();
      await expect(inspect.getByLabel('Inspector size',{exact:true})).toHaveValue('379');
      await expect(inspect.getByLabel('Collapse empty Details when docked')).toBeChecked();
      await inspect.getByLabel('Inspector drawer options',{exact:true}).click();
      step('Original shader mip chains, saved Inspector width and collapse preference');
    }
    const mapFirst=process.env.SPARK_LIFECYCLE_MAP_FIRST==='1';
    const toggleMap=async()=>{
      await main.getByLabel('View and window options',{exact:true}).click();
      await main.getByRole('button',{name:'Map first',exact:true}).click();
    };
    const viewport=main.getByTestId('viewport');
    const widthOfMap=async()=>Math.round((await viewport.boundingBox()).width);
    let wide=0;
    if(mapFirst){
      await expect(main.getByRole('region',{name:'Objects panel',exact:true})).toBeVisible();
      const original=await widthOfMap();
      await toggleMap();
      await expect(main.locator('.gs-workspace-panel:visible')).toHaveCount(0);
      await expect.poll(widthOfMap).toBeGreaterThan(original+100);
      wide=await widthOfMap();
      console.log('Map first viewport width',original,wide);
      const shelf=main.getByRole('button',{name:'Asset Library',exact:true});
      await shelf.click();
      await expect(shelf).toHaveAttribute('aria-expanded','true');
      await main.keyboard.press('Escape');
      await expect(shelf).toHaveAttribute('aria-expanded','false');
    }
    for(const name of ['Objects','Inspector']){
      const drawer=main.getByRole('region',{name:name+' panel',exact:true});
      if(!await drawer.isVisible())await openDrawer(main,name);
      if(mapFirst)await expect.poll(widthOfMap).toBe(wide);
      await main.keyboard.press('F11');
      await expect(main.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
      const handle=drawer.locator('.gs-panel-drag');
      await expect(handle).toBeVisible();
      const before=new Set(pages()),box=await handle.boundingBox();
      const width=await main.evaluate(()=>innerWidth);
      await main.mouse.move(box.x+box.width/2,box.y+box.height/2);
      await main.mouse.down();
      await main.mouse.move(name==='Objects'?4:width-4,210,{steps:14});
      await main.mouse.up();
      const childPage=await nextPage(before);
      const detached=childPage.locator('.gs-workspace-panel[data-detached="true"]:visible');
      await expect(detached).toHaveCount(1);
      await expect(drawer).toBeHidden();
      const label=await childPage.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
      await invoke(childPage,'plugin:window|set_size',{label,value:{Logical:{width:400,height:650}}});
      // The desktop profile scales WebView CSS pixels independently of logical window size.
      await expect.poll(async()=>(await invoke(childPage,'plugin:window|inner_size',{label})).width /
        await invoke(childPage,'plugin:window|scale_factor',{label})).toBeLessThanOrEqual(402);
      const back=childPage.getByRole('button',{name:'Return panel to workspace',exact:true});
      const title=await childPage.locator('.gs-workspace-window-title').boundingBox();
      if(title)expect(title.x+title.width).toBeLessThanOrEqual((await back.boundingBox()).x);
      await back.click();
      await expect.poll(()=>childPage.isClosed()).toBe(true);
      await expect(drawer).toBeVisible();
      if(await main.locator('html').getAttribute('data-gs-fullscreen')==='true')await main.keyboard.press('F11');
      await expect(main.locator('html')).not.toHaveAttribute('data-gs-fullscreen','true');
      step('Native fullscreen tear-off, narrow header and return',name);
    }
    if(mapFirst){
      await toggleMap();
      await expect.poll(widthOfMap).toBeLessThan(wide-100);
      step('Map first overlays and normal dock restoration');
    }
  }
  else if(assetReuse){
    if(!launchOnly||!nativeMap||!invaderDirectory||!process.env.SPARK_LOGIC_TAGS||!process.env.SPARK_QA_SHARED_MAP_FORERUNNER)
      throw Error('Three-map acceptance requires the owned CE source profile, the Invader directory and the reviewed Forerunner runtime');
    const {nativeThreeMapAssetReuse}=await import('./native-logic-roundtrip.mjs');
    const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const reopen=async(library='library',profile='webview')=>{
      await close(main,'save');await waitForQaExit(child);await browser.close();
      await launchNative(library,profile);
      return main;
    };
    const tags=await assertQaOutputPath(path.resolve(process.env.SPARK_LOGIC_TAGS),{reservationBytes:0});
    report.threeMap={stage:'open the disposable destination'};
    const authored=await nativeThreeMapAssetReuse({page:main,root,tags,cache:path.resolve(nativeMap),invader:path.resolve(invaderDirectory),call:(command,args)=>invoke(main,command,args),record:report.threeMap,expect,run:runOwned,scratch:finishStorage.createScratch,reopen});
    step('Three donor maps passed native placement and CE compilation',report.threeMap);

    report.threeMap.stage='share the validated build';
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+authored.projectId+'"]').click();
    await chooseTool(main,'Online');
    await main.getByRole('button',{name:'Browse games',exact:true}).click();
    await main.getByRole('button',{name:'Share this project’s build',exact:true}).click();
    const share=main.locator('section.map-export');
    const exportRuntime=share.getByRole('combobox',{name:'Map export runtime',exact:true});
    await exportRuntime.selectOption('openCe');
    await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
    const result=share.locator('code').filter({hasText:/\.zip$/});
    await expect(result).toBeVisible({timeout:120000});
    const zip=(await result.innerText()).trim();
    const archiveSha=await hash(zip);
    await finishStorage.createScratch('guest-library');await finishStorage.createScratch('guest-webview');
    await reopen('guest-library','guest-webview');
    const guestBoot=await invoke(main,'bootstrap');
    await invoke(main,'save_settings',{settings:{...guestBoot.settings,onboardingCompleted:true,preferredHalo:'openCe'}});
    const [received]=await invoke(main,'import_paths',{paths:[zip]});
    expect(received.project.id).not.toBe(authored.projectId);
    expect(received.inspection.sha256).toBe(authored.build.sha256);
    expect(received.inspection.header.version).toBe(609);
    const delivery=await finishStorage.createScratch('verified-share');
    const retained=path.join(delivery,path.basename(zip));
    await fs.copyFile(zip,retained,fs.constants.COPYFILE_EXCL);
    expect(await hash(retained)).toBe(archiveSha);
    await finishStorage.retain(retained,'Owner-requested local ZIP of the validated three-donor CE authoring project');
    Object.assign(report.threeMap,{archive:retained,archiveSha256:archiveSha,recipientHashMatched:true});

    report.threeMap.stage='install the recipient ZIP in a private runtime';
    const runtime=await finishStorage.createScratch('asset-runtime');
    const engine=path.resolve(process.env.SPARK_QA_SHARED_MAP_FORERUNNER),runtimeInputs=['halo.exe','SDL3.dll','openxr_loader.dll','maps/ui.map'];
    await fs.mkdir(path.join(runtime,'maps'));
    const inputHashes=await Promise.all(runtimeInputs.map(file=>hash(path.join(engine,file))));
    for(const [index,file] of runtimeInputs.entries()){
      await fs.copyFile(path.join(engine,file),path.join(runtime,file),fs.constants.COPYFILE_EXCL);
      expect(await hash(path.join(runtime,file))).toBe(inputHashes[index]);
    }
    const ce=path.dirname(path.dirname(authored.cache));
    const ceRegistration={id:'three-map-ce-banks',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null};
    const runtimeRegistration={id:'three-map-forerunner',runtimeId:'openCe',root:runtime,executable:path.join(runtime,'halo.exe'),dataRoot:runtime,version:null,networkVersion:null};
    await invoke(main,'register_runtime',{registration:ceRegistration});
    await invoke(main,'register_runtime',{registration:runtimeRegistration});
    const companion=await invoke(main,'inspect_companion_runtime',{registrationId:runtimeRegistration.id,expectedExecutableSha256:inputHashes[0]});
    await invoke(main,'register_runtime',{registration:{...runtimeRegistration,reviewedCompanion:{executableSha256:companion.executableSha256,dependencySha256:companion.dependencySha256,capabilities:companion.capabilities}}});
    const installArgs={runtimeId:'openCe',projectId:received.project.id,expectedSha256:authored.build.sha256,launch:false};
    await invoke(main,'install_shared_multiplayer_map',installArgs);
    const basename=received.inspection.header.name;
    const installed=path.join(runtime,'maps_ce',basename+'.map');
    expect(await hash(installed)).toBe(authored.build.sha256);
    expect((await invoke(main,'install_shared_multiplayer_map',installArgs)).reused).toBe(true);
    const captures=path.join(runtime,'captures'),saves=path.join(runtime,'saves');
    await fs.mkdir(captures);await fs.mkdir(saves);
    report.threeMap.stage='render and simulate the received map in Forerunner';
    await finishStorage.beginRendering?.('playback');
    const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('HALO_'))),
      HALO_DATA_ROOT:runtime,HALO_SAVE_ROOT:saves,HALO_HIDDEN_WINDOW:'1',HALO_EXIT_AFTER:'28',
      HALO_NULL_RENDERER:'0',HALO_MAX_FPS:'30',HALO_NO_VSYNC:'1',HALO_NO_AUDIO:'1',
      HALO_DISPLAY_MODE:'windowed',HALO_WINDOW_SIZE:'640x480',HALO_FULLSCREEN:'0',
      HALO_MAP_TORRENTS:'0',HALO_MAP_DHT:'0',HALO_USAGE_STATS:'0',HALO_NET_REPORT_GAMES:'0',
      HALO_NET_REPORT_HOSTED:'0',HALO_NET_REPORT_EVENTS:'0',HALO_NET_PROTOCOL:'opence',HALO_NET_ONLINE:'0',
      HALO_NET_PUBLIC_LOBBY:'0',HALO_NET_ALLOW_UPNP:'0',HALO_NET_ADDRESS:'127.0.0.236',HALO_NET_BROADCAST:'127.0.0.237',
      HALO_NET_JOIN_FROM_CLIPBOARD:'0',HALO_UPDATE_ANSWER:'never',HALO_CRASH_REPORTS:'no',
      HALO_NETWORK_TEST:'local:'+basename+'@ce:slayer',HALO_NETWORK_TEST_START:'4',HALO_VIRTUAL_GAMEPADS:'1',
      HALO_TEST_INPUT:'bot:7',HALO_NETWORK_TEST_ITEMS:'2',HALO_SCREENSHOT_DIR:captures,HALO_SCREENSHOT_EVERY:'90',HALO_SCREENSHOT_LIMIT:'6'};
    const play=await runOwned(runtimeRegistration.executable,[],{cwd:runtime,env,windowsHide:true,maxBuffer:4*1024**2,timeout:60000});
    const log=await fs.readFile(path.join(saves,'logs','debug.txt'),'utf8').catch(()=>play.stdout);
    const ticks=log.split(/\r?\n/).filter(line=>/network test: tick .+player 0:/.test(line));
    expect(ticks.length).toBeGreaterThan(2);
    const pistolPath=report.threeMap.imports.find(entry=>entry.class==='weap').binding.nativePath.replaceAll('\\','/').toLowerCase();
    const pistolInPlay=log.split(/\r?\n/).find(line=>line.includes('network test: item ')&&line.replaceAll('\\','/').toLowerCase().endsWith(' '+pistolPath));
    expect(pistolInPlay,'Forerunner spawned the exact pistol imported through the clipboard').toBeTruthy();
    report.threeMap.clipboardPistolInPlay=pistolInPlay.trim();
    const frames=(await fs.readdir(captures)).filter(file=>/\.(bmp|png)$/i.test(file)).sort();
    expect(frames.length).toBeGreaterThan(1);
    const frame=path.join(root,'three-map-forerunner-'+frames.at(-1));
    await fs.copyFile(path.join(captures,frames.at(-1)),frame,fs.constants.COPYFILE_EXCL);
    expect(await hash(installed)).toBe(authored.build.sha256);
    expect(await Promise.all(runtimeInputs.map(file=>hash(path.join(engine,file))))).toEqual(inputHashes);
    Object.assign(report.threeMap,{stage:'verified',runtimeSha256:inputHashes[0],localSimulationTicks:ticks.slice(-3),frame,frameSha256:await hash(frame)});
    step('The verified ZIP imports in a fresh Spark library and its exact CE cache runs in an offline Forerunner match',report.threeMap);
  }

  else if(process.env.SPARK_MCC_RENAME_TAGS){
    const runtime=process.env.SPARK_CE_MCC_PLAY;
    const convert=!!runtime||!!process.env.SPARK_CE_MCC_OUTPUT;
    report.scope=runtime?'ce-mcc-play':convert?'ce-mcc-weapon':'mcc-tag-rename';
    const tags=await assertQaOutputPath(process.env.SPARK_MCC_RENAME_TAGS,{reservationBytes:0});
    const file=process.env.SPARK_MCC_SPAWN_COPY;
    const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    if(runtime)await reviewRuntime({id:'converted-review',runtimeId:'openCe',root:runtime,
      executable:path.join(runtime,'forerunner.exe'),dataRoot:runtime,version:null,networkVersion:null});
    const original=await digest(file),normalized=t=>t.path.replaceAll('\\','/').toLowerCase();
    await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,
      ...(convert?{resourceDirectory:path.dirname(file),preferredHalo:'mccSteam'}:{}),
      hekDirectory:process.env.SPARK_MCC_RENAME_KIT,hekTagsDirectory:tags,hekFlavor:'h1aEk',invaderDirectory:path.resolve('tools/invader')}});
    const [opened]=await invoke(main,'import_paths',{paths:[file]});
    expect(opened.inspection.header.version).toBe(convert?609:13);
    expect(opened.inspection.sha256).toBe(original);
    const id=opened.project.id,from=convert?'weapons/rocket launcher/rocket launcher':'weapons/pistol/pistol';
    const to=convert?'spark/custom_names/field launcher':'spark/custom_names/field pistol';
    const pistol=opened.inspection.tags.find(t=>t.class==='weap'&&normalized(t)===from);
    expect(pistol).toBeDefined();
    const owners=opened.inspection.tags.filter(t=>t.references.some(r=>r.targetId===pistol.id));
    expect(owners.length).toBeGreaterThan(0);
    const plan=[{sourceTagId:pistol.id,path:to}];
    const reopen=async()=>{
      await main.reload();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(main,'Tag editor');
      await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
      await main.locator('.tag-row:visible').filter({has:main.locator('strong',{hasText:convert?/^(rocket launcher|field launcher)$/i:/^(field )?pistol$/i})}).click();
    };
    await reopen();
    const panel=main.locator('.tag-detail .tag-rename-panel');
    if(!await panel.evaluate(node=>node.open))await panel.locator('summary').click();
    await panel.getByRole('textbox',{name:'New tag name or path',exact:true}).fill(to);
    await panel.getByRole('button',{name:'Apply',exact:true}).click();
    for(const [key,want] of [['',plan],['Control+z',[]],['Control+y',plan]]){
      if(key)await main.keyboard.press(key);
      await expect(panel.locator('summary')).toHaveText(want.length?'Rename pending':'Rename tag');
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.tagRenames??[]).toEqual(want);
    }
    await reopen();
    await expect(panel.locator('summary')).toHaveText('Rename pending');
    step('Tag editor rename survived Save, Undo, Redo and reopening');
    await chooseTool(main,'Build & playtest');
    if(convert){
      await main.getByLabel('Use MCC multiplayer UI dependencies',{exact:true}).check();
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.conversionProfile).toBe('mcc-multiplayer-ui');
      if(runtime){
        const bar=main.getByRole('region',{name:'Forerunner private playtest'});
        await expect(bar.getByRole('button',{name:'Play MCC build',exact:true})).toBeDisabled({timeout:20000});
        await expect(bar.getByRole('button',{name:'Play',exact:true})).toHaveCount(0);
      }
    }
    const action=main.getByRole('button',{name:/^(Convert map to MCC|Save & convert to MCC)$/i});
    try{await expect(action).toBeEnabled({timeout:25000});}
    catch(error){console.log((await main.locator('body').innerText()).slice(0,1300));throw error;}
    await action.click();
    let build;
    await expect.poll(async()=>{
      build=(await invoke(main,'project_build_history',{id})).builds.at(-1);
      if(build&&['blocked','failed','cancelled'].includes(build.status))throw Error(build.message);
      return build?.status;
    },{timeout:240000,intervals:[1000,2000]}).toBe('validated');
    const proof=JSON.parse(await fs.readFile(path.join(root,'library/jobs',build.id,'tag-renames.json'),'utf8'));
    expect(proof).toMatchObject({unrelatedHashesVerified:true,exposedFieldsVerified:true});
    const result=await invoke(main,'open_built_map',{projectId:id,buildId:build.id});
    expect(result.inspection.sha256).toBe(build.sha256);
    expect(result.inspection.header.version).toBe(13);
    expect(await digest(build.output)).toBe(build.sha256);
    expect(build.sha256).not.toBe(original);
    const weapons=result.inspection.tags.filter(t=>t.class==='weap');
    expect(weapons.some(t=>normalized(t)===from)).toBe(false);
    const changed=weapons.filter(t=>normalized(t)===to);
    expect(changed).toHaveLength(1);
    for(const owner of owners){
      const match=result.inspection.tags.find(t=>t.class===owner.class&&normalized(t)===normalized(owner));
      expect(match?.references.some(r=>r.targetId===changed[0].id),owner.path).toBe(true);
    }
    expect(await digest(opened.project.source.preservedPath)).toBe(original);
    report.rename={original,from,to,owners:owners.map(normalized),proof,copy:build.sha256,verified:true};
    if(convert){
      const manifest=JSON.parse(await fs.readFile(path.join(root,'library/jobs',build.id,'conversion-manifest.json'),'utf8'));
      expect(manifest).toMatchObject({sourceSha256:original,sourcePreserved:true,profile:'mcc-multiplayer-ui'});
      const ui=manifest.changes.find(c=>c.field==='MCC multiplayer UI dependency root');
      expect(ui?.afterSha256).toMatch(/^[0-9a-f]{64}$/);
      if(runtime){
        const bar=main.getByRole('region',{name:'Forerunner private playtest'});
        const play=bar.getByRole('button',{name:'Play MCC build',exact:true});
        const status=()=>invoke(main,'runtime_rebuild_status');
        const history=async()=>(await invoke(main,'project_build_history',{id})).builds.map(b=>b.id);
        const before=await history();
        try{
          await expect(play).toBeEnabled({timeout:25000});
          await expect(bar).toContainText(build.sha256.slice(0,8));
          await expect(bar.getByRole('combobox',{name:'Private match game type'})).toHaveCount(0);
          await expect(bar.getByRole('combobox',{name:'Forerunner preview renderer'})).toBeEnabled();
          await play.click();
          let running;
          await expect.poll(async()=>{
            const alert=bar.locator('.forge-play-status[role="alert"]');
            if(await alert.count())throw Error(await alert.innerText());
            running=await status();
            if(running?.error||running?.phase==='failed')throw Error(running.error||running.detail);
            return running?.phase==='running'&&!!running.gameSha256;
          },{timeout:75000,intervals:[750,1200]}).toBe(true);
          expect(running).toMatchObject({projectId:id,compiledBuildId:build.id,compiledSha256:build.sha256,
            gameBuildId:build.id,gameSha256:build.sha256,localMatch:true,localPair:false,stagedMap:'bloodgulch'});
          const engine=running.engineSha256['engine/forerunner.exe'];
          expect(engine).toBe(process.env.SPARK_QA_EXPECTED_RUNTIME);
          await bar.getByRole('button',{name:'Stop playtest',exact:true}).click({timeout:10000});
          await expect.poll(status,{timeout:20000}).toMatchObject({id:running.id,phase:'stopped',processId:null});
          expect(await history()).toEqual(before);
          expect(await digest(build.output)).toBe(build.sha256);
          report.rename.play={runtime:engine,game:running.gameSha256,buildId:build.id,detail:running.detail,stopped:true};
        }catch(error){
          console.log('Converted playtest',await bar.innerText({timeout:1500}).catch(()=>''),(await status().catch(()=>null))?.detail);
          throw error;
        }finally{
          const still=await status().catch(()=>null);
          if(still?.projectId===id&&!['failed','stopped'].includes(still.phase))
            await invoke(main,'runtime_rebuild_stop',{sessionId:still.id});
        }
      }else{
        const map=await assertQaOutputPath(path.join(process.env.SPARK_CE_MCC_OUTPUT,'bloodgulch.map'),{reservationBytes:0});
        await fs.copyFile(build.output,map,fs.constants.COPYFILE_EXCL);
        expect(await digest(map)).toBe(build.sha256);
      }
      report.rename.conversion={ui,compiler:manifest.compilerSha256};
    }
  }
  else if(process.env.SPARK_QA_TOOL_FINDINGS==='1'&&process.env.SPARK_MCC_SPAWN_COPY){
    report.scope='mcc-tool-findings';
    const profile=JSON.parse(await fs.readFile('docs/fixtures/c37-baboon-profile.json','utf8'));
    const folder=path.resolve(process.env.SPARK_QA_BABOON||'tools/baboon-v0.3.2/baboon-windows-x86_64');
    const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const exe=path.join(folder,'Baboon.exe'),schemaDir=path.join(folder,'definitions','haloce_mcc');
    const definitions=async()=>{
      const names=(await fs.readdir(schemaDir)).filter(n=>n.endsWith('.json')).sort();
      const sum=crypto.createHash('sha256');
      for(const name of names)sum.update('definitions/haloce_mcc/'+name+'\0'+await digest(path.join(schemaDir,name))+'\n');
      return {fileCount:names.length,sha256:sum.digest('hex')};
    };
    expect(await digest(exe)).toBe(profile.exeSha256);
    const set=await definitions();
    expect(set).toEqual(profile.definitionSets.haloce_mcc);
    // Register only in the isolated library. No third-party process is launched.
    const installed=await invoke(main,'baboon_register',{directory:folder});
    expect(installed).toMatchObject({version:profile.version,executableSha256:profile.exeSha256,definitionsSha256:set.sha256});
    await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,preferredHalo:'mccSteam',autoBuild:false}});
    const [opened]=await invoke(main,'import_paths',{paths:[process.env.SPARK_MCC_SPAWN_COPY]});
    expect(opened.inspection.header.version).toBe(13);
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await main.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
    const tools=main.locator('.baboon-tools:visible');
    const expand=async locator=>{
      await expect(locator).toBeVisible();
      if(!await locator.evaluate(e=>e.open))await locator.locator(':scope > summary').click();
    };
    await expand(tools);
    await expect(tools.locator(':scope > summary')).toContainText('Verified '+profile.version);
    const detail=tools.locator('details').filter({has:main.locator('summary',{hasText:'Compatibility and recovery details'})});
    await expand(detail);
    await expect(detail.getByText(profile.exeSha256,{exact:true})).toBeVisible();
    await expect(detail.getByText(set.sha256,{exact:true})).toBeVisible();
    const findings=detail.locator('.tool-findings');
    await expand(findings);
    await expect(findings).toContainText('Unidentified writes remain unknown');
    const rows=findings.locator('section');
    const cases=[['Baboon · '+profile.version,'0.1 to 0.5'],['Invader · 0.55.0.r4134.33518109','201 binary bytes'],
      ['Edition-specific preservation warning','does not identify a defective Sapien version'],['Eschaton · Not supplied','unverified cause']];
    for(const [name,proof] of cases){
      const row=rows.filter({has:main.locator('strong',{hasText:name})});
      await expect(row).toHaveCount(1);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport();
      await expect(row).toContainText(proof);
      await expect(row.locator('small')).toBeVisible();
    }
    expect(await definitions()).toEqual(set);
    expect(await digest(exe)).toBe(profile.exeSha256);
    report.toolFindings={map:opened.inspection.sha256,editor:profile.exeSha256,set,checked:cases.length,shown:await rows.count()};
  }
  else if(process.env.SPARK_MCC_SPAWN_COPY){
    report.scope='mcc-spawn-copy';
    const {editVehicleModes,editMapPickup,verifyCompiledVehicleModes,verifyCopiedPickup}=await import('../tests/ui/helpers/cePlacements.ts');
    const file=process.env.SPARK_MCC_SPAWN_COPY;
    const digest=async path=>crypto.createHash('sha256').update(await fs.readFile(path)).digest('hex');
    const original=await digest(file);
    const [opened]=await invoke(main,'import_paths',{paths:[file]});
    expect(opened.inspection.header.version).toBe(13);
    expect(opened.inspection.sha256).toBe(original);
    let id=opened.project.id;
    const reopen=async()=>{
      await main.reload();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+id+'"]').click();
    };
    await reopen();
    const vehicle=await editVehicleModes(main,opened);
    const pickup=await editMapPickup(main,opened);
    const saved=(await invoke(main,'open_project',{id})).project.tagEdits;
    expect(saved).toContainEqual({tagId:vehicle.tagId,fieldKey:vehicle.fieldKey,value:vehicle.mask});
    expect(saved).toContainEqual({tagId:vehicle.tagId,fieldKey:'pickup-'+pickup.index+'-seconds',value:pickup.after});
    await reopen();
    expect((await invoke(main,'open_project',{id})).project.tagEdits).toEqual(saved);
    step('Reopened MCC Blood Gulch with vehicle and pickup settings');
    if(process.env.SPARK_CHECK_MCC_RECIPIENT==='1'){
      // Simulate the sender's absent installation in a detached fixture only.
      // Exercise native import, library persistence and Save a copy on the recipient.
      const sender=id;
      const params={projectId:id,knownInspectionSha256:original};
      await invoke(main,'connect_mcc_texture_resources',params);
      await invoke(main,'auto_connect_sound_resources',params);
      const snapshot=(await invoke(main,'open_project',{id:sender})).project;
      const s=snapshot.source;
      expect(s.resourceSha256['mcc-textures']).toMatch(/^[a-f0-9]{64}$/);
      expect(s.audioResources.kind).toBe('mccClassicAdpcm');
      const missing=path.join(root,'absent-sender');
      s.originalPath=path.join(missing,'bloodgulch.map');
      s.preservedPath=path.join(missing,'source.map');
      s.resourceDirectory=path.join(missing,'paks');
      s.audioResources.directory=path.join(missing,'pc');
      const descriptor=path.join(root,'relocated.gsproject');
      await fs.writeFile(descriptor,JSON.stringify(snapshot),{flag:'wx'});
      const fingerprint=await digest(descriptor);
      const [received]=await invoke(main,'import_paths',{paths:[descriptor]});
      expect(received.inspection.sha256).toBe(original);
      id=received.project.id;
      expect(id).not.toBe(sender);
      await reopen();
      const recipient=(await invoke(main,'open_project',{id})).project;
      expect(recipient.tagEdits).toEqual(saved);
      expect(recipient.source.resourceSha256).toEqual(s.resourceSha256);
      expect(recipient.source.audioResources.sha256).toEqual(s.audioResources.sha256);
      const halo=path.dirname(path.dirname(file));
      for(const [local,expected] of [[recipient.source.originalPath,file],
        [recipient.source.resourceDirectory,path.join(halo,'prebuild/paks')],
        [recipient.source.audioResources.directory,path.join(halo,'sound/pc')]])
        expect(await fs.realpath(local)).toBe(await fs.realpath(expected));
      expect(await digest(recipient.source.preservedPath)).toBe(original);
      expect(await digest(descriptor)).toBe(fingerprint);
      step('Recovered MCC map, texture packs, sound bank and edited spawn rules from a moved descriptor');
    }
    await chooseTool(main,'Build & playtest');
    const panel=main.locator('.smart-edit[data-smart-edit-project="'+id+'"]:visible').first();
    await expect(panel).toBeVisible();
    if(await panel.evaluate(node=>node instanceof HTMLDetailsElement&&!node.open))await panel.locator('summary').first().click();
    await panel.getByLabel('Smart edit runtime',{exact:true}).selectOption('mccSteam');
    await panel.getByRole('button',{name:'Review save plan',exact:true}).click();
    await expect(panel.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy');
    await panel.getByRole('button',{name:'Save validated map copy',exact:true}).click();
    await expect(panel.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready',{timeout:90000});
    const outputChoice=panel.getByLabel('Smart edit runtime',{exact:true});
    await outputChoice.selectOption('haloCustomEdition');
    await expect(panel.locator('.smart-edit-result')).toHaveCount(0);
    await outputChoice.selectOption({value:''});
    await expect(outputChoice.locator('option:checked')).toContainText('Automatic');
    await expect(panel.locator('.smart-edit-result')).toHaveCount(0);
    const build=(await invoke(main,'open_project',{id})).project.builds.at(-1);
    expect(build).toMatchObject({target:'mcc-direct',status:'validated'});
    const proof=JSON.parse(await fs.readFile(path.join(root,'library/jobs',build.id,'smart-edit-receipt.json'),'utf8'));
    expect(proof).toMatchObject({compilerRan:false,allOtherBytesPreserved:true});
    const copy=await digest(build.output);
    expect(copy).toBe(build.sha256);
    expect(copy).not.toBe(original);
    const result=await invoke(main,'open_built_map',{projectId:id,buildId:build.id});
    expect(result.project.id).not.toBe(id);
    expect(result.inspection.header.version).toBe(13);
    expect(result.inspection.sha256).toBe(copy);
    expect(await digest(opened.project.source.preservedPath)).toBe(original);
    expect(await digest(file)).toBe(original);
    report.spawnCopy={original,copy,originalMask:vehicle.originalMask,
      vehicle:await verifyCompiledVehicleModes(build.output,vehicle),
      pickup:await verifyCopiedPickup(build.output,pickup)};
    if(process.env.SPARK_QA_LOCAL_PACKAGE==='1'){
      const mccDirectory=path.join(root,'local-mcc'),metadataTemplateDirectory=path.join(root,'metadata');
      const manifest=path.join(root,'recipient/AppData/LocalLow/MCC/Config/ModManifest.txt');
      const mods=path.join(mccDirectory,'halo1/GuiltySpark/Mods');
      await fs.mkdir(path.join(mccDirectory,'halo1/maps'),{recursive:true});
      await fs.mkdir(path.join(metadataTemplateDirectory,'multiplayer'),{recursive:true});
      const version={Major:1,Minor:0,Patch:0};
      await fs.writeFile(path.join(metadataTemplateDirectory,'ModInfo.json'),JSON.stringify({
        Engine:'Halo1',Title:{Neutral:'Local QA'},ModIdentifier:{ModGuid:crypto.randomUUID()},
        ModVersion:version,MinAppVersion:version,MaxAppVersion:version}),{flag:'wx'});
      await fs.writeFile(path.join(metadataTemplateDirectory,'multiplayer/bloodgulch.json'),
        JSON.stringify({Scenario:opened.inspection.scenarioPath}),{flag:'wx'});
      const {settings}=await invoke(main,'bootstrap');
      const boot=await invoke(main,'save_settings',{settings:{...settings,mccDirectory,metadataTemplateDirectory}});
      expect(path.resolve(boot.installation.mccPath)).toBe(mccDirectory);
      expect(path.resolve(boot.installation.manifestPath)).toBe(manifest);
      const ready=await invoke(main,'initialize_mcc_inbox');
      expect(path.resolve(ready.managed.mods)).toBe(mods);
      const installed=path.join(mods,id,'maps/bloodgulch.map');
      const local=main.getByRole('region',{name:'Local MCC package'});
      const action=async name=>{
        await reopen();
        await chooseTool(main,'Build & playtest');
        await local.getByRole('button',{name,exact:true}).click();
        await expect.poll(async()=> (await invoke(main,'launch_readiness',{id})).packageValid).toBe(true);
        expect((await invoke(main,'launch_readiness',{id})).registered).toBe(true);
      };
      await action('Install local package');
      expect(await digest(installed)).toBe(copy);
      const registration=await digest(manifest);
      await fs.writeFile(manifest,'');
      await main.getByRole('button',{name:'Refresh checks',exact:true}).first().click();
      await local.getByRole('button',{name:'Reconnect package to MCC'}).click();
      await expect.poll(()=>digest(manifest)).toBe(registration);
      await chooseTool(main,'Level editor');
      const revision=await editVehicleModes(main,opened,true,vehicle.id);
      await reopen();
      await chooseTool(main,'Build & playtest');
      if(await panel.evaluate(node=>node instanceof HTMLDetailsElement&&!node.open))await panel.locator('summary').first().click();
      await panel.getByLabel('Smart edit runtime',{exact:true}).selectOption('mccSteam');
      await panel.getByRole('button',{name:'Review save plan',exact:true}).click();
      await panel.getByRole('button',{name:'Save validated map copy',exact:true}).click();
      await expect(panel.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready',{timeout:90000});
      const updated=(await invoke(main,'open_project',{id})).project.builds.at(-1);
      expect(updated.id).not.toBe(build.id);
      expect(await digest(installed)).toBe(copy);
      await action('Update local package');
      expect(await digest(installed)).toBe(updated.sha256);
      await verifyCompiledVehicleModes(installed,revision);
      await verifyCopiedPickup(installed,pickup);
      await local.getByRole('button',{name:'Remove owned package',exact:true}).click();
      await expect.poll(()=>fs.readdir(mods)).toEqual([]);
      expect(await digest(manifest)).toBe(registration);
      expect(await digest(file)).toBe(original);
      await main.getByRole('button',{name:'Refresh checks',exact:true}).first().click();
      await local.getByRole('button',{name:'Disconnect empty folder from MCC'}).click();
      await expect.poll(()=>fs.readFile(manifest,'utf8')).toBe('');
      Object.assign(report.spawnCopy,{replacement:updated.sha256,removed:true,reconnected:true,disconnected:true});
    }
    step('Read back separate MCC13 vehicle flags and pickup row without a compiler',report.spawnCopy);
  }
  else if(process.env.SPARK_LIFECYCLE_MCC_PLACEMENTS){
    const {checkGen3Placement,checkMccCrate,checkH2Loadout}=await import('../tests/ui/helpers/gen3Placement.ts');
    const {createReadStream}=await import('node:fs');
    const digest=async file=>{
      const hash=crypto.createHash('sha256');
      for await(const bytes of createReadStream(file))hash.update(bytes);
      return hash.digest('hex');
    };
    const scenario=process.env.SPARK_LIFECYCLE_PLACEMENT_CASE||process.env.SPARK_LIFECYCLE_CRATES||'mcc-placements';
    const pickups=scenario==='mcc-h2-pickups'||scenario==='mcc-h2-pickup-play';
    const revise=pickups||scenario==='mcc-h2-revision'||scenario==='mcc-h2-play';
    const loadout=revise||scenario==='mcc-h2-loadout';
    if(revise){
      const root=path.resolve(process.env.SPARK_QA_H2_REVIEW);
      await reviewRuntime({id:'private-h2-check',runtimeId:'openCe',root,executable:path.join(root,'forerunner.exe'),dataRoot:root,version:null,networkVersion:null});
    }
    const h2=loadout||scenario==='mcc-h2-crate';
    const crates=scenario==='mcc-h2-crate'||scenario==='mcc-crates';
    // Compare both files in bounded blocks. Only the six adjacent pose floats may differ.
    async function changedPose(input,output,values){
      const original=await fs.open(input,'r');
      try{
        const copy=await fs.open(output,'r');
        try{
          const a=Buffer.alloc(256*1024), b=Buffer.alloc(a.length);
          const size=(await original.stat()).size;
          expect((await copy.stat()).size).toBe(size);
          const offsets=[];
          for(let start=0;start<size;start+=a.length){
            const n=Math.min(a.length,size-start);
            const [left,right]=await Promise.all([original.read(a,0,n,start),copy.read(b,0,n,start)]);
            if(left.bytesRead!==n||right.bytesRead!==n||n%4)throw Error('Incomplete placement block');
            if(a.subarray(0,n).equals(b.subarray(0,n)))continue;
            for(let at=0;at<n;at+=4){
              if(a.readUInt32LE(at)===b.readUInt32LE(at))continue;
              if(offsets.length>=6)throw Error('Unexpected change outside the pose');
              expect(b.readFloatLE(at)).toBe(values[offsets.length]);
              offsets.push(start+at);
            }
          }
          expect(offsets).toEqual(Array.from({length:6},(_,i)=>offsets[0]+i*4));
          return offsets[0];
        }finally{await copy.close();}
      }finally{await original.close();}
    }
    report.scope=scenario;
    report.placements=[];
    await chooseTool(main,'Map library');
    async function stageCampaign(savedPath,game,file){
      if(!campaign)return;
      // Private runtime input, never retained as editor diagnostic evidence.
      const folder=path.join(path.dirname(root),campaign.folder,'maps_'+campaign.mode);
      if(!process.env.SPARK_BUILD_WORKSPACE||folder!==process.env.SPARK_QA_CAMPAIGN_SET||game!==campaign.game||file!==campaign.file)
        throw Error('Use the guarded installed campaign suite for the private handoff');
      const dest=await assertQaOutputPath(path.join(folder,campaign.file+'.map'),{reservationBytes:(await fs.stat(savedPath)).size});
      await fs.copyFile(savedPath,dest,fs.constants.COPYFILE_EXCL);
    }
    async function checkPickupReferences(dialog,map,original){
      const inspect=async path=>(await invoke(main,'edition_map_open',{source:{path,member:null}})).map;
      const before=await inspect(map);
      expect(before.sha).toBe(original);
      const button=name=>dialog.getByRole('button',{name,exact:true});
      const check=button('Check with Forerunner');
      const refs=Object.entries(before.definitions).flatMap(([i,fields])=>
        fields.filter(f=>f.reference==='weap'&&before.tags[i].startsWith('itmc · ')).map(field=>({i,field})));
      const first=refs[0],second=refs.find(r=>r.i!==first.i&&r.field.value!==first.field.value);
      if(!second)throw Error('Expected two different weapon pickups on Lockout, found '+refs.length+' weapon links.');
      const choose=async({i,field})=>{
        const name=before.tags[i];
        await dialog.getByLabel('Tag type').selectOption('itmc');
        await dialog.getByLabel('Search this map').fill(name.slice(7));
        await dialog.locator('.edition-list').getByTitle(name,{exact:true}).click();
        const input=dialog.getByRole('combobox',{name:field.label,exact:true});
        const allowed=before.tags.flatMap((t,k)=>t.startsWith('weap · ')?[String(k)]:[]);
        expect(await input.locator('option').evaluateAll(options=>options.map(o=>o.value))).toEqual(allowed);
        return input;
      };
      await dialog.getByRole('button',{name:/^Tags /}).click();
      const a=first.field.value,b=second.field.value;
      const left=await choose(first);
      await expect(left).toHaveValue(String(a));
      await left.selectOption(String(b));
      const right=await choose(second);
      await expect(right).toHaveValue(String(b));
      await right.selectOption(String(a));
      await expect(check).toBeDisabled();
      await button('Undo').click();
      await expect(right).toHaveValue(String(b));
      await button('Undo').click();
      await expect(check).toBeEnabled();
      await button('Redo').click();
      await button('Redo').click();
      await expect(right).toHaveValue(String(a));
      const save=async count=>{
        await dialog.getByLabel('Save destination',{exact:true}).selectOption('exports');
        await button('Save a copy · '+count).click();
        await expect(button('Save a copy')).toBeDisabled({timeout:60000});
        const message=dialog.getByRole('status').filter({hasText:/^Saved and reopened /});
        await expect(message.or(dialog.getByRole('alert'))).toBeVisible({timeout:30000});
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        const output=(await message.innerText()).slice('Saved and reopened '.length);
        expect(output).not.toBe(map);
        const after=await inspect(output);
        expect(after.sha).toBe(await digest(output));
        expect(after.sha).not.toBe(original);
        for(const key of ['game','scenario','objects','palettes','tags','definitions','external'])
          expect(after[key],key).toEqual(before[key]);
        return {output,sha:after.sha};
      };
      first.field.value=b;second.field.value=a;
      const copy=await save(2);
      // Revise the second collection only. The first replacement must survive.
      await expect(await choose(first)).toHaveValue(String(b));
      await (await choose(second)).selectOption(String(b));
      second.field.value=b;
      const revised=await save(1);
      expect(revised.output).not.toBe(copy.output);
      expect(revised.sha).not.toBe(copy.sha);
      await expect(await choose(first)).toHaveValue(String(b));
      await expect(await choose(second)).toHaveValue(String(b));
      await check.click();
      const result=dialog.getByRole('status').filter({hasText:'Forerunner checked'});
      await expect(result.or(dialog.getByRole('alert'))).toContainText(revised.sha.slice(0,12),{timeout:45000});
      const receipt=await result.innerText();
      expect(receipt).toContain('Inspection only');
      expect(receipt).toContain('Forerunner checked lockout and 1 BSP(s)');
      for(const [file,hash] of [[map,original],[copy.output,copy.sha],[revised.output,revised.sha]])
        expect(await digest(file)).toBe(hash);
      const evidence={game:'halo2',file:'lockout',original,sha:copy.sha,changed:{revision:revised.sha,receipt},
        links:refs.length,definitions:Object.keys(before.definitions).length,objects:before.objects.length,
        collections:[before.tags[first.i],before.tags[second.i]],weapons:[before.tags[a],before.tags[b]]};
      await stageCampaign(copy.output,evidence.game,evidence.file);
      report.placements.push(evidence);
      step('Two Halo 2 weapon pickups swapped and one revised in a separate checked copy',evidence);
    }
    async function reviseWeapon(dialog,inspect,savedPath,after,evidence){
      // Resolve the actual primary weapon chosen in the first revision.
      const normalize=s=>s.replaceAll('\\','/').toLowerCase();
      const selected=normalize(evidence.paths[1]);
      const keys=after.tags.flatMap((name,i)=>normalize(name)==='weap · '+selected?[i]:[]);
      expect(keys).toHaveLength(1);
      const index=keys[0],weapon=after.tags[index];
      const field=after.definitions[index]?.find(f=>f.label==='Ready time');
      if(!field)throw Error('No editable Ready time for '+weapon);
      const old=field.value,value=old===0.75?0.875:0.75;
      const button=name=>dialog.getByRole('button',{name,exact:true});
      const check=button('Check with Forerunner');
      const ready=dialog.getByRole('spinbutton',{name:'Ready time',exact:true});
      await dialog.getByRole('button',{name:/^Tags /}).click();
      await dialog.getByLabel('Tag type').selectOption('weap');
      await dialog.getByLabel('Search this map').fill(weapon.slice(7));
      await dialog.locator('.edition-list').getByTitle(weapon,{exact:true}).click();
      await expect(ready).toHaveValue(String(Number(old.toPrecision(7))));
      await ready.fill(String(value));
      await ready.press('Enter');
      await expect(check).toBeDisabled();
      await button('Undo').click();
      await expect(ready).toHaveValue(String(Number(old.toPrecision(7))));
      await expect(check).toBeEnabled();
      await button('Redo').click();
      await expect(ready).toHaveValue(String(value));
      await expect(check).toBeDisabled();
      await dialog.getByLabel('Save destination',{exact:true}).selectOption('exports');
      await button('Save a copy · 1').click();
      const message=dialog.getByRole('status').filter({hasText:/^Saved and reopened /});
      await expect(message.or(dialog.getByRole('alert'))).toBeVisible({timeout:90000});
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      const second=(await message.innerText()).slice('Saved and reopened '.length);
      expect(second).not.toBe(savedPath);
      expect(path.dirname(second)).toBe(path.dirname(savedPath));
      await expect(dialog.locator('p[title]')).toHaveAttribute('title',second);
      await expect(ready).toHaveValue(String(value));
      const copy=await inspect(second),revision=await digest(second);
      expect(copy.sha).toBe(revision);expect(copy.sha).not.toBe(after.sha);
      expect(copy.game).toBe(after.game);expect(copy.scenario).toBe(after.scenario);
      expect(copy.objects).toEqual(after.objects);expect(copy.palettes).toEqual(after.palettes);
      expect(copy.tags).toEqual(after.tags);
      field.value=value;
      expect(copy.definitions).toEqual(after.definitions);
      const changed={revision,weapon,old,value,definitions:Object.keys(copy.definitions).length,tags:copy.tags.length};
      console.log('Revised campaign weapon',JSON.stringify(changed));
      await check.click();
      const result=dialog.getByRole('status').filter({hasText:'Forerunner checked'});
      await expect(result.or(dialog.getByRole('alert'))).toContainText(revision.slice(0,12),{timeout:45000});
      const receipt=await result.innerText();
      expect(receipt).toContain('Inspection only');
      expect(receipt).toMatch(/and [1-9]\d* BSP\(s\)/);
      expect(await digest(second)).toBe(revision);expect(await digest(savedPath)).toBe(after.sha);
      await stageCampaign(second,evidence.game,evidence.file);
      return {...changed,receipt};
    }
    const sequential=scenario==='mcc-campaign-revisions';
    async function frameProps(dialog,map,game,file,original,view){
      const inspect=async path=>(await invoke(main,'edition_map_open',{source:{path,member:null},editPlacements:true})).map;
      const before=await inspect(map),changes=[];
      expect(before.sha).toBe(original);
      const button=name=>dialog.getByRole('button',{name,exact:true});
      const field=i=>dialog.getByRole('spinbutton',{name:'XYZ'[i],exact:true});
      const display=n=>String(Number(n.toFixed(6)));
      const select=async kind=>{
        await dialog.getByLabel('Placement type',{exact:true}).selectOption(kind);
        const first=dialog.locator('.edition-list button').first();
        await expect(first).toHaveAttribute('aria-pressed','true');
        return first;
      };
      const save=async count=>{
        await dialog.getByLabel('Save destination',{exact:true}).selectOption('exports');
        await button('Save a copy · '+count).click();
        const saved=dialog.getByRole('status').filter({hasText:/^Saved and reopened /});
        await expect(saved.or(dialog.getByRole('alert'))).toBeVisible({timeout:90000});
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        const output=(await saved.innerText()).slice('Saved and reopened '.length);
        await expect(dialog.locator('p[title]')).toHaveAttribute('title',output);
        await expect(button('Save a copy')).toBeDisabled();
        return output;
      };
      let intermediate;
      await button('Edit placements').click({timeout:30000});
      for(const kind of ['Scenery','Crates']){
        const record=before.objects.find(o=>o.kind===kind);
        await expect(await select(kind)).toContainText(record.label);
        const change={kind,label:record.label,before:record.pose.slice(0,3).map(Math.fround),after:view[kind]};
        for(const [i,value] of change.after.entries()){
          const input=field(i);await expect(input).toHaveValue(display(change.before[i]));
          await input.fill(String(value));await input.press('Enter');await expect(input).toHaveValue(display(value));
        }
        record.pose.splice(0,3,...change.after);
        changes.push(change);
        if((sequential||view.intermediate)&&kind==='Scenery'){
          const output=await save(1);
          const first=await inspect(output);
          expect(first.objects).toEqual(before.objects);
          expect(first.sha).toBe(await digest(output));
          await checkViewBytes(map,output,changes);
          intermediate={output,sha:first.sha};
          await expect(button('Undo')).toBeDisabled();
          await button('Browse tags').click();
          await button('Edit placements').click({timeout:30000});
          await expect(dialog.locator('p[title]')).toHaveAttribute('title',output);
          await select('Scenery');
          for(const [i,value] of change.after.entries())await expect(field(i)).toHaveValue(display(value));
        }
      }
      await button('Undo').click();await expect(field(2)).toHaveValue(display(changes[1].before[2]));
      await button('Redo').click();await expect(field(2)).toHaveValue(display(view.Crates[2]));
      const savedPath=await save(intermediate?1:2);
      expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
      if(intermediate){
        expect(savedPath).not.toBe(intermediate.output);
        expect(await digest(intermediate.output)).toBe(intermediate.sha);
        await checkViewBytes(intermediate.output,savedPath,changes.slice(1));
      }
      const after=await inspect(savedPath),sha=await digest(savedPath);
      expect(after.sha).toBe(sha);expect(sha).toBe(view.sha);expect(await digest(map)).toBe(original);
      expect(after.scenario).toBe(before.scenario);expect(after.game).toBe(before.game);
      expect(after.objects).toEqual(before.objects);expect(after.palettes).toEqual(before.palettes);
      const offsets=await checkViewBytes(map,savedPath,changes);
      await stageCampaign(savedPath,game,file);
      const evidence={game,file,view:view.side,changes,offsets,original,intermediate:intermediate?.sha,sha,objects:after.objects.length};
      report.placements.push(evidence);
      step('Placed opening props through Spark and verified the complete saved map',evidence);
    }
    async function checkPair(dialog,map,game,file,original){
      const view=campaign&&campaignView(game);
      if(view)return frameProps(dialog,map,game,file,original,view);
      const h2=game==='halo2',timeout=90000;
      const button=name=>dialog.getByRole('button',{name,exact:true});
      const kind=dialog.getByLabel('Placement type',{exact:true});
      const field=name=>dialog.getByRole('spinbutton',{name,exact:true});
      const asset=dialog.getByLabel('Asset from this map',{exact:true});
      const select=async type=>{
        await kind.selectOption(type,{timeout});
        const first=dialog.locator('.edition-list button').first();
        await expect(first).toHaveAttribute('aria-pressed','true');
        return first.innerText();
      };
      if(!h2)await button('Edit placements').click({timeout});
      const scenery=await select('Scenery');
      const first=h2?asset:field('X'),old=await first.inputValue();
      const replacement=h2?await asset.evaluate(s=>Array.from(s.options).find(o=>!o.selected&&Number(o.value)>=0)?.value)
        :Math.fround(Number(old)+0.5);
      expect(replacement).toBeDefined();
      const display=value=>String(Number(value.toFixed(6)));
      const commit=async(input,value)=>{await input.fill(String(value));await input.press('Enter');await expect(input).toHaveValue(display(value));};
      if(h2)await first.selectOption(replacement);
      else await commit(first,replacement);
      const next=h2?replacement:display(replacement);
      await expect(first).toHaveValue(next);
      const crate=await select(h2?'Crate':'Crates');
      const x=field('X'),y=field('Y'),z=field('Z'),previousY=await y.inputValue();
      const clickMove=scenario==='mcc-paired-edits'&&process.env.SPARK_QA_CLICK_PLACEMENT==='1';
      let newY=Math.fround(Number(previousY)-0.25),pointer;
      if(clickMove){
        const previousX=await x.inputValue(),height=await z.inputValue();
        await dialog.getByLabel('Top view zoom',{exact:true}).selectOption('16');
        const svg=dialog.locator('svg[aria-label="Placement map"]');
        const move=button('Move on map');
        await move.click();
        await button('Cancel move').click();
        await expect(button('Save a copy · 1')).toBeEnabled();
        await move.click();
        await svg.scrollIntoViewIfNeeded();
        const rect=await svg.boundingBox();
        const side=Math.min(rect.width,rect.height);
        expect(side).toBeGreaterThan(40);
        const dx=Math.round(side*.12),dy=-Math.round(side*.10);
        await svg.click({position:{x:Math.round(rect.width/2)+dx,y:Math.round(rect.height/2)+dy}});
        await expect(move).toBeVisible();
        const newX=await x.inputValue();
        newY=Number(await y.inputValue());
        expect(Number(newX)).toBeGreaterThan(Number(previousX));
        expect(newY).toBeGreaterThan(Number(previousY));
        await expect(z).toHaveValue(height);
        pointer={previousX,newX,height,dx,dy,side,zoom:16};
      }else await commit(y,newY);
      const save=button('Save a copy · 2');
      await expect(save).toBeEnabled();
      await button('Undo').click();
      await expect(y).toHaveValue(previousY);
      if(pointer)await expect(x).toHaveValue(pointer.previousX);
      await expect(button('Save a copy · 1')).toBeEnabled();
      await button('Undo').click();
      await expect(first).toHaveValue(old);
      await expect(button('Save a copy')).toBeDisabled();
      await button('Redo').click();
      await expect(first).toHaveValue(next);
      await button('Redo').click();
      await expect(y).toHaveValue(display(newY));
      if(pointer)await expect(x).toHaveValue(pointer.newX);
      let groupZ;
      if(scenario==='mcc-paired-edits'){
        await select('Scenery');
        const beforeZ=await z.inputValue();
        await button('Move as group').click();
        await kind.selectOption(h2?'Crate':'Crates');
        await dialog.locator('.edition-list button').first().click();
        await expect(button('End group · 2')).toBeVisible();
        const pivot=dialog.getByLabel('Group pivot',{exact:true});
        await expect(pivot.locator('option')).toHaveCount(2);
        const anchor=await pivot.inputValue();
        await pivot.selectOption({index:1});
        await expect(y).toHaveValue(display(newY));
        await pivot.selectOption(anchor);
        await expect(z).toHaveValue(beforeZ);
        groupZ=Math.fround(Number(beforeZ)+0.5);
        await commit(z,groupZ);
        await expect(save).toBeEnabled();
        await button('Undo').click();
        await expect(z).toHaveValue(beforeZ);
        await expect(save).toBeEnabled();
        await button('Redo').click();
        await expect(z).toHaveValue(display(groupZ));
        await expect(button('End group · 2')).toBeVisible();
        await expect(save).toBeEnabled();
      }
      await dialog.getByLabel('Save destination',{exact:true}).selectOption('exports');
      await save.click();
      const status=dialog.getByRole('status').filter({hasText:/^Saved and reopened /});
      await expect(status.or(dialog.getByRole('alert'))).toBeVisible({timeout});
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      const savedPath=(await status.innerText()).slice('Saved and reopened '.length);
      expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
      expect(savedPath).not.toBe(map);
      await expect(dialog.locator('p[title]')).toHaveAttribute('title',savedPath);
      await expect(button('Save a copy')).toBeDisabled();
      if(groupZ!==undefined){
        await expect(dialog.getByLabel('Group pivot',{exact:true}).locator('option')).toHaveCount(2);
        await button('End group · 2').click();
      }
      // Save replies use the shortest round-tripping f32 text. Reopen through
      // the catalog for the same six-decimal display as the initial import.
      if(!h2){
        await button('Browse tags').click();
        await button('Edit placements').click({timeout});
        await expect(dialog.locator('p[title]')).toHaveAttribute('title',savedPath);
      }
      await select('Scenery');await expect(first).toHaveValue(next);
      if(groupZ!==undefined)expect(Math.fround(Number(await z.inputValue()))).toBeCloseTo(groupZ,5);
      await select(h2?'Crate':'Crates');await expect(y).toHaveValue(display(newY));
      if(pointer){
        await expect(x).toHaveValue(pointer.newX);
        if(groupZ===undefined)await expect(z).toHaveValue(pointer.height);
      }
      const inspect=async path=>(await invoke(main,'edition_map_open',{source:{path,member:null},editPlacements:!h2})).map;
      const before=await inspect(map),after=await inspect(savedPath);
      const sha=await digest(savedPath);
      expect(sha).not.toBe(original);
      expect(await digest(map)).toBe(original);
      expect(before.sha).toBe(original);expect(after.sha).toBe(sha);
      expect(after.game).toBe(before.game);expect(after.scenario).toBe(before.scenario);
      const a=before.objects.find(o=>o.kind==='Scenery'),b=before.objects.find(o=>o.kind===(h2?'Crate':'Crates'));
      const slot=h2?6:0;
      expect(a.pose[slot]).not.toBe(Number(replacement));expect(b.pose[1]).not.toBe(newY);
      a.pose[slot]=Number(replacement);
      if(groupZ!==undefined){
        const dz=groupZ-a.pose[2];
        const moved=[a,b].map(obj=>after.objects[before.objects.indexOf(obj)].pose[2]);
        expect(Math.fround(moved[0])).toBe(groupZ);
        expect(Math.fround(moved[1])).toBe(Math.fround(b.pose[2]+dz));
        expect(Number(await z.inputValue())).toBeCloseTo(moved[1],5);
        [a.pose[2],b.pose[2]]=moved;
      }
      if(pointer){
        // Predict world displacement from the requested screen offset independently
        // of the SVG transform. Allow two CSS pixels for border and rounding.
        const span=axis=>{
          const positions=before.objects.map(o=>o.pose[axis]);
          return Math.max(...positions)-Math.min(...positions);
        };
        const units=Math.max(span(0),span(1),1)/(.94*pointer.side*pointer.zoom);
        const saved=after.objects[before.objects.indexOf(b)].pose;
        expect(display(saved[0])).toBe(pointer.newX);
        expect(display(saved[1])).toBe(display(newY));
        for(const [axis,offset] of [pointer.dx,-pointer.dy].entries()){
          const error=Math.abs(saved[axis]-b.pose[axis]-offset*units);
          expect(error).toBeLessThan(2*units+1e-5);
          b.pose[axis]=saved[axis];
        }
      }else b.pose[1]=newY;
      const assetName=h2?before.palettes.Scenery.find(([id])=>id===Number(replacement))[1]:undefined;
      if(h2)a.label=a.label.split(' · ')[0]+' · '+assetName.split(/[\\/]/).pop();
      expect(after.objects).toHaveLength(before.objects.length);
      for(const [i,obj] of after.objects.entries())expect(obj).toEqual(before.objects[i]);
      expect(after.palettes).toEqual(before.palettes);
      const evidence={game,file,scenery,old,replacement,assetName,crate,previousY,newY,pointer,groupZ,original,sha,objects:after.objects.length};
      await stageCampaign(savedPath,game,file);
      console.log('Paired changes',JSON.stringify(evidence));
      step('Reopened two edits after Undo and Redo',evidence);
      report.placements.push(evidence);
    }
    const campaign=campaignCase(scenario),pair=(campaign!==undefined&&!revise)||scenario==='mcc-paired-edits';
    const levels=sequential?[['halo3','010_jungle'],['halo3odst','sc100']]:pickups?[['halo2','lockout']]:campaign?[[campaign.game,campaign.file]]:pair?[['halo2','zanzibar'],['halo3','salvation'],['halo3odst','sc100']]:h2?[['halo2',loadout?'03a_oldmombasa':'zanzibar']]:crates?[['halo3','salvation'],['halo3odst','sc100']]:
      [['halo3','salvation'],['halo3odst','c100'],['haloreach','20_sword_slayer']];
    for(const [game,file] of levels){
      const map=path.join(process.env.SPARK_LIFECYCLE_MCC_PLACEMENTS,game,game==='halo2'?'h2_maps_win64_dx11':'maps',file+'.map');
      const original=await digest(map);
      await main.getByRole('button',{name:'Other Halo games & Stubbs',exact:true}).click();
      const dialog=main.getByRole('dialog',{name:'Other game maps'});
      try {
        await dialog.getByLabel('Installed MCC maps').selectOption({label:file+'.map'},{timeout:20000});
        if(sequential){await frameProps(dialog,map,game,file,original,campaignView(game,'left'));continue;}
        if(pickups){await checkPickupReferences(dialog,map,original);continue;}
        if(pair){
          if(game==='halo2'&&file==='zanzibar'&&original==='563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7')
            await checkZanzibarSign(main,dialog);
          await checkPair(dialog,map,game,file,original);continue;
        }
        const {savedPath,...evidence}=await (loadout?checkH2Loadout:crates?checkMccCrate:checkGen3Placement)(main,file,game);
        if(crates&&!h2)evidence.poseOffset=await changedPose(map,savedPath,evidence.values);
        const sha=await digest(savedPath);
        expect(sha).not.toBe(original);
        expect(await digest(map)).toBe(original);
        if(h2){
          // MCC Halo 2 repacks compressed chunks. Compare decoded placements, including palette slots.
          const inspect=async path=>(await invoke(main,'edition_map_open',{source:{path,member:null}})).map;
          const before=await inspect(map);
          const after=await inspect(savedPath);
          expect(before.sha).toBe(original);
          expect(after.sha).toBe(sha);
          expect(after.game).toBe(before.game);
          expect(after.scenario).toBe(before.scenario);
          const target=before.objects.find(o=>o.kind===(loadout?'AI start':'Crate'));
          const start=loadout?target.ai.axes:0;
          if(loadout){
            expect(target.ai.choices.map(c=>c.label)).toEqual(['Character','Primary weapon','Secondary weapon']);
            expect(target.pose.slice(start)).toEqual(evidence.before);
            const second=before.objects.filter(o=>o.kind==='AI start')[1];
            const dx=evidence.groupX-target.pose[0];
            expect(dx).toBeCloseTo(0.5,5);
            for(const obj of [target,second]){
              const savedX=after.objects[before.objects.indexOf(obj)].pose[0];
              expect(Math.fround(savedX)).toBe(Math.fround(obj.pose[0]+dx));
              obj.pose[0]=savedX;
            }
          }
          expect(target.pose.slice(start,start+evidence.values.length)).not.toEqual(evidence.values);
          target.pose.splice(start,evidence.values.length,...evidence.values);
          expect(after.objects).toEqual(before.objects);
          expect(after.palettes).toEqual(before.palettes);
          evidence.objects=after.objects.length;
          if(revise){
            evidence.changed=await reviseWeapon(dialog,inspect,savedPath,after,evidence);
            expect(await digest(map)).toBe(original);
          }
        }else expect((await fs.stat(savedPath)).size).toBe((await fs.stat(map)).size);
        report.placements.push({...evidence,original,sha});
        step((loadout?'Moved two AI starts and changed one loadout':crates?'Moved and rotated a crate':'Moved scenery')+' and reopened a separate '+game+' copy',report.placements.at(-1));
      } finally {
        // Clear only the disposable placement dialog, including after a failed edit.
        const discard=prompt=>prompt.message()==='Close without saving these map changes?'?prompt.accept():prompt.dismiss();
        main.on('dialog',discard);
        try {if(await dialog.isVisible())await dialog.getByLabel('Close map editor').click({timeout:6000});}
        finally {main.off('dialog',discard);}
      }
    }
  }
  else if(process.env.SPARK_LIFECYCLE_MCC_DIRECTORY){
    const root=path.resolve(process.env.SPARK_LIFECYCLE_MCC_DIRECTORY);
    await chooseTool(main,'Map library');
    report.directories=[];
    const guardianOnly=process.env.SPARK_QA_GUARDIAN_MATERIAL==='1';
    for(const [game,file] of guardianOnly?[['halo3','guardian']]:[['halo3','005_intro'],['halo3odst','c100'],['haloreach','20_sword_slayer']]){
      const dir=path.join(root,game,'maps');
      await main.getByRole('button',{name:'Other Halo games & Stubbs',exact:true}).click();
      const dialog=main.getByRole('dialog',{name:'Other game maps'});
      const open=async f=>{
        await dialog.getByLabel('Map or Xbox ISO path').fill(path.join(dir,f+'.map'));
        await dialog.getByRole('button',{name:'Open file',exact:true}).click();
      };
      await open('shared');
      await expect(dialog.getByRole('alert')).toContainText('resource file');
      if(guardianOnly)await open(file);
      else await dialog.getByLabel('Installed MCC maps').selectOption({label:file+'.map'});
      if(guardianOnly){
        await dialog.getByLabel('Map tag class').selectOption('rmsh',{timeout:12000});
        await dialog.getByLabel('Search map tags').fill('sky_guardian_treebark_a');
        const row=dialog.locator('tbody tr').filter({hasText:'sky_guardian_treebark_a'});
        await row.getByRole('button',{name:'Show textures'}).click();
        await expect(row.locator('p').filter({hasText:'Base color'})).toContainText('Scale 5 × 2.5');
        await expect(row.locator('p').filter({hasText:'Detail'})).toContainText('Scale 10 × 5');
        await expect(row.locator('p').filter({hasText:'guardian_sky_tree_a'})).toHaveCount(2);
        await expect(row.locator('p').filter({hasText:'512 × 1024 · DXT1 · xRGB · 10 mipmaps'})).toHaveCount(2);
        const preview=row.getByLabel('Texture preview');
        await expect(preview).toBeVisible();
        expect(await preview.evaluate(canvas=>{
          const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          return [canvas.width,canvas.height,data.some((value,i)=>i%4===0 && value!==data[0])];
        })).toEqual([512,1024,true]);
        await row.getByRole('button',{name:'Copy texture for CE'}).click();
        await expect(row.getByRole('status')).toContainText('Copied 11 levels',{timeout:30000});
        await row.getByRole('button',{name:'Clear copy'}).click();
        await row.getByRole('button',{name:'Hide textures'}).click();
        await expect(row.getByRole('status')).toHaveCount(0);
        await dialog.getByLabel('Search map tags').fill('koth_shield_generator');
        const shield=dialog.locator('tbody tr').filter({hasText:'koth_shield_generator'});
        await shield.getByRole('button',{name:'Show textures'}).click();
        await expect(shield.locator('p').filter({hasText:'Bump map'})).toContainText('256 × 256 · DXN · Linear · 8 mipmaps');
        await expect(shield.getByRole('status')).toContainText('Self-illumination');
        const shared=shield.getByLabel('Texture preview');
        await expect(shared).toHaveCount(4);
        for(const canvas of await shared.all()){
          await expect(canvas).toBeVisible();
          expect(await canvas.evaluate(c=>{
            const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            return [c.width,c.height,data.some((v,i)=>i%4!==3 && v!==data[i%4])];
          })).toEqual([256,256,true]);
        }
        await expect(shield.getByRole('button',{name:'Copy texture for CE'})).toHaveCount(3);
        await shield.locator('p').filter({hasText:'Self-illumination'}).getByRole('button',{name:'Copy texture for CE'}).click();
        await expect(shield.getByRole('status')).toContainText('Copied 9 levels',{timeout:30000});
        await shield.getByRole('button',{name:'Clear copy'}).click();
        report.guardianTextures=true;
      }
      await dialog.getByLabel('Map tag class').selectOption('scnr',{timeout:12000});
      await dialog.getByLabel('Search map tags').fill(file);
      await expect(dialog.locator('tbody')).toContainText(file);
      await expect(dialog.getByRole('button',{name:/Save/})).toHaveCount(0);
      await dialog.getByLabel('Close map editor').click();
      if(guardianOnly)break;
      let levels=1,tags=0;
      for(const name of (await fs.readdir(dir)).filter(f=>f.endsWith('.map')&&!['shared.map','campaign.map',file+'.map'].includes(f))){
        const {catalog}=await invoke(main,'edition_map_open',{source:{path:path.join(dir,name),member:null}});
        expect(catalog.tags.some(t=>t[1]==='scnr')).toBe(true);
        levels++;
        tags+=catalog.tags.length;
      }
      report.directories.push({game,levels,additionalTags:tags});
      console.log('MCC directory',game,levels,tags);
    }
    step('MCC level tag directories and shared file rejection',report.directories);
  }
  else if(hudSourceTags){
    if((!lightingSource&&!hudOnly&&!vrReloadMarker)||!launchOnly||!nativeMap||!invaderDirectory)throw Error('Native tag acceptance requires an owned CE cache, prepared tags and Invader');
    const tags=lightingSource==='extract' ? await finishStorage.createScratch('lightmap-source')
      : await assertQaOutputPath(path.resolve(hudSourceTags),{reservationBytes:0});
    if(lightingSource==='extract'){
      const input=path.resolve(nativeMap);
      const {stdout,stderr}=await runOwned(path.resolve(invaderDirectory,'invader-extract.exe'),
        ['-m',path.dirname(input),'-t',tags,input],{windowsHide:true,timeout:90000,maxBuffer:8000000});
      if(/ERROR:/i.test(stdout+stderr))throw Error('Source extraction incomplete: '+(stdout+stderr).match(/ERROR:.*/i)?.[0]);
    }
    const map=path.resolve(nativeMap),hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const originalSha=await hash(map);
    if(ceMaterials){
      const {settings}=await invoke(main,'bootstrap');
      await invoke(main,'save_settings',{settings:{...settings,autoBuild:false,resourceDirectory:path.dirname(map)}});
    }
    const [opened]=await invoke(main,'import_paths',{paths:[map]});
    expect(opened.inspection.header.version).toBe(609);
    const tag=opened.inspection.tags.find(row=>row.class==='wphi'&&row.path.replaceAll('\\','/')==='weapons/pistol/pistol');
    expect(tag).toBeTruthy();
    let project=opened.project;
    if(ceSurface && process.env.SPARK_LIFECYCLE_CE_SURFACE_VIEW==='1'){
      const {padReference}=await import('../tests/ui/helpers/ceScenery.ts');
      const reference=padReference(opened.inspection.objects);
      const [x,y]=reference.position;
      project={...project,scene:project.scene.map(row=>row.kind==='Player spawn'
        ? {...row,position:[x,y,row.position[2]],rotation:[...reference.rotation]} : row)};
      console.log('Private pad camera start',reference.id,x,y,reference.rotation);
    }
    if(signView){
      // Blood Gulch blue flag (40.24,-79.12) is nearer the sign.
      // Red (95.69,-159.45) is nearer the clear lane. CTF rejects reversed starts.
      const bytes=signPair?await fs.readFile(map):null;
      for(const row of project.scene)if(row.kind==='Player spawn'){
        if(bytes)expect(Number.isInteger(row.sourceOffset)).toBe(true);
        const team=bytes?.readUInt16LE(row.sourceOffset+16);
        Object.assign(row,{position:[66,team===0?-150:-120,1],rotation:[0,0,0]});
      }
    }
    let signFixture,transferFixture,tagDonor,tagRoundtrip,splitFixture;
    if(ceSplitPad){
      const dir=await finishStorage.createScratch('surface-fixture');
      const {groupedPadObj}=await import('../tests/ui/helpers/ceScenery.ts');
      const raw=await fs.readFile('crates/spark-core/tests/fixtures/landing_pad.obj','utf8');
      const chooseUv=await padArtworkUv(opened);
      const {project:library}=await invoke(main,'create_project',{title:'Split surface source'});
      const input=path.join(dir,'source.obj');
      await fs.writeFile(input,groupedPadObj(raw).replace(/^vt ([01]) ([01])/gm,chooseUv),{flag:'wx'});
      const {asset,mesh}=await invoke(main,'import_asset',{id:library.id,path:input,libraryOnly:true});
      expect(asset.materials).toHaveLength(2);
      expect(asset.materials[1]).toBe(asset.materials[0].replaceAll('_',' '));
      splitFixture={library,asset,mesh,output:path.join(dir,'landing_pad.obj')};
    }
    if(ceTagRoundtrip||ceWeaponRoundtrip){
      [tagDonor]=await invoke(main,'import_paths',{paths:[path.join(path.dirname(map),'sidewinder.map')]});
      if(ceTagRoundtrip)for(const row of project.scene.filter(o=>o.kind==='Player spawn'))Object.assign(row,{position:[66,-120,7],rotation:[0,0,0]});
      expect(tagDonor.inspection.sha256).toBe(process.env.SPARK_CE_PICKUP_SHA);
    }
    if(ceTransfer){
      // Make Sidewinder a second editable project with its own registered
      // library, then exercise the actual cross-map drop into Blood Gulch.
      const donorMap=path.join(path.dirname(map),'sidewinder.map');
      const [source]=await invoke(main,'import_paths',{paths:[donorMap]});
      expect(source.inspection.sha256).toBe(process.env.SPARK_CE_TRANSFER_SHA);
      const {highPolyPad}=await import('../tests/ui/helpers/ceScenery.ts');
      const dir=await finishStorage.createScratch('model-transfer');
      const add=async(name,obj)=>{
        const file=path.join(dir,name+'.obj');
        await fs.writeFile(file,obj,{flag:'wx'});
        return invoke(main,'import_asset',{id:source.project.id,path:file,libraryOnly:true});
      };
      const {asset:near}=await add('transfer_near',highPolyPad());
      const {asset:far,project:donor}=await add('transfer_far',await fs.readFile('crates/spark-core/tests/fixtures/landing_pad.obj','utf8'));
      const shared=['scenery/flag_base/shaders/flag_base','scenery/teleporter_base/shaders/teleporter_base',
        'characters/cyborg/shaders/armor','weapons/flag/shaders/flag_red'].find(name=>
          [source,opened].every(doc=>doc.inspection.tags.filter(t=>!t.external&&t.class==='soso'&&
             t.path.replaceAll('\\','/').toLowerCase()===name).length===1));
      expect(shared).toBeTruthy();
      donor.ceSceneryMaterials={[far.id]:{[far.materials[0]]:shared}};
      donor.ceSceneryLods={[far.id]:{nearAssetId:near.id,nearSha256:near.sha256,farSha256:far.sha256,switchPixels:225}};
      await invoke(main,'save_project',{project:donor});
      transferFixture={far,near,donor:await invoke(main,'open_project',{id:donor.id})};
      for(const start of project.scene.filter(o=>o.kind==='Player spawn'))start.position[2]+=6;
    }
    if(ceLodView){
      // Stage a fixed viewer in the disposable map. Both signs are placed,
      // shaded and paired through the installed editor after source recovery.
      const {lodFloorObj,lodSignObj}=await import('../tests/ui/helpers/ceLodView.ts');
      const template=await fs.readFile('crates/spark-core/tests/fixtures/landing_pad.obj','utf8');
      const chooseUv=await padArtworkUv(opened);
      const dir=await finishStorage.createScratch('lod-signs');
      const stage=async(name,obj,libraryOnly=true)=>{
        const file=path.join(dir,name+'.obj');
        await fs.writeFile(file,obj,{flag:'wx'});
        const imported=await invoke(main,'import_asset',{id:project.id,path:file,libraryOnly});
        project=imported.project;
        return imported.asset;
      };
      const near=await stage('near_sign',lodSignObj(template,true,chooseUv));
      const far=await stage('far_sign',lodSignObj(template,false,chooseUv));
      const floor=await stage('view_floor',lodFloorObj(template),false);
      signFixture={near,far,floor};
      for(const row of project.scene){
        if(row.kind==='Player spawn')Object.assign(row,{position:[66,-120,5],rotation:[0,0,0]});
        if(row.assetId===floor.id)row.position=[66,-120,4];
      }
      project.ceSceneryMaterials={[floor.id]:{example_tutorial_metal_floor:'scenery/rocks/boulder_doublewide/shaders/boulder_doublewide'}};
    }
    const target=crypto.randomUUID(), tagName='weapons/pistol/pistol.weapon_hud_interface';
    const hashTag=()=>hash(path.join(tags,tagName)),originalTagSha=await hashTag();
    project.activeBuildTarget=null;
    project.buildTargets=[{id:target,name:ceLocal?'CE local match':lightingSource?'CE lighting source':'CE HUD source',runtimeId:ceLocal?'haloCustomEdition':'chupathingyCe',builder:'invader-ce',hekDirectory:ceArena||ceScenery||null,hekFlavor:(ceArena||ceScenery)?'h1aEk':null,tagsDirectory:tags,invaderDirectory:path.resolve(invaderDirectory),ceCompatibleTagset:true,openSauce:false}];
    if(ceLocal){
      if(ceCopyPair||ceMaterials||cePickup||ceMoves||ceVehicles||ceSourcePickup||ceScenery||ceArena){
        const {settings}=await invoke(main,'bootstrap');
        await invoke(main,'save_settings',{settings:{...settings,invaderDirectory:path.resolve(invaderDirectory),autoBuild:false}});
      }
      report.scope=ceMaterials?'native-ce-materials':ceWeaponRoundtrip?'native-ce-weapon-roundtrip':ceTagRoundtrip?'native-ce-tag-roundtrip':ceTransfer?'native-ce-transfer':ceDelivery?'native-ce-delivery':ceLodView?'native-ce-lod-view':ceReduced?'native-ce-reduced':ceSurface?'native-ce-surface':ceContact?'native-ce-contact':ceArena?'native-ce-arena':ceScenery?'native-ce-scenery':ceSourcePickup?'native-ce-source-pickup':ceVehicles?'native-ce-vehicles':ceMoves?'native-ce-placements':cePickup?'native-ce-pickup':cePair?'native-ce-pair':ceCustom?'native-ce-custom':'native-ce-local';
      expect(opened.inspection.header.scenarioType).toBe(1);
      expect(opened.inspection.sha256).toBe(originalSha);
      await registerCePlaytest(path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER),'forerunner.exe','ce-local');
    }
    await invoke(main,'save_project',{project});
    const openProject=async()=>{
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+project.id+'"]').click();
    };
    const read=()=>invoke(main,'open_project',{id:project.id});
    const buildAfter=async previous=>{
      let result;
      await expect.poll(async()=>{
        result=(await invoke(main,'project_build_history',{id:project.id})).builds.find(row=>!previous.includes(row.id));
        if(result&&['failed','blocked','cancelled'].includes(result.status))throw Error(result.message);
        const issue=(await invoke(main,'bootstrap')).logs.filter(row=>row.projectId===project.id&&!previous.includes(row.jobId)).at(-1);
        if(issue&&['failed','blocked'].includes(issue.phase))throw Error(issue.message);
        return result?.status;
      },{timeout:180000,intervals:[1000,2000]}).toBe('validated');
      return result;
    };
    const buildReviewedTags=async parent=>{
      await main.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
      const compile=main.getByRole('button',{name:'Build CE working tag edits',exact:true});
      await expect(compile).toBeEnabled();
      await compile.click();
      return buildAfter([parent.id]);
    };
    if(!ceLocal)report.hudSource={stage:'initial CE source build',originalSha,tagPath:tag.path,originalTagSha};
    await main.reload();
    if(ceSplitPad)await exportGroupedPad(main,splitFixture);
    if(ceTagRoundtrip||ceWeaponRoundtrip){
      const {exportEditedScenery,exportEditedShotgun}=await import('../tests/ui/helpers/typedScenery.ts');
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+tagDonor.project.id+'"]').click();
      const edit=await (ceWeaponRoundtrip?exportEditedShotgun:exportEditedScenery)(main,tagDonor.project.id);
      const copy=await invoke(main,'open_project',{id:edit.sourceId});
      const editedSha=copy.inspection.sha256;
      expect(editedSha).not.toBe(process.env.SPARK_CE_PICKUP_SHA);
      const sourcePath=ceWeaponRoundtrip?'weapons/shotgun/shotgun':'scenery/rocks/b40_snowrocksmall/snowrocksmall';
      const edited=copy.inspection.tags.find(t=>t.class===(ceWeaponRoundtrip?'weap':'scen')&&t.path.replaceAll('\\','/').toLowerCase()===sourcePath);
      if(ceWeaponRoundtrip)expect(weaponFields(edited)).toEqual(edit.after);
      else expect(edited.fields.find(f=>f.key==='bounding-radius').value).toBeCloseTo(edit.after,5);
      let extracted;
      await expect.poll(async()=>{
        const rows=await invoke(main,'list_tag_exchanges');
        extracted=rows.find(r=>r.sourceProjectId===edit.sourceId&&r.sourceSha256===editedSha&&
          r.requestedTag.replaceAll('\\','/').toLowerCase()===sourcePath+(ceWeaponRoundtrip?'.weapon':'.scenery'));
        return extracted?.fileCount||0;
      },{timeout:120000,intervals:[1000,2000]}).toBeGreaterThan(1);
      tagRoundtrip={...edit,editedSha,extractionId:extracted.jobId,files:extracted.fileCount};
      console.log('Edited tag exported',JSON.stringify(tagRoundtrip));
    }
    if(ceTransfer){
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+transferFixture.donor.project.id+'"]').click();
      await chooseTool(main,'Level editor');
      await expect(main.getByTestId('viewport')).toBeVisible({timeout:30000});
    }
    await openProject();
    await chooseTool(main,'Build & playtest');
    const inputs=main.locator('.build-conversion'),targets=inputs.locator('.gs-build-targets');
    await expect(inputs).toBeVisible();
    if(await targets.getAttribute('open')===null)await targets.locator(':scope > summary').click();
    await targets.getByRole('button',{name:'Use this target',exact:true}).click();
    await main.keyboard.press('Control+s');
    await expect.poll(async()=>(await read()).project.activeBuildTarget).toBe(target);
    if(lightingSource&&process.env.SPARK_LIFECYCLE_RECOVER_CE==='1'){
        const recovery=targets.getByLabel('Stock CE source recovery',{exact:true});
        await recovery.locator(':scope>summary').click({timeout:8000});
        const click=name=>recovery.getByRole('button',{name,exact:true}).click({timeout:10000});
        await click('Review known CE corrections');
        await click('Create separate corrected CE tagset');
        // A cold tag copy may outlast the default UI timeout. Surface errors immediately.
        await expect.poll(async()=>{
          const error=await recovery.getByRole('alert').allTextContents();
          if(error.length)throw Error(error.join(' '));
          return (await recovery.getByRole('status').allTextContents()).join(' ');
        },{timeout:240000,intervals:[1000,2000]}).toContain('Separate CE source ready');
        await click('Use corrected source for this CE target');
        const reviewed=targets.locator('.build-target-profile').filter({has:main.getByRole('textbox',{name:/Editable Halo Tags folder/})});
        await expect(reviewed.getByRole('textbox',{name:/Editable Halo Tags folder/})).toHaveValue(/ce-source-recoveries/);
        // Switching tag roots clears approval. Acknowledge only the isolated recovery just reviewed.
        const confirm=reviewed.getByRole('checkbox',{name:/I selected a CE base tagset/});
        await confirm.check({timeout:8000});
        await main.keyboard.press('Control+s');
        await expect.poll(async()=>(await read()).project.buildTargets.find(t=>t.id===target).tagsDirectory).not.toBe(tags);
        await expect.poll(async()=>(await read()).project.buildTargets.find(t=>t.id===target).ceCompatibleTagset).toBe(true);
        console.log('Selected separate recovered source');
    }
    if(ceCopyPair){
      // Stock Blood Gulch depends on external resource banks. Rebuild it once
      // through the reviewed CE source route before testing the kit-free copy.
      expect(opened.inspection.tags.some(tag=>tag.external)).toBe(true);
      await main.getByRole('button',{name:/^(Save & )?build for Custom Edition$/i}).click({timeout:30000});
      const parent=await buildAfter([]);
      expect(parent).toMatchObject({target:'gbx-custom',status:'validated'});
      const standalone=await invoke(main,'open_built_map',{projectId:project.id,buildId:parent.id});
      step('Rebuilt indexed Blood Gulch into a self-contained CE map for private Play');
      await checkCeCopyPair(main,standalone,originalSha,parent,hash);
      expect(await hashTag()).toBe(originalTagSha);
    }else if(ceLocal){
      const saved=(await read()).project;
      expect(saved.activeBuildTarget).toBe(target);
      expect(saved.buildTargets.find(t=>t.id===target).tagsDirectory).toContain('ce-source-recoveries');
      let exportedArena,arenaBrushes;
      if(ceCave){
        const {prepareCeCave}=await import('../tests/ui/helpers/ceTerrain.ts');
        project=(await prepareCeCave(main,await read())).project;
        step('Aligned and joined two QuickForge cave sections and reopened the 29-volume Workshop layout');
      }else if(ceTerrain){
        const {prepareCeTerrain}=await import('../tests/ui/helpers/ceTerrain.ts');
        project=(await prepareCeTerrain(main,await read())).project;
        step('Blended the turned terrain, sculpted and painted both slopes, undid, redid and reopened both refined grids');
      }else if(ceDrive){
        const {prepareWorkshopDrive,extendWorkshopDrive}=await import('../tests/ui/helpers/ceWorkshopDrive.ts');
        const straight=await prepareWorkshopDrive(main,await read(),!!cePreflight,!!ceVehicleGroup,process.env.SPARK_QA_GROUP_RETRY==='1');
        step(ceVehicleGroup?'Reopened both replaced vehicles with their individual mode settings':
          'Reopened two rooms, two doorway portals, four starts and the MP Warthog');
        if(cePreflight){
          project=straight.project;
          const {workshopStructureErrors}=await import('../tests/ui/helpers/ceWorkshopDrive.ts');
          report.precision=await workshopStructureErrors(main,project.id,null);
          step('Saved the kit folder from the shelf, inspected both volumes and corrected the export warning',report.precision);
        }else{
          project=(await extendWorkshopDrive(main,straight.project.id,ceRise?'rise':ceBranch?'branch':'straight')).project;
          step('Reopened a third room and its fitted bend after Undo and Redo');
        }
      }else if(ceArena){
        const {createCeArena,widenArenaRamp}=await import('../tests/ui/helpers/ceArena.ts');
        const arena=await createCeArena(main,await read(),!!ceCtf,!!ceGroups);
        project=arena.project;
        expect(project.quickForge.template).toBe(ceCtf||ceGroups?'emptyArena':'guiltySparkTestArena');
        step(ceGroups?'Reopened copied hills and teleporters':ceCtf?'Reopened both CTF bases after team swap and flag omission':'Reopened the named CE arena with a native kit shotgun');
        if(cePowerups){
          const shelf=main.getByRole('region',{name:'Asset library panel',exact:true});
          if(!await shelf.isVisible())await openDrawer(main,'Asset Library');
          // The installed 3097a8cc release predates the placement toggle.
          if(await shelf.getByLabel('Asset library map',{exact:true}).inputValue()==='kits'){
            const placement=shelf.getByRole('button',{name:'Placement tools',exact:true});
            if(await placement.count()){
              const query=shelf.getByLabel('Search loaded assets');
              const prior=await query.inputValue();
              if(await placement.getAttribute('aria-expanded')==='false')await placement.click();
              await expect(query).toHaveValue(prior);
              await expect(shelf.getByLabel('Asset library map',{exact:true})).toHaveValue('kits');
            }else{
              await shelf.getByLabel('Search loaded assets').fill('');
              await shelf.getByLabel('Asset library map',{exact:true}).selectOption('all');
              await shelf.getByLabel('Asset library type',{exact:true}).selectOption('all');
            }
          }
          await shelf.getByLabel('Power-up to place',{exact:true}).selectOption('camouflage');
          const pickup=shelf.getByRole('button',{name:'Power-up',exact:true});
          await pickup.scrollIntoViewIfNeeded();
          const from=await pickup.boundingBox(),to=await main.locator('.forge-viewport canvas:visible').first().boundingBox();
          await main.mouse.move(from.x+from.width/2,from.y+from.height/2);
          await main.mouse.down();
          try{await main.mouse.move(to.x+to.width*.5,to.y+to.height*.56,{steps:18});}finally{await main.mouse.up()}
          const editor=main.locator('.forge-inspector .powerup-studio:visible');
          await expect(editor.getByLabel('Power-up effect')).toHaveValue('camouflage');
          for(const [label,value] of [['Power-up duration (seconds)','4'],['Power-up respawn (seconds)','9']]){
            const field=editor.getByLabel(label,{exact:true});
            await field.fill(value);await field.press('Tab');
            await expect(field).toHaveValue(value);
          }
          await editor.getByRole('button',{name:'Use first player spawn position'}).click();
          await editor.locator('summary').filter({hasText:'Copy to player starts'}).click();
          const copyStarts=editor.getByRole('button',{name:/^Copy to \d+ starts?$/});
          await copyStarts.click();
          await expect(copyStarts).toHaveCount(0);
          await main.keyboard.press('Control+z');
          await expect(copyStarts).toBeVisible();
          await main.keyboard.press('Control+y');
          await expect(copyStarts).toHaveCount(0);
          await main.keyboard.press('Control+s');
          await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
          const saved=(await invoke(main,'open_project',{id:project.id})).project.powerups;
          expect(saved.length).toBeGreaterThan(1);
          for(const pickup of saved)expect(pickup).toMatchObject({durationSeconds:4,respawnSeconds:9,effect:'camouflage'});
          for(const start of project.quickForge.spawns)expect(saved.some(item=>item.effect==='camouflage'&&
            Math.hypot(...start.position.map((n,i)=>n-item.position[i]))<.01)).toBe(true);
          await main.reload();
          await chooseTool(main,'Map library');
          await main.locator('.map-card[data-project-id="'+project.id+'"]').click();
          await chooseTool(main,'Level editor');
          project=(await invoke(main,'open_project',{id:project.id})).project;
          expect(project.powerups).toEqual(saved);
          step('Reopened an arena with camouflage at its starts after grouped Undo and Redo',saved.length);
        }else if(process.env.SPARK_CE_ARENA_BRUSHES==='1'){
          const {authorArenaBrushes}=await import('../tests/ui/helpers/ceArenaBrushes.ts');
          arenaBrushes=await authorArenaBrushes(main,project.id);
          console.log('Reopened six edited brush types',JSON.stringify(arenaBrushes));
        }else if(process.env.SPARK_CE_ARENA_SOURCES==='1'){
          await widenArenaRamp(main,project.id);
          const receipt=await invoke(main,'quickforge_build_report',{projectId:project.id});
          expect(receipt.status).toBe('exported');
          exportedArena={id:receipt.jobId,sources:await arenaSourceFiles(receipt,hash)};
          console.log('Exported arena source identity',JSON.stringify(exportedArena));
        }
      }
      const previous=(await invoke(main,'project_build_history',{id:project.id})).builds.map(b=>b.id);
      const status=()=>invoke(main,'runtime_rebuild_status');
      let expectedGame,hostRules,initialPickup,initialMoves,initialVehicle,initialScenery,artPad,revisedSurface,pan;
      let highPolyPath;
      const ceLod=ceReduced&&process.env.SPARK_LIFECYCLE_CE_LOD==='1';
      const companions=[];
      let reviseSign;
      async function verifyLinkedSign(item){
        const shelf=main.getByRole('button',{name:'World Outliner',exact:true});
        if(await shelf.getAttribute('aria-expanded')==='false')await shelf.click();
        const outliner=main.getByRole('complementary',{name:'World Outliner',exact:true});
        await outliner.getByLabel('Search scene objects').fill('no_swimming');
        await outliner.locator('.object-row[data-object-id="'+item.objectId+'"] button.object-name').click();
        await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
        const details=main.getByRole('group',{name:'CE scenery materials',exact:true});
        const choice=details.getByRole('combobox',{name:'Halo shader for '+item.material,exact:true});
        await expect(choice).toHaveValue(item.shader);
        await expect(details.getByRole('button',{name:'Using saved texture',exact:true})).toBeDisabled();
        const viewport=main.locator('.world-layout:visible');
        if(item.guardian&&splitGuardian){
          const display=main.getByLabel('Viewport display mode',{exact:true});
          if(await display.inputValue()!=='render')await display.selectOption('render');
          try{await expect(viewport).toHaveAttribute('data-saved-detail-count','1',{timeout:30000});}
          catch(error){
            console.error('Error loading detail',JSON.stringify(await viewport.evaluate(el=>({
              count:el.getAttribute('data-saved-detail-count'),plan:el.getAttribute('data-saved-plan'),
              status:[...document.querySelectorAll('[role=alert],[role=status]')].map(n=>n.textContent?.slice(0,160)).slice(-5)
            }))));
            throw error;
          }
        }
        const originalShader='scenery/rocks/boulder_doublewide/shaders/boulder_doublewide';
        await choice.selectOption(originalShader);
        await expect(choice).toHaveValue(originalShader);
        const preview=details.getByRole('button',{name:'Preview copied texture',exact:true});
        await expect(preview).toHaveCount(0);
        await details.getByRole('button',{name:'Copy saved model texture',exact:true}).click();
        if(item.guardian&&splitGuardian)await expect(details).toContainText('Separate detail ×6');
        await preview.click();
        await details.getByRole('button',{name:'Clear preview',exact:true}).click();
        await main.keyboard.press('Control+z');
        await expect(choice).toHaveValue(item.shader);
        if(item.guardian&&splitGuardian)await expect(viewport).toHaveAttribute('data-saved-detail-count','1',{timeout:30000});
        await expect(main.locator('.runtime-dock-save')).toHaveText('Saved');
      }
      if(ceScenery&&process.env.SPARK_LIFECYCLE_SIGN){
        const {editCeScenery}=await import('../tests/ui/helpers/ceScenery.ts');
        const {createReadStream}=await import('node:fs');
        const source=process.env.SPARK_LIFECYCLE_SIGN;
        const pinned='563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7';
        const verifySource=async()=>{
          const digest=crypto.createHash('sha256');
          for await(const bytes of createReadStream(source))digest.update(bytes);
          expect(digest.digest('hex')).toBe(pinned);
        };
        const guardian=process.env.SPARK_LIFECYCLE_GUARDIAN;
        const copySign=async textureOnly=>{
          const replacement=textureOnly&&guardian;
          await chooseTool(main,'Map library');
          await main.getByRole('button',{name:'Other Halo games & Stubbs',exact:true}).click();
          const dialog=main.getByRole('dialog',{name:'Other game maps'});
          await dialog.getByLabel('Map or Xbox ISO path').fill(replacement||source);
          await dialog.getByRole('button',{name:'Open file',exact:true}).click();
          let zip;
          try {
            if(replacement){
              await dialog.getByLabel('Map tag class').selectOption('rmsh',{timeout:12000});
              const term=splitGuardian?'koth_shield_generator':'sky_guardian_treebark_a';
              await dialog.getByLabel('Search map tags').fill(term);
              const row=dialog.locator('tbody tr').filter({hasText:term});
              await row.getByRole('button',{name:'Show textures'}).click();
              if(process.env.SPARK_QA_GUARDIAN_UV==='1'){
                await row.getByLabel('Copy scale and offset for CE scenery').check();
                await expect(row.getByRole('button',{name:'Copy texture for CE'})).toHaveCount(splitGuardian?3:2);
                await row.locator('p').filter({hasText:'Base color'}).getByRole('button',{name:splitGuardian?'Copy with 6× detail for CE':process.env.SPARK_QA_GUARDIAN_DETAIL==='1'?'Copy with 2× detail for CE':'Copy texture for CE'}).click();
              }else await row.getByRole('button',{name:'Copy texture for CE'}).click();
              await expect(row.getByRole('status')).toContainText(splitGuardian?'Copied 9 levels and the detail image':'Copied 11 levels',{timeout:30000});
              const digest=crypto.createHash('sha256');
              for await(const bytes of createReadStream(guardian))digest.update(bytes);
              expect(digest.digest('hex')).toBe('edaf64dbe716dd14972b3fd3bf3f3277881a18163b77cda16b830459f5d16504');
            }else zip=await checkZanzibarSign(main,dialog,true,textureOnly);
          } finally {
            if(await dialog.isVisible())await dialog.getByLabel('Close map editor').click({timeout:6000});
          }
          await openProject();
          return zip;
        };
        await verifySource();
        console.log('Verified Zanzibar source, opening the scenery placement');
        const {modelZip,modelObj}=await copySign(false);
        console.log('Copied Zanzibar sign and returned to the CE project');
        expect(Buffer.isBuffer(modelObj)).toBe(true);
        expect(Buffer.isBuffer(modelZip)).toBe(true);
        const view=signView?(await import('../tests/ui/helpers/ceScenery.ts')).signCameraPose(modelObj):undefined;
        if(view)console.log('Fixed sign view',view);
        const sign=await editCeScenery(main,opened,false,false,undefined,undefined,
          {file:'h2_no_swimming_e2de00c8_dds.obj',x:view?.x??60,view,slot:'part_shader_e2df00c9',copiedFrom:pinned,modelZip,modelObj});
        const origin='# Halo 2 MCC map SHA-256 '+pinned+'\n# Render model e2de00c8 shader e2df00c9\n# Bitmap e2e000ca image 1 payload SHA-256 ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312\n';
        const linked={...sign,linked:true,origin,payloadSha256:'ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312'};
        companions.push(linked);
        reviseSign=async()=>{
          const before=(await read()).project;
          const placement=p=>p.scene.find(row=>row.id===sign.objectId);
          expect(placement(before)?.assetId).toBe(sign.assetId);
          await copySign(true);
          await verifySource();
          const shelf=main.getByRole('button',{name:'World Outliner',exact:true});
          if(await shelf.getAttribute('aria-expanded')==='false')await shelf.click();
          const tree=main.getByRole('complementary',{name:'World Outliner',exact:true});
          await tree.getByLabel('Search scene objects').fill('no_swimming');
          await tree.locator('.object-row[data-object-id="'+sign.objectId+'"] button.object-name').click();
          await tree.getByRole('button',{name:'Selected properties',exact:true}).click();
          const group=main.getByRole('group',{name:'CE scenery materials',exact:true});
          const choice=group.getByRole('combobox',{name:'Halo shader for '+sign.material,exact:true});
          const payloadSha256=guardian?guardianPayload:'b9333b607c88a74d3fe3794d7d6924aad12c85c38f73aeef1fc27200dd9b1aeb';
          const shader='scenery/spark_art/gs_'+payloadSha256.slice(0,32)+'_art_6';
          await expect(choice).toHaveValue(sign.shader);
          await group.getByRole('button',{name:'Use copied texture on this placement',exact:true}).click();
          await expect(choice).toHaveValue(shader,{timeout:30000});
          await main.keyboard.press('Control+z');
          await expect(choice).toHaveValue(sign.shader);
          await main.keyboard.press('Control+y');
          await expect(choice).toHaveValue(shader);
          await main.keyboard.press('Control+s');
          await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
          const saved=(await read()).project;
          const assetId=placement(saved).assetId;
          expect(assetId).not.toBe(sign.assetId);
          expect(placement(saved)).toEqual({...placement(before),assetId});
          const body=async(id,digest)=>{
            const asset=saved.assets.find(row=>row.id===id);
            const obj=await fs.readFile(asset.path,'utf8');
            expect(crypto.createHash('sha256').update(obj).digest('hex')).toBe(asset.sha256);
            expect(obj.startsWith('# spark-dds-v1 '+digest+'\n')).toBe(true);
            const parts=obj.split('# end-spark-dds\n');
            const pair=splitGuardian&&digest===guardianPayload;
            expect(parts).toHaveLength(pair?3:2);
            if(pair)expect(parts[1].startsWith('# spark-detail-v1 '+guardianDetail+'\n')).toBe(true);
            expect(parts.at(-1)).toContain('# spark-collision-v1\n');
            return parts.at(-1);
          };
          expect(saved.assets.find(row=>row.id===sign.assetId).sha256).toBe(sign.assetSha256);
          const firstBody=await body(sign.assetId,linked.payloadSha256);
          expect(firstBody.startsWith(origin+'# CE impact metal_thin\n')).toBe(true);
          // Texture revision changes only the DDS and the assignment header.
          // Compare the exact remaining source including the complete linked hull.
          const revisedBody=await body(assetId,payloadSha256);
          expect(revisedBody).toBe(firstBody.replace(origin+'# CE impact metal_thin\n',
            origin+(splitGuardian?'# CE artwork UV 1 1 0 0 6\n':guardian&&process.env.SPARK_QA_GUARDIAN_UV==='1'?'# CE artwork UV 5 2.5 0 0'+(process.env.SPARK_QA_GUARDIAN_DETAIL==='1'?' 2':'')+'\n':'')+'# CE texture metal_thin '+sign.material+'\n'));
          Object.assign(linked,{guardian:!!guardian,assetId,assetSha256:saved.assets.find(row=>row.id===assetId).sha256,shader,payloadSha256});
        };
      }
      if(ceReduced){
        const {highPolyPad,highPolyPadGlb}=await import('../tests/ui/helpers/ceScenery.ts');
        const glb=ceLod||process.env.SPARK_LIFECYCLE_CE_FORMATS==='1';
        highPolyPath=path.join(await finishStorage.createScratch('reduction-fixture'),glb?'landing_pad.glb':'landing_pad.obj');
        await fs.writeFile(highPolyPath,glb?highPolyPadGlb():highPolyPad(),{flag:'wx'});
        if(glb&&!ceLod){
          const cwd=path.dirname(highPolyPath);
          const {editCeScenery}=await import('../tests/ui/helpers/ceScenery.ts');
          const script="import bpy, pathlib\nout = pathlib.Path.cwd()\nbpy.ops.wm.read_factory_settings(use_empty=True)\nbpy.ops.mesh.primitive_cube_add(size=3.048)\ncube=bpy.context.object\ncube.name=\"platform\"\ncube.data.materials.append(bpy.data.materials.new(\"metal2\"))\nbpy.ops.export_scene.gltf(filepath=str(out/'platform.glb'), export_format=\"GLB\", export_animations=False)\nbpy.ops.export_scene.gltf(filepath=str(out/'platform.gltf'), export_format=\"GLTF_SEPARATE\", export_animations=False)\nroot=bpy.data.objects.new(\"frame\",None)\nbpy.context.collection.objects.link(root)\ncube.parent=root\nbpy.ops.export_scene.fbx(filepath=str(out/'platform.fbx'), object_types={'EMPTY','MESH'}, bake_anim=False, use_triangles=True, axis_up='Z',axis_forward='-Y')\n";
          await fs.writeFile(path.join(cwd,'export.py'),script,{flag:'wx'});
          const env={...process.env,BLENDER_USER_RESOURCES:path.join(cwd,'blender-user')};
          const options={cwd,windowsHide:true,timeout:45000,env};
          const blender=process.env.SPARK_GEOMETRY_BLENDER||'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
          await runOwned(blender,['--background','--factory-startup','--disable-autoexec','--threads','1','--python-exit-code','1','--python','export.py'],options);
          for(const name of ['tags','data'])await fs.mkdir(path.join(cwd,name));
          const fbx=path.join(cwd,'platform.fbx');
          await runOwned(path.join(ceScenery,'tool.exe'),['fbx-to-jms',fbx,path.join(cwd,'platform.jms')],options);
          // The native file chooser is outside this isolated WebView. Supply
          // the selected FBX path directly. Subsequent editing uses the UI.
          const selected=await invoke(main,'import_asset',{id:project.id,path:fbx,libraryOnly:true});
          expect(selected.asset.name).toBe('platform.fbx');
          await invoke(main,'save_project',{project:selected.project});
          await main.reload();
          await openProject();
          const bin=path.join(cwd,'platform.bin'),before=await hash(bin);
          for(const [i,ext] of ['fbx','gltf','jms'].entries()){
            const file=path.join(cwd,'platform.'+ext);
            const model=await editCeScenery(main,opened,false,false,undefined,undefined,{file,x:60+6*i,slot:'metal2',importedNatively:ext==='fbx'});
            companions.push(model);
            console.log('Converted scenery saved',ext,JSON.stringify(model));
          }
          expect(await hash(bin)).toBe(before);
        }
      }
      if(ceSplitPad)artPad=splitFixture.output;
      else if(ceSurface){
        const dir=await finishStorage.createScratch('surface-fixture');
        const raw=await fs.readFile('crates/spark-core/tests/fixtures/landing_pad.obj','utf8');
        const chooseUv=await padArtworkUv(opened);
        artPad=path.join(dir,'landing_pad.obj');
        await fs.writeFile(artPad,raw.replace(/^vt ([01]) ([01])/gm,chooseUv),{flag:'wx'});
      }
      const checkScenery=async(build,state)=>{
        const {verifyCompiledScenery,padSeamX}=await import('../tests/ui/helpers/ceScenery.ts');
        const {inspection,project:compiled}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
        expect(inspection.sha256).toBe(build.sha256);
        const models=JSON.parse(await fs.readFile(path.join(path.dirname(build.output),'custom-model-verification.json'),'utf8'));
        expect(models).toHaveLength(1+companions.length);
        const verify=model=>{
          const matched=models.filter(item=>item.sourceSha256===model.assetSha256);
          expect(matched).toHaveLength(1);
          const native=matched[0];
          const row=verifyCompiledScenery(inspection,model,companions.length?native.tag:undefined);
          expect(native).toMatchObject({tag:row.tag,sourceSha256:model.assetSha256,renderTriangles:model.triangles});
          expect(native.collisionTriangles).toBeGreaterThan(0);
          expect(native.verifiedPlacements).toBeGreaterThan(0);
          expect(native.physics.surfaceSamples).toBe(7*(native.physics.sourceTriangles+native.collisionTriangles));
          expect(native.physics.maxSurfaceDistance).toBeLessThanOrEqual(.002);
          if(!native.physics.linked){
            expect(native.physics.jmsSha256).toBe(native.jmsSha256);
            expect(native.physics.sourceTriangles).toBe(native.renderTriangles);
          }
          if(model.linked){
            expect(native.physics.linked).toBe(true);
            expect(native.declaredTransferOrigin).toBe(model.origin);
            expect(native.jmsSha256).toMatch(/^[a-f0-9]{64}$/);
            expect(native.physics.jmsSha256).toMatch(/^[a-f0-9]{64}$/);
            expect(native.physics.jmsSha256).not.toBe(native.jmsSha256);
            expect(native.cacheSha256).toBe(build.sha256);
            const art=native.savedArtwork;
            if(model.guardian&&process.env.SPARK_QA_GUARDIAN_DETAIL==='1'){
              expect(art.detailRepeat).toBe(splitGuardian?6:2);
              if(splitGuardian){
                expect(art.detailBitmapId).not.toBe(art.bitmapId);
                expect(art.detailImage).toMatchObject({width:256,height:256,levels:9,format:'BGRA8',payloadSha256:guardianDetail});
              }
              const shader=inspection.tags.find(t=>t.id===art.shaderId);
              expect(shader?.fields.find(f=>f.key==='shader-primary-detail-bitmap')?.value).toBe(splitGuardian?art.detailBitmapId:art.bitmapId);
              console.log('Verified CE detail',art.bitmapId,art.detailRepeat);
            }
            expect(art).toMatchObject({path:model.shader,verifiedShaderImpact:'metal_thin',image:{...(model.guardian&&splitGuardian?{width:256,height:256,format:'DXT5',levels:9}:{width:model.guardian?512:128,height:model.guardian?1024:256,format:'DXT1',levels:model.guardian?11:7}),
              payloadSha256:model.payloadSha256}});
            const shaderTag=inspection.tags.find(t=>t.id===art.shaderId && t.class==='soso' && !t.external);
            expect(shaderTag?.fields.find(f=>f.key==='shader-base-bitmap')?.value).toBe(art.bitmapId);
            expect(inspection.tags.some(t=>t.id===art.bitmapId && t.class==='bitm' && !t.external)).toBe(true);
            native.placement={tagId:row.tagId,position:row.position};
            expect(native.physics.sourceTriangles).toBe(24);
            expect(native.physics.verifiedImpactTriangles).toBe(24);
            expect(native.physics.verifiedSourceTrianglesByImpact).toEqual({metal_thin:12,ice:12});
            // A runtime surface number alone must identify one material on this sign.
            const partitions=native.physics.compiledSurfaceMaterials.filter(p=>p.materials.length);
            expect(partitions).toHaveLength(1);
            expect([...new Set(partitions[0].materials)].sort((a,b)=>a-b)).toEqual([6,31]);
            // The ice group is physical only. It must not duplicate the visual DDS.
            const icePath=model.shader.replace(/_6$/,'_31');
            expect(inspection.tags.some(t=>t.class==='bitm'&&t.path.replaceAll('\\','/')===icePath)).toBe(false);
          }
          expect(native.fidelity.windingPreserved).toBe(true);
          expect(native.fidelity.shaderPaths).toEqual(model.secondSurface?[model.shader,model.secondSurface.shader].sort():[model.shader]);
          if(model.secondSurface){
            expect(native.fidelity.maxUvError).toBeLessThanOrEqual(.00005);
            expect(native.fidelity.minimumNormalDot).toBeGreaterThan(.999);
          }
          return {row,native};
        };
        const extraModels=companions.map(item=>verify(item).native);
        if(extraModels.length)console.log('Additional native models verified',build.sha256,JSON.stringify(extraModels));
        const {row,native}=verify(state);
        if(state.secondSurface){
          // Coplanar render groups can share a collision face. Read back the
          // compiled hull in model space, including both sides of the UV seam.
          const collision=await invoke(main,'preview_owned_object_collision',{
            projectId:compiled.id,tagId:row.tagId,sourceSha256:build.sha256,
          });
          expect(collision?.source).toBe('halo-model-collision');
          expect(collision.indices).toHaveLength(native.collisionTriangles*3);
          const seam=padSeamX-row.position[0];
          const xs=[-47,0,seam-.05,seam,seam+.05,47],ys=[-57,-29.65,0,29,57];
          let maxError=0;
          for(const x of xs)for(const y of ys){
            const hits=collisionHeights(collision.positions,collision.indices,x,y);
            const error=Math.max(Math.abs(Math.max(...hits)),Math.abs(Math.min(...hits)+.25));
            expect(error,'Compiled pad top and underside at '+x+', '+y).toBeLessThan(.002);
            maxError=Math.max(maxError,error);
          }
          row.collisionCoverage={seam,xs,ys,samples:xs.length*ys.length,maxError};
        }
        if(ceLod||ceTransfer){
          expect(native.near).toMatchObject({sourceSha256:state.lod.nearSha256,
            switchPixels:state.lod.switchPixels,renderTriangles:state.reduction.originalTriangles,
            fidelity:{windingPreserved:true,shaderPaths:[state.shader]}});
          expect(native.near.fidelity.maxUvError).toBeLessThanOrEqual(.00005);
          expect(native.near.jmsSha256).not.toBe(native.jmsSha256);
          expect(native.collisionTriangles).toBe(state.triangles);
        }else expect(native.near).toBeUndefined();
        if(ceReduced){
          const manifest=JSON.parse(await fs.readFile(path.resolve(path.dirname(build.output),'..','conversion-manifest.json'),'utf8'));
          expect(manifest.tiledModelToolSha256).toBe(await hash(path.join(invaderDirectory,'invader-model.exe')));
          expect(native.fidelity.maxUvError).toBeLessThanOrEqual(.00005);
          console.log('Tiled model verified',JSON.stringify({compiler:manifest.tiledModelToolSha256,cache:build.sha256,model:native}));
        }
        const standing=ceContact||ceTransfer?await observedPadHeight(status,build,state,opened.inspection.objects,inspection):undefined;
        return {...row,...(ceLod||ceTransfer?{near:native.near}:{}),sourceSha256:state.assetSha256,renderTriangles:state.triangles,collisionTriangles:native.collisionTriangles,standing,...(extraModels.length?{extraModels}: {})};
      };
      const checkSavedVehicle=async state=>{
        const {tagId,fieldKey,mask}=state;
        expect((await read()).project.tagEdits).toContainEqual({tagId,fieldKey,value:mask});
      };
      if(ceTransfer){
        await chooseTool(main,'Level editor');
        const {dragPairedModel}=await import('../tests/ui/helpers/ceModelTransfer.ts');
        const {far,near,donor}=transferFixture;
        const placement=await dragPairedModel(main,project.id,donor,far.id);
        initialScenery={...placement,projectId:project.id,lod:placement.detail,assetSha256:far.sha256,
          platform:true,triangles:far.triangles,reduction:{originalTriangles:near.triangles}};
        console.log('Saved transferred pair',JSON.stringify(initialScenery));
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        const restored=(await read()).project;
        expect(restored.ceSceneryLods?.[placement.assetId]).toEqual(placement.detail);
        expect(restored.scene.find(o=>o.id===placement.objectId)).toMatchObject({assetId:placement.assetId,
          position:placement.position,scale:placement.scale});
        expect(restored.ceSceneryMaterials?.[placement.assetId]).toEqual(donor.project.ceSceneryMaterials[far.id]);
        const source=(await invoke(main,'open_project',{id:donor.project.id})).project;
        expect(source.ceSceneryLods).toEqual(donor.project.ceSceneryLods);
        expect(source.assets).toEqual(donor.project.assets);
      }else if(ceLodView){
        const {editLodBoards}=await import('../tests/ui/helpers/ceScenery.ts');
        const {near,far}=signFixture;
        initialScenery=await editLodBoards(main,opened,near.id,far.id);
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        const restored=(await read()).project;
        expect(restored.ceSceneryLods?.[far.id]).toEqual({nearAssetId:near.id,nearSha256:near.sha256,farSha256:far.sha256,switchPixels:230});
        signFixture.positions=initialScenery.objectIds.map(id=>restored.scene.find(row=>row.id===id&&row.assetId===far.id).position);
        const {tagId,fieldKey,value}=initialScenery.artwork;
        expect(restored.tagEdits).toContainEqual({tagId,fieldKey,value});
      }else if(ceScenery){
        const {editCeScenery}=await import('../tests/ui/helpers/ceScenery.ts');
        initialScenery=await editCeScenery(main,opened,false,ceContact||signView,artPad,highPolyPath,undefined,ceLod,ceSplitPad);
        console.log('Saved custom scenery',JSON.stringify(initialScenery));
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        const restored=(await read()).project;
        if(ceSurface){
          if(process.env.SPARK_LIFECYCLE_CE_SURFACE_VIEW==='1'){
            const canvas=main.getByTestId('viewport').locator('canvas').first();
            const authoredLight=()=>canvas.evaluate((el,id)=>{
              const state=JSON.parse(el.dataset.gsObjectLighting??'null');
              return !state?.pending&&state?.lights.find(light=>light.id===id);
            },initialScenery.objectId);
            await expect.poll(async()=>Number((await authoredLight())?.scenerySamples??0),{timeout:60000}).toBeGreaterThan(0);
            console.log('Authored platform light',await authoredLight());
            if(ceSplitPad){
              // Keep the two native receipts independent. An input failure
              // must still fail the suite, after collecting the material views.
              try{
                pan=await middleButtonPan(main,canvas);
                step('Middle drag panned the Windows viewport and kept the project clean',pan);
              }catch(error){
                pan={error:String(error).slice(0,500)};
                console.warn('Native pan failed',pan.error);
                await expect(main.locator('.runtime-dock-save')).toHaveText('Saved');
              }
            }
          }
          for(const surface of ceSplitPad?[initialScenery,initialScenery.secondSurface]:[initialScenery]){
            const {tagId,fieldKey,value}=surface.artwork;
            expect(restored.ceSceneryMaterials?.[initialScenery.assetId]?.[surface.material]).toBe(surface.shader);
            expect(restored.tagEdits).toContainEqual({tagId,fieldKey,value});
            await expect.poll(async()=>JSON.parse(await main.getByTestId('viewport').getAttribute('data-viewport-bitmap-swaps')||'{}')[tagId],
              {timeout:30000}).toBe(value);
          }
        }
        for(const item of companions){
          expect(restored.ceSceneryMaterials?.[item.assetId]?.[item.material]).toBe(item.shader);
          expect(restored.scene.find(row=>row.id===item.objectId)?.position).toEqual(item.position);
          if(item.linked)await verifyLinkedSign(item);
        }
        expect(restored.ceSceneryMaterials?.[initialScenery.assetId]?.[initialScenery.material]).toBe(initialScenery.shader);
        expect(restored.scene.find(row=>row.id===initialScenery.objectId)?.position).toEqual(initialScenery.position);
      }else if(ceSourcePickup){
        const {editMapPickup}=await import('../tests/ui/helpers/cePlacements.ts');
        await chooseTool(main,'Level editor');
        initialPickup=await editMapPickup(main,opened);
        const saved=(await read()).project.tagEdits;
        expect(saved).toContainEqual(expect.objectContaining({fieldKey:'pickup-'+initialPickup.index+'-seconds',value:initialPickup.after}));
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        expect((await read()).project.tagEdits).toEqual(saved);
        step('Reopened saved original CE pickup settings before the source build');
      }else if(ceVehicles){
        const {editVehicleModes}=await import('../tests/ui/helpers/cePlacements.ts');
        initialVehicle=await editVehicleModes(main,opened);
        await checkSavedVehicle(initialVehicle);
        console.log('Vehicle modes saved',JSON.stringify(initialVehicle));
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        await checkSavedVehicle(initialVehicle);
      }else if(ceMoves){
        const {editOriginalPlacements}=await import('../tests/ui/helpers/cePlacements.ts');
        initialMoves=await editOriginalPlacements(main,project.scene);
        await checkSavedPlacements(read,initialMoves);
        console.log('Original placements saved',initialMoves.length);
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        await checkSavedPlacements(read,initialMoves);
      }else if(cePickup){
        if(ceTagRoundtrip){
          const {dragEditedScenery}=await import('../tests/ui/helpers/typedScenery.ts');
          await dragEditedScenery(main,tagRoundtrip.sourceId);
          const saved=(await read()).project;
          expect(saved.nativeAssetImports).toHaveLength(1);
          const [binding]=saved.nativeAssetImports;
          expect(binding).toMatchObject({tagClass:'scen',sourceSha256:tagRoundtrip.editedSha,sourceProjectId:tagRoundtrip.sourceId});
          const placed=saved.scene.filter(o=>o.sourceModel?.projectId===binding.sourceProjectId&&o.sourceModel?.tagId===binding.tagId);
          expect(placed).toHaveLength(1);
          expect(placed[0].position).toEqual([66,-120,4]);
          Object.assign(tagRoundtrip,{position:placed[0].position,nativePath:binding.nativePath.replaceAll('\\','/').toLowerCase(),
            objectId:placed[0].id,binding:binding.receiptSha256,importedFiles:binding.fileCount});
        }else{
          const {placeImportedPickup}=await import('../tests/ui/helpers/importedPickup.ts');
          await placeImportedPickup(main,tagRoundtrip?.sourceId);
          const destination=(await read()).project;
          initialPickup=pickupState(destination,tagRoundtrip?.editedSha??process.env.SPARK_CE_PICKUP_SHA,false);
          if(ceWeaponRoundtrip){
            const [binding]=destination.nativeAssetImports;
            const receipt=path.join(root,'library','asset-imports',destination.id,binding.id,'import.json');
            expect(await hash(receipt)).toBe(initialPickup.receipt);
            const saved=JSON.parse(await fs.readFile(receipt,'utf8'));
            expect(saved).toMatchObject({sourceProjectId:tagRoundtrip.sourceId,sourceSha256:tagRoundtrip.editedSha,
              targetProjectId:destination.id,sourceTagClass:'weap',nativePath:binding.nativePath});
            tagRoundtrip.importExtractionId=saved.extractionJobId;
            tagRoundtrip.reusedExport=saved.extractionJobId===tagRoundtrip.extractionId;
            console.log('Matched imported weapon receipt',JSON.stringify(tagRoundtrip));
          }
        }
        console.log('Cross-map tag saved',JSON.stringify(tagRoundtrip??initialPickup));
        await main.reload();
        await openProject();
        await chooseTool(main,'Level editor');
        if(ceTagRoundtrip){
          const restored=(await read()).project;
          expect(restored.nativeAssetImports[0].receiptSha256).toBe(tagRoundtrip.binding);
          expect(restored.scene.find(o=>o.id===tagRoundtrip.objectId)?.position).toEqual(tagRoundtrip.position);
        }else expect(pickupState((await read()).project,tagRoundtrip?.editedSha??process.env.SPARK_CE_PICKUP_SHA,false)).toEqual(initialPickup);
      }
      const deliveries=[];
      let deliveryBanks;
      const playAndRevise=async()=>{
      if(ceCustom){
        const {authorCustomMatch}=await import('../tests/ui/helpers/customMatch.ts');
        const {forerunnerGameType}=await import('../src/multiplayerSetup.ts');
        expect(await status()).toBeNull();
        const {gameTypeId,preview}=await authorCustomMatch(main,cePair,cePair&&!ceReduced);
        expect(gameTypeId).toBeTruthy();
        const server=(await read()).project.studio.server;
        const designs=server.gameTypes.filter(game=>game.id===gameTypeId);
        expect(designs).toHaveLength(1);
        expect(designs[0]).toMatchObject({name:'Private50',baseVariant:'oddball',scoreLimit:50,teamPlay:false});
        const rules=forerunnerGameType(designs[0],server.runtime);
        if('error' in rules)throw Error(rules.error);
        expect(preview).toBe(rules.text);
        hostRules={stem:rules.stem,text:preview};
        expectedGame={gameTypeId,gameTypeName:'Private50',gameTypeSha256:crypto.createHash('sha256').update(rules.text).digest('hex')};
        expect(await status()).toBeNull();
      }else if(!ceArena&&!ceScenery&&!ceVehicles&&!ceMoves&&!cePickup&&!ceSourcePickup)await chooseTool(main,'Level editor');
      let materials;
      if(ceMaterials){
        const {verifyMaterialLens,verifyMaterialBatch}=await import('./native-geometry-roundtrip.mjs');
        const inspector=main.getByRole('region',{name:'Inspector panel',exact:true});
        if(!await inspector.isVisible())await openDrawer(main,'Inspector');
        const {shaderId:lens,inspect,swatch,changes}=await verifyMaterialLens({page:main,opened,step});
        const batch=await verifyMaterialBatch({page:main,opened,step,shaderId:lens,inspect});
        const shaderId=batch.shaderId;
        // Don't accept a different shader or an unobserved preview on a future fixture.
        expect(shaderId).toBe(lens);
        expect(Math.max(...batch.cleared.map((v,i)=>Math.abs(v-batch.before[i])))).toBeLessThan(12);
        console.log('CE surface and preview',JSON.stringify({lens,swatch,changes,...batch}));
        const tags=new Map(opened.inspection.tags.map(tag=>[tag.id,tag]));
        const shader=tags.get(shaderId);
        const original=shader.fields.find(f=>f.key==='shader-base-bitmap').value;
        const surfaces=new Set(opened.inspection.renderMesh.materialRanges.map(r=>r.shaderTagId));
        const candidates=new Set([...surfaces].filter(id=>tags.get(id)?.class==='senv')
          .map(id=>tags.get(id).fields.find(field=>field.key==='shader-base-bitmap')?.value));
        // A CE bitmap stored in a shared resource map is eligible only when the
        // installed reader can resolve it against this exact project's pin.
        let replacement;
        const rejected=[];
        const {source}=(await read()).project;
        for(const id of [...candidates].sort((a,b)=>Number(!!tags.get(a)?.external)-Number(!!tags.get(b)?.external))){
          if(id===original||tags.get(id)?.class!=='bitm')continue;
          const ok=await invoke(main,'preview_owned_cache_bitmap',{projectId:project.id,bitmapTagId:id,imageIndex:0,mipLevel:0})
            .catch(error=>{rejected.push(String(error).slice(0,128));return null;});
          if(ok){
            expect(ok.sourceSha256).toBe(originalSha);
            if(ok.resourceSha256)expect(ok.resourceSha256).toBe(source.resourceSha256['bitmaps.map']);
            replacement=tags.get(id);
            break;
          }
        }
        if(!replacement)throw Error('No verified alternate terrain bitmap for '+shader.path+' ('+candidates.size+' candidates): '+[...new Set(rejected)].slice(0,3).join(' / '));
        console.log('CE verified replacement',shader.path,replacement.path);
        const slot=inspector.locator('.viewport-tags[data-tag-id="'+shaderId+'"]').getByRole('combobox',{name:'Bitmap',exact:true});
        const preview=()=>main.getByTestId('viewport').evaluate((v,id)=>JSON.parse(v.dataset.viewportBitmapSwaps??'{}')[id],shaderId);
        await expect(slot).toHaveValue(String(original));
        await slot.selectOption(String(replacement.id));
        await expect.poll(preview,{timeout:30000}).toBe(replacement.id);
        await slot.blur();
        await main.keyboard.press('Control+z');
        await expect(slot).toHaveValue(String(original));
        await expect.poll(preview).toBeUndefined();
        await main.keyboard.press('Control+y');
        await expect(slot).toHaveValue(String(replacement.id));
        await expect.poll(preview,{timeout:30000}).toBe(replacement.id);
        await main.keyboard.press('Control+s');
        const edited=async()=> (await read()).project.tagEdits.filter(edit=>edit.tagId===shaderId&&edit.fieldKey==='shader-base-bitmap');
        await expect.poll(edited).toEqual([{tagId:shaderId,fieldKey:'shader-base-bitmap',value:replacement.id}]);
        await main.reload();await openProject();await chooseTool(main,'Level editor');
        await expect.poll(preview,{timeout:60000}).toBe(replacement.id);
        materials={lens,swatch,changes,...batch,path:shader.path,old:tags.get(original).path,replacement:replacement.path};
        step('Changed a shared terrain image, undid and redid it, saved and reopened the viewport',materials);
      }
      const bar=main.locator(ceArena?'.forge-build-actions:visible':'.viewport-toolbar:visible');
      if(ceGroups){
        expect(project.quickForge.gameMode).toBe('slayer');
        const mode=bar.getByLabel('Private match game type',{exact:true});
        await expect(mode).toHaveValue('',{timeout:30000});
        for(const label of ['Race','Oddball','King of the Hill']){
          await mode.selectOption({label});
          await expect(bar.getByRole('button',{name:'Play',exact:true})).toHaveAttribute('title','Play '+label+' in a private match');
        }
      }
      const play=bar.getByRole('button',{name:'Play',exact:true});
      await expect(play).toBeEnabled({timeout:30000});
      await finishStorage.beginRendering?.('large');
      if(cePair||ceFlagPair){
        const toggle=bar.getByRole('checkbox',{name:'Two players on this PC',exact:true});
        await expect(toggle).not.toBeChecked();
        await toggle.check();
        await expect(toggle).toBeChecked();
        await admitTwoPlayers();
      }
      const observe=observedPair();
      if(ceVehicles)await bar.getByRole('checkbox',{name:'Check vehicles',exact:true}).check({timeout:15000});
      if(ceSourcePickup||(cePickup&&!ceTagRoundtrip))await bar.getByRole('checkbox',{name:'Check pickups',exact:true}).check({timeout:15000});
      const evidence=report.ceLocal={originalSha,stopped:false,pan};
      try{
        await play.click({timeout:10000});
        let running,firstLive,drivePhase,sceneryPhase;
        const pickupSamples=new Map();
        await expect.poll(async()=>{
          const error=bar.locator('.forge-play-status[role="alert"]');
          if(await error.count())throw Error('Play blocked: '+await error.innerText());
          const session=await status();
          if(ceScenery&&sceneryPhase!==(session?.phase??'building')){
            sceneryPhase=session?.phase??'building';
            console.log('Scenery Play',sceneryPhase,session?.compiledSha256,session?.detail);
          }
          if(!session)return false;
          expect(session.projectId).toBe(project.id);
          if(session.error||['failed','stopped'].includes(session.phase)){
            if(cePair||ceFlagPair)console.error('Last peer logs',session.consoleTail?.split('\n--- Private second player ---\n').map(s=>s.split(/\r?\n/).filter(l=>/error|game types:|network test:|Custom Edition map/.test(l)).slice(-3)));
            throw Error(session.error||session.detail);
          }
          if(ceGroups){
            expect(session.stockMode).toBe('king');
            expect(session.gameTypeId??null).toBeNull();
          }
          const log=cePair?observe(session):session.consoleTail??'';
          if((cePair||ceFlagPair)&&session.phase==='loading'&&!evidence.loading){
            evidence.loading=true;
            console.log('Pair starting',session.processId,session.guestProcessId);
          }
          evidence.sessionId??=session.id;
          expect(session.id).toBe(evidence.sessionId);
          if(ceCustom){
            evidence.mode??=log.match(/game types: loaded gs_private50\.toml as Private50 \(engine 3, score 50\)/)?.[0];
            evidence.selector??=log.match(/network test: game 1, file:gs_private50\b/)?.[0];
            const score=log.match(/network test: tick ([1-9]\d*) player 0: \([^\r\n]+? \| (playing to 50) \|/);
            if(score)evidence.score??={tick:Number(score[1]),goal:score[2]};
          }else if(ceCtf)evidence.mode??=log.match(/network test: game 1, ctf\b/i)?.[0];
          else if(ceGroups)evidence.mode??=log.match(/network test: game 1, king\b/i)?.[0];
          else evidence.mode??=log.match(/network test: game 1, slayer\b/i)?.[0];
          const spawn=log.match(/network test: tick [1-9]\d* player 0: \(-?\d+\.\d+ -?\d+\.\d+ -?\d+\.\d+\) h(\d+\.\d+)\/\d+\.\d+/);
          if(spawn&&Number(spawn[1])>0)evidence.spawn??=spawn[0];
          if(ceDrive){
            if(drivePhase!==session.phase){
              drivePhase=session.phase;
              console.log('Workshop play',drivePhase,session.compiledSha256,session.gameSha256,session.detail);
            }
            if(session.gameSha256){
              firstLive??=performance.now();
              if((!evidence.spawn||!evidence.mode)&&performance.now()-firstLive>10000){
                console.log('Workshop lobby or missing spawn',evidence,log.slice(-1450));
                throw Error('The loaded cache did not report both a live Workshop player and Slayer mode.');
              }
            }
          }
          if(cePowerups){
            evidence.camouflage??=log.match(/network test: tick [1-9]\d* player 0: \([^)]+\) h[1-9]\d*\.\d+\/\d+\.\d+ camo g\d+\/\d+/)?.[0];
            const timing=pickupTiming(pickupSamples,log,9);
            if(!session.gameSha256)return false;
            firstLive??=performance.now();
            if(!timing){
              if(performance.now()-firstLive>40000)throw Error('Missing pickup samples: '+JSON.stringify([...pickupSamples])+' '+log.slice(-680));
              return false;
            }
            expect(evidence.camouflage).toBeTruthy();
            evidence.pickupTiming=timing;
          }
          if(!evidence.mode||!evidence.spawn||!session.gameSha256||ceCustom&&(!evidence.selector||!evidence.score))return false;
          if(cePair&&!ceReduced&&!hasSeatReceipts(log))return false;
          running={...session,consoleTail:log};
          return true;
        },{timeout:180000,intervals:[750,1200]}).toBe(true).catch(async failure=>{
          if(ceScenery){
            const session=await status().catch(()=>null);
            const history=await invoke(main,'project_build_history',{id:project.id}).catch(()=>null);
            const build=history?.builds.find(b=>!previous.includes(b.id));
            const logs=await invoke(main,'bootstrap').then(data=>data.logs.filter(row=>row.projectId===project.id&&!previous.includes(row.jobId))).catch(()=>[]);
            const error=logs.filter(row=>['failed','blocked','cancelled'].includes(row.phase)||row.severity==='error').at(-1);
            console.error('Scenery build and play evidence',JSON.stringify({
              status:build?.status,hash:build?.sha256,message:build?.message?.slice(-480),
              phase:session?.phase,loaded:session?.gameSha256,mode:evidence.mode,spawn:evidence.spawn,
              lastJob:error?.message?.slice(-600)??logs.at(-1)?.message?.slice(-300),
              tail:session?.consoleTail?.slice(-480),
            }));
          }
          throw failure;
        });
        expect(running).toMatchObject({runtimeId:'openCe',phase:'running',localMatch:true,
          gameBuildId:running.compiledBuildId,gameSha256:running.compiledSha256});
        if(ceCustom){
          if(cePair){
            expect(running.localPair).toBe(true);
            expect(running.guestProcessId).toBeGreaterThan(0);
            expect(running.processId).not.toBe(running.guestProcessId);
            evidence.guestPid=running.guestProcessId;
          }
          expect(running).toMatchObject(expectedGame);
          Object.assign(evidence,expectedGame);
        }
        expect(previous).not.toContain(running.gameBuildId);
        let compiledCave;
        const build=(await invoke(main,'project_build_history',{id:project.id})).builds.find(b=>b.id===running.gameBuildId);
        expect(build).toMatchObject({status:'validated',target:'gbx-custom',sha256:running.gameSha256});
        expect(await hash(build.output)).toBe(running.gameSha256);
        expect(path.basename(build.output)).toBe(running.stagedMap+'.map');
        const runtimeSha=running.engineSha256['engine/forerunner.exe'];
        expect(runtimeSha).toBe(process.env.SPARK_QA_EXPECTED_RUNTIME);
        Object.assign(evidence,{runtimeSha,map:running.stagedMap,buildId:build.id,cache:build.sha256,gameSha256:running.gameSha256});
        if(ceMaterials){
          const {inspection}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(inspection.header.version).toBe(609);
          const norm=p=>p.toLowerCase().replaceAll('\\','/');
          const shaders=inspection.tags.filter(t=>t.class==='senv'&&norm(t.path)===norm(materials.path));
          expect(shaders).toHaveLength(1);
          const id=shaders[0].fields.find(f=>f.key==='shader-base-bitmap')?.value;
          const bitmap=inspection.tags.find(t=>t.class==='bitm'&&t.id===id);
          expect(bitmap&&norm(bitmap.path)).toBe(norm(materials.replacement));
          evidence.materials={...materials,compiledBitmap:bitmap.path};
          step('Read the requested terrain image from the CE609 map loaded by Forerunner',evidence.materials);
        }else if(ceTransfer){
          evidence.donorSha=transferFixture.donor.inspection.sha256;
          evidence.scenery=await checkScenery(build,initialScenery);
          step('The transferred CE scenery retained both levels, its shader and playable collision',evidence.scenery);
        }else if(ceLodView){
          const {inspection}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(inspection.sha256).toBe(build.sha256);
          const models=JSON.parse(await fs.readFile(path.join(path.dirname(build.output),'custom-model-verification.json'),'utf8'));
          expect(models).toHaveLength(2);
          const {near,far,floor,positions}=signFixture;
          const sign=models.find(m=>m.sourceSha256===far.sha256);
          expect(sign).toMatchObject({renderTriangles:12,collisionTriangles:12,near:{sourceSha256:near.sha256,renderTriangles:24,switchPixels:230}});
          expect(models.find(m=>m.sourceSha256===floor.sha256)?.collisionTriangles).toBe(12);
          const normalize=s=>s.replaceAll('\\','/').toLowerCase();
          const tag=inspection.tags.find(t=>t.class==='scen'&&normalize(t.path)===normalize(sign.tag));
          expect(tag).toBeTruthy();
          const placements=inspection.objects.filter(o=>o.kind==='Scenery'&&o.tagId===tag.id);
          expect(placements).toHaveLength(2);
          for(const pos of positions)expect(placements.some(o=>pos.every((v,i)=>Math.abs(v-o.position[i])<.001))).toBe(true);
          const shader='scenery/rocks/boulder_doublewide/shaders/boulder_doublewide';
          for(const model of [sign,sign.near])expect(model.fidelity).toMatchObject({windingPreserved:true,shaderPaths:[shader]});
          const surface=inspection.tags.find(t=>t.class==='soso'&&normalize(t.path)===shader);
          const bitmapId=surface.fields.find(f=>f.key===initialScenery.artwork.fieldKey).value;
          expect(normalize(inspection.tags.find(t=>t.class==='bitm'&&t.id===bitmapId).path)).toBe(initialScenery.artwork.path);
          evidence.signs={positions,model:sign.tag,near:near.sha256,far:far.sha256,cutoff:sign.near.switchPixels};
        }else if(ceDrive){
          const {inspection,project:compiled}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(inspection.header).toMatchObject({version:609,scenarioType:1});
          expect(inspection.sha256).toBe(build.sha256);
          const receipt=await invoke(main,'quickforge_build_report',{projectId:project.id});
          expect(receipt.status).toBe('validated');
          expect(receipt.build.sha256).toBe(build.sha256);
          const starts=inspection.objects.filter(row=>row.kind==='Player spawn');
          expect(starts).toHaveLength(4);
          const collisionTriangles=inspection.mesh.indices.length/3;
          expect(collisionTriangles).toBeGreaterThan(0);
          evidence.workshop={starts:starts.length,collisionTriangles,scenario:inspection.scenarioPath,sources:await arenaSourceFiles(receipt,hash,true)};
          if(ceCave){
            expect(starts.map(s=>s.position[1]).sort((a,b)=>a-b)).toEqual([-1.5,-.5,.5,1.5]);
            for(const start of starts)expect(start.position[0]).toBe(-10);
            compiledCave={inspection,project:compiled};
            evidence.workshop.cave=checkCaveRoute(inspection.mesh);
            step('Verified compiled floors, steps, clear lanes and both cave rims',evidence.workshop);
          }else if(ceTerrain){
            expect(starts.map(s=>s.position[1]).sort((a,b)=>a-b)).toEqual([-1.5,-.5,.5,1.5]);
            for(const s of starts)expect(s.position[0]).toBe(-5);
            evidence.workshop.ridge=checkTerrainRoute(inspection.mesh);
            evidence.workshop.paint=checkTerrainPaint(inspection);
            step('Read back CE terrain collision on both slopes and across the turned seam',evidence.workshop);
          }else{
            const vehicles=inspection.objects.filter(row=>row.kind==='Vehicle');
            expect(vehicles).toHaveLength(ceVehicleGroup?2:1);
            if(ceVehicleGroup){
              const {verifyCompiledVehicleModes}=await import('../tests/ui/helpers/cePlacements.ts');
              const [binding]=project.nativeAssetImports.filter(b=>b.tagClass==='vehi'&&b.sourceProjectId===opened.project.id);
              expect(binding.sourceSha256).toBe(originalSha);
              const rows=[];
              for(const [index,p] of project.quickForge.placements.entries()){
                expect(vehicles[index].position).toEqual(p.position);
                rows.push(await verifyCompiledVehicleModes(build.output,{
                  id:vehicles[index].id,team:p.team,mask:p.vehicleSpawnFlags,nativePath:binding.nativePath,
                }));
              }
              expect(rows.map(row=>row.mask)).toEqual([0xf07,0xe0e]);
              evidence.workshop.vehicles=rows;
              console.log('Read back both vehicle modes',JSON.stringify(rows));
            }
            expect(vehicles[0].position).toEqual([ceBranch?28:5,0,.5]);
            evidence.workshop.vehicle=vehicles[0].position;
            evidence.workshop.clearanceProbes=checkWorkshopRoute(inspection.mesh);
          }
          if(ceBranch){
            const actual=await invoke(main,'inspect_map_ambience',{projectId:compiled.id,bspIndex:0});
            expect(actual.sourceSha256).toBe(build.sha256);
            const bsp=actual.bsps[0];
            expect(bsp.portalCount).toBeGreaterThanOrEqual(4);
            expect(bsp.clusters.length).toBeGreaterThanOrEqual(2);
            expect(bsp.pvsSha256).toMatch(/^[a-f0-9]{64}$/);
            evidence.workshop.visibility={areas:bsp.clusters.length,doors:bsp.portalCount,pvs:bsp.pvsSha256};
            step('Reopened the compiled arched road with native visibility and collision',evidence.workshop);
          }
        }else if(ceGroups){
          const {inspection,project:compiled}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(compiled.id).not.toBe(project.id);
          evidence.importedArenaId=compiled.id;
          const {verifyCeObjectiveGroups}=await import('../tests/ui/helpers/ceObjectiveNative.ts');
          evidence.groups=verifyCeObjectiveGroups(await fs.readFile(build.output),inspection,project.quickForge,build.sha256);
          step('Verified separate native hill and teleporter groups in the loaded King map',evidence.groups);
        }else if(ceCtf){
          const {inspection}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(inspection.header).toMatchObject({version:609,scenarioType:1});
          expect(inspection.sha256).toBe(build.sha256);
          const bytes=await fs.readFile(build.output);
          const scenario=inspection.tags.find(t=>t.class==='scnr').dataOffset;
          function rows(offset,count,stride){
            expect(bytes.readUInt32LE(scenario+offset)).toBe(count);
            const begin=bytes.readUInt32LE(16)+bytes.readUInt32LE(scenario+offset+4)-0x40440000;
            expect(begin).toBeGreaterThanOrEqual(bytes.readUInt32LE(16));
            expect(begin+count*stride).toBeLessThanOrEqual(bytes.length);
            return Array.from({length:count},(_,i)=>begin+i*stride);
          }
          const vector=p=>[0,4,8].map(n=>bytes.readFloatLE(p+n));
          const distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
          const flags=rows(0x378,2,148),starts=rows(0x354,12,52);
          for(const f of project.quickForge.objectives){
            const row=flags.find(p=>bytes.readUInt16LE(p+16)===0&&bytes.readUInt16LE(p+18)===f.team);
            expect(row).toBeDefined();
            expect(distance(vector(row),f.position)).toBeLessThan(.001);
            expect(Math.cos(bytes.readFloatLE(row+12)-f.facing)).toBeCloseTo(1,4);
          }
          const eligible=starts.filter(p=>bytes.readUInt16LE(p+20)===1);
          expect(eligible).toHaveLength(8);
          for(const s of project.quickForge.spawns.filter(s=>s.gameModes.includes('ctf'))){
            const row=eligible.find(p=>bytes.readUInt16LE(p+16)===s.team&&distance(vector(p),s.position)<.001);
            expect(row).toBeDefined();
            expect(Math.cos(bytes.readFloatLE(row+12)-s.facing)).toBeCloseTo(1,4);
          }
          const spawn=evidence.spawn.match(/\((-?\d+\.\d+) (-?\d+\.\d+) /);
          const used=eligible.find(p=>Math.hypot(...vector(p).slice(0,2).map((x,i)=>x-Number(spawn[i+1])))<.02);
          expect(used).toBeDefined();
          evidence.arena={starts:starts.length,ctf:eligible.length,flags:flags.slice().sort((a,b)=>bytes.readUInt16LE(a+18)-bytes.readUInt16LE(b+18)).map(vector),team:bytes.readUInt16LE(used+16),collisionTriangles:inspection.mesh.indices.length/3};
          if(ceFlagPair){
            expect(running).toMatchObject({localPair:true,campaignPair:false,gameTypeId:null});
            expect(running.guestProcessId).toBeGreaterThan(0);
            expect(running.processId).not.toBe(running.guestProcessId);
            evidence.arena.clients=pairedCtfStarts(running.consoleTail,eligible,bytes,vector);
          }
          step('Verified flag positions, team starts and a live CTF spawn',evidence.arena);
        }else if(ceArena){
          const {inspection,project:compiledArena}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          if(cePowerups)evidence.importedPowerupId=compiledArena.id;
          expect(inspection.header).toMatchObject({version:609,scenarioType:1});
          expect(inspection.sha256).toBe(build.sha256);
          const starts=inspection.objects.filter(row=>row.kind==='Player spawn');
          expect(starts).toHaveLength(32);
          const pickups=inspection.objects.filter(row=>row.kind==='Netgame item');
          expect(pickups).toHaveLength(1+(cePowerups?project.powerups.length:0));
          if(cePowerups)for(const recipe of project.powerups)
            expect(pickups.some(item=>Math.hypot(...item.position.map((n,i)=>n-recipe.position[i]))<.001)).toBe(true);
          const weapon=inspection.tags.find(tag=>tag.class==='weap'&&tag.path.replaceAll('\\','/')==='weapons/shotgun/shotgun');
          expect(weapon).toBeTruthy();
          const collisionTriangles=inspection.mesh.indices.length/3;
          expect(collisionTriangles).toBeGreaterThan(0);
          const spawn=evidence.spawn.match(/\((-?\d+\.\d+) (-?\d+\.\d+) /);
          expect(starts.some(row=>Math.hypot(row.position[0]-Number(spawn[1]),row.position[1]-Number(spawn[2]))<0.02)).toBe(true);
          evidence.arena={starts:starts.length,weapon:weapon.path,collisionTriangles,scenario:inspection.scenarioPath,pickup:pickups[0].position};
          if(cePowerups)Object.assign(evidence.arena,{powerups:project.powerups.length,camouflage:evidence.camouflage});
          if(exportedArena||arenaBrushes){
            const receipt=await invoke(main,'quickforge_build_report',{projectId:project.id});
            expect(receipt.status).toBe('validated');
            if(exportedArena)expect(receipt.jobId).not.toBe(exportedArena.id);
            expect(receipt.build.sha256).toBe(build.sha256);
            const current=await arenaSourceFiles(receipt,hash);
            if(exportedArena)expect(current).toEqual(exportedArena.sources);
            if(arenaBrushes)evidence.arena.brushes=await checkArenaBrushes(inspection,receipt,arenaBrushes);
            evidence.arena.sources=current;
            evidence.arena.rampArea=rampFootprint(inspection.mesh);
          }
          step('Verified the CE arena BSP, native starts and weapon with a live Slayer spawn',evidence.arena);
        }else if(cePair&&!ceReduced){
          evidence.peers=await checkPlayedLoadouts(main,project.id,build,running.consoleTail);
          console.log('Initial CE pair verified',JSON.stringify(evidence));
          running=await revisePair(main,bar,project.id,running,evidence,status,read,hash);
        }else if(ceScenery){
          const {editCeScenery}=await import('../tests/ui/helpers/ceScenery.ts');
          if(ceReduced)evidence.peers=await checkPairedPad(status,running,build,4);
          evidence.scenery=await checkScenery(build,initialScenery);
          console.log('First custom scenery build',JSON.stringify(evidence));
          if(ceDelivery)deliveries.push(await sharePadRevision(project.id,build,4,hash));
          if(reviseSign)await reviseSign();
          const next=signView?initialScenery:await editCeScenery(main,opened,true,ceContact,artPad,highPolyPath,undefined,ceLod,ceSplitPad);
          const revision=await playCeRevision(main,bar,project.id,running,evidence,status,hash);
          running=revision.second;
          evidence.revision.scenery=await checkScenery(revision.build,next);
          if(signView)revisedSurface=revision.build;
          if(ceDelivery)deliveries.push(await sharePadRevision(project.id,revision.build,5,hash));
          expect(evidence.revision.scenery.tag).toBe(evidence.scenery.tag);
          if(ceSurface){
            expect(next.position).toEqual(initialScenery.position);
            expect(next.artwork.value).not.toBe(initialScenery.artwork.value);
            if(ceSplitPad){
              expect(next.artwork.value).toBe(initialScenery.secondSurface.artwork.value);
              expect(next.secondSurface.artwork.value).toBe(initialScenery.artwork.value);
            }
            revisedSurface=revision.build;
          }else if(ceContact){
            const rise=evidence.revision.scenery.standing.second.z-evidence.scenery.standing.second.z;
            expect(rise).toBeCloseTo(1,2);
            step('Forerunner player rested one unit higher after raising only the imported pad',{rise});
          }
          step('Saved, built and loaded two revisions with native OBJ scenery',evidence.revision);
        }else if(ceSourcePickup){
          const {verifyRebuiltPickup}=await import('../tests/ui/helpers/cePlacements.ts');
          const checked=await verifyRebuiltPickup(build.output,opened.project.source.preservedPath,initialPickup);
          await expect.poll(async()=>{
            const current=await status();
            return current?.phase==='running'&&current.id===running.id&&current.gameSha256===build.sha256
              ?current.pickupRules?.find(row=>row.index===checked.index):undefined;
          },{timeout:15000}).toMatchObject({seconds:checked.seconds,confirmed:true});
          await expect(bar.locator('.forge-combat-report summary').filter({hasText:'Pickup settings'}))
            .toContainText('1/1 matched');
          expect(await hash(opened.project.source.preservedPath)).toBe(originalSha);
          evidence.sourcePickup={...checked,confirmed:true};
          step('Verified CE source pickup identity, pose, game filters and live delay',evidence.sourcePickup);
        }else if(ceVehicles){
          const {editVehicleModes}=await import('../tests/ui/helpers/cePlacements.ts');
          evidence.vehicle=await checkVehicleRules(main,bar,running,build,initialVehicle,status);
          console.log('First live vehicle count',JSON.stringify(evidence));
          const imported=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
          expect(imported.inspection.sha256).toBe(build.sha256);
          expect(imported.project.id).not.toBe(project.id);
          evidence.importedVehicleId=imported.project.id;
          const next=await editVehicleModes(main,opened,true);
          await checkSavedVehicle(next);
          const revision=await playCeRevision(main,bar,project.id,running,evidence,status,hash);
          running=revision.second;
          const revised=await checkVehicleRules(main,bar,running,revision.build,next,status);
          console.log('Revised vehicle count',JSON.stringify(revised));
          evidence.revision.vehicle=revised;
          const delta=(next.mask&1)-(initialVehicle.mask&1);
          expect(revised.observed.count-evidence.vehicle.observed.count).toBe(delta);
          step('Verified vehicle mode changes in the compiled scenario and live Slayer roster',evidence.revision);
        }else if(ceMoves){
          const {editOriginalPlacements,verifyCompiledPlacements}=await import('../tests/ui/helpers/cePlacements.ts');
          evidence.placements=await checkNativeStart(running,await verifyCompiledPlacements(build.output,initialMoves),project.scene,status);
          console.log('Compiled original placements',JSON.stringify(evidence));
          const next=await editOriginalPlacements(main,project.scene,true);
          await checkSavedPlacements(read,next);
          const revision=await playCeRevision(main,bar,project.id,running,evidence,status,hash);
          running=revision.second;
          evidence.revision.placements=await checkNativeStart(running,await verifyCompiledPlacements(revision.build.output,next),project.scene,status);
          step('Original placements saved, compiled, played and revised',evidence.revision);
        }else if(cePickup){
          evidence.donorSha=process.env.SPARK_CE_PICKUP_SHA;
          if(ceTagRoundtrip){
            const {inspection}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
            expect(inspection.sha256).toBe(build.sha256);
            const rock=inspection.tags.find(t=>t.class==='scen'&&t.path.replaceAll('\\','/').toLowerCase()===tagRoundtrip.nativePath);
            expect(rock).toBeTruthy();
            const compiledRadius=rock.fields.find(f=>f.key==='bounding-radius').value;
            expect(compiledRadius).toBeCloseTo(tagRoundtrip.after,5);
            const placed=inspection.objects.filter(o=>o.tagId===rock.id&&o.kind==='Scenery');
            expect(placed).toHaveLength(1);
            expect(placed[0].position).toEqual(tagRoundtrip.position);
            const samples=new Map();
            await expect.poll(async()=>{
              const current=await status();
              expect(current.gameSha256).toBe(build.sha256);
              for(const match of current.consoleTail.matchAll(/network test: tick (\d+) player 0: \((-?[\d.]+) (-?[\d.]+) (-?[\d.]+)\) h([\d.]+)\//g)){
                const [tick,x,y,z,h]=match.slice(1).map(Number);
                if(tick>=90)samples.set(tick,{tick,x,y,z,h});
              }
              return samples.size;
            },{timeout:18000}).toBeGreaterThanOrEqual(2);
            const ticks=[...samples.values()];
            const contact=ticks.every(t=>Math.hypot(t.x-66,t.y+120)<.05&&Math.abs(t.z-4)<1.5&&Math.abs(t.z-ticks[0].z)<.01&&t.h>0);
            expect(contact).toBe(true);
            evidence.tagRoundtrip={...tagRoundtrip,compiledRadius,ticks,contact};
            step('Verified the reimported scenery field and placement on the live CE cache',evidence.tagRoundtrip);
          }else{
            evidence.pickup=await observeImportedPickup(main,bar,status,running,initialPickup);
            console.log('First live imported pickup',JSON.stringify(evidence));
            if(ceWeaponRoundtrip){
              const {inspection}=await invoke(main,'open_built_map',{projectId:project.id,buildId:build.id});
              expect(inspection.sha256).toBe(build.sha256);
              expect(initialPickup.nativePath).not.toBe('weapons/shotgun/shotgun');
              const imported=inspection.tags.find(t=>t.class==='weap'&&t.path.replaceAll('\\','/').toLowerCase()===initialPickup.nativePath);
              const compiled=weaponFields(imported);
              expect(compiled).toEqual(tagRoundtrip.after);
              evidence.tagRoundtrip={...tagRoundtrip,compiled};
              step('Verified imported shotgun settings and live pickup identity',evidence.tagRoundtrip);
            }else running=await revisePickup(main,bar,project.id,running,evidence,status,read,hash,evidence.donorSha);
          }
        }
        await bar.getByRole('button',{name:'Stop playtest',exact:true}).click({timeout:10000});
        await expect.poll(status,{timeout:20000}).toMatchObject({id:running.id,phase:'stopped',processId:null});
        evidence.stopped=true;
        console.log('Local match verified',JSON.stringify(evidence));
        if(ceDelivery)deliveryBanks=running.ceResourceSha256;
        if(ceVehicles){
          evidence.directVehicle=await verifyCopiedVehicle(main,evidence.importedVehicleId,build,initialVehicle,evidence.vehicle,runtimeSha,status,hash);
          step('Reopened a built map without a kit and verified the edited vehicle count in Slayer',evidence.directVehicle);
        }else if(cePowerups){
          evidence.batchPickup=await checkPickupBatch(main,evidence.importedPowerupId,build,runtimeSha,status,hash);
          step('Revised only the 32 power-up timers and confirmed delayed camouflage reacquisition',evidence.batchPickup);
        }else if(ceDrive){
          evidence.drive=await verifyWorkshopDrive(build,evidence,running.ceResourceSha256,hash);
          step(ceCave?'Walked through both cave mouths and back':ceTerrain?'Walked over the terrain ridge and back':ceBranch?'Drove the arch and walked through the turn in both directions':
            'Boarded the driver seat and crossed both doorways out and back, then walked the route',evidence.drive);
          console.log('Workshop traversal verified',JSON.stringify(evidence));
          if(!ceBranch&&!ceTerrain&&!ceCave&&!ceVehicleGroup){
            const {workshopStructureErrors}=await import('../tests/ui/helpers/ceWorkshopDrive.ts');
            evidence.diagnostics=await workshopStructureErrors(main,project.id,build.id);
            step('A failed revision identified the structure errors without replacing the last good cache',evidence.diagnostics);
          }
          if(ceCave){
            // Reuse the map that open_built_map added during collision readback.
            expect(compiledCave.inspection.sha256).toBe(evidence.gameSha256);
            await main.reload();
            const {browseCompiledTags}=await import('../tests/ui/helpers/typedScenery.ts');
            evidence.tagBrowser=await browseCompiledTags(main,opened,compiledCave);
            step('Switched CE maps, followed a weapon to its native model and restored the original scenario', evidence.tagBrowser);
          }
          expect(await hash(build.output)).toBe(build.sha256);
        }else if(ceLodView){
          evidence.lodView=await verifyPadCaptures(build,null,evidence,running.ceResourceSha256,hash,true);
          step('The distant sign alone changed silhouette under forced full detail',evidence.lodView);
        }else if(signPair){
          evidence.signPeers=await verifyCustomPeers(build,null,evidence,running.ceResourceSha256,hash);
          step('Both clients agreed on sign contact and the clear lane',evidence.signPeers);
        }else if(signView){
          if(splitGuardian){
            await main.reload();await openProject();await chooseTool(main,"Level editor");
            const item=companions.find(item=>item.guardian);
            await verifyLinkedSign(item);
            await chooseTool(main,'Asset workshop');
            const workshop=main.locator('.workshop-page:visible');
            const row=workshop.locator('button.asset-item[data-asset-id="'+item.assetId+'"]');
            await row.click();
            await expect(row).toContainText('6× detail');
            const include=workshop.getByRole('checkbox',{name:/Include the saved texture and 6× detail/});
            await include.check();
            const filename='gs_asset_'+item.assetId.slice(0,8)+'_dds.obj';
            const obj=await readExportPayload(main,workshop.getByRole('button',{name:'Export selected mesh OBJ',exact:true}),filename);
            await expect(include).not.toBeChecked();
            expect(obj.startsWith('# spark-dds-v1 '+guardianPayload+'\n')).toBe(true);
            expect(obj).toContain('# spark-detail-v1 '+guardianDetail+'\n');
            expect(obj).toContain('# spark-collision-v1\n');
            const target=path.join(root,filename);
            await fs.writeFile(target,obj,{flag:'wx'});
            const copy=await invoke(main,'import_asset',{id:project.id,path:target,libraryOnly:true});
            expect(copy.mesh.artworkSha256).toBe(guardianPayload);
            expect(copy.mesh.artworkDetailSha256).toBe(guardianDetail);
            expect(copy.mesh.artworkDetailRepeat).toBe(6);
            expect(copy.mesh.artworkMaterials[item.material]).toBe('metal_thin');
            expect(copy.mesh.linkedCollisionBounds).toHaveLength(2);
            expect(copy.project.scene.find(r=>r.id===item.objectId)?.assetId).toBe(item.assetId);
            evidence.layeredExport={sha:copy.asset.sha256,detail:guardianDetail,repeat:6};
            console.log('Verified CE detail export',JSON.stringify(evidence.layeredExport));
          }
          evidence.signFrames=await verifyPadCaptures(build,revisedSurface,evidence,running.ceResourceSha256,hash);
          step('Changed sign artwork in matched CE views',evidence.signFrames);
        }else if(ceSurface){
          evidence.padFrames=await verifyPadCaptures(build,revisedSurface,evidence,running.ceResourceSha256,hash);
          step('Both CE pad revisions showed the assigned artwork under a stationary player',{frames:evidence.padFrames});
        }else if(ceGroups){
          expect((await read()).project.quickForge.gameMode).toBe('slayer');
          evidence.kingWalk=await verifyWorkshopDrive(build,evidence,running.ceResourceSha256,hash);
          step('Verified time on hill and both teleporter channels on the same life',evidence.kingWalk);
          evidence.ceCopies=await verifyImportedCeModes(main,evidence.importedArenaId,build.sha256,runtimeSha,hash);
          step('Race and Oddball reused one CE copy and Team Slayer loaded the revised weapon',evidence.ceCopies);
        }else if(ceCtf&&!ceFlagPair){
          evidence.capture=await verifyWorkshopDrive(build,evidence,running.ceResourceSha256,hash);
          step('Carried the opposing flag home and scored on the compiled map',evidence.capture);
        }else if(ceFlagPair){
          expect((await status()).guestProcessId).toBeNull();
          step('Both players agreed on opposing starts and the private pair stopped',evidence.arena.clients);
          evidence.capture=await verifyWorkshopDrive(build,evidence,running.ceResourceSha256,hash);
          step('Host and guest saw the same flag capture and final score',evidence.capture);
        }else if(cePair){
          expect((await status()).guestProcessId).toBeNull();
          step('Played and revised both clients from the Level editor',evidence.revision);
        }else if(ceCustom){
          evidence.peers=await verifyCustomPeers(build,hostRules,evidence,running.ceResourceSha256,hash);
          step('Two private clients played the new CE map with host-only Workshop rules',evidence.peers);
        }
      }finally{
        const session=await status();
        if(session?.projectId===project.id&&!['failed','stopped'].includes(session.phase))
          await invoke(main,'runtime_rebuild_stop',{sessionId:session.id});
      }
      step(ceCave?'Crossed the reopened cave in both directions':ceTerrain?'Crossed the reopened terrain ridge in both directions':ceDrive?'Drove the reopened Workshop cache through both rooms':ceGroups?'King loaded the copied objectives and stopped':ceCtf?'Copied bases loaded in CTF and stopped':ceArena?'The named Test Arena loaded in Slayer and stopped':ceCustom?'Level editor Play loaded Private50 Oddball, spawned a player, confirmed a 50-point goal and stopped':
        'Level editor Play compiled the imported CE map, spawned a local Slayer player and stopped',evidence);
      };
      if(!cePreflight&&!(ceLod&&process.env.SPARK_LIFECYCLE_CE_WORKSHOP_ONLY==='1')) await playAndRevise();
      // The session and stop checks above belong to the creator's library.
      // Do not query its runtime owner after relaunching as the recipient.
      if(ceDelivery){
        const evidence=report.ceLocal;
        expect(evidence.stopped).toBe(true);
        evidence.delivery=await receivePadRevisions(deliveries,evidence,hostRules,deliveryBanks,hash);
        step('Both clients stood on the delivered revision and the separately restored original',evidence.delivery);
      }
      if(ceLod){
        // A second copy must come from the selected row in the Workshop, even
        // when the original is first in the list. Undo restores the played map.
        const restored=(await read()).project;
        const saved=restored.assets.find(a=>a.id===initialScenery.assetId);
        expect(restored.ceSceneryLods?.[saved.id]).toEqual(initialScenery.lod);
        await chooseTool(main,'Asset workshop');
        const workshop=main.locator('.workshop-page:visible');
        const item=workshop.locator('button.asset-item').filter({has:main.getByText(saved.name,{exact:true})});
        await item.click({timeout:15000});
        await expect(item).toHaveClass(/selected/);
        const place=workshop.getByRole('button',{name:'Place in scene',exact:true});
        await expect(place).toBeEnabled({timeout:20000});
        await place.click();
        const toggle=main.getByRole('button',{name:'World Outliner',exact:true});
        await expect(toggle).toBeVisible({timeout:15000});
        if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
        const tree=main.getByRole('complementary',{name:'World Outliner',exact:true});
        const query=tree.getByLabel('Search scene objects');
        // The placement keeps its original GLB name while the new row uses
        // the reduced OBJ filename. Match their common stem and assert IDs.
        await query.fill('landing_pad');
        const rows=tree.locator('.object-row[data-asset-id="'+saved.id+'"]');
        try{ await expect(rows).toHaveCount(2,{timeout:15000}); }
        catch(error){
          console.log('Placement diagnostics',JSON.stringify({rows:await tree.locator('.object-row[data-asset-id]').allTextContents(),
            message:await main.getByRole('alert').allTextContents(),saved:await main.locator('.runtime-dock-save').allTextContents()}));
          throw error;
        }
        const ids=()=>rows.evaluateAll(items=>items.map(x=>x.getAttribute('data-object-id')).sort());
        const placed=await ids();
        expect(placed).toContain(initialScenery.objectId);
        expect(new Set(placed).size).toBe(2);
        await query.blur();
        await main.keyboard.press('Control+z');
        await expect(rows).toHaveCount(1);
        expect(await ids()).toEqual([initialScenery.objectId]);
        await main.keyboard.press('Control+y');
        await expect(rows).toHaveCount(2);
        expect(await ids()).toEqual(placed);
        await main.keyboard.press('Control+z');
        await expect(rows).toHaveCount(1);
        await expect(main.locator('.runtime-dock-save')).toHaveText('Saved');
        report.workshop={asset:saved.id,placed};
        step('Asset workshop placed the selected copy once and Undo and Redo preserved its identity',{asset:saved.id,placed});
      }
      expect(await hash(map)).toBe(originalSha);
      expect(await hashTag()).toBe(originalTagSha);
    }else if(lightingSource){
      const donorMap=process.env.SPARK_LIFECYCLE_NATIVE_DONOR;
      let donorSha,binding;
      if(donorMap){
        donorSha=await hash(donorMap);
        const {settings}=await invoke(main,'bootstrap');
        await invoke(main,'save_settings',{settings:{...settings,invaderDirectory:path.resolve(invaderDirectory),autoBuild:false}});
        await chooseTool(main,'Level editor');
        const library=main.locator('.viewport-asset-library:visible');
        if(!await library.isVisible())await openDrawer(main,'Asset Library');
        const indexed=library.getByRole('region',{name:'Assets in other maps'});
        await indexed.getByLabel('Browse indexed maps by location').selectOption('MCC Halo 1');
        await library.getByLabel('Asset library type').selectOption('weap');
        await library.getByLabel('Search loaded assets').fill('weapons/pistol/pistol');
        const hit=indexed.getByRole('button',{name:/Load pistol from bloodgulch.*MCC Halo 1/i}).first();
        await hit.scrollIntoViewIfNeeded();
        const box=await hit.boundingBox(),view=await main.getByTestId('viewport').boundingBox();
        await main.mouse.move(box.x+box.width/2,box.y+box.height/2);
        await main.mouse.down();
        await main.mouse.move(view.x+view.width/2,view.y+view.height/2,{steps:12});
        await main.mouse.up();
        const placed=main.locator('.viewport-object-actions strong').filter({hasText:/^pistol$/i});
        try{await placed.or(library.getByRole('button',{name:/Retry placing/})).first().waitFor({timeout:90000});
          await expect(placed).toBeVisible();
        }catch(e){console.log('DONOR error',await library.locator('.asset-placement-unavailable').allInnerTexts(),await main.locator('.toast').allInnerTexts());throw e;}
        await main.keyboard.press('Control+s');
        await expect.poll(async()=>(await read()).project.nativeAssetImports?.length).toBe(1);
        binding=(await read()).project.nativeAssetImports[0];
        console.log('DONOR saved',JSON.stringify(binding));
        expect(binding.sourceSha256).toBe(donorSha);
        expect(binding.fileCount).toBeGreaterThan(1);
        await main.reload();await openProject();
        const restored=(await read()).project;
        expect(restored.nativeAssetImports[0]).toEqual(binding);
        expect(restored.scene.some(row=>row.sourceModel?.tagId===binding.tagId)).toBe(true);
        await chooseTool(main,'Build & playtest');
      }
      console.log('Build screen',(await main.locator('body').innerText()).slice(0,360));
      await main.getByRole('button',{name:/^(Save & )?build for Chupathingy/i}).click({timeout:8000});
      const parent=await buildAfter([]);
      const page=Number(process.env.SPARK_LIFECYCLE_LIGHTMAP_PAGE??0);
      const level=path.basename(map,'.map').toLowerCase();
      expect(level).toMatch(/^[a-z0-9_]+$/);
      const art=['1','inspector'].includes(process.env.SPARK_LIFECYCLE_NATIVE_ART);
      let built,dimensions,targetsToBake,scratch,file;
      if(patrolTest){
        const scenario=opened.inspection.tags.find(row=>row.class==='scnr');
        expect(scenario).toBeTruthy();
        const sourceReview=()=>invoke(main,'native_tag_context',{projectId:project.id,tagId:scenario.id});
        const routeName='gs_valley_patrol';
        const readRoute=async()=> (await sourceReview()).commandSource.lists.find(row=>row.name===routeName);
        const original=await sourceReview();
        expect(await readRoute()).toBeUndefined();
        await chooseTool(main,'AI & scenario');
        const panel=main.locator('.native-tag-operations:visible');
        const expand=async details=>{
          await expect(details).toHaveCount(1);
          if(await details.getAttribute('open')===null)await details.locator(':scope > summary').click();
        };
        await expand(panel);
        const form=panel.locator('.native-command-lists');
        await expand(form);await expand(form.locator('.native-command-create'));
        const press=async (name,region=form)=>{
          const button=region.getByRole('button',{name,exact:true});
          await revealPagedControl(button);await button.click({timeout:10000});
        };
        const fill=async(name,value)=>{
          const box=form.getByRole('spinbutton',{name,exact:true});
          await revealPagedControl(box);await box.fill(String(value));await box.press('Tab');
        };
        await form.getByLabel('New native route name',{exact:true}).fill(routeName);
        for(const [axis,value] of [['X',64],['Y',-126],['Z',4]])await fill('New route '+axis,value);
        await press('Create route draft');
        for(const y of [-125,-124]){
          await press('Add route point & go-to');await fill('Command point Y',y);
        }
        const find=form.getByRole('checkbox',{name:'Find ground below points',exact:true});
        await revealPagedControl(find);await find.check();
        await press('Check route against compiled BSP');
        const summary=form.getByText('Ground patrol · adjust 3 points in BSP 0',{exact:true});
        await revealPagedControl(summary);await summary.click();
        await press('Apply to draft');await expect(summary).toHaveCount(0);
        await press('Check route against compiled BSP');
        await expect(form.getByText('Common nearby-surface BSP: 0',{exact:true})).toBeVisible();
        await press('Preview command list');
        const accept=()=>press('Accept as new source revision',panel);
        await expect(panel.getByRole('button',{name:'Accept as new source revision',exact:true})).toBeEnabled();
        expect((await sourceReview()).tagSha256).toBe(original.tagSha256);
        await accept();await expect.poll(readRoute).toBeTruthy();
        const revised=await readRoute();
        const expected=[[64,-126,.988],[64,-125,.970],[64,-124,.850]];
        const verify=(point,index)=>{expect(point).toHaveLength(3);point.forEach((v,k)=>expect(v).toBeCloseTo(expected[index][k],4));};
        expect(revised.points).toHaveLength(3);revised.points.forEach(verify);
        expect(revised.commands.map(c=>[c.atom,c.point1])).toEqual([['go_to',0],['go_to',1],['go_to',2]]);
        await press('Restore before-edit tag',panel);await expect.poll(readRoute).toBeUndefined();
        await accept();await expect.poll(readRoute).toEqual(revised);
        await main.keyboard.press('Control+s');await main.reload();await openProject();
        await expect.poll(readRoute).toEqual(revised);
        built=await buildReviewedTags(parent);
        const out=await finishStorage.createScratch('patrol-readback');
        const fileName=scenario.path.replaceAll('\\','/')+'.scenario';
        await runOwned(path.resolve(invaderDirectory,'invader-extract.exe'),['-t',out,'-s',fileName,built.output],{windowsHide:true,timeout:30000});
        const get=async field=>(await runOwned(path.resolve(invaderDirectory,'invader-edit.exe'),
          ['-t',out,'-G','command_lists['+revised.index+'].'+field,fileName],{windowsHide:true,timeout:15000})).stdout.trim();
        expect(await get('name')).toBe(routeName);
        for(let i=0;i<3;i++){
          verify((await get('points['+i+'].position')).split(',').map(Number),i);
          expect(Number(await get('commands['+i+'].point_1'))).toBe(i);
        }
        expect(await hash(map)).toBe(originalSha);
        report.patrol={originalSha,parent:parent.sha256,cache:built.sha256,points:revised.points,restored:true,reopened:true};
        step('Patrol ground heights survived Restore, Save, reopen and CE extraction',report.patrol);
      }else if(particleTest){
        const sourceTags=weatherTest?[['wind','levels/test/beavercreek/multiplayer','wind'],['fog ','levels/test/beavercreek/beavercreek','fog'],
          ['effe','weapons/frag grenade/effects/explosion','effect'],
          ['pctl','weapons/frag grenade/effects/explosion med','particle_system'],
          ['pphy','weapons/frag grenade/effects/fire explosion','point_physics']]:[
          ['effe','weapons/plasma pistol/effects/impact dirt','effect'],
          ['part','effects/particles/energy/smoke c generic','particle'],
        ];
        const reviewed=[];
        const panel=main.getByRole('tabpanel',{name:'Native Output',exact:true});
        const click=async locator=>{await revealPagedControl(locator);await locator.click();};
        const fill=async(name,value)=>{
          const input=panel.getByRole('spinbutton',{name,exact:true});
          await revealPagedControl(input);
          await input.fill(String(value));
        };
        await chooseTool(main,'Tag editor');
        for (const [cls,relative,extension] of sourceTags){
          const entry=opened.inspection.tags.find(row=>row.class===cls&&row.path.replaceAll('\\','/')===relative);
          expect(entry).toBeTruthy();
          const file=relative+'.'+extension;
          const original=await hash(path.join(tags,file));
          const readGroups=async()=>(await invoke(main,'native_tag_context',{projectId:project.id,tagId:entry.id})).particleGroups;
          let before=await readGroups();
          console.log('Native particle source',file,before.length);
          if(cls==='pphy'){
            const state=panel.getByRole('combobox',{name:'Type and state',exact:true});
            await revealPagedControl(state);
            await state.selectOption('0');
            await click(panel.getByRole('button',{name:'Open system physics',exact:true}));
          }else if(cls==='pctl'){
            const parentEffect=reviewed.at(-1).expected;
            const link=parentEffect.findIndex(group=>group.system?.replaceAll('\\','/')===relative);
            expect(link).toBeGreaterThan(0);
            const groups=panel.getByRole('combobox',{name:'Event, part or emitter',exact:true});
            await revealPagedControl(groups);
            await groups.selectOption(String(link));
            await click(panel.getByRole('button',{name:'Open particle system',exact:true}));
          }else if(cls==='part'){
            const emitter=panel.getByRole('combobox',{name:'Event, part or emitter',exact:true});
            await revealPagedControl(emitter);
            await emitter.selectOption('1');
            await click(panel.getByRole('button',{name:'Open shared particle',exact:true}));
          }else{
            const search=main.getByRole('textbox',{name:'Search tags',exact:true});
            await search.fill('');
            await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(cls);
            await search.fill(entry.path);
            await main.locator('.tag-row').click({timeout:12000});
            await main.getByRole('tab',{name:'Properties',exact:true}).click();
            await main.getByRole('button',{name:['wind','fog '].includes(cls)?'Edit '+extension:cls==='effe'?'Edit effect':'Edit particles',exact:true}).click();
          }
          if(cls==='effe'&&weatherTest){
            const findPart=(rows,index)=>rows.find(g=>g.binding?.path==='events[0].parts['+index+'].type');
            const originalLight=findPart(before,5).binding.target;
            expect(findPart(before,6).binding.target).not.toBe(originalLight);
            for(const [index,action,delta] of [[5,'Duplicate part',1],[6,'Remove part',-1]]){
              const groups=panel.getByRole('combobox',{name:'Event, part or emitter',exact:true});
              await revealPagedControl(groups);
              await expect(groups.locator('option')).toHaveCount(before.length);
              await groups.selectOption(String(before.indexOf(findPart(before,index))));
              await click(panel.getByRole('button',{name:action,exact:true}));
              const preview=panel.getByRole('region',{name:'Native edit preview',exact:true});
              await click(preview.getByRole('button',{name:'Accept as new source revision',exact:true}));
              await expect.poll(async()=>(await readGroups()).length).toBe(before.length+delta);
              before=await readGroups();
              expect(findPart(before,5).binding.target).toBe(originalLight);
              expect(findPart(before,delta===1?7:6).binding.target).toBe(originalLight);
            }
          }
          const expected=structuredClone(before);
          const change=(index,key,values)=>{
            const field=expected[index].fields.find(f=>f.path.split('.').at(-1)===key);
            expect(field).toBeTruthy();
            field.values=values;
          };
          if(cls==='pphy'){
            await fill('Air drag',0.005);
            change(0,'air_friction',[0.005]);
            await fill('Bounce (0–1)',0.15);
            change(0,'elasticity',[0.15]);
            await click(panel.getByRole('checkbox',{name:'Ignore gravity',exact:true}));
            change(0,'no_gravity',[1]);
          }else if(cls==='pctl'){
            await fill('Initial particles',32768);
            await expect(panel.getByRole('button',{name:/Preview particle changes/})).toBeDisabled();
            await fill('Initial particles',27);
            change(0,'initial_particle_count',[27]);
            const state=panel.getByRole('combobox',{name:'Type and state',exact:true});
            await state.selectOption('1');
            await fill('Particles per second',3);
            change(1,'particle_creation_rate',[3]);
            await state.selectOption('3');
            const physics=panel.getByRole('combobox',{name:'Physics for this state',exact:true});
            await revealPagedControl(physics);
            const target='weapons/frag grenade/effects/smoke explosion.point_physics';
            expect(expected[3].binding.path).toBe('particle_types[0].particle_states[0].point_physics');
            expect(expected[3].binding.target).not.toBe(target);
            await physics.selectOption(target);
            expected[3].binding.target=target;
            expected[3].physics=target.replace('.point_physics','').replaceAll('/','\\');
            await fill('Rotation (°/s) Min',-90);
            await fill('Rotation (°/s) Max',90);
            change(3,'rotation_rate',[-90,90]);
          }else if(cls==='wind'){
            await fill('Direction variation (°) Yaw',65);
            await fill('Direction variation (°) Pitch',12);
            change(0,'variation_area',[65,12]);
          }else if(cls==='fog '){
            await fill('Maximum density (%)',65);
            change(0,'maximum_density',[0.65]);
            await fill('Fog color (0–1) Red',0.2);
            change(0,'color',[0.2,0.752941,0.945098]);
          }else if(cls==='effe'&&weatherTest){
            const part=expected.findIndex(group=>group.system?.endsWith('explosion med'));
            expect(part).toBeGreaterThan(0);
            const groups=panel.getByRole('combobox',{name:'Event, part or emitter',exact:true});
            await revealPagedControl(groups);
            await groups.selectOption(String(part));
            await fill('Launch speed (units/s) Max',1.5);
            await fill('Launch speed (units/s) Min',0.5);
            change(part,'velocity_bounds',[0.5,1.5]);
            await fill('Spread (°)',25);
            change(part,'velocity_cone_angle',[25]);
            for(const [index,label,target] of [
              [1,'Sound','sound/sfx/weapons/needler/expl.sound'],
              [4,'Surface decal','effects/decals/bullet holes/plasma burn.decal'],
              [6,'Light','weapons/needler/explosion.light'],
              [0,'Damage effect','weapons/needler/explosion.damage_effect'],
            ]){
              const i=expected.findIndex(g=>g.binding?.path==='events[0].parts['+index+'].type');
              expect(i).toBeGreaterThan(0);
              await groups.selectOption(String(i));
              const link=panel.getByRole('combobox',{name:label,exact:true});
              await revealPagedControl(link);
              // The shelf deliberately limits long lists. Use the same search as a creator.
              if(!await link.locator('option').evaluateAll((rows,value)=>rows.some(row=>row.value===value),target)){
                const filter=panel.getByRole('searchbox',{name:'Filter compatible tags',exact:true});
                await revealPagedControl(filter);
                await filter.fill(target);
                await revealPagedControl(link);
              }
              await link.selectOption(target);
              expected[i].binding.target=target;
            }
          }else if(cls==='effe'){
            await fill('Delay (s) Max',0.04);
            await fill('Delay (s) Min',0.02);
            change(0,'delay_bounds',[0.02,0.04]);
            const emitter=panel.getByRole('combobox',{name:'Event, part or emitter',exact:true});
            await emitter.selectOption('1');
            await fill('Particle count Max',256);
            await expect(panel.getByText(/whole particle counts from 0 to 255/)).toBeVisible();
            await fill('Particle count Max',12);
            await fill('Particle count Min',19);
            await expect(panel.getByRole('button',{name:/Preview (weather|effect|particle|physics) changes/})).toBeDisabled();
            await click(panel.getByRole('button',{name:'Reset this group'}));
            await fill('Particle count Min',11);
            await fill('Particle count Max',15);
            await fill('Spread (°)',32);
            await fill('First tint Red',0.55);
            await fill('First tint Blue',0.3);
            change(1,'count',[11,15]);
            change(1,'velocity_cone_angle',[32]);
            change(1,'tint_lower_bound',[1,0.55,1,0.3]);
          }else{
            await fill('Lifetime (s) Min',0.45);
            await fill('Lifetime (s) Max',0.75);
            await fill('Radius multiplier Start',0.8);
            await fill('Radius multiplier End',1.35);
            change(0,'lifespan',[0.45,0.75]);
            change(0,'radius_animation',[0.8,1.35]);
          }
          await click(panel.getByRole('button',{name:/Preview (weather|effect|particle|physics) changes/}));
          const preview=panel.getByRole('region',{name:'Native edit preview',exact:true});
          const accept=preview.getByRole('button',{name:'Accept as new source revision',exact:true});
          await click(accept);
          const compare=async()=>{
            const actual=await readGroups();
            expect(actual.map(g=>[g.binding,g.physics])).toEqual(expected.map(g=>[g.binding,g.physics]));
            for (const [i,group] of expected.entries())for(const [j,field] of group.fields.entries()){
              const row=actual[i].fields[j];
              expect(row.path).toBe(field.path);
              field.values.forEach((value,k)=>expect(row.values[k]).toBeCloseTo(value,4));
            }
          };
          await expect.poll(async()=>JSON.stringify(await readGroups())!==JSON.stringify(before)).toBe(true);
          await compare();
          if(cls==='effe'||cls==='wind'){
            await click(preview.getByRole('button',{name:'Restore before-edit tag',exact:true}));
            await expect.poll(readGroups).toEqual(before);
            await click(accept);
            await expect.poll(async()=>JSON.stringify(await readGroups())!==JSON.stringify(before)).toBe(true);
          }
          reviewed.push({file,original,compare,expected});
          console.log('Accepted',file);
        }
        await main.keyboard.press('Control+s');
        await main.reload();
        await openProject();
        for(const row of reviewed) await row.compare();
        built=await buildReviewedTags(parent);
        const out=await finishStorage.createScratch('particle-readback');
        const files=[];
        for (const {file,original,expected} of reviewed){
          await runOwned(path.resolve(invaderDirectory,'invader-extract.exe'),['-t',out,'-s',file,built.output],{windowsHide:true,timeout:30000});
          const compiled=await runOwned(path.resolve(invaderDirectory,'invader-edit.exe'),['-t',out,'-L',file],{windowsHide:true,timeout:15000,maxBuffer:8*1024**2});
          const lines=compiled.stdout.split(/\r?\n/);
          const scope=[];
          const values=new Map();
          for(const line of lines){
            const text=line.replace(/^[ │├└─]+/,'');

            const block=text.match(/^(\w+\[\d+\])\s+struct/);
            if(block){
              // Invader may compact tree indentation. Use the native parent
              // blocks for these effects rather than display column widths.
              if (/^(events|particle_types)\[/.test(block[1])) scope.length=0;
              else if (/^(parts|particles|states|particle_states)\[/.test(block[1])) scope.length=1;
              else scope.length=2;
              scope.push(block[1]);
              continue;
            }
            const pair=text.match(/^(\w+) \(([^)]+)\)/);
            if(!pair)continue;
            if(line.includes('bitfield')){
              if(file.endsWith('.point_physics'))values.set('flags.'+pair[1],[Number(pair[2])]);
              continue;
            }
            const path=scope.concat(pair[1]).join('.');
            if(['point_physics','particle_type','type','physics'].includes(pair[1]))values.set(path,pair[2].replaceAll('\\','/'));
            else values.set(path,pair[2].split(',').map(Number));
          }
          for(const {binding} of expected){
            if(binding)expect(values.get(binding.path),binding.path).toBe(binding.target);
          }
          const fields=expected.flatMap(g=>g.fields);
          for (const field of fields){
            expect(values.has(field.path),field.path).toBe(true);
            field.values.forEach((v,i)=>expect(values.get(field.path)[i],field.path).toBeCloseTo(v,3));
          }
          expect(await hash(path.join(tags,file))).toBe(original);
          files.push({file,original,groups:expected.length,fields:fields.length,compiled:await hash(path.join(out,file))});
        }
        expect(await hash(map)).toBe(originalSha);
        dimensions=[];
        report.particles={files,originalSha,parent:parent.sha256,cache:built.sha256};
        console.log('PARTICLES',JSON.stringify(report.particles));
        step(weatherTest?'Wind, fog, effect part, particle system and physics survived Save, reopen and independent CE extraction':'Effect and shared particle changes survived Save, reopen and independent CE extraction',report.particles);
      }else if(impactTest){
        const bolt=opened.inspection.tags.find(row=>row.class==='proj'&&row.path.replaceAll('\\','/')==='weapons/plasma pistol/bolt');
        expect(bolt).toBeTruthy();
        const tagFile=bolt.path.replaceAll('\\','/')+'.projectile';
        const sourceHash=await hash(path.join(tags,tagFile));
        const impacts=async()=>(await invoke(main,'native_tag_context',{projectId:project.id,tagId:bolt.id})).projectileImpacts;
        const before=await impacts();
        expect(before).toHaveLength(33);
        expect(before[2].name).toBe('Stone');
        await chooseTool(main,'Tag editor');
        await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('proj');
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(bolt.path);
        await main.locator('.tag-row').click();
        await main.getByRole('tab',{name:'Properties',exact:true}).click();
        await main.getByRole('button',{name:'Edit flight and impacts',exact:true}).click();
        const panel=main.getByRole('tabpanel',{name:'Native Output',exact:true});
        const select=async(name,value)=>{
          const field=panel.getByRole('combobox',{name,exact:true});
          await revealPagedControl(field);
          await field.selectOption(value);
        };
        const flight=async()=>(await invoke(main,'native_tag_context',{projectId:project.id,tagId:bolt.id})).projectileFlight;
        const originalFlight=await flight();
        const expectedFlight={start:'when_at_rest',timer:[1.5,2.5],values:{...originalFlight.values,arming_time:0.12,
          air_gravity_scale:0.25,water_gravity_scale:0.1,initial_velocity:15,final_velocity:20,minimum_velocity:2,
          maximum_range:90,guided_angular_velocity:45}};
        await select('Projectile settings','flight');
        await select('Start fuse',expectedFlight.start);
        const flightPreview=panel.getByRole('button',{name:'Preview flight changes',exact:true});
        for(const [name,value] of Object.entries({'Shortest fuse (s)':1.5,'Longest fuse (s)':2.5,'Arming delay (s)':0.12,
          'Air gravity multiplier':0.25,'Water gravity multiplier':0.1,'Launch speed (units/s)':15,'Final speed (units/s)':20,
          'Minimum speed (units/s)':2,'Maximum range (units)':90,'Guided turn rate (°/s)':45})){
          const field=panel.getByRole('spinbutton',{name,exact:true});
          await revealPagedControl(field);
          await field.fill(String(value));
          if(name==='Shortest fuse (s)')await expect(flightPreview).toBeDisabled();
        }
        await revealPagedControl(flightPreview);
        await flightPreview.click();
        const saveFlight=panel.getByRole('button',{name:'Accept as new source revision',exact:true});
        await revealPagedControl(saveFlight);
        await saveFlight.click();
        await expect.poll(async()=>(await flight()).start).toBe(expectedFlight.start);
        const savedFlight=await flight();
        expect(savedFlight.timer).toEqual(expectedFlight.timer);
        for(const [field,value] of Object.entries(expectedFlight.values))expect(savedFlight.values[field]).toBeCloseTo(value,4);
        expect(await impacts()).toEqual(before);
        await select('Impact material','2');
        const slots=['Normal effect','Alternate effect','Detonation effect'];
        const effects=[before[0].effects[0],before[1].effects[0],before[2].effects[0]];
        expect(new Set(effects).size).toBe(3);
        const summary=panel.locator('summary').filter({hasText:'Impact effects'});
        await revealPagedControl(summary);
        await summary.click();
        await select(slots[0],'');
        await expect(panel.getByRole('button',{name:'Edit normal effect'})).toHaveCount(0);
        await panel.getByRole('button',{name:'Reset this material',exact:true}).click();
        await expect(panel.getByRole('combobox',{name:slots[0],exact:true})).toHaveValue(before[2].effects[0]);
        for(const [index,label] of slots.entries()){
          await panel.getByRole('searchbox',{name:'Find effects'}).fill(effects[index].split('/').pop());
          await select(label,effects[index]);
        }
        await summary.click();
        await select('Normal impact','reflect');
        await select('Alternate impact','detonate');
        await panel.getByRole('spinbutton',{name:'Skip alternate (%)'}).fill('25');
        await panel.locator('summary').filter({hasText:'Impact conditions and motion'}).click();
        const limits = {'Min angle (°)':15,'Max angle (°)':60,'Min speed (units/s)':2,'Max speed (units/s)':40,
          'Angle variation (°)':3,'Speed variation':0.125,'Rebound loss (%)':35,'Slide loss (%)':12.5,'Pass-through loss (%)':20};
        for(const [name,value] of Object.entries(limits)){
          const input=panel.getByRole('spinbutton',{name,exact:true});
          await revealPagedControl(input);
          await input.fill(String(value));
        }
        await select('Scale effects by','angle');
        await panel.getByRole('checkbox',{name:'Alternate only on units'}).check();
        const change=panel.getByRole('button',{name:'Preview impact change'});
        await revealPagedControl(change);
        await change.click();
        const preview=panel.getByRole('region',{name:'Native edit preview',exact:true});
        const accept=preview.getByRole('button',{name:'Accept as new source revision',exact:true});
        const expected=structuredClone(before);
        Object.assign(expected[2],{effects,defaultResponse:'reflect',potentialResponse:'detonate',skipFraction:0.25});
        const tuning={angle:[15,60],speed:[2,40],angularNoise:3,velocityNoise:0.125,unitsOnly:true,
          parallelFriction:0.35,perpendicularFriction:0.125,initialFriction:0.2,scaleEffectsBy:'angle'};
        const checkTuning=(actual,reference)=>{
          for(const [key,value] of Object.entries(reference)){
            if(Array.isArray(value))value.forEach((v,index)=>expect(actual[key][index]).toBeCloseTo(v,4));
            else if(typeof value==='number')expect(actual[key]).toBeCloseTo(value,4);
            else expect(actual[key]).toBe(value);
          }
        };
        await accept.click();
        await expect.poll(async()=>(await impacts())[2].skipFraction).toBe(0.25);
        expected[2].tuning=(await impacts())[2].tuning;
        checkTuning(expected[2].tuning,tuning);
        expect(await impacts()).toEqual(expected);
        await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
        await expect.poll(impacts).toEqual(before);
        await accept.click();
        await expect.poll(impacts).toEqual(expected);
        await select('Impact material','2');
        if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
        const follow=panel.getByRole('button',{name:'Edit normal effect',exact:true});
        await revealPagedControl(follow);
        await follow.click();
        await expect(panel.getByRole('group',{name:'Effect timing, parts and particles',exact:true})).toBeVisible();
        await main.keyboard.press('Control+s');
        await main.reload();
        await openProject();
        await expect.poll(impacts).toEqual(expected);
        expect(await flight()).toEqual(savedFlight);
        built=await buildReviewedTags(parent);
        const out=await finishStorage.createScratch('impact-readback');
        await runOwned(path.resolve(invaderDirectory,'invader-extract.exe'),['-t',out,'-s',tagFile,built.output],{windowsHide:true,timeout:30000});
        const compiled=await runOwned(path.resolve(invaderDirectory,'invader-edit.exe'),['-t',out,'-L',tagFile],{windowsHide:true,timeout:15000,maxBuffer:8*1024**2});
        const root=compiled.stdout.split(/projectile_material_response\[/)[0];
        expect(root.split('detonation_timer_starts')[1].match(/(\w+) \(\*\)/)?.[1]).toBe(savedFlight.start);
        for(const [key,value] of Object.entries({...savedFlight.values,timer:savedFlight.timer})){
          const line=root.split(/\r?\n/).find(line=>line.startsWith(key+' ('));
          const actual=line.split('(')[1].split(')')[0].split(',').map(Number);
          (Array.isArray(value)?value:[value]).forEach((v,i)=>expect(actual[i],key).toBeCloseTo(v,4));
        }
        const rows=compiled.stdout.split(/projectile_material_response\[\d+\]\s+struct/).slice(1);
        expect(rows).toHaveLength(expected.length);
        rows.forEach((row,i)=>{
          for(const [field,value] of [['default_response',expected[i].defaultResponse],['potential_response',expected[i].potentialResponse]]){
            expect(row.split(field)[1].match(/(\w+) \(\*\)/)?.[1]).toBe(value);
          }
          for (const [slot,key] of ['default_effect','potential_effect','detonation_effect'].entries()){
            const line=row.split(/\r?\n/).find(text=>text.includes(key+' '));
            expect(line).toBeTruthy();
            const value=line.match(/\((.*)\)/)?.[1].replaceAll('\\','/')??'';
            expect(value).toBe(expected[i].effects[slot]);
          }
          expect(Number(row.match(/potential_skip_fraction \(([^)]+)\)/)?.[1])).toBeCloseTo(expected[i].skipFraction,5);
          const numeric=name=>row.split(name+' (')[1].split(')')[0].split(',').map(Number);
          checkTuning({
            angle:numeric('potential_between'),speed:numeric('potential_and'),angularNoise:numeric('angular_noise')[0],
            velocityNoise:numeric('velocity_noise')[0],unitsOnly:numeric('only_against_units')[0]===1,
            parallelFriction:numeric('parallel_friction')[0],perpendicularFriction:numeric('perpendicular_friction')[0],
            initialFriction:numeric('initial_friction')[0],scaleEffectsBy:row.split('scale_effects_by')[1].match(/(\w+) \(\*\)/)?.[1],
          },expected[i].tuning);
        });
        expect(await hash(path.join(tags,tagFile))).toBe(sourceHash);
        expect(await hash(map)).toBe(originalSha);
        dimensions=[];
        report.impacts={flight:savedFlight,tagFile,sourceHash,originalSha,parent:parent.sha256,cache:built.sha256,response:expected[2],rows:rows.length};
        console.log('IMPACTS',JSON.stringify(report.impacts));
        step('Projectile edit, restore, save, reopen and independent CE response readback',report.impacts);
      }else if(donorMap){
        const [compiled]=await invoke(main,'import_paths',{paths:[parent.output]});
        expect(compiled.inspection.tags.some(t=>t.class===binding.tagClass&&t.path.replaceAll('\\','/')===binding.nativePath.replaceAll('\\','/'))).toBe(true);
        expect(await hash(map)).toBe(originalSha);
        expect(await hash(donorMap)).toBe(donorSha);
        built=parent;
        dimensions=[];
        report.lighting={binding,cache:parent.sha256};
        console.log('DONOR cache',parent.sha256);
        step('Indexed MCC weapon saved, reopened and compiled into CE with its dependency tree',{binding,cache:parent.sha256});
      }else if(art){
        const tagsById=new Map(opened.inspection.tags.map(tag=>[tag.id,tag]));
        const coverage=new Map();
        for(const {shaderTagId,indexCount} of opened.inspection.renderMesh.materialRanges)
          coverage.set(shaderTagId,(coverage.get(shaderTagId)??0)+indexCount);
        let shader,id,original;
        const context=()=>invoke(main,'native_tag_context',{projectId:project.id,tagId:id});
        for(const [key] of [...coverage].sort((a,b)=>b[1]-a[1])){
          shader=tagsById.get(key);
          id=shader?.fields.find(f=>f.key==='shader-base-bitmap')?.value;
          if(tagsById.get(id)?.class!=='bitm')continue;
          original=await context();
          if(original.bitmapArtworkDimensions)break;
        }
        expect(original?.bitmapArtworkDimensions).toBeTruthy();
        const [w,h]=original.bitmapArtworkDimensions;
        console.log('ART target',shader.path,id,original.tag,w,h);
        const inspectorArt=process.env.SPARK_LIFECYCLE_NATIVE_ART==='inspector';
        if(inspectorArt){
          await chooseTool(main,'Level editor');
          const inspector=main.getByRole('region',{name:'Inspector panel',exact:true});
          if(!await inspector.isVisible())await openDrawer(main,'Inspector');
          const canvas=main.getByTestId('viewport').locator('canvas').first();
          await expect(canvas).toHaveAttribute('data-gs-camera-pose',/target/,{timeout:30000});
          const bounds=await canvas.boundingBox();
          const picker=inspector.locator('.material-bitmap-swap').getByRole('combobox',{name:'Bitmap',exact:true}).first();
          const coordinates=[.5,.4,.6,.3,.7,.2,.8,.1,.9];
          search:for(const y of coordinates)for(const x of coordinates){
            await main.mouse.click(bounds.x+x*bounds.width,bounds.y+y*bounds.height);
            await main.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
            if(await picker.isVisible()&&await picker.inputValue()===String(id)){
              console.log('ART surface',x,y);
              break search;
            }
          }
          await expect(picker).toHaveValue(String(id));
        }else{
        await chooseTool(main,'Tag editor');
        await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(shader.class);
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(shader.path);
        await main.locator('.tag-row').first().click();
        await main.getByRole('tab',{name:'Properties',exact:true}).click();
        }
        const slot=main.locator('.material-bitmap-swap:visible').filter({has:main.getByRole('combobox',{name:'Bitmap',exact:true})});
        await expect(slot.getByRole('combobox')).toHaveValue(String(id));
        const width=w/Math.min(w,h),height=h/Math.min(w,h);
        const dds=Buffer.alloc(128+width*height*2);
        dds.write('DDS ');
        for(const [offset,value] of [[4,124],[12,height],[16,width],[20,2*width],[76,32],[80,0x41],[88,16],[92,0x0f00],[96,0x00f0],[100,0x000f],[104,0xf000]])dds.writeUInt32LE(value,offset);
        for(let i=128;i<dds.length;i+=2)dds.writeUInt16LE(0xff0f,i);
        const image={name:'surface.dds',mimeType:'image/vnd-ms.dds',buffer:dds};
        if(inspectorArt){
          await slot.getByLabel('Preview a local bitmap').setInputFiles(image);
          await expect(main.getByTestId('viewport')).toHaveAttribute('data-viewport-local-textures',/surface.dds/);
        }
        await slot.getByRole('button',{name:'Replace artwork in native build'}).click();
        await expect(slot.getByLabel('Compile replacement bitmap artwork')).toBeEnabled();
        if(inspectorArt)await slot.getByRole('button',{name:/Review viewport image/}).click();
        else await slot.getByLabel('Compile replacement bitmap artwork').setInputFiles(image);
        const accept=slot.getByRole('button',{name:'Accept as new source revision'});
        try{await accept.click({timeout:20000});}catch(e){console.log('ART review',(await slot.innerText()).slice(-700));throw e;}
        await expect.poll(async()=>(await context()).tagSha256).not.toBe(original.tagSha256);
        const revised=(await context()).tagSha256;
        await main.keyboard.press('Control+s');
        await main.reload();await openProject();
        expect((await context()).tagSha256).toBe(revised);
        built=await buildReviewedTags(parent);
        expect(await hash(map)).toBe(originalSha);
        expect(await hash(path.join(tags,tagsById.get(id).path+'.bitmap'))).toBe(original.tagSha256);
        dimensions=[[w,h]];
        report.lighting={bitmap:original.tag,originalSha,revised,cache:built.sha256};
      }else{
      const ranges=opened.inspection.renderMesh.materialRanges.filter(r=>r.bspIndex===0&&r.lightmapPage===page);
      const id=ranges[0].lightmapBitmapTagId;
      const bitmap=opened.inspection.tags.find(t=>t.id===id&&t.class==='bitm');
      file=bitmap.path+'.bitmap';
      const context=()=>invoke(main,'native_tag_context',{projectId:project.id,tagId:id});
      const original=await context();
      dimensions=original.lightmapPages??[original.bitmapArtworkDimensions];
      console.log('Source page',file,page,dimensions);
      expect(dimensions[page]).toBeTruthy();
      targetsToBake=process.env.SPARK_LIFECYCLE_ALL_PAGES==='1'?dimensions.map((_,i)=>i):[page];
      let revised=original.tagSha256;
      await chooseTool(main,'Level editor');
      await openDrawer(main,'Inspector');
      await main.getByRole('tab',{name:'Scene',exact:true}).click();
      const lightingPanel=main.locator('.gs-scene-gpu:visible');
      if(await lightingPanel.getAttribute('open')===null)await lightingPanel.locator(':scope > summary').click();
      const gpu=lightingPanel.getByRole('region',{name:'GPU lighting preview',exact:true});
      await expect(main.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"]:visible')).toBeVisible();
      const selector=gpu.getByLabel('GPU draft native lightmap page');
      for(const index of targetsToBake){
        const [size,height]=dimensions[index];
        if(index===targetsToBake[0])await selector.selectOption('bsp0:page'+index);
        else await gpu.getByRole('button',{name:'Next page',exact:true}).click();
        await expect(selector).toHaveValue('bsp0:page'+index);
        await gpu.getByLabel('GPU draft resolution').selectOption(size===height?String(size):'native');
        const lamps=process.env.SPARK_LIFECYCLE_SURFACE_LIGHTS==='lamps';
        const readPage=()=>gpu.locator('figure img').evaluate(async img=>{
          await img.decode();
          const canvas=document.createElement('canvas');
          canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
          const context=canvas.getContext('2d');
          context.drawImage(img,0,0);
          return Array.from(context.getImageData(0,0,canvas.width,canvas.height).data);
        });
        let baseline;
        if(lamps){
          console.log('Lamp compatibility',await gpu.innerText());
          await gpu.getByLabel('Sunlight bounce',{exact:true}).fill('0');
          await gpu.getByLabel('Emitting surfaces',{exact:true}).fill('0');
          await gpu.getByRole('button',{name:'Preview lightmap',exact:true}).click({timeout:10000});
          await expect(gpu).toContainText('Lighting preview ready.');
          baseline=await readPage();
          await gpu.getByLabel('Emitting surfaces',{exact:true}).fill('100');
          await expect(gpu.locator('figure')).toHaveCount(0);
        }
        if(process.env.SPARK_LIFECYCLE_SURFACE_LIGHTS==='1'){
          await gpu.getByLabel('Emitting surfaces',{exact:true}).fill('100');
          await gpu.getByLabel('Sunlight bounce',{exact:true}).fill('35');
        }
        console.log('Lighting eligibility',await gpu.innerText());
        const lightingStart=performance.now();
        await gpu.getByRole('button',{name:'Preview lightmap',exact:true}).click({timeout:10000});
        await expect(gpu).toContainText('Lighting preview ready.');
        console.log('GPU preview ms',Math.round(performance.now()-lightingStart),await gpu.locator('figcaption').innerText());
        if(lamps){
          await expect(gpu.locator('figcaption')).toContainText('lamp samples');
          const lit=await readPage();
          expect(lit.length).toBe(baseline.length);
          let brighter=0;
          for(let i=0;i<lit.length;i+=4)
            if(lit[i]>baseline[i]||lit[i+1]>baseline[i+1]||lit[i+2]>baseline[i+2])brighter++;
          console.log('Brighter lamp texels with bounce disabled',brighter);
          expect(brighter).toBeGreaterThan(0);
        }
        await gpu.getByRole('button',{name:'Review GPU lightmap in working tags'}).click();
        const accept=gpu.getByRole('button',{name:'Accept as new source revision',exact:true});
        await accept.click();
        await expect.poll(async()=>(await context()).tagSha256).not.toBe(revised);
        const after=(await context()).tagSha256;
        if(process.env.SPARK_LIFECYCLE_LIGHTMAP_RESTORE==='1'){
          const reviewId=(await context()).history.find(item=>item.beforeSha256===revised&&item.afterSha256===after)?.id;
          expect(reviewId).toBeTruthy();
          const recover=async()=>gpu.getByLabel('Retained native previews').selectOption(reviewId,{timeout:20000});
          await recover();
          await gpu.getByRole('button',{name:'Restore before-edit tag',exact:true}).click({timeout:10000});
          await expect.poll(async()=>(await context()).tagSha256).toBe(revised);
          await recover();
          await accept.click({timeout:10000});
          await expect.poll(async()=>(await context()).tagSha256).toBe(after);
          console.log('Lighting restore and re-accept matched',index,after);
        }
        revised=after;
      }
      await main.keyboard.press('Control+s');
      await main.reload();await openProject();
      expect((await context()).tagSha256).toBe(revised);
      built=await buildReviewedTags(parent);
      const invader=path.resolve(invaderDirectory);
      const pixels=async source=>{
        const bytes=await fs.readFile(source);
        let start=172+bytes.readUInt32BE(92);
        expect(bytes.readUInt32BE(160)).toBe(dimensions.length);
        const result=dimensions.map(([w,h],i)=>{
          const entry=bytes.length-48*(dimensions.length-i);
          expect([bytes.readUInt16BE(entry+4),bytes.readUInt16BE(entry+6),bytes.readUInt16BE(entry+12)]).toEqual([w,h,6]);
          expect(bytes.readUInt32BE(entry+24)).toBe(start-172-bytes.readUInt32BE(92));
          const pixels=bytes.subarray(start,start+w*h*2);
          start+=w*h*2;
          return crypto.createHash('sha256').update(pixels).digest('hex');
        });
        expect(bytes.readUInt32BE(112)).toBe(start-172-bytes.readUInt32BE(92));
        return result;
      };
      scratch=await finishStorage.createScratch('lightmap-readback');
      await runOwned(path.join(invader,'invader-extract.exe'),['-t',scratch,'-s',file,built.output],{windowsHide:true,timeout:30000});
      const edited=await pixels(path.join(scratch,file));
      const previous=await pixels(path.join(tags,file));
      for(const index of targetsToBake)expect(edited[index]).not.toBe(previous[index]);
      const unchanged=(_,i)=>!targetsToBake.includes(i);
      expect(edited.filter(unchanged)).toEqual(previous.filter(unchanged));
      expect(await hash(map)).toBe(originalSha);
      expect(await hash(path.join(tags,file))).toBe(original.tagSha256);
      report.lighting={file,page,dimensions,originalSha,revised,edited,previous,cache:built.sha256};
      }
      if(process.env.SPARK_LIFECYCLE_FORERUNNER){
        const installed='maps_ce/'+level+'.map';
        const base=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER),dir=await finishStorage.createScratch('lighting-game');
        for(const name of ['maps','maps_ce','logs','saves'])await fs.mkdir(path.join(dir,name));
        for(const file of ['maps/ui.map','maps_ce/loc.map','maps_ce/bitmaps.map','maps_ce/sounds.map','forerunner.exe','openxr_loader.dll','SDL3.dll'])await fs.copyFile(path.join(base,file),path.join(dir,file));
        await fs.copyFile(built.output,path.join(dir,installed));
        const renderers=(process.env.SPARK_LIFECYCLE_RENDERERS??'gl').split(',');
        const captureReport=particleTest?report.particles:impactTest?report.impacts:report.lighting;
        captureReport.captures=[];
        for(const renderer of new Set(renderers)){
          if(!['gl','d3d11','vulkan'].includes(renderer))throw Error('Unknown capture renderer');
          const compact=(await finishStorage.beginRendering?.(dimensions.length>1?'large':'capture'))?.compact??true;
          const sceneName='lighting-'+renderer+'.obj',shots=path.join(dir,'logs',renderer);
          await fs.mkdir(shots);
          const env=privateCaptureEnv(dir,renderer,level+'@ce',sceneName,shots,compact);
          if(art){
            // Sample once per second while the bot turns past the metal walls.
            env.HALO_SCREENSHOT_EVERY=compact?'30':'60';
            env.HALO_SCREENSHOT_LIMIT='22';
          }
          expect(await hash(path.join(dir,installed))).toBe(built.sha256);
          console.log('Private rendering stage',dir);
          const {stdout,stderr}=await runOwned(path.join(dir,'forerunner.exe'),[],{cwd:dir,env,windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:16000000});
          const log=stdout+stderr;
          const allocation=log.match(/.*(?:GL_OUT_OF_MEMORY|VK_ERROR_OUT_OF_(?:HOST|DEVICE)_MEMORY|E_OUTOFMEMORY|DXGI_ERROR_DEVICE_(?:REMOVED|HUNG)|VK_ERROR_DEVICE_LOST|out of video memory).*/i);
          if(allocation)throw Error('GPU allocation or device failure: '+allocation[0].slice(0,250));
          console.log(log.split('\n').filter(l=>/scene capture|renderer=|failed to load/i.test(l)).slice(-10));
          expect(log).not.toContain('(incomplete capture)');
          expect(log.match(/renderer=([\w-]+)/)?.[1]).toBe(renderer==='gl'?'gl':'bgfx-'+renderer);
          expect(log).toContain('scene capture: '+level+'@ce BSP 0');
          if(donorMap||impactTest||particleTest){
            const frame=path.join(shots,compact?'frame00360.bmp':'frame00720.bmp');
            const pixels=await fs.readFile(frame);
            expect(pixels.toString('ascii',0,2)).toBe('BM');
            expect(pixels.readUInt32LE(2)).toBe(pixels.length);
            expect(new Set(pixels.subarray(pixels.readUInt32LE(10))).size).toBeGreaterThan(40);
            const capture={renderer,frame:await hash(frame),runtime:await hash(path.join(dir,'forerunner.exe')),cache:built.sha256};
            console.log(particleTest?'PARTICLE capture':impactTest?'IMPACT capture':'DONOR capture',JSON.stringify(capture));
            captureReport.captures.push(capture);
            continue;
          }
          if(art){
            const count=(bytes,start)=>{
              let total=0;
              for(let i=start;i<bytes.length;i+=4)
                if(bytes[i]>60&&bytes[i+2]>60&&bytes[i+1]*3<Math.min(bytes[i],bytes[i+2]))total++;
              return total;
            };
            const frames={},textures={};
            for(const name of await fs.readdir(shots)){
              if(!/^frame\d+\.bmp$/.test(name))continue;
              const bytes=await fs.readFile(path.join(shots,name));
              frames[name]=count(bytes,bytes.readUInt32LE(10));
            }
            for(const name of await fs.readdir(dir)){
              if(!name.startsWith(sceneName)||!name.endsWith('.tga'))continue;
              const bytes=await fs.readFile(path.join(dir,name));
              if(bytes.length===18+dimensions[0][0]*dimensions[0][1]*4)textures[name]=count(bytes,18);
            }
            console.log('ART runtime',JSON.stringify({frames,textures,source:report.lighting}));
            expect(Object.values(textures)).toContain(dimensions[0][0]*dimensions[0][1]);
            expect(Math.max(...Object.values(frames))).toBeGreaterThan(500);
            report.lighting.captures.push({renderer,frames,textures,executable:await hash(path.join(dir,'forerunner.exe'))});
            continue;
          }
          const scene=await fs.readFile(path.join(dir,sceneName),'utf8');
          const pages=new Set(Array.from(scene.matchAll(/ lightmap ([0-9a-f]{8}) ([0-9]+) /g),m=>m[1]+'-'+m[2]).filter(v=>!v.startsWith('ffffffff')));
          for(const page of targetsToBake){
            const [size,height]=dimensions[page],count=size*height;
            const matching=[...pages].filter(key=>key.endsWith('-'+page));
            expect(matching.length).toBe(1);
            const tga=await fs.readFile(path.join(dir,sceneName+'-'+matching[0]+'.tga'));
            expect(tga.length).toBe(18+count*4);
            const bitmapBytes=await fs.readFile(path.join(scratch,file));
            const raw=bitmapBytes.subarray(172+bitmapBytes.readUInt32BE(92)+dimensions.slice(0,page).reduce((n,[w,h])=>n+2*w*h,0));
            const histogram=new Map();
            for(let i=0;i<count;i++){
              const word=raw.readUInt16LE(i*2);
              histogram.set(word,(histogram.get(word)??0)+1);
            }
            console.log('GPU native page', {colors:histogram.size,black:histogram.get(0)??0,oldAmbient:histogram.get(0x0862)??0});
            const difference=flip=>{
              let errors=0;
              for(let i=0;i<count;i++){
                const texel=raw.readUInt16LE(i*2),j=18+4*(flip?(height-1-Math.floor(i/size))*size+i%size:i);
                const rgb=(tga[j]>>3)|((tga[j+1]>>2)<<5)|((tga[j+2]>>3)<<11);
                if(rgb!==texel)errors++;
              }
              return errors;
            };
            const frame=path.join(shots,compact?'frame00360.bmp':'frame00720.bmp');
            const errors=Math.min(difference(false),difference(true));
            console.log('GPU page runtime mismatch count',errors,'frame bytes',(await fs.stat(frame)).size);
            expect(errors).toBe(0);
            expect((await fs.stat(frame)).size).toBeGreaterThan(100000);
            const pixels=await fs.readFile(frame);
            expect(pixels.toString('ascii',0,2)).toBe('BM');
            expect(pixels.readUInt32LE(2)).toBe(pixels.length);
            expect(pixels.length).toBe(pixels.readUInt32LE(10)+pixels.readInt32LE(18)*Math.abs(pixels.readInt32LE(22))*4);
            const capture={executable:await hash(path.join(dir,'forerunner.exe')),renderer:log.match(/renderer=([\w-]+)/)?.[1],frame:await hash(frame),page:matching[0],errors};
            report.lighting.runtime??=capture;
            report.lighting.captures.push(capture);
          }
        }
      }
      if(!patrolTest&&!particleTest&&!impactTest&&!donorMap&&!art)console.log('GPU runtime evidence',JSON.stringify(report.lighting));
      if(particleTest){if(report.particles.captures?.length)step("Forerunner rendered the revised effects cache",report.particles);}
      else if(impactTest){if(report.impacts.captures?.length)step('Forerunner rendered the revised projectile cache',report.impacts);}
      else if(!patrolTest&&!donorMap)step(art?'Native DDS artwork reviewed, reopened and compiled':'Selected CE GPU lightmap reviewed, accepted, reopened, compiled and extracted',report.lighting);
      else if(report.lighting?.captures?.length)step('Private CE gameplay captured on the cross-edition cache',report.lighting);
      if(donorMap&&process.env.SPARK_LIFECYCLE_DONOR_ZIP==='1'){
        await chooseTool(main,'Online');
        await main.getByRole('button',{name:'Browse games',exact:true}).click();
        await main.getByRole('button',{name:'Share this project’s build',exact:true}).click();
        const share=main.locator('section.map-export');
        await share.getByRole('combobox',{name:'Map export runtime',exact:true}).selectOption('openCe');
        await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
        const result=share.locator('code').filter({hasText:/\.zip$/});
        await expect(result).toBeVisible({timeout:120000});
        const zip=(await result.innerText()).trim();
        const [received]=await invoke(main,'import_paths',{paths:[zip]});
        expect(received.inspection.sha256).toBe(parent.sha256);
        expect(await hash(map)).toBe(originalSha);
        expect(await hash(donorMap)).toBe(donorSha);
        console.log('DONOR ZIP',await hash(zip));
        step('Private project ZIP reimports the compiled CE donor cache');
      }
    }else if(vrReloadMarker){
      await main.getByRole('button',{name:'Build for Chupathingy',exact:true}).click();
      const parent=await buildAfter([]);
      const weapon=opened.inspection.tags.find(row=>row.class==='weap'&&row.path===tag.path);
      const modelId=weapon.references.find(reference=>reference.label==='First-person model').targetId;
      const model=opened.inspection.tags.find(row=>row.id===modelId);
      const modelFile=model.path.replaceAll('\\','/')+'.gbxmodel';
      const modelHash=await hash(path.join(tags,modelFile));
      const markerContext=()=>invoke(main,'native_tag_context',{projectId:project.id,tagId:modelId});
      const markerCount=async()=>(await markerContext()).modelMarkers.groups
        .flatMap(group=>group.markers).filter(marker=>marker.name==='vr_reload').length;
      report.vrReload={stage:'author reload point',originalSha,parentSha:parent.sha256,modelFile,modelHash};
      await chooseTool(main,'Tag editor');
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
      await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(weapon.path);
      await main.locator('.tag-row').click();
      await main.getByRole('tab',{name:'Properties',exact:true}).click();
      await main.getByRole('button',{name:'Edit first-person weapon markers',exact:true}).click();
      const panel=main.getByRole('tabpanel',{name:'Native Output',exact:true}).locator('.native-tag-operations');
      const marker=panel.getByRole('combobox',{name:'Model marker',exact:true});
      await revealPagedControl(marker);
      await marker.selectOption('vr_reload');
      const node=panel.getByRole('combobox',{name:'Attachment node'});
      const nodeIndex=await node.inputValue();
      expect(nodeIndex).not.toBe('');
      const selectedNodeName=await node.locator('option:checked').innerText();
      const modelCanvas=main.getByRole('region',{name:'Actual model preview'}).locator('canvas');
      await expect(modelCanvas).toHaveAttribute('data-reload-point',selectedNodeName);
      const offset=panel.getByRole('spinbutton',{name:'Offset Z',exact:true});
      await revealPagedControl(offset);
      await offset.fill('0.04');
      const previewButton=panel.getByRole('button',{name:'Preview marker change',exact:true});
      await revealPagedControl(previewButton);
      await previewButton.click();
      const preview=panel.getByRole('region',{name:'Native edit preview',exact:true});
      await expect(preview).toContainText('vr_reload');
      const accept=preview.getByRole('button',{name:'Accept as new source revision',exact:true});
      await accept.click();
      await expect.poll(markerCount).toBe(1);
      await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
      await expect.poll(markerCount).toBe(0);
      await accept.click();
      await expect.poll(markerCount).toBe(1);
      await main.keyboard.press('Control+s');
      await main.reload();
      await openProject();
      await expect.poll(markerCount).toBe(1);
      report.vrReload.stage='compile and independently read back the marker';
      const revised=(await markerContext()).modelMarkers.groups.flatMap(group=>group.markers).find(row=>row.name==='vr_reload');
      expect(revised.translation).toEqual([0,0,0.04]);
      expect(revised.node).toBe(Number(nodeIndex));
      const built=await buildReviewedTags(parent);
      const readback=await finishStorage.createScratch('vr-marker-readback');
      const invader=path.resolve(invaderDirectory);
      await runOwned(path.join(invader,'invader-extract.exe'),['-t',readback,'-s',modelFile,built.output],{windowsHide:true,timeout:30000});
      const compiled=await runOwned(path.join(invader,'invader-edit.exe'),['-t',readback,'-L',modelFile],{windowsHide:true,timeout:15000,maxBuffer:8*1024**2});
      const lines=compiled.stdout.split(/\r?\n/);
      const names=lines.filter(line=>line.includes('name (vr_reload)'));
      expect(names).toHaveLength(1);
      const markerFields=lines.slice(lines.indexOf(names[0])+1,lines.indexOf(names[0])+5).join('\n');
      expect(Number(markerFields.match(/node_index \((-?\d+)\)/)?.[1])).toBe(revised.node);
      const offsetReadback=markerFields.match(/translation \(([^)]+)\)/)?.[1]?.split(',').map(Number);
      expect(offsetReadback).toHaveLength(3);
      revised.translation.forEach((axis,index)=>expect(offsetReadback[index]).toBeCloseTo(axis,6));
      const crc=await runOwned(path.join(invader,'invader-info.exe'),['-T','crc32_mismatched',built.output],{windowsHide:true,timeout:15000});
      expect(crc.stdout.trim()).toBe('0');
      expect(await hash(path.join(tags,modelFile))).toBe(modelHash);
      expect(await hash(map)).toBe(originalSha);
      await finishStorage.retain(built.output,'Verified Spark-authored M6D VR reload point, pending physical acceptance');
      Object.assign(report.vrReload,{stage:'verified',revised,compiledSha256:built.sha256,retainedOutput:built.output});
      step('The native VR reload point survived preview, Restore, Save, reopen, CE compilation and independent readback',report.vrReload);
    }else if(hudScalars){
      const expected=[
        {class:'hud#',tagPath:'ui/hud/counter',fieldKey:'hud:screen_digit_width',increment:2},
        {class:'wphi',tagPath:'ui/hud/master rounds',fieldKey:'hud:number_elements[0].maximum_number_of_digits',increment:1,layer:'hud:number_elements[0]'},
        {class:'font',tagPath:'ui/small_ui',fieldKey:'hud:leading_height',increment:2},
      ];
      await chooseTool(main,'Tag editor');
      for(const item of expected){
        const sourceTag=opened.inspection.tags.find(row=>row.class===item.class&&row.path.replaceAll('\\','/')===item.tagPath);
        expect(sourceTag?.external).toBe(false);
        const field=sourceTag.fields.find(row=>row.key===item.fieldKey);
        expect(field).toBeTruthy();
        item.original=field.value;
        item.value=field.value+item.increment;
        item.tagId=sourceTag.id;
        await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(item.class);
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(sourceTag.path);
        await main.locator('.tag-row').click();
        await main.getByRole('tab',{name:'Properties',exact:true}).click();
        const hud=main.getByRole('region',{name:'In-game HUD editor',exact:true});
        if(item.layer)await hud.getByRole('combobox',{name:'HUD element',exact:true}).selectOption(item.layer);
        const input=hud.getByRole('spinbutton',{name:field.label,exact:true});
        await input.fill(String(item.value));await input.press('Enter');
        await expect(input).toHaveValue(String(item.value));
      }
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await read()).project.tagEdits.length).toBe(expected.length);
      await chooseTool(main,'Build & playtest');
      await main.getByRole('button',{name:'Build for Chupathingy',exact:true}).click();
      const built=await buildAfter([]);
      const verified=JSON.parse(await fs.readFile(path.join(root,'library','jobs',built.id,'native-hud-readback.json'),'utf8'));
      expect(verified.tags.length).toBe(expected.length);
      expect(verified.tags.every(row=>row.editedFields===1)).toBe(true);
      const compiled=(await invoke(main,'open_built_map',{projectId:project.id,buildId:built.id})).inspection;
      const scratch=await finishStorage.createScratch('hud-scalar-readback');
      const invader=path.resolve(invaderDirectory);
      for(const item of expected){
        const output=compiled.tags.find(row=>row.class===item.class&&row.path.replaceAll('\\','/')===item.tagPath);
        expect(output.fields.find(row=>row.key===item.fieldKey)?.value).toBe(item.value);
        const nativeTag=item.tagPath+'.'+({'hud#':'hud_number',wphi:'weapon_hud_interface',font:'font'}[item.class]);
        await runOwned(path.join(invader,'invader-extract.exe'),['-t',scratch,'-s',nativeTag,built.output],{windowsHide:true,timeout:30000});
        const independent=await runOwned(path.join(invader,'invader-edit.exe'),['-t',scratch,'-G',item.fieldKey.slice(4),nativeTag],{windowsHide:true,timeout:15000});
        expect(Number(independent.stdout.trim())).toBe(item.value);
      }
      expect(await hash(map)).toBe(originalSha);
      await finishStorage.retain(built.output,'Verified native CE font and counter fixture for the Forerunner HUD check');
      report.hudScalars={sourceSha256:originalSha,compiledSha256:built.sha256,retainedOutput:built.output,editedFields:expected,readback:verified};
      step('CE digit spacing, counter size and resident font metrics compile from ordinary HUD edits and match independent Invader readback',report.hudScalars);
    }else{
      await main.getByRole('button',{name:'Build for Chupathingy',exact:true}).click();
      const parent=await buildAfter([]);
      expect(parent.target).toBe('gbx-custom');
      report.hudSource.parent={id:parent.id,sha256:parent.sha256};
      const openPistolHud=async()=>{
        await chooseTool(main,'Tag editor');
        await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('wphi');
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(tag.path);
        await main.locator('.tag-row').click();
      };
      const context=()=>invoke(main,'native_tag_context',{projectId:project.id,tagId:tag.id});
      const array=hudCrosshair?'crosshairs[0].crosshair_overlays':'static_elements';
      const selectedLayer=hudRemove&&hudCrosshair?1:0;
      const initialCount=hudRemove&&hudCrosshair?2:1;
      const expectedCount=initialCount+(hudRemove?-1:1);
      const count=async()=>(await context()).hudArrays.find(row=>row.name===array)?.count;
      report.hudSource.stage='duplicate through the Tag editor';
      await openPistolHud();
      await main.getByRole('tab',{name:'Properties',exact:true}).click();
      const hud=main.getByRole('region',{name:'In-game HUD editor',exact:true});
      await hud.getByRole('combobox',{name:'HUD element'}).selectOption('hud:'+array+'['+selectedLayer+']');
      await hud.getByRole('button',{name:'Edit HUD layers…',exact:true}).click();
      const before=await context();
      expect(before.canDuplicateHud,before.hudStructureIssue??'Pistol HUD recipe availability').toBe(true);
      const originalCount=await count();
      expect(originalCount).toBe(initialCount);
      const panel=main.getByRole('tabpanel',{name:'Native Output',exact:true});
      await expect(panel.getByRole('combobox',{name:'Native HUD element group'})).toHaveValue(array);
      await expect(panel.getByRole('combobox',{name:'Native HUD source element'})).toHaveValue(String(selectedLayer));
      await panel.getByRole('button',{name:hudRemove?'Remove layer…':'Preview HUD duplicate',exact:true}).click();
      const preview=panel.getByRole('region',{name:'Native edit preview',exact:true});
      await expect(preview).toContainText(hudRemove?'layer '+selectedLayer+' removed':'exact exposed copy appended at 1');
      await expect.poll(count).toBe(originalCount);
      const accept=preview.getByRole('button',{name:'Accept as new source revision',exact:true});
      await accept.click();
      await expect.poll(count).toBe(expectedCount);
      await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
      await expect.poll(count).toBe(originalCount);
      expect((await context()).tagSha256).toBe(before.tagSha256);
      await accept.click();
      await expect.poll(count).toBe(expectedCount);
      const accepted=await context();
      await main.keyboard.press('Control+s');
      await main.reload();
      await openProject();
      await expect.poll(count).toBe(expectedCount);
      expect((await context()).tagSha256).toBe(accepted.tagSha256);
      report.hudSource.stage='compile accepted working tags';
      report.hudSource.acceptedSha=accepted.tagSha256;
      const built=await buildReviewedTags(parent);
      const receipt=JSON.parse(await fs.readFile(path.join(root,'library','jobs',built.id,'working-tags-receipt.json'),'utf8'));
      expect(receipt.hudReadbackTargets).toEqual([{class:'wphi',tag:tagName}]);
      const compiled=await invoke(main,'open_built_map',{projectId:project.id,buildId:built.id});
      expect(compiled.inspection.sha256).toBe(built.sha256);
      const compiledTag=compiled.inspection.tags.find(row=>row.class===tag.class&&row.path===tag.path);
      expect(compiledTag.fields.some(field=>field.key==='hud:'+array+'[1].anchor_offset.x')).toBe(!hudRemove);
      if(hudCrosshair){
        const beforeCrosshair=tag.fields.filter(field=>field.key.endsWith('.crosshair_type'));
        const afterCrosshair=compiledTag.fields.filter(field=>field.key.endsWith('.crosshair_type'));
        expect(afterCrosshair.map(field=>field.value)).toEqual(beforeCrosshair.map(field=>field.value));
      }
      const readback=await finishStorage.createScratch('hud-readback');
      const invader=path.resolve(invaderDirectory);
      await runOwned(path.join(invader,'invader-extract.exe'),['-t',readback,'-s',tagName,built.output],{windowsHide:true,timeout:30000});
      const copy=await runOwned(path.join(invader,'invader-edit.exe'),['-t',readback,'-C',array,tagName],{windowsHide:true,timeout:15000});
      expect(copy.stdout.trim()).toBe(String(expectedCount));
      expect(await hash(map)).toBe(originalSha);
      expect(await hashTag()).toBe(originalTagSha);
      expect(await hash(parent.output)).toBe(parent.sha256);
      if(hudCrosshair||hudRemove){
        const compiledTagSha256=await hash(path.join(readback,tagName));
        expect(compiledTagSha256).toBe(accepted.tagSha256);
        const crc=await runOwned(path.join(invader,'invader-info.exe'),['-T','crc32_mismatched',built.output],{windowsHide:true,timeout:15000});
        expect(crc.stdout.trim()).toBe('0');
        if(!hudRemove)await finishStorage.retain(built.output,'Independently verified CE crosshair-layer cache for the Forerunner HUD handoff');
        Object.assign(report.hudSource,{compiledTagSha256,crcMismatch:0,retainedOutput:hudRemove?undefined:built.output});
      }
      Object.assign(report.hudSource,{stage:'verified',array,compiledSha256:built.sha256,previewAcceptRestore:true,reopened:true,compiledCount:expectedCount,originalsUnchanged:true});
      step('The visual HUD opens the native preview, restores and saves the source revision, then compiles and independently reads back the new element',report.hudSource);
    }
  }

  else if(counterHudOnly){
    if(!launchOnly||!nativeMap)throw Error('Native counter acceptance needs an owned CE cache and launch-only mode');
    const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});
    expect(opened.inspection.header.version).toBe(609);
    const tags=opened.inspection.tags;
    const levelGlobals=tags.find(tag=>tag.class==='matg'&&tag.path.replaceAll('\\','/')==='globals/globals');
    const digitId=levelGlobals?.references.find(reference=>reference.label==='HUD digits definition')?.targetId;
    const digit=tags.find(tag=>tag.id===digitId&&tag.class==='hud#');
    expect(digit?.fields.some(field=>field.key==='hud:digits_bitmap')).toBe(true);
    const counters=tags.filter(tag=>tag.class==='wphi').flatMap(tag=>tag.fields.flatMap(field=>{
      const match=field.key.match(/^(hud:number_elements\[\d+\])\.maximum_number_of_digits$/);
      const value=name=>tag.fields.find(field=>field.key===match?.[1]+'.'+name)?.value;
      return match&&field.value>0&&!(value('flags')&2)&&value('allowed_view_type')!==2
        &&value('default_color')!==value('disabled_color')?[{tag,layer:match[1]}]:[];
    }));
    const {tag,layer}=counters.find(counter=>/master rounds/i.test(counter.tag.path))??counters[0]??{};
    expect(tag,'Owned metadata has a numeric weapon HUD').toBeTruthy();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(main,'Tag editor');
    const openTag=async target=>{
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(target.class);
      await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(target.path);
      await main.locator('.tag-row').click();
      await main.getByRole('tab',{name:'Properties',exact:true}).click();
      return main.getByRole('region',{name:'In-game HUD editor',exact:true});
    };
    const pixelState=hud=>hud.locator('.hud-artwork-canvas').evaluate(async canvas=>{
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),byte=>byte.toString(16).padStart(2,'0')).join('');
      let visible=0;for(let index=3;index<data.length;index+=4)if(data[index])visible++;
      return {hash,visible};
    });
    const hud=await openTag(tag);
    await hud.getByRole('combobox',{name:'HUD element',exact:true}).selectOption(layer);
    await hud.getByRole('combobox',{name:'HUD artwork composition',exact:true}).selectOption('selected');
    await expect.poll(async()=>(await pixelState(hud)).visible,{timeout:90000}).toBeGreaterThan(0);
    const before=await pixelState(hud);
    const counter=hud.getByRole('spinbutton',{name:'Counter value',exact:true});
    await counter.fill('87');await counter.press('Enter');
    await expect.poll(async()=>(await pixelState(hud)).hash).not.toBe(before.hash);
    const changed=await pixelState(hud);
    await hud.getByRole('combobox',{name:'Counter state',exact:true}).selectOption('disabled');
    await expect.poll(async()=>(await pixelState(hud)).hash).not.toBe(changed.hash);
    const disabled=await pixelState(hud);
    await hud.getByRole('combobox',{name:'Counter state',exact:true}).selectOption('flash');
    await expect.poll(async()=>(await pixelState(hud)).hash).not.toBe(changed.hash);
    const warningFlash=await pixelState(hud);
    await hud.getByRole('combobox',{name:'Counter state',exact:true}).selectOption('normal');
    await hud.getByRole('combobox',{name:'HUD artwork composition',exact:true}).selectOption('all');
    await expect.poll(async()=>(await pixelState(hud)).visible).toBeGreaterThan(changed.visible);
    const layered=await pixelState(hud);
    const digitView=await openTag(digit);
    await expect.poll(async()=>(await pixelState(digitView)).visible).toBeGreaterThan(0);
    const digitPixels=await pixelState(digitView);
    const readProject=async()=>(await invoke(main,'open_project',{id:opened.project.id})).project;
    expect((await readProject()).tagEdits).toEqual([]);
    const spacingField=digit.fields.find(field=>field.key==='hud:screen_digit_width');
    const spacing=digitView.getByRole('spinbutton',{name:'Digit spacing',exact:true});
    await spacing.fill(String(spacingField.value+2));
    await spacing.press('Enter');
    await expect.poll(async()=>(await pixelState(digitView)).hash).not.toBe(digitPixels.hash);
    const editedSpacing=await pixelState(digitView);
    await main.keyboard.press('Control+z');
    await expect.poll(async()=>(await pixelState(digitView)).hash).toBe(digitPixels.hash);
    await main.keyboard.press('Control+y');
    await expect.poll(async()=>(await pixelState(digitView)).hash).toBe(editedSpacing.hash);
    await main.keyboard.press('Control+s');
    await expect.poll(async()=>(await readProject()).tagEdits.find(edit=>edit.tagId===digit.id&&edit.fieldKey===spacingField.key)?.value).toBe(spacingField.value+2);
    const font=tags.find(candidate=>candidate.class==='font'&&/small_ui$/i.test(candidate.path));
    expect(font).toBeTruthy();
    const nativeFont=await openTag(font);
    await expect.poll(async()=>(await pixelState(nativeFont)).visible).toBeGreaterThan(0);
    const sample=await pixelState(nativeFont);
    await nativeFont.getByRole('textbox',{name:'Font sample',exact:true}).fill('Pistol 048');
    await expect.poll(async()=>(await pixelState(nativeFont)).hash).not.toBe(sample.hash);
    await expect.poll(async()=>(await pixelState(nativeFont)).visible).toBeGreaterThan(0);
    const customFont=await pixelState(nativeFont);
    expect((await readProject()).tagEdits).toEqual([{tagId:digit.id,fieldKey:spacingField.key,value:spacingField.value+2}]);
    await main.screenshot({path:path.join(root,'native-hud-font.png')});
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(main,'Tag editor');
    const reopened=await openTag(digit);
    await expect(reopened.getByRole('spinbutton',{name:'Digit spacing',exact:true})).toHaveValue(String(spacingField.value+2));
    await expect.poll(async()=>(await pixelState(reopened)).hash).toBe(editedSpacing.hash);
    report.hudCounter={mapSha256:opened.inspection.sha256,weaponHud:tag.path,digitAtlas:digit.path,font:font.path,before,changed,disabled,warningFlash,layered,digitPixels,editedSpacing,sample,customFont,reopened:true};
    step('Native digit atlas, weapon counter states and source font render from an owned CE map',report.hudCounter);
  }

  else if(hudOnly){
    if(!launchOnly||!nativeMap||nativeMap==='-')throw Error('Native HUD acceptance needs launch-only mode and an owned cache');
    const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
    const sourceHash=digest(await fs.readFile(path.resolve(nativeMap)));
    const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});
    const meterFields=weaponHudOnly?opened.inspection.tags.filter(candidate=>candidate.class==='wphi').flatMap(tag=>
      tag.fields.flatMap(field=>{
        const match=field.key.match(/^(hud:meter_elements\[\d+\])\.state_attached_to$/);
        if(!match||![0,1,2,3,4,5].includes(field.value))return [];
        const fieldAt=key=>tag.fields.find(candidate=>candidate.key===match[1]+'.'+key);
        if(!(fieldAt('alpha_multiplier')?.value>0)||!(fieldAt('sequence_index')?.value>=0)||!fieldAt('meter_bitmap'))return [];
        return [{tag,id:match[1],state:field.value}];
      })):undefined;
    const weapon=meterFields?.find(meter=>meter.state===2)??meterFields?.[0];
    const tag=weaponHudOnly?weapon?.tag:opened.inspection.tags.find(candidate=>candidate.class==='unhi'&&/[\\/]cyborg_mp$/i.test(candidate.path)&&candidate.fields.some(field=>field.key==='hud:shield_panel_background_anchor_offset.x'));
    expect(tag,weaponHudOnly?'Owned weapon HUD with an admitted native meter':'Owned unit HUD with shield panel placement').toBeTruthy();
    const openHud=async()=>{
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
      await chooseTool(main,'Tag editor');
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(tag.class);
      await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(tag.path);
      await main.locator('.tag-row').click();
      await main.getByRole('tab',{name:'Properties',exact:true}).click();
      return main.getByRole('region',{name:'In-game HUD editor',exact:true});
    };
    const hud=await openHud(),reference=hud.getByRole('combobox',{name:'HUD reference viewport',exact:true});
    const composition=hud.getByRole('combobox',{name:'HUD artwork composition',exact:true}),elements=hud.getByRole('combobox',{name:'HUD element',exact:true});
    const pixels=hud.locator('.hud-artwork-canvas');
    const snapshot=()=>pixels.evaluate(async canvas=>{
      const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      let visible=0;
      for(let offset=3;offset<data.length;offset+=4)if(data[offset])visible++;
      return {width:canvas.width,height:canvas.height,visible,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),byte=>byte.toString(16).padStart(2,'0')).join('')};
    });
    if(weapon){
      await elements.selectOption(weapon.id);
      await composition.selectOption('selected');
      await expect(hud.locator('.hud-artwork-selection')).toHaveCount(1,{timeout:90000});
      const artwork=await snapshot();
      expect(artwork.visible).toBeGreaterThan(0);
      await hud.getByRole('checkbox',{name:'Preview meter state',exact:true}).check();
      const label=['Reserve ammo','Loaded ammo','Heat','Weapon charge (%)','Secondary reserve ammo','Secondary loaded ammo'][weapon.state];
      const sample=hud.getByRole('slider',{name:label,exact:true});
      await sample.press('Home');
      await expect(sample).toHaveValue('0');
      const empty=await snapshot();
      await sample.press('End');
      await expect(sample).toHaveValue(weapon.state===3?'100':'255');
      const full=await snapshot();
      expect(full.sha256).not.toBe(empty.sha256);
      await main.keyboard.press('Control+s');
      expect((await invoke(main,'open_project',{id:opened.project.id})).project.tagEdits).toEqual([]);
      expect(digest(await fs.readFile(path.resolve(nativeMap)))).toBe(sourceHash);
      await main.screenshot({path:path.join(root,'native-hud-weapon-meter.png')});
      report.hudWeaponMeter={sourceHash,tagPath:tag.path,layer:weapon.id,state:label,artwork,empty,full,previewDidNotEditTag:true};
      step('Owned CE weapon artwork changes with the selected native meter state and leaves the tag unchanged',report.hudWeaponMeter);
    }else{
      const layer=hud.getByRole('button',{name:'Move shield panel background artwork',exact:true});
      await expect(layer).toBeVisible({timeout:90000});
      await expect.poll(()=>hud.locator('.hud-artwork-selection').count()).toBeGreaterThan(1);
      const all=await snapshot();
      await elements.selectOption('hud:shield_panel_background');
      await composition.selectOption('selected');
      await expect(hud.locator('.hud-artwork-selection')).toHaveCount(1);
      const selected=await snapshot();
      expect(selected.visible).toBeGreaterThan(0);
      expect(all.visible).toBeGreaterThan(selected.visible);
      expect([all.width,all.height]).toEqual([640,480]);
      await elements.selectOption('hud:shield_panel_meter');
      await expect(hud.getByRole('button',{name:'Move shield panel meter artwork',exact:true})).toBeVisible();
      const meterMode=hud.getByRole('checkbox',{name:'Preview meter state',exact:true});
      const fill=hud.getByRole('slider',{name:'Meter fill',exact:true});
      await meterMode.check();
      const full=await snapshot();
      await fill.press('Home');
      const empty=await snapshot();
      expect(empty.sha256).not.toBe(full.sha256);
      for(let step=0;step<5;step++)await fill.press('PageUp');
      await expect(fill).toHaveValue('50');
      const half=await snapshot();
      expect(half.sha256).not.toBe(empty.sha256);
      expect(half.sha256).not.toBe(full.sha256);
      await hud.getByRole('checkbox',{name:'Show flash phase',exact:true}).check();
      const flash=await snapshot();
      expect(flash.sha256).not.toBe(half.sha256);
      await hud.getByRole('checkbox',{name:'Show flash phase',exact:true}).uncheck();
      await elements.selectOption('hud:health_panel_meter');
      await expect(hud.getByRole('button',{name:'Move health panel meter artwork',exact:true})).toBeVisible();
      await fill.press('End');
      const healthy=await snapshot();
      await fill.press('Home');
      const depleted=await snapshot();
      expect(depleted.sha256).not.toBe(healthy.sha256);
      expect((await invoke(main,'open_project',{id:opened.project.id})).project.tagEdits).toEqual([]);
      await meterMode.uncheck();
      await elements.selectOption('hud:shield_panel_background');
      await expect(layer).toBeVisible();
      await reference.selectOption('1280x720');
      await expect(pixels).toHaveAttribute('width','1280');
      await expect(pixels).toHaveAttribute('height','720');
      const widescreen=await snapshot();
      expect(widescreen.visible).toBeGreaterThan(0);
      const originalX=Number(await layer.getAttribute('x'));
      await layer.focus();
      await layer.press('Shift+ArrowLeft');
      await expect.poll(async()=>Number(await layer.getAttribute('x'))).toBe(originalX-10);
      await main.keyboard.press('Control+z');
      await expect.poll(async()=>Number(await layer.getAttribute('x'))).toBe(originalX);
      await main.keyboard.press('Control+y');
      await expect.poll(async()=>Number(await layer.getAttribute('x'))).toBe(originalX-10);
      const key='hud:shield_panel_background_anchor_offset.x',initial=tag.fields.find(field=>field.key===key).value;
      await main.keyboard.press('Control+s');
      const savedValue=async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.tagEdits.find(edit=>edit.tagId===tag.id&&edit.fieldKey===key)?.value;
      await expect.poll(savedValue).toBeDefined();
      const saved=await savedValue();
      expect(Math.abs(saved-initial)).toBe(10);
      await main.screenshot({path:path.join(root,'native-hud-widescreen.png')});
      await main.reload();
      await openHud();
      expect(await savedValue()).toBe(saved);
      expect(digest(await fs.readFile(path.resolve(nativeMap)))).toBe(sourceHash);
      report.hud={sourceHash,tagPath:tag.path,all,selected,widescreen,meter:{full,empty,half,flash,healthy,depleted,previewDidNotEditTag:true},field:key,initial,saved,undoRedoSaveReopen:true,gameplayVerified:false};
      step('Owned native HUD draws layer pixels at two aspect ratios and preserves a layout edit through Undo, Redo and reopening',report.hud);
    }
  }
  if(walkthroughOnly){
    await createMultiplayerMap(main,'H05 guided workflow','haloCustomEdition');
    await main.keyboard.press('Control+s');
    const workspaceReady=async()=>{
      await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await expect(main.locator('.loading').filter({hasText:/^Opening (workspace|level editor|your library)/})).toHaveCount(0);
      const active=main.locator('.gs-retained-level-content[data-level-activity="active"]');
      if(await active.count()){await expect(active.first()).toBeVisible();expect((await active.first().innerText()).trim().length).toBeGreaterThan(20);}
    };
    await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    const guided=()=>main.getByRole('checkbox',{name:'Guided workspace walkthrough',exact:true,includeHidden:true});
    await revealPagedControl(guided());await expect(guided()).not.toBeChecked();await guided().check();
    await expect(main.locator('.gs-walkthrough')).toBeVisible();
    await main.screenshot({path:path.join(root,'native-walkthrough-enabled.png')});
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    await expect(main.locator('.gs-walkthrough')).toBeVisible();
    await openProject(main,'H05 guided workflow');
    await main.locator('.gs-walkthrough').getByRole('button',{name:'Restart walkthrough',exact:true}).click();
    await expect(main.locator('.gs-walkthrough')).toContainText('Welcome');
    const firstNext=main.locator('.gs-walkthrough').getByRole('button',{name:/^Next:/});await firstNext.focus();await main.keyboard.press('Enter');
    await expect(main.locator('.gs-walkthrough')).toContainText('Games & tools');
    await main.locator('.gs-walkthrough').getByRole('button',{name:'Turn off walkthrough',exact:true}).click();
    await expect(main.locator('.gs-walkthrough')).toHaveCount(0);
    await main.getByRole('button',{name:'Close Help',exact:true}).click();await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    await revealPagedControl(guided());await expect(guided()).not.toBeChecked();
    await openDrawer(main,'Help');const start=main.getByRole('button',{name:'Start walkthrough',exact:true,includeHidden:true});await revealPagedControl(start);await start.click();
    const seen=[];
    for(let index=0;index<24;index++){
      const tour=main.locator('.gs-walkthrough');await expect(tour).toBeVisible();await workspaceReady();const heading=await tour.locator('strong').innerText();expect(seen).not.toContain(heading);seen.push(heading);
      if(index===0||index===16)await main.screenshot({path:path.join(root,index===0?'native-walkthrough-start.png':'native-walkthrough-finish.png')});
      const finish=tour.getByRole('button',{name:'Finish walkthrough',exact:true,includeHidden:true});
      if(await finish.count()){await revealPagedControl(finish);await finish.click();break;}
      const next=tour.getByRole('button',{name:/^Next:/,includeHidden:true});await revealPagedControl(next);
      if(index%2){await next.focus();await main.keyboard.press('Enter');}else await next.click();
    }
    expect(seen).toHaveLength(17);await expect(main.locator('.gs-walkthrough')).toHaveCount(0);
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    await expect(main.locator('.gs-walkthrough')).toHaveCount(0);await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Interface Studio',exact:true}).click();await revealPagedControl(guided());await expect(guided()).not.toBeChecked();
    await openDrawer(main,'Help');const restart=main.getByRole('button',{name:'Start walkthrough',exact:true,includeHidden:true});await revealPagedControl(restart);await expect(restart).toBeVisible();
    report.walkthrough={steps:seen,mouseAndKeyboard:true,enabledSurvivesFullRestart:true,completionSurvivesFullRestart:true,manualRestartAvailable:true,projectCreatedThroughFileMenu:true,projectSavedWithKeyboard:true,projectReopenedThroughLibrary:true,waitedForWorkspaceContent:true};
    step('All17existing guide steps, actual Settings toggle and manual start/finish work through native mouse/keyboard and two full process restarts',report.walkthrough);
  }
  if(process.env.SPARK_LIFECYCLE_PROJECT_SWITCH==='1'){
    if(!launchOnly)throw Error('Project-switch acceptance uses the existing bounded launch-only fixture');
    const {nativeProjectSwitching}=await import('./native-project-switching.mjs');
    await nativeProjectSwitching({page:main,root,invoke,report,step,openProject,inspector,x,setX,state,acknowledged,pages,nextPage,baseline:process.env.SPARK_PROJECT_SWITCH_BASELINE==='1',restart:async()=>{for(const page of pages().reverse())if(!page.isClosed())await close(page,'save');await waitForQaExit(child);await browser.close();await launchNative();return main;}});
  }
  if(process.env.SPARK_LIFECYCLE_ASSET_SEARCH==='1'){
    if(!launchOnly||!nativeMap||!process.env.SPARK_LIFECYCLE_COMPARE_MAP)throw Error('Select an isolated destination and donor');
    const files=[nativeMap,process.env.SPARK_LIFECYCLE_COMPARE_MAP].map(f=>path.resolve(f));
    const digest=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const hashes=await Promise.all(files.map(digest));
    const [destination,donor]=await main.evaluate(async paths=>{
      const entries=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths});
      return entries.map(({project,inspection})=>({id:project.id,title:project.title,path:inspection.tags.find(tag=>tag.class==='weap'&&tag.path.endsWith('pistol'))?.path}));
    },files);
    expect(donor.path).toBeTruthy();
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+destination.id+'"]').click();
    await chooseTool(main,'Level editor');
    const library=main.locator('.viewport-asset-library:visible');
    if(!await library.isVisible())await openDrawer(main,'Asset Library');
    const search=library.getByLabel('Search loaded assets');
    const indexed=library.getByRole('region',{name:'Assets in other maps'});
    const locations=indexed.getByLabel('Browse indexed maps by location');
    await expect(locations).toBeVisible();
    console.log('ASSET locations',await locations.innerText(),destination,donor);
    await locations.selectOption('MCC Halo 1',{timeout:5000});
    for(const separator of ['/','\\']){
      await search.fill(donor.path.replaceAll('\\','/').replaceAll('/',separator));
      const hit=indexed.getByRole('button',{name:/Load pistol from bloodgulch.*MCC Halo 1/i}).first();
      await expect(hit).toBeVisible({timeout:30000});
    }
    await indexed.getByRole('button',{name:/Load pistol from bloodgulch.*MCC Halo 1/i}).first().click();
    const selected=library.getByLabel('Asset library map');
    await expect(selected).not.toHaveValue('all',{timeout:30000});
    const sourceId=await selected.inputValue();
    const sha=await main.evaluate(async id=>(await window.__TAURI_INTERNALS__.invoke('open_project',{id})).inspection.sha256,sourceId);
    expect(sha).toBe(hashes[1]);
    await expect(library.locator('.library-asset-preview').first()).toBeVisible();
    expect(await Promise.all(files.map(digest))).toEqual(hashes);
    step('Both path separators find an unopened donor and load its assets without changing either source');
  }
  if(process.env.SPARK_LIFECYCLE_ARTWORK==='1'){
    if(!launchOnly||!nativeMap)throw Error('Use an isolated launch with an owned Blood Gulch map');
    const id=await main.evaluate(async file=>(await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]}))[0].project.id,path.resolve(nativeMap));
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    await chooseTool(main,'Level editor');
    await openDrawer(main,'Objects');
    await main.getByRole('textbox',{name:'Search scene objects',exact:true}).fill('warthog');
    await main.locator('.object-list .object-name').filter({hasText:/warthog/i}).first().click();
    const inspector=main.getByRole('region',{name:'Inspector panel',exact:true});
    if(!await inspector.isVisible())await openDrawer(main,'Inspector');
    await inspector.getByRole('tab',{name:'Details',exact:true}).click();
    const materials=inspector.getByRole('region',{name:'Textures & materials',exact:true});
    const slot=materials.locator('.material-bitmap-swap').filter({has:main.getByLabel('Preview a local bitmap')});
    const dds=Buffer.alloc(130);
    dds.write('DDS ');
    for(const [offset,value] of [[4,124],[12,1],[16,1],[20,2],[76,32],[80,0x41],[88,16],[92,0x0f00],[96,0x00f0],[100,0x000f],[104,0xf000]])dds.writeUInt32LE(value,offset);
    dds.writeUInt16LE(0xffaa,128);
    await slot.getByLabel('Preview a local bitmap').setInputFiles({name:'paint.dds',mimeType:'image/vnd-ms.dds',buffer:dds});
    await expect(main.getByTestId('viewport')).toHaveAttribute('data-viewport-local-textures',/paint.dds/);
    await slot.getByRole('button',{name:'Replace artwork in native build'}).click();
    await expect(slot.locator('.native-tag-operations')).toBeVisible();
    await slot.getByRole('button',{name:'Clear preview'}).click();
    await expect(slot.locator('.native-tag-operations')).toHaveCount(0);
    await expect(main.getByTestId('viewport')).toHaveAttribute('data-viewport-local-textures','{}');
    console.log('ARTWORK packaged Warthog DDS preview, native review entry and clear passed');
    report.artworkPreview=true;
  }
  if(process.env.SPARK_LIFECYCLE_PERF_PASS==='1'){
    if(!launchOnly||!nativeMap)throw Error('Performance pass requires an isolated launch and an owned map');
    // Avoid copying millions of campaign vertex values into the QA driver.
    const opened=await main.evaluate(async file=>{
      const [{project,inspection}]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
      const mesh=inspection.renderMesh;
      return {project:{id:project.id,title:project.title},campaign:inspection.header.scenarioType===0,
        triangles:(mesh?.indices.length??0)/3,ranges:mesh?.materialRanges?.length??0,
        bsps:mesh?.parts.length,diagnostic:inspection.diagnostics.find(d=>d.code==='BSP_RENDER_UNAVAILABLE')};
    },path.resolve(nativeMap));
    console.log('GEOMETRY',JSON.stringify(opened));
    await main.reload();
    await chooseTool(main,'Map library');
    await main.evaluate(()=>{window.__GS_PROFILE__=true;performance.clearMeasures();});
    const started=performance.now();
    await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(main,'Level editor');
    const ready=()=>main.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"][data-reflection-loading="false"]:not([data-source-shaders="0"]):visible').waitFor({timeout:90000});
    await main.locator('.world-layout:visible').waitFor();
    if(!opened.ranges)throw Error('No native render ranges returned by map inspection');
    await ready();
    const timing={map:opened.project.title,readyMs:Math.round(performance.now()-started)};
    console.log('PROFILE',await main.evaluate(()=>JSON.stringify(Object.entries(Object.groupBy(performance.getEntriesByType('measure'),e=>e.name)).map(([name,list])=>[name,list.length,Math.round(list.reduce((sum,e)=>sum+e.duration,0)),Math.round(list[0].startTime),Math.round(list.at(-1).startTime+list.at(-1).duration)]).sort((a,b)=>b[2]-a[2]).slice(0,14))));
    timing.materials=await main.locator('.world-layout:visible').evaluate(el=>{
      const d=el.dataset;
      return [d.sourceShaders,d.sourceLightmaps,d.sourceDetails,d.sourceCubes];
    });
    const startLibrary=performance.now();
    const library=main.locator('.viewport-asset-library:visible');
    if(!await library.isVisible())await openDrawer(main,'Asset Library');
    await library.locator('.library-asset-preview img').first().waitFor();
    timing.firstPreviewMs=Math.round(performance.now()-startLibrary);
    await library.getByLabel('Asset library map',{exact:true}).selectOption(opened.project.id);
    timing.search=await library.evaluate(async (node,terms)=>{
      const input=node.querySelector('.asset-library-toolbar input');
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const rows=()=>node.querySelectorAll('.viewport-asset-list article').length;
      const initial=rows(),samples=[];
      for(const term of [...terms,...terms]){
        await frame();
        const start=performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,term);
        input.dispatchEvent(new Event('input',{bubbles:true}));
        await frame();
        while((term?(!rows()||rows()>=initial):rows()!==initial)&&performance.now()-start<3000)await frame();
        if(term?(!rows()||rows()>=initial):rows()!==initial)throw Error('Unexpected search results for '+term+' '+rows()+'/'+initial+' '+input.value);
        samples.push([rows(),Math.round(performance.now()-start)]);
      }
      return samples;
    },opened.campaign?['pistol','','plasma rifle','']:['warthog','','sniper','']);
    timing.roundTrips=[];
    await main.evaluate(()=>{
      window.switchFrames=[];
      window.switchBreakdown=[];
      const observer=new PerformanceObserver(list=>{
        for(const entry of list.getEntries()){
          const {startTime,duration,renderStart,styleAndLayoutStart,scripts}=entry;
          window.switchBreakdown.push({at:startTime,ms:Math.round(duration),render:renderStart?Math.round(startTime+duration-renderStart):0,
            layout:styleAndLayoutStart?Math.round(startTime+duration-styleAndLayoutStart):0,
            scripts:[...scripts].sort((a,b)=>b.duration-a.duration).slice(0,3).map(s=>[s.invoker,Math.round(s.duration),Math.round(s.forcedStyleAndLayoutDuration)])});
        }
      });
      if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'))observer.observe({type:'long-animation-frame'});
      window.shaderChecks={};
      const proto=WebGL2RenderingContext.prototype,check=proto.getProgramInfoLog;
      proto.getProgramInfoLog=function(...args){
        const start=performance.now();
        const result=check.apply(this,args);
        const name=this.canvas.closest?.('.library-asset-preview')?'asset':this.canvas.closest?.('.library-showcase')?'showcase':this.canvas.closest?.('.world-layout')?'world':'other';
        const values=window.shaderChecks[name]??=[0,0];values[0]++;values[1]+=performance.now()-start;
        return result;
      };
      const onClick=event=>{
        const button=event.target.closest('button');
        if(!button)return;
        const menu=button.closest('.gs-navigation-drawer');
        const label=menu?button.textContent.trim():button.getAttribute('aria-label');
        if(!menu&&label!=='Toggle workspace navigation')return;
        const start=performance.now();
        requestAnimationFrame(()=>{
          const first=performance.now();
          requestAnimationFrame(()=>{
            window.switchFrames.push([menu?label:'menu',Math.round(performance.now()-start),Math.round(first-start),Math.round(start)]);
          });
        });
      };
      window.addEventListener('click',onClick,true);
      window.stopSwitchProfile=()=>{
        observer.disconnect();
        window.removeEventListener('click',onClick,true);
        proto.getProgramInfoLog=check;
        return window.shaderChecks;
      };
    });
    for(let i=0;i<3;i++){
      const switched=performance.now();
      await chooseTool(main,'Map library');
      const libraryAt=performance.now();
      await chooseTool(main,'Level editor');
      await ready();
      timing.roundTrips.push([Math.round(libraryAt-switched),Math.round(performance.now()-libraryAt)]);
    }
    timing.frames=await main.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return window.switchFrames;
    });
    timing.shaderChecks=await main.evaluate(()=>window.stopSwitchProfile());
    console.log('FRAMES',JSON.stringify(await main.evaluate(()=>window.switchBreakdown.filter(row=>
      window.switchFrames.some(([label,ms,,start])=>label!=='menu'&&row.at<=start+ms&&row.at+row.ms>=start)))));
    const preview=library.locator('.library-asset-preview img').first();
    await preview.waitFor();
    timing.previewColors=await preview.evaluate(async image=>{
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=64;canvas.height=48;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0,64,48);
      return new Set(new Uint32Array(ctx.getImageData(0,0,64,48).data.buffer)).size;
    });
    expect(timing.previewColors).toBeGreaterThan(1);
    await library.getByLabel('Asset library type',{exact:true}).selectOption('tags');
    const results=library.getByRole('region',{name:'Loaded map tags'}).getByRole('button');
    await expect(results).toHaveCount(150);
    timing.tagSearch=[];
    for(const term of ['pistol','plasma rifle','pistol','plasma rifle']){
      const start=performance.now();
      await library.getByLabel('Search loaded assets').fill(term);
      await expect(results.first()).toContainText(term,{ignoreCase:true});
      await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      timing.tagSearch.push([term,await results.count(),Math.round(performance.now()-start)]);
    }
    await library.getByLabel('Search loaded assets').fill('');
    await expect(results).toHaveCount(150);
    console.log('PERF',JSON.stringify(timing));
    report.performancePass=timing;
  }
  async function authorConquest(title){
    const signal=process.env.SPARK_LIFECYCLE_KING_PAIR==='1'?'gs_hill_0_blue':'gs_hill_0_red';
    const modes=async()=>{
      await chooseTool(main,'Creator Studio');
      await main.getByRole('tab',{name:'Game modes',exact:true}).click();
    };
    await modes();
    await main.getByLabel('Map mode',{exact:true}).selectOption('king');
    const allow=main.getByRole('button',{name:'Allow this mode at 4 starts'});
    await allow.click();
    await main.keyboard.press('Control+z');
    await expect(allow).toBeVisible();
    await main.keyboard.press('Control+y');
    await expect(allow).toHaveCount(0);
    for(let i=0;i<2;i++){
      await main.getByRole('button',{name:'Place hills in Level Editor'}).click();
      if(i===1&&process.env.SPARK_LIFECYCLE_TELEPORTERS==='1'){
        await main.getByRole('button',{name:/Add linked teleporter pair/}).click();
        await expect(main.getByText(/Created linked teleporter channel 0/).first()).toBeVisible();
        await main.keyboard.press('Control+z');
        await main.keyboard.press('Control+y');
        await modes();
        await main.getByRole('button',{name:'Place hills in Level Editor'}).click();
      }
      await main.getByRole('button',{name:/Add four-corner hill/}).click();
      await modes();
    }
    await main.getByRole('button',{name:'Enable Conquest'}).click();
    await main.getByRole('button',{name:'Alternate red and blue starts'}).click();
    if(process.env.SPARK_LIFECYCLE_SCORE_CHECK==='1'){
      await main.getByRole('button',{name:'Allow CTF at 4 King starts'}).click();
      await expect(main.getByText('Team starts · Red 2 · Blue 2')).toBeVisible();
    }
    await main.getByRole('tab',{name:'Logic / Events',exact:true}).click();
    const author=main.getByRole('region',{name:'Game mode authoring'});
    await author.getByRole('button',{name:'Add sequence',exact:true}).click();
    await author.getByLabel('Logic event',{exact:true}).selectOption('conquest');
    await author.getByLabel('Conquest signal',{exact:true}).selectOption(signal);
    const phased=process.env.SPARK_LIFECYCLE_PHASES==='1';
    const counter=process.env.SPARK_LIFECYCLE_COUNTER==='1';
    const writer=counter?'Change variable name':'Set variable name';
    if(phased){
      await author.getByLabel('Sequence step 1',{exact:true}).selectOption(counter?'changeVariable':'setVariable');
      await author.getByLabel(writer).fill('Blue breach');
      await author.getByLabel(writer).press('Tab');
      if(counter){
        const add=author.getByRole('button',{name:'Add step',exact:true});
        await add.click();
        const delay=author.getByLabel('Logic delay seconds');
        await delay.fill('2');
        await delay.press('Tab');
        await add.click();
        await author.getByLabel('Sequence step 3',{exact:true}).selectOption('changeVariable');
        await expect(author.getByLabel(writer).last()).toHaveValue('Blue breach');
      }
      await author.getByRole('button',{name:'Add sequence',exact:true}).click();
      await author.getByLabel('Logic event',{exact:true}).last().selectOption('variable');
      if(counter){
        const threshold=author.getByLabel('Variable threshold');
        await threshold.fill('2');
        await threshold.press('Tab');
      }
      await expect(author.getByLabel('Sequence variable',{exact:true})).toHaveValue('Blue breach');
    }
    await author.getByLabel('Sequence step 1',{exact:true}).last().selectOption('hillLock');
    await author.getByLabel('Conquest target hill').selectOption('1');
    if(process.env.SPARK_LIFECYCLE_REWARD==='1'){
      await author.getByRole('button',{name:'Add step',exact:true}).last().click();
      await author.getByLabel('Sequence step 2',{exact:true}).last().selectOption('awardTicket');
      const team=author.getByLabel('Conquest reward team');
      await team.selectOption('blue');
      await main.keyboard.press('Control+z');
      await expect(team).toHaveValue('red');
      await main.keyboard.press('Control+y');
      await expect(team).toHaveValue('blue');
    }
    const sequences=author.locator('.forge-logic-rule');
    const mirror=async()=>{
      const duplicate=seq=>seq.getByRole('button',{name:'Duplicate',exact:true}).click();
      const enable=seq=>seq.getByRole('checkbox',{name:'Enabled',exact:true});
      await duplicate(sequences.first());
      await expect(sequences).toHaveCount(3);
      await main.keyboard.press('Control+z');
      await expect(sequences).toHaveCount(2);
      await main.keyboard.press('Control+y');
      await expect(sequences).toHaveCount(3);
      const red=sequences.nth(1);
      await expect(enable(red)).not.toBeChecked();
      await red.getByLabel('Logic connection name').fill('Red capture');
      await red.getByLabel('Conquest signal',{exact:true}).selectOption('gs_hill_0_red');
      for(const input of await red.getByLabel(writer).all())await input.fill('Red breach');
      await enable(red).check();
      await duplicate(sequences.nth(2));
      const award=sequences.nth(3);
      await expect(enable(award)).not.toBeChecked();
      await award.getByLabel('Logic connection name').fill('Red award');
      await award.getByLabel('Sequence variable',{exact:true}).selectOption('Red breach');
      await award.getByLabel('Conquest reward team').selectOption('red');
      await enable(award).check();
    };
    if(counter)await mirror();
    await main.keyboard.press('Control+s');
    await expect(main.getByText('Saved',{exact:true}).first()).toBeVisible();
    const id=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title).id;
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator(`.map-card[data-project-id="${id}"]`).click();
    await modes();
    await main.getByRole('tab',{name:'Logic / Events',exact:true}).click();
    if(counter){
      await expect(sequences).toHaveCount(4);
      for(const [i,team] of ['blue','red'].entries()){
        const name=i?'Red breach':'Blue breach',start=sequences.nth(i),end=sequences.nth(i+2);
        await expect(start.getByLabel('Conquest signal',{exact:true})).toHaveValue('gs_hill_0_'+team);
        await expect(start.getByLabel(writer)).toHaveCount(2);
        for(const input of await start.getByLabel(writer).all())await expect(input).toHaveValue(name);
        await expect(start.getByLabel('Logic delay seconds')).toHaveValue('2');
        await expect(end.getByLabel('Sequence variable',{exact:true})).toHaveValue(name);
        await expect(end.getByLabel('Variable threshold')).toHaveValue('2');
        await expect(end.getByLabel('Conquest target hill')).toHaveValue('1');
        await expect(end.getByLabel('Hill 1 starts locked (all sequences)')).toBeChecked();
        await expect(end.getByLabel('Conquest reward team')).toHaveValue(team);
        for(const rule of [start,end])await expect(rule.getByRole('checkbox',{name:'Enabled',exact:true})).toBeChecked();
      }
      step('Mirrored capture counters and awards survived duplicate, Undo, Redo and reopen');
    }else{
      await expect(author.getByLabel('Conquest signal',{exact:true})).toHaveValue(signal);
      await expect(author.getByLabel('Conquest target hill')).toHaveValue('1');
      if(phased){
        await expect(author.getByLabel(writer).first()).toHaveValue('Blue breach');
        await expect(author.getByLabel('Sequence variable',{exact:true})).toHaveValue('Blue breach');
        if(process.env.SPARK_LIFECYCLE_REWARD==='1')await expect(author.getByLabel('Conquest reward team')).toHaveValue('blue');
        step('Blue ownership sets a named stage and a second sequence watches it after reopening');
      }
      await expect(author.getByLabel('Hill 1 starts locked (all sequences)')).toBeChecked();
    }
    const {project}=await invoke(main,'open_project',{id});
    expect(project.quickForge.objectives.filter(o=>o.kind==='hill')).toHaveLength(8);
    if(process.env.SPARK_LIFECYCLE_TELEPORTERS==='1'){
      const pair=project.quickForge.objectives.filter(o=>o.kind==='teleportFrom'||o.kind==='teleportTo');
      expect(pair.map(o=>[o.kind,o.team])).toEqual([['teleportFrom',0],['teleportTo',0]]);
      expect(Math.hypot(...pair[0].position.map((v,i)=>v-pair[1].position[i]))).toBeCloseTo(4);
      step('Teleporter channel 0 reopened with two distinct endpoints after Undo and Redo');
    }
    expect(project.quickForge.spawns.map(s=>s.team)).toEqual([0,1,0,1]);
    expect(project.quickForge.spawns.every(s=>s.gameModes.includes('king')&&s.gameModes.includes('slayer'))).toBe(true);
    if(process.env.SPARK_LIFECYCLE_SCORE_CHECK==='1')expect(project.quickForge.spawns.every(s=>s.gameModes.includes('ctf'))).toBe(true);
    expect(project.quickForge.workshop.brushes).toHaveLength(process.env.SPARK_LIFECYCLE_CONNECTED_MATCH==="1"?4:1);
    step('Workshop geometry, two separate King hills and Conquest unlock rule saved and reopened');
    if(process.env.SPARK_LIFECYCLE_SCORE_CHECK==='1'){
      const corners=project.quickForge.objectives.filter(o=>o.kind==='hill'&&o.team===0);
      expect(corners).toHaveLength(4);
      const center=[0,1].map(k=>corners.reduce((sum,o)=>sum+o.position[k]/4,0));
      await chooseTool(main,'Level editor');
      await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true}).click();
      const materials=main.locator('summary').filter({hasText:'Halo material paths & player starts'});
      if(!await materials.evaluate(el=>el.parentElement.open))await materials.click();
      for(const i of [1,3]){
        const row=main.locator('.bsp-source-fields legend').filter({hasText:project.quickForge.spawns[i].name}).locator('..');
        for(const axis of [0,1]){
          const input=row.locator('input[type=number]').nth(axis);
          await input.fill(String(center[axis]+(axis?0:i-2)));
          await input.press('Tab');
          await expect(main.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
        }
      }
      await main.keyboard.press('Control+s');
      await expect(main.locator('.runtime-dock').getByText('Saved',{exact:true})).toBeVisible({timeout:10000});
      const saved=(await invoke(main,'open_project',{id})).project.quickForge;
      for(const i of [1,3])expect(saved.spawns[i].position.slice(0,2)).toEqual([center[0]+i-2,center[1]]);
      step('Revised both Blue starts inside hill 0 with Workshop controls',center);
    }
  }
  if(process.env.SPARK_LIFECYCLE_FIRST_ROOM==='1'){
    if(!launchOnly||!invaderDirectory||!process.env.SPARK_LOGIC_TAGS||!process.env.SPARK_LOGIC_KIT)throw Error('Use the isolated H1A dependencies for first room QA');
    const {settings}=await invoke(main,'bootstrap');
    const hekTagsDirectory=await assertQaOutputPath(path.resolve(process.env.SPARK_LOGIC_TAGS),{reservationBytes:0});
    await invoke(main,'save_settings',{settings:{...settings,hekDirectory:process.env.SPARK_LOGIC_KIT,hekFlavor:'h1aEk',hekTagsDirectory,invaderDirectory}});
    await main.reload();
    const connected=process.env.SPARK_LIFECYCLE_CONNECTED_MATCH==='1';
    const title=process.env.SPARK_LIFECYCLE_PHASES==='1'?'Blue breach':'First room check';
    await createMultiplayerMap(main,title);
    await chooseTool(main,'Level editor');
    await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true}).click();
    if(!connected)await main.getByRole('checkbox',{name:'Include 4 player starts'}).uncheck();
    await main.getByRole('button',{name:connected?'Two rooms + corridor + ramp':'Start with one room',exact:true}).click();
    const materials=main.locator('summary').filter({hasText:'Halo material paths & player starts'});
    if(!await materials.evaluate(el=>el.parentElement.open))await materials.click();
    const sky=main.getByLabel('Halo sky tag',{exact:true});
    const original=await sky.inputValue();
    const value='levels/test/bloodgulch/bloodgulch';
    await sky.fill(value);await sky.press('Tab');
    await expect(main.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
    await main.keyboard.press('Control+z');
    await expect(sky).toHaveValue(original,{timeout:4000});
    await main.keyboard.press('Control+y');
    await expect(sky).toHaveValue(value,{timeout:4000});
    step('Workshop sky choice follows Undo and Redo');
    if(!connected){
      const place=main.getByRole('button',{name:'Place 4 player starts in room',exact:true});
      await place.click({timeout:5000});
      const fields=main.locator('.bsp-source-fields legend').filter({hasText:/^Player start /});
      await expect(fields).toHaveCount(4,{timeout:5000});
      await main.keyboard.press('Control+z');
      await expect(fields).toHaveCount(0,{timeout:5000});
      await main.keyboard.press('Control+y');
      await expect(fields).toHaveCount(4,{timeout:5000});
    }
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock').getByText('Saved',{exact:true})).toBeVisible({timeout:10000});
    const id=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title).id;
    await expect.poll(async()=>(await invoke(main,'read_workspace_history',{projectId:id})).history?.head.dirty).toBe(false);
    const {project}=await invoke(main,'open_project',{id});
    expect(project.quickForge.skyPath).toBe(value);
    if(connected)expect(project.quickForge.workshop.brushes.map(b=>b.id)).toEqual(['room-a','corridor','room-b','ramp']);
    const starts=project.quickForge.spawns;
    expect(starts).toHaveLength(4);
    expect(new Set(starts.map(s=>s.position.join(','))).size).toBe(4);
    step(connected?'Two rooms, corridor and ramp saved with four player starts':'Created and saved four room starts after Undo/Redo');
    const withPickup=process.env.SPARK_LIFECYCLE_LIT_PICKUP==='1';
    if(withPickup){
      await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'Objects & gameplay',exact:true}).click();
      const shelf=main.getByRole('region',{name:'Asset library panel',exact:true});
      if(!await shelf.isVisible())await openDrawer(main,'Asset Library');
      await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits');
      await shelf.getByLabel('Search loaded assets').fill('weapons/shotgun/shotgun.weapon');
      const row=shelf.getByRole('button',{name:/shotgun.weapon.*Drag to place/}).first();
      await row.dragTo(main.locator('.forge-viewport canvas').first(),{timeout:15000});
      const preview=main.locator('.forge-model-evidence').first();
      await expect(preview).toHaveAttribute('data-kit-vertices',/^[1-9]\d*$/,{timeout:15000});
      await expect(preview).toHaveAttribute('data-kit-materials',/^[1-9]\d*$/);
      const inspector=main.locator('.forge-inspector');
      if(!await inspector.isVisible())await openDrawer(main,'Inspector');
      await inspector.getByRole('button',{name:'Properties',exact:true}).click();
      const delay=inspector.getByLabel('Respawn seconds',{exact:true});
      await delay.fill('17');
      await delay.press('Tab');
      await main.keyboard.press('Control+z');
      await expect(delay).toHaveValue('30');
      await main.keyboard.press('Control+y');
      await expect(delay).toHaveValue('17');
      const modes=inspector.getByRole('group',{name:'Pickup game modes'});
      const king=modes.getByRole('checkbox',{name:'King of the Hill'});
      const slayer=modes.getByRole('checkbox',{name:'Slayer / Team Slayer'});
      await expect(slayer).toBeChecked();
      await king.check();
      await slayer.uncheck();
      await expect(modes.getByRole('status')).toBeVisible();
      await modes.getByRole('button',{name:'Follow map mode'}).click();
      await expect(king).not.toBeChecked();
      await king.check();
      await main.keyboard.press('Control+z');
      await expect(king).not.toBeChecked();
      await main.keyboard.press('Control+y');
      await expect(king).toBeChecked();
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.quickForge.placements).toMatchObject([
        {tagClass:'weap',tagPath:'weapons/shotgun/shotgun',respawnSeconds:17,pickupModes:['slayer','king']}
      ]);
      step('Dropped editing kit shotgun and revised its respawn interval through Undo and Redo');
      if(!await shelf.isVisible())await openDrawer(main,'Asset Library');
      await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits');
      await shelf.getByLabel('Search loaded assets').fill('weapons/flamethrower/flamethrower.weapon');
      const second=shelf.getByRole('button',{name:/flamethrower.weapon.*Drag to place/}).first();
      await second.dragTo(main.locator('.forge-viewport canvas').first(),{timeout:15000});
      if(!await inspector.isVisible())await openDrawer(main,'Inspector');
      await inspector.getByRole('button',{name:'Properties',exact:true}).click();
      await expect(inspector.locator('.forge-tag-reference')).toContainText('weapons/flamethrower/flamethrower');
      const position=inspector.getByLabel('Position X',{exact:true}).first();
      await position.fill('3');
      await position.press('Tab');
      await king.check();
      await king.uncheck();
      await expect(slayer).toBeChecked();
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.quickForge.placements[1]?.pickupModes).toEqual(['slayer']);

    }
    if(process.env.SPARK_LIFECYCLE_CONQUEST==='1')await authorConquest(title);
    if(withPickup){
      const saved=(await invoke(main,'open_project',{id})).project.quickForge;
      expect(saved.placements).toMatchObject([{tagClass:'weap',tagPath:'weapons/shotgun/shotgun',respawnSeconds:17,pickupModes:['slayer','king']},
        {tagClass:'weap',tagPath:'weapons/flamethrower/flamethrower',pickupModes:['slayer']}]);
      console.log('Saved shotgun',saved.placements[0].position);
      // Standard Team King can choose either side. Leave exactly two eligible
      // starts, one inside hill 0 and one outside. Keep all four for Slayer.
      const mode=main.getByRole('group',{name:'Geometry authoring mode'});
      await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
      for(const start of saved.spawns.slice(2)){
        await openDrawer(main,'Build tools');
        const row=main.locator('.forge-tree-select').filter({hasText:start.name});
        await row.click({timeout:8000});
        await openDrawer(main,'Inspector');
        const props=main.locator('.forge-inspector');
        await props.getByRole('button',{name:'Properties',exact:true}).click();
        const modes=props.getByRole('group',{name:'Spawn game modes'});
        await modes.getByRole('checkbox',{name:'King of the Hill'}).uncheck();
        await expect(modes.getByRole('checkbox',{name:'Slayer / Team Slayer'})).toBeChecked();
      }
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.quickForge.spawns.map(s=>s.gameModes.includes('king'))).toEqual([true,true,false,false]);
      step('Two King starts and four Slayer starts retained in the same map');
      await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
      if(!await materials.evaluate(el=>el.parentElement.open))await materials.click();
      const lighting=main.locator('.gs-native-bsp-lighting');
      if(!await lighting.evaluate(el=>el.open))await lighting.locator(':scope > summary').click();
      await lighting.getByRole('button',{name:'Sunset',exact:true}).click();
      await expect(lighting.getByLabel('Sun brightness',{exact:true})).toHaveValue('1.8');
      await lighting.getByRole('button',{name:'Bake lighting & rebuild'}).click();
      await expect.poll(async()=>(await invoke(main,'open_project',{id})).project.quickForge.nativeLighting?.environment.sunIntensity?.toFixed(1),{timeout:15000}).toBe('1.8');
    }else{
      await chooseTool(main,'Build & playtest');
      if(connected&&process.env.SPARK_LIFECYCLE_WRL==='1')await checkToolOverlay(main,project.quickForge.workshop.brushes.find(b=>b.id==='room-b'));
      const build=main.getByRole('button',{name:'Build map',exact:true});
      await expect(build).toBeEnabled({timeout:10000});
      await build.click();
    }
    const read=()=>invoke(main,'quickforge_build_report',{projectId:id});
    await expect.poll(async()=>(await read())?.status??(await invoke(main,'bootstrap')).logs.find(e=>e.projectId===id&&e.phase==='failed')?.message,{timeout:200000,intervals:[1000,2000]}).toBeTruthy();
    const job=await read();
    if(!job)throw Error((await invoke(main,'bootstrap')).logs.find(e=>e.projectId===id&&e.phase==='failed')?.message);
    expect(job.status,job.blockers.join(' ').slice(0,750)).toBe('validated');
    expect(job.current).toBe(true);
    expect(job.sources.commands.find(command=>command.phase==='structure')?.args.slice(3)).toEqual(['true']);
    const digestFile=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    expect(job.projectId).toBe(id);
    expect(job.build.id).toBe(job.jobId);
    expect(job.projectFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(job.build.projectFingerprint).toBe(job.projectFingerprint);
    expect(await digestFile(path.join(process.env.SPARK_LOGIC_KIT,'tool.exe'))).toBe(job.toolIdentities.haloTool);
    expect(await digestFile(job.sources.jmsPath)).toBe(job.sources.jmsSha256);
    expect(await digestFile(job.build.output)).toBe(job.build.sha256);
    console.log('Workshop identity',JSON.stringify({source:job.sources.sourceSha256,jms:job.sources.jmsSha256,tool:job.toolIdentities.haloTool,cache:job.build.sha256}));
    step('New MCC room passed native compilation with phantom collision repair and source identity checks');
    let exportBuild=job.build,gpuPage;
    if(process.env.SPARK_LIFECYCLE_MCC_GPU==='1'){
      const mode=main.getByRole('group',{name:'Geometry authoring mode'});
      await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
      await main.getByRole('button',{name:'GPU lightmaps',exact:true}).click({timeout:12000});
      const gpu=main.getByRole('region',{name:'GPU lighting preview',exact:true});
      const map=await invoke(main,'workshop_lighting_source',{projectId:id,buildId:job.build.id});
      expect(map.sha256).toBe(job.build.sha256);
      const tagId=map.renderMesh.materialRanges.find(r=>r.bspIndex===0&&r.lightmapPage===0).lightmapBitmapTagId;
      const context=()=>invoke(main,'native_tag_context',{projectId:id,tagId});
      const hashes=async(map,buildId)=>{
        const requests=[...new Set(map.renderMesh.materialRanges.filter(r=>r.bspIndex===0&&r.lightmapPage>=0).map(r=>r.lightmapPage))]
          .sort((a,b)=>a-b).map(imageIndex=>({bitmapTagId:map.renderMesh.materialRanges.find(r=>r.bspIndex===0&&r.lightmapPage===imageIndex).lightmapBitmapTagId,imageIndex}));
        const batch=await invoke(main,'preview_owned_cache_bitmap_batch',{projectId:id,workshopBuildId:buildId,requests});
        expect(batch.sourceSha256).toBe(map.sha256);
        if(buildId!==job.build.id){
          const preview=batch.items[0].preview;
          expect(preview.format).toBe('R5G6B5');
          gpuPage={key:preview.bitmapTagId.toString(16).padStart(8,'0')+'-0',width:preview.width,height:preview.height,
            pixels:Buffer.from(preview.ddsBase64,'base64').subarray(128)};
          expect(gpuPage.pixels.length).toBe(gpuPage.width*gpuPage.height*2);
        }
        return batch.items.map(item=>crypto.createHash('sha256').update(Buffer.from(item.preview.ddsBase64,'base64')).digest('hex'));
      };
      const before=await context();
      console.log('MCC page source',tagId,before.tag,before.lightmapPages,before.bitmapArtworkDimensions);
      expect(before.buildId).toBe(job.build.id);
      const prior=await hashes(map,job.build.id);
      await gpu.getByLabel('GPU draft native lightmap page').selectOption('bsp0:page0');
      await expect(gpu.getByLabel('Keep original lighting')).toHaveValue('80',{timeout:15000});
      await gpu.getByRole('button',{name:'Preview lightmap',exact:true}).click({timeout:10000});
      await expect(gpu).toContainText('Lighting preview ready.',{timeout:20000});
      console.log('MCC GPU preview',await gpu.locator('figcaption').innerText());
      await gpu.getByRole('button',{name:'Review GPU lightmap in working tags'}).click({timeout:15000});
      await gpu.getByRole('button',{name:'Accept as new source revision',exact:true}).click({timeout:15000});
      await expect(main.locator('.forge-build-content')).toContainText('Page 0 accepted.',{timeout:90000});
      const changed=(await context()).tagSha256;
      expect(changed).not.toBe(before.tagSha256);
      await main.keyboard.press('Control+s');
      await main.reload();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(main,'Level editor');
      expect((await context()).tagSha256).toBe(changed);
      await main.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
      await main.getByRole('button',{name:'Build working tag edits',exact:true}).click({timeout:15000});
      await expect.poll(async()=>{
        const last=(await invoke(main,'open_project',{id})).project.builds.at(-1);
        if(last&&last.id!==job.build.id)exportBuild=last;
        return exportBuild.id===job.build.id?'waiting':exportBuild.status;
      },{timeout:180000,intervals:[1500]}).toBe('validated');
      expect(exportBuild.sha256).not.toBe(job.build.sha256);
      expect(await digestFile(job.build.output)).toBe(job.build.sha256);
      const updated=await invoke(main,'workshop_lighting_source',{projectId:id,buildId:exportBuild.id});
      expect(updated.sha256).toBe(exportBuild.sha256);
      const revised=await hashes(updated,exportBuild.id);
      console.log('MCC GPU rebuild',exportBuild.sha256,revised,(await read())?.retainedBuildId);
      expect((await read()).retainedBuildId).toBe(exportBuild.id);
      expect(revised[0]).not.toBe(prior[0]);
      expect(revised.slice(1)).toEqual(prior.slice(1));
      step('Workshop MCC GPU lighting accepted, reopened and compiled',{pages:revised.length,untouched:revised.length-1});
    }
    if(withPickup)await chooseTool(main,'Build & playtest');
    if(process.env.SPARK_LIFECYCLE_WORKSHOP_RESTART==='1'){
      await main.getByRole('button',{name:'Export JMS sources',exact:true}).click({timeout:6000});
      await expect.poll(async()=>(await read())?.status,{timeout:20000}).toBe('exported');
      const before=child.pid;
      await close(main,'clean');await waitForQaExit(child);await browser.close();await launchNative();
      expect(child.pid).not.toBe(before);
      await chooseTool(main,'Map library');
      await main.locator('.map-card').filter({has:main.getByRole('heading',{name:title,exact:true})}).click({timeout:10000});
      await chooseTool(main,'Build & playtest');
      const reopened=await read();
      const history=await invoke(main,'project_build_history',{id});
      console.log('Workshop reopened',JSON.stringify({latest:reopened?.status,builds:history.builds.length,retained:reopened?.retainedBuildId}));
      expect(history.builds.some(b=>b.id===job.jobId&&b.sha256===job.build.sha256)).toBe(true);
      expect(reopened.status).toBe('exported');
      expect(reopened.retainedBuildId).toBe(job.jobId);
      await expect(main.getByRole('button',{name:'Connect this build',exact:true})).toBeVisible();
      step('JMS export and a clean desktop restart preserved the verified playable build');
      if(process.env.SPARK_LIFECYCLE_RETRY==='1'){
        // Temporarily withhold one freshly extracted QA input. Never touch the kit.
        if(path.relative(path.dirname(root),hekTagsDirectory).replaceAll('\\','/')!=='standalone-baseline/tags'||process.env.SPARK_BASELINE_PREPARED_TAGS)
          throw Error('Retry requires the freshly extracted tags in this isolated run');
        const skyFile=await assertQaOutputPath(path.join(hekTagsDirectory,value+'.sky'),{reservationBytes:0});
        const backup=path.join(root,'held-sky.sky');
        const digest=await digestFile(skyFile);
        const known=new Set((await invoke(main,'bootstrap')).logs.map(row=>row.jobId));
        if(!(await fs.lstat(skyFile)).isFile()||await fs.lstat(backup).catch(error=>{if(error.code!=='ENOENT')throw error;}))throw Error('Expected a disposable regular sky tag and unused QA backup');
        await fs.rename(skyFile,backup);
        try{
          await main.getByRole('button',{name:'Build map',exact:true}).click({timeout:8000});
          const failure=async()=>(await invoke(main,'bootstrap')).logs.findLast(e=>e.projectId===id&&!known.has(e.jobId)&&e.phase==='failed');
          await expect.poll(failure,{timeout:60000}).toBeTruthy();
          const failed=await failure();
          const retry=await read();
          console.log('Missing sky retry',JSON.stringify({message:failed.message.slice(0,300),latest:retry?.status,reported:retry?.jobId===failed.jobId,retained:retry?.retainedBuildId}));
          expect(failed.message).toMatch(/bloodgulch/i);
          expect(retry.jobId).toBe(failed.jobId);
          expect(retry.status).toBe('failed');
          expect(retry.retainedBuildId).toBe(job.jobId);
          const problem=()=>main.locator('.forge-attempt-problem');
          await expect(problem()).toContainText('bloodgulch.sky',{timeout:10000});
          await expect(problem()).toContainText('Engine build targets');
          await close(main,'clean');await waitForQaExit(child);await browser.close();await launchNative();
          await chooseTool(main,'Map library');
          await main.locator('.map-card').filter({has:main.getByRole('heading',{name:title,exact:true})}).click({timeout:10000});
          await chooseTool(main,'Build & playtest');
          await expect(problem()).toContainText('bloodgulch.sky',{timeout:10000});
          await expect(problem()).toContainText('previous verified map');
          expect((await read()).retainedBuildId).toBe(job.jobId);
          await expect(main.getByRole('button',{name:'Connect this build',exact:true})).toBeVisible();
          expect(await digestFile(job.build.output)).toBe(job.build.sha256);
          step('Missing sky rejected on retry without losing the matching compiled cache');
        }finally{
          await fs.rename(backup,skyFile);
          expect(await digestFile(skyFile)).toBe(digest);
        }
      }
    }
    if(process.env.SPARK_LIFECYCLE_FORERUNNER){
      const engine=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER);
      const registration={id:'creator-export-check',runtimeId:'openCe',root:engine,executable:await companionExecutable(engine),dataRoot:engine,version:null,networkVersion:null};
      const expectedExecutableSha256=crypto.createHash('sha256').update(await fs.readFile(registration.executable)).digest('hex');
      if(process.env.SPARK_LIFECYCLE_DISCOVERY==='1'){
        const detected=(await invoke(main,'discover_halo_connections')).find(item=>item.executableSha256===expectedExecutableSha256);
        expect(detected).toMatchObject({runtimeId:'openCe',version:'Forerunner',contentReady:true});
        expect(path.basename(detected.executable).toLowerCase()).toBe('forerunner.exe');
        await invoke(main,'connect_detected_halo',{runtimeId:detected.runtimeId,executableSha256:expectedExecutableSha256});
        const connectedProfile=(await invoke(main,'list_runtime_registrations')).find(item=>item.executable===detected.executable);
        expect(connectedProfile).toBeTruthy();
        Object.assign(registration,connectedProfile);
        step('Discovered and connected the named Forerunner release by exact executable identity');
      }else await invoke(main,'register_runtime',{registration});
      const discovery=await invoke(main,'inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256});
      await invoke(main,'register_runtime',{registration:{...registration,reviewedCompanion:{
        executableSha256:discovery.executableSha256,dependencySha256:discovery.dependencySha256,capabilities:discovery.capabilities,
      }}});
      const panel=main.locator('.map-export').filter({hasText:'Export map or share'}).first();
      await panel.locator('summary').click({timeout:10000});
      await expect(panel.getByLabel('Map export runtime')).toHaveValue('mccSteam');
      await panel.getByLabel(/Check with Forerunner on export/).check({timeout:12000});
      await panel.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
      const files=panel.getByRole('status').locator('code');
      await expect(files).toHaveCount(4,{timeout:25000});
      const [shareZip,output,modeMetadata,credits]=await files.allTextContents();
      expect((await fs.stat(credits)).size).toBeGreaterThan(0);
      await expect(panel.getByText(/Forerunner accepted the exported map and mode/)).toBeVisible();
      step('Packaged export checked the pair with the reviewed Forerunner executable');
      if(connected){
        const [received]=await invoke(main,'import_paths',{paths:[shareZip]});
        expect(received.inspection.sha256).toBe(exportBuild.sha256);
        step('ZIP readback recovered the same compiled multiplayer cache');
      }
      const match=await verifyCreatorMatch(exportBuild,{shareZip,output,modeMetadata,gpuPage});
      console.log('First room match',JSON.stringify(match));
      if(process.env.SPARK_LIFECYCLE_WORKSHOP_RESTART==='1'){
        await chooseTool(main,'Level editor');
        await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true}).click();
        const section=main.locator('summary').filter({hasText:'Halo material paths & player starts'});
        if(!await section.evaluate(el=>el.parentElement.open))await section.click();
        const currentSky=main.getByLabel('Halo sky tag',{exact:true});
        await expect(currentSky).toHaveValue(value);
        await currentSky.fill('levels/test/tutorial/tutorial');await currentSky.press('Tab');
        await expect(main.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
        await main.keyboard.press('Control+s');
        await expect.poll(async()=>(await read()).retainedBuildId).toBeFalsy();
        await main.keyboard.press('Control+z');
        await expect(currentSky).toHaveValue(value);
        await main.keyboard.press('Control+s');
        await expect.poll(async()=>(await read()).retainedBuildId,{timeout:10000}).toBe(job.jobId);
        expect(await digestFile(job.build.output)).toBe(job.build.sha256);
        step('A saved change excluded the older cache and Undo and Save restored its exact identity');
      }
    }
  }
  if(process.env.SPARK_LIFECYCLE_TARGET_SWITCH==='1'){
    if(!launchOnly)throw Error('Target switching requires an isolated profile');
    await createMultiplayerMap(main,'Build target review','haloCustomEdition');
    await chooseTool(main,'Build & playtest');
    const targets=main.locator('.forge-build-toolbar .gs-build-targets');
    const summary=targets.locator(':scope > summary');
    const runtime=main.getByLabel('Build runtime target',{exact:true});
    await expect(runtime).toHaveValue('haloCustomEdition',{timeout:8000});
    const checks=main.locator('.forge-build-diagnostics');
    await expect(checks).toContainText('Start with one room',{timeout:8000});
    await expect(checks).not.toContainText('malformed or oversized');
    if(!await targets.evaluate(el=>el.open))await summary.click();
    await targets.getByLabel('New engine target runtime',{exact:true}).selectOption('mccSteam');
    await targets.getByRole('button',{name:'Add runtime target',exact:true}).click();
    await expect(targets.getByRole('button',{name:'Use this target',exact:true})).toBeVisible({timeout:5000});
    await expect(runtime).toHaveValue('mccSteam',{timeout:3000});
    await main.keyboard.press('Control+s');
    const saved=main.getByRole('button',{name:'Saved',exact:true}).first();
    await expect(saved).toBeVisible({timeout:5000}).catch(async error=>{
      console.log('Save feedback',(await main.locator('.toast,[role=alert],.notice').allTextContents()).join(' ').slice(-750));
      throw error;
    });
    await main.keyboard.press('Control+z');
    await expect(runtime).toHaveValue('haloCustomEdition',{timeout:4000});
    await main.keyboard.press('Control+y');
    await expect(runtime).toHaveValue('mccSteam',{timeout:4000});
    if(await targets.evaluate(el=>el.open))await summary.click();
    await main.getByRole('button',{name:'Configure build tools',exact:true}).click({timeout:5000});
    await expect(targets.getByLabel('Editable Halo Tags folder',{exact:true})).toBeVisible({timeout:4000});
    await targets.getByLabel('New engine target runtime',{exact:true}).selectOption('haloCustomEdition');
    await targets.getByRole('button',{name:'Add runtime target',exact:true}).click();
    await expect(runtime).toHaveValue('mccSteam');
    await main.keyboard.press('Control+s');
    await expect(saved).toBeVisible({timeout:5000});
    const id=(await invoke(main,'bootstrap')).entries.find(e=>e.title==='Build target review').id;
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    const {project}=await invoke(main,'open_project',{id});
    expect(project.buildTargets).toHaveLength(2);
    expect(project.quickForge.runtimeId).toBe('mccSteam');
    expect(project.buildTargets.find(t=>t.id===project.activeBuildTarget).runtimeId).toBe(project.quickForge.runtimeId);
    step('Blank geometry guidance, target selection, Save, Undo/Redo and two profiles after restart');
  }
  if(process.env.SPARK_LIFECYCLE_BUILD_SETUP==='1'){
    if(!launchOnly||!invaderDirectory)throw Error('Build setup needs the isolated profile and installed Invader path');
    await createMultiplayerMap(main,'Build setup review','haloCustomEdition');
    await chooseTool(main,'Build & playtest');
    await main.getByRole('button',{name:'Configure build tools',exact:true}).click({timeout:8000});
    const tags=main.getByLabel('Editable Halo Tags',{exact:true});
    await expect(tags).toBeVisible({timeout:8000});
    const before=(await invoke(main,'bootstrap')).settings.hekTagsDirectory;
    await tags.fill(invaderDirectory);
    const row=tags.locator('xpath=ancestor::div[contains(@class,"setting-row")]');
    await row.getByRole('button',{name:'Check folder',exact:true}).click();
    await expect(row.getByRole('status')).toContainText('Editable Halo Tags missing',{timeout:8000});
    const apply=main.getByRole('button',{name:'Apply preferences',exact:true});
    const partial=row.getByRole('button',{name:'Apply preferences with partial tags',exact:true});
    await apply.click();
    await expect(main.getByText('Preferences not applied. Review Editable Halo Tags.',{exact:true})).toBeVisible({timeout:4000});
    expect((await invoke(main,'bootstrap')).settings.hekTagsDirectory).toBe(before);
    await expect(partial).toBeVisible();
    await tags.fill(path.join(root,'missing-tags'));
    await expect(partial).toHaveCount(0);
    await apply.click();
    await expect(row.getByRole('status')).toContainText('Choose an existing absolute folder path',{timeout:4000});
    await expect(partial).toHaveCount(0);
    expect((await invoke(main,'bootstrap')).settings.hekTagsDirectory).toBe(before);
    step('Build tools retained saved settings after wrong and unavailable tag folders');
    if(process.env.SPARK_LOGIC_TAGS){
      const folder=await assertQaOutputPath(path.resolve(process.env.SPARK_LOGIC_TAGS),{reservationBytes:0});
      const readTags=async()=>(await invoke(main,'bootstrap')).settings.hekTagsDirectory;
      await tags.fill(folder);
      await apply.click();
      await expect.poll(readTags,{timeout:8000}).toBe(folder);
      await expect(row.getByRole('status')).toContainText('Editable globals tag header checked');
      await expect(partial).toHaveCount(0);
      await tags.fill(path.join(folder,'globals'));
      await apply.click();
      await expect(partial).toBeVisible({timeout:4000});
      expect(await readTags()).toBe(folder);
      await partial.click();
      await expect.poll(readTags,{timeout:8000}).toBe(path.join(folder,'globals'));
      await tags.fill(folder);
      await apply.click();
      await expect.poll(readTags,{timeout:8000}).toBe(folder);
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      expect(await readTags()).toBe(folder);
      step('Editable tag header, explicit partial folder override and restored path after restart');
    }
  }
  if(process.env.SPARK_LIFECYCLE_FIREFIGHT_SOURCE==='1'){
    if(!launchOnly||!nativeMap)throw Error('Use a private Firefight source review and an owned actor catalog');
    const survivalMode=process.env.SPARK_LIFECYCLE_ZOMBIE_SOURCE==='1'?'zombie':'firefight';
    const title=survivalMode+' solo source review';
    await chooseTool(main,'Map library');
    if(process.env.SPARK_LIFECYCLE_FIREFIGHT_IMPORTS==='1'){
      const {settings}=await invoke(main,'bootstrap');
      const mccDirectory=path.resolve(path.dirname(nativeMap),'../..');
      await invoke(main,'save_settings',{settings:{...settings,invaderDirectory,mccDirectory}});
    }
    const donor=await main.evaluate(async file=>{
      const [opened]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
      return {project:{id:opened.project.id},inspection:{tags:opened.inspection.tags.filter(tag=>tag.class==='actv')}};
    },path.resolve(nativeMap));
    await main.reload();
    await createMultiplayerMap(main,title,'haloCustomEdition');
    const button=name=>main.getByRole('button',{name,exact:true,includeHidden:true});
    const click=async name=>{const item=button(name);await revealPagedControl(item);await item.click({timeout:8000});};
    await chooseTool(main,'Level editor');
    await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true}).click();
    await click('Start with one room');
    const materials=main.locator('summary').filter({hasText:'Halo material paths & player starts'});
    if(!await materials.evaluate(el=>el.parentElement.open))await materials.click();
    const sky=main.getByLabel('Halo sky tag',{exact:true});
    await sky.fill('levels/test/bloodgulch/bloodgulch');await sky.press('Tab');
    await chooseTool(main,'Creator Studio');
    await main.getByRole('tab',{name:'Game modes',exact:true}).click();
    await main.getByLabel('Map mode',{exact:true}).selectOption(survivalMode);
    await chooseTool(main,'Firefight rules');
    await main.getByLabel('Firefight actor source',{exact:true}).selectOption(donor.project.id);
    await click('Create custom waves');
    if(process.env.SPARK_LIFECYCLE_FIREFIGHT_IMPORTS==='1'){
      const actors=donor.inspection.tags.filter(t=>t.class==='actv');
      const actor=actors.find(t=>t.references.some(r=>r.class==='bipd')&&t.references.some(r=>r.class==='actr'));
      const enemy=main.getByLabel('Wave 1 enemy 1',{exact:true});
      expect(actor).toBeTruthy();
      await expect(enemy.locator('option:checked')).toHaveText(actor.path.split(/[\\/]/).at(-1));
      await expect(enemy).not.toContainText('warthog gunner');
    }
    const timing=async(edit)=>{
      const first=main.locator('.forge-wave').first();
      const summary=first.locator('summary').filter({hasText:'Wave timing'});
      if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
      for(const [label,value] of [['time limit','21'],['break after wave','4.5']]){
        const field=first.getByLabel('Wave 1 '+label+' (seconds)',{exact:true});
        if(edit){await field.fill(value);await field.press('Tab');}
        await expect(field).toHaveValue(value);
      }
    };
    await click('Duplicate wave 1');
    await timing(true);
    await click('Use solo native rules');
    const hud=async edit=>{
      const summary=main.locator('summary').filter({hasText:'Edit in-game messages'});
      await revealPagedControl(summary);
      if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
      for(const [label,text] of [['Opening','Get ready'],['Wave 1','Hold the entrance'],['Victory','Area secure']]){
        const field=main.getByLabel(label+' HUD message',{exact:true});
        if(edit)await field.fill(text);
        await expect(field).toHaveValue(text);
      }
    };
    const toggle=main.getByLabel('Native Firefight HUD messages',{exact:true});
    await revealPagedControl(toggle);await toggle.check();
    await hud(true);
    const zone=main.getByRole('spinbutton',{name:'AI zone 1 X',exact:true});
    await zone.fill('3');await zone.press('Tab');
    await click('Prepare native solo round');
    const exportButton=button('Export native round sources');
    await click('Export native round sources');
    await expect(main.getByText(/A native solo scenario needs at least one player start/).first()).toBeVisible({timeout:20000});
    await chooseTool(main,'Level editor');
    await main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:/^(QuickForge|Objects & gameplay)$/}).click();
    await openDrawer(main,'Inspector');
    await click('Palette');
    const start=main.getByTitle(/^Add a player starting marker to the scenario source/);
    await revealPagedControl(start);await start.click();
    await chooseTool(main,'Firefight rules');
    await expect(exportButton).toBeEnabled({timeout:5000});
    await click('Export native round sources');
    await expect(exportButton).toBeEnabled({timeout:20000});
    const id=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title).id;
    const receipt=await invoke(main,'quickforge_build_report',{projectId:id});
    if(invaderDirectory)await finishStorage.createScratch('survival-hud');
    const verifyExport=async(report,expected)=>{
      expect(report.status).toBe('exported');
      expect(report.blockers).toEqual([]);
      const {directory,jmsPath,jmsSha256,scenarioPlanPath}=report.sources;
      expect(crypto.createHash('sha256').update(await fs.readFile(jmsPath)).digest('hex')).toBe(jmsSha256);
      expect(JSON.parse(await fs.readFile(scenarioPlanPath,'utf8')).length).toBeGreaterThan(0);
      const script=(await fs.readdir(directory,{recursive:true})).find(name=>path.basename(name)==='gs_firefight.hsc');
      const content=await fs.readFile(path.join(directory,script),'utf8');
      const prefix='; Spark native Firefight configuration: ';
      const header=content.split(/\r?\n/).find(line=>line.startsWith(prefix));
      const boundRules=JSON.parse(header.slice(prefix.length));
      expect(boundRules.waves[0].groups[0].count).toBe(expected);
      const exportedRules=JSON.parse(await fs.readFile(path.join(directory,'firefight-authoring.json'),'utf8'));
      expect(exportedRules.waves[0].groups[0].count).toBe(expected);
      expect(exportedRules.spawnZones[0].position).toEqual(boundRules.spawnZones[0].position);
      expect(exportedRules.spawnZones[0].position[0]).toBe(3);
      expect(content).toContain('gs_ff_bootstrap');
      expect(JSON.parse(header.slice(prefix.length)).waves[0]).toMatchObject({timeLimitMs:21000,breakAfterMs:4500});
      expect(content).toContain(' 1 630)');
      expect(content).toContain('(sleep 135)');
      const hmt=(await fs.readdir(directory,{recursive:true})).find(file=>file.endsWith('.hmt'));
      const messages=await fs.readFile(path.join(directory,hmt),'utf16le');
      for(const line of ['gs_ff_ready=Get ready','gs_ff_wave_1=Hold the entrance','gs_ff_wave_2=Wave 2 of ','gs_ff_victory=Area secure','gs_ff_score_0=Team wave-clear score: 0'])
        expect(messages).toContain(line);
      if(invaderDirectory){
        const data=path.join(directory,'data'),tags=path.join(root,'survival-hud',String(expected));
        const relative=path.relative(data,path.join(directory,hmt)).replace(/\.hmt$/i,'');
        if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('Expected exported HUD under data');
        await fs.mkdir(tags);
        await runOwned(path.resolve(invaderDirectory,'invader-string.exe'),
          ['-t',tags,'-d',data,'-T','hud_message_text',relative],{windowsHide:true,timeout:15000});
        const tag=await fs.readFile(path.join(tags,relative+'.hud_message_text'));
        expect(tag.toString('ascii',36,40)).toBe('hmt ');
        const text=tag.toString('utf16le',192,192+tag.readUInt32BE(64)).split('\0');
        for(const phrase of ['Get ready','Hold the entrance','Area secure','Team wave-clear score: 0'])
          expect(text).toContain(phrase);
        step('Compiled and checked native HUD text for enemy count '+expected);
      }
    };
    await verifyExport(receipt,6);
    const count=main.getByRole('spinbutton',{name:'Wave 1 enemy 1 count',exact:true});
    const previewRules=main.locator('summary').filter({hasText:'Preview rules & supplies'});
    await revealPagedControl(previewRules);
    if(!await previewRules.evaluate(el=>el.parentElement.open))await previewRules.click();
    const attempts=main.getByRole('spinbutton',{name:'Spawn attempts',exact:true,includeHidden:true});
    await revealPagedControl(attempts);
    await attempts.fill('2');await attempts.press('Tab');
    await expect(exportButton).toBeDisabled({timeout:2000});
    await expect(main.getByText(/one spawn attempt/).first()).toBeAttached();
    await attempts.fill('1');await attempts.press('Tab');
    await expect(exportButton).toBeEnabled();
    await revealPagedControl(count);
    await count.fill('8');await count.press('Tab');
    await expect(exportButton).toBeEnabled();
    await click('Export native round sources');
    await expect(main.getByText('Source export · not compiled',{exact:true})).toBeVisible({timeout:20000});
    const updated=await invoke(main,'quickforge_build_report',{projectId:id});
    expect(updated.jobId).not.toBe(receipt.jobId);
    await verifyExport(updated,8);
    const rulesFile={name:'firefight-authoring.json',mimeType:'application/json',
      buffer:await fs.readFile(path.join(updated.sources.directory,'firefight-authoring.json'))};
    step('Native Firefight export blocks unsupported retries and refreshes the controller after correction');
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    await chooseTool(main,'Firefight rules');
    const restoredCount=main.getByRole('spinbutton',{name:'Wave 1 enemy 1 count',exact:true});
    await expect(restoredCount).toHaveValue('8');
    await timing(false);
    await hud(false);
    const restoredExport=button('Export native round sources');
    await expect(restoredExport).toBeEnabled();
    await restoredCount.fill('7');await restoredCount.press('Tab');
    await expect(restoredExport).toBeEnabled();
    const reviewFile=async()=>{
      const [chooser]=await Promise.all([main.waitForEvent('filechooser',{timeout:8000}),click('Import rules…')]);
      await chooser.setFiles(rulesFile);
      await expect(button('Replace rules')).toBeEnabled();
      await expect(main.getByLabel('Enemy positions',{exact:true})).toHaveValue('map');
    };
    await reviewFile();
    await main.locator('.firefight-setup').getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(button('Replace rules')).toHaveCount(0);
    await expect(restoredCount).toHaveValue('7');
    await reviewFile();
    await click('Replace rules');
    await expect(restoredCount).toHaveValue('8');
    await expect(restoredExport).toBeEnabled();
    await main.keyboard.press('Control+z');
    await expect(restoredCount).toHaveValue('7');
    await expect(restoredExport).toBeEnabled();
    await main.keyboard.press('Control+y');
    await expect(restoredCount).toHaveValue('8');
    await expect(restoredExport).toBeEnabled();
    await main.keyboard.press('Control+s');
    await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
    const importedRound=(await invoke(main,'open_project',{id})).project;
    expect(importedRound.firefight.waves[0].groups[0].count).toBe(8);
    const module=importedRound.quickForge.logic.handwrittenSources.find(row=>row.filename==='gs_firefight.hsc');
    const binding=JSON.parse(module.content.split(/\r?\n/,1)[0].replace(/^; Spark native Firefight configuration: /,''));
    expect(binding.waves[0].groups[0].count).toBe(8);
    expect(binding.spawnZones[0].position).toEqual(importedRound.firefight.spawnZones[0].position);
    step('Native Firefight rules import, Cancel, replace, Undo/Redo and saved controller readback');
    if(process.env.SPARK_LIFECYCLE_FIREFIGHT_IMPORTS==='1'){
      const selector=main.getByLabel('Firefight actor source',{exact:true});
      await expect(main.getByText(/Add the original map here to reconnect/)).toBeVisible({timeout:5000});
      const drop=main.locator('.map-source-drop').filter({hasText:'Browse for actor map'}).first();
      await revealPagedControl(drop);
      await drop.scrollIntoViewIfNeeded();
      const box=await drop.boundingBox();
      expect(await main.evaluate(detail=>!window.dispatchEvent(new CustomEvent('guilty-spark-map-source-drop',{
        cancelable:true,detail,
      })),{paths:[path.resolve(nativeMap)],x:box.x+box.width/2,y:box.y+box.height/2})).toBe(true);
      await expect(selector).not.toHaveValue('',{timeout:15000});
      await expect(button('Import enemies')).toBeEnabled({timeout:12000});
      await expect(restoredCount).toHaveValue('8');
      await expect(restoredExport).toBeEnabled();
      step('Reconnected missing actor map without changing saved rules');
      const sourceId=await selector.inputValue();
      const before=(await invoke(main,'open_project',{id})).project.nativeAssetImports??[];
      let imported=0;
      for(const action of ['Import enemies','Import starting weapons']){
        const item=button(action);
        await expect(item).toBeEnabled({timeout:5000});
        await click(action);
        await expect(item).toBeEnabled({timeout:90000});
        const region=main.getByRole('region',{name:'Source enemies and weapons'});
        await expect(region, (await main.locator('.notice,[role=alert]').allTextContents()).join(' ').slice(0,650)).toContainText(++imported+' imported',{timeout:3000});
      }
      await main.keyboard.press('Control+s');
      await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(main,'Firefight rules');
      await expect(main.getByLabel('Firefight actor source',{exact:true})).toHaveValue(sourceId,{timeout:8000});
      await expect(main.getByRole('region',{name:'Source enemies and weapons'})).toContainText('2 imported');
      const saved=await invoke(main,'open_project',{id});
      const imports=saved.project.nativeAssetImports;
      for(const row of before)expect(imports).toContainEqual(row);
      const added=imports.filter(row=>!before.some(original=>original.id===row.id));
      console.log('Imported roots',added.map(row=>[row.tagPath,row.fileCount]));
      expect(added.map(row=>row.tagClass).sort()).toEqual(['actv','weap']);
      for(const row of added){
        expect(row.sourceProjectId).toBe(sourceId);
        expect(row.sourceSha256).toBe(saved.project.firefight.sourceSha256);
        expect(row.fileCount).toBeGreaterThan(0);
        expect(row.receiptSha256).toMatch(/^[0-9a-f]{64}$/i);
      }
      step('Imported and saved the wave actor and starting weapon from the reconnected map');
      await click('Export native round sources');
      await expect(button('Export native round sources')).toBeEnabled({timeout:25000});
      const finalReport=await invoke(main,'quickforge_build_report',{projectId:id});
      expect(finalReport.jobId).not.toBe(updated.jobId);
      await verifyExport(finalReport,8);
      await chooseTool(main,'Build & playtest');
      await expect(main.getByLabel('Build runtime target',{exact:true})).toHaveValue('haloCustomEdition',{timeout:8000});
      const build=button('Build map');
      await expect(build).toBeEnabled({timeout:15000});
      await click('Build map');
      await expect.poll(async()=>(await invoke(main,'quickforge_build_report',{projectId:id}))?.jobId,{timeout:30000}).not.toBe(finalReport.jobId);
      const job=await invoke(main,'quickforge_build_report',{projectId:id});
      expect(job.status).toBe('blocked');
      expect(job.blockers.some(message=>message.includes('Editable Custom Edition tags are missing'))).toBe(true);
      await expect(main.locator('.forge-build-diagnostics')).toContainText('Open Build tools',{timeout:10000});
      await expect(button('Configure build tools')).toBeEnabled();
      step('Missing Custom Edition tags produced a build receipt with setup guidance');
      expect(added.find(row=>row.tagClass==='actv').fileCount).toBeGreaterThan(1);
    }
  }
  if(process.env.SPARK_LIFECYCLE_RUNTIME_CATALOG==='1'){
    if(!launchOnly||!process.env.SPARK_LIFECYCLE_FORERUNNER)throw Error('Use the isolated desktop library with the reviewed installation');
    const engine=path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER);
    const registration={id:'creator-runtime-check',runtimeId:'openCe',root:engine,executable:await companionExecutable(engine),dataRoot:engine,version:null,networkVersion:null};
    const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
    const request={registrationId:registration.id,expectedExecutableSha256:await hash(registration.executable)};
    expect(request.expectedExecutableSha256).toBe(process.env.SPARK_QA_EXPECTED_RUNTIME);
    await invoke(main,'register_runtime',{registration});
    await expect(invoke(main,'inspect_companion_runtime',{...request,requireReviewed:true})).rejects.toBeTruthy();
    const initial=await invoke(main,'inspect_companion_runtime',request);
    const {executableSha256,dependencySha256,capabilities}=initial;
    await invoke(main,'register_runtime',{registration:{...registration,reviewedCompanion:{executableSha256,dependencySha256,capabilities}}});
    const {authoring,authoringIssue}=await invoke(main,'inspect_companion_runtime',{...request,requireReviewed:true});
    expect(authoring,authoringIssue??'Expected the advertised authoring catalog').toBeTruthy();
    expect(authoring.commit).toBe(capabilities.build.commit);
    for(const [section,name] of [['map_functions','ai_allegiance'],['runtime_settings','display.mode'],['map_requirements','mode.identity.v1']])
      expect(authoring[section].some(row=>row.name===name)).toBe(true);
    step('Reviewed '+authoring.commit+' catalog · '+authoring.map_functions.length+' functions, '+authoring.runtime_settings.length+' settings, '+authoring.map_requirements.length+' requirements');
    if(process.env.SPARK_CHECK_DIRECT_PLAY==='1'){
      if(process.env.SPARK_QA_PLAY_PLAYER==='1')await seedQaPlayer(root,engine,registration.id);
      if(process.env.SPARK_DIRECT_PLAY_TAGS){
        const ce=path.dirname(path.dirname(path.resolve(nativeMap)));
        await invoke(main,'register_runtime',{registration:{id:'qa-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
        await main.reload();
      }
      await chooseTool(main,'Map library');
      await main.getByRole('button',{name:'Create a map',exact:true}).click();
      const dialog=main.getByRole('dialog').filter({has:main.getByLabel('New map template',{exact:true})});
      await dialog.getByLabel('New map name',{exact:true}).fill('Direct Play check');
      await dialog.getByLabel('New map template',{exact:true}).selectOption('vrCampaign');
      await expect(dialog.getByLabel('New map runtime',{exact:true})).toHaveValue('haloCustomEdition');
      await dialog.getByRole('button',{name:'Create editable map',exact:true}).click();
      await dialog.waitFor({state:'hidden',timeout:60000});
      await chooseTool(main,'Level editor');
      if(process.env.SPARK_DIRECT_PLAY_TAGS){
        const panel=main.getByRole('region',{name:'QuickForge build & playtest'});
        await panel.getByRole('button',{name:'Set up campaign build'}).click();
        const engine=panel.locator('.gs-build-targets');
        if(await engine.getAttribute('open')===null)await engine.locator(':scope > summary').click();
        await engine.getByLabel('New engine target runtime').selectOption('haloCustomEdition');
        await engine.getByRole('button',{name:'Add runtime target'}).click();
        const target=engine.locator('.build-target-profile').last();
        await target.locator('select').first().selectOption('h1aEk');
        for(const [label,dir] of [['Map Builder folder',process.env.SPARK_DIRECT_PLAY_HEK],['Editable Halo Tags folder',process.env.SPARK_DIRECT_PLAY_TAGS],['Invader folder',invaderDirectory]]){
          const input=target.getByLabel(label,{exact:true});
          await input.fill(path.resolve(dir));
          await input.press('Tab');
        }
        await target.getByRole('button',{name:'Use this target'}).click();
        await main.keyboard.press('Control+s');
        // The reviewed authored campaign already passed Invader. Stock CE repairs only apply to stock sources.
        const authored=worldTracing&&process.env.SPARK_AUTHORED_CE_DONOR==='bce7a0a352338c9e34b94cfae0cf84bcd950b4d5052dff33887369f8a41f4d90';
        if(!authored){
          const recovery=target.getByLabel('Stock CE source recovery',{exact:true});
          if(await recovery.getAttribute('open')===null)await recovery.locator(':scope > summary').click();
          await recovery.getByRole('button',{name:'Review known CE corrections'}).click();
          try{
            await recovery.getByRole('button',{name:'Create separate corrected CE tagset'}).click({timeout:20000});
            await recovery.getByRole('button',{name:'Use corrected source for this CE target'}).click({timeout:120000});
          }catch(error){throw Error(await recovery.innerText()+' '+error)}
          await expect(target.getByLabel('Editable Halo Tags folder',{exact:true})).toHaveValue(/ce-source-recoveries/);
        }
        await target.getByRole('checkbox',{name:/I selected a CE base tagset/}).check();
        await panel.locator('.forge-build-summary').click();
        step(authored?'Configured the authored CE campaign tags':'Configured the CE kit and separate recovered tags through the build panel');
      }
      const bar=main.locator('.forge-build-actions:visible');
      const play=bar.getByRole('button',{name:'Play',exact:true});
      async function verifyPlay(previous){
        let accepted;
        await expect(play).toBeEnabled({timeout:20000});
        const trace={mode:worldTracing};
        function checkTrace(session){
          const log=session.consoleTail??'';
          const fallback=log.split(/\r?\n/).find(line=>/OpenRemix preview: .*?(continuing with the native raster view|keeping native rendering|keeping native baked lighting|provider or shared-frame import unavailable|provider library could not load)/.test(line));
          if(fallback||/^(Using standard lighting|Tracing unconfirmed)/.test(session.tracingStatus??''))
            throw Error('Tracing failed: '+(fallback??session.tracingStatus));
          if(!session.stagedMap)return false;
          trace.sessionId??=session.id;
          expect(session.id).toBe(trace.sessionId);
          // Collect across bounded diagnostic tails. The renderer reports the CE family suffix.
          for(const line of log.split(/\r?\n/)){
            const scene=line.match(/OpenRemix preview: (.+?) BSP (\d+) uses (\d+) indirect bounces at \S+ samples per pixel/);
            if(scene){
              expect(scene[1].toLowerCase()).toBe(session.stagedMap.toLowerCase()+'@ce');
              expect(worldTracing==='ray'?[0]:[1,2]).toContain(Number(scene[3]));
              trace.scene=scene[0];
              trace.map=scene[1];
              trace.indirectBounces=Number(scene[3]);
            }
            const frame=line.match(/OpenRemix preview: live BSP composited before the HUD at [1-9]\d*x[1-9]\d* \([1-9]\d* BSP coverage draws\)/);
            if(frame&&trace.scene)trace.frame=frame[0];
          }
          const mode=worldTracing==='ray'?'direct ray tracing':'path tracing';
          const imported='OpenRemix preview: the Vulkan renderer imported the shared frame ('+mode+')';
          if(log.includes(imported))trace.imported=imported;
          return !!trace.frame&&!!trace.imported&&session.tracingStatus==='World rendered with '+mode;
        }
        if(worldTracing){
          const selector=bar.getByLabel('Forerunner preview renderer',{exact:true});
          await selector.selectOption(worldTracing);
          await expect(selector).toHaveValue(worldTracing);
        }
        await play.click({timeout:10000});
        const status=bar.locator('.forge-play-status');
        try{
          await expect.poll(async()=>{
            const session=await invoke(main,'runtime_rebuild_status');
            const detail=(await status.allTextContents()).join(' ');
            if(await status.getAttribute('role',{timeout:2000}).catch(()=>null)==='alert')throw Error('Play blocked: '+detail);
            if(session?.phase==='failed')throw Error(session.error||session.detail);
            if(session?.consoleTail?.includes('startup map waiting for a player profile')&&!session.gameSha256)throw Error('Native profile creation required');
            if(worldTracing&&session){
              if(session.id===previous?.id)return false;
              if(session.phase==='stopped')throw Error('Forerunner stopped before tracing was confirmed');
              if(!checkTrace(session))return false;
            }
            if(session?.gameSha256){
              expect(session.phase).toBe('running');
              expect(session.gameSha256).toMatch(/^[a-f0-9]{64}$/i);
              step('Forerunner gameplay receipt '+session.gameSha256);
              expect(session.gameSha256).toBe(session.compiledSha256);
              if(previous){
                expect(session.projectId).toBe(previous.projectId);
                expect(session.id).not.toBe(previous.id);
                expect(session.gameSha256).not.toBe(previous.gameSha256);
              }
              accepted=session;
              return true;
            }
            return false;
          },{timeout:180000,intervals:[750,1200]}).toBe(true);
          step('Level editor Play reached the first native tick with matching map hash');
          if(worldTracing){
            expect(accepted.gameBuildId).toBe(accepted.compiledBuildId);
            expect(accepted.engineSha256['engine/'+path.basename(registration.executable)]).toBe(request.expectedExecutableSha256);
            expect(accepted.engineSha256['engine/remix.dll']).toMatch(/^[a-f0-9]{64}$/i);
            await expect(status).toContainText(accepted.tracingStatus);
          }
          await bar.getByRole('button',{name:'Stop playtest',exact:true}).click();
          await expect.poll(async()=> (await invoke(main,'runtime_rebuild_status'))?.phase,{timeout:20000}).toBe('stopped');
          if(worldTracing){
            const stopped=await invoke(main,'runtime_rebuild_status');
            expect(stopped.id).toBe(accepted.id);
            checkTrace(stopped);
            const evidence={...trace,gameSha256:accepted.gameSha256,engineSha256:accepted.engineSha256};
            (report.tracedPlay??=[]).push(evidence);
            step('Forerunner composited the traced CE world before the HUD',evidence);
          }
          return accepted;
        }finally{
          const session=await invoke(main,'runtime_rebuild_status');
          if(session&&!['failed','stopped'].includes(session.phase))await invoke(main,'runtime_rebuild_stop',{sessionId:session.id});
        }
      }
      const first=await verifyPlay();
      if(process.env.SPARK_QA_REVISE_PLAY==='1'){
        const grenades=main.getByLabel('Fragmentation grenades',{exact:true});
        await expect(grenades).toHaveValue('2');
        await grenades.fill('3');
        await grenades.press('Tab');
        await main.locator('.forge-panel-heading:visible').last().click();
        await main.keyboard.press('Control+z');
        await expect(grenades).toHaveValue('2');
        await main.keyboard.press('Control+y');
        await expect(grenades).toHaveValue('3');
        await main.keyboard.press('Control+s');
        await expect.poll(async()=> (await state(main,first.projectId)).project?.quickForge?.startingProfile?.fragmentationGrenades).toBe(3);
        const title=(await state(main,first.projectId)).project.title;
        await main.getByRole('button',{name:'Close map '+title,exact:true}).click();
        await expect(main.getByRole('tablist',{name:'Open maps',exact:true})).toHaveCount(0);
        await chooseTool(main,'Map library');
        await main.locator('.map-card[data-project-id="'+first.projectId+'"]').click();
        await chooseTool(main,'Level editor');
        await expect(grenades).toHaveValue('3');
        step('Revised starting loadout survived Undo, Redo, Save, close and reopen');
        const revision=await verifyPlay(first);
        step('Play loaded a distinct compiled revision of the same project and stopped both sessions');
        if(process.env.SPARK_QA_RECEIVE_SOLO==='1')await receiveSoloRevision(engine,revision);
      }
    }
    if(process.env.SPARK_QA_STAGED_SOLO==='1'){
      const source=path.join(engine,'maps_ce','be_native.map'),original=await hash(source);
      const ce=path.dirname(path.dirname(path.resolve(nativeMap)));
      await invoke(main,'register_runtime',{registration:{id:'qa-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
      const [opened]=await invoke(main,'import_paths',{paths:[source]});
      await main.reload();await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click({timeout:12000});
      const press=async(role,name,scope=main)=>{
        const item=scope.getByRole(role,{name,exact:true,includeHidden:true});
        await revealPagedControl(item);await item.click({timeout:12000});
      };
      await chooseTool(main,'Build & playtest');
      await press('button','Validate existing CE cache');
      await expect.poll(async()=>(await invoke(main,'project_build_history',{id:opened.project.id})).builds.at(-1)?.status,{timeout:45000}).toBe('validated');
      await chooseTool(main,'Creator Studio');await press('tab','Playtest lab');
      const lab=main.getByRole('region',{name:'Forerunner solo playtest'});
      await expect(lab.getByRole('button',{name:'Build & play in Forerunner',exact:true})).toBeEnabled({timeout:15000});
      try{
        await press('button','Start staged solo test',lab);
        let phase;
        await expect.poll(async()=>{
          const status=await invoke(main,'runtime_rebuild_status');
          if(status?.phase==='awaitingMapStartup'&&status.consoleTail.includes('startup map waiting for a player profile')){
            console.log('Native first-run setup requested');
            if(process.env.SPARK_QA_INTERACTIVE_PROFILE!=='1')throw Error('Create the private player profile in the Forerunner menu before validating the first gameplay tick.');
          }
          if(status?.phase!==phase){
            phase=status?.phase;
            console.log('Private session',phase,status?.detail,status?.error);
          }
          if(!status||status.phase==='failed'||status.phase==='stopped'){
            const error=await lab.locator('.notice').allTextContents();
            if(error.length||status)throw Error(JSON.stringify([error,status?.error,status?.consoleTail?.slice(-1000)]));
          }
          return status?.gameSha256;
        }, {timeout:process.env.SPARK_QA_INTERACTIVE_PROFILE==='1'?150000:50000}).toBe(original);
        await expect(lab).toContainText('Game '+original.slice(0,8));
        await press('button','Stop playtest',lab);
        await expect.poll(async()=>(await invoke(main,'runtime_rebuild_status'))?.phase,{timeout:15000}).toBe('stopped');
        await chooseTool(main,'Level editor');
        expect(await hash(source)).toBe(original);
        step('Forerunner confirmed staged solo SHA-256 '+original+' and returned to editing');
      }finally{
        const session=await invoke(main,'runtime_rebuild_status');
        if(session?.gameSha256!==original&&session?.phase!=='stopped')console.log('Solo diagnostics',session?.detail,session?.error,session?.consoleTail?.slice(-1300),(await lab.allTextContents()).join(' ').slice(-550));
        if(session&&session.projectId===opened.project.id&&!['failed','stopped'].includes(session.phase))
          await invoke(main,'runtime_rebuild_stop',{sessionId:session.id});
      }
    }
  }
  if(['1','range'].includes(process.env.SPARK_LIFECYCLE_ACTOR_PERFORMANCE)){
    if(!launchOnly||!nativeMap)throw Error('Use a separate library and an owned map with a player biped');
    const source=path.resolve(nativeMap);
    const hash=async()=>crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex');
    const original=await hash();
    const [opened]=await invoke(main,'import_paths',{paths:[source]});
    const id=opened.project.id;
    await main.reload();await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    await chooseTool(main,'Machinima');
    await openDrawer(main,'Camera keys');
    const keys=main.getByRole('region',{name:'Camera keys panel',exact:true});
    const press=async name=>{
      const item=name==='Free camera'?main.getByRole('button',{name,exact:true}):
        keys.getByRole('button',{name,exact:typeof name==='string',includeHidden:true});
      await revealPagedControl(item);await expect(item).toBeEnabled({timeout:30000});
      await item.click({timeout:5000});
    };
    await press('Capture camera key');
    if(process.env.SPARK_LIFECYCLE_ACTOR_PERFORMANCE==='range'){
      const {verifyCameraRange}=await import('./native-camera-range.mjs');
      report.cameraRange={sourceSha:original,...await verifyCameraRange({main,id,keys,press,openDrawer,invoke,state,pages,expect})};
      expect(await hash()).toBe(original);
      step('Edited and scrubbed two camera keys, queued the range, tracked a target and docked the Director');
    }else{
      await press('Free camera');
      await openDrawer(main,'Camera keys');
      const actor=keys.locator('.director-actor-controls').filter({has:main.locator('summary',{hasText:/^Actor blocking$/})});
      await revealPagedControl(actor.locator('summary'));
      if(!await actor.evaluate(e=>e.open))await actor.locator('summary').click();
      await press('Record actor performance');
      await main.keyboard.down('q');
      try{await main.waitForTimeout(550);}finally{await main.keyboard.up('q');}
      if(await actor.getByText('Stop performance',{exact:true}).count())await press('Stop performance');
      await press(/^Keep performance/);
      const poses=async()=> (await state(main,id)).project.studio.actorPoseCues??[];
      await expect.poll(async()=>(await poses()).length).toBeGreaterThan(1);
      const recorded=await poses();
      expect(recorded.some(p=>Math.abs(p.yaw-recorded[0].yaw)>.01)).toBe(true);
      await main.keyboard.press('Control+z');await expect.poll(poses).toEqual([]);
      await main.keyboard.press('Control+y');await expect.poll(poses).toEqual(recorded);
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await state(main,id)).history?.head.dirty).toBe(false);
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      const reopened=await invoke(main,'open_project',{id});
      expect(reopened.project.studio.actorPoseCues).toEqual(recorded);
      expect(await hash()).toBe(original);
      report.actorPerformance={sourceSha:original,poses:recorded.length,firstYaw:recorded[0].yaw,lastYaw:recorded.at(-1).yaw,restarted:true};
      step('Machinima actor turn, keep, Undo, Redo, Save and restart with '+recorded.length+' timed poses');
    }
  }
  if(process.env.SPARK_CHECK_MONITOR_ROWS==='1'){
    if(!launchOnly)throw Error('Use the isolated desktop library');
    for(const [name,selector] of [['Start here','.gs-get-started'],['Map library','.library-header']]){
      await chooseTool(main,name);
      const action=main.locator(selector+' .page-actions button:visible').first();
      await expect(action).toBeVisible();
      await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
      const bounds=await action.evaluate(button=>{
        const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
        const b=button.getBoundingClientRect();
        return {header:rect('#gs-window-header'),portrait:rect('.gs-spark-emblem'),file:rect('#gs-header-file-tools'),action:b.toJSON(),
          reachable:button.contains(document.elementFromPoint(b.x+3,b.y+b.height/2))};
      });
      console.log('Monitor layout',name,JSON.stringify(bounds));
      const {header,portrait,file,action:b,reachable}=bounds;
      expect(header.height).toBeLessThanOrEqual(40);
      expect(file.left).toBeGreaterThan(portrait.right);
      expect(b.left).toBeGreaterThan(portrait.right);
      expect(reachable).toBe(true);
      await main.locator('.gs-spark-navigation').click();
      const drawer=main.locator('#gs-workspace-navigation');
      await expect(drawer).toBeVisible();
      await expect.poll(async()=>(await drawer.boundingBox()).y).toBeGreaterThan(portrait.bottom);
      await main.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
    }
    step('Installed monitor and action spacing');
  }
  if(process.env.SPARK_CHECK_CE_SERVER==='1'||process.env.SPARK_CHECK_CE_INTERFACE==='1'||process.env.SPARK_CHECK_CE_VIEW==='1'||process.env.SPARK_CHECK_INVADER_COPY==='1'||process.env.SPARK_CHECK_CE_DROP==='1'||process.env.SPARK_CHECK_WINDOW_GLASS==='1'||process.env.SPARK_CHECK_FORGE_AXIS==='1'||process.env.SPARK_CHECK_DEMO_SCENERY==='1'){
    if(!launchOnly)throw Error('Use the isolated desktop library');
    const restart=async()=>{
      const pid=child.pid;
      await close(main,'save');await waitForQaExit(child);expect(child.exitCode).toBe(0);
      await browser.close();await launchNative();
      expect(child.pid).not.toBe(pid);
      expect(path.resolve((await invoke(main,'bootstrap')).dataDirectory)).toBe(path.join(root,'library'));
      return main;
    };
    if(process.env.SPARK_CHECK_CE_SERVER==='1'){
      report.scope='ce-server';
      report.ceServer=await verifyServerPlan(main,nativeMap,restart);
      step('Compared CE configuration, plan and review ZIP across restart',report.ceServer);
    }else if(process.env.SPARK_CHECK_CE_INTERFACE==='1'){
      const {verifyCeInterface}=await import('../tests/ui/helpers/ceInterface.mjs');
      report.scope='ce-interface';
      report.ceInterface=await verifyCeInterface(main,nativeMap,invoke,restart);
      step('Applied three local CE sprite frames and replayed a mapped cue after restart',report.ceInterface);
    }else if(process.env.SPARK_CHECK_CE_VIEW==='1'){
      report.scope='ce-view';
      report.ceView=await captureCeView(main,nativeMap,path.resolve(process.env.SPARK_LIFECYCLE_FORERUNNER),restart);
      step('Compared recorded CE camera and rendered editor frame',report.ceView);
    }else if(process.env.SPARK_CHECK_INVADER_COPY==='1'){
      report.scope='invader-copy';
      report.toolCopy=await checkOfflineInvader(main,restart,invoke,root);
      step('Cached Invader, checked the version and restored the original installation across two restarts',report.toolCopy);
    }else if(process.env.SPARK_CHECK_CE_DROP==='1'){
      const {verifyCeDrop}=await import('./native-geometry-roundtrip.mjs');
      report.scope='ce-drop';
      report.mapDrop=await verifyCeDrop({page:main,map:nativeMap,invoke,appSha:report.appSha256,drop:async()=>{
        const result=await runOwned('pwsh.exe',['-NoProfile','-NonInteractive','-STA','-File',path.resolve('scripts/drop-qa-map.ps1'),
          '-EditorId',String(child.pid),'-Executable',app,'-Map',path.resolve(nativeMap)],{windowsHide:true,timeout:15000});
        expect(result.stdout.trim()).toBe('Copy');
        step('Windows delivered the pinned map to the private editor');
      }});
      step('File drop automatically opened the textured viewport',report.mapDrop);
    }else if(process.env.SPARK_CHECK_DEMO_SCENERY==='1'){
      const {verifyDemoScenery}=await import('./native-geometry-roundtrip.mjs');
      const bindPose=process.env.SPARK_QA_BIND_POSE==='1';
      report.scope=bindPose?'demo-bind-pose':'demo-scenery';
      report.demoScenery=await verifyDemoScenery({page:main,map:nativeMap,invoke,state,restart,bindPose,appSha:report.appSha256});
      step('Picked the Demo '+(bindPose?'tree and vehicle':'rock and tree')+' in the rendered scene, undid and redid visibility, saved and reopened');
    }else if(process.env.SPARK_CHECK_FORGE_AXIS==='1'){
      const {verifyForgeAxes}=await import('./native-geometry-roundtrip.mjs');
      report.forgeAxes=await verifyForgeAxes({page:main,map:nativeMap,invoke,invaderDirectory,restart});
      step('Selected a rotated CE vehicle and moved it on world axes through Undo, Redo, Save and restart');
    }else{
      const {nativeWindowGlass}=await import('./native-responsive-layout.mjs');
      report.windowGlass=await nativeWindowGlass({page:main,restart});
      step('Installed window transparency and tint survive a restart and both visibility resets work');
    }
  }
  if(process.env.SPARK_CHECK_FORGE_LAYOUT==='1'){
    if(!launchOnly)throw Error('Use the isolated desktop library');
    await createMultiplayerMap(main,'Drawer layout');
    await chooseTool(main,'Level editor');
    const view=main.locator('.forge-viewport:visible').first(),canvas=view.locator('canvas:visible').first();
    await expect(canvas).toBeVisible();
    const original=await canvas.elementHandle();
    const summary=main.locator('.forge-source-summary:visible');
    await expect(summary).toHaveCount(1);
    await expect(summary).toContainText(/(brushes|volumes).*references.*starts/);
    await expect(main.locator('.forge-topbar,.forge-center > .forge-live-panel')).toHaveCount(0);
    const rotate=main.getByRole('button',{name:'Rotate (E)',exact:true});
    await rotate.click();
    const sameRow=await summary.evaluate(el=>{
      const a=el.getBoundingClientRect(),b=el.parentElement.querySelector('[aria-label="Rotate (E)"]').getBoundingClientRect();
      return a.right<=b.left&&a.bottom>b.top&&b.bottom>a.top;
    });
    expect(sameRow).toBe(true);
    // The canvas grows through intermediate sizes while the dock slides.
    const size=async()=>view.evaluate(async el=>{
      let prior=[],stable=0;
      for(let frame=0;frame<120;frame++){
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const now=[el.clientWidth,el.clientHeight];
        stable=now.every((v,i)=>v===prior[i])?stable+1:0;
        if(stable>=5)return now;
        prior=now;
      }
      throw Error('Viewport continued resizing');
    });
    // One panel occupies the right dock. Compare like-for-like layouts, then restore the Inspector.
    const initial=await size(),opened={};
    await main.getByRole('button',{name:'Close Inspector',exact:true}).click();
    await expect.poll(async()=>(await size())[0]).toBeGreaterThan(initial[0]);
    const before=await size();
    for(const [name,panelLabel,command] of [
      ['SparkLink','SparkLink · Shared source','Export local draft'],
      ['Game connection','Live Halo adapter · MCC','Connect running MCC']
    ]){
      await openDrawer(main,name);
      const panel=main.getByRole('region',{name:name+' panel',exact:true});
      const group=panel.locator('summary').filter({hasText:panelLabel});
      await expect(group).toBeVisible();
      if(!await group.evaluate(el=>el.parentElement.open))await group.click();
      const button=panel.getByRole('button',{name:command,exact:true});
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport();
      if(name==='Game connection')await expect(button).toBeDisabled();
      opened[name]=await size();
      expect(opened[name].every(v=>v>100)).toBe(true);
      await main.getByRole('button',{name:'Close '+name,exact:true}).click();
      await expect(panel).toBeHidden();
      await expect.poll(size,{timeout:6000,message:'Closed '+name+' should release the entire dock'}).toEqual(before);
      await expect(rotate).toHaveClass(/\bactive\b/);
      expect(await canvas.evaluate((el,first)=>el===first,original)).toBe(true);
    }
    await main.getByRole('button',{name:'Translate (W)',exact:true}).click();
    await expect(rotate).not.toHaveClass(/\bactive\b/);
    await openDrawer(main,'Inspector');
    await expect.poll(size,{timeout:6000,message:'Inspector should restore original map bounds'}).toEqual(initial);
    expect(await canvas.evaluate((el,first)=>el===first,original)).toBe(true);
    report.forgeLayout={initial,before,opened,restored:await size(),sameRow,summary:await summary.innerText()};
    step('Both drawers retained the canvas, viewport bounds and selected transform after closing');
  }
  if(process.env.SPARK_CHECK_PICKUP_SHELF==='1'){
    if(!launchOnly)throw Error('Use the isolated desktop library');
    await chooseTool(main,'Map library');
    await main.getByRole('button',{name:'Create a map',exact:true}).click();
    const wizard=main.locator('.new-map-modal');
    const title='Pickup authoring check';
    await wizard.getByLabel('New map name').fill(title);
    await wizard.getByLabel('New map template').selectOption('smallIndoorArena');
    await wizard.getByRole('button',{name:'Create editable map'}).click();
    await wizard.waitFor({state:'hidden'});
    await chooseTool(main,'Level editor');
    const shelf=main.locator('.viewport-asset-library:visible');
    const pickup=shelf.getByRole('button',{name:'Power-up',exact:true});
    await expect(pickup).toBeVisible();
    const canvas=main.locator('.forge-viewport canvas:visible').first();
    await expect(canvas).toBeVisible();
    const choice=shelf.getByLabel('Power-up to place',{exact:true});
    const dropPickup=async(value,x)=>{
      await choice.selectOption(value);
      await pickup.scrollIntoViewIfNeeded();
      const from=await pickup.boundingBox(),to=await canvas.boundingBox();
      await main.mouse.move(from.x+from.width/2,from.y+from.height/2);
      await main.mouse.down();
      try{await main.mouse.move(to.x+to.width*x,to.y+to.height*.56,{steps:18});}finally{await main.mouse.up()}
    };
    await dropPickup('overshield',.5);
    const panel=main.locator('.forge-inspector .powerup-studio:visible');
    const name=panel.getByLabel('Power-up name',{exact:true});
    await expect(name).toBeVisible();
    await expect(panel.getByLabel('Power-up effect')).toHaveValue('overshield');
    await expect(panel.getByLabel('Power-up duration (seconds)')).toHaveCount(0);
    await expect(panel.getByLabel('Power-up respawn (seconds)')).toBeVisible();
    await name.fill('Arena health');await name.press('Tab');
    await panel.getByLabel('Power-up effect').selectOption('health');
    await expect(panel.getByLabel('Power-up duration (seconds)')).toHaveCount(0);
    const facing=panel.getByLabel('Power-up facing (degrees)');
    await facing.fill('45');await facing.press('Tab');
    const modes=panel.getByRole('group',{name:'Pickup game modes'});
    const race=modes.getByRole('checkbox',{name:'Race',exact:true});
    await expect(race).toBeChecked();
    await race.uncheck();
    await expect(race).not.toBeChecked();
    await panel.getByRole('button',{name:'Duplicate power-up'}).click();
    await expect(name).toHaveValue('Arena health copy');
    await main.keyboard.press('Control+z');
    await expect(panel).toHaveCount(0);
    await main.keyboard.press('Control+y');
    await expect(name).toHaveValue('Arena health copy');
    await main.keyboard.press('Control+s');
    const saved=async()=>{
      const entry=(await invoke(main,'bootstrap')).entries.find(row=>row.title===title);
      return entry?(await invoke(main,'open_project',{id:entry.id})).project.powerups:[];
    };
    await expect.poll(async()=>(await saved())?.length).toBe(2);
    const items=await saved();
    expect(items[0].id).not.toBe(items[1].id);
    for(const item of items)expect(item).toMatchObject({effect:'health',facingDegrees:45,pickupModes:['slayer','ctf','oddball','king']});
    await dropPickup('copy:'+items[0].id,.62);
    await expect(name).toHaveValue('Arena health copy');
    await main.keyboard.press('Control+s');
    await expect.poll(async()=>(await saved())?.length).toBe(3);
    const placed=await saved();
    expect(placed.slice(0,2)).toEqual(items);
    expect(placed[2]).toEqual({...items[0],id:expect.any(String),position:expect.any(Array),name:'Arena health copy'});
    expect(placed[2].position).not.toEqual(items[0].position);
    expect(new Set(placed.map(item=>item.id)).size).toBe(3);
    const interval=panel.getByLabel('Power-up respawn (seconds)',{exact:true});
    await interval.fill('27');await interval.press('Tab');
    const batch=panel.locator('details').filter({hasText:'Copy settings to similar pickups'});
    await batch.locator('summary').click();
    await batch.getByRole('button',{name:'Select all 2',exact:true}).click();
    await batch.getByRole('button',{name:'Apply to 2 pickups',exact:true}).click();
    const checkSave=async expected=>{
      await main.keyboard.press('Control+s');
      await expect.poll(saved).toEqual(expected);
    };
    const revised=placed.map(item=>({...item,respawnSeconds:27}));
    await checkSave(revised);
    await main.keyboard.press('Control+z');
    await checkSave([placed[0],placed[1],revised[2]]);
    await main.keyboard.press('Control+y');
    await checkSave(revised);
    await main.reload();
    expect(await saved()).toEqual(revised);
    report.pickups=revised;
    step('Multiplayer pickup choice, drag, inspector settings, duplication, shelf reuse, batch respawn, Undo, Redo and saved project readback',revised);
  }
  if(process.env.SPARK_CHECK_CONSTRUCTION_SHELF==='1'){
    if(!launchOnly)throw Error('Use the isolated desktop library');
    await chooseTool(main,'Map library');
    await main.getByRole('button',{name:'Create a map',exact:true}).click();
    const wizard=main.locator('.new-map-modal');
    await wizard.getByLabel('New map name').fill('Construction shelf check');
    await wizard.getByLabel('New map template').selectOption('vrCampaign');
    await wizard.getByRole('button',{name:'Create editable map'}).click();
    await wizard.waitFor({state:'hidden'});
    await chooseTool(main,'Level editor');
    const tabs=main.locator('.forge-panel-tabs:visible');
    const palette=tabs.getByRole('button',{name:'Palette',exact:true});
    await expect(tabs.locator('button.selected')).toHaveText('Properties');
    await palette.click();
    const switcher=main.getByRole('group',{name:'Bottom drawers'}).getByRole('button',{name:'Asset Library',exact:true});
    const shelf=main.locator('.viewport-asset-library:visible');
    const box=main.getByRole('button',{name:'Cover box',exact:true});
    await expect(shelf).toBeVisible();
    await expect(box).toHaveCount(1);
    await expect(shelf.getByRole('button',{name:'Cover box',exact:true})).toBeVisible();
    await switcher.click();
    await expect(shelf).toBeHidden();
    await expect(box).toHaveCount(1);
    await expect(box).toBeVisible();
    await switcher.click();
    await expect(shelf).toBeVisible();
    await expect(box).toHaveCount(1);
    await expect(main.locator('.forge-build-actions').getByRole('button',{name:'Build map',exact:true})).toBeVisible();
    await expect(main.locator('.forge-build-actions').getByRole('button',{name:'Connect Forerunner',exact:true})).toBeVisible();
    step('New solo map starts in Properties. Closing and reopening the Asset Library keeps exactly one Cover box tool');
  }
  if(process.env.SPARK_LIFECYCLE_FIREFIGHT_WAVES==='1'){
    if(!launchOnly||!nativeMap)throw Error('Firefight checks require an owned actor source and isolated library');
    await chooseTool(main,'Map library');
    const title='Firefight sequence check';
    const source=path.resolve(nativeMap);
    const hashSource=async()=>crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex');
    const original=await hashSource();
    const donorId=await main.evaluate(async file=>{
      const [opened]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
      return opened.project.id;
    },source);
    await main.reload();
    await createMultiplayerMap(main,title,'haloCustomEdition');
    await chooseTool(main,'Creator Studio');
    const click=async(role,name)=>{
      const item=main.getByRole(role,{name,exact:true,includeHidden:true});
      await revealPagedControl(item);await item.click({timeout:8000});
    };
    await click('tab','Game modes');
    await main.getByLabel('Map mode',{exact:true}).selectOption('firefight');
    await chooseTool(main,'Firefight rules');
    await main.getByLabel('Firefight actor source',{exact:true}).selectOption(donorId);
    await click('button','Create custom waves');
    const number=async(name,value)=>{
      const field=main.getByRole('spinbutton',{name,exact:true});
      await revealPagedControl(field);await field.fill(String(value));await field.press('Tab');await expect(field).toHaveValue(String(value));
    };
    const zoneChoice=main.getByLabel('Wave 1 enemy 1 spawn zone',{exact:true});
    await revealPagedControl(zoneChoice);
    await zoneChoice.selectOption({index:1});
    const originalZone=await zoneChoice.inputValue();
    expect(originalZone).toBeTruthy();
    const moveGroups=main.getByLabel('Reassign zone 1 groups',{exact:true});
    await revealPagedControl(moveGroups);
    await expect(main.getByLabel('Remove AI zone 1',{exact:true})).toBeDisabled();
    await moveGroups.selectOption('');
    await expect(zoneChoice).toHaveValue('');
    await main.keyboard.press('Control+z');
    await expect(zoneChoice).toHaveValue(originalZone);
    await main.keyboard.press('Control+y');
    await expect(zoneChoice).toHaveValue('');
    step('Reassign active spawn groups with Undo and Redo');
    if(process.env.SPARK_CHECK_ZONE_RELOAD==='room'){
      const id=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title).id;
      const project=async()=>(await state(main,id)).project;
      await number('Wave 1 enemy 1 count',1);
      for(const [key,value] of [['X',4],['Y',3],['Z',0.25],['radius',1.5],['facing (degrees)',45]])
        await number('AI zone 1 '+key,value);
      await zoneChoice.selectOption(originalZone);
      await click('button','Use solo native rules');
      await chooseTool(main,'Level editor');
      const workshop=main.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true});
      await workshop.click();
      await click('button','Start with one room');
      await expect.poll(async()=>(await project()).quickForge.workshop?.brushes.length).toBe(1);
      const materials=main.locator('summary').filter({hasText:'Halo material paths & player starts'});
      if(!await materials.evaluate(el=>el.parentElement.open))await materials.click();
      const sky=main.getByLabel('Halo sky tag',{exact:true});
      await sky.fill('levels/test/bloodgulch/bloodgulch');await sky.press('Tab');
      await expect.poll(async()=>(await project()).quickForge.skyPath).toBe('levels/test/bloodgulch/bloodgulch');
      await chooseTool(main,'Firefight rules');
      await click('button','Prepare native solo round');
      await expect(main.getByRole('status').filter({hasText:'Native solo source attached'})).toBeVisible();
      const script=p=>p.quickForge.logic?.handwrittenSources?.find(m=>m.filename==='gs_firefight.hsc')?.content;
      const view=p=>({room:p.quickForge.workshop.brushes[0],zone:p.firefight.spawnZones[0],
        group:p.firefight.waves[0].groups[0].spawnZoneId,script:script(p)});
      const check=(snapshot,position,facingDegrees)=>{
        expect(snapshot.group).toBe(originalZone);
        expect(snapshot.zone).toMatchObject({id:originalZone,position,facingDegrees,radius:1.5,enabled:true});
        const prefix='; Spark native Firefight configuration: ';
        expect(snapshot.script.startsWith(prefix)).toBe(true);
        const linked=JSON.parse(snapshot.script.split('\n',1)[0].slice(prefix.length));
        expect(linked.spawnZones[0]).toMatchObject({id:originalZone,position,facingDegrees,radius:1.5});
        expect(linked.waves[0].groups[0].spawnZoneId).toBe(originalZone);
      };
      await expect.poll(async()=>script(await project())).toContain('gs_ff_bootstrap');
      const before=view(await project());
      check(before,[4,3,0.25],45);
      await chooseTool(main,'Level editor');
      if(await workshop.getAttribute('aria-pressed')!=='true')await workshop.click();
      const expand=async details=>{
        const summary=details.locator(':scope > summary');
        await revealPagedControl(summary);
        if(!await details.evaluate(el=>el.open))await summary.click();
      };
      const construction=main.locator('details.construction-options:visible');
      await expand(construction);
      const set=construction.locator('.volume-set-picker');
      await expand(set);
      const zones=set.locator('details.volume-contents').filter({hasText:'Enemy spawn zones'});
      await expand(zones);
      await click('button','Select zones inside rooms');
      await expect(zones.getByRole('checkbox',{name:/^Zone 1/})).toBeChecked();
      for(const [key,value] of [['Move X',1],['Turn °',90]])await set.getByLabel(key,{exact:true}).fill(String(value));
      await click('button','Apply to set');
      await expect.poll(async()=>view(await project()).zone.facingDegrees,{timeout:15000}).toBe(135);
      const changed=view(await project());
      expect(changed.room).not.toEqual(before.room);
      expect(changed.script).not.toBe(before.script);
      check(changed,[-2,4,0.25],135);
      await main.keyboard.press('Control+z');
      await expect.poll(async()=>view(await project())).toEqual(before);
      await main.keyboard.press('Control+y');
      await expect.poll(async()=>view(await project())).toEqual(changed);
      await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await state(main,id)).history.head.dirty,{timeout:10000}).toBe(false);
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      const reopened=await invoke(main,'open_project',{id});
      expect(view(reopened.project)).toEqual(changed);
      await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(main,'Firefight rules');
      await expect(main.getByLabel('Wave 1 enemy 1 spawn zone',{exact:true})).toHaveValue(originalZone);
      await click('button','Export native round sources');
      await expect.poll(async()=>{
        const job=await invoke(main,'quickforge_build_report',{projectId:id});
        if(job?.blockers?.length)throw Error(job.blockers.join(' '));
        return job?.status;
      },{timeout:30000}).toBe('exported');
      const receipt=await invoke(main,'quickforge_build_report',{projectId:id});
      expect(receipt.status).toBe('exported');
      const dir=receipt.sources.directory;
      const file=(await fs.readdir(dir,{recursive:true})).find(name=>path.basename(name)==='gs_firefight.hsc');
      const exported=await fs.readFile(path.join(dir,file),'utf8');
      check({...changed,script:exported},[-2,4,0.25],135);
      expect(await hashSource()).toBe(original);
      report.zoneReload={original,saved:changed.zone,assignments:[changed.group],jms:receipt.sources.jmsSha256,
        source:crypto.createHash('sha256').update(exported).digest('hex')};
      step('Moving a room revised its assigned wave, zone and round source through restart and export',report.zoneReload);
    }else if(process.env.SPARK_CHECK_ZONE_RELOAD==='1'){
      await number('Waves per round',2);
      const second=main.getByLabel('Wave 2 enemy 1 spawn zone',{exact:true});
      await zoneChoice.selectOption(originalZone);
      await revealPagedControl(second);
      await second.selectOption(originalZone);
      const add=main.locator('.firefight-zones').getByRole('button',{name:'Zone',exact:true});
      await revealPagedControl(add);
      const next=await main.locator('.firefight-zones .forge-zone').count()+1;
      await add.click();
      const zone='AI zone '+next+' ';
      const position=[1.25,-2.5,0.25];
      for(const [i,axis] of ['X','Y','Z'].entries())await number(zone+axis,position[i]);
      await number(zone+'radius',1.5);
      await number(zone+'facing (degrees)',90);
      const destination=await zoneChoice.locator('option').filter({hasText:new RegExp('^Zone '+next+'$')}).getAttribute('value');
      expect(destination).toBeTruthy();
      expect(destination).not.toBe(originalZone);
      await revealPagedControl(moveGroups);
      await moveGroups.selectOption(destination);
      const assigned=async value=>{
        await expect(zoneChoice).toHaveValue(value);
        await expect(second).toHaveValue(value);
      };
      await assigned(destination);
      await main.keyboard.press('Control+z');
      await assigned(originalZone);
      await main.keyboard.press('Control+y');
      await assigned(destination);
      await expect(main.getByLabel('Remove AI zone '+next,{exact:true})).toBeDisabled();
      await click('button','Validate rules & actors');
      await expect(main.getByText('Authoring validation passed',{exact:true})).toBeVisible({timeout:12000});
      await main.keyboard.press('Control+s');
      await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
      const entry=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title);
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      const {project}=await invoke(main,'open_project',{id:entry.id});
      const config=project.firefight;
      expect(config.spawnZones).toHaveLength(next);
      const saved=config.spawnZones[next-1];
      expect(saved).toMatchObject({id:destination,position,radius:1.5,facingDegrees:90,enabled:true});
      const assignments=config.waves.slice(0,2).map(w=>w.groups[0].spawnZoneId);
      expect(assignments).toEqual([destination,destination]);
      expect(await hashSource()).toBe(original);
      report.zoneReload={original,saved,assignments};
      step('Two wave assignments, zone position, radius and facing survived restart',report.zoneReload);
    }else{
      await number('Waves per round',4);
      await number('Rounds',2);
      await number('Sets',2);
      await click('button','Add wave');
      await main.getByLabel('Wave 5 enemy 1 faction',{exact:true}).selectOption('covenant');
      const names=main.locator('.forge-wave-title input');
      await click('button','Duplicate wave 5');
      await expect(names).toHaveCount(6);
      await expect(names.last()).toHaveValue('Wave 5 (copy)');
      await names.last().fill('Last stand');await names.last().press('Tab');
      const count=main.getByRole('spinbutton',{name:'Wave 6 enemy 1 count',exact:true});
      await count.fill('7');await count.press('Tab');
      await click('button','Move wave 6 earlier');
      await expect(names.nth(4)).toHaveValue('Last stand');
      await main.keyboard.press('Control+z');
      await expect(names.last()).toHaveValue('Last stand');
      await main.keyboard.press('Control+y');
      await expect(names.nth(4)).toHaveValue('Last stand');
      await click('button','Move wave 5 later');
      await expect(names.last()).toHaveValue('Last stand');
      await click('button','Validate rules & actors');
      await expect(main.getByText('Authoring validation passed',{exact:true})).toBeVisible({timeout:12000});
      await click('button','Preview rule sequence');
      const result=main.locator('section.forge-rule-result');
      await expect(result).toBeVisible({timeout:12000});
      await expect(result).toContainText('Wave 6',{timeout:3000});
      await click('button','Next events');
      await expect(result.getByText(/Showing 101/)).toBeVisible();
      await click('button','Previous events');
      await expect(result.getByText(/Showing 1–100/)).toBeVisible();
      const limit=main.getByRole('combobox',{name:'Preview waves',exact:true,includeHidden:true});
      await revealPagedControl(limit);
      await limit.selectOption('2');
      await expect(limit).toHaveValue('2');
      await expect(result).toHaveCount(0);
      await click('button','Preview rule sequence');
      await expect(result.locator('p').filter({hasText:'virtual score'})).toContainText('Wave 2 · round 1');
      await limit.selectOption('8');
      await click('button','Preview rule sequence');
      await expect(result.locator('p').filter({hasText:'virtual score'})).toContainText('Wave 8 · round 2');
      await click('button','Remove enemy group 1 from wave 6');
      await expect(result).toHaveCount(0);
      await click('button','Validate rules & actors');
      await expect(main.getByText('Authoring validation blocked',{exact:true})).toBeVisible();
      await main.keyboard.press('Control+z');
      await expect(count).toHaveValue('7');
      await click('button','Validate rules & actors');
      await expect(main.getByText('Authoring validation passed',{exact:true})).toBeVisible();
      await main.keyboard.press('Control+s');
      await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
      if(process.env.SPARK_CHECK_LINKED_WAVES==='1'){
        const logic=async()=>{
          await chooseTool(main,'Creator Studio');
          await click('tab','Game modes');
          await click('tab','Logic / Events');
        };
        await logic();
        await main.getByRole('button',{name:'Add sequence',exact:true}).click();
        const event=main.getByLabel('Logic event',{exact:true}).filter({visible:true}).last();
        await revealPagedControl(event);await event.selectOption('waveCleared');
        const selected=main.getByLabel('Cleared wave number',{exact:true}).filter({visible:true}).last();
        await revealPagedControl(selected);await selected.selectOption('6');
        await expect(selected.locator('option:checked')).toContainText('Last stand');
        await chooseTool(main,'Firefight rules');
        await click('button','Move wave 6 earlier');
        await expect(names.nth(4)).toHaveValue('Last stand');
        await click('button','Remove wave 5');
        await expect(main.getByRole('alert').filter({hasText:'reassign or remove'})).toHaveCount(1);
        await expect(names).toHaveCount(6);
        await logic();
        await expect(selected).toHaveValue('5');
        await expect(selected.locator('option:checked')).toContainText('Last stand');
        await chooseTool(main,'Firefight rules');
        await click('button','Move wave 5 later');
        await expect(names.last()).toHaveValue('Last stand');
        await main.keyboard.press('Control+s');
        await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
      }
      const entry=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title);
      await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
      const reopened=await invoke(main,'open_project',{id:entry.id});
      expect(reopened.project.firefight.waves).toHaveLength(6);
      if(process.env.SPARK_CHECK_LINKED_WAVES==='1')expect(reopened.project.quickForge.logic.rules.at(-1).event).toMatchObject({kind:'waveCleared',wave:6});
      expect(reopened.project.firefight.waves[5].name).toBe('Last stand');
      const waves=reopened.project.firefight.waves;
      expect(new Set(waves.map(w=>w.id)).size).toBe(6);
      expect(reopened.project.firefight.rounds).toBe(4);
      expect(reopened.project.firefight.setCount).toBe(2);
      expect(waves[4].groups[0].faction).toBe('covenant');
      expect(waves[4].groups[0].count).toBe(6);
      expect(waves[5].groups[0].count).toBe(7);
      expect(await hashSource()).toBe(original);
      step('Firefight source validation, six waves, preview event pages and saved rules after restart');
    }
  }
  if(process.env.SPARK_LIFECYCLE_MISSION_ORDER==='1'){
    if(!launchOnly)throw Error('Use an isolated launch-only library for mission sequencing');
    const title='Mission order check';
    await createMultiplayerMap(main,title,'haloCustomEdition');
    await chooseTool(main,'Creator Studio');
    const click=async(role,name)=>{
      const control=main.getByRole(role,{name,exact:true});
      await revealPagedControl(control);
      await control.click({timeout:6000});
    };
    await click('tab','Game modes');
    await main.getByLabel('Map mode',{exact:true}).selectOption('campaign');
    await click('tab','Logic / Events');
    await click('button','Add sequence');
    const chooseStep=async(name,value)=>{
      const field=main.getByRole('combobox',{name,exact:true});
      await revealPagedControl(field);await field.selectOption(value);
    };
    await chooseStep('Sequence step 1','alliance');
    await chooseStep('Second team','covenant');
    await click('button','Add step');
    await chooseStep('Sequence step 2','checkpoint');
    await main.keyboard.press('Control+z');
    await expect(main.getByRole('combobox',{name:'Sequence step 2',exact:true})).not.toHaveValue('checkpoint');
    await main.keyboard.press('Control+y');
    await expect(main.getByRole('combobox',{name:'Sequence step 2',exact:true})).toHaveValue('checkpoint');
    await click('tab','Mission director');
    const rows=main.locator('.studio-mission-record');
    const missionView=main.getByLabel('Mission view',{exact:true});
    const panes=main.locator('.mission-workspace > .mission-columns');
    await missionView.selectOption('setup');
    await expect(panes.locator('.mission-steps')).toBeHidden();
    await expect(panes.locator('.mission-setup')).toBeVisible();
    await click('button','Add beat');
    await expect(missionView).toHaveValue('steps');
    await expect(panes.locator('.mission-setup')).toBeHidden();
    await expect(rows.first()).toBeInViewport();
    await missionView.selectOption('both');
    await expect(panes.locator('.mission-setup')).toBeVisible();
    await expect(rows.first()).toBeVisible();
    expect(await main.locator('.creator-studio[data-section="mission"]').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
    const trigger=main.getByRole('combobox',{name:'Mission trigger 1',exact:true,includeHidden:true});
    await revealPagedControl(trigger);
    await expect(trigger).toHaveValue('timer');
    const delay=main.getByRole('spinbutton',{name:'Mission beat delay seconds',includeHidden:true});
    await revealPagedControl(delay);
    await expect(delay).toHaveValue('5');
    await delay.fill('12');await delay.press('Tab');
    await main.getByLabel('New objective completes when',{exact:true}).selectOption('manual');
    await click('button','Add beat');
    await expect(rows.nth(1)).toContainText('gs_complete_2');
    await missionView.selectOption('setup');
    const jump=main.getByLabel('Jump to objective',{exact:true});
    await jump.selectOption({index:1});
    await expect(missionView).toHaveValue('steps');
    await expect(rows.first().locator(':scope > summary')).toBeFocused();
    await expect(rows.first().locator(':scope > summary')).toBeInViewport();
    await expect(jump).toHaveValue('');
    await missionView.selectOption('both');
    await click('button','Remove beat 1');
    const warning=main.getByRole('group',{name:'Review mission script changes',exact:true});
    await expect(warning.locator('code')).toHaveText(['gs_complete_2','gs_complete_1']);
    await expect(rows).toHaveCount(2);
    await click('button','Cancel removal');
    await expect(warning).toHaveCount(0);
    await expect(rows.nth(1)).toContainText('gs_complete_2');
    await click('button','Remove beat 1');
    await click('button','Remove and renumber');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('gs_complete_1');
    await main.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    await main.keyboard.press('Control+y');
    await expect(rows).toHaveCount(1);
    await main.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    const manualTrigger=main.getByLabel('Mission trigger 2',{exact:true});
    await manualTrigger.selectOption('timer');
    await expect(warning.locator('code')).toHaveText(['gs_complete_2']);
    await click('button','Cancel change');
    await expect(manualTrigger).toHaveValue('manual');
    await manualTrigger.selectOption('timer');
    await click('button','Change trigger and remove callback');
    await expect(manualTrigger).toHaveValue('timer');
    await expect(rows).toHaveCount(2);
    await main.keyboard.press('Control+z');
    await expect(manualTrigger).toHaveValue('manual');
    await click('button','Remove beat 2');
    await expect(warning.locator('code')).toHaveText(['gs_complete_2']);
    await click('button','Remove and delete callback');
    await expect(rows).toHaveCount(1);
    await click('button','Remove beat 1');
    await expect(rows).toHaveCount(0);
    await expect(warning).toHaveCount(0);
    await main.keyboard.press('Control+z');
    await expect(rows).toHaveCount(1);
    await main.keyboard.press('Control+z');
    await expect(rows).toHaveCount(2);
    await main.keyboard.press('Control+s');
    await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
    const entry=(await invoke(main,'bootstrap')).entries.find(e=>e.title===title);
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    const reopened=await invoke(main,'open_project',{id:entry.id});
    expect(reopened.project.studio.missions).toMatchObject([{trigger:'timer',timerSeconds:12},{trigger:'manual'}]);
    expect(reopened.project.quickForge.logic.rules[0].actions).toMatchObject([
      {kind:'alliance',first:'player',second:'covenant',allied:true},{kind:'checkpoint'}]);
    step('Campaign alliance and checkpoint sequence after restart');
    step('Campaign delay and manual callback numbering, cancel, removal, undo/redo and restart');
  }
  if(process.env.SPARK_LIFECYCLE_VR_EDIT==='1'){
    if(!launchOnly)throw Error('Controller checks require an isolated library');
    const {installControllerFixture}=await import('../tests/ui/helpers/navigation.ts');
    await main.addInitScript(installControllerFixture);
    await main.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.fillText;
      window.savedMessages=0;
      CanvasRenderingContext2D.prototype.fillText=function(label,...args){
        if(this.canvas.width===640&&label==='Project saved')window.savedMessages++;
        return draw.call(this,label,...args);
      };
    });
    await main.reload();
    const title='Controller edit check';
    await createMultiplayerMap(main,title,'haloCustomEdition');
    await chooseTool(main,'Level editor');
    const mode=main.getByRole('group',{name:'Geometry authoring mode'});
    await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
    await main.getByRole('button',{name:'Start with one room',exact:true}).click();
    await expect(main.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible({timeout:10000});
    await mode.getByRole('button',{name:/^(QuickForge|Objects & gameplay)$/}).click();
    await main.keyboard.press('Control+s');
    const entry=async()=>(await invoke(main,'bootstrap')).entries.find(e=>e.title===title);
    await expect.poll(entry,{timeout:10000}).toBeTruthy();
    const id=(await entry()).id;
    const room=async()=> (await invoke(main,'open_project',{id})).project.quickForge.workshop.brushes[0];
    await expect.poll(async()=>await room().catch(()=>null),{timeout:8000}).toBeTruthy();
    const initial=await room();
    await main.getByRole('button',{name:'Enter VR editing',exact:true}).click();
    const press=async(command,key)=>{
      await expect.poll(()=>main.evaluate(()=>window.__vrButtons?.()??[]),{timeout:8000}).toContain(command);
      await main.evaluate(([name,key])=>window.__pressVR(name,key),[command,key]);
    };
    await press('outliner');await press('choose-object',initial.id);
    const origin=await main.evaluate(()=>window.__vrPosition());
    await press('outliner');await press('visit');
    expect(await main.evaluate(()=>window.__vrPosition())).not.toEqual(origin);
    await press('outliner');await press('back-view');
    expect(await main.evaluate(()=>window.__vrPosition())).toEqual(origin);
    step('Simulated headset visited a native project selection and returned');
    await press('properties');
    for(let i=0;i<4;i++)await press('axis');
    await press('nudge-plus');
    const check=async angle=>{
      const saves=()=>main.evaluate(()=>window.savedMessages);
      const before=await saves();
      await expect.poll(async()=>{if(await saves()===before)await press('save');return saves();},{timeout:8000}).toBeGreaterThan(before);
      expect((await room()).rotation[1]).toBeCloseTo(angle,5);
    };
    await check(Math.PI/180);
    await press('undo');await check(0);
    await press('redo');await check(Math.PI/180);
    await press('exit');
    await expect(main.getByRole('button',{name:'Enter VR editing',exact:true})).toBeVisible();
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    expect((await room()).rotation[1]).toBeCloseTo(Math.PI/180,5);
    step('Controller pitch persisted in Workshop through native Save, Undo, Redo and restart');
  }
  if(process.env.SPARK_LIFECYCLE_TOOL_ACCESS==='1'){
    if(!launchOnly)throw Error('Tool acceptance uses the existing launch-only fixture');
    const {nativeToolAccess}=await import('./native-responsive-layout.mjs');
    await nativeToolAccess({page:main,root,invoke,report,step});
  }
  if(process.env.SPARK_LIFECYCLE_WORKBENCH_WIDTHS==='1'){
    if(!launchOnly||!inputInfo)throw Error('Workbench width acceptance needs launch-only mode and an owned source map');
    const {nativeWorkbenchWidths}=await import('./native-responsive-layout.mjs');
    await nativeWorkbenchWidths({page:main,root,invoke,report,step,baseline:process.env.SPARK_LIFECYCLE_LAYOUT_BASELINE==='1',mapFile:path.resolve(nativeMap),comparisonFile:process.env.SPARK_LIFECYCLE_COMPARE_MAP,buildOnly:process.env.SPARK_LIFECYCLE_BUILD_WIDTHS==='1'});
  }
  if(process.env.SPARK_LIFECYCLE_RESPONSIVE==='1'){if(!launchOnly)throw Error('Responsive layout acceptance uses the existing launch-only fixture');const {nativeResponsiveLayout}=await import('./native-responsive-layout.mjs');await nativeResponsiveLayout({page:main,root,invoke,report,step,baseline:process.env.SPARK_LIFECYCLE_LAYOUT_BASELINE==='1'});}
  if (process.env.SPARK_LIFECYCLE_SHAPE_PAINT === '1') {
    if (!launchOnly) throw Error('Shape and paint acceptance uses the isolated launch-only fixture');
    const nativeKit=process.env.SPARK_WARTHOG_NATIVE_KIT;
    if(nativeKit&&(!nativeMap||!invaderDirectory||!process.env.SPARK_WARTHOG_BLENDER))
      throw Error('Native Workshop proof needs the Warthog map, H1A Kit, Invader and Blender');
    const expectedProfile = !nativeKit || process.env.SPARK_WARTHOG_BOX_PLOW === '1' ? 'box-plow' : 'moldboard';
    const expectedWidth=nativeKit?'1.03':'3';
    const expectedCurl=nativeKit?'80':'65';
    const expectedHeight=nativeKit?'0.65':'0.72';
    let opened=null,vehicle=null;
    if(nativeKit){
      [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});
      vehicle=opened.inspection.tags.find(tag=>tag.class==='vehi'&&tag.path.toLowerCase().endsWith('the undead demolisher'));
      expect(vehicle).toBeTruthy();
      await main.reload();await chooseTool(main,'Map library');
      await main.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    }else await createMultiplayerMap(main, 'Native shape and paint', 'haloCustomEdition');
    await chooseTool(main, 'Asset workshop');
    const toggle = main.getByRole('button', { name: 'Shape & paint', exact: true, includeHidden: true });
    await revealPagedControl(toggle);
    await toggle.click();
    const editor = main.getByRole('region', { name: 'Shape and paint' });
    const mesh = editor.getByRole('combobox', { name: 'Mesh' });
    await expect(mesh).toHaveValue('plow');
    const profile = editor.getByRole('combobox', { name: 'Blade profile', exact: true });
    await expect(profile).toHaveValue('moldboard');
    await profile.selectOption('v');
    await profile.selectOption(expectedProfile);
    const scoop = editor.getByRole('spinbutton', { name: 'Blade curl (%)', exact: true });
    await scoop.fill(expectedCurl);
    await scoop.press('Tab');
    const width = editor.getByRole('spinbutton', { name: 'Width', exact: true });
    await width.fill(expectedWidth);
    await width.press('Tab');
    const height=editor.getByRole('spinbutton',{name:'Height',exact:true});
    await height.fill(expectedHeight);
    await height.press('Tab');
    await editor.getByRole('button', { name: 'Paint mesh', exact: true }).click();
    const canvas = editor.locator('canvas');
    const undo = editor.getByRole('button', { name: 'Undo paint', exact: true });
    const redo = editor.getByRole('button', { name: 'Redo paint', exact: true });
    await expect(redo).toBeDisabled();
    async function paintBlade(){
      await canvas.scrollIntoViewIfNeeded();
      await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const box=await canvas.boundingBox();
      // The projection can differ after collapsing the workspace or changing
      // the blade aspect ratio. Try several visible pixels around the model center.
      for(const [x,y] of [[.5,.5],[.5,.56],[.45,.52],[.55,.48],[.5,.43]]){
        await canvas.click({position:{x:box.width*x,y:box.height*y}});
        if(await undo.isEnabled())break;
      }
      await expect(undo).toBeEnabled({timeout:3000});
    }
    const brush=editor.getByRole('combobox',{name:'Brush',exact:true});
    await expect(brush).toHaveValue('circle');
    await paintBlade();
    await main.screenshot({ path: path.join(root, 'native-painted-plow.png') });
    await main.getByRole('button', { name: 'Close shape & paint', exact: true }).click();
    await expect(canvas).toHaveCount(0);
    await toggle.click();
    await expect(width).toHaveValue(expectedWidth);
    await expect(profile).toHaveValue(expectedProfile);
    await expect(scoop).toHaveValue(expectedCurl);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(undo).toBeDisabled();
    await redo.click();
    await expect(redo).toBeDisabled();
    await undo.click();
    await expect(redo).toBeEnabled();
    if (process.env.SPARK_WARTHOG_TEXTURE_REPLACEMENT === '1') {
      const texture = await main.evaluate(() => {
        const image = document.createElement('canvas');
        image.width = 32;
        image.height = 32;
        const context = image.getContext('2d');
        context.fillStyle = '#526f92';
        context.fillRect(0, 0, 32, 32);
        return image.toDataURL('image/png').split(',')[1];
      });
      const input = editor.getByLabel('Replace base texture', { exact: true });
      const replacement = { name: 'base.png', mimeType: 'image/png', buffer: Buffer.from(texture, 'base64') };
      await input.setInputFiles(replacement);
      await expect(editor.getByRole('status')).toHaveText('Texture applied to the preview.');
      await expect(redo).toBeDisabled();
      await expect(undo).toBeEnabled();
      await undo.click();
      await expect(undo).toBeDisabled();
      await redo.click();
      await expect(redo).toBeDisabled();
      await expect(undo).toBeEnabled();
      const collision = editor.getByRole('button', { name: 'Collision preview', exact: true });
      await collision.click();
      await expect(collision).toHaveAttribute('aria-pressed', 'true');
      await editor.getByRole('button', { name: 'Paint mesh', exact: true }).click();
      await expect(collision).toHaveAttribute('aria-pressed', 'false');
    }
    const editSurface = process.env.SPARK_WARTHOG_MATERIAL_COLLISION === '1';
    if (editSurface) {
      await editor.getByRole('combobox',{name:'Surface material',exact:true}).selectOption('metal_thin');
      await editor.getByRole('button',{name:'Collision preview',exact:true}).click();
      const thickness=editor.getByRole('spinbutton',{name:'Collision thickness',exact:true});
      await thickness.fill('.24');
      await thickness.press('Tab');
      await editor.getByRole('button',{name:'Paint mesh',exact:true}).click();
    }
    await brush.selectOption('block');
    await paintBlade();
    await expect(redo).toBeDisabled();
    await brush.selectOption('circle');
    await paintBlade();
    if(vehicle){
      await editor.getByText('Mount part',{exact:true}).click();
      await editor.getByRole('combobox',{name:'Mount to',exact:true}).selectOption(String(vehicle.id));
      await editor.getByRole('button',{name:'Fit to Warthog',exact:true}).click();
      await expect(profile).toHaveValue(expectedProfile);
      await expect(editor.getByRole('spinbutton',{name:'Mount X',exact:true})).toHaveValue('1.098');
    }
    const apply = editor.getByRole('button', { name: 'Apply shape & paint', exact: true });
    await apply.click();
    await expect(editor.getByText('Save the project to keep the applied draft.')).toBeVisible();
    await main.keyboard.press('Control+z');
    await expect(width).toHaveValue('2.5');
    await main.keyboard.press('Control+y');
    await expect(width).toHaveValue(expectedWidth);
    await main.keyboard.press('Control+s');
    await expect(main.getByRole('button',{name:'Saved',exact:true}).first()).toBeVisible();
    const entry=(await invoke(main,'bootstrap')).entries.find(entry=>opened?entry.id===opened.project.id:entry.title==='Native shape and paint');
    expect(entry).toBeTruthy();
    const saved=(await invoke(main,'open_project',{id:entry.id})).project.shapeDraft;
    if (editSurface) expect(saved).toMatchObject({material:'metal_thin',collisionThickness:.24});
    const dimensions=[.22,Number(expectedWidth),Number(expectedHeight)];
    expect(saved).toMatchObject({shape:'plow',profile:expectedProfile,curl:Number(expectedCurl),sweep:expectedProfile==='box-plow'?60:0,dimensions});
    if(vehicle)expect(saved.vehicleMount).toEqual({sourceSha256:opened.inspection.sha256,vehicleTagId:vehicle.id,vehiclePath:vehicle.path,position:[1.098,0,.127]});
    const painted=await main.evaluate(async url=>{
      const image=new Image();image.src=url;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,512,512).data;
      return {
        brush:pixels.some((red,index)=>index%4===0&&red>pixels[index+1]+20),
        restoredBase:pixels.some((red,i)=>i%4===0&&red===82&&pixels[i+1]===111&&pixels[i+2]===146),
      };
    },saved.paintPng);
    expect(painted.brush).toBe(true);
    if(process.env.SPARK_WARTHOG_TEXTURE_REPLACEMENT==='1')expect(painted.restoredBase).toBe(true);
    const priorPid=child.pid;
    for(const page of [...pages()].reverse())if(!page.isClosed())await close(page,'save');
    await waitForQaExit(child);await browser.close();await launchNative();
    expect(child.pid).not.toBe(priorPid);
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+entry.id+'"]').click();
    await chooseTool(main,'Asset workshop');
    const reopened=main.getByRole('region',{name:'Shape and paint'});
    await expect(reopened.getByRole('combobox',{name:'Blade profile',exact:true})).toHaveValue(expectedProfile);
    await expect(reopened.getByRole('spinbutton',{name:'Width',exact:true})).toHaveValue(expectedWidth);
    if (editSurface) {
      await expect(reopened.getByRole('combobox',{name:'Surface material',exact:true})).toHaveValue('metal_thin');
      const collision=reopened.getByRole('button',{name:'Collision preview',exact:true});
      await collision.click();
      await expect(reopened.getByRole('spinbutton',{name:'Collision thickness',exact:true})).toHaveValue('0.24');
      await collision.click();
    }
    await expect(reopened.getByRole('spinbutton',{name:'Blade curl (%)',exact:true})).toHaveValue(expectedCurl);
    await reopened.getByRole('button',{name:'Apply shape & paint',exact:true}).click();
    await expect(reopened.getByRole('status')).toHaveText('This shape and paint are already in the project.');
    expect((await invoke(main,'open_project',{id:entry.id})).project.shapeDraft).toEqual(saved);
    report.shapePaint = { shape: 'plow', profile: expectedProfile, curl: Number(expectedCurl), width: Number(expectedWidth), pointerPaint: true, brushes:['circle','block'], retainedOnCollapse: true, undo: true, projectUndoRedo:true, savedPaint:true, fullProcessRestart:true };
    step('Shaped and painted the plow, undid and redid the project draft, then restored the same paint after a native app restart', report.shapePaint);
    if(nativeKit){
      let editedVehicleRule;
      if (process.env.SPARK_WARTHOG_SPAWN_REVIEW === '1') {
        const {inspection} = await invoke(main,'open_project',{id:entry.id});
        const scenario = inspection.tags.find(tag=>tag.class==='scnr'&&tag.path===inspection.scenarioPath);
        const rule = scenario.fields.find(field=>field.key.startsWith('vehicle-spawn-flags-')&&/undead demolisher/i.test(field.label));
        expect(rule.value & 0x0101).toBe(0x0100);
        editedVehicleRule = {tagId:scenario.id,fieldKey:rule.key,value:rule.value | 1};
        await chooseTool(main,'Tag editor');
        await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scnr');
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(scenario.path);
        await main.locator('.tag-row').click();
        const placement = main.getByRole('group',{name:'Multiplayer vehicle placement'});
        await placement.getByRole('combobox',{name:'Vehicle placement'}).selectOption(rule.key);
        await placement.getByRole('checkbox',{name:'Slayer default',exact:true}).check();
        await main.keyboard.press('Control+s');
        await expect.poll(async()=> (await invoke(main,'open_project',{id:entry.id})).project.tagEdits).toEqual([editedVehicleRule]);
        step('Edited a reviewed vehicle placement alongside the saved plow');
      }
      const projectFile=path.resolve(entry.projectPath);
      const relative=path.relative(path.join(root,'library'),projectFile);
      if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Saved Workshop draft escaped its isolated library');
      const projectBytes=await fs.readFile(projectFile);
      const projectSha256=crypto.createHash('sha256').update(projectBytes).digest('hex');
      expect(JSON.parse(projectBytes).shapeDraft).toEqual(saved);
      const paintSha256=crypto.createHash('sha256').update(Buffer.from(saved.paintPng.split(',')[1],'base64')).digest('hex');
      let receipt;
      if(process.env.SPARK_WARTHOG_APP_BUILD==='1'){
        const {settings}=await invoke(main,'bootstrap');
        await invoke(main,'save_settings',{settings:{...settings,hekDirectory:path.dirname(nativeKit),hekFlavor:'h1aEk',invaderDirectory}});
        const before=(await invoke(main,'open_project',{id:entry.id})).project.builds.map(build=>build.id);
        await chooseTool(main,'Build & playtest');
        const button=main.getByRole('button',{name:'Build vehicle attachment',exact:true});
        const checks=await invoke(main,'compatibility',{id:entry.id});
        expect(checks.blockers).toEqual([]);
        await button.click();
        await expect.poll(async()=>{
          const boot=await invoke(main,'bootstrap');
          const failed=boot.logs.filter(log=>log.projectId===entry.id&&log.phase==='failed').at(-1);
          if(failed)throw Error(failed.message);
          return (await invoke(main,'open_project',{id:entry.id})).project.builds
            .some(build=>!before.includes(build.id)&&build.status==='validated');
        },{timeout:120000}).toBe(true);
        const build=(await invoke(main,'open_project',{id:entry.id})).project.builds.find(item=>!before.includes(item.id)&&item.status==='validated');
        const output=path.resolve(build.output);
        expect(path.relative(path.join(root,'library','jobs'),output)).not.toMatch(/^\.\./);
        expect(path.basename(path.dirname(output))).toBe('output');
        const jobFolder=path.dirname(path.dirname(output));
        receipt=JSON.parse(await fs.readFile(path.join(jobFolder,'vehicle-attachment.json'),'utf8'));
        expect(receipt.privateMap.sha256).toBe(build.sha256);
        expect(crypto.createHash('sha256').update(await fs.readFile(output)).digest('hex')).toBe(build.sha256);
        const snap=path.join(jobFolder,'receipt.json');
        expect(JSON.parse(await fs.readFile(snap,'utf8')).id).toBe(build.id);
        const artifact=await invoke(main,'open_built_map',{projectId:entry.id,buildId:build.id});
        expect(artifact.inspection.sha256).toBe(build.sha256);
        if (editedVehicleRule) {
          const scenario = artifact.inspection.tags.find(tag=>tag.class==='scnr'&&tag.path===artifact.inspection.scenarioPath);
          expect(scenario.fields.find(field=>field.key===editedVehicleRule.fieldKey)?.value).toBe(editedVehicleRule.value);
          step('Read back the edited Slayer default and retained allowed flag in the rebuilt cache');
        }
        step('Built the reviewed Warthog attachment using Spark’s normal Build button and recorded the isolated native cache');
        if (process.env.SPARK_WARTHOG_FORERUNNER_ROOT) {
          const rootRuntime = path.resolve(process.env.SPARK_WARTHOG_FORERUNNER_ROOT);
          const executable = path.join(rootRuntime, 'halo.exe');
          const expectedExecutableSha256 = crypto.createHash('sha256').update(await fs.readFile(executable)).digest('hex');
          const registration = {id:'native-vehicle-forerunner',runtimeId:'openCe',root:rootRuntime,executable,dataRoot:rootRuntime,version:'Forerunner'};
          await invoke(main, 'register_runtime', { registration });
          const discovery = await invoke(main, 'inspect_companion_runtime', {registrationId:registration.id,expectedExecutableSha256});
          await invoke(main, 'register_runtime', {registration:{...registration,reviewedCompanion:{
            executableSha256:discovery.executableSha256,dependencySha256:discovery.dependencySha256,capabilities:discovery.capabilities,
          }}});
          await main.evaluate(()=>window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed')));
          const controls = main.getByRole('region',{name:'Forerunner vehicle playtest'});
          await controls.getByRole('button',{name:'Open private vehicle test'}).click({timeout:30000});
          await expect.poll(async()=> (await invoke(main,'runtime_rebuild_status'))?.phase,{timeout:30000}).toBe('awaitingMapSelection');
          const session = await invoke(main,'runtime_rebuild_status');
          expect(session.vehicleTest).toBe(true);
          expect(session.compiledSha256).toBe(build.sha256);
          expect(session.gameSha256).toBeNull();
          const stages = path.join(root,'library','runtime-playtests');
          const candidates = (await fs.readdir(stages, {withFileTypes:true})).filter(entry=>entry.isDirectory());
          expect(candidates).toHaveLength(1);
          const ownedStage = candidates[0].name;
          const staged = path.join(stages,ownedStage,'data','mcc_maps',session.stagedMap+'.map');
          expect(crypto.createHash('sha256').update(await fs.readFile(staged)).digest('hex')).toBe(build.sha256);
          const mode = JSON.parse(await fs.readFile(staged.replace(/\.map$/,'.spark-mode.json'),'utf8'));
          expect(mode).toMatchObject({mode:'zombieSurvival',cacheSha256:build.sha256,fileName:path.basename(staged),cacheVersion:13,scenarioType:1,requiredResourceBanks:[],runtimeSettings:{'network.firefight_encounter':false}});
          for (const bank of ['bitmaps.map','sounds.map','loc.map']) {
            expect(await fs.stat(path.join(stages,ownedStage,'data','maps_ce',bank)).then(()=>true,()=>false)).toBe(false);
          }
          if (process.env.SPARK_WARTHOG_GAME_REVIEW === '1') {
            console.log(JSON.stringify({vehicleGameReview:{pid:session.processId,map:session.stagedMap,sha256:build.sha256}}));
            // Let the reviewer use the normal game menus and quit the owned engine.
            // The deadline also covers a stalled window or unavailable input.
            await expect.poll(async()=> {
              const current = await invoke(main,'runtime_rebuild_status');
              if (current?.phase === 'failed') throw Error(current.error || 'Private game exited unexpectedly');
              return current?.phase;
            }, {timeout:600000, intervals:[2000]}).toBe('stopped');
          } else {
            await controls.getByRole('button',{name:'Stop playtest'}).click();
          }
          await expect.poll(async()=> (await invoke(main,'runtime_rebuild_status'))?.phase,{timeout:30000}).toBe('stopped');
          expect(await fs.stat(path.join(stages,ownedStage)).then(()=>true,()=>false)).toBe(false);
          step('Opened and stopped the private Forerunner test using the exact new MCC vehicle cache');
        }
      }else{
        const {stdout}=await runOwned(process.execPath,['scripts/test-warthog-plow-native.mjs',nativeMap,nativeKit,invaderDirectory],{
          timeout:120000,maxBuffer:1024**2,windowsHide:true,env:{...process.env,
            SPARK_WARTHOG_SHAPE_PROJECT:projectFile,SPARK_WARTHOG_PRIVATE_MAP:'1'}
        });
        receipt=stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line)).find(row=>row.privateMap);
      }
      expect(receipt.shapeDraft).toMatchObject({id:saved.id,vehicleMount:saved.vehicleMount});
      if(process.env.SPARK_WARTHOG_APP_BUILD!=='1')expect(receipt.shapeDraft.savedProjectSha256).toBe(projectSha256);
      expect(receipt.mountCentimeters).toHaveLength(3);
      for (const [axis, position] of saved.vehicleMount.position.entries()) {
        expect(receipt.mountCentimeters[axis]).toBeCloseTo(position * 100, 9);
      }
      expect(receipt.bladeDimensions).toEqual(dimensions);
      expect(receipt.curl).toBe(saved.curl);
      expect(receipt.sweep).toBe(saved.sweep);
      expect(receipt.paint.sha256).toBe(paintSha256);
      if (editSurface) {
        expect(receipt.paint.materialType).toBe('metal_thin');
        expect(receipt.collisionThickness).toBe(.24);
      }
      expect(receipt.collision.warnings).toEqual([]);
      expect(receipt.privateMap.crcMismatch).toBe(0);
      report.shapePaint.native={projectSha256,paintSha256,cacheSha256:receipt.privateMap.sha256,hull:receipt.collision.hullSurfaces};
      step('Compiled the actual saved Workshop dimensions and paint into a private MCC Warthog cache',report.shapePaint.native);
      console.log(JSON.stringify(report.shapePaint.native));

    }
  }
  if(process.env.SPARK_WEAPON_APP_BUILD==='1') {
    const nativeKit=process.env.SPARK_WARTHOG_NATIVE_KIT;
    if(!launchOnly||!nativeKit||!nativeMap||!invaderDirectory)throw Error('The native pistol check needs an isolated owned MCC map and its tools');
    const [opened]=await invoke(main,'import_paths',{paths:[path.resolve(nativeMap)]});
    const id=opened.project.id;
    const pistol=opened.inspection.tags.find(tag=>tag.class==='weap'&&tag.path.toLowerCase().endsWith('\\pistol'));
    expect(pistol).toBeTruthy();
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    await chooseTool(main,'Asset workshop');
    const toggle=main.getByRole('button',{name:'Shape & paint',exact:true,includeHidden:true});
    await revealPagedControl(toggle);
    await toggle.click();
    const editor=main.getByRole('region',{name:'Shape and paint'});
    await editor.getByRole('combobox',{name:'Mesh',exact:true}).selectOption('box');
    for(const [axis,value] of [['Depth','.08'],['Width','.08'],['Height','.06']]) {
      const input=editor.getByRole('spinbutton',{name:axis,exact:true});
      await input.fill(value);
      await input.press('Tab');
    }
    await editor.getByRole('button',{name:'Paint mesh',exact:true}).click();
    await editor.getByRole('combobox',{name:'Brush',exact:true}).selectOption('block');
    const canvas=editor.locator('canvas');
    await canvas.scrollIntoViewIfNeeded();
    await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const box=await canvas.boundingBox();
    const undo=editor.getByRole('button',{name:'Undo paint',exact:true});
    await expect.poll(async()=>{
      await canvas.click({position:{x:box.width/2,y:box.height/2}});
      return undo.isEnabled();
    },{timeout:15000,intervals:[250,500,1000]}).toBe(true);
    await editor.getByText('Mount part',{exact:true}).click();
    await editor.getByRole('combobox',{name:'Mount to',exact:true}).selectOption(String(pistol.id));
    for(const [axis,value] of [['Mount X','.16'],['Mount Z','.11']]) {
      const input=editor.getByRole('spinbutton',{name:axis,exact:true});
      await input.fill(value);
      await input.press('Tab');
    }
    await editor.getByRole('checkbox',{name:'Include first-person model'}).check();
    const weaponPreview=editor.getByRole('combobox',{name:'Weapon preview',exact:true});
    await expect(weaponPreview).toHaveValue('firstPerson');
    for(const [axis,value] of [['Mount X','.21'],['Mount Z','.08']]){
      const input=editor.getByRole('spinbutton',{name:axis,exact:true});
      await input.fill(value);
      await input.press('Tab');
    }
    await weaponPreview.selectOption('world');
    await expect(editor.getByRole('spinbutton',{name:'Mount X',exact:true})).toHaveValue('0.16');
    await editor.getByRole('button',{name:'Apply shape & paint',exact:true}).click();
    await main.keyboard.press('Control+s');
    await expect.poll(async()=> (await invoke(main,'open_project',{id})).project.shapeDraft?.vehicleMount?.firstPersonPosition).toEqual([.21,0,.08]);
    const saved=(await invoke(main,'open_project',{id})).project;
    await main.reload();
    await chooseTool(main,'Map library');
    await main.locator('.map-card[data-project-id="'+id+'"]').click();
    expect((await invoke(main,'open_project',{id})).project.shapeDraft).toEqual(saved.shapeDraft);
    const {settings}=await invoke(main,'bootstrap');
    await invoke(main,'save_settings',{settings:{...settings,hekDirectory:path.dirname(nativeKit),hekFlavor:'h1aEk',invaderDirectory}});
    await chooseTool(main,'Build & playtest');
    expect((await invoke(main,'compatibility',{id})).blockers).toEqual([]);
    await main.getByRole('button',{name:'Build weapon attachment',exact:true}).click();
    await expect.poll(async()=>{
      const boot=await invoke(main,'bootstrap');
      const failed=boot.logs.filter(log=>log.projectId===id&&log.phase==='failed').at(-1);
      if(failed)throw Error(failed.message);
      return (await invoke(main,'open_project',{id})).project.builds.some(build=>build.status==='validated');
    },{timeout:120000}).toBe(true);
    const weapon=(await invoke(main,'open_project',{id})).project.builds.find(build=>build.status==='validated');
    const receipt=JSON.parse(await fs.readFile(path.join(path.dirname(path.dirname(weapon.output)),'vehicle-attachment.json'),'utf8'));
    expect(receipt.shapeDraft.vehicleMount).toEqual(saved.shapeDraft.vehicleMount);
    expect(receipt.firstPerson.proof.length).toBeGreaterThan(0);
    expect(receipt.firstPerson.proof.every(lod=>lod.matchedBlade===12&&lod.rigIdentical&&lod.markersIdentical)).toBe(true);
    expect(receipt.privateMap.sha256).toBe(weapon.sha256);
    expect(receipt.privateMap.crcMismatch).toBe(0);
    expect((await invoke(main,'open_built_map',{projectId:id,buildId:weapon.id})).inspection.sha256).toBe(weapon.sha256);
    step('Painted a box on the pistol, saved independent world and first-person positions, and reopened the verified native cache',{sha256:weapon.sha256});
  }
  if(process.env.SPARK_LIFECYCLE_SETUP_FLAVORS==='1'){
    if(!launchOnly)throw Error('Setup flavor acceptance uses the existing launch-only fixture');
    const {nativeOpenCeFlavorSetup}=await import('./native-responsive-layout.mjs');await nativeOpenCeFlavorSetup({page:main,root,invoke,report,step});
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();const {openNativeHaloChoice}=await import('./native-responsive-layout.mjs');
    const flavor=await openNativeHaloChoice(main);await revealPagedControl(flavor);await expect(flavor).toHaveValue('profile:'+report.setupFlavors.selectedRegistrationId);
    expect((await invoke(main,'bootstrap')).settings.preferredHalo).toBe('openCe');report.setupFlavors.fullApplicationRestartPreservedSelection=true;
    step('Native OpenCE flavor and chosen runtime survive actual application close and restart');
  }
  if(process.env.SPARK_LIFECYCLE_STUDIO_POPUP_REVIEW==='1'){
    if(!launchOnly)throw Error('Studio popup review uses the existing isolated launch-only fixture');
    const {nativeStudioPopupReview}=await import('./native-responsive-layout.mjs');await nativeStudioPopupReview({page:main,root,report,step});
  }
  if(process.env.SPARK_LIFECYCLE_SEAM_ROUTES==='1'){
    if(!launchOnly||!process.env.SPARK_LIFECYCLE_SEAM_BASE||!process.env.SPARK_LIFECYCLE_SEAM_DONOR||!invaderDirectory)throw Error('Seam control acceptance requires launch-only mode and two explicit owned sources');
    const {nativeSeamRouteControls}=await import('./native-responsive-layout.mjs');
    const saved=await nativeSeamRouteControls({page:main,root,invoke,report,step,run:runOwned,invader:path.resolve(invaderDirectory),baseFile:path.resolve(process.env.SPARK_LIFECYCLE_SEAM_BASE),donorFile:path.resolve(process.env.SPARK_LIFECYCLE_SEAM_DONOR)});
    for(const view of [...pages()].reverse())if(!view.isClosed())await close(view,'save');
    await waitForQaExit(child);await browser.close();await launchNative();
    const reopened=await invoke(main,'open_project',{id:saved.id});expect(reopened.project.bspAssembly).toEqual(saved.bspAssembly);expect(reopened.project.source).toEqual(saved.source);
    report.seamRoutes.fullProcessRestart=true;step('Three-route source metadata and exact source identity survive a full native process restart');
  }
  if(memoryAcceptance){expect(boot.memoryFirst).toBe(true);expect(boot.settings.watchSharedMccInbox).toBe(false);await nativeMemoryLifecycle();}
  if(geometryOnly){
    const {nativeGeometryRoundTrip}=await import('./native-geometry-roundtrip.mjs');
    await nativeGeometryRoundTrip({main,root,invoke,expect,report,step,invaderDirectory,run:runOwned});
  }
  if(logicOnly&&crossRuntime){
    const {nativeCrossRuntimeAssetRoundTrip}=await import('./native-logic-roundtrip.mjs');
    report.crossRuntime={stage:'starting real cross-runtime UI workflow',pairs:[],mockedIpc:false,gameplayVerified:false};
    if(process.env.SPARK_QA_MEGAWORLD_ONLY==='1'&&(!process.env.SPARK_QA_MEGAWORLD_BASE||!process.env.SPARK_QA_MEGAWORLD_DONOR))throw Error('Select the two owned MegaWorld source maps');
    if(process.env.SPARK_QA_MEGAWORLD_ONLY!=='1'){
    const donors=[process.env.SPARK_LOGIC_CE_SCENERY,process.env.SPARK_LOGIC_CE_VEHICLE];if(!donors.every(Boolean))throw Error('Select two owned CE donor caches');
    await nativeCrossRuntimeAssetRoundTrip({page:main,root,kit:path.resolve(process.env.SPARK_LOGIC_KIT),tags:path.resolve(process.env.SPARK_LOGIC_TAGS),invader:path.resolve(invaderDirectory),cache:path.resolve(nativeMap),donors:donors.map(value=>path.resolve(value)),call:(command,args)=>invoke(main,command,args),receipt:report.crossRuntime,expect,run:runOwned,retain:finishStorage.retain,reviewControl:process.env.SPARK_LOGIC_GAME_REVIEW==='1'?(id,record)=>reviewNativeScene(id,'control',true,record):undefined});
    step('Two real CE donor asset classes drag into separate MCC authoring documents and compile independently');
    }
    if(process.env.SPARK_QA_MEGAWORLD_BASE&&process.env.SPARK_QA_MEGAWORLD_DONOR){
      report.megaWorldCreation={};const {nativeMegaWorldCreation}=await import('./native-logic-roundtrip.mjs');
      main=await nativeMegaWorldCreation({page:main,call:(command,args)=>invoke(main,command,args),receipt:report.megaWorldCreation,expect,root,run:runOwned,invader:path.resolve(invaderDirectory),baseFile:process.env.SPARK_QA_MEGAWORLD_BASE,donorFile:process.env.SPARK_QA_MEGAWORLD_DONOR});
      step('File/New creates an independent native two-source world, then Save and reopen retain its plan');
      if(process.env.SPARK_QA_MEGAWORLD_AUTHORED==='1'){
        if(process.env.SPARK_QA_MEGAWORLD_TARGET!=='chupathingyCe')throw Error('Authored connected native scenario acceptance requires the explicit CE/Chupathingy target');
        const id=report.megaWorldCreation.projectId,initial=(await invoke(main,'open_project',{id})).project;
        const source=initial.scene.find(object=>object.kind==='Player spawn');expect(source).toBeTruthy();
        await chooseTool(main,'Level editor');await openDrawer(main,'Objects');
        const objects=main.getByRole('region',{name:'Objects panel',exact:true});await objects.getByLabel('Search scene objects',{exact:true}).fill(source.name);
        await objects.getByRole('button',{name:source.name,exact:true}).click();await openDrawer(main,'Inspector');
        const field=main.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('spinbutton',{name:'Position X',exact:true});await revealPagedControl(field);
        const expected=source.position.map((value,index)=>index===0?value+.25:value);await field.fill(String(expected[0]));await field.press('Tab');
        const current=async()=>{const value=await state(main,id);return value.project.scene.find(object=>object.id===source.id);};
        await expect.poll(async()=>(await current()).position).toEqual(expected);
        await main.keyboard.press('Control+z');await expect.poll(async()=>(await current()).position).toEqual(source.position);
        await main.keyboard.press('Control+y');await expect.poll(async()=>(await current()).position).toEqual(expected);
        await main.getByLabel('File menu',{exact:true}).click();await main.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();
        await expect.poll(async()=>(await state(main,id)).history.head.dirty).toBe(false);
        const saved=(await invoke(main,'open_project',{id})).project;expect(saved.scene.find(row=>row.id===source.id).position).toEqual(expected);
        report.megaWorldCreation.authoredScenario={id:source.id,name:source.name,before:source.position,expected,rotation:source.rotation,actualInspector:true,undoRedoImmediateSave:true,compiledReadback:false,gameplayAccepted:false};
        await main.screenshot({path:path.join(root,'megaworld-authored-spawn.png')});
        step('Existing Player start moves through actual Objects/Inspector, Undo/Redo and Save controls in the connected world');
      }
      if(process.env.SPARK_QA_MEGAWORLD_IMPORTS==='1'){
        if(process.env.SPARK_QA_MEGAWORLD_TARGET!=='chupathingyCe')throw Error('Connected scenery acceptance requires its explicit native CE target');
        const {nativeConnectedSceneryRoundTrip}=await import('./native-logic-roundtrip.mjs');
        await nativeConnectedSceneryRoundTrip({page:main,call:(command,args)=>invoke(main,command,args),root,receipt:report.megaWorldCreation,expect});
        step('Actual native thumbnail drag, scenery transform, copy/paste, one-action Undo/Redo and Save in the connected world');
      }
    }

    const pid=child.pid;
    for(const view of [...pages()].reverse())if(!view.isClosed())await close(view,'save');
    await waitForQaExit(child);await browser.close();await launchNative();
    for(const pair of report.crossRuntime.pairs){const reopened=await invoke(main,'open_project',{id:pair.targetProjectId}),history=await state(main,pair.targetProjectId);
      expect(reopened.project.quickForge).toEqual(pair.savedProject.quickForge);expect(reopened.project.scene).toEqual(pair.savedProject.scene);expect(reopened.project.nativeAssetImports).toEqual(pair.savedProject.nativeAssetImports);expect(history.history.head).toEqual(pair.savedHistory.head);
      pair.fullProcessRestart={stoppedPid:pid,restartedPid:child.pid,sourceImportsAndUndoPreserved:true};delete pair.savedProject;delete pair.savedHistory;
    }
    if(report.crossRuntime.pairs.length){
    step('Both cross-runtime destinations survive full process restart with native dependencies and the same Undo head');
    const projectId=report.crossRuntime.pairs[0].targetProjectId;
    await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${projectId}"]`).click();
    await expect(main.locator(`.map-tab[data-map-tab-id="${projectId}"] [role="tab"]`)).toHaveAttribute('aria-selected','true');
    if(await main.locator('.gs-workspace-shell').getAttribute('data-workspace')!=='level')await chooseTool(main,'Level editor');
    const fileBounds=await main.getByLabel('File menu',{exact:true}).boundingBox(),toolsButtonBounds=await main.getByLabel('More workspace drawers',{exact:true}).boundingBox();
    const maps=await main.getByLabel('Choose open map',{exact:true}).boundingBox(),tabs=await main.getByRole('tablist',{name:'Open maps',exact:true}).boundingBox();expect(maps.x+maps.width).toBeLessThanOrEqual(tabs.x+1);expect(fileBounds.x+fileBounds.width).toBeLessThanOrEqual(toolsButtonBounds.x+1);expect(toolsButtonBounds.x+toolsButtonBounds.width).toBeLessThanOrEqual(maps.x+1);
    await main.getByLabel('More workspace drawers',{exact:true}).click();const tools=main.getByRole('menu',{name:'Workspace drawers',exact:true});await expect(tools).toBeVisible();
    const toolBounds=await tools.boundingBox();expect(toolBounds.height).toBeLessThan(430);expect(toolBounds.width).toBeLessThanOrEqual(322);expect(toolBounds.x).toBeGreaterThanOrEqual(7);
    await tools.screenshot({path:path.join(root,'runtime-catalog-tools.png')});
    await main.keyboard.press('Escape');await main.getByLabel('File menu',{exact:true}).click();const fileMenu=main.getByRole('menu',{name:'File commands',exact:true});await expect(fileMenu.getByRole('menuitem',{name:'Save',exact:true})).toBeEnabled();await fileMenu.screenshot({path:path.join(root,'runtime-catalog-file.png')});await fileMenu.getByRole('menuitem',{name:'Save As…',exact:true}).click();
    await expect(main.locator(`.smart-edit[data-smart-edit-project="${projectId}"]:visible`)).toHaveAttribute('open','');await chooseTool(main,'Level editor');await main.getByLabel('More workspace drawers',{exact:true}).click();
    const prior=new Set(pages()),head=(await state(main,projectId)).history.head;await tools.getByRole('menuitem',{name:'New workspace window',exact:true}).click();
    const extra=await nextPage(prior);await chooseTool(extra,'Learning center');await expect(main.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','level');expect((await state(main,projectId)).writable).toBe(true);expect((await state(main,projectId)).history.head).toEqual(head);await close(extra);
    report.crossRuntime.headerWorkflow={mapsBeforeTabs:true,toolsBounds:toolBounds,newIndependentWindow:true,originalNavigationAndUndoUnchanged:true};
    step('Compact Tools opens a real independent workspace without moving the original map or changing its Undo head');
    const worldId=report.crossRuntime.pairs[1].targetProjectId;await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${worldId}"]`).click();await chooseTool(main,'Build & playtest');
    await expect(main.getByText('Checking saved map dependencies…',{exact:true})).toHaveCount(0,{timeout:60000});
    const build=main.locator('.build-page'),breadcrumb=await main.locator('.editor-bar .breadcrumb').getByRole('button',{name:'Library',exact:true}).boundingBox(),monitor=await main.locator('.gs-spark-emblem').boundingBox();
    expect(breadcrumb.x).toBeGreaterThan(monitor.x+monitor.width+3);const buildBounds=await build.locator('.build-columns').boundingBox();expect(buildBounds.height).toBeLessThan(710);
    await expect(build.locator('.build-conversion > summary, .build-resources > summary')).toHaveCount(0);
    await main.screenshot({path:path.join(root,'runtime-catalog-build.png')});report.crossRuntime.buildWorkflow={compactBounds:buildBounds,breadcrumbClearOfMonitor:true,sourceAndHistoryDetailsExpandable:true};
    step('Native Build keeps its controls compact and the Library breadcrumb clear of the cached Monitor');
    const sourceId=report.crossRuntime.sourceProjectIds[0];await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${sourceId}"]`).click();await chooseTool(main,'Tag editor');
    await main.getByLabel('Filter tag class',{exact:true}).selectOption('scen');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill('scenery\\rocks\\boulder\\boulder');await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^boulder$/})}).click();
    await main.getByLabel('File menu',{exact:true}).click();await main.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Export tag + dependencies…',exact:true}).click();
    await expect.poll(async()=>{const rows=await invoke(main,'list_tag_exchanges');return rows.find(row=>row.sourceProjectId===sourceId&&row.requestedTag.replaceAll('\\','/').includes('scenery/rocks/boulder/boulder'))?.fileCount;},{timeout:120000}).toBe(5);
    report.crossRuntime.fileWorkflow={sourceAwareTagExtraction:true,tagFiles:5,nativeMapSaveAsPlanVisible:true,realFileSave:true,projectDescriptorDialogTested:false};
    for(const original of report.crossRuntime.originalInputs)expect(crypto.createHash('sha256').update(await fs.readFile(original.file)).digest('hex')).toBe(original.sha256);
    step('File saves the real document, opens its native Save As plan and extracts the selected source tag through Invader');
    }

  }
  if(logicOnly&&rebuildOnly){
    const {nativeLiveRebuild}=await import('./native-live-rebuild.mjs');report.liveRebuild={mockedIpc:false,humanGameplayAccepted:false};
    await nativeLiveRebuild({page:main,root,kit:process.env.SPARK_LOGIC_KIT,invader:invaderDirectory,cache:nativeMap,call:(command,args)=>invoke(main,command,args),receipt:report.liveRebuild,expect,run:runOwned,afterInitialCompile:process.env.SPARK_QA_DEDICATED_SERVER==='1'?async({compiled})=>{const {nativeDedicatedServer}=await import('./native-dedicated-server.mjs');await nativeDedicatedServer({page:main,root,call:(command,args)=>invoke(main,command,args),expect,receipt:report,compiled,trackProcess:child=>finishStorage.trackProcess(child),createScratch:name=>finishStorage.createScratch(name)});}:undefined});
    step(report.nativeDedicated?'Actual native CE authoring, Windows dedicated deployment, two independent game clients and typed restart/rollback':'Actual Chupathingy compiled playtest, source edit, Live Rebuild, failed-build preservation and stop',report.nativeDedicated??report.liveRebuild);
    const id=report.liveRebuild.projectId,before=(await invoke(main,'open_project',{id})).project;
    await close(main,'save');await waitForQaExit(child);await browser.close();await launchNative();
    const reopened=(await invoke(main,'open_project',{id})).project;
    expect(reopened.quickForge).toEqual(before.quickForge);expect(reopened.builds).toEqual(before.builds);
    expect(await invoke(main,'runtime_rebuild_status')).toBeNull();
    if(report.nativeDedicated){expect((await invoke(main,'community_server_installation')).installed).toBe(true);expect(await invoke(main,'community_server_status')).toBeNull();report.nativeDedicated.installationSurvivesAppRestart=true;report.nativeDedicated.noAutomaticServerRestart=true;}

    await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${id}"]`).click();
    if(report.nativeDedicated){await chooseTool(main,'Online');await main.getByRole('button',{name:'Host game',exact:true}).click();const host=main.getByRole('region',{name:'Private Chupathingy dedicated server',exact:true});await revealPagedControl(host.locator('summary').filter({hasText:'Local trial routing'}));await host.getByText('Local trial routing',{exact:true}).click();await expect(host.getByRole('textbox',{name:'Private trial client addresses',exact:true})).toHaveValue('127.0.0.3,127.0.0.4');report.nativeDedicated.routingSurvivesAppRestart=true;}
    await chooseTool(main,'Level editor');await openDrawer(main,'Game connection');
    const controls=main.getByRole('region',{name:'Chupathingy Live Rebuild',exact:true});
    await revealPagedControl(controls.getByRole('button',{name:'Start compiled playtest',exact:true,includeHidden:true}));
    await expect(controls.getByRole('button',{name:'Start compiled playtest',exact:true})).toBeEnabled();
    report.liveRebuild.savedSourceAndBuildHistorySurviveRestart=true;report.liveRebuild.sessionDoesNotRelaunchWithoutUserAction=true;
    step('Live Rebuild source and independent build history persist across actual application restart without restarting the game');
    // Keep only the exact accepted native cache until the parent exports it.
    // The rest of this test library remains disposable, including old builds.
    const expected=report.nativeDedicated?{gameBuildId:report.liveRebuild.firstBuild.build.id,gameSha256:report.liveRebuild.firstBuild.build.sha256}:report.liveRebuild.rebuiltSession;
    const accepted=before.builds.find(build=>build.id===expected.gameBuildId);
    expect(accepted.sha256).toBe(expected.gameSha256);
    expect(crypto.createHash('sha256').update(await fs.readFile(accepted.output)).digest('hex')).toBe(accepted.sha256);
    await finishStorage.retain(accepted.output,'One accepted Live Rebuild native cache for the bounded parent evidence export');


  }
  if(logicOnly&&!crossRuntime&&!rebuildOnly){
    const {nativeLogicRoundTrip}=await import('./native-logic-roundtrip.mjs');
    report.logicRoundTrip={appSha256:report.appSha256,sourceCacheSha256:crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex'),mockedIpc:false,gameplayVerified:false,externalGuiEdited:false};
    await nativeLogicRoundTrip({page:main,root,kit:path.resolve(process.env.SPARK_LOGIC_KIT??''),tags:path.resolve(process.env.SPARK_LOGIC_TAGS??''),invader:path.resolve(invaderDirectory),cache:path.resolve(nativeMap),call:(command,args)=>invoke(main,command,args),receipt:report.logicRoundTrip,expect,run:runOwned,verifyEditedAsset:process.env.SPARK_LOGIC_SEQUENCE!=='1',goldenTitle,reviewControl:process.env.SPARK_LOGIC_GAME_REVIEW==='1'?id=>reviewNativeScene(id,'control'):undefined});
    const visualSequence=process.env.SPARK_LOGIC_SEQUENCE==='1';
    step(visualSequence?'Visual sequence, manual source review, Save/reopen and native build':'Actual edited native asset import, door/trigger authoring, Undo/Save/reopen and native build',report.logicRoundTrip);
    if(!visualSequence&&!goldenTitle){
      const {nativeWorldMachineRoundTrip}=await import('./native-logic-roundtrip.mjs');report.worldMachineRoundTrip={};
      const nativeDonor=(await invoke(main,'open_project',{id:report.logicRoundTrip.projectId})).project.nativeAssetImports.find(binding=>binding.tagClass==='mach');
      expect(nativeDonor,'Use the validated edited-copy donor, not the source with pending tag edits').toBeTruthy();
      await nativeWorldMachineRoundTrip({page:main,root,cache:path.resolve(nativeMap),compiled:report.logicRoundTrip.nativeBuild.build.output,donorProjectId:nativeDonor.sourceProjectId,call:(command,args)=>invoke(main,command,args),receipt:report.worldMachineRoundTrip,expect,run:runOwned,invader:path.resolve(invaderDirectory)});
      step('Actual imported-map World native door drop, copied placement, Undo/Save/reopen and independent scenario readback',report.worldMachineRoundTrip);
    }

    const id=report.logicRoundTrip.projectId,before=await invoke(main,'open_project',{id}),beforeHistory=await state(main,id),pid=child.pid;
    report.logicRoundTrip.beforeProcessClose={inventory:await invoke(main,'workspace_window_inventory'),pages:await Promise.all(pages().map(async page=>({url:page.url(),label:await page.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label)})))};
    for(const view of [...pages()].reverse())if(!view.isClosed())await close(view,'save');
    await waitForQaExit(child);await browser.close();await launchNative();
    const reopened=await invoke(main,'open_project',{id}),restored=await state(main,id);
    expect(reopened.project.quickForge).toEqual(before.project.quickForge);expect(reopened.project.nativeAssetImports).toEqual(before.project.nativeAssetImports);
    expect(reopened.project.builds).toEqual(before.project.builds); // Native metadata must survive independently of an authored dirty flag.
    report.logicRoundTrip.reopenedNativeBuild=await invoke(main,'quickforge_build_report',{projectId:id});
    expect(report.logicRoundTrip.reopenedNativeBuild.current).toBe(true);
    expect(restored.history.head).toEqual(beforeHistory.history.head);expect(restored.history.revision).toBe(beforeHistory.history.revision);
    await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${id}"]`).click();await chooseTool(main,'Level editor');
    const canvas=main.locator('.forge-viewport canvas');await expect(canvas).toBeVisible();
    report.logicRoundTrip.processReopen={stoppedPid:pid,restartedPid:child.pid,sourceAndImportsPreserved:true,undoHeadPreserved:true,nativeWindowReopened:true};
    step('Authored native asset and logic survive a normal process close/restart with the same Undo head',report.logicRoundTrip.processReopen);

    if(goldenTitle) {
      const cache=report.logicRoundTrip.nativeBuild.build.output;
      await finishStorage.retain(cache,'Golden Map compiled through the real editor');
      if(process.env.SPARK_LIFECYCLE_FORERUNNER){
        const build=report.logicRoundTrip.nativeBuild.build;
        const exported=await invoke(main,'storage_export_map',{projectId:id,buildId:build.id,runtimeId:'mccSteam',share:true});
        report.logicRoundTrip.localMatch=await verifyCreatorMatch(build,exported);
      }
    }
    if(process.env.SPARK_LOGIC_GAME_REVIEW==='1')report.logicRoundTrip.standaloneProcessTrial=await reviewNativeScene(id,'authored',true);
  }

  if(report.megaWorldCreation){
    const {nativeConnectionControl}=await import('./native-logic-roundtrip.mjs');

    let world=(await invoke(main,'open_project',{id:report.megaWorldCreation.projectId})).project;expect(world.bspAssembly).toEqual(report.megaWorldCreation.plan);expect(world.source.sha256).toBe(report.megaWorldCreation.sourceHash);expect(world.scene.length).toBe(report.megaWorldCreation.sourceObjectCount+(report.megaWorldCreation.importedScenery?.placements.length??0));
    if(report.megaWorldCreation.importedScenery){const imported=report.megaWorldCreation.importedScenery;expect(world.scene.filter(object=>object.sourceModel)).toEqual(imported.placements);expect(world.nativeAssetImports).toEqual([imported.binding]);
      const model=await invoke(main,'preview_owned_object_model',{projectId:imported.sourceProjectId,tagId:imported.binding.tagId,sourceSha256:imported.sourceSha256});
      expect(model.sourceSha256).toBe(imported.sourceSha256);expect(model.mesh.indices.length).toBeGreaterThan(0);expect(model.mesh.materialRanges.length).toBeGreaterThan(0);
      imported.sourceModelAfterRestart={sourceSha256:model.sourceSha256,triangles:model.mesh.indices.length/3,vertices:model.mesh.positions.length/3,materials:model.mesh.materialRanges.length};
      imported.fullProcessRestart=true;}
    if(report.megaWorldCreation.importedScenery?.sourcePropertyEdit){
      const {nativeFinishConnectedSourceTagImport}=await import('./native-logic-roundtrip.mjs');
      await nativeFinishConnectedSourceTagImport({page:main,call:(command,args)=>invoke(main,command,args),root,receipt:report.megaWorldCreation,expect,restart:async()=>{for(const view of [...pages()].reverse())if(!view.isClosed())await close(view,'save');await waitForQaExit(child);await browser.close();await launchNative();return main;}});
      world=(await invoke(main,'open_project',{id:report.megaWorldCreation.projectId})).project;
      step('Source-tag edit survives native process restart, explicit map-copy reimport and one-action replacement Undo/Save/restart');
    }
    const sharedViewportStarted=performance.now();
    await chooseTool(main,'Map library');await main.locator('.map-card').filter({has:main.getByRole('heading',{name:world.title,exact:true})}).click();await chooseTool(main,'Level editor');await openDrawer(main,'Construction');
    if(report.megaWorldCreation.atlasLayout){expect(world.megaworldLayout).toEqual(report.megaWorldCreation.atlasLayout.expected);const atlas=main.locator('.megaworld-atlas');if(await atlas.getAttribute('open')===null)await atlas.locator(':scope>summary').click();await expect(atlas.getByLabel('Planned Atlas region',{exact:true}).locator('option')).toHaveCount(19);report.megaWorldCreation.atlasLayout.fullProcessRestart=true;delete report.megaWorldCreation.atlasLayout.expected;}
    await expect(main.getByLabel('BSP donor map',{exact:true})).toHaveValue(world.bspAssembly.donorProjectId);
    await expect(main.getByLabel('Donor BSP section',{exact:true})).toHaveValue(String(world.bspAssembly.donorBspIndex));
    await expect(main.locator('.bsp-assembly .bsp-error')).toHaveCount(0);
    report.megaWorldCreation.fullProcessRestart=true;report.megaWorldCreation.reopenedNativeDonorControls=true;
    if(report.megaWorldCreation.authoredScenario){const change=report.megaWorldCreation.authoredScenario;expect(world.scene.find(object=>object.id===change.id).position).toEqual(change.expected);change.fullProcessRestart=true;await main.getByRole('button',{name:'Deselect object',exact:true}).click();change.selectionRetainedAndExplicitlyCleared=true;}

    const donorStatus=main.getByTestId('assembly-source-status');
    await expect(donorStatus).toHaveAttribute('data-source-sha',report.megaWorldCreation.donorHash,{timeout:120000});
    await expect(donorStatus).toHaveAttribute('data-ready','true',{timeout:180000});
    await expect(donorStatus).toContainText(/Source regions|Joined source geometry/);
    const previewId=await donorStatus.getAttribute('data-preview-id');expect(previewId).toBeTruthy();expect(previewId).not.toBe(world.id);expect(previewId).not.toBe(world.bspAssembly.donorProjectId);
    const counts={shaders:Number(await donorStatus.getAttribute('data-shaders')),lightmaps:Number(await donorStatus.getAttribute('data-lightmaps'))};expect(counts.shaders).toBeGreaterThan(0);expect(counts.lightmaps).toBeGreaterThan(0);
    const donorTextureId=await donorStatus.getAttribute('data-texture-id');expect(donorTextureId).toBeTruthy();const sharedViewportReadyMs=Math.round(performance.now()-sharedViewportStarted);
    await (await nativeConnectionControl(main,'combobox','Connection route')).selectOption('primary');
    if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'){
      expect(world.bspAssembly.infantryTunnel.points).toHaveLength(4);await expect((await nativeConnectionControl(main,'checkbox','Open-sky road'))).toBeChecked();
      report.megaWorldCreation.dualRoutes.fullProcessRestart=true;
    }
    const oldWidth=world.bspAssembly.tunnelWidth,newWidth=oldWidth+.5;
    const field=(await nativeConnectionControl(main,'spinbutton','Tunnel width'));await field.fill(String(newWidth));await field.press('Enter');await (await nativeConnectionControl(main,'button','Apply connection')).click();
    const saved=async()=>{await main.getByLabel('File menu',{exact:true}).click();await main.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();await expect.poll(async()=>(await state(main,world.id)).history?.head.dirty).toBe(false);return (await invoke(main,'open_project',{id:world.id})).project;};
    expect((await saved()).bspAssembly.tunnelWidth).toBe(newWidth);await main.keyboard.press('Control+z');expect((await saved()).bspAssembly.tunnelWidth).toBe(oldWidth);await main.keyboard.press('Control+y');expect((await saved()).bspAssembly.tunnelWidth).toBe(newWidth);
    report.megaWorldCreation.editedAfterRestart=true;report.megaWorldCreation.undoRedoImmediateSave=true;
    const terrain=!!world.bspAssembly.terrainSeam;
    const changed=await nativeConnectionControl(main,'spinbutton',terrain?'Terrain bank height':'BSP section yaw');await changed.fill(terrain?'5':'2');await changed.press('Enter');await (await nativeConnectionControl(main,'button','Apply connection')).click();const changedPlan=(await saved()).bspAssembly;expect(terrain?changedPlan.terrainSeam.bankHeight:changedPlan.yawDegrees).toBe(terrain?5:2);
    await expect(donorStatus).toHaveAttribute('data-preview-id',previewId);await expect(donorStatus).toHaveAttribute('data-ready','true');
    await main.keyboard.press('Control+z');const restoredPlan=(await saved()).bspAssembly;expect(terrain?restoredPlan.terrainSeam.bankHeight:restoredPlan.yawDegrees).toBe(terrain?world.bspAssembly.terrainSeam.bankHeight:world.bspAssembly.yawDegrees);
    await expect(donorStatus).toHaveAttribute('data-preview-id',previewId);await expect(donorStatus).toHaveAttribute('data-ready','true');
    await expect(donorStatus).toHaveAttribute('data-texture-id',donorTextureId);
    report.megaWorldCreation.sharedViewport={sourceSha256:report.megaWorldCreation.sourceHash,donorSha256:report.megaWorldCreation.donorHash,donorPreviewId:previewId,...counts,initialReadyMs:sharedViewportReadyMs,sourceRetainedDuringTransformAndUndo:true,textureAllocationRetained:true,gameplayAccepted:false};
    await main.getByRole('button',{name:'Close Construction',exact:true}).click();
    await main.getByRole('button',{name:'Frame both regions (F)',exact:true}).click();
    await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await main.screenshot({path:path.join(root,'megaworld-shared-viewport.png')});
    await openDrawer(main,'Construction');
    step('Original base and donor render together with source-specific native materials and lightmaps; moving and undoing retain the donor preview',report.megaWorldCreation.sharedViewport);
    await (await nativeConnectionControl(main,'button','Preview joined seam & clearance')).click();
    await expect.poll(async()=>await main.locator('.bsp-assembly .bsp-error').count()?'blocked':/Source clearance checked at|Road preview checked from side to side/.test(await main.locator('.bsp-assembly').innerText())?'checked':'working',{timeout:180000}).not.toBe('working');
    const failure=main.locator('.bsp-assembly .bsp-error');if(await failure.count()){report.megaWorldCreation.sourceClearance={accepted:false,error:await failure.innerText()};throw Error('Native source clearance failed: '+report.megaWorldCreation.sourceClearance.error);}
    report.megaWorldCreation.sourceClearance={accepted:true,scope:'Source reconstruction and capsule diagnostics; no compiled-map or gameplay acceptance',summary:(await main.locator('.bsp-assembly').innerText()).match(/Source clearance checked at[^\n]*/)?.[0]};
    if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'){
      await expect(main.locator('.bsp-assembly')).toContainText('Both primary and infantry routes passed');
      const beforeRemove=(await saved()).bspAssembly;await (await nativeConnectionControl(main,'combobox','Connection route')).selectOption('infantry');
      await (await nativeConnectionControl(main,'button','Remove infantry tunnel')).click();await (await nativeConnectionControl(main,'button','Apply connection')).click();expect((await saved()).bspAssembly.infantryTunnel).toBeUndefined();
      await main.keyboard.press('Control+z');expect((await saved()).bspAssembly).toEqual(beforeRemove);
      await (await nativeConnectionControl(main,'combobox','Connection route')).selectOption('primary');
      report.megaWorldCreation.dualRoutes.removalUndoImmediateSave=true;report.megaWorldCreation.dualRoutes.bothSourceRoutesChecked=true;
    }
    const joined=main.getByTestId('assembly-source-status');await expect.poll(async()=>Number(await joined.getAttribute('data-joined-triangles')),{timeout:45000}).toBeGreaterThan(100);
    report.megaWorldCreation.sourceClearance.connectorBudget=(await main.getByLabel('Connector triangle budget',{exact:true}).innerText());
    report.megaWorldCreation.sourceClearance.viewport={actualRenderer:true,triangles:Number(await joined.getAttribute('data-joined-triangles')),nativeCompiled:false};
    await main.keyboard.press('Escape');await main.getByRole('button',{name:'Frame both regions (F)',exact:true}).click();await main.screenshot({path:path.join(root,'megaworld-source-check.png')});const viewCanvas=main.locator('.world-layout:visible canvas'),box=await viewCanvas.boundingBox();await main.mouse.move(box.x+box.width/2,box.y+box.height/2);await main.mouse.wheel(0,-500);await main.waitForTimeout(350);await main.screenshot({path:path.join(root,'megaworld-seam-closeup.png')});
    await openDrawer(main,'Construction');step('Saved source-bound donor controls support edited width, Undo/Redo, immediate Save and actual joined-source rendering/clearance');
    if(process.env.SPARK_QA_MEGAWORLD_COMPILE==='1'){
      report.megaWorldCreation.compiledPlan=structuredClone((await invoke(main,'open_project',{id:world.id})).project.bspAssembly);
      await (await nativeConnectionControl(main,'button','Build & playtest connection')).click();await expect(main.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','build');
      const build=main.getByRole('button',{name:process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe'?'Build for Chupathingy':'Convert map to MCC',exact:true,includeHidden:true});await revealPagedControl(build);await expect(build).toBeEnabled({timeout:90000});await build.click();
      let output;const began=performance.now();await expect.poll(async()=>{const project=(await invoke(main,'open_project',{id:world.id})).project;output=project.builds.findLast(row=>row.status==='validated'&&row.output);const log=(await invoke(main,'bootstrap')).logs.findLast(row=>row.projectId===world.id);if(log?.phase==='failed')throw Error(log.message);return output?.status;},{timeout:900000,intervals:[1500,3000]}).toBe('validated');
      const inspected=await invoke(main,'open_built_map',{projectId:world.id,buildId:output.id});expect(inspected.inspection.header.version).toBe(process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe'?609:13);expect(inspected.inspection.mesh.parts.length).toBe(1);expect(inspected.inspection.mesh.indices.length).toBeGreaterThan(30000);
      const extracted=path.join(root,'independent-native-tags','megaworld');await fs.mkdir(extracted);const scenario=inspected.inspection.tags.find(row=>row.class==='scnr').path+'.scenario',bsp=inspected.inspection.tags.find(row=>row.class==='sbsp').path+'.scenario_structure_bsp';
      for(const tag of [scenario,bsp]){const extraction=await runOwned(path.join(invaderDirectory,'invader-extract.exe'),['-s',tag,'-t',extracted,output.output],{windowsHide:true,timeout:180000,maxBuffer:8*1024**2});expect(extraction.stdout+'\n'+extraction.stderr).not.toMatch(/Failed to extract|ERROR:/i);}
      const crc=Number((await runOwned(path.join(invaderDirectory,'invader-info.exe'),['-T','crc32_mismatched',output.output],{windowsHide:true,timeout:30000})).stdout.trim());expect(crc).toBe(0);
      const read=async(tag,field)=>(await runOwned(path.join(invaderDirectory,'invader-edit.exe'),['-t',extracted,'-G',field,tag],{windowsHide:true,timeout:30000})).stdout.trim();

      if(report.megaWorldCreation.authoredScenario){
        const change=report.megaWorldCreation.authoredScenario,slot=Number(change.id.slice('spawn-'.length)),field='player_starting_locations['+slot+'].position';
        const actual=inspected.inspection.objects.find(object=>object.id===change.id);expect(actual).toBeTruthy();
        const native=(await read(scenario,field)).split(',').map(value=>Number(value.trim()));expect(native).toHaveLength(3);
        native.forEach((value,index)=>expect(value).toBeCloseTo(change.expected[index],3));
        actual.position.forEach((value,index)=>expect(value).toBeCloseTo(change.expected[index],3));
        const receipt=JSON.parse(await fs.readFile(path.join(path.dirname(path.dirname(output.output)),'megaworld-receipt.json'),'utf8'));
        expect(receipt.authoredScenario.transforms).toHaveLength(1);expect(receipt.originalPlacementsVerified).toBe(report.megaWorldCreation.sourceObjectCount);
        change.compiledReadback={independentInvader:true,field,values:native,cacheSha256:inspected.inspection.sha256,sourceReceipt:receipt.authoredScenario,originalPlacementsVerified:receipt.originalPlacementsVerified};
      }
      if(report.megaWorldCreation.importedScenery){
        const imported=report.megaWorldCreation.importedScenery,binding=imported.binding,normalize=value=>value.replaceAll('\\','/').toLowerCase();
        const tag=inspected.inspection.tags.find(tag=>tag.class==='scen'&&normalize(tag.path)===normalize(binding.nativePath));expect(tag).toBeTruthy();
        const placed=inspected.inspection.objects.filter(object=>object.kind==='Scenery'&&object.tagId===tag.id);expect(placed).toHaveLength(imported.placements.length);
        const independent=[];
        for(const expected of imported.placements){const actual=placed.find(object=>object.position.every((value,axis)=>Math.abs(value-expected.position[axis])<.0001));expect(actual).toBeTruthy();
          const index=Number(actual.id.slice('Scenery-'.length)),field='scenery['+index+'].position',position=(await read(scenario,field)).split(',').map(Number);
          position.forEach((value,axis)=>expect(value).toBeCloseTo(expected.position[axis],3));const slot=await read(scenario,'scenery['+index+'].type');
          expect(normalize(await read(scenario,'scenery_palette['+slot+'].name'))).toBe(normalize(binding.nativePath+'.scenery'));
          const rotationDegrees=(await read(scenario,'scenery['+index+'].rotation')).split(',').map(Number);rotationDegrees.forEach((value,axis)=>expect(value*Math.PI/180).toBeCloseTo(expected.rotation[axis],4));independent.push({field,position,rotationDegrees});
        }
        const receipt=JSON.parse(await fs.readFile(path.join(path.dirname(path.dirname(output.output)),'megaworld-receipt.json'),'utf8'));
        expect(receipt.importedPlacementsVerified).toBe(imported.placements.length);expect(receipt.importedTagFiles).toBe((imported.bindings??[binding]).reduce((total,value)=>total+value.fileCount,0));expect(receipt.originalPlacementsVerified).toBe(imported.originalCount);
        imported.compiledReadback={independentInvader:true,positions:independent,importedPlacementsVerified:receipt.importedPlacementsVerified,importedTagFiles:receipt.importedTagFiles,cacheSha256:inspected.inspection.sha256};
        if(imported.sourcePropertyEdit){
          const nativeTag=binding.nativePath+'.scenery',extraction=await runOwned(path.join(invaderDirectory,'invader-extract.exe'),['-s',nativeTag,'-t',extracted,output.output],{windowsHide:true,timeout:30000});expect(extraction.stdout+'\n'+extraction.stderr).not.toMatch(/Failed to extract|ERROR:/i);
          const value=Number(await read(nativeTag,'bounding_radius'));expect(value,'Compiled imported scenery must contain the edited native property').toBeCloseTo(imported.sourcePropertyEdit.expected,6);
          expect(tag.fields.find(field=>field.key==='bounding-radius').value).toBeCloseTo(value,6);
          imported.compiledReadback.property={independentInvader:true,nativeTag,field:'bounding_radius',value,expected:imported.sourcePropertyEdit.expected,sourceSha256:imported.sourceSha256};
        }
      }
      const ref=await read(scenario,'structure_bsps[0].structure_bsp');expect(ref.replaceAll('\\','/').toLowerCase()).toBe(bsp.replaceAll('\\','/').toLowerCase());
      if(report.megaWorldCreation.terrainSeam){
        const materials=[];
        for(const source of [0,1]){
          const alias=`gsbsp_${output.id.slice(0,8)}_${source}/materials/gster${source}${world.source.sha256.slice(0,8)}x`;
          const tag=inspected.inspection.tags.find(tag=>tag.class==='senv'&&tag.path.replaceAll('\\','/').toLowerCase()===alias);expect(tag,'Both native terrain materials must survive the source rebuild').toBeTruthy();
          const material=tag.path+'.shader_environment';const extraction=await runOwned(path.join(invaderDirectory,'invader-extract.exe'),['-s',material,'-t',extracted,output.output],{windowsHide:true,timeout:30000});expect(extraction.stdout+'\n'+extraction.stderr).not.toMatch(/Failed to extract|ERROR:/i);
          materials.push({source,shader:material,baseMap:await read(material,'base_map')});
        }
        report.megaWorldCreation.terrainSeam.independentMaterials=materials;
      }
      if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'){
        const namespace=`gsbsp_${output.id.slice(0,8)}_0`,materials=[];
        for(const name of ['gstunnel','gsinfantry']){
          const alias=`${namespace}/materials/${name}${world.source.sha256.slice(0,8)}x`;
          const indexed=inspected.inspection.tags.find(tag=>tag.class==='senv'&&tag.path.replaceAll('\\','/').toLowerCase()===alias);expect(indexed,'The compiled BSP must retain each authored route material alias').toBeTruthy();
          const material=indexed.path+'.shader_environment';
          const extraction=await runOwned(path.join(invaderDirectory,'invader-extract.exe'),['-s',material,'-t',extracted,output.output],{windowsHide:true,timeout:30000});expect(extraction.stdout+'\n'+extraction.stderr).not.toMatch(/Failed to extract|ERROR:/i);
          const baseMap=await read(material,'base_map');expect(baseMap.replaceAll('\\','/')).toBe(`${namespace}/levels/b30/bitmaps/metal plate floor ext.bitmap`);
          materials.push({shader:material,baseMap});
        }
        report.megaWorldCreation.dualRoutes.independentMaterialReadback={materials,sourceOverviewBitmapUsed:false};
      }
      const connectionFile=path.join(extracted,'connection-source.gsproject');await fs.writeFile(connectionFile,JSON.stringify((await invoke(main,'open_project',{id:world.id})).project),{flag:'wx'});
      const routeReadback=await runOwned(process.execPath,['scripts/cargo.mjs','run','--release','--locked','-p','spark-core','--example','qa_bsp_assembly','--','--verify-cache',output.output,connectionFile],{cwd:process.cwd(),windowsHide:true,timeout:240000,maxBuffer:4*1024**2});
      const routes=JSON.parse(routeReadback.stdout.trim().split(/\r?\n/).at(-1));expect(routes.status).toBe('PASS');expect(routes.routes[0].walkSamples).toBeGreaterThan(0);
      report.megaWorldCreation.compiledRouteReadback={...routes,gameplayAccepted:false,independentProcess:true};
      report.megaWorldCreation.nativeCompilation={accepted:true,target:process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe'?'gbx-custom':'mcc-cea',gameRuntime:process.env.SPARK_QA_MEGAWORLD_TARGET??'mccSteam',gameLoaded:false,mapSha256:crypto.createHash('sha256').update(await fs.readFile(output.output)).digest('hex'),bytes:(await fs.stat(output.output)).size,milliseconds:Math.round(performance.now()-began),collisionTriangles:inspected.inspection.mesh.indices.length/3,independentBspReference:ref,crcMismatch:crc};
      const retained=path.join(root,'native-output',path.basename(output.output));await fs.copyFile(output.output,retained,fs.constants.COPYFILE_EXCL);await finishStorage.retain(retained,'Owner-requested independently verified Timberland–Sidewinder native cache for gameplay acceptance');report.megaWorldCreation.nativeCompilation.retainedOutput=retained;
      for(const input of report.megaWorldCreation.originals)expect(crypto.createHash('sha256').update(await fs.readFile(input.file)).digest('hex')).toBe(input.sha256);
      report.megaWorldCreation.originalMapsUnchangedAfterCompilation=true;
      if(report.megaWorldCreation.terrainSeam)report.megaWorldCreation.terrainSeam.nativeCompilation=true;
      step('Native combined Timberland–Sidewinder cache compiled and independently reopened; player traversal remains unverified');
      if(process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe'){
        const runtime=process.env.SPARK_TEST_CHUPATHINGY_ROOT;if(!runtime)throw Error('Select the owned Chupathingy package for the actual private map-loading gate');
        await invoke(main,'register_runtime',{registration:{id:'native-seam-chupathingy',runtimeId:'chupathingyCe',root:runtime,executable:path.join(runtime,'chupathingy.exe'),dataRoot:runtime,version:'v0.9.0c'}});
        await chooseTool(main,'Level editor');await openStudioMenu(main);const choice=main.getByRole('combobox',{name:'Active Halo runtime',exact:true,includeHidden:true});await revealPagedControl(choice);await choice.selectOption('chupathingyCe');await main.keyboard.press('Escape');
        await openDrawer(main,'Game connection');const controls=main.getByRole('region',{name:'Chupathingy Live Rebuild',exact:true});const start=controls.getByRole('button',{name:'Start compiled playtest',exact:true,includeHidden:true});await revealPagedControl(start);await start.click();
        await expect.poll(async()=>{const refused=controls.locator('.notice.error');if(await refused.count())throw Error(await refused.innerText());const session=await invoke(main,'runtime_rebuild_status');if(session?.error||session?.phase==='failed')throw Error(session.error||session.detail);return session;},{timeout:180000,intervals:[1000,2000]}).toMatchObject({phase:'running',gameSha256:report.megaWorldCreation.nativeCompilation.mapSha256});
        report.megaWorldCreation.nativeGameLoad={session:await invoke(main,'runtime_rebuild_status'),actualControls:true,privateOwnedProcess:true,humanTraversalAccepted:false};report.megaWorldCreation.nativeCompilation.gameLoaded=true;
        await main.screenshot({path:path.join(root,'megaworld-chupathingy-loaded.png')});const stop=controls.getByRole('button',{name:'Stop playtest',exact:true,includeHidden:true});await revealPagedControl(stop);await stop.click();await expect.poll(()=>invoke(main,'runtime_rebuild_status'),{timeout:15000}).toMatchObject({phase:'stopped',processId:null});
        await main.getByRole('button',{name:'Close Game connection',exact:true}).click();await chooseTool(main,'Build & playtest');
        step('Chupathingy loads the independently verified new seam cache in its private native playtest; traversal remains pending');
      }

      if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'||process.env.SPARK_QA_MEGAWORLD_TERRAIN==='1'){
        await main.getByRole('button',{name:'Open compiled map',exact:true}).click();await expect(main.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','level');
        const viewport=main.locator('.world-layout:visible');await expect(viewport.locator('canvas')).toBeVisible();
        await expect.poll(async()=>Number(await viewport.getAttribute('data-source-shaders')),{timeout:120000}).toBeGreaterThan(0);
        await expect.poll(()=>viewport.evaluate(element=>({loading:element.dataset.materialLoading,pending:element.dataset.pendingMaterials,reflections:element.dataset.reflectionLoading})),{timeout:120000}).toEqual({loading:'false',pending:'0',reflections:'false'});
        const rendering=await viewport.evaluate(element=>({...element.dataset}));expect(Number(rendering.sourceLightmaps)).toBeGreaterThan(0);
        await main.getByRole('button',{name:'Frame scene (F)',exact:true}).click();await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await main.screenshot({path:path.join(root,'megaworld-compiled-routes.png')});
        (report.megaWorldCreation.terrainSeam??report.megaWorldCreation.dualRoutes).compiledViewport={actualUiOpen:true,rendering,gameplayAccepted:false};
        step('Build workspace opens the compiled connection with native textures and lightmaps in the existing Level Editor',(report.megaWorldCreation.terrainSeam??report.megaWorldCreation.dualRoutes).compiledViewport);
      }
      if(process.env.SPARK_LOGIC_GAME_REVIEW==='1'){
        await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${world.id}"]`).click();await chooseTool(main,'Level editor');
        await reviewNativeScene(world.id,'megaworld',true,report.megaWorldCreation);
      }
    }


  }
  if(!nativeOnly&&!geometryOnly&&!logicOnly&&!launchOnly){
  const a=await invoke(main,'create_quickforge_project',{title:'C59 map A',template:'smallIndoorArena',target:'haloCustomEdition'});
  const b=await invoke(main,'create_quickforge_project',{title:'C59 map B',template:'smallIndoorArena',target:'haloCustomEdition'});
  await invoke(main,'create_quickforge_project',{title:'C59 map C',template:'smallIndoorArena',target:'haloCustomEdition'});
  await main.reload();await openProject(main,'C59 map A');await inspector(main,true);
  await setX(main,0.5);await acknowledged(main,a.project.id,0.5);
  await main.locator('.forge-viewport canvas').evaluate(canvas=>{window.c59OriginalCanvas=canvas;});
  await panel(main).getByLabel('Inspector drawer options',{exact:true}).click();await main.getByLabel('Inspector position',{exact:true}).selectOption('float');await main.getByLabel('Inspector size',{exact:true}).fill('420');await panel(main).getByLabel('Inspector drawer options',{exact:true}).click();
  const before=new Set(pages()),handle=await panel(main).locator('.gs-panel-drag').boundingBox();
  if(detachMethod==='button')await panel(main).getByRole('button',{name:'Detach Inspector',exact:true}).click();
  else{await main.mouse.move(handle.x+30,handle.y+handle.height/2);await main.mouse.down();await main.mouse.move(-45,-45,{steps:15});await main.mouse.up();}
  let detached=await nextPage(before);await expect(detached.locator('.gs-workspace-shell')).toHaveAttribute('data-detached-panel','forge-inspector');await inspector(detached);
  await expect(detached.locator('.gs-workspace-panel:visible')).toHaveCount(1);await expect(detached.getByRole('button',{name:'Close Inspector',exact:true})).toHaveCount(0);
  const headerLayout=await detached.evaluate(()=>{
    const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {left:r.left,right:r.right};};
    return {view:rect('[aria-label="View and window options"]'),returning:rect('[aria-label="Return panel to workspace"]'),window:rect('.gs-window-controls')};
  });
  expect(headerLayout.returning.right).toBeLessThanOrEqual(headerLayout.view.left);
  expect(headerLayout.view.right).toBeLessThanOrEqual(headerLayout.window.left);
  await expect(detached.locator('.forge-viewport canvas')).toHaveCount(0);
  expect((await state(main,a.project.id)).writable).toBe(false);expect((await state(detached,a.project.id)).writable).toBe(true);
  await expect(x(detached)).toHaveValue('0.5');await setX(detached,1.25);const committed=await acknowledged(detached,a.project.id,1.25);await acknowledged(main,a.project.id,1.25);
  const stale=structuredClone(committed.project);stale.title='Rejected stale observer';const key=crypto.randomUUID();
  const rejected=await invoke(main,'commit_workspace_history',{projectId:a.project.id,revision:committed.history.revision,head:{...committed.history.head,current:key},snapshots:[{key,project:stale}]}).then(()=>'',String);
  expect(rejected).toContain('Editing moved to another window. Retained in-memory draft ');
  // A legitimate autosave may acknowledge the same content while the rejected
  // observer request is in flight. Verify source content and ownership rather
  // than incorrectly forbidding that unrelated saved/dirty history transition.
  const afterRefusal=await state(main,a.project.id);
  expect(afterRefusal.history.revision).toBeGreaterThanOrEqual(committed.history.revision);
  expect(afterRefusal.project.quickForge).toEqual(committed.project.quickForge);
  expect(afterRefusal.project.title).toBe('C59 map A');expect(afterRefusal.writable).toBe(false);
  const journal=path.join(root,'library','projects',a.project.id,'window-history');
  const rejectedFiles=(await fs.readdir(journal).catch(error=>{if(error.code==='ENOENT')return[];throw error;})).filter(name=>name.startsWith('rejected-'));
  expect(rejectedFiles).toEqual([]); // Automatic refusal retains RAM, not an implicit disk Save.
  const draftFile=await invoke(main,'retain_workspace_draft',{projectId:a.project.id,revision:committed.history.revision,head:{...committed.history.head,current:key},snapshots:[{key,project:stale}]});
  expect(await fs.realpath(path.dirname(draftFile))).toBe(await fs.realpath(journal));
  const draft=JSON.parse(await fs.readFile(draftFile,'utf8'));
  expect(draft.accepted).toBe(false);expect(draft.projectId).toBe(a.project.id);
  // serde_json::Value widens native f32 vectors to their exact f64 numeric
  // value. Compare these declared Vec3/color/angle fields at exact native precision;
  // keep every other field and the entire snapshot shape strictly equal.
  const nativeDraftProject=value=>{
    const p=structuredClone(value),q=p.quickForge;
    for(const item of q.geometry)for(const field of ['position','rotation','dimensions'])item[field]=item[field].map(Math.fround);
    for(const item of q.spawns){item.position=item.position.map(Math.fround);item.facing=Math.fround(item.facing);}
    for(const item of q.materials)item.color=item.color.map(Math.fround);
    return p;
  };
  expect(draft.snapshots.map(row=>({...row,project:nativeDraftProject(row.project)}))).toEqual([{key,project:nativeDraftProject(stale)}]);expect(draft.head.current).toBe(key);
  expect((await state(main,a.project.id)).project.title).toBe('C59 map A');
  step(`${detachMethod==='pointer'?'Pointer drag':'Native button'} detaches the actual Inspector; authoritative history converges; stale observer writes are refused, RAM retention is reported and deliberate draft export preserves native-typed content`);
  await detached.screenshot({path:path.join(root,'detached-inspector.png')});
  await chooseTool(detached,'Map library');await expect(detached.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');await expect(detached.locator('.gs-workspace-shell')).not.toHaveAttribute('data-detached-panel');
  await chooseTool(detached,'Level editor');await expect(detached.locator('.gs-workspace-shell')).toHaveAttribute('data-detached-panel','forge-inspector');await inspector(detached);
  await openProject(main,'C59 map B');await inspector(main,true);
  const writes=await Promise.allSettled([setX(main,2.5),setX(detached,1.5)]);expect(writes.every(result=>result.status==='fulfilled')).toBe(true);
  await acknowledged(main,b.project.id,2.5);await acknowledged(detached,a.project.id,1.5);
  await detached.getByRole('button',{name:'Close window',exact:true}).click();
  const closeReview=detached.getByRole('dialog',{name:'Save changes before closing?',exact:true});await expect(closeReview).toBeVisible();
  await closeReview.getByRole('button',{name:'Cancel',exact:true}).click();expect(detached.isClosed()).toBe(false);await acknowledged(detached,a.project.id,1.5);
  await close(detached,'save');await expect(main.locator('.runtime-dock-heading>span').first()).toHaveText('C59 map B');
  expect(JSON.parse(await fs.readFile(path.join(root,'library/projects',a.project.id,'project.gsproject'),'utf8')).quickForge.geometry[0].position[0]).toBe(1.5);
  await acknowledged(main,b.project.id,2.5);expect(await fs.stat(path.join(root,'library/projects',b.project.id,'project.gsproject')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})).toBe(false);
  await main.getByRole('tab',{name:/C59 map A/}).click();await expect(main.locator('.runtime-dock-heading>span').first()).toHaveText('C59 map A');await inspector(main);
  await expect(x(main)).toHaveValue('1.5');expect((await state(main,a.project.id)).writable).toBe(true);
  expect(await main.evaluate(()=>window.c59OriginalCanvas===document.querySelector('.forge-viewport canvas'))).toBe(true);
  await main.keyboard.press('Control+z');await expect(x(main)).toHaveValue('1.25');await main.keyboard.press('Control+y');await expect(x(main)).toHaveValue('1.5');
  step('Editing a second map while the detached panel edits the first preserves both documents; closing returns the lease without stealing the active map; Undo/Redo and original Canvas survive');
  await main.evaluate(()=>{
    const gl=window.c59OriginalCanvas.getContext('webgl2'),clear=gl.clear.bind(gl);window.c59Draws=0;window.c59OriginalGl=gl;
    gl.clear=(...args)=>{window.c59Draws++;return clear(...args);};
  });
  await chooseTool(main,'Tag editor');await expect.poll(()=>main.evaluate(()=>window.c59OriginalCanvas.dataset.gsEditorActivity)).toBe('paused');
  await main.waitForTimeout(350);const parkedDraws=await main.evaluate(()=>window.c59Draws);await main.waitForTimeout(650);expect(await main.evaluate(()=>window.c59Draws)).toBe(parkedDraws);
  await chooseTool(main,'Level editor');await expect(main.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','level');await inspector(main);expect(await main.evaluate(()=>window.c59OriginalCanvas===document.querySelector('.forge-viewport canvas'))).toBe(true);
  step('Inactive editor pauses its actual GL clears and resumes the same Canvas and selection',{parkedGlClearsOver650ms:0});
  await invoke(main,'plugin:window|minimize',{label:'main'});
  await expect.poll(()=>invoke(main,'plugin:window|is_minimized',{label:'main'})).toBe(true);
  await expect.poll(()=>main.evaluate(()=>window.c59OriginalCanvas.dataset.gsEditorActivity)).toBe('paused');
  await main.waitForTimeout(350);const minimizedDraws=await main.evaluate(()=>window.c59Draws);await main.waitForTimeout(650);expect(await main.evaluate(()=>window.c59Draws)).toBe(minimizedDraws);
  await invoke(main,'plugin:window|unminimize',{label:'main'});
  await expect.poll(()=>invoke(main,'plugin:window|is_minimized',{label:'main'})).toBe(false);
  await expect.poll(()=>main.evaluate(()=>window.c59OriginalCanvas.dataset.gsEditorActivity)).not.toBe('paused');
  expect(await main.evaluate(()=>window.c59OriginalCanvas===document.querySelector('.forge-viewport canvas'))).toBe(true);
  step('Native minimization pauses the actual viewport and restoring resumes it without unloading the document',{minimizedGlClearsOver650ms:0});
  const beforeRetirement=await state(main,a.project.id);
  await openProject(main,'C59 map B');await openProject(main,'C59 map C');
  await expect.poll(()=>main.evaluate(()=>window.c59OriginalGl.isContextLost())).toBe(true);
  await main.getByRole('tab',{name:/C59 map A/}).click();await expect(main.locator('.runtime-dock-heading>span').first()).toHaveText('C59 map A');await inspector(main);
  expect(await main.evaluate(()=>window.c59OriginalCanvas!==document.querySelector('.forge-viewport canvas'))).toBe(true);
  await expect(x(main)).toHaveValue('1.5');const afterRetirement=await state(main,a.project.id);
  expect(afterRetirement.project.quickForge).toEqual(beforeRetirement.project.quickForge);expect(afterRetirement.history.head.past).toEqual(beforeRetirement.history.head.past);
  await main.keyboard.press('Control+z');await expect(x(main)).toHaveValue('1.25');await main.keyboard.press('Control+y');await expect(x(main)).toHaveValue('1.5');
  step('A third map retires the oldest actual GPU context; returning rehydrates its renderer while preserving document, selection and Undo/Redo',{warmGpuMapLimit:2,openDocuments:3});
  let prior=new Set(pages());await panel(main).getByRole('button',{name:'Detach Inspector',exact:true}).click();detached=await nextPage(prior);await inspector(detached);
  const label=await detached.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  await invoke(detached,'plugin:window|set_size',{label,value:{Logical:{width:610,height:690}}});
  await invoke(detached,'plugin:window|set_position',{label,value:{Physical:{x:100,y:80}}});
  const placement={size:await invoke(detached,'plugin:window|inner_size',{label}),position:await invoke(detached,'plugin:window|outer_position',{label})};
  await detached.getByRole('button',{name:'Return panel to workspace',exact:true}).click();await expect.poll(()=>detached.isClosed()).toBe(true);await inspector(main);
  prior=new Set(pages());await panel(main).getByRole('button',{name:'Detach Inspector',exact:true}).click();detached=await nextPage(prior);await inspector(detached);
  const reopenedLabel=await detached.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  expect(await invoke(detached,'plugin:window|outer_position',{label:reopenedLabel})).toEqual(placement.position);
  expect(await invoke(detached,'plugin:window|inner_size',{label:reopenedLabel})).toEqual(placement.size);
  await invoke(detached,'plugin:window|set_position',{label:reopenedLabel,value:{Physical:{x:-30000,y:20000}}});await invoke(detached,'recover_workspace_window');
  const recovered=await invoke(detached,'plugin:window|outer_position',{label:reopenedLabel});expect(recovered.x).toBeGreaterThan(-30000);expect(recovered.y).toBeLessThan(20000);
  const monitors=await invoke(detached,'plugin:window|available_monitors');
  report.availableNativeMonitors=monitors.map(m=>({position:m.position,size:m.size,scaleFactor:m.scaleFactor}));
  if(monitors.length>1){
    const second=monitors[1],position={x:second.position.x+32,y:second.position.y+32};
    await invoke(detached,'plugin:window|set_position',{label:reopenedLabel,value:{Physical:position}});await invoke(detached,'recover_workspace_window');
    const actual=await invoke(detached,'plugin:window|outer_position',{label:reopenedLabel});expect(actual).toEqual(position);report.nativeSecondaryMonitorPlacementTested=true;
  }
  await close(detached,'save');await inspector(main);
  step('Native size/position survive close and reopen; an offscreen saved window is recovered onto an available monitor',{placement,recovered});
  // Exercise the actual pointer entrypoints, rather than invoking the window
  // command as a substitute for tab/current-workspace tear-off.
  const beforeTabTear=await state(main,a.project.id);
  await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  prior=new Set(pages());const tab=await main.getByRole('tab',{name:'C59 map A',exact:true}).boundingBox();
  await main.mouse.move(tab.x+tab.width/2,tab.y+tab.height/2);await main.mouse.down();await main.mouse.move(tab.x+tab.width/2,tab.y+120,{steps:12});await main.mouse.up();
  const tornTab=await nextPage(prior);await expect(tornTab.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','settings');
  await expect(tornTab.getByRole('tab',{name:'Interface Studio',exact:true})).toHaveAttribute('aria-selected','true');
  const tornState=await state(tornTab,a.project.id);expect(tornState.project.quickForge).toEqual(beforeTabTear.project.quickForge);expect(tornState.history.head.current).toBe(beforeTabTear.history.head.current);expect(tornState.writable).toBe(true);
  await close(tornTab,'save');await openProject(main,'C59 map A');await inspector(main);await expect(x(main)).toHaveValue('1.5');
  await main.keyboard.press('Control+z');await expect(x(main)).toHaveValue('1.25');await main.keyboard.press('Control+y');await expect(x(main)).toHaveValue('1.5');
  await chooseTool(main,'Map library');prior=new Set(pages());const work=await main.getByRole('button',{name:'Open work and workspace windows',exact:true}).boundingBox();
  await main.mouse.move(work.x+work.width/2,work.y+work.height/2);await main.mouse.down();await main.mouse.move(work.x+work.width/2,work.y+120,{steps:12});await main.mouse.up();
  const tornWorkspace=await nextPage(prior);await expect(tornWorkspace.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');
  await chooseTool(tornWorkspace,'Features & workflows');await expect(main.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');await close(tornWorkspace);
  report.compactHeader=await main.locator('#gs-window-header').evaluate(header=>{
    const r=header.getBoundingClientRect(),children=[...header.children].map(child=>child.getBoundingClientRect()).filter(c=>c.width>0&&c.height>0);
    return{height:r.height,width:r.width,childrenContained:children.every((c,i)=>c.left>=r.left-1&&c.right<=r.right+1&&c.top>=r.top-1&&c.bottom<=r.bottom+1&&(!i||children[i-1].right<=c.left+1)),dragWidth:header.querySelector('.gs-titlebar-drag-space').getBoundingClientRect().width};
  });
  expect(report.compactHeader.height).toBe(32);expect(report.compactHeader.childrenContained).toBe(true);expect(report.compactHeader.dragWidth).toBeGreaterThanOrEqual(48);
  await main.screenshot({path:path.join(root,'compact-header.png')});
  step('Real map-tab tear-off preserves current workspace, settings section and Undo; current-workspace drag opens an independent native window; the 32px header stays aligned',report.compactHeader);
  await chooseTool(main,'Level editor');await inspector(main);
  prior=new Set(pages());await invoke(main,'open_workspace_window',{workspace:'learning',context:null,section:null});const learning=await nextPage(prior);await openDrawer(learning,'Help');
  const beforeHelp=new Set(pages());await learning.getByRole('button',{name:'Detach Help',exact:true}).click();const help=await nextPage(beforeHelp);await expect(help.locator('.gs-workspace-shell')).toHaveAttribute('data-detached-panel','help');await help.getByRole('button',{name:'Return panel to workspace',exact:true}).click();await expect.poll(()=>help.isClosed()).toBe(true);await expect(learning.getByRole('region',{name:'Help panel',exact:true})).toBeVisible();await close(learning);
  step('A non-map drawer returns to the native window that opened it, including nested pop-outs');
  await chooseTool(main,'Online');await main.getByRole('button',{name:'Collaborate',exact:true}).click();await expect(main.getByRole('region',{name:'Collaborate on source'})).toBeVisible();await expect(main.getByRole('button',{name:'Start private server',exact:true})).toHaveCount(0);
  await main.getByRole('button',{name:'Set up editor collaboration',exact:true}).click();await expect(main.getByRole('region',{name:'Co-edit setup panel',exact:true})).toBeVisible();
  await main.getByRole('button',{name:'C59 map A · open SparkLink',exact:true}).click();await expect(main.getByRole('region',{name:'SparkLink panel',exact:true})).toBeVisible();await expect(main.getByRole('button',{name:'Host editing session',exact:true})).toBeVisible();
  await expect(main.locator('.runtime-dock-heading>span').first()).toHaveText('C59 map A');
  const steam=await invoke(main,'steam_module_status');expect(steam.configured).toBe(false);expect(steam.testMode).toBe(false);
  const denied=await invoke(main,'choose_steam_module',{path:root}).then(()=>'',String);expect(denied).toContain('disabled in release builds');
  step('Online exposes source collaboration separately from game hosting; production Steam test identities are refused natively');
  await main.screenshot({path:path.join(root,'online-collaboration.png')});
  await chooseTool(main,'Level editor');await inspector(main);await acknowledged(main,a.project.id,1.5);
  await independentNativeWindows(a.project.id);
  }
  if(nativeMap&&nativeMap!=='-'&&!launchOnly&&!geometryOnly&&!logicOnly){
    if(!readOnly&&!invaderDirectory)throw Error('Native map acceptance requires the installed Invader directory');
    const original=await fs.readFile(path.resolve(nativeMap)),originalHash=crypto.createHash('sha256').update(original).digest('hex');
    const importStarted=performance.now();
    const missing=path.join(root,'not-a-map.map');
    const batch={paths:[missing,path.resolve(nativeMap),path.join(root,'also-missing.map')],includeReport:true};
    // Preview assertions need shader bindings and counts. Sending every vertex,
    // pixel and sample back over CDP can exhaust the WebView on campaign maps.
    const imported=previewOnly&&!contextOnly&&!vehiclePreview?await main.evaluate(async args=>{
      const result=await window.__TAURI_INTERNALS__.invoke('import_paths',args);
      const mesh=m=>m&&({materialRanges:m.materialRanges,indices:{length:m.indices?.length}});
      return {failures:result.failures,projects:result.projects.map(({project,inspection:i})=>({
        project:{id:project.id,source:project.source,scene:project.scene,worldEnvironment:project.worldEnvironment},
        inspection:{header:i.header,resources:i.resources,renderMesh:mesh(i.renderMesh),
          modelMeshes:Object.fromEntries(Object.entries(i.modelMeshes??{}).map(([id,m])=>[id,mesh(m)])),
          tags:i.tags.map(({id,path,class:cls,primaryBitmapStatus,references})=>({id,path,class:cls,primaryBitmapStatus,references:cls==='bipd'?references:references.filter(r=>r.class==='bitm'&&cls==='soso')}))}
      }))};
    },batch):await invoke(main,'import_paths',batch);
    expect(imported.projects).toHaveLength(1);expect(imported.failures.map(row=>path.basename(row.path))).toEqual(['not-a-map.map','also-missing.map']);
    expect(imported.failures.every(row=>row.message.length>0)).toBe(true);
    const [opened]=imported.projects;
    const entries=(await invoke(main,'bootstrap')).entries;expect(entries).toHaveLength(1);
    const indexed=JSON.stringify(entries),directoriesBefore=await projectDirectories();
    for(let index=0;index<10;index++){
      const failed=await invoke(main,'import_paths',{paths:[missing],includeReport:true});
      expect(failed.projects).toEqual([]);expect(failed.failures).toHaveLength(1);
      expect(JSON.stringify((await invoke(main,'bootstrap')).entries)).toBe(indexed);
      expect(await projectDirectories()).toEqual(directoriesBefore);
    }
    report.importBatch={mixedSuccesses:1,mixedFailures:2,rejectedAttempts:10,libraryIndexUnchangedAfterRejections:true};
    if(!readOnly){
      const inputs=await finishStorage.createScratch('rejected-descriptor-inputs');
      const first=path.join(inputs,'first.obj'),bad=path.join(inputs,'late.obj');
      const payload=await fs.readFile(path.resolve('crates/spark-core/tests/fixtures/static_wedge.obj'));
      await fs.writeFile(first,payload,{flag:'wx'});await fs.writeFile(bad,'invalid mesh',{flag:'wx'});
      const asset=(id,file,bytes)=>({id,name:id,kind:'obj',path:file,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),vertices:0,triangles:0,hasUvs:false,materials:[]});
      const descriptor=path.join(inputs,'incoming.gsproject');
      await fs.writeFile(descriptor,JSON.stringify({...opened.project,title:'Rejected descriptor keeps original source',assets:[asset('first',first,payload),asset('late',bad,Buffer.from('invalid mesh'))]}),{flag:'wx'});
      for(let index=0;index<10;index++){
        const failed=await invoke(main,'import_paths',{paths:[descriptor],includeReport:true});
        expect(failed.projects).toEqual([]);expect(failed.failures).toHaveLength(1);
        expect(JSON.stringify((await invoke(main,'bootstrap')).entries)).toBe(indexed);
        expect(await projectDirectories()).toEqual(directoriesBefore);
      }
      expect(await fs.readFile(first)).toEqual(payload);expect(await fs.readFile(bad,'utf8')).toBe('invalid mesh');
      report.importBatch.lateAssetDescriptorRejections=10;report.importBatch.originalAssetsUnchanged=true;
    }
    if(profilePreview){report.previewProfile.importMs=performance.now()-importStarted;if(memoryAcceptance)report.previewProfile.conditions+='; map timings follow twenty source-inspection cycles and are warm-session measurements';}
    expect(opened.project.source.cacheVersion).toBe(expectedCacheVersion);
    const pistol=opened.inspection.tags.find(tag=>tag.class==='weap'&&tag.path.replaceAll('\\','/').endsWith('weapons/pistol/pistol'));
    if(!pistol&&!previewOnly)throw Error('Owned native map does not contain the representative pistol');
    await main.reload();await chooseTool(main,'Map library');
    if(profilePreview)await main.evaluate(()=>{window.__GS_PROFILE__=true;performance.clearMeasures();});
    const viewportStarted=performance.now();
    await main.locator(`.map-card[data-project-id="${opened.project.id}"]`).click();
    await chooseTool(main,'Level editor');
    await expect(main.locator('.world-layout canvas')).toBeVisible();
    await expect.poll(async()=>Number(await main.locator('.world-layout').getAttribute('data-source-shaders')),{timeout:90000}).toBeGreaterThan(0);
    // A false loading flag between batches is not completion. Wait for the
    // pending source-material queue and reflection worker together.
    await expect.poll(()=>main.locator('.world-layout').evaluate(element=>({
      loading:element.dataset.materialLoading,
      pending:element.dataset.pendingMaterials,
      reflections:element.dataset.reflectionLoading,
    })),{timeout:90000}).toEqual({loading:'false',pending:'0',reflections:'false'});
    const nativeViewport=await main.locator('.world-layout').evaluate(element=>({...element.dataset}));
    const nativeGeometry=await main.locator('.viewport-status').innerText();
    let nativeObjectLighting;
    if(vehiclePreview){
      const appearance=await invoke(main,'inspect_source_appearance',{projectId:opened.project.id});expect(appearance.sourceSha256).toBe(originalHash);
      const canvas=main.locator('.world-layout canvas');
      await expect.poll(()=>canvas.evaluate(node=>JSON.parse(node.dataset.gsEnvironment??'null')?.sourceObjectLighting)).toBe(!!appearance.environment);
      await expect.poll(()=>canvas.evaluate(node=>JSON.parse(node.dataset.gsObjectLighting??'null')?.pending),{timeout:90000}).toBe(false);
      nativeObjectLighting=await canvas.evaluate(node=>JSON.parse(node.dataset.gsEnvironment));
      if(appearance.environment&&!opened.project.worldEnvironment)for(const key of['ambientColor','ambientIntensity','sunColor','sunIntensity'])expect(nativeObjectLighting[key]).toEqual(appearance.environment[key]);
    }

    if(profilePreview){
      report.previewProfile.firstMapReadyMs=performance.now()-viewportStarted;
      report.previewProfile.calls=await main.evaluate(()=>performance.getEntriesByType('measure').filter(entry=>entry.name.startsWith('spark.ipc.')).map(({name,duration,startTime})=>({command:name.slice(10),ms:duration,startedAt:startTime})));
      expect(report.previewProfile.calls.some(call=>call.command==='preview_owned_cache_bitmap_batch')).toBe(true);
      report.previewProfile.gauges=await main.evaluate(()=>window.__GS_PROFILE_GAUGES__??{});
      report.previewProfile.viewport=nativeViewport;
      const spartan=opened.inspection.tags.find(tag=>tag.class==='bipd'&&tag.references.some(ref=>ref.label==='Model'&&opened.inspection.tags.some(model=>model.id===ref.targetId&&model.class==='mod2'&&/characters[\\/]cyborg(?:_mp)?[\\/]cyborg(?:_mp)?$/i.test(model.path))));
      const renderedModels=opened.project.scene.filter(object=>object.visible&&!object.sourceModel).flatMap(object=>{
        const mesh=object.kind==='Player spawn'?opened.inspection.modelMeshes?.[spartan?.id]:object.assetId?undefined:opened.inspection.modelMeshes?.[object.tagId];return mesh?[mesh]:[];
      });
      const requiredIds=[...new Set([opened.inspection.renderMesh,...renderedModels].flatMap(mesh=>mesh?.materialRanges??[]).map(range=>range.shaderTagId))];
      const requiredPrimaries=requiredIds.filter(id=>opened.inspection.tags.some(tag=>tag.id===id&&tag.primaryBitmapStatus==='resolved'));
      const loaded=new Set(nativeViewport.sourceShaderIds.split(',').map(Number));const missing=requiredPrimaries.filter(id=>!loaded.has(id));
      if(missing.length){
        const missingTags=opened.inspection.tags.filter(t=>missing.includes(t.id)).slice(0,6);
        console.log('MISSING',missing.length,JSON.stringify(missingTags),await main.locator('.forge-tool-diagnostics').allTextContents());
      }
      expect(missing).toEqual([]);
      report.previewProfile.materialCoverage={allBspAndVisibleModelShaders:requiredIds,requiredPrimaries,loadedPrimaries:requiredPrimaries.filter(id=>loaded.has(id)),visibleObjects:opened.project.scene.filter(object=>object.visible).length,sourcePreserved:true};
      report.previewProfile.performance=await main.locator('.world-layout canvas').evaluate(canvas=>JSON.parse(canvas.dataset.gsPerformance??'null'));
      report.previewProfile.process=JSON.parse((await promisify(execFile)('pwsh.exe',['-NoProfile','-File',path.resolve('scripts/profile-process-tree.ps1'),'-RootProcessId',String(child.pid)],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout);
      const canvas=main.locator('.world-layout canvas');await canvas.evaluate(element=>window.c71WorldCanvas=element);
      // Measures are sorted by request start, not completion. An earlier in-flight
      // call can be inserted before captured entries; array-length slicing
      // falsely labels it or an existing entry as a new resume request.
      const requestBoundary=await main.evaluate(()=>performance.now());await chooseTool(main,'Map library');
      const resumeStarted=performance.now();await chooseTool(main,'Level editor');await expect(canvas).toBeVisible();
      await expect(main.locator('.world-layout')).toHaveAttribute('data-material-loading','false');
      report.previewProfile.resumeMs=performance.now()-resumeStarted;
      report.previewProfile.sameCanvas=await canvas.evaluate(element=>element===window.c71WorldCanvas);expect(report.previewProfile.sameCanvas).toBe(true);
      report.previewProfile.resumeCalls=(await main.evaluate(()=>performance.getEntriesByType('measure').filter(entry=>entry.name.startsWith('spark.ipc.')).map(({name,duration,startTime})=>({command:name.slice(10),ms:duration,startedAt:startTime})))).filter(row=>row.startedAt>=requestBoundary);
      report.previewProfile.resumeRequestBoundary=requestBoundary;
      expect(report.previewProfile.resumeCalls.filter(row=>row.command.startsWith('preview_owned_'))).toEqual([]);
      if(profileSettle){
        report.previewProfile.settling={conditions:'Same retained viewport; no forced garbage collection; cumulative seconds after initial ready process sample',samples:[]};
        let previous=0;for(const seconds of [10,30]){
          await new Promise(resolve=>setTimeout(resolve,(seconds-previous)*1000));previous=seconds;
          expect(await canvas.evaluate(element=>element===window.c71WorldCanvas)).toBe(true);
          await expect(main.locator('.world-layout')).toHaveAttribute('data-material-loading','false');
          const process=JSON.parse((await promisify(execFile)('pwsh.exe',['-NoProfile','-File',path.resolve('scripts/profile-process-tree.ps1'),'-RootProcessId',String(child.pid)],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout);
          const heap=await main.evaluate(()=>{const memory=performance.memory;return memory?{used:memory.usedJSHeapSize,total:memory.totalJSHeapSize,limit:memory.jsHeapSizeLimit}:null;});
          report.previewProfile.settling.samples.push({seconds,process,heap});
        }
      }
      expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(originalHash);
    }
    expect(nativeGeometry).toMatch(/[\d,]+ visible triangles/);
    if([6,7,609].includes(opened.inspection.header.version)){
      const required=opened.inspection.resources.some(resource=>resource.name==='bitmaps.map'&&resource.required);
      const source=await main.evaluate(async id=>(await window.__TAURI_INTERNALS__.invoke('open_project',{id})).project.source,opened.project.id);
      const pinned=!!source.resourceSha256?.['bitmaps.map'];
      await expect(main.locator('.gs-texture-setup')).toHaveCount(required&&!pinned?1:0);
      report.sourceResourceGuidance={required,pinned,promptVisible:required&&!pinned,sourceHash:originalHash,hostingRuntimeIgnored:true};
    }
    await main.screenshot({path:path.join(root,'owned-native-bsp.png')});
    step(`Owned native cache ${expectedCacheVersion} opens in actual BSP viewport with source materials`,{nativeViewport,nativeGeometry,nativeObjectLighting,engineParityClaimed:false});
    if(previewOnly||contextOnly){
      const actualSource=await main.evaluate(async id=>(await window.__TAURI_INTERNALS__.invoke('open_project',{id})).project.source,opened.project.id);
      expect(actualSource.sha256).toBe(originalHash);expect(actualSource.cacheVersion).toBe(expectedCacheVersion);
      const spartan=opened.inspection.tags.find(tag=>tag.class==='bipd'&&tag.references.some(ref=>ref.label==='Model'&&ref.class===(expectedCacheVersion===5?'mode':'mod2')&&opened.inspection.tags.some(model=>model.id===ref.targetId&&model.class===ref.class&&/characters[\\/]cyborg(?:_mp)?[\\/]cyborg(?:_mp)?$/i.test(model.path))));
      if(opened.project.scene.some(object=>object.kind==='Player spawn')){expect(spartan).toBeTruthy();expect(opened.inspection.modelMeshes?.[spartan.id]?.indices.length).toBeGreaterThan(0);}
      const meshes=opened.project.scene.filter(object=>object.visible&&!object.sourceModel).flatMap(object=>{const mesh=object.kind==='Player spawn'?opened.inspection.modelMeshes?.[spartan?.id]:object.assetId?undefined:opened.inspection.modelMeshes?.[object.tagId];return mesh?[mesh]:[];});
      const ids=[...new Set([opened.inspection.renderMesh,...meshes].flatMap(mesh=>mesh?.materialRanges??[]).map(range=>range.shaderTagId))];
      const required=ids.filter(id=>opened.inspection.tags.some(tag=>tag.id===id&&tag.primaryBitmapStatus==='resolved'));
      const loaded=new Set(nativeViewport.sourceShaderIds.split(',').map(Number));const missing=required.filter(id=>!loaded.has(id));expect(missing).toEqual([]);
      const lightmaps=new Set(opened.inspection.renderMesh?.materialRanges?.filter(range=>range.hasLightmapUvs&&range.lightmapBitmapTagId!=null&&range.lightmapPage>=0).map(range=>`${range.bspIndex}:${range.lightmapPage}`)??[]);
      expect(Number(nativeViewport.sourceLightmaps)).toBeGreaterThanOrEqual(lightmaps.size);
      expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(originalHash);
      report.sourcePreview={cacheVersion:expectedCacheVersion,engine:opened.inspection.header.engine,sourceSha256:originalHash,resources:actualSource.resourceSha256??{},requiredPrimaryShaders:required,missingPrimaryShaders:missing,requiredLightmapPages:lightmaps.size,spartanTagId:spartan?.id??null,spartanModelClass:expectedCacheVersion===5?'mode':'mod2',visibleObjects:opened.project.scene.filter(object=>object.visible).length,readOnly,gameplayAccepted:false};
      step('Actual source-family preview loads every required placed/BSP primary shader and its native player-start model; original cache unchanged');
      if(previewOnly){
        await main.getByRole('button',{name:'Frame scene (F)',exact:true}).click();
        await expect(main.getByRole('combobox',{name:'View from player start',exact:true})).toHaveValue('');
        await main.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await main.screenshot({path:path.join(root,'owned-native-bsp-framed.png')});
        report.sourcePreview.framedThroughActualControl=true;
        step('Native Frame scene control changes the player view to the complete compiled BSP overview');
      }
      if(vehiclePreview)await nativeVehiclePreview(opened,originalHash);
      if(contextOnly){
        if(!pistol)throw Error('Native asset-context acceptance requires the actual pistol');
        await main.evaluate(()=>{window.__GS_PROFILE__=true;performance.clearMeasures();});
        await chooseTool(main,'Tag editor');
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');await main.locator('.tag-row').click();
        const tabs=main.getByRole('tablist',{name:'Asset contexts',exact:true}),area=main.getByRole('region',{name:'Actual model preview',exact:true}),preview=area.locator('.native-model-preview'),canvas=area.locator('canvas');
        await expect(tabs.getByRole('tab')).toHaveCount(8);await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:90000});
        await canvas.evaluate(element=>window.c71ContextCanvas=element);const camera=await canvas.getAttribute('data-gs-preview-camera');
        const radius=main.getByRole('spinbutton',{name:'Bounding radius',exact:true}),prior=await radius.inputValue();if(!contextReadOnly)await radius.fill('0.225');
        await tabs.getByRole('tab',{name:'Materials',exact:true}).click();const materialSelector=main.getByRole('combobox',{name:'Asset material',exact:true});await expect(materialSelector).toBeVisible();
        const selectedShader=Number(await materialSelector.inputValue()),usedShaders=(await preview.getAttribute('data-model-shader-ids')).split(',').map(Number);expect(usedShaders).toContain(selectedShader);
        const inspectPixels=main.getByText('Inspect bitmap pixels & reflections',{exact:true});
        if(await inspectPixels.isVisible())await inspectPixels.click();
        const inspector=main.locator('.gs-bitmap-preview:not(.gs-bitmap-compact):visible');
        const selectedBitmap=Number(await main.getByRole('combobox',{name:'Asset bitmap',exact:true}).inputValue());expect(opened.inspection.tags.find(tag=>tag.id===selectedShader).references.filter(ref=>ref.class==='bitm').map(ref=>ref.targetId)).toContain(selectedBitmap);
        await expect(inspector.getByLabel('Verified original bitmap pixels',{exact:true})).toHaveAttribute('data-source-sha256',originalHash,{timeout:90000});
        await main.screenshot({path:path.join(root,'native-context-materials.png')});
        const reflectionId=opened.inspection.tags.find(tag=>tag.id===selectedShader).shaderPreview?.reflection?.bitmapTagId;expect(reflectionId).toBeTruthy();
        await main.getByRole('combobox',{name:'Asset bitmap',exact:true}).selectOption(String(reflectionId));
        const faceSelector=main.getByRole('combobox',{name:'Cubemap face',exact:true}),pixels=inspector.getByLabel('Verified original bitmap pixels',{exact:true}),faces=[];
        await expect(faceSelector.locator('option')).toHaveCount(6);
        for(let index=0;index<6;index++){
          await faceSelector.selectOption(String(index));await expect(pixels).toHaveAttribute('data-cube-face',String(index));await expect(pixels).toHaveAttribute('data-source-sha256',originalHash);
          faces.push(await pixels.evaluate(async canvas=>({width:canvas.width,height:canvas.height,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.buffer)),v=>v.toString(16).padStart(2,'0')).join('')})));
        }
        expect(new Set(faces.map(face=>face.sha256)).size).toBeGreaterThan(1);await main.screenshot({path:path.join(root,'native-context-reflection.png')});
        await tabs.getByRole('tab',{name:'Collision',exact:true}).click();await expect(preview).toHaveAttribute('data-collision-status','ready',{timeout:90000});await expect(preview).toHaveAttribute('data-model-first-frame','true');
        const collision=await invoke(main,'preview_owned_object_collision',{projectId:opened.project.id,sourceSha256:originalHash,tagId:pistol.id});expect(collision.source).toBe('halo-model-collision');expect(collision.indices.length).toBeGreaterThan(0);
        expect(Number(await preview.getAttribute('data-collision-triangles'))).toBe(collision.indices.length/3);
        await main.screenshot({path:path.join(root,'native-context-collision.png')});
        for(const label of ['Dependencies','Native Output','Logic','Animation','Properties'])await tabs.getByRole('tab',{name:label,exact:true}).click();
        if(!contextReadOnly){await expect(radius).toHaveValue('0.225');await main.keyboard.press('Control+z');await expect(radius).toHaveValue(prior);await main.keyboard.press('Control+y');await expect(radius).toHaveValue('0.225');}
        else await expect(radius).toHaveValue(prior);
        await tabs.getByRole('tab',{name:'Collision',exact:true}).click();await expect(preview).toHaveAttribute('data-collision-status','ready');
        await tabs.getByRole('tab',{name:'Properties',exact:true}).click();await expect(preview).toHaveAttribute('data-model-first-frame','true');
        expect(await canvas.evaluate(element=>element===window.c71ContextCanvas)).toBe(true);expect(await canvas.getAttribute('data-gs-preview-camera')).toBe(camera);
        const calls=await main.evaluate(()=>performance.getEntriesByType('measure').filter(entry=>entry.name.startsWith('spark.ipc.')).map(({name,duration})=>({command:name.slice(10),ms:duration})));
        expect(calls.filter(call=>call.command==='preview_owned_object_collision')).toHaveLength(1);
        let editEvidence={undoRedoSaveReopen:false,compilerRan:false,gameplayAccepted:false};
        if(!contextReadOnly){
        await main.keyboard.press('Control+s');await expect.poll(async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.tagEdits.find(edit=>edit.tagId===pistol.id&&edit.fieldKey==='bounding-radius')?.value).toBe(.225);
        const smart=main.locator('.smart-edit:visible').first();await smart.locator('summary').first().click();await smart.getByRole('button',{name:'Review save plan',exact:true}).click();await expect(smart.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy');await smart.getByRole('button',{name:'Save validated map copy',exact:true}).click();await expect(smart.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready');
        const edited=(await invoke(main,'open_project',{id:opened.project.id})).project,build=edited.builds.at(-1);
        const proof=JSON.parse(await fs.readFile(path.join(root,'library/jobs',build.id,'smart-edit-receipt.json'),'utf8'));expect(proof.compilerRan).toBe(false);expect(proof.allOtherBytesPreserved).toBe(true);
        const tool=name=>path.join(path.resolve(invaderDirectory),name+'.exe'),run=runOwned,tags=path.join(root,'independent-native-tags');
        expect((await run(tool('invader-info'),['-T','crc32_mismatched',build.output],{windowsHide:true,timeout:30000})).stdout.trim()).toBe('0');
        await run(tool('invader-extract'),['-s',pistol.path+'.weapon','-t',tags,build.output],{windowsHide:true,timeout:30000});
        const readback=Number((await run(tool('invader-edit'),['-t',tags,'-G','bounding_radius',pistol.path+'.weapon'],{windowsHide:true,timeout:30000})).stdout.trim());expect(readback).toBeCloseTo(.225,6);
        await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${opened.project.id}"]`).click();await chooseTool(main,'Tag editor');await expect(radius).toHaveValue('0.225');
        editEvidence={...editEvidence,undoRedoSaveReopen:true,output:build.output,outputSha256:build.sha256,independentInvaderReadback:readback};
        }else{
          const unchanged=(await invoke(main,'open_project',{id:opened.project.id})).project;
          expect(unchanged.tagEdits).toEqual(opened.project.tagEdits);expect(unchanged.builds).toEqual(opened.project.builds);
        }
        report.assetContexts={sourceSha256:originalHash,tagId:pistol.id,selectedShader,selectedBitmap,usedShaders,reflectionInspection:{tagId:reflectionId,faces},collisionTriangles:collision.indices.length/3,sameCanvas:true,sameCamera:true,collisionReads:1,calls,readOnly:contextReadOnly,...editEvidence};
        let playable;
        const candidates=opened.inspection.tags.filter(tag=>tag.class==='snd!').sort((a,b)=>Number(/teleporter_loop/.test(b.path))-Number(/teleporter_loop/.test(a.path))).slice(0,8);
        for(const tag of candidates){const inspected=await invoke(main,'inspect_sound',{projectId:opened.project.id,tagId:tag.id});if(inspected.sourceSha256!==originalHash)throw Error('Native sound source differs');if(inspected.permutations.some(sample=>sample.available)){playable=tag;break;}}
        if(!playable)throw Error('No playable native sound in the bounded context acceptance selection');
        await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(playable.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('snd!');await main.locator('.tag-row').click();
        const sound=main.locator('.sound-inspector');await expect(sound.getByRole('button',{name:'Play sample',exact:true})).toBeVisible();await sound.getByText('Sample details & options',{exact:true}).click();await sound.getByRole('checkbox',{name:'Repeat sample',exact:true}).check();
        let meter,done;const meterPath=process.env.SPARK_LIFECYCLE_AUDIO_METER;
        if(meterPath){meter=spawn(path.resolve(meterPath),[String(child.pid),path.join(root,'context-audio-output.json'),'6'],{windowsHide:true,stdio:['ignore','ignore','pipe']});await finishStorage.trackProcess(meter);let stderr='';meter.stderr.on('data',data=>stderr+=data.toString());done=new Promise(resolve=>meter.once('exit',code=>resolve({code,stderr})));}
        await sound.getByRole('button',{name:'Play sample',exact:true}).click();await expect(sound.locator('[data-audition-state]')).toHaveAttribute('data-audition-state','playing');await main.waitForTimeout(2000);
        await tabs.getByRole('tab',{name:'Properties',exact:true}).click();await expect(sound.locator('[data-audition-state]')).toHaveAttribute('data-audition-state','idle');await tabs.getByRole('tab',{name:'Sound',exact:true}).click();await expect(sound.getByRole('checkbox',{name:'Repeat sample',exact:true})).toBeChecked();
        report.assetContexts.sound={tagId:playable.id,path:playable.path,playedThenStoppedOnContextChange:true,retainedSampleOptions:true,humanHearingAccepted:false};
        if(done){const result=await done;expect(result).toEqual({code:0,stderr:''});const output=JSON.parse(await fs.readFile(path.join(root,'context-audio-output.json'),'utf8'));const peak=Math.max(0,...output.readings.flatMap(row=>row.sessions.map(session=>session.Peak)));expect(peak).toBeGreaterThan(.0001);report.assetContexts.sound.windowsOwnedSessionPeak=peak;}
        await main.screenshot({path:path.join(root,'native-context-sound.png')});
        await nativeTagAnimation(opened);
        if(process.env.SPARK_LIFECYCLE_MACHINIMA==='1')await nativeMachinimaCapture(opened);
        expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(originalHash);
        step(contextReadOnly?'Actual read-only asset contexts retain native materials/cubemap/collision/animation/audio without editing tags or creating a build':'Actual asset contexts retain one native preview/camera, reuse real collision, and preserve Undo/Save/reopen and independently read native output',report.assetContexts);
      }
    }else{
    if(process.env.SPARK_LIFECYCLE_ANIMATION==='1')await nativeTagAnimation(opened);
    await chooseTool(main,'Tag editor');
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
    await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^pistol$/})}).click();
    let radius=main.getByRole('spinbutton',{name:'Bounding radius',exact:true});
    const prior=await radius.inputValue();await radius.fill('0.225');await radius.press('Tab');
    await main.keyboard.press('Control+z');await expect(radius).toHaveValue(prior);await main.keyboard.press('Control+y');await expect(radius).toHaveValue('0.225');
    if(repeatedEdits){
      // New projects deliberately default to no automatic backups. Exercise
      // that contract first, then opt this owned test project into its bounded
      // three-backup policy through the real UI before measuring retention.
      const initialBackups=await invoke(main,'project_backup_overview',{projectId:opened.project.id});
      expect(initialBackups.automaticRetention).toBe(0);expect(initialBackups.automatic.count).toBe(0);
      expect(await invoke(main,'create_project_snapshot',{projectId:opened.project.id,reason:'periodic'})).toBeNull();
      await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
      const backupSettings=main.getByRole('region',{name:'Storage and cache settings',exact:true});
      await backupSettings.getByLabel('Maximum automatic map backups',{exact:true}).selectOption('3');
      await backupSettings.getByRole('button',{name:'Save limit',exact:true}).click();
      await expect.poll(async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.automaticBackupRetention).toBe(3);
      await chooseTool(main,'Tag editor');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
      await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^pistol$/})}).click();
      await expect(radius).toHaveValue('0.225');
      const baseline=await storageSample('textured-map-and-preview-ready');
      const rows=[];let previous=.225;
      for(let index=0;index<editCount;index++){
        const value=Number((.226+index*.001).toFixed(3));
        await radius.fill(String(value));await radius.press('Tab');
        await main.keyboard.press('Control+z');await expect(radius).toHaveValue(String(previous));
        await main.keyboard.press('Control+y');await expect(radius).toHaveValue(String(value));
        await main.keyboard.press('Control+s');
        await expect.poll(async()=>{
          const file=path.join(root,'library/projects',opened.project.id,'project.gsproject');
          const project=JSON.parse(await fs.readFile(file,'utf8'));
          return project.tagEdits.find(edit=>edit.tagId===pistol.id&&edit.fieldKey==='bounding-radius')?.value;
        }).toBe(value);
        const snapshot=await invoke(main,'create_project_snapshot',{projectId:opened.project.id,reason:'periodic'});
        rows.push({index:index+1,value,snapshotId:snapshot?.id??null});previous=value;
        await physicalSample(`native-edit-${index+1}`);
        if((index+1)%5===0)await storageSample(`saved-edit-${index+1}`);
      }
      const backups=await invoke(main,'project_backup_overview',{projectId:opened.project.id});
      expect(backups.automaticRetention).toBe(3);expect(backups.automatic.count).toBe(3);expect(backups.automaticAtCapacity).toBe(true);
      expect(rows.filter(row=>row.snapshotId!==null)).toHaveLength(3);expect(backups.recovery.valid).toBe(true);
      const recoveryLeaves=(await fs.readdir(path.join(root,'library/projects',opened.project.id))).filter(name=>name.startsWith('project.gsproject.bak'));
      expect(recoveryLeaves).toEqual(['project.gsproject.bak']);
      report.repeatedEdits={count:rows.length,rows,backups,peakIsSampled:true,notAnOsOrGpuQuota:true};
      // Return to the original value so the existing independent native export
      // readback remains comparable. Reopen only this same project/document.
      await radius.fill('0.225');await radius.press('Tab');await main.keyboard.press('Control+s');
      await expect.poll(async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.tagEdits.find(edit=>edit.tagId===pistol.id&&edit.fieldKey==='bounding-radius')?.value).toBe(.225);
      const stoppedPid=child.pid;await browser.close();await stopQaProcess(child);await launchNative();
      // The replacement WebView has its own Page; never carry a locator from
      // the deliberately crashed process into the recovery acceptance checks.
      radius=main.getByRole('spinbutton',{name:'Bounding radius',exact:true});
      report.repeatedEdits.ownedProcessCrashRecovery={stoppedPid,restartedPid:child.pid,libraryReused:true,acknowledgedSaveOnly:true};
      if(profilePreview){expect(report.previewProfile.firstMapReadyMs).toBeGreaterThan(0);expect(report.previewProfile.sameCanvas).toBe(true);expect(report.previewProfile.restarts).toHaveLength(1);}
      await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${opened.project.id}"]`).click();
      await chooseTool(main,'Tag editor');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);
      await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');
      await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^pistol$/})}).click();await expect(radius).toHaveValue('0.225');
      const final=await storageSample(`same-project-reopened-after${editCount}-edits`);
      const projectBytes=sample=>sample.folders.find(folder=>folder.label==='Projects & preserved originals')?.measurement?.logicalBytes;
      const growth=projectBytes(final)-projectBytes(baseline);expect(Number.isFinite(growth)).toBe(true);expect(growth).toBeLessThan(32*1024**2);
      report.repeatedEdits.projectLogicalGrowthBytes=growth;
      report.repeatedEdits.sampledPeakPrivateBytes=Math.max(...report.storageSamples.map(row=>Number(row.process.privateBytes)));
      const comparable=report.storageSamples.find(row=>row.phase===`saved-edit-${editCount}`);
      const memoryGrowth=Number(comparable.process.privateBytes)-Number(baseline.process.privateBytes);
      expect(Number.isFinite(memoryGrowth)).toBe(true);expect(memoryGrowth).toBeLessThan(512*1024**2);
      report.repeatedEdits.comparablePrivateMemoryGrowthBytes=memoryGrowth;
      step(`${editCount} genuine native tag edits, author Undo/Redo, immediate saves and same-project reopen remain bounded`,{edits:editCount,projectLogicalGrowthBytes:growth});
      await chooseTool(main,'Settings & tools');await main.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
      const storage=main.getByRole('region',{name:'Storage and cache settings',exact:true});
      await storage.getByLabel('Maximum automatic map backups',{exact:true}).selectOption('0');await storage.getByRole('button',{name:'Save limit',exact:true}).click();
      await expect.poll(async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.automaticBackupRetention).toBe(0);
      expect(await invoke(main,'create_project_snapshot',{projectId:opened.project.id,reason:'periodic'})).toBeNull();
      const disabled=await invoke(main,'project_backup_overview',{projectId:opened.project.id});expect(disabled.automatic.count).toBe(3);expect(disabled.recovery.valid).toBe(true);
      await storage.getByRole('button',{name:'Back up now',exact:true}).click();
      await expect.poll(async()=>(await invoke(main,'project_backup_overview',{projectId:opened.project.id})).manual.count).toBe(backups.manual.count+1);
      await storage.getByRole('button',{name:'Review 3 old automatic backups',exact:true}).click();
      await storage.getByLabel('Remove these reviewed automatic backups.',{exact:true}).check();await storage.getByRole('button',{name:'Remove reviewed backups',exact:true}).click();
      await expect.poll(async()=>(await invoke(main,'project_backup_overview',{projectId:opened.project.id})).automatic.count).toBe(0);
      const cleaned=await invoke(main,'project_backup_overview',{projectId:opened.project.id});expect(cleaned.manual.count).toBe(backups.manual.count+1);expect(cleaned.safety.count).toBe(backups.safety.count);expect(cleaned.recovery.valid).toBe(true);
      await storage.getByLabel('Maximum automatic map backups',{exact:true}).selectOption('3');await storage.getByRole('button',{name:'Save limit',exact:true}).click();
      await expect.poll(async()=>(await invoke(main,'open_project',{id:opened.project.id})).project.automaticBackupRetention).toBe(3);
      report.repeatedEdits.explicitBackupReview={disabled,cleaned,manualBackupPreserved:true,automaticRotationClaimed:false};
      const locations=await invoke(main,'storage_mod_locations');expect(locations.modDirectory).toBe(path.join(root,'library/Mods'));expect(await fs.stat(locations.modDirectory).catch(()=>null)).toBeNull();
      report.repeatedEdits.modFolderReadDidNotAllocate=true;
      await chooseTool(main,'Tag editor');await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(pistol.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('weap');await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^pistol$/})}).click();await expect(radius).toHaveValue('0.225');
      step('Real Storage controls save None and manual backup, review exact automatic snapshots, and retain recovery/manual checkpoints');
    }
    await main.getByRole('tab',{name:'Properties',exact:true}).click();
    const smart=main.locator('.smart-edit:visible').first();await smart.locator('summary').first().click();
    await smart.getByRole('button',{name:'Review save plan',exact:true}).click();
    await expect(smart.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy');
    await smart.getByRole('button',{name:'Save validated map copy',exact:true}).click();
    await expect(smart.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready');
    const edited=(await invoke(main,'open_project',{id:opened.project.id})).project,build=edited.builds.at(-1);
    const proof=JSON.parse(await fs.readFile(path.join(root,'library','jobs',build.id,'smart-edit-receipt.json'),'utf8'));
    expect(proof.compilerRan).toBe(false);expect(proof.allOtherBytesPreserved).toBe(true);
    const run=runOwned,tool=name=>path.join(path.resolve(invaderDirectory),name+'.exe');
    const crc=await run(tool('invader-info'),['-T','crc32_mismatched',build.output],{windowsHide:true,timeout:30000});expect(crc.stdout.trim()).toBe('0');
    const tags=path.join(root,'independent-native-tags');
    await run(tool('invader-extract'),['-s',pistol.path+'.weapon','-t',tags,build.output],{windowsHide:true,timeout:30000});
    const readback=await run(tool('invader-edit'),['-t',tags,'-G','bounding_radius',pistol.path+'.weapon'],{windowsHide:true,timeout:30000});
    expect(Number(readback.stdout.trim())).toBeCloseTo(.225,6);
    expect(crypto.createHash('sha256').update(await fs.readFile(path.resolve(nativeMap))).digest('hex')).toBe(originalHash);
    step('Real native tag edit, Undo/Redo, Save and direct map export pass independent Invader extraction/readback; original is unchanged',{sourceSha256:originalHash,output:build.output,outputSha256:build.sha256,readback:Number(readback.stdout.trim()),compilerRan:false});
    if(process.env.SPARK_LIFECYCLE_EXPORT==='1'){
      const exporter=smart.locator('.map-export');await exporter.locator('summary').click();
      const modDirectory=path.join(root,'library/Mods');expect(await fs.stat(modDirectory).catch(()=>null)).toBeNull();
      const destinations=exporter.getByLabel('Map export runtime',{exact:true});
      await expect(destinations).toBeEnabled();
      await expect(destinations.locator('option[value="mccSteam"]')).toHaveCount(1);
      await expect(destinations.locator('option[value="haloCustomEdition"]')).toHaveCount(0);
      expect(await fs.stat(modDirectory).catch(()=>null)).toBeNull();
      await exporter.getByLabel('Map export runtime',{exact:true}).selectOption('mccSteam');
      await exporter.getByRole('button',{name:'Export to mods folder',exact:true}).click();
      await expect(exporter.getByRole('status')).toContainText('Native map exported and hash-verified.');
      const outputPath=await exporter.getByRole('status').locator('code').first().innerText();
      const exportHash=crypto.createHash('sha256').update(await fs.readFile(outputPath)).digest('hex');expect(exportHash).toBe(build.sha256);
      const before=await fs.readdir(modDirectory);
      await exporter.getByRole('button',{name:'Export to mods folder',exact:true}).click();
      await expect(exporter.getByRole('status')).toContainText('Existing identical export verified.');
      expect(await fs.readdir(modDirectory)).toEqual(before);
      expect((await run(tool('invader-info'),['-T','crc32_mismatched',outputPath],{windowsHide:true,timeout:30000})).stdout.trim()).toBe('0');
      report.nativeExport={output:outputPath,sha256:exportHash,reused:true,incompatibleRuntimeFilteredBeforeFolderCreation:true};
      step('Actual desktop exports the native map into the configured default, reuses identical bytes and filters unsupported target before allocation');
    }
    // Opening a built cache deliberately activates a new document. Complete
    // source-owned export before this handoff, then verify the independent map.
    const output=await invoke(main,'open_built_map',{projectId:opened.project.id,buildId:build.id});
    expect(output.inspection.tags.find(tag=>tag.class==='weap'&&tag.path===pistol.path).fields.find(field=>field.key==='bounding-radius').value).toBeCloseTo(.225,6);
    }
  }
  if(worldTracing)expect(report.tracedPlay).toHaveLength(process.env.SPARK_QA_REVISE_PLAY==='1'?2:1);
  expect(report.errors).toEqual([]);report.complete=true;
}catch(error){report.errors.push(String(error));report.failureStack=error.stack;process.exitCode=1;
  if(ceScenery){
    const lines=String(error.stack??error).replace(/\x1b\[[0-9;]*m/g,'').split('\n').map(s=>s.trim());
    console.error('CE scenery failure',JSON.stringify({
      reason:lines[0],control:lines.find(s=>/waiting for (?:locator|getBy)|locator resolved to/.test(s)),
      blockedBy:lines.find(s=>s.includes('intercepts pointer events')),
      location:lines.filter(s=>s.startsWith('at ')&&/lifecycle-native|helpers\//.test(s)).slice(0,3),
    }));
  }
  if(browser){
  report.failureWindows=await Promise.all(pages().map(async(page,i)=>{await page.screenshot({path:path.join(root,`failure-window-${i}.png`)}).catch(()=>{});return{url:page.url(),label:await page.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label).catch(()=>null),workspace:await page.locator('.gs-workspace-shell').getAttribute('data-workspace').catch(()=>null),body:(await page.locator('body').innerText().catch(()=>'')).slice(0,2500),tail:(await page.locator('body').innerText().catch(()=>'')).slice(-4000)};}));
}
  report.nativeFailureLogs=main&&!main.isClosed()?await Promise.race([invoke(main,'bootstrap').then(value=>value.logs.filter(row=>!report.megaWorldCreation?.projectId||row.projectId===report.megaWorldCreation.projectId).slice(-500)).catch(()=>[]),new Promise(resolve=>setTimeout(()=>resolve([]),3000))]):[];
  if(report.megaWorldCreation){
    // Preserve bounded native error geometry before the owned failed job is
    // disposed. A compiler diagnostic must survive cleanup, not its SDK tree.
    report.megaWorldCreation.nativeErrorGeometry=[];report.megaWorldCreation.failedSourceFiles=[];
    if(report.megaWorldCreation.projectId)report.megaWorldCreation.failedPlan=await invoke(main,'open_project',{id:report.megaWorldCreation.projectId}).then(value=>value.project.bspAssembly).catch(()=>null);
    let visited=0,total=0;const sourceFiles=[];
    const inspectErrors=async(directory,depth=0)=>{if(depth>8||++visited>256)return;for(const row of await fs.readdir(directory,{withFileTypes:true}).catch(()=>[])){
      const file=path.join(directory,row.name),info=await fs.lstat(file);if(info.isSymbolicLink())continue;
      if(info.isDirectory()&&!/^(?:tags|sdk-tags|bsp-dependencies-\d+)$/.test(row.name))await inspectErrors(file,depth+1);
      else if(info.isFile()&&row.name==='connected.jms'&&info.size<=16*1024**2)sourceFiles.push(file);
      else if(info.isFile()&&/\.wrl$/i.test(row.name)&&info.size<=256*1024&&total+info.size<=512*1024){const bytes=await fs.readFile(file);total+=bytes.length;report.megaWorldCreation.nativeErrorGeometry.push({file:path.relative(root,file),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),text:bytes.toString('utf8')});}
    }};
    await inspectErrors(path.join(root,'library','jobs'));
    for(const file of sourceFiles)try{
      if(report.megaWorldCreation.failedSourceFiles.length>=1)break;
      await finishStorage.retain(file,'One exact failed native JMS source for collision-error diagnosis before parent disposal');
      report.megaWorldCreation.failedSourceFiles.push({file,bytes:(await fs.stat(file)).size,sha256:crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')});
      const lines=(await fs.readFile(file,'utf8')).trim().split(/\r?\n/);let at=8;const count=Number(lines[at++]),materials=[];
      for(let i=0;i<count;i++){materials.push(lines[at++]);at++;}at+=3;
      const vertexCount=Number(lines[at++]),vertices=[];
      for(let i=0;i<vertexCount;i++){at++;const position=lines[at++].split(/\s+/).map(Number);at+=3;const uv=[Number(lines[at++]),Number(lines[at++])];at++;vertices.push({position,uv});}
      const triangleCount=Number(lines[at++]),triangles=[];
      for(let i=0;i<triangleCount;i++){
        at++;const material=Number(lines[at++]),ids=lines[at++].split(/\s+/).map(Number);
        if(materials[material].includes('@')||materials[material].startsWith('+'))continue;
        const v=ids.map(id=>vertices[id]),a=v[1].position.map((x,k)=>x-v[0].position[k]),b=v[2].position.map((x,k)=>x-v[0].position[k]);
        const area=Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]),maxEdge=Math.max(a.reduce((n,x)=>n+x*x,0),b.reduce((n,x)=>n+x*x,0),a.reduce((n,x,k)=>n+(x-b[k])**2,0));
        const u=v.map(x=>x.uv),uvArea=Math.abs((u[1][0]-u[0][0])*(u[2][1]-u[0][1])-(u[1][1]-u[0][1])*(u[2][0]-u[0][0]));
        triangles.push({index:i,material:materials[material],quality:area/maxEdge,uvArea,vertices:v});
      }
      const worst=triangles.sort((a,b)=>a.quality-b.quality).slice(0,8),neighbors=[];
      for(const tri of worst.slice(0,3))for(const other of triangles){if(other.index===tri.index)continue;const shared=other.vertices.filter(v=>tri.vertices.some(w=>Math.hypot(...v.position.map((n,k)=>n-w.position[k]))<.001));if(shared.length>=2&&neighbors.length<24)neighbors.push({of:tri.index,...other});}
      report.megaWorldCreation.nativeSourceGeometry={vertices:vertexCount,triangles:triangleCount,renderTriangles:triangles.length,worst,neighbors};
    }catch(error){report.megaWorldCreation.nativeSourceDiagnosticError=String(error);}
  }
  // Preserve the primary assertion before native teardown can fail. Cleanup
  // diagnostics must never erase the actual acceptance failure.
  await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));
}
finally{
  // Successful acceptance closes the actual application normally before
  // sealing its regenerable cache. Abrupt termination leaves WebView writers
  // flushing files after the parent exits; those files must never be deleted
  // against an unstable hash inventory.
  // A browser connection can exist on chrome-error:// before any app page
  // is admitted. That owned startup failure has no save/close UI; proceed to
  // the existing bounded process stop instead of waiting for a nonexistent page.
  if(browser&&main){
    try{for(const page of pages().reverse()){if(!page.isClosed()){console.log('NATIVE_CLOSE_REVIEW',JSON.stringify({scope:report.scope,url:page.url(),at:new Date().toISOString()}));await close(page,'save');}}if(child)await waitForQaExit(child);report.gracefulAppClose=true;}
    catch(error){
      report.complete=false;report.errors.push('Normal QA app close failed: '+String(error));process.exitCode=1;
      report.closeFailure=await Promise.all(pages().map(async(page,index)=>{
        await page.screenshot({path:path.join(root,`close-failure-${index}.png`)}).catch(()=>{});
        return{url:page.url(),body:(await page.locator('body').innerText().catch(()=>'' )).slice(-16384)};
      }));
    }
  }
  await browser?.close().catch(()=>{});
  if(child?.exitCode===null)try{await stopQaProcess(child);}catch(error){report.complete=false;report.errors.push('Owned QA process stop failed: '+String(error));process.exitCode=1;await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));}
  if(finishStorage){try{
    if(child)await waitForQaExit(child);
    // The app can exit before the embedded browser that writes this QA profile.
    if(debugPort)await expect.poll(()=>
      fetch('http://127.0.0.1:'+debugPort+'/json/version',{signal:AbortSignal.timeout(1000)})
        .then(()=>true,()=>false),{timeout:10000}).toBe(false);
    // Windows may add this legacy junction inside the disposable profile.
    // Unlink only that alias, never follow it or accept a different target.
    if(process.env.SPARK_QA_LOCAL_PACKAGE==='1'){
      let parent=root;
      for(const part of ['recipient','AppData','Local','Microsoft','Windows','INetCache','Content.IE5']){
        const entry=path.join(parent,part);
        const stat=await fs.lstat(entry).catch(e=>{if(e.code!=='ENOENT')throw e;});
        if(!stat)break;
        if(stat.isSymbolicLink()){
          if(part!=='Content.IE5'||path.toNamespacedPath(await fs.readlink(entry))!==path.toNamespacedPath(path.join(parent,'IE')))
            throw Error('Unexpected link in disposable Windows profile');
          await fs.unlink(entry);
          await fs.mkdir(entry);
        }
        parent=entry;
      }
    }
    // Tests own these fresh namespaces, on failure too. A deliberate geometry
    // fixture is the only large retained payload; source recipes/receipts live
    // outside scratch. No abandoned browser profile or full library is kept.
    // Geometry acceptance already performed independent readback above. Its
    // generated test map remains disposable; the source recipe and compact
    // hashes are sufficient to reproduce it without another retained cache.
    // A diagnostic failure must not leave owned writer payloads behind.
    try{await physicalSample('before-cleanup');}
    catch(error){report.complete=false;report.errors.push('Pre-cleanup measurement failed: '+String(error));process.exitCode=1;}
    await finishStorage(report.complete?'passed':'failed');
  }catch(error){report.complete=false;report.errors.push(String(error));process.exitCode=1;}}
  await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));
  await physicalSample('after-cleanup');
  await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));
  process.off('SIGINT',interrupt);process.off('SIGTERM',interrupt);
  console.log(JSON.stringify({complete:report.complete,cases:report.cases.length,errors:report.errors,failureStack:report.failureStack?.slice(0,850)}));
}
