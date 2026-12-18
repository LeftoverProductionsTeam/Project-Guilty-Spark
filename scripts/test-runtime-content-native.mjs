// Opt-in real desktop acceptance. Uses native IPC and original files read-only;
// all destination content belongs to the existing bounded disposable QA owner.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {nativeDedicatedServer} from './native-dedicated-server.mjs';
import {encodeHaloSourceTiff} from '../src/haloTiff.ts';
import {chromium,expect} from '@playwright/test';
import {beginQaStorage,assertQaOutputPath,waitForQaExit,stopQaProcess} from './native-qa-storage.mjs';
import {chooseTool,openDrawer,openStudioMenu,revealPagedControl} from '../tests/ui/helpers/navigation.ts';
const [executable,output,runtimes]=process.argv.slice(2);
const vrEditor=process.env.SPARK_QA_VR_EDITOR==='1';
const vrForerunner=process.env.SPARK_QA_FORERUNNER_VR_ROOT;
const bspPassage=process.env.SPARK_QA_BSP_PASSAGE==='1';
const bumpMaps=process.env.SPARK_QA_BUMP_MAPS==='1';
const bumpSource='Halo Custom Edition/maps/ratrace.map';
const firstRunCe=process.env.SPARK_QA_FIRST_RUN_CE==='1';
const stockCe='Halo Custom Edition/maps/bloodgulch.map';
const dedicatedLifecycleOnly=process.env.SPARK_QA_DEDICATED_EMPTY_STATE==='1';
const sharedMapFixture=process.env.SPARK_QA_SHARED_MAP;
const reshareCredits=process.env.SPARK_QA_RESHARE_CREDITS;
const forerunnerRoot=process.env.SPARK_QA_SHARED_MAP_FORERUNNER;
if(!executable||!output||!runtimes)throw Error('Choose the exact QA application, fresh output and owned Runtimes folder');
const root=await assertQaOutputPath(path.resolve(output));
const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
const report={schemaVersion:1,scope:reshareCredits?'Windows Share ZIP attribution round trip':bspPassage?'Windows Workshop tunnel and cavern authoring':bumpMaps?'Windows native stock BSP bump textures':vrEditor?'Windows native WebXR and SteamVR readiness':firstRunCe?'Windows desktop first-run and unchanged native CE cache acceptance':'Actual desktop shared content; opt-in headless native engine startup is distinct from gameplay or joining',cases:[],errors:[],complete:false,gameplayAccepted:false,originalsUnchanged:false};
const source=path.resolve(runtimes),shared=path.join(root,'shared-content');
const originals=bspPassage||reshareCredits?[]:bumpMaps?[bumpSource,'Halo Custom Edition/maps/bitmaps.map']:firstRunCe||vrEditor?[stockCe]:sharedMapFixture?['OpenCE/maps/ui.map'] : ['OpenCE/halo.exe','OpenCEFaber/halo.exe','Chupathingy/halo.exe','Chupathingy/chupathingy.exe','Halo Custom Edition/haloce.exe','Halo Custom Edition/maps/ui.map','Halo Custom Edition/maps/bitmaps.map','Halo Custom Edition/maps/sounds.map','Halo Custom Edition/maps/loc.map','OpenCE/maps/ui.map','OpenH1-Windows/halo.exe','OpenH1-Windows/openh1.assets','OpenH1-Linux-VR/bin/openh1'];
const before=Object.fromEntries(await Promise.all(originals.map(async p=>[p,await hash(path.join(source,p))])));
report.verifiedInputs=before;
report.appSha256=await hash(path.resolve(executable));
await fs.mkdir(root);
const finish=await beginQaStorage(root,{workflow:'runtime-content',appSha256:report.appSha256,reservationBytes:(dedicatedLifecycleOnly?4096:1536)*1024**2});
const app=path.join(root,'application/GuiltySpark.exe');
let child,browser,page,engineOutput='',engineTail='';
const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));const consolePort=listener.address().port;await new Promise(resolve=>listener.close(resolve));
const qaEngineEnvironment={HALO_EXIT_AFTER:'20',HALO_TELNET_CONSOLE:'true',HALO_TELNET_CONSOLE_PORT:String(consolePort),HALO_NET_ONLINE:'false',HALO_NET_PUBLIC_LOBBY:'false',HALO_NET_JOIN_FROM_CLIPBOARD:'false',HALO_HIDDEN_WINDOW:'true',HALO_NULL_RENDERER:'true',HALO_CONSOLE_LOG:'all',HALO_DISCORD_PRESENCE:'off',HALO_UPDATE_AUTO:'false',HALO_CRASH_REPORTS:'no',SDL_AUDIO_DRIVER:'dummy',SDL_VIDEO_DRIVER:'dummy'};
const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
try{
for(const name of ['application','library','webview','shared-content'])await finish.createScratch(name);
await fs.copyFile(path.resolve(executable),app,fs.constants.COPYFILE_EXCL);expect(await hash(app)).toBe(report.appSha256);
if(!firstRunCe&&!vrEditor&&!bumpMaps&&!bspPassage&&!reshareCredits){
 await fs.mkdir(path.join(shared,'maps'));
 await fs.copyFile(path.join(source,'OpenCE/maps/ui.map'),path.join(shared,'maps/ui.map'),fs.constants.COPYFILE_EXCL);
}
 await startSpark();
 if(!firstRunCe){
  const bootstrap=await call('bootstrap');await call('save_settings',{settings:{...bootstrap.settings,onboardingCompleted:true}});await page.reload();
 }
 if(firstRunCe){
  await firstRunWithoutTools();
 }else if(bspPassage){
  await verifyWorkshopPassage();
 }else if(bumpMaps){
  await verifyBumpMaps();
 }else if(vrEditor){
  await verifyVrEditor();
  if(vrForerunner)await verifyVrCampaignAndRuntime();
 }else if(reshareCredits){
  await shareCreditsRoundTrip();
 }else if(sharedMapFixture){
  if(!forerunnerRoot)throw Error('Select the installed Forerunner folder for shared-map acceptance');
  await sharedMapRoundTrip();
 }else if(dedicatedLifecycleOnly){
  const registration={id:'qa-chupa-lifecycle',runtimeId:'chupathingyCe',root:path.join(source,'Chupathingy'),executable:path.join(source,'Chupathingy/chupathingy.exe'),dataRoot:null,version:null,networkVersion:null};
  expect((await call('inspect_runtime_registration',{registration})).validation).toBe('pass');
  await call('register_runtime',{registration});
  await nativeDedicatedServer({page,root,call,expect,receipt:report,emptyGameLifecycle:true,trackProcess:child=>finish.trackProcess(child),createScratch:name=>finish.createScratch(name),checkpoint:async phase=>{report.nativePhase=phase;await fs.writeFile(path.join(root,'native-progress.json'),JSON.stringify(report,null,2));console.log('DEDICATED_LIFECYCLE',phase);}});
  report.cases.push({name:'Two real Chupathingy clients leave an owned Xbox game; staged and non-playing game identities remain distinct',passed:true});
 }else{
 const registrations=[['ce','haloCustomEdition','Halo Custom Edition','haloce.exe',null],['upstream','openCe','OpenCE','halo.exe',shared],['faber','openCe','OpenCEFaber','halo.exe',shared],['chupa','chupathingyCe','Chupathingy','halo.exe',shared],['openh1','openCe','OpenH1-Windows','halo.exe',shared]].map(([id,runtimeId,folder,exe,dataRoot])=>({id,runtimeId,root:path.join(source,folder),executable:path.join(source,folder,exe),dataRoot,version:null,networkVersion:null}));
 for(const registration of registrations){const inspected=await call('inspect_runtime_registration',{registration});expect(inspected.validation).toBe('pass');await call('register_runtime',{registration});}
 let profiles=await call('list_runtime_registrations');expect(profiles.length).toBe(5);expect(profiles.filter(p=>p.runtimeId==='openCe').length).toBe(3);
 expect(profiles.find(p=>p.id==='chupa').executable.toLowerCase()).toContain('chupathingy.exe');
 report.cases.push({name:'Five genuine installed engine profiles coexist, including OpenH1 Windows; exact Chupathingy launcher resolves to game',passed:true});
 // Exercise the user-facing repair, not just the backend command. The owned
 // shared library starts empty, so the first UI action must create all banks.
 await chooseTool(page,'Settings & tools');
 await page.getByRole('group',{name:'Halo versions',exact:true}).getByRole('button',{name:/^ChupathingyCE · Connected/}).click();
 await page.getByRole('button',{name:'Runtime folders…',exact:true}).click();
 const ceSetup=page.getByRole('button',{name:'Set up Custom Edition maps',exact:true,includeHidden:true});
 await revealPagedControl(ceSetup);
 const firstSetup=performance.now();await ceSetup.click();
 await expect(page.getByText('Custom Edition support ready: 3 banks added, 0 reused. Original files are unchanged.',{exact:true})).toBeVisible();
 const firstSetupMs=Math.round(performance.now()-firstSetup),repeatSetup=performance.now();
 const prepared={copied:['bitmaps.map','loc.map','sounds.map'],bytesCopied:0};
 for(const name of prepared.copied)prepared.bytesCopied+=(await fs.stat(path.join(shared,'maps_ce',name))).size;
 report.ceResourceSetupThroughActualControls=true;
 const reused=await call('prepare_runtime_ce_resources',{registrationId:'faber',expectedDataRoot:shared});expect(reused.bytesCopied).toBe(0);expect(reused.reused.length).toBe(3);
 const repeatSetupMs=Math.round(performance.now()-repeatSetup);
 for(const name of ['bitmaps.map','sounds.map','loc.map'])expect(await hash(path.join(shared,'maps_ce',name))).toBe(before['Halo Custom Edition/maps/'+name]);
 report.ceResources={firstSetupMs,repeatSetupMs,copied:prepared.copied,bytesCopied:prepared.bytesCopied,reusedByOtherEngine:reused.reused,hashes:reused.resourceSha256};
 report.cases.push({name:'Actual CE bank indexes validate and one physical bank set is reused by Faber/Chupathingy',passed:true});
 for(const id of ['upstream','faber','chupa']){
   const registration=profiles.find(p=>p.id===id),plan=await call('inspect_runtime_launch',{registration});expect(path.resolve(plan.environment.HALO_DATA_ROOT.replace(/^\\\\\?\\/,''))).toBe(path.resolve(shared));
   if(id!=='chupa')expect(plan.environment.HALO_CUSTOM_MAPS_ROOT.toLowerCase()).toContain('maps_ce');
 }
 await chooseTool(page,'Settings & tools');await page.getByRole('group',{name:'Halo versions',exact:true}).getByRole('button',{name:/^OpenCE · Connected/}).click();
 await page.getByRole('button',{name:'Runtime folders…',exact:true}).click();
 const saved=page.getByRole('combobox',{name:'Saved engine profile',exact:true,includeHidden:true});await revealPagedControl(saved);await expect(saved).toBeVisible();await saved.selectOption('upstream');
 await expect.poll(async()=>(await call('list_runtime_registrations')).find(p=>p.runtimeId==='openCe').id).toBe('upstream');
 await openStudioMenu(page);const header=page.getByRole('combobox',{name:'Active Halo runtime',exact:true});await header.selectOption('profile:faber');
 await expect.poll(async()=>(await call('list_runtime_registrations')).find(p=>p.runtimeId==='openCe').id).toBe('faber');
 expect((await call('list_runtime_registrations')).length).toBe(5);await page.screenshot({path:path.join(root,'runtime-setup.png')});
 report.cases.push({name:'Actual Games & tools and header switch engines without launching one or losing profiles',passed:true});
 if(process.env.SPARK_QA_RUNTIME_MODS==='1')await nativeWalkthrough();
 if(process.env.SPARK_QA_RUNTIME_INSTALL==='1')await managedEnginePackages();
 if(process.env.SPARK_QA_RUNTIME_MODS==='1'){await presentationPacks();await restartPreferences();}
 // A deliberately conflicting owned destination must not affect the original bank.
 await fs.writeFile(path.join(shared,'maps_ce/loc.map'),'deliberate QA conflict');
 let conflict=false;try{await call('prepare_runtime_ce_resources',{registrationId:'chupa',expectedDataRoot:shared});}catch(e){conflict=/not overwritten/.test(String(e));}expect(conflict).toBe(true);
 expect(await fs.readFile(path.join(shared,'maps_ce/loc.map'),'utf8')).toBe('deliberate QA conflict');
 report.cases.push({name:'Native setup refuses a different existing bank and preserves it',passed:true});
 // Read the real provider only; never hand an invitation to a game.
 let listing=await call('community_listing',{refresh:true});for(let i=0;i<30&&listing.fetching;i++){await new Promise(r=>setTimeout(r,500));listing=await call('community_listing',{refresh:false});}
 const match=listing.listing?.servers?.find(s=>s.map.family==='xbox'&&s.map.name==='bloodgulch'&&!s.map.pack);
 if(match){
  const map=path.join(source,'OpenCE/maps/bloodgulch.map'),originalHash=await hash(map);const [opened]=await call('import_paths',{paths:[map]});
  const selected=(await call('list_runtime_registrations')).find(p=>p.runtimeId==='openCe');
  const identity=await call('inspect_runtime_registration',{registration:selected});
  const installArgs={serverId:match.id,runtimeId:'openCe',projectId:opened.project.id,expectedRegistrationId:selected.id,expectedDataRoot:shared,expectedExecutableSha256:identity.executableSha256};
  let stale=false;try{await call('install_downloaded_community_map',{...installArgs,expectedRegistrationId:'upstream'});}catch(e){stale=/selected engine or content folder changed/.test(String(e));}expect(stale).toBe(true);
  expect(await fs.stat(path.join(shared,'maps/bloodgulch.map')).then(()=>true,()=>false)).toBe(false);
  report.cases.push({name:'Stale engine binding refuses map setup before publishing any map',passed:true});
  const result=await call('install_downloaded_community_map',installArgs);expect(result.sha256).toBe(originalHash);
  expect(await hash(path.join(shared,result.relativePath))).toBe(originalHash);expect(await hash(map)).toBe(originalHash);
  expect((await call('install_downloaded_community_map',installArgs)).reused).toBe(true);
  report.cases.push({name:'Real advertised map setup admits a native imported source and reuses identical bytes without joining',passed:true,sourceSha256:originalHash});
 }else report.providerMapSetup={status:'blocked',reason:'No compatible owned Blood Gulch map was in the current real listing; no server data was invented'};
 }
 for(const [p,h]of Object.entries(before))expect(await hash(path.join(source,p))).toBe(h);
 report.originalsUnchanged=true;report.complete=true;
}catch(e){report.errors.push(e?.stack??String(e));process.exitCode=1;await page?.screenshot({path:path.join(root,'runtime-failure.png')}).catch(()=>{});}
finally{
 const preserved={};for(const [p,sha]of Object.entries(before))preserved[p]=(await hash(path.join(source,p)).catch(()=>null))===sha;report.sourcePreservation={files:preserved,unchanged:Object.values(preserved).every(Boolean)};report.originalsUnchanged=report.sourcePreservation.unchanged;
 if(page&&!page.isClosed())try{await call('close_application',{decision:'discard'});if(child)await waitForQaExit(child);}catch{}
 await browser?.close().catch(()=>{});if(child?.exitCode===null)await stopQaProcess(child);if(child)await waitForQaExit(child);
 // Exact owned headless engines have a documented20s lifetime. Wait for their
 // writers before sealing scratch; never retire their active profiles/logs.
 await waitForOwnedEngines();
 await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));const cleanup=await finish(report.complete?'passed':'failed');report.storage={status:cleanup.status,disposedBytes:cleanup.disposedBytes,postCleanup:cleanup.postCleanup,evidenceOverBudget:cleanup.evidenceOverBudget};
 await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}

async function verifyWorkshopPassage(){
 const legacy=process.env.SPARK_QA_BSP_LEGACY_CAVE==='1';
 const created=await call('create_quickforge_project',{
  title:legacy?'Converted Cave':'Workshop Arched Passage',
  template:legacy?'emptyArena':'customBlank',target:'mccSteam',
 });
 const map=page.locator('.map-card[data-project-id="'+created.project.id+'"]');
 await page.reload();
 await chooseTool(page,'Map library');
 await map.click();
 const workshop=page.getByRole('region',{name:'Native BSP Workshop',exact:true});
 const saved=async()=>(await call('open_project',{id:created.project.id})).project.quickForge;
 if(legacy){
  await openDrawer(page,'Inspector');
  const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  await inspector.getByRole('button',{name:'Palette',exact:true}).click();
  await inspector.getByRole('button',{name:'Hollow cave tunnel shell',exact:true}).click();
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved()).geometry.map(brush=>brush.kind)).toEqual(['room','caveTunnel']);
  const before=await saved();
  await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
  await page.getByRole('button',{name:'Use current QuickForge geometry',exact:true}).click();
  await expect(workshop.locator('.bsp-source-list')).toContainText('rim 12');
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved()).workshop?.brushes.length).toBe(13);
  const migrated=await saved();
  expect(migrated.spawns).toEqual(before.spawns);
  expect(migrated.workshop.brushes[0].id).toBe(before.geometry[0].id);
  expect(migrated.workshop.brushes.slice(1).every(brush=>brush.role==='solid')).toBe(true);
 }else{
 await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
 await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();
 await expect(workshop.locator('.bsp-source-list')).toContainText('Room B',{timeout:25000});
 await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false',{timeout:25000});
 await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await saved()).workshop?.brushes.length??0,{timeout:15000}).toBeGreaterThan(1);
 const original=(await saved()).workshop.brushes;
 const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 if(!await library.isVisible())await openDrawer(page,'Asset library');
 const tunnel=library.getByRole('button',{name:'Arched tunnel',exact:true});
 const targetView=workshop.getByLabel('top orthographic editing view',{exact:true});
 await expect.poll(async()=>{
   const first=await targetView.boundingBox();
   await page.waitForTimeout(250);
   return JSON.stringify(first)===JSON.stringify(await targetView.boundingBox());
 }).toBe(true);
 await tunnel.hover();
 const from=await tunnel.boundingBox(),to=await workshop.getByLabel('top orthographic editing view',{exact:true}).boundingBox();
 await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
 await page.mouse.down();
 await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:12});
 await expect(workshop.getByText('Drop shape into a BSP view',{exact:true})).toBeVisible();
 await page.mouse.up();
 const createdPassage=workshop.locator('.bsp-source-list').getByRole('button').filter({hasText:'Arched tunnel'});
 await expect(createdPassage).toBeVisible({timeout:25000});
 await createdPassage.click();
 const shelf=library.locator('details.construction-options');
 await shelf.locator('summary').click();
 await shelf.getByRole('button',{name:/^Save volume · Arched tunnel/}).click();
 await expect(shelf.getByRole('button',{name:/^Arched tunnel .* copy/}).first()).toBeVisible();
 await shelf.locator('summary').click();
 const position=workshop.getByRole('group',{name:'Position',exact:true});
 // The view can be panned. Align the dragged tunnel with the original room
 // before checking that the authored passage passes native connectivity checks.
 for(const [axis,value] of [['X','0'],['Y','7'],['Z','0']]){
  const field=position.getByRole('spinbutton',{name:axis,exact:true});
  await field.fill(value);
  await field.press('Enter');
  await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false',{timeout:25000});
 }
 await page.keyboard.press('Control+s');
 try{
  await expect.poll(async()=>(await saved()).workshop.brushes.at(-1)?.position,{timeout:15000}).toEqual([0,7,0]);
 }catch(error){
  throw Error('The passage move was not saved. '+(await workshop.locator('.notice').allTextContents()).join(' '),{cause:error});
 }
 await workshop.locator('.bsp-shape-toolbar summary').click();
 await workshop.getByRole('button',{name:'Place BSP cavern',exact:true}).click();
 const cavern=workshop.locator('.bsp-source-list').getByRole('button').filter({hasText:'Cavern'});
 await expect(cavern).toBeVisible({timeout:25000});
 await cavern.click();
 for(const [axis,value] of [['X','36'],['Y','0'],['Z','0']]){
  const field=position.getByRole('spinbutton',{name:axis,exact:true});
  await field.fill(value);
  await field.press('Enter');
  await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false',{timeout:25000});
 }
 await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await saved()).workshop.brushes.at(-1)?.position,{timeout:25000}).toEqual([36,0,0]);
 const portalTools=workshop.locator('.bsp-source-fields details').filter({
  has: page.locator('summary',{hasText:'Doorway portal'}),
 });
 await portalTools.locator('summary').click();
 await portalTools.getByRole('button',{name:'Add exact doorway portal',exact:true}).click();
 try{
  await expect(workshop.locator('footer')).toContainText('1 authored portals',{timeout:25000});
 }catch(error){
  throw Error('The doorway portal did not apply. '+(await workshop.locator('.notice').allTextContents()).join(' '),{cause:error});
 }
 await portalTools.locator('summary').click();
 await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await saved()).workshop.portals.length).toBe(1);
 const authored=await saved();
 expect(authored.workshop.portals).toHaveLength(1);
 expect(authored.workshop.brushes.slice(0,-2)).toEqual(original);
 expect(authored.workshop.brushes.slice(-2).map(brush=>brush.role)).toEqual(['space','space']);
 }
 if(!legacy&&process.env.SPARK_QA_BSP_BEND==='1'){
  const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  const shelf=library.locator('details.construction-options');
  await shelf.locator('summary').click();
  const heading=shelf.getByRole('spinbutton',{name:'Tunnel heading',exact:true});
  await heading.fill('90');await heading.press('Tab');
  await shelf.locator('summary').click();
  const bend=library.getByRole('button',{name:'Curved tunnel',exact:true});
  await bend.hover();
  const target=workshop.locator('svg.bsp-ortho[data-bsp-view="top"]');
  const xy=await target.evaluate(svg=>{
    const p=new DOMPoint(-10,-1).matrixTransform(svg.getScreenCTM());
    if(!svg.contains(document.elementFromPoint(p.x,p.y)))throw Error('Bend placement outside Top view');
    return [p.x,p.y];
  });
  await page.mouse.down();await page.mouse.move(xy[0],xy[1],{steps:10});
  await expect(target.locator('[data-workshop-preview]')).toHaveCount(3);
  await page.mouse.up();
  try{await expect(workshop.locator('.bsp-source-list button').filter({hasText:'Curved tunnel'})).toHaveCount(3,{timeout:12000});}
  catch(error){throw Error('Curved tunnel drop: '+(await workshop.locator('.notice').allTextContents()).join(' ')+' '+(await workshop.locator('.bsp-source-list').innerText()).slice(-200),{cause:error});}
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved()).workshop.brushes.slice(-3).map(b=>b.position)).toEqual(Array(3).fill([-10,1,0]));
  report.bend=true;
 }
 const document=await saved();
 const validation=await call('quickforge_validate',{document});
 expect(validation.issues.filter(issue=>issue.severity==='error')).toEqual([]);
 await page.reload();
 await chooseTool(page,'Map library');
 await map.click();
 if(legacy) await expect(workshop.locator('.bsp-source-list')).toContainText('rim 12');
 else{
  await expect(workshop.locator('.bsp-source-list')).toContainText('Arched tunnel');
  await expect(workshop.locator('.bsp-source-list')).toContainText('Cavern');
 }
 expect((await saved()).workshop).toEqual(document.workshop);
 const exported=await call('quickforge_export',{projectId:created.project.id});
 if(exported.status!=='exported')throw Error('Workshop export: '+JSON.stringify(exported.blockers));
 expect((await fs.stat(exported.sources.jmsPath)).isFile()).toBe(true);
 report.archivedSourceSha256=await hash(exported.sources.jmsPath);
 report.cases.push({name:legacy?'Converted a QuickForge cave through Workshop, kept the room and starts, saved, reopened and exported':'Added a doorway portal, arched passage and flat-floor cavern, then saved, reopened and exported with original brushes intact',passed:true});
 if(process.env.SPARK_QA_FINDER){
  const find=async query=>{
   await page.keyboard.press('Control+k');
   const field=page.getByRole('textbox',{name:'Search workspaces',exact:true});
   await field.fill(query);
   await field.press('Enter');
  };
  for(const [query,tab] of [['visual scripting','Logic / Events'],['extraction','Extraction'],['game mode','Rules'],['cutscene','Cinematic timeline']]){
   await find(query);
   await expect(page.getByRole('tab',{name:tab,exact:true,selected:true})).toBeVisible();
  }
  await find('asset library');
  await expect(page.locator('[data-panel-id=asset-library]:visible .asset-library-toolbar')).toBeVisible();
  await find('make a tunnel');
  await expect(workshop).toBeVisible();
  expect((await saved()).workshop).toEqual(document.workshop);
  report.cases.push({name:'Task search opened game logic, Extraction, rules, cinematics, assets and Workshop without changing saved geometry',passed:true});
 }
 if(process.env.SPARK_QA_BSP_TAGS){
  const {settings}=await call('bootstrap');
  await call('save_settings',{settings:{...settings,hekDirectory:process.env.SPARK_QA_BSP_KIT,
   hekTagsDirectory:process.env.SPARK_QA_BSP_TAGS,hekFlavor:'h1aEk',invaderDirectory:process.env.SPARK_QA_BSP_INVADER}});
  const materials=workshop.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});
  await materials.locator(':scope > summary').click();
  const shader=materials.getByRole('textbox',{name:'Shader path surface',exact:true});
  await shader.fill('levels/test/tutorial/shaders/example_tutorial_metal_floor');
  await shader.press('Tab');
  await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false',{timeout:25000});
  const sky=materials.getByRole('textbox',{name:'Halo sky tag',exact:true});
  await sky.fill('levels/test/bloodgulch/bloodgulch');
  await sky.press('Tab');
  await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false',{timeout:25000});
  await materials.locator(':scope > summary').click();
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved()).materials.find(m=>m.id==='surface')?.shaderPath).toContain('example_tutorial_metal_floor');
  await page.getByRole('button',{name:'Build & check playtest',exact:true}).click();
  await expect.poll(async()=>{
   const build=await call('quickforge_build_report',{projectId:created.project.id});
   if(build?.status==='failed')throw Error(JSON.stringify(build.blockers));
   return build?.status;
  },{timeout:180000,intervals:[1000]}).toBe('validated');
  const build=await call('quickforge_build_report',{projectId:created.project.id});
  const [rebuilt]=await call('import_paths',{paths:[build.build.output]});
  expect(rebuilt.inspection.sha256).toBe(build.build.sha256);
  expect(rebuilt.inspection.header.version).toBe(13);
  const {Ray,Vector3}=await import('three');
  const {positions,indices}=rebuilt.inspection.mesh;
  expect(indices.length).toBeGreaterThan(0);
  const triangles=Array.from({length:indices.length/3},(_,triangle)=>[0,1,2].map(corner=>
   new Vector3().fromArray(positions,indices[3*triangle+corner]*3)));
  const hit=new Vector3();
  const closest=(origin,direction)=>{
   const ray=new Ray(origin,direction);
   let nearest=Infinity;
   for(const [a,b,c] of triangles)if(ray.intersectTriangle(a,b,c,false,hit))nearest=Math.min(nearest,origin.distanceTo(hit));
   return nearest;
  };
  const routes=legacy?[]:[[[7,0],[9,0]],[[0,4],[0,10.25]],[[34,0],[37.9,0]]];
  if(report.bend)routes.push([[-6,2],[-10,1]],[[-10,1],[-12.3,-1]]);
  for(const [start,end] of routes){
   for(const height of [.25,1.25])for(const [from,to] of [[start,end],[end,start]]){
    const origin=new Vector3(...from,height),delta=new Vector3(...to,height).sub(origin);
    expect(closest(origin,delta.clone().normalize())).toBeGreaterThan(delta.length());
   }
   for(let i=0;i<=32;i++){
    const [x,y]=start.map((value,axis)=>value+(end[axis]-value)*i/32);
    expect(closest(new Vector3(x,y,.25),new Vector3(0,0,-1))).toBeCloseTo(.25,3);
   }
  }
  if(legacy){
   const [cave]=document.workshop.brushes.slice(1);
   const [x,y,z]=cave.position;
   for(const side of [-1,1]){
    const direction=new Vector3(0,side,0);
    const from=new Vector3(x,y-side*7,z+.25);
    expect(closest(from,direction)).toBeGreaterThan(14);
    const rim=new Vector3(x+1.75,y-side*7,z+.05);
    expect(closest(rim,direction)).toBeCloseTo(1,3);
   }
   const down=new Vector3(0,0,-1);
   expect(closest(new Vector3(x,y,z),down)).toBeCloseTo(1.5,3);
   expect(closest(new Vector3(x,y-8,.25),down)).toBeCloseTo(.25,3);
   report.compiledCollision={clearBoreRays:2,solidRimRays:2,floorSamples:2};
  }else report.compiledCollision={seamRays:routes.length*4,floorSamples:routes.length*33};
  const info=path.join(process.env.SPARK_QA_BSP_INVADER,'invader-info.exe');
  const check=await promisify(execFile)(info,['-T','crc32_mismatched',build.build.output],{windowsHide:true,timeout:15000});
  expect(check.stdout.trim()).toBe('0');
  report.compiledCavernSha256=build.build.sha256;
  if(process.env.SPARK_PRIVATE_MODE_HANDOFF){
   const folder=await fs.realpath(process.env.SPARK_PRIVATE_MODE_HANDOFF);
   const cache=path.join(folder,path.basename(build.build.output));
   await fs.copyFile(build.build.output,cache,fs.constants.COPYFILE_EXCL);
   expect(await hash(cache)).toBe(build.build.sha256);
   report.compiledWorkshop={output:cache,spawns:document.spawns,routes};
  }
  if(process.env.SPARK_QA_BSP_RETAIN==='1'){
   const delivery=await finish.createScratch('workshop-playtest');
   const output=path.join(delivery,path.basename(build.build.output));
   await fs.copyFile(build.build.output,output,fs.constants.COPYFILE_EXCL);
   expect(await hash(output)).toBe(build.build.sha256);
   await finish.retain(output,'Validated native Workshop cache for the separate traversal check');
   report.compiledWorkshop={output,spawns:document.spawns,routes};
  }
  report.cases.push({name:'Windows Build, independent Invader cache CRC and reopened MCC cavern cache',passed:true});
 }
}
async function verifyBumpMaps(){
 const [opened]=await call('import_paths',{paths:[path.join(source,bumpSource)]});
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
 await chooseTool(page,'Level editor');
 const viewport=page.getByTestId('viewport');
 await expect(viewport.locator('canvas')).toBeVisible();
 const materials=page.locator('.world-layout[data-source-bump-maps]');
 await expect.poll(async()=>Number(await materials.getAttribute('data-source-bump-maps')),{timeout:60000}).toBeGreaterThan(0);
 report.sourceBumpTextures=Number(await materials.getAttribute('data-source-bump-maps'));
 const project=(await call('open_project',{id:opened.project.id})).project;
 expect(project.renderFeatures?.enabled??false).toBe(false);
 expect(project.tagEdits).toEqual([]);
 report.cases.push({name:'Stock Rat Race automatically loads verified bump textures in the desktop viewport with enhancements off',passed:true});
 if(process.env.SPARK_QA_BUMP_APPROACH==='1'){
  const terrainShaders=new Set(opened.inspection.renderMesh?.materialRanges?.map(range=>range.shaderTagId));
  const bumpedShaders=opened.inspection.tags.filter(tag=>terrainShaders.has(tag.id)&&tag.shaderPreview?.reflection?.nativeType===0);
  expect(bumpedShaders.length).toBeGreaterThan(0);
  await expect(materials).toHaveAttribute('data-pending-materials','0',{timeout:60000});
  await expect(materials).toHaveAttribute('data-material-loading','false',{timeout:60000});
  await expect(materials).toHaveAttribute('data-reflection-loading','false',{timeout:60000});
  const canvas=viewport.locator('canvas');
  await expect(canvas).toHaveAttribute('data-gs-camera-pose',/target/);
  const pose=async()=>JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));
  const distance=({position,target})=>Math.hypot(...position.map((value,index)=>value-target[index]));
  const sourceTextures=() => canvas.evaluate(node=>({
   mips:node.dataset.gsOriginalMips,
   cubes:node.dataset.gsOriginalCubeMips,
   bumpCount:node.closest('.world-layout').getAttribute('data-source-bump-maps'),
  }));
  const far=await pose(),bindings=await sourceTextures();
  await canvas.screenshot({path:path.join(root,'rat-race-far.png')});
  const rect=await canvas.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  // Orbit controls apply one dolly increment per wheel event.
  for(let step=0;step<10;step++){
   const startDistance=distance(await pose());
   await page.mouse.wheel(0,-120);
   await expect.poll(async()=>distance(await pose())).toBeLessThan(startDistance-.001);
  }
  const near=await pose();
  expect(distance(near)).toBeLessThan(distance(far)*.75);
  expect(await sourceTextures()).toEqual(bindings);
  await canvas.screenshot({path:path.join(root,'rat-race-near.png')});
  report.bumpApproach={
   shaderPaths:bumpedShaders.map(tag=>tag.path),farDistance:distance(far),nearDistance:distance(near),
   originalMipBindingsPreserved:true,materialCount:JSON.parse(bindings.mips).length,
  };
  report.cases.push({name:'Rat Race viewport zoom retains the native terrain materials and original mip bindings',passed:true});
 }
}
async function verifyVrEditor(){
 const [opened]=await call('import_paths',{paths:[path.join(source,stockCe)]});
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
 await chooseTool(page,'Level editor');
 const editor=page.getByRole('button',{name:'Enter VR editing',exact:true});
 await expect(editor).toBeVisible();
 await page.getByLabel('VR setup',{exact:true}).click();
 const status=page.locator('.viewport-vr-help [role="status"]');
 await expect(status).not.toHaveText('Checking for a headset…');
 const observed=await status.innerText();
 report.vr={observed,available:await editor.isEnabled(),entered:false,controllerAuthoringVerified:false};
 if(report.vr.available&&process.env.SPARK_QA_VR_READINESS_ONLY!=='1'){
  await editor.click();
  const exit=page.getByRole('button',{name:'Exit VR editing',exact:true});
  try{
   await expect(exit).toBeVisible({timeout:12000});
   report.vr.entered=true;
   await exit.click();
   await expect(editor).toBeVisible({timeout:12000});
  }catch(error){
   report.vr.entryDiagnostic=await status.innerText();
   if(report.vr.entered)throw error;
   const cancel=page.getByRole('button',{name:'Cancel VR request',exact:true});
   if(await cancel.isVisible()){
    await cancel.click();
    await expect(editor).toBeEnabled({timeout:5000});
    report.vr.cancelledPendingRequest=true;
   }
  }
 }
 await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible();
 const project=(await call('open_project',{id:opened.project.id})).project;
 expect(project.tagEdits).toEqual([]);
 report.cases.push({name:'Desktop VR setup reports live OpenXR readiness and preserves the source viewport',passed:true});
}
async function verifyVrCampaignAndRuntime(){
 const forerunner=path.resolve(vrForerunner);
 const configure=async folder=>{
  const registration={id:'qa-forerunner-vr',runtimeId:'openCe',root:folder,executable:path.join(folder,'halo.exe'),
    dataRoot:path.join(forerunner,'Latest'),version:null,networkVersion:null};
  await call('register_runtime',{registration});
  const identity=await call('inspect_runtime_registration',{registration});
  expect(identity.validation).toBe('pass');
  const executableSha256=identity.executableSha256;
  const inspected=await call('inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256:executableSha256});
  const reviewed={...registration,reviewedCompanion:{executableSha256,dependencySha256:inspected.dependencySha256,capabilities:inspected.capabilities}};
  await call('register_runtime',{registration:reviewed});
  const profiles=await call('list_runtime_registrations');
  return {expectedRegistration:profiles.find(profile=>profile.id===registration.id),expectedExecutableSha256:executableSha256};
 };
 const prior=await configure(path.join(forerunner,'Latest'));
 await expect(call('runtime_rebuild_check_vr',{...prior,vrManualReload:true})).rejects.toThrow(/cannot start a staged CE solo map in VR|needs a Forerunner build that supports authored reload points/);
 const ready=await configure(path.join(forerunner,'build','windows64'));
 const controls={vrManualReload:true,vrTwoHands:true,vrWorldGrip:true};
 await call('runtime_rebuild_check_vr',{...ready,...controls});
 const created=await call('create_quickforge_project',{title:'VR Campaign Desktop Check',template:'vrCampaign',target:'haloCustomEdition'});
 expect(created.project.quickForge.gameMode).toBe('campaign');
 expect(created.project.quickForge.spawns.every(spawn=>spawn.team===0&&spawn.gameModes.includes('campaign'))).toBe(true);
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+created.project.id+'"]').click();
 await chooseTool(page,'Level editor');
 await expect(page.getByRole('button',{name:'Enter VR editing',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Build & play in Forerunner VR',exact:true})).toBeVisible();
 await expect(page.locator('.forge-workspace canvas')).toBeVisible();
 report.vr.forerunnerExecutableSha256=ready.expectedExecutableSha256;
 report.vr.authoredTemplate='vrCampaign';
 report.vr.staleBuildRefused=true;
 await expect(call('runtime_rebuild_check_vr',{...ready,projectId:created.project.id,vrBuildId:'missing-build'})).rejects.toBeTruthy();
 report.cases.push({name:'Windows VR Campaign editor opens and accepts the reviewed OpenXR Forerunner while refusing physical reload on the previous build and rejecting missing map builds',passed:true});
 if(process.env.SPARK_QA_VR_LAUNCH_COMPILED!=='1')return;
 const sourceMap=path.join(forerunner,'Latest','maps_ce','be_native.map');
 const sourceSha=await hash(sourceMap);
 const ceRoot=path.join(source,'Halo Custom Edition');
 await call('register_runtime',{registration:{id:'qa-vr-ce',runtimeId:'haloCustomEdition',root:ceRoot,executable:path.join(ceRoot,'haloce.exe'),dataRoot:null,version:null,networkVersion:null}});
 const [opened]=await call('import_paths',{paths:[sourceMap]});
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
 await chooseTool(page,'Build & playtest');
 const existing=page.locator('.build-existing-cache');
 await existing.locator('summary').click();
 await existing.getByRole('button',{name:'Validate existing CE cache',exact:true}).click();
 const current=async()=>(await call('project_build_history',{id:opened.project.id})).builds.at(-1);
 await expect.poll(async()=>(await current())?.status,{timeout:45000}).toBe('validated');
 const build=await current();
 const request={projectId:opened.project.id,vrBuildId:build.id,...ready,...controls};
 await call('runtime_rebuild_check_vr',request);
 const launched=await call('runtime_rebuild_start',{...request,runtimeId:'openCe',confirmedRestart:true});
 try{
  expect(launched.startupMap).toBe('be_native@ce');
  expect(launched.compiledSha256).toBe(sourceSha);
  expect(launched.engineSha256['engine/openxr_loader.dll']).toMatch(/^[a-f0-9]{64}$/);
  expect(launched.processId).toBeGreaterThan(0);
  report.vr.privateLaunch={map:launched.startupMap,sha256:sourceSha,engineSha256:launched.engineSha256,manualReloadRequested:true,controls};
  if(process.env.SPARK_QA_VR_WAIT_FOR_MAP==='1'){
   let observed;
   try{
    await expect.poll(async()=>{
     observed=await call('runtime_rebuild_status');
     return observed?.gameSha256;
    },{timeout:45000,message:'Forerunner should enter the exact staged map and report its first native tick'}).toBe(sourceSha);
   }finally{
    report.vr.privateLaunch.mapEntry={phase:observed?.phase,gameSha256:observed?.gameSha256,detail:observed?.detail,error:observed?.error,consoleTail:observed?.consoleTail?.slice(-4096)};
   }
  }
 }finally{
  await call('runtime_rebuild_stop',{sessionId:launched.id});
 }
 await expect.poll(async()=>(await call('runtime_rebuild_status')).processId,{timeout:12000}).toBeNull();
 expect(await hash(sourceMap)).toBe(sourceSha);
 report.cases.push({name:'Starts the exact compiled CE solo cache through the private native Forerunner OpenXR launcher and stops its own process',passed:true});

}
async function firstRunWithoutTools(){
 const original=path.join(source,stockCe), expected=before[stockCe];
 const originalSettings=(await call('bootstrap')).settings;
 expect(originalSettings.onboardingCompleted).toBe(false);
 expect(originalSettings.invaderDirectory??null).toBeNull();
 expect(originalSettings.hekDirectory??null).toBeNull();
 const setup=page.getByRole('region',{name:'First launch Halo setup'});
 await expect(setup.getByRole('button',{name:'Open a map…',exact:true})).toBeVisible();
 await setup.getByRole('button',{name:/^Halo Custom Edition/}).click();
 await setup.getByRole('button',{name:'Continue to tools',exact:true}).click();
 await setup.getByRole('button',{name:'Skip tool setup',exact:true}).click();
 await expect.poll(async()=>(await call('bootstrap')).settings.onboardingCompleted).toBe(true);
 await chooseTool(page,'Start here');
 const goals=page.getByRole('region',{name:'What do you want to do?',exact:true});
 const goal=goals.getByRole('button',{name:'Build a map',exact:true,includeHidden:true});
 await revealPagedControl(goal);
 await goal.click();
 const create=goals.getByRole('button',{name:'Create a map',exact:true,includeHidden:true});
 await revealPagedControl(create);
 await create.click();
 const wizard=page.getByRole('dialog',{name:'New Multiplayer Map',exact:true});
 const title='First-run Terrain';
 await wizard.getByRole('textbox',{name:'New map name',exact:true}).fill(title);
 await expect(wizard.getByRole('combobox',{name:'New map runtime',exact:true})).toHaveValue('haloCustomEdition');
 await wizard.getByRole('button',{name:'Create editable map',exact:true}).click();
 await expect(wizard).toBeHidden({timeout:120000});
 await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
 await page.getByRole('button',{name:'Start with terrain',exact:true}).click();
 await page.keyboard.press('Control+s');
 const entries=async()=>(await call('bootstrap')).entries;
 await expect.poll(async()=>(await entries()).some(entry=>entry.title===title && !entry.sessionOnly)).toBe(true);
 const id=(await entries()).find(entry=>entry.title===title).id;
 const persisted=JSON.parse(await fs.readFile(path.join(root,'library','projects',id,'project.gsproject'),'utf8'));
 expect(persisted.quickForge.geometry.some(brush=>brush.kind==='terrain')).toBe(true);
 await page.getByRole('button',{name:'Close map '+title,exact:true}).click();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+id+'"]').click();
 const saved=await call('open_project',{id});
 expect(saved.project.quickForge.geometry.some(brush=>brush.kind==='terrain')).toBe(true);
 report.cases.push({name:'Start here opens native map creation, and a new terrain edit saves and reopens without a configured editing kit',passed:true});
 const [opened]=await call('import_paths',{paths:[original]});
 expect(opened.inspection.sha256).toBe(expected);
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
 await chooseTool(page,'Build & playtest');
 const existing=page.locator('.build-existing-cache');
 await existing.locator('summary').click();
 await existing.getByRole('button',{name:'Validate existing CE cache',exact:true}).click();
 const readProject=async()=>(await call('open_project',{id:opened.project.id})).project;
 await expect.poll(async()=>(await readProject()).builds.at(-1)?.status,{timeout:45000}).toBe('validated');
 const build=(await readProject()).builds.at(-1);
 expect(build.target).toBe('ce-existing');
 expect(build.sha256).toBe(expected);
 expect(await hash(build.output)).toBe(expected);
 expect(await hash(original)).toBe(expected);
 expect((await call('bootstrap')).settings.invaderDirectory??null).toBeNull();
 report.cases.push({name:'First-run CE setup without specialist tools, stock cache import and native validated export copy',passed:true,sourceSha256:expected});
}

async function shareCreditsRoundTrip(){
 const original=path.resolve(reshareCredits),originalZipSha256=await hash(original);
 const host=await call('bootstrap');
 await call('save_settings',{settings:{...host.settings,preferredHalo:'openCe'}});
 const [imported]=await call('import_paths',{paths:[original]});
 expect(imported.inspection.header.version).toBe(609);
 const id=imported.project.id,mapSha256=imported.inspection.sha256;
 const originalCredits=await call('storage_read_package_credits',{projectId:id,expectedSha256:mapSha256});
 expect(originalCredits).toContain('Imported source SHA-256:');
 await page.reload();
 await chooseTool(page,'Map library');
 await page.locator('.map-card[data-project-id="'+id+'"]').click();
 await chooseTool(page,'Build & playtest');
 const validate=page.locator('.build-existing-cache');
 await validate.locator('summary').click();
 await validate.getByRole('button',{name:'Validate existing CE cache',exact:true}).click();
 let build;
 await expect.poll(async()=>{
  build=(await call('open_project',{id})).project.builds.at(-1);
  return build?.status;
 },{timeout:90000}).toBe('validated');
 expect(build.sha256).toBe(mapSha256);
 await chooseTool(page,'Online');
 await page.getByRole('button',{name:'Browse games',exact:true}).click();
 await page.getByRole('button',{name:'Share this project’s build',exact:true}).click();
 const share=page.locator('section.map-export');
 await share.getByRole('combobox',{name:'Map export runtime',exact:true}).selectOption('openCe');
 await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
 const result=share.locator('code').filter({hasText:/\.zip$/});
 await expect(result).toBeVisible({timeout:120000});
 const exported=(await result.innerText()).trim(), exportedSha256=await hash(exported);

 await call('close_application',{decision:'discard'}).catch(reason=>{if(!/closed/.test(String(reason)))throw reason;});
 await waitForQaExit(child);await browser.close();
 await finish.createScratch('guest-library');await finish.createScratch('guest-webview');
 await startSpark('guest-library','guest-webview');
 const [recipient]=await call('import_paths',{paths:[exported]});
 expect(recipient.project.id).not.toBe(id);
 expect(recipient.inspection.sha256).toBe(mapSha256);
 const credits=await call('storage_read_package_credits',{projectId:recipient.project.id,expectedSha256:mapSha256});
 expect(credits).toContain('Attribution from the preserved source ZIP');
 expect(credits).toContain(originalCredits);
 expect(await hash(original)).toBe(originalZipSha256);
 report.reshareCredits={originalZipSha256,exportedSha256,mapSha256,originalCreditBytes:Buffer.byteLength(originalCredits),ownerCreditsPreserved:true};
 report.cases.push({name:'A real Share ZIP re-export retains its original contributor and permission text in a fresh recipient library',passed:true});
}

async function sharedMapRoundTrip(){
 const map=path.resolve(sharedMapFixture), expected=await hash(map);
 expect(await fs.stat(map).then(stat=>stat.size)).toBeLessThan(256*1024**2);
 const host=await call('bootstrap');
 await call('save_settings',{settings:{...host.settings,invaderDirectory:path.resolve('tools/invader'),preferredHalo:'mccSteam'}});
 const [original]=await call('import_paths',{paths:[map]});
 expect(original.inspection.header.version).toBe(13);
 expect(original.inspection.header.scenarioType).toBe(1);
 async function openInLibrary(id){
   await page.reload();await chooseTool(page,'Map library');
   await page.locator('.map-card[data-project-id="'+id+'"]').click();
 }
 await openInLibrary(original.project.id);
 await chooseTool(page,'Build & playtest');
 await expect(page.locator('.build-page').getByText('Build & playtest',{exact:true})).toHaveCount(1);
 await expect(page.getByRole('tab',{name:'Build',exact:true})).toBeVisible();
 const check=page.locator('.build-existing-cache');
 await check.locator('summary').click();
 await check.getByRole('button',{name:'Validate existing MCC cache',exact:true}).click();
 await expect.poll(async()=>(await call('open_project',{id:original.project.id})).project.builds.at(-1)?.status,
   {timeout:120000}).toBe('validated');
 await chooseTool(page,'Online');
 await page.getByRole('button',{name:'Browse games',exact:true}).click();
 await page.getByRole('button',{name:'Share this project’s build',exact:true}).click();
 const share=page.locator('section.map-export');
 const create=share.getByRole('button',{name:'Create mod ZIP',exact:true});
 await expect(create).toBeEnabled({timeout:15000}).catch(async error=>{
   const options=await call('storage_map_export_options',{projectId:original.project.id,
     buildId:(await call('open_project',{id:original.project.id})).project.builds.at(-1).id})
     .catch(reason=>({error:String(reason)}));
   throw Error('Validated shared-map export unavailable: '+JSON.stringify(options),{cause:error});
 });
 await create.click();
 const zip=share.locator('code').filter({hasText:/\.zip$/});
 await expect(zip).toBeVisible({timeout:120000});
 const file=await zip.innerText();
 expect(await fs.stat(file).then(stat=>stat.isFile())).toBe(true);
 expect(await hash(map)).toBe(expected);

 await call('close_application',{decision:'discard'}).catch(reason=>{if(!/closed/.test(String(reason)))throw reason;});
 await waitForQaExit(child);await browser.close();
 await finish.createScratch('guest-library');await finish.createScratch('guest-webview');
 await startSpark('guest-library','guest-webview');
 const guest=await call('bootstrap');
 await call('save_settings',{settings:{...guest.settings,onboardingCompleted:true,preferredHalo:'openCe'}});
 const source=path.resolve(forerunnerRoot), engine=await finish.createScratch('shared-engine');
 for(const name of ['halo.exe','SDL3.dll']){
   await fs.copyFile(path.join(source,name),path.join(engine,name),fs.constants.COPYFILE_EXCL);
   expect(await hash(path.join(engine,name))).toBe(await hash(path.join(source,name)));
 }
 const registration={id:'qa-shared-forerunner',runtimeId:'openCe',root:engine,
   executable:path.join(engine,'halo.exe'),dataRoot:shared,version:null,networkVersion:null};
 const identity=await call('inspect_runtime_registration',{registration});
 expect(identity.validation).toBe('pass');
 await call('register_runtime',{registration});
 const review=await call('inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256:identity.executableSha256});
 expect(review.dependencySha256).toBeTruthy();
 await call('register_runtime',{registration:{...registration,reviewedCompanion:{
   executableSha256:review.executableSha256,dependencySha256:review.dependencySha256,capabilities:review.capabilities,
 }}});
 const [received]=await call('import_paths',{paths:[file]});
 expect(received.project.id).not.toBe(original.project.id);
 expect(received.inspection.sha256).toBe(expected);
 const basename=received.inspection.header.name;
 const installed=path.join(shared,'mcc_maps',basename+'.map');
 expect(await fs.stat(installed).then(()=>true,()=>false)).toBe(false);
 const installRequest={runtimeId:'openCe',projectId:received.project.id,expectedSha256:expected,launch:false};
 const destination=await call('check_shared_multiplayer_map',installRequest);
 expect(destination.registrationId).toBe(registration.id);
 expect(destination.executableSha256).toBe(identity.executableSha256);
 const incompatible=await call('check_shared_multiplayer_map',{...installRequest,runtimeId:'chupathingyCe'}).catch(String);
 expect(incompatible).toContain('requires a reviewed Forerunner profile');
 const stale=await call('install_shared_multiplayer_map',{...installRequest,
   expectedDestination:{...destination,registrationId:'changed-profile'}}).catch(String);
 expect(stale).toContain('content folder changed');
 expect(await fs.stat(installed).then(()=>true,()=>false)).toBe(false);
 await openInLibrary(received.project.id);
 await chooseTool(page,'Online');
 await page.getByText('Join by invitation',{exact:true}).click();
 await expect(page.getByRole('heading',{name:'Join by invitation',exact:true})).toHaveCount(0);
 await page.locator('details.compact-invitation').getByText('Shared map',{exact:true}).click();
 await page.getByRole('button',{name:'Use open map',exact:true}).click();
 const runtime=page.getByRole('combobox',{name:'Shared map runtime',exact:true});
 await runtime.selectOption('openCe');
 await page.getByRole('button',{name:'Set up for invitation',exact:true}).click();
 await expect(page.getByText(basename+' is ready. Use your friend’s game invitation below.',{exact:true})).toBeVisible({timeout:60000});
 expect(await hash(installed)).toBe(expected);
 const duplicate=await call('install_shared_multiplayer_map',{runtimeId:'openCe',projectId:received.project.id,expectedSha256:expected,launch:false});
 expect(duplicate.reused).toBe(true);
 expect(await hash(map)).toBe(expected);
 report.cases.push({name:'Desktop Share ZIP is imported into a separate guest library and prepared for the reviewed Forerunner client through Play',passed:true,
   cacheSha256:expected,archiveSha256:await hash(file),runtimeSha256:identity.executableSha256,
   incompatibleRuntimeRefused:true,changedDestinationRefused:true,reuseVerified:true});
 if(process.env.SPARK_QA_SHARED_MAP_LAUNCH==='1'){
   const play=process.env.SPARK_QA_SHARED_MAP_MATCH==='1';
   if(play){
     const checked=await promisify(execFile)('pwsh.exe',['-NoProfile','-Command','if (Get-NetUDPEndpoint -LocalPort 5150,5151 -ErrorAction SilentlyContinue) { exit 2 }'],{windowsHide:true,timeout:10000}).catch(()=>null);
     if(!checked)throw Error('The native LAN ports are already in use. Run the launch check without the optional match.');
   }
   const profile=path.join(root,'guest-library/runtime-state',registration.id);
   const config=path.join(profile,'config.toml');
   const log=path.join(profile,'logs','debug.txt');
   const keys='wait wait wait wait wait wait click:140:214 wait click:160:173 wait click:88:290 wait wait click:207:206 wait click:444:424 wait wait click:444:424 wait wait click:313:425 wait wait wait wait hold:W shot';
   await fs.writeFile(config,[
     '[network]','online=false','public_lobby=false',
     '[maps]','index_url=""',
     '[display]','map_show_create_game="mcc"',
     '[debug]','exit_after='+(play?'42.0':'10.0'),'network_test="log"',
     ...(play?['test_input='+JSON.stringify('menu:'+keys)]:[]),'',
   ].join('\n'));
   await page.getByRole('button',{name:'Set up & open game',exact:true}).click();
   await expect(page.getByText('Opened the game. Choose '+basename+' in Multiplayer.',{exact:true})).toBeVisible({timeout:30000});
   const lines=async()=>fs.readFile(log,'utf8').catch(()=>'');
   await expect.poll(async()=> (await lines()).includes('exiting after debug.exit_after'),{timeout:90000}).toBe(true);
   const game=await lines();
   expect(game).toMatch(/starting main menu music/);
   report.privateLaunch={nativeMapSha256:expected,runtimeSha256:identity.executableSha256,gameLogSha256:await hash(log)};
   if(play){
     expect(game).toMatch(/mcc identity: .*SHA-256 matched/);
     expect(game).toMatch(/mcc: loaded /);
     expect(game).toMatch(/network test: tick [0-9]+ player 0/);
     report.gameplayAccepted=true;
   }
 }
}

async function presentationPacks(){
 const mods=path.join(shared,'mods');await fs.mkdir(mods);
 const folders=['qa_uncompressed_textures','qa_tasteful_enhancements','qa_uncompressed_audio'];
 for(const folder of folders){
  const dir=path.join(mods,folder);await fs.mkdir(path.join(dir,'tags'),{recursive:true});
  // Manifest-only test packs prove selection, not third-party payload fidelity.
  await fs.writeFile(path.join(dir,'mod.toml'),"name = '"+folder.replace(/^qa_/,'').replaceAll('_',' ')+"'\nformat = 1\n"+(folder.includes('tasteful')?"load_after = ['qa_uncompressed_textures']\n":""));
 }
 const orderFile=path.join(mods,'load_order.toml'),originalOrder='# native QA priority\norder = ["qa_uncompressed_audio", "qa_uncompressed_textures", "qa_tasteful_enhancements"] # retain\n';
 await fs.writeFile(orderFile,originalOrder);
 const allProfiles=await call('list_runtime_registrations'),catalog=await call('managed_runtime_packages');
 const engineProfiles=['opence','openh1','faber'].map(id=>allProfiles.find(p=>p.id==='engine-'+id+'-'+catalog.find(c=>c.id===id).version));expect(engineProfiles.every(Boolean)).toBe(true);
 const [upstreamId,h1Id,faberId]=engineProfiles.map(p=>p.id);
 // Read-only mods_list is sent after the native UI loads, through the pinned
 // engine's opt-in loopback developer console. Startup scripts run too early.
 await call('activate_runtime_registration',{registrationId:faberId});
 await page.reload();await chooseTool(page,'Settings & tools');
 const help=page.getByRole('button',{name:'Close Help',exact:true});if(await help.isVisible())await help.click();
 await page.getByRole('group',{name:'Halo versions',exact:true}).getByRole('button',{name:/^OpenCE · Connected/}).click();
 await page.getByRole('tab',{name:'Packs',exact:true}).click();
 const panel=page.getByRole('region',{name:'Runtime presentation packs',exact:true});await expect(panel).toBeVisible();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));const restoredHelp=page.getByRole('button',{name:'Close Help',exact:true});if(await restoredHelp.isVisible())await restoredHelp.click();await panel.getByRole('button',{name:'Recheck packs',exact:true}).click();
 await expect(panel.getByRole('checkbox',{name:'uncompressed textures',exact:true})).toBeChecked();

 const authoredRoot=await finish.createScratch('authored-pack-source'),tagPath='ui/shell/bitmaps/postgame_carnage_report';
 const pixels=new Uint8Array(32*32*4);for(let i=0;i<pixels.length;i+=4){pixels[i]=200;pixels[i+1]=40;pixels[i+2]=180;pixels[i+3]=255;}
 const data=path.join(authoredRoot,'data'),tags=path.join(authoredRoot,'tags');await fs.mkdir(path.dirname(path.join(data,tagPath+'.tif')),{recursive:true});await fs.mkdir(tags);
 await fs.writeFile(path.join(data,tagPath+'.tif'),encodeHaloSourceTiff({width:32,height:32,pixels}));
 const bitmapTool=path.resolve('tools/invader/invader-bitmap.exe'),bitmapToolSha=await hash(bitmapTool);
 const built=promisify(execFile)(bitmapTool,['-d',data,'-t',tags,'-F','32-bit','-T','interface_bitmaps',tagPath.replaceAll('/','\\')],{cwd:authoredRoot,windowsHide:true,timeout:30000});if(built.child)await finish.trackProcess(built.child);const compiler=await built;
 const nativeBitmap=await fs.readFile(path.join(tags,tagPath+'.bitmap'));expect(nativeBitmap.length).toBeGreaterThan(4096);expect(await hash(bitmapTool)).toBe(bitmapToolSha);
 report.authoredPresentationPack={tagPath,nativeBitmapBytes:nativeBitmap.length,nativeBitmapSha256:crypto.createHash('sha256').update(nativeBitmap).digest('hex'),bitmapCompilerSha256:bitmapToolSha,nativeCompilerExitCode:0,compilerLog:compiler.stdout.slice(-600)};
 const local=path.join(shared,'qa-presentation.zip'),exportRoot=path.join(authoredRoot,'export'),pack=path.join(exportRoot,'qa_installed');
 await fs.mkdir(path.dirname(path.join(pack,'tags',tagPath+'.bitmap')),{recursive:true});
 await fs.writeFile(path.join(pack,'mod.toml'),"name='QA archive installation'\nid='qa_installed'\nformat=1\nmaps=['ui']\n");
 await fs.writeFile(path.join(pack,'tags',tagPath+'.bitmap'),nativeBitmap);
 await fs.writeFile(path.join(pack,'LICENSE.txt'),'Original authored QA pixels; no third-party resource pack or fidelity claim.');
 const zipped=promisify(execFile)('pwsh.exe',['-NoProfile','-Command','Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:GS_QA_PACK_SOURCE,$env:GS_QA_PACK_OUTPUT)'],{env:{...process.env,GS_QA_PACK_SOURCE:exportRoot,GS_QA_PACK_OUTPUT:local},windowsHide:true,timeout:30000});if(zipped.child)await finish.trackProcess(zipped.child);await zipped;


 const archiveHash=await hash(local);await panel.getByText('Get / install packs…',{exact:true}).click();
 await revealPagedControl(panel.getByRole('combobox',{name:'Pack to install',exact:true,includeHidden:true}));await panel.getByRole('combobox',{name:'Pack to install',exact:true}).selectOption('custom');
 await panel.getByRole('textbox',{name:'Local pack ZIP',exact:true}).fill(local);
 await panel.getByRole('button',{name:'Review ZIP',exact:true}).click();
 await expect(panel.getByText('QA archive installation',{exact:true})).toBeVisible();
 await revealPagedControl(panel.getByRole('button',{name:'Install checked pack',exact:true,includeHidden:true}));await panel.getByRole('button',{name:'Install checked pack',exact:true}).click();
 const installedChoice=panel.getByRole('checkbox',{name:'QA archive installation',exact:true,includeHidden:true});await revealPagedControl(installedChoice);await expect(installedChoice).toBeChecked();
 expect(await hash(local)).toBe(archiveHash);expect(await hash(path.join(mods,'qa_installed/tags',tagPath+'.bitmap'))).toBe(report.authoredPresentationPack.nativeBitmapSha256);
 expect(await fs.readFile(orderFile,'utf8')).toBe(originalOrder);
 let occupied=false;const currentPacks=await call('runtime_mod_packs',{registrationId:faberId});
 try{await call('install_runtime_pack_archive',{registrationId:faberId,path:local,kind:'custom',expectedSha256:archiveHash,expectedExecutable:currentPacks.executableSha256,expectedRoot:currentPacks.dataRoot,expectedInventory:currentPacks.inventorySha256,enabled:true});}catch(e){occupied=/already exists/.test(String(e));}expect(occupied).toBe(true);
 report.cases.push({name:'Actual local ZIP review and install UI publishes one checked data pack without replacing source archive, native order or existing pack',passed:true,payloadPlaybackVerified:false});
 // The last registered OpenCE profile is active. Confirm it before the gesture.
 const active=(await call('list_runtime_registrations')).find(p=>p.runtimeId==='openCe');expect(active.id).toBe(faberId);
 await panel.getByRole('checkbox',{name:'QA archive installation',exact:true}).click();
 await expect(panel.getByRole('checkbox',{name:'QA archive installation',exact:true})).not.toBeChecked();
 await expect(panel.getByRole('button',{name:'Recheck packs',exact:true})).toBeEnabled();
 await panel.getByRole('checkbox',{name:'uncompressed textures',exact:true}).click();
 await expect(panel.getByRole('checkbox',{name:'uncompressed textures',exact:true})).not.toBeChecked();
 await expect(panel.getByRole('button',{name:'Recheck packs',exact:true})).toBeEnabled();
 await expect(panel.locator(':scope > p[role=status]')).toContainText('Saved for this engine profile');
 expect(await fs.readFile(orderFile,'utf8')).toBe(originalOrder);
 let upstream=await call('runtime_mod_packs',{registrationId:upstreamId});
 expect(upstream.packs.find(p=>p.folder===folders[0]).enabled).toBe(true);
 const upstreamChosen=await call('save_runtime_mod_packs',{registrationId:upstreamId,expectedInventory:upstream.inventorySha256,expectedOrder:upstream.orderSha256,expectedPreference:upstream.preferenceSha256,enabled:Object.fromEntries(upstream.packs.map(p=>[p.folder,p.folder!==folders[2]]))});
 expect(upstreamChosen.saved).toBe(true);expect(await fs.readFile(orderFile,'utf8')).toBe(originalOrder);
 expect((await call('runtime_mod_packs',{registrationId:'chupa'})).supported).toBe(false);
 expect((await call('runtime_mod_packs',{registrationId:'ce'})).supported).toBe(false);
 await page.reload();
 expect((await call('runtime_mod_packs',{registrationId:faberId})).packs.find(p=>p.folder===folders[0]).enabled).toBe(false);
 report.cases.push({name:'Real pack UI saves distinct Faber/OpenCE choices in the library; original native priority unchanged until launch; unsupported builds disabled',passed:true});
 const readLogs=async(id)=>{
  const engine=engineProfiles.find(p=>p.id===id),files=new Set();
  const folders=[path.join(root,'library/runtime-state',id,'logs'),shared,path.join(shared,'logs'),engine.root,path.join(engine.root,'logs')];
  for(const dir of folders)for(const row of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]))if(row.isFile()&&/^(?:debug\.txt|halo\.log|console\.log|.*\.log)$/i.test(row.name))files.add(path.join(dir,row.name));
  let text=engineOutput+'\n'+engineTail;
  for(const file of files){const info=await fs.lstat(file);if(!info.isFile()||info.isSymbolicLink())continue;const handle=await fs.open(file,'r');try{const head=Buffer.alloc(Math.min(info.size,65536));await handle.read(head,0,head.length,0);text+='\n'+head.toString('utf8');}finally{await handle.close();}}
  return text;
 };
 const running=async()=>{
  const pending=promisify(execFile)('pwsh.exe',['-NoProfile','-Command',"@((Get-Process -Name halo -ErrorAction SilentlyContinue) | Select-Object Id,Path) | ConvertTo-Json -Compress"],{windowsHide:true,timeout:10000});
  if(pending.child)await finish.trackProcess(pending.child);
  const result=await pending;const parsed=result.stdout.trim()?JSON.parse(result.stdout):[];return Array.isArray(parsed)?parsed:[parsed];
 };
 const linuxRoot=path.join(source,'OpenH1-Linux-VR');const linux=await call('inspect_runtime_registration',{registration:{id:'linux-vr-inspection',runtimeId:'openCe',root:linuxRoot,executable:path.join(linuxRoot,'bin/openh1'),dataRoot:shared,version:null,networkVersion:null}});expect(linux.validation).toBe('blocked');report.openH1VrPackage={sha256:linux.executableSha256,hostCompatible:false,headsetAccepted:false,windowsEnginePortAttempted:false};
 const nativeRuns=[];
 const h1=await call('runtime_mod_packs',{registrationId:h1Id});await call('save_runtime_mod_packs',{registrationId:h1Id,expectedInventory:h1.inventorySha256,expectedOrder:h1.orderSha256,expectedPreference:h1.preferenceSha256,enabled:Object.fromEntries(h1.packs.filter(p=>p.toggleable).map(p=>[p.folder,p.folder!==folders[1]]))});
 for(const [id,off] of [[faberId,folders[0]],[upstreamId,folders[2]],[h1Id,folders[1]],[faberId,folders[0]]]){
  const logFolder=path.join(root,'library','runtime-state',id,'logs');for(const row of await fs.readdir(logFolder,{withFileTypes:true}).catch(()=>[])){if(row.isFile()&&/\.(?:log|txt)$/i.test(row.name))await fs.unlink(path.join(logFolder,row.name));}
  await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('profile:'+id);await page.keyboard.press('Escape');
  await expect.poll(async()=>(await call('list_runtime_registrations')).find(p=>p.runtimeId==='openCe').id).toBe(id);
  engineOutput='';engineTail='';const play=page.locator('.runtime-dock').getByRole('button',{name:/^Play Halo/});await expect(play).toBeEnabled();await play.click();
  report.consoleReads??=[];let nativeConsole;try{nativeConsole=await readNativePackCounts(engineProfiles.find(p=>p.id===id));}catch(error){report.nativeLoaderFailure={id,logs:(await readLogs(id)).slice(-16000),consoleError:String(error)};throw error;}report.consoleReads.push({profile:id,output:nativeConsole});engineOutput+='\n'+nativeConsole;
  try{await expect.poll(async()=>/mods: load order/.test(await readLogs(id))&&/mods: on ui, \d+ string lists, (\d+) bitmaps/.test(await readLogs(id)),{timeout:30000}).toBe(true);}catch(error){report.nativeLoaderFailure={id,logs:(await readLogs(id)).slice(-16000)};
   const profile=engineProfiles.find(p=>p.id===id),plan=await call('inspect_runtime_launch',{registration:profile});
   const diagnostic=promisify(execFile)(plan.executable,plan.args,{cwd:plan.cwd,env:{...process.env,...qaEngineEnvironment,...plan.environment,HALO_SAVE_ROOT:path.join(root,'library/runtime-state',id,'saves'),HALO_LOG_ROOT:path.join(root,'library/runtime-state',id,'logs'),HALO_CACHE_ROOT:path.join(root,'library/runtime-state',id,'cache')},windowsHide:true,timeout:15000,maxBuffer:65536});
   if(diagnostic.child)await finish.trackProcess(diagnostic.child);
   try{const result=await diagnostic;report.nativeLoaderFailure.directDiagnostic={exitCode:0,stdout:result.stdout.slice(-16000),stderr:result.stderr.slice(-16000)};}catch(failure){report.nativeLoaderFailure.directDiagnostic={exitCode:failure.code,signal:failure.signal,stdout:failure.stdout?.slice(-16000),stderr:failure.stderr?.slice(-16000)};}
   report.nativeLoaderFailure.afterDiagnosticLogs=(await readLogs(id)).slice(-16000);throw error;}
  const text=await readLogs(id),lines=text.split(/\r?\n/).filter(s=>/mods:/.test(s)),last=lines.filter(s=>s.includes('mods: load order')).at(-1);
  expect(last).toContain(off+' (off)');
  const count=/mods: on ui, \d+ string lists, (\d+) bitmaps/.exec(text);expect(count,'Engine must report native bitmap replacement count').not.toBeNull();expect(Number(count[1])).toBe(id===faberId?0:1);
  const unchanged=await fs.readFile(orderFile,'utf8');expect(unchanged).toContain('# native QA priority');expect(unchanged).toContain('# retain');
  const engine=engineProfiles.find(p=>p.id===id);
  await expect.poll(async()=>{const list=await running();return list.some(p=>p.Path&&path.resolve(p.Path).toLowerCase()===path.resolve(engine.executable).toLowerCase());},{timeout:30000,intervals:[500,1000]}).toBe(false);
  expect(/FATAL|assertion failed/i.test(text)).toBe(false);
  nativeRuns.push({profile:id,nativeBitmapReplacements:Number(count[1]),disabled:off,loaderLog:lines.slice(-6),ended:true,exitCodeObserved:false});
 }
 const external=await fs.readFile(orderFile,'utf8')+'\n# deliberate external editor change\n';await fs.writeFile(orderFile,external);
 let conflict=false;try{await call('launch_registered_runtime',{runtimeId:'openCe'});}catch(e){conflict=/changed outside Spark/.test(String(e));}
 expect(conflict).toBe(true);expect(await fs.readFile(orderFile,'utf8')).toBe(external);
 report.presentationPacks={nativeRuns,metadataOnlyCategoryFixtures:true,authoredNativeBitmapPack:true,realThirdPartyPacksInstalled:false,visualFidelityAccepted:false,audibleAudioAccepted:false,sharedDataRoot:true,externalChangeRefused:true};
 report.cases.push({name:'Real private native engines read per-profile disabled states across shared-root hot swaps; manual order/comments survive; external edit blocks launch',passed:true});
 await page.screenshot({path:path.join(root,'runtime-packs.png')});
}


async function managedEnginePackages(){
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Runtime setup',exact:true}).click();
 const panel=page.locator('.managed-runtimes');await panel.getByText('Get runtimes · one shared Halo library',{exact:true}).click();
 const packages=await call('managed_runtime_packages');expect(packages.map(p=>p.id).sort()).toEqual(['chupathingy','faber','opence','openh1']);
 await panel.getByRole('combobox',{name:'Engine shared Halo library',exact:true}).selectOption('upstream');
 const banks=Object.fromEntries(await Promise.all(['bitmaps.map','sounds.map','loc.map'].map(async n=>[n,await hash(path.join(shared,'maps_ce',n))])));
 const installed=[];
 for(const id of ['opence','chupathingy','faber','openh1','opence']){
  const p=packages.find(p=>p.id===id);await panel.getByRole('combobox',{name:'Engine to download',exact:true}).selectOption(id);
  await panel.getByRole('button',{name:'Download selected engine',exact:true}).click();
  await expect(panel.getByRole('status')).toContainText('Publisher hash verified',{timeout:120000});
  await panel.getByRole('button',{name:'Install & connect engine',exact:true}).click();
  await expect(panel.getByRole('status')).toContainText('ready for next launch',{timeout:90000});
  const profile=(await call('list_runtime_registrations')).find(r=>r.id==='engine-'+id+'-'+p.version);expect(profile).toBeTruthy();
  const record=JSON.parse(await fs.readFile(path.join(profile.root,'.spark-engine.json'),'utf8'));
  expect(await hash(profile.executable)).toBe(p.executableSha256);expect(record.archiveSha256).toBe(p.sha256);
  expect(path.resolve(profile.dataRoot.replace(/^\\\\\?\\/,''))).toBe(path.resolve(shared));
  const plan=await call('inspect_runtime_launch',{registration:profile});expect(path.resolve(plan.environment.HALO_DATA_ROOT.replace(/^\\\\\?\\/,''))).toBe(path.resolve(shared));
  expect(await fs.stat(path.join(profile.root,'maps')).catch(()=>null)).toBeNull();
  if(id==='faber'){expect(record.omittedAliases).toEqual(['OpenCE - Faber.exe']);expect(await fs.stat(path.join(profile.root,'OpenCE - Faber.exe')).catch(()=>null)).toBeNull();}
  const inbox=path.join(root,'library/Inbox/downloads');for(const dir of await fs.readdir(inbox,{withFileTypes:true})){if(dir.isDirectory())expect(await fs.stat(path.join(inbox,dir.name,'download.zip')).catch(()=>null)).toBeNull();}
  installed.push({id,version:p.version,archiveSha256:p.sha256,exeSha256:p.executableSha256,engineBytes:record.bytes,sharedMaps:true,noGameLaunch:true});
 }
 for(const [n,sha]of Object.entries(banks))expect(await hash(path.join(shared,'maps_ce',n))).toBe(sha);
 expect((await call('list_runtime_registrations')).filter(r=>r.id.startsWith('engine-')).length).toBe(4);
 await panel.getByRole('combobox',{name:'Engine shared Halo library',exact:true}).selectOption('');
 const dynamic=await call('runtime_dynamic_layout',{root:null});await expect(panel.getByRole('textbox',{name:'Dynamic runtime folder',exact:true})).toHaveValue(dynamic.root);
 expect(dynamic.root.toLowerCase()).toContain('dynamicruntime');await panel.getByRole('combobox',{name:'Engine shared Halo library',exact:true}).selectOption('upstream');
 report.dynamicSetup={nativePlanAndActualSelector:true,installationAccepted:false};
 report.managedRuntimePackages={installed,uniqueEngineFolders:4,sharedContentSets:1,repeatedInstallReused:true,windowsVrAccepted:false};
 report.cases.push({name:'Actual publisher downloads, hash review, Install/connect buttons and launch plans share one content set across four managed engines; repeated installation reuses files; no installed game modified',passed:true});
}
async function nativeWalkthrough(){
 await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 const checkbox=page.getByRole('checkbox',{name:'Guided workspace walkthrough',exact:true});await checkbox.check();
 await expect(page.locator('.gs-walkthrough')).toBeVisible();
 const next=page.locator('.gs-walkthrough').getByRole('button',{name:/^Next:/});await next.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.gs-walkthrough')).toContainText('Map library');
 await page.locator('.gs-walkthrough').getByRole('button',{name:'Turn off walkthrough',exact:true}).click();
 await page.getByRole('button',{name:'Close Help',exact:true}).click();
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'Guided workspace walkthrough',exact:true})).not.toBeChecked();
 report.cases.push({name:'Actual Interface Studio walkthrough toggle opens Help, keyboard activates next workspace, mouse disables it and reload retains the opt-out',passed:true});
}

async function startSpark(library="library", webview="webview"){
 const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
 child=spawn(app,[],{cwd:firstRunCe?path.dirname(app):undefined,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,...(process.env.SPARK_QA_RUNTIME_MODS==='1'?qaEngineEnvironment:{}),GUILTY_SPARK_DATA_DIR:path.join(root,library),WEBVIEW2_USER_DATA_FOLDER:path.join(root,webview),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}});await finish.trackProcess(child);
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{engineOutput=(engineOutput+chunk.toString()).slice(0,32768);engineTail=(engineTail+chunk.toString()).slice(-32768);});
 await expect.poll(()=>fetch('http://127.0.0.1:'+port+'/json/version').then(r=>r.ok,()=>false),{timeout:45000}).toBe(true);
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
 await expect.poll(()=>{page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost'));return !!page;}).toBe(true);
 if(!page)throw Error('Native application WebView unavailable');page.setDefaultTimeout(45000);
}

async function restartPreferences(){
 const profiles=await call('list_runtime_registrations');const packs=await call('runtime_mod_packs',{registrationId:'engine-opence-build-343'});
 await call('close_application',{decision:'discard'});await waitForQaExit(child);await browser.close();
 await startSpark();
 expect(await call('list_runtime_registrations')).toEqual(profiles);
 const after=await call('runtime_mod_packs',{registrationId:'engine-opence-build-343'});expect(after.preferenceSha256).toBe(packs.preferenceSha256);
 await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'Guided workspace walkthrough',exact:true})).not.toBeChecked();
 report.cases.push({name:'Full Spark process close/restart preserves managed profiles, native pack choices and walkthrough opt-out',passed:true});
 report.fullProcessRestart=true;
}

async function readNativePackCounts(profile){
 const script='$row=Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort '+consolePort+' -ErrorAction SilentlyContinue; if($row){Get-Process -Id $row[0].OwningProcess|Select-Object Id,Path|ConvertTo-Json -Compress}; exit 0';
 let owner;await expect.poll(async()=>{const r=await promisify(execFile)('pwsh.exe',['-NoProfile','-Command',script],{windowsHide:true,timeout:10000});owner=r.stdout.trim()?JSON.parse(r.stdout):null;return !!owner;},{timeout:12000,intervals:[300,500]}).toBe(true);
 const [observed,expected]=await Promise.all([fs.stat(owner.Path,{bigint:true}),fs.stat(profile.executable,{bigint:true})]);
 expect(String(observed.dev)).toBe(String(expected.dev));expect(String(observed.ino)).toBe(String(expected.ino));
 expect(await hash(owner.Path)).toBe(await hash(profile.executable));
 return new Promise((resolve,reject)=>{
  let text='',interval;const socket=net.createConnection({host:'127.0.0.1',port:consolePort});
  const cleanup=()=>{clearTimeout(timer);clearInterval(interval);socket.destroy();};
  const timer=setTimeout(()=>{cleanup();reject(Error('Owned native console did not return loaded-content counts: '+text.slice(-4000)));},10000);
  socket.once('connect',()=>{socket.write('(mods_list)\r\n');interval=setInterval(()=>socket.write('(mods_list)\r\n'),600);});
  socket.on('data',data=>{text=(text+data.toString()).slice(-32768);if(/mods: on ui, \d+ string lists, \d+ bitmaps/.test(text)){cleanup();resolve(text);}});
  socket.once('error',error=>{cleanup();reject(error);});
  socket.once('end',()=>{cleanup();reject(Error('Native console closed before loaded-content readback: '+text.slice(-4000)));});
 });
}

async function waitForOwnedEngines(){
 const ordinary=p=>path.resolve(p.replace(/^\\\\\?\\/,'' )).toLowerCase();
 const owned=ordinary(path.join(root,'library/runtimes/engines'))+path.sep;
 for(let attempt=0;attempt<35;attempt++){
  const result=await promisify(execFile)('pwsh.exe',['-NoProfile','-Command',"@((Get-Process -Name halo -ErrorAction SilentlyContinue) | Select-Object Id,Path) | ConvertTo-Json -Compress; exit 0"],{windowsHide:true,timeout:10000});
  const rows=result.stdout.trim()?JSON.parse(result.stdout):[],items=Array.isArray(rows)?rows:[rows];
  if(!items.some(item=>item.Path&&ordinary(item.Path).startsWith(owned)))return;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 throw Error('An owned native runtime is still writing; keep its QA files for safe recovery');
}
