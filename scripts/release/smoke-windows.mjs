import { seedQaPlayer, adapterFlags, confirmQaAdapter, assertQaOutputPath, withDevelopmentWorkspace, runDevelopmentCommand } from '../native-qa-storage.mjs';
// Real packaged WebView2 + native IPC. A fresh isolated library, no Halo required.
import { chromium, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { checkWorkspaceTitles, chooseTool, createMultiplayerMap, dragWorkspaceDrawer, openDrawer, openMissionBeats, revealPagedControl } from '../../tests/ui/helpers/navigation.ts';
const [application, commit, output] = process.argv.slice(2);
if (process.platform !== 'win32' || !application || !/^[a-f0-9]{40}$/.test(commit ?? '') || !output)
  throw Error('smoke-windows <packaged executable> <full source commit> <fresh evidence directory>');
const app = path.resolve(application),
  root = path.resolve(output);
await fs.mkdir(await assertQaOutputPath(root), { recursive: false });
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const version = JSON.parse(await fs.readFile('package.json')).version;
const server = net.createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
await new Promise((r) => server.close(r));
const launchedAt = performance.now();
const child = spawn(app, [], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  cwd: path.dirname(app),
  env: {
    ...process.env,
    GUILTY_SPARK_DATA_DIR: path.join(root, 'library'),
    WEBVIEW2_USER_DATA_FOLDER: path.join(root, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}${adapterFlags}`,
  },
});
let browser;
const errors = [],
  chunks = [],
  receipt = {
    schemaVersion: 1,
    sourceCommit: commit,
    applicationVersion: version,
    executableSha256: hash(await fs.readFile(app)),
    mockedIpc: false,
    complete: false,
    platform: 'windows-x64',
    checks: [],
  };
for (const stream of [child.stdout, child.stderr]) stream.on('data', (b) => chunks.push(b));
try {
  await expect
    .poll(
      () =>
        fetch(`http://127.0.0.1:${port}/json/version`).then(
          (r) => r.ok,
          () => false,
        ),
      { timeout: 90000 },
    )
    .toBe(true);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  await expect
    .poll(() =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => p.url().includes('tauri.localhost')),
    )
    .toBe(true);
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().includes('tauri.localhost'));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('crash',()=>console.error('Packaged WebView renderer crashed'));
  await expect(page.locator('.application')).toBeVisible({ timeout: 90000 });
  receipt.windowShellMs = performance.now() - launchedAt;
  await confirmQaAdapter(page,receipt);
  const boot = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('bootstrap'));
  receipt.nativeBootstrapMs = performance.now() - launchedAt;
  if (!boot?.settings || !Array.isArray(boot.entries))
    throw Error('Native bootstrap did not return a real library');
  const nativeVersion = boot.applicationVersion;
  if (nativeVersion !== version) throw Error('Packaged native version differs from source');
  // A visible shell and successful IPC do not prove that lazy workspace chunks loaded.
  await expect(page.getByText('Loading workspace…', { exact: true })).toBeHidden({ timeout: 90000 });
  await expect(page.locator('#gs-window-header h1')).toBeVisible();
  await expect(page.locator('main :is(.gs-get-started,.library-page):visible').first()).toBeVisible({ timeout: 90000 });
  receipt.workspaceReadyMs = performance.now() - launchedAt;
  receipt.workspaceReady = true;
  receipt.checks.push('initial workspace finished loading and its heading is visible');
  receipt.checks.push(
    'native window and frontend visible',
    'native bootstrap returned',
    'native application version matches',
  );
  if((process.env.SPARK_COPY_CE==='1'||process.env.SPARK_QA_MISSION_SCENE==='1'||
      (process.env.SPARK_WORKSHOP_SET==='1'&&process.env.SPARK_SPAWNER==='1'))&&app===path.resolve('Latest/GuiltySpark.exe')){
    // Installed acceptance is pinned to the already qualified binary. The working tree may have advanced.
    const installed=JSON.parse(await fs.readFile(path.join(path.dirname(app),'BUILD.json'),'utf8'));
    expect(installed.workingTreeDirty).toBe(false);
    expect(installed.sourceCommit).toBe(commit);
    expect(installed.files.find(f=>f.file==='GuiltySpark.exe')?.sha256).toBe(receipt.executableSha256);
    receipt.checks.push('Installed binary matches the qualified release receipt');
  }else{
  const scripts = await page.locator('script[src]').evaluateAll((nodes) => nodes.map((n) => n.src));
  const cdp = await page.context().newCDPSession(page),
    parsed = [];
  cdp.on('Debugger.scriptParsed', (e) => parsed.push(e));
  await cdp.send('Debugger.enable');
  if (!scripts.length) throw Error('No packaged frontend scripts');
  // The source-only builder intentionally disposes its frontend. Rebuild from
  // this exact clean commit into the existing bounded scratch owner, then compare
  // the actual packaged JS bytes; never restore a permanent repository dist tree.
  await withDevelopmentWorkspace('release-frontend-acceptance', async (context) => {
    await runDevelopmentCommand(process.execPath, ['scripts/build-web.mjs'], context);
    for (const url of scripts) {
      const entry = parsed.find((e) => e.url === url);
      if (!entry) throw Error('Packaged frontend source unavailable');
      const { scriptSource } = await cdp.send('Debugger.getScriptSource', { scriptId: entry.scriptId });
      const relative = new URL(url).pathname.replace(/^\//, '');
      const file = path.resolve(context.env.SPARK_FRONTEND_DIST, relative);
      if (!file.startsWith(path.resolve(context.env.SPARK_FRONTEND_DIST) + path.sep))
        throw Error('Packaged frontend path escaped its verified build');
      if (hash(scriptSource) !== hash(await fs.readFile(file)))
        throw Error('Portable frontend differs from this build');
    }
  });
  await cdp.detach();
  receipt.checks.push('embedded frontend bytes match build');
  }

  if(process.env.SPARK_QA_MISSION_PICKUP==='1'){
    const call=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const donor=process.env.SPARK_QA_MISSION_SOUND;
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,preferredHalo:'haloCustomEdition',autoBuild:false,
      ...(donor?{invaderDirectory:path.resolve('tools/invader'),resourceDirectory:path.dirname(path.resolve(donor))}:{})}});
    if(donor){
      const engine=path.dirname(path.dirname(path.resolve(donor)));
      await call('register_runtime',{registration:{id:'qa-radio',runtimeId:'openCe',root:engine,
        executable:path.join(engine,'forerunner.exe'),dataRoot:engine,version:null,networkVersion:null}});
    }
    const {project}=await call('create_quickforge_project',{title:'Collection check',template:'vrCampaign',target:'haloCustomEdition'});
    const id=project.id,weapon='weapons/assault rifle/assault rifle';
    project.quickForge.campaignEncounters=[{name:'guards',actorPath:'characters/grunt/grunt minor plasma pistol',
      position:[-3,-1.6,.1],count:1,spacing:1,startActive:true,team:'covenant'}];
    if(process.env.SPARK_QA_MISSION_SCENE==='1')project.quickForge.campaignEncounters.push({
      ...project.quickForge.campaignEncounters[0],name:'guide',team:'human',position:[3,2,.1]});
    project.quickForge.placements.push({id:'rifle-1',name:'Rifle',tagClass:'weap',tagPath:weapon,
      position:[0,0,.25],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false});
    project.quickForge.placements.push({id:'gate',name:'Airlock',tagClass:'mach',tagPath:'levels/a10/devices/doors/door small/door small',
      position:[-1,0,.1],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false});
    project.quickForge.logic??={schemaVersion:1,triggers:[],devices:[],rules:[]};
    project.quickForge.logic.devices.push({placementId:'gate',nativeName:'entry_gate',initialPosition:0,powered:true});
    await call('save_project',{project});
    const read=async()=>(await call('open_project',{id})).project;
    const open=async()=>{
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+id+'"]').click({timeout:12000});
      await chooseTool(page,'Level editor');
    };
    await open();
    const locate=page.getByRole('button',{name:'Locate buried pickup',exact:true});
    await locate.click({timeout:12000});
    const x=page.locator('.forge-inspector').getByRole('spinbutton',{name:'Position X',exact:true});
    await x.fill('-3',{timeout:10000});await x.press('Tab');
    await expect(locate).toHaveCount(0);
    const locateDevice=page.getByRole('button',{name:'Locate buried device',exact:true});
    await expect(locateDevice).toHaveAttribute('title',/Airlock is inside Central ramp/);
    await locateDevice.click();await expect.poll(async()=>Number(await x.inputValue())).toBe(-1);
    await x.fill('2');await x.press('Tab');await expect(locateDevice).toHaveCount(0);
    await page.keyboard.press('Control+s');
    await expect.poll(async()=>(await read()).quickForge.placements[0].position,{timeout:12000}).toEqual([-3,0,.25]);
    expect((await read()).quickForge.geometry).toEqual(project.quickForge.geometry);
    await chooseTool(page,'Creator Studio');await openMissionBeats(page);
    const add=page.getByRole('button',{name:'Add beat',exact:true});
    const trigger=page.getByLabel('New objective completes when');
    await trigger.selectOption('timer');await add.click();
    await trigger.selectOption('weaponOwned');await add.click();
    const choice=page.getByLabel('Mission collection weapon 2',{exact:true});
    await revealPagedControl(choice);await choice.selectOption(weapon);
    const timing=page.getByLabel('Weapon appears 2',{exact:true});
    await timing.selectOption({label:'When this objective starts'});
    const tab=page.getByRole('tab',{name:'Mission director',exact:true});
    await tab.focus();await page.keyboard.press('Control+z');await expect(timing).toHaveValue('');
    await page.keyboard.press('Control+y');await expect(timing).toHaveValue('gs_pick_rifle1');
    const rows=page.locator('.studio-mission-record');
    const completion=async row=>{
      const summary=row.locator('.studio-native-objective > summary');
      await revealPagedControl(summary);await summary.click();
    };
    await completion(rows.nth(1));
    const gate=rows.nth(1).getByLabel('Objective machine 2',{exact:true});
    await gate.selectOption('entry_gate');
    const waitForGate=rows.nth(1).getByLabel('Wait for movement before saving or continuing');
    await waitForGate.check();
    await rows.nth(1).getByLabel('Save a checkpoint after this objective').check();
    await rows.nth(1).getByLabel('Wait for a safe save before continuing').check();
    await trigger.selectOption('timer');await add.click();
    await completion(rows.nth(2));
    await rows.nth(2).getByLabel('Finish the mission after this objective').check();
    await rows.nth(2).getByLabel('Campaign destination 3').selectOption('named');
    const destination=rows.nth(2).getByLabel('Next map 3');
    await destination.fill('be_native');await destination.press('Tab');
    const radio=rows.first().locator('details').filter({has:page.locator('summary').filter({hasText:/^Radio \/ sound cue/})});
    const linked=radio.getByLabel('Mission sound 1',{exact:true});
    const showRadio=async()=>{
      const summary=radio.locator(':scope > summary');await revealPagedControl(summary);
      if(await radio.getAttribute('open')===null)await summary.click();
    };
    let soundId;
    if(donor){
      await showRadio();
      await radio.getByText('Choose sound from another map',{exact:true}).click();
      await radio.getByLabel('Find map asset source').fill(path.parse(donor).name);
      const maps=radio.getByLabel('Discovered asset source');
      const row=maps.locator('option').filter({hasText:/be_native.*maps_ce/i});
      await expect(row).toHaveCount(1,{timeout:30000});
      await maps.selectOption(await row.getAttribute('value'));
      await radio.getByText('Browse sounds',{exact:true}).click();
      await radio.getByLabel('Find a sound').fill('bisenti/conditional/combat2/groupcomm/alertfriend',{timeout:60000});
      const sounds=radio.getByLabel('One-shot sound',{exact:true});
      await sounds.selectOption(await sounds.locator('option').filter({hasText:/alertfriend$/i}).getAttribute('value'));
      await radio.getByText('Use sound for objective',{exact:true}).click();
      await expect.poll(async()=>{
        const failure=radio.getByRole('alert');
        if(await failure.count())throw Error('Campaign sound import: '+await failure.first().innerText());
        return linked.inputValue();
      },{timeout:90000}).toMatch(/^[a-f0-9-]{36}$/i);
      soundId=await linked.inputValue();
      await tab.focus();await page.keyboard.press('Control+z');await expect(linked).not.toHaveValue(soundId);
      await page.keyboard.press('Control+y');await expect(linked).toHaveValue(soundId);
    }
    const sceneTest=process.env.SPARK_QA_MISSION_SCENE==='1';
    const scenePanel=async index=>{
      const summary=rows.nth(index).locator('summary').filter({hasText:/^Camera scene$/});
      await revealPagedControl(summary);
      if(await summary.locator('..').getAttribute('open')===null)await summary.click();
      return summary.locator('..');
    };
    if(sceneTest){
      if(!soundId)throw Error('Scene check needs the owned radio fixture.');
      await page.getByRole('tab',{name:'Cinematic timeline'}).click();
      await page.getByRole('button',{name:'Add shot',exact:true}).click();
      await tab.click();await openMissionBeats(page);
      const scene=await scenePanel(1);
      await scene.getByLabel('Play a camera scene for this objective').check();
      await scene.locator('summary').filter({hasText:/^Scene music/}).click();
      const track=scene.getByRole('combobox',{name:/Backing track/});
      await track.selectOption(soundId);
      await tab.focus();await page.keyboard.press('Control+z');await expect(track).toHaveValue('');
      await page.keyboard.press('Control+y');await expect(track).toHaveValue(soundId);
      await scene.locator('summary').filter({hasText:/^Actor animation/}).click();
      await scene.getByRole('combobox',{name:/Scene actor/}).selectOption('guide');
      await scene.getByLabel('Find map asset source').fill(path.parse(donor).name);
      const maps=scene.getByLabel('Discovered asset source');
      const option=maps.locator('option').filter({hasText:/be_native.*maps_ce/i});
      await expect(option).toHaveCount(1,{timeout:30000});
      await maps.selectOption(await option.getAttribute('value'));
      await scene.getByText('Browse actor maps',{exact:true}).click();
      await scene.getByLabel('Animation at scene start').selectOption('stand pistol idle%0',{timeout:30000});
      console.log('Scene controls selected');
    }
    const prepare=page.getByRole('button',{name:'Prepare mission for native build',exact:true,includeHidden:true});
    if(!await prepare.isVisible())await page.locator('summary').filter({hasText:/^Native mission build$/}).click();
    await page.getByLabel('Native mission activation',{exact:true}).selectOption('startup');
    await prepare.click();
    await expect(page.locator('.creator-studio')).toContainText('A mission binding is attached.');
    const encounters=page.locator('details.studio-handoff > summary').filter({hasText:/^Campaign AI encounters/});
    await revealPagedControl(encounters);await encounters.click();
    const clear=page.getByRole('button',{name:'Add clear objective',exact:true});
    await revealPagedControl(clear);await clear.click();
    await expect(rows).toHaveCount(4);
    await page.keyboard.press('Control+s');
    await expect.poll(async()=>(await read()).quickForge.logic?.handwrittenSources?.find(s=>s.filename==='gs_mission.hsc')?.content,{timeout:12000})
      .toMatch(/\(object_create gs_pick_rifle1\)[\s\S]*\(game_save_no_timeout\)[\s\S]*\(ai_place guards\)[\s\S]*\(map_name "be_native"\)/);
    await open();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
    await expect(choice).toHaveValue(weapon);await expect(timing).toHaveValue('gs_pick_rifle1');
    await expect(gate).toHaveValue('entry_gate');await expect(waitForGate).toBeChecked();
    const savedGate=await read();
    if(sceneTest){
      const scene=await scenePanel(1);
      await expect(scene).toContainText('stand pistol idle%0');
      expect(savedGate.studio.missions[1].cinematicCue).toMatchObject({music:{importId:soundId,gain:0.4},actor:{encounter:'guide',clip:'stand pistol idle%0'}});
      const script=savedGate.quickForge.logic.handwrittenSources.find(s=>s.filename==='gs_mission.hsc').content;
      expect(script).toMatch(/custom_animation [^\n]+stand pistol idle%0[\s\S]*sound_impulse_start [^\n]+none 0\.4[\s\S]*camera_set[\s\S]*sound_impulse_stop/);
      receipt.checks.push('Installed actor clip and scene music, Undo/Redo, native preparation, Save and reopen');
      console.log('Scene controls reopened');
    }
    expect(savedGate.quickForge.placements.find(p=>p.id==='gate').position).toEqual([2,0,expect.closeTo(.1,5)]);
    expect(savedGate.quickForge.logic.handwrittenSources.find(s=>s.filename==='gs_mission.hsc').content)
      .toMatch(/device_set_position entry_gate 1[\s\S]*device_get_position entry_gate\) 0\.99[\s\S]*game_save_no_timeout/);
    receipt.checks.push('Buried machine selection and correction, objective opens gate before safe checkpoint, Save and reopen');
    await expect(rows.nth(1).locator(':scope > summary')).toContainText('Safe checkpoint');
    await expect(rows.nth(2).locator(':scope > summary')).toContainText('Clear guards');
    await expect(rows.nth(3).locator(':scope > summary')).toContainText('Next map');
    if(donor){
      await showRadio();await expect(linked).toHaveValue(soundId);
      const saved=await read(),binding=saved.nativeAssetImports.find(item=>item.id===soundId);
      expect(binding.sourceSha256).toBe(hash(await fs.readFile(donor)));
      expect(saved.studio.missions[0].soundCue.importId).toBe(soundId);
      expect(saved.quickForge.logic.handwrittenSources.find(s=>s.filename==='gs_mission.hsc').content)
        .toContain('sound_impulse_start "'+binding.nativePath.replaceAll('/','\\')+'"');
      receipt.checks.push('Campaign map sound selection, Undo/Redo, source hash, native script and reopened objective');
    }
    receipt.checks.push('Campaign pickup clearance, timing, Undo/Redo, safe checkpoint, prepared combat, next map and saved project reopen');
    console.log('Campaign pickup controls passed',receipt.executableSha256);
  }
  if(process.env.SPARK_CORNER_QA==='1'){
    await page.evaluate(settings=>window.__TAURI_INTERNALS__.invoke('save_settings',{settings}),{
      ...boot.settings,onboardingCompleted:true,preferredHalo:'mccSteam',autoBuild:false
    });
    await page.reload();
    await chooseTool(page,'Map library');
    await page.locator('.gs-spark-navigation').click({button:'right'});
    const chooser=page.locator('.gs-model-options').getByLabel('Home model');
    for(const character of ['hunter','sentinel','chief','elite']){
      await chooser.selectOption('character:'+character);
      const model=page.locator('.gs-spark-emblem .native-model-preview');
      await expect(model).toHaveAttribute('data-model-first-frame','true',{timeout:45000});
      if(character==='sentinel' && process.env.SPARK_SHIELD_QA==='1'){
        await expect(model).toHaveAttribute('data-model-ready','true',{timeout:30000});
        await expect(model).toHaveAttribute('data-model-inactive-shields',/^\d+$/);
        await expect(model).toHaveAttribute('data-model-missing-shaders','0');
        console.log('Undamaged Sentinel shield',await model.getAttribute('data-model-inactive-shields'));
        receipt.checks.push('Sentinel at rest with zero plasma intensity and no missing shader fallback');
      }
      await page.mouse.move(1000,100);
      const pose=await model.evaluate(node=>({tag:node.dataset.modelTag,triangles:node.dataset.modelTriangles,materials:node.dataset.modelMissingShaders}));
      expect(Number(pose.triangles)).toBeGreaterThan(0);
      const clip=await page.locator('.gs-model-options select[aria-label="Showcase animation"] option:checked').allTextContents();
      console.log('Corner preview',character,pose,clip);
      if(character==='hunter')expect(clip.join(' ')).not.toMatch(/passenger|exit/i);
    }
    await page.keyboard.press('Escape');
    receipt.checks.push('Corner models rendered with local Hunter, Sentinel, Chief and Elite geometry');
  }
  if (process.env.SPARK_HEADER_BACKGROUND) {
    const file=path.resolve(process.env.SPARK_HEADER_BACKGROUND);
    const invoke=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await invoke('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const [{project,inspection}]=await invoke('import_paths',{paths:[file]});
    await invoke('auto_connect_classic_textures',{projectId:project.id,knownInspectionSha256:inspection.sha256});
    await page.reload();
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+project.id+'"]').click();
    await chooseTool(page,'Settings & tools');
    await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    await page.getByRole('tab',{name:'Header art',exact:true}).click();
    const select=page.getByLabel('Select owned bitmap tag');
    const art=inspection.tags.find(t=>t.class==='bitm'&&t.path.includes('basis clear afternoon'))??inspection.tags.find(t=>t.class==='bitm');
    await page.getByLabel('Search local Halo bitmaps').fill(art.path);
    await select.selectOption(String(art.id));
    const image=selector=>page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundImage);
    const previous=await image('main.main-content');
    await page.getByRole('button',{name:'Use as background',exact:true}).click();
    await expect(page.locator('.interface-art-thumbnail')).toBeVisible({timeout:15000});
    const header=await image('#gs-window-header');
    expect(header).toContain('blob:');
    expect(await image('main.main-content')).toBe(header);
    await page.getByRole('button',{name:'Restore workspace background',exact:true}).click();
    await expect.poll(()=>image('main.main-content')).toBe(previous);
    expect(await image('#gs-window-header')).toBe(header);
    receipt.checks.push('Map art matched the header and restored the workspace while keeping the header');
  }
  const campaignTitle=process.env.SPARK_CAMPAIGN_SEQUEL?'Second watch':'Spawner review';
  const connectCampaignRuntime=async(call,engine)=>{
    const registration={id:'qa-shared-forerunner',runtimeId:'openCe',root:engine,
      executable:path.join(engine,'halo.exe'),dataRoot:engine,version:null,networkVersion:null};
    const identity=await call('inspect_runtime_registration',{registration});
    expect(identity.validation).toBe('pass');
    await call('register_runtime',{registration});
    const review=await call('inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256:identity.executableSha256});
    await call('register_runtime',{registration:{...registration,reviewedCompanion:{
      executableSha256:review.executableSha256,dependencySha256:review.dependencySha256,capabilities:review.capabilities,
    }}});
    return {registration,identity};
  };
  async function authorRetry(firstName,count){
    const inspector=page.locator('.forge-inspector:visible');
    await inspector.getByRole('button',{name:'Properties',exact:true}).click();
    const logic=inspector.locator('.forge-logic-events');
    if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
    const setup=logic.locator('details').filter({has:page.getByText('Build a combat objective',{exact:true})}).last();
    await setup.getByText('Build a combat objective',{exact:true}).click();
    await setup.getByRole('combobox',{name:'First group',exact:true}).selectOption(firstName);
    await setup.getByLabel('First objective').fill('Stop both patrols.');
    for(let i=1;i<count;i++)await setup.getByRole('button',{name:'Add group to this fight'}).click();
    await setup.getByLabel('Retry on timeout').check();
    const seconds=setup.getByLabel('First fight seconds');
    await seconds.fill('2');
    await seconds.press('Tab');
    await setup.getByRole('button',{name:'Add combat sequence'}).click();
    const limit=logic.getByLabel('Encounter time limit');
    await expect(limit).toHaveValue('2');
    await page.evaluate(()=>document.activeElement?.blur());
    await page.keyboard.press('Control+z');
    await expect(limit).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await expect(limit).toHaveValue('2');
  }
  if(process.env.SPARK_LINKED_CHAPTERS){
    const engine=await assertQaOutputPath(path.resolve(process.env.SPARK_LINKED_CHAPTERS),{reservationBytes:0});
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await connectCampaignRuntime(call,engine);
    const tags=await assertQaOutputPath(path.resolve(process.env.SPARK_SPAWNER_TAGS),{reservationBytes:0});
    await call('save_settings',{settings:{...boot.settings,hekDirectory:process.env.SPARK_SPAWNER_KIT,hekFlavor:'h1aEk',
      hekTagsDirectory:tags,invaderDirectory:path.resolve('tools/invader'),onboardingCompleted:true,autoBuild:false}});
    await page.reload();
    await page.setViewportSize({width:1600,height:960});
    const chapters=[];
    const directPlay=process.env.SPARK_MCC_PLAY==='1';
    const revise=directPlay&&process.env.SPARK_PLAY_CHANGES==='1';
    const actorDrop=directPlay&&process.env.SPARK_ACTOR_DROP==='1';
    const retryCombat=actorDrop&&process.env.SPARK_CHECKPOINT_TRACE==='1';
    const stagedCombat=!retryCombat&&actorDrop&&process.env.SPARK_STAGED_COMBAT==='1';
    const occupiedExit=stagedCombat&&process.env.SPARK_COMBAT_DESTINATION==='occupied';
    const exitCombat=occupiedExit||stagedCombat&&process.env.SPARK_COMBAT_DESTINATION==='1';
    const traceCombat=stagedCombat&&process.env.SPARK_COMBAT_TRACE==='1';
    for(const title of revise?['Play mission']:actorDrop?['Actor drop']:directPlay?['Play room','Play mission']:['Second watch','First watch']){
      await createMultiplayerMap(page,title);
      await chooseTool(page,'Level editor');
      const mode=page.getByRole('group',{name:'Geometry authoring mode'});
      await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
      await page.getByRole('button',{name:'Start with one room',exact:true}).click();
      const materials=page.locator('.bsp-source-fields:visible details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
      if(!await materials.evaluate(el=>el.open))await materials.locator(':scope > summary').click();
      for(const [label,value] of [['Shader path surface','levels/test/bloodgulch/shaders/cap_metal'],['Halo sky tag','levels/test/bloodgulch/bloodgulch']]){
        const field=materials.getByLabel(label,{exact:true});
        await field.fill(value);
        await field.press('Tab');
      }
      await mode.getByRole('button',{name:/^(QuickForge|Objects & gameplay)$/}).click();
      if(actorDrop){
        const shelf=page.getByRole('region',{name:'Asset library panel',exact:true});
        await shelf.getByLabel('Asset library type').selectOption('actors');
        await shelf.getByLabel('Search loaded assets').fill('grunt minor plasma pistol');
        const button=shelf.locator('.indexed-asset-results button[title*="actv"]').filter({hasText:/b40/i}).first();
        await expect(button).toBeVisible({timeout:60000});
        console.log('Actor candidate',await button.getAttribute('title'));
        const canvas=page.locator('.forge-viewport canvas').first();
        const box=await canvas.boundingBox();
        await button.dragTo(canvas,{targetPosition:{x:box.width*.5,y:box.height*.56},timeout:15000});
        await page.getByRole('button',{name:'Switch to Campaign and place',exact:true}).click({timeout:12000});
        const panel=page.getByRole('region',{name:'AI spawner settings'});
        const alternative=page.getByRole('button',{name:'Place kit version',exact:true});
        let usedKit=false;
        try{
          await expect.poll(async()=>{
            if(await panel.isVisible())return 'placed';
            if(!usedKit&&await alternative.isVisible()){
              console.log('Confirmed matching kit alternative',await alternative.locator('..').innerText());
              await alternative.click();
              usedKit=true;
            }
            const issue=(await shelf.locator('.asset-placement-unavailable').allTextContents()).join(' ');
            if(issue)return 'failed';
            return '';
          },{timeout:310000,intervals:[1500]}).not.toBe('');
        }finally{
          console.log('Actor import',(await shelf.locator('.asset-placement-unavailable').allTextContents()).join(' ').slice(-900));
        }
        await expect(panel).toBeVisible({timeout:5000});
        if(retryCombat){
          for(let i=0;i<2;i++){
            if(i){
              await panel.getByRole('button',{name:'Add enemy type to squad'}).click();
              await panel.getByLabel('Enemy type',{exact:true}).selectOption('characters/grunt/grunt minor plasma pistol');
            }
            await panel.getByLabel('Custom health').check();
            const health=panel.getByLabel('Spawn health',{exact:true});
            await health.fill('5000');
            await health.press('Tab');
          }
          await authorRetry('gs_patrol_1',2);
        }else if(stagedCombat){
          for(let i=0;i<3;i++){
            await panel.getByRole('button',{name:'Add enemy type to squad'}).click();
            await panel.getByLabel('Enemy type',{exact:true}).selectOption('characters/grunt/grunt minor plasma pistol');
          }
          const inspector=page.locator('.forge-inspector:visible');
          await inspector.getByRole('button',{name:'Properties',exact:true}).click();
          const logic=inspector.locator('.forge-logic-events');
          if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
          if(exitCombat){
            await logic.getByRole('button',{name:'Add trigger volume'}).click();
            if(occupiedExit){
              // The campaign chooses between several starts at (±4, ±3).
              for(const [label,value] of [['Position X','0'],['Position Y','0'],['Position Z','1'],['Trigger width','11'],['Trigger depth','9']]){
                const field=inspector.getByLabel(label,{exact:true});
                await field.fill(value);
                await field.press('Tab');
                await expect(field).toHaveValue(value);
              }
            }
            if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
          }
          const setup=logic.locator('details').filter({has:page.getByText('Build a combat objective',{exact:true})}).last();
          await setup.getByText('Build a combat objective',{exact:true}).click();
          await setup.getByRole('combobox',{name:'First group',exact:true}).selectOption('gs_patrol_1');
          await setup.getByLabel('First objective').fill('Secure both approaches.');
          await setup.getByRole('button',{name:'Add group to this fight'}).click();
          await setup.getByRole('combobox',{name:'Second group',exact:true}).selectOption('gs_patrol_3');
          await setup.getByLabel('Second objective').fill('Stop the patrol.');
          await setup.getByRole('button',{name:'Add reinforcement stage'}).click();
          await setup.getByLabel('Stage 3 objective').fill('Clear the last group.');
          if(exitCombat){
            await setup.getByLabel('After the last fight').selectOption({index:1});
            await setup.getByLabel('Destination objective').fill('Reach the landing pad.');
          }
          await setup.getByRole('button',{name:'Add combat sequence'}).click();
          const last=logic.getByLabel(exitCombat?'Sequence step 16':'Sequence step 14',{exact:true});
          await expect(last).toHaveValue('finishMission');
          await page.evaluate(()=>document.activeElement?.blur());
          await page.keyboard.press('Control+z');
          await expect(last).toHaveCount(0);
          await page.keyboard.press('Control+y');
          await expect(last).toHaveValue('finishMission');
          if(traceCombat&&!exitCombat){
            // Leave one second of simulation after the last kill so the native
            // actor sampler can observe it before game_won unloads the scene.
            await last.selectOption('delay');
            await logic.getByRole('button',{name:'Add step',exact:true}).click();
            await logic.getByLabel('Sequence step 15',{exact:true}).selectOption('finishMission');
          }
        }else{
        await page.keyboard.press('Control+z');
        await expect(panel).toBeHidden();
        await page.keyboard.press('Control+y');
        }
        await page.keyboard.press('Control+s');
        const id=(await call('bootstrap')).entries.find(e=>e.title===title).id;
        const read=async()=>(await call('open_project',{id})).project;
        await expect.poll(async()=>(await read()).quickForge.campaignEncounters?.length,{timeout:15000}).toBe(stagedCombat?4:retryCombat?2:1);
        await page.reload();
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+id+'"]').click();
        await chooseTool(page,'Level editor');
        const saved=await read();
        if(retryCombat){
          expect(saved.quickForge.campaignEncounters[0]).toMatchObject({startActive:false,spawner:{health:5000}});
          expect(saved.quickForge.logic.rules[0].actions[1]).toMatchObject({kind:'timedEncounter',seconds:2,encounterName:'gs_patrol_1',additionalGroups:['gs_patrol_2']});
          console.log('Saved retry',saved.quickForge.logic.rules[0]);
        }
        if(stagedCombat){
          expect(saved.quickForge.campaignEncounters.every(e=>!e.startActive)).toBe(true);
          expect(saved.quickForge.logic.rules[0].actions.map(a=>a.kind)).toEqual([
            'objective','aiPlace','aiPlace','waitForEncounterClear','waitForEncounterClear','saveAndWait',
            'objective','aiPlace','waitForEncounterClear','saveAndWait','objective','aiPlace','waitForEncounterClear',...(exitCombat?['objective','waitForArea']:traceCombat?['delay']:[]),'finishMission']);
          if(exitCombat){
            const {rules,triggers}=saved.quickForge.logic;
            expect(rules[0].actions[13].text).toBe('Reach the landing pad.');
            expect(rules[0].actions[14].triggerId).toBe(triggers[0].id);
            if(occupiedExit)expect(triggers[0]).toMatchObject({position:[0,0,1],dimensions:[11,9,3]});
            console.log('Reopened destination',triggers[0]);
          }
        }
        const actor=saved.nativeAssetImports?.find(b=>b.tagClass==='actv');
        if(usedKit){
          expect(actor).toBeUndefined();
          expect(saved.quickForge.campaignEncounters[0].actorPath).toBe('characters/grunt/grunt minor plasma pistol');
          console.log('Reopened kit actor',saved.quickForge.campaignEncounters[0].actorPath);
        }else{
        expect(actor.tagPath).toMatch(/grunt minor plasma pistol$/);
        expect(actor.fileCount).toBeGreaterThan(1);
        expect(saved.quickForge.campaignEncounters[0].actorPath).toEqual(actor.nativePath);
        console.log('Reopened actor',actor.nativePath,actor.fileCount,actor.sourceSha256);
        }
      }else if(title!=='Play room'){
      const properties=page.locator('.forge-inspector:visible');
      await properties.getByRole('button',{name:'Properties',exact:true}).click({timeout:12000});
      await properties.getByLabel('QuickForge game mode').selectOption('campaign',{timeout:12000});
      await properties.getByLabel('Use campaign starting loadout',{exact:true}).check({timeout:12000});
      }
      const projectId=(await call('bootstrap')).entries.find(e=>e.title===title).id;
      if(occupiedExit){
        await page.getByRole('button',{name:'Build map',exact:true}).click({timeout:15000});
        let job;
        await expect.poll(async()=>{
          job=await call('quickforge_build_report',{projectId});
          return job?.status;
        },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
        expect(job.status,JSON.stringify([job.blockers,job.build?.message])).toBe('validated');
        const {output,sha256}=job.build;
        expect(hash(await fs.readFile(output))).toBe(sha256);
        const built=await call('open_built_map',{projectId,buildId:job.build.id});
        expect(built.inspection.triggerVolumes).toHaveLength(1);
        expect(built.inspection.encounters).toHaveLength(4);
        receipt.combatExit={output,sha256,volumes:built.inspection.triggerVolumes};
        console.log('Compiled destination',receipt.combatExit);
        continue;
      }
      if(directPlay){
        const actions=page.locator('.forge-build-actions:visible');
        const play=actions.getByRole('button',{name:traceCombat||retryCombat?'Test AI combat':'Play',exact:true});
        await play.click({timeout:15000});
        let session;
        try{
          await expect.poll(async()=>{
            session=await call('runtime_rebuild_status');
            if(await actions.locator('.forge-play-status[role=alert]').count())return 'failed';
            return session?.projectId===projectId?session.phase:null;
          },{timeout:290000,intervals:[1200]}).toMatch(/^(running|failed|stopped)$/);
          expect(session?.phase,session?.error||await actions.innerText()).toBe('running');
          expect(session.projectId).toBe(projectId);
          expect(session.gameBuildId).toBe(session.compiledBuildId);
          expect(session.gameSha256).toBe(session.compiledSha256);
          expect(session.consoleTail).toContain('network test: tick ');
          const build=(await call('quickforge_build_report',{projectId})).build;
          expect(build.sha256).toBe(session.gameSha256);
          expect(build.target).toBe('mcc-cea');
          if(actorDrop){
            const actorPath=(await call('open_project',{id:projectId})).project.quickForge.campaignEncounters[0].actorPath;
            const built=await call('open_built_map',{projectId,buildId:build.id});
            if(stagedCombat){
              const names=built.inspection.encounters.map(e=>e.name);
              const events=built.inspection.scripts.map(e=>e.name).filter(name=>name.startsWith('gs_evt_'));
              console.log('Native combat',names,events);
              for(let n=1;n<=4;n++)expect(names).toContain('gs_patrol_'+n);
              expect(events).toHaveLength(1);
            }
            if(retryCombat){
              expect(built.inspection.encounters.map(g=>g.name)).toEqual(['gs_patrol_1','gs_patrol_2']);
              expect(built.inspection.scripts.some(s=>s.name.startsWith('gs_evt_'))).toBe(true);
              expect(built.inspection.tags.some(t=>t.class==='actv'&&t.path==='gs_actor_gs_patrol_1')).toBe(true);
            }else expect(built.inspection.tags.some(t=>t.class==='actv'&&t.path.replaceAll('\\','/')===actorPath.replaceAll('\\','/'))).toBe(true);
          }
          if(retryCombat){
            console.log('Checkpoint revision',session.gameSha256,session.engineSha256);
            let previous='';
            await expect.poll(async()=>{
              session=await call('runtime_rebuild_status');
              expect(session.gameSha256).toBe(build.sha256);
              const {combatGroups:groups,checkpointReload:reload}=session;
              const current=JSON.stringify({reload,groups});
              if(current!==previous){previous=current;console.log('Retry evidence',current);}
              return !!reload&&reload.rewoundTicks>0&&groups.length===2&&groups.every(g=>
                g.firstActiveTick!=null&&g.firstActiveTick<reload.atTick&&g.lastActiveTick>reload.atTick);
            },{timeout:35000,intervals:[750]}).toBe(true);
            const report=actions.locator('.forge-combat-report');
            await expect(report.locator('summary')).toContainText('Checkpoint restored');
            await report.locator('summary').click();
            await expect(report.getByText(/Active after restore/)).toHaveCount(2);
            await report.locator('summary').click();
          }
          if(traceCombat){
            let last='';
            console.log('Combat revision',session.gameSha256,session.engineSha256);
            try{
              await expect.poll(async()=>{
                session=await call('runtime_rebuild_status');
                const groups=session.combatGroups;
                const now=JSON.stringify(groups);
                if(now!==last){console.log('Combat groups',now);last=now;}
                if(session.phase!=='running')return 'ended';
                return groups?.length===4&&groups.every(g=>g.firstActiveTick!=null&&g.firstActorDeathTick!=null)?'seen':'waiting';
              },{timeout:70000,intervals:[1500]}).toMatch(/^(seen|ended)$/);
              const [a,b,c,d]=session.combatGroups.map(g=>g.firstActiveTick);
              expect([a,b,c,d].every(Number.isInteger)).toBe(true);
              expect(Math.max(a,b)).toBeLessThan(c);
              expect(c).toBeLessThan(d);
              const deaths=session.combatGroups.map(g=>g.firstActorDeathTick);
              expect(deaths.every(Number.isInteger)).toBe(true);
              expect(Math.max(deaths[0],deaths[1])).toBeLessThanOrEqual(c);
              expect(deaths[2]).toBeLessThanOrEqual(d);
              await expect(actions.locator('.forge-combat-report summary')).toContainText('4/4 groups seen');
            }finally{
              console.log('Combat samples',session.consoleTail.split(/\r?\n/).filter(l=>/network test: (actor |actors |ai control|tick )/.test(l)).slice(-10));
            }
          }
          const proof={title,sha:session.gameSha256,engine:session.engineSha256,map:session.stagedMap,
            log:session.consoleTail.split(/\r?\n/).filter(line=>/mcc: loaded|network test: (game|tick)/.test(line)).slice(0,5)};
          console.log('Direct MCC Play',JSON.stringify(proof));
          (receipt.mccPlay??=[]).push(proof);
          if(revise){
            const first=session;
            expect(first.localMatch).toBe(true);
            const inspector=page.locator('.forge-inspector:visible');
            const logic=inspector.locator('.forge-logic-events');
            if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
            await logic.getByRole('button',{name:'Add trigger volume'}).click();
            const edit=inspector.getByLabel('Position X',{exact:true});
            await edit.fill('2');
            await edit.press('Tab');
            await expect(edit).toHaveValue('2');
            await actions.getByRole('button',{name:'Play changes',exact:true}).click({timeout:15000});
            await expect.poll(async()=>{
              session=await call('runtime_rebuild_status');
              if(await actions.locator('.forge-play-status[role=alert]').count())return 'failed';
              if(session?.id===first.id){
                expect(session.gameSha256===first.gameSha256||session.phase==='stopped').toBe(true);
                return 'previous';
              }
              if(session?.phase==='loading')expect(session.gameSha256).toBeNull();
              return session?.phase;
            },{timeout:290000,intervals:[750]}).toMatch(/^(running|failed)$/);
            expect(session.phase,await actions.innerText()).toBe('running');
            expect(session.id).not.toBe(first.id);
            expect(session.projectId).toBe(projectId);
            expect(session.compiledBuildId).not.toBe(first.compiledBuildId);
            expect(session.gameBuildId).toBe(session.compiledBuildId);
            expect(session.gameSha256).toBe(session.compiledSha256);
            expect(session.gameSha256).not.toBe(first.gameSha256);
            expect(session.engineSha256).toEqual(first.engineSha256);
            expect(session.consoleTail).toContain('network test: tick ');
            const saved=(await call('open_project',{id:projectId})).project;
            expect(saved.quickForge.logic.triggers[0].position[0]).toBe(2);
            const revision=await call('open_built_map',{projectId,buildId:session.gameBuildId});
            expect(revision.inspection.triggerVolumes).toHaveLength(1);
            await expect(actions.locator('.forge-play-status')).toContainText(session.gameSha256.slice(0,8));
            console.log('Changed campaign verified',first.gameSha256,session.gameSha256,first.processId,session.processId,JSON.stringify(revision.inspection.triggerVolumes));
            receipt.checks.push('Play changes saved, compiled and loaded the changed campaign');
          }
          await actions.getByRole('button',{name:'Stop playtest',exact:true}).click();
          await expect.poll(async()=>(await call('runtime_rebuild_status'))?.phase,{timeout:20000}).toBe('stopped');
          session=null;
        }finally{
          if(session?.projectId===projectId){
            console.log('Play status',session.phase,session.error,session.consoleTail?.slice(-1400));
            if(session.processId)await call('runtime_rebuild_stop',{sessionId:session.id});
          }
        }
        await page.reload();
        continue;
      }
      if(chapters.length){
        const logic=properties.locator('.forge-logic-events');
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        await logic.getByRole('button',{name:'Add sequence',exact:true}).click({timeout:10000});
        const seq=logic.locator('.forge-logic-rule').first();
        await seq.getByLabel('Logic event',{exact:true}).selectOption('timer');
        await seq.getByLabel('Sequence step 1',{exact:true}).selectOption('finishMission');
        await seq.getByRole('button',{name:'Browse Spark maps'}).click();
        await seq.getByLabel('Spark campaign map').selectOption('second_watch',{timeout:15000});
        await expect(seq.getByLabel('Next campaign map')).toHaveValue('second_watch');
      }
      await page.keyboard.press('Control+s');
      const saved=async()=>(await call('open_project',{id:projectId})).project.quickForge;
      await expect.poll(async()=>(await saved()).gameMode).toBe('campaign');
      if(chapters.length)await expect.poll(async()=>(await saved()).logic?.rules[0].actions[0].nextLevel).toBe('second_watch');
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
      await chooseTool(page,'Level editor');
      await page.getByRole('button',{name:'Build map',exact:true}).click({timeout:15000});
      let job;
      await expect.poll(async()=>{
        job=await call('quickforge_build_report',{projectId});
        return job?.status;
      },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
      expect(job.status,JSON.stringify([job.blockers,job.build?.message])).toBe('validated');
      const map=(await call('shared_map_choices',{builds:true})).maps.find(m=>m.id===projectId);
      expect(map.sha256).toBe(job.build.sha256);
      expect(map.destinations).toEqual(chapters.length?['second_watch']:[]);
      chapters.unshift(map);
      console.log('Built chapter',map);
      if(chapters.length===1)await page.reload();
    }
    if(occupiedExit){receipt.checks.push('Occupied destination compiled and inspected');}else if(directPlay){receipt.checks.push(revise?'MCC campaign revision and Stop':actorDrop?'Unopened map actor drop through native MCC Play':'MCC Play from editable multiplayer and campaign maps');}else{
    await chooseTool(page,'Online');
    const browse=page.getByRole('button',{name:'Browse games',exact:true});
    if(await browse.isVisible())await browse.click();
    await page.locator('details.compact-invitation').getByText('Shared map',{exact:true}).click({timeout:12000});
    await page.getByRole('button',{name:'Campaign builds',exact:true}).click();
    await expect(page.getByRole('combobox',{name:'Start with',exact:true})).toHaveValue(chapters[0].id,{timeout:15000});
    await page.getByRole('button',{name:/Include linked maps.*second_watch/}).click({timeout:15000});
    await page.getByLabel('Install as one ordered campaign').check();
    await page.getByLabel('Campaign name',{exact:true}).fill('Night shift');
    await page.getByRole('button',{name:'Create campaign ZIP',exact:true}).click();
    await expect(page.getByText(/Campaign ZIP ready/)).toBeVisible({timeout:60000});
    const output=await page.locator('.compact-invitation code').filter({hasText:/\.zip$/i}).innerText();
    const file=await assertQaOutputPath(path.resolve(output),{reservationBytes:0});
    await page.getByRole('button',{name:'Install ordered campaign',exact:true}).click();
    await expect(page.getByText(/Campaign installed in night_shift/)).toBeVisible({timeout:60000});
    const dir=path.join(engine,'mcc_maps','night_shift');
    for(const chapter of chapters)expect(hash(await fs.readFile(path.join(dir,chapter.name+'.map')))).toBe(chapter.sha256);
    receipt.linkedChapters={chapters,zip:hash(await fs.readFile(file))};
    receipt.checks.push('Saved and compiled linked chapters, ZIP and exact installed maps');
    }
  }
  if(process.env.SPARK_FORGE_EXCHANGE){
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const engine=await assertQaOutputPath(path.resolve(process.env.SPARK_FORGE_EXCHANGE),{reservationBytes:0});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const {registration}=await connectCampaignRuntime(call,engine);
    const [opened]=await call('import_paths',{paths:[path.join(engine,'maps','bloodgulch.map')]});
    await page.reload();
    await page.setViewportSize({width:1600,height:960});
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(page,'Level editor');
    const vehicle=opened.project.scene.find(o=>o.kind==='Vehicle' && o.scale.every(v=>v===1) &&
      opened.inspection.tags.some(t=>t.id===o.tagId && t.class==='vehi' && !t.external));
    expect(vehicle).toBeDefined();
    const outliner=page.getByRole('complementary',{name:'World Outliner',exact:true});
    await outliner.getByRole('textbox',{name:'Search scene objects',exact:true}).fill(vehicle.name);
    await outliner.getByRole('button',{name:vehicle.name,exact:true}).first().click();
    const tab=page.getByRole('button',{name:'Forge layouts',exact:true});
    await tab.click();
    const panel=page.locator('.forge-sidecar-panel');
    const button=name=>panel.getByRole('button',{name,exact:true});
    await button('Create HMV from selected object').click();
    await tab.click();
    const folder=path.join(root,'library','runtime-state',registration.id,'saves','forge','bloodgulch');
    const target=path.join(folder,'import.hmv'),save=path.join(folder,'forerunner.hmv');
    const send=async()=>{
      await button('Send to Forge…').click();
      await button('Confirm send').click({timeout:15000});
      await expect(button('Launch Forerunner')).toBeEnabled({timeout:20000});
      return fs.readFile(target);
    };
    const first=await send();
    const codec=process.env.SPARK_NATIVE_HMV==='1';
    if(codec){
      await fs.writeFile(path.join(root,'layout-ready'),hash(first),{flag:'wx'});
      await expect.poll(()=>fs.stat(save).then(info=>info.size,()=>0),{timeout:25000}).toBeGreaterThan(64);
    }else await fs.copyFile(target,save,fs.constants.COPYFILE_EXCL);
    const returned=await fs.readFile(save);
    if(codec){
      expect(returned.includes('Returned from Forge')).toBe(true);
      const offset=69+first[68]+4;
      expect(returned.readFloatLE(offset)).toBeCloseTo(first.readFloatLE(offset)+1.25,4);
    }
    await panel.getByLabel('Forge destination').selectOption('host');
    await panel.getByRole('group',{name:'Placement properties'}).getByLabel('Physics').selectOption('fixed');
    const revised=await send();
    expect(hash(first)).not.toBe(hash(revised));
    expect(hash(await fs.readFile(save))).toBe(hash(returned));
    const previous=(await fs.readdir(folder)).filter(f=>f.startsWith('import.hmv.bak-'));
    expect(previous).toHaveLength(1);
    expect(hash(await fs.readFile(path.join(folder,previous[0])))).toBe(hash(first));
    await button('Read game save').click();
    await button('Apply game save').click({timeout:15000});
    for(const [key,expected] of [['',returned],['Control+z',revised],['Control+y',returned]]){
      if(key)await page.keyboard.press(key);
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const layout=(await call('open_project',{id:opened.project.id})).project.forgeSidecar;
        return layout && hash(Buffer.from(layout.bytes));
      },{timeout:12000}).toBe(hash(expected));
    }
    expect(hash(await fs.readFile(target))).toBe(hash(revised));
    receipt.forgeExchange={original:hash(first),revised:hash(revised),returned:hash(returned),nativeCodec:codec,gameSaveFixture:!codec,gameplay:false};
    console.log('Forge exchange',receipt.forgeExchange);
    receipt.checks.push('Xbox vehicle, Local and hosted physics export, previous import backup, fixture readback, Undo, Redo and Save');
  }
  if(process.env.SPARK_CAMPAIGN_RECIPIENT){
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const engine=await assertQaOutputPath(path.resolve(process.env.SPARK_CAMPAIGN_RECIPIENT),{reservationBytes:0});
    const author=JSON.parse(await fs.readFile(path.join(path.dirname(root),process.env.SPARK_CAMPAIGN_SEQUEL?'sequel-test':'material-test','startup.json'),'utf8'));
    expect(author.complete).toBe(true);
    const {zip,zipSha256,sha256}=author.spawnerBuild;
    expect(hash(await fs.readFile(zip))).toBe(zipSha256);
    expect(boot.entries).toHaveLength(0);
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,preferredHalo:'openCe'}});
    const {registration,identity}=await connectCampaignRuntime(call,engine);
    const packed=process.env.SPARK_CAMPAIGN_IMPORT==='1';
    let received,report;
    if(packed){
      const sender=JSON.parse(await fs.readFile(path.join(path.dirname(root),'guest','startup.json'),'utf8'));
      expect(sender.complete).toBe(true);
      const archive=await assertQaOutputPath(path.resolve(sender.campaignZip.file),{reservationBytes:0});
      expect(hash(await fs.readFile(archive))).toBe(sender.campaignZip.sha256);
      report=await call('import_paths',{paths:[archive],includeReport:true,libraryOnly:true});
      expect(report.failures).toEqual([]);
      expect(report.campaignTitle).toBe('Night shift');
      expect(report.libraryProjectIds).toHaveLength(2);
      received=await call('open_project',{id:report.libraryProjectIds[0]});
      expect(received.project.source.archive.sha256).toBe(sender.campaignZip.sha256);
    }else{
      [received]=await call('import_paths',{paths:[zip]});
      expect(received.project.source.archive.sha256).toBe(zipSha256);
    }
    expect(received.inspection.sha256).toBe(sha256);
    expect(received.inspection.header.scenarioType).toBe(0);
    expect(received.inspection.header.version).toBe(13);
    const actor=received.inspection.tags.find(t=>t.class==='actv'&&t.path==='gs_actor_gs_patrol_1');
    expect(actor?.fields.find(f=>f.key==='actor-variant-health')?.value).toBe(90);
    const projectId=received.project.id;
    const batch=process.env.SPARK_CAMPAIGN_SET==='1';
    let other;
    if(batch){
      const author2=JSON.parse(await fs.readFile(path.join(path.dirname(root),'sequel-test','startup.json'),'utf8'));
      expect(author2.complete).toBe(true);
      other=author2.spawnerBuild;
      expect(hash(await fs.readFile(other.zip))).toBe(other.zipSha256);
      const imported=packed?{...report,libraryProjectIds:report.libraryProjectIds.slice(1)}:await call('import_paths',{paths:[other.zip],includeReport:true,libraryOnly:true});
      expect(imported.projects).toHaveLength(0);
      expect(imported.libraryProjectIds).toHaveLength(1);
      const preview=await call('shared_map_choices',{ids:[projectId,...imported.libraryProjectIds,projectId]});
      expect(preview.errors).toEqual([]);
      expect(preview.maps.map(m=>m.sha256)).toEqual([sha256,other.sha256]);
      if(packed)for(const m of preview.maps)expect(await call('storage_read_package_credits',{projectId:m.id,expectedSha256:m.sha256})).toContain(m.sha256);
    }
    const request={runtimeId:'openCe',projectId,expectedSha256:sha256,launch:false};
    const destination=await call('check_shared_multiplayer_map',request);
    expect(destination.registrationId).toBe(registration.id);
    expect(destination.executableSha256).toBe(identity.executableSha256);
    const installed=path.join(engine,destination.mccFolder,received.inspection.header.name+'.map');
    const stale=await call('install_shared_multiplayer_map',{...request,expectedDestination:{...destination,mccFolder:'changed'}}).catch(String);
    expect(stale).toContain('content folder changed');
    await expect(fs.stat(installed)).rejects.toMatchObject({code:'ENOENT'});
    await page.reload();
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
    await chooseTool(page,'Online');
    const browse=page.getByRole('button',{name:'Browse games',exact:true});
    if(await browse.isVisible())await browse.click();
    await page.locator('details.compact-invitation').getByText('Shared map',{exact:true}).click({timeout:12000});
    if(batch){
      await page.getByRole('button',{name:'Library campaigns',exact:true}).click();
      const first=page.getByRole('combobox',{name:'Start with',exact:true});
      await expect(first).toHaveValue(projectId);
      const next=page.getByRole('checkbox',{name:/second_watch/});
      if(packed){
        await expect(next).toBeChecked();
        await expect(page.getByLabel('Campaign name',{exact:true})).toHaveValue('Night shift');
        receipt.checks.push('Restored campaign order, title and both map credits after reload');
      }else await next.check();
      const secondId=await first.locator('option').filter({hasText:'second_watch'}).getAttribute('value');
      await first.selectOption(secondId);
      await expect(page.getByRole('checkbox',{name:/spawner_review/})).toBeChecked();
      await first.selectOption(projectId);
      await expect(next).toBeChecked();
      if(process.env.SPARK_CAMPAIGN_ORDER){
        await page.getByLabel('Install as one ordered campaign').check();
        await page.getByLabel('Campaign name',{exact:true}).fill('Night shift');
        await page.getByRole('button',{name:'Move second_watch earlier'}).click();
        await expect(first).toHaveValue(secondId);
        await page.getByRole('button',{name:'Move second_watch later'}).click();
        await expect(first).toHaveValue(projectId);
        if(process.env.SPARK_CAMPAIGN_PACK==='1'){
          await page.getByRole('button',{name:'Create campaign ZIP',exact:true}).click();
          await expect(page.getByText(/Campaign ZIP ready/)).toBeVisible({timeout:60000});
          const output=await page.locator('.compact-invitation code').filter({hasText:/\.zip$/i}).innerText();
          const file=await assertQaOutputPath(path.resolve(output),{reservationBytes:0});
          receipt.campaignZip={file,sha256:hash(await fs.readFile(file))};
          receipt.checks.push('Packed two ordered chapters into one campaign ZIP');
        }
        const install=page.getByRole('button',{name:'Install ordered campaign',exact:true});
        await install.click();
        await expect(page.getByText(/Campaign installed in night_shift/)).toBeVisible({timeout:60000});
        const dir=path.join(engine,destination.mccFolder,'night_shift');
        const meta=JSON.parse(await fs.readFile(path.join(dir,'CampaignInfo.json'),'utf8'));
        const order=await Promise.all(meta.CampaignMaps.map(async file=>JSON.parse(await fs.readFile(path.join(dir,file),'utf8')).ScenarioFile));
        expect(order).toEqual(['spawner_review','second_watch']);
        await install.click();
        await expect(page.getByText(/night_shift already exists/)).toBeVisible({timeout:60000});
        expect(hash(await fs.readFile(path.join(dir,'second_watch.map')))).toBe(other.sha256);
        expect(hash(await fs.readFile(path.join(dir,'spawner_review.map')))).toBe(sha256);
        receipt.checks.push('Ordered campaign, reorder both ways, native metadata, exact caches and conflict preservation');
      }else{
        await page.getByRole('button',{name:'Install 2 chapters',exact:true}).click({timeout:30000});
        await expect(page.getByText(/2 chapters ready\. Campaign installed\. Choose MCC Singleplayer → spawner_review/)).toBeVisible({timeout:60000});
        expect(hash(await fs.readFile(path.join(engine,destination.mccFolder,'second_watch.map')))).toBe(other.sha256);
        receipt.checks.push('Library chapters, revised start, selected content hashes and two-chapter installation');
      }
    }else{
      await page.getByRole('button',{name:'Use open map',exact:true}).click();
      await page.getByRole('button',{name:'Install campaign',exact:true}).click({timeout:30000});
      await expect(page.getByText(/Campaign installed\. Choose MCC Singleplayer/)).toBeVisible({timeout:60000});
    }
    if(!(batch&&process.env.SPARK_CAMPAIGN_ORDER)){
      expect(hash(await fs.readFile(installed))).toBe(sha256);
      expect((await call('install_shared_multiplayer_map',{...request,expectedDestination:destination})).reused).toBe(true);
    }
    receipt.campaignInstall={sha256,zipSha256,installed:batch&&process.env.SPARK_CAMPAIGN_ORDER?path.join(path.dirname(installed),'night_shift',path.basename(installed)):installed};
    console.log('Fresh recipient campaign installed',receipt.campaignInstall);
    receipt.checks.push('MCC campaign ZIP, fresh library, stale destination rejected, Online installation and identical reuse');
  }
  async function joinOffsetSlope(diagonal=false,shape='rectangle'){
      const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
      const pick=name=>workshop.locator('.bsp-source-list').getByRole('button',{name}).click();
      const button=name=>workshop.getByRole('button',{name,exact:true});
      const count=n=>expect(workshop.locator('footer')).toContainText(n+' editable volumes');
      await count(4);
      await pick(/Ramp$/);
      await button('Delete volume').click();
      await count(3);
      await pick(/Room B$/);
      if(!diagonal){
      await button('Clip').click();
      const top=workshop.getByLabel('top orthographic editing view');
      await top.scrollIntoViewIfNeeded();
      const at=async(x,y)=>top.evaluate((svg,[u,v])=>{
        const p=new DOMPoint(u,-v).matrixTransform(svg.getScreenCTM());
        return {x:p.x,y:p.y};
      },[x,y]);
      const from=await at(29,8),to=await at(38,-1);
      await page.mouse.move(from.x,from.y);
      await page.mouse.down();
      await page.mouse.move(to.x,to.y,{steps:6});
      await page.mouse.up();
      await expect(button('Use axis instead')).toBeVisible();
      await workshop.getByLabel('Keep cut pieces').selectOption('both');
      await button('Split volume').click();
      await count(4);
      await page.keyboard.press('Control+z');
      await count(3);
      await page.keyboard.press('Control+y');
      await count(4);
      await pick(/Split 1$/);
      await button('Delete volume').click();
      await count(3);
      }
      await pick(/Corridor$/);
      await button('Delete volume').click();
      await count(2);
      await pick(/Room B$/);
      if(diagonal){
        const y=workshop.getByRole('group',{name:'Position',exact:true}).getByLabel('Y',{exact:true});
        await y.fill('12');await y.press('Tab');
        await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false');
        await expect(y).toHaveValue('12');
      }
      const z=workshop.getByRole('group',{name:'Position',exact:true}).getByLabel('Z',{exact:true});
      await z.fill('-1');await z.press('Tab');
      await expect(z).toHaveValue('-1');
      await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false');
      await pick(/Room A$/);
      const face=workshop.getByLabel('BSP source face',{exact:true});
      await face.selectOption('face-3');
      await workshop.locator('.bsp-seam-tools summary').click();
      await workshop.getByLabel('Join target volume').selectOption('room-b');
      await workshop.getByLabel('Join target face').selectOption('face-5');
      await workshop.getByLabel('Fit passage to shared wall area').check();
      if(shape!=='rectangle')await workshop.getByLabel('Passage shape').selectOption(shape);
      if(diagonal)await workshop.getByLabel('Diagonal passage between wall centers').check();
      await workshop.getByLabel('Slope to the other floor').check();
      await expect(workshop.getByText(diagonal?/Grade 6%/:/Grade 8%/)).toBeVisible();
      await button('Create connecting corridor').click();
      await count(3);
      const footer=workshop.locator('footer');
      await expect(footer).toContainText('2 authored portals');
      await page.keyboard.press('Control+z');
      await count(2);
      await expect(footer).toContainText('0 authored portals');
      await page.keyboard.press('Control+y');
      await count(3);
      await expect(footer).toContainText('2 authored portals');
      console.log('Sloped corridor and two fitted portals restored together');
      await pick(/Corridor 1$/);
      await expect(workshop.getByText('2 fitted portals move with this volume.')).toBeVisible();
      if(diagonal)return;
      for(const [group,value] of [['Scale','1.5'],['Position','1']]){
        const y=workshop.getByRole('group',{name:group,exact:true}).getByLabel('Y',{exact:true});
        await y.fill(value);await y.press('Tab');
        await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy','false');
        await expect(y).toHaveValue(value);
      }
      console.log('Widened both openings and shifted the passage');
    }
  if (process.env.SPARK_SPAWNER === '1') {
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const nativeSpawner=process.env.SPARK_SPAWNER_TAGS;
    const copyCE=process.env.SPARK_COPY_CE==='1';
    const playCopy=copyCE&&process.env.SPARK_SQUAD_PLAY==='1';
    const switchMap=copyCE&&process.env.SPARK_SQUAD_SWITCH_MAP;
    let switchSource,switchImport;
    if(switchMap){
      [switchSource]=await call('import_paths',{paths:[switchMap]});
      expect(switchSource.inspection.sha256).toBe(process.env.SPARK_AUTHORED_CE_DONOR);
    }
    if(playCopy){
      const engine=path.resolve(process.env.SPARK_SQUAD_ENGINE);
      const registration={id:'qa-squad-play',runtimeId:'openCe',root:engine,
        executable:path.join(engine,'forerunner.exe'),dataRoot:engine,version:null,networkVersion:null};
      const expectedExecutableSha256=hash(await fs.readFile(registration.executable));
      expect(expectedExecutableSha256).toBe(process.env.SPARK_QA_EXPECTED_RUNTIME);
      await call('register_runtime',{registration});
      const {executableSha256,dependencySha256,capabilities}=await call('inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256});
      await call('register_runtime',{registration:{...registration,reviewedCompanion:{executableSha256,dependencySha256,capabilities}}});
      const ce=path.dirname(path.dirname(path.resolve(process.env.SPARK_SQUAD_MAP)));
      await call('register_runtime',{registration:{id:'qa-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
      await seedQaPlayer(root,engine,registration.id);
    }
    if(copyCE&&(!nativeSpawner||process.env.SPARK_WORKSHOP_SET!=='1'))throw Error('Campaign copy requires the isolated CE tagset and Workshop rooms.');
    if(process.env.SPARK_CAMPAIGN_LINK)await connectCampaignRuntime(call,
      await assertQaOutputPath(path.resolve(process.env.SPARK_CAMPAIGN_LINK),{reservationBytes:0}));
    const kitSettings=nativeSpawner?{hekDirectory:process.env.SPARK_SPAWNER_KIT,hekFlavor:'h1aEk',
      hekTagsDirectory:await assertQaOutputPath(path.resolve(nativeSpawner),{reservationBytes:0}),invaderDirectory:path.resolve('tools/invader')}:{};
    await call('save_settings',{settings:{...boot.settings,...kitSettings,onboardingCompleted:true,autoBuild:false}});
    await page.reload();
    await page.setViewportSize({width:1600,height:960});
    const gradeWalk=copyCE&&['1','guest'].includes(process.env.SPARK_SQUAD_GRADE);
    const gradeGuest=gradeWalk&&process.env.SPARK_SQUAD_GRADE==='guest';
    const wingWalk=copyCE&&process.env.SPARK_SQUAD_WING==='1';
    const reuse=process.env.SPARK_WORKSHOP_SET==='1';
    if(reuse){
      await createMultiplayerMap(page,'Passage source',copyCE?'haloCustomEdition':'mccSteam');
      await chooseTool(page,'Level editor');
      await page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:'BSP Workshop',exact:true}).click();
      await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();
      const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
      const pick=name=>workshop.locator('.bsp-source-list').getByRole('button',{name}).click();
      await pick(/Corridor$/);
      await workshop.getByLabel('BSP source face',{exact:true}).selectOption('face-3');
      await workshop.getByRole('button',{name:'Fit passage portal',exact:true}).click();
      await workshop.getByRole('button',{name:'Place fitted portal',exact:true}).click();
      await expect(workshop.locator('footer')).toContainText('1 authored portals');
      await pick(/Room A$/);
      const shelf=page.locator('.construction-options');
      await expect(shelf).toBeAttached();
      if(!await shelf.evaluate(el=>el.open))await shelf.locator(':scope > summary').click();
      const picker=shelf.locator('.volume-set-picker');
      await picker.locator(':scope > summary').click();
      await picker.getByLabel('Set name').fill('East wing');
      await picker.getByRole('button',{name:'Select all',exact:true}).click();
      // Keep the unscaled source for the gameplay check. Translation changes
      // the donor while a drop still anchors its saved copy at the same base.
      const readWingSource=async()=>{
        const item=(await call('bootstrap')).entries.find(e=>e.title==='Passage source');
        if(!item)return null;
        const doc=(await call('open_project',{id:item.id})).project.quickForge;
        return doc?.workshop?.portals?.length===1?doc:null;
      };
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>!!(await readWingSource()),{intervals:[250,500,1000]}).toBe(true);
      const before=await readWingSource();
      expect(before.spawns.length).toBeGreaterThan(0);
      const contents=picker.locator('.volume-contents');
      await contents.locator(':scope > summary').click();
      await contents.getByRole('button',{name:'Select inside rooms',exact:true}).click();
      await expect(contents.locator(':scope > summary')).toContainText(/[1-9][0-9]* selected/);
      const distance=picker.getByLabel('Move X',{exact:true});
      await distance.fill('0.25');
      const plan=picker.getByRole('img',{name:'Top view before and after moving'});
      await expect(plan).toBeVisible();
      await expect.poll(()=>plan.evaluate(svg=>{
        const outlines=[...svg.querySelectorAll('path')];
        const box=svg.viewBox.baseVal;
        return {layers:outlines.length,contained:outlines.every(path=>{
          const b=path.getBBox();
          return b.x>=box.x && b.y>=box.y && b.x+b.width<=box.x+box.width && b.y+b.height<=box.y+box.height;
        }),shift:outlines.length>=2?outlines[1].getBBox().x-outlines[0].getBBox().x:0};
      })).toEqual({layers:4,contained:true,shift:0.25});
      await picker.getByRole('button',{name:'Apply to set',exact:true}).click();
      await expect(distance).toHaveValue('0');
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>(await readWingSource())?.workshop.brushes[0].position[0],{intervals:[250,500,1000]})
        .toBeCloseTo(before.workshop.brushes[0].position[0]+.25,4);
      const revised=await readWingSource();
      for(const start of before.spawns){
        const after=revised.spawns.find(s=>s.id===start.id);
        expect(after.position[0]).toBeCloseTo(start.position[0]+.25,4);
        expect(after.position.slice(1)).toEqual(start.position.slice(1));
      }
      expect(revised.workshop.portals[0].points[0][0]).toBeCloseTo(before.workshop.portals[0].points[0][0]+.25,4);
      receipt.checks.push('Workshop set moved with player starts and fitted portal. Saved source read back.');
      await contents.locator(':scope > summary').click();
      await picker.getByLabel('Ramp',{exact:true}).uncheck();
      await expect(picker.locator(':scope > summary')).toContainText('3 selected');
      await expect(picker.getByLabel(/^Portal 1 ·/)).toBeChecked();
      await expect(picker.locator(':scope > .volume-set-items input:checked')).toHaveCount(4);
      await picker.getByRole('button',{name:'Save shapes only',exact:true}).click();
      await expect(shelf.getByRole('button',{name:'East wing · 3',exact:true})).toBeAttached();
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const item=(await call('bootstrap')).entries.find(e=>e.title==='Passage source');
        return item&&(await call('open_project',{id:item.id})).project.quickForge.workshop?.portals.length;
      }).toBe(1);
      await page.reload();
      console.log('Saved three volumes and one portal in the local Asset Library');
    }
    await createMultiplayerMap(page,campaignTitle,nativeSpawner&&!copyCE?'mccSteam':'haloCustomEdition');
    await chooseTool(page,'Level editor');
    const mode=page.getByRole('group',{name:'Geometry authoring mode'});
    await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
    const sloped=process.env.SPARK_WORKSHOP_SLOPE==='1';
    await page.getByRole('button',{name:sloped?'Two rooms + corridor + ramp':'Start with one room',exact:true}).click();
    if(reuse){
      const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
      const shelf=page.locator('.construction-options');
      await expect(shelf).toBeAttached();
      if(!await shelf.evaluate(el=>el.open))await shelf.locator(':scope > summary').click();
      const rotation=shelf.getByLabel('Saved shape rotation',{exact:true});
      await rotation.fill('90');await rotation.press('Tab');
      const shape=shelf.getByRole('button',{name:'East wing · 3',exact:true});
      await shape.scrollIntoViewIfNeeded();
      const top=workshop.getByLabel('top orthographic editing view');
      const pos=await top.evaluate(svg=>{
        const p=new DOMPoint(0,-10).matrixTransform(svg.getScreenCTM());
        const r=svg.getBoundingClientRect();
        return {x:p.x-r.left,y:p.y-r.top};
      });
      await shape.dragTo(top,{targetPosition:pos});
      const count=n=>expect(workshop.locator('footer')).toContainText(n+' editable volumes');
      await count(4);
      await page.keyboard.press('Control+z');await count(1);
      await expect(workshop.locator('footer')).toContainText('0 authored portals');
      await page.keyboard.press('Control+y');await count(4);
      await expect(workshop.locator('footer')).toContainText('1 authored portals');
      console.log('Placed a rotated set in a second project. Undo and Redo preserved its portal.');
      // Undo may leave no volume selected after dropping the wing. Pick
      // the anchor explicitly, then join the existing set without a corridor.
      await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room A 1$/}).click();
      const picker=shelf.locator('.volume-set-picker');
      if(!await picker.evaluate(el=>el.open))await picker.locator(':scope > summary').click();
      await picker.getByRole('button',{name:'Select last drop'}).click();
      await expect(picker.locator(':scope > summary')).toContainText('3 selected');
      await picker.getByRole('button',{name:'Join walls',exact:true}).click();
      await picker.getByLabel('Wall on Room A 1',{exact:true}).selectOption('face-5');
      await picker.getByLabel('Join to',{exact:true}).selectOption({index:1});
      const meeting=picker.getByLabel('Wall to meet',{exact:true});
      await meeting.selectOption('face-4');
      await expect(picker.getByRole('img',{name:'Top view of the joined rooms'})).toBeVisible();
      await picker.getByRole('button',{name:'Join set',exact:true}).click();
      await expect(meeting).toHaveValue('');
      await picker.locator(':scope > summary').click();
      const savedY=async()=>{
        const item=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle);
        if(!item)return undefined;
        const w=(await call('open_project',{id:item.id})).project.quickForge.workshop;
        return w?.portals[0]?.points[0]?.[1]??null;
      };
      for(const [action,y] of [['Control+z',24],['Control+y',27.875]]){
        await page.keyboard.press(action);
        await page.keyboard.press('Control+s');
        await expect.poll(savedY,{intervals:[250,500,1000]}).toBeCloseTo(y,3);
      }
      console.log('Direct wall join moved three volumes and the fitted portal in one edit. Undo, Redo and saved coordinates matched.');
    }
    if(sloped)await joinOffsetSlope();
    if(nativeSpawner){
      const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
      if(!await sources.evaluate(el=>el.open))await sources.locator(':scope > summary').click();
      for(const [label,value] of [['Shader path surface','levels/test/bloodgulch/shaders/cap_metal'],['Halo sky tag','levels/test/bloodgulch/bloodgulch']]){
        if(reuse&&!copyCE&&label==='Shader path surface')continue;
        const field=sources.getByLabel(label,{exact:true});
        await field.fill(value);
        await field.press('Tab');
        await expect(field).toBeEnabled();
      }
      if(wingWalk||gradeWalk){
        const players=sources.getByRole('group',{name:/^Player (?:start )?\d+$/});
        await expect(players).toHaveCount(4);
        for(let i=0;i<4;i++){
          for(const [field,value] of [[players.nth(i).getByLabel('X',{exact:true}),gradeGuest?0:gradeWalk?i-2:.25],
            [players.nth(i).getByLabel('Y',{exact:true}),gradeGuest?[.5,-.5,1.5,-1.5][i]:gradeWalk?1:i-2],
            [sources.getByLabel('Player start '+(i+1)+' facing',{exact:true}),gradeWalk?0:90]]){
            await field.fill(String(value));
            await field.press('Tab');
            await expect(field).toHaveValue(String(value));
          }
        }
      }
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const entry=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle);
        return entry&&(await call('open_project',{id:entry.id})).project.quickForge.skyPath;
      },{timeout:12000}).toBe('levels/test/bloodgulch/bloodgulch');
    }
    await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
    const shelf=page.getByRole('region',{name:'Asset library panel',exact:true});
    const button=shelf.getByRole('button',{name:'AI spawner',exact:true});
    const canvas=page.locator('.forge-viewport canvas').first();
    await expect(canvas).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    const box=await canvas.boundingBox();
    await button.dragTo(canvas,{targetPosition:{x:box.width*.5,y:box.height*.56},timeout:15000});
    await page.getByRole('button',{name:'Switch to Campaign and place',exact:true}).click({timeout:12000});
    const panel=page.getByRole('region',{name:'AI spawner settings'});
    const number=async(label,n)=>{
      const field=panel.getByLabel(label,{exact:true});
      await field.fill(String(n));await field.press('Enter');
      await expect(field).toHaveValue(String(n));
    };
    await expect(panel).toBeVisible();
    await panel.getByLabel('Squad faction').selectOption('covenant');
    await number('Squad amount',3);
    await panel.getByLabel('Random amount').check();
    await number('Minimum enemies',2);
    await panel.getByLabel('Custom health').check();
    const reversePatrol=copyCE&&process.env.SPARK_SQUAD_PASSAGE==='reverse';
    const passage=reversePatrol||copyCE&&process.env.SPARK_SQUAD_PASSAGE==='1';
    const transfer=copyCE&&process.env.SPARK_SQUAD_TRANSFER==='1';
    const arrival=transfer&&process.env.SPARK_SQUAD_ARRIVAL==='1';
    const partial=arrival&&process.env.SPARK_SQUAD_PARTIAL==='1';
    const swap=partial&&process.env.SPARK_SQUAD_LOCAL_WEAPON==='1';
    const expiry=partial&&process.env.SPARK_SQUAD_WALK==='expiry';
    const rowWalk=expiry||partial&&process.env.SPARK_SQUAD_WALK==='row';
    const kitWeapon=rowWalk&&process.env.SPARK_SQUAD_KIT_WEAPON==='1'?'forerunner/be_native/technology_grunt':undefined;
    const regroup=rowWalk||partial&&process.env.SPARK_SQUAD_WALK==='regroup';
    const guestWalk=regroup||partial&&process.env.SPARK_SQUAD_WALK==='guest';
    const beyond=guestWalk||partial&&process.env.SPARK_SQUAD_WALK==='joined';
    const walk=beyond||partial&&process.env.SPARK_SQUAD_WALK==='1';
    let walkArea;
    let playTitle=campaignTitle;
    const reward=copyCE&&process.env.SPARK_SQUAD_REWARD==='1';
    const squadHealth=reward?5:copyCE&&process.env.SPARK_SQUAD_COMBAT==='1'?15:135;
    await number('Spawn health',squadHealth);
    await panel.getByLabel('Spawn weapon').selectOption('weapons/plasma pistol/plasma pistol');
    await panel.getByLabel('Respawn',{exact:true}).check();
    await number('Respawn time',15);
    await panel.getByRole('button',{name:'Add enemy type to squad'}).click();
    await expect(panel.getByLabel('Squad group')).toBeVisible();
    if(nativeSpawner){
      await panel.getByRole('button',{name:'Load kit enemies & weapons'}).click();
      await panel.getByLabel('Enemy type').selectOption('characters/grunt/grunt major plasma pistol',{timeout:45000});
    }else await panel.getByLabel('Enemy type').selectOption({index:1});
    await number('Squad amount',2);
    await panel.locator('strong').first().click();
    const read=async()=>{
      const item=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle);
      return item?(await call('open_project',{id:item.id})).project.quickForge.campaignEncounters:null;
    };
    for(const [key,count] of [['',2],['Control+z',1],['Control+y',2]]){
      if(key)await page.keyboard.press(key);
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>(await read())?.[1]?.count,{timeout:12000}).toBe(count);
    }
    if(reuse){
      const ai=page.locator('.forge-ai-encounters');
      await ai.getByLabel('Campaign encounter',{exact:true}).selectOption({index:1});
      const patrol=ai.locator('.campaign-patrol');
      if(!await patrol.evaluate(el=>el.open))await patrol.locator(':scope > summary').click();
      await patrol.getByRole('button',{name:'Draw patrol on map'}).click();
      const floor=async x=>{
        const rect=await canvas.boundingBox();
        await canvas.click({position:{x:rect.width*x,y:rect.height*.56}});
      };
      await floor(.46);
      await expect(patrol.locator(':scope > summary')).toContainText('1 point');
      await floor(.54);
      await expect(patrol.locator(':scope > summary')).toContainText('2 points');
      await page.getByRole('button',{name:'Done placing',exact:true}).click();
      await patrol.getByRole('button',{name:'Start on patrol loop'}).click();
      await expect(ai.getByLabel('Campaign initial AI state')).toHaveValue('moving_loop');
      const combat=ai.locator('.campaign-combat');
      if(!await combat.evaluate(el=>el.open))await combat.locator(':scope > summary').click();
      await combat.getByRole('button',{name:/Place firing positions/}).click();
      await floor(.43);
      await expect(combat.locator(':scope > summary')).toContainText('3');
      await page.keyboard.press('Escape');
      for(const [key,count] of [['',3],['Control+z',0],['Control+y',3]]){
        if(key)await page.keyboard.press(key);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>{
          const squad=(await read())?.[1];
          if(squad?.behavior?.initialState!=='moving_loop'||squad?.patrol?.points?.length!==2)return -1;
          return squad.combat?.points?.length??0;
        },{timeout:12000}).toBe(count);
      }
      receipt.checks.push('Map-drawn patrol loop and firing positions, Undo, Redo, Save and campaign source readback');
    }
    const [first,second]=await read();
    expect(first.spawner).toMatchObject({minimum:2,health:squadHealth,weapon:'weapons/plasma pistol/plasma pistol',respawnSeconds:15});
    expect(first.team).toBe('covenant');expect(second.team).toBe('covenant');
    expect(second.spawner.group).toBe(first.spawner.group);
    expect(first.actorPath).not.toBe(second.actorPath);
    if(nativeSpawner)expect(second.actorPath).toBe('characters/grunt/grunt major plasma pistol');
    expect(first.starts).toHaveLength(3);
    expect(second.starts).toHaveLength(2);
    if(process.env.SPARK_DRAFT_RECOVERY==='1'){
      await openDrawer(page,'SparkLink');
      const studio=page.locator('.studio-panel');
      await expect(studio).toBeVisible();
      if(!await studio.evaluate(el=>el.open))await studio.locator(':scope > summary').click();
      await studio.getByRole('button',{name:'Export local draft',exact:true}).click();
      const output=studio.getByRole('status').locator('code');
      await expect(output).toBeVisible({timeout:15000});
      const file=await assertQaOutputPath(path.resolve(await output.textContent()),{reservationBytes:0});
      const draft=JSON.parse(await fs.readFile(file,'utf8'));
      expect(draft.document.campaignEncounters[1].count).toBe(2);
      const check=async(key,count)=>{
        if(key)await page.keyboard.press(key);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await read())?.[1]?.count,{timeout:12000}).toBe(count);
      };
      await check('Control+z',1);
      const input=studio.getByLabel('SparkLink draft file');
      const restore=studio.getByRole('button',{name:'Restore locally',exact:true});
      await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
      await expect(studio.getByText(/Choose a SparkLink draft exported/)).toBeVisible();
      await expect(restore).toHaveCount(0);
      await input.setInputFiles(file);
      await expect(restore).toBeEnabled();
      await studio.getByText(/Preview changes/).click();
      await expect(studio.getByText(/AI squad · .* · Amount/).first()).toBeVisible();
      await check('Control+y',2);
      await expect(restore).toBeDisabled();
      await check('Control+z',1);
      await input.setInputFiles(file);
      await expect(restore).toBeEnabled();
      await restore.click();
      await expect(studio.getByText(/Restored locally/)).toBeVisible();
      await check('',2);
      await check('Control+z',1);
      await check('Control+y',2);
      await page.getByRole('button',{name:'Close SparkLink',exact:true}).click();
      expect(await read()).toEqual([first,second]);
      receipt.checks.push('SparkLink local draft export, invalid and stale recovery refusal, preview, restore, Undo, Redo and saved squad readback');
      console.log('SparkLink draft restored',hash(await fs.readFile(file)));
    }
    if(process.env.SPARK_CLICK_SPAWNER==='1'){
      await page.locator('.forge-inspector').getByRole('button',{name:'Properties',exact:true}).click();
      await expect(panel).toBeHidden();
      const bounds=await canvas.boundingBox();
      await page.mouse.click(bounds.x+bounds.width*.78,bounds.y+bounds.height*.65);
      await page.waitForTimeout(360);
      const image=await canvas.screenshot();
      const candidates=await page.evaluate(async bytes=>{
        const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
        const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
        ctx.drawImage(bitmap,0,0);
        const {data,width,height}=ctx.getImageData(0,0,bitmap.width,bitmap.height);
        bitmap.close();
        const mask=new Set(), points=[];
        for(let i=0;i<data.length;i+=4)if(data[i+1]>135&&data[i+1]>data[i+2]+3&&data[i+2]>data[i]+13)mask.add(i/4);
        for(const seed of mask){
          const pending=[seed];let x=0,y=0,n=0;
          while(pending.length){
            const k=pending.pop();if(!mask.delete(k))continue;
            n++;x+=k%width;y+=Math.floor(k/width);pending.push(k+1,k-1,k+width,k-width);
          }
          if(n>2)points.push({x:x/n/width,y:y/n/height,n});
        }
        return points.filter(p=>p.y>.1&&p.y<.93&&p.x>.1&&p.x<.9).sort((a,b)=>b.n-a.n).slice(0,12);
      },[...image]);
      console.log('Visible AI marker candidates',candidates);
      for(const point of candidates){
        const b=await canvas.boundingBox();
        await page.mouse.click(b.x+point.x*b.width,b.y+point.y*b.height);
        await page.waitForTimeout(300);
        console.log('Marker click',await page.locator('.selection-details-header').first().innerText({timeout:1500}).catch(()=>''));
        if(await panel.getByLabel('Spawn health').isVisible())break;
      }
      await expect(panel.getByLabel('Spawn health')).toHaveValue(String(squadHealth));
      await expect(panel.getByLabel('Respawn time')).toHaveValue('15');
      console.log('Viewport click restored correct AI group');
    }
    if(reuse&&(!nativeSpawner||copyCE)){
      await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
      const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
      await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).click();
      const options=page.locator('.construction-options');
      const picker=options.locator('.volume-set-picker');
      const contents=picker.locator('.volume-contents');
      for(const section of [options,picker]){
        if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click();
      }
      await picker.getByRole('button',{name:copyCE?'Select all':'Clear',exact:true}).click();
      await expect(picker.locator(':scope > summary')).toContainText(copyCE?'4 selected':'1 selected');
      if(!await contents.evaluate(el=>el.open))await contents.locator(':scope > summary').click();
      await contents.getByRole('button',{name:/^Include spawner/}).click();
      await expect(contents.locator(':scope > summary')).toContainText('10 selected');
      if(!copyCE){
        await picker.getByRole('button',{name:'Select all',exact:true}).click();
        await expect(picker.locator(':scope > summary')).toContainText('4 selected');
        await expect(picker.getByText(/^Kept your gameplay items/)).toBeVisible();
      }
      await expect(contents.locator(':scope > summary')).toContainText('10 selected');
      // The base room spans -8..8. Overlap its twin by 1/8 so the native shell joins.
      // Leave a four-unit gap for the separate fitted passage test.
      const offset=passage||gradeWalk?20:15.875;
      if(gradeWalk)await picker.getByLabel('Lift Z',{exact:true}).fill('1');
      if(gradeWalk||passage||copyCE&&commit==='7deb8d8a544a34a664e2e7fd5613dabd82622a9e'){
        await picker.getByLabel('Move X',{exact:true}).fill(String(offset));
      }else{
        await picker.getByRole('button',{name:'Join walls',exact:true}).click();
        await picker.getByLabel('Wall on Room 1',{exact:true}).selectOption('face-5');
        await picker.getByLabel('Join to',{exact:true}).selectOption({label:'Room 1 · original (copy only)'});
        await picker.getByLabel('Wall to meet',{exact:true}).selectOption('face-3');
        await expect(picker.getByRole('button',{name:'Join set',exact:true})).toBeDisabled();
        await expect(picker.getByText(/Centered opening up to 12 units wide/)).toBeVisible();
      }
      await picker.getByRole('button',{name:'Copy set here',exact:true}).click();
      await expect(workshop.locator('footer')).toContainText('2 authored portals');
      for(const [key,count] of [['',4],['Control+z',2],['Control+y',4]]){
        if(key)await page.keyboard.press(key);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await read())?.length,{timeout:12000}).toBe(count);
      }
      const saved=await read();
      expect(saved.slice(0,2)).toEqual([first,second]);
      expect(saved[2].spawner.group).not.toBe(first.spawner.group);
      expect(saved[3].spawner.group).toBe(saved[2].spawner.group);
      for(const [index,source] of [first,second].entries()){
        const copy=saved[index+2];
        expect(copy.actorPath).toBe(source.actorPath);
        expect(copy.spawner).toEqual({...source.spawner,group:saved[2].spawner.group});
        const positions=e=>[...e.starts,...e.patrol?.points??[],...e.combat?.points??[]].map(p=>p.position);
        const before=positions(source),after=positions(copy);
        expect(after.length).toBe(before.length);
        before.forEach(([x,y,z],i)=>{
          expect(after[i][0]).toBeCloseTo(x+offset,4);
          expect(after[i][1]).toBeCloseTo(y,4);
          expect(after[i][2]).toBeCloseTo(z+(gradeWalk?1:0),4);
        });
      }
      const id=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle).id;
      if(gradeWalk){
        const source=async()=> (await call('open_project',{id})).project.quickForge.workshop;
        const {brushes}=await source();
        const start=brushes.find(b=>b.name==='Room 1');
        const end=brushes.find(b=>b.position.every((v,i)=>Math.abs(v-start.position[i]-[20,0,1][i])<.001));
        expect(end).toBeTruthy();
        await picker.locator(':scope > summary').click();
        await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).click();
        await workshop.getByLabel('BSP source face',{exact:true}).selectOption('face-3');
        const seams=workshop.locator('.bsp-seam-tools');
        if(!await seams.evaluate(el=>el.open))await seams.locator(':scope > summary').click();
        await seams.getByLabel('Join target volume').selectOption(end.id);
        await seams.getByLabel('Join target face').selectOption('face-5');
        await seams.getByLabel('Fit passage to shared wall area').check();
        await seams.getByLabel('Slope to the other floor').check();
        await seams.getByRole('button',{name:'Create connecting corridor',exact:true}).click({timeout:8000});
        for(const key of ['', 'Control+z','Control+y']){
          if(key)await page.keyboard.press(key);
          await expect(workshop.locator('footer')).toContainText((key==='Control+z'?2:4)+' authored portals');
        }
        await page.keyboard.press('Control+s');
        await expect.poll(async()=> (await source()).portals.length).toBe(4);
        console.log('Grade portals',JSON.stringify((await source()).portals.slice(-2).map(p=>p.points)));
      }
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(page,'Level editor');
      await mode.getByRole('button',{name:'AI encounters',exact:true}).click();
      await expect(page.locator('.forge-ai-encounters').getByLabel('Campaign encounter',{exact:true}).locator('option')).toHaveCount(4);
      expect(await read()).toEqual(saved);
      receipt.checks.push('Mixed spawner and connected rooms copied together, independent group, patrol and firing positions, Undo, Redo, Save and reopen');
    }
    if(copyCE){
      const retry=process.env.SPARK_SQUAD_RETRY==='1';
      async function addCampaignArea(inspector,walkIn=false,centerX){
        const logic=inspector.locator(".forge-logic-events");
        if(!await logic.evaluate(el=>el.open))await logic.locator(":scope > summary").click({timeout:8000});
        const far=walkIn&&beyond;
        await logic.getByRole('button',{name:'Add trigger volume'}).click({timeout:8000});
        for(const [label,value] of [['Position X',centerX??(far?'13':'0')],['Position Y','0'],['Position Z','1'],['Trigger width',far?'6':walkIn?'4':'11'],['Trigger depth',far?'8':walkIn?'4':'9']]){
          const field=inspector.getByLabel(label,{exact:true});
          await field.fill(value,{timeout:8000});await field.press('Tab');
          await expect(field).toHaveValue(value);
        }
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click({timeout:8000});
      }
      async function campaignDestination(title){
        await chooseTool(page,'Map library');
        await createMultiplayerMap(page,title,'haloCustomEdition');
        await chooseTool(page,'Level editor');
        const destination=(await call('bootstrap')).entries.find(e=>e.title===title).id;
        const current=async()=>(await call('open_project',{id:destination})).project.quickForge;
        await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click({timeout:8000});
        await page.getByRole('button',{name:'Start with one room',exact:true}).click({timeout:8000});
        const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
        await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).click({timeout:8000});
        const options=page.locator('.construction-options:visible');
        const picker=options.locator('.volume-set-picker');
        for(const section of [options,picker])if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click({timeout:8000});
        await picker.getByRole('button',{name:'Select all',exact:true}).click({timeout:8000});
        await picker.getByLabel('Move X',{exact:true}).fill('15.875',{timeout:8000});
        await picker.getByRole('button',{name:'Copy set here',exact:true}).click({timeout:8000});
        const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
        if(!await sources.evaluate(el=>el.open))await sources.locator(':scope > summary').click({timeout:8000});
        for(const [label,value] of [['Shader path surface','levels/test/bloodgulch/shaders/cap_metal'],['Halo sky tag','levels/test/bloodgulch/bloodgulch']]){
          const field=sources.getByLabel(label,{exact:true});
          await field.fill(value,{timeout:8000});await field.press('Tab');
        }
        if(beyond&&!rowWalk){
          const players=sources.getByRole('group',{name:/^Player (?:start )?\d+$/});
          await expect(players).toHaveCount(4);
          // Give each player a clear path past a stationary teammate.
          const starts=guestWalk?[[1,-3],[1,3],[1,-1],[1,1]]:[[1,-1],[1,1],[3,-1],[3,1]];
          for(const [i,[x,y]] of starts.entries()){
            const facing=sources.getByLabel('Player start '+(i+1)+' facing',{exact:true});
            for(const [input,n] of [[facing,0],[players.nth(i).getByLabel('X',{exact:true}),x],[players.nth(i).getByLabel('Y',{exact:true}),y]]){
              await input.fill(String(n),{timeout:8000});
              await input.press('Tab');
              await expect(input).toHaveValue(String(n));
            }
          }
        }
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
        const properties=page.locator('.forge-inspector:visible');
        await properties.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        await properties.getByLabel('QuickForge game mode').selectOption('campaign',{timeout:8000});
        await properties.getByLabel('Use campaign starting loadout',{exact:true}).check({timeout:8000});
        await page.keyboard.press('Control+s');
        await expect.poll(async()=> (await current()).gameMode,{timeout:12000}).toBe('campaign');
        return {destination,current,properties,sources,workshop};
      }
      async function openTransfer(properties,originId){
        await mode.getByRole('button',{name:'AI encounters',exact:true}).click({timeout:8000});
        const bring=properties.locator('details').filter({has:page.getByText('Bring a squad or fight from another campaign',{exact:true})}).last();
        await bring.locator(':scope > summary').click({timeout:8000});
        await bring.getByLabel('Source campaign').selectOption(originId,{timeout:8000});
        return bring;
      }
      let single;
      if(process.env.SPARK_SQUAD_SINGLE==='1'){
        const originId=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle).id;
        const original=await read();
        playTitle='Armed patrol';
        const {destination,current,properties}=await campaignDestination(playTitle);
        const bring=await openTransfer(properties,originId);
        await bring.getByRole('combobox',{name:/^Squad type/}).selectOption(first.name,{timeout:8000});
        await bring.getByLabel('Include other types in this squad').uncheck({timeout:8000});
        await bring.getByRole('button',{name:'Check destination tags',exact:true}).click({timeout:8000});
        await expect(bring.getByText(/^([1-9]\d*)\/\1 files found by name\.$/)).toBeVisible({timeout:30000});
        const weaponChoice=bring.getByRole('combobox',{name:/^Weapon ·/});
        const choices=await weaponChoice.locator('option').evaluateAll(opts=>opts.map(o=>o.value));
        console.log('Available weapons',choices);
        single={actorPath:second.actorPath,weapon:'weapons/pistol/pistol'};
        expect(choices).toContain(single.weapon);
        expect(first.actorPath).not.toBe(single.actorPath);
        await bring.getByRole('combobox',{name:/^Enemy ·/}).selectOption(single.actorPath,{timeout:8000});
        await weaponChoice.selectOption(single.weapon,{timeout:8000});
        await expect(bring.getByLabel(/My destination kit contains these tags/)).toHaveCount(0);
        await bring.getByRole('button',{name:'Place squad',exact:true}).click({timeout:8000});
        const rect=await canvas.boundingBox();
        await canvas.click({position:{x:rect.width*.5,y:rect.height*.56},timeout:8000});
        await expect(properties.getByLabel('Campaign encounter',{exact:true}).locator('option')).toHaveCount(1);
        await page.evaluate(()=>document.activeElement?.blur());
        for(const [key,count] of [['Control+z',0],['Control+y',1]]){
          await page.keyboard.press(key);
          await page.keyboard.press('Control+s');
          await expect.poll(async()=> (await current()).campaignEncounters?.length??0,{timeout:10000}).toBe(count);
        }
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+destination+'"]').click({timeout:8000});
        await chooseTool(page,'Level editor');
        const copy=await current();
        expect(copy.placements).toHaveLength(0);
        expect(copy.campaignEncounters[0]).toMatchObject({startActive:true,actorPath:single.actorPath,spawner:{weapon:single.weapon,health:squadHealth}});
        expect(await read()).toEqual(original);
        console.log('Standalone squad reopened',single);
      }
      let supply;
      if(retry||reward){
        const squads=await read();
        const selector=page.locator('.forge-ai-encounters').getByLabel('Campaign encounter',{exact:true});
        for(const squad of squads){
          await selector.selectOption(squad.name);
          if(squad.spawner?.respawnSeconds)await panel.getByLabel('Respawn',{exact:true}).uncheck();
          if(squad.spawner?.minimum)await panel.getByLabel('Random amount').uncheck();
          // Keep the timed wave alive under automatic fire through the deadline.
          if(expiry&&squad===squads[2])await number('Spawn health',10000);
          // Item ownership is sampled every 30 ticks. The original five-health
          // actors spawned at 33 and died between the 30 and 60 tick samples.
          if(kitWeapon&&squad===squads[0])await number('Spawn health',60);
          if(kitWeapon&&squad===squads[2])await number('Spawn health',350);
          if(reward&&squad!==squads[0]&&squad!==squads[2])await panel.getByLabel('Create actors when the map starts').uncheck({timeout:8000});
        }
        const id=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle).id;
        const savedDoc=async()=>(await call('open_project',{id})).project.quickForge;
        async function placeSupply(readMap,equipment){
          await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits',{timeout:8000});
          const filter=shelf.getByRole('button',{name:'Build folder only',exact:true});
          if(await filter.isVisible()&&await filter.getAttribute('aria-pressed')!=='true')await filter.click({timeout:8000});
          const kitPath=equipment?'powerups/pistol ammo/pistol ammo.equipment':'weapons/pistol/pistol.weapon';
          await fs.access(path.join(nativeSpawner,kitPath));
          await shelf.getByLabel('Search loaded assets').fill(kitPath,{timeout:8000});
          const rect=await canvas.boundingBox();
          const asset=shelf.getByRole('button',{name:equipment?/\.equipment.*Drag to place/:/pistol\.weapon.*Drag to place/}).first();
          await asset.dragTo(canvas,{targetPosition:{x:rect.width*.44,y:rect.height*.59},timeout:20000});
          await expect(page.getByText(/^Placed a tag reference\./).first()).toBeVisible({timeout:8000});
          await page.keyboard.press('Control+s');
          await expect.poll(async()=> (await readMap()).placements?.length,{timeout:12000}).toBe(1);
          const [supply]=(await readMap()).placements;
          expect(supply).toMatchObject({tagClass:equipment?'eqip':'weap',tagPath:kitPath.slice(0,kitPath.lastIndexOf('.'))});
          return supply;
        }
        if(reward){
          await selector.selectOption(squads[0].name);
          await number('Squad amount',1);
          await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
          supply=await placeSupply(savedDoc,transfer);
          console.log('Fight reward placed',supply.position);
          const inspector=page.locator('.forge-inspector:visible');
          await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
          const logic=inspector.locator('.forge-logic-events');
          if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click({timeout:8000});
          if(arrival)await addCampaignArea(inspector);
          const setup=logic.locator('details').filter({has:page.getByText('Build a combat objective',{exact:true})}).last();
          await setup.getByText('Build a combat objective',{exact:true}).click({timeout:8000});
          if(partial){
            await setup.getByRole('combobox',{name:'First group',exact:true}).selectOption(squads[1].name,{timeout:8000});
            await setup.getByLabel('First objective').fill('Source only patrol.',{timeout:8000});
            await setup.getByRole('combobox',{name:'Second group',exact:true}).selectOption(squads[0].name,{timeout:8000});
            await setup.getByLabel('Second objective').fill('Clear the entrance for supplies.',{timeout:8000});
            await setup.getByRole('button',{name:'Add reinforcement stage'}).click({timeout:8000});
            await setup.getByRole('combobox',{name:'Stage 3 group',exact:true}).selectOption(squads[2].name,{timeout:8000});
            await setup.getByLabel('Stage 3 objective').fill('Clear the next room.',{timeout:8000});
            const prizes=setup.locator('details').filter({has:page.getByText(/^Supplies after fight 2/)}).last();
            await prizes.locator(':scope > summary').click({timeout:8000});
            await prizes.getByLabel('Add pickup').selectOption(supply.id,{timeout:8000});
          }else{
          await setup.getByRole('combobox',{name:'First group',exact:true}).selectOption(squads[0].name,{timeout:8000});
          await setup.getByLabel('First objective').fill(transfer?'Clear the entrance for supplies.':'Clear the entrance for a pistol.',{timeout:8000});
          await setup.getByText(/^Supplies after fight 1/).click({timeout:8000});
          await setup.getByLabel('Add pickup').selectOption(supply.id,{timeout:8000});
          await setup.getByRole('combobox',{name:'Second group',exact:true}).selectOption(squads[2].name,{timeout:8000});
          await setup.getByLabel('Second objective').fill('Clear the next room.',{timeout:8000});
          }
          if(arrival){
            await setup.getByLabel(partial?'Before fight 3':'Before fight 2').selectOption({index:1},{timeout:8000});
            await setup.getByLabel('Travel objective').fill('Regroup at the entry.',{timeout:8000});
          }
          await setup.getByLabel('Mission outcome').selectOption('save',{timeout:8000});
          await setup.getByRole('button',{name:'Add combat sequence'}).click({timeout:8000});
          const step=logic.getByLabel(partial?'Sequence step 8':'Sequence step 4',{exact:true});
          await expect(step).toHaveValue('releaseSupplies');
          await page.evaluate(()=>document.activeElement?.blur());
          await page.keyboard.press('Control+z');
          await expect(step).toHaveCount(0);
          await page.keyboard.press('Control+y');
          await expect(step).toHaveValue('releaseSupplies');
        }else await authorRetry(squads[0].name,squads.length);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=> (await savedDoc()).logic?.rules?.length,{timeout:12000}).toBe(1);
        expect((await read()).every(e=>!e.startActive)).toBe(true);
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+id+'"]').click();
        await chooseTool(page,'Level editor');
        const doc=(await call('open_project',{id})).project.quickForge;
        if(reward){
          expect(doc.placements).toEqual([supply]);
          expect(doc.campaignEncounters[0].starts).toHaveLength(1);
          expect(doc.logic.rules[0].actions).toMatchObject([
            ...(partial?[{kind:'objective',text:'Source only patrol.'},{kind:'aiPlace',encounterName:squads[1].name},{kind:'waitForEncounterClear',encounterName:squads[1].name},{kind:'saveAndWait'}]:[]),
            {kind:'objective'},{kind:'aiPlace',encounterName:squads[0].name},{kind:'waitForEncounterClear',encounterName:squads[0].name},
            {kind:'releaseSupplies',targetId:supply.id},
            ...(arrival?[{kind:'objective',text:'Regroup at the entry.'},{kind:'waitForArea',triggerId:doc.logic.triggers[0].id}]:[]),
            {kind:'saveAndWait'},
            {kind:'objective'},{kind:'aiPlace',encounterName:squads[2].name},{kind:'waitForEncounterClear',encounterName:squads[2].name},{kind:'saveAndWait'},
          ]);
          console.log('Reopened campaign with supply',supply.id);
          let entrance;
          if(transfer){
            const originId=id;
            const title='Supply passage';
            const {destination,current,properties,sources,workshop}=await campaignDestination(title);
            if(rowWalk){
              const before=(await current()).spawns;
              expect(before).toHaveLength(4);
              await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click({timeout:8000});
              await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).click({timeout:8000});
              if(!await sources.evaluate(el=>el.open))await sources.locator(':scope > summary').click({timeout:8000});
              const row=sources.getByRole('group',{name:/^Co-op starts/});
              await row.getByRole('combobox',{name:'Starts'}).selectOption('4',{timeout:8000});
              await row.getByRole('button',{name:'Line up co-op starts'}).click({timeout:8000});
              const aligned=before.map((start,i)=>({...start,position:[0,2*i-3,.1],facing:0}));
              const savedStarts=async()=> (await current()).spawns;
              await expect(sources.getByRole('group',{name:'Player start 1',exact:true}).getByLabel('X',{exact:true})).toHaveValue('0',{timeout:12000});
              await page.keyboard.press('Control+s');
              await expect.poll(savedStarts,{timeout:12000}).toEqual(aligned);
              await page.evaluate(()=>document.activeElement?.blur());
              for(const [key,expected] of [['Control+z',before],['Control+y',aligned]]){
                await page.keyboard.press(key);
                await page.keyboard.press('Control+s');
                await expect.poll(savedStarts,{timeout:12000}).toEqual(expected);
              }
              await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
              await properties.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
            }
            if(partial){
              await addCampaignArea(properties,walk);
              await page.keyboard.press('Control+s');
              await expect.poll(async()=> (await current()).logic?.triggers?.length,{timeout:10000}).toBe(1);
              entrance=(await current()).logic.triggers[0];
            }
            const localWeapon=swap?await placeSupply(current,false):undefined;
            const bring=await openTransfer(properties,originId);
            await bring.getByLabel('What to bring').selectOption(doc.logic.rules[0].id,{timeout:8000});
            await expect(bring.getByLabel('Last stage')).toHaveValue(partial?'2':'1');
            if(partial){
              await bring.getByLabel('First stage').selectOption('1',{timeout:8000});
              if(regroup)await bring.getByRole('combobox',{name:/^Travel area ·/}).selectOption(entrance.id,{timeout:8000});
              else await bring.getByLabel('Start fight').selectOption(entrance.id,{timeout:8000});
              if(rowWalk){
                await bring.getByText('Objectives, time limits & ending',{exact:true}).click({timeout:8000});
                await bring.getByLabel('Directions before fight 2').fill('Cross into the east room.',{timeout:8000});
                await bring.getByLabel('Fight 2 objective',{exact:true}).fill('Secure the east room.',{timeout:8000});
                await bring.getByLabel('Fight 2 time limit (seconds)').fill(expiry?'2':'45',{timeout:8000});
              }
              if(localWeapon)await bring.getByRole('combobox',{name:/^Reward ·/}).selectOption(localWeapon.id,{timeout:8000});
            }
            const confirm=bring.getByLabel(/My destination kit contains these tags/);
            await bring.getByRole('button',{name:'Check destination tags',exact:true}).click({timeout:8000});
            await expect(bring.getByText(/^([1-9]\d*)\/\1 files found by name\.$/)).toBeVisible({timeout:30000});
            if(partial){
              const enemy=bring.getByRole('combobox',{name:/^Enemy ·/});
              await enemy.selectOption(squads[1].actorPath,{timeout:8000});
              await expect(enemy).toHaveValue(squads[1].actorPath);
              if(kitWeapon){
                const weapon=bring.getByRole('combobox',{name:/^Weapon ·/});
                await expect(weapon).toHaveCount(1);
                await weapon.selectOption(kitWeapon,{timeout:8000});
                await expect(weapon).toHaveValue(kitWeapon);
                await expect(enemy).toHaveValue(squads[1].actorPath);
                console.log('Chose destination enemy and weapon',squads[1].actorPath,kitWeapon);
              }
            }
            if(!kitWeapon||await confirm.count())await confirm.check({timeout:8000});
            await bring.getByRole('button',{name:'Place fight',exact:true}).click({timeout:8000});
            const rect=await canvas.boundingBox();
            await canvas.click({position:{x:rect.width*.5,y:rect.height*.56},timeout:8000});
            const groups=properties.getByLabel('Campaign encounter',{exact:true}).locator('option');
            await expect(groups).toHaveCount(2,{timeout:10000});
            await page.evaluate(()=>document.activeElement?.blur());
            for(const [key,n] of [['Control+z',0],['Control+y',2]]){
              await page.keyboard.press(key);
              await page.keyboard.press('Control+s');
              await expect.poll(async()=> (await current()).campaignEncounters?.length??0,{timeout:10000}).toBe(n);
              const snapshot=await current();
              expect(snapshot.placements.length).toBe(n||swap?1:0);
              if(localWeapon)expect(snapshot.placements[0]).toMatchObject({id:localWeapon.id,position:localWeapon.position,tagPath:localWeapon.tagPath});
              expect(snapshot.logic?.rules?.length??0).toBe(n?1:0);
            }
            await chooseTool(page,'Map library');
            await page.locator('.map-card[data-project-id="'+destination+'"]').click({timeout:8000});
            await chooseTool(page,'Level editor');
            const copy=await current();
            expect((await call('open_project',{id:originId})).project.quickForge).toEqual(doc);
            const prize=copy.placements[0];
            expect(prize.id).not.toBe(supply.id);
            expect(prize.tagPath).toBe((localWeapon??supply).tagPath);
            if(localWeapon)expect(prize.id).toBe(localWeapon.id);
            const [a,b]=copy.campaignEncounters;
            const steps=copy.logic.rules[0].actions;
            if(rowWalk){
              expect(steps.map(s=>s.kind)).toEqual(['objective','aiPlace','waitForEncounterClear','releaseSupplies','objective','waitForArea','objective','timedEncounter','saveAndWait']);
              expect(steps[4].text).toBe('Cross into the east room.');
              expect(steps[6].text).toBe('Secure the east room.');
              expect(steps[7].seconds).toBe(expiry?2:45);
            }else expect(steps.map(s=>s.kind)).toEqual(doc.logic.rules[0].actions.slice(partial?4:0).map(s=>s.kind));
            if(partial){
              expect(copy.logic.rules[0].event).toMatchObject(regroup?{kind:'timer',seconds:1}:{kind:'enter',triggerId:entrance.id});
              if(walk){
                walkArea=copy.logic.triggers.find(t=>t.id===entrance.id);
                expect(walkArea).toMatchObject({position:[beyond?13:0,0,1],rotation:[0,0,0]});
                expect(walkArea.dimensions.slice(0,2)).toEqual(beyond?[6,8]:[4,4]);
                if(rowWalk)expect(copy.spawns.map(s=>s.position)).toEqual([[0,-3,.1],[0,-1,.1],[0,1,.1],[0,3,.1]]);
                console.log('Walk-in starts',JSON.stringify(copy.spawns.map(s=>s.position)));
              }
              expect(steps[0].text).toBe('Clear the entrance for supplies.');
              expect(a.actorPath).toBe(squads[1].actorPath);
              expect(b.actorPath).toBe(squads[1].actorPath);
              expect(a.actorPath).not.toBe(squads[0].actorPath);
            }
            if(expiry)expect(b.spawner.health).toBe(10000);
            if(kitWeapon){
              expect([a.spawner.weapon,b.spawner.weapon]).toEqual([kitWeapon,kitWeapon]);
              expect([a.spawner.health,b.spawner.health]).toEqual([60,350]);
              expect([0,2].map(i=>doc.campaignEncounters[i].spawner.weapon)).toEqual(Array(2).fill('weapons/plasma pistol/plasma pistol'));
            }
            expect(steps[3].targetId).toBe(prize.id);
            expect(steps[1].encounterName).toBe(a.name);
            expect(steps[rowWalk?7:arrival?8:6].encounterName).toBe(b.name);
            if(regroup){
              expect(copy.logic.triggers).toEqual([entrance]);
              expect(steps[5]).toMatchObject({kind:'waitForArea',triggerId:entrance.id});
            }else if(arrival){
              expect(copy.logic.triggers).toHaveLength(partial?2:1);
              const area=copy.logic.triggers.find(t=>t.id!==entrance?.id);
              expect(area.id).not.toBe(doc.logic.triggers[0].id);
              expect(steps[5].triggerId).toBe(area.id);
              for(let i=0;i<3;i++)expect(area.position[i]-a.starts[0].position[i]).toBeCloseTo(doc.logic.triggers[0].position[i]-doc.campaignEncounters[0].starts[0].position[i],3);
            }
            if(!swap)for(let i=0;i<3;i++)expect(prize.position[i]-a.starts[0].position[i]).toBeCloseTo(supply.position[i]-doc.campaignEncounters[0].starts[0].position[i],3);
            if(kitWeapon){
              // Revise the imported timer rather than relying on the host to
              // survive a long fight to reach the first inventory sample.
              await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
              const inspector=page.locator('.forge-inspector:visible');
              await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
              const rules=inspector.locator('.forge-logic-events');
              if(!await rules.evaluate(el=>el.open))await rules.locator(':scope > summary').click();
              const filter=rules.getByLabel('Show sequences');
              if(await filter.count())await filter.selectOption('all');
              const delay=rules.getByLabel('Logic timer seconds',{exact:true});
              await delay.fill('0.75',{timeout:8000});await delay.press('Tab');
              await page.keyboard.press('Control+s');
              await expect.poll(async()=>(await current()).logic.rules[0].event.seconds).toBe(.75);
              await page.reload();await chooseTool(page,'Map library');
              await page.locator('.map-card[data-project-id="'+destination+'"]').click();
              await chooseTool(page,'Level editor');
              const revised=await current();
              expect(revised.logic.rules[0].event).toEqual({kind:'timer',seconds:.75});
              expect(revised.logic.rules[0].actions).toEqual(steps);
              expect(revised.campaignEncounters).toEqual(copy.campaignEncounters);
              expect((await call('open_project',{id:originId})).project.quickForge).toEqual(doc);
            }
            console.log('Transferred independent reward and two stages',prize.position);
            supply=prize;
            playTitle=title;
          }
        }else{
          const timed=doc.logic.rules[0].actions[1];
          expect(timed).toMatchObject({kind:'timedEncounter',seconds:2});
          expect([timed.encounterName,...timed.additionalGroups].sort()).toEqual(squads.map(e=>e.name).sort());
        }
      }
      const crossing=process.env.SPARK_SQUAD_CROSSING==='1';
      const alliedPatrol=passage&&process.env.SPARK_SQUAD_PATROL==='allied';
      const marinePatrol=alliedPatrol||passage&&process.env.SPARK_SQUAD_PATROL==='marines';
      const marineActor='characters/marine_armored/marine_armored assault rifle';
      if(gradeGuest){
        // Keep the same spawners, but isolate floor traversal from enemy fire and knockback.
        const selector=page.locator('.forge-ai-encounters').getByLabel('Campaign encounter',{exact:true});
        for(const squad of await read()){
          await selector.selectOption(squad.name);
          await panel.getByLabel('Squad faction').selectOption('human');
        }
        await page.keyboard.press('Control+s');
        await expect.poll(async()=> (await read()).map(e=>e.team)).toEqual(Array(4).fill('human'));
      }
      if(crossing){
        const ai=page.locator('.forge-ai-encounters');
        const selector=ai.getByLabel('Campaign encounter',{exact:true});
        const route=ai.locator('.campaign-patrol');
        const squads=await read();
        const patrolIndex=reversePatrol?3:1;
        if(marinePatrol)await panel.getByRole('button',{name:/^(Load kit enemies & weapons|Refresh kit)$/}).click({timeout:8000});
        for(const squad of squads){
          await selector.selectOption(squad.name);
          await panel.getByLabel('Squad faction').selectOption('human');
          if(passage){
            // Isolate one patrol and one far-room witness from the mixed spawner.
            if(squad.spawner?.respawnSeconds)await panel.getByLabel('Respawn',{exact:true}).uncheck();
            if(squad.spawner?.minimum)await panel.getByLabel('Random amount').uncheck();
            const active=[squads[patrolIndex],squads[reversePatrol?0:2]].includes(squad);
            await panel.getByLabel('Create actors when the map starts').setChecked(active);
            if(active)await number('Squad amount',1);
            if(active&&marinePatrol){
              await panel.getByLabel('Enemy type').selectOption(marineActor,{timeout:15000});
              await panel.getByLabel('Spawn weapon').selectOption('');
            }
          }
        }
        await selector.selectOption(squads[patrolIndex].name);
        if(!await route.evaluate(el=>el.open))await route.locator(':scope > summary').click();
        const approach=reversePatrol?[[18,0,0],[16,0,0]]:passage?[[2,0,0],[4,0,0]]:[[2,-2,0],[11,-2,0]];
        for(const [index,[x,y]] of approach.entries()){
          await route.getByLabel('Campaign patrol point',{exact:true}).selectOption({index});
          for(const [axis,n] of [['X',x],['Y',y],['Z',0]]){
            const field=route.getByLabel('Campaign patrol '+axis,{exact:true});
            await field.fill(String(n));
            await field.press('Enter');
            await expect(field).toHaveValue(String(n));
          }
        }
        const orders=route.getByRole('button',{name:'Start and resume back-and-forth patrol'});
        if(commit==='3ff9669d39eed8194066c9277541710a6ca097e9'){
          for(const when of ['initial','return'])await ai.getByLabel('Campaign '+when+' AI state').selectOption('moving_loop_back_and_forth');
        }else await orders.click({timeout:8000});
        await route.locator(':scope > summary').click();
        await page.keyboard.press('Control+s');
        const positions=async()=> (await read())[patrolIndex].patrol.points.map(p=>p.position);
        await expect.poll(positions,{timeout:12000}).toEqual(approach);
        if(passage){
          const id=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle).id;
          const document=async()=>(await call('open_project',{id})).project.quickForge;
          const original=(await document()).workshop;
          const room=original.brushes.find(b=>b.name==='Room 1');
          const twin=original.brushes.find(b=>b.position.every((n,k)=>Math.abs(n-room.position[k]-(k===0?20:0))<0.001));
          expect(twin,'Expected second room at X=20').toBeTruthy();
          await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
          const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
          await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).click();
          await workshop.getByLabel('BSP source face',{exact:true}).selectOption('face-3');
          const seams=workshop.locator('.bsp-seam-tools');
          if(!await seams.evaluate(el=>el.open))await seams.locator(':scope > summary').click();
          await seams.getByLabel('Join target volume').selectOption(twin.id);
          await seams.getByLabel('Join target face').selectOption('face-5');
          await seams.getByLabel('Fit passage to shared wall area').check();
          const patrolPicker=seams.getByRole('combobox',{name:'Squad patrol',exact:true});
          await expect(patrolPicker).toBeVisible({timeout:5000});
          await patrolPicker.selectOption(squads[patrolIndex].name);
          await expect(patrolPicker).toHaveValue(squads[patrolIndex].name);
          if(reversePatrol)await seams.getByLabel('Start at the other door').check();
          console.log('Passage target',room.position,twin.position,await seams.locator('small[role=status]').allTextContents());
          await seams.getByRole('button',{name:'Create connecting corridor + patrol',exact:true}).click({timeout:8000});
          const through=[...approach,...(reversePatrol?[[12,0,0],[8,0,0]]:[[8,0,0],[12,0,0]])];
          for(const key of ['', 'Control+z','Control+y']){
            if(key)await page.keyboard.press(key);
            const undo=key==='Control+z';
            await expect(workshop.locator('footer')).toContainText((undo?2:4)+' authored portals');
            await page.keyboard.press('Control+s');
            await expect.poll(positions,{timeout:12000}).toEqual(undo?approach:through);
            const {brushes,portals}=(await document()).workshop;
            expect(brushes).toHaveLength(undo?8:9);
            expect(portals).toHaveLength(undo?2:4);
          }
          await mode.getByRole('button',{name:'AI encounters',exact:true}).click();
          await selector.selectOption(squads[patrolIndex].name);
          if(!await route.evaluate(el=>el.open))await route.locator(':scope > summary').click();
          await route.getByLabel('Campaign patrol point',{exact:true}).selectOption({index:3});
          await route.getByRole('button',{name:'Add patrol point',exact:true}).click();
          if(reversePatrol){
            const x=route.getByLabel('Campaign patrol X',{exact:true});
            await x.fill('6');await x.press('Enter');
          }
          await page.keyboard.press('Control+s');
          const all=[...through,[reversePatrol?6:14,0,0]];
          await expect.poll(positions,{timeout:12000}).toEqual(all);
          await page.reload();
          await chooseTool(page,'Map library');
          await page.locator('.map-card[data-project-id="'+id+'"]').click();
          await chooseTool(page,'Level editor');
          await mode.getByRole('button',{name:'AI encounters',exact:true}).click();
          await selector.selectOption(squads[patrolIndex].name);
          await expect(route.locator(':scope > summary')).toContainText('5 points');
          expect(await positions()).toEqual(all);
          expect((await read()).map(e=>e.startActive?e.starts.length:0)).toEqual(reversePatrol?[1,0,0,1]:[0,1,1,0]);
          console.log('Reopened fitted passage and patrol',JSON.stringify(all));
        }
        const reviewed=await read();
        expect(reviewed.every(e=>e.team==='human')).toBe(true);
        if(marinePatrol){
          const active=reviewed.filter(e=>e.startActive);
          expect(active).toHaveLength(2);
          for(const e of active){
            expect(e.actorPath).toBe(marineActor);
            expect(e.spawner.weapon).toBeFalsy();
          }
        }
        expect(reviewed[patrolIndex].behavior).toMatchObject({initialState:'moving_loop_back_and_forth',returnState:'moving_loop_back_and_forth'});
      }
      const projectId=(await call('bootstrap')).entries.find(e=>e.title===playTitle).id;
      if(alliedPatrol){
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
        const properties=page.locator('.forge-inspector:visible');
        await properties.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        const logic=properties.locator('.forge-logic-events');
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        await logic.getByRole('button',{name:'Add sequence',exact:true}).click({timeout:10000});
        const rule=logic.locator('.forge-logic-rule').last();
        await rule.getByLabel('Logic event',{exact:true}).selectOption('timer');
        const timer=rule.getByLabel('Logic timer seconds',{exact:true});
        await timer.fill('0.1');await timer.press('Enter');
        await rule.getByLabel('Sequence step 1',{exact:true}).selectOption('alliance');
        const relationship=rule.getByLabel('Relationship');
        await relationship.selectOption('remove');
        await relationship.selectOption('form');
        const readRule=async()=>(await call('open_project',{id:projectId})).project.quickForge.logic?.rules.at(-1);
        for(const [key,allied] of [['',true],['Control+z',false],['Control+y',true]]){
          if(key)await page.keyboard.press(key);
          await page.keyboard.press('Control+s');
          await expect.poll(readRule,{timeout:12000}).toMatchObject({enabled:true,event:{kind:'timer',seconds:0.1},
            actions:[{kind:'alliance',first:'player',second:'human',allied}]});
        }
        const before=await readRule();
        await page.reload();await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        expect(await readRule()).toEqual(before);
        console.log('Reopened player and Marine alliance',JSON.stringify(before));
      }
      const renderHandoff=process.env.SPARK_SQUAD_HANDOFF==='render';
      async function replacePuzzleSwitches(inspector,saved,pairs){
        const original=await saved();
        const switches=original.placements.filter(p=>p.tagClass==='ctrl');
        expect(switches).toHaveLength(3);
        const controlIds=pairs.map(({door})=>original.logic.devices.find(d=>d.placementId===door.id)?.positionControlId);
        expect(new Set(controlIds)).toEqual(new Set(switches.map(s=>s.id)));
        const hierarchy=page.locator('.forge-hierarchy:visible');
        if(!await hierarchy.isVisible())await page.getByRole('button',{name:'World Outliner',exact:true}).first().click({timeout:6000});
        await hierarchy.locator('.forge-tree-select').and(page.getByTitle(switches[0].name,{exact:true})).first().click({timeout:8000});
        await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        await inspector.getByRole('button',{name:'Select matching objects',exact:true}).click({timeout:8000});
        await shelf.getByLabel('Asset library map',{exact:true}).selectOption(switchSource.project.id,{timeout:10000});
        await shelf.getByLabel('Asset library type',{exact:true}).selectOption('ctrl');
        await shelf.getByLabel('Search loaded assets').fill('b40_holo control');
        const state=()=>page.evaluate(async projectId=>{
          const {history}=await window.__TAURI_INTERNALS__.invoke('read_workspace_history',{projectId});
          const {quickForge,nativeAssetImports}=history.snapshots.find(s=>s.key===history.head.current).project;
          return {placements:quickForge.placements,logic:quickForge.logic,imports:nativeAssetImports??[]};
        },projectId);
        const before=await state();
        const tag=switchSource.inspection.tags.find(t=>t.class==='ctrl'&&t.id===3851289626);
        expect(tag.path.replaceAll('\\','/')).toBe('levels/b40/devices/holo control/b40_holo control');
        try{
          await shelf.getByRole('button',{name:/^Replace 3 selected objects with b40[ _]holo control$/i}).click({timeout:10000});
          await expect.poll(async()=>(await state()).placements.filter(p=>p.tagId===tag.id).length,{timeout:90000}).toBe(3);
        }catch(e){
          console.log('Switch replacement',await page.locator('[role=alert],.toast,.gs-toast').allTextContents(),(await shelf.innerText()).slice(-540));
          throw e;
        }
        const after=await state();
        expect(after.logic).toEqual(before.logic);
        expect(after.imports).toHaveLength(before.imports.length+1);
        switchImport=after.imports.find(b=>b.tagClass==='ctrl'&&b.sourceSha256===switchSource.inspection.sha256);
        expect(switchImport).toMatchObject({tagId:tag.id,sourceProjectId:switchSource.project.id});
        expect(switchImport.fileCount).toBeGreaterThan(1);
        for(const s of switches){
          const p=after.placements.find(p=>p.id===s.id);
          expect(p).toMatchObject({tagId:tag.id,tagClass:'ctrl',position:s.position,rotation:s.rotation,name:s.name,sourceSha256:switchSource.inspection.sha256});
        }
        await page.evaluate(()=>document.activeElement?.blur());
        await page.keyboard.press('Control+z');
        await expect.poll(state,{timeout:10000}).toEqual(before);
        await page.keyboard.press('Control+y');
        await expect.poll(state,{timeout:10000}).toEqual(after);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).placements,{timeout:15000}).toEqual(after.placements);
        console.log('Three switch bindings survived replacement, Undo and Redo',switchImport.nativePath);
      }
      async function reusePuzzleRoom(saved,area,door,pairs){
        const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
        const options=page.locator('.construction-options:visible');
        const picker=options.locator('.volume-set-picker');
        const contents=picker.locator('.volume-contents').first();
        const open=async section=>{
          await expect(section).toBeAttached({timeout:8000});
          if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click({timeout:8000});
        };
        const start=async()=>{
          await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click({timeout:8000});
          await workshop.locator('.bsp-source-list').getByRole('button',{name:/Room 1$/}).first().click({timeout:8000});
          const tools=shelf.getByRole('button',{name:'Placement tools',exact:true});
          if(await tools.isVisible()&&await tools.getAttribute('aria-expanded')==='false')await tools.click();
          await open(options);
        };
        await start();
        const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
        await open(sources);
        if(switchMap){
          // CE can choose any campaign start. Face the panel from all four,
          // beyond the clear spawn path and one short forward walk from Use.
          const positions=[[-2.75,0,0],[2.75,0,180],[0,-2.75,90],[0,2.75,-90]];
          for(const [i,[x,y,facing]] of positions.entries()){
            const name='Player start '+(i+1);
            const player=sources.getByRole('group',{name,exact:true});
            for(const [input,n] of [[player.getByLabel('X',{exact:true}),x],[player.getByLabel('Y',{exact:true}),y],
              [sources.getByLabel(name+' facing',{exact:true}),facing]]){
              await input.fill(String(n),{timeout:8000});await input.press('Tab');
              await expect(input).toHaveValue(String(n));
            }
          }
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await saved()).spawns.map(s=>[...s.position.slice(0,2),Math.round(s.facing*180/Math.PI)])).toEqual(positions);
        }else{
          const starts=sources.getByRole('group',{name:/^Co-op starts/});
          await starts.getByRole('combobox',{name:'Starts'}).selectOption('4',{timeout:8000});
          await starts.getByRole('button',{name:'Line up co-op starts'}).click({timeout:8000});
          await expect(sources.getByRole('group',{name:'Player start 1',exact:true}).getByLabel('X',{exact:true})).toHaveValue('0');
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await saved()).spawns.map(s=>[s.position[0],s.facing])).toEqual(Array(4).fill([0,0]));
        }
        await open(picker);
        await picker.getByRole('button',{name:'Clear',exact:true}).click();
        await open(contents);
        await contents.getByRole('button',{name:'Clear items',exact:true}).click();
        const search=contents.getByLabel('Find gameplay items');
        const items=[area,door];
        if(switchMap)items.push((await saved()).placements.find(p=>p.tagClass==='ctrl'));
        for(const item of items){
          await search.fill(item.name);
          await contents.locator('.volume-set-items label').filter({hasText:item.name}).first().locator('input').check({timeout:5000});
        }
        await picker.getByLabel(/Copy connections and independent counters.*2 sequences/).check({timeout:5000});
        await picker.getByLabel('Set name').fill('Signal room');
        await picker.getByRole('button',{name:'Save set with '+items.length+' items',exact:true}).click({timeout:5000});
        const shape=options.getByRole('button',{name:'Signal room · 1 · '+items.length+' items',exact:true});
        await expect(shape).toBeAttached();
        const source=await saved();
        const count=source.workshop.brushes.length;
        console.log('Saved wired set',area.position,door.position,source.workshop.brushes.map(b=>[b.name,b.position]));
        await page.reload();await chooseTool(page,'Map library');
        if(switchMap){
          // The Asset Library's map selector lists open documents. Reload closed the donor.
          await page.locator('.map-card[data-project-id="'+switchSource.project.id+'"]').click({timeout:12000});
          await expect(page.locator('.map-card[data-project-id="'+switchSource.project.id+'"]')).toBeHidden({timeout:20000});
          await chooseTool(page,'Map library');
        }
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        await start();
        const rotation=options.getByLabel('Saved shape rotation',{exact:true});
        await rotation.fill('180');await rotation.press('Tab');
        const save=async copies=>{
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>{
            const d=await saved();
            return [d.workshop.brushes.length,d.logic.rules.length,d.logic.triggers.length,d.placements.length];
          },{timeout:12000}).toEqual([count+copies,2+2*copies,1+copies,source.placements.length+(items.length-1)*copies]);
          return saved();
        };
        for(const i of [1,2]){
          const top=workshop.getByLabel('top orthographic editing view');
          await shape.scrollIntoViewIfNeeded({timeout:6000});
          const pos=await top.evaluate(svg=>{
            const p=new DOMPoint(0,-10).matrixTransform(svg.getScreenCTM());
            const r=svg.getBoundingClientRect();return {x:p.x-r.left,y:p.y-r.top};
          });
          await shape.dragTo(top,{targetPosition:pos,timeout:10000});
          const dialog=page.locator('dialog.forge-paste-materials');
          await expect(dialog).toBeVisible({timeout:6000});
          await dialog.getByLabel(/Keep connections and independent counters.*2 sequences/).check({timeout:6000});
          await dialog.getByRole('button',{name:'Place with items',exact:true}).click({timeout:8000});
          await expect(dialog).toBeHidden();
          await expect(workshop.locator('footer')).toContainText((count+i)+' editable volumes');
          if(i===1){
            await page.keyboard.press('Control+z');
            const undone=await save(0);
            expect(undone.workshop).toEqual(source.workshop);
            expect(undone.placements).toEqual(source.placements);
            expect(undone.logic).toEqual(source.logic);
            await page.keyboard.press('Control+y');
          }
          const d=await save(i),brush=d.workshop.brushes.at(-1);
          const trigger=d.logic.triggers.at(-1),machine=d.placements.filter(p=>p.tagClass==='mach').at(-1);
          console.log('Dropped wired room',brush.name,brush.position,trigger.position,machine.position);
          expect(machine.tagPath).toBe(door.tagPath);
          expect(trigger.position[2]).toBeCloseTo(1,4);
          for(const axis of [0,1])expect(machine.position[axis]-trigger.position[axis]).toBeCloseTo(-door.position[axis],4);
          await workshop.locator('.bsp-source-list button').filter({hasText:brush.name}).last().click({timeout:8000});
          await open(options);await open(picker);
          await picker.getByRole('button',{name:'Select last drop'}).click({timeout:6000});
          await expect(contents.locator(':scope > summary')).toContainText(items.length+' selected');
          const x=-15.875*i;
          for(const [axis,n] of [['X',x-trigger.position[0]],['Y',-trigger.position[1]]])
            await picker.getByLabel('Move '+axis,{exact:true}).fill(String(n));
          const apply=picker.getByRole('button',{name:'Apply to set',exact:true});
          await expect(apply).toBeEnabled();
          await apply.press('Enter',{timeout:8000});
          try{await expect(picker.getByLabel('Move X',{exact:true})).toHaveValue('0',{timeout:2800});}
          catch(error){
            console.log('Set outcome',await page.locator('[role=alert],.toast,.gs-toast,.volume-set-result').allTextContents());
            throw error;
          }
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await saved()).logic.triggers.at(-1).position[0],{timeout:9000}).toBeCloseTo(x,4);
          const joined=await saved();
          const next={area:joined.logic.triggers.at(-1),door:joined.placements.filter(p=>p.tagClass==='mach').at(-1)};
          expect(next.area.position[1]).toBeCloseTo(0,4);
          expect(next.door.position[0]).toBeCloseTo(x+2,4);
          expect(next.door.position[1]).toBeCloseTo(-2,4);
          expect(joined.workshop.brushes.at(-1).position[0]-brush.position[0]).toBeCloseTo(x-trigger.position[0],4);
          expect(joined.workshop.portals).toEqual(source.workshop.portals);
          pairs.push(next);
          await picker.locator(':scope > summary').click();
        }
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
        await page.locator('.forge-inspector:visible').getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
      }
      async function authorPuzzleCopies(inspector,logic,saved,doorId){
        const number=async(input,n)=>{
          await input.fill(String(n),{timeout:8000});await input.press('Tab');
          await expect(input).toHaveValue(String(n));
        };
        const showRules=async()=>{
          if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
          const filter=logic.getByLabel('Show sequences');
          if(await filter.count())await filter.selectOption('all');
        };
        await showRules();
        if(switchMap){
          const control=(await saved()).placements.find(p=>p.tagClass==='ctrl');
          await logic.getByLabel('Machine position switch').selectOption(control.id,{timeout:8000});
          await expect(logic.getByLabel('Machine position switch')).toHaveValue(control.id);
        }
        const add=logic.getByRole('button',{name:'Add sequence',exact:true});
        const rows=logic.locator('.forge-logic-rule');
        const step=(row,i)=>row.getByLabel('Sequence step '+i,{exact:true});
        await add.click({timeout:8000});
        const writer=rows.first();
        await writer.getByLabel('Logic event',{exact:true}).selectOption('timer');
        await number(writer.getByLabel('Logic timer seconds'),switchMap?8:3);
        await step(writer,1).selectOption('setVariable');
        await add.click();
        const branch=rows.nth(1);
        await branch.getByLabel('Logic event',{exact:true}).selectOption('variable');
        await step(branch,1).selectOption('waitForArea');
        for(const kind of ['changeVariable','devicePower:0','changeVariable']){
          const i=await branch.locator('li.forge-sequence-step').count();
          await branch.getByRole('button',{name:'Add step',exact:true}).click();
          await step(branch,i+1).selectOption(kind);
        }
        const increments=branch.getByLabel('Variable change',{exact:true});
        await number(increments.first(),3);
        await number(increments.last(),5);
        await branch.getByLabel('Check a variable').check();
        await branch.getByLabel('Variable comparison',{exact:true}).last().selectOption('equal');
        await branch.getByLabel('If false',{exact:true}).selectOption('3');
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).logic.rules.at(-1)?.branch?.otherwiseFrom).toBe(3);
        const original=await saved(),area=original.logic.triggers[0],door=original.placements.find(p=>p.id===doorId);
        const pairs=[{area,door}];
        if(furnished)await reusePuzzleRoom(saved,area,door,pairs);
        else{
          const hierarchy=page.locator('.forge-hierarchy:visible');
          if(!await hierarchy.isVisible())await page.getByRole('button',{name:'World Outliner',exact:true}).first().click({timeout:6000});
          const pick=async(row,extend=false)=>{
            const button=hierarchy.locator('.forge-tree-select').and(page.getByTitle(row.name,{exact:true})).last();
            await button.click({modifiers:extend?['Control']:[],timeout:8000});
            await expect(button).toHaveAttribute('aria-pressed','true');
          };
          await pick(door);
          await pick(area,true);
          await hierarchy.getByRole('button',{name:'Copy',exact:true}).click();
          console.log('Copied area and door',area.name,door.name);
          for(const x of [0,10]){
            await hierarchy.getByTitle('Paste and choose assets and materials',{exact:false}).click();
            const dialog=page.getByRole('dialog',{name:'Paste objects and connections'});
            await expect(dialog).toBeVisible({timeout:8000});
            console.log('Puzzle options',await dialog.innerText());
            await dialog.getByLabel(/Keep connections and independent counters/).check();
            await expect(dialog).toContainText('2 sequences');
            await dialog.locator('button.primary').click({timeout:8000});
            await expect(dialog).not.toBeVisible();
            if(pairs.length===1){
              await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
              await expect.poll(async()=>(await saved()).logic.rules.length).toBe(2);
              await page.keyboard.press('Control+y');
            }
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>(await saved()).logic.rules.length).toBe(2*(pairs.length+1));
            const current=await saved();
            const next={area:current.logic.triggers.at(-1),door:current.placements.at(-1)};
            expect(next.door.tagClass).toBe('mach');
            pairs.push(next);
            for(const [row,position] of [[next.door,[x+1,2,0]],[next.area,[x,0,1]]]){
              await pick(row);
              await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
              for(const [i,axis] of ['X','Y','Z'].entries())await number(inspector.getByLabel('Position '+axis,{exact:true}).first(),position[i]);
              await page.keyboard.press('Control+s');
              await expect.poll(async()=>{
                const doc=await saved();
                return [...doc.placements,...doc.logic.triggers].find(p=>p.id===row.id)?.position;
              }).toEqual(position);
            }
            console.log('Placed independent puzzle area',x);
          }
        }
        await showRules();
        await expect(rows).toHaveCount(6);
        await number(rows.nth(4).getByLabel('Variable value',{exact:true}),2);
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).logic.rules[4].actions[0].number).toBe(2);
        if(switchMap)await replacePuzzleSwitches(inspector,saved,pairs);
        const before=await saved();
        await page.reload();await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        const reopened=await saved();
        expect(reopened.logic).toEqual(before.logic);
        expect(reopened.placements).toEqual(before.placements);
        if(furnished)expect(reopened.workshop).toEqual(before.workshop);
        if(switchMap)expect((await call('open_project',{id:projectId})).project.nativeAssetImports).toContainEqual(switchImport);
        const names=pairs.map(({area,door},i)=>{
          const [write,test]=reopened.logic.rules.slice(i*2);
          const name=write.actions[0].name;
          expect(write.event).toEqual({kind:'timer',seconds:switchMap?8:3});
          expect(write.actions).toEqual([{kind:'setVariable',name,number:i===2?2:1}]);
          expect(test.event).toMatchObject({kind:'variable',name,atLeast:1});
          expect(test.branch).toEqual({name,comparison:'equal',value:1,otherwiseFrom:3});
          expect(test.actions).toEqual([{kind:'waitForArea',triggerId:area.id},{kind:'changeVariable',name,number:3},
            {kind:'devicePower',targetId:door.id,value:0},{kind:'changeVariable',name,number:5}]);
          expect(reopened.logic.devices.find(d=>d.placementId===door.id)).toMatchObject({powered:true});
          expect([write,test].every(r=>r.enabled&&r.once)).toBe(true);
          const controlId=reopened.logic.devices.find(d=>d.placementId===door.id)?.positionControlId;
          return {...(switchMap?{control:'gs_obj_'+hash(controlId).slice(0,12)}:{}),counter:'gs_var_'+hash(name).slice(0,12),door:'gs_obj_'+hash(door.id).slice(0,12),area:'gs_tv_'+hash(area.id).slice(0,12)};
        });
        for(const field of ['counter','door','area'])expect(new Set(names.map(p=>p[field])).size).toBe(3);
        console.log('Saved and reopened three puzzles',names);
        // The saved room case starts in the original and walks into the first copy.
        return furnished?[names[1],names[0],names[2]]:names;
      }
      let crew,puzzles;
      const furnished=process.env.SPARK_SQUAD_FURNISHED==='1';
      const puzzle=process.env.SPARK_SQUAD_PUZZLE==='1';
      if(puzzle||process.env.SPARK_SQUAD_CREW==='1'){
        const squads=await read();
        const ai=page.locator('.forge-ai-encounters');
        const selector=ai.getByLabel('Campaign encounter',{exact:true});
        const marine='characters/marine_armored/marine_armored assault rifle';
        const vehiclePath='forerunner/transport/pelican';
        if(!puzzle)crew={driver:squads[2].name,passenger:squads[3].name,vehicle:'crew_transport',vehiclePath,driverSeat:0,passengerSeat:1};
        await panel.getByRole('button',{name:/^(Load kit enemies & weapons|Refresh kit)$/}).click({timeout:8000});
        for(const [i,squad] of squads.entries()){
          await selector.selectOption(squad.name);
          if(squad.spawner?.respawnSeconds)await panel.getByLabel('Respawn',{exact:true}).uncheck();
          if(squad.spawner?.minimum)await panel.getByLabel('Random amount').uncheck();
          if(i<2){
            await panel.getByLabel('Create actors when the map starts').uncheck();
            continue;
          }
          await number('Squad amount',1);
          await panel.getByLabel('Squad faction').selectOption('human');
          await panel.getByLabel('Enemy type').selectOption(marine,{timeout:15000});
          await panel.getByLabel('Spawn weapon').selectOption('');
          await panel.getByLabel('Create actors when the map starts').check();
        }
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await read()).slice(2).map(e=>[e.actorPath,e.starts.length])).toEqual([[marine,1],[marine,1]]);
        const inspector=page.locator('.forge-inspector:visible');
        await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        await addCampaignArea(inspector,false,furnished?'0':'16');
        const logic=inspector.locator('.forge-logic-events');
        await page.keyboard.press('Control+s');
        const saved=async()=>(await call('open_project',{id:projectId})).project.quickForge;
        await expect.poll(async()=>(await saved()).logic?.triggers?.[0]?.position[0],{timeout:12000}).toBe(furnished?0:16);
        const drop=(await saved()).logic.triggers[0].id;
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click({timeout:8000});
        console.log('Saved Marine crews and vehicle drop-off area');
        await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits',{timeout:8000});
        const filter=shelf.getByRole('button',{name:'Build folder only',exact:true});
        if(await filter.isVisible()&&await filter.getAttribute('aria-pressed')!=='true')await filter.click();
        const garage=process.env.SPARK_SQUAD_GARAGE==='1';
        if(garage||puzzle){
          if(switchMap){
            await shelf.getByLabel('Search loaded assets').fill('levels/b30/devices/interior tech objects/holo control/holo control.device_control');
            await shelf.getByRole('button',{name:/holo control\.device_control.*Drag to place/}).first().dragTo(canvas,{timeout:20000});
            await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
            await expect(inspector.locator('.forge-tag-reference')).toContainText('holo control');
            const label=inspector.getByLabel('Selected object name',{exact:true});
            await label.fill('Room panel');await label.press('Tab');
            for(const [field,value] of [['Position X','0'],['Position Y','0'],['Position Z','0.5'],['Rotation Z','180']]){
              const input=inspector.getByLabel(field,{exact:true}).first();
              await input.fill(value,{timeout:6000});await input.press('Tab');
            }
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>(await saved()).placements.find(p=>p.tagClass==='ctrl')?.position).toEqual([0,0,.5]);
          }
          const machine='levels/a10/devices/doors/door small/door small.device_machine';
          await shelf.getByLabel('Search loaded assets').fill(machine,{timeout:8000});
          await shelf.getByRole('button',{name:/door small\.device_machine.*Drag to place/}).first().dragTo(canvas,{timeout:20000});
          await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
          await expect(inspector.locator('.forge-tag-reference')).toContainText('door small');
          for(const [axis,value] of [['X','-2'],['Y','2'],['Z','0']]){
            const field=inspector.getByLabel('Position '+axis,{exact:true}).first();
            await field.fill(value);await field.press('Tab');
          }
          await page.keyboard.press('Control+s');
          const machineId=async()=>(await saved()).placements.find(p=>p.tagClass==='mach'&&p.tagPath.replaceAll('\\','/')===machine.split('.')[0])?.id;
          await expect.poll(machineId).toBeTruthy();
          const id=await machineId();
          if(puzzle)puzzles=await authorPuzzleCopies(inspector,logic,saved,id);
          else{
            crew.garage={id,name:'gs_obj_'+hash(id).slice(0,12)};
            console.log('Placed kit garage door',crew.garage.name);
          }
        }
        if(crew)await seatCrew();
        async function seatCrew(){
        await fs.access(path.join(nativeSpawner,vehiclePath+'.vehicle'));
        await shelf.getByLabel('Search loaded assets').fill(vehiclePath+'.vehicle',{timeout:8000});
        await shelf.getByRole('button',{name:/pelican\.vehicle.*Drag to place/}).first().dragTo(canvas,{timeout:20000});
        await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        await expect(inspector.locator('.forge-tag-reference')).toContainText('pelican');
        for(const [axis,value] of [['X','16'],['Y','0'],['Z','0.6']]){
          const field=inspector.getByLabel('Position '+axis,{exact:true}).first();
          await field.fill(value);await field.press('Tab');
        }
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        const name=logic.getByLabel('Native scenario name',{exact:true});
        await name.fill(crew.vehicle);await name.press('Enter');
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).placements.find(p=>p.nativeName===crew.vehicle)?.position).toEqual([16,0,.6]);
        console.log('Saved named Pelican');
        const seats=logic.locator('.native-ai-vehicle-seating');
        await seats.locator(':scope > summary').click();
        await seats.getByRole('button',{name:'Read vehicle seats'}).click();
        const seat=async(group,label)=>{
          await seats.getByLabel('AI crew encounter').selectOption(group);
          await seats.getByRole('button',{name:new RegExp(label+' × 1$')}).click({timeout:10000});
        };
        const assign=seats.getByRole('button',{name:'Seat AI at level start'});
        await seat(crew.driver,'P-driver');
        const area=seats.getByLabel('Drop-off area');
        await area.selectOption(drop);
        await expect(assign).toBeDisabled();
        await expect(seats).toContainText('Drivers must stay aboard');
        await area.selectOption('');
        if(garage){
          // The Pelican pilot must stay aboard. Use two passenger drop-offs
          // so the final exit is also driven by the creator's own events.
          const riders=await seats.getByRole('button',{name:/^P-rider\w+ × 1$/}).allTextContents();
          const label=riders.map(row=>row.split(' × ')[0]).find(label=>label!=='P-riderLF');
          expect(label,'A second independent Pelican passenger seat').toBeTruthy();
          await seat(crew.driver,label);
          crew.driverSeat=null;
          crew.garage.lastSeat=label;
          await area.selectOption(drop);
          const ride=seats.getByLabel('Minimum ride time (seconds)',{exact:true});
          await ride.fill('8');await ride.press('Enter');
        }
        await assign.click();
        await seat(crew.passenger,'P-riderLF');
        await seats.getByLabel('Drop-off area').selectOption(drop);
        const time=seats.getByLabel('Minimum ride time (seconds)',{exact:true});
        await time.fill('4');await time.press('Enter');await assign.click();
        const rows=logic.locator('.forge-logic-rule');
        await expect(rows).toHaveCount(2);
        if(!garage){
          await page.keyboard.press('Control+z');await expect(rows).toHaveCount(1);
          await page.keyboard.press('Control+y');await expect(rows).toHaveCount(2);
        }
        await page.keyboard.press('Control+s');
        const connections=async()=>(await saved()).logic?.rules?.map(r=>r.actions.at(-1));
        const expected=[{kind:'aiVehicleLoad',encounterName:crew.driver,...(garage?
          {seat:crew.garage.lastSeat,unloadAt:drop,minimumRideSeconds:8}:{seat:'P-driver'})},
          {kind:'aiVehicleLoad',encounterName:crew.passenger,seat:'P-riderLF',unloadAt:drop,minimumRideSeconds:4}];
        if(garage){
          // Leave enough time to observe the closed door before boarding.
          for(const row of [rows.first(),rows.last()]){
            const seconds=row.getByLabel('Logic timer seconds',{exact:true});
            await seconds.fill('4',{timeout:8000});await seconds.press('Tab');
          }
          const vehicle=(await saved()).placements.find(p=>p.nativeName===crew.vehicle);
          const select=logic.getByRole('combobox',{name:/^Garage door/});
          await select.selectOption(crew.garage.id,{timeout:8000});
          await logic.getByRole('button',{name:'Connect garage door',exact:true}).click();
          await expect(rows).toHaveCount(4);
          await page.keyboard.press('Control+z');await expect(rows).toHaveCount(2);
          await page.keyboard.press('Control+y');await expect(rows).toHaveCount(4);
          await page.keyboard.press('Control+s');
          expected.push(...[1,0].map(value=>({kind:'devicePosition',targetId:crew.garage.id,value})));
          crew.garage.vehicle=vehicle.id;
        }
        await expect.poll(connections).toMatchObject(expected);
        await page.reload();await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        expect(await connections()).toMatchObject(expected);
        if(garage){
          const doc=await saved();
          expect(doc.logic.rules.map(r=>r.event)).toEqual([{kind:'timer',seconds:4},{kind:'timer',seconds:4},
            {kind:'vehicleOccupied',targetId:crew.garage.vehicle},{kind:'vehicleEmpty',targetId:crew.garage.vehicle}]);
          expect(doc.logic.rules.slice(-2).every(r=>r.enabled&&!r.once)).toBe(true);
          expect(doc.logic.devices.find(d=>d.placementId===crew.garage.id)).toMatchObject({powered:true,initialPosition:0});
        }
        if(garage&&process.env.SPARK_SQUAD_GARAGE_COPY==='1'){
          const base=await saved();
          const hierarchy=page.locator('.forge-hierarchy:visible');
          if(!await hierarchy.isVisible())await page.getByRole('button',{name:'World Outliner',exact:true}).first().click({timeout:6000});
          const pick=async(row,extend=false)=>{
            const button=hierarchy.locator('.forge-tree-select').and(page.getByTitle(row.name,{exact:true})).last();
            await button.click({modifiers:extend?['Control']:[],timeout:8000});
            await expect(button).toHaveAttribute('aria-pressed','true');
          };
          await pick(base.placements.find(p=>p.id===crew.garage.id));
          await pick(base.placements.find(p=>p.id===crew.garage.vehicle),true);
          await hierarchy.getByRole('button',{name:'Copy',exact:true}).click();
          await hierarchy.getByTitle('Paste and choose assets and materials',{exact:false}).click();
          const dialog=page.getByRole('dialog',{name:'Paste objects and connections'});
          await expect(dialog).toBeVisible({timeout:8000});
          console.log('Garage copy options',await dialog.innerText());
          await dialog.getByLabel(/Keep connections and independent counters/).check();
          await dialog.locator('button.primary').click({timeout:8000});
          await expect(dialog).not.toBeVisible();
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await saved()).placements.length).toBe(base.placements.length+2);
          const pasted=await saved();
          const added=pasted.placements.filter(p=>!base.placements.some(b=>b.id===p.id));
          const car=added.find(p=>p.tagClass==='vehi'),door=added.find(p=>p.tagClass==='mach');
          expect(car.nativeName).toMatch(/^garage_vehicle_\d+$/);
          expect(car.tagPath).toBe(base.placements.find(p=>p.id===crew.garage.vehicle).tagPath);
          const events=pasted.logic.rules.slice(4);
          expect(events.map(r=>r.event)).toEqual([{kind:'vehicleOccupied',targetId:car.id},{kind:'vehicleEmpty',targetId:car.id}]);
          expect(events.map(r=>r.actions)).toEqual([1,0].map(value=>[{kind:'devicePosition',targetId:door.id,value}]));
          crew.garage.copy={vehicle:car.nativeName,name:'gs_obj_'+hash(door.id).slice(0,12)};
          console.log('Copied only garage events',crew.garage.copy);
          for(const [row,position] of [[door,[-2,-2,0]],[car,[4,0,.6]]]){
            await pick(row);
            await inspector.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
            for(const [i,axis] of ['X','Y','Z'].entries()){
              const field=inspector.getByLabel('Position '+axis,{exact:true}).first();
              await field.fill(String(position[i]));await field.press('Tab');
            }
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>(await saved()).placements.find(p=>p.id===row.id).position).toEqual(position);
          }
          const positioned=await saved();
          expect(positioned.placements.filter(p=>!added.some(a=>a.id===p.id))).toEqual(base.placements);
          await page.reload();await chooseTool(page,'Map library');
          await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
          await chooseTool(page,'Level editor');
          expect((await saved()).logic).toEqual(pasted.logic);
          expect((await saved()).placements).toEqual(positioned.placements);
        }
        console.log('Saved and reopened kit crew and passenger destination',JSON.stringify(crew));
        }
      }
      const handoff=renderHandoff||process.env.SPARK_SQUAD_HANDOFF==='1';
      if(handoff){
        const properties=page.locator('.forge-inspector:visible');
        await properties.getByRole('button',{name:'Properties',exact:true}).click({timeout:8000});
        const logic=properties.locator('.forge-logic-events');
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        await logic.getByRole('button',{name:'Add sequence',exact:true}).click({timeout:10000});
        const seq=logic.locator('.forge-logic-rule').last();
        await seq.getByLabel('Logic event',{exact:true}).selectOption('timer');
        const timer=seq.getByLabel('Logic timer seconds',{exact:true});
        await timer.fill(renderHandoff?'12':'10');await timer.press('Enter');
        await seq.getByLabel('Sequence step 1',{exact:true}).selectOption('finishMission');
        const next=seq.getByLabel('Next campaign map');
        await next.fill('sounds.map');await next.press('Enter');
        await expect(seq).toContainText('shared game resources');
        await seq.getByRole('button',{name:'Browse Forerunner campaigns'}).click();
        await seq.getByLabel('Installed campaigns',{exact:true}).selectOption('be_native',{timeout:10000});
        await expect(next).toHaveValue('be_native');
        await page.keyboard.press('Control+z');await expect(next).toHaveValue('');
        await page.keyboard.press('Control+y');await expect(next).toHaveValue('be_native');
        await page.keyboard.press('Control+s');
        const saved=async()=>(await call('open_project',{id:projectId})).project.quickForge.logic?.rules.at(-1);
        await expect.poll(saved,{timeout:12000}).toMatchObject({enabled:true,event:{kind:'timer',seconds:renderHandoff?12:10},actions:[{kind:'finishMission',nextLevel:'be_native'}]});
        await page.reload();
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        expect((await saved()).actions[0].nextLevel).toBe('be_native');
        console.log('CE mission link saved and reopened');
      }
      const build=page.getByRole('region',{name:'QuickForge build & playtest'});
      const summary=build.locator('.forge-build-summary');
      if(await summary.getAttribute('aria-expanded')==='false')await summary.click();
      const targets=build.locator('.gs-build-targets');
      if(!await targets.evaluate(el=>el.open))await targets.locator(':scope > summary').click();
      const route=targets.getByLabel('New engine target runtime');
      const forerunnerProfile=process.env.SPARK_SQUAD_FORERUNNER_PROFILE==='1';
      if(forerunnerProfile)await route.selectOption({label:'Forerunner campaign (CE)'},{timeout:6000});
      else await route.selectOption('haloCustomEdition');
      await targets.getByRole('button',{name:'Add runtime target'}).click();
      const target=targets.locator('.build-target-profile').last();
      await target.locator('select').first().selectOption('h1aEk');
      for(const [label,folder] of [['Map Builder folder',kitSettings.hekDirectory],['Editable Halo Tags folder',nativeSpawner],['Invader folder',kitSettings.invaderDirectory]]){
        const field=target.getByLabel(label,{exact:true});
        await field.fill(folder);await field.press('Tab');
      }
      await target.getByRole('button',{name:'Use this target'}).click();
      // Only the pinned, previously reviewed CE campaign donor is accepted here.
      expect(process.env.SPARK_AUTHORED_CE_DONOR).toBe('bce7a0a352338c9e34b94cfae0cf84bcd950b4d5052dff33887369f8a41f4d90');
      const review=build.getByRole('button',{name:'Review CE source tags',exact:true});
      const check=target.locator('.build-target-check input');
      if(commit!=='7deb8d8a544a34a664e2e7fd5613dabd82622a9e'){
        await expect(review).toBeVisible();
        await targets.locator(':scope > summary').click();
        await review.click();
        await expect(check).toBeFocused();
      }
      await check.check();
      if(forerunnerProfile){
        const folder=target.getByLabel('Editable Halo Tags folder',{exact:true});
        await folder.clear();
        await expect(check).not.toBeChecked();
        await folder.fill(nativeSpawner);
        await folder.press('Tab');
        await expect(check).not.toBeChecked();
        await check.check();
      }
      await page.keyboard.press('Control+s');
      const compile=page.getByRole('button',{name:'Build map',exact:true});
      await expect(compile).toBeEnabled({timeout:8000});
      await compile.click({timeout:15000});
      let job;
      await expect.poll(async()=>{
        job=await call('quickforge_build_report',{projectId});
        return job?.status;
      },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
      if(single){
        expect(job.status,JSON.stringify(job.blockers)).toBe('failed');
        expect(job.build).toBeFalsy();
        expect(job.blockers.join(' ')).toContain('no standing animation');
        console.log('Refused incompatible Grunt loadout',job.blockers);
        const rejected=job.jobId;
        await mode.getByRole('button',{name:'AI encounters',exact:true}).click({timeout:8000});
        const ai=page.locator('.forge-ai-encounters:visible');
        const saved=async()=>(await call('open_project',{id:projectId})).project.quickForge.campaignEncounters[0];
        await ai.getByLabel('Campaign encounter',{exact:true}).selectOption((await saved()).name,{timeout:8000});
        await panel.getByRole('button',{name:/^(Load kit enemies & weapons|Refresh kit)$/}).click({timeout:8000});
        single.weapon='forerunner/be_native/technology_grunt';
        await panel.getByLabel('Spawn weapon').selectOption(single.weapon,{timeout:30000});
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).spawner.weapon).toBe(single.weapon);
        if(await summary.getAttribute('aria-expanded')==='false')await summary.click();
        await compile.click({timeout:12000});
        await expect.poll(async()=>{
          job=await call('quickforge_build_report',{projectId});
          return job?.jobId===rejected?'pending':job?.status;
        },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
        single.rejected=rejected;
      }
      expect(job.status,JSON.stringify([job.blockers,job.build?.message])).toBe('validated');
      expect(job.current).toBe(true);
      const {inspection}=await call('open_built_map',{projectId,buildId:job.build.id});
      expect(inspection.header.scenarioType).toBe(0);
      const entries=single||transfer?(await call('open_project',{id:projectId})).project.quickForge.campaignEncounters:await read();
      expect(entries).toHaveLength(single?1:transfer?2:4);
      for(const entry of entries.filter(e=>e.spawner.health)){
        const actor=inspection.tags.find(t=>t.class==='actv'&&t.path==='gs_actor_'+entry.name);
        expect(actor?.fields.find(f=>f.key==='actor-variant-health')?.value).toBe(entry.spawner.health);
        if(marinePatrol&&entry.startActive){
          const unit=inspection.tags.find(t=>t.id===actor.references.find(r=>r.label==='Actor unit')?.targetId);
          expect(unit?.path.replaceAll('\\','/')).toMatch(/^characters\/marine/i);
          console.log('Native patrol unit',entry.name,unit.path,unit.id.toString(16));
        }
        if(kitWeapon){
          const link=actor.references.find(r=>r.label==='Actor weapon');
          const weapon=inspection.tags.find(t=>t.id===link?.targetId);
          expect(weapon?.class).toBe('weap');
          expect(weapon.path.replaceAll('\\','/')).toBe(kitWeapon);
          console.log('Compiled replacement',entry.name,actor.path,weapon.path,weapon.id);
        }
        if(single){
          const linked=label=>inspection.tags.find(t=>t.id===actor.references.find(r=>r.label===label)?.targetId);
          expect(linked('Actor weapon')?.path.replaceAll('\\','/')).toBe(single.weapon);
          expect(linked('Actor unit')?.path.replaceAll('\\','/')).toMatch(/^characters\/grunt\//i);
        }
      }
      const sha256=hash(await fs.readFile(job.build.output));
      expect(sha256).toBe(job.build.sha256);
      if(puzzles||crew?.garage){
        for(const cls of ['mach','mod2']){
          expect(inspection.tags.some(t=>t.class===cls&&t.path.replaceAll('\\','/')==='levels/a10/devices/doors/door small/door small')).toBe(true);
        }
      }
      if(switchMap){
        expect(inspection.tags.some(t=>t.class==='ctrl'&&t.path.replaceAll('\\','/')===switchImport.nativePath)).toBe(true);
      }
      receipt.squadCopy={gradeGuest,gradeWalk,wingWalk,single,crew,puzzles,switchImport,furnished,kitWeapon,crossing,passage,reversePatrol,marinePatrol,alliedPatrol,walkArea,regroup,expiry,sha256,output:job.build.output,starts:entries.map(e=>e.starts.map(p=>p.position)),encounters:entries.length,names:entries.map(e=>e.name),build:job.build.id};
      if(playCopy){
        const actions=build.locator('.forge-build-actions');
        const combat=process.env.SPARK_SQUAD_COMBAT==='1';
        const play=actions.getByRole('button',{name:combat||retry||reward?'Test AI combat':'Play',exact:true});
        await expect(play).toBeEnabled({timeout:12000});
        const revision=process.env.SPARK_SQUAD_REVISION==='1';
        const edited=entries.find(e=>e.spawner.health===135 && e.name.endsWith('_copy1'));
        if(revision){
          expect(edited).toBeTruthy();
          await page.locator('.forge-ai-encounters').getByLabel('Campaign encounter',{exact:true}).selectOption(edited.name);
          await number('Spawn health',175);
          await panel.locator('strong').first().click();
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await read()).find(e=>e.name===edited.name)?.spawner.health,{timeout:12000}).toBe(175);
        }
        if(crossing||combat||retry||arrival)await actions.getByRole('checkbox',{name:'Two-player co-op on this PC'}).check({timeout:8000});
        const before=(await call('project_build_history',{id:projectId})).builds.map(b=>b.id);
        try{
          await play.click({timeout:10000});
          let session;
          await expect.poll(async()=>{
            session=await call('runtime_rebuild_status');
            const alert=actions.locator('.forge-play-status[role="alert"]');
            if(await alert.count())throw Error('Play stopped: '+await alert.innerText());
            if(session?.phase==='failed'||session?.phase==='stopped')throw Error(session.error||session.detail);
            if(session?.consoleTail?.includes('startup map waiting for a player profile')&&!session.gameSha256)
              throw Error('Test player was not loaded');
            return session?.phase==='running'&&!!session.gameSha256;
          },{timeout:90000,intervals:[750,1200]}).toBe(true);
          expect(session.projectId).toBe(projectId);
          const after=(await call('project_build_history',{id:projectId})).builds.map(b=>b.id);
          if(revision){
            expect(session.gameBuildId).toBeTruthy();
            expect(before).not.toContain(session.gameBuildId);
            expect(after.slice().sort()).toEqual([...before,session.gameBuildId].sort());
            expect(session.gameSha256).not.toBe(sha256);
            const revised=await call('quickforge_build_report',{projectId});
            expect(revised.current).toBe(true);
            expect(revised.status).toBe('validated');
            expect(revised.build.id).toBe(session.gameBuildId);
            expect(revised.build.sha256).toBe(session.gameSha256);
            expect(hash(await fs.readFile(revised.build.output))).toBe(session.gameSha256);
            expect(hash(await fs.readFile(job.build.output))).toBe(sha256);
            const updated=await call('open_built_map',{projectId,buildId:session.gameBuildId});
            for(const entry of entries.filter(e=>e.spawner.health)){
              const actor=updated.inspection.tags.find(t=>t.class==='actv'&&t.path==='gs_actor_'+entry.name);
              expect(actor?.fields.find(f=>f.key==='actor-variant-health')?.value).toBe(entry.name===edited.name?175:entry.spawner.health);
            }
          }else{
            expect(session.gameBuildId).toBe(job.build.id);
            expect(session.gameSha256).toBe(sha256);
            expect(after).toEqual(before);
          }
          expect(session.compiledBuildId).toBe(session.gameBuildId);
          expect(session.compiledSha256).toBe(session.gameSha256);
          if(crossing||combat||retry||arrival){
            expect(session.localPair).toBe(true);
            expect(session.localMatch).toBe(true);
            expect(session.gameTypeId).toBeFalsy();
            expect(session.guestProcessId).toBeGreaterThan(0);
            expect(session.processId).toBeGreaterThan(0);
            expect(session.guestProcessId).not.toBe(session.processId);
            expect(session.detail).toContain('Two-player co-op');
          }
          let observedDown,restored,fightSupply;
          if(reward){
            expect(session.localPair).toBe(arrival);
            let previous='';
            await expect.poll(async()=>{
              const live=await call('runtime_rebuild_status');
              if(live?.id!==session.id||live.gameSha256!==sha256||live.phase!=='running')throw Error('Campaign changed while checking supplies');
              const pickup=live.pickupTypes?.[0];
              const first=live.combatGroups.find(g=>g.name===entries[0].name);
              const next=live.combatGroups.find(g=>g.name===entries[transfer?1:2].name);
              const state={pickup,firstActive:first?.firstActiveTick,firstDown:first?.firstActorDeathTick,nextActive:next?.firstActiveTick};
              const current=JSON.stringify(state);
              if(current!==previous){console.log('Fight supply check',sha256,current);previous=current;}
              if(pickup?.firstTick==null||first?.firstActiveTick==null||next?.firstActiveTick==null)return false;
              expect(live.pickupTypes).toHaveLength(1);
              expect(pickup.nativePath).toBe(supply.tagPath);
              expect(first.firstActorDeathTick).not.toBeNull();
              expect(first.firstActorDeathTick).toBeGreaterThan(first.firstActiveTick);
              expect(pickup.firstTick).toBeGreaterThan(first.firstActorDeathTick);
              expect(next.firstActiveTick).toBeGreaterThan(first.firstActorDeathTick);
              if(arrival&&(!next.guestSample||!next.hostSample||pickup.guestFirstTick==null))return false;
              if(arrival)expect(pickup.guestFirstTick).toBeGreaterThan(first.firstActorDeathTick);
              fightSupply={...state,nextHost:next.hostSample,nextGuest:next.guestSample};
              return true;
            },{timeout:60000,intervals:[500,900]}).toBe(true);
            const report=actions.locator('.forge-combat-report').filter({hasText:'Fight supplies'});
            await expect(report.locator('summary')).toContainText('Fight supplies');
            await report.locator('summary').click({timeout:6000});
            await expect(report).toContainText(supply.name);
            if(arrival){
              await expect(report.locator('summary')).toContainText('1/1 seen by both');
              await expect(report).toContainText('Host · '+(fightSupply.pickup.firstTick/30).toFixed(1)+' s');
              await expect(report).toContainText('Guest · '+(fightSupply.pickup.guestFirstTick/30).toFixed(1)+' s');
            }
            await report.locator('summary').click({timeout:6000});
          }
          if(retry){
            let logged=-1;
            await expect.poll(async()=>{
              const live=await call('runtime_rebuild_status');
              if(live?.id!==session.id||live.gameSha256!==sha256)throw Error('Campaign changed during retry');
              const {checkpointReload:reload,combatGroups:groups}=live;
              if(logged!==(reload?.count??0)){
                logged=reload?.count??0;
                console.log('CE retry',sha256,live.engineSha256,JSON.stringify({reload,groups}));
              }
              if(!reload?.rewoundTicks||!entries.every(e=>groups.some(g=>g.name===e.name&&
                  g.firstActiveTick!=null&&g.firstActiveTick<reload.atTick&&g.lastActiveTick>reload.atTick&&
                  g.hostSample?.tick>reload.atTick&&g.guestSample?.tick>reload.atTick)))return false;
              restored={reload,groups};
              return true;
            },{timeout:35000,intervals:[600,900]}).toBe(true);
            const report=actions.locator('.forge-combat-report');
            await expect(report.locator('summary')).toContainText('Checkpoint restored');
            await report.locator('summary').click();
            await expect(report.getByText(/Active after restore/)).toHaveCount(entries.length);
          }
          if(combat){
            await expect.poll(async()=>{
              const live=await call('runtime_rebuild_status');
              if(live?.id!==session.id||live.gameSha256!==sha256)throw Error('The running campaign changed during combat.');
              observedDown=live.combatGroups.find(group=>group.hostSample?.dead&&group.guestSample?.dead);
              return !!observedDown;
            },{timeout:45000,intervals:[600,1000]}).toBe(true);
            const report=actions.locator('.forge-combat-report').filter({hasText:'AI test'});
            await report.locator('summary').click({timeout:6000});
            const group=report.locator('div').filter({hasText:observedDown.name+' ·'}).first();
            await expect(group).toContainText('Host · Down');
            await expect(group).toContainText('Guest · Down');
          }
          let destination;
          if(handoff){
            const sha256=process.env.SPARK_AUTHORED_CE_DONOR;
            let live,lastPhase,frames;
            try{
              await expect.poll(async()=>{
                live=await call('runtime_rebuild_status');
                if(!live||live.id!==session.id||['failed','stopped'].includes(live.phase))throw Error(live?.error||'Campaign ended unexpectedly');
                if(live.phase!==lastPhase){lastPhase=live.phase;console.log('Mission status',lastPhase,live.detail);}
                if(live.phase!=='campaignTransition')return false;
                expect(live.gameSha256).toBeFalsy();
                expect(live.gameBuildId).toBeFalsy();
                if(!live.detail.includes(sha256.slice(0,8)))return false;
                const rendered=live.detail.includes('rendered be_native in campaign mode');
                if(!renderHandoff)return rendered||live.detail.includes('read the tags for be_native');
                if(!rendered)return false;
                // Recheck native output independently of the editor's status message.
                for(const stream of live.consoleTail.split('\n--- Private ')){
                  const rows=stream.split(/\r?\n/).filter(line=>line.includes('STATS fps=')).slice(-2);
                  if(rows.length===2&&rows.every(line=>{
                    const m=line.match(/STATS fps=(\d+(?:\.\d+)?) mode=campaign map=be_native@ce gpu=".*" res=(\d+)x(\d+)\s*$/i);
                    return m&&m.slice(1).every(v=>Number(v)>0);
                  })){frames=rows;return true;}
                }
                return false;
              },{timeout:80000,intervals:[500,1000]}).toBe(true);
              const lines=live.consoleTail.split(/\r?\n/).filter(s=>/map start:|the scripts end|Custom Edition map |spark-playtest-ready-v1|map_name |failed to load/i.test(s));
              destination={name:'be_native',sha256,frames,detail:live.detail,lines:lines.slice(-12)};
            }catch(error){
              console.error('Mission diagnostic',live?.detail,live?.consoleTail?.split(/\r?\n/).filter(s=>/map|mission|level|scenario|error|halt|failed|STATS fps/i.test(s)).slice(-22));
              throw error;
            }
          }
          receipt.squadPlay={destination,observedDown,restored,fightSupply,sha256:session.gameSha256,build:session.gameBuildId,session:session.id,engine:session.engineSha256,twoPlayers:session.localPair,
            ...(revision?{changed:edited.name,health:175}:{})};
          await actions.getByRole('button',{name:'Stop playtest',exact:true}).click({timeout:10000});
          await expect.poll(async()=>(await call('runtime_rebuild_status'))?.phase,{timeout:20000}).toBe('stopped');
        }finally{
          const current=await call('runtime_rebuild_status');
          if(current?.projectId===projectId&&!['failed','stopped'].includes(current.phase))
            await call('runtime_rebuild_stop',{sessionId:current.id});
        }
      }
    }else if(nativeSpawner){
      const projectId=(await call('bootstrap')).entries.find(e=>e.title===campaignTitle).id;
      console.log('Campaign start groups',JSON.stringify([first,second]));
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
      await chooseTool(page,'Level editor');
      expect(await read()).toEqual([first,second]);
      const revise=process.env.SPARK_SPAWNER_SHARE==='1';
      if(revise){
        await mode.getByRole('button',{name:'AI encounters',exact:true}).click({timeout:12000});
        await panel.getByLabel('Squad group').selectOption(first.name);
        await expect(panel.getByLabel('Spawn health')).toHaveValue('135');
        await number('Spawn health',90);
        await number('Respawn time',6);
        await panel.locator('strong').first().click();
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await read())?.[0]?.spawner,{timeout:12000}).toMatchObject({health:90,respawnSeconds:6});
        console.log('Saved revised squad');
      }
      if(revise&&(process.env.SPARK_CAMPAIGN_TIMER==='1'||process.env.SPARK_CAMPAIGN_COMBAT==='1')){
        const start=panel.getByLabel('Create actors when the map starts');
        await panel.getByLabel('Respawn',{exact:true}).uncheck();
        await panel.getByLabel('Random amount').uncheck();
        await start.uncheck();
        await panel.getByLabel('Squad group').selectOption(second.name);
        await start.uncheck();
        const inspector=page.locator('.forge-inspector');
        await inspector.getByRole('button',{name:'Properties',exact:true}).click();
        const logic=inspector.locator('.forge-logic-events');
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        const addSequence=logic.getByRole('button',{name:'Add sequence',exact:true});
        const rules=logic.locator('.forge-logic-rule');
        const sequence=rules.first();
        const combat=process.env.SPARK_CAMPAIGN_COMBAT==='1';
        let actions;
        if(combat){
          actions=['objective','aiPlace','waitForEncounterClear','saveAndWait','objective','aiPlace','waitForEncounterClear','finishMission'];
          const setup=logic.locator('details').filter({has:page.getByText('Build a combat objective',{exact:true})}).last();
          await setup.getByText('Build a combat objective',{exact:true}).click();
          await setup.getByLabel('First group').selectOption(second.name);
          await setup.getByLabel('First objective').fill('Clear the entrance.');
          await setup.getByLabel('Second group').selectOption(first.name);
          await setup.getByLabel('Second objective').fill('Defeat the guards.');
          await setup.getByRole('button',{name:'Add combat sequence'}).click();
          await expect(sequence.getByLabel('Sequence step 8',{exact:true})).toHaveValue('finishMission');
          await page.evaluate(()=>document.activeElement?.blur());
          await page.keyboard.press('Control+z');
          await expect(rules).toHaveCount(0);
          await page.keyboard.press('Control+y');
          await expect(sequence.getByLabel('Sequence step 4',{exact:true})).toHaveValue('saveAndWait');
        }else{
          await addSequence.click();
        const title=sequence.getByLabel('Logic connection name');
        await title.fill('');
        await title.press('Tab');
        await expect(title).toHaveValue('New sequence');
        await title.fill('Clear the room');
        await title.press('Enter');
        await sequence.getByLabel('Logic event',{exact:true}).selectOption('timer');
        const firstStep=sequence.getByLabel('Sequence step 1',{exact:true});
        await firstStep.selectOption('changeVariable');
        const delta=sequence.getByLabel('Variable change',{exact:true});
        await delta.fill('0');await delta.press('Enter');
        await expect(delta).toHaveValue('1');
        await firstStep.selectOption('setVariable');
        await addSequence.click();
        const reader=rules.nth(1);
        await reader.getByLabel('Logic event',{exact:true}).selectOption('variable');
        const counter=sequence.getByLabel('Set variable name');
        await counter.fill('Room stage');
        await counter.press('Enter');
        const linked=reader.getByLabel('Sequence variable',{exact:true});
        await expect(linked).toHaveValue('Room stage');
        await firstStep.selectOption('delay');
        await expect(logic.getByText(/Keep an enabled Set variable/)).toBeVisible();
        await expect(firstStep).toHaveValue('setVariable');
        await reader.getByRole('button',{name:/Remove logic/}).click();
        await expect(rules).toHaveCount(1);
        console.log('Linked variable rename and last-writer protection passed');
        // Leave the final actor state observable by both peers before postgame stops sampling.
        actions=['objective','timedEncounter','aiPlace','waitForEncounterClear','delay','finishMission'];
        for(const [i,kind] of actions.entries()){
          if(i)await sequence.getByRole('button',{name:'Add step'}).click();
          await sequence.getByLabel('Sequence step '+(i+1),{exact:true}).selectOption(kind);
          if(kind==='objective'){
            const objective=sequence.getByLabel('Sequence objective text');
            await objective.fill('Reach 100%');
            await objective.press('Tab');
            await expect(objective).toHaveValue('Objective updated.');
            await objective.fill('Cancelled edit');
            await objective.press('Escape');
            await expect(objective).toHaveValue('Objective updated.');
            await objective.fill('Clear the first squad in eight seconds, then defeat the guards.');
            await objective.press('Enter');
          }
          if(kind==='timedEncounter'){
            await sequence.getByLabel('Sequence encounter').first().selectOption(second.name);
            const limit=sequence.getByLabel('Encounter time limit');
            await limit.fill('8');await limit.press('Tab');
            await expect(limit).toHaveValue('8');
            await page.evaluate(()=>document.activeElement?.blur());
            await page.keyboard.press('Control+z');
            await expect(limit).toHaveValue('60');
            await page.keyboard.press('Control+y');
            await expect(limit).toHaveValue('8');
            console.log('Timed encounter limit Undo and Redo passed');
          }
          if(i===2){
            const spawn=sequence.getByLabel('Sequence step 3',{exact:true}).locator('xpath=ancestor::li[1]');
            await spawn.getByRole('button',{name:'Checkpoint after fight'}).click();
            await expect(sequence.getByLabel('Sequence step 4',{exact:true})).toHaveValue('waitForEncounterClear');
            await expect(sequence.getByLabel('Sequence step 5',{exact:true})).toHaveValue('saveAndWait');
            await page.evaluate(()=>document.activeElement?.blur());
            await page.keyboard.press('Control+z');
            await expect(sequence.getByLabel('Sequence step 4',{exact:true})).toHaveCount(0);
          }
          if(i===2)await expect(sequence.getByLabel('Sequence encounter').nth(1)).toHaveValue(first.name);
          if(i===3)await sequence.getByLabel('Sequence encounter').nth(2).selectOption(first.name);
        }
        }
        if(process.env.SPARK_CAMPAIGN_LINK){
          const destination=sequence.getByLabel('Next campaign map');
          await destination.fill('spawner_review.map');
          await destination.press('Enter');
          await expect(sequence.getByText(/This is the current mission/)).toBeVisible();
          await expect(destination).toHaveValue('');
          await destination.fill('../other');
          await destination.press('Enter');
          await expect(destination).toHaveValue('');
          await destination.fill('Second_Watch.map');
          await destination.press('Enter');
          await expect(destination).toHaveValue('second_watch');
          await page.keyboard.press('Control+z');
          await expect(destination).toHaveValue('');
          await page.keyboard.press('Control+y');
          await expect(destination).toHaveValue('second_watch');
          await destination.fill('');
          await destination.press('Enter');
          await sequence.getByRole('button',{name:'Browse Forerunner campaigns'}).click();
          await sequence.getByLabel('Installed campaigns',{exact:true}).selectOption('second_watch',{timeout:15000});
          await expect(destination).toHaveValue('second_watch');
          console.log('Campaign destination validation, Undo, Redo and installed picker passed');
        }
        await page.keyboard.press('Control+s');
        const saved=async()=>(await call('open_project',{id:projectId})).project.quickForge.logic?.rules[0]?.actions;
        await expect.poll(async()=>(await saved())?.map(a=>a.kind),{timeout:12000}).toEqual(actions);
        if(combat){
          expect((await saved())[1]).toMatchObject({encounterName:second.name});
          expect((await saved())[4]).toEqual({kind:'objective',text:'Defeat the guards.'});
          expect((await saved())[5]).toMatchObject({encounterName:first.name});
        }else{
          expect((await saved())[1]).toMatchObject({encounterName:second.name,seconds:8});
          expect((await saved())[4]).toEqual({kind:'delay',seconds:1});
        }
        if(process.env.SPARK_CAMPAIGN_LINK)expect((await saved()).at(-1)).toEqual({kind:'finishMission',nextLevel:'second_watch'});
        await page.reload();
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        if(process.env.SPARK_CAMPAIGN_LINK)expect((await saved()).at(-1).nextLevel).toBe('second_watch');
        expect((await saved()).map(a=>a.kind)).toEqual(actions);
        console.log('Reopened campaign mission',await saved());
      }
      await page.getByRole('button',{name:'Build map',exact:true}).click({timeout:15000});
      let job;
      await expect.poll(async()=>{
        job=await call('quickforge_build_report',{projectId});
        return job?.status;
      },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
      expect(job.status,JSON.stringify([job.blockers,job.build?.message])).toBe('validated');
      expect(job.current).toBe(true);
      const {inspection}=await call('open_built_map',{projectId,buildId:job.build.id});
      expect(inspection.header.scenarioType).toBe(0);
      if(sloped||reuse){
        const source=(await call('open_project',{id:projectId})).project.quickForge.workshop;
        if(reuse){
          const target=(await call('open_project',{id:projectId})).project;
          const original=(await call('bootstrap')).entries.find(e=>e.title==='Passage source');
          const donor=(await call('open_project',{id:original.id})).project;
          const metal=p=>p.quickForge.materials.find(m=>m.id==='surface').shaderPath;
          expect(metal(target)).not.toBe(metal(donor));
          expect(target.nativeAssetImports.some(b=>b.nativePath===metal(target)&&b.tagClass==='senv')).toBe(true);
          expect(source.brushes.slice(1).every(b=>b.faces.every(f=>f.materialId==='surface'))).toBe(true);
          expect(source.brushes).toHaveLength(4);
          expect(source.portals[0].fit?.brushId).toBe(source.brushes[2].id);
          expect(source.portals[0].points.every(p=>Math.abs(p[1]-27.875)<0.01)).toBe(true);
        }else expect(source.brushes.find(b=>b.id==='room-b').faces.some(f=>f.id.startsWith('cap-'))).toBe(true);
        expect(source.portals).toHaveLength(reuse ? 1 : 2);
        if(sloped){
          const corridor=source.brushes.find(b=>b.name==='Corridor 1');
          for(const portal of source.portals){
            expect(portal.fit?.brushId).toBe(corridor.id);
            expect([...new Set(portal.points.map(p=>p[1]))].sort((a,b)=>a-b)).toEqual([-2,4]);
          }
        }
        const native={};
        for(const [label,mesh] of [['collision',inspection.mesh],['render',inspection.renderMesh]]){
          expect(mesh?.indices.length).toBeGreaterThan(0);
          const {positions:p,indices}=mesh;
          const heights=[];
          // Sample the direct room seam as well as both passage ends and its portal.
          for(const sample of reuse?[5.75,5.9375,6.125,22.875,27.875,32.875]:[9,14,19]){
            const x=reuse ? 0.25 : sample,y=reuse ? sample : 0.25,hits=[];
            for(let i=0;i<indices.length;i+=3){
              const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
              const bx=p[b]-p[a],by=p[b+1]-p[a+1],cx=p[c]-p[a],cy=p[c+1]-p[a+1];
              const det=bx*cy-cx*by;
              if(Math.abs(det)<1e-8)continue;
              const u=((x-p[a])*cy-(y-p[a+1])*cx)/det,v=(bx*(y-p[a+1])-by*(x-p[a]))/det;
              if(u>=-1e-5&&v>=-1e-5&&u+v<=1.00001)hits.push(p[a+2]*(1-u-v)+p[b+2]*u+p[c+2]*v);
            }
            expect(hits.length).toBeGreaterThan(0);
            heights.push(Math.min(...hits));
            expect(heights.at(-1)).toBeCloseTo(reuse?0:(8-x)/12,2);
          }
          native[label]=heights;
        }
        receipt.rampSamples=native;
        console.log('Compiled passage heights',native);
      }
      const actor=inspection.tags.find(t=>t.class==='actv'&&t.path==='gs_actor_'+first.name);
      expect(actor?.fields.find(f=>f.key==='actor-variant-health')?.value).toBe(revise?90:135);
      const gun=actor.references.find(r=>r.label==='Actor weapon');
      expect(inspection.tags.find(t=>t.id===gun?.targetId)?.path.replaceAll('\\','/')).toBe(first.spawner.weapon);
      const sha256=hash(await fs.readFile(job.build.output));
      expect(sha256).toBe(job.build.sha256);
      receipt.spawnerBuild={output:job.build.output,sha256};
      console.log('Compiled campaign spawner',receipt.spawnerBuild);
      if(revise){
        const summary=page.locator('.forge-build-summary');
        if(await summary.getAttribute('aria-expanded')==='false')await summary.click();
        const share=page.locator('.map-export').first();
        await expect(share).toBeAttached({timeout:30000});
        if(await share.locator('summary').count())await share.locator('summary').click();
        await expect(share.getByLabel('Map export runtime')).toHaveValue('mccSteam');
        await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
        const files=share.getByRole('status').locator('code');
        await expect(files.first()).toBeVisible({timeout:60000});
        const [zip,exported,mode]=await files.allTextContents();
        const metadata=JSON.parse(await fs.readFile(mode,'utf8'));
        expect(hash(await fs.readFile(exported))).toBe(sha256);
        expect(metadata.cacheSha256).toBe(sha256);
        expect(metadata.mode).toBe('campaign');
        receipt.spawnerBuild.zip=zip;
        receipt.spawnerBuild.zipSha256=hash(await fs.readFile(zip));
        console.log('Campaign ZIP',receipt.spawnerBuild);
      }
    }
    receipt.checks.push('AI spawner drag, campaign selection, enemy groups, health, weapon, random count, respawn, undo, redo, save and native project reopen');
  }
  if (process.env.SPARK_KIT_DROP) {
    const tags=path.resolve(process.env.SPARK_KIT_DROP);
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const file=path.join(tags,'weapons','pistol','pistol.weapon');
    const original=hash(await fs.readFile(file));
    const globalTags=path.join(root,'empty-global-tags');
    await fs.mkdir(globalTags);
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,hekTagsDirectory:globalTags}});
    if(process.env.SPARK_KIT_PLAY){
      const engine=path.resolve(process.env.SPARK_KIT_PLAY),ce=path.resolve('Runtimes/Halo Custom Edition');
      const registration={id:'creator-runtime-check',runtimeId:'openCe',root:engine,executable:path.join(engine,'forerunner.exe'),dataRoot:engine,version:null,networkVersion:null};
      const expectedExecutableSha256=hash(await fs.readFile(registration.executable));
      expect(expectedExecutableSha256).toBe(process.env.SPARK_QA_EXPECTED_RUNTIME);
      await call('register_runtime',{registration});
      const {executableSha256,dependencySha256,capabilities}=await call('inspect_companion_runtime',{registrationId:registration.id,expectedExecutableSha256});
      await call('register_runtime',{registration:{...registration,reviewedCompanion:{executableSha256,dependencySha256,capabilities}}});
      await call('register_runtime',{registration:{id:'qa-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
    }
    await page.reload();
    await page.setViewportSize({width:1600,height:960});
    await createMultiplayerMap(page,'Kit placement','haloCustomEdition');
    await chooseTool(page,'Level editor');
    const mode=page.getByRole('group',{name:'Geometry authoring mode'});
    await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
    const ramp=process.env.SPARK_KIT_PASSAGE==='ramp';
    const shape=process.env.SPARK_KIT_PASSAGE==='arch'?'arch':process.env.SPARK_KIT_PASSAGE==='gallery'?'gallery':'rectangle';
    const diagonal=shape!=='rectangle'||process.env.SPARK_KIT_PASSAGE==='diagonal';
    const offsetSlope=diagonal||process.env.SPARK_KIT_PASSAGE==='offsetSlope';
    const passage=ramp||offsetSlope||process.env.SPARK_KIT_PASSAGE==='1';
    const starts=diagonal?[[4,-4],[5,-3],[6,-2],[7,-1]]:offsetSlope?[[3,2],[4,2.5],[5,2],[6,2.5]]:ramp?[[-2,-4],[-1,-4],[1,-4],[2,-4]]:[[4,-1],[4,1],[6,-1],[6,1]];
    const heading=diagonal?45:ramp?90:0;
    await page.getByRole('button',{name:passage?'Two rooms + corridor + ramp':'Start with one room',exact:true}).click();
    if(process.env.SPARK_KIT_COMPILE){
      const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
      if(!await sources.evaluate(el=>el.open))await sources.locator(':scope > summary').click();
      if(passage){
        const groups=sources.getByRole('group',{name:/^Player (?:start )?\d+$/});
        await expect(groups).toHaveCount(4);
        for(const [i,[x,y]] of starts.entries()){
          const facing=sources.getByLabel('Player start '+(i+1)+' facing',{exact:true});
          await expect(facing).toHaveValue(i%2?'180':'0');
          if(diagonal||ramp||i%2){
            await facing.fill(String(heading));
            await facing.press('Tab');
            await expect(facing).toHaveValue(String(heading));
          }
          for(const [axis,value] of [['X',x],['Y',y]]){
            const input=groups.nth(i).getByLabel(axis,{exact:true});
            await input.fill(String(value));
            await input.press('Tab');
            await expect(input).toHaveValue(String(value));
            await expect(sources).toBeEnabled();
          }
        }
        if(offsetSlope){
          await joinOffsetSlope(diagonal,shape);
        }else{
        const portal=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Doorway portal'})}).last();
        if(!await portal.evaluate(el=>el.open))await portal.locator(':scope > summary').click();
        for(const [i,x] of [8,20].entries()){
          const field=portal.getByLabel('Doorway X',{exact:true});
          await field.fill(String(x));
          await field.press('Tab');
          await portal.getByRole('button',{name:'Add exact doorway portal'}).click();
          await expect(portal.getByRole('button',{name:/Remove portal/})).toHaveCount(i+1);
        }
        }
      }else await expect(sources.locator('legend').filter({hasText:/^Player start /})).toHaveCount(4);
      const shader=sources.getByRole('textbox',{name:'Shader path surface',exact:true});
      const surface=process.env.SPARK_KIT_CUTOUT==='1'?'levels/b30/shaders/alpha grate':'levels/test/bloodgulch/shaders/cap_metal';
      await shader.fill(surface);
      await shader.press('Tab');
      const sky=sources.getByLabel('Halo sky tag',{exact:true});
      await sky.fill('levels/test/bloodgulch/bloodgulch');
      await sky.press('Tab');
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const entry=(await call('bootstrap')).entries.find(e=>e.title==='Kit placement');
        if(!entry)return null;
        const doc=(await call('open_project',{id:entry.id})).project.quickForge;
        if(passage&&(doc.workshop?.portals.length!==2||doc.spawns.some((s,i)=>s.position[0]!==starts[i][0]||s.position[1]!==starts[i][1]||Math.abs(s.facing-heading*Math.PI/180)>0.0001)))return null;
        if(shape!=='rectangle'){
          const expectedCorners=shape==='arch'?11:6;
          if(!doc.workshop.portals.every(p=>{
            if(!p.fit?.brushId||p.points.length!==expectedCorners)return false;
            const heights=p.points.map(([x,y,z])=>z+(x-8)/12);
            const offsets=p.points.map(([x,y])=>(x-8-y)/Math.SQRT2);
            return Math.abs(Math.min(...heights))<0.0001&&Math.abs(Math.max(...heights)-3)<0.0001&&
              Math.abs(Math.max(...offsets)-2)<0.0001&&Math.abs(Math.min(...offsets)+2)<0.0001;
          }))return null;
        }else if(diagonal&&!doc.workshop.portals.every(p=>p.fit?.brushId&&p.points.every(([x,y,z])=>
          Math.abs(Math.abs(x-8-y)-2*Math.SQRT2)<0.0001&&Math.abs(Math.abs(z+(x-8)/12-1.5)-1.5)<0.0001)))return null;
        if(offsetSlope&&!diagonal&&!doc.workshop.portals.every(p=>p.fit?.brushId&&Math.min(...p.points.map(v=>v[1]))===-2&&Math.max(...p.points.map(v=>v[1]))===4))return null;
        return [doc.spawns.length,doc.materials[0].shaderPath,doc.skyPath];
      },{timeout:12000}).toEqual([4,surface,'levels/test/bloodgulch/bloodgulch']);
    }
    await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
    const build=page.getByRole('region',{name:'QuickForge build & playtest'});
    const toggle=build.locator('.forge-build-summary');
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const targets=build.locator('.gs-build-targets');
    if(!await targets.evaluate(el=>el.open))await targets.locator('summary').first().click();
    await targets.getByLabel('New engine target runtime').selectOption('haloCustomEdition');
    await targets.getByRole('button',{name:'Add runtime target'}).click();
    const profile=targets.locator('.build-target-profile').filter({hasText:'· selected'});
    await profile.getByLabel('Editable Halo Tags folder',{exact:true}).fill(tags);
    await page.keyboard.press('Control+s');
    await expect.poll(async()=>{
      const entry=(await call('bootstrap')).entries.find(e=>e.title==='Kit placement');
      if(!entry)return false;
      const {project}=await call('open_project',{id:entry.id});
      return project.buildTargets?.some(t=>t.id===project.activeBuildTarget&&t.tagsDirectory===tags);
    },{timeout:15000}).toBe(true);
    await toggle.click();
    const shelf=page.getByRole('region',{name:'Asset library panel',exact:true});
    await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits');
    const folderFilter=shelf.getByRole('button',{name:'Build folder only',exact:true});
    await folderFilter.click({timeout:15000});
    await expect(folderFilter).toHaveAttribute('aria-pressed','true');
    await expect(shelf.getByTitle(globalTags,{exact:true})).toHaveCount(0);
    await expect(shelf.getByTitle(tags,{exact:true})).toBeVisible();
    await shelf.getByLabel('Search loaded assets').fill('weapons/pistol/pistol.weapon');
    const row=shelf.getByRole('button',{name:/pistol.weapon.*Drag to place/}).first();
    await row.dragTo(page.locator('.forge-viewport canvas').first(),{timeout:15000});
    const read=async()=>{
      const entry=(await call('bootstrap')).entries.find(e=>e.title==='Kit placement');
      return entry?(await call('open_project',{id:entry.id})).project.quickForge.placements:null;
    };
    for(const [key,count] of [['',1],['Control+z',0],['Control+y',1]]){
      if(key)await page.keyboard.press(key);
      const model=page.locator('.forge-model-evidence').first();
      await expect(model).toHaveAttribute('data-kit-vertices',count?'1033':'0',{timeout:15000});
      await expect(model).toHaveAttribute('data-kit-materials',count?'2':'0');
      await expect(model).toHaveAttribute('data-kit-masks',count?'1':'0');
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>(await read())?.length,{timeout:12000}).toBe(count);
    }
    expect(await read()).toMatchObject([{tagPath:'weapons/pistol/pistol',tagClass:'weap',tagId:null,sourceSha256:null}]);
    expect(hash(await fs.readFile(file))).toBe(original);
    const projectId=(await call('bootstrap')).entries.find(e=>e.title==='Kit placement').id;
    const args={projectId,tagPath:'weapons/pistol/pistol',tagClass:'weap',expectedRoot:tags};
    const preview=await call('preview_kit_object_model',args);
    expect(preview.warnings).toEqual([]);
    const bitmaps=await Promise.all(['pistol','pistol multipurpose'].map(async name=>hash(await fs.readFile(path.join(tags,'weapons','pistol','fp','bitmaps',name+'.bitmap')))));
    expect(Object.values(preview.images).map(i=>i.digest).sort()).toEqual(bitmaps.sort());
    for(const invalid of [{expectedRoot:globalTags},{tagPath:'../weapons/pistol/pistol'}]){
      const refused=await call('preview_kit_object_model',{...args,...invalid}).then(()=>false,()=>true);
      expect(refused).toBe(true);
    }
    receipt.checks.push('Kit pistol with two textured surfaces, shared base and one mask, Save, Undo, Redo, readback and rejected stale folder and unsafe path');
    if(process.env.SPARK_KIT_DRIVE==='1'){
      await shelf.getByLabel('Search loaded assets').fill('vehicles/warthog/mp_warthog.vehicle');
      const truck=shelf.getByRole('button',{name:/mp_warthog.vehicle.*Drag to place/}).first();
      await truck.dragTo(page.locator('.forge-viewport canvas').first(),{timeout:15000});
      const panel=page.locator('.forge-inspector');
      if(!await panel.isVisible())await openDrawer(page,'Inspector');
      const properties=panel.getByRole('button',{name:'Properties',exact:true});
      if(await properties.isVisible())await properties.click();
      await expect(panel.locator('.forge-tag-reference')).toContainText('mp_warthog');
      for(const [axis,value] of [['X','5'],['Y','0'],['Z','0.5']]){
        const input=panel.getByLabel('Position '+axis,{exact:true});
        await input.fill(value);
        await input.press('Tab');
        await expect(input).toHaveValue(value);
      }
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>(await read()).find(p=>p.tagClass==='vehi')?.position,{timeout:12000}).toEqual([5,0,0.5]);
      await shelf.getByLabel('Search loaded assets').fill('weapons/pistol/pistol.weapon');
      await expect(row).toBeVisible();
    }
    if(process.env.SPARK_KIT_COMPILE){
      if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
      if(!await targets.evaluate(el=>el.open))await targets.locator('summary').first().click();
      await profile.getByLabel('Authoring kit generation').selectOption('h1aEk');
      await profile.getByLabel('Map Builder folder',{exact:true}).fill(path.resolve(process.env.SPARK_KIT_COMPILE));
      await profile.getByLabel('Invader folder',{exact:true}).fill(path.resolve('tools/invader'));
      const recovery=profile.locator('.ce-source-recovery');
      if(!await recovery.evaluate(el=>el.open))await recovery.locator('summary').click();
      await recovery.getByRole('button',{name:'Review known CE corrections'}).click();
      await recovery.getByRole('button',{name:'Create separate corrected CE tagset'}).click({timeout:60000});
      await recovery.getByRole('button',{name:'Use corrected source for this CE target'}).click({timeout:120000});
      await expect(profile.getByLabel('Editable Halo Tags folder',{exact:true})).toHaveValue(/ce-source-recoveries/,{timeout:60000});
      await profile.getByRole('checkbox').check();
      await page.keyboard.press('Control+s');
      await expect.poll(async()=> (await call('open_project',{id:projectId})).project.buildTargets
        .some(t=>t.ceCompatibleTagset&&t.tagsDirectory.includes('ce-source-recoveries')),{timeout:15000}).toBe(true);
      await expect(page.locator('.forge-model-evidence').first()).toHaveAttribute('data-kit-materials',process.env.SPARK_KIT_DRIVE==='1'?'7':'2',{timeout:15000});
      await expect(shelf.getByText(/Build folder · .*ce-source-recoveries/).first()).toBeVisible({timeout:20000});
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
      await chooseTool(page,'Level editor');
      await expect(page.locator('.forge-model-evidence').first()).toHaveAttribute('data-kit-materials',process.env.SPARK_KIT_DRIVE==='1'?'7':'2',{timeout:15000});
      const lighting=process.env.SPARK_KIT_LIGHTING==='1';
      const bake=async(name,sun)=>{
        await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
        const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
        const panel=sources.locator('.gs-native-bsp-lighting');
        for(const section of [sources,panel])if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click();
        const quality=panel.getByLabel('Native lighting bake quality');
        const brightness=panel.getByLabel('Sun brightness',{exact:true});
        const preset=panel.getByRole('button',{name,exact:true});
        if(name==='Night'){
          await expect(brightness).toHaveValue('1.8');
          const sky=sources.getByLabel('Halo sky tag',{exact:true});
          const original=await sky.inputValue();
          await sky.fill('');
          await sky.press('Tab');
          await expect(panel.getByRole('button',{name:'Bake lighting & rebuild'})).toBeDisabled();
          await page.keyboard.press('Control+s');
          const savedDoc=async()=>(await call('open_project',{id:projectId})).project.quickForge;
          await expect.poll(async()=>{const doc=await savedDoc();return [!!doc.skyPath,!!doc.nativeLighting];}).toEqual([false,false]);
          await page.keyboard.press('Control+z');
          await expect(sky).toHaveValue(original);
          await expect(panel.getByRole('button',{name:'Bake lighting & rebuild'})).toBeEnabled();
          await preset.click();
          const restore=panel.getByRole('button',{name:'Restore saved lighting'});
          await restore.click();
          await expect(brightness).toHaveValue('1.8');
          await expect(restore).toHaveCount(0);
          await quality.selectOption('final');
          await expect(quality).toHaveValue('final');
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>{const doc=await savedDoc();return [doc.buildQuality,doc.nativeLighting?.quality];}).toEqual(['final','final']);
          await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
          if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
          const buildQuality=build.getByLabel('Map build quality');
          await expect(buildQuality).toHaveValue('final');
          await buildQuality.selectOption('draft');
          await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
          for(const section of [sources,panel])if(!await section.evaluate(el=>el.open))await section.locator(':scope > summary').click();
          await expect(quality).toHaveValue('draft');
        }
        await preset.click();
        await expect(brightness).toHaveValue(String(sun));
        await panel.getByRole('button',{name:'Bake lighting & rebuild'}).click();
        await expect.poll(async()=>{
          const issue=await panel.locator('.notice').first().textContent({timeout:200}).catch(()=>null);
          if(issue)return issue;
          return (await call('open_project',{id:projectId})).project.quickForge.nativeLighting?.environment.sunIntensity?.toFixed(1);
        },{timeout:15000}).toBe(sun.toFixed(1));
      };
      const waitBuild=async previous=>{
        let report;
        await expect.poll(async()=>{
          report=await call('quickforge_build_report',{projectId});
          return previous&&report?.build?.id===previous?'waiting':report?.status;
        },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed)$/);
        expect(report.status,JSON.stringify([report.blockers,report.build?.message])).toBe('validated');
        expect(report.current).toBe(true);
        return report;
      };
      const counters=process.env.SPARK_KIT_LOGIC==='1';
      const editCounters=async revision=>{
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
        const inspector=page.locator('.forge-inspector');
        if(!await inspector.isVisible())await openDrawer(page,'Inspector');
        await inspector.getByRole('button',{name:'Properties',exact:true}).click();
        const logic=inspector.locator('.forge-logic-events');
        if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
        const add=logic.getByRole('button',{name:'Add sequence',exact:true});
        const rules=logic.locator('.forge-logic-rule');
        const timer=rules.nth(0),gate=rules.nth(1);
        const amount=timer.getByLabel('Variable change',{exact:true});
        const reward=gate.getByLabel('Variable value',{exact:true});
        const setNumber=async(field,value)=>{
          await field.fill(String(value));
          await field.press('Tab');
          await expect(field).toHaveValue(String(value));
        };
        if(!revision){
          await add.click();
          await timer.getByLabel('Logic connection name').fill('Count time');
          await timer.getByLabel('Logic event',{exact:true}).selectOption('timer');
          await timer.getByLabel('Sequence step 1',{exact:true}).selectOption('changeVariable');
          await setNumber(amount,2);
          await timer.getByRole('checkbox',{name:'Once'}).uncheck();
          await add.click();
          await gate.getByLabel('Logic connection name').fill('Reach six');
          await gate.getByLabel('Logic event',{exact:true}).selectOption('variable');
          await setNumber(gate.getByLabel('Variable threshold'),6);
          await gate.getByLabel('Sequence step 1',{exact:true}).selectOption('setVariable');
          await gate.getByLabel('Set variable name').fill('Gate');
          await setNumber(reward,11);
          await gate.getByRole('checkbox',{name:'Once'}).check();
          await add.click();
          const countdown=rules.nth(2);
          await countdown.getByLabel('Logic connection name').fill('Count down');
          await countdown.getByLabel('Logic event',{exact:true}).selectOption('timer');
          await countdown.getByLabel('Sequence step 1',{exact:true}).selectOption('changeVariable');
          await countdown.getByLabel('Change variable name').fill('Countdown');
          await setNumber(countdown.getByLabel('Variable change'),-20000);
          await countdown.getByRole('checkbox',{name:'Once'}).uncheck();
        }else{
          await expect(amount).toHaveValue('2');
          await expect(reward).toHaveValue('11');
          await setNumber(amount,1);
          await page.keyboard.press('Control+z');
          await expect(amount).toHaveValue('2');
          await page.keyboard.press('Control+y');
          await expect(amount).toHaveValue('1');
          await setNumber(reward,22);
        }
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await call('open_project',{id:projectId})).project.quickForge.logic?.rules,{timeout:15000}).toMatchObject([
          {once:false,event:{kind:'timer',seconds:1},actions:[{kind:'changeVariable',name:'Stage',number:revision?1:2}]},
          {once:true,event:{kind:'variable',name:'Stage',atLeast:6},actions:[{kind:'setVariable',name:'Gate',number:revision?22:11}]},
          {once:false,event:{kind:'timer',seconds:1},actions:[{kind:'changeVariable',name:'Countdown',number:-20000}]},
        ]);
      };
      if(counters)await editCounters(false);
      if(lighting)await bake('Sunset',1.8);
      else await page.getByRole('button',{name:'Build map',exact:true}).click({timeout:10000});
      let report=await waitBuild();
      if(lighting){
        receipt.sunset={sha256:hash(await fs.readFile(report.build.output)),output:report.build.output};
        await page.reload();
        await chooseTool(page,'Map library');
        await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
        await chooseTool(page,'Level editor');
        const saved=(await call('open_project',{id:projectId})).project.quickForge.nativeLighting;
        expect(saved.quality).toBe('draft');
        expect(saved.environment.sunIntensity).toBeCloseTo(1.8);
        if(process.env.SPARK_KIT_GPU==='1'){
          await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
          await page.getByRole('button',{name:'GPU lightmaps',exact:true}).click({timeout:15000});
          const gpu=page.getByRole('region',{name:'GPU lighting preview',exact:true});
          await expect(gpu).toContainText('GPU preview available',{timeout:20000});
          const parent=report.build;
          const map=await call('workshop_lighting_source',{projectId,buildId:parent.id});
          expect(map.sha256).toBe(receipt.sunset.sha256);
          if(process.env.SPARK_KIT_CUTOUT==='1'){
            const shader=map.tags.find(t=>t.id===map.renderMesh.materialRanges.find(r=>r.bspIndex===0&&r.lightmapPage===0).shaderTagId);
            expect(shader.shaderPreview.alphaTest).toBe(true);
            const mask=shader.references.find(r=>r.label==='Bump map')??shader.references.find(r=>r.label==='Base map');
            const {items}=await call('preview_owned_cache_bitmap_batch',{projectId,workshopBuildId:parent.id,requests:[{bitmapTagId:mask.targetId,imageIndex:0}]});
            const {decodeHaloDds}=await import('../../src/haloDds.ts');
            const image=decodeHaloDds(Uint8Array.from(Buffer.from(items[0].preview.ddsBase64,'base64')).buffer);
            let holes=0;
            for(let i=3;i<image.pixels.length;i+=4)if(image.pixels[i]<128)holes++;
            console.log('Workshop cutout',shader.path,mask.label,image.format,holes,image.width*image.height);
            expect(holes).toBeGreaterThan(0);
            expect(holes).toBeLessThan(image.width*image.height);
          }
          const tagId=map.renderMesh.materialRanges.find(r=>r.bspIndex===0&&r.lightmapPage===0).lightmapBitmapTagId;
          const context=()=>call('native_tag_context',{projectId,tagId});
          const before=await context();
          expect(before.buildId).toBe(parent.id);
          let edited=before.tagSha256;
          const sizes=before.lightmapPages??[before.bitmapArtworkDimensions];
          expect(sizes.length).toBeGreaterThan(0);
          if(process.env.SPARK_KIT_CUTOUT!=='1')expect(sizes).toEqual([[64,64],[64,32],[32,32]]);
          receipt.gpuSizes=sizes;
          console.log('Workshop native pages',sizes);
          for(const index of sizes.slice(0,2).keys()){
            const picker=gpu.getByRole('combobox',{name:'GPU draft native lightmap page',exact:true});
            if(index){
              await expect(gpu).toHaveCount(1,{timeout:15000});
              await gpu.getByRole('button',{name:'Next page',exact:true}).click({timeout:10000});
            }
            await expect(picker).toHaveValue('bsp0:page'+index);
            await expect(gpu.getByLabel('Keep original lighting')).toHaveValue('80',{timeout:20000});
            const [width,height]=sizes[index];
            await expect(gpu.getByLabel('GPU draft resolution')).toHaveValue(width===height?String(width):'native');
            await gpu.getByRole('button',{name:'Preview lightmap',exact:true}).click();
            await expect(gpu).toContainText('Lighting preview ready.',{timeout:20000});
            console.log('Workshop GPU page',await gpu.locator('figcaption').innerText());
            await gpu.getByRole('button',{name:'Review GPU lightmap in working tags'}).click({timeout:15000});
            await gpu.getByRole('button',{name:'Accept as new source revision',exact:true}).click({timeout:15000});
            try{
              await expect.poll(async()=>(await context()).tagSha256,{timeout:90000,intervals:[3000]}).not.toBe(edited);
            }catch(error){
              console.log('Page acceptance',await gpu.innerText({timeout:1000}).catch(()=> 'panel closed'));
              throw error;
            }
            await expect(gpu).toHaveCount(1,{timeout:15000});
            await expect(page.locator('.forge-build-content')).toContainText('Page '+index+' accepted.',{timeout:20000});
            await expect(picker).toHaveValue('bsp0:page'+index);
            edited=(await context()).tagSha256;
          }

          await page.keyboard.press('Control+s');
          await page.reload();
          await chooseTool(page,'Map library');
          await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
          await chooseTool(page,'Level editor');
          expect((await context()).tagSha256).toBe(edited);
          await page.locator('.runtime-dock').getByRole('button',{name:'Runtime and tool details',exact:true}).click();
          await page.getByRole('button',{name:'Build CE working tag edits',exact:true}).click({timeout:15000});
          await expect.poll(async()=>{
            const {project}=await call('open_project',{id:projectId});
            const latest=project.builds.at(-1);
            if(latest&&latest.id!==parent.id)report={build:latest};
            return report.build.id===parent.id?'waiting':report.build.status;
          },{timeout:180000,intervals:[1500]}).toBe('validated');
          receipt.checks.push('Workshop GPU pages accepted, reopened and compiled from working tags');
        }else{
          if(counters)await editCounters(true);
          await bake('Night',0.3);
          report=await waitBuild(report.build.id);
        }
        expect(hash(await fs.readFile(report.build.output))).not.toBe(receipt.sunset.sha256);
        expect(hash(await fs.readFile(receipt.sunset.output))).toBe(receipt.sunset.sha256);
        receipt.checks.push('Kit lighting baked, reopened and revised with earlier cache preserved');
      }
      const {inspection}=await call('open_built_map',{projectId,buildId:report.build.id});
      expect(inspection.header.version).toBe(609);
      expect(inspection.mesh.indices.length).toBeGreaterThan(0);
      if(passage){
        expect(inspection.mesh.indices.length/3).toBeGreaterThan(36);
        if(process.env.SPARK_KIT_DRIVE==='1')expect(inspection.objects.some(o=>o.kind==='Vehicle'&&o.position[0]===5&&o.position[1]===0)).toBe(true);
        expect(inspection.objects.filter(o=>o.kind==='Player spawn').map(o=>o.position.slice(0,2)).sort()).toEqual([...starts].sort());
      }
      const pistol=inspection.tags.find(tag=>tag.class==='weap'&&tag.path.replaceAll('\\','/')==='weapons/pistol/pistol');
      expect(pistol).toBeTruthy();
      const pickups=inspection.objects.filter(o=>o.kind==='Netgame item');
      expect(pickups).toHaveLength(1);
      const collection=inspection.tags.find(t=>t.class==='itmc'&&t.id===pickups[0].tagId);
      expect(collection.path).toMatch(/item_0$/);
      const [placed]=await read();
      for(let axis=0;axis<3;axis++)expect(pickups[0].position[axis]).toBeCloseTo(placed.position[axis],4);
      receipt.kitRoom={output:report.build.output,sha256:hash(await fs.readFile(report.build.output)),triangles:inspection.mesh.indices.length/3,pistol:pistol.id,objects:inspection.objects?.map(o=>[o.kind,o.name,o.position])};
      receipt.checks.push('Kit pistol room compiled and reopened as a CE 609 map');
      if(process.env.SPARK_KIT_PLAY){
        await mode.getByRole('button',{name:'BSP Workshop',exact:true}).click();
        const sources=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})}).last();
        if(!await sources.evaluate(el=>el.open))await sources.locator(':scope > summary').click();
        const x=sources.locator('fieldset').filter({has:page.locator('legend',{hasText:/^Player start /})}).first().locator('input').first();
        const moved=Number(await x.inputValue())+0.5;
        await x.fill(String(moved));
        await x.press('Tab');
        await mode.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
        const actions=page.locator('.forge-build-actions');
        await actions.getByRole('button',{name:'Play',exact:true}).click({timeout:15000});
        let session;
        try{
          await expect.poll(async()=>{
            session=await call('runtime_rebuild_status');
            const issue=await actions.locator('.forge-play-status[role=alert]').first().textContent({timeout:200}).catch(()=>null);
            return issue?'failed':session?.phase;
          },{timeout:300000,intervals:[1200]}).toMatch(/^(running|failed|stopped)$/);
          expect(session?.phase,session?.error||await actions.innerText()).toBe('running');
          expect(session.projectId).toBe(projectId);
          expect(session.gameBuildId).toBe(session.compiledBuildId);
          expect(session.gameBuildId).not.toBe(report.build.id);
          expect(session.gameSha256).toBe(session.compiledSha256);
          expect(session.gameSha256).not.toBe(receipt.kitRoom.sha256);
          expect((await call('open_project',{id:projectId})).project.quickForge.spawns[0].position[0]).toBeCloseTo(moved,4);
          const revised=await call('open_built_map',{projectId,buildId:session.gameBuildId});
          expect(revised.inspection.sha256).toBe(session.gameSha256);
          expect(revised.inspection.objects.some(o=>/player/i.test(o.kind)&&Math.abs(o.position[0]-moved)<0.0001)).toBe(true);
          receipt.kitPlay={sha256:session.gameSha256,engine:session.engineSha256,map:session.stagedMap,moved,detail:session.detail};
          await actions.getByRole('button',{name:'Stop playtest',exact:true}).click();
          await expect.poll(async()=>(await call('runtime_rebuild_status'))?.phase,{timeout:20000}).toBe('stopped');
          session=null;
        }finally{
          if(session){
            console.log('Local playtest',session.phase,session.error,session.consoleTail?.slice(-900));
            if(session.projectId===projectId&&session.processId)await call('runtime_rebuild_stop',{sessionId:session.id});
          }
        }
      }
    }
  }
  if (process.env.SPARK_EDITION_MAPS) {
    const files=JSON.parse(process.env.SPARK_EDITION_MAPS);
    if(process.env.SPARK_EDITION_CHECK){
      const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
      await connectCampaignRuntime(call,await assertQaOutputPath(path.resolve(process.env.SPARK_EDITION_CHECK),{reservationBytes:0}));
    }
    receipt.editionMaps=[];
    for(const file of files){
      const fingerprint=async()=>{
        const h=crypto.createHash('sha256');
        const handle=await fs.open(file,'r');
        try { for await (const chunk of handle.createReadStream({autoClose:false})) h.update(chunk); }
        finally { await handle.close(); }
        return h.digest('hex');
      };
      const original=await fingerprint();
      await page.reload();
      await chooseTool(page,'Map library');
      await page.getByRole('button',{name:'Other Halo games & Stubbs',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Other game maps'});
      await dialog.getByLabel('Map or Xbox ISO path').fill(file);
      await dialog.getByRole('button',{name:'Open file',exact:true}).click();
      if(/\.x?iso$/i.test(file))await dialog.getByRole('button',{name:process.env.SPARK_EDITION_AI==='1'?'01b_spacestation.map':'lockout.map',exact:true}).click({timeout:30000});
      const x=dialog.getByRole('spinbutton',{name:'X',exact:true});
      await expect(x).toBeVisible({timeout:60000});
      const initial=Number(await x.inputValue()), edited=+(initial+.25).toFixed(5);
      const name=await dialog.locator(':scope > header strong').innerText();
      await x.fill(String(edited));await x.press('Enter');
      const check=async n=>expect.poll(async()=>Math.abs(Number(await x.inputValue())-n),{timeout:20000}).toBeLessThan(.0001);
      await check(edited);
      await dialog.getByRole('button',{name:'Undo',exact:true}).click();await check(initial);
      await dialog.getByRole('button',{name:'Redo',exact:true}).click();await check(edited);
      await dialog.getByRole('button',{name:/^Tags /}).click();
      await dialog.getByLabel('Search this map').fill('scnr');
      await expect(dialog.locator('.edition-list')).toContainText('scnr');
      await dialog.getByRole('button',{name:/^Placements /}).click();
      const category=dialog.getByLabel('Placement type');
      if (process.env.SPARK_EDITION_AI === '1') {
        await category.selectOption('AI start');
        const changes=[];
        for(const field of ['Character',...(name.includes('Halo 2')?['Primary weapon','Secondary weapon']:[])]){
          const pick=dialog.getByLabel(field,{exact:true});
          const old=await pick.inputValue({timeout:10000});
          const next=await pick.evaluate(s=>Array.from(s.options).find(o=>o.value!=='-1' && o.value!==s.value)?.value);
          expect(next).toBeTruthy();
          await pick.selectOption(next);
          await dialog.getByRole('button',{name:'Undo',exact:true}).click();
          await expect(pick).toHaveValue(old);
          await dialog.getByRole('button',{name:'Redo',exact:true}).click();
          await expect(pick).toHaveValue(next);
          changes.push([field,next]);
        }
        const moved=+(Number(await x.inputValue())+.1).toFixed(5);
        await x.fill(String(moved));await x.press('Enter');await check(moved);
        await dialog.getByLabel('Save destination').selectOption('exports');
        await dialog.getByRole('button',{name:/Save a copy/}).click();
        await expect(dialog.getByRole('status')).toContainText('Saved and reopened',{timeout:90000});
        const result=(await dialog.getByRole('status').innerText()).replace('Saved and reopened ','');
        expect(path.resolve(path.dirname(result))).toBe(path.resolve(root,'library','exports'));
        const saved=hash(await fs.readFile(result));expect(saved).not.toBe(original);
        expect(await fingerprint()).toBe(original);
        await category.selectOption('AI start');
        await check(moved);
        for(const [field,value] of changes)await expect(dialog.getByLabel(field,{exact:true})).toHaveValue(value);
        await dialog.getByRole('button',{name:'Close map editor'}).click();
        receipt.editionMaps.push({name,original,saved,changes,moved});
        console.log('AI START COPY',name,path.basename(file),saved);
        continue;
      }
      const asset=dialog.getByLabel('Asset from this map');
      await category.selectOption('Scenery');
      await dialog.getByLabel('Top view zoom').selectOption('8');
      const before=await asset.inputValue();
      const alternative=await asset.evaluate(select=>Array.from(select.options).find(o=>o.value!==select.value)?.value);
      expect(alternative).toBeTruthy();
      await asset.selectOption(alternative);
      await expect(asset).toHaveValue(alternative);
      const tags=dialog.getByRole('button',{name:/^Tags /});
      const inspectTag=async kind=>{
        await dialog.getByLabel('Tag type').selectOption(kind);
        await dialog.locator('.edition-list button').first().click();
      };
      await tags.click();
      await inspectTag('ligh');
      const radius=dialog.getByRole('spinbutton',{name:'Light radius',exact:true});
      const originalRadius=Number(await radius.inputValue());
      const revisedRadius=originalRadius===3.75?4.25:3.75;
      await radius.fill(String(revisedRadius));
      await radius.press('Enter');
      await expect(radius).toHaveValue(String(revisedRadius));
      await dialog.getByRole('button',{name:'Undo',exact:true}).click();
      await expect(radius).toHaveValue(String(originalRadius));
      await dialog.getByRole('button',{name:'Undo',exact:true}).click();
      await expect(asset).toHaveValue(before);
      await dialog.getByRole('button',{name:'Redo',exact:true}).click();
      await expect(asset).toHaveValue(alternative);
      await dialog.getByRole('button',{name:'Redo',exact:true}).click();
      await expect(radius).toHaveValue(String(revisedRadius));
      const pickup=dialog.getByLabel('Pickup 1',{exact:true});
      let newItem;
      if(name.includes('Halo 2')){
        await inspectTag('itmc');
        newItem=await pickup.evaluate(s=>Array.from(s.options).find(o=>o.value!==s.value)?.value);
        expect(newItem).toBeTruthy();
        await pickup.selectOption(newItem);
      }
      await dialog.getByLabel('Save destination').selectOption('exports');
      await dialog.getByRole('button',{name:/Save a copy/}).click();
      await expect(dialog.getByRole('status')).toContainText('Saved and reopened',{timeout:90000});
      const result=(await dialog.getByRole('status').innerText()).replace('Saved and reopened ','');
      expect(path.resolve(path.dirname(result))).toBe(path.resolve(root,'library','exports'));
      const saved=hash(await fs.readFile(result));expect(saved).not.toBe(original);
      expect(await fingerprint()).toBe(original);
      await page.reload();await chooseTool(page,'Map library');
      await page.getByRole('button',{name:'Other Halo games & Stubbs',exact:true}).click();
      await dialog.getByLabel('Map or Xbox ISO path').fill(result);
      await dialog.getByRole('button',{name:'Open file',exact:true}).click();
      await expect(x).toBeVisible({timeout:60000});await check(edited);
      await category.selectOption('Scenery');
      await expect(asset).toHaveValue(alternative);
      await tags.click();await inspectTag('ligh');
      await expect(radius).toHaveValue(String(revisedRadius));
      if(newItem){await inspectTag('itmc');await expect(pickup).toHaveValue(newItem);}
      if(process.env.SPARK_EDITION_CHECK){
        await dialog.getByRole('button',{name:'Check with Forerunner',exact:true}).click();
        const outcome=dialog.getByRole('status').filter({hasText:'Forerunner checked'}).or(dialog.getByRole('alert'));
        await expect(outcome).toContainText(saved.slice(0,12),{timeout:45000});
        console.log('Verified edited copy',await dialog.getByRole('status').innerText(),saved);
        expect(hash(await fs.readFile(result))).toBe(saved);
        expect(await fingerprint()).toBe(original);
      }
      await dialog.getByRole('button',{name:'Close map editor'}).click();
      receipt.editionMaps.push({name,original,saved,initial,edited,scenery:[before,alternative],light:[originalRadius,revisedRadius],newItem});
      console.log('EDITION COPY',name,path.basename(file),initial,edited,saved);
    }
    receipt.checks.push(process.env.SPARK_EDITION_AI==='1'?'AI start, character and available weapon edits, undo, redo, save as, reopen and original hash':'Edition map tag search, placement, undo, redo, save as, reopen and original hash');
  }
  if (process.env.SPARK_CHECK_WORKSPACE_GLASS === '1') {
    const toggle=page.getByRole('button',{name:'Toggle workspace navigation',exact:true});
    const menu=page.locator('.gs-navigation-drawer');
    const main=page.locator('.application > .main-content');
    const inset=()=>main.evaluate(el=>getComputedStyle(el).paddingLeft);
    const before=await inset();
    await toggle.click();
    await expect(menu).toBeVisible();
    expect(await inset()).toBe(before);
    await menu.evaluate(el=>Promise.allSettled(el.getAnimations().filter(a=>a instanceof CSSAnimation && a.animationName==='gs-slide-workspaces').map(a=>a.finished)));
    const bounds=await menu.boundingBox();
    expect(bounds.width).toBeLessThanOrEqual(208);
    const sizing=await menu.evaluate(el=>({height:innerHeight,overflow:Math.max(0,...[el,...el.querySelectorAll('*')].filter(n=>['auto','scroll'].includes(getComputedStyle(n).overflowY)).map(n=>n.scrollHeight-n.clientHeight))}));
    console.log('DRAWER',JSON.stringify({bounds,sizing}));
    if(sizing.height>=870)expect(sizing.overflow).toBeLessThanOrEqual(1);
    const portrait=await page.locator('.gs-spark-emblem').boundingBox();
    const checkTop=async()=>{
      await expect.poll(()=>menu.evaluate(el=>{
        const header=document.querySelector('#gs-window-header').getBoundingClientRect();
        const portrait=document.querySelector('.gs-spark-emblem').getBoundingClientRect();
        const box=el.getBoundingClientRect();
        const topButtons=[...el.querySelectorAll('.gs-nav-heading button')];
        return box.top>=Math.max(header.bottom,portrait.bottom) && box.bottom<=innerHeight+1 &&
          topButtons.length===2 && topButtons.every(button=>{
            const b=button.getBoundingClientRect();
            return b.top>=box.top && button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
          });
      })).toBe(true);
      return menu.evaluate(el=>({top:el.getBoundingClientRect().top,headerBottom:document.querySelector('#gs-window-header').getBoundingClientRect().bottom}));
    };
    const restored=await checkTop();
    const glass=await menu.evaluate(el=>{
      const style=getComputedStyle(el);
      return {filter:style.backdropFilter,fill:style.backgroundColor,opacity:style.getPropertyValue('--gs-panel-opacity')};
    });
    receipt.workspaceMenu={bounds,portrait,glass,restored};
    await page.screenshot({path:path.join(root,'workspace-menu.png'),clip:{x:0,y:0,width:Math.ceil(bounds.x+bounds.width+5),height:Math.ceil(bounds.y+bounds.height+5)}});
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    receipt.checks.push('Workspace menu opens without shifting content and closes with Escape');
    const maximize=page.getByRole('button',{name:'Maximize window',exact:true});
    const restore=page.getByRole('button',{name:'Restore window',exact:true});
    if(await maximize.isVisible()){
      await maximize.click();
      await expect(restore).toBeVisible();
      await toggle.click();
      receipt.workspaceMenu.maximized=await checkTop();
      await page.keyboard.press('Escape');
      await restore.click();
      await expect(maximize).toBeVisible();
    }
    if(process.env.SPARK_CHECK_GAZE){
      await page.evaluate(async ({file,settings})=>{
        const call=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args);
        await call('save_settings',{settings:{...settings,preferredHalo:'mccSteam',onboardingCompleted:true,autoBuild:false}});
        await call('import_paths',{paths:[file]});
      },{file:process.env.SPARK_CHECK_GAZE,settings:boot.settings});
      await page.reload();
      await chooseTool(page,'Map library');
      const canvas=page.locator('.gs-spark-emblem canvas');
      await expect(canvas).toHaveAttribute('data-gs-showcase-pose',/screenHeading/,{timeout:90000});
      const pose=()=>canvas.evaluate(n=>JSON.parse(n.dataset.gsShowcasePose));
      const b=await canvas.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
      await page.mouse.move(b.x+2,y);
      await expect.poll(async()=> (await pose()).screenHeading).toBeLessThan(-.05);
      await page.mouse.move(x,y+320);
      await expect.poll(async()=> (await pose()).screenElevation).toBeLessThan(-.12);
      await expect.poll(async()=>Math.abs((await pose()).screenHeading)).toBeLessThan(.025);
      const animation=()=>canvas.evaluate(n=>JSON.parse(n.dataset.gsAnimation||'null'));
      const clip=await animation();
      const samples=[];
      const start=Date.now(), duration=Math.min(20000,Math.max(4000,(clip?.frames??0)*1000/30+500));
      do {
        const image=await page.screenshot({clip:b});
        const lens=await page.evaluate(async bytes=>{
          const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
          const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
          ctx.drawImage(bitmap,0,0);
          const {data,width}=ctx.getImageData(0,0,bitmap.width,bitmap.height);
          bitmap.close();
          let x=0,n=0;
          for(let i=0;i<data.length;i+=4)if(data[i+2]>205&&data[i+1]>110&&data[i]<100){x+=(i/4)%width;n++;}
          return n>3?+(x/n/width).toFixed(3):null;
        },[...image]);
        samples.push(lens);
        await page.waitForTimeout(350);
      }while(Date.now()-start<duration);
      console.log('BELOW',JSON.stringify({b,pose:await pose(),clip:clip?.name,frames:clip?.frames,duration,samples}));
      await expect.poll(async()=>Math.abs((await pose()).screenHeading)).toBeLessThan(.025);

      await page.mouse.move(x+250,y);
      await expect.poll(async()=> (await pose()).screenHeading).toBeGreaterThan(.05);
      await toggle.click({button:'right'});
      await expect(page.getByRole('dialog',{name:'Corner model and animation'})).toBeVisible();
      await page.keyboard.press('Escape');
      receipt.checks.push('Corner model looks left, directly down and right and opens its animation picker');
    }
  }
  if (process.env.SPARK_PROFILE_MAP_PREVIEWS) {
    // Keep the WebView idle while measuring native batches. Hash DDS output in
    // the app, without transferring artwork to the report or test runner.
    const files=JSON.parse(process.env.SPARK_PROFILE_MAP_PREVIEWS);
    receipt.previewProfiles=[];
    for(const file of files){
      const original=hash(await fs.readFile(file));
      const report=await page.evaluate(async path=>{
        const invoke=window.__TAURI_INTERNALS__.invoke;
        const [{project,inspection}]=await invoke('import_paths',{paths:[path]});
        const projectId=project.id;
        await invoke(inspection.header.version===13?'connect_mcc_texture_resources':'auto_connect_classic_textures',
          {projectId,knownInspectionSha256:inspection.sha256});
        const requests=inspection.tags.filter(t=>t.class==='bitm').slice(0,8).map(t=>({bitmapTagId:t.id,imageIndex:0}));
        let digest,images;
        const ms=[];
        for(let n=0;n<6;n++){
          const start=performance.now();
          const result=await invoke('preview_owned_cache_bitmap_batch',{projectId,requests});
          ms.push(Math.round(performance.now()-start));
          const valid=result.items.filter(i=>i.preview);
          if(!valid.length || valid.some(i=>i.preview.sourceSha256!==inspection.sha256 || !i.preview.ddsBase64))
            throw Error('Missing or mismatched native previews for '+project.title);
          const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(valid)));
          const current=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
          if(n && digest!==current)throw Error('Preview data changed during repeated reads');
          digest=current;
          images=valid.length;
        }
        return {map:project.title,source:inspection.sha256,images,digest,ms};
      }, file);
      expect(report.source).toBe(original);
      expect(hash(await fs.readFile(file))).toBe(original);
      console.log('PREVIEWS '+JSON.stringify(report));
      receipt.previewProfiles.push(report);
    }
    if(process.env.SPARK_EXPECT_MAP_PREVIEWS){
      expect(receipt.previewProfiles.map(p=>[p.source,p.images,p.digest]))
        .toEqual(JSON.parse(process.env.SPARK_EXPECT_MAP_PREVIEWS));
    }
    receipt.checks.push('Timed native bitmap batches and verified stable image data on unchanged inputs');
  }
  if (process.env.SPARK_PROFILE_MCC_CONNECTION) {
    // Measure the real native response without starting a renderer or sending
    // the map mesh back over the test connection. Use the isolated QA library.
    const file = path.resolve(process.env.SPARK_PROFILE_MCC_CONNECTION);
    const original = hash(await fs.readFile(file));
    const result = await page.evaluate(async path => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      const [{project,inspection}] = await invoke('import_paths', {paths:[path]});
      const samples = [];
      // Warm the resource cache. Include both orderings and a stale identity.
      for (const kind of ['warm','full','reuse','reuse','stale']) {
        const args = {projectId:project.id};
        if (kind==='reuse' || kind==='warm') args.knownInspectionSha256 = inspection.sha256;
        if (kind==='stale') args.knownInspectionSha256 = '0'.repeat(64);
        const start = performance.now();
        const updated = await invoke('connect_mcc_texture_resources', args);
        samples.push({kind, ms:Math.round(performance.now()-start),
          hash:updated.project.source.sha256, resources:updated.project.source.resourceSha256,
          inspection:updated.inspection?.sha256 ?? null});
      }
      return {tags:inspection.tags.length, samples};
    },file);
    expect(result.tags).toBeGreaterThan(0);
    const resources = result.samples[0].resources;
    expect(resources['mcc-textures']).toBeTruthy();
    for (const {kind,hash,inspection,resources:current} of result.samples) {
      expect(hash).toBe(original);
      expect(current).toEqual(resources);
      expect(inspection).toBe(kind==='full'||kind==='stale'?original:null);
    }
    expect(hash(await fs.readFile(file))).toBe(original);
    receipt.resourceProfile = result.samples.map(({kind,ms})=>({kind,ms}));
    console.log('CONNECTION', JSON.stringify({tags:result.tags,samples:receipt.resourceProfile}));
    receipt.checks.push('MCC resource-only updates retain the texture hashes and refresh stale inspections');
  }
  if(process.env.SPARK_VIEWPORT_PROFILE_MAPS){
    const paths=JSON.parse(process.env.SPARK_VIEWPORT_PROFILE_MAPS);
    const call=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const originals=await Promise.all(paths.map(async file=>hash(await fs.readFile(file))));
    // Keep campaign geometry inside WebView2. Only map identities are needed
    // to drive the real Library after reload.
    const maps=await page.evaluate(async paths=>{
      const opened=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths});
      return opened.map(({project:{id,title},inspection})=>({project:{id,title,bspCount:inspection?.mesh.parts?.length??0}}));
    },paths);
    expect(maps.length).toBe(paths.length);
    await page.setViewportSize({width:1440,height:900});
    await page.addInitScript(()=>{
      window.__GS_PROFILE__=true;
      window.addEventListener('click',event=>{
        window.clickStart=performance.now();
        if(!event.target.closest('.map-card'))return;
        window.openStart=window.clickStart;
        window.firstDraw=null;
        window.firstThumb=null;
        window.materialsAt=null;
        window.texturesAt=null;
        const started=window.openStart;
        const track=()=>{
          if(started!==window.openStart || performance.now()-started>90000)return;
          const root=[...document.querySelectorAll('.world-layout')].find(el=>el.getBoundingClientRect().width>0);
          if(root){
            const elapsed=Math.round(performance.now()-started);
            if(!window.firstThumb&&[...document.querySelectorAll('.library-asset-preview img')].some(img=>
              img.complete&&img.naturalWidth&&img.getBoundingClientRect().width>0))window.firstThumb=elapsed;
            const d=root.dataset;
            // Do not count the empty pre-inspection frame as a completed load.
            if(d.materialLoading==='false'&&d.pendingMaterials==='0'&&Number(d.sourceShaders)>0){
              window.materialsAt??=elapsed;
              if(d.reflectionLoading!=='true')window.texturesAt??=elapsed;else window.texturesAt=null;
            }else window.materialsAt=window.texturesAt=null;
          }
          if(!window.firstThumb||!window.texturesAt)requestAnimationFrame(track);
        };
        requestAnimationFrame(track);
        const proto=WebGL2RenderingContext.prototype, draw=proto.drawElements;
        proto.drawElements=function(...args){
          const result=draw.apply(this,args);
          if(args[0]===this.TRIANGLES&&this.canvas.closest?.('[data-testid="viewport"]')){
            proto.drawElements=draw;
            requestAnimationFrame(()=>{window.firstDraw=Math.round(performance.now()-window.openStart)});
          }
          return result;
        };
      },true);
      window.reads=0;
      const get=IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get=function(...args){if(this.name==='cards')window.reads++;return get.apply(this,args)};
    });
    await page.reload();
    const frame=async selector=>page.evaluate(selector=>new Promise((resolve,reject)=>{
      const start=performance.now();
      const check=()=>{
        const match=[...document.querySelectorAll(selector)].find(el=>el.getBoundingClientRect().width>0);
        if(match)return requestAnimationFrame(()=>resolve(Math.round(performance.now()-window.clickStart)));
        if(performance.now()-start>45000)return reject(Error('No visible '+selector));
        requestAnimationFrame(check);
      };
      check();
    }),selector);
    const viewport='[data-testid="viewport"] canvas',card='.library-asset-preview img';
    // Use the same WebView target for both samples. This is JavaScript heap,
    // not native process RAM, GPU memory or a forced collection.
    const session=await page.context().newCDPSession(page);
    const heap=async()=>Math.round((await session.send('Runtime.getHeapUsage')).usedSize/1048576);
    console.log('STARTUP '+JSON.stringify({shellMs:Math.round(receipt.windowShellMs),bootstrapMs:Math.round(receipt.nativeBootstrapMs)}));
    for(const [mapIndex,{project}] of maps.entries()){
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+project.id+'"]').click();
      const first=await frame(viewport);
      await page.waitForFunction(()=>window.firstDraw>0,null,{timeout:60000});
      // Keep reached milestones when a large scene is interrupted before
      // materials settle. A complete profile still requires the checks below.
      const firstDraw=await page.evaluate(()=>window.firstDraw);
      {
        const actual=await page.locator(viewport).filter({visible:true}).first().evaluate(canvas=>{
          const gl=canvas.getContext('webgl2'),info=gl?.getExtension('WEBGL_debug_renderer_info');
          return info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown';
        });
        console.log('VIEWPORT ADAPTER',actual);
        if(adapterFlags)expect(actual).toBe(receipt.renderer);
        receipt.renderer=actual;
      }
      console.log('DRAW '+JSON.stringify({map:project.title,bspCount:project.bspCount,first,firstDraw}));
      // Real reversible toolbar action with a visible result, timed from map open.
      const grid=page.getByRole('button',{name:'Toggle grid',exact:true});
      const wasActive=await grid.evaluate(button=>button.classList.contains('active'));
      const toggle=async active=>{
        await grid.click();
        await expect.poll(()=>grid.evaluate(button=>button.classList.contains('active'))).toBe(active);
      };
      await toggle(!wasActive);
      const interactive=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(Math.round(performance.now()-window.openStart)))));
      await toggle(wasActive);
      console.log('GRID '+JSON.stringify({map:project.title,interactive}));
      await page.waitForFunction(()=>window.firstThumb&&window.texturesAt,null,{timeout:90000});
      const [thumbnail,ready,texturesReady]=await page.evaluate(()=>[window.firstThumb,window.materialsAt,window.texturesAt]);
      const loading=await page.evaluate(()=>{
        const root=[...document.querySelectorAll('.world-layout')].find(el=>el.getBoundingClientRect().width>0),calls={};
        for(const e of performance.getEntriesByType('measure')){
          if(e.startTime<window.openStart)continue;
          const key=e.name.replace(/^spark\.(ipc\.)?/,'');
          const row=calls[key]??={count:0,start:Math.round(e.startTime-window.openStart),end:0,total:0};
          row.count++;row.end=Math.round(e.startTime+e.duration-window.openStart);row.total+=Math.round(e.duration);
        }
        return {firstDraw:window.firstDraw,shaders:root.dataset.sourceShaders,lightmaps:root.dataset.sourceLightmaps,details:root.dataset.sourceDetails,calls};
      });
      const profile={map:project.title,bspCount:project.bspCount,first,interactive,thumbnail,ready,texturesReady,...loading};
      (receipt.viewportProfiles??=[]).push(profile);
      console.log('LOAD '+JSON.stringify(profile));
      if(process.env.SPARK_VIEWPORT_EXPECT_COUNTS){
        const counts=JSON.parse(process.env.SPARK_VIEWPORT_EXPECT_COUNTS);
        const expected=Array.isArray(counts[0])?counts[mapIndex]:counts;
        expect(loading.firstDraw).toBeGreaterThan(0);
        expect([loading.shaders,loading.lightmaps,loading.details].map(Number))
          .toEqual(expected);
      }
      await page.waitForTimeout(900);
      if(process.env.SPARK_CHECK_SHELF){
        receipt.assetShelf=[];
        for(const [width,height] of [[1440,900],[1280,720],[1024,768],[800,600],[1366,768],[1920,1080],[2560,1080],[3840,2160]]){
          await page.setViewportSize({width,height});
          await page.waitForTimeout(240);
          const layout=await page.locator('[data-panel-id="asset-library"]:visible').evaluate(panel=>{
            const view=panel.querySelector('.gs-page-viewport'),box=view.getBoundingClientRect();
            const grid=panel.querySelector('.viewport-asset-list');
            const first=grid.querySelector('article');
            const row=[...panel.querySelectorAll('.viewport-asset-list article')].filter(el=>el.offsetTop===first.offsetTop);
            const bounds=row.map(el=>el.getBoundingClientRect());
            const screen=document.querySelector('[data-testid="viewport"] canvas').getBoundingClientRect();
            const metric=selector=>Math.round(panel.querySelector(selector)?.getBoundingClientRect().height??0);
            return {panel:panel.clientHeight,usable:view.clientHeight,toolbar:metric('.asset-library-toolbar'),other:metric('.indexed-asset-results'),
              cards:row.length,top:Math.round(bounds[0].top-box.top),cardHeight:Math.round(bounds[0].height),
              bottomClearance:Math.floor(Math.min(box.top+view.clientHeight,grid.getBoundingClientRect().top+grid.clientHeight)-Math.max(...bounds.map(b=>b.bottom))),
              overflow:view.scrollWidth-view.clientWidth,scroll:view.scrollTop,scene:[Math.round(screen.width),Math.round(screen.height)]};
          });
          console.log('SHELF '+JSON.stringify({width,height,...layout}));
          receipt.assetShelf.push({width,height,...layout});
          expect(layout.cards).toBeGreaterThan(0);
          expect(layout.top).toBeGreaterThanOrEqual(0);
          expect(layout.bottomClearance).toBeGreaterThanOrEqual(-1);
          expect(layout.overflow).toBe(0);
          expect(layout.scroll).toBe(0);
        }
        await page.setViewportSize({width:1440,height:900});
      }
      const field=page.locator('.viewport-asset-library:visible input[type=search]').first();
      const filter=async()=>field.evaluate(async el=>{
        const times=[];
        for(const value of ['p','pi','pis','pist','pistol','','rifle','']){
          const t=performance.now();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
          el.dispatchEvent(new Event('input',{bubbles:true}));
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          times.push(Math.round(performance.now()-t));
        }
        return times;
      });
      if(process.env.SPARK_CHECK_SCENE==='1'){
        const tabs=page.getByRole('tablist',{name:'Inspector views'}).filter({visible:true});
        // Docked and floating panels are portalled outside .world-layout.
        const rows=page.locator('.gs-workspace-panel[data-panel-id="inspector"]:visible .material-lens-assignment');
        await tabs.getByRole('tab',{name:'Details',exact:true}).click();
        await expect(rows).toHaveCount(0);
        await tabs.getByRole('tab',{name:'Scene',exact:true}).click();
        await expect(rows.first()).toBeVisible();
        const count=await rows.count();
        await tabs.getByRole('tab',{name:'Details',exact:true}).click();
        await expect(rows).toHaveCount(0);
        console.log('SCENE '+JSON.stringify({map:project.title,assignments:count}));
      }
      const search=await filter();
      const canvas=page.locator(viewport+':visible').first(),box=await canvas.boundingBox();
      await page.mouse.move(box.x+box.width*.48,box.y+box.height*.45);
      await page.evaluate(()=>{window.framesMs=[];let last=performance.now();function measure(){let now=performance.now();window.framesMs.push(now-last);last=now;window.frameHandle=requestAnimationFrame(measure)}measure()});
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.6,box.y+box.height*.52,{steps:40});
      await page.mouse.up();
      const frames=await page.evaluate(()=>{cancelAnimationFrame(window.frameHandle);return window.framesMs.slice(1).map(Math.round)});
      const heapBeforeSwitchMiB=await heap();
      const switches=[];
      for(let i=0;i<4;i++){
        await chooseTool(page,'Build & playtest');
        const build=await frame('.build-page');
        await chooseTool(page,'Level editor');
        switches.push([build,await frame(viewport),await frame(card)]);
      }
      const data=await page.evaluate(()=>({reads:window.reads,ipc:performance.getEntriesByType('measure').filter(e=>/asset_source|preview_owned|catalog.assets/.test(e.name)).reduce((out,e)=>{out[e.name]=(out[e.name]??0)+1;return out},{})}));
      const interaction={map:project.title,first,thumbnail,search,frames,switches,...data,heapBeforeSwitchMiB,heapAfterSwitchMiB:await heap()};
      (receipt.viewportInteractions??=[]).push(interaction);
      console.log('PROFILE '+JSON.stringify(interaction));
    }
    expect(await Promise.all(paths.map(async file=>hash(await fs.readFile(file))))).toEqual(originals);
    await session.detach();
    receipt.checks.push('Profiled loaded maps, viewport gestures, asset search and workspace switches');
    if (paths.length>1) {
      await chooseTool(page,'Features & workflows');
      await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','features');
      await page.getByLabel('File menu',{exact:true}).click({timeout:5000});
      await expect(page.getByRole('menu',{name:'File commands',exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
      await chooseTool(page,'Level editor');
      await page.getByLabel('File menu',{exact:true}).click({timeout:5000});
      await expect(page.getByRole('menu',{name:'File commands',exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
      receipt.checks.push('File menu reachable after switching between title types with multiple open maps');
    }
    if (process.env.SPARK_CHECK_GUIDE_LINKS === '1') {
      for (const [title, tab] of [
        ['Create a power-up', 'Custom power-ups'],
        ['Host a private game', 'Halo server'],
        ['Plan a mission', 'Mission director'],
        ['Check map compatibility', 'Portability Lab'],
        ['Build and test a map', 'Build'],
        ['Download maps inside Spark', 'Download & import'],
        ['Browse community maps', 'Featured maps'],
      ]) {
        await chooseTool(page, 'Learning center');
        const search = page.getByRole('searchbox', { name: 'Find a demo or workflow' });
        await search.fill(title);
        await page.getByRole('navigation', { name: 'Task guides' }).getByRole('button', { name: title, exact: true }).click();
        const guide = page.locator('.learning-guide');
        await expect(guide.locator('h2')).toHaveText(title);
        const open = guide.locator('button.primary');
        await revealPagedControl(open);
        await open.click();
        await expect(page.getByRole('tab', { name: tab, exact: true, selected: true })).toBeVisible();
        console.log('GUIDE', title, tab);
      }
      receipt.checks.push('Learning center opened seven selected editor sections on a loaded map');
    }
  }
  if (process.env.SPARK_VERSION_PICKER_MAPS) {
    const paths=JSON.parse(process.env.SPARK_VERSION_PICKER_MAPS);
    const originals=await Promise.all(paths.map(async file=>hash(await fs.readFile(file))));
    const call=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const maps=await call('import_paths',{paths});
    expect(maps.length).toBe(2);
    maps.sort((a,b)=>a.project.source.cacheVersion-b.project.source.cacheVersion);
    await page.reload();
    for(const {project} of maps){
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+project.id+'"]').click();
      await chooseTool(page,'Build & playtest');
      const build=page.locator('.build-page:visible');
      const runtime=build.getByLabel('Play with',{exact:true});
      await runtime.selectOption('openCe');
      await expect(runtime).toHaveValue('openCe');
      for(const width of [780,1280,1920,2560,3440]){
        await page.setViewportSize({width,height:850});
        await expect(runtime).toBeInViewport();
        expect(await build.locator('.build-version-choices').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
      const dialog=page.locator('.runtime-overview');
      await expect(dialog.getByLabel('Play with',{exact:true})).toHaveValue('openCe');
      await expect(dialog.locator('.runtime-checks')).toBeVisible();
      console.log('Runtime panel',project.title,await dialog.boundingBox());
      await dialog.getByRole('button',{name:'Close runtime details'}).click();
      if(project.source.cacheVersion===5){
        await expect(build.getByRole('region',{name:'Xbox source options'})).toBeVisible();
        await expect(build.getByRole('button',{name:'Launch in Steam'})).toHaveCount(0);
        await build.getByRole('button',{name:'Check conversion routes'}).click();
        const lab=build.locator('.portability-lab');
        await lab.getByRole('button',{name:'Clear selection'}).click();
        await lab.getByLabel('Find a Halo version').fill('Custom Edition');
        await lab.getByRole('checkbox',{name:'Halo Custom Edition',exact:true}).check();
        await expect(lab.getByRole('button',{name:'Inspect portability'})).toBeEnabled();
      }else{
        expect(project.source.cacheVersion).toBe(609);
        await build.getByLabel('Build for',{exact:true}).selectOption('add:haloCustomEdition');
        await expect(build.getByRole('button',{name:/Build for Custom Edition/i})).toBeVisible();
        await expect(runtime).toHaveValue('openCe');
      }
      console.log('Version picker verified',project.title,project.source.cacheVersion);
    }
    expect(await Promise.all(paths.map(async file=>hash(await fs.readFile(file))))).toEqual(originals);
    receipt.checks.push('Xbox compatibility choices, CE target switching and runtime controls across five widths');
  }
  if (process.env.SPARK_MAP_TAB_SOURCES) {
    await page.setViewportSize({width:1440,height:900});
    const paths=JSON.parse(process.env.SPARK_MAP_TAB_SOURCES);
    const originals=await Promise.all(paths.map(async file=>hash(await fs.readFile(file))));
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const imported=await call('import_paths',{paths});
    expect(imported.length).toBe(paths.length);
    await page.reload();
    for(const {project} of imported){
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+project.id+'"]').click();
      await chooseTool(page,'Level editor');
      await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible({timeout:60000});
      await expect(page.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"][data-reflection-loading="false"]:visible')).toBeVisible({timeout:90000});
      console.log('Map ready',project.title);
    }
    const tabs=page.locator('.map-tab:not([hidden])');
    await expect(tabs).toHaveCount(4);
    const title=await page.locator('.gs-workspace-window-title').boundingBox();
    const bounds=await tabs.evaluateAll(items=>items.map(el=>{const r=el.getBoundingClientRect();return [r.left,r.right];}));
    expect(bounds.filter(([,right])=>right<=title.x)).toHaveLength(2);
    expect(bounds.filter(([left])=>left>=title.x+title.width)).toHaveLength(2);
    const picker=page.getByLabel('Choose open map',{exact:true});
    await picker.click();
    const menu=await page.locator('.gs-map-switcher-popup').boundingBox();
    expect(menu.width).toBeLessThanOrEqual(240);
    await page.keyboard.press('Escape');
    const library=page.getByRole('region',{name:'Asset library panel',exact:true});
    const row=page.locator('.panel.hierarchy:visible .object-name').first();
    const label=(await row.getAttribute('title')).split(' - Double-click')[0];
    const placed=imported.at(-1).project.scene.find(item=>item.name===label);
    expect(placed).toBeTruthy();
    await row.dblclick();
    const camera=page.locator('[data-gs-camera-pose]:visible').first();
    const target=placed.position.map((v,i)=>i===2?v+.3:v);
    await expect.poll(async()=>{
      const actual=JSON.parse(await camera.getAttribute('data-gs-camera-pose')).target;
      return Math.max(...actual.map((v,i)=>Math.abs(v-target[i])));
    },{timeout:15000}).toBeLessThan(.002);
    const other=library.getByRole('region',{name:'Assets in other maps',exact:true});
    await expect(other).toBeVisible({timeout:30000});
    const locations=await other.locator('select option').allTextContents();
    console.log('Asset locations',locations);
    const next=other.getByRole('button',{name:'Next',exact:true});
    await expect(next).toBeEnabled({timeout:120000});
    await next.click();
    await expect(other.getByText('Page 2',{exact:true})).toBeVisible();
    await expect(other.getByRole('button',{name:/^Load /}).first()).toBeVisible();
    await other.getByRole('button',{name:'Previous',exact:true}).click();
    await expect(other.getByText('Page 1',{exact:true})).toBeVisible();
    const checkedLocations=[];
    const locationFilter=other.getByLabel('Browse indexed maps by location');
    for(const location of locations.filter(label=>/^(OpenCE|Chupathingy|Halo Custom Edition|MCC Halo 1)/i.test(label))){
      await locationFilter.selectOption({label:location});
      await expect(other.getByRole('button',{name:/^Load /}).first()).toContainText(location,{timeout:30000});
      checkedLocations.push(location);
    }
    expect(checkedLocations.length).toBeGreaterThanOrEqual(2);
    const inventory=await call('discover_asset_sources');
    const counts={};
    for(const item of inventory.maps)if(!item.archive)counts[item.location]=(counts[item.location]??0)+1;
    console.log('Available sources',counts);
    const glass=await library.evaluate(el=>getComputedStyle(el).backdropFilter);
    const card=library.locator('.viewport-asset-list article').first();
    await card.scrollIntoViewIfNeeded();
    const box=await card.boundingBox();
    console.log('Focus and card measurements',label,target,box,glass);
    await page.screenshot({path:path.join(root,'map-tabs.png')});
    expect(box.width).toBeGreaterThanOrEqual(144);
    expect(box.height).toBeGreaterThanOrEqual(120);
    expect(glass).toContain('blur(');
    const [outlinerWindow]=await Promise.all([
      page.context().waitForEvent('page',{timeout:30000}),
      page.getByRole('button',{name:/^Detach (Objects|World Outliner)$/}).click()
    ]);
    outlinerWindow.on('pageerror',error=>errors.push(String(error)));
    const second=outlinerWindow.locator('.panel.hierarchy:visible .object-name').nth(1);
    const secondLabel=(await second.getAttribute('title',{timeout:30000})).split(' - Double-click')[0];
    const secondPosition=imported.at(-1).project.scene.find(item=>item.name===secondLabel).position;
    const secondTarget=secondPosition.map((v,i)=>i===2?v+.3:v);
    expect(secondTarget).not.toEqual(target);
    await second.dblclick();
    await expect.poll(async()=>{
      const actual=JSON.parse(await camera.getAttribute('data-gs-camera-pose')).target;
      return Math.max(...actual.map((v,i)=>Math.abs(v-secondTarget[i])));
    },{timeout:15000}).toBeLessThan(.002);
    await outlinerWindow.getByRole('button',{name:'Return panel to workspace',exact:true}).click();
    receipt.outliner={label,target,box,glass,secondLabel,secondTarget};
    expect(await Promise.all(paths.map(async file=>hash(await fs.readFile(file))))).toEqual(originals);
    receipt.mapTabs={bounds,title,menu,locations,checkedLocations,counts,originals};
    receipt.checks.push('Four maps flank the centered title, indexed assets page in both directions with an empty search, originals unchanged');
  }
  if(process.env.SPARK_EXTRACTION_FARES_MAP){
    const map=path.resolve(process.env.SPARK_EXTRACTION_FARES_MAP);
    const invoke=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await invoke('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const {id,title}=await page.evaluate(async map=>{
      const [{project}]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[map]});
      return {id:project.id,title:project.title};
    },map);
    const fares=page.locator('.passenger-fares:visible');
    async function openFares(){
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+id+'"]').click({timeout:30000});
      await expect(page.locator('.map-tab-bar')).toContainText(title,{timeout:30000});
      await page.keyboard.press('Control+k');
      const find=page.getByRole('textbox',{name:'Search workspaces',exact:true});
      await find.fill('extraction');
      await find.press('Enter');
      await fares.locator('summary').click({timeout:30000});
    }
    await openFares();
    await fares.getByRole('button',{name:'Check aircraft in source map'}).click();
    for(const [craft,name,price] of [['Pelican','West Ridge','37'],['Spirit','East Ridge','15']]){
      await expect(fares).toContainText(craft+' aircraft, zones and boarding signals found.',{timeout:30000});
      await fares.getByLabel(craft+' destination').fill(name);
      await fares.getByLabel(craft+' price').fill(price);
      await fares.getByRole('button',{name:'Apply '+craft+' fare'}).click();
      await expect(fares.locator('summary')).toContainText(price+' cr');
    }
    await page.keyboard.press('Control+z');
    await expect(fares.locator('summary')).not.toContainText('15 cr');
    await page.keyboard.press('Control+y');
    await expect(fares.locator('summary')).toContainText('15 cr');
    await page.keyboard.press('Control+s');
    await expect.poll(()=>page.evaluate(async id=>(await window.__TAURI_INTERNALS__.invoke('open_project',{id})).project.extractionPassengerFares?.length,id),{timeout:30000}).toBe(2);
    await openFares();
    await expect(fares.getByLabel('Pelican destination')).toHaveValue('West Ridge');
    await expect(fares.getByLabel('Spirit destination')).toHaveValue('East Ridge');
    await expect(fares.getByLabel('Pelican price')).toHaveValue('37');
    await expect(fares.getByLabel('Spirit price')).toHaveValue('15');
    const store=page.locator('.extraction-supply:visible');
    await store.locator('summary').click();
    await expect(store.getByRole('combobox',{name:'Faction',exact:true})).toBeVisible({timeout:30000});
    await store.getByRole('combobox',{name:'Faction',exact:true}).selectOption('unsc');
    for(const [type,item,price] of [['weap','weapons/rocket launcher/rocket launcher','120'],['eqip','powerups/over shield','70']]){
      await store.getByLabel('Supply type').selectOption(type);
      await store.getByLabel('Find an item').fill(item);
      await store.getByLabel('Catalog item').selectOption(item);
      await store.getByRole('button',{name:'Add to store'}).click();
      await store.getByLabel(item+' price in credits').fill(price);
    }
    await store.getByRole('button',{name:'Move powerups/over shield up'}).click();
    await store.getByRole('combobox',{name:'Faction',exact:true}).selectOption('cov');
    await store.getByRole('button',{name:'Add 2 missing items from UNSC'}).click();
    await store.getByLabel('powerups/over shield price in credits').fill('55');
    await store.getByRole('button',{name:'Apply supply store'}).click();
    await expect(store.getByRole('status')).toContainText('Supply store applied',{timeout:30000});
    await page.keyboard.press('Control+s');
    const readStores=()=>page.evaluate(async id=>(await window.__TAURI_INTERNALS__.invoke('open_project',{id})).project.extractionSupply,id);
    await expect.poll(readStores,{timeout:30000}).toEqual([
      {faction:'cov',offers:[{class:'eqip',tagPath:'powerups/over shield',price:55},{class:'weap',tagPath:'weapons/rocket launcher/rocket launcher',price:120}]},
      {faction:'unsc',offers:[{class:'eqip',tagPath:'powerups/over shield',price:70},{class:'weap',tagPath:'weapons/rocket launcher/rocket launcher',price:120}]}
    ]);
    receipt.checks.push('Supply item search, order, cross-faction copy, separate prices and saved store review');
    receipt.checks.push('Regional aircraft source check, independent Pelican and Spirit fares, Undo, Redo, Save and reopen');
  }
  if (process.env.SPARK_CREATOR_HANDOFF_MAP) {
    const map = path.resolve(process.env.SPARK_CREATOR_HANDOFF_MAP);
    const original = hash(await fs.readFile(map));
    const invoke = (command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await invoke('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const [opened] = await invoke('import_paths',{paths:[map]});
    await page.reload();
    await page.setViewportSize({width:1600,height:960});
    const click = async (role,name,scope=page)=>{
      const control=scope.getByRole(role,{name,exact:true,includeHidden:true}).first();
      await revealPagedControl(control);
      await control.click({timeout:10000});
    };
    const record=async label=>{
      await page.waitForTimeout(350);
      const text=await page.locator('main:visible').first().innerText();
      console.log('HANDOFF',label);
      receipt.creatorVisits.push({label,text:text.slice(0,3000)});
    };
    receipt.creatorVisits=[];
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(page,'Level editor');
    await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible({timeout:60000});
    await openDrawer(page,'Inspector');
    await click('tab','Scene');
    await page.locator('.gs-scene-gpu > summary').click();
    const lighting=page.getByRole('region',{name:'GPU lighting preview',exact:true});
    await expect(lighting).toBeVisible({timeout:30000});
    const previewPage=lighting.getByRole('button',{name:'Preview lightmap',exact:true});
    await expect(page.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"]:visible')).toBeVisible({timeout:90000});
    if(await previewPage.isEnabled()){
      // Preserve native aspect ratio, including Blood Gulch's 256 × 128 page.
      const resolution = lighting.getByLabel('GPU draft resolution');
      const nativeOption = resolution.locator('option').filter({hasText:'· native'});
      if (await nativeOption.count()) await resolution.selectOption(await nativeOption.getAttribute('value'));
      await previewPage.click();
      const preview = lighting.getByRole('img',{name:/GPU preview/});
      await expect(lighting.locator('progress')).toBeHidden({timeout:60000});
      if (await preview.isVisible() && await preview.evaluate(node=>node.decode().then(()=>node.naturalWidth>0))) {
        receipt.checks.push('Rendered a GPU direct-light draft in the desktop viewport');
      } else {
        // Finish independent authoring checks and fail the receipt with the actual panel message.
        errors.push('Missing GPU draft after preview request: '+await lighting.innerText());
      }
    }
    console.log('LIGHTING',await lighting.innerText());
    await expect(page.getByRole('button',{name:'Bake lighting & rebuild',exact:true,includeHidden:true})).toHaveCount(1);
    await record('Lighting');
    await click('button','BSP Connections');
    await record('BSP Connections');
    await chooseTool(page,'Tag editor');
    await record('Tag editor');
    await chooseTool(page,'Build & playtest');
    await record('Build & playtest');
    await createMultiplayerMap(page,'Creator handoff','haloCustomEdition');
    await chooseTool(page,'Level editor');
    await record('Blank level');
    await click('button','BSP Workshop',page.getByRole('group',{name:'Geometry authoring mode'}));
    await page.getByRole('checkbox',{name:'Include 4 player starts'}).uncheck();
    await click('button','Start with one room');
    const workshop=page.getByRole('region',{name:'Native BSP Workshop'});
    await expect(workshop).toBeVisible({timeout:15000});
    await expect(workshop).toHaveAttribute('data-source-valid','false');
    await record('BSP Workshop');
    const shapes=workshop.locator('.bsp-shape-toolbar details');
    if(!await shapes.evaluate(element=>element.open))await shapes.locator('summary').click();
    await expect(workshop.getByRole('button',{name:'Place BSP flat square',exact:true})).toBeVisible();
    await record('BSP shapes');
    await shapes.locator('summary').click();
    const materialSettings=workshop.locator('summary').filter({hasText:'Halo material paths & player starts'});
    if(!await materialSettings.evaluate(element=>element.parentElement.open))await materialSettings.click();
    const bakePanel=workshop.locator('.gs-native-bsp-lighting');
    if(!await bakePanel.evaluate(element=>element.open))await bakePanel.locator(':scope > summary').click();
    const quality=bakePanel.getByLabel('Native lighting bake quality',{exact:true});
    for(const value of ['final','draft']){
      await quality.selectOption(value);
      await expect(quality).toHaveValue(value);
    }
    await expect(bakePanel.getByRole('button',{name:'Bake lighting & rebuild',exact:true})).toBeVisible();
    await record('Workshop lighting');
    await page.getByRole('group',{name:'Geometry authoring mode'}).getByRole('button',{name:/^(QuickForge|Objects & gameplay)$/}).click();
    await chooseTool(page,'Creator Studio');
    await click('tab','Game modes');
    const modes=page.getByLabel('Map mode',{exact:true});
    await modes.selectOption('king');
    await record('King');
    await click('button','Place hills in Level Editor');
    await expect(page.getByRole('button',{name:/Add four-corner hill/})).toBeFocused();
    await chooseTool(page,'Creator Studio');
    for(const mode of ['firefight','zombie','campaign']){
      await modes.selectOption(mode);
      await expect(modes).toHaveValue(mode);
      await record(mode);
    }
    for(const tab of ['Logic / Events','Extraction','Cinematic timeline','Mission director']){
      await click('tab',tab);
      await record(tab);
    }
    await click('button','Place mission area');
    const trigger=page.getByRole('region',{name:'Asset library panel',exact:true}).getByRole('button',{name:'Trigger volume',exact:true});
    await expect(trigger).toBeFocused();
    await trigger.click();
    const inspector=page.getByRole('region',{name:'Campaign objective'});
    await expect(inspector).toBeVisible();
    await inspector.getByText('Use campaign starting loadout').click();
    await inspector.getByText('Add objective',{exact:true}).click();
    await expect(inspector).toContainText('Used by');
    await page.keyboard.press('Control+z');
    await expect(inspector.getByText('Add objective',{exact:true})).toBeVisible();
    await page.keyboard.press('Control+y');
    await expect(inspector).toContainText('Used by');
    await inspector.getByText('Open Mission Director').click();
    await page.keyboard.press('Control+s');
    await record('Campaign objective');
    await click('button','Place AI encounters');
    await record('AI encounters');
    await chooseTool(page,'Machinima');
    await record('Machinima');
    const savedEntry=(await invoke('bootstrap',{})).entries.find(e=>e.title==='Creator handoff');
    expect(savedEntry).toBeTruthy();
    const saved=(await invoke('open_project',{id:savedEntry.id})).project;
    expect(saved.quickForge.workshop.brushes).toHaveLength(1);
    expect(saved.quickForge.gameMode).toBe('campaign');
    expect(saved.studio.missions).toHaveLength(1);
    receipt.checks.push('Saved Workshop room and campaign objective read back from native project. Both radiosity qualities selected, no bake run.');
    expect(hash(await fs.readFile(map))).toBe(original);
    receipt.checks.push('Source inspection and blank CE project, King placement route and campaign objective history');
  }
  if (process.env.SPARK_VERIFY_BACKGROUND_DISCOVERY) {
    expect(typeof boot.discoveringInstallations).toBe('boolean');
    await expect(page.getByRole('region',{name:'Starting Project Guilty Spark'})).toBeHidden();
    expect(receipt.workspaceReadyMs).toBeLessThan(5000);
    await expect.poll(()=>page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('startup_status').then(status=>status.ready)),{timeout:30000}).toBe(true);
    const ready=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('bootstrap'));
    expect(ready.discoveringInstallations).toBe(false);
    receipt.backgroundDiscovery={firstSnapshotPending:boot.discoveringInstallations,windowShellMs:receipt.windowShellMs,workspaceReadyMs:receipt.workspaceReadyMs,completed:true};
    receipt.checks.push('Map library startup is independent of the Halo discovery state');
  }

  if (process.env.SPARK_LEVEL_TOOLBAR_MAP) {
    const map = path.resolve(process.env.SPARK_LEVEL_TOOLBAR_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    await page.reload();
    await chooseTool(page, 'Map library');
    await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(page, 'Level editor');
    const header=page.locator('#gs-window-header'), bar=page.locator('.viewport-toolbar:visible');
    const title=header.getByText('Level Editor',{exact:true});
    const tools=bar.getByRole('group',{name:'Map editing controls',exact:true});
    const target=tools.getByRole('combobox',{name:'Editing target',exact:true});
    await expect(target).toHaveValue('auto');
    await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible({timeout:60000});
    await expect(page.locator('.level-editor-context')).toHaveCount(0);
    const checkTitle=async()=>{
      const bounds=await header.boundingBox(), name=await title.boundingBox();
      const space=await header.locator('.gs-titlebar-drag-space').boundingBox();
      expect(bounds.height).toBeLessThanOrEqual(32);
      expect(name.x+name.width/2).toBeCloseTo(bounds.x+bounds.width/2,0);
      expect(name.x).toBeGreaterThanOrEqual(space.x-1);
      expect(name.x+name.width).toBeLessThanOrEqual(space.x+space.width+1);
    };
    const height=()=>bar.evaluate(node=>node.getBoundingClientRect().height);
    const library=page.locator('.gs-workspace-panel[data-panel-id="asset-library"][data-dock="bottom"]');
    const checkLibraryWidth=async()=>{
      await expect(library).toBeVisible();
      const measure=()=>library.evaluate(panel=>{
        const bounds=panel.getBoundingClientRect(),dock=panel.parentElement.getBoundingClientRect();
        return {drawer:bounds.width,dock:dock.width,gap:Math.max(Math.abs(bounds.left-dock.left),Math.abs(bounds.right-dock.right))};
      });
      await expect.poll(async()=>(await measure()).gap).toBeLessThanOrEqual(1);
      return measure();
    };
    const wideLibrary=await checkLibraryWidth();
    await checkTitle();
    const wideHeight=await height();
    expect(wideHeight).toBeLessThanOrEqual(36);
    await page.screenshot({path:path.join(root,'level-toolbar-desktop.png')});
    await page.setViewportSize({width:800,height:600});
    const narrowLibrary=await checkLibraryWidth();
    await checkTitle();
    const dockedNarrowHeight=await height();
    const checkOverflow=async()=>expect(await bar.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    await checkOverflow();
    await page.screenshot({path:path.join(root,'level-toolbar-800-docked.png')});
    const closeInspector=page.getByRole('button',{name:'Close Inspector',exact:true});
    await closeInspector.click();
    await expect(closeInspector).toBeHidden();
    await expect.poll(height).toBeLessThanOrEqual(76);
    await checkTitle();
    const narrowHeight=await height();
    expect(narrowHeight).toBeLessThanOrEqual(76);
    await checkOverflow();
    await page.screenshot({path:path.join(root,'level-toolbar-800.png')});
    await target.selectOption('source');
    await expect(target).toHaveValue('source');
    await tools.getByRole('button',{name:'BSP Connections',exact:true}).click();
    const construction=page.getByRole('region',{name:'Construction panel',exact:true});
    await expect(construction).toBeVisible();
    await construction.getByRole('button',{name:'Close Construction',exact:true}).click();
    await tools.getByRole('button',{name:'New QuickForge map',exact:true}).click();
    await page.getByRole('button',{name:'Return to open map',exact:true}).click();
    await expect(target).toHaveValue('auto');
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.levelToolbar={centeredTitle:true,wideHeight,narrowHeight,dockedNarrowHeight,mapControls:true,originalHash};
    receipt.assetLibraryWidth={wide:wideLibrary,narrow:narrowLibrary};
    receipt.checks.push('Centered Level Editor title and unified toolbar on an existing native Halo map');
  }

  if (process.env.SPARK_QUEUED_MAP_SEARCH) {
    const paths=JSON.parse(process.env.SPARK_QUEUED_MAP_SEARCH);
    const hashes=await Promise.all(paths.map(async file=>hash(await fs.readFile(file))));
    await chooseTool(page,'Map library');
    await page.getByRole('button',{name:'Multi Map Batch Editing',exact:true}).click();
    const drop=page.locator('[data-batch-source-drop]:visible');
    await drop.scrollIntoViewIfNeeded();
    const bounds=await drop.boundingBox();
    expect(await page.evaluate(detail=>!window.dispatchEvent(new CustomEvent('guilty-spark-map-source-drop',{
      cancelable:true,detail,
    })),{paths,x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2})).toBe(true);
    const picker=page.getByLabel('Choose open map',{exact:true});
    await expect(picker).toContainText(String(paths.length),{timeout:60000});
    await picker.click();
    const popup=page.locator('.gs-map-switcher-popup');
    const search=popup.getByRole('searchbox');
    const rows=popup.getByRole('menuitemradio');
    await expect(rows).toHaveCount(paths.length);
    await search.fill('QuickForge');
    await expect(rows).toHaveCount(0);
    await search.fill('MCC');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(path.basename(paths[1],'.map'));
    await search.fill('  custom edition  ');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(path.basename(paths[0],'.map'));
    await search.press('Enter');
    await expect(popup).toBeHidden();
    await expect(page.locator('[data-map-tab-id] [aria-selected=true]')).toContainText(path.basename(paths[0],'.map'),{timeout:30000});
    expect(await Promise.all(paths.map(async file=>hash(await fs.readFile(file))))).toEqual(hashes);
    receipt.checks.push('Queued CE and MCC map search by edition and keyboard activation');
  }
  if (process.env.SPARK_BATCH_LIBRARY_MAPS) {
    const maps=JSON.parse(process.env.SPARK_BATCH_LIBRARY_MAPS).map(file=>path.resolve(file));
    if (maps.length!==2 || new Set(maps).size!==2) throw Error('Batch smoke needs two distinct saved Custom Edition maps');
    const originals=await Promise.all(maps.map(async file=>hash(await fs.readFile(file))));
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const invaderDirectory=process.env.SPARK_BATCH_LIBRARY_INVADER;
    const mccKit=process.env.SPARK_BATCH_LIBRARY_MCC_KIT;
    const mccTags=process.env.SPARK_BATCH_LIBRARY_MCC_TAGS;
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,
      resourceDirectory:path.dirname(maps[0]),...(invaderDirectory && {invaderDirectory:path.resolve(invaderDirectory)}),
      ...(mccKit && {hekDirectory:path.resolve(mccKit),hekFlavor:'h1aEk'}),
      ...(mccTags && {hekTagsDirectory:path.resolve(mccTags)})}});
    if (mccKit && !mccTags) await call('prepare_mcc_conversion_tools',{sdkArchive:path.join(path.resolve(mccKit),'HCEEK.7z')});
    const firstImport=await call('import_map_sources',{paths:[maps[0]],single:false});
    expect(firstImport.failures).toEqual([]);
    const first=firstImport.entries[0];
    await page.reload();
    await chooseTool(page,'Map library');
    const command=page.getByRole('button',{name:'Multi Map Batch Editing',exact:true});
    const panel=page.getByRole('region',{name:'Multi Map Batch Editing',exact:true});
    const card=page.locator('.map-card[data-project-id="'+first.id+'"]');
    await expect(card).toBeVisible();
    expect((await card.boundingBox()).height).toBeLessThan(145);
    await expect(panel).toBeHidden();
    await page.screenshot({path:path.join(root,'map-library-compact.png')});
    await command.click();
    const drop=panel.locator('[data-batch-source-drop]');
    await card.dragTo(drop);
    await expect(panel.getByText('Maps · 1 selected',{exact:true})).toBeVisible();
    const bounds=await drop.boundingBox();
    const consumed=await page.evaluate(({source,x,y})=>!window.dispatchEvent(new CustomEvent('guilty-spark-map-source-drop',{
      cancelable:true,detail:{paths:[source],x,y},
    })),{source:maps[1],x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2});
    expect(consumed).toBe(true);
    await expect(panel.getByText('Maps · 2 selected',{exact:true})).toBeVisible({timeout:60000});
    const fields=panel.getByRole('listbox',{name:'Editable tag field',exact:true});
    await expect(fields).toBeVisible({timeout:60000});
    const names=()=>fields.getByRole('option').evaluateAll(options=>options.map(option=>option.value));
    const initial=await names();
    expect(initial.length).toBeGreaterThan(0);
    const shared=initial.map(option=>JSON.parse(option));
    const ids=shared[0].matchingProjectIds;
    expect(ids).toHaveLength(2);
    expect(ids).toContain(first.id);
    expect(shared.every(field=>field.matchingProjectIds.length===2&&field.matchingProjectIds.every(id=>ids.includes(id)))).toBe(true);
    const next=panel.getByRole('button',{name:'Next fields',exact:true});
    let nextPage=false;
    if (await next.count() && await next.isEnabled()) {
      await next.click();
      await expect(fields.getByRole('option').first()).toBeVisible({timeout:60000});
      await expect.poll(names).not.toEqual(initial);
      expect((await names()).every(option=>!initial.includes(option))).toBe(true);
      nextPage=true;
    }
    const search=panel.getByRole('searchbox',{name:'Tag or field',exact:true});
    await search.fill('weapons/pistol/pistol ready-time');
    const sharedPistol=fields.getByRole('option',{name:/Ready time/});
    await expect(sharedPistol).toHaveCount(1,{timeout:60000});
    await fields.selectOption(await sharedPistol.getAttribute('value'));
    await panel.getByRole('spinbutton',{name:'New value',exact:true}).fill('1.5');
    const repairVehicles=process.env.SPARK_BATCH_REPAIR_VEHICLES==='1';
    if(repairVehicles){
      const repair=panel.getByRole('checkbox',{name:'Repair stock CE vehicle tags'});
      await expect(repair).not.toBeChecked();
      await panel.getByRole('button',{name:'Review every map',exact:true}).click();
      await expect(panel.getByRole('list',{name:'Per-map review'})).toBeVisible({timeout:60000});
      await repair.check();
      await expect(panel.getByRole('list',{name:'Per-map review'})).toHaveCount(0);
    }
    await panel.getByRole('button',{name:'Review every map',exact:true}).click();
    const reviewed=panel.getByRole('list',{name:'Per-map review',exact:true});
    await expect(reviewed.getByRole('listitem')).toHaveCount(2,{timeout:60000});
    for (const file of maps) await expect(reviewed).toContainText(new RegExp(path.basename(file,'.map'),'i'));
    const reviewReady=await panel.getByRole('button',{name:'Build and verify batch',exact:true}).isEnabled();
    const reviewRows=await reviewed.getByRole('listitem').allTextContents();
    let build;
    if (invaderDirectory && reviewReady) {
      await panel.getByRole('button',{name:'Build and verify batch',exact:true}).click();
      const results=panel.getByRole('list',{name:'Per-map build results',exact:true});
      const alert=panel.getByRole('alert');
      await expect.poll(async()=>await results.count()>0||await alert.count()>0,{timeout:600000}).toBe(true);
      build={published:await panel.getByRole('button',{name:'Open batch output',exact:true}).count()===1,
        rows:await results.getByRole('listitem').allTextContents(),problem:await alert.first().textContent({timeout:250}).catch(()=>null)};
    }
    expect(await Promise.all(maps.map(async file=>hash(await fs.readFile(file))))).toEqual(originals);
    receipt.libraryBatch={maps:maps.map((file,index)=>({name:path.basename(file),sourceSha256:originals[index]})),
      savedCardDrop:true,mapSourceDrop:true,sharedFields:initial.length,nextPage,reviewReady,reviewRows,build,toolchain:mccKit?'MCC H1A':invaderDirectory?'Invader':'unconfigured'};
    if(repairVehicles){
      expect(build?.published).toBe(true);
      expect(build.rows).toHaveLength(maps.length);
      for(const row of build.rows)expect(row).toContain('verified');
      receipt.checks.push('Opt-in stock vehicle repairs and verified per-map compilation');
    }
    receipt.checks.push('Compact map library, two map drops, shared field discovery and native batch review');
    await page.screenshot({path:path.join(root,'map-library-batch.png')});
  }

  if (process.env.SPARK_TOOLS_MENU_MAP) {
    const map = path.resolve(process.env.SPARK_TOOLS_MENU_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    await page.reload();
    await chooseTool(page, 'Map library');
    await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: opened.project.title, exact: true }) }).click();
    await page.getByRole('button', { name: 'Close Objects', exact: true }).click();
    await page.getByLabel('More workspace drawers', { exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Workspace drawers', exact: true });
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    expect(box.width).toBeLessThanOrEqual(200);
    for (const row of await menu.locator('[role^="menuitem"]').all()) {
      await expect(row).toHaveCSS('justify-content', /^(flex-start|flow-start)$/);
      await expect(row).toHaveCSS('text-align', 'left');
      await expect(row).toHaveCSS('min-height', '24px');
      await expect(row).toHaveCSS('gap', '5px');
    }
    await page.screenshot({ path: path.join(root, 'compact-tools-menu.png') });
    await menu.getByRole('menuitemcheckbox', { name: 'Objects', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Objects panel', exact: true })).toBeVisible();
    await expect(menu).toBeHidden();
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.toolsMenu = { width: box.width, leftAligned: true, gap: 5, drawerOpened: true, originalHash };
    receipt.checks.push('Compact left-aligned Tools menu and existing drawer command on a preserved Halo map');

    if (process.env.SPARK_COMPACT_BUTTONS === '1') {
      const compact = async button => {
        await expect(button).toBeVisible();
        await expect(button).toHaveCSS('min-height', '24px');
        const rect = await button.boundingBox();
        expect(rect.height).toBeCloseTo(24, 0);
      };
      const tags = new Map(opened.inspection.tags.map(tag => [tag.id, tag]));
      const object = opened.project.scene.find(item => item.kind === 'Scenery' &&
        tags.get(item.tagId)?.fields.some(field => field.key === 'bounding-radius'));
      expect(object).toBeDefined();
      const outliner = page.getByRole('complementary', { name: 'World Outliner', exact: true });
      await outliner.getByRole('textbox', { name: 'Search scene objects', exact: true }).fill(object.name);
      await outliner.getByRole('button', { name: object.name, exact: true }).first().click();
      const selection = page.getByRole('group', { name: 'Selected object actions', exact: true });
      await compact(selection.getByRole('button', { name: 'Object tags', exact: true }));
      await selection.getByRole('button', { name: 'Object tags', exact: true }).click();
      const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
      const shared = inspector.getByRole('tabpanel', { name: 'Shared tag', exact: true });
      const related = shared.locator('details').filter({has:page.locator('summary',{hasText:'Related tags'})});
      await related.locator('summary').click();
      await compact(related.getByRole('button').first());
      await compact(shared.getByRole('button', { name: 'Open in full Tag editor', exact: true }));
      await compact(inspector.getByRole('button', { name: 'Close Inspector', exact: true }));
      await compact(page.getByRole('button', { name: 'Import model', exact: true }));
      await compact(page.getByRole('button', { name: 'Runtime and tool details', exact: true }));
      await page.screenshot({ path: path.join(root, 'compact-shared-tag-buttons.png') });
      await chooseTool(page, 'Build & playtest');
      await compact(page.getByRole('button', { name: 'Refresh checks', exact: true }));
      await chooseTool(page, 'Start here');
      await compact(page.getByRole('button', { name: 'Start guided walkthrough', exact: true }));
      await chooseTool(page, 'Map library');
      await compact(page.getByRole('button', { name: 'Import map or archive', exact: true }));
      receipt.buttonDensity = { buttonHeight: 24, inspector: true, viewport: true, assetLibrary: true,
        runtimeShelf: true, build: true, startHere: true, mapLibrary: true };
      receipt.checks.push('24 px desktop actions in the Inspector, viewport, Asset Library, runtime shelf, Build, Start here and Map Library');
    }
  }

  if (process.env.SPARK_START_HERE_ACCEPTANCE==='1') {
    await chooseTool(page,'Start here');
    const setup=page.getByRole('region',{name:'First launch Halo setup',exact:true});
    await expect(page.getByRole('heading',{name:'Start here',exact:true})).toBeVisible();
    const group=setup.getByRole('group',{name:'Your Halo edition',exact:true});
    await expect(group.getByRole('button')).toHaveCount(6);
    const runtime=group.getByRole('button',{name:'Halo Custom Edition',exact:true});
    await runtime.press('Enter');
    await expect(runtime).toHaveAttribute('aria-pressed','true');
    const grid=await group.evaluate(element=>({
      gap:getComputedStyle(element).gap,
      columns:getComputedStyle(element).gridTemplateColumns.split(' ').length,
      height:element.getBoundingClientRect().height,
    }));
    expect(grid.gap).toBe('5px');
    const picker=setup.locator('.gs-setup-flavor');
    expect(await picker.evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(2);
    if (await page.evaluate(()=>innerWidth>=1200)) {
      expect(grid.columns).toBe(3);
      expect(grid.height).toBeLessThan(270);
    }
    const legacy=setup.getByRole('region',{name:'Legacy import and export targets',exact:true});
    const paths=page.getByRole('region',{name:'What do you want to do?',exact:true});
    await expect(legacy).toContainText(/Halo PC, Xbox, Demo, Mac and HaloMD/);
    await expect(paths.getByRole('button',{name:'Open a map',exact:true})).toHaveAttribute('aria-pressed','true');
    await paths.getByRole('button',{name:'Restore an old mod',exact:true}).click();
    await expect(paths.getByRole('button',{name:'Open map or archive…',exact:true})).toBeVisible();
    await page.screenshot({path:path.join(root,'compact-start-here.png')});
    await setup.getByRole('button',{name:'Continue to tools',exact:true}).click();
    const playtest = setup.getByRole('region',{name:'Playtest in Halo',exact:true});
    await expect(playtest).toContainText('Halo Custom Edition');
    await expect(setup.getByRole('button',{name:'Choose map file…',exact:true})).toBeEnabled();
    await expect(setup.getByRole('button',{name:'Map Library',exact:true})).toBeEnabled();
    await expect(setup.getByRole('button',{name:'Choose map tools folder…',exact:true})).toBeEnabled();
    await playtest.getByRole('button',{name:'Game setup',exact:true}).click();
    await expect(setup.getByRole('region',{name:'Custom Edition installation',exact:true})).toBeVisible();
    await playtest.getByRole('button',{name:'Game setup',exact:true}).click();
    await setup.getByRole('button',{name:'Skip tool setup',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Learning center',exact:true})).toBeVisible();
    const after=await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('bootstrap'));
    expect(after.settings.preferredHalo).toBe('haloCustomEdition');
    expect(after.settings.onboardingCompleted).toBe(true);
    await chooseTool(page,'Start here');
    await page.getByRole('button',{name:'Change Halo or tools',exact:true}).click();
    await setup.getByRole('group',{name:'Your Halo edition',exact:true}).getByRole('button',{name:'Halo CE in MCC',exact:true}).click();
    await setup.getByRole('button',{name:'Continue to tools',exact:true}).click();
    const detection = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('halo_setup_report'));
    const detectedMccArchive = detection.kits.some(kit => kit.generation.startsWith('h1aEk') &&
      kit.tools.some(tool => tool.name === 'tool.exe' && tool.sha256) &&
      kit.sdkArchive?.state.startsWith('7z signature checked'));
    const build = setup.getByRole('region',{name:'Build a map',exact:true});
    if (detectedMccArchive)
      await expect(build.getByRole('button',{name:'Prepare map tools',exact:true})).toBeEnabled();
    await expect(setup.getByRole('textbox',{name:'Setup Map Builder folder',exact:true})).toHaveCount(0);
    await expect(setup.getByRole('button',{name:'Skip tool setup',exact:true})).toBeInViewport();
    await page.screenshot({path:path.join(root,'connect-tools-mcc.png')});
    const desktop = await page.evaluate(() => ({width: innerWidth, height: innerHeight}));
    await page.setViewportSize({width:800,height:600});
    await expect(setup.getByRole('button',{name:'Skip tool setup',exact:true})).toBeInViewport();
    await page.screenshot({path:path.join(root,'connect-tools-800.png')});
    await page.setViewportSize(desktop);
    await setup.getByRole('button',{name:'Setup details',exact:true}).click();
    await expect(setup.getByRole('textbox',{name:'Setup Map Builder folder',exact:true})).toBeVisible();
    await expect(setup.getByRole('region',{name:'Project and export folders',exact:true})).toBeVisible();
    receipt.startHere={...grid,choices:6,keyboardSelection:true,legacyTargets:true,settingsPersistence:true,
      directMapAction:true,optionalToolSetup:true,manualPathsAvailable:true,detectedMccArchive,narrowLayout:true};
    receipt.checks.push('Start here separates opening maps, playtesting and building with optional setup and available manual paths');
  }
  if (process.env.SPARK_HOME_LIBRARY_QA === '1') {
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, preferredHalo: 'mccSteam', autoBuild: false } });
    const mapFolder = process.env.SPARK_HOME_LIBRARY_MAPS;
    if (mapFolder) {
      await call('import_paths', { paths: ['bloodgulch', 'wizard', 'sidewinder', 'hangemhigh'].map(name =>
        path.resolve(mapFolder, name + '.map')) });
    }
    await page.evaluate(() => {
      const key = 'guilty-spark-map-session-v1:global:window:main';
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      saved['layout.library'] = { version: 1, focus: false, panels: {
        inspector: { open: true, dock: 'right', width: 364, height: 420, x: 0, y: 0, pinned: false },
      } };
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await page.reload();
    await chooseTool(page, 'Map library');
    const library = page.locator('.library-page');
    const header = library.locator('.library-header');
    const overview = library.locator('.library-overview');
    await expect(overview.locator('.library-showcase')).toHaveCount(0);
    const switcher=page.locator('.gs-spark-navigation');
    await switcher.click();
    await expect(page.locator('.gs-navigation-drawer')).toBeVisible();
    await switcher.click({button:'right'});
    await expect(page.locator('.gs-navigation-drawer')).toBeHidden();
    const showcase=page.locator('.gs-spark-emblem');
    const runtimes = overview.getByRole('group', { name: 'Your Halo installations', exact: true });
    await expect(page.locator('#gs-window-header').getByRole('heading', { name: 'Map library', exact: true })).toBeVisible();
    await expect(overview).toHaveCSS('gap', '5px');
    await expect(page.locator('.gs-workspace-shell[data-workspace=library] .gs-workspace-content')).toHaveCSS('padding-right', '0px');
    const picker = page.locator('.gs-model-options').getByRole('combobox', { name: 'Home model', exact: true });
    await expect(picker).toHaveValue('automatic');
    const preview = showcase.locator('.home-native-model .native-model-preview');
    const canvas = preview.locator('canvas');
    await expect(preview).toHaveAttribute('data-model-first-frame', 'true', { timeout: 90000 });
    await expect(canvas).toHaveAttribute('data-gs-animation', /verified-skeletal-animation/);
    const pose = () => canvas.evaluate(node => JSON.parse(node.dataset.gsShowcasePose || '{}'));
    const view = await canvas.boundingBox();
    const stage = await showcase.boundingBox();
    const controls = await overview.locator('.library-overview-controls').boundingBox();
    const runtimeButtons = await runtimes.boundingBox();
    expect(controls.width).toBeGreaterThan((await overview.boundingBox()).width*.95);
    expect(runtimeButtons.width).toBeGreaterThan(0);
    expect(stage.x).toBeLessThan(55);
    expect(stage.y).toBeLessThan(50);
    expect(view.height).toBeGreaterThan(20);
    expect(view.height).toBeLessThanOrEqual(stage.height+1);
    await expect(preview).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(preview).toHaveCSS('background-image','none');
    await expect(showcase).toHaveCSS('filter','none');
    await expect(showcase).toHaveCSS('mask-image','none');
    await expect(showcase.locator('img[data-spark-emblem]')).toBeHidden();
    await page.keyboard.press('Escape');
    const cx=view.x+view.width/2,cy=view.y+view.height/2;
    await page.mouse.move(cx,cy+340);
    await expect.poll(async()=> (await pose()).screenElevation).toBeLessThan(-.12);
    await expect.poll(async()=> Math.abs((await pose()).screenHeading)).toBeLessThan(.025);
    console.log('BELOW',JSON.stringify({view,pose:await pose()}));
    await page.mouse.move(view.x+1,cy-4);
    await expect.poll(async () => (await pose()).screenHeading).toBeLessThan(-.05);
    await expect.poll(async () => Math.abs((await pose()).screenRoll)).toBeLessThan(.10);
    const left = await pose();
    await page.mouse.move(cx+400,cy+65);
    await expect.poll(async () => (await pose()).screenHeading).toBeGreaterThan(.05);
    await expect.poll(async () => Math.abs((await pose()).screenRoll)).toBeLessThan(.10);
    const right = await pose();
    expect(left.pitch).toBeLessThan(right.pitch);
    if (mapFolder) {
      await expect(library.locator('.map-card')).toHaveCount(4);
      const firstCard = await library.locator('.map-card').first().boundingBox();
      expect(firstCard.y).toBeGreaterThan(stage.y + stage.height);
      expect(firstCard.y + firstCard.height).toBeLessThan(await page.evaluate(() => innerHeight));
    }
    await page.mouse.move(view.x + view.width / 2, stage.y - 3);
    await page.screenshot({ path: path.join(root, 'map-library-spark.png') });
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await page.setViewportSize({ width: 800, height: 600 });
    // Wait for the WebGL canvas to follow the responsive portrait after resize.
    const portraitSized = () => canvas.evaluate(node => {
      const stage = node.closest('.gs-spark-emblem').getBoundingClientRect();
      const view = node.getBoundingClientRect();
      return Math.abs(stage.width-view.width)<.5 && Math.abs(stage.height-view.height)<.5;
    });
    await expect.poll(portraitSized).toBe(true);
    const narrowStage = await showcase.boundingBox(), narrowModel = await canvas.boundingBox();
    expect(narrowModel.x + narrowModel.width / 2).toBeCloseTo(narrowStage.x + narrowStage.width / 2, 0);
    expect(narrowModel.height).toBeGreaterThan(20);
    const narrowTitle = await page.locator('#gs-window-header').getByRole('heading', { name: 'Map library', exact: true }).boundingBox();
    const narrowActions = await header.locator('.page-actions').boundingBox();
    expect(narrowActions.y).toBeGreaterThanOrEqual(narrowTitle.y + narrowTitle.height);
    expect(narrowActions.y).toBeCloseTo((await header.boundingBox()).y,0);
    const narrowRuntime = await runtimes.boundingBox();
    expect(narrowRuntime.width).toBeGreaterThan(0);
    expect(narrowStage.width).toBeLessThanOrEqual(230);

    expect(await library.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(root, 'map-library-spark-800.png') });
    await page.setViewportSize(viewport);
    await expect.poll(portraitSized).toBe(true);
    await switcher.click({button:'right'});
    await picker.selectOption('character:johnson');
    await expect(preview).toHaveAttribute('data-model-variant', 'sgt_johnson-100', { timeout: 90000 });
    await expect(preview).toHaveAttribute('data-model-first-frame', 'true', { timeout: 90000 });
    const playback = () => canvas.evaluate(node => JSON.parse(node.dataset.gsAnimation || '{}'));
    const sample = await playback();
    expect(sample.name).toMatch(/^stand .*idle/i);
    expect(sample.source).toBe('verified-skeletal-animation');
    await expect.poll(async () => (await playback()).samplePosition).not.toEqual(sample.samplePosition);
    await expect(showcase).toHaveCSS('filter','none');
    const options=page.locator('.gs-model-options');
    const clips=options.getByLabel('Showcase animation',{exact:true});
    await expect(clips).toBeVisible();
    await options.getByRole('button',{name:'Pause showcase animation'}).click();
    await expect.poll(async()=>(await playback()).playing).toBe(false);
    await expect(page.locator('.gs-navigation-drawer')).toBeHidden();
    if(await clips.locator('option').count()>1){
      await clips.selectOption({index:1});
      await expect.poll(async()=>(await playback()).name).toBe(await clips.locator('option').nth(1).textContent());
      await clips.selectOption({index:0});
    }
    await options.getByRole('button',{name:'Play showcase animation'}).click();
    await expect.poll(async()=>(await playback()).playing).toBe(true);
    await page.screenshot({ path: path.join(root, 'map-library-johnson.png') });
    const hash = await preview.getAttribute('data-model-source-hash');
    await expect(preview).toHaveAttribute('data-head-portrait','true');
    await picker.selectOption('character:cortana');
    await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:90000});
    await expect(preview).toHaveAttribute('data-head-portrait','true');
    await expect(preview).not.toHaveAttribute('data-model-variant','sgt_johnson-100');
    await page.screenshot({ path: path.join(root, 'map-library-cortana.png') });
    receipt.homeLibrary = { fullWidth: true, integratedShowcase: true, cornerModel: true, previewWidth: stage.width, narrowPreviewWidth: narrowStage.width, modelHeight: view.height, narrowModelHeight: narrowModel.height, preservedLayout: true, gap: 5, left, right,
      johnson: { name: sample.name, bones: sample.bones, hash, moving: true } };
    receipt.checks.push('Full-width Map Library with a transparent corner model, upright Spark tracking and animated Johnson');
  }
  if (process.env.SPARK_INSPECTOR_MAP) {
    const map = path.resolve(process.env.SPARK_INSPECTOR_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    const tags = new Map(opened.inspection.tags.map(tag => [tag.id, tag]));
    const object = opened.project.scene.find(item => item.kind === 'Scenery' &&
      tags.get(item.tagId)?.fields.some(field => field.key === 'bounding-radius'));
    expect(object).toBeDefined();
    const fieldKey = 'bounding-radius';
    await page.reload();
    const openMap = async () => {
      await chooseTool(page, 'Map library');
      await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: opened.project.title, exact: true }) }).click();
    };
    await openMap();
    const viewport = page.getByTestId('viewport');
    const searchObjects = page.getByLabel('Search scene objects', { exact: true });
    if (process.env.SPARK_OUTLINER_DOCK_ACCEPTANCE === '1') {
      const outliner = page.getByRole('region', { name: 'Objects panel', exact: true });
      const shortcut = page.getByRole('button', { name: 'World Outliner', exact: true });
      await expect(outliner).toHaveAttribute('data-dock', 'left');
      await searchObjects.fill(object.name);
      await dragWorkspaceDrawer(page, outliner, { x: 200, y: 115 });
      await expect(outliner).toHaveAttribute('data-dock', 'float');
      await dragWorkspaceDrawer(page, outliner, { x: 10, y: 115 });
      await expect(outliner).toHaveAttribute('data-dock', 'left');
      await dragWorkspaceDrawer(page, outliner, { x: 200, y: 115 });
      await expect(outliner).toHaveAttribute('data-dock', 'float');
      await shortcut.click();
      await expect(outliner).toHaveAttribute('data-dock', 'left');
      await shortcut.click();
      await expect(outliner).toBeHidden();
      await shortcut.click();
      await expect(outliner).toHaveAttribute('data-dock', 'left');
      await expect(searchObjects).toHaveValue(object.name);

      await dragWorkspaceDrawer(page, outliner, { x: 200, y: 115 });
      const title = outliner.locator('.gs-panel-drag');
      const grip = await title.boundingBox();
      const y = grip.y + grip.height / 2;
      await page.mouse.move(grip.x + grip.width / 2, y);
      await page.mouse.down();
      const newWindow=page.context().waitForEvent('page',{timeout:30000});
      await page.mouse.move(6, y, { steps: 10 });
      const detached=await newWindow;
      await page.mouse.up();
      detached.on('pageerror', error => errors.push(String(error)));
      await expect(detached.locator('[data-panel-id=objects][data-detached=true]')).toBeVisible();
      await expect(detached.getByRole('textbox', { name: 'Search scene objects', exact: true })).toHaveValue(object.name);
      await detached.getByRole('button', { name: 'Return panel to workspace', exact: true }).click();
      await expect(outliner).toBeVisible({ timeout: 30000 });
      if (await outliner.getAttribute('data-dock') !== 'left') await shortcut.click();
      await expect(outliner).toHaveAttribute('data-dock', 'left');
      await expect(searchObjects).toHaveValue(object.name);
      receipt.outlinerDocking = { startsLeft: true, edgeSnap: true, railRestore: true, nativeDetachAndReturn: true };
      receipt.checks.push('World Outliner starts left, snaps back, restores from the rail, and still detaches into a native window');
    }
    await searchObjects.fill(object.name);
    await page.getByRole('complementary', { name: 'World Outliner', exact: true })
      .getByRole('button', { name: object.name, exact: true }).first().click();
    const drawer = page.getByRole('region', { name: 'Inspector panel', exact: true });
    await expect(drawer).toBeVisible();
    const detailPane = drawer.getByRole('tabpanel', { name: 'Details', exact: true });
    const tagPane = drawer.getByRole('tabpanel', { name: 'Shared tag', exact: true });
    const status = page.locator('.viewport-footer .viewport-status');
    const actions = status.getByRole('group', { name: 'Selected object actions', exact: true });
    const assetToggle = status.getByRole('button', { name: 'Asset Library', exact: true });
    await expect(actions).toContainText(object.name);
    await expect(actions).toHaveCSS('position', 'static');
    await expect(viewport.getByRole('group', { name: 'Selected object actions', exact: true })).toHaveCount(0);
    await assetToggle.click({ trial: true });
    await actions.getByRole('button', { name: 'Transform', exact: true }).click();
    await expect(detailPane.getByRole('textbox', { name: 'Object name', exact: true })).toHaveValue(object.name);
    await expect.poll(async () => {
      const view = await viewport.boundingBox(), panel = await drawer.boundingBox();
      return Math.abs(view.x + view.width - panel.x);
    }).toBeLessThanOrEqual(8);
    const width = (await viewport.boundingBox()).width;
    await actions.getByRole('button', { name: 'Object tags', exact: true }).click();
    await expect(tagPane).toBeVisible();
    expect((await viewport.boundingBox()).width).toBe(width);
    await expect(tagPane.getByRole('searchbox', { name: 'Find any map tag', exact: true })).toBeVisible();
    await expect(tagPane.locator('summary',{hasText:'Related tags'})).toBeVisible();
    await expect(tagPane.locator('details details')).toHaveCount(0);
    await expect(tagPane.locator('.tag-rename-panel summary')).toBeVisible();
    await expect(page.locator('[data-panel-id=object-tags],[data-panel-id=forge-inspector]')).toHaveCount(0);
    const radius = tagPane.getByRole('spinbutton', { name: 'Bounding radius', exact: true });
    const previous = await radius.inputValue(), updated = String(Number((Number(previous) + .125).toPrecision(7)));
    await radius.fill(updated);
    await radius.press('Tab');
    await expect(radius).toHaveValue(updated);
    await radius.focus();
    await page.keyboard.press('Control+z');
    await expect(radius).toHaveValue(previous);
    await radius.focus();
    await page.keyboard.press('Control+y');
    await expect(radius).toHaveValue(updated);
    await page.keyboard.press('Control+s');
    const savedProject = path.join(root, 'library', 'projects', opened.project.id, 'project.gsproject');
    const fieldEdit = project => project.tagEdits
      .find(edit => edit.tagId === object.tagId && edit.fieldKey === fieldKey)?.value;
    await expect.poll(async () => {
      try {
        return fieldEdit(JSON.parse(await fs.readFile(savedProject, 'utf8')));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      }
    }, { timeout: 30000 }).toBe(Number(updated));
    expect(fieldEdit((await call('open_project', { id: opened.project.id })).project)).toBe(Number(updated));
    await drawer.getByRole('button', { name: 'Close Inspector', exact: true }).click();
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Inspector', exact: true }).click();
    await expect(radius).toHaveValue(updated);
    await page.reload();
    await openMap();
    await expect(radius).toHaveValue(updated);
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    await page.screenshot({ path: path.join(root, 'combined-inspector.png') });
    await actions.getByRole('button', { name: 'Deselect object', exact: true }).click();
    await expect(actions).toHaveCount(0);
    await expect(assetToggle).toBeVisible();
    if(process.env.SPARK_FP_SWAP_QA==='1'){
      await drawer.getByRole('tab',{name:'Shared tag',exact:true}).click();
      const modelOf=t=>t.references.find(r=>r.label==='First-person model')?.targetId;
      const weapons=opened.inspection.tags.filter(t=>t.class==='weap'&&modelOf(t)!=null);
      const pistol=weapons.find(t=>t.path.endsWith('pistol')&&t.fields.some(f=>f.label==='First-person model'));
      expect(pistol,'This fixture needs an editable pistol model reference').toBeDefined();
      const donor=weapons.find(t=>t.path.endsWith('plasma_cannon')&&modelOf(t)!==modelOf(pistol))??
        weapons.find(t=>modelOf(t)!==modelOf(pistol)&&!tags.get(modelOf(t))?.external);
      expect(donor).toBeDefined();
      await tagPane.getByRole('searchbox',{name:'Find any map tag'}).fill(pistol.path);
      await tagPane.locator('.viewport-tag-related button').filter({hasText:/pistol · Weapon/i}).first().click();
      const picker=tagPane.getByLabel('First-person model',{exact:true});
      const preview=tagPane.locator('.gs-weapon-view .native-model-preview');
      await expect(preview).toHaveCount(0);
      await picker.selectOption(String(modelOf(donor)));
      for(const [key,weapon] of [['',donor],['Control+z',pistol],['Control+y',donor]]){
        if(key)await page.keyboard.press(key);
        await expect(picker).toHaveValue(String(modelOf(weapon)));
        await expect(preview).toHaveAttribute('data-model-tag',String(modelOf(weapon)));
        await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:45000});
        await expect(tagPane.getByText('Textures & materials · First person',{exact:true})).toBeVisible();
      }
      await tagPane.getByRole('button',{name:'Hide first-person model'}).click();
      await expect(preview).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(picker).toHaveValue(String(modelOf(pistol)));
      expect(hash(await fs.readFile(map))).toBe(originalHash);
      receipt.checks.push('Automatic first-person preview, Undo, Redo and restore · '+pistol.path+' → '+donor.path);
    }
    if(process.env.SPARK_SCENE_ACCEPTANCE==='1'){
      await expect(page.locator('.runtime-dock #gs-viewport-strip .viewport-footer')).toHaveCount(1);
      const bottom=page.locator('.runtime-dock .gs-strip-toggle');
      await bottom.click();
      await expect(status).toBeHidden();
      await bottom.click();
      await expect(status).toBeVisible();
      await drawer.getByRole('tab',{name:'Scene',exact:true}).click();
      const scene=drawer.getByRole('tabpanel',{name:'Scene',exact:true});
      const sun=scene.getByRole('spinbutton',{name:'Sun brightness',exact:true});
      const initialSun=await sun.inputValue();
      console.log('Scene baseline',initialSun);
      const preset=initialSun==='1.8'?'Night':'Sunset';
      await scene.getByRole('button',{name:preset,exact:true}).click();
      await expect(sun).toHaveValue(preset==='Night'?'0.3':'1.8');
      await page.keyboard.press('Control+z');
      await expect(sun).toHaveValue(initialSun);
      await expect(scene.getByRole('button',{name:'Bake lighting & rebuild',exact:true})).toBeVisible();
      await scene.locator('.gs-lightmap-pages > summary').click();
      const pages=scene.getByLabel('Lightmap image page',{exact:true});
      if(await pages.locator('option').count()>1)await pages.selectOption({index:1});
      await expect(scene.locator('.gs-lightmap-pages .material-lens-assignment')).toHaveCount(1);
      await scene.locator('summary').filter({hasText:'Material previews'}).click();
      await scene.getByLabel('Preview material',{exact:true}).selectOption({index:1});
      await expect(scene.locator('.material-lens-list .material-lens-assignment')).toHaveCount(1);
      receipt.checks.push('Combined dock collapse, Scene lighting preset and Undo, single material and page controls');
      await drawer.getByRole('tab',{name:'Shared tag',exact:true}).click();
      const weapon=opened.inspection.tags.find(tag=>tag.class==='weap'&&tag.path.endsWith('pistol')&&tag.references.some(r=>r.label==='First-person model'));
      expect(weapon).toBeDefined();
      await tagPane.getByRole('searchbox',{name:'Find any map tag'}).fill(weapon.path);
      await tagPane.locator('.viewport-tag-related button').filter({hasText:/pistol · Weapon/i}).first().click();
      await tagPane.getByRole('button',{name:'Preview first-person model'}).click();
      const fp=tagPane.locator('.gs-weapon-view .native-model-preview');
      await expect(fp).toHaveAttribute('data-model-tag',String(weapon.references.find(r=>r.label==='First-person model').targetId));
      await expect(fp).toHaveAttribute('data-model-first-frame','true',{timeout:45000});
      const fpIds=(await fp.getAttribute('data-model-shader-ids')).split(',').filter(Boolean);
      expect(fpIds.length).toBeGreaterThan(0);
      const fpSection=tagPane.locator('details.viewport-tag-section').filter({hasText:'Textures & materials · First person'});
      await expect(fpSection).toHaveCount(1);
      if(fpIds.length>1)await expect.poll(()=>fpSection.locator('select[aria-label="Object material"] option').evaluateAll(opts=>opts.map(o=>o.value))).toEqual(fpIds);
      else await expect(fpSection).toContainText(tags.get(Number(fpIds[0])).fields.length?'Bitmap':'no editable image slots');
      console.log('First-person material selection',fpIds);
      await tagPane.getByRole('button',{name:'Hide first-person model'}).click();
      await expect(fpSection).toHaveCount(0);
      receipt.checks.push('Rendered the selected first-person weapon and matched the Inspector to its shader slots');
      await page.keyboard.press('F11');
      await expect(page.locator('.gs-workspace-shell[data-slide-bars]')).toBeVisible({timeout:8000});
      const size=await page.evaluate(()=>[innerWidth,innerHeight]);
      await page.mouse.move(size[0]/2,size[1]/2);
      await expect.poll(()=>page.locator('#gs-window-header').evaluate(h=>h.getBoundingClientRect().bottom)).toBeLessThan(10);
      await page.mouse.move(size[0]/2,1);
      await expect.poll(()=>page.locator('#gs-window-header').evaluate(h=>h.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
      await page.mouse.move(size[0]/2,size[1]-1);
      await expect.poll(()=>page.locator('.runtime-dock').evaluate(h=>h.getBoundingClientRect().bottom-innerHeight)).toBeLessThan(1);
      await page.keyboard.press('F11');
      await expect(page.locator('.gs-workspace-shell[data-slide-bars]')).toHaveCount(0);
      receipt.checks.push('Fullscreen top and bottom edge reveal and F11 restore');
    }
    if(process.env.SPARK_MATERIAL_COPY_QA==='1'){
      const candidates = opened.project.scene.flatMap(item=>{
        if(!item.visible||item.sourceModel||item.tagId==null)return [];
        const mesh=opened.inspection.modelMeshes?.[item.tagId];
        const shaders=[...new Set((mesh?.materialRanges??[]).map(r=>r.shaderTagId))]
          .map(id=>tags.get(id)).filter(t=>t?.fields.some(f=>f.key==='shader-base-bitmap'&&f.targetClass==='bitm'));
        const unique=new Set(shaders.map(shader=>shader.fields.find(f=>f.key==='shader-base-bitmap').value));
        return unique.size>1?[{item,shaders}]:[];
      }).sort((a,b)=>b.shaders.length-a.shaders.length);
      const record=candidates.find(c=>c.item.kind==='Weapon')??candidates.find(c=>c.item.kind==='Vehicle')??candidates[0];
      if(!record)throw Error('No visible multi-material asset in the test map');
      const {item,shaders}=record;
      console.log('Material candidate',item.name,shaders.map(s=>s.path));
      await searchObjects.fill(item.name);
      await page.getByRole('complementary',{name:'World Outliner',exact:true})
        .getByRole('button',{name:item.name,exact:true}).first().click();
      await actions.getByRole('button',{name:'Object tags',exact:true}).click();
      const section=tagPane.locator('details.viewport-tag-section').filter({hasText:'Textures & materials'}).first();
      await section.locator(':scope > summary').click();
      await section.getByLabel('Object material',{exact:true}).selectOption(String(shaders[0].id));
      const base=shaders[0].fields.find(f=>f.key==='shader-base-bitmap').value;
      const targets=shaders.filter(t=>t.fields.find(f=>f.key==='shader-base-bitmap').value!==base);
      expect(targets.length).toBeGreaterThan(0);
      const matching=async()=>{
        const swaps=JSON.parse(await viewport.getAttribute('data-viewport-bitmap-swaps')||'{}');
        return targets.filter(t=>swaps[t.id]===base).length;
      };
      if(process.env.SPARK_MATERIAL_CE_TAGS){
        await section.getByRole('checkbox',{name:'Include matching detail and mask layers'}).check();
        await section.getByRole('button',{name:/Copy matching textures to/}).click();
      } else await section.getByRole('button',{name:/Copy base texture to/}).click();
      await expect.poll(matching,{timeout:20000}).toBe(targets.length);
      console.log('World material slots',targets.length,'unique replacement textures',await viewport.getAttribute('data-replacement-textures'));
      await page.keyboard.press('Control+z');
      await expect.poll(matching).toBe(0);
      await page.keyboard.press('Control+y');
      await expect.poll(matching,{timeout:20000}).toBe(targets.length);
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const {project}=await call('open_project',{id:opened.project.id});
        return targets.filter(t=>project.tagEdits.some(e=>e.tagId===t.id&&e.value===base&&e.fieldKey==='shader-base-bitmap')).length;
      },{timeout:20000}).toBe(targets.length);
      expect(hash(await fs.readFile(map))).toBe(originalHash);
      console.log('Matched and saved',targets.length,'other shared materials');
      if (process.env.SPARK_MATERIAL_CE_TAGS) {
        if(process.env.SPARK_FIRST_PERSON_CE==='1'){
          const white=opened.inspection.tags.find(t=>t.class==='bitm'&&t.path.replaceAll('\\','/')==='ui/shell/bitmaps/white');
          expect(white).toBeDefined();
          for(const name of ['plasma_cannon','plasma pistol']){
            const weapon=opened.inspection.tags.find(t=>t.class==='weap'&&t.path.replaceAll('\\','/').endsWith('/'+name));
            expect(weapon).toBeDefined();
            await tagPane.getByRole('searchbox',{name:'Find any map tag'}).fill(weapon.path);
            await tagPane.locator('.viewport-tag-related button').filter({hasText:/ · Weapon$/i}).first().click();
            await tagPane.getByRole('button',{name:'Preview first-person model'}).click();
            const fp=tagPane.locator('.gs-weapon-view .native-model-preview');
            await expect(fp).toHaveAttribute('data-model-first-frame','true',{timeout:45000});
            const ids=(await fp.getAttribute('data-model-shader-ids')).split(',').filter(Boolean);
            const slots=ids.map(id=>tags.get(Number(id))).filter(t=>t?.fields.some(f=>f.key==='shader-base-bitmap'));
            console.log('Weapon slots',name,slots.map(t=>t.path));
            expect(slots.length).toBeGreaterThan(0);
            const surfaces=tagPane.locator('details.viewport-tag-section').filter({hasText:'Textures & materials · First person'});
            if(!await surfaces.evaluate(e=>e.open))await surfaces.locator('summary').click();
            const swaps=async()=>JSON.parse(await fp.getAttribute('data-model-bitmap-swaps')||'{}');
            const changed=slots.filter(t=>t.fields.find(f=>f.key==='shader-base-bitmap').value!==white.id);
            expect(changed.length).toBeGreaterThan(0);
            const first=String(changed[0].id);
            if(ids.length>1)await surfaces.getByLabel('Object material',{exact:true}).selectOption(first);
            const png=await page.evaluate(()=>{
              const canvas=document.createElement('canvas');
              canvas.width=canvas.height=16;
              const ctx=canvas.getContext('2d');
              ctx.fillStyle='#f0f';ctx.fillRect(0,0,16,16);
              return canvas.toDataURL().split(',')[1];
            });
            await surfaces.getByLabel('Preview a local bitmap',{exact:true}).setInputFiles({
              name:'local-preview.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')
            });
            await expect(fp).toHaveAttribute('data-model-local-images',first);
            await surfaces.getByRole('button',{name:'Clear preview',exact:true}).click();
            await expect(fp).toHaveAttribute('data-model-local-images','');
            receipt.checks.push(name+' first-person local image attachment and removal');
            for(const material of changed){
              if(ids.length>1)await surfaces.getByLabel('Object material',{exact:true}).selectOption(String(material.id));
              await surfaces.getByRole('combobox',{name:'Bitmap',exact:true}).selectOption(String(white.id));
            }
            // Switch surfaces without waiting on the GPU and Save immediately.
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>{
              const {project}=await call('open_project',{id:opened.project.id});
              return changed.every(t=>project.tagEdits.some(e=>e.tagId===t.id&&e.fieldKey==='shader-base-bitmap'&&e.value===white.id));
            },{timeout:30000}).toBe(true);
            await expect.poll(async()=>{const applied=await swaps();return changed.filter(t=>applied[t.id]===white.id).length;},{timeout:25000}).toBe(changed.length);
            await page.keyboard.press('Control+z');
            await expect.poll(async()=>(await swaps())[changed.at(-1).id]).not.toBe(white.id);
            await page.keyboard.press('Control+y');
            await expect.poll(async()=>{const applied=await swaps();return changed.filter(t=>applied[t.id]===white.id).length;},{timeout:25000}).toBe(changed.length);
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>{
              const {project}=await call('open_project',{id:opened.project.id});
              return changed.every(t=>project.tagEdits.some(e=>e.tagId===t.id&&e.fieldKey==='shader-base-bitmap'&&e.value===white.id));
            },{timeout:30000}).toBe(true);
            await tagPane.getByRole('button',{name:'Hide first-person model'}).click();
            await expect(surfaces).toHaveCount(0);
            console.log('Saved first-person textures',name,changed.length);
          }
          receipt.checks.push('First-person plasma cannon and plasma pistol material edits, Undo, Redo and Save');
        }
        if(process.env.SPARK_BUMP_CE==='1'){
          const fieldKey='shader-bump-bitmap';
          const used=new Set(opened.inspection.renderMesh.materialRanges.map(r=>r.shaderTagId));
          const choices=opened.inspection.tags.flatMap(tag=>{
            const field=tag.fields.find(f=>f.key===fieldKey);
            return field&&used.has(tag.id)&&tag.class==='senv'?[{tag,field}]:[];
          });
          const source=choices.find(c=>c.tag.shaderPreview?.alphaTest)??choices[0];
          expect(source,'This map needs terrain with a bump map').toBeDefined();
          const other=choices.find(c=>c.field.value!==source.field.value);
          expect(other,'This map needs a second terrain bump texture').toBeDefined();
          await tagPane.getByRole('searchbox',{name:'Find any map tag'}).fill(source.tag.path);
          await tagPane.locator('.viewport-tag-browser').getByTitle(source.tag.path,{exact:true}).click();
          const section=tagPane.locator('details.viewport-tag-section').filter({hasText:'Textures & materials'}).first();
          if(!await section.evaluate(e=>e.open))await section.locator('summary').click();
          const picker=section.getByRole('combobox',{name:'Bump map',exact:true});
          await expect(picker).toHaveValue(String(source.field.value));
          await picker.selectOption(String(other.field.value));
          await expect(picker).toHaveValue(String(other.field.value));
          await page.keyboard.press('Control+z');
          await expect(picker).toHaveValue(String(source.field.value));
          await page.keyboard.press('Control+y');
          await expect(picker).toHaveValue(String(other.field.value));
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>{
            const {project}=await call('open_project',{id:opened.project.id});
            return project.tagEdits.find(e=>e.tagId===source.tag.id&&e.fieldKey===fieldKey)?.value;
          },{timeout:20000}).toBe(other.field.value);
          console.log('Saved terrain bump',source.tag.path,tags.get(source.field.value).path,'to',tags.get(other.field.value).path);
          receipt.checks.push('Terrain bump map replacement, Undo, Redo and Save');
        }
        // Read the actual saved edit list, including non-base layers, before
        // reopening and compiling from the user-facing build workspace.
        const projectId=opened.project.id;
        const saved=async()=>(await call('open_project',{id:projectId})).project;
        const revision=await saved();
        const expected=revision.tagEdits.filter(e=>e.fieldKey.startsWith('shader-'));
        const secondary=expected.filter(e=>e.fieldKey!=='shader-base-bitmap');
        expect(secondary.length).toBeGreaterThan(0);
        await page.reload();
        await openMap();
        await chooseTool(page,'Build & playtest');
        await page.getByLabel('Build for',{exact:true}).selectOption('add:haloCustomEdition');
        const profile=page.locator('.build-conversion .build-target-profile').filter({hasText:'· selected'});
        await profile.getByLabel('Editable Halo Tags folder',{exact:true}).fill(path.resolve(process.env.SPARK_MATERIAL_CE_TAGS));
        await profile.getByLabel('Invader folder',{exact:true}).fill(path.resolve('tools/invader'));
        const recovery=profile.locator('.ce-source-recovery');
        await recovery.locator('summary').click();
        await recovery.getByRole('button',{name:'Review known CE corrections'}).click();
        const create=recovery.getByRole('button',{name:'Create separate corrected CE tagset'});
        await expect(create).toBeEnabled({timeout:60000});
        await create.click();
        const use=recovery.getByRole('button',{name:'Use corrected source for this CE target'});
        await expect(use).toBeEnabled({timeout:120000});
        await use.click();
        await expect(profile.getByLabel('Editable Halo Tags folder',{exact:true})).toHaveValue(/ce-source-recoveries/);
        await profile.getByRole('checkbox').check();
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>(await saved()).buildTargets?.some(t=>t.ceCompatibleTagset&&t.tagsDirectory.includes('ce-source-recoveries')),{timeout:15000}).toBe(true);
        console.log('Selected corrected CE tags via Build & playtest');
        const build=page.getByRole('button',{name:'Build for Custom Edition',exact:true});
        await expect(build).toBeEnabled({timeout:45000});
        await build.click();
        await expect.poll(async()=>(await saved()).builds[0]?.status??'',{timeout:240000,intervals:[1000,3000]}).toMatch(/^(validated|failed|cancelled)$/);
        const result=(await saved()).builds[0];
        if(result.status!=='validated')throw Error(result.message);
        expect(result.target).toBe('gbx-custom');
        expect(hash(await fs.readFile(result.output))).toBe(result.sha256);
        const {inspection:built}=await call('open_built_map',{projectId,buildId:result.id});
        expect(built.header.version).toBe(609);
        const identity=t=>t.class+' '+t.path.toLowerCase().replaceAll('\\','/');
        const layers={};
        for(const edit of expected){
          const shader=built.tags.find(t=>identity(t)===identity(tags.get(edit.tagId)));
          const id=shader?.fields.find(f=>f.key===edit.fieldKey)?.value;
          const native=built.tags.find(t=>t.id===id);
          expect(native&&identity(native)).toBe(identity(tags.get(edit.value)));
          layers[edit.fieldKey]=(layers[edit.fieldKey]??0)+1;
        }
        expect(hash(await fs.readFile(map))).toBe(originalHash);
        receipt.ceMaterials={sha256:result.sha256,output:result.output,layers};
        console.log('Verified CE materials',receipt.ceMaterials);
        if(process.env.SPARK_FIRST_PERSON_CE==='1'){
          const history=page.locator('details.build-history');
          await expect(history).toHaveCount(1,{timeout:30000});
          if(!await history.evaluate(e=>e.open))await history.locator(':scope > summary').click();
          const panel=history.locator('.map-export').first();
          await panel.locator('summary').click();
          await expect(panel.getByLabel('Map export runtime')).toHaveValue('haloCustomEdition');
          await panel.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
          const files=panel.getByRole('status').locator('code');
          await expect(files.first()).toBeVisible({timeout:60000});
          const [zip,exported,mode]=await files.allTextContents();
          expect(hash(await fs.readFile(exported))).toBe(result.sha256);
          const metadata=JSON.parse(await fs.readFile(mode,'utf8'));
          expect(metadata.cacheSha256).toBe(result.sha256);
          const [received]=await call('import_paths',{paths:[zip]});
          expect(received.inspection.sha256).toBe(result.sha256);
          receipt.ceMaterials.shareZipSha256=hash(await fs.readFile(zip));
          receipt.ceMaterials.exportSha256=metadata.cacheSha256;
          console.log('Mod ZIP and matching reimport',receipt.ceMaterials.shareZipSha256,received.inspection.sha256);
        }
        receipt.checks.push('Custom Edition native source build and compiled shader and bitmap identities');
      }
      receipt.checks.push('Multi-surface shared texture preview, Undo, Redo and saved map reference readback');
    }
    if(process.env.SPARK_TAG_FP_QA==='1'){
      const cannon=opened.inspection.tags.find(tag=>tag.class==='weap'&&tag.path.endsWith('plasma_cannon'));
      const model=cannon?.references.find(r=>r.label==='First-person model')?.targetId;
      expect(model).toBeDefined();
      const white=opened.inspection.tags.find(tag=>tag.class==='bitm'&&tag.path.replaceAll('\\','/')==='ui/shell/bitmaps/white');
      expect(white).toBeDefined();
      await chooseTool(page,'Tag editor');
      await page.getByLabel('Filter tag class',{exact:true}).selectOption('weap');
      await page.getByLabel('Search tags',{exact:true}).fill(cannon.path);
      await page.locator('.tag-row').and(page.getByTitle(cannon.path,{exact:true})).click();
      await page.locator('#tag-context-Properties').click();
      await page.locator('#tag-panel-Properties').getByRole('button',{name:'Preview first-person model',exact:true}).click();
      const panel=page.locator('#tag-panel-Materials');
      const view=panel.getByLabel('Materials model view');
      const preview=page.locator('.tag-model-preview .native-model-preview');
      await expect(view).toHaveValue('first-person');
      await expect(preview).toHaveAttribute('data-model-tag',String(model));
      await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:45000});
      if(originalHash==='81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c'){
        await expect(preview).toHaveAttribute('data-native-animation-count','9',{timeout:25000});
        const clips=preview.getByLabel('Model animation',{exact:true});
        await expect(clips.locator('option:checked')).toHaveText('first-person idle');
        await clips.selectOption({label:'first-person fire-1'});
        const seek=preview.getByLabel('Seek first-person animation frame');
        await seek.press('End');
        await expect(seek).toHaveValue(await seek.getAttribute('max'));
        await preview.getByRole('button',{name:'Play model animation'}).click();
        await expect(preview.getByRole('button',{name:'Pause model animation'})).toBeVisible();
        receipt.checks.push('CE plasma cannon first-person clip selection, frame seek and playback control');
      }
      const ids=(await preview.getAttribute('data-model-shader-ids')).split(',').filter(Boolean);
      const shaders=ids.map(id=>tags.get(Number(id))).filter(t=>t?.fields.some(f=>f.key==='shader-base-bitmap'));
      const picker=panel.getByLabel('Asset material',{exact:true});
      const shown=await picker.locator('option').evaluateAll(opts=>opts.map(o=>o.value));
      expect(shaders.length).toBeGreaterThan(1);
      expect(shown.every(id=>ids.includes(id))).toBe(true);
      for(const {id} of shaders) expect(shown).toContain(String(id));
      await picker.selectOption(String(shaders[0].id));
      await panel.getByRole('combobox',{name:'Bitmap',exact:true}).selectOption(String(white.id));
      const count=async()=>{
        const swaps=JSON.parse(await preview.getAttribute('data-model-bitmap-swaps')||'{}');
        return shaders.filter(t=>swaps[t.id]===white.id).length;
      };
      await expect.poll(count,{timeout:25000}).toBe(1);
      await panel.getByRole('button',{name:/Copy base texture to/}).click();
      await expect.poll(count,{timeout:25000}).toBe(shaders.length);
      const distinct=Number(await preview.getAttribute('data-replacement-textures'));
      expect(distinct).toBeGreaterThan(0);
      expect(distinct).toBeLessThan(shaders.length);
      await page.keyboard.press('Control+z');
      await expect.poll(count).toBe(1);
      await page.keyboard.press('Control+y');
      await expect.poll(count).toBe(shaders.length);
      await page.locator('#tag-context-Animation').click();
      await expect(page.getByLabel('Animation model view')).toHaveValue('first-person');
      await page.locator('#tag-context-Materials').click();
      await view.selectOption('world');
      await expect(preview).toHaveAttribute('data-model-tag',String(cannon.id));
      await view.selectOption('first-person');
      await expect.poll(count,{timeout:25000}).toBe(shaders.length);
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const {project}=await call('open_project',{id:opened.project.id});
        return shaders.filter(t=>project.tagEdits.some(e=>e.tagId===t.id&&e.fieldKey==='shader-base-bitmap'&&e.value===white.id)).length;
      },{timeout:30000}).toBe(shaders.length);
      expect(hash(await fs.readFile(map))).toBe(originalHash);
      if(originalHash==='81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c'){
        const direct=tags.get(model);
        await page.getByLabel('Filter tag class',{exact:true}).selectOption(direct.class);
        await page.getByLabel('Search tags',{exact:true}).fill(direct.path);
        await page.locator('.tag-row').and(page.getByTitle(direct.path,{exact:true})).click();
        await page.locator('#tag-context-Animation').click();
        await expect(page.locator('#tag-panel-Animation')).toContainText('Open plasma_cannon animations');
        await expect(preview).toHaveAttribute('data-model-tag',String(model));
        await expect(preview).toHaveAttribute('data-native-animation-count','9',{timeout:25000});
        await expect(preview.getByLabel('Model animation',{exact:true})).toBeVisible();
        receipt.checks.push('Direct first-person mesh resolved its owning weapon clips');
      }
      console.log('Full Tag editor plasma cannon material slots',shaders.length,'unique replacement textures',distinct);
      receipt.checks.push('First-person Tag editor preview, material scope, texture reuse, Undo, Redo, Animation view, world switch and saved references');
    }
    receipt.levelInspector = { sourceSha256: originalHash, tabWidth: width, fieldKey,
      undoRedo: true, savedAndReopened: true, selectedObjectStatusBar: true };
    receipt.checks.push('Selected-object controls in the viewport status bar with a single Inspector, Undo/Redo and Save/reopen');
  }
  if (process.env.SPARK_BSP_GIZMO_MAP) {
    const map = path.resolve(process.env.SPARK_BSP_GIZMO_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    await page.reload();
    await chooseTool(page, 'Map library');
    await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: opened.project.title, exact: true }) }).click();
    const canvas = page.getByTestId('viewport').locator('canvas');
    const actions = page.getByRole('group', { name: 'BSP surface actions', exact: true });
    const meter = page.getByText('Viewport performance', { exact: true });
    const debugDraws = (after) => canvas.evaluate((element, time) => {
      const sample = JSON.parse(element.dataset.gsPerformance ?? 'null')?.drawBreakdown;
      return sample?.sampledAt > time ? sample.counts.debug : undefined;
    }, after);
    await canvas.waitFor();
    await meter.click();
    await expect.poll(() => debugDraws(0), { timeout: 15000 }).not.toBeUndefined();
    const debugBefore = await debugDraws(0);
    for (const [x, y] of [[.46, .72], [.36, .64], [.61, .68], [.54, .76]]) {
      const view = await canvas.boundingBox();
      await canvas.click({ position: { x: view.width * x, y: view.height * y } });
      if (await actions.isVisible()) break;
    }
    await expect(actions).toBeVisible();
    const switchedAt = Date.now();
    await actions.getByRole('button', { name: 'Edge', exact: true }).click();
    await expect(actions.getByRole('button', { name: 'Edge', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas).toHaveAttribute('data-gs-gizmo', /"mode":"translate"/);
    await expect.poll(() => debugDraws(switchedAt), { timeout: 15000 }).toBe(debugBefore);
    await meter.click();
    await page.screenshot({ path: path.join(root, 'bsp-axes-edge.png') });
    const points = async () => JSON.parse(await actions.getAttribute('data-move-pivot'));
    const before = await points();
    expect(before).toHaveLength(2);
    const grip = await canvas.evaluate(element => {
      const rect = element.getBoundingClientRect(), gizmo = JSON.parse(element.dataset.gsGizmo);
      const [hx, hy] = gizmo.handles.X, [ox, oy] = gizmo.origin;
      return { x: rect.x + (hx + 1) * rect.width / 2, y: rect.y + (1 - hy) * rect.height / 2,
        dx: (hx - ox) * rect.width / 2, dy: (oy - hy) * rect.height / 2 };
    });
    const length = Math.hypot(grip.dx, grip.dy);
    expect(length).toBeGreaterThan(1);
    await page.mouse.move(grip.x, grip.y);
    await expect(canvas).toHaveAttribute('data-gs-gizmo', /"axis":"X"/);
    await page.mouse.down();
    await page.mouse.move(grip.x + 18 * grip.dx / length, grip.y + 18 * grip.dy / length, { steps: 10 });
    await page.mouse.up();
    await expect.poll(points).not.toEqual(before);
    await page.keyboard.press('Control+z');
    await expect.poll(points).toEqual(before);
    await actions.getByRole('button', { name: 'Vertex', exact: true }).click();
    await expect.poll(points).toHaveLength(1);
    await expect(canvas).toHaveAttribute('data-gs-gizmo', /"mode":"translate"/);
    await page.screenshot({ path: path.join(root, 'bsp-axes-vertex.png') });
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.bspGizmo = { originalHash, noPivotBall: true, edgeMove: true, undo: true, vertexHandles: true };
    receipt.checks.push('BSP surface axes without a pivot ball, visible edge and vertex controls, and edge move with Undo');
  }

  if (process.env.SPARK_WORKSPACE_SPACING_MAP) {
    const map = path.resolve(process.env.SPARK_WORKSPACE_SPACING_MAP);
    const sourceHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    await page.reload();
    await chooseTool(page, 'Map library');
    await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: opened.project.title, exact: true }) }).click();
    const dock = page.locator('.runtime-dock');
    const dockHeight = async () => {
      await expect(dock).toBeVisible();
      return (await dock.boundingBox()).height;
    };
    const editorDock = await dockHeight();
    const canvas = page.getByTestId('viewport').locator('canvas');
    const surfaceActions = page.locator('.viewport-footer').getByRole('group', { name: 'BSP surface actions' });
    await expect(canvas).toHaveAttribute('data-gs-camera-pose', /target/);
    for (const [x, y] of [[.46, .72], [.36, .64], [.61, .68], [.54, .76]]) {
      const view = await canvas.boundingBox();
      await canvas.click({ position: { x: view.width * x, y: view.height * y } });
      if (await surfaceActions.isVisible()) break;
    }
    await expect(surfaceActions).toBeVisible();
    await expect(surfaceActions).toHaveCSS('gap', '5px');
    await expect.poll(async () => {
      const view = await canvas.boundingBox(), actions = await surfaceActions.boundingBox();
      return actions.y - (view.y + view.height);
    }).toBeGreaterThanOrEqual(-1);
    const boxSelection = surfaceActions.getByRole('button', { name: 'Box BSP parts' });
    await boxSelection.click();
    await expect(boxSelection).toHaveAttribute('aria-pressed', 'true');
    await boxSelection.click();
    await page.screenshot({path:path.join(root, 'bsp-viewport-status.png')});
    await surfaceActions.getByRole('button', { name: 'Deselect surface', exact: true }).click();
    await expect(surfaceActions).toHaveCount(0);
    await chooseTool(page, 'Build & playtest');
    const build = page.locator('.build-page');
    const inputs = build.locator('.build-conversion');
    const resources = build.locator('.build-resources');
    await expect(inputs.locator(':scope > summary')).toHaveCount(0);
    await expect(resources.locator(':scope > summary')).toHaveCount(0);
    for (const panel of [inputs, resources]) {
      const spacing = await panel.evaluate(element => {
        const rows = Array.from(element.children).filter(node => node.getClientRects().length > 0);
        return rows.slice(1).map((node, index) =>
          node.getBoundingClientRect().top - rows[index].getBoundingClientRect().bottom);
      });
      expect(spacing.length).toBeGreaterThan(panel === resources ? 0 : 2);
      for (const gap of spacing) expect(gap).toBeCloseTo(5, 1);
    }
    const conversionOption = inputs.locator('.toggle-setting');
    await expect(conversionOption.getByRole('checkbox', { name: 'Use MCC multiplayer UI dependencies' })).toBeVisible();
    await expect(conversionOption).toHaveCSS('padding-top', '5px');
    expect(await dockHeight()).toBeCloseTo(editorDock, 0);
    await page.screenshot({path:path.join(root, 'expanded-build-spacing.png')});
    await chooseTool(page, 'Tag editor');
    expect(await dockHeight()).toBeCloseTo(editorDock, 0);
    expect(hash(await fs.readFile(map))).toBe(sourceHash);
    receipt.workspaceSpacing = { gap: 5, editorDock, expandedBuild: true, tagEditorDock: true, bspActionsBelowCanvas: true, sourceSha256: sourceHash };
    receipt.checks.push('Expanded Build 5 px row geometry and matching Runtime & Tools height across three workspaces');
    receipt.checks.push('BSP surface controls below the Blood Gulch viewport with box selection and deselection');
  }
  if (process.env.SPARK_TERRAIN_MATERIAL_MAP) {
    const map=path.resolve(process.env.SPARK_TERRAIN_MATERIAL_MAP);
    const originalHash=hash(await fs.readFile(map));
    const invaderDirectory=path.resolve('tools/invader');
    const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,
      resourceDirectory:path.dirname(map),invaderDirectory}});
    const [opened]=await call('import_paths',{paths:[map]});
    const {id,title}=opened.project;
    const openMap=async()=>{
      await chooseTool(page,'Map library');
      await page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();
    };
    await page.reload();
    await openMap();
    const viewport=page.getByTestId('viewport'),canvas=viewport.locator('canvas');
    await expect(canvas).toHaveAttribute('data-gs-camera-pose',/target/);
    const details=page.getByRole('region',{name:'Inspector panel',exact:true})
      .getByRole('region',{name:'Terrain surface',exact:true});
    const shared=details.getByRole('region',{name:'Shared material',exact:true});
    const base=shared.locator('[data-bitmap-role=shader-base-bitmap]');
    for(const [x,y] of [[.46,.72],[.36,.64],[.61,.68],[.54,.76],[.44,.57],[.63,.54],[.28,.75],[.72,.76]]){
      const view=await canvas.boundingBox();
      await canvas.click({position:{x:view.width*x,y:view.height*y}});
      if(await base.isVisible() && await shared.getByText('UV tiling',{exact:true}).isVisible())break;
    }
    await expect(details).toContainText('BSP 1');
    await expect(details).toContainText('Triangle');
    await expect(shared).toContainText('Detail tiling');
    const shaderId=Number(await shared.getAttribute('data-shader-tag'));
    const originalId=Number(await base.getAttribute('data-bitmap-tag'));
    const tags=opened.inspection.tags;
    const shader=tags.find(tag=>tag.id===shaderId);
    expect(shader?.class).toBe('senv');
    expect(shader.fields.find(field=>field.key==='shader-base-bitmap')?.value).toBe(originalId);
    const detailSlots=shader.references.filter(ref=>/^(Primary|Secondary|Micro) detail map$/.test(ref.label));
    for(const ref of detailSlots)await expect(shared.getByText(ref.label,{exact:true})).toBeVisible();
    const terrainShaderIds=new Set(opened.inspection.renderMesh.materialRanges.map(part=>part.shaderTagId));
    const alternatives=[...new Set(tags.filter(tag=>tag.class==='senv' && terrainShaderIds.has(tag.id))
      .flatMap(tag=>tag.fields.filter(field=>field.key==='shader-base-bitmap').map(field=>field.value)))];
    let replacement;
    for(const bitmapTagId of alternatives.filter(value=>value!==originalId)){
      const preview=await call('preview_owned_cache_bitmap',{projectId:id,bitmapTagId,imageIndex:0}).catch(()=>null);
      if(preview){replacement=tags.find(tag=>tag.id===bitmapTagId&&tag.class==='bitm');if(replacement)break;}
    }
    if(!replacement)throw Error('No verified 2D terrain bitmap alternative in this map');
    await page.screenshot({path:path.join(root,'terrain-details.png')});
    await shared.getByRole('button',{name:'Browse replacement for base bitmap',exact:true}).click();
    const material=page.getByRole('region',{name:'Asset library panel',exact:true})
      .getByRole('region',{name:'Replace shared material bitmap',exact:true});
    await material.getByRole('combobox',{name:'Bitmap',exact:true}).selectOption(String(replacement.id));
    await expect(base).toHaveAttribute('data-bitmap-tag',String(replacement.id),{timeout:20000});
    const previewValue=()=>viewport.evaluate((element,tag)=>JSON.parse(element.dataset.viewportBitmapSwaps??'{}')[tag],shaderId);
    await expect.poll(previewValue,{timeout:20000}).toBe(replacement.id);
    await page.screenshot({path:path.join(root,'terrain-bitmap-swap.png')});
    await material.getByRole('button',{name:'Done',exact:true}).click();
    await page.keyboard.press('Control+z');
    await expect(base).toHaveAttribute('data-bitmap-tag',String(originalId));
    await expect.poll(previewValue).toBeUndefined();
    await page.keyboard.press('Control+y');
    await expect(base).toHaveAttribute('data-bitmap-tag',String(replacement.id));
    await expect.poll(previewValue,{timeout:20000}).toBe(replacement.id);
    await page.keyboard.press('Control+s');
    const tagEdits=async()=> (await call('open_project',{id})).project.tagEdits;
    await expect.poll(tagEdits).toEqual([{tagId:shaderId,fieldKey:'shader-base-bitmap',value:replacement.id}]);
    await page.reload();
    await openMap();
    await expect(base).toHaveAttribute('data-bitmap-tag',String(replacement.id));
    await shared.getByRole('button',{name:'Open shared material in Tag Editor',exact:true}).click();
    const basename=shader.path.split(/[/\\]/).at(-1);
    await expect(page.getByRole('heading',{name:basename,exact:true})).toBeVisible();
    await chooseTool(page,'Build & playtest');
    if(originalHash==='81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c'){
      const repair=page.getByRole('checkbox',{name:'Repair stock CE vehicle tags'});
      await expect(repair).toBeVisible();
      await expect(repair).not.toBeChecked();
      await repair.check();
      await expect(repair).toBeChecked();
    }
    const build=page.getByRole('button',{name:/^(Save & convert to MCC|Convert map to MCC)$/});
    await expect(build).toBeEnabled({timeout:30000});
    await build.click();
    const getRecord=async()=> (await call('open_project',{id})).project.builds[0]??null;
    await expect.poll(getRecord,{timeout:360000,intervals:[1000,3000,5000]}).not.toBeNull();
    const record=await getRecord();
    if(record.status!=='validated')throw Error(record.message);
    expect(record.target).toBe('mcc-cea');
    expect(hash(await fs.readFile(record.output))).toBe(record.sha256);
    await page.getByRole('button',{name:'Open compiled map',exact:true}).click();
    const outputEntry=async()=> (await call('bootstrap')).entries.find(entry=>entry.sha256===record.sha256);
    await expect.poll(outputEntry,{timeout:30000}).toBeDefined();
    const output=await call('open_project',{id:(await outputEntry()).id});
    expect(output.inspection.header.version).toBe(13);
    const identity=tag=>tag.path.toLowerCase().replaceAll('\\','/');
    const exportedShader=output.inspection.tags.find(tag=>tag.class==='senv'&&identity(tag)===identity(shader));
    const exportedBitmapId=exportedShader?.fields.find(field=>field.key==='shader-base-bitmap')?.value;
    const exportedBitmap=output.inspection.tags.find(tag=>tag.id===exportedBitmapId&&tag.class==='bitm');
    expect(exportedBitmap && identity(exportedBitmap)).toBe(identity(replacement));
    expect(output.inspection.renderMesh.indices.length).toBe(opened.inspection.renderMesh.indices.length);
    expect(output.inspection.mesh.indices.length).toBe(opened.inspection.mesh.indices.length);
    const {execFileSync}=await import('node:child_process');
    for(const check of ['crc32_mismatched','is_protected','stub_count']){
      expect(['0','false']).toContain(execFileSync(path.join(invaderDirectory,'invader-info.exe'),
        ['-T',check,record.output],{encoding:'utf8',windowsHide:true}).trim());
    }
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.terrainMaterial={sourceSha256:originalHash,shader:shader.path,replacement:replacement.path,
      detailSlots:detailSlots.length,preview:true,undoRedo:true,savedAndReopened:true,cacheVersion:13,outputSha256:record.sha256,nativeReadback:true};
    receipt.checks.push('Terrain Details and verified shared bitmap preview, undo/redo, reopen, native MCC export and independent cache checks');
  }
  if (process.env.SPARK_OUTLINER_CLEAN_MAP) {
    const map = path.resolve(process.env.SPARK_OUTLINER_CLEAN_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({ command, args }) =>
      window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
    await call('save_settings', { settings: { ...boot.settings, onboardingCompleted: true, autoBuild: false } });
    const [opened] = await call('import_paths', { paths: [map] });
    await page.reload();
    await chooseTool(page, 'Map library');
    await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: opened.project.title, exact: true }) }).click();
    const outliner = page.getByRole('complementary', { name: 'World Outliner', exact: true });
    await expect(outliner.getByRole('searchbox', { name: 'Find in Objects drawer', exact: true })).toHaveCount(0);
    await expect(outliner.getByRole('textbox', { name: 'Search scene objects', exact: true })).toBeVisible();
    await expect(outliner.getByRole('region', { name: 'Terrain / BSPs', exact: true })).toBeVisible();
    await expect(outliner.locator('.forge-sidecar-panel, .panel-foot')).toHaveCount(0);
    await page.getByRole('button', { name: 'Forge layouts', exact: true }).click();
    const forge = page.getByRole('tabpanel', { name: 'Forge', exact: true });
    await expect(forge.getByLabel('Import Forge layout', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Scene', exact: true }).click();
    const mapTools = page.getByRole('region', { name: 'Map exports and report', exact: true });
    await expect(mapTools.getByRole('button', { name: 'Export viewed BSP as OBJ', exact: true })).toBeEnabled();
    await expect(mapTools.getByRole('combobox', { name: 'Static model to export', exact: true })).toBeVisible();
    await expect(mapTools.getByRole('button', { name: 'Copy map report', exact: true })).toBeVisible();

    const [detached] = await Promise.all([
      page.context().waitForEvent('page', { timeout: 30000 }),
      page.getByRole('button', { name: 'Detach Objects', exact: true }).click(),
    ]);
    detached.on('pageerror', error => errors.push(String(error)));
    const detachedOutliner = detached.getByRole('complementary', { name: 'World Outliner', exact: true });
    await expect(detachedOutliner.getByRole('textbox', { name: 'Search scene objects', exact: true })).toBeVisible();
    await expect(detachedOutliner.getByRole('region', { name: 'Terrain / BSPs', exact: true })).toBeVisible();
    await expect(detachedOutliner.locator('.forge-sidecar-panel, .panel-foot')).toHaveCount(0);
    await expect(detached.getByRole('searchbox', { name: 'Find in Objects drawer', exact: true })).toHaveCount(0);
    await detached.screenshot({ path: path.join(root, 'detached-outliner-clean.png') });
    await detached.getByRole('button', { name: 'Return panel to workspace', exact: true }).click();
    await expect(outliner).toBeVisible({ timeout: 30000 });
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.outlinerCleanup = { originalHash, detached: true, forgeTools: true, sceneExports: true, singleSearch: true };
    receipt.checks.push('World Outliner keeps only its search and hierarchy, with Forge controls and map exports in the Inspector');
  }

  if (process.env.SPARK_CONTINUOUS_DRAWER_DRAG_MAP) {
    const map=path.resolve(process.env.SPARK_CONTINUOUS_DRAWER_DRAG_MAP);
    const originalHash=hash(await fs.readFile(map));
    const call=(target,command,args={})=>target.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    const win=(target,command,args={})=>call(target,'plugin:window|'+command,args);
    await call(page,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
    const [opened]=await call(page,'import_paths',{paths:[map]});
    await page.reload();
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await chooseTool(page,'Level editor');
    const drawer=page.getByRole('region',{name:'Objects panel',exact:true});
    const search=drawer.getByRole('textbox',{name:'Search scene objects',exact:true});
    await search.fill('Vehicles');
    const monitors=await win(page,'available_monitors');
    // Pick an actual upper monitor with a shared horizontal edge.
    const pair=monitors.flatMap(from=>monitors.map(to=>({from,to,
      left:Math.max(from.position.x,to.position.x),
      right:Math.min(from.position.x+from.size.width,to.position.x+to.size.width)})))
      .find(({from,to,left,right})=>to!==from&&right-left>=350&&
        Math.abs(from.position.y-(to.position.y+to.size.height))<=8);
    if(!pair)throw Error('This acceptance requires vertically adjacent Windows monitors');
    const {from,to,left,right}=pair;
    const driver=(command,x=0,y=0)=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      [
        "Add-Type -TypeDefinition @'",
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class SparkDrawerInput {',
        '  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }',
        '  [DllImport("user32.dll")] public static extern bool GetPhysicalCursorPos(out P p);',
        '  [DllImport("user32.dll")] public static extern bool SetPhysicalCursorPos(int x, int y);',
        '  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);',
        '  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);',
        '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
        '  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);',
        '  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);',
        '}',
        "'@",
        '$ErrorActionPreference = "Stop"',
        '$point = New-Object SparkDrawerInput+P',
        '[void][SparkDrawerInput]::GetPhysicalCursorPos([ref]$point)',
        '$swap=[SparkDrawerInput]::GetSystemMetrics(23) -ne 0',
        command==='read'?'ConvertTo-Json -Compress @{x=$point.X;y=$point.Y}':
          command==='up'?'[SparkDrawerInput]::mouse_event($(if($swap){16}else{4}),0,0,0,[UIntPtr]::Zero)':
          [
            '[void][SparkDrawerInput]::SetPhysicalCursorPos('+String(Math.round(x))+','+String(Math.round(y))+')',
            ...(command==='down'?[
              '[void][SparkDrawerInput]::GetPhysicalCursorPos([ref]$point)',
              '$hit=[SparkDrawerInput]::WindowFromPoint($point)',
              '$top=[SparkDrawerInput]::GetAncestor($hit,2)',
              '$inputOwner=[uint32]0',
              '[void][SparkDrawerInput]::GetWindowThreadProcessId($top,[ref]$inputOwner)',
              'if($inputOwner -ne '+String(child.pid)+'){throw "The drag grip is outside the owned QA window"}',
              '[SparkDrawerInput]::mouse_event($(if($swap){8}else{2}),0,0,0,[UIntPtr]::Zero)',
            ]:[]),
          ].join('\n'),
      ].join('\n')],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();
    const originalCursor=JSON.parse(driver('read'));
    const box=()=>drawer.locator('.gs-panel-drag').boundingBox();
    const position=()=>win(page,'inner_position');
    const label=await page.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
    const leftOfWindow=left+70, topOfWindow=from.position.y+45;
    await win(page,'set_position',{label,value:{Physical:{x:leftOfWindow,y:topOfWindow}}});
    await win(page,'set_focus',{label});
    await expect.poll(async()=>(await position()).y).toBe(topOfWindow);
    const view=await box(), origin=await position(), scale=await win(page,'scale_factor',{label});
    if(!view) throw Error('The Outliner title is not visible');
    const x=origin.x+(view.x+Math.min(55,view.width/2))*scale;
    const y=origin.y+(view.y+view.height/2)*scale;
    expect(x).toBeGreaterThan(left+20);
    expect(x).toBeLessThan(right-20);
    const existing=new Set(page.context().pages());
    let detached;
    try {
      driver('down',x,y);
      driver('move',x,origin.y+6*scale);
      await expect.poll(()=>page.context().pages().some(candidate=>!existing.has(candidate)&&candidate.url().includes('panel=objects')),{timeout:30000}).toBe(true);
      detached=page.context().pages().find(candidate=>!existing.has(candidate)&&candidate.url().includes('panel=objects'));
      detached.on('pageerror',e=>errors.push(String(e)));
      await expect(detached.locator('[data-panel-id=objects][data-detached=true]')).toBeVisible({timeout:30000});
      driver('move',x+15,to.position.y+to.size.height*.34);
      await expect.poll(async()=>(await win(detached,'outer_position')).y,{timeout:12000}).toBeLessThan(from.position.y-200);
    } finally {
      driver('up');
      driver('move',originalCursor.x,originalCursor.y);
    }
    const monitor=await win(detached,'current_monitor');
    expect(monitor.position).toEqual(to.position);
    await expect(detached.getByRole('textbox',{name:'Search scene objects',exact:true})).toHaveValue('Vehicles');
    await expect(drawer).toBeHidden();
    await detached.screenshot({path:path.join(root,'outliner-second-monitor.png')});
    await detached.getByRole('button',{name:'Return panel to workspace',exact:true}).click();
    await expect(drawer).toBeVisible({timeout:30000});
    await expect(drawer).toHaveAttribute('data-dock','left');
    await expect(search).toHaveValue('Vehicles');
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.continuousDrawerDrag={openedWhileHeld:true,movedWhileHeld:true,returned:true,monitors:monitors.length,from:from.position,to:monitor.position,originalHash};
    receipt.checks.push('Native Outliner follows a held drag to another Windows display and returns with its saved layout');
  }

  if (process.env.SPARK_OUTLINER_MAP) {
    const map = path.resolve(process.env.SPARK_OUTLINER_MAP);
    const originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({command,args}) => window.__TAURI_INTERNALS__.invoke(command,args), {command,args});
    await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,resourceDirectory:path.dirname(map)}});
    const [opened] = await call('import_paths',{paths:[map]});
    const vehicles = opened.project.scene.filter(object => object.kind === 'Vehicle' && object.visible);
    expect(vehicles.length).toBeGreaterThan(1);
    const vehicle = vehicles[0], title = opened.project.title;
    const openMap = async () => {
      await chooseTool(page,'Map library');
      await page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();
    };
    await page.reload();
    await openMap();
    const shortcut = page.getByRole('button',{name:'World Outliner',exact:true});
    const outliner = page.getByRole('complementary',{name:'World Outliner',exact:true});
    const search = outliner.getByRole('textbox',{name:'Search scene objects',exact:true});
    const canvas = page.getByTestId('viewport').locator('canvas');
    await expect(outliner).toBeVisible();
    await expect(page.getByRole('region',{name:'Asset library panel',exact:true})).toBeVisible();
    if (process.env.SPARK_COMPACT_LEVEL_ACCEPTANCE==='1') {
      const shell=page.locator('.gs-workspace-shell[data-workspace=level]');
      const toolbar=shell.locator('.viewport-toolbar:visible');
      const dock=page.getByRole('contentinfo',{name:'Runtime & Tools Dock',exact:true});
      const surfaces=[shell.locator('.level-editor-context:visible'),toolbar,
        shell.locator('[data-panel-id=objects]:visible > header'),
        shell.locator('[data-panel-id=inspector]:visible > header'),
        shell.locator('[data-panel-id=asset-library]:visible .asset-library-toolbar'),
        dock.locator('.runtime-dock-actions')];
      for (const surface of surfaces) await expect.poll(()=>surface.evaluate(element=>getComputedStyle(element).gap)).toBe('5px');
      const assetHeader=shell.locator('[data-panel-id=asset-library]:visible > header');
      const assetHeaderHeight=(await assetHeader.boundingBox()).height;
      const assetTitleWeight=await assetHeader.locator('.gs-panel-drag').evaluate(element=>getComputedStyle(element).fontWeight);
      expect(assetHeaderHeight).toBeLessThanOrEqual(30);
      expect(assetTitleWeight).toBe('500');
      const dockHeight=(await dock.boundingBox()).height;
      await expect(dock.getByRole('button',{name:/Play Halo/i})).toBeVisible();
      await expect(canvas).toBeVisible();
      const [heading,tools] = await Promise.all([
        dock.locator('.runtime-dock-heading').boundingBox(),dock.locator('.runtime-dock-actions').boundingBox(),
      ]);
      const singleRow = Math.abs(heading.y+heading.height/2-tools.y-tools.height/2)<=1;
      const runtimeShelfExtraHeight = dockHeight-Math.max(heading.height,tools.height);
      if (await page.evaluate(()=>innerWidth>=1400)) {
        expect(singleRow).toBe(true);
        expect(runtimeShelfExtraHeight).toBeLessThanOrEqual(3);
      }
      const terrain = outliner.getByRole('region',{name:'Terrain / BSPs',exact:true});
      const terrainHeader = terrain.getByLabel('Terrain / BSPs folder',{exact:true});
      const terrainRow = terrain.getByRole('button').first();
      await terrainRow.click();
      await expect(terrainRow).toHaveAttribute('aria-pressed','true');
      const [folderBox,terrainBox] = await Promise.all([terrainHeader.boundingBox(),terrainRow.boundingBox()]);
      const treeIndent = terrainBox.x-folderBox.x;
      expect(treeIndent).toBeGreaterThanOrEqual(5);
      expect(terrainBox.height).toBeLessThanOrEqual(folderBox.height);
      const assetName = shell.locator('[data-panel-id=asset-library]:visible .viewport-asset-source').first();
      await expect(assetName).toBeVisible();
      const name = await assetName.locator('strong').textContent();
      expect(name).toBeTruthy();
      await expect(assetName).toHaveText(name);
      const assetTitle = await assetName.getAttribute('title');
      expect(assetTitle.split('\n')[0]).toBe(name);
      expect(assetTitle.split('\n')[1]).toMatch(/[/\\]/);
      await page.screenshot({path:path.join(root,'compact-level-editor.png')});
      const play = dock.getByRole('button',{name:/Play Halo/i});
      const buttonHeight = (await play.boundingBox()).height;
      const workspaceHeights = {level:dockHeight};
      for (const [name,workspace] of [['Tag editor','tags'],['Settings & tools','settings'],['Map library','library']]) {
        await chooseTool(page,name);
        await expect(page.locator('.gs-workspace-shell:visible')).toHaveAttribute('data-workspace',workspace);
        await expect(play).toBeVisible();
        expect((await play.boundingBox()).height).toBe(buttonHeight);
        workspaceHeights[workspace]=(await dock.boundingBox()).height;
        if (singleRow) expect(workspaceHeights[workspace]).toBe(dockHeight);
      }
      await chooseTool(page,'Level editor');
      await expect(outliner).toBeVisible();
      receipt.compactLevelEditor={gutterPx:5,checkedSurfaces:surfaces.length,runtimeDockHeight:dockHeight,
        runtimeShelfExtraHeight,singleRow,treeIndent,terrainRowHeight:terrainBox.height,buttonHeight,workspaceHeights,assetCardNamesOnly:true,
        assetHeaderHeight,assetTitleWeight};
      receipt.checks.push('Level Editor and Runtime & Tools use five pixel gutters with the viewport still visible');
    }
    const detailsAcceptance = process.env.SPARK_DETAILS_ACCEPTANCE==='1';
    if (detailsAcceptance) {
      await expect(page.locator('[data-panel-id=objects]:visible')).toHaveAttribute('data-dock','left');
      await expect(page.locator('[data-panel-id=asset-library]:visible')).toHaveAttribute('data-dock','bottom');
      await expect(page.locator('[data-panel-id=inspector]:visible')).toHaveAttribute('data-dock','right');
      for (const [edge,name] of [['Left','World Outliner'],['Right','Inspector'],['Bottom','Asset Library']]) {
        const toggle = page.getByRole('group',{name:edge+' drawers',exact:true}).getByRole('button',{name,exact:true});
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded','false');
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded','true');
      }
      const vehiclesFolder = outliner.getByLabel('Vehicles folder',{exact:true});
      await vehiclesFolder.click();
      await expect(vehiclesFolder.locator('..')).not.toHaveAttribute('open');
      await vehiclesFolder.click();
    }
    await expect(outliner.getByRole('region',{name:'Terrain / BSPs',exact:true})).toBeVisible();
    const nativeTriggers = opened.inspection.triggerVolumes ?? [];
    if (nativeTriggers.length) await expect(outliner.getByRole('region',{name:'Trigger volumes',exact:true})).toBeVisible();
    await search.fill('Vehicles');
    const row = name => outliner.getByRole('button',{name,exact:true});
    const label = object => opened.inspection.authoredObjectNames?.[object.id] ?? object.name;
    if (process.env.SPARK_OUTLINER_RANGE_ACCEPTANCE==='1') {
      const rows=outliner.getByRole('region',{name:'Vehicles',exact:true}).locator('.object-name');
      await rows.nth(2).click();
      await rows.nth(0).click({modifiers:['Shift']});
      await expect(page.locator('.viewport-object-actions strong')).toHaveText('3 objects selected');
      await expect(rows.nth(1)).toHaveAttribute('aria-pressed','true');
      await expect(rows.nth(3)).toHaveAttribute('aria-pressed','false');
    }
    await outliner.getByLabel('Vehicles folder',{exact:true}).click({modifiers:['Shift']});
    await expect(page.locator('.viewport-object-actions strong')).toHaveText(`${vehicles.length} objects selected`);
    const second = row(label(vehicles[1]));
    await second.click({modifiers:['Control']});
    await expect(second).toHaveAttribute('aria-pressed','false');
    const first = row(label(vehicle));
    await first.dblclick();
    await expect.poll(async () => {
      const pose = JSON.parse(await canvas.getAttribute('data-gs-camera-pose') ?? '{}');
      return pose.target?.map(value => Math.round(value*100)/100);
    }).toEqual(vehicle.position.map((value,index) => Math.round((value+(index===2?.3:0))*100)/100));
    await page.getByRole('button',{name:'Deselect object',exact:true}).click();
    const rect = await canvas.boundingBox();
    await canvas.click({position:{x:rect.width/2,y:rect.height/2}});
    await expect(first).toHaveAttribute('aria-pressed','true');
    await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
    await expect(page.getByLabel('Object name',{exact:true})).toHaveValue(vehicle.name);
    if (detailsAcceptance) {
      const details = page.getByRole('region',{name:'Inspector panel',exact:true});
      await expect(details.locator('.selection-details-header')).toContainText('Placed instance');
      if (process.env.SPARK_COMPACT_LEVEL_ACCEPTANCE==='1') {
        const form = details.locator('.world-inspector-selection');
        const spacing = await form.evaluate(element=>({
          form:getComputedStyle(element).gap,
          rows:Array.from(element.children).slice(1).map((row,index)=>
            row.getBoundingClientRect().top-element.children[index].getBoundingClientRect().bottom),
          vector:getComputedStyle(element.querySelector('.vector-inputs')).gap,
          warning:getComputedStyle(element.querySelector('.notice')).padding,
        }));
        expect(spacing.form).toBe('5px');
        expect(spacing.vector).toBe('5px');
        expect(spacing.warning).toBe('5px');
        expect(spacing.rows.every(gap=>Math.abs(gap-5)<0.1)).toBe(true);
        receipt.compactDetails=spacing;
        await page.screenshot({path:path.join(root,'compact-details.png')});
      }
      const x = details.getByRole('spinbutton',{name:'Position X',exact:true});
      const oldX = await x.inputValue(), nextX=String(Number((Number(oldX)+0.125).toPrecision(7)));
      await x.fill(nextX);
      await x.press('Tab');
      await expect(x).toHaveValue(nextX);
      await page.keyboard.press('Control+z');
      await expect(x).toHaveValue(oldX);
      await details.getByRole('button',{name:'Edit object definition',exact:true}).click();
      await expect(page.getByRole('tabpanel',{name:'Shared tag',exact:true})).toBeVisible();
      await expect(details.getByRole('tabpanel',{name:'Details',exact:true})).toBeHidden();
      if (process.env.SPARK_OUTLINER_RANGE_ACCEPTANCE==='1') {
        const tags=page.getByRole('tabpanel',{name:'Shared tag',exact:true});
        const field=tags.getByRole('spinbutton',{name:'AI avoidance distance',exact:true});
        await revealPagedControl(field);
        const before=await field.inputValue(), after=String(Number(before)+0.25);
        await field.fill(after);
        await field.press('Tab');
        await expect(field).toHaveValue(after);
        await page.keyboard.press('Control+z');
        await expect(field).toHaveValue(before);
        receipt.contextualTagEdit=true;
      }
      receipt.details = {instanceProperties:true,positionEdit:true,undo:true,sharedTag:true,drawerLayout:true};
      receipt.checks.push('Three-sided drawer layout and contextual Details with instance edit, Undo and separate shared tag access');
    }
    if (!(await outliner.isVisible())) await shortcut.click();
    await page.getByLabel('Objects drawer options',{exact:true}).click();
    await page.getByLabel('Objects position',{exact:true}).selectOption('float');
    await page.getByRole('button',{name:'Close Objects',exact:true}).click();
    // Reload the desktop UI and reopen through the library to check durable
    // layout state independently of the in-memory retained editor.
    await page.reload();
    await openMap();
    await expect(outliner).toBeHidden();
    await openDrawer(page,'Objects');
    await expect(page.locator('[data-panel-id=objects]:visible')).toHaveAttribute('data-dock','float');
    await expect(search).toHaveValue('Vehicles');
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.worldOutliner = {originalHash,placements:opened.project.scene.length,vehicles:vehicles.length,
      triggers:nativeTriggers.length,categoryShiftClick:true,rangeSelection:process.env.SPARK_OUTLINER_RANGE_ACCEPTANCE==='1',groupSelection:true,viewportSelection:true,focus:true,properties:true,layoutReopen:true};
    receipt.checks.push('World Outliner grouping, search, selection in both directions, viewport focus, properties and layout reopen');

    if (process.env.SPARK_DRAWER_TEAR_OFF_ACCEPTANCE==='1') {
      const geometry = await shortcut.evaluate(element=>{
        const tab=element.getBoundingClientRect();
        const view=document.querySelector('[data-testid=viewport]').getBoundingClientRect();
        return {inset:tab.left-view.left,overlaps:tab.top>=view.top && tab.bottom<=view.bottom,
          hit:element.contains(document.elementFromPoint(tab.x+tab.width/2,tab.y+tab.height/2))};
      });
      expect(geometry.inset).toBeCloseTo(5,0);
      expect(geometry.overlaps).toBe(true);
      expect(geometry.hit).toBe(true);
      await page.screenshot({path:path.join(root,'outliner-overlay.png')});
      const titleBar=page.locator('[data-panel-id=objects]:visible .gs-panel-drag');
      const titleBox=await titleBar.boundingBox();
      await page.mouse.move(titleBox.x+titleBox.width/2,titleBox.y+titleBox.height/2);
      await page.mouse.down();
      const newWindow=page.context().waitForEvent('page',{timeout:30000});
      await page.mouse.move(6,titleBox.y+titleBox.height/2,{steps:12});
      const detached=await newWindow;
      await page.mouse.up();
      detached.on('pageerror',e=>errors.push(String(e)));
      await expect(detached.locator('[data-panel-id=objects][data-detached=true]')).toBeVisible({timeout:30000});
      const detachedOutliner=detached.getByRole('complementary',{name:'World Outliner',exact:true});
      await expect(detachedOutliner.getByRole('textbox',{name:'Search scene objects',exact:true})).toHaveValue('Vehicles');
      await expect(detachedOutliner.getByRole('region',{name:'Vehicles',exact:true}).locator('.object-name')).toHaveCount(vehicles.length);
      await expect(outliner).toBeHidden();
      await detached.screenshot({path:path.join(root,'outliner-detached.png')});
      await detached.getByRole('button',{name:'Return panel to workspace',exact:true}).click();
      await expect(outliner).toBeVisible({timeout:30000});
      expect(hash(await fs.readFile(map))).toBe(originalHash);
      receipt.drawerTearOff={...geometry,nativeWindow:true,searchPreserved:true,detachedVehicles:vehicles.length,returned:true,originalHash};
      receipt.checks.push('World Outliner viewport overlay, edge drag into a native window, retained search, and return');
    }

    if (process.env.SPARK_CE_SPATIAL_ACCEPTANCE==='1') {
      if (!(await outliner.isVisible())) await shortcut.click();
      await search.fill('Vehicles');
      const rows=outliner.getByRole('region',{name:'Vehicles',exact:true}).locator('.object-name');
      await rows.nth(0).click();
      await rows.nth(1).click({modifiers:['Shift']});
      await expect(page.locator('.viewport-object-actions strong')).toHaveText('2 objects selected');
      await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
      const details=page.getByRole('region',{name:'Inspector panel',exact:true});
      const x=details.getByRole('spinbutton',{name:'Offset X',exact:true});
      await x.fill('2');
      await x.press('Tab');
      await details.getByRole('button',{name:'Move selected objects',exact:true}).click();
      const id=opened.project.id;
      const saved=async()=> JSON.parse(await fs.readFile(path.join(root,'library','projects',id,'project.gsproject'),'utf8'));
      const builds=async()=> (await call('open_project',{id})).project.builds.filter(build=>build.target==='ce-spatial');
      const savedX=async()=> (await saved()).scene.find(object=>object.id===vehicle.id).position[0];
      const save=async()=>{
        const status=page.locator('.runtime-dock-save');
        await expect(status).toHaveText('Unsaved changes');
        await page.keyboard.press('Control+s');
        await expect(status).toHaveText('Saved',{timeout:30000});
      };
      const movedX=Math.fround(vehicle.position[0]+2);
      await save();
      expect(await savedX()).toBeCloseTo(movedX,4);
      await page.keyboard.press('Control+z');
      await save();
      expect(await savedX()).toBeCloseTo(vehicle.position[0],4);
      await page.keyboard.press('Control+y');
      await save();
      expect(await savedX()).toBeCloseTo(movedX,4);

      const spatialBuild=async()=>{
        const count=(await builds()).length;
        await chooseTool(page,'Build & playtest');
        await page.getByRole('button',{name:/^(Save & build|Build) CE spatial copy$/i}).click();
        await expect.poll(async()=> (await builds()).length,{timeout:60000}).toBe(count+1);
        return (await builds()).at(-1);
      };
      const groupCopy=await spatialBuild();
      expect(groupCopy.status).toBe('validated');
      const group=await call('open_built_map',{projectId:id,buildId:groupCopy.id});
      const ids=new Set(vehicles.slice(0,2).map(object=>object.id));
      const near=(a,b)=>Math.abs(a-b)<0.0001;
      for (const object of group.project.scene) {
        const original=opened.project.scene.find(row=>row.id===object.id);
        expect(object.position.every((axis,i)=>near(axis,original.position[i]+(i===0 && ids.has(object.id)?2:0)))).toBe(true);
      }
      expect(group.inspection.mesh.positions).toEqual(opened.inspection.mesh.positions);

      await chooseTool(page,'Level editor');
      if (await outliner.isVisible()) await shortcut.click();
      await page.getByRole('button',{name:'Select whole map',exact:true}).click();
      await page.getByRole('button',{name:'Whole-map translation',exact:true}).click();
      const viewport = page.getByTestId('viewport');
      const initialOffset = [8,-4,2];
      for (const [index,axis] of ['X','Y','Z'].entries()) {
        const field = details.getByRole('spinbutton',{name:'Offset '+axis,exact:true});
        await field.fill(String(initialOffset[index]));
        await field.press('Tab');
      }
      await details.getByRole('button',{name:'Set map offset',exact:true}).click();
      await save();
      expect((await saved()).ceWorldTranslation).toEqual(initialOffset);

      const dragWholeMap = async () => {
        const handle = viewport.getByRole('button',{name:'Drag whole map',exact:true});
        await expect(handle).toBeEnabled();
        const box = await handle.boundingBox();
        if (!box) throw Error('Whole-map drag square is outside the viewport');
        const [x,y] = [box.x + box.width/2, box.y + box.height/2];
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+44,y-21,{steps:7});
        await expect(viewport).not.toHaveAttribute('data-map-translation',JSON.stringify(initialOffset));
        const read = await viewport.getAttribute('data-map-translation');
        const preview = JSON.parse(read ?? 'null');
        expect(preview).toHaveLength(3);
        expect(preview[2]).toBe(initialOffset[2]);
        expect((await saved()).ceWorldTranslation).toEqual(initialOffset);
        await expect(page.locator('.runtime-dock-save')).toHaveText('Saved');
        return preview;
      };
      await dragWholeMap();
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(viewport).not.toHaveAttribute('data-map-translation');
      await expect(page.locator('.runtime-dock-save')).toHaveText('Saved');
      await page.getByRole('button',{name:'Select whole map',exact:true}).click();
      await expect(viewport).toHaveAttribute('data-map-translation',JSON.stringify(initialOffset));

      const offset = await dragWholeMap();
      await page.mouse.up();
      await save();
      expect((await saved()).ceWorldTranslation).toEqual(offset);
      await page.keyboard.press('Control+z');
      await save();
      expect((await saved()).ceWorldTranslation).toEqual(initialOffset);
      await page.keyboard.press('Control+y');
      await save();
      expect((await saved()).ceWorldTranslation).toEqual(offset);
      const worldCopy=await spatialBuild();
      expect(worldCopy.status).toBe('validated');
      await expect(page.getByRole('button',{name:'Open edited map copy',exact:true})).toBeVisible({timeout:30000});
      await page.getByRole('button',{name:'Open edited map copy',exact:true}).click();
      await expect(page.getByRole('tab',{name:/spatial copy/i})).toHaveAttribute('aria-selected','true');
      const world=await call('open_built_map',{projectId:id,buildId:worldCopy.id});
      expect(world.inspection.header.version).toBe(609);
      expect(world.inspection.mesh.positions.every((v,i)=>near(v,group.inspection.mesh.positions[i]+offset[i%3]))).toBe(true);
      for (const object of world.project.scene) {
        const before=group.project.scene.find(row=>row.id===object.id);
        expect(object.position.every((axis,i)=>near(axis,before.position[i]+offset[i]))).toBe(true);
      }
      const verify=await import('node:child_process');
      for (const build of [groupCopy,worldCopy]) {
        for (const field of ['crc32_mismatched','stub_count','is_protected']) {
          const value=verify.execFileSync(path.resolve('tools/invader/invader-info.exe'),['-T',field,build.output],{
            encoding:'utf8',windowsHide:true,
          }).trim();
          expect(['0','false']).toContain(value);
        }
      }
      expect(hash(await fs.readFile(map))).toBe(originalHash);
      receipt.spatialCopy={groupSize:ids.size,groupOffset:[2,0,0],wholeMapOffset:offset,
        placements:world.project.scene.length,bspParts:world.inspection.mesh.parts.length,
        viewportDrag:true,dragCancellation:true,undoRedo:true,save:true,nativeReadback:true,independentCacheValidation:true};
      receipt.checks.push('Group and whole-map translation through native CE build, readback, and independent cache validation');
    }
  }
  // Optional scoped acceptance reuses this real desktop and its isolated profile.
  // Original caches remain read-only; placements are saved in the test project.
  if (process.env.SPARK_TITLE_MAP) {
    const map = path.resolve(process.env.SPARK_TITLE_MAP);
    const original = hash(await fs.readFile(map));
    const invoke = (command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
    await invoke('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,resourceDirectory:path.dirname(map)}});
    const [opened] = await invoke('import_paths',{paths:[map]});
    await page.reload();
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+opened.project.id+'"]').click();
    await expect(page.getByTestId('viewport')).toBeVisible({timeout:60000});
    receipt.workspaceTitles=await checkWorkspaceTitles(page,[1000,1440]);
    expect(hash(await fs.readFile(map))).toBe(original);
    receipt.checks.push('Centered workspace names with an open map and unchanged original');
  }
  if (process.env.SPARK_TERRAIN_BLEND === '1'||process.env.SPARK_TERRAIN_STITCH==='1') {
    const stitch=process.env.SPARK_TERRAIN_STITCH==='1';
    const nativeTerrain=stitch&&process.env.SPARK_TERRAIN_TAGS;
    const crossing=nativeTerrain&&process.env.SPARK_TERRAIN_CROSSING==='1';
    const branching=crossing&&process.env.SPARK_TERRAIN_BRANCH==='1';
    const repeatDrop=crossing&&process.env.SPARK_REPEAT_DROP;
    const donorHash=repeatDrop?hash(await fs.readFile(repeatDrop)):null;
    let repeatEvidence;
    const recover=crossing&&process.env.SPARK_TERRAIN_RECOVER;
    const drive=crossing&&process.env.SPARK_TERRAIN_DRIVE==='1';
    const hill=!drive&&crossing&&process.env.SPARK_TERRAIN_HILL==='1';
    const groundStarts=nativeTerrain&&process.env.SPARK_TERRAIN_STARTS==='1';
    const kitSettings=nativeTerrain?{...(recover?{resourceDirectory:path.dirname(recover)}:{}),hekDirectory:process.env.SPARK_TERRAIN_KIT,hekFlavor:'h1aEk',
      hekTagsDirectory:await assertQaOutputPath(path.resolve(nativeTerrain),{reservationBytes:0}),invaderDirectory:path.resolve('tools/invader')}:{};
    const call = (command, args = {}) => page.evaluate(({command,args}) => window.__TAURI_INTERNALS__.invoke(command,args), {command,args});
    await call('save_settings',{settings:{...boot.settings,...kitSettings,onboardingCompleted:true,autoBuild:false}});
    await page.setViewportSize({width:1440,height:900});
    if(repeatDrop){
      const ce=path.dirname(path.dirname(repeatDrop));
      await call('register_runtime',{registration:{id:'qa-ce',runtimeId:'haloCustomEdition',root:ce,executable:path.join(ce,'haloce.exe'),dataRoot:ce,version:null,networkVersion:null}});
    }
    const {project} = await call('create_quickforge_project',{title:'Terrain boundary QA',template:nativeTerrain?'emptyArena':'customBlank',target:nativeTerrain?'mccSteam':'haloCustomEdition'});
    const doc = project.quickForge;
    const materialId = doc.materials.find(m=>!m.name.startsWith('+')).id;
    const tile = (name,x,height) => ({id:crypto.randomUUID(),name,materialId,kind:'terrain',position:[x,0,-1],
      rotation:[0,0,0],dimensions:[8,8,2],steps:4,heights:Array(25).fill(height),visible:true,locked:false});
    const room=doc.geometry[0];
    doc.geometry=[tile('West',0,0),tile('East',8,1)];
    if(stitch)doc.geometry.push({...tile('NW',0,2),position:[0,8,-1]},{...tile('NE',8,3),position:[8,8,-1]});
    if(nativeTerrain){
      doc.skyPath='levels/test/bloodgulch/bloodgulch';
      doc.materials.find(m=>m.id===materialId).shaderPath='levels/test/bloodgulch/shaders/cap_metal';
      doc.geometry.push({...room,position:[4,4,2],dimensions:[32,32,14]});
      doc.spawns.forEach((spawn,i)=>{spawn.position=[i%2?9:-1,i<2?-1:9,(i%2)+(i<2?0:2)+.15];});
    }
    if(crossing){
      doc.geometry=[doc.geometry[0],doc.geometry.at(-1)];
      if(drive){
        doc.geometry[0].dimensions=[16,12,2];
        Object.assign(doc.geometry[1],{position:[8,0,2],dimensions:[40,24,14]});
      }
      doc.spawns.forEach((spawn,i)=>{spawn.position=[drive?-5:-2,hill?i-1.5:i*1.5-2.25,.1];spawn.facing=0;});
    }
    if(groundStarts){
      for(const b of doc.geometry.slice(0,4)){
        b.heights=b.heights.map((_,i)=>1+(b.position[0]+(i%5-2)*2)/8);
      }
      doc.spawns.forEach((spawn,i)=>{
        spawn.position=[i%2?9:-1,i<2?-1:9,i===3?2.25:i===0?3:0.2];
        spawn.locked=i===3;
      });
    }
    let recovery;
    if(recover){
      const original=hash(await fs.readFile(recover));
      const [donor]=await call('import_paths',{paths:[recover]});
      const pistol=donor.inspection.tags.find(t=>t.class==='weap'&&t.path.replaceAll('\\','/')==='weapons/pistol/pistol');
      const binding=await call('prepare_native_asset_import',{projectId:project.id,sourceProjectId:donor.project.id,sourceSha256:original,tagId:pistol.id,existing:null});
      project.nativeAssetImports=[binding];
      doc.placements.push({id:crypto.randomUUID(),name:'Imported pistol',tagId:pistol.id,tagPath:pistol.path,tagClass:pistol.class,
        sourceProjectId:donor.project.id,sourceSha256:original,position:[1,0,.15],rotation:[0,0,0],team:-1,respawnSeconds:30,visible:true,locked:false});
      const folder=path.join(root,'library','asset-imports',project.id,binding.id);
      const raw=await fs.readFile(path.join(folder,'import.json'));
      expect(hash(raw)).toBe(binding.receiptSha256);
      const manifest=JSON.parse(raw);
      const withheld=[];
      for(const suffix of ['.weapon','.bitmap']){
        const file=manifest.files.find(f=>f.path.endsWith(suffix));
        const full=path.join(folder,'tags',file.path);
        if(!path.resolve(full).startsWith(path.resolve(folder,'tags')+path.sep))throw Error('Outside disposable import');
        await assertQaOutputPath(full,{reservationBytes:0});
        expect(hash(await fs.readFile(full))).toBe(file.sha256);
        withheld.push([full,file.sha256]);
      }
      recovery={withheld,binding,original,extraction:manifest.extractionJobId};
    }
    await call('save_project',{project});
    const id=project.id;
    const open=async()=>{
      await page.reload();
      await chooseTool(page,'Map library');
      await page.locator('.map-card[data-project-id="'+id+'"]').click();
      await chooseTool(page,'Level editor');
      if(!await page.locator('.forge-tree-select').first().isVisible()) await openDrawer(page,'Build tools');
      await page.locator('.forge-tree-select').filter({hasText:'West'}).click();
      if(!await page.locator('.forge-inspector').isVisible()) await openDrawer(page,'Inspector');
    };
    const save=async value=>{
      await page.keyboard.press('Control+s');
      await expect.poll(async()=>{
        const {project}=await call('open_project',{id});
        return project.quickForge.geometry.map(b=>b.heights[14]);
      },{timeout:15000}).toEqual([value,1]);
    };
    await open();
    if(stitch){
      if(crossing){
        const rise=page.getByLabel('Terrain height change',{exact:true});
        await revealPagedControl(rise);
        await rise.fill('1');await rise.press('Tab');
        await page.getByLabel('Extend from edge',{exact:true}).selectOption('1');
        await page.getByRole('button',{name:'Extend terrain',exact:true}).click();
        const checkTiles=async(expected)=>{
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>{
            const {project}=await call('open_project',{id});
            return project.quickForge.geometry.filter(b=>b.kind==='terrain').map(b=>b.position[0]);
          },{timeout:15000}).toEqual(expected);
        };
        await expect(page.getByText('1 terrain source seam',{exact:true})).toBeVisible();
        await checkTiles([0,drive?16:8]);
        await page.keyboard.press('Control+z');await checkTiles([0]);
        await page.keyboard.press('Control+y');await checkTiles([0,drive?16:8]);
        if(repeatDrop){
          const shelf=page.getByRole('region',{name:'Asset library panel',exact:true});
          if(!await shelf.isVisible())await openDrawer(page,'Asset library');
          await shelf.getByLabel('Asset library type').selectOption('weap');
          await shelf.getByLabel('Search loaded assets').fill('pistol');
          const canvas=page.locator('.forge-viewport canvas').first();
          const rows=page.locator('.forge-tree-select').filter({hasText:/^.*pistol/i});
          const panel=page.locator('.forge-inspector');
          for(const i of [0,1]){
            const indexed=shelf.locator('.indexed-asset-results button[title*="weap"]').filter({hasText:/^pistolbloodgulch/i}).first();
            const loaded=shelf.locator('.asset-preview-drag[title*="bloodgulch" i]').filter({has:shelf.page().getByRole('button',{name:/^Collections for pistol from/i})}).first();
            const card=i&&await loaded.isVisible()?loaded:indexed;
            try{await expect(card).toBeVisible({timeout:35000});}
            catch(e){console.log('Shelf', (await shelf.innerText()).slice(-900));throw e;}
            console.log('Drop',i,await card.getAttribute('title'));
            const box=await canvas.boundingBox();
            await card.dragTo(canvas,{targetPosition:{x:box.width*(.45+i*.1),y:box.height*.54},timeout:15000});
            await expect(rows).toHaveCount(i+1,{timeout:90000});
            if(i){
              await page.keyboard.press('Control+z');await expect(rows).toHaveCount(1);
              await page.keyboard.press('Control+y');await expect(rows).toHaveCount(2);
              await rows.last().click();
            }
            if(!await panel.isVisible())await openDrawer(page,'Inspector');
            const properties=panel.getByRole('button',{name:'Properties',exact:true});
            if(await properties.isVisible())await properties.click();
            for(const [axis,value] of [['X',i?'3':'1'],['Y',i?'1':'-1'],['Z','0.15']]){
              const field=panel.getByLabel('Position '+axis,{exact:true});
              await field.fill(value);await field.press('Tab');await expect(field).toHaveValue(value);
            }
            await page.keyboard.press('Control+s');
            await expect.poll(async()=> (await call('open_project',{id})).project.quickForge.placements.map(p=>p.position),{timeout:12000}).toEqual([[1,-1,.15],[3,1,.15]].slice(0,i+1));
            const saved=(await call('open_project',{id})).project;
            expect(saved.nativeAssetImports).toHaveLength(1);
            const binding=saved.nativeAssetImports[0];
            expect(binding.sourceSha256).toBe(await donorHash);
            if(!i){
              const folder=path.join(root,'library','asset-imports',id,binding.id);
              const raw=await fs.readFile(path.join(folder,'import.json'));
              expect(hash(raw)).toBe(binding.receiptSha256);
              const bitmap=JSON.parse(raw).files.find(f=>f.path.endsWith('.bitmap'));
              const full=path.resolve(folder,'tags',bitmap.path);
              if(!full.startsWith(path.resolve(folder,'tags')+path.sep))throw Error('Outside fixture');
              await assertQaOutputPath(full,{reservationBytes:0});
              expect(hash(await fs.readFile(full))).toBe(bitmap.sha256);
              await fs.rename(full,path.join(root,'withheld-dependency'));
              repeatEvidence={binding,full,sha:bitmap.sha256};
            }else{
              expect(binding).toEqual(repeatEvidence.binding);
              expect(hash(await fs.readFile(repeatEvidence.full))).toBe(repeatEvidence.sha);
              console.log('Both placements share one restored import',binding.nativePath,binding.fileCount);
            }
          }
        }
        if(branching||process.env.SPARK_TERRAIN_LOGIC==='1'){
          const inspector=page.locator('.forge-inspector');
          await inspector.getByRole('button',{name:'Properties',exact:true}).click();
          const logic=inspector.locator('.forge-logic-events');
          if(!await logic.evaluate(el=>el.open))await logic.locator(':scope > summary').click();
          const add=logic.getByRole('button',{name:'Add sequence',exact:true});
          const rules=logic.locator('.forge-logic-rule');
          const timer=rules.nth(0),gate=rules.nth(1);
          const set=async(input,n)=>{await input.fill(String(n));await input.press('Tab');await expect(input).toHaveValue(String(n));};
          await add.click();
          await timer.getByLabel('Logic connection name').fill('Count time');
          await timer.getByLabel('Logic event',{exact:true}).selectOption('timer');
          await timer.getByLabel('Sequence step 1',{exact:true}).selectOption('changeVariable');
          await set(timer.getByLabel('Variable change',{exact:true}),2);
          await timer.getByRole('checkbox',{name:'Once'}).uncheck();
          await add.click();
          if(branching){
            await gate.getByLabel('Logic connection name').fill('Change reward');
            await gate.getByLabel('Logic event',{exact:true}).selectOption('timer');
            await gate.getByRole('checkbox',{name:'Once'}).uncheck();
            await gate.getByRole('checkbox',{name:/Check a variable/}).check();
            await gate.getByLabel('Variable comparison').selectOption('below');
            await set(gate.getByLabel('Variable threshold'),6);
            await gate.getByLabel('Sequence step 1',{exact:true}).selectOption('setVariable');
            await gate.getByLabel('Set variable name').fill('Gate');
            await set(gate.getByLabel('Variable value',{exact:true}),11);
            await gate.getByRole('button',{name:'Add otherwise step'}).click();
            const split=gate.getByLabel('If false',{exact:true});
            await expect(split).toHaveValue('1');
            await split.focus();
            await page.keyboard.press('Control+z');
            await expect(split).toHaveValue('');
            await page.keyboard.press('Control+y');
            await expect(split).toHaveValue('1');
            await gate.getByLabel('Sequence step 2',{exact:true}).selectOption('setVariable');
            await gate.getByLabel('Set variable name').nth(1).fill('Gate');
            await set(gate.getByLabel('Variable value',{exact:true}).nth(1),22);
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>(await call('open_project',{id})).project.quickForge.logic?.rules[1],{timeout:15000}).toMatchObject({
              once:false,branch:{name:'Stage',comparison:'below',value:6,otherwiseFrom:1},
              actions:[{kind:'setVariable',name:'Gate',number:11},{kind:'setVariable',name:'Gate',number:22}]
            });
          }else{
            await gate.getByLabel('Logic connection name').fill('Open at eight');
            await gate.getByLabel('Logic event',{exact:true}).selectOption('variable');
            const comparison=gate.getByLabel('Variable comparison').first();
            await comparison.focus();
            await comparison.selectOption('equal');
            await expect(comparison).toHaveValue('equal');
            await page.keyboard.press('Control+z');
            await expect(comparison).toHaveValue('atLeast');
            await page.keyboard.press('Control+y');
            await expect(comparison).toHaveValue('equal');
            await set(gate.getByLabel('Variable threshold'),4);
            await gate.getByLabel('Sequence step 1',{exact:true}).selectOption('waitForVariable');
            await gate.getByLabel('Variable comparison').nth(1).selectOption('above');
            await set(gate.getByLabel('Variable threshold').nth(1),6);
            await gate.getByRole('button',{name:'Add step',exact:true}).click();
            await gate.getByLabel('Sequence step 2',{exact:true}).selectOption('setVariable');
            await gate.getByLabel('Set variable name').fill('Gate');
            await set(gate.getByLabel('Variable value',{exact:true}),11);
            await gate.getByRole('checkbox',{name:'Once'}).check();
            await page.keyboard.press('Control+s');
            await expect.poll(async()=>(await call('open_project',{id})).project.quickForge.logic?.rules[1],{timeout:15000}).toMatchObject({
              event:{kind:'variable',comparison:'equal',name:'Stage',atLeast:4},
              actions:[{kind:'waitForVariable',name:'Stage',comparison:'above',atLeast:6},{kind:'setVariable',name:'Gate',number:11}]
            });
          }
        }
        if(drive){
          const shelf=page.getByRole('region',{name:'Asset library panel',exact:true});
          if(!await shelf.isVisible())await openDrawer(page,'Asset Library');
          await shelf.getByLabel('Asset library map',{exact:true}).selectOption('kits');
          await shelf.getByLabel('Search loaded assets').fill('vehicles/warthog/mp_warthog.vehicle');
          const truck=shelf.getByRole('button',{name:/mp_warthog.vehicle.*Drag to place/}).first();
          await truck.dragTo(page.locator('.forge-viewport canvas').first(),{timeout:15000});
          const panel=page.locator('.forge-inspector');
          if(!await panel.isVisible())await openDrawer(page,'Inspector');
          const properties=panel.getByRole('button',{name:'Properties',exact:true});
          if(await properties.isVisible())await properties.click();
          await expect(panel.locator('.forge-tag-reference')).toContainText('mp_warthog');
          for(const [axis,value] of [['X','-2'],['Y','0'],['Z','0.5']]){
            const input=panel.getByLabel('Position '+axis,{exact:true});
            await input.fill(value);
            await input.press('Tab');
            await expect(input).toHaveValue(value);
          }

          const rules=panel.locator('.vehicle-placement-rules');
          for(const label of ['Capture the Flag default','King of the Hill default','King of the Hill allowed','Oddball default','Oddball allowed']){
            await rules.getByLabel(label,{exact:true}).uncheck();
          }
          await page.keyboard.press('Control+z');
          await expect(rules.getByLabel('Oddball allowed')).toBeChecked();
          await page.keyboard.press('Control+y');
          await expect(rules.getByLabel('Oddball allowed')).not.toBeChecked();
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>(await call('open_project',{id})).project.quickForge.placements.find(p=>p.tagClass==='vehi')?.vehicleSpawnFlags,{timeout:15000}).toBe(0x301);
        }
        if(hill){
          await page.locator('.forge-tree-select').filter({hasText:'Terrain extension'}).click();
          const set=async(name,value)=>{
            const input=page.getByLabel('Terrain '+name,{exact:true});
            await input.fill(String(value));await input.press('Tab');
          };
          await set('grid X',2);await set('grid Y',2);await set('brush radius',2);
          const surface=async()=> (await call('open_project',{id})).project.quickForge.geometry.find(b=>b.position[0]===8).heights;
          const history=[await surface()];
          for(const [brush,strength] of [['raise',.55],['lower',.12],['flatten',.45],['smooth',.8]]){
            await set('sculpt strength',strength);
            await page.locator('.forge-brush-palette').getByRole('button',{name:brush,exact:true}).click();
            await page.keyboard.press('Control+s');
            await expect.poll(surface,{timeout:15000}).not.toEqual(history.at(-1));
            history.push(await surface());
          }
          expect(history[1][12]).toBeGreaterThan(history[0][12]);
          expect(history[2][12]).toBeLessThan(history[1][12]);
          expect(history[3][11]).toBeGreaterThan(history[2][11]);
          expect(history[4][12]).toBeLessThan(history[3][12]);
          receipt.terrainHill=history.at(-1);
          console.log('Sculpt center and west sample',history.map(h=>[h[12],h[11]]));
        }
      }else if(groundStarts){
        const before=await call('quickforge_validate',{document:doc});
        expect(before.issues.filter(i=>i.code==='SPAWN_SOLID_COLLISION')).toHaveLength(2);
        const align=page.getByRole('button',{name:'Align starts to terrain · 3',exact:true});
        await revealPagedControl(align);
        await align.click();
        const checkStarts=async(expected)=>{
          await page.keyboard.press('Control+s');
          await expect.poll(async()=>{
            const {project}=await call('open_project',{id});
            return project.quickForge.spawns.map(s=>Math.round(s.position[2]*1000));
          },{timeout:15000}).toEqual(expected);
        };
        await checkStarts([975,2225,975,2250]);
        await page.keyboard.press('Control+z');await checkStarts([3000,200,200,2250]);
        await page.keyboard.press('Control+y');await checkStarts([975,2225,975,2250]);
      }else{
      const button=page.getByRole('button',{name:'Stitch connected terrain',exact:true});
      await revealPagedControl(button);
      await button.click();
      const readCorner=async(expected)=>{
        await page.keyboard.press('Control+s');
        await expect.poll(async()=>{
          const {project}=await call('open_project',{id});
          return project.quickForge.geometry.slice(0,4).map((t,i)=>t.heights[[24,20,4,0][i]]);
        },{timeout:15000}).toEqual(expected);
      };
      await readCorner([1.5,1.5,1.5,1.5]);
      await page.keyboard.press('Control+z');
      await readCorner([0,1,2,3]);
      await page.keyboard.press('Control+y');
      await readCorner([1.5,1.5,1.5,1.5]);
      }
      await open();
      await expect(page.getByText(crossing?'1 terrain source seam':'4 terrain source seams',{exact:true})).toBeVisible();
      const {project:reopened}=await call('open_project',{id});
      if(branching){
        expect(reopened.quickForge.logic.rules[1].branch).toMatchObject({name:'Stage',value:6,comparison:'below',otherwiseFrom:1});
        receipt.checks.push('If true and Otherwise steps, Undo, Redo, Save and reopen');
      }else if(process.env.SPARK_TERRAIN_LOGIC==='1'){
        expect(reopened.quickForge.logic.rules[1].event.comparison).toBe('equal');
        expect(reopened.quickForge.logic.rules[1].actions[0].comparison).toBe('above');
        receipt.checks.push('Variable comparisons in event and wait step, Undo, Redo, Save and reopen');
      }
      if(drive)expect(reopened.quickForge.placements.find(p=>p.tagClass==='vehi')).toMatchObject({position:[-2,0,.5],vehicleSpawnFlags:0x301});
      if(hill)expect(reopened.quickForge.geometry.find(b=>b.position[0]===8).heights).toEqual(receipt.terrainHill);
      const mesh=await call('quickforge_preview',{document:reopened.quickForge});
      expect(mesh.positions.length).toBeGreaterThan(0);
      receipt.checks.push(crossing?'Extended slope, undo, redo, save and reopen':groundStarts?'Aligned unlocked terrain starts with Undo, Redo, Save and reopen':'Stitched four terrain tiles with shared corner, Undo, Redo, Save, reopen and native source preview');
      console.log('Terrain region stitching passed',mesh.positions.length);
      if(nativeTerrain){
        const report=await call('quickforge_validate',{document:reopened.quickForge});
        expect(report.valid,JSON.stringify(report.issues.filter(i=>i.severity==='error'))).toBe(true);
        expect(report.closedComponents).toBe(2);
        if(recovery){
          expect(reopened.nativeAssetImports).toContainEqual(recovery.binding);
          for(const [full] of recovery.withheld)await fs.rename(full,path.join(root,path.basename(full)+'.withheld'));
          if(process.env.SPARK_REPAIR_IMPORT==='1'){
            const exchange=path.join(root,'library','tag-exchanges',recovery.extraction);
            expect(path.dirname(path.resolve(exchange))).toBe(path.resolve(root,'library','tag-exchanges'));
            await assertQaOutputPath(exchange,{reservationBytes:0});
            await fs.rename(exchange,path.join(root,'withheld-extraction'));
            const repair=page.getByRole('button',{name:'Repair import',exact:true});
            if(!await repair.isVisible())await openDrawer(page,'Asset library');
            await repair.click({timeout:12000});
            await page.getByLabel('Imported asset to repair').selectOption(recovery.binding.id);
            const restore=page.getByRole('button',{name:'Restore missing files',exact:true});
            const changed=recovery.withheld[0][0];
            const marker=Buffer.from('QA replacement must remain untouched');
            await fs.writeFile(changed,marker,{flag:'wx'});
            await restore.click();
            await expect(page.locator('.viewport-asset-library').getByRole('status').filter({hasText:'added or modified'})).toBeVisible({timeout:30000});
            expect(await fs.readFile(changed)).toEqual(marker);
            await expect(fs.stat(recovery.withheld[1][0])).rejects.toMatchObject({code:'ENOENT'});
            await fs.rename(changed,path.join(root,'preserved-marker'));
            console.log('Modified weapon preserved without partial repair');
            await restore.click();
            await expect(page.getByText('Verified '+recovery.binding.fileCount+' files. All dependencies are present.',{exact:true})).toBeVisible({timeout:120000});
            for(const [full,sum] of recovery.withheld)expect(hash(await fs.readFile(full))).toBe(sum);
            expect((await call('open_project',{id})).project.nativeAssetImports).toEqual(reopened.nativeAssetImports);
            console.log('Recovered both files from original donor through Asset Library',recovery.binding.fileCount);
          }else console.log('Withheld two verified imported tags before Build map',recovery.binding.fileCount);
        }
        await page.getByRole('button',{name:'Build map',exact:true}).click({timeout:15000});
        let job;
        await expect.poll(async()=>{
          job=await call('quickforge_build_report',{projectId:id});
          return job?.status;
        },{timeout:240000,intervals:[1500]}).toMatch(/^(validated|failed|blocked|cancelled)$/);
        expect(job.status,JSON.stringify([job.blockers,job.build?.message])).toBe('validated');
        expect(job.current).toBe(true);
        const {inspection}=await call('open_built_map',{projectId:id,buildId:job.build.id});
        if(repeatEvidence){
          expect(reopened.nativeAssetImports).toEqual([repeatEvidence.binding]);
          const pickups=inspection.objects.filter(o=>o.kind==='Netgame item');
          expect(pickups).toHaveLength(2);
          expect(inspection.tags.filter(t=>t.class==='weap'&&t.path.replaceAll('\\','/')===repeatEvidence.binding.nativePath)).toHaveLength(1);
          for(const p of reopened.quickForge.placements)expect(pickups.some(o=>o.position.every((v,k)=>Math.abs(v-p.position[k])<.001))).toBe(true);
          expect(hash(await fs.readFile(repeatDrop))).toBe(donorHash);
          console.log('Compiled pickups',JSON.stringify(pickups.map(p=>p.position)));
        }
        if(recovery){
          for(const [full,sum] of recovery.withheld)expect(hash(await fs.readFile(full))).toBe(sum);
          expect(hash(await fs.readFile(recover))).toBe(recovery.original);
          const imported=inspection.tags.find(t=>t.class==='weap'&&t.path.replaceAll('\\','/')===recovery.binding.nativePath);
          expect(imported).toBeTruthy();
          console.log('Recovered weapon in compiled map',imported.path,imported.id,recovery.original);
          receipt.checks.push('Missing weapon and bitmap restored during Build map, compiled and source unchanged');
        }
        if(drive){
          const field=inspection.tags.find(t=>t.class==='scnr').fields.find(f=>f.key==='vehicle-spawn-flags-0');
          expect(field?.value).toBe(0x301);
          receipt.checks.push('Warthog drag, transform, mode filters, Undo, Redo, reopen and native flags 0x0301');
        }
        if(crossing){
          const summary=page.locator('.forge-build-summary');
          if(await summary.getAttribute('aria-expanded')==='false')await summary.click();
          const share=page.locator('.map-export').first();
          await expect(share).toBeAttached({timeout:30000});
          if(await share.locator('summary').count())await share.locator('summary').click();
          await share.getByRole('button',{name:'Create mod ZIP',exact:true}).click();
          const files=share.getByRole('status').locator('code');
          await expect(files.first()).toBeVisible({timeout:60000});
          const [zip,output,modeMetadata]=await files.allTextContents();
          const metadata=JSON.parse(await fs.readFile(modeMetadata,'utf8'));
          expect(hash(await fs.readFile(output))).toBe(job.build.sha256);
          expect(metadata).toMatchObject({cacheSha256:job.build.sha256,mode:'multiplayer',cacheVersion:13,scenarioType:1});
          receipt.terrainBuild={sha256:job.build.sha256,output,modeMetadata,zipSha256:hash(await fs.readFile(zip)),modeSha256:hash(await fs.readFile(modeMetadata))};
        }else if(groundStarts){
          const starts=inspection.objects.filter(o=>o.kind==='Player spawn');
          expect(starts.map(s=>Math.round(s.position[2]*1000))).toEqual([975,2225,975,2250]);
          expect(reopened.quickForge.spawns[3].locked).toBe(true);
          receipt.terrainBuild={sha256:job.build.sha256,starts:starts.map(s=>s.position)};
          expect(hash(await fs.readFile(job.build.output))).toBe(job.build.sha256);
          console.log('Aligned native terrain starts',receipt.terrainBuild);
        }else{
        const floor=({positions:p,indices},x,y)=>{
          const hits=[];
          for(let i=0;i<indices.length;i+=3){
            const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2];
            const bx=p[b]-p[a],by=p[b+1]-p[a+1],cx=p[c]-p[a],cy=p[c+1]-p[a+1];
            const det=bx*cy-cx*by;
            if(Math.abs(det)<1e-8)continue;
            const u=((x-p[a])*cy-(y-p[a+1])*cx)/det,v=(bx*(y-p[a+1])-by*(x-p[a]))/det;
            if(u>=-1e-5&&v>=-1e-5&&u+v<=1.00001){
              const z=p[a+2]*(1-u-v)+p[b+2]*u+p[c+2]*v;
              if(z>-1&&z<5)hits.push(z);
            }
          }
          expect(hits.length,'No surface at '+[x,y]).toBeGreaterThan(0);
          expect(Math.max(...hits)-Math.min(...hits)).toBeLessThan(.01);
          return hits[0];
        };
        const samples=[[4,4]];
        for(const t of [0,4,8])for(const d of [-1,-.1,0,.1,1])samples.push([4+d,t],[t,4+d]);
        const heights=samples.map(([x,y])=>{
          const expected=floor(mesh,x,y);
          for(const m of [inspection.mesh,inspection.renderMesh])expect(floor(m,x,y),[x,y].join(',')).toBeCloseTo(expected,2);
          return expected;
        });
        expect(heights[0]).toBeCloseTo(1.5,2);
        expect(hash(await fs.readFile(job.build.output))).toBe(job.build.sha256);
        receipt.terrainBuild={sha256:job.build.sha256,points:new Set(samples.map(String)).size,corner:heights[0]};
        console.log('Native stitched terrain',receipt.terrainBuild);
        }
      }
    }else{
    const blend=page.getByRole('button',{name:/Blend .* to East/});
    await revealPagedControl(blend);
    await blend.click();
    await save(1);
    await page.keyboard.press('Control+z');
    await save(0);
    await page.keyboard.press('Control+y');
    await save(1);
    await open();
    await expect(page.getByText('1 terrain source seam',{exact:true})).toBeVisible();
    await expect(blend).toHaveCount(0);
    receipt.checks.push('Terrain border blend, Undo, Redo, Save and reopen with one joined seam');
    }
  }
  if (process.env.SPARK_CE_TAG_EXCHANGE === '1') {
    const directory = path.resolve('Runtimes/Halo Custom Edition/maps');
    const paths = ['bloodgulch.map', 'beavercreek.map'].map(name => path.join(directory, name));
    const originals = await Promise.all(paths.map(async file => hash(await fs.readFile(file))));
    const call = (command, args = {}) => page.evaluate(({command,args}) => window.__TAURI_INTERNALS__.invoke(command,args), {command,args});
    await call('save_settings', {settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,
      invaderDirectory:path.resolve('tools/invader'),resourceDirectory:directory}});
    const ids = await page.evaluate(async paths => (await window.__TAURI_INTERNALS__.invoke('import_paths', {paths})).map(row=>row.project.id), paths);
    expect(ids).toHaveLength(2);
    await page.reload();
    const selectPistol = async id => {
      await chooseTool(page, 'Map library');
      await page.locator('.map-card[data-project-id="'+id+'"]').click();
      await expect(page.getByRole('button',{name:'Asset Library',exact:true})).toBeVisible({timeout:30000});
      await chooseTool(page, 'Tag editor');
      await page.getByLabel('Filter tag class',{exact:true}).selectOption('weap');
      await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('pistol');
      await page.locator('.tag-row').filter({has:page.locator('strong',{hasText:/^pistol$/})}).click();
    };
    await selectPistol(ids[0]);
    await page.getByLabel('File menu',{exact:true}).click();
    await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Export tag + dependencies…',exact:true}).click();
    await expect(page.locator('details.tag-secondary-actions[open]')).toBeVisible();
    const job = async () => (await call('list_tag_exchanges')).find(row=>row.sourceProjectId===ids[0] && row.requestedTag.replaceAll('\\','/').endsWith('weapons/pistol/pistol.weapon'));
    await expect.poll(async ()=>(await job())?.fileCount,{timeout:120000}).toBe(252);
    const source = await job();
    await selectPistol(ids[1]);
    await page.getByRole('tab',{name:'Native Output',exact:true}).click();
    if (!await page.locator('details.tag-secondary-actions[open]').count()) await page.locator('details.tag-secondary-actions > summary').click();
    await page.getByLabel('Select extracted tag tree from another compatible map').selectOption(source.jobId);
    await page.getByRole('button',{name:'Stage verified tags in this project',exact:true}).click();
    await expect(page.getByText(/252 verified tag files/)).toBeVisible({timeout:30000});
    for(const [i,file] of paths.entries()) expect(hash(await fs.readFile(file))).toBe(originals[i]);
    receipt.tagExchange={originals,files:source.fileCount};
    receipt.checks.push('File menu export and destination tag staging with unchanged CE maps');
  }
  if (process.env.SPARK_ASSET_LIBRARY_MAP) {
    const map = path.resolve(process.env.SPARK_ASSET_LIBRARY_MAP), originalHash = hash(await fs.readFile(map));
    const call = (command, args = {}) => page.evaluate(({command,args}) => window.__TAURI_INTERNALS__.invoke(command,args), {command,args});
    await call('save_settings', {settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,
      invaderDirectory:path.resolve('tools/invader'),resourceDirectory:path.dirname(map)}});
    const [opened] = await call('import_paths', {paths:[map]});
    if (!opened?.project) throw Error('Asset Library acceptance map did not import');
    const id = opened.project.id, title = opened.project.title, before = opened.project.scene.length;
    await page.reload();await chooseTool(page,'Map library');
    const card = () => page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})});
    await card().click();
    const library = page.getByRole('region',{name:'Asset library panel',exact:true});
    const shortcut = page.getByRole('button',{name:'Asset Library',exact:true});
    await expect(shortcut).toBeVisible();await expect(library).toBeVisible();
    await library.getByLabel('Asset library map',{exact:true}).selectOption(id);
    await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('warthog');
    await library.getByLabel('Asset library type',{exact:true}).selectOption('vehi');
    const slider = library.getByRole('slider',{name:'Preview size',exact:true});
    if (process.env.SPARK_CHECK_THUMBNAILS === '1') {
      receipt.thumbnails = [];
      for (const [type, name] of [['weap','assault rifle'], ['weap','pistol'], ['vehi','warthog']]) {
        await library.getByLabel('Asset library type',{exact:true}).selectOption(type);
        await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill(name);
        const image = library.locator('.library-asset-preview img').filter({visible:true})
          .and(library.getByRole('img',{name:new RegExp(name,'i')})).first();
        await image.waitFor({timeout:30000});
        const fit = await image.evaluate(async img=>{
          await img.decode();
          const canvas = document.createElement('canvas');
          const w = canvas.width = img.naturalWidth, h = canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img,0,0);
          const data=ctx.getImageData(0,0,w,h).data;
          let l=w, r=-1, t=h, b=-1;
          for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const i=(y*w+x)*4;
            if(data[i+3]<32 || (data[3]===255 && data[i]===data[0] && data[i+1]===data[1] && data[i+2]===data[2]))continue;
            l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
          }
          const scale=Math.min(img.clientWidth/w,img.clientHeight/h);
          return {card:[img.clientWidth,img.clientHeight],image:[w,h],edges:[l,t,w-1-r,h-1-b],
            fill:Math.max((r-l+1)*scale/img.clientWidth,(b-t+1)*scale/img.clientHeight)};
        });
        console.log('THUMBNAIL',name,JSON.stringify(fit));
        receipt.thumbnails.push({name,...fit});
        expect(fit.fill).toBeGreaterThan(.75);
        expect(Math.min(...fit.edges)).toBeGreaterThan(0);
      }
    }
    const preview = library.locator('.library-asset-preview').first();
    await expect(library.getByLabel('Find in Asset library drawer',{exact:true})).toHaveCount(0);
    await slider.press('Home');
    await expect.poll(() => preview.evaluate(element => element.clientHeight)).toBe(48);
    await slider.press('End');
    await expect.poll(() => preview.evaluate(element => element.clientHeight)).toBe(160);
    await slider.fill('72');
    const add = library.getByRole('button',{name:/^Add .*warthog.* at view$/i}).first();
    await expect(add).toBeEnabled();
    const picture = add.locator('..').locator('.asset-preview-drag');
    await picture.getByRole('button',{name:/^Collections for /}).click();
    await library.getByLabel('Collection name',{exact:true}).fill('Garage');
    await library.getByRole('button',{name:'Save to collection'}).click();
    const assetType=library.getByLabel('Asset library type',{exact:true});
    await assetType.selectOption('bitmaps');
    await expect(library.getByRole('region',{name:'Loaded map tags'}).locator('code').first()).toHaveText('bitm');
    await assetType.selectOption('vehi');
    await expect(picture.locator('img')).toBeVisible({timeout:30000});
    await revealPagedControl(picture);
    const from = await picture.boundingBox();
    const viewport = page.getByTestId('viewport');
    const to = await viewport.locator('canvas').boundingBox();
    if (!from || !to) throw Error('Warthog preview or map viewport has no visible bounds');
    await page.evaluate(async projectId=>{
      const api=window.__TAURI_INTERNALS__;
      window.assetPhases={};
      const handler=api.transformCallback(({payload})=>{
        if(payload.projectId!==projectId)return;
        const now=Date.parse(payload.timestamp);
        const row=window.assetPhases[payload.phase]??={count:0,start:now,end:now};
        row.count++;
        row.end=now;
      });
      await api.invoke('plugin:event|listen',{event:'spark:job',target:{kind:'Any'},handler});
    },id);
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();
    await page.mouse.move(to.x+to.width*.38,to.y+to.height*.48,{steps:18});
    await expect(viewport.locator('.viewport-asset-drop-target')).toBeVisible();
    const dropStarted = performance.now();
    await page.mouse.up();
    const count = page.getByLabel('Viewport object count',{exact:true});
    await expect.poll(async () => {
      const blocked = library.locator('.asset-placement-unavailable');
      if (await blocked.count()) return 'Placement refused: '+await blocked.first().innerText();
      return await count.innerText();
    },{timeout:90000}).toBe(`${before+1} objects`);
    const dragImportMs = Math.round(performance.now()-dropStarted);
    receipt.assetPhases=await page.evaluate(()=>window.assetPhases);
    console.log('ASSET_PHASES',JSON.stringify(receipt.assetPhases));
    await page.getByTestId('viewport').click({position:{x:40,y:8}});await page.keyboard.press('Control+z');
    await expect(count).toHaveText(`${before} objects`);await page.keyboard.press('Control+y');
    await expect(count).toHaveText(`${before+1} objects`);await page.keyboard.press('Control+s');
    await expect.poll(async () => (await call('open_project',{id})).project.scene.length,{timeout:30000}).toBe(before+1);
    const saved = (await call('open_project',{id})).project.scene;
    await library.getByRole('button',{name:'Close Asset library',exact:true}).click();
    await page.reload();
    await chooseTool(page,'Map library');await card().click();
    await expect(library).toBeHidden();await shortcut.click();await expect(library).toBeVisible();
    await expect(library.getByRole('searchbox',{name:'Search loaded assets',exact:true})).toHaveValue('warthog');
    await expect(slider).toHaveValue('72');
    await assetType.selectOption('collection:Garage');
    await expect(library.locator('.viewport-asset-list article')).toHaveCount(1);
    await expect(add).toBeEnabled();
    await expect(picture.locator('.asset-bookmark')).toHaveAttribute('data-saved','true');
    expect((await call('open_project',{id})).project.scene).toEqual(saved);
    expect(hash(await fs.readFile(map))).toBe(originalHash);
    receipt.assetLibrary = {collectionReopen:true,bitmapCategory:true,mapSha256:originalHash,projectId:id,before,after:saved.length,search:true,placement:true,dragAndDrop:true,dragImportMs,undoRedo:true,saveReopen:true,savedClosedLayout:true,previewSizePersistence:true};
    receipt.checks.push('Asset Library discovery, search, native asset placement, Undo/Redo, Save/reopen and workspace preference persistence');
  }
  if (process.env.SPARK_GUIDE_SWEEP === '1') {
    // Exercise navigation through the packaged controls. Do not start downloads,
    // installs, hosted games or builds simply because a guide links to them.
    const { SPARK_FEATURES, taskLabel } = await import('../../src/featureCatalog.ts');
    const guides = page.getByRole('navigation', {name:'Task guides'});
    const article = page.locator('.learning-guide');
    const title = page.locator('.gs-workspace-window-title');
    if(process.env.SPARK_CHECK_EMPTY_FINDER==='1'){
      const find=async query=>{
        await page.keyboard.press('Control+k');
        const field=page.getByRole('textbox',{name:'Search workspaces',exact:true});
        await field.fill(query);
        return page.locator('.gs-finder-row').filter({has:page.locator('.gs-finder-item.active')});
      };
      await find('');
      const finder=page.getByRole('dialog',{name:'Find tools & workspaces'});
      await finder.getByLabel('Search in',{exact:true}).selectOption('tasks');
      const tasks=SPARK_FEATURES.filter(item=>item.status!=='Research').map(item=>taskLabel(item));
      const entries=finder.locator('.gs-finder-item strong');
      for(let start=24;start<tasks.length;start+=24){
        await finder.getByRole('button',{name:/^Show more/}).click({timeout:5000});
      }
      await expect(entries).toHaveText(tasks);
      await page.keyboard.press('Escape');
      await expect(finder).toBeHidden();
      receipt.checks.push('Ctrl+K listed all '+tasks.length+' supported tasks across result pages');
      const room=await find('Where do I find Volume name?');
      await expect(room).toContainText('Build rooms and tunnels');
      await room.getByRole('button',{name:'New level'}).click();
      const wizard=page.getByRole('dialog',{name:'New BSP Workshop level'});
      await expect(wizard.getByRole('combobox',{name:'New map template'})).toHaveValue('customBlank');
      await wizard.getByRole('button',{name:'Close new map'}).click();
      const assets=await find('Where is my asset library?');
      await assets.getByRole('button',{name:'Map library'}).click();
      await expect(title).toHaveText('Map library');
      await find('no-such-workflow');
      await page.getByRole('button',{name:'Browse features',exact:true}).click();
      await expect(page.getByRole('searchbox',{name:'Find a Spark feature'})).toBeVisible();
      receipt.checks.push('Tool search opened the blank level wizard, map library and feature browser');
    }
    // Reproduce settings navigation after the appearance panel was used.
    await chooseTool(page,'Settings & tools');
    await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    if (process.env.SPARK_GLASS_CHECK==='1') {
      await page.getByRole('tab',{name:'Window',exact:true}).click();
      const opacity=page.getByLabel('Panel opacity',{exact:true});
      await opacity.press('End');
      await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','100%');
      await expect(page.locator('.gs-panel-sample-menu')).toHaveCSS('backdrop-filter','none');
      await opacity.press('Home');
      await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','42%');
      await page.keyboard.press('Control+k');
      await expect(page.locator('.gs-finder-backdrop')).toHaveCSS('backdrop-filter','none');
      await expect(page.locator('.gs-finder-dialog')).toHaveCSS('backdrop-filter',/blur/);
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Reset glass',exact:true}).click();
      receipt.checks.push('Opaque glass skips blur and translucent search blurs only its panel');
    }
    const settingsGuides={
      'ce-setup':'Dependencies & setup','dependency-guide':'Dependencies & setup',
      'forerunner-connection':'Games & tools',
    };
    const visits = [];
    for (const feature of SPARK_FEATURES) {
      await chooseTool(page, 'Learning center');
      await page.getByRole('searchbox', { name: 'Find a demo or workflow' }).fill('');
      const all = page.getByRole('button', { name:'Show all guides', exact:true });
      await guides.waitFor({state:'visible',timeout:10000});
      if (await all.isVisible()) await all.click();
      await expect(guides.getByRole('button')).toHaveCount(SPARK_FEATURES.length);
      const entry = guides.getByRole('button', { name:taskLabel(feature), exact:true });
      await revealPagedControl(entry);
      await entry.click({timeout:5000});
      await expect(article).toHaveAttribute('data-workflow',feature.id);
      await expect(article.locator('h2')).toHaveText(taskLabel(feature));
      await expect(article.locator('ol li').first()).toBeVisible();
      const button = article.locator('button.primary');
      if (feature.status==='Research') {
        await expect(button).toHaveCount(0);
        visits.push([feature.id,'research']);
        continue;
      }
      const label = await button.innerText({timeout:4000});
      await revealPagedControl(button);
      await button.click({timeout:5000});
      await expect(article).toBeHidden();
      if (feature.id==='learn') await expect(page.getByRole('tab',{name:'Glossary',selected:true})).toBeVisible();
      await expect(page.getByText('Loading workspace…',{exact:true})).toBeHidden();
      const destination = await title.textContent();
      if (label==='Choose a map first' || label==='Create or open source map') expect(destination).toBe('Map library');
      else if (feature.id!=='learn') expect(label.toLowerCase()).toBe('open '+destination.toLowerCase());
      const width = await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(label!=='Choose a map first' && ['gpu-lighting','environment'].includes(feature.id)){
        await expect(page.getByRole('tab',{name:'Scene',selected:true,exact:true})).toBeVisible();
        if(feature.id==='gpu-lighting') await expect(page.getByRole('heading',{name:'GPU lighting preview',exact:true})).toBeVisible();
      }
      if(settingsGuides[feature.id]){
        await expect(page.getByRole('tab',{name:settingsGuides[feature.id],exact:true,selected:true})).toBeVisible();
      }
      expect(width, feature.id+' horizontal overflow').toBeLessThanOrEqual(1);
      visits.push([feature.id,label,destination,width]);
      console.log('ROUTE',feature.id,label,'=>',destination,width);
    }
    receipt.guideRoutes=visits;
    receipt.checks.push('Inspected '+visits.length+' guides and followed available launch buttons');
  }
  await page.screenshot({ path: path.join(root, 'startup.png') });
  await page.waitForTimeout(1500);
  if (errors.length) throw Error(errors.join('\n'));
  receipt.complete = true;
} catch (error) {
  receipt.failure = String(error);
  const page = browser?.contexts().flatMap(context => context.pages()).find(page => page.url().includes('tauri.localhost'));
  if (page) {
    await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});
    receipt.visibleFailure = (await page.locator('body').innerText().catch(()=>'' )).slice(-10000);
  }
  throw error;
} finally {
  if (!receipt.complete) console.error('Packaged app failure',JSON.stringify({exit:child.exitCode,signal:child.signalCode,errors:errors.slice(-3),lastOutput:Buffer.concat(chunks).toString().slice(-450)}));
  receipt.errors = errors;
  await fs.writeFile(path.join(root, 'startup.json'), JSON.stringify(receipt, null, 2) + '\n');
  await fs.writeFile(path.join(root, 'process.log'), Buffer.concat(chunks));
  await browser?.close();
  child.kill();
}
