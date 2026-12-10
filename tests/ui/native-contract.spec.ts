import {readFile} from 'node:fs/promises';
import {PerspectiveCamera,Vector3} from 'three';
import {workshopExample} from '../../src/bspWorkshop';
import {exportHaloCeTransport,recoveredCampaignMission,composeRecoveredCampaignMission,haloSourceDeclarations} from '../../src/haloScript';
import {emptyCreatorStudio,blackEchoMission} from '../../src/creatorStudio';
import {defaultNativePlayerProfile} from '../../src/firefight';
import {crc32} from '../../src/sourceZip';
import {auditPagedSurface,samePagedLayout} from './helpers/compactSurfaces';
import {chooseTool,openMissionBeats,openDrawer,openViewMenu,openStudioMenu,revealPagedControl} from './helpers/navigation';
// These are synthetic IPC contract tests. They do not establish native runtime or gameplay verification.
import { test, expect, type Page, type Locator } from '@playwright/test';

// Reach mounted off-page controls through the same visible pager as a creator.
async function pagedControl(page:Page,role:Parameters<Page['getByRole']>[0],name:string,scope:Page|Locator=page){
 const control=scope.getByRole(role,{name,exact:true,includeHidden:true});
 await revealPagedControl(control);return control;
}

// IPC/UI interaction only; native snapshot integrity has independent Rust and
// actual desktop acceptance. No game/filesystem result is inferred here.
async function mockStorageControls(page: Page) {
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke, mock = w.__sparkMock;
    const automatic: Record<string, number> = { a: 3, b: 1, c: 0 }, manual: Record<string, number> = { a: 1, b: 0, c: 0 };
    const locations = { modDirectory: 'C:/Synthetic/Mods', defaultDirectory: 'C:/Synthetic/Mods', runtimeExportDirectories: {} as Record<string, string>, exists: true, projectsDirectory: 'C:/Synthetic/projects', projectsFreeBytes: 20 * 1024 ** 3, modsFreeBytes: 20 * 1024 ** 3, note: 'Synthetic export preferences; no files are created.' };
    const usage = (count: number) => ({ count, logicalBytes: count * 256, allocatedBytes: count * 4096 });
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any = {}) => {
      if (!['storage_overview', 'storage_mod_locations', 'storage_choose_mod_location', 'storage_open_mod_location', 'project_backup_overview', 'create_project_snapshot', 'cleanup_project_backups'].includes(command)) return invoke(command, args);
      mock.calls.push({ command, args: structuredClone(args) });
      if (command === 'storage_overview') return { managed: { root: 'C:/Synthetic/storage', limits: { previewBytes: 1024 ** 3, stagingBytes: 1024 ** 3, diagnosticsBytes: 1024 ** 3, compilerBytes: 1024 ** 3, totalBytes: 8 * 1024 ** 3, perOperationBytes: 1024 ** 3, minimumFreeBytes: 1024 ** 3, abandonedDays: 7 }, entries: [], accountedBytes: 0, freeBytes: 20 * 1024 ** 3, legacyNote: '' }, folders: [], cleanup: { token: 'synthetic', eligible: [], protected: [], bytes: 0 }, note: 'Synthetic storage only.' };
      if (command === 'storage_mod_locations') return structuredClone(locations);
      if (command === 'storage_choose_mod_location') {
        if (args.runtimeId) {
          if (args.reset) delete locations.runtimeExportDirectories[args.runtimeId];
          else locations.runtimeExportDirectories[args.runtimeId] = `C:/Chosen/${args.runtimeId}`;
        } else {
          locations.modDirectory = args.reset ? locations.defaultDirectory : 'C:/Chosen/Mods';
          locations.modsFreeBytes = args.reset ? 20 * 1024 ** 3 : 350 * 1024 ** 2;
        }
        return structuredClone(locations);
      }
      if (command === 'storage_open_mod_location') return null;
      if (command === 'create_project_snapshot') { manual[args.projectId]++; return { id: 'synthetic-manual', reason: 'manual' }; }
      const project = mock.projects[args.projectId].project, retention = project.automaticBackupRetention ?? 3;
      if (command === 'cleanup_project_backups') {
        if (!args.confirmed || args.plan.projectId !== args.projectId || args.plan.retention !== retention) throw Error('Synthetic reviewed-plan mismatch');
        automatic[args.projectId] -= args.plan.entries.length;
        return { files: args.plan.entries.length, logicalBytes: args.plan.entries.length * 256 };
      }
      const count = automatic[args.projectId], eligible = count >= retention ? Math.min(count, count - retention + 1) : 0;
      return { projectId: args.projectId, automaticRetention: retention, inherited: project.automaticBackupRetention == null, automaticAtCapacity: retention > 0 && count >= retention, automaticBlockedReason: retention === 0 ? 'Automatic backups are disabled for this project.' : null, automatic: usage(count), manual: usage(manual[args.projectId]), safety: usage(1), legacy: usage(1), recovery: { present: true, valid: true, logicalBytes: 512, allocatedBytes: 4096 }, total: usage(count + manual[args.projectId] + 3), cleanup: { projectId: args.projectId, sourceSha256: project.source.sha256, retention, entries: Array.from({ length: eligible }, (_, index) => ({ id: `automatic-${index}`, sha256: 'd'.repeat(64), bytes: 256 })) } };
    };
  });
}

test('first-run mod folder is optional and completed setup does not ask again', async ({ page }) => {
  await mockDesktop(page,null); await mockStorageControls(page); await chooseTool(page, 'Start here');
  await revealPagedControl(page.getByRole('button', { name: 'Continue to tools', exact: true, includeHidden:true }));await page.getByRole('button', { name: 'Continue to tools', exact: true }).click();
  const setup = page.getByRole('region', { name: 'First launch Halo setup', exact: true });
  await revealPagedControl(setup.getByText('Project storage & mod exports', { exact: true }));await setup.getByText('Project storage & mod exports', { exact: true }).click();
  await expect(setup).toContainText('C:/Synthetic/projects');
  await expect(setup.getByText('20.0 GiB free', { exact: true })).toHaveCount(2);
  await expect(setup).toContainText('C:/Synthetic/Mods');
  await revealPagedControl(setup.getByRole('button', { name: 'Choose mod folder', exact: true, includeHidden:true }));await setup.getByRole('button', { name: 'Choose mod folder', exact: true }).click();
  await expect(setup).toContainText('C:/Chosen/Mods');
  await expect(setup).toContainText('350 MiB free');
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.filter((row: any) => row.command === 'storage_choose_mod_location').map((row: any) => row.args))).toEqual([{ runtimeId: null, reset: false }]);
  await revealPagedControl(setup.getByRole('button', { name: 'Configure tools later', exact: true, includeHidden:true }));await setup.getByRole('button', { name: 'Configure tools later', exact: true }).click();
  await expect(setup).toBeHidden();
  await chooseTool(page, 'Start here');
  await expect(page.getByRole('heading', { name: 'Your workbench is ready', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose mod folder', exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command !== 'import_dialog') return invoke(command, args);
      w.__sparkMock.calls.push({ command, args });
      return { projects: [await invoke('open_project', { id: 'a' })], failures: [] };
    };
  });
  await (await pagedControl(page, 'button', 'Open a map…')).click();
  await expect(page.getByRole('tab', { name: 'Synthetic baseline', exact: true })).toHaveAttribute('aria-selected','true');
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.find((row: any) => row.command === 'import_dialog')?.args)).toEqual({ includeReport: true });
});

test('project backup limits preserve None, custom values, manual saves and map isolation', async ({ page }) => {
  await mockDesktop(page); await openFixture(page); await mockStorageControls(page);
  await chooseTool(page, 'Settings & tools'); await page.getByRole('tab', { name: 'Storage & Cache', exact: true }).click();
  const backups = page.getByRole('region', { name: 'Current project backups', exact: true });
  const choice = backups.getByRole('combobox', { name: 'Maximum automatic map backups', exact: true });
  await expect(choice).toHaveValue('0');
  await choice.selectOption('0'); await backups.getByRole('button', { name: 'Save limit', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.saved?.automaticBackupRetention)).toBe(0);
  await expect(backups).toContainText('None keeps live Undo in memory; recovery uses your last explicit Save');
  await backups.getByRole('button', { name: 'Back up now', exact: true }).click();
  await expect(backups).toContainText('2 manual');
  const commands = await page.evaluate(() => (window as any).__sparkMock.calls);
  const created = commands.findIndex((row: any) => row.command === 'create_project_snapshot');
  expect(commands.slice(0, created).some((row: any) => row.command === 'save_project' && row.args.project.automaticBackupRetention === 0)).toBe(true);
  await choice.selectOption('custom');
  const custom = backups.getByRole('spinbutton', { name: 'Custom automatic backup limit', exact: true });
  await custom.fill('7'); await custom.press('Tab'); await backups.getByRole('button', { name: 'Save limit', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.saved?.automaticBackupRetention)).toBe(7);
  await chooseTool(page, 'Map library');
  await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: 'Synthetic candidate', exact: true }) }).click();
  await chooseTool(page, 'Settings & tools'); await page.getByRole('tab', { name: 'Storage & Cache', exact: true }).click();
  await expect(choice).toHaveValue('0');
  await page.getByRole('tab', { name: /Synthetic baseline/ }).click();
  await chooseTool(page, 'Settings & tools'); await page.getByRole('tab', { name: 'Storage & Cache', exact: true }).click();
  await expect(backups.getByRole('spinbutton', { name: 'Custom automatic backup limit', exact: true })).toHaveValue('7');
});

test('storage reviews owned automatic backups before removal and keeps runtime export choices separate', async ({ page }, testInfo) => {
  await mockDesktop(page); await openFixture(page); await mockStorageControls(page);
  await chooseTool(page, 'Settings & tools'); await page.getByRole('tab', { name: 'Storage & Cache', exact: true }).click();
  const backups = page.getByRole('region', { name: 'Current project backups', exact: true });
  await backups.getByRole('combobox', { name: 'Maximum automatic map backups', exact: true }).selectOption('3');
  await backups.getByRole('button', { name: 'Save limit', exact: true }).click();
  await expect(backups).toContainText('Limit reached');
  await backups.getByRole('button', { name: 'Review 1 old automatic backups', exact: true }).click();
  const remove = backups.getByRole('button', { name: 'Remove reviewed backups', exact: true, includeHidden:true });await revealPagedControl(remove);
  await expect(remove).toBeDisabled();
  const reviewed = backups.getByRole('list', { name: 'Automatic backups selected for removal', exact: true });
  await expect(reviewed).toContainText('automatic-0'); await expect(reviewed).toContainText('d'.repeat(64));
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.some((row: any) => row.command === 'cleanup_project_backups'))).toBe(false);
  await revealPagedControl(backups.getByRole('checkbox', { name: 'Remove these reviewed automatic backups.', exact: true, includeHidden:true }));await backups.getByRole('checkbox', { name: 'Remove these reviewed automatic backups.', exact: true }).check();
  await revealPagedControl(remove);await remove.click(); await expect(backups).toContainText('2 automatic');
  await expect(backups).toContainText('1 manual'); await expect(backups).toContainText('1 safety checkpoints');
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.find((row: any) => row.command === 'cleanup_project_backups').args)).toMatchObject({ projectId: 'a', confirmed: true, plan: { projectId: 'a', sourceSha256: 'a'.repeat(64), retention: 3 } });
  const folders = page.getByRole('region', { name: 'Mods and export locations', exact: true });
  await revealPagedControl(folders.getByText('Separate export locations per Halo', { exact: true }));await folders.getByText('Separate export locations per Halo', { exact: true }).click();
  await revealPagedControl(folders.getByRole('button', { name: 'Choose OpenCE export folder', exact: true, includeHidden:true }));await folders.getByRole('button', { name: 'Choose OpenCE export folder', exact: true }).click();
  await expect(folders).toContainText('C:/Chosen/openCe');
  await revealPagedControl(folders.getByRole('button', { name: 'Open OpenCE export folder', exact: true, includeHidden:true }));await folders.getByRole('button', { name: 'Open OpenCE export folder', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.filter((row: any) => row.command === 'storage_open_mod_location').at(-1).args)).toEqual({ runtimeId: 'openCe' });
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.filter((row: any) => row.command === 'storage_choose_mod_location').map((row: any) => row.args))).toEqual([{ runtimeId: 'openCe', reset: false }]);
  await page.setViewportSize({ width: 720, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('region', { name: 'Storage and cache settings', exact: true }).screenshot({ path: testInfo.outputPath('storage-controls.png') });
});

test('C63 dropped trigger exposes door setup and preserves one-action history and immediate Save',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Synthetic door setup',template:'customBlank',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],placements:[{id:'door',name:'Corridor door',tagClass:'mach',tagPath:'levels/a10/devices/doors/door small/door small',tagId:null,sourceProjectId:null,sourceSha256:null,position:[4,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}]})));
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Asset library');
  const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('doors');
  await expect(library).toContainText('campaign map such as a10');
  await library.getByRole('button',{name:'Trigger volume',exact:true}).click();
  const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  await revealPagedControl(inspector.getByRole('spinbutton',{name:'Trigger width',exact:true,includeHidden:true}));await expect(inspector.getByRole('spinbutton',{name:'Trigger width',exact:true})).toHaveValue('3');
  await expect(inspector.locator('.forge-logic-events')).toHaveAttribute('open','');
  await revealPagedControl(inspector.getByRole('combobox',{name:'Logic target device',exact:true,includeHidden:true}));await expect(inspector.getByRole('combobox',{name:'Logic target device',exact:true})).toHaveValue('door');
  await revealPagedControl(inspector.getByRole('button',{name:'Cover both sides',exact:true,includeHidden:true}));await inspector.getByRole('button',{name:'Cover both sides',exact:true}).click();
  await revealPagedControl(inspector.getByRole('spinbutton',{name:'Trigger width',exact:true,includeHidden:true}));await expect(inspector.getByRole('spinbutton',{name:'Trigger width',exact:true})).toHaveValue('6');
  await revealPagedControl(inspector.getByRole('button',{name:'Enter → Open',exact:true,includeHidden:true}));await inspector.getByRole('button',{name:'Enter → Open',exact:true}).click();await page.keyboard.press('Control+s');
  const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge);
  await expect.poll(async()=>(await saved())?.logic.rules.length).toBe(1);
  await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.logic.rules.length).toBe(0);
  await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.logic.rules.length).toBe(1);
  const width=inspector.getByRole('spinbutton',{name:'Trigger width',exact:true,includeHidden:true});await revealPagedControl(width);await width.fill('4');await width.press('Tab');await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.logic.triggers[0].dimensions[0]).toBe(4);
  await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.logic.triggers[0].dimensions[0]).toBe(6);
  expect((await saved()).logic.rules[0]).toMatchObject({once:false,event:{kind:'enter'},actions:[{kind:'devicePosition',targetId:'door',value:1}]});
});

test('C63 immediate Undo then Save in one frame saves the undone revision',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const field=page.getByLabel('Velocity',{exact:true});await field.fill('31');await field.press('Tab');
  await page.evaluate(()=>{
    const w=window as any;w.__sparkMock.calls.length=0;
    const input=document.querySelector<HTMLInputElement>('input[aria-label="Velocity"]')!;
    const original=window.requestAnimationFrame,queue:FrameRequestCallback[]=[];
    window.requestAnimationFrame=callback=>{queue.push(callback);return 0;};
    try{
      input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}));
      document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}));
    }finally{window.requestAnimationFrame=original;}
    for(const callback of queue)callback(performance.now());
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.find((c:any)=>c.command==='save_project')?.args.project.tagEdits)).toEqual([]);
});

for(const action of ['save','close','rejected'] as const)test(action==='rejected'?'Save refuses a rejected in-flight Workshop edit and preserves the accepted project':(action==='close'?'Window close':'Save')+' waits for the in-flight Workshop example before capturing its source revision',async({page})=>{
 const close=action==='close',rejected=action==='rejected';
 if(rejected)await page.setViewportSize({width:800,height:600});
 await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Pending geometry',template:'customBlank',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[{id:'metal',name:'Metal',color:'#777777',shaderPath:'levels/test/metal',uScale:1,vScale:1}],spawns:[],objectives:[],placements:[]})));
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
 await page.evaluate(rejected=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;let held=false;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='quickforge_validate'&&!held&&args.document.workshop?.brushes?.length){
    held=true;w.__geometryHeld=true;await new Promise<void>(resolve=>{w.__releaseGeometry=resolve;});
    if(rejected)return {valid:false,issues:[{severity:'error',code:'WORKSHOP_TEST_INVALID',message:'Rejected Workshop test geometry'}]};
   }
   return invoke(command,args);
  };w.__sparkMock.calls.length=0;
 },rejected);
 await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__geometryHeld)).toBe(true);
 const review=page.getByRole('dialog',{name:'Save changes before closing?',exact:true});
 if(close)await page.evaluate(()=>{void (window as any).__sparkMock.emit('tauri://close-requested');});
 else await page.keyboard.press('Control+s');
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>['save_project','close_application'].includes(call.command)))).toBe(false);
 await page.evaluate(()=>(window as any).__releaseGeometry());
 if(close)await review.getByRole('button',{name:'Save changes',exact:true}).click();
 if(rejected){
  await expect(page.getByText(/Rejected Workshop test geometry/)).toBeVisible();
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project').length)).toBe(0);
  await expect(page.getByText(/Save stopped because Workshop rejected the pending geometry edit/)).toBeVisible();
  const exportDraft=page.getByRole('button',{name:'Export unapplied source',exact:true});
  const download=page.waitForEvent('download',{timeout:8000}).catch(()=>null);
  await exportDraft.click({timeout:4000});
  const draft=await download;
  expect(draft,await page.locator('.bsp-intro').innerText()).not.toBeNull();
  expect(draft!.suggestedFilename()).toBe('Workshop-unapplied-source.json');
  const bytes=await (await import('node:fs/promises')).readFile((await draft!.path())!,'utf8');
  expect(JSON.parse(bytes).document.workshop.brushes).toHaveLength(4);
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project').length)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop?.brushes?.length??0)).toBe(0);
  return;
 }

 try {
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop?.brushes?.length)).toBe(4);
 } catch (error) {
  const diagnostic=await page.evaluate(()=>{
   const mock=(window as any).__sparkMock;
   return {calls:mock.calls.filter((call:any)=>['save_project','update_project','commit_workspace_history'].includes(call.command)),saved:mock.saved,staged:mock.staged,body:document.body.innerText.slice(-700)};
  });
  console.log('PENDING_SAVE_FAILURE',JSON.stringify(diagnostic));throw error;
 }

 if(close){
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='close_application'))).toBe(true);
  return;
 }
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).not.toHaveAttribute('aria-description','Unsaved changes');
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop?.brushes?.length??0)).toBe(0);
});

test('C61 build notifications use source-bound metadata and retain unsaved edits without reopening map buffers',async({page})=>{
  await mockDesktop(page);await openFixture(page);const field=page.getByLabel('Velocity',{exact:true});await field.fill('39');await field.press('Tab');
  await page.evaluate(()=>{const m=(window as any).__sparkMock;m.calls.length=0;m.emit('spark:library-changed');});
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.some((r:any)=>r.command==='project_build_history'))).toBe(true);
  await expect(field).toHaveValue('39');expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((r:any)=>r.command==='open_project').length)).toBe(0);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{const value=await original(command,args);return command==='project_build_history'?{...value,sourceSha256:'wrong source'}:value;};w.__sparkMock.emit('spark:library-changed');});
  await expect(page.getByText(/Build history does not match this project source\. Your working draft is retained\./)).toBeVisible();await expect(field).toHaveValue('39');
});

test('C61 Inspector puts selected transforms before global settings and keeps all renderer controls reachable',async({page})=>{
  await page.setViewportSize({width:1280,height:720});await mockDesktop(page);
  await page.evaluate(()=>{(window as any).__sparkMock.projects.a.project.scene=[{id:'synthetic-selection',name:'Synthetic selected object',kind:'Scenery',tagId:null,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:null,rotationOffset:null,assetId:null}];});
  await openFixture(page);await chooseTool(page,'Level editor');
  await openDrawer(page,'Objects');await page.locator('.object-name').first().click();await openDrawer(page,'Inspector');
  const panel=page.getByRole('region',{name:'Inspector panel',exact:true}),selected=panel.locator('.world-inspector-selection');
  await expect(selected).toBeVisible();const selection=await selected.boundingBox(),global=await panel.locator('.gs-render-features').boundingBox();expect(selection!.y).toBeLessThan(global!.y);
  for(const label of ['Position X','Position Y','Position Z','Rotation Yaw','Rotation Pitch','Rotation Roll','Scale X','Scale Y','Scale Z'])await expect(selected.getByRole('spinbutton',{name:label,exact:true})).toHaveCount(1);
  await expect(selected.getByRole('spinbutton',{name:'position 0',exact:true})).toHaveCount(0);
  await revealPagedControl(panel.locator('.gs-render-features>summary'));await panel.locator('.gs-render-features>summary').click();await revealPagedControl(panel.getByLabel('Enable renderer enhancements',{exact:true}));await panel.getByLabel('Enable renderer enhancements',{exact:true}).check();
  const controls=panel.locator('.gs-render-feature-controls');await revealPagedControl(controls.getByLabel('Bloom strength',{exact:true}));await expect(controls.getByLabel('Bloom strength',{exact:true})).toBeVisible();
  const bloom=controls.getByLabel('Bloom strength',{exact:true}),before=await bloom.inputValue();await bloom.focus();await page.keyboard.press('End');await expect(bloom).toHaveValue('2');
  expect(await controls.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);await page.keyboard.press('Control+z');
  await expect(bloom).toHaveValue(before);
});

test('C60 late library replies cannot overwrite a newer snapshot or an open map edit',async({page})=>{
  await mockDesktop(page);await openFixture(page);const field=page.getByLabel('Velocity',{exact:true});await field.fill('31');await field.press('Tab');
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__libraryRefreshProbe={pending:[]};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command!=='bootstrap')return original(command,args);
      const value=await original(command,args);
      return new Promise(resolve=>{w.__libraryRefreshProbe.pending.push({done:false,finish:(title:string)=>{const next=structuredClone(value);next.entries.find((row:any)=>row.id==='b').title=title;resolve(next);}});});
    };
  });
  await page.evaluate(()=>(window as any).__sparkMock.emit('spark:imported'));
  await expect.poll(()=>page.evaluate(()=>(window as any).__libraryRefreshProbe.pending.length)).toBe(1);
  await page.evaluate(()=>(window as any).__sparkMock.emit('spark:imported'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const overlapping=await page.evaluate(()=>(window as any).__libraryRefreshProbe.pending.length>1);
  if(overlapping){
    await page.evaluate(()=>(window as any).__libraryRefreshProbe.pending[1].finish('Newest library snapshot'));
    await chooseTool(page,'Map library');await expect(page.getByRole('heading',{name:'Newest library snapshot',exact:true})).toBeVisible();
    await page.evaluate(()=>(window as any).__libraryRefreshProbe.pending[0].finish('Stale library snapshot'));
  }else{
    await page.evaluate(()=>(window as any).__libraryRefreshProbe.pending[0].finish('Stale library snapshot'));
    await expect.poll(()=>page.evaluate(()=>(window as any).__libraryRefreshProbe.pending.length)).toBe(2);
    await page.evaluate(()=>(window as any).__libraryRefreshProbe.pending[1].finish('Newest library snapshot'));await chooseTool(page,'Map library');
  }
  await expect(page.getByRole('heading',{name:'Newest library snapshot',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Stale library snapshot',exact:true})).toHaveCount(0);
  await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await chooseTool(page,'Tag editor');await expect(field).toHaveValue('31');
});

test('C59 Online separates game hosting, compatible joins and source collaboration',async({page})=>{
  await mockDesktop(page);await page.goto('/');await chooseTool(page,'Online');
  await page.getByRole('button',{name:'Host game',exact:true}).click();
  await expect(page.getByRole('region',{name:'Hosting and servers',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Collaborate',exact:true}).click();
  await expect(page.getByRole('region',{name:'Hosting and servers',exact:true})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Collaborate on source',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Set up editor collaboration',exact:true}).click();
  await expect(page.getByRole('region',{name:'Co-edit setup panel',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close Co-edit setup',exact:true}).click();
  await page.getByRole('button',{name:'Browse games',exact:true}).click();
  await expect(page.getByRole('region',{name:'Collaborate on source',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Host game',exact:true})).toHaveCount(1);
});

// Existing MCC-specific contracts declare their launch preference explicitly.
// Passing null exercises a genuinely unconfigured installation.
async function mockDesktop(page: Page, preferredHalo: 'mccSteam' | null = 'mccSteam') {
  await page.addInitScript((preferredHalo) => {
    localStorage.setItem('guilty-spark-first-run-seen-v1', 'yes');
    const w = window as any;
    const settings = {
      steamDirectory: null,
      mccDirectory: null,
      invaderDirectory: null,
      resourceDirectory: null,
      metadataTemplateDirectory: null,
      nativeExecutable: null,
      autoBuild: false,
      ...(preferredHalo ? {preferredHalo} : {}),
      ...JSON.parse(localStorage.getItem('spark-test-settings')??'{}'),
    };
    const make = (id: string, title: string, value: number) => ({
      project: {
        schemaVersion: 1,
        id,
        title,
        createdAt: '',
        modifiedAt: '',
        source: {
          originalPath: 'fixture.map',
          preservedPath: 'fixture.map',
          sha256: id.repeat(64),
          cacheVersion: 7,
          engine: 'Synthetic test fixture',
          scenarioPath: 'levels/test',
        },
        provenance: {
          creator: 'Synthetic test fixture',
          community: '',
          releaseYear: null,
          description: '',
          sourceUrl: '',
          permissions: '',
        },
        scene: [],
        assets: [],
        tagEdits: [],
        history: [],
        builds: [],
      },
      inspection: {
        header: {
          version: 7,
          engine: 'Synthetic test fixture',
          name: 'test',
          build: '',
          scenarioType: 1,
          fileSize: 100,
          declaredSize: 100,
          tagOffset: 1,
          tagSize: 1,
          crc32: 0,
          flags: 0,
          demoLayout: false,
          compressed: false,
          extended: false,
          legacyTagSizeRepair: false,
        },
        sha256: id.repeat(64),
        tags: [
          {
            id: 1,
            index: 0,
            class: 'weap',
            path: 'weapons/test',
            dataOffset: 4,
            external: false,
            fields: [
              {
                key: 'velocity',
                label: 'Velocity',
                offset: 4,
                kind: 'f32',
                value,
                min: 0,
                max: 100,
                unit: 'units/s',
                targetClass: null,
              },
            ],
            references: [],
          },
        ],
        objects: [],
        mesh: { positions: [], indices: [], label: 'Synthetic fixture', source: 'synthetic' },
        encounters: [],
        scripts: [],
        resources: [],
        diagnostics: [],
        scenarioPath: 'levels/test',
      },
    });
    const projects: Record<string, any> = {
      a: make('a', 'Synthetic baseline', 10),
      b: make('b', 'Synthetic candidate', 25),
      c: make('c', 'Synthetic third donor', 30),
    };
    const forgeFixture=localStorage.getItem('spark-test-forge');
    if(forgeFixture)projects.a.project.quickForge=JSON.parse(forgeFixture);
    const appliedBsp = localStorage.getItem('spark-test-applied-bsp');
    if (appliedBsp) projects.a.project.bspAssembly = JSON.parse(appliedBsp);
    const bootstrap = {
      apiVersion: 1,
      installation: {
        steamPath: null,
        steamExecutable: null,
        mccPath: null,
        halo1Installed: false,
        libraries: [],
        editingTools: null,
        manifestPath: null,
        running: false,
        diagnostics: [],
      },
      managed: null,
      settings,
      entries: Object.values(projects).map((open) => ({
        id: open.project.id,
        title: open.project.title,
        engine: 'Synthetic',
        version: 7,
        sha256: open.inspection.sha256,
        modifiedAt: '2026-01-01',
        creator: 'Test fixture',
        tagCount: 1,
        objectCount: 0,
        status: 'imported',
        projectPath: 'synthetic',
        scenarioType: 1,
      })),
      dataDirectory: 'Synthetic test fixture',
      inboxDirectory: 'Synthetic local Inbox',
      diagnostics: [],
      logs: [],
    };
    const callbacks = new Map<number, (event: any) => unknown>();
    const events = new Map<number, { event: string; handler: number }>();
    // Synthetic IPC contract only. Durable files, process recovery and window
    // leases are covered by test-window-history-native.mjs against the real app.
    const windowHistories = new Map<string, any>();
    let sequence = 0;
    const mock = (w.__sparkMock = {
      projects,
      calls: [] as any[],
      failSave: false,
      failSettings: false,
      delayOpen: 0,
      saved: null as any,
      session:null as any,
      sprint:{enabled:false,sprinting:false,config:{hotkey:'ShiftLeft',multiplier:1.75},observed:{playerDatum:1,multiplier:1,canSprint:false,reason:'Move forward to sprint'},error:null,detail:'Synthetic native sprint state'} as any,
      camera:{enabled:false,active:false,restorePending:false,shortcut:{enabled:true,key:'F6'},config:{back:.4,right:.3,up:.15},observed:{available:true,reason:'Native on-foot camera available',weaponThirdPerson:false,trackCount:1},error:null,detail:'Synthetic native camera state'} as any,
      emit: async (event: string, payload: unknown = null) => {
        for (const [id, item] of events)
          if (item.event === event) await callbacks.get(item.handler)?.({ id, event, payload });
      },
    });
    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: (_event: string, id: number) => events.delete(id),
    };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview:{label:'main'} },
      transformCallback: (callback: (event: any) => unknown) => {
        callbacks.set(++sequence, callback);
        return sequence;
      },
      invoke: async (command: string, args: any = {}) => {
        mock.calls.push({ command, args });
        if(command==='plugin:window|inner_size')return {width:innerWidth,height:innerHeight};
        if(command==='plugin:window|scale_factor')return devicePixelRatio;
        if(command==='plugin:webview|set_webview_zoom')return null;
        if(command==='set_inspection_cache_budget')return {entries:0,estimatedBytes:0,maxEstimatedBytes:args.bytes};
        if (command === 'plugin:event|listen') {
          events.set(++sequence, args);
          return sequence;
        }
        if (command === 'plugin:event|unlisten') return null;
        if(command==='plugin:window|is_fullscreen')return !!mock.fullscreen;
        if(command==='plugin:window|set_fullscreen'){mock.fullscreen=args.value;return null;}
        if(command==='plugin:window|current_monitor')return {name:'Synthetic display',size:{width:1280,height:720},position:{x:0,y:0},workArea:{position:{x:0,y:0},size:{width:1280,height:680}},scaleFactor:1};
        if(command==='plugin:window|set_fullscreen_on_monitor'){if(args.value.x!==0||args.value.y!==0)throw Error('Wrong synthetic display');mock.fullscreen=true;return null;}
        if(command==='plugin:window|is_maximized')return !!mock.maximized;
        if(command==='plugin:window|toggle_maximize'){mock.maximized=!mock.maximized;return null;}
        if(command==='plugin:window|unmaximize'){mock.maximized=false;return null;}
        if(command==='plugin:window|maximize'){mock.maximized=true;return null;}
        if (command === 'managed_runtime_packages') return [];
        if (command === 'runtime_dynamic_layout') return {root:'C:/Owned/SparkDynamicRuntime'};
        if (command === 'runtime_mod_packs') return {registrationId:args.registrationId,supported:false,reason:'No verified compatible pack loader for this synthetic engine.',packs:[],saved:false,needsReview:false,dataRoot:'',inventorySha256:'',orderSha256:null,preferenceSha256:null};
        if (command === 'list_runtime_registrations') return [];
        if (command === 'inspect_runtime_launch') return {environment:{},warnings:[]};
        if (command === 'bootstrap') return structuredClone(bootstrap);
        if (command === 'workspace_layout_names') return [];
        if (command === 'open_workspace_window') return 'synthetic-workspace-window';
        if (command === 'open_project_window') {
          if(mock.enforceTransfer){mock.transferredId=args.id;await new Promise(resolve=>setTimeout(resolve,80));}
          return 'synthetic-map-window';
        }
        if (command === 'project_build_history') {const p=projects[args.id].project;return structuredClone({projectId:p.id,sourceSha256:p.source?.sha256??null,builds:p.builds});}
        if (command === 'open_project') {if(mock.delayOpen){const delay=mock.delayOpen;mock.delayOpen=0;await new Promise(resolve=>setTimeout(resolve,delay));}return structuredClone(projects[args.id]);}
        if (command === 'prepare_native_asset_import') {
          const source = projects[args.sourceProjectId];
          const tag = source?.inspection.tags.find((tag: any) => tag.id === args.tagId);
          if (!tag || source.inspection.sha256 !== args.sourceSha256) throw Error('Synthetic asset identity mismatch');
          return {id:'synthetic-import', sourceProjectId:args.sourceProjectId,sourceSha256:args.sourceSha256,tagId:tag.id,tagClass:tag.class,tagPath:tag.path,nativePath:'synthetic-import/'+tag.path,receiptSha256:'c'.repeat(64),fileCount:1};
        }
        if (command === 'claim_project_document' || command === 'release_project_document') return null;
        if (command === 'read_workspace_history') {
          if(new URLSearchParams(location.search).get('observe')==='1'){
            if(args.projectId!=='a')return {writable:false,owner:null,history:null};
            const original=structuredClone(projects.a.project),draft={...original,tagEdits:[{tagId:1,fieldKey:'velocity',value:27}]};
            return {writable:false,owner:'writer',history:{revision:2,head:{current:'draft',past:['saved'],future:[],dirty:true,limit:100},snapshots:[{key:'draft',project:draft},{key:'saved',project:original}]}};
          }
          return {writable:true,owner:'main',history:structuredClone(windowHistories.get(args.projectId)??null)};
        }
        if (command === 'commit_workspace_history') {
          if(mock.transferredId===args.projectId)throw Error('Editing moved to another window');
          const previous=windowHistories.get(args.projectId);
          if(args.revision!==(previous?.revision??0))throw Error('Synthetic revision conflict');
          const snapshots=new Map((previous?.snapshots??[]).map((s:any)=>[s.key,s]));
          for(const snapshot of args.snapshots)snapshots.set(snapshot.key,structuredClone(snapshot));
          const keys=new Set([args.head.current,...args.head.past,...args.head.future]);
          const next={revision:args.revision+1,head:structuredClone(args.head),snapshots:[...snapshots.values()].filter((s:any)=>keys.has(s.key))};
          windowHistories.set(args.projectId,next);return {revision:next.revision,recoveryWarning:null};
        }
        if(command==='retain_workspace_draft')return 'C:/synthetic/rejected-draft.json';
        if (command === 'auto_connect_classic_textures') return null;
        if (command === 'auto_connect_sound_resources') return null;
        if (command === 'external_map_watch_start' || command === 'external_map_watch_poll') return {watchId:args.projectId??args.watchId,projectId:args.projectId??args.watchId,path:'C:/synthetic/external.map',status:'watching',candidate:null,message:'Watching a synthetic input; no real filesystem is read.'};
        if (command === 'external_map_watch_stop') return null;
        if (command === 'runtime_workbench_report') {
          const actionNames = [['play','Play Halo'],['testScene','Test Scene'],['editLevel','Edit level'],['editTags','Edit tags'],['build','Build'],['publish','Publish'],['findGames','Find games'],['host','Host'],['legacy','Legacy tools']];
          return {report:{schemaVersion:1,profileId:'synthetic',target:{family:'halo1',edition:'synthetic',platform:'windows',distribution:'synthetic',architecture:'x86_64'},capabilities:[],diagnostics:[],playerScale:{goalPlayers:128,checkpoints:[2,8,16,32,64,128],acceptedGamePlayers:null}},profiles:[],sourceIssue:'Synthetic source not built',toolsIssue:'Synthetic kit not configured',actions:actionNames.map(([id,label])=>({id,label,operation:id,availability: id==='findGames'?'ready':'setupRequired',description:'Synthetic operation',nextAction:'Set up the matching runtime',requiresConfirmation:false})),processes:[]};
        }
        if (command === 'runtime_tool_processes') return [];
        if (command === 'live_mcc_cleanup_status') return {hasSession:false,sessionToken:null,pending:[],detail:'No synthetic session'};
        if (command === 'community_listing') {
          const timestamp=Math.floor(Date.now()/1000);
          const servers=['a','b'].map((id,index)=>({id:id.repeat(64),provider:'Synthetic Delta List',source:'synthetic',name:`Synthetic game ${index+1}`,map:{family:'xbox',name:'bloodgulch',pack:null,displayName:'Blood Gulch'},gameType:'Slayer',mode:'multiplayer',players:2,advertisedCapacity:128,open:true,locked:false,inProgress:true,legacyNetworkVersion:43,protocol:'delta',build:null,platform:null,hosting:'synthetic',region:null,providerVerified:false,fetchedAtUnix:timestamp,advertisementAgeSeconds:0}));
          const result={listing:{provider:'synthetic',fetchedAtUnix:timestamp,expiresAtUnix:timestamp+30,servers,rejectedRows:0,diagnostics:[]},stale:false,refreshAfterUnix:timestamp+30,fetching:false,error:null};
          if(w.__sparkMock.deferListing)return new Promise(resolve=>{w.__sparkMock.finishListing=()=>resolve(result);});
          return result;
        }
        if (command === 'community_join_preflight') {
          const result={readiness:'blocked',runtimeId:args.runtimeId,registrationId:'synthetic',issues:[{code:'wrongRuntime',summary:'This synthetic game needs a compatible community runtime',setupRoute:'Runtime adapters'}],limitations:['Synthetic contract only; no game was launched'],connectionOutcome:'unobserved'};
          if(w.__sparkMock.deferJoinCheck)return new Promise(resolve=>{w.__sparkMock.finishJoinCheck=()=>resolve(result);});
          return result;
        }
        if (command === 'bsp_assembly_options') return [{index:0,name:'Synthetic campaign interior',triangles:12}];
        if (command === 'plan_bsp_assembly') {
          const plan = {schemaVersion:1,donorProjectId:args.donorProjectId,donorTitle:projects[args.donorProjectId].project.title,donorSource:structuredClone(projects[args.donorProjectId].project.source),donorTagsDirectory:'C:/synthetic/tags',donorBspIndex:args.donorBspIndex,translation:[20,0,0],yawDegrees:0,tunnelPoints:[[0,0,0],[20,0,0]],tunnelWidth:2,tunnelHeight:1.6,tunnelShaderPath:'synthetic/stone'};
          if(w.__sparkMock.deferBspPlan) return new Promise(resolve=>{w.__sparkMock.finishBspPlan=()=>resolve(plan);});
          return plan;
        }
        if (command === 'preview_bsp_assembly') {
          const assembly=args.draft??projects[args.projectId].project.bspAssembly;
          if(!assembly)throw new Error('No connection to preview');
          const report={inputTriangles:24,outputTriangles:36,generatedUvFaces:0,walkSamples:42,portalCount:2,donorScenery:assembly.includeDonorScenery?3:0,warnings:['Synthetic clearance only; no game was run.']};
          if(w.__sparkMock.deferBspPreview) return new Promise((resolve,reject)=>{w.__sparkMock.finishBspPreview=(success=true)=>success?resolve(report):reject(new Error('Synthetic stale clearance failure'));});
          return report;
        }
        if (command === 'save_project' || command === 'update_project') {
          if (command === 'save_project' && mock.failSave) throw new Error('Synthetic save failure');
          if (command === 'save_project') mock.saved = structuredClone(args.project);
          else mock.staged = structuredClone(args.project);
          projects[args.project.id].project = structuredClone(args.project);
          const p=projects[args.project.id].project;
          return {id:p.id,title:p.title,engine:p.source.engine,version:p.source.cacheVersion,sha256:p.source.sha256,modifiedAt:'saved-receipt-'+p.id,creator:p.provenance.creator,tagCount:projects[p.id].inspection.tags.length,objectCount:p.scene.length,status:'preserved',projectPath:p.id+'.gsproject',scenarioType:1};
        }
        if(command==='quickforge_preview')return {positions:[],normals:[],uvs:[],indices:[],parts:[]};
        if(command==='quickforge_validate')return {valid:true,issues:[],vertices:0,triangles:0,closedComponents:0,sourceSha256:'a'.repeat(64)};
        if(command==='live_mcc_sprint_status')return structuredClone(mock.sprint);
        if(command==='live_mcc_sprint_configure'){mock.sprint={...mock.sprint,enabled:args.enabled,sprinting:false,config:args.config};return structuredClone(mock.sprint);}
        if(command==='live_mcc_camera_status')return structuredClone(mock.camera);
        if(command==='live_mcc_camera_toggle'){const enabled=!mock.camera.enabled;mock.camera={...mock.camera,enabled,active:enabled,config:enabled?(args.config??mock.camera.config):mock.camera.config,observed:{...mock.camera.observed,weaponThirdPerson:enabled}};return structuredClone(mock.camera);}
        if(command==='live_mcc_camera_shortcut'){mock.camera={...mock.camera,shortcut:args.shortcut};return structuredClone(mock.camera);}
        if(command==='live_mcc_camera_configure'){mock.camera={...mock.camera,enabled:args.enabled,active:args.enabled,config:args.config,observed:{...mock.camera.observed,weaponThirdPerson:args.enabled}};return structuredClone(mock.camera);}
        if(command==='forge_session_status')return structuredClone(mock.session ?? JSON.parse(localStorage.getItem('spark-test-restored-session') ?? 'null'));
        if(command==='forge_studio_pending')return JSON.parse(localStorage.getItem('spark-test-restored-edit') ?? 'null');
        if(command==='forge_session_host'){
          const view={sessionId:'11111111-1111-4111-8111-111111111111',revision:0,document:args.document,peers:1,lastAuthor:'host',detail:'Synthetic source session'};
          mock.session={projectId:args.projectId,projectTitle:projects[args.projectId].project.title,sessionId:view.sessionId,role:'host',transport:args.transport,endpoint:'127.0.0.1:32145',key:'a'.repeat(32),view,lan:args.lan};return structuredClone(mock.session);
        }
        if(command==='forge_session_poll'||command==='forge_session_resume')return structuredClone((mock.session ?? JSON.parse(localStorage.getItem('spark-test-restored-session') ?? 'null')).view);
        if(command==='forge_session_leave'){mock.session=null;return null;}
        if(command==='steam_module_status'||command==='choose_steam_module')return {configured:false,appId:480,testMode:true,cancelled:command==='choose_steam_module',detail:'Choose the optional module to enable Steam test transport.'};
        if(command==='runtime_hosting_plan')return {mapTitle:args.projectId?projects[args.projectId].project.title:null,scenarioType:1,cacheVersion:7,plan:{title:'Synthetic MCC Custom Games guide',status:'documented',testStatus:'notRun',automatic:false,steps:['Use Halo CE Custom Games for this multiplayer map.'],limitations:['Two physical game clients were not tested.'],sources:[]}};
        if (command === 'close_application') return null;
        if (command === 'choose_setting_path') return 'C:/synthetic/selected';
        if (command === 'save_settings') {
          if(mock.failSettings)throw new Error('Synthetic settings write failed');
          Object.assign(settings, args.settings);
          localStorage.setItem('spark-test-settings',JSON.stringify(settings));
          return structuredClone(bootstrap);
        }
        if(command==='halo_setup_report')return {schemaVersion:1,runtimes:[],kits:[],mccInstalled:false,invaderConfigured:false};
        if (command === 'export_project' || command === 'choose_project_resources') return null;
        if (command === 'compatibility') throw new Error('Synthetic compatibility error');
        if (command === 'launch_readiness') throw new Error('Synthetic readiness error');
        if (command === 'inspect_template') throw new Error('Synthetic template error');
        if (command === 'discover_halo_connections') return [];
        if (command === 'tool_ecosystem_report') return { projectId: args.projectId, context: { runtimeId: args.runtimeId, sourceKind: 'Synthetic source' }, sourceIssue: null, tools: [] };
        if (command === 'runtime_report')
          return [
            {
              schemaVersion: 1,
              adapterVersion: 1,
              id: 'mccSteam',
              name: 'Synthetic runtime',
              hostPlatform: 'windows',
              installation: null,
              capabilities: [
                {
                  key: 'liveEditing',
                  status: 'unknown',
                  evidence: 'application',
                  testStatus: 'blocked',
                  detail: 'No test bridge',
                  sources: [],
                },
              ],
              mapFamilies: [],
              diagnostics: [],
            },
          ];
        const manifest = {
          schemaVersion: 1,
          adapterVersion: 1,
          runtimeId: 'mccSteam',
          platform: 'windows',
          runtimeBuild: null,
          networkVersion: null,
          executableSha256: null,
          mode: 'mccCustomMultiplayer',
          antiCheatDisabled: null,
          map: { sha256: 'a'.repeat(64), cacheVersion: 7, scenarioType: 1 },
          resources: [],
          packageSha256: null,
          sourceSha256: 'a'.repeat(64),
          buildToolVersion: null,
          buildVerified: false,
          resourceSetVerified: false,
        };
        if (command === 'create_peer_manifest' || command === 'choose_peer_manifest') return manifest;
        if (command === 'compare_peer_manifest')
          return {
            schemaVersion: 1,
            status: 'blocked',
            scope: 'manifestComparisonOnly',
            gameplayVerified: false,
            checks: [{ key: 'buildProof', status: 'blocked', detail: 'Synthetic missing proof' }],
            diagnostics: [],
          };
        throw new Error(`Unexpected synthetic IPC call: ${command}`);
      },
    };
  }, preferredHalo);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'One Halo. Every World. Every Tool. Together.' })).toBeVisible();
}
async function openFixture(page: Page) {
  await page
    .locator('.map-card')
    .filter({ has: page.getByRole('heading', { name: 'Synthetic baseline', exact: true }) })
    .click();
  await chooseTool(page,"Tag editor");
  await expect(page.getByRole('heading', { name: 'test', exact: true })).toBeVisible();
}

test('model previews disclose unsupported source material coverage and preserve edits across contexts',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    const mesh={label:'Synthetic unsupported-material geometry',source:'halo-model-untextured',positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],materialRanges:[]};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='preview_owned_object_model'){w.__sparkMock.calls.push({command,args});return{sourceSha256:args.sourceSha256,objectTagId:args.tagId,modelTagId:700,resourceSha256:null,mesh:structuredClone(mesh),tags:[]};}
      if(command==='preview_owned_object_collision')return structuredClone(mesh);
      return invoke(command,args);
    };
  });
  await openFixture(page);
  const preview=page.getByRole('region',{name:'Actual model preview',exact:true}).locator('.native-model-preview'),coverage=preview.getByRole('status',{name:'Model material coverage',exact:true});
  await expect(preview).toHaveAttribute('data-model-ready','true');
  await expect(preview).toHaveAttribute('data-model-material-gaps','1');
  await expect(preview).toHaveAttribute('data-model-missing-shaders','0');
  await expect(preview).toHaveAttribute('data-model-unassigned-triangles','1');
  await expect(coverage).toHaveText('Source materials incomplete · 1 triangle uses inspection shading.');
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('27');await field.press('Tab');
  const tabs=page.getByRole('tablist',{name:'Asset contexts',exact:true});await tabs.getByRole('tab',{name:'Collision',exact:true}).click();
  await expect(preview).toHaveAttribute('data-collision-status','ready');await expect(coverage).toHaveCount(0);
  await tabs.getByRole('tab',{name:'Properties',exact:true}).click();await expect(coverage).toBeVisible();await expect(field).toHaveValue('27');
  await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='preview_owned_object_model').length)).toBe(1);
});

test('native tag animation is opt-in, reports missing clips and reuses the exact graph response',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,open=w.__sparkMock.projects.a;
    open.inspection.tags.push({id:700,index:1,class:'bipd',path:'characters/test_actor',external:false,fields:[],references:[{label:'Animation graph',targetId:701,class:'antr',offset:40}]},{id:701,index:2,class:'antr',path:'characters/test_graph',external:false,fields:[],references:[]});
    const invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command!=='preview_owned_object_animations')return invoke(command,args);
      w.__sparkMock.calls.push({command,args});
      return {sourceSha256:args.sourceSha256,animations:{objectTagId:args.tagId,graphTagId:701,clips:[],unavailable:['Synthetic unsupported animation fixture']}};
    };
  });
  await openFixture(page);await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('test_actor');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('bipd');await page.locator('.tag-row').click();
  const preview=page.getByRole('region',{name:'Actual model preview',exact:true}),toggle=preview.getByRole('checkbox',{name:'Native animation',exact:true});
  await expect(toggle).not.toBeChecked();
  const requests=()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='preview_owned_object_animations').length);
  expect(await requests()).toBe(0);await toggle.check();await expect(preview.getByText('Native animation unavailable',{exact:true})).toBeVisible();expect(await requests()).toBe(1);
  await toggle.uncheck();await expect(preview.getByText('Native animation unavailable',{exact:true})).toHaveCount(0);await toggle.check();await expect(preview.getByText('Native animation unavailable',{exact:true})).toBeVisible();expect(await requests()).toBe(1);
});

test('asset contexts preserve edits, native prerequisites and map-owned navigation without repeating collision reads',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,open=w.__sparkMock.projects.a;
    open.inspection.tags[0].references=[{label:'Shader',class:'soso',targetId:702,offset:80}];
    open.inspection.tags.push({id:702,index:1,class:'soso',path:'weapons/test/shaders/body',dataOffset:100,external:false,fields:[],references:[],shaderPreview:{kind:'model',alphaTest:false,twoSided:true,uvScale:[2,3]}});
    const previous=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command!=='preview_owned_object_collision')return previous(command,args);
      w.__sparkMock.calls.push({command,args});
      return {label:'Synthetic collision contract',source:'halo-model-collision',positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]};
    };
  });
  await openFixture(page);
  const tabs=page.getByRole('tablist',{name:'Asset contexts',exact:true});
  await expect(tabs.getByRole('tab')).toHaveCount(8);
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('27');
  await tabs.getByRole('tab',{name:'Materials',exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Asset material',exact:true})).toHaveValue('702');
  await expect(page.getByRole('tabpanel',{name:'Materials',exact:true})).toContainText('2 × 3');
  await expect(field).toBeHidden();
  await tabs.getByRole('tab',{name:'Collision',exact:true}).click();
  const preview=page.locator('.tag-model-preview .native-model-preview');
  await expect(preview).toHaveAttribute('data-collision-status','ready');
  await tabs.getByRole('tab',{name:'Native Output',exact:true}).click();
  await page.getByText('Complete native tag editing',{exact:true}).click();await expect(page.getByRole('button',{name:'Open native tag editor',exact:true})).toBeVisible();
  await tabs.getByRole('tab',{name:'Logic',exact:true}).click();await expect(page.getByRole('tabpanel',{name:'Logic',exact:true})).toContainText('Behavior belongs to a placed scenario instance');
  await tabs.getByRole('tab',{name:'Collision',exact:true}).click();await expect(preview).toHaveAttribute('data-collision-status','ready');
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='preview_owned_object_collision').length)).toBe(1);
  await tabs.getByRole('tab',{name:'Properties',exact:true}).click();await expect(field).toHaveValue('27');
  await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');await page.keyboard.press('Control+y');await expect(field).toHaveValue('27');
  await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(27);
  await tabs.getByRole('tab',{name:'Dependencies',exact:true}).click();
  await chooseTool(page,'Map library');await chooseTool(page,'Tag editor');
  await expect(page.getByRole('tab',{name:'Dependencies',exact:true})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Dependencies',exact:true}).press('Home');await expect(page.getByRole('tab',{name:'Properties',exact:true})).toBeFocused();
});

test('a sound context retains its sample choices and stops audition when another context is selected',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(async()=>{
    const w=window as any,open=w.__sparkMock.projects.a;
    open.inspection.tags.push({id:999,index:1,class:'snd!',path:'sound/context_sample',dataOffset:100,external:false,fields:[],references:[]});
    const frames=4410,bytes=new Uint8Array(44+frames*2),view=new DataView(bytes.buffer),text=(at:number,value:string)=>[...value].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));
    text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,22050,true);view.setUint32(28,44100,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,frames*2,true);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    const previous=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='inspect_sound'&&args.tagId===999){w.__sparkMock.calls.push({command,args});return {tagId:999,tagPath:'sound/context_sample',sourceSha256:'a'.repeat(64),warnings:[],permutations:[{pitchRange:0,permutation:0,name:'Synthetic silent WAV',format:'PCM',channels:1,sampleRate:22050,byteLength:frames*2,embedded:true,available:true,sha256:'c'.repeat(64),durationSeconds:.2,reason:null}]};}
      if(command==='preview_sound'&&args.tagId===999)return {name:'Synthetic silent WAV',mime:'audio/wav',sha256:hash,bytes:Array.from(bytes),sourceSha256:'a'.repeat(64),sourceSampleSha256:'c'.repeat(64)};
      return previous(command,args);
    };
  });
  await openFixture(page);await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('context_sample');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('snd!');await page.locator('.tag-row').click();
  const tabs=page.getByRole('tablist',{name:'Asset contexts',exact:true}),sound=page.locator('.sound-inspector');
  await expect(tabs.getByRole('tab',{name:'Sound',exact:true})).toHaveAttribute('aria-selected','true');
  await sound.getByText('Sample details & options',{exact:true}).click();await sound.getByRole('checkbox',{name:'Repeat sample',exact:true}).check();
  await sound.getByRole('button',{name:'Play sample',exact:true}).click();await expect(sound.locator('[data-audition-state]')).toHaveAttribute('data-audition-state','playing');
  const reads=()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='inspect_sound').length),before=await reads();
  await tabs.getByRole('tab',{name:'Properties',exact:true}).click();await expect(sound.locator('[data-audition-state]')).toHaveAttribute('data-audition-state','idle');
  await tabs.getByRole('tab',{name:'Sound',exact:true}).click();await expect(sound.getByRole('checkbox',{name:'Repeat sample',exact:true})).toBeChecked();expect(await reads()).toBe(before);
  await expect(sound.getByRole('button',{name:'Play sample',exact:true})).toBeEnabled();
});

test('asset Logic reuses scenario-instance behavior and author history without adding fields to native tags',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const open=(window as any).__sparkMock.projects.a;
    open.inspection.tags.push({id:704,index:1,class:'mach',path:'devices/test_door',dataOffset:100,external:false,fields:[],references:[]});
    open.project.quickForge={schemaVersion:1,name:'Synthetic source-backed scenario',template:'customBlank',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],placements:[{id:'door',name:'Corridor door',tagClass:'mach',tagPath:'devices/test_door',tagId:704,sourceProjectId:'a',sourceSha256:'a'.repeat(64),position:[4,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}],logic:{schemaVersion:1,triggers:[{id:'trigger',name:'Door approach',position:[4,0,1.5],rotation:[0,0,0],dimensions:[6,3,3],visible:true,locked:false}],devices:[],rules:[]}};
  });
  await openFixture(page);await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('test_door');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('mach');await page.locator('.tag-row').click();await page.getByRole('tab',{name:'Logic',exact:true}).click();
  const logic=page.getByRole('tabpanel',{name:'Logic',exact:true});
  await expect(logic.getByRole('combobox',{name:'Logic asset instance',exact:true})).toHaveValue('door');
  await logic.getByRole('button',{name:'Enter → Open',exact:true}).click();await page.keyboard.press('Control+s');
  const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved);
  await expect.poll(async()=>(await saved())?.quickForge.logic.rules.length).toBe(1);
  expect((await saved()).quickForge.logic.rules[0]).toMatchObject({event:{kind:'enter',triggerId:'trigger'},actions:[{kind:'devicePosition',targetId:'door',value:1}]});expect((await saved()).tagEdits).toEqual([]);
  await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(async()=>(await saved())?.quickForge.logic.rules.length).toBe(0);
  await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');await expect.poll(async()=>(await saved())?.quickForge.logic.rules.length).toBe(1);
  await page.getByRole('tab',{name:'Properties',exact:true}).click();await page.getByRole('tab',{name:'Logic',exact:true}).click();await expect(logic.locator('.forge-logic-events')).toHaveAttribute('open','');
});


test('one Learning center retains guides, glossary and Academy while returning to edited maps',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('27');await field.press('Tab');
  await chooseTool(page,'Learning center');
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  const drawer=page.locator('.gs-navigation-drawer');
  await expect(drawer.getByRole('button',{name:'Learning center',exact:true})).toHaveCount(1);
  await expect(drawer.getByRole('button',{name:'How-to & Glossary',exact:true})).toHaveCount(0);
  await expect(drawer.getByRole('button',{name:'Modding Academy',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tablist',{name:'Learning sections'}).getByRole('tab')).toHaveCount(3);
  await page.getByRole('searchbox',{name:'Find a demo or workflow',exact:true}).fill('Classic maps to MCC');
  await page.getByRole('button',{name:'Classic maps to MCC',exact:true}).click();
  await page.getByRole('button',{name:'Open Build & playtest',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Build & playtest',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Back to previous workspace',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Classic maps to MCC',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'Glossary',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search glossary',exact:true}).fill('Race vehicle');
  await expect(page.locator('.gs-glossary dt')).toHaveText(['Race vehicle and teleporter flags']);
  await page.getByRole('tab',{name:'Academy',exact:true}).click();
  await page.getByRole('button',{name:/07 Halo Modding Brain: the original magic/}).click();
  await expect(page.locator('.gs-lesson-intro h2')).toHaveText('07 Halo Modding Brain: the original magic');
  await expect(page.locator('.gs-legacy-lab')).toHaveCount(0);
  await page.getByText('Classic workflows & companion tools',{exact:true}).click();
  const techniques=page.getByRole('group',{name:'Classic Halo modding technique',exact:true});
  await expect(techniques).toBeVisible();await techniques.getByRole('button').nth(1).click();
  const technique=await techniques.locator('[aria-pressed="true"]').textContent();
  await page.getByText('Classic workflows & companion tools',{exact:true}).click();
  await page.getByText('Classic workflows & companion tools',{exact:true}).click();
  await expect(techniques.locator('[aria-pressed="true"]')).toHaveText(technique!);
  await page.getByRole('button',{name:'Pop out lesson',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_workspace_window').at(-1)?.args)).toEqual({workspace:'academy',context:'legacyPhilosophy'});
  await chooseTool(page,'Tag editor');await expect(field).toHaveValue('27');
  await page.getByRole('button',{name:'Back to previous workspace',exact:true}).click();
  await expect(page.getByRole('tab',{name:'Academy',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.locator('.gs-lesson-intro h2')).toHaveText('07 Halo Modding Brain: the original magic');
  await page.getByRole('tab',{name:'Glossary',exact:true}).click();
  await expect(page.getByRole('searchbox',{name:'Search glossary',exact:true})).toHaveValue('Race vehicle');
  await page.getByRole('searchbox',{name:'Search glossary',exact:true}).fill('zzzz-unavailable');await expect(page.getByText('No matching terms. Try a shorter word or clear the search.')).toBeVisible();
  await page.getByRole('button',{name:'Clear search',exact:true}).click();expect(await page.locator('.gs-glossary dt').count()).toBe(50);
  await page.reload();await chooseTool(page,'Learning center');
  await expect(page.getByRole('tab',{name:'Glossary',exact:true})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:'Guides',exact:true}).focus();await page.keyboard.press('End');
  await expect(page.getByRole('tab',{name:'Academy',exact:true})).toBeFocused();
  await page.getByRole('tab',{name:'Guides',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Classic maps to MCC',exact:true})).toBeVisible();
  await page.setViewportSize({width:800,height:650});
  expect(await page.locator('.learning-center').evaluate(element=>element.scrollWidth<=element.clientWidth)).toBe(true);
});

test('each workspace exposes one pop-out and retains Learning and Settings sections',async({page})=>{
  await mockDesktop(page);
  const routes:[string,string][]=[['Map library','library'],['Start here','get-started'],['Features & workflows','features'],['Learning center','learning'],['Community maps','map-finder'],['Community Thanks','community'],['Compare variants','compare'],['Firefight rules','firefight'],['Creator Studio','creator'],['Build & playtest','build'],['Online','runtimes'],['Asset workshop','assets'],['AI & scenario','scenario'],['Machinima','machinima'],['Tag editor','tags'],['Level editor','quickforge'],['Preservation record','preservation'],['Settings & tools','settings']];
  for(const [name,workspace] of routes){
    await chooseTool(page,name);await openViewMenu(page);const popout=page.getByRole('button',{name:'Pop out workspace',exact:true});await expect(popout).toHaveCount(1);await popout.click();
    await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='open_workspace_window').at(-1)?.args.workspace)).toBe(workspace);
  }
  await page.getByRole('tab',{name:'Dependencies & setup',exact:true}).click();await openViewMenu(page);await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='open_workspace_window').at(-1)?.args)).toEqual({workspace:'settings',section:'dependencies',context:null});
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();await openViewMenu(page);await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='open_workspace_window').at(-1)?.args)).toEqual({workspace:'settings',section:'interface',context:null});
  await chooseTool(page,'Learning center');await page.getByRole('tab',{name:'Glossary',exact:true}).click();await openViewMenu(page);await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='open_workspace_window').at(-1)?.args)).toEqual({workspace:'learning',section:'glossary',context:null});
});

test('the Monitor selector stays local across three windows sharing WebView storage',async({page})=>{
 await mockDesktop(page);const peers=[await page.context().newPage(),await page.context().newPage()];for(const peer of peers)await mockDesktop(peer);
 const orb=(view:Page)=>view.getByRole('button',{name:'Toggle workspace navigation',exact:true});
 const barrier=async(writer:Page,reader:Page)=>{
  await reader.evaluate(()=>{(window as any).__uiStorageBarrier=new Promise<void>(resolve=>{const event=(e:StorageEvent)=>{if(e.key==='spark-window-ui-barrier'){window.removeEventListener('storage',event);resolve();}};window.addEventListener('storage',event);});});
  await writer.evaluate(()=>localStorage.setItem('spark-window-ui-barrier',crypto.randomUUID()));
  await reader.evaluate(async()=>{await(window as any).__uiStorageBarrier;await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));});
 };
 await orb(page).click();for(const peer of peers){await barrier(page,peer);await expect(orb(peer)).toHaveAttribute('aria-expanded','false');}
 await orb(peers[0]).click();await barrier(peers[0],page);await expect(orb(page)).toHaveAttribute('aria-expanded','true');await expect(orb(peers[1])).toHaveAttribute('aria-expanded','false');
 await page.keyboard.press('Escape');await barrier(page,peers[0]);await expect(orb(peers[0])).toHaveAttribute('aria-expanded','true');
 await chooseTool(peers[0],'Learning center');await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');
 await orb(page).click();await peers[1].reload();await expect(orb(peers[1])).toHaveAttribute('aria-expanded','false');await expect(orb(page)).toHaveAttribute('aria-expanded','true');
 for(const peer of peers)await peer.close();
});

test('tab lifting previews the detach threshold, cancels safely and waits for native acknowledgement',async({page})=>{
 await mockDesktop(page);await openFixture(page);const tab=page.getByRole('tab',{name:'Synthetic baseline',exact:true}),box=await tab.boundingBox(),start={x:box!.x+box!.width/2,y:box!.y+box!.height/2};
 await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+2,start.y+1);await expect(page.locator('.gs-tab-tear-preview')).toHaveCount(0);
 await page.mouse.move(start.x+10,start.y,{steps:3});await expect(page.locator('[data-tab-drag-phase=dragging]')).toBeVisible();await expect(tab.locator('..')).toHaveAttribute('data-dragging','true');
 await page.mouse.move(start.x+20,start.y+120,{steps:8});await expect(page.locator('[data-tab-drag-phase=ready]')).toContainText('Release to open in another window');await expect(tab).toBeVisible();
 const preview=await page.locator('.gs-tab-tear-preview').boundingBox();expect(preview!.y).toBeGreaterThan((await page.locator('#gs-window-header').boundingBox())!.height);
 await page.keyboard.press('Escape');await page.mouse.up();await expect(page.locator('.gs-tab-tear-preview')).toHaveCount(0);await expect(tab).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project_window'))).toHaveLength(0);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='open_project_window'){w.__tearCalls=(w.__tearCalls??0)+1;await new Promise<void>(resolve=>{w.__tearResolve=resolve;});}return invoke(command,args);};});
 await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x,start.y+120,{steps:8});await page.mouse.up();
 await expect(page.locator('[data-tab-drag-phase=transferring]')).toContainText('Opening window');await expect(tab).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,clientX:600,clientY:150})));expect(await page.evaluate(()=>(window as any).__tearCalls)).toBe(1);
 await page.evaluate(()=>(window as any).__tearResolve());await expect(tab).toHaveCount(0);
});

test('failed native tab creation retains the document and reduced-motion feedback stays still',async({page})=>{
 await mockDesktop(page);await openFixture(page);const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('23');await velocity.press('Tab');await page.evaluate(()=>{document.documentElement.dataset.gsReducedMotion='true';const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='open_project_window'?Promise.reject(Error('Close the native tool before moving this map')):invoke(command,args);});
 const tab=page.getByRole('tab',{name:'Synthetic baseline',exact:true}),box=await tab.boundingBox();await page.mouse.move(box!.x+50,box!.y+10);await page.mouse.down();await page.mouse.move(box!.x+60,box!.y+120,{steps:8});
 await expect(page.locator('[data-tab-drag-phase=ready]')).toBeVisible();expect(await page.locator('.gs-tab-tear-preview').evaluate(element=>getComputedStyle(element).animationName)).toBe('none');await page.mouse.up();
 await expect(page.locator('[data-tab-drag-phase=failed]')).toContainText('Your tab is retained');await expect(tab).toBeVisible();await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('23');await expect(page.getByText(/Close the native tool before moving this map/)).toBeVisible();
});

test('the menu Monitor eye color is saved appearance and never recaptures its native portrait',async({page})=>{
 await mockDesktop(page);await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 const eye=page.getByLabel('Monitor eye color',{exact:true});await expect(eye).toBeVisible();await eye.fill('#f07abb');
 await expect.poll(()=>page.locator('html').evaluate(root=>getComputedStyle(root).getPropertyValue('--gs-monitor-eye-color').trim())).toBe('#f07abb');
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('guilty-spark:interface-v1')!).monitorEyeColor)).toBe('#f07abb');
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();await expect(page.getByLabel('Monitor eye color',{exact:true})).toHaveValue('#f07abb');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='commit_workspace_history'||c.command==='save_project'))).toHaveLength(0);
});

test('dragging a map tab tears off its current workspace and section into a new window',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Settings & tools');
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  const box=await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).boundingBox();
  await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2,box!.y+110,{steps:8});await page.mouse.up();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project_window').at(-1)?.args)).toEqual({id:'a',workspace:'settings',section:'interface',another:true});
});

test('the current workspace can be dragged into a native window with no map open',async({page})=>{
  await mockDesktop(page);
  for(const [name,workspace] of [['Map library','library'],['Features & workflows','features'],['Community maps','map-finder'],['Online','runtimes'],['Machinima','machinima'],['Tag editor','tags'],['Level editor','quickforge'],['Settings & tools','settings']]){
    await chooseTool(page,name);const box=await page.getByRole('button',{name:'Open work and workspace windows',exact:true}).boundingBox();
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2,box!.y+110,{steps:8});await page.mouse.up();
    await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_workspace_window').at(-1)?.args.workspace)).toBe(workspace);
    expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_workspace_window').at(-1)?.args.another)).toBe(true);
    await expect(page.getByRole('dialog',{name:'Open work',exact:true})).toBeHidden();
  }
});

async function holdWindowFrames(page:Page){
 await page.evaluate(()=>{
  const w=window as any,original=window.requestAnimationFrame;
  w.__windowFrames={original,count:0};
  window.requestAnimationFrame=()=>++w.__windowFrames.count;
 });
 return async()=>page.evaluate(()=>{
  const w=window as any;
  window.requestAnimationFrame=w.__windowFrames.original;
  delete w.__windowFrames;
 });
}

test('popping out a map editor stages the focused edit before transferring its document with paint suspended',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await page.evaluate(()=>{(window as any).__sparkMock.enforceTransfer=true;});
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('28');
  await openViewMenu(page);
  const resume=await holdWindowFrames(page);
  try{
   await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.findIndex((call:any)=>call.command==='open_project_window')),{timeout:2500}).toBeGreaterThan(0);
  }finally{await resume();}
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.tagEdits?.[0]?.value)).toBe(28);
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);
  const move=calls.findIndex((call:any)=>call.command==='open_project_window');expect(move).toBeGreaterThan(0);
  expect(calls.slice(0,move).some((call:any)=>call.command==='update_project')).toBe(true);
  expect(calls.some((call:any)=>call.command==='save_project')).toBe(false);
  expect(calls[move].args).toEqual({id:'a',workspace:'tags'});
  await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  const afterTransfer=await page.evaluate(()=>(window as any).__sparkMock.calls);
  expect(afterTransfer.slice(move+1).filter((call:any)=>call.command==='commit_workspace_history')).toEqual([]);
  await expect(page.getByText('Editing moved to another window',{exact:true})).toHaveCount(0);
});

for(const action of ['close','move','open another view','open a different project'] as const)test('a read-only map can '+action+' without touching the editing window',async({page})=>{
 await mockDesktop(page);await page.goto('/?observe=1');await openFixture(page);
 const tab=page.getByRole('tab',{name:'Synthetic baseline',exact:true});
 await expect(tab).toHaveAttribute('aria-description','Unsaved changes');
 if(action==='open another view'||action==='open a different project'){
  await page.keyboard.press('Control+Shift+p');
  const work=page.getByRole('dialog',{name:'Open work',exact:true});
  await work.getByRole('tab',{name:'Saved projects',exact:true}).click();
  await work.getByRole('button',{name:action==='open another view'?'Open saved project Synthetic baseline in another window':'Open saved project Synthetic candidate',exact:true}).click();
 }else if(action==='move'){
  await openViewMenu(page);await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
 }else{
  await page.keyboard.press('Control+w');
 }
 if(action==='close'||action==='move')await expect(tab).toHaveCount(0);
 else await expect(tab).toHaveAttribute('aria-description','Unsaved changes');
 if(action==='move'||action==='open another view')await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.find((c:any)=>c.command==='open_project_window')?.args)).toMatchObject({id:'a',workspace:'tags',another:true,observe:true});
 if(action==='open a different project')await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('dialog',{name:'Save changes before closing?',exact:true})).toHaveCount(0);
 const writes=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>['save_project','update_project','commit_workspace_history','discard_project_changes','release_project_document','take_project_document'].includes(c.command)));
 expect(writes).toEqual([]);
 expect(await page.locator('.toast.error').allTextContents()).toEqual([]);
});

test('explicit pop-out routes survive completed onboarding and legacy help links stay usable',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>localStorage.setItem('spark-test-settings',JSON.stringify({onboardingCompleted:true})));
  await page.goto('/?workspace=get-started');await expect(page.getByRole('heading',{name:'Your workbench is ready',exact:true})).toBeVisible();
  await page.goto('/?workspace=settings&section=dependencies');await expect(page.getByRole('tab',{name:'Dependencies & setup',exact:true})).toHaveAttribute('aria-selected','true');
  await page.goto('/?workspace=learning&section=glossary');await expect(page.getByRole('tab',{name:'Glossary',exact:true})).toHaveAttribute('aria-selected','true');
  await page.goto('/?workspace=academy&lesson=legacyPhilosophy');await expect(page.locator('.gs-lesson-intro h2')).toHaveText('07 Halo Modding Brain: the original magic');
  await page.goto('/?workspace=how-to');await expect(page.getByRole('tab',{name:'Guides',exact:true})).toHaveAttribute('aria-selected','true');
});

test('one Back and Forward pair restores the workflow without undoing project edits',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('27');await field.press('Tab');
  const back=page.getByRole('button',{name:'Back to previous workspace',exact:true}),forward=page.getByRole('button',{name:'Forward to next workspace',exact:true});
  for(const name of ['Compare variants','Firefight rules','Creator Studio','Build & playtest','Online','Settings & tools','Learning center','Tag editor']){
    await chooseTool(page,name);await expect(back).toHaveCount(1);await expect(forward).toHaveCount(1);
    await expect(page.locator('.gs-workspace-tools').getByRole('button',{name:'Undo (Ctrl+Z)',exact:true})).toHaveCount(0);
  }
  await expect(field).toHaveValue('27');await chooseTool(page,'Map library');await chooseTool(page,'Features & workflows');
  await back.click();await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  await back.click();await expect(field).toHaveValue('27');
  await expect(forward).toHaveAttribute('title',/Map library/);
  await forward.click();await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  await forward.click();await expect(forward).toBeDisabled();
  await page.keyboard.press('Alt+ArrowLeft');await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');await expect(field).toHaveValue('27');
  await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');await page.keyboard.press('Control+y');await expect(field).toHaveValue('27');
  await openDrawer(page,'Changes');
  const changes=page.getByRole('region',{name:'Changes panel',exact:true});await expect(changes.getByRole('group',{name:'Project edit history',exact:true})).toBeVisible();
  await changes.getByRole('button',{name:'Undo (Ctrl+Z)',exact:true}).click();await expect(field).toHaveValue('10');await page.keyboard.press('Control+y');await expect(field).toHaveValue('27');
  await page.getByRole('button',{name:'Close Changes',exact:true}).click();
  await chooseTool(page,'Community Thanks');await expect(forward).toBeDisabled();
});

test('workflow navigation restores each map draft and skips a closed map',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('27');await field.press('Tab');
  await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
  await chooseTool(page,'Tag editor');await expect(field).toHaveValue('25');await field.fill('39');await field.press('Tab');
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();await expect(field).toHaveValue('27');
  const back=page.getByRole('button',{name:'Back to previous workspace',exact:true}),forward=page.getByRole('button',{name:'Forward to next workspace',exact:true});
  await expect(back).toHaveAttribute('title',/Synthetic candidate/);await back.click();await expect(field).toHaveValue('39');
  await expect(page.getByRole('tab',{name:/Synthetic candidate/})).toHaveAttribute('aria-selected','true');
  await forward.click();await expect(field).toHaveValue('27');
  await page.getByRole('button',{name:'Close map Synthetic candidate',exact:true}).click();
  await page.getByRole('dialog',{name:'Save changes before closing?',exact:true}).getByRole('button',{name:'Save changes',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits?.[0]?.value)).toBe(39);
  await expect(page.getByRole('tab',{name:/Synthetic candidate/})).toHaveCount(0);
  await back.click();await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
});

test('workflow navigation includes settings tabs and commits a typed field before keyboard Back',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Settings & tools');
  const tools=page.getByRole('tab',{name:'Games & tools',exact:true}),deps=page.getByRole('tab',{name:'Dependencies & setup',exact:true});
  await deps.click();await expect(deps).toHaveAttribute('aria-selected','true');await page.keyboard.press('Alt+ArrowLeft');await expect(tools).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('Alt+ArrowRight');await expect(deps).toHaveAttribute('aria-selected','true');
  await chooseTool(page,'Tag editor');const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.fill('28');
  await page.keyboard.press('Alt+ArrowLeft');await expect(deps).toHaveAttribute('aria-selected','true');await page.keyboard.press('Alt+ArrowRight');await expect(field).toHaveValue('28');
});

test('C35 drawers remember each workspace and fullscreen preserves editing tools',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const viewport=page.getByTestId('viewport');await expect(viewport).toBeVisible();
 await expect(page.locator('.gs-navigation-drawer')).toBeHidden();const original=await viewport.boundingBox();
 await openDrawer(page,'Inspector');await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();
 await expect.poll(async()=>(await viewport.boundingBox())!.width).toBeLessThan(original!.width-200);
 await page.getByLabel('Inspector drawer options',{exact:true}).click();await page.getByLabel('Inspector position').selectOption('float');await page.getByLabel('Inspector size').fill('430');
 await page.getByLabel('Inspector drawer options',{exact:true}).click();
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await chooseTool(page,"Tag editor");await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await chooseTool(page,"Level editor");await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();await expect(page.getByLabel('Inspector position')).toHaveValue('float');
 await expect(page.getByRole('button',{name:'Focus mode',exact:true})).toHaveCount(0);
 await openViewMenu(page);await page.getByRole('button',{name:'Fullscreen editing',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();await expect(page.getByRole('tablist',{name:'Open maps',exact:true})).toBeVisible();await expect(page.locator('.viewport-toolbar')).toBeVisible();await expect(page.locator('.runtime-dock')).toBeVisible();
 const full=await viewport.boundingBox();expect(full!.height).toBeGreaterThan(original!.height+8);
 const windowButtons=await page.getByRole('group',{name:'Window controls',exact:true}).boundingBox();expect(windowButtons!.y).toBeLessThanOrEqual(6);
 await page.keyboard.press('Escape');await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeHidden();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 await page.keyboard.press('Escape');await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','false');await openDrawer(page,'Inspector');await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Close Inspector',exact:true}).click();await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeHidden();
});

test('object tags open in a hideable drawer without changing workspace, camera layout or history',async({page})=>{
 await page.setViewportSize({width:1280,height:720});
 await mockDesktop(page);await page.evaluate(()=>{const open=(window as any).__sparkMock.projects.a;open.project.scene=[{id:'test-object',name:'Selected test weapon',kind:'Weapon',tagId:1,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:null,assetId:null}];open.inspection.objects=structuredClone(open.project.scene);});
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await page.getByRole('button',{name:'Tag Editor',exact:true}).click();
 await expect.poll(()=>page.locator('.gs-workspace-content').evaluate(element=>getComputedStyle(element).paddingRight)).toBe('0px');
 const viewport=page.getByTestId('viewport'),before=await viewport.boundingBox();
 await openDrawer(page,'Objects');
 await page.getByRole('button',{name:'Selected test weapon',exact:true}).click();
 await page.locator('.viewport-object-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const drawer=page.getByRole('region',{name:'Object tags panel',exact:true});await expect(drawer).toBeVisible();
 for(const size of [{width:800,height:600},{width:1500,height:950},{width:3440,height:1440}]){await page.setViewportSize(size);await expect.poll(()=>drawer.evaluate(panel=>{const content=panel.querySelector('.gs-panel-content')!,header=panel.querySelector(':scope > header')!;return panel.clientHeight-header.getBoundingClientRect().height-content.getBoundingClientRect().height;})).toBeLessThanOrEqual(2);expect(await drawer.evaluate(panel=>panel.scrollWidth-panel.clientWidth)).toBeLessThanOrEqual(1);}
 await page.setViewportSize({width:1280,height:720});
 await revealPagedControl(drawer.getByLabel('Velocity',{exact:true}));await expect(drawer.getByLabel('Velocity',{exact:true})).toBeVisible();
 await expect.poll(async()=>(await viewport.boundingBox())!.width).toBeLessThan(before!.width);await expect(page.getByRole('combobox',{name:'Editing target',exact:true})).toBeVisible();
 const value=drawer.getByLabel('Velocity',{exact:true});await value.fill('23');await value.press('Enter');
 await page.getByRole('button',{name:'Close Object tags',exact:true}).click();await expect(drawer).toBeHidden();
 await openDrawer(page,'Object tags');await expect(drawer.getByLabel('Velocity',{exact:true})).toHaveValue('23');await expect.poll(async()=>(await viewport.boundingBox())!.width).toBeLessThan(before!.width);
 await page.keyboard.press('Control+z');await expect(value).toHaveValue('10');await page.keyboard.press('Control+y');await expect(value).toHaveValue('23');
 await page.getByRole('button',{name:'Close Object tags',exact:true}).click();await openViewMenu(page);await page.getByRole('button',{name:'Fullscreen editing',exact:true}).click();
 await openDrawer(page,'Object tags');await expect(drawer).toBeVisible();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
});

test('object tag dependencies stay selected through session updates until a new object request',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const open=(window as any).__sparkMock.projects.a;open.project.scene=[{id:'dependency-object',name:'Dependency test weapon',kind:'Weapon',tagId:1,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:null,assetId:null}];open.inspection.objects=structuredClone(open.project.scene);open.inspection.tags[0].references=[{label:'Model',targetId:2}];open.inspection.tags.push({id:2,index:1,class:'mod2',path:'models/dependency',external:false,fields:[],references:[]});});
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Objects');await page.getByRole('button',{name:'Dependency test weapon',exact:true}).click();
 await page.locator('.viewport-object-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const drawer=page.getByRole('region',{name:'Object tags panel',exact:true});
 const related=drawer.getByText('Related tags',{exact:true});await revealPagedControl(related);await related.click();
 await drawer.getByRole('button',{name:'Model · dependency',exact:true}).click();await expect(drawer.locator('strong[title="models/dependency"]')).toHaveText('dependency');
 await openViewMenu(page);await page.getByRole('slider',{name:'Map sound volume',exact:true}).fill('0.52');await expect(drawer.locator('strong[title="models/dependency"]')).toHaveText('dependency');
 await page.keyboard.press('Escape');
 await drawer.getByRole('button',{name:'Back to previous tag',exact:true}).click();await revealPagedControl(drawer.getByLabel('Velocity',{exact:true}));await expect(drawer.getByLabel('Velocity',{exact:true})).toBeVisible();
});

test('map audio preferences survive tag drawers, fullscreen and map switches independently',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openViewMenu(page);
 const volume=page.getByRole('slider',{name:'Map sound volume',exact:true});await expect(volume).toHaveValue('0.35');
 await volume.fill('0.61');await page.getByRole('button',{name:'Mute map sounds',exact:true}).click();await expect(page.getByRole('button',{name:'Unmute map sounds',exact:true})).toHaveAttribute('aria-pressed','true');
 await openDrawer(page,'Object tags');await expect(page.getByRole('region',{name:'Object tags panel',exact:true})).toBeVisible();await page.getByRole('button',{name:'Close Object tags',exact:true}).click();await openViewMenu(page);await expect(volume).toHaveValue('0.61');
 await page.keyboard.press('F11');await expect(volume).toBeInViewport();await expect(page.getByRole('button',{name:'Unmute map sounds',exact:true})).toBeInViewport();await page.keyboard.press('Escape');await expect(page.getByLabel('View and window options',{exact:true})).toBeFocused();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await openViewMenu(page);await expect(volume).toHaveValue('0.35');await expect(page.getByRole('button',{name:'Mute map sounds',exact:true})).toBeVisible();
 await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await openViewMenu(page);await expect(volume).toHaveValue('0.61');await expect(page.getByRole('button',{name:'Unmute map sounds',exact:true})).toBeVisible();
});

test('Level Editor uses five pixel gutters and keeps viewport and runtime controls reachable',async({page})=>{
 await page.setViewportSize({width:1500,height:950});
 await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const shell=page.locator('.gs-workspace-shell[data-workspace=level]');
 const dock=page.getByRole('contentinfo',{name:'Runtime & Tools Dock',exact:true});
 await expect(shell).toBeVisible();
 for (const item of [
   shell.locator('.level-editor-context:visible'), shell.locator('.viewport-toolbar:visible'),
   shell.locator('[data-panel-id=objects]:visible > header'),
   shell.locator('[data-panel-id=object-tags]:visible > header'),
   shell.locator('[data-panel-id=asset-library]:visible .asset-library-toolbar'),
   dock.locator('.runtime-dock-actions'),
 ]) await expect.poll(()=>item.evaluate(element=>getComputedStyle(element).gap)).toBe('5px');
 const shelf=dock.locator('.runtime-dock-actions');
 const [dockBox,actionBox]=await Promise.all([dock.boundingBox(),shelf.boundingBox()]);
 expect(dockBox!.height-actionBox!.height).toBeLessThanOrEqual(3);
 const playBox=await dock.getByRole('button',{name:/Play Halo/i}).boundingBox();
 expect(actionBox!.height-playBox!.height).toBeLessThanOrEqual(1);
 for (const width of [1500, 980, 800]) {
   await page.setViewportSize({width,height:720});
   for (const container of [shell.locator('.viewport-toolbar:visible'),dock.locator('.runtime-dock-actions')]) {
     await expect.poll(()=>container.evaluate(element=>{
       const edge=element.getBoundingClientRect();
       return Array.from(element.querySelectorAll('button,select,summary'))
         .filter(control=>control.checkVisibility() && !control.closest('.viewport-vr-help'))
         .every(control=>{const bounds=control.getBoundingClientRect();return bounds.right<=edge.right+1 && bounds.left>=edge.left-1;});
     })).toBe(true);
   }
   await expect(dock.getByRole('button',{name:/Play Halo/i})).toBeVisible();
   await expect(shell.getByTestId('viewport').locator('canvas')).toBeVisible();
 }
});

test('Runtime & Tools matches control and shelf heights across workspaces and fullscreen',async({page})=>{
 await page.setViewportSize({width:1500,height:950});
 await mockDesktop(page);await openFixture(page);
 const dock=page.getByRole('contentinfo',{name:'Runtime & Tools Dock',exact:true});
 const sizes=()=>dock.evaluate(element=>({
  shelf:element.getBoundingClientRect().height,
  buttons:[...element.querySelectorAll('.runtime-dock-heading > button,.runtime-dock-actions > button')].map(button=>button.getBoundingClientRect().height),
 }));
 await expect(dock).toBeVisible();
 const expected=await sizes();
 expect(expected.shelf).toBe(29);
 expect(new Set(expected.buttons)).toEqual(new Set([26]));
 for(const [name,workspace] of [['Tag editor','tags'],['Settings & tools','settings'],['Map library','library'],['Level editor','level']]) {
  await chooseTool(page,name);
  await expect(page.locator('.gs-workspace-shell:visible')).toHaveAttribute('data-workspace',workspace);
  await expect.poll(sizes).toEqual(expected);
 }
 await page.keyboard.press('F11');
 await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 await expect.poll(sizes).toEqual(expected);
});

test('World Outliner selects placed groups and native markers, frames a placement and remembers its dock',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const open=(window as any).__sparkMock.projects.a;
  const vehicle={name:'Warthog 1',kind:'Vehicle',tagId:null,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:null,assetId:null};
  open.project.scene=[{...vehicle,id:'w1'},{...vehicle,id:'w2',name:'Warthog 2',sourceOffset:16,position:[6,0,0]}];
  open.inspection.objects=structuredClone(open.project.scene);
  open.inspection.authoredObjectNames={w1:'Red team transport'};
  open.inspection.mesh.parts=[{name:'BSP 0',indexStart:0,indexCount:3}];
  open.inspection.triggerVolumes=[{name:'Arrival',kind:1,geometry:{corner:[10,0,0],forward:[1,0,0],up:[0,0,1],dimensions:[2,2,2]}}];
 });
 const card=page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})});
 await card.click();
 const shortcut=page.getByRole('button',{name:'World Outliner',exact:true}), outliner=page.getByRole('complementary',{name:'World Outliner',exact:true});
 await expect(shortcut).toHaveAttribute('aria-expanded','true');await expect(outliner).toBeVisible();
 await expect(page.locator('[data-panel-id=objects]:visible')).toHaveAttribute('data-dock','left');
 await expect(page.locator('[data-panel-id=object-tags]:visible')).toHaveAttribute('data-dock','right');
 await expect(page.locator('[data-panel-id=asset-library]:visible')).toHaveAttribute('data-dock','bottom');
 const terrain=outliner.getByRole('region',{name:'Terrain / BSPs',exact:true});
 const terrainHeader=terrain.getByLabel('Terrain / BSPs folder',{exact:true});
 const terrainRow=terrain.getByRole('button',{name:'BSP 0',exact:true});
 await terrainRow.click();
 await expect(terrainRow).toHaveAttribute('aria-pressed','true');
 const [folderBox,terrainBox]=await Promise.all([terrainHeader.boundingBox(),terrainRow.boundingBox()]);
 expect(terrainBox!.x-folderBox!.x).toBeGreaterThanOrEqual(5);
 expect(terrainBox!.height).toBeLessThanOrEqual(folderBox!.height);
 await terrainHeader.click();await expect(terrainRow).toBeHidden();
 await terrainHeader.click();await expect(terrainRow).toHaveAttribute('aria-pressed','true');
 const siblingRows=outliner.getByRole('region',{name:'Vehicles',exact:true}).locator('.object-name');
 await siblingRows.nth(1).click();
 await siblingRows.nth(0).click({modifiers:['Shift']});
 await expect(page.locator('.viewport-object-actions strong')).toHaveText('2 objects selected');
 const vehiclesFolder=outliner.getByLabel('Vehicles folder',{exact:true});await vehiclesFolder.click();
 await expect(outliner.getByRole('button',{name:'Red team transport',exact:true})).toBeHidden();
 await vehiclesFolder.click({modifiers:['Shift']});
 await expect(page.locator('.viewport-object-actions strong')).toHaveText('2 objects selected');
 await expect(outliner.getByRole('button',{name:'Red team transport',exact:true})).toBeHidden();
 const search=outliner.getByLabel('Search scene objects',{exact:true});
 await search.fill('Vehicles');await expect(outliner.getByRole('button',{name:'Arrival',exact:true})).toHaveCount(0);
 const red=outliner.getByRole('button',{name:'Red team transport',exact:true}), second=outliner.getByRole('button',{name:'Warthog 2',exact:true});
 await second.click({modifiers:['Control']});await expect(second).toHaveAttribute('aria-pressed','false');
 await expect(red).toHaveAttribute('aria-pressed','true');
 await red.dblclick();await expect.poll(()=>page.locator('[data-gs-camera-pose]').first().getAttribute('data-gs-camera-pose').then(value=>JSON.parse(value!).target)).toEqual([0,0,.3]);
 await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
 await expect(outliner).toBeVisible();
 const details=page.getByRole('region',{name:'Inspector panel',exact:true});
 await expect(details.getByLabel('Object name',{exact:true})).toHaveValue('Warthog 1');
 for (const layout of ['.selection-details-header','.world-inspector-selection','.inspector-section',
   '.transform-field','.vector-inputs','.notice','.inspector-actions']) {
  const item=details.locator(layout).first();
  await expect(item).toBeVisible();
  expect(await item.evaluate(element=>getComputedStyle(element).gap)).toBe('5px');
 }
 const position=details.getByRole('spinbutton',{name:'Position X',exact:true});
 const form=details.locator('.world-inspector-selection');
 expect(await form.evaluate(element=>Array.from(element.children).slice(1).every((row,index)=>
  Math.abs(row.getBoundingClientRect().top-element.children[index].getBoundingClientRect().bottom-5)<0.1,
 ))).toBe(true);
 await position.fill('1.25');await position.press('Tab');
 await expect(position).toHaveValue('1.25');
 await page.keyboard.press('Control+z');await expect(position).toHaveValue('0');
 await search.fill('trigger arrival');
 await outliner.getByRole('button',{name:'Arrival',exact:true}).dblclick();
 await expect.poll(()=>page.locator('[data-gs-camera-pose]').first().getAttribute('data-gs-camera-pose').then(value=>JSON.parse(value!).target)).toEqual([11,1,1]);
 await page.getByLabel('Objects drawer options',{exact:true}).click();
 await page.getByLabel('Objects position',{exact:true}).selectOption('float');
 await shortcut.click();await expect(outliner).toBeHidden();
 await chooseTool(page,'Tag editor');await chooseTool(page,'Level editor');
 await expect(shortcut).toHaveAttribute('aria-expanded','false');await shortcut.click();
 await expect(page.locator('[data-panel-id="objects"]:visible')).toHaveAttribute('data-dock','float');
 await expect(search).toHaveValue('trigger arrival');
});

test('Asset Library has a compact toolbar and remembers preview size through placement and reopen',async({page})=>{
 await page.setViewportSize({width:1500,height:900});
 await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const shortcut=page.getByRole('button',{name:'Asset Library',exact:true});
 const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 await expect(shortcut).toBeVisible();await expect(library).toBeVisible();
 await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeHidden();
 await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('missing asset');
 await expect(library.getByRole('button',{name:'Add test at view',exact:true})).toHaveCount(0);
 await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('test');
 await library.getByLabel('Asset library map',{exact:true}).selectOption('a');
 const size=library.getByRole('slider',{name:'Preview size',exact:true});
 const picture=library.locator('.library-asset-preview').first();
 const dimensions=()=>picture.evaluate(element=>({width:element.clientWidth,height:element.clientHeight}));
 await expect(library.getByLabel('Find in Asset library drawer',{exact:true})).toHaveCount(0);
 expect((await library.locator('.asset-library-toolbar').boundingBox())!.height).toBeLessThan(40);
 await size.press('Home');await expect(size).toHaveValue('48');
 await expect.poll(async()=>(await dimensions()).height).toBe(48);
 const small=await dimensions();
 await size.press('End');await expect(size).toHaveValue('160');
 await expect.poll(async()=>(await dimensions()).height).toBe(160);
 expect((await dimensions()).width).toBeGreaterThan(small.width);
 await size.fill('72');
 const add=library.getByRole('button',{name:'Add test at view',exact:true});
 await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('weapons/test');
 await expect(add).toHaveText('test');
 await expect(add).toHaveAttribute('title',/weapons\/test/);
 await expect(library.getByRole('button',{name:'Replace selected with test',exact:true})).toHaveCount(0);
 await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('test');
 await revealPagedControl(add);await add.click();
 await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');
 await expect(library.locator('.asset-preview-drag').getByRole('button',{name:'Replace selected with test',exact:true})).toBeEnabled();
 await page.getByTestId('viewport').click({position:{x:8,y:8}});await page.keyboard.press('Control+z');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene.length)).toBe(0);
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene.length)).toBe(1);
 await library.getByRole('button',{name:'Close Asset library',exact:true}).click();
 await expect(library).toBeHidden();await expect(shortcut).toHaveAttribute('aria-expanded','false');
 await chooseTool(page,'Tag editor');await chooseTool(page,'Level editor');await expect(library).toBeHidden();
 await shortcut.focus();await page.keyboard.press('Enter');await expect(library).toBeVisible();
 await expect(library.getByRole('searchbox',{name:'Search loaded assets',exact:true})).toHaveValue('test');
 await expect(size).toHaveValue('72');
});

test('Asset Library respects a saved closed floating placement and an occupied dock',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('guilty-spark-map-session-v1:a:window:main',JSON.stringify({'layout.level':{version:1,focus:false,panels:{'asset-library':{open:false,dock:'float',width:480,height:500,x:100,y:70,pinned:false},objects:{open:true,dock:'left',width:280,height:420,x:60,y:40,pinned:false}}}})));
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 await expect(library).toBeHidden();await expect(page.getByRole('region',{name:'Objects panel',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Asset Library',exact:true}).click();await expect(library).toBeVisible();await expect(library).toHaveAttribute('data-dock','float');
 await expect(page.getByRole('region',{name:'Objects panel',exact:true})).toBeVisible();
});

test('Asset Library remains accessible across QuickForge BSP and Objects modes',async({page})=>{
 await openWorkshopControlFixture(page);
 const shortcut=page.getByRole('button',{name:'Asset Library',exact:true}),library=page.getByRole('region',{name:'Asset library panel',exact:true});
 await expect(shortcut).toBeVisible();await expect(library).toBeVisible();
 await library.getByRole('button',{name:'Close Asset library',exact:true}).click();
 await page.getByRole('button',{name:'Objects & gameplay',exact:true}).click();await expect(library).toBeHidden();
 await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();await expect(shortcut).toBeVisible();
 await shortcut.click();await expect(library).toBeVisible();
});

test('QuickForge World Outliner uses its existing BSP and placement selection',async({page})=>{
 const workshop=await openWorkshopControlFixture(page);
 const outliner=page.getByRole('complementary',{name:'World Outliner',exact:true});
 const search=outliner.getByRole('searchbox',{name:'Search scene objects',exact:true});
 const ramp=outliner.getByRole('button',{name:'Ramp',exact:true});
 await search.fill('terrain ramp');await ramp.click();await expect(ramp).toHaveAttribute('aria-pressed','true');
 await ramp.dblclick();
 await expect.poll(async()=>{
  const pose=await workshop.locator('canvas[data-gs-camera-pose]').getAttribute('data-gs-camera-pose');
  return pose ? JSON.parse(pose).target?.[2] : undefined;
 }).toBeGreaterThan(3);
 await search.fill('player spawns');
 const group=outliner.getByRole('region',{name:'Player spawns',exact:true});
 const spawnRows=group.locator('.forge-tree-select');
 await spawnRows.nth(2).click();
 await spawnRows.nth(0).click({modifiers:['Shift']});
 await expect(group.getByRole('button',{pressed:true})).toHaveCount(3);
 await spawnRows.nth(1).click({modifiers:['Shift']});
 await expect(group.getByRole('button',{pressed:true})).toHaveCount(2);
 await group.getByLabel('Player spawns folder',{exact:true}).press('Shift+Enter');
 await expect(group.getByRole('button',{pressed:true})).toHaveCount(4);
 await group.getByRole('button',{pressed:true}).first().click();
 await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
 const details=page.getByRole('region',{name:'Inspector panel',exact:true});
 await details.getByRole('button',{name:'Properties',exact:true}).click();
 await expect(details.getByLabel('Selected object name',{exact:true})).toBeVisible();
 for (const layout of ['.forge-inspector-scroll','.forge-inspector fieldset','.forge-field','.forge-vector']) {
  expect(await details.locator(layout).first().evaluate(element=>getComputedStyle(element).gap)).toBe('5px');
 }
});

test('Asset Library default leaves a saved occupied dock available',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('guilty-spark-map-session-v1:a:window:main',JSON.stringify({'layout.level':{version:1,focus:false,panels:{objects:{open:true,dock:'bottom',width:280,height:420,x:60,y:40,pinned:false}}}})));
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await expect(page.getByRole('region',{name:'Objects panel',exact:true})).toBeVisible();
 await expect(page.getByRole('region',{name:'Asset library panel',exact:true})).toBeHidden();
 await expect(page.getByRole('button',{name:'Asset Library',exact:true})).toBeVisible();
});

test('cross-map model placement opens source tags and keeps undo and save in that source map',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');
 const library=page.getByRole('region',{name:'Asset library panel',exact:true});await library.getByLabel('Asset library map',{exact:true}).selectOption('b');
 await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible();
 await revealPagedControl(library.getByRole('button',{name:'Add test at view',exact:true,includeHidden:true}));await library.getByRole('button',{name:'Add test at view',exact:true}).click();await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call: any)=>call.command==='prepare_native_asset_import').length)).toBe(1);
 await page.getByRole('button',{name:'Close Asset library',exact:true}).click();await page.locator('.viewport-object-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const tags=page.getByRole('region',{name:'Object tags panel',exact:true});await expect(tags).toContainText('Synthetic candidate');const value=tags.getByLabel('Velocity',{exact:true});await revealPagedControl(value);await expect(value).toHaveValue('25');await value.fill('39');await value.press('Enter');await value.focus();await page.keyboard.press('Control+z');await expect(value).toHaveValue('25');await value.focus();await page.keyboard.press('Control+y');await expect(value).toHaveValue('39');await value.focus();await expect(value).toBeFocused();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.id)).toBe('b');await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');
});

test('Ctrl+S commits a focused donor-tag draft into its own project without changing the active map',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');
 const library=page.getByRole('region',{name:'Asset library panel',exact:true});await library.getByLabel('Asset library map',{exact:true}).selectOption('b');
 await revealPagedControl(library.getByRole('button',{name:'Add test at view',exact:true,includeHidden:true}));await library.getByRole('button',{name:'Add test at view',exact:true}).click();
 await page.getByRole('button',{name:'Close Asset library',exact:true}).click();await page.locator('.viewport-object-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const tags=page.getByRole('region',{name:'Object tags panel',exact:true});await expect(tags).toContainText('Synthetic candidate');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene.length)).toBe(1);
 const activeBefore=await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a.project));
 const value=tags.getByRole('spinbutton',{name:'Velocity',exact:true,includeHidden:true});await revealPagedControl(value);await value.fill('43');await value.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.b.project.tagEdits[0]?.value)).toBe(43);
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');
 expect(await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a.project))).toBe(activeBefore);
 await expect(value).toBeFocused();
});

test('Halo launcher exposes downloads and explicit registered app launch while preserving the edited map',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const value=page.getByRole('spinbutton',{name:'Velocity',exact:true});await value.fill('37');await value.press('Tab');
 await page.evaluate(()=>{
   const w=window as any,original=w.__TAURI_INTERNALS__.invoke;let selected=false;
   w.__sparkToolLaunches=[];
   w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
     if(command==='tool_ecosystem_report')return {projectId:args.projectId,context:{runtimeId:args.runtimeId,sourceKind:'classicCache',ownedNativeTags:false,host:'windows'},sourceIssue:null,tools:[
       {definition:{id:'guerilla',label:'Guerilla',mode:'externalGui',integration:'sourceHandoff',purpose:'Native tag editor',caveat:'Managed map source is separate',maintainer:'Official',sourceUrl:'https://learn.microsoft.com/en-us/halo-master-chief-collection/',license:'Separate install',inputs:['nativeH1'],platforms:['windows'],runtimes:['mccSteam'],handler:'editTags'},assessment:{state:'sourceUnsupported',executableFound:true,canUseWorkflow:false,detail:'Launch app or build source'},executable:'C:/synthetic/guerilla.exe'},
       {definition:{id:'reclaimer',label:'Reclaimer',mode:'sourceHandoff',integration:'upstreamOnly',purpose:'Inspect assets',caveat:'No managed handoff',maintainer:'Community',sourceUrl:'https://github.com/Gravemind2401/Reclaimer',releaseUrl:'https://github.com/Gravemind2401/Reclaimer/releases',license:'Separate install',inputs:['cache'],platforms:['windows'],runtimes:[],handler:'research'},assessment:{state:'researchOnly',executableFound:false,canUseWorkflow:false,detail:'Launch support is separate from map handoff'},executable:null,userLauncher:selected?{path:'C:/synthetic/Reclaimer.exe',sha256:'a'.repeat(64),architecture:'x86_64',available:true}:null}
     ]};
     if(command==='choose_tool_launcher'){selected=true;return {available:true};}
     if(command==='launch_discovered_tool'){w.__sparkToolLaunches.push(args);return 'Opened selected application';}
     if(command==='open_external_url')return null;
     return original(command,args);
   };
 });
 const tools=page.locator('.gs-tools-menu');await tools.locator('summary').click();
 await tools.getByRole('menuitem',{name:'Launch Halo tools…',exact:true}).click();
 const finder=page.getByRole('dialog',{name:'Launch Halo tools',exact:true});await expect(finder.getByRole('button',{name:'Launch Guerilla',exact:true})).toBeEnabled();
 await expect(finder.getByRole('link',{name:'Get Guerilla',exact:true})).toHaveAttribute('href','https://learn.microsoft.com/en-us/halo-master-chief-collection/');
 await finder.getByRole('textbox',{name:'Search Halo tools'}).fill('Reclaimer');
 await expect(finder.getByRole('link',{name:'Get Reclaimer',exact:true})).toHaveAttribute('href','https://github.com/Gravemind2401/Reclaimer/releases');
 await finder.getByRole('button',{name:'Locate Reclaimer',exact:true}).click();
 await expect(finder.getByRole('button',{name:'Launch Reclaimer',exact:true})).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).__sparkToolLaunches)).toEqual([]);
 await finder.getByRole('button',{name:'Launch Reclaimer',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkToolLaunches)).toEqual([{runtimeId:'mccSteam',projectId:'a',toolId:'reclaimer'}]);
 await page.keyboard.press('Escape');await expect(value).toHaveValue('37');
});

test('C35 empty Level editor asks for an editing context without assuming an installed MCC map',async({page})=>{
 await mockDesktop(page);await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await chooseTool(page,"Level editor");
 await expect(page.getByRole('heading',{name:'What would you like to work on?',exact:true})).toBeVisible();
 for(const label of['Open a Halo map','Create a new Halo level','Connect to a running Halo game'])await expect(page.getByRole('button',{name:label,exact:true})).toBeVisible();
});

test('one compact header contains map tabs and lowered reachable window actions',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const header=page.locator('#gs-window-header');await expect(header).toBeVisible();expect((await header.boundingBox())!.height).toBeLessThanOrEqual(32);
 await expect(header.getByRole('tablist',{name:'Open maps',exact:true})).toBeVisible();await expect(page.locator('.main-content > .map-tab-bar')).toHaveCount(0);
 for(const label of ['Window','Focus mode','Collapse top bar','Show top bar'])await expect(page.getByRole('button',{name:label,exact:true})).toHaveCount(0);
 const controls=await page.getByRole('group',{name:'Window controls',exact:true}).boundingBox();const headerBox=await header.boundingBox();expect(Math.abs((controls!.y+controls!.height/2)-(headerBox!.y+headerBox!.height/2))).toBeLessThanOrEqual(1);expect(controls!.height).toBeLessThanOrEqual(28);await page.getByRole('button',{name:'Close window',exact:true}).click({trial:true});
 await expect(header.getByRole('button',{name:/Find tools/})).toBeHidden();await openStudioMenu(page);await expect(header.getByRole('button',{name:/Find tools/})).toBeVisible();await page.keyboard.press('Escape');await expect(header.getByLabel('Studio options',{exact:true})).toBeFocused();
 const view=header.getByLabel('View and window options',{exact:true});await expect(view).toBeVisible();
 await expect(header.getByRole('button',{name:'Fullscreen editing',exact:true})).toBeHidden();await view.focus();await view.press('ArrowDown');
 await expect(header.getByRole('button',{name:'Fullscreen editing',exact:true})).toBeFocused();await view.press('End');try{await expect(page.getByRole('button',{name:'Reset layout',exact:true})).toBeFocused();}catch(problem){console.log('VIEW_MENU_FOCUS_FAILURE',JSON.stringify(await header.evaluate(header=>({active:document.activeElement?.outerHTML,menus:[...header.querySelectorAll('details')].map(menu=>({class:menu.className,open:menu.open})),view:[...header.querySelectorAll('.gs-view-menu button')].map(node=>({text:node.textContent,inert:(node as HTMLElement).inert,hidden:node.getAttribute('aria-hidden'),offpage:node.hasAttribute('data-gs-offpage')})),pager:header.querySelector('[data-surface="view-menu"]')?.outerHTML}))));throw problem;}
 await page.keyboard.press('Escape');await expect(view).toBeFocused();await expect(header.getByRole('button',{name:'Fullscreen editing',exact:true})).toBeHidden();
});

test('About shows Community Contributors and licenses', async ({page}) => {
  await mockDesktop(page);
  await openStudioMenu(page);
  const about = page.getByRole('button', {name: 'About Project Guilty Spark', exact: true});
  await revealPagedControl(about);
  await about.click();
  await expect(page.getByRole('heading', {name: 'Community Contributors', exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Guilty Spark on GitHub'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Forerunner on GitHub'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Third-party licenses and notices'})).toBeVisible();
  const search = page.getByRole('textbox', {name: 'Search community credits'});
  await search.fill('MMAMONSTERRR-D92209');
  const result = page.locator('.gs-credit');
  await expect(result).toHaveCount(1);
  await expect(result).toContainText('Teh lag');
  await expect(result).toContainText('redistribution permission is unconfirmed');
  await expect(result.getByRole('link', {name: 'Reference'})).toHaveAttribute('href', /fid=5764$/);
});

test('Studio runtime options follow every saved theme with opaque native popup colors',async({page})=>{
 await mockDesktop(page);await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 for(const theme of ['halo-ce','unsc','covenant','forerunner','dark-glow']){
  const button=page.locator('.interface-theme-'+theme);await revealPagedControl(button);await button.click();await expect(page.locator('html')).toHaveAttribute('data-gs-theme',theme);
  await openStudioMenu(page);const select=page.getByRole('combobox',{name:'Active Halo runtime',exact:true});await expect(select).toHaveCSS('color-scheme','dark');
  const colors=await select.evaluate(select=>{const style=getComputedStyle(select);return {background:style.backgroundColor,color:style.color,options:[...select.querySelectorAll('option:not(:checked):not(:disabled),optgroup')].map(option=>({background:getComputedStyle(option).backgroundColor,color:getComputedStyle(option).color}))};});
  expect(colors.background).toMatch(/^rgb\(/);expect(colors.options.length).toBeGreaterThan(4);for(const option of colors.options){expect(option.background).toBe(colors.background);expect(option.color).toBe(colors.color);}
  await page.keyboard.press('Escape');
 }
});

test('View End navigation survives opening before its first measured page',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const view=page.getByLabel('View and window options',{exact:true});await expect(view).toBeVisible();
 // Exercise fast keyboard input in the opening frame, before ResizeObserver
 // has replaced the hidden menu's initial page measurement.
 await view.evaluate(summary=>{(summary as HTMLElement).focus();for(const key of ['ArrowDown','End'])summary.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));});
 await expect(page.getByRole('button',{name:'Reset layout',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(view).toBeFocused();
});

test('narrow workspaces expose every drawer and Escape closes its options before the drawer',async({page})=>{
 await page.setViewportSize({width:880,height:720});await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const viewport=page.getByTestId('viewport'),before=await viewport.boundingBox();
 await page.getByLabel('More workspace drawers',{exact:true}).click();
 await revealPagedControl(page.getByRole('menuitemcheckbox',{name:'Object tags',exact:true,includeHidden:true}));await page.getByRole('menuitemcheckbox',{name:'Object tags',exact:true}).click();
 const drawer=page.getByRole('region',{name:'Object tags panel',exact:true});await expect(drawer).toBeVisible();expect((await viewport.boundingBox())!.width).toBeLessThan(before!.width);
 await page.getByLabel('Object tags drawer options',{exact:true}).click();await expect(page.getByLabel('Object tags position',{exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.getByLabel('Object tags position',{exact:true})).toBeHidden();await expect(drawer).toBeVisible();
 await page.keyboard.press('Escape');await expect(drawer).toBeHidden();await expect.poll(()=>viewport.boundingBox()).toEqual(before);
});

test('the single header reserves map-tab space and keeps overflow drawers reachable after portal mounting',async({page},testInfo)=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Level editor');
 await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 for(const width of [1920,1440,1280,960,880,800]){
  await page.setViewportSize({width,height:800});
  const header=page.locator('#gs-window-header');
  await expect.poll(()=>header.evaluate(element=>{
   const rect=element.getBoundingClientRect(),children=[...element.children].map(child=>child.getBoundingClientRect()).filter(child=>child.width>0&&child.height>0);
   return children.every((child,index)=>child.left>=rect.left-1&&child.right<=rect.right+1&&child.top>=rect.top-1&&child.bottom<=rect.bottom+1&&(!index||children[index-1].right<=child.left+1));
  })).toBe(true);
  const tabs=page.getByRole('tablist',{name:'Open maps',exact:true}),active=page.getByRole('tab',{name:'Synthetic candidate',exact:true});
  const bar=await page.locator('.map-tab-bar').boundingBox();expect(bar!.width).toBeGreaterThanOrEqual(144);
  const drag=page.locator('.gs-titlebar-drag-space');expect((await drag.boundingBox())!.width).toBeGreaterThanOrEqual(48);await expect(drag).toHaveAttribute('data-tauri-drag-region','deep');
  await expect.poll(async()=>{const list=await tabs.boundingBox(),button=await active.locator('..').boundingBox();return button!.x>=list!.x-1&&button!.x+button!.width<=list!.x+list!.width+1;}).toBe(true);
  if(width===1920){
   // Tabs keep a readable cap; the explicit drag region owns spare space.
   expect((await active.locator('..').boundingBox())!.width).toBeLessThanOrEqual(180);
   await expect.poll(()=>tabs.evaluate(list=>{const items=[...list.querySelectorAll('.map-tab')],a=items[0].getBoundingClientRect(),b=items.at(-1)!.getBoundingClientRect();return Math.abs(list.getBoundingClientRect().width-(b.right-a.left));})).toBeLessThanOrEqual(6);
   expect(await tabs.evaluate(list=>list.scrollWidth-list.clientWidth)).toBeLessThanOrEqual(1);
   const tools=page.locator('#gs-header-workspace-tools'),lastTool=tools.locator('.gs-layout-menu > summary');
   const toolsBox=await tools.boundingBox(),lastToolBox=await lastTool.boundingBox();expect(toolsBox!.x+toolsBox!.width-lastToolBox!.x-lastToolBox!.width).toBeLessThanOrEqual(6);
  }
  if(width===800){await expect(page.locator('.map-tab-bar')).toHaveAttribute('data-overflow','dropdown');await expect(tabs.getByRole('tab')).toHaveCount(1);await page.getByLabel('Choose open map',{exact:true}).click();await expect(page.getByRole('menu',{name:'Open map switcher'}).getByRole('menuitemradio')).toHaveCount(2);await page.keyboard.press('Escape');}
  const more=page.getByLabel('More workspace drawers',{exact:true});await expect(more).toBeVisible();await more.click();
  const menu=page.getByRole('menu',{name:'Workspace drawers',exact:true});await expect(menu).toBeInViewport();
  await revealPagedControl(menu.getByRole('menuitemcheckbox',{name:'Object tags',exact:true,includeHidden:true}));await menu.getByRole('menuitemcheckbox',{name:'Object tags',exact:true}).click();await expect(page.getByRole('region',{name:'Object tags panel',exact:true})).toBeVisible();
  await expect(active).toHaveAttribute('aria-selected','true');await page.keyboard.press('Escape');
  if(width===1920||width===880)await page.screenshot({path:testInfo.outputPath(`header-space-${width}.png`)});
 }
});

test('Maps and Tools menus keep full names, exclusive popups and each map edit',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const value=page.getByRole('spinbutton',{name:'Velocity',exact:true});await value.fill('41');await value.press('Tab');
 await chooseTool(page,'Level editor');await chooseTool(page,'Map library');
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Level editor');
 const maps=page.getByLabel('Choose open map',{exact:true}),tools=page.getByLabel('More workspace drawers',{exact:true});
 await tools.click();await expect(page.getByRole('menu',{name:'Workspace drawers'}).getByRole('group',{name:'Edit & inspect'})).toBeVisible();
 await maps.click();await expect(page.getByRole('menu',{name:'Workspace drawers'})).toBeHidden();
 const menu=page.getByRole('menu',{name:'Open map switcher'});await expect(menu.getByRole('menuitemradio')).toHaveCount(2);
 await menu.getByRole('searchbox',{name:'Search open maps'}).fill('baseline');await expect(menu.getByRole('menuitemradio')).toHaveCount(1);
 await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(maps).toBeFocused();
 await maps.click();await menu.getByRole('searchbox',{name:'Search open maps'}).fill('baseline');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 await expect(page.getByRole('tab',{name:/Synthetic baseline/})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('tab',{name:/Synthetic baseline/})).toBeFocused();
 await chooseTool(page,'Tag editor');await expect(value).toHaveValue('41');
 await tools.click();await expect(menu).toBeHidden();await page.keyboard.press('Escape');await expect(tools).toBeFocused();
});

test('the Spark corner visual clears the curved frame and stays above window glass without blocking input',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{document.documentElement.style.setProperty('--gs-window-opacity','.35');document.documentElement.style.setProperty('--gs-window-tint-strength','.5');});
 const emblem=page.locator('.gs-spark-emblem'),button=page.getByRole('button',{name:'Toggle workspace navigation',exact:true});
 await expect(emblem).toHaveCSS('opacity','1');await expect(page.locator('.gs-window-content')).toHaveCSS('opacity','0.35');
 expect(await emblem.evaluate(element=>element.parentElement===document.body)).toBe(true);
 await expect(emblem).toHaveCSS('pointer-events','none');
 await expect(button).toHaveCSS('margin-left','0px');
 const frame=page.locator('.application'), glass=page.locator('.gs-window-tint');
 for(const layer of [frame,glass]){
  await expect(layer).toHaveCSS('border-top-right-radius','16px');
  await expect(layer).toHaveCSS('border-bottom-left-radius','16px');
  await expect(layer).toHaveCSS('border-bottom-right-radius','16px');
 }
 for(const [width,height] of [[1440,800],[959,733]]){
  await page.setViewportSize({width,height});
  expect(await frame.boundingBox()).toEqual(await glass.boundingBox());
  expect(await frame.evaluate(shell=>{
   const {left,top,right,bottom}=shell.getBoundingClientRect();
   return {
    trailingGutters: [innerWidth-right,innerHeight-bottom],
    cornerHits: [[right,top,-1,1],[right,bottom,-1,-1],[left,bottom,1,-1]].map(([x,y,dx,dy])=>
      [2,8].map(inset=>document.elementsFromPoint(x+dx*inset,y+dy*inset).includes(shell))),
   };
  })).toEqual({trailingGutters:[2,2],cornerHits:[[false,true],[false,true],[false,true]]});
  await expect.poll(async()=>{const mark=await emblem.boundingBox(),hit=await button.boundingBox();return !!mark&&!!hit&&Math.abs(mark.x-Math.max(0,hit.x-24))<1&&Math.abs(mark.y-Math.max(0,hit.y-24))<1&&mark.x>=0&&mark.y>=0&&mark.x+mark.width<=width;}).toBe(true);
  if(await button.getAttribute('aria-expanded')!=='true')await button.click();
  await expect(page.locator('.gs-navigation-drawer')).toBeVisible();
  await button.click();await expect(page.locator('.gs-navigation-drawer')).toBeHidden();
  await chooseTool(page,'Map library');await expect(page.locator('.library-page')).toBeVisible();
 }
 for(const theme of ['halo-ce','unsc','covenant','forerunner','dark-glow']){
  await page.evaluate(theme=>document.documentElement.dataset.gsTheme=theme,theme);await button.hover();
  await expect(button).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(button).toHaveCSS('background-image','none');await expect(button).toHaveCSS('box-shadow','none');
  await button.click();await expect(button).toHaveCSS('background-color','rgba(0, 0, 0, 0)');await expect(button).toHaveCSS('box-shadow','none');await button.click();
 }
 await expect(button).not.toHaveAttribute('title');
});

test('tag classes expand their matching tags and keep the selected editor when folded',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const group=page.getByRole('button',{name:/class \(weap\)/});await expect(group).toHaveAttribute('aria-expanded','true');
 await expect(page.getByLabel('Velocity',{exact:true})).toBeVisible();
 await group.click();await expect(group).toHaveAttribute('aria-expanded','false');await expect(page.getByLabel('Velocity',{exact:true})).toBeVisible();
 await group.click();await expect(page.getByRole('group',{name:'Weapon tags',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Collapse all classes',exact:true}).click();await expect(page.locator('.tag-row')).toHaveCount(0);
 await page.getByLabel('Search tags',{exact:true}).fill('test');await expect(group).toHaveAttribute('aria-expanded','true');await expect(page.locator('.tag-row')).toHaveCount(1);
 await page.locator('.tag-row').click();await expect(page.getByLabel('Velocity',{exact:true})).toHaveValue('10');
 await page.getByRole('tab',{name:'Native Output',exact:true}).click();await page.getByText('Complete native tag editing',{exact:true}).click();await expect(page.getByRole('button',{name:'Open native tag editor',exact:true})).toBeVisible();
});

test('custom tag names stay map-owned, saved and undoable without changing source IDs',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const rename=page.locator('.tag-detail .tag-rename-panel');await rename.locator('summary').click();
  await rename.getByRole('textbox',{name:'Custom tag name',exact:true}).fill('My custom pistol');
  await rename.getByRole('button',{name:'Rename tag',exact:true}).click();
  await expect(page.locator('.tag-detail-heading h2')).toHaveText('My custom pistol');
  await expect(page.locator('.tag-row[aria-pressed=true]')).toContainText('My custom pistol');
  await page.keyboard.press('Control+z');await expect(page.locator('.tag-detail-heading h2')).toHaveText('test');
  await page.keyboard.press('Control+y');await expect(page.locator('.tag-detail-heading h2')).toHaveText('My custom pistol');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagRenames)).toEqual([{sourceTagId:1,path:'weapons/My custom pistol'}]);
  expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.inspection.tags[0].path)).toBe('weapons/test');
  await chooseTool(page,'Compare variants');await chooseTool(page,'Tag editor');
  await expect(page.locator('.tag-detail-heading h2')).toHaveText('My custom pistol');
  // The retained tag workspace keeps its expanded rename editor on return.
  await expect(rename).toHaveAttribute('open','');
  await rename.getByRole('textbox',{name:'Custom tag name',exact:true}).fill('../escape');
  await rename.getByRole('button',{name:'Rename tag',exact:true}).click();
  await expect(rename.getByRole('alert')).toContainText('relative tag path');
});

test('ordinary save consumes its project receipt without bootstrapping unrelated state',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const value=page.getByLabel('Velocity',{exact:true});
  await value.fill('31');
  const before=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='bootstrap').length);
  await value.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(31);
  await expect(page.getByRole('button',{name:'Saved',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='bootstrap').length)).toBe(before);
  await chooseTool(page,'Map library');
  await expect(page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})})).toContainText('Synthetic baseline');
  await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
  await chooseTool(page,'Tag editor');await expect(value).toHaveValue('31');
  await page.keyboard.press('Control+z');await expect(value).toHaveValue('10');
});

test('a delayed own Save notification cannot replace the next edit with the saved snapshot',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const value=page.getByLabel('Velocity',{exact:true});await value.fill('31');await value.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(31);
  await page.evaluate(async()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    const saved=await invoke('read_workspace_history',{projectId:'a'});
    w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='read_workspace_history'&&args.projectId==='a'?Promise.resolve(structuredClone(saved)):invoke(command,args);
  });
  await value.fill('32');await value.press('Tab');await expect(value).toHaveValue('32');
  await page.evaluate(()=>(window as any).__sparkMock.emit('spark:window-history',{projectId:'a',owner:'main'}));
  await value.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(32);
  await expect(value).toHaveValue('32');
  await page.keyboard.press('Control+z');await expect(value).toHaveValue('31');
});

test('switching tags never leaves a duplicate panel from the previous tag',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const tags=(window as any).__sparkMock.projects.a.inspection.tags,tag=structuredClone(tags[0]);tag.id=501;tag.index=501;tag.path='weapons/alternate';tags.push(tag);});await openFixture(page);
 await expect(page.locator('.tag-duplicate-panel')).toHaveCount(1);
 await page.locator('.tag-row').filter({has:page.getByText('alternate',{exact:true})}).click();
 await expect(page.locator('.tag-duplicate-panel')).toHaveCount(1);await expect(page.getByLabel('Duplicate tag path',{exact:true})).toHaveValue('weapons/alternate_copy');
 await page.locator('.tag-row').filter({has:page.getByText('test',{exact:true})}).click();
 await expect(page.locator('.tag-duplicate-panel')).toHaveCount(1);await expect(page.getByLabel('Duplicate tag path',{exact:true})).not.toHaveValue('weapons/alternate_copy');
});

test('C35 F11 uses native fullscreen and Escape closes navigation before restoring editing',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const viewport=page.getByTestId('viewport');await expect(viewport).toBeVisible();const original=await viewport.boundingBox(),normalStrip=await page.getByRole('navigation',{name:'Workspace panels',exact:true}).boundingBox();
 await page.keyboard.press('F11');await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 const full=await viewport.boundingBox();expect(full!.width).toBeGreaterThan(1240);expect(full!.height).toBeGreaterThan(original!.height);const fullStrip=await page.getByRole('navigation',{name:'Workspace panels',exact:true}).boundingBox();expect(normalStrip!.height).toBe(28);expect(fullStrip!.height).toBe(normalStrip!.height);await expect(page.getByRole('button',{name:'Close window',exact:true})).toBeInViewport();await expect(page.getByRole('button',{name:'Exit fullscreen',exact:true})).toBeInViewport();await expect(page.getByRole('tablist',{name:'Open maps'})).toBeVisible();await expect(page.locator('.viewport-toolbar')).toBeVisible();await expect(page.locator('.runtime-dock')).toBeVisible();
 await page.mouse.move(100,2);await openDrawer(page,'Inspector');await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');await page.keyboard.press('Escape');await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeHidden();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 await page.keyboard.press('Control+Backslash');await expect(page.locator('.gs-navigation-drawer')).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.locator('.gs-navigation-drawer')).toBeHidden();await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 await page.keyboard.press('Escape');await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','false');
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toBeVisible();
 const calls=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>['plugin:window|set_fullscreen','plugin:window|set_fullscreen_on_monitor'].includes(c.command)).map((c:any)=>[c.command,c.args.value]));expect(calls).toEqual([['plugin:window|set_fullscreen_on_monitor',{type:'Physical',x:0,y:0}],['plugin:window|set_fullscreen',false]]);
});

test('drawers keep the existing themes and leave the map interactive without a screen cover',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 for(const theme of ['dark-glow','covenant']){
  await page.evaluate(theme=>document.documentElement.dataset.gsTheme=theme,theme);
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  const drawer=page.locator('#gs-workspace-navigation');await expect(drawer).toBeVisible();
  await expect(page.locator('.gs-navigation-backdrop,.gs-header-backdrop')).toHaveCount(0);
  const viewport=page.getByTestId('viewport'),before=await viewport.boundingBox();
  const target={x:before!.x+before!.width*.75,y:before!.y+before!.height*.6};
  expect(await page.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.closest('[data-testid="viewport"]'),target)).toBe(true);
  if(theme==='covenant')expect(await drawer.evaluate(e=>getComputedStyle(e).backgroundImage)).toContain('linear-gradient');
  await page.mouse.click(target.x,target.y);await expect(drawer).toBeHidden();await expect(viewport).toBeVisible();
  const after=await viewport.boundingBox();expect(after!.width).toBeGreaterThan(before!.width);expect(after!.x).toBeLessThan(before!.x);
 }
 await expect(page.getByRole('button',{name:'Close window',exact:true})).toHaveCount(1);
});

test('fullscreen from maximized restores the original mode and keeps mouse window actions reachable',async({page})=>{
 await mockDesktop(page);await page.getByRole('button',{name:'Maximize window',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.maximized)).toBe(true);
 await openViewMenu(page);await page.getByRole('button',{name:'Fullscreen editing',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','true');
 expect(await page.evaluate(()=>(window as any).__sparkMock.maximized)).toBe(false);
 await expect(page.getByRole('button',{name:'Close window',exact:true})).toBeInViewport();
 await expect(page.locator('#gs-window-header')).toBeVisible();
 await expect(page.locator('#gs-window-header')).toBeVisible();
 await expect(page.getByRole('button',{name:'Close window',exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Exit fullscreen',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-gs-fullscreen','false');
 expect(await page.evaluate(()=>(window as any).__sparkMock.maximized)).toBe(true);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>['plugin:window|unmaximize','plugin:window|set_fullscreen','plugin:window|set_fullscreen_on_monitor','plugin:window|maximize'].includes(c.command)).map((c:any)=>[c.command,c.args.value??null]))).toEqual([['plugin:window|unmaximize',null],['plugin:window|set_fullscreen_on_monitor',{type:'Physical',x:0,y:0}],['plugin:window|set_fullscreen',false],['plugin:window|maximize',null]]);
});

async function includeCommunityRuntime(page:Page){
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    const result=await original(command,args);
    return command==='runtime_report'?[...result,{...result[0],id:'openCe',name:'Synthetic OpenCE'}]:result;
  };});
}

async function mockBitmapRepair(page:Page){
 await page.addInitScript(()=>localStorage.setItem('spark-test-settings',JSON.stringify({hekFlavor:'h1aEk',hekDirectory:'kit',hekTagsDirectory:'sdk',invaderDirectory:'invader'})));
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke,p=w.__sparkMock.projects.a.project;p.source.cacheVersion=609;w.__sparkMock.projects.a.inspection.header.version=609;
 const missing=['scenery/dust.bitmap','powerups/camo.bitmap','powerups/shield.bitmap'];
 const receipt={schemaVersion:1,status:'ready-source-tagset',sourceSha256:p.source.sha256,originalSdk:'sdk',tagsDirectory:'prepared-tags',sdkFiles:100,files:missing.map(path=>({path,source:'classic/'+path,bytes:180,sha256:'c'.repeat(64)})),sourcePreserved:true,playableOutput:false};
 w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='compatibility'){const stored=w.__sparkMock.projects[args.id].project;const ready=stored.buildTargets?.find((t:any)=>t.id===stored.activeBuildTarget)?.tagsDirectory==='prepared-tags'&&stored.conversionProfile==='mcc-multiplayer-ui';return{target:'MCC',pipeline:'Synthetic contract',ready,blockers:ready?[]:['Missing classic bitmap sources'],warnings:[],bitmapDependencies:args.id==='a'?{required:430,available:ready?430:427,missing:ready?[]:missing.map(path=>({path,reason:'Synthetic missing bitmap'})),invalid:[],listTruncated:false}:null};}
  if(command==='prepare_bitmap_tagset_repair'){w.__sparkMock.repairSource=args.sourceTags;const result={planId:'review',projectId:args.projectId,expiresAtUnix:Date.now()/1000+180,sourceSha256:p.source.sha256,sdkTags:'sdk',sourceTags:args.sourceTags,files:receipt.files};if(w.__sparkMock.deferBitmapReview)return new Promise(resolve=>{w.__sparkMock.finishBitmapReview=()=>resolve(result);});return result;}
  if(command==='create_bitmap_tagset_repair'){w.__sparkMock.repairCreated=args.confirmed;return{jobId:'repair-job',projectId:'a',status:'copying',message:'Creating separate source',receipt:null};}
  if(command==='bitmap_tagset_repair_status')return{jobId:'repair-job',projectId:'a',status:'ready',message:'Ready source, not a map',receipt};
  return original(command,args);
 };
 });
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Build & playtest');
}
test('bitmap repair reviews exact sources, selects a separate target and refreshes saved checks',async({page})=>{
 await mockBitmapRepair(page);const repair=page.getByRole('region',{name:'Classic bitmap dependency repair',exact:true});await expect(repair).toContainText('427 of 430');await expect(page.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeDisabled();
 const uiDependencies=page.getByRole('checkbox',{name:'Use MCC multiplayer UI dependencies',exact:true,includeHidden:true});
 await page.getByText('Build inputs & conversion',{exact:false}).first().click();
 await revealPagedControl(uiDependencies);await uiDependencies.check();await revealPagedControl(repair.getByRole('textbox',{name:'Matching classic tags folder',exact:true,includeHidden:true}));await repair.getByRole('textbox',{name:'Matching classic tags folder',exact:true}).fill('C:/classic/tags');await repair.getByRole('button',{name:'Save & review matching bitmap tags',exact:true}).click();await expect(repair.getByRole('heading',{name:'Review 3 matching source files',exact:true})).toBeVisible();await revealPagedControl(repair.getByRole('button',{name:'Cancel review',exact:true,includeHidden:true}));await repair.getByRole('button',{name:'Cancel review',exact:true}).click();expect(await page.evaluate(()=>(window as any).__sparkMock.repairCreated)).toBeUndefined();
 await repair.getByRole('button',{name:'Save & review matching bitmap tags',exact:true}).click();await revealPagedControl(repair.getByRole('button',{name:'Create separate repaired tagset',exact:true,includeHidden:true}));await repair.getByRole('button',{name:'Create separate repaired tagset',exact:true}).click();await revealPagedControl(repair.getByRole('button',{name:'Use repaired tagset for this map',exact:true,includeHidden:true}));await repair.getByRole('button',{name:'Use repaired tagset for this map',exact:true}).click();await revealPagedControl(page.getByRole('button',{name:'Save & refresh checks',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Save & refresh checks',exact:true}).click();await expect(page.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeEnabled();
 const saved=await page.evaluate(()=>(window as any).__sparkMock.saved);expect(saved.activeBuildTarget).toBeTruthy();expect(saved.buildTargets[0].tagsDirectory).toBe('prepared-tags');expect(saved.conversionProfile).toBe('mcc-multiplayer-ui');expect(saved.source.sha256).toBe('a'.repeat(64));expect(saved.scene).toEqual([]);
});
test('a delayed bitmap-source review cannot replace another map workflow',async({page})=>{
 await mockBitmapRepair(page);await page.evaluate(()=>{(window as any).__sparkMock.deferBitmapReview=true;});const repair=page.getByRole('region',{name:'Classic bitmap dependency repair',exact:true});await revealPagedControl(repair.getByRole('textbox',{name:'Matching classic tags folder',exact:true,includeHidden:true}));await repair.getByRole('textbox',{name:'Matching classic tags folder',exact:true}).fill('C:/classic/tags');await repair.getByRole('button',{name:'Save & review matching bitmap tags',exact:true}).click();await expect.poll(()=>page.evaluate(()=>typeof(window as any).__sparkMock.finishBitmapReview)).toBe('function');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Build & playtest');await page.evaluate(()=>(window as any).__sparkMock.finishBitmapReview());await expect(page.getByRole('heading',{name:'Review 3 matching source files',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__sparkMock.repairCreated)).toBeUndefined();
});

test('saved native tool tags have a stable-save review and separate build workflow',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.tagPhase='unchanged';w.__sparkMock.tagWatch=null;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='runtime_workbench_report'){const report=await original(command,args);report.sourceIssue=null;report.toolsIssue=null;report.workingSource=args.projectId?{buildId:'owned-build',tagsDirectory:'owned/tags'}:null;return report;}
  if(command==='working_tag_watch_start'){w.__sparkMock.tagWatch=args.projectId;return {watchId:'watch',projectId:args.projectId,buildId:'owned-build',tagsDirectory:'owned/tags',status:'unchanged',basis:'compiledBuild',revision:0,totalFiles:2240,changedFiles:0,changes:[],listTruncated:false,hashesReadLastScan:2240};}
  if(command==='working_tag_watch_poll'){const phase=w.__sparkMock.tagPhase;return {watchId:'watch',projectId:w.__sparkMock.tagWatch,buildId:'owned-build',tagsDirectory:'owned/tags',status:phase,basis:'compiledBuild',revision:1,totalFiles:2240,changedFiles:phase==='changed'?1:0,changes:phase==='changed'?[{kind:'modified',path:'levels/test/test.scenario'}]:[],listTruncated:false,hashesReadLastScan:phase==='changed'?1:0,...(w.__sparkMock.invalidSave?{integrity:{checkedFiles:0,invalidFiles:1,pendingFiles:0,unverifiedFiles:0,findings:[{path:'levels/test/test.scenario',state:'invalid',detail:'Native payload CRC differs from its header'}],listTruncated:false},writerContext:'Writer unknown; last launched tool context does not prove who wrote this file.'}:{})};}
  if(command==='working_tag_watch_stop')return null;
  if(command==='build_working_tags'){w.__sparkMock.toolBuildProject=args.projectId;return 'synthetic-job';}
  return original(command,args);
 };});
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
 const tags=page.getByRole('region',{name:'Saved tool tag changes',exact:true});await expect(tags).toContainText('Watching 2,240 tag files');
 await page.evaluate(()=>{(window as any).__sparkMock.tagPhase='saving';});await tags.getByRole('button',{name:'Scan tool tags now',exact:true}).click();await expect(tags).toContainText('Waiting for a stable save');await expect(page.getByRole('button',{name:'Build working tag edits',exact:true})).toBeDisabled();
 await page.evaluate(()=>{(window as any).__sparkMock.tagPhase='changed';});await tags.getByRole('button',{name:'Scan tool tags now',exact:true}).click();await expect(tags).toContainText('1 changed tag file');await tags.locator('summary').click();await expect(tags).toContainText('levels/test/test.scenario');await expect(page.getByRole('button',{name:'1 saved tool edit',exact:true})).toBeVisible();
 await page.evaluate(()=>{(window as any).__sparkMock.invalidSave=true;});await tags.getByRole('button',{name:'Scan tool tags now',exact:true}).click();await expect(tags).toContainText('Native save failed integrity checks');await expect(tags).toContainText('Writer unknown');await expect(page.getByRole('button',{name:'Build working tag edits',exact:true})).toBeDisabled();await expect(page.getByText('Native save integrity warning · 1 files',{exact:true})).toBeVisible();
 await page.evaluate(()=>{(window as any).__sparkMock.invalidSave=false;});await tags.getByRole('button',{name:'Scan tool tags now',exact:true}).click();await expect(tags.getByText('Native save failed integrity checks',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Build working tag edits',exact:true}).click();expect(await page.evaluate(()=>(window as any).__sparkMock.toolBuildProject)).toBe('a');await expect(page.getByRole('dialog')).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__sparkMock.saved)).toBeNull();
});

async function mockBspAudio(page:Page){
  await mockDesktop(page);await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    const state=w.__bspAudio={build:'owned-build',fail:false,calls:[] as any[]};
    const dependency={path:'sound/forest.sound_looping',sha256:'c'.repeat(64)},environment={path:'sound/stone.sound_environment',sha256:'d'.repeat(64)};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='runtime_workbench_report'){const report=await original(command,args);report.sourceIssue=null;report.toolsIssue=null;report.workingSource={buildId:state.build,tagsDirectory:'owned/tags'};return report;}
      if(command==='inspect_bsp_audio_workspace')return {parentBuildId:state.build,inspection:{sourceSha256:'a'.repeat(64),bsps:[{index:0,tagPath:'levels/test/bsp',portalCount:1,backgroundPalette:[],environmentPalette:[],clusters:[{index:0,background:null,environment:null,bounds:[[0,0,0],[1,1,1]]},{index:1,background:null,environment:null,bounds:null}]}]},bspTagHashes:{'levels/test/bsp.scenario_structure_bsp':'b'.repeat(64)},backgrounds:[dependency],environments:[environment]};
      if(command==='build_working_tags'){state.calls.push(structuredClone(args));if(state.fail)throw Error('Synthetic working BSP changed after inspection');return 'synthetic-audio-job';}
      return original(command,args);
    };
  });
  await openFixture(page);await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();await page.locator('.bsp-audio-editor>summary').click();await page.getByRole('button',{name:'Inspect BSP audio',exact:true}).click();
}
test('BSP audio bindings use the inspected parent and survive reopening before a separate native build',async({page})=>{
  await mockBspAudio(page);
  await page.getByRole('combobox',{name:'BSP background loop',exact:true}).selectOption('sound/forest.sound_looping');await page.getByRole('combobox',{name:'BSP sound environment',exact:true}).selectOption('sound/stone.sound_environment');await page.getByRole('button',{name:'Stage all 2 clusters',exact:true}).click();
  await expect(page.locator('.bsp-audio-editor')).toContainText('2 staged cluster bindings');
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();await page.locator('.bsp-audio-editor>summary').click();await expect(page.locator('.bsp-audio-editor')).toContainText('2 staged cluster bindings');
  await page.getByRole('button',{name:'Inspect BSP audio',exact:true}).click();
  await page.getByRole('button',{name:'Build BSP audio revision',exact:true}).click();const calls=await page.evaluate(()=>(window as any).__bspAudio.calls);expect(calls).toHaveLength(1);expect(calls[0].projectId).toBe('a');expect(calls[0].bspAudio.parentBuildId).toBe('owned-build');expect(calls[0].bspAudio.changes.map((c:any)=>c.cluster)).toEqual([0,1]);expect(calls[0].bspAudio.changes[0].environment.sha256).toBe('d'.repeat(64));expect(await page.evaluate(()=>(window as any).__sparkMock.saved)).toBeNull();
});
test('a failed BSP audio build retains its draft and a replaced parent requires review',async({page})=>{
  await mockBspAudio(page);await page.getByRole('button',{name:'Stage cluster binding',exact:true}).click();await page.evaluate(()=>{(window as any).__bspAudio.fail=true;});await page.getByRole('button',{name:'Build BSP audio revision',exact:true}).click();await expect(page.getByText('Synthetic working BSP changed after inspection',{exact:false})).toBeVisible();await expect(page.locator('.bsp-audio-editor')).toContainText('1 staged cluster binding');
  await page.evaluate(()=>{(window as any).__bspAudio.build='new-build';});await page.getByRole('button',{name:'Refresh inspection',exact:true}).click();await page.locator('.bsp-audio-editor>summary').click();await page.getByRole('button',{name:'Inspect BSP audio',exact:true}).click();await expect(page.locator('.bsp-audio-editor')).toContainText('older working build');await expect(page.getByRole('button',{name:'Build BSP audio revision',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Clear BSP audio draft',exact:true}).click();await expect(page.getByRole('button',{name:'Stage cluster binding',exact:true})).toBeEnabled();
});

test('C35 viewport navigation uses Q/E and RMB wheel speed without stealing text input',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 const canvas=page.getByTestId('viewport').locator('canvas');await expect.poll(()=>canvas.getAttribute('data-gs-camera')).toBeTruthy();
 const box=await canvas.boundingBox();await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down({button:'right'});
 await expect(canvas).toHaveAttribute('data-gs-fly-active','true');const before=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
 await page.keyboard.down('e');await page.waitForTimeout(250);await page.keyboard.up('e');await page.waitForTimeout(300);const after=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);expect(after.position[2]).toBeGreaterThan(before.position[2]+.5);
 await page.mouse.wheel(0,-120);await expect(canvas.locator('..')).toHaveAttribute('data-nav-speed',/Camera speed/);await page.mouse.up({button:'right'});
 await openDrawer(page,'Camera');const speed=page.getByRole('spinbutton',{name:'Camera movement speed',exact:true});
 expect(Number(await speed.inputValue())).toBeGreaterThan(12);await speed.focus();const resting=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);await page.keyboard.press('e');await page.waitForTimeout(350);const typed=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);expect(typed.position).toEqual(resting.position);expect(typed.quaternion).toEqual(resting.quaternion);
});

test('C35 drawers fit emulated DPI layouts while preserving the map workspace',async({page})=>{
 await mockDesktop(page);await openFixture(page);const session=await page.context().newCDPSession(page);
 for(const scale of[1,1.25,1.5,2]){await session.send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:scale,mobile:false});expect(await page.evaluate(()=>devicePixelRatio)).toBe(scale);const drawer=page.locator('.gs-navigation-drawer');if(!await drawer.isVisible())await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();expect(await drawer.evaluate(e=>e.scrollWidth-e.clientWidth)).toBe(0);await page.keyboard.press('Escape');await expect(page.getByRole('heading',{name:'test',exact:true})).toBeVisible();}
 await session.send('Emulation.clearDeviceMetricsOverride');
});

test('native handoff warnings keep updating with tool controls closed and across workspaces', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  await page.evaluate(() => {
    const w=window as any, prior=w.__TAURI_INTERNALS__.invoke;
    w.__sparkMock.handoffBad=false; w.__sparkMock.handoffPolls=0;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='baboon_report') return {installed:{version:'0.3.2',directory:'C:/fixture',executable:'C:/fixture/Baboon.exe',executableSha256:'a'.repeat(64)},sourceReady:true,sessionId:'synthetic-handoff',compatibleKits:[]};
      if(command==='baboon_poll') {
        w.__sparkMock.handoffPolls++;
        const bad=w.__sparkMock.handoffBad;
        return {sessionId:args.sessionId,tag:'weapons/test.weapon',running:false,processId:null,revisions:[],changes:{status:bad?'changed':'unchanged',revision:bad?1:0,changedFiles:bad?1:0,totalFiles:1,changes:[],listTruncated:false},integrity:{checkedFiles:0,nativeParserCheckedFiles:0,invalidFiles:bad?1:0,pendingFiles:0,unverifiedFiles:0,findings:bad?[{path:'weapons/test.weapon',state:'invalid',detail:'Synthetic malformed save; actual writer unknown.'}]:[],listTruncated:false}};
      }
      return prior(command,args);
    };
    window.dispatchEvent(new CustomEvent('guilty-spark-baboon-session',{detail:{projectId:'a'}}));
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.handoffPolls)).toBeGreaterThan(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(()=>(window as any).__sparkMock.handoffBad=true);
  const warning=page.locator('.runtime-dock-tag-changes[role="alert"]');
  await expect(warning).toContainText('Native save integrity warning',{timeout:10000});
  await chooseTool(page,'Tag editor');
  await expect(warning).toBeVisible();
  await warning.click();
  await expect(page.getByRole('dialog').getByText('Native save failed integrity checks',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close runtime details',exact:true}).click();
  await page.evaluate(()=>(window as any).__sparkMock.handoffBad=false);
  await expect(warning).toHaveCount(0,{timeout:10000});
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Invader Qt receives the selected tag and shared reviewed values support Undo',async({page})=>{
  await mockDesktop(page);
  await openFixture(page);
  const field=page.getByRole('spinbutton').first();
  const original=await field.inputValue();
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
    const map=w.__sparkMock.projects.a,tag=map.inspection.tags[0];
    w.__sparkMock.invaderPrepare=null;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='baboon_report')return {installed:{version:'0.3.2',directory:'C:/fixture'},sourceReady:false,invaderQtReady:true,invaderSourceReady:true,sessionId:'fixture',compatibleKits:[]};
      const poll={sessionId:'fixture',tag:'weapons/test.weapon',editorName:'Invader Qt',running:false,revisions:[],
        changes:{status:'changed',revision:1,changedFiles:1,totalFiles:1,changes:[{path:'weapons/test.weapon',kind:'modified'}]}};
      if(command==='baboon_prepare'){
        w.__sparkMock.invaderPrepare=args;
        return {sessionId:'fixture',tag:'weapons/test.weapon',files:1};
      }
      if(command==='baboon_poll'||command==='baboon_launch')return poll;
      if(command==='baboon_review_project_fields')return {sessionId:'fixture',revision:1,projectId:'a',tagId:tag.id,
        sourceSha256:map.project.source.sha256,tag:'weapons/test.weapon',
        fields:[{key:tag.fields[0].key,label:tag.fields[0].label,before:tag.fields[0].value,after:33,unit:''}]};
      return invoke(command,args);
    };
  });
  await page.getByRole('tab',{name:'Native Output',exact:true}).click();
  await page.locator('.baboon-tools > summary:visible').first().click();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('guilty-spark-baboon-session',{detail:{projectId:'a'}})));
  await page.getByRole('button',{name:'Edit this tag with Invader Qt',exact:true}).click();
  const prepared=await page.evaluate(()=>(window as any).__sparkMock.invaderPrepare);
  expect(prepared).toEqual({projectId:'a',tagId:expect.any(Number),useInvaderQt:true});
  await page.getByRole('button',{name:'Review values for this project',exact:true}).click();
  await expect(page.getByText(/→ 33/)).toBeVisible();
  await page.getByRole('button',{name:'Apply reviewed values',exact:true}).click();
  await expect(page.getByText('Applied to the Spark project. Use Undo to restore the previous values.')).toBeVisible();
  await page.getByRole('tab',{name:'Properties',exact:true}).click();
  await expect(field).toHaveValue('33');
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue(original);
});

test('dependency setup offers a reviewed official install action without launching on inspection or cancel',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='dependency_report')return {schemaVersion:1,runtimeId:args.runtimeId,projectId:args.projectId,platform:'windows',diagnostics:[],items:[{id:'h1a',label:'Halo CE Mod Tools · MCC',state:'setupRequired',detail:'Install the official editing kit in Steam.',path:null,sha256:null,architecture:null,actions:[{id:'h1a.install',kind:'installH1aViaSteam',label:'Install Halo CE Mod Tools in Steam',target:'steam://install/1532190',requiresReview:true}]}]};
    if(command==='prepare_dependency_action')return {id:'fixture-preview',actionId:'h1a.install',runtimeId:args.runtimeId,projectId:args.projectId,label:'Review Steam install',uri:'steam://install/1532190',executable:'C:/synthetic/Steam.exe',executableArchitecture:'x86',executableSha256:'a'.repeat(64),arguments:['steam://install/1532190'],expiresAtUnix:Math.floor(Date.now()/1000)+90,detail:'Synthetic review only'};
    if(command==='discard_dependency_action'){w.__sparkMock.discardedDependency=true;return null;}
    if(command==='run_dependency_action'){w.__sparkMock.installedDependency=true;return {outcome:'handoffUnobserved',detail:'Synthetic Steam UI handoff; no installer ran'};}
    return original(command,args);
  };});
  await chooseTool(page,"Settings & tools");await page.getByRole('tab',{name:'Dependencies & setup',exact:true}).click();
  await expect(page.getByText('Setup needed',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Install Halo CE Mod Tools in Steam',exact:true}).click();
  await expect(page.getByRole('button',{name:'Open Steam install UI',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Cancel dependency action',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).__sparkMock.installedDependency??false)).toBe(false);
  expect(await page.evaluate(()=>(window as any).__sparkMock.discardedDependency)).toBe(true);
  await page.getByRole('button',{name:'Install Halo CE Mod Tools in Steam',exact:true}).click();
  await page.getByRole('checkbox',{name:/I reviewed this destination/}).check();await page.getByRole('button',{name:'Open Steam install UI',exact:true}).click();
  await expect(page.getByRole('region',{name:'Dependencies and setup'}).getByRole('status')).toContainText('Synthetic Steam UI handoff');
});

test('an MCC invitation check explains the missing foreign protocol bridge and never offers a false join',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='invitation_prepare')return {id:null,expiresAtUnix:0,executable:null,executableSha256:null,dataRoot:null,route:{client:args.client,kind:'nativeCommunity',canHandoff:false,translationStatus:'mccProtocolBridgeMissing',detail:'The selected MCC client does not implement this protocol.',requirements:[],gameplayVerified:false}};
    return original(command,args);
  };});
  await chooseTool(page,"Online");await page.getByRole('button',{name:'Browse games',exact:true}).click();await page.getByText('Join by invitation',{exact:true}).click();await page.locator('input[aria-label="Game invitation"]').fill('halo://join/'+'a'.repeat(64));
  await page.getByRole('button',{name:'Check invitation & adapter',exact:true}).click();
  await expect(page.getByText(/MCC-to-OpenCE\/Chupathingy\/WebRTC gameplay translation is not implemented/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Hand invitation to client',exact:true})).toHaveCount(0);
  await expect(page.locator('input[aria-label="Game invitation"]')).toHaveValue('');
});

async function prepareExternalRevision(page:Page,matchesSource=true){await page.evaluate((matchesSource)=>{
  const w=window as any,m=w.__sparkMock;const opened=structuredClone(m.projects.a);opened.project.id='d';opened.project.title='Synthetic external revision';opened.project.source.sha256='d'.repeat(64);opened.inspection.sha256='d'.repeat(64);opened.inspection.tags[0].fields[0].value=33;m.projects.d=opened;
  const original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='external_map_watch_poll'&&args.watchId==='a'&&m.changedExternal)return {watchId:'a',projectId:'a',path:'C:/synthetic/external.map',status:'changed',candidate:{sha256:'d'.repeat(64),cacheVersion:7,scenarioPath:'levels/test',matchesSource,fileSize:100},message:'Synthetic external save ready'};
    if(command==='external_map_change_import'){m.changedExternal=false;return {previousProjectId:'a',watchedPath:'C:/synthetic/external.map',opened:structuredClone(m.projects.d),deduplicated:false};}
    return original(command,args);
  };
},matchesSource);await openDrawer(page,'Changes');}
test('external saves refresh a clean map and retain its tag view without changing another open map',async({page})=>{
  await mockDesktop(page);await openFixture(page);await prepareExternalRevision(page);
  await expect(page.getByLabel('External map changes')).toContainText('1 map monitored');
  await page.evaluate(()=>{(window as any).__sparkMock.changedExternal=true;});await page.getByRole('button',{name:'Scan now',exact:true}).click();
  await expect(page.getByRole('tab',{name:/Synthetic external revision/})).toBeVisible();
  await expect(page.getByRole('tab',{name:/Synthetic baseline/})).toHaveCount(0);
  await expect(page.getByRole('spinbutton').first()).toHaveValue('33');
});
test('external saves preserve a Spark tag draft and open the changed map separately',async({page})=>{
  await mockDesktop(page);await openFixture(page);await prepareExternalRevision(page);
  await page.getByRole('spinbutton').first().fill('20');await page.getByRole('spinbutton').first().blur();
  await expect(page.getByLabel('External map changes')).toContainText('1 map monitored');
  await page.evaluate(()=>{(window as any).__sparkMock.changedExternal=true;});await page.getByRole('button',{name:'Scan now',exact:true}).click();
  await expect(page.getByRole('button',{name:'Open changed map and keep Spark edits',exact:true})).toBeVisible();
  await expect(page.getByRole('tab',{name:/Synthetic external revision/})).toHaveCount(0);
  await page.getByRole('button',{name:'Open changed map and keep Spark edits',exact:true}).click();await expect(page.getByRole('tab',{name:/Synthetic external revision/})).toBeVisible();
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();await chooseTool(page,"Tag editor");await expect(page.getByRole('spinbutton').first()).toHaveValue('20');
});

test('external save review applies a decoded value to the original tab and supports Undo',async({page})=>{
  await mockDesktop(page);
  await openFixture(page);
  await prepareExternalRevision(page,false);
  const before=await page.getByRole('spinbutton').first().inputValue();
  await expect(page.getByLabel('External map changes')).toContainText('1 map monitored');
  await page.evaluate(()=>{(window as any).__sparkMock.changedExternal=true;});
  await page.getByRole('button',{name:'Scan now',exact:true}).click();
  await page.getByRole('button',{name:'Review tag changes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Compare maps',exact:true})).toBeVisible();
  await expect(page.getByLabel('Baseline map')).toHaveValue('a');
  await expect(page.getByLabel('Candidate map')).toHaveValue('d');
  await expect(page.getByRole('tab',{name:/Synthetic baseline/})).toHaveAttribute('aria-selected','true');
  await page.locator('.difference-row.diff-changed summary').first().click();
  await page.getByRole('button',{name:'Apply this value to the Before map',exact:true}).click();
  await expect(page.getByText(/applied. Undo is available in this map./)).toBeVisible();
  await chooseTool(page,'Tag editor');
  await expect(page.getByRole('spinbutton').first()).toHaveValue('33');
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('spinbutton').first()).toHaveValue(before);
});

test('in-app downloads open all imported maps and retain an already open edited draft',async({page})=>{
  await mockDesktop(page);await openFixture(page);await page.getByRole('spinbutton').first().fill('20');await page.getByRole('spinbutton').first().blur();
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    const status={id:'synthetic-download',phase:'imported',bytes:100,total:100,sourceUrl:'https://example.com',detail:'Synthetic preserved download',projectIds:['a','b']};
    if(command==='prepare_map_download'||command==='map_download_status')return status;
    if(command==='download_and_import_maps')return [structuredClone(w.__sparkMock.projects.a),structuredClone(w.__sparkMock.projects.b)];
    return original(command,args);
  };});
  await chooseTool(page,"Community maps");await page.getByRole('tab',{name:'Download & import',exact:true}).click();await page.getByLabel('Direct map download URL').fill('https://example.com/arena.zip');await page.getByLabel('Downloaded map action').selectOption('tags');await page.getByRole('button',{name:'Download & import map',exact:true}).click();
  await expect(page.getByRole('tab',{name:/Synthetic candidate/})).toBeVisible();await expect(page.getByRole('tab',{name:/Synthetic baseline/})).toBeVisible();await expect(page.getByRole('spinbutton').first()).toHaveValue('20');
});

test('community games load after selecting a runtime and Join, and an obsolete check cannot lock the browser', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  await includeCommunityRuntime(page);
  await page.evaluate(() => {(window as any).__sparkMock.deferListing = true;});
  await chooseTool(page,"Online");
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='community_listing'))).toBe(false);
  await page.getByLabel('Runtime adapter',{exact:true}).selectOption('openCe');
  await page.getByRole('button',{name:'Browse games',exact:true}).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__sparkMock.finishListing)).toBe('function');
  await page.evaluate(() => (window as any).__sparkMock.finishListing());
  const games = page.getByRole('list', {name:'Advertised games',includeHidden:true});
  await expect(games.getByRole('listitem',{includeHidden:true})).toHaveCount(2);
  await revealPagedControl(games.getByRole('listitem',{includeHidden:true}).first());await games.getByRole('listitem',{includeHidden:true}).first().click();
  const check = page.getByRole('button', {name:'Check installed runtime & map',exact:true,includeHidden:true});await revealPagedControl(check);
  await expect(check).toBeEnabled();
  await page.evaluate(() => {(window as any).__sparkMock.deferJoinCheck = true;});
  await check.click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__sparkMock.finishJoinCheck)).toBe('function');
  await revealPagedControl(games.getByRole('listitem',{includeHidden:true}).nth(1));await games.getByRole('listitem',{includeHidden:true}).nth(1).click();
  await page.evaluate(() => (window as any).__sparkMock.finishJoinCheck());
  await expect(page.getByRole('region', {name:'Selected game requirements'}).getByRole('heading',{name:'Synthetic game 2',exact:true})).toBeVisible();
  await expect(check).toBeEnabled();
  await expect(page.getByText('Requirements need attention',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Hand invitation to game',exact:true})).toHaveCount(0);
});

test('a second map window receives a shared listing refresh without another HTTPS request',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await includeCommunityRuntime(page);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='community_listing'&&args.refresh){return {listing:null,fetching:true,stale:true,error:null,refreshAfterUnix:Math.floor(Date.now()/1000)+30};}
    return original(command,args);
  };});
  await chooseTool(page,"Online");await page.getByLabel('Runtime adapter',{exact:true}).selectOption('openCe');await page.getByRole('button',{name:'Browse games',exact:true}).click();await expect(page.getByRole('list',{name:'Advertised games',includeHidden:true}).getByRole('listitem',{includeHidden:true})).toHaveCount(2);
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((item:any)=>item.command==='community_listing'&&item.args.refresh===false))).toBe(true);
});

test('runtime dock remembers each map target and rejects a late tool preview from another map', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  const dock = page.getByRole('contentinfo', {name:'Runtime & Tools Dock'});
  const runtime=page.getByLabel('Active Halo runtime',{exact:true});
  await expect(dock.getByRole('combobox')).toHaveCount(0);
  await openStudioMenu(page);await runtime.selectOption('openCe');
  await chooseTool(page,"Map library");
  await page.locator('.map-card').filter({hasText:'Synthetic candidate'}).click();
  // The header also remembers the default for a newly opened map. Give this
  // second map its own explicit target, then verify both map choices persist.
  await expect(runtime).toHaveValue('openCe');
  await openStudioMenu(page);await runtime.selectOption('mccSteam');
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();
  await expect(runtime).toHaveValue('openCe');
  await openStudioMenu(page);await runtime.selectOption('mccSteam');
  await page.evaluate(() => {
    const w=window as any, original=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any) => {
      if(command==='runtime_workbench_report'){const report=await original(command,args);report.actions.find((a:any)=>a.id==='editLevel').availability='ready';return report;}
      if(command==='prepare_runtime_tool')return new Promise(resolve=>{w.__sparkMock.finishToolPreview=()=>resolve({id:'synthetic',runtimeId:'mccSteam',actionId:'editLevel',projectId:'a',buildId:'synthetic',executable:'C:/synthetic/sapien.exe',executableSha256:'a'.repeat(64),workingDirectory:'C:/synthetic/job',tagsDirectory:'C:/synthetic/job/tags',scenarioFile:'C:/synthetic/job/tags/level.scenario',arguments:[],startupScript:null,expiresAtUnix:Math.floor(Date.now()/1000)+90,detail:'Synthetic plan only'});});
      return original(command,args);
    };
  });
  await dock.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
  await page.getByRole('button',{name:'Refresh inspection',exact:true}).click();
  await page.getByRole('button',{name:'Close runtime details',exact:true}).click();
  await dock.getByRole('button',{name:/^Edit level/}).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__sparkMock.finishToolPreview)).toBe('function');
  await page.getByRole('tab',{name:/Synthetic candidate/}).click();
  await page.evaluate(() => (window as any).__sparkMock.finishToolPreview());
  await expect(page.getByRole('heading',{name:'Open Sapien',exact:true})).toHaveCount(0);
  await expect(dock).toContainText('Synthetic candidate');
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='launch_runtime_tool'))).toBe(false);
});

test('map-aware editor click survives a runtime switch and waits for its inspection', async ({page}) => {
  await mockDesktop(page);
  await openFixture(page);
  const runtime=page.getByLabel('Active Halo runtime',{exact:true});
  await openStudioMenu(page);
  await runtime.selectOption('openCe');
  await page.evaluate(() => {
    const w=window as any, invoke=w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);
    w.__toolSwitch={release:null,previews:[]};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any) => {
      if(command==='runtime_workbench_report'&&args.runtimeId==='mccSteam'){
        const report=await invoke(command,args);
        report.actions.find((action:any)=>action.id==='editLevel').availability='ready';
        await new Promise<void>(resolve=>{w.__toolSwitch.release=resolve;});
        return report;
      }
      if(command==='prepare_runtime_tool'){
        w.__toolSwitch.previews.push(args);
        return {id:'synthetic',runtimeId:'mccSteam',actionId:'editLevel',projectId:'a',buildId:'synthetic',executable:'C:/synthetic/sapien.exe',executableSha256:'a'.repeat(64),workingDirectory:'C:/synthetic/job',tagsDirectory:'C:/synthetic/job/tags',scenarioFile:'C:/synthetic/job/tags/level.scenario',arguments:[],startupScript:null,expiresAtUnix:Math.floor(Date.now()/1000)+90,detail:'Synthetic plan only'};
      }
      return invoke(command,args);
    };
    window.dispatchEvent(new CustomEvent('guilty-spark-runtime-tool',{detail:{projectId:'a',actionId:'editLevel',runtimeId:'mccSteam'}}));
  });
  await expect(runtime).toHaveValue('mccSteam');
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).__toolSwitch.release)).toBe('function');
  expect(await page.evaluate(()=>(window as any).__toolSwitch.previews)).toHaveLength(0);
  await page.evaluate(()=>(window as any).__toolSwitch.release());
  await expect(page.getByRole('heading',{name:'Open Sapien',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__toolSwitch.previews)).toEqual([
    {runtimeId:'mccSteam',projectId:'a',actionId:'editLevel'},
  ]);
});

test('runtime dock observes an exited tool and makes its action available again', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  await page.evaluate(() => {
    const w=window as any, original=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.toolRunning=true;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any) => {
      const process={id:'synthetic-process',actionId:'editLevel',projectId:'a',processId:42,status:w.__sparkMock.toolRunning?'running':'exited',exitCode:w.__sparkMock.toolRunning?null:0,detail:'Synthetic lifecycle only'};
      if(command==='runtime_tool_processes')return [process];
      if(command==='runtime_workbench_report'){const report=await original(command,args);report.actions.find((a:any)=>a.id==='editLevel').availability=w.__sparkMock.toolRunning?'running':'ready';report.processes=[process];return report;}
      return original(command,args);
    };
  });
  const dock=page.getByRole('contentinfo',{name:'Runtime & Tools Dock'});
  await dock.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
  await page.getByRole('button',{name:'Refresh inspection',exact:true}).click();
  await page.getByRole('button',{name:'Close runtime details',exact:true}).click();
  await expect(dock.getByRole('button',{name:/^Edit level/})).toContainText('Running');
  await page.evaluate(() => {(window as any).__sparkMock.toolRunning=false;});
  await expect(dock.getByRole('button',{name:/^Edit level/})).toContainText('Ready',{timeout:7000});
});

test('campaign tag duplicates stay map-owned and undoable, and UI maps expose their own tags',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const projects=(window as any).__sparkMock.projects, a=projects.a.inspection;
    a.header.scenarioType=0;
    a.tags.push({id:2,index:1,class:'scnr',path:'levels/a10/a10',dataOffset:24,external:false,
      fields:[],references:[{label:'Campaign weapon',targetId:1,class:'weap',offset:40}]});
    projects.b.inspection.header.scenarioType=2;
    projects.b.inspection.tags.push({id:3,index:1,class:'DeLa',path:'ui/test_widget',dataOffset:48,
      external:false,fields:[],references:[]});
  });
  await openFixture(page);
  await page.getByRole('tab',{name:'Native Output',exact:true}).click();
  await page.locator('.tag-duplicate-panel>summary').click();
  await expect(page.getByRole('combobox',{name:'Duplicate referencing tag',exact:true})).toHaveValue('2');
  await page.getByRole('textbox',{name:'Duplicate tag path',exact:true}).fill('spark/campaign/pistol_copy');
  await page.getByRole('button',{name:'Queue tag duplicate for rebuild',exact:true}).click();
  await expect(page.locator('.tag-duplicate-panel>summary')).toContainText('1 queued');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.tag-duplicate-panel>summary')).toContainText('0 queued');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.tag-duplicate-panel>summary')).toContainText('1 queued');
  await page.getByRole('combobox',{name:'Select Halo map',exact:true}).selectOption('b');
  await expect(page.getByText('Interface map · browse its actual widgets', {exact:false})).toBeVisible();
  await page.getByRole('tab',{name:'Native Output',exact:true}).click();
  await expect(page.locator('.tag-duplicate-panel>summary')).toContainText('0 queued');
  await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('DeLa');
  await page.locator('.tag-row').click();
  await expect(page.getByRole('heading',{name:'test_widget',exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'Select Halo map',exact:true}).selectOption('a');
  await expect(page.locator('.tag-duplicate-panel>summary')).toContainText('1 queued');
});

test('an open map still leaves every sidebar tool visible in a short window',async({page})=>{
  await page.setViewportSize({width:1024,height:640});await mockDesktop(page);await openFixture(page);await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  await expect(page.locator('.sidebar').getByRole('button',{name:'Interface Studio',exact:true})).toHaveCount(0);
  expect(await page.locator('.sidebar').evaluate(element=>element.scrollHeight-element.clientHeight)).toBe(0);
  await expect(page.getByRole('button',{name:'Export .gsproject',exact:true})).toBeVisible();
  await chooseTool(page,"Settings & tools");await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Make the workbench yours.',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  await expect(page.locator('.sidebar').getByRole('button',{name:'Settings & tools',exact:true})).toHaveClass(/selected/);
});
test('slow onboarding saves keep navigation available and do not steal a later route',async({page})=>{
  await mockDesktop(page,null);await chooseTool(page,"Start here");
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='save_settings'?new Promise((resolve,reject)=>{w.__finishSetup=()=>original(command,args).then(resolve,reject);}):original(command,args);});
  await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Continue to tools',exact:true}).click();
  await expect(page.getByRole('button',{name:'Saving Halo choice…',exact:true})).toBeDisabled();
  await chooseTool(page,"Map library");await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  await page.evaluate(()=>(window as any).__finishSetup());
  await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();
  await chooseTool(page,"Start here");await expect(page.getByRole('heading',{name:'Your editing tools',exact:true})).toBeVisible();
});
test('hosting uses the selected map and gameplay presets retain fixed left and right gun controls',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,"Online");
  await page.getByRole('button',{name:'Host game',exact:true}).click();
  await expect(page.getByRole('region', { name: 'Community host adapter' })).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Synthetic MCC Custom Games guide',exact:true})).toBeVisible();
  await expect(page.getByText('Use Halo CE Custom Games for this multiplayer map.',{exact:true})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='runtime_hosting_plan'));expect(calls.at(-1).args.projectId).toBe('a');
  await page.getByRole('button',{name:'Gameplay controls',exact:true}).click();
  await revealPagedControl(page.getByRole('checkbox',{name:'Request dual wield support',exact:true,includeHidden:true}));await page.getByRole('checkbox',{name:'Request dual wield support',exact:true}).check();
  await page.getByRole('combobox',{name:'Dual-wield hotkey',exact:true}).selectOption('KeyV');
  await expect(page.getByText('Left gun · independent primary trigger',{exact:true})).toBeVisible();
  await expect(page.getByText('Right gun · independent secondary trigger',{exact:true})).toBeVisible();
  await chooseTool(page,"Tag editor");await chooseTool(page,"Online");
  await expect(page.getByRole('combobox',{name:'Dual-wield hotkey',exact:true})).toHaveValue('KeyV');
  await expect(page.getByText('Changing a preset does not enable them in the running game.',{exact:false})).toBeVisible();
});
test('home exposes existing Halos plus Arena Evolved and connects a discovered client only after an exact-identity action', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    w.__connectedDiscoveredHalo = false;
    w.__rejectDetectedHalo = true;
    const reports = async () => {
      const [base] = await original('runtime_report');
      return [base, ...(w.__connectedDiscoveredHalo ? [{ ...base, id: 'openCe', installation: { root: 'C:/synthetic/OpenCE', validation: 'pass' } }] : [])];
    };
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'runtime_report') return reports();
      if (command === 'discover_halo_connections') return w.__connectedDiscoveredHalo ? [] : [{ runtimeId: 'openCe', root: 'C:/synthetic/OpenCE', executable: 'C:/synthetic/OpenCE/halo.exe', dataRoot: 'C:/synthetic/OpenCE', executableSha256: 'd'.repeat(64), version: '335', contentReady: true, detail: 'Synthetic detection only' }];
      if (command === 'connect_detected_halo') {
        w.__sparkMock.calls.push({ command, args });
        if (w.__rejectDetectedHalo) throw Error('Detected runtime changed; recheck connections');
        w.__connectedDiscoveredHalo = true;
        return reports();
      }
      return original(command, args);
    };
  });
  await chooseTool(page, 'Settings & tools');
  await chooseTool(page,'Map library');
  const homes = page.getByRole('group', { name: 'Your Halo installations', exact: true });
  await expect(homes.getByRole('button')).toHaveCount(6);
  await expect(homes.getByRole('button',{name:/^Forerunner ·/})).toBeVisible();
  await homes.getByRole('button', { name: 'OpenCE · Detected', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'OpenCE tools', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'OpenCE · Detected', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Connect detected Halo', exact: true }).click();
  await expect(page.getByText('Detected runtime changed; recheck connections', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'OpenCE · Detected', exact: true })).toBeVisible();
  await page.evaluate(() => (window as any).__rejectDetectedHalo = false);
  await page.getByRole('button', { name: 'Connect detected Halo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'OpenCE · Connected', exact: true })).toHaveAttribute('data-connected', 'true');
  const requests = await page.evaluate(() => (window as any).__sparkMock.calls.filter((item: any) => item.command === 'connect_detected_halo'));
  expect(requests.at(-1).args).toEqual({ runtimeId: 'openCe', executableSha256: 'd'.repeat(64) });
  await chooseTool(page,'Map library');
  await expect(page.getByRole('group', { name: 'Your Halo installations', exact: true }).getByRole('button', { name: 'OpenCE · Connected', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__sparkMock.calls.some((item: any) => ['launch_registered_runtime', 'launch_discovered_tool'].includes(item.command)))).toBe(false);
});

test('refreshing discovery during a pending runtime connection does not strand its Connect action', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if(command === 'discover_halo_connections') return [{runtimeId:'openCe',root:'C:/synthetic/OpenCE',executable:'C:/synthetic/OpenCE/halo.exe',dataRoot:'C:/synthetic/OpenCE',executableSha256:'d'.repeat(64),version:'335',contentReady:true,detail:'Synthetic detected runtime'}];
      if(command === 'connect_detected_halo') {
        await new Promise<void>(resolve => {w.__releasePendingConnection = resolve;});
        throw Error('Synthetic connection was refused');
      }
      return original(command,args);
    };
  });
  await chooseTool(page,'Settings & tools');
  await page.getByText('Compatibility runtimes',{exact:true}).click();
  await page.getByRole('button',{name:'OpenCE · Detected',exact:true}).click();
  await page.getByRole('button',{name:'Connect detected Halo',exact:true}).click();
  await expect.poll(() => page.evaluate(() => typeof (window as any).__releasePendingConnection)).toBe('function');
  await page.getByRole('button',{name:'Recheck connections',exact:true}).click();
  await expect(page.getByRole('button',{name:'Recheck connections',exact:true})).toBeEnabled();
  await page.evaluate(() => (window as any).__releasePendingConnection());
  await expect(page.getByRole('button',{name:'Connect detected Halo',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'OpenCE · Detected',exact:true})).not.toHaveAttribute('data-connected','true');
});
test('games and tools scopes connected Halo versions, editors and map handoffs', async ({ page }, testInfo) => {
  await mockDesktop(page);
  await openFixture(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    w.__toolHandoffs = [];
    addEventListener('guilty-spark-runtime-tool', (event: any) => w.__toolHandoffs.push(event.detail));
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'runtime_report') {
        const [report] = await original(command, args);
        return ['mccSteam', 'haloCustomEdition', 'haloPc'].map(id => ({ ...report, id, installation: { root: 'C:/synthetic/' + id, validation: id === 'haloPc' ? 'fail' : 'pass', identity: 'userDeclared' } }));
      }
      if (command === 'tool_ecosystem_report') return {
        projectId: args.projectId, context: { runtimeId: args.runtimeId, sourceKind: 'Synthetic native source', ownedNativeTags: true }, sourceIssue: null,
        tools: [{ definition: { id: 'guerilla', label: `Synthetic ${args.runtimeId} editor`, purpose: 'Synthetic UI contract; no external program runs.', caveat: 'No native launch evidence.', maintainer: 'Fixture', sourceUrl: 'https://example.invalid', license: 'Fixture', inputs: ['native tags'], integration: 'managed', handler: 'editTags', version: null }, assessment: { state: 'installed', executableFound: true, compatibleSource: true, executableVerified: true, canUseWorkflow: true, detail: 'Synthetic source ready' }, executable: 'C:/synthetic/editor.exe', installationIssue: null }],
      };
      if (command === 'launch_discovered_tool') { w.__sparkMock.calls.push({ command, args }); return 'Synthetic launcher contract only; no executable started.'; }
      return original(command, args);
    };
  });
  await chooseTool(page, 'Settings & tools');
  await expect(page.getByRole('group', { name: 'Flagship Halo runtimes' }).getByRole('button')).toHaveCount(3);
  await expect(page.getByRole('group', { name: 'Compatibility runtimes' })).toBeHidden();
  await page.getByText('Compatibility runtimes',{exact:true}).click();
  await expect(page.getByRole('group', { name: 'Compatibility runtimes' }).getByRole('button')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'MCC Halo 1 · Connected', exact: true })).toHaveAttribute('data-connected', 'true');
  await expect(page.getByRole('button', { name: 'OpenCE · Not connected', exact: true })).toHaveAttribute('data-connected', 'false');
  await expect(page.getByRole('button', { name: /Halo PC · / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Custom Edition · Connected', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Custom Edition tools', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Launch Synthetic haloCustomEdition editor', exact: true }).click();
  const calls = await page.evaluate(() => (window as any).__sparkMock.calls.filter((call: any) => call.command === 'launch_discovered_tool'));
  expect(calls.at(-1).args).toEqual({ runtimeId: 'haloCustomEdition', projectId: 'a', toolId: 'guerilla' });
  await page.screenshot({ path: testInfo.outputPath('games-tools-1280.png') });
  await page.getByRole('combobox', { name: 'Map for external tools', exact: true }).selectOption('b');
  await expect(page.getByRole('combobox', { name: 'Map for external tools', exact: true })).toHaveValue('b');
  await expect(page.getByRole('button', { name: 'MCC Halo 1 · Connected', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('combobox', { name: 'Map for external tools', exact: true }).selectOption('a');
  await expect(page.getByRole('button', { name: 'Custom Edition · Connected', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 800, height: 600 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('games-tools-800.png') });
  await revealPagedControl(page.locator('.gs-tool-options > summary'));await page.locator('.gs-tool-options > summary').click();
  await revealPagedControl(page.getByRole('button', { name: 'Use with Current Project', exact: true,includeHidden:true }));await page.getByRole('button', { name: 'Use with Current Project', exact: true }).click();
  expect(await page.evaluate(() => (window as any).__toolHandoffs.at(-1))).toEqual({ runtimeId: 'haloCustomEdition', projectId: 'a', actionId: 'editTags' });
});
test('reviewed external geometry replaces placements without changing their poses and supports Undo', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w=window as any, original=w.__TAURI_INTERNALS__.invoke;
    w.__sparkMock.projects.a.project.assets=[{id:'geometry-fixture',name:'Synthetic triangle',kind:'obj',path:'C:/synthetic/triangle.obj',sha256:'c'.repeat(64),vertices:3,triangles:1,hasUvs:true,materials:['default']}];
    const project=w.__sparkMock.projects.a.project;
    project.scene=[11,22,33].map((x,index)=>({
      id:'geometry-placement-'+index,name:'Placed part '+index,kind:'Workshop mesh',tagId:null,
      position:[x,5,7],rotation:[0,0,0.4],scale:[1,1,2],visible:true,sourceOffset:null,rotationOffset:null,
      assetId:index===2?null:'geometry-fixture',sourceModel:null,
    }));
    w.__initialGeometryScene=structuredClone(project.scene);
    w.__geometryReviews=0;
    w.__meshRequests=[];
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='asset_mesh'){
        w.__meshRequests.push(args);
        await new Promise<void>(resolve=>{w.__finishMeshPreview=resolve;});
        return {label:'Synthetic triangle',source:'OBJ',positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,0,1],indices:[0,1,2],parts:[]};
      }
      if(command==='pin_geometry_handoff'){
        w.__geometryPin=args;
        return {path:'C:/synthetic/accepted.obj',assetId:'geometry-fixture'};
      }
      if(command==='import_asset'){
        w.__reviewedImport=args;
        const asset={...project.assets[0],id:'accepted-fixture',name:'Accepted triangle',sha256:'d'.repeat(64),path:args.path};
        const mesh={label:'Accepted triangle',source:'OBJ',positions:[0,0,0,2,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,0,1],indices:[0,1,2],parts:[]};
        return {project:{...project,assets:[...project.assets,asset]},asset,mesh,warnings:[]};
      }
      if(command==='prepare_geometry_handoff')return {handoff:{id:'synthetic-handoff',assetId:args.assetId,baselineSha256:'c'.repeat(64)},workingPath:'C:/synthetic/working.obj'};
      if(command==='geometry_handoff_status')return new Promise(resolve=>{w.__finishGeometryStatus=()=>resolve({bytes:80,modifiedNanos:'1'});});
      if(command==='review_geometry_handoff'){
        w.__geometryReviews++;
        return {handoff:{id:args.id,assetId:'geometry-fixture',baselineSha256:'c'.repeat(64)},workingPath:'C:/synthetic/working.obj',sha256:'d'.repeat(64),changed:true,vertices:3,triangles:1,completeUvs:true,materials:['default'],warnings:[]};
      }
      return original(command,args);
    };
  });
  await openFixture(page);await chooseTool(page,'Asset workshop');
  await expect.poll(()=>page.evaluate(()=>(window as any).__meshRequests)).toEqual([
    {id:'a',assetId:'geometry-fixture',assetSha256:'c'.repeat(64),sourceSha256:'a'.repeat(64)},
  ]);
  await page.getByRole('button',{name:'Prepare Blender edit',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).__finishGeometryStatus)).toBe('function');
  await page.getByRole('button',{name:'Review geometry save',exact:true}).click();
  await page.evaluate(()=>(window as any).__finishGeometryStatus());
  await expect(page.getByRole('button',{name:'Apply reviewed geometry',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__geometryReviews)).toBe(1);
  await page.evaluate(()=>(window as any).__finishMeshPreview());
  await page.getByRole('button',{name:'Apply reviewed geometry',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Accepted triangle',exact:true})).toBeVisible();
  await page.keyboard.press('Control+s');
  const initial=await page.evaluate(()=>(window as any).__initialGeometryScene);
  const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scene);
  await expect.poll(saved).toEqual(initial.map((item:any)=>item.assetId?{...item,assetId:'accepted-fixture'}:item));
  expect(await page.evaluate(()=>(window as any).__geometryPin)).toEqual({projectId:'a',id:'synthetic-handoff',sha256:'d'.repeat(64)});
  expect(await page.evaluate(()=>(window as any).__reviewedImport)).toEqual({id:'a',path:'C:/synthetic/accepted.obj',expectedSha256:'d'.repeat(64),libraryOnly:true});
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toEqual(initial);
});

test('compact library keeps its search and layout when leaving and returning', async ({ page }, testInfo) => {
  await mockDesktop(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: 'Map list', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search library', exact: true }).fill('baseline');
  await expect(page.locator('.map-card')).toHaveCount(1);
  await chooseTool(page, 'Settings & tools');
  await chooseTool(page, 'Map library');
  await expect(page.getByRole('textbox', { name: 'Search library', exact: true })).toHaveValue('baseline');
  await expect(page.getByRole('button', { name: 'Map list', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.map-card')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Search library', exact: true }).fill('not-a-project');
  await page.getByRole('button', { name: 'Show all projects', exact: true }).click();
  await expect(page.locator('.map-card')).toHaveCount(3);
  await expect(page.getByRole('textbox', { name: 'Search library', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Map list', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('library-list-1280.png') });
  await page.getByRole('button', { name: 'Compact map tiles', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('library-tiles-1280.png') });
  await page.setViewportSize({ width: 800, height: 600 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Import map or archive', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('library-800.png') });
});
test('host game presents one matching runtime setup and keeps compact controls reachable', async ({ page }, testInfo) => {
  await mockDesktop(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'runtime_report') {
        const [report] = await original(command, args);
        return [report, ...['openCe', 'chupathingyCe', 'haloCustomEdition'].map(id => ({ ...report, id, name: `Synthetic ${id}` }))];
      }
      if (command === 'ce_host_catalog') return { executableSha256: 'a'.repeat(64), maps: [{ name: 'bloodgulch', sha256: 'b'.repeat(64) }], projectId: null, projectIssue: null };
      if (command === 'ce_host_status') return null;
      return original(command, args);
    };
  });
  await chooseTool(page, 'Online');
  await page.getByRole('button', { name: 'Host game', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Hosting and servers' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Community host adapter' })).toHaveCount(0);
  await page.getByLabel('Runtime adapter', { exact: true }).selectOption('openCe');
  await expect(page.getByRole('region', { name: 'Community host adapter' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Hosting and servers' })).not.toBeVisible();
  await page.getByLabel('Community host map', { exact: true }).fill('sidewinder');
  await page.getByLabel('Community host maximum players', { exact: true }).fill('8');
  await chooseTool(page, 'Map library');
  await chooseTool(page, 'Online');
  await expect(page.getByLabel('Community host map', { exact: true })).toHaveValue('sidewinder');
  await expect(page.getByLabel('Community host maximum players', { exact: true })).toHaveValue('8');
  await expect(page.getByRole('button', { name: 'Check host adapter', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('host-opence-1280.png') });
  await page.setViewportSize({ width: 800, height: 600 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Check host adapter', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('host-opence-800.png') });
  await page.getByLabel('Runtime adapter', { exact: true }).selectOption('haloCustomEdition');
  await page.getByRole('button', { name: 'Host game', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Custom Edition private host' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Community host adapter' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start private server', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('host-ce-800.png') });
});

test('native camera position edits persist across tools and restore through the adapter',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,"Online");await page.getByRole('button',{name:'Gameplay controls',exact:true}).click();
  const camera=page.locator('.native-camera-controls');await camera.locator('summary').click();
  await revealPagedControl(camera.getByRole('button',{name:'Enable third-person camera',exact:true,includeHidden:true}));await camera.getByRole('button',{name:'Enable third-person camera',exact:true}).click();await expect(camera.getByText('Third-person camera active',{exact:false})).toBeVisible();
  await revealPagedControl(camera.getByRole('spinbutton',{name:'Camera shoulder offset',exact:true,includeHidden:true}));await camera.getByRole('spinbutton',{name:'Camera shoulder offset',exact:true,includeHidden:true}).fill('-0.45');await camera.getByRole('spinbutton',{name:'Camera shoulder offset',exact:true,includeHidden:true}).press('Enter');await revealPagedControl(camera.getByRole('button',{name:'Apply camera position',exact:true,includeHidden:true}));await camera.getByRole('button',{name:'Apply camera position',exact:true}).click();
  await chooseTool(page,"Tag editor");await chooseTool(page,"Online");await expect(camera.locator('details').first()).toHaveAttribute('open','');
  await expect(camera.getByRole('spinbutton',{name:'Camera shoulder offset',exact:true,includeHidden:true})).toHaveValue('-0.45');
  await revealPagedControl(camera.getByRole('button',{name:'Restore original camera',exact:true,includeHidden:true}));await camera.getByRole('button',{name:'Restore original camera',exact:true}).click();await expect(camera.getByText('Original camera selected',{exact:false})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='live_mcc_camera_configure'));expect(calls.map((c:any)=>c.args.enabled)).toEqual([true,true,false]);expect(calls[1].args.config.right).toBe(-.45);
});

test('the dedicated camera button toggles without opening settings and uses current native state',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await chooseTool(page,"Online");
  await page.getByRole('button',{name:'Gameplay controls',exact:true}).click();
  const camera=page.locator('.native-camera-controls'),button=camera.getByRole('button',{name:'Toggle in-game third person',exact:true});
  await expect(camera.locator('details')).not.toHaveAttribute('open','');
  await expect(button).toHaveText('Switch to third person');await button.click();
  await expect(button).toHaveText('Switch to first person');await expect(button).toHaveAttribute('aria-pressed','true');
  await button.click();await expect(button).toHaveText('Switch to third person');
  // The engine shortcut changed mode between UI polls. The command must toggle
  // the native state atomically rather than invert the old rendered status.
  await page.evaluate(()=>{(window as any).__sparkMock.camera.enabled=true;});
  await button.click();await expect(button).toHaveText('Switch to third person');
  await camera.locator('summary').click();
  await camera.getByRole('combobox',{name:'In-game camera shortcut',exact:true}).selectOption('F7');
  await expect(camera.getByText('F7 · toggle in MCC',{exact:true})).toBeVisible();
  await camera.getByRole('checkbox',{name:'Enable in-game camera shortcut',exact:true}).uncheck();
  await expect(camera.getByText('F7 · toggle in MCC',{exact:true})).toHaveCount(0);
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);
  expect(calls.filter((c:any)=>c.command==='live_mcc_camera_toggle')).toHaveLength(3);
  expect(calls.filter((c:any)=>c.command==='live_mcc_camera_configure')).toHaveLength(0);
});

test('custom power-ups retain their tool tab, use map undo and require a rebuild',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,"Creator Studio");await page.getByRole('tab',{name:'Custom power-ups',exact:true,includeHidden:true}).click();
  await page.getByRole('button',{name:'Add custom power-up',exact:true}).click();const duration=page.getByRole('spinbutton',{name:'Power-up duration (seconds)',exact:true,includeHidden:true});await revealPagedControl(duration);await duration.fill('120');await duration.press('Enter');
  await revealPagedControl(page.getByRole('combobox',{name:'Power-up effect',exact:true,includeHidden:true}));await page.getByRole('combobox',{name:'Power-up effect',exact:true,includeHidden:true}).selectOption('overshield');await chooseTool(page,"Tag editor");await chooseTool(page,"Creator Studio");
  await expect(page.getByRole('tab',{name:'Custom power-ups',exact:true,includeHidden:true})).toHaveAttribute('aria-selected','true');await expect(duration).toHaveValue('120');await expect(page.getByRole('combobox',{name:'Power-up effect',exact:true,includeHidden:true})).toHaveValue('overshield');
  await revealPagedControl(page.getByRole('button',{name:'Remove power-up',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Remove power-up',exact:true}).click();await expect(page.getByRole('combobox',{name:'Custom power-up',exact:true,includeHidden:true})).toHaveCount(0);await page.keyboard.press('Control+z');await revealPagedControl(page.getByRole('combobox',{name:'Custom power-up',exact:true,includeHidden:true}));await expect(page.getByRole('combobox',{name:'Custom power-up',exact:true,includeHidden:true})).toBeVisible();
  await revealPagedControl(page.getByRole('button',{name:'Build map with power-ups',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Build map with power-ups',exact:true}).click();await expect(page.getByRole('heading',{name:'Build & playtest',exact:true})).toBeVisible();
});

test('Portability Lab compares explicit native targets and preserves the existing build workflow',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    const profiles=['halo1-mcc-steam','halo1-custom-edition'].map((id,index)=>({profileId:id,label:index?'Halo Custom Edition':'MCC Halo 1',cacheVersions:[index?609:13],implementedAdapter:true,target:{edition:index?'customEdition':'mccHalo1',platform:'windows',architecture:'x86',distribution:'synthetic',extensionIds:[]}}));
    w.__sparkMock.projects.a.project.builds=[{id:'test-build',status:'validated',output:'synthetic.map',timestamp:'Synthetic fixture',target:'mcc-cea'}];
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(['inspect_portability','verify_native_preservation','save_portability_report','compare_portability'].includes(command))w.__sparkMock.calls.push({command,args});
      if(command==='portability_profiles')return profiles;
      if(command==='inspect_portability')return {schemaVersion:1,projectId:args.projectId,sourceSha256:'a'.repeat(64),sourceEdition:'Synthetic CE fixture',sourceCacheVersion:609,sourceTags:4,auditedFields:2,limitations:['Synthetic contract; no gameplay proof.'],targets:args.targets.map((id:string)=>({profile:profiles.find(p=>p.profileId===id),cacheFamilyMatches:id==='halo1-custom-edition',compiler:'Synthetic compiler',conversionAvailable:id==='halo1-mcc-steam',buildPreflight:null,findings:id==='halo1-custom-edition'?[{code:'GENERIC_SHADER',severity:'blocker',title:'Requires a different shader for this target',detail:'Native generic shader is unsupported here.',nextAction:'Review a derived Chicago shader.',source:'https://c20.reclaimers.net/h1/tags/',tagIds:[2],affectedTags:1}]:[]}))};
      if(command==='verify_native_preservation')return {sourceSha256:'a'.repeat(64),derivedSha256:'a'.repeat(64),bytes:100,changedBytes:0,permittedRanges:[],untouchedBytesPreserved:true,byteIdentical:true,scope:'Derived extraction input only.'};
      if(command==='save_portability_report')return {json:'Synthetic/portability.json',markdown:'Synthetic/portability.md'};
      if(command==='compare_portability')return {sourceCacheVersion:609,targetCacheVersion:13,unchangedAuditedFields:2,fieldChangeCount:0,unpairedAuditedFields:0,missingTagCount:0,addedTagCount:0,missingTags:[],addedTags:[],fieldChanges:[],contentCounts:[{label:'Collision triangles',source:16,target:16},{label:'Render triangles read',source:null,target:24}],missingScriptSignatureCount:1,missingScriptSignatures:['patrol (0 / 2)'],scope:'Inspected fields only; gameplay unverified.'};
      return original(command,args);
    };
  });
  await openFixture(page);await chooseTool(page,'Build & playtest');
  await page.getByRole('tab',{name:'Portability Lab',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Map conversion · CE / PC / Demo to MCC Halo 1',exact:true})).toBeHidden();
  await page.getByRole('checkbox',{name:'Halo Custom Edition',exact:false}).check();
  await page.getByRole('button',{name:'Inspect portability',exact:true}).click();
  await revealPagedControl(page.getByText('Requires a different shader for this target',{exact:false}));await expect(page.getByText('Requires a different shader for this target',{exact:false})).toBeVisible();
  await revealPagedControl(page.getByText('Imported-map conversion to this exact runtime is not implemented.',{exact:false}));await expect(page.getByText('Imported-map conversion to this exact runtime is not implemented.',{exact:false})).toBeVisible();
  await revealPagedControl(page.getByRole('button',{name:'Verify untouched native bytes',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Verify untouched native bytes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'No-op native bytes are identical',exact:true})).toBeVisible();
  await revealPagedControl(page.getByRole('button',{name:'Save JSON & readable report',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Save JSON & readable report',exact:true}).click();
  await expect(page.getByText('Synthetic/portability.md',{exact:true})).toBeVisible();
  await revealPagedControl(page.getByRole('combobox',{name:'Portability comparison build',exact:true,includeHidden:true}));await page.getByRole('combobox',{name:'Portability comparison build',exact:true}).selectOption('test-build');
  await revealPagedControl(page.getByRole('button',{name:'Compare semantic changes',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Compare semantic changes',exact:true}).click();
  await expect(page.getByText('Inspected fields only; gameplay unverified.',{exact:true})).toBeVisible();
  await expect(page.getByText('1 source script signatures missing',{exact:true})).toBeVisible();
  await page.getByText('Geometry, assets and gameplay data',{exact:true}).click();
  await expect(page.getByRole('row',{name:/Render triangles read Unavailable 24/})).toBeVisible();
  await revealPagedControl(page.getByRole('button',{name:'MCC build workflow',exact:true,includeHidden:true}));await page.getByRole('button',{name:'MCC build workflow',exact:true}).click();
  await expect(page.locator('.build-conversion>summary')).toHaveText('Build inputs & conversion');await expect(page.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);
  expect(calls.find((c:any)=>c.command==='inspect_portability').args.targets).toEqual(['halo1-mcc-steam','halo1-custom-edition']);
  expect(calls.some((c:any)=>c.command==='start_build')).toBe(false);
});

test('leaving Portability Lab ignores a delayed source report and retains map edits',async({page})=>{
  await mockDesktop(page);await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='portability_profiles')return [{profileId:'halo1-mcc-steam',label:'MCC Halo 1',target:{platform:'windows',architecture:'x86_64'}}];
    if(command==='inspect_portability'){w.__portabilityInspected=structuredClone(w.__sparkMock.projects[args.projectId].project);return new Promise(resolve=>{w.__finishPortability=()=>resolve({sourceEdition:'Stale old-map report',targets:[],limitations:[],sourceTags:1,auditedFields:1});});}
    return original(command,args);
  };});
  await openFixture(page);const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('42');await velocity.press('Enter');
  await chooseTool(page,'Build & playtest');await page.getByRole('tab',{name:'Portability Lab',exact:true}).click();
  await page.getByRole('button',{name:/^(Save & )?inspect portability$/i}).click();
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).__finishPortability)).toBe('function');
  expect(await page.evaluate(()=>(window as any).__portabilityInspected.tagEdits[0].value)).toBe(42);
  await chooseTool(page,'Tag editor');await page.evaluate(()=>(window as any).__finishPortability());
  await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('42');
  await expect(page.getByText('Stale old-map report',{exact:false})).toHaveCount(0);
});

test('downloaded maps can open directly in the MCC conversion flow',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='import_dialog'?[await original('open_project',{id:'b'})]:original(command,args);});
  await chooseTool(page,"Community maps");await page.getByRole('button',{name:'Import & convert to MCC',exact:true}).click();await expect(page.getByRole('heading',{name:'Build & playtest',exact:true})).toBeVisible();
  await expect(page.locator('.build-conversion>summary')).toHaveText('Build inputs & conversion');await expect(page.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeVisible();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);expect(calls.some((c:any)=>c.command==='compatibility'&&c.args.id==='b')).toBe(true);expect(calls.some((c:any)=>c.command==='start_build')).toBe(false);
});

test('mixed native imports open the valid map and report the rejected file',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
    if(command==='import_dialog'){w.__importBatchArgs=args;return {projects:[await original('open_project',{id:'b'})],failures:[{path:'C:/owned/broken.map',message:'The map is truncated.'}]};}
    return original(command,args);
  };});
  await chooseTool(page,'Community maps');await page.getByRole('button',{name:'Import & convert to MCC',exact:true}).click();
  await expect(page.locator('.build-conversion>summary')).toHaveText('Build inputs & conversion');await expect(page.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeVisible();
  await expect(page.getByText(/1 project opened\. 1 file could not be opened\./)).toBeVisible();
  await expect(page.getByText(/broken\.map: The map is truncated\./)).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__importBatchArgs.includeReport)).toBe(true);
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);expect(calls.some((row:any)=>row.command==='compatibility'&&row.args.id==='b')).toBe(true);
});

test('large Explorer drops keep every valid map in the library without opening its viewport',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Map library');
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    const imported:any[]=[];w.__droppedBatches=[];
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='import_paths'){
        w.__droppedBatches.push(args.paths);
        if(w.__droppedBatches.length===1)await new Promise<void>(resolve=>{w.__finishLargeDrop=resolve;});
        else await new Promise<void>(resolve=>{w.__finishQueuedDrop=resolve;});
        const data=await original('bootstrap',{});
        const files=args.paths.filter((path:string)=>path.endsWith('.map'));
        for(const path of files){
          const name=path.split('/').at(-1)!.slice(0,-4);
          imported.push({...data.entries[0],id:name,title:name});
        }
        return {projects:[],libraryProjectIds:files.map((path:string)=>path.split('/').at(-1)!.slice(0,-4)),
          failures:args.paths.filter((path:string)=>!path.endsWith('.map')).map((path:string)=>({path,message:'Unsupported selection'}))};
      }
      const result=await original(command,args);
      return command==='bootstrap'?{...result,entries:[...imported,...result.entries]}:result;
    };
    const files=Array.from({length:19},(_,i)=>'C:/owned/Bulk map '+(i+1)+'.map');
    void w.__sparkMock.emit('tauri://drag-drop',{paths:[...files,'C:/owned/extra.obj'],position:{x:20,y:700}});
  });
  await expect(page.getByText('Importing 20 files…',{exact:true})).toBeVisible();
  await page.evaluate(()=>void (window as any).__sparkMock.emit('tauri://drag-drop',{paths:['C:/owned/Final queued map.map'],position:{x:20,y:700}}));
  expect(await page.evaluate(()=>(window as any).__droppedBatches.length)).toBe(1);
  await page.evaluate(()=>(window as any).__finishLargeDrop());
  await expect.poll(()=>page.evaluate(()=>(window as any).__droppedBatches.length)).toBe(2);
  await page.getByPlaceholder('Search your library…',{exact:true}).fill('Bulk map 19');
  await expect(page.getByRole('heading',{name:'Bulk map 19',exact:true})).toBeVisible();
  await expect(page.getByText(/extra\.obj: Unsupported selection/)).toBeVisible();
  await page.evaluate(()=>(window as any).__finishQueuedDrop());
  await page.getByPlaceholder('Search your library…',{exact:true}).fill('Final queued map');
  await expect(page.getByRole('heading',{name:'Final queued map',exact:true})).toBeVisible();
  await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='open_project'&&call.args.id==='Bulk map 19'))).toBe(false);
});

test('an entirely rejected native batch leaves the current project available',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('42');await velocity.press('Enter');
  await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='import_dialog'?{projects:[],failures:[{path:'C:/owned/rejected.map',message:'Invalid tag bounds.'}]}:original(command,args);});
  await chooseTool(page,'Community maps');await page.getByRole('button',{name:'Import & convert to MCC',exact:true}).click();
  await expect(page.getByText(/rejected\.map: Invalid tag bounds\./)).toBeVisible();
  await chooseTool(page,'Tag editor');await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('42');
});

test('automatic sound discovery merges late pins without a folder prompt or losing edits',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='auto_connect_sound_resources')return new Promise(resolve=>{w.__finishSoundDiscovery=async()=>{
        const open=await original('open_project',{id:args.projectId});
        resolve({...open,project:{...open.project,source:{...open.project.source,audioResources:{kind:'classic',directory:'C:/MCC/halo1/maps/custom_edition',sha256:{'sounds.map':'c'.repeat(64)}}}}});
      };});
      return original(command,args);
    };
  });
  await openFixture(page);const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});
  await field.fill('24');await field.press('Tab');
  await page.waitForFunction(()=>typeof (window as any).__finishSoundDiscovery==='function');
  await page.evaluate(()=>(window as any).__finishSoundDiscovery());
  await expect(field).toHaveValue('24');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.source?.audioResources?.kind)).toBe('classic');
  await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='choose_project_resources'))).toBe(false);
});

test('sound settings stay labelled and separated in a narrow drawer without visiting server tools',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
  await openDrawer(page,'Map sounds');
  const panel=page.locator('[data-panel-id="map-sounds"]');
  await panel.getByLabel('Map sounds drawer options',{exact:true}).click();
  for(const width of [280,360,520]){
    await panel.getByRole('slider',{name:'Map sounds size',exact:true}).fill(String(width));
    for(const bus of ['ambience','music','effects','dialogue']){
      const group=panel.getByRole('group',{name:bus,exact:true,includeHidden:true});await revealPagedControl(group);
      const mute=group.getByRole('checkbox',{name:'Mute',exact:true}),solo=group.getByRole('checkbox',{name:'Solo',exact:true});
      const m=await mute.locator('..').boundingBox(),s=await solo.locator('..').boundingBox();
      expect(m).not.toBeNull();expect(s).not.toBeNull();
      expect(m!.x+m!.width+6<=s!.x||m!.y+m!.height<=s!.y).toBe(true);
      const bounds=await group.boundingBox(),input=await group.getByRole('spinbutton',{name:bus+' bus volume',exact:true}).boundingBox();
      expect(input!.x).toBeGreaterThanOrEqual(bounds!.x);expect(input!.x+input!.width).toBeLessThanOrEqual(bounds!.x+bounds!.width);
    }
    await revealPagedControl(panel.getByText('Master volume',{exact:true}));await expect(panel.getByText('Master volume',{exact:true})).toBeVisible();
    await revealPagedControl(panel.getByText('Voice limit',{exact:true}));await expect(panel.getByText('Voice limit',{exact:true})).toBeVisible();
  }
});

test('map sound events persist through drawers and editing tools, then release on leaving the map',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(async()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke,open=await original('open_project',{id:'a'});
    open.inspection.tags.push({id:999,index:1,class:'snd!',path:'sound/test_wind',dataOffset:4,external:false,fields:[],references:[]});
    const frames=4410,bytes=new Uint8Array(44+frames*2),view=new DataView(bytes.buffer),text=(at:number,value:string)=>[...value].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,22050,true);view.setUint32(28,44100,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,frames*2,true);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join(''),sampleHash='c'.repeat(64);
    const RealAudio=window.AudioContext;w.__soundContexts=[];w.AudioContext=class extends RealAudio{constructor(){super();w.__soundContexts.push(this);}};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='open_project'&&args.id==='a'){const actual=await original(command,args);return {...actual,inspection:open.inspection};}
      if(command==='inspect_sound'&&args.tagId===999)return {tagId:999,tagPath:'sound/test_wind',sourceSha256:'a'.repeat(64),warnings:[],permutations:[{pitchRange:0,permutation:0,name:'Verified silent test WAV',format:'PCM',channels:1,sampleRate:22050,byteLength:frames*2,embedded:true,available:true,sha256:sampleHash,durationSeconds:.2,reason:null}]};
      if(command==='preview_sound'&&args.tagId===999)return {name:'Verified silent test WAV',mime:'audio/wav',sha256:hash,bytes:Array.from(bytes),sourceSha256:'a'.repeat(64),sourceSampleSha256:sampleHash};
      return original(command,args);
    };
  });
  await openFixture(page);await chooseTool(page,"Level editor");await openDrawer(page,'Map sounds');await (await pagedControl(page,'combobox','Map sound tag')).selectOption('999');
  await (await pagedControl(page,'button','Add selected sound emitter')).click();const mixer=page.getByRole('region',{name:'Spatial sound rehearsal',exact:true});
  await expect((await pagedControl(page,'combobox','Map sound emitter'))).toBeVisible();await (await pagedControl(page,'spinbutton','Map sound master volume')).fill('0');await (await pagedControl(page,'spinbutton','Map sound master volume')).press('Enter');
  await (await pagedControl(page,'button','Start sound scene')).click();await expect(mixer.getByRole('status')).toContainText('1/24 voices');
  await chooseTool(page,"Tag editor");await expect.poll(()=>page.evaluate(()=>(window as any).__soundContexts.some((c:AudioContext)=>c.state==='running'))).toBe(true);await chooseTool(page,'Map library');await expect.poll(()=>page.evaluate(()=>(window as any).__soundContexts.every((c:AudioContext)=>c.state==='closed'))).toBe(true);
  await chooseTool(page,"Level editor");await expect((await pagedControl(page,'combobox','Map sound emitter'))).toBeVisible();await expect((await pagedControl(page,'spinbutton','Map sound master volume'))).toHaveValue('0');
});
test('looping source tracks persist across tools and Finish waits for their end clip',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(async()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke,open=await original('open_project',{id:'a'});
    open.inspection.tags.push({id:1000,index:1,class:'lsnd',path:'sound/test_engine',dataOffset:4,external:false,fields:[],references:[{label:'Track 1 · Loop',targetId:999},{label:'Track 2 · Loop',targetId:996}]});
    const frames=4410,bytes=new Uint8Array(44+frames*2),view=new DataView(bytes.buffer),text=(at:number,value:string)=>[...value].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));
    text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,22050,true);view.setUint32(28,44100,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,frames*2,true);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
    const RealAudio=window.AudioContext;w.__soundContexts=[];w.AudioContext=class extends RealAudio{constructor(){super();w.__soundContexts.push(this);}};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='open_project'&&args.id==='a'){const actual=await original(command,args);return {...actual,inspection:open.inspection};}
      if(command==='inspect_looping_sound')return {tagId:1000,tagPath:'sound/test_engine',sourceSha256:'a'.repeat(64),loops:true,warnings:[],tracks:[{index:0,gain:.5,startTagId:998,loopTagId:999,endTagId:997,fadeInSeconds:.05,fadeOutSeconds:.1},{index:1,gain:.7,startTagId:998,loopTagId:996,endTagId:997,fadeInSeconds:.05,fadeOutSeconds:.1}]};
      if(command==='inspect_sound')return {tagId:args.tagId,tagPath:'sound/test_engine_sample',sourceSha256:'a'.repeat(64),warnings:[],permutations:[{pitchRange:0,permutation:0,name:'Synthetic silence',format:'PCM',channels:1,sampleRate:22050,byteLength:frames*2,embedded:true,available:true,sha256:'c'.repeat(64),durationSeconds:.2,reason:null}]};
      if(command==='preview_sound')return {name:'Synthetic silence',mime:'audio/wav',sha256:hash,bytes:Array.from(bytes),sourceSha256:'a'.repeat(64),sourceSampleSha256:'c'.repeat(64)};
      return original(command,args);
    };
  });
  await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Map sounds');
  await (await pagedControl(page,'textbox','Find a map sound')).fill('test_engine');await (await pagedControl(page,'combobox','Map sound tag')).selectOption('1000');
  await (await pagedControl(page,'combobox','Looping sound track')).selectOption('1');await (await pagedControl(page,'button','Add selected sound emitter')).click();
  await expect(page.getByText('Authored main track 2 includes source intro/end clips',{exact:false})).toBeVisible();
  await (await pagedControl(page,'button','Start sound scene')).click();
  const mixer=page.getByRole('region',{name:'Spatial sound rehearsal',exact:true});await expect(mixer.getByRole('status')).toContainText('1/24 voices');
  await (await pagedControl(page,'button','Finish sound end clips')).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__soundContexts.every((ctx:AudioContext)=>ctx.state==='closed'))).toBe(true);
  await chooseTool(page,'Tag editor');await chooseTool(page,'Level editor');
  await expect((await pagedControl(page,'textbox','Find a map sound'))).toHaveValue('test_engine');await expect((await pagedControl(page,'combobox','Map sound tag'))).toHaveValue('1000');await expect((await pagedControl(page,'combobox','Looping sound track'))).toHaveValue('1');
  await (await pagedControl(page,'button','Use loop sample only')).click();await expect(page.getByText('Authored main track 2 includes source intro/end clips',{exact:false})).toHaveCount(0);
  await (await pagedControl(page,'button','Add all source tracks')).click();
  const emitters=(await pagedControl(page,'combobox','Map sound emitter'));
  await expect(emitters.locator('option')).toHaveCount(3);
  await page.keyboard.press('Control+z');await expect(emitters.locator('option')).toHaveCount(1);
  await page.keyboard.press('Control+Shift+z');await expect(emitters.locator('option')).toHaveCount(3);
  await page.evaluate(()=>{const w=window as any,previous=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='inspect_sound'&&args.tagId===996?Promise.resolve({tagId:996,sourceSha256:'a'.repeat(64),permutations:[]}):previous(command,args);});
  await (await pagedControl(page,'button','Add all source tracks')).click();
  await expect(mixer.getByText(/Track 2: no playable source sample/)).toBeVisible();
  await expect(emitters.locator('option')).toHaveCount(3);
});

test('shared source stays synchronized across tools with one game connection drawer',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Synthetic forge',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[]})));
  await mockDesktop(page);await openFixture(page);await chooseTool(page,"Level editor");
  await expect(page.locator('.forge-topbar')).toHaveCount(0);
  await expect(page.locator('.forge-center > .forge-live-panel')).toHaveCount(0);
  const viewport=await page.locator('.forge-viewport').boundingBox(),canvas=await page.locator('.forge-viewport canvas').elementHandle();
  const session=page.getByRole('region',{name:'SparkLink panel',exact:true});
  const revealSession=async()=>{
    if(await session.isVisible())return;
    await page.locator('.gs-layout-menu > summary').click();
    await page.locator('.gs-layout-menu').getByLabel('SparkLink',{exact:true}).check();
    await page.locator('.gs-layout-menu > summary').click();
  };
  await revealSession();
  const docked=await page.locator('.forge-viewport').boundingBox();expect(docked!.width).toBeLessThan(viewport!.width);expect(docked!.height).toBeGreaterThan(100);expect(await page.locator('.forge-viewport canvas').evaluate((node,original)=>node===original,canvas)).toBe(true);
  const sharing=page.locator('details.forge-live-panel').filter({has:page.locator('summary').filter({hasText:'Shared source'})});await sharing.locator('summary').first().click();
  await (await pagedControl(page,'button','Host editing session')).click();await expect((await pagedControl(page,'button','Leave session'))).toBeVisible();
  await expect(page.locator('.gs-panel-overflow [role="menuitemcheckbox"][aria-label="Game connection"]')).toHaveCount(1);
  await openDrawer(page,'Game connection');
  await expect(page.getByRole('region',{name:'Game connection panel',exact:true})).toHaveCount(1);
  await expect(page.getByText('Live Halo adapter · MCC',{exact:true})).toBeVisible();
  await chooseTool(page,"Tag editor");
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='forge_session_leave').length)).toBe(0);
  await page.evaluate(()=>{
    const view=(window as any).__sparkMock.session.view;
    view.document.name='Another editor changed the name';
    view.revision=1;
    view.durable=true;
    view.authorId='host';
    view.participants=[{id:'host',name:'Map owner',role:'owner',online:true}];
    view.activeBuildRevision=0;
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='forge_session_poll').length)).toBeGreaterThan(0);
  await chooseTool(page,"Level editor");await revealSession();
  const build=session.getByLabel('Shared build status',{exact:true});
  await expect(build).toContainText('Build owner Map owner (you) · Building revision 0');
  await expect(session.getByText(/shared revision 1/)).toBeVisible();
  await page.evaluate(()=>{(window as any).__sparkMock.session.view.activeBuildRevision=null;});
  await expect(build).toHaveText('Build owner Map owner (you)');
  await expect(page.getByText('Paused · local draft retained',{exact:false})).toHaveCount(0);
  await expect(page.locator('.gs-panel-overflow [role="menuitemcheckbox"][aria-label="Game connection"]')).toHaveCount(1);
  await (await pagedControl(page,'button','Leave session')).click();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='forge_session_leave'));expect(calls).toHaveLength(1);expect(calls[0].args).toEqual({projectId:'a',sessionId:'11111111-1111-4111-8111-111111111111'});
});


test('SparkLink shows three logic revisions and keeps the rejected draft when resuming',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Logic fixture',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[]})));
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Asset library');
  const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('doors');
  await library.getByRole('button',{name:'Trigger volume',exact:true}).click();
  await page.evaluate(()=>{
    const w=window as any, invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='forge_studio_save_pending'){w.__retainedLogic=structuredClone(args.pending);return structuredClone(w.__retainedLogic);}
      if(command==='forge_session_update'){
        const view=w.__sparkMock.session.view;
        view.revision=1;
        view.document.logic.triggers[0].dimensions[0]=7;
        throw Error('Concurrent Logic / Events conflict');
      }
      return invoke(command,args);
    };
  });
  await openDrawer(page,'SparkLink');
  const session=page.getByRole('region',{name:'SparkLink panel',exact:true});
  const sharing=session.locator('details.forge-live-panel');
  if(!await sharing.getAttribute('open')) await sharing.locator(':scope > summary').click();
  await (await pagedControl(page,'button','Host editing session')).click();
  await expect((await pagedControl(page,'button','Leave session'))).toBeVisible();
  await openDrawer(page,'Inspector');
  const width=page.getByRole('spinbutton',{name:'Trigger width',exact:true,includeHidden:true});
  await revealPagedControl(width);await width.fill('5');await width.press('Tab');
  await openDrawer(page,'SparkLink');
  const conflict=session.locator('.studio-differences > div').filter({hasText:'/dimensions'});
  await expect(conflict).toContainText('Both edited this field');
  await expect(conflict).toContainText('Base r0: [3,');
  await expect(conflict).toContainText('Shared r1: [7,');
  await expect(conflict).toContainText('Mine: [5,');
  await page.evaluate(()=>{
    const w=window as any;
    localStorage.setItem('spark-test-restored-session',JSON.stringify(w.__sparkMock.session));
    localStorage.setItem('spark-test-restored-edit',JSON.stringify(w.__retainedLogic));
  });
  await page.reload();await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="a"]').click();
  await chooseTool(page,'Level editor');await openDrawer(page,'SparkLink');
  if(await sharing.getAttribute('open')===null)await sharing.locator(':scope > summary').click();
  await expect(conflict).toContainText('Both edited this field');
  await expect(conflict).toContainText('Base r0: [3,');
  await expect(conflict).toContainText('Shared r1: [7,');
  await expect(conflict).toContainText('Mine: [5,');
  await (await pagedControl(page,'button','Use shared version and resume')).click();
  await expect(session).toContainText('Using the authoritative source');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.logic.triggers[0].dimensions[0])).toBe(7);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('spark-test-restored-edit')!).document.logic.triggers[0].dimensions[0])).toBe(5);
});

test('SparkLink exports an acknowledged peer move for its exact Forge base', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('spark-test-forge', JSON.stringify({
    schemaVersion:1,name:'Shared placements',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',
    skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],
    placements:[{id:'shared-pistol',name:'Pistol',tagClass:'weap',tagPath:'weapons/test',tagId:1,
      sourceProjectId:'b',sourceSha256:'b'.repeat(64),position:[4,2,3],rotation:[0,0,0],
      visible:true,locked:false,team:-1,respawnSeconds:0}],
  })));
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, mock = w.__sparkMock, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command !== 'inspect_forge_layout_base') return invoke(command,args);
      mock.calls.push({command,args});
      const source = mock.projects.b.inspection;
      return { header: {...source.header,version:5,crc32:123456}, tags:source.tags,
        sha256: mock.wrongForgeBase ? 'e'.repeat(64) : source.sha256 };
    };
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Build tools');
  const pistol = page.locator('.forge-tree-select').filter({hasText:'Pistol'});
  await revealPagedControl(pistol);
  await pistol.click();
  await openDrawer(page,'Inspector');
  const inspector = page.getByRole('region',{name:'Inspector panel',exact:true});
  await (await pagedControl(page,'button','Properties',inspector)).click();
  const physics = await pagedControl(page,'combobox','HMV physics',inspector);
  await expect(physics).toHaveValue('normal');
  await physics.selectOption('fixed');
  await physics.blur();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge?.placements[0]?.hmvPhysics)).toBe('fixed');
  await page.keyboard.press('Control+z');
  await expect(physics).toHaveValue('normal');
  await page.keyboard.press('Control+y');
  await expect(physics).toHaveValue('fixed');
  await page.keyboard.press('Control+z');
  await expect(physics).toHaveValue('normal');
  await openDrawer(page,'SparkLink');
  const session = page.getByRole('region',{name:'SparkLink panel',exact:true});
  const sharing = session.locator('details.forge-live-panel');
  if (await sharing.getAttribute('open') === null) await sharing.locator('summary').first().click();
  await (await pagedControl(page,'button','Host editing session',session)).click();
  await expect((await pagedControl(page,'button','Leave session',session))).toBeVisible();
  await page.evaluate(() => {
    const shared = (window as any).__sparkMock.session.view;
    shared.revision = 6;
    shared.lastAuthor = 'Peer';
    shared.document.placements[0].position = [12,2,3];
  });
  await expect(session.getByText(/shared revision 6/)).toBeAttached();
  const disclosure = session.locator('summary').filter({hasText:'Export shared Forge placements'});
  await revealPagedControl(disclosure);
  await disclosure.click();
  await (await pagedControl(page,'textbox','Creator credit (optional)',session)).fill('Équipe Spark');
  const exportButton = await pagedControl(page,'button','Export shared HMV for Forerunner',session);
  const pending = page.waitForEvent('download');
  await exportButton.click();
  const file = await pending;
  const {readFile} = await import('node:fs/promises');
  const output = await readFile((await file.path())!);
  expect(file.suggestedFilename()).toBe('import.hmv');
  expect(output.readUInt32LE(44)).toBe(123456);
  expect(output.readFloatLE(64+5+output[68]+4)).toBe(12);
  expect(output.includes(Buffer.from('SparkLink revision 6'))).toBe(true);
  expect(output.includes(Buffer.from('Équipe Spark'))).toBe(true);
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls
    .filter((call:any)=>call.command==='inspect_forge_layout_base').at(-1).args))
    .toEqual({projectId:'b',sourceSha256:'b'.repeat(64)});
  await page.evaluate(() => {
    const shared = (window as any).__sparkMock.session.view;
    shared.revision = 7;
    shared.document.placements[0].hmvPhysics = 'phased';
  });
  await expect(session.getByText(/shared revision 7/)).toBeAttached();
  const hostedExport = await pagedControl(page,'button','Export shared HMV for hosted Forge',session);
  await hostedExport.click();
  await expect(session.getByText('Review a Forerunner build with hosted Forge Fixed and Phased physics',{exact:false})).toBeAttached();
  await page.evaluate(() => {
    const w = window as any, previous = w.__TAURI_INTERNALS__.invoke, sha = 'f'.repeat(64);
    const profile = {id:'hosted-forge',runtimeId:'openCe',root:'D:/Native',executable:'D:/Native/halo.exe',
      reviewedCompanion:{executableSha256:sha,dependencySha256:'c'.repeat(64),
        capabilities:{native_features:['forge.hmv_base_placements.v1', 'forge.hmv_host_physics.v1']}}};
    w.__TAURI_INTERNALS__.invoke = (command:string,args:any) => {
      if (command === 'list_runtime_registrations') return Promise.resolve([profile]);
      if (command === 'inspect_runtime_registration' && args.registration.id === profile.id)
        return Promise.resolve({registrationId:profile.id,validation:'pass',executableSha256:sha});
      return previous(command,args);
    };
  });
  const hostedDownload = page.waitForEvent('download');
  await hostedExport.click();
  const hostedFile = await hostedDownload;
  const bytes = await readFile((await hostedFile.path())!);
  expect(hostedFile.suggestedFilename()).toBe('import.hmv');
  expect(bytes.readUInt16LE(4)).toBe(7);
  expect(bytes[64+5+bytes[68]+34]).toBe(0x21);
  expect(bytes.includes(Buffer.from('SparkLink revision 7'))).toBe(true);
  expect(bytes.includes(Buffer.from('Équipe Spark'))).toBe(true);
  const guestSetup = session.locator('.forerunner-guest-forge');
  const guestDetails = guestSetup.locator(':scope > summary');
  await revealPagedControl(guestDetails);
  await guestDetails.click();
  await expect(guestSetup).toHaveAttribute('open', '');
  const checkGuest = await pagedControl(page,'button','Check reviewed runtime',guestSetup);
  await checkGuest.click();
  await expect(guestSetup).toContainText('guest Forge editing and hosted Fixed and Phased physics');
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if (command !== 'list_runtime_registrations') return invoke(command,args);
      const profiles = await invoke(command,args);
      profiles[0].reviewedCompanion.capabilities.native_features.push('forge.guest_rotate.v1','forge.guest_placements.v1','forge.live_physics.v1');
      return profiles;
    };
  });
  await checkGuest.press('Enter');
  await expect(guestSetup.getByRole('status')).toContainText('Rotation and placement');
  await expect(guestSetup).toContainText('Move Selected Copy');
  await expect(guestSetup.getByRole('status')).toContainText('Live physics');
  await expect(guestSetup).toContainText('Forge Tools → Change Physics');
  await expect(guestSetup).toContainText('Export shared HMV for hosted Forge');
  await page.evaluate(() => { (window as any).__sparkMock.wrongForgeBase = true; });
  await (await pagedControl(page,'button','Export shared HMV',session)).click();
  await expect(session.getByText('Spark could not verify the exact preserved base map for this revision.',{exact:false})).toBeAttached();
});

test('shared keyboard history waits for a poll and unfinished undo without losing order', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('spark-test-forge', JSON.stringify({schemaVersion:1,name:'Synthetic forge',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[]})));
  await mockDesktop(page);
  await openFixture(page);
  await chooseTool(page, 'Level editor');
  await page.evaluate(() => {
    const w=window as any, previous=w.__TAURI_INTERNALS__.invoke;
    w.__sparkReverseCalls=[];
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='forge_session_host') {
        await previous(command,args);
        Object.assign(w.__sparkMock.session.view,{canUndo:true,canRedo:false,role:'owner',encrypted:true,durable:true});
        return structuredClone(w.__sparkMock.session);
      }
      if(command==='forge_session_reverse') {
        w.__sparkReverseCalls.push(args.redo);
        if(!args.redo) await new Promise<void>(resolve=>{w.__sparkReleaseUndo=resolve;});
        const view=w.__sparkMock.session.view;
        view.revision++;view.document.name=args.redo?'Redone shared source':'Undone shared source';
        view.canUndo=args.redo;view.canRedo=!args.redo;view.acknowledgedOperationId=args.operationId;
        return structuredClone(view);
      }
      if(command==='forge_session_poll' && w.__sparkGatePoll) {
        w.__sparkGatePoll=false;
        await new Promise<void>(resolve=>{w.__sparkReleasePoll=resolve;});
      }
      return previous(command,args);
    };
  });
  await openStudioMenu(page);await (await pagedControl(page,'button','Live Studio · Solo')).click();
  await (await pagedControl(page,'button','Host editing session')).click();
  await page.locator('.forge-viewport canvas').click({position:{x:50,y:50}});
  await page.evaluate(()=>{(window as any).__sparkGatePoll=true;});
  await expect.poll(()=>page.evaluate(()=>typeof (window as any).__sparkReleasePoll)).toBe('function');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  expect(await page.evaluate(()=>(window as any).__sparkReverseCalls)).toEqual([]);
  await page.evaluate(()=>(window as any).__sparkReleasePoll());
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkReverseCalls)).toEqual([false]);
  expect(await page.evaluate(()=>(window as any).__sparkReverseCalls)).toEqual([false]);
  await page.evaluate(()=>(window as any).__sparkReleaseUndo());
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkReverseCalls)).toEqual([false,true]);
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.session.view.document.name)).toBe('Redone shared source');
});

test('live Ctrl+Z waits for an in-flight game receipt and then supports redo',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    const object={datum:12,tagDatum:7,kind:0,scale:1,tagPath:'synthetic/biped',position:[1,2,3],velocity:[0,0,0],forward:[1,0,0],up:[0,0,1],parentDatum:4294967295,player:true};
    let connected=false;w.__liveReceipt={pending:false,sampleUnavailable:false,pauseAfterReceipt:false,correctAfterWrite:false,object,calls:0,token:'first-synthetic-connection'};
    const status=()=>structuredClone({pid:3,sessionToken:w.__liveReceipt.token,activeVehiclePhysics:false,activeSharedScales:false,scaleKeeperError:null,snapshot:{profile:'synthetic',identity:{scenario:'test/map',checksum:123,tagCount:1,scenarioDatum:7},objects:[object]},detail:'Synthetic receipt timing test'});
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='live_mcc_connect'){connected=true;return status();}
      if(command==='live_mcc_sample'){if(!connected)throw new Error('No test session');if(w.__liveReceipt.sampleUnavailable)throw Error('Game is changing scenes');return status();}
      if(command==='live_mcc_move_object'){w.__liveReceipt.pending=true;w.__liveReceipt.calls++;object.position=[...args.operation.position];await new Promise(resolve=>setTimeout(resolve,250));w.__liveReceipt.pending=false;if(w.__liveReceipt.pauseAfterReceipt)w.__liveReceipt.sampleUnavailable=true;const observedPosition=[...object.position];if(w.__liveReceipt.correctAfterWrite)object.position=[9,2,3];return [{datum:12,applied:true,observedPosition,message:'Synthetic acknowledged move'}];}
      return original(command,args);
    };
  });
  await chooseTool(page,"Level editor");await page.getByRole('button',{name:'Connect to a running Halo game',exact:true}).click();await page.getByRole('combobox',{name:'Editing target',exact:true}).selectOption('live');await openDrawer(page,'Game connection');await page.getByRole('checkbox',{name:'I launched MCC using Anti-Cheat Disabled in Steam'}).check();await page.getByRole('button',{name:'Connect current Halo 1 session',exact:true}).click();await page.getByRole('combobox',{name:'Live Halo object',exact:true}).selectOption('12');
  const x=page.getByRole('spinbutton',{name:'Live position X',exact:true});await x.fill('4');await x.press('Tab');await page.getByRole('button',{name:'Apply live object position',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__liveReceipt.pending)).toBe(true);await page.keyboard.press('Control+z');
  await expect.poll(()=>page.evaluate(()=>(window as any).__liveReceipt.object.position[0])).toBe(1);await expect(page.getByRole('button',{name:'Redo live edit (Ctrl+Y)',exact:true})).toBeEnabled();await page.evaluate(()=>{(window as any).__liveReceipt.pauseAfterReceipt=true;});await page.keyboard.press('Control+y');await expect.poll(()=>page.evaluate(()=>(window as any).__liveReceipt.object.position[0])).toBe(4);await expect.poll(()=>page.evaluate(()=>(window as any).__liveReceipt.calls)).toBe(3);
  await expect(page.getByText(/Game read paused/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Disconnect live session',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Undo live edit (Ctrl+Z)',exact:true})).toBeDisabled();
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(()=>(window as any).__liveReceipt.calls)).toBe(3);
  await page.evaluate(()=>{(window as any).__liveReceipt.sampleUnavailable=false;(window as any).__liveReceipt.pauseAfterReceipt=false;});
  await expect(page.getByRole('button',{name:'Undo live edit (Ctrl+Z)',exact:true})).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect.poll(()=>page.evaluate(()=>(window as any).__liveReceipt.object.position[0])).toBe(1);
  await expect(page.getByRole('button',{name:'Redo live edit (Ctrl+Y)',exact:true})).toBeEnabled();
  await page.evaluate(()=>{(window as any).__liveReceipt.object.position=[2,2,3];});
  await expect(page.getByText(/Observed XYZ: 2.000/)).toBeVisible();
  await x.fill('6');await x.press('Tab');
  await page.getByRole('button',{name:'Apply live object position',exact:true}).click();
  await expect(page.getByText(/The game moved this object/)).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__liveReceipt.calls)).toBe(4);
  await page.getByRole('button',{name:'Use observed position',exact:true}).click();
  await x.fill('6');await x.press('Tab');
  await page.evaluate(()=>{(window as any).__liveReceipt.correctAfterWrite=true;});
  await page.getByRole('button',{name:'Apply live object position',exact:true}).click();
  await expect(page.getByText(/The game changed the object after the write/)).toBeVisible();
  await expect(page.getByText(/Observed XYZ: 9.000/)).toBeVisible();
  await expect(x).toHaveValue('9');
  await expect(page.getByRole('button',{name:'Undo live edit (Ctrl+Z)',exact:true})).toBeDisabled();
  await page.evaluate(()=>{(window as any).__liveReceipt.token='reconnected-same-pid-and-map';});
  await expect(page.getByRole('button',{name:'Undo live edit (Ctrl+Z)',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Redo live edit (Ctrl+Y)',exact:true})).toBeDisabled();
});


test('VR map editing checks headset availability and returns to the source viewport on refused entry',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const xr=Object.assign(new EventTarget(),{
      available:false,requests:0,
      async isSessionSupported(mode:string){return mode==='immersive-vr'&&this.available;},
      async requestSession(){this.requests++;throw Error('Synthetic headset session refused');},
    });
    Object.defineProperty(navigator,'xr',{configurable:true,value:xr});
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const enter=page.getByRole('button',{name:'Enter VR editing',exact:true});
  await expect(enter).toBeDisabled();
  await page.getByText('VR setup',{exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'No immersive headset detected'})).toBeVisible();
  await page.getByRole('button',{name:'Check headset',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'No immersive headset detected'})).toBeVisible();
  await page.evaluate(()=>{const xr=navigator.xr as unknown as EventTarget&{available:boolean};xr.available=true;xr.dispatchEvent(new Event('devicechange'));});
  await expect(enter).toBeEnabled();
  await enter.click();
  await expect(page.locator('.viewport-vr-help [role="status"]')).toHaveText('Error: Synthetic headset session refused');
  await page.evaluate(()=>{
    const probe={closeCount:0,grant:()=>{}};
    (window as any).__vrProbe=probe;
    navigator.xr!.requestSession=()=>new Promise(resolve=>{
      probe.grant=()=>resolve({end:async()=>{probe.closeCount++;}} as XRSession);
    });
  });
  await enter.click();
  const cancel=page.getByRole('button',{name:'Cancel VR request',exact:true});
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(enter).toBeEnabled();
  await page.evaluate(()=>{(window as any).__vrProbe.grant();});
  await expect.poll(()=>page.evaluate(()=>(window as any).__vrProbe.closeCount)).toBe(1);
  await expect(enter).toHaveAttribute('aria-pressed','false');
  await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible();
});

test('numeric-field Ctrl+Z and both redo shortcuts survive RAM synchronization; history limit persists',async({page})=>{
  await mockDesktop(page);await openFixture(page);
  const field=(await pagedControl(page,'spinbutton','Velocity'));await field.fill('24');await field.press('Tab');
  await expect(field).toHaveValue('24');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.tagEdits?.[0]?.value)).toBe(24);
  await field.focus();await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');
  await field.focus();await page.keyboard.press('Control+y');await expect(field).toHaveValue('24');
  await field.focus();await page.keyboard.press('Control+z');await expect(field).toHaveValue('10');
  await field.focus();await page.keyboard.press('Control+Shift+z');await expect(field).toHaveValue('24');
  await chooseTool(page,"Settings & tools");await page.getByRole('tab',{name:'Preferences',exact:true}).click();const limit=(await pagedControl(page,'spinbutton','Undo history limit'));await expect(limit).toHaveValue('100');
  await limit.fill('150');await limit.press('Tab');await expect.poll(()=>page.evaluate(()=>localStorage.getItem('guilty-spark-undo-limit-v1'))).toBe('150');
  await page.reload();await chooseTool(page,"Settings & tools");await expect((await pagedControl(page,'spinbutton','Undo history limit'))).toHaveValue('150');
});
test('onboarding keeps a failed save on its step and remembers completed Halo and tool choices',async({page})=>{
  await mockDesktop(page,null);await page.goto('/');await chooseTool(page,"Start here");
  await page.getByRole('group',{name:'Your Halo edition',exact:true}).getByRole('button',{name:/Halo CE in MCC/}).click();
  await page.evaluate(()=>(window as any).__sparkMock.failSettings=true);
  await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await (await pagedControl(page,'button','Continue to tools')).click();await expect(page.locator('.gs-first-setup').getByRole('alert')).toContainText('settings write failed');await expect(page.getByRole('heading',{name:'Which Halo are you working with?',exact:true})).toBeVisible();
  await page.evaluate(()=>(window as any).__sparkMock.failSettings=false);await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await (await pagedControl(page,'button','Continue to tools')).click();
  await (await pagedControl(page,'textbox','Setup Map Builder folder')).fill('C:/owned/HCEEK');await (await pagedControl(page,'combobox','Setup editing kit generation')).selectOption('h1aEk');await (await pagedControl(page,'textbox','Setup Editable Halo Tags folder')).fill('C:/owned/working-tags');await (await pagedControl(page,'button','Save setup & open help')).click();
  await expect(page.getByRole('heading',{name:'Learning center',exact:true})).toBeVisible();await page.reload();await expect(page.getByRole('heading',{name:'One Halo. Every World. Every Tool. Together.',exact:true})).toBeVisible();await chooseTool(page,"Start here");await expect(page.getByRole('heading',{name:'Your workbench is ready',exact:true})).toBeVisible();
  await (await pagedControl(page,'button','Change Halo or tools')).click();await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await (await pagedControl(page,'button','Continue to tools')).click();await expect((await pagedControl(page,'textbox','Setup Editable Halo Tags folder'))).toHaveValue('C:/owned/working-tags');
});

test('onboarding keeps all primary runtimes, legacy exports and edition-specific guidance', async ({page}) => {
  await mockDesktop(page,null);
  await page.evaluate(() => localStorage.setItem('spark-test-settings', JSON.stringify({hekFlavor:'h1aEk',hekDirectory:'C:/owned/HCEEK'})));
  await page.goto('/?workspace=get-started');
  const choices = page.getByRole('group',{name:'Your Halo edition',exact:true});
  await expect(choices.getByRole('button',{includeHidden:true})).toHaveCount(6);
  await expect(choices.getByRole('button',{name:'Forerunner',exact:true})).toContainText('Extraction');
  for (const name of ['Halo CE in MCC','Halo Custom Edition','OpenCE','ChupathingyCE']) {
    const card=choices.getByRole('button',{name:new RegExp(name),includeHidden:true});
    await revealPagedControl(card);await expect(card).toBeVisible();
    await expect(card.locator('.gs-halo-emblem svg')).toHaveCount(1);
    const description=card.locator('.gs-halo-description');
    await expect(description).toBeVisible();
    await expect(description).not.toBeEmpty();
    await expect(card).toHaveAccessibleDescription(new RegExp(await description.textContent() ?? '', 'i'));
    await expect(card.locator('.gs-halo-status')).toBeVisible();
  }
  const legacy=page.locator('.gs-legacy-targets>summary');await revealPagedControl(legacy);await legacy.click();await expect(page.locator('.gs-legacy-targets')).toContainText('Halo PC, Xbox, Demo, Mac and HaloMD');
  await expect(choices).not.toContainText('compatibility evidence');
  await expect(choices).not.toContainText('Register this separately');
  const ce=choices.getByRole('button',{name:/Halo Custom Edition/,includeHidden:true});await revealPagedControl(ce);await ce.click();
  await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await (await pagedControl(page,'button','Continue to tools')).click();
  await expect((await pagedControl(page,'combobox','Setup editing kit generation'))).toHaveValue('h1aEk');
  await expect((await pagedControl(page,'textbox','Setup Map Builder folder'))).toHaveValue('C:/owned/HCEEK');
  await expect(page.getByRole('link',{name:'Open Steam listing',exact:true})).toHaveCount(0);
  await expect(page.getByText('Choose the editing kit that matches your target:',{exact:false})).toBeVisible();
});

test('settings keyboard navigation keeps focus when a lazy tab loads', async ({page}) => {
  await mockDesktop(page); await page.goto('/'); await chooseTool(page,'Settings & tools');
  const tools = page.getByRole('tab',{name:'Games & tools',exact:true});
  await tools.focus(); await page.keyboard.press('End');
  await expect(page.getByRole('tab',{name:'Storage & Cache',exact:true})).toBeFocused();
  await expect(page.getByRole('tab',{name:'Storage & Cache',exact:true})).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab',{name:'Dependencies & setup',exact:true})).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab',{name:'Storage & Cache',exact:true})).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab',{name:'Interface Studio',exact:true})).toBeFocused();
  await expect(page.getByRole('tablist',{name:'Settings sections',exact:true}).locator('[tabindex="0"]')).toHaveCount(1);
  await openViewMenu(page);await page.getByRole('button',{name:'Pop out workspace',exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.calls.filter((item:any) => item.command === 'open_workspace_window').at(-1)?.args)).toEqual({workspace:'settings',section:'interface',context:null});
  await page.goto('/?workspace=settings&section=interface');
  await expect(page.getByRole('tab',{name:'Interface Studio',exact:true})).toHaveAttribute('aria-selected','true');
});
test('feature search preserves multiple open maps and each map undo history',async({page})=>{
  await mockDesktop(page);await openFixture(page);const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('24');await velocity.press('Tab');
  await chooseTool(page,"Map library");await page.locator('.map-card').filter({hasText:'Synthetic candidate'}).click();await chooseTool(page,"Tag editor");
  await chooseTool(page,"Features & workflows");await expect(page.getByRole('heading',{name:'What can Spark do?',exact:true})).toBeVisible();await expect(page.locator('.feature-map-context')).toContainText('Synthetic candidate');await expect(page.locator('.feature-map-context')).toContainText('2 open maps');
  await revealPagedControl(page.getByRole('searchbox',{name:'Find a Spark feature',exact:true,includeHidden:true}));await page.getByRole('searchbox',{name:'Find a Spark feature',exact:true}).fill('multiple maps');await expect(page.getByRole('heading',{name:'Multiple maps & windows',exact:true})).toBeVisible();await revealPagedControl(page.getByRole('searchbox',{name:'Find a Spark feature',exact:true,includeHidden:true}));await page.getByRole('searchbox',{name:'Find a Spark feature',exact:true}).fill('zzzz-unavailable');await expect(page.getByText('No features match this search.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Show all features',exact:true}).click();
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();await chooseTool(page,"Tag editor");await expect(velocity).toHaveValue('24');await velocity.focus();await page.keyboard.press('Control+z');await expect(velocity).toHaveValue('10');await page.getByRole('tab',{name:/Synthetic candidate/}).click();await expect(velocity).toHaveValue('25');
});

test('level views retain their WebGL context across tools and maps while inactive views stop drawing', async ({page}) => {
  await mockDesktop(page); await openFixture(page); await chooseTool(page,'Level editor');
  await expect(page.locator('.world-layout canvas')).toHaveCount(1);
  await expect(page.locator('.world-layout canvas')).toBeVisible();
  await page.locator('.world-layout canvas').evaluate((canvas:HTMLCanvasElement) => {
    const w=window as any,gl=canvas.getContext('webgl2')!;
    w.__keptLevel={canvas,gl,draws:0};
    const original=gl.clear.bind(gl);
    gl.clear=(...args:Parameters<WebGL2RenderingContext['clear']>)=>{w.__keptLevel.draws++;original(...args);};
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__keptLevel.draws)).toBeGreaterThan(0);
  await chooseTool(page,'Tag editor');
  await expect.poll(()=>page.evaluate(()=>(window as any).__keptLevel.canvas.dataset.gsEditorActivity)).toBe('paused');
  const paused=await page.evaluate(()=>(window as any).__keptLevel.draws);
  await page.waitForTimeout(200);
  expect(await page.evaluate(()=>(window as any).__keptLevel.draws)).toBe(paused);
  expect(await page.evaluate(()=>(window as any).__keptLevel.gl.isContextLost())).toBe(false);
  await page.getByRole('spinbutton',{name:'Velocity',exact:true}).fill('34');
  await page.keyboard.press('Tab');
  await chooseTool(page,'Level editor');
  expect(await page.locator('.world-layout canvas').evaluate(canvas=>canvas===(window as any).__keptLevel.canvas)).toBe(true);
  await chooseTool(page,'Map library');await page.locator('.map-card').filter({hasText:'Synthetic candidate'}).click();await chooseTool(page,'Level editor');
  expect(await page.locator('.world-layout canvas').evaluate(canvas=>canvas===(window as any).__keptLevel.canvas)).toBe(false);
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();await chooseTool(page,'Level editor');
  expect(await page.locator('.world-layout canvas').evaluate(canvas=>canvas===(window as any).__keptLevel.canvas)).toBe(true);
  await expect(page.locator('.gs-panel-overflow [role="menuitemcheckbox"][aria-label="Game connection"]')).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>(window as any).__keptLevel.draws)).toBeGreaterThan(paused);
  await chooseTool(page,'Tag editor');await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('34');
});
test('a third map retires the oldest GPU view while retaining its editor, camera and author history',async({page})=>{
 await mockDesktop(page);await openFixture(page);await page.getByRole('spinbutton',{name:'Velocity',exact:true}).fill('34');await page.keyboard.press('Tab');await chooseTool(page,'Level editor');
 const canvas=page.locator('.world-layout canvas');await expect(canvas).toHaveAttribute('data-gs-camera-pose',/.+/);
 await canvas.evaluate((element:HTMLCanvasElement)=>{(window as any).__retiredView={canvas:element,world:element.closest('.world-layout'),gl:element.getContext('webgl2'),pose:JSON.parse(element.dataset.gsCameraPose!)};});
 for(const title of ['Synthetic candidate','Synthetic third donor']){await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();await chooseTool(page,'Level editor');await expect(page.locator('.world-layout canvas')).toBeVisible();}
 await expect.poll(()=>page.evaluate(()=>(window as any).__retiredView.world.querySelector('canvas')===null)).toBe(true);
 await expect.poll(()=>page.evaluate(()=>(window as any).__retiredView.gl.isContextLost())).toBe(true);
 expect(await page.evaluate(()=>(window as any).__retiredView.world.closest('.gs-retained-level-content').dataset.levelGraphics)).toBe('released');
 const opens=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project'&&c.args.id==='a').length);
 await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await chooseTool(page,'Level editor');
 await expect(canvas).toHaveAttribute('data-gs-camera-pose',/.+/);
 const restored=await canvas.evaluate((element:HTMLCanvasElement)=>({sameEditor:element.closest('.world-layout')===(window as any).__retiredView.world,newCanvas:element!==(window as any).__retiredView.canvas,live:!element.getContext('webgl2')!.isContextLost(),before:(window as any).__retiredView.pose,after:JSON.parse(element.dataset.gsCameraPose!)}));
 expect(restored.sameEditor).toBe(true);expect(restored.newCanvas).toBe(true);expect(restored.live).toBe(true);
 for(const key of ['position','quaternion','target'] as const)if(restored.before[key])for(let i=0;i<restored.before[key].length;i++)expect(restored.after[key][i]).toBeCloseTo(restored.before[key][i],4);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project'&&c.args.id==='a').length)).toBe(opens);
 await chooseTool(page,'Tag editor');await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('34');await page.keyboard.press('Control+z');await expect(page.getByRole('spinbutton',{name:'Velocity',exact:true})).toHaveValue('10');
});

test('parked BSP Workshop retains its four-view editor and ignores another map hotkeys',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Synthetic forge',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],workshop:{schemaVersion:1,brushes:[],portals:[]}})));
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 const workshop=page.locator('.bsp-workshop');await expect(workshop.locator('.bsp-view')).toHaveCount(4);await expect(workshop.locator('canvas')).toHaveAttribute('data-gs-camera-pose',/.+/);
 await workshop.locator('canvas').evaluate((canvas:HTMLCanvasElement)=>{(window as any).__keptBsp={editor:canvas.closest('.bsp-workshop'),canvas,gl:canvas.getContext('webgl2'),pose:JSON.parse(canvas.dataset.gsCameraPose!)};});
 await page.keyboard.press('e');await expect(workshop.getByRole('button',{name:'Rotate',exact:true})).toHaveAttribute('aria-pressed','true');
 for(const name of ['Synthetic candidate','Synthetic third donor']){await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name,exact:true})}).click();await chooseTool(page,'Level editor');}
 await expect.poll(()=>page.evaluate(()=>(window as any).__keptBsp.editor.querySelector('canvas')===null)).toBe(true);await expect.poll(()=>page.evaluate(()=>(window as any).__keptBsp.gl.isContextLost())).toBe(true);
 await page.keyboard.press('w');
 await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await chooseTool(page,'Level editor');await expect(workshop.locator('.bsp-view')).toHaveCount(4);await expect(workshop.locator('canvas')).toHaveAttribute('data-gs-camera-pose',/.+/);
 await expect(workshop.getByRole('button',{name:'Rotate',exact:true})).toHaveAttribute('aria-pressed','true');
 expect(await workshop.evaluate(element=>element===(window as any).__keptBsp.editor)).toBe(true);expect(await workshop.locator('canvas').evaluate(element=>element!==(window as any).__keptBsp.canvas)).toBe(true);
});

test('idle level views stop drawing and camera gestures resume without unloading content', async ({page}) => {
  await mockDesktop(page); await openFixture(page); await chooseTool(page, 'Level editor');
  const canvas = page.locator('.world-layout canvas');
  await expect(canvas).toHaveAttribute('data-gs-editor-activity', 'idle');
  await canvas.evaluate((element: HTMLCanvasElement) => {
    const w = window as any, gl = element.getContext('webgl2')!;
    w.__idleDraws = 0;
    const clear = gl.clear.bind(gl);
    gl.clear = (...args: Parameters<WebGL2RenderingContext['clear']>) => { w.__idleDraws++; clear(...args); };
  });
  // Count real GL calls after material uploads and orbit damping settle.
  await page.waitForTimeout(700);
  const idle = await page.evaluate(() => (window as any).__idleDraws);
  const before = JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__idleDraws)).toBe(idle);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.45);
  await page.mouse.down({button: 'right'});
  await expect(canvas).toHaveAttribute('data-gs-editor-activity', 'interactive');
  await page.keyboard.down('w'); await page.waitForTimeout(350);
  await page.keyboard.up('w'); await page.mouse.up({button: 'right'});
  await expect(canvas).toHaveAttribute('data-gs-editor-activity', 'idle');
  const after = JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
  expect(after.position.some((value: number, index: number) => Math.abs(value - before.position[index]) > 0.1)).toBe(true);
  expect(await page.evaluate(() => (window as any).__idleDraws)).toBeGreaterThan(idle);
  await page.waitForTimeout(700);
  const stopped = await page.evaluate(() => (window as any).__idleDraws);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__idleDraws)).toBe(stopped);
  const beforeReset=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
  // Actual demand-rendered contexts need a fresh frame after GPU restoration;
  // retaining the canvas/camera is not enough to make its contents visible.
  await canvas.evaluate(async(element:HTMLCanvasElement)=>{
    const w=window as any;w.__idleCanvas=element;const gl=element.getContext('webgl2')!,extension=gl.getExtension('WEBGL_lose_context');if(!extension)throw Error('Context restoration unavailable');
    const event=(name:string)=>new Promise<void>(resolve=>element.addEventListener(name,()=>resolve(),{once:true}));const lost=event('webglcontextlost');extension.loseContext();await lost;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const restored=event('webglcontextrestored');extension.restoreContext();await restored;
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__idleDraws)).toBeGreaterThan(stopped);
  expect(await canvas.evaluate(element=>element===(window as any).__idleCanvas)).toBe(true);
  expect(JSON.parse((await canvas.getAttribute('data-gs-camera'))!).position).toEqual(beforeReset.position);
  await expect(canvas).toHaveAttribute('data-gs-editor-activity','idle');await page.waitForTimeout(700);
  const recovered=await page.evaluate(()=>(window as any).__idleDraws);await page.waitForTimeout(400);expect(await page.evaluate(()=>(window as any).__idleDraws)).toBe(recovered);
  await chooseTool(page,'Map library');await expect.poll(()=>page.evaluate(()=>(window as any).__idleCanvas.dataset.gsEditorActivity)).toBe('paused');
  const paused=await page.evaluate(()=>(window as any).__idleDraws);
  await page.evaluate(async()=>{
    const element=(window as any).__idleCanvas as HTMLCanvasElement,extension=element.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const event=(name:string)=>new Promise<void>(resolve=>element.addEventListener(name,()=>resolve(),{once:true}));const lost=event('webglcontextlost');extension.loseContext();await lost;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const restored=event('webglcontextrestored');extension.restoreContext();await restored;
  });
  await page.waitForTimeout(400);expect(await page.evaluate(()=>(window as any).__idleDraws)).toBe(paused);
  await chooseTool(page,'Level editor');await expect.poll(()=>page.evaluate(()=>(window as any).__idleDraws)).toBeGreaterThan(paused);expect(await canvas.evaluate(element=>element===(window as any).__idleCanvas)).toBe(true);


});

test('maps retain independent tag views, tool profiles and last workspace; a late load respects navigation',async({page})=>{
  await mockDesktop(page);await openFixture(page);const search=(await pagedControl(page,'textbox','Search tags'));await search.fill('test');await (await pagedControl(page,'combobox','Filter tag class')).selectOption('weap');
  await openDrawer(page,'Project setup');await page.locator('.gs-map-tools>summary').click();await page.locator('.gs-map-tools .gs-build-targets>summary').click();await page.locator('.gs-map-tools').getByRole('button',{name:'Add runtime target',exact:true}).click();const aFields=page.getByRole('region',{name:'Project setup panel',exact:true}).locator('.gs-map-tools fieldset').getByRole('textbox',{includeHidden:true});for(const [index,value]of ['Map A kit','C:/MapA/HCEEK','C:/MapA/tags'].entries()){await revealPagedControl(aFields.nth(index));await aFields.nth(index).fill(value);await aFields.nth(index).press('Tab');}
  await chooseTool(page,"Map library");await page.evaluate(()=>(window as any).__sparkMock.delayOpen=600);await page.locator('.map-card').filter({hasText:'Synthetic candidate'}).click();await chooseTool(page,"Features & workflows");await expect(page.getByRole('tab',{name:/Synthetic candidate/})).toBeVisible();await expect(page.getByRole('heading',{name:'What can Spark do?',exact:true})).toBeVisible();await expect(page.locator('.gs-map-tools')).toContainText('default tools');
  await chooseTool(page,"Tag editor");await expect(search).toHaveValue('');await search.fill('candidate');
  await page.getByRole('tab',{name:/Synthetic baseline/}).click();await expect(search).toHaveValue('test');await expect((await pagedControl(page,'combobox','Filter tag class'))).toHaveValue('weap');await expect(page.locator('.gs-map-tools fieldset').getByRole('textbox',{includeHidden:true}).nth(0)).toHaveValue('Map A kit');await expect(page.locator('.gs-map-tools fieldset').getByRole('textbox',{includeHidden:true}).nth(2)).toHaveValue('C:/MapA/tags');
  await chooseTool(page,"Level editor");await page.getByRole('tab',{name:/Synthetic candidate/}).click();await expect(search).toHaveValue('candidate');await page.getByRole('tab',{name:/Synthetic baseline/}).click();await expect((await pagedControl(page,'combobox','Editing target'))).toBeVisible();
});
test('a late map load cannot overwrite navigation away and back to its starting workspace',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,'Map library');
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='open_project'&&args.id==='b')await new Promise<void>(resolve=>{w.releaseDelayedMap=resolve;});
      return invoke(command,args);
    };
  });
  await page.locator('.map-card[data-project-id="b"]').click();await expect(page.locator('.busy-indicator')).toBeVisible();
  await chooseTool(page,'Features & workflows');await chooseTool(page,'Map library');
  await page.evaluate(()=>(window as any).releaseDelayedMap());
  await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toBeVisible();
  await expect(page.locator('.busy-indicator')).toBeHidden();await expect(page.locator('.library-page')).toBeVisible();
});
test('settings Browse survives a bootstrap refresh without erasing other drafts', async ({ page }) => {
  await mockDesktop(page);
  await chooseTool(page,"Settings & tools");
  await page.getByRole('tab',{name:'Preferences',exact:true}).click();
  const inbox=page.getByRole('checkbox',{name:'Watch shared MCC Inbox',exact:false,includeHidden:true});await revealPagedControl(inbox);await inbox.uncheck();
  await (await pagedControl(page,'textbox','Halo Textures and shared sounds'))
    .fill('C:/synthetic/resources');
  const browse=page.locator('.setting-row').filter({has:page.getByText('Steam installation',{exact:true})}).getByRole('button',{name:'Browse',includeHidden:true});await revealPagedControl(browse);await browse.click();
  await expect(page.getByRole('textbox', { name: 'Steam installation' })).toHaveValue(
    'C:/synthetic/selected',
  );
  await expect((await pagedControl(page,'textbox','Halo Textures and shared sounds'))).toHaveValue(
    'C:/synthetic/resources',
  );
  await (await pagedControl(page,'button','Apply preferences')).first().click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).__sparkMock.calls.filter((call: any) => call.command === 'save_settings').length,
      ),
    )
    .toBe(1);
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.find((call:any)=>call.command==='save_settings').args.settings.watchSharedMccInbox)).toBe(false);
});
test('comparison renders semantic values and warns about undecoded payloads', async ({ page }) => {
  await mockDesktop(page);
  await chooseTool(page,"Compare variants");
  const changed = page.locator('.difference-row').filter({ hasText: 'Velocity' });
  await expect(changed).toContainText('10');
  await expect(changed).toContainText('25');
  await openDrawer(page,'Comparison info');
  await page.getByText('Comparison coverage and limits',{exact:true}).click();
  await expect(
    page.getByText('Unchanged tag names are not proof of identical asset data.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', {name:'Close Comparison info', exact:true}).click();
  await page.getByRole('group', { name: 'Difference status', exact: true }).getByRole('button', { name: /^Unknown/ }).click();
  await expect(page.locator('.difference-row')).toHaveCount(1);
  await expect(page.locator('.difference-row')).toContainText('BSP mesh');
});

test('compact comparison scrolls all rows and preserves filters and full values', async ({page}, testInfo) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const projects=(window as any).__sparkMock.projects;
    for (const [id,delta] of [['a',0],['b',1000]] as const) {
      const field=projects[id].inspection.tags[0].fields[0];
      projects[id].inspection.tags[0].fields=Array.from({length:180},(_,i)=>({...field,key:`field-${i}`,label:`Tuning value ${String(i).padStart(3,'0')}`,value:i+delta}));
    }
  });
  const originals=await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects));
  await page.setViewportSize({width:1920,height:1080});
  await chooseTool(page,'Compare variants');
  const rows=page.locator('.difference-row'), list=page.locator('.difference-list');
  await expect(rows).toHaveCount(180);
  await expect.poll(()=>list.evaluate(e=>e.scrollHeight-e.clientHeight)).toBeGreaterThan(0);
  const largeRows=await rows.count();
  await page.screenshot({path:testInfo.outputPath('compare-1920.png')});
  await rows.last().locator('summary').click();
  await expect(rows.last()).toHaveAttribute('open','');
  await expect.poll(()=>list.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByRole('navigation',{name:'Difference pages',exact:true})).toHaveCount(0);
  await chooseTool(page,'Features & workflows');await chooseTool(page,'Compare variants');
  await expect(rows).toHaveCount(180);
  await page.getByRole('textbox',{name:'Search differences',exact:true}).fill('Tuning value 042');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toHaveAttribute('open','');
  await rows.first().locator('summary').focus();await page.keyboard.press('Enter');
  await expect(rows.first().locator('.difference-values')).toBeVisible();
  await expect(rows.first().locator('.difference-values')).toContainText('1042');
  await openDrawer(page,'Comparison info');
  const info=page.getByRole('region',{name:'Comparison info panel',exact:true});
  await info.locator('.compare-source-details > summary').click();
  await expect(info.locator('.compare-identities code').first()).toHaveText('a'.repeat(64));
  await info.getByText('Comparison coverage and limits',{exact:true}).click();
  await expect(info.getByText('Bitmap / sound / model / animation payloads')).toBeVisible();
  await page.getByRole('button',{name:'Close Comparison info',exact:true}).click();
  await page.getByRole('textbox',{name:'Search differences',exact:true}).fill('');
  await page.setViewportSize({width:800,height:600});
  await expect(rows).toHaveCount(180);
  await expect.poll(()=>list.evaluate(e=>e.scrollHeight-e.clientHeight)).toBeGreaterThan(0);
  expect(await page.locator('.compare-page').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('compare-800.png')});
  await testInfo.attach('comparison-layout', {contentType:'application/json',body:Buffer.from(JSON.stringify({largeRows,smallRows:await rows.count(),smallList:await list.evaluate(e=>({height:e.clientHeight,content:e.scrollHeight})),syntheticIpc:true}))});
  expect(await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects))).toBe(originals);
});
test('cancelled descriptor export has no success notice and all readiness failures are visible', async ({
  page,
}) => {
  await mockDesktop(page);
  await openFixture(page);
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await page.getByRole('button', { name: 'Export .gsproject' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).__sparkMock.calls.filter((call: any) => call.command === 'export_project').length,
      ),
    )
    .toBe(1);
  await expect(page.getByText('Project descriptor exported.', { exact: false })).toHaveCount(0);
  await chooseTool(page,"Build & playtest");
  await page.locator('.compatibility>summary').click();
  await expect(page.getByText('Compatibility check: Error: Synthetic compatibility error')).toBeVisible();
  await expect(page.getByText('Launch readiness: Error: Synthetic readiness error')).toBeVisible();
  await expect(page.getByText('Metadata template: Error: Synthetic template error')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Install local package', exact: true })).toBeDisabled();
});
test('close guard commits focused fields with paint suspended and stays open after a save failure', async ({ page }) => {
  await mockDesktop(page);
  await openFixture(page);
  await page.getByRole('spinbutton', { name: 'Velocity' }).fill('44');
  const closeReview = page.getByRole('dialog', { name: 'Save changes before closing?', exact: true });
  const resume=await holdWindowFrames(page);
  try{
    await page.evaluate(() => {
      (window as any).__sparkMock.failSave = true;
      void (window as any).__sparkMock.emit('tauri://close-requested');
    });
    await expect(closeReview).toBeVisible({timeout:2500});
  }finally{await resume();}
  await closeReview.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('window remains open');
  expect(
    await page.evaluate(() =>
      (window as any).__sparkMock.calls.some((call: any) => call.command === 'close_application'),
    ),
  ).toBe(false);
  await page.evaluate(() => {
    (window as any).__sparkMock.failSave = false;
    void (window as any).__sparkMock.emit('tauri://close-requested');
  });
  await closeReview.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.saved?.tagEdits?.[0]?.value)).toBe(44);
  expect(await page.evaluate(() => (window as any).__sparkMock.saved.tagEdits)).toEqual([
    { tagId: 1, fieldKey: 'velocity', value: 44 },
  ]);
  expect(
    await page.evaluate(
      () =>
        (window as any).__sparkMock.calls.filter((call: any) => call.command === 'close_application').length,
    ),
  ).toBe(1);
});
test('BSP connection drafts survive tool switches and applied connections undo per map',async({page})=>{
  await mockDesktop(page);await openFixture(page);await chooseTool(page,"Level editor");if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();await (await constructionControl(page,'button','Plan connected tunnel')).click();const width=await constructionControl(page,'spinbutton','Tunnel width');await revealPagedControl(width);await width.fill('4');await revealPagedControl(width);await width.press('Tab');await chooseTool(page,"Features & workflows");await chooseTool(page,"Level editor");await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('spinbutton',{name:'Tunnel width',exact:true,includeHidden:true})).toHaveValue('4');await (await constructionControl(page,'button','Apply connection')).click();await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('button',{name:'Remove connection',exact:true,includeHidden:true})).toBeEnabled();await page.keyboard.press('Control+z');await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('button',{name:'Remove connection',exact:true,includeHidden:true})).toHaveCount(0);await page.keyboard.press('Control+Shift+z');await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('button',{name:'Remove connection',exact:true,includeHidden:true})).toBeEnabled();await (await constructionControl(page,'button','Preview joined seam & clearance')).click();await expect(page.locator('.bsp-assembly:visible')).toContainText('42 points');expect(await page.evaluate(()=>(window as any).__sparkMock.staged.bspAssembly.tunnelWidth)).toBe(4);
  await chooseTool(page,"Map library");await page.locator('.map-card').filter({hasText:'Synthetic candidate'}).click();await chooseTool(page,"Level editor");if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('button',{name:'Remove connection',exact:true,includeHidden:true})).toHaveCount(0);await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('spinbutton',{name:'Tunnel width',exact:true,includeHidden:true})).toHaveValue('4');
});
test('donor scenery participates in undo and changing a BSP transform clears stale clearance', async ({ page }) => {
  await mockDesktop(page);
  await openFixture(page);
  await chooseTool(page,"Level editor");
  if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  const scenery = page.getByRole('checkbox',{name:'Include donor scenery',exact:true,includeHidden:true});
  await expect(scenery).not.toBeChecked();
  await revealPagedControl(scenery);await scenery.check();
  await (await constructionControl(page,'button','Apply connection')).click();
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  await expect(page.locator('.bsp-assembly:visible')).toContainText('3 donor scenery placements');
  const checked = page.locator('.bsp-assembly:visible').getByText(/Source clearance checked at/);
  await (await constructionControl(page,'spinbutton','BSP section yaw')).fill('90');
  await (await constructionControl(page,'spinbutton','BSP section yaw')).press('Tab');
  await expect(checked).toHaveCount(0);
  await (await constructionControl(page,'button','Preview draft & triangles')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  await expect(checked).toBeVisible();
  await (await constructionControl(page,'spinbutton','Section position X')).fill('21');
  await (await constructionControl(page,'spinbutton','Section position X')).press('Tab');
  await expect(checked).toHaveCount(0);
  await revealPagedControl(scenery);await scenery.uncheck();
  await (await constructionControl(page,'button','Preview draft & triangles')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await page.keyboard.press('Control+z');
  await expect(scenery).toBeChecked();
  await page.evaluate(() => { (window as any).__sparkMock.deferBspPreview = true; });
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  await page.waitForFunction(() => !!(window as any).__sparkMock.finishBspPreview);
  await (await constructionControl(page,'spinbutton','Section position X')).fill('22');
  await (await constructionControl(page,'spinbutton','Section position X')).press('Tab');
  await page.evaluate(() => {
    (window as any).__sparkMock.deferBspPreview = false;
    (window as any).__sparkMock.finishBspPreview();
  });
  await expect(checked).toHaveCount(0);
  await (await constructionControl(page,'button','Preview draft & triangles')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await page.evaluate(() => { (window as any).__sparkMock.deferBspPreview = true; });
  await page.evaluate(() => { delete (window as any).__sparkMock.finishBspPreview; });
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  await page.waitForFunction(() => !!(window as any).__sparkMock.finishBspPreview);
  await (await constructionControl(page,'spinbutton','Section position X')).fill('23');
  await (await constructionControl(page,'spinbutton','Section position X')).press('Tab');
  await page.evaluate(() => (window as any).__sparkMock.finishBspPreview(false));
  await expect(page.getByRole('button',{name:'Apply connection',exact:true,includeHidden:true})).toBeDisabled();
  await expect(page.locator('.bsp-assembly:visible').getByRole('alert')).toHaveCount(0);
});
test('BSP donor choices do not silently replace a draft and entrance rotation preserves its mouth', async ({ page }) => {
  await mockDesktop(page);
  await openFixture(page);
  await chooseTool(page,"Level editor");
  if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  const width = await constructionControl(page,'spinbutton','Tunnel width');
  await revealPagedControl(width);await width.fill('4'); await revealPagedControl(width);await width.press('Tab');
  await (await constructionControl(page,'button','Apply connection')).click();
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  await expect(page.locator('.bsp-workflow li').filter({hasText:'2 · Preview'})).toHaveAttribute('data-done','true');
  await (await constructionControl(page,'combobox','BSP donor map')).selectOption('c');
  await expect(page.locator('.bsp-selection-warning')).toContainText('This draft connects Synthetic candidate');
  await expect(page.getByRole('button',{name:'Preview joined seam & clearance',exact:true,includeHidden:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Build & playtest connection',exact:true,includeHidden:true})).toBeDisabled();
  await (await constructionControl(page,'button','Return to current draft')).click();
  await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('combobox',{name:'BSP donor map',exact:true,includeHidden:true})).toHaveValue('b');
  await expect(width).toHaveValue('4');
  const mouth = await constructionControl(page,'spinbutton','Imported floor X');
  await mouth.fill('25'); await mouth.press('Tab');
  await (await constructionControl(page,'checkbox','Rotate around tunnel entrance')).check();
  const yaw = await constructionControl(page,'spinbutton','BSP section yaw');
  await yaw.fill('90'); await yaw.press('Tab');
  await expect(mouth).toHaveValue('25');
  await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('spinbutton',{name:'Imported floor Y',exact:true,includeHidden:true})).toHaveValue('0');
  await expect(page.getByRole('spinbutton',{name:'Section position X',exact:true,includeHidden:true})).toHaveValue('25');
  await expect(page.getByRole('region',{name:'Construction panel',exact:true}).getByRole('spinbutton',{name:'Section position Y',exact:true,includeHidden:true})).toHaveValue('-5');
  await (await constructionControl(page,'button','Reset draft to applied connection')).click();
  await expect(yaw).toHaveValue('0');
  await expect(mouth).toHaveValue('20');
  await expect(width).toHaveValue('4');
  await (await constructionControl(page,'combobox','BSP donor map')).selectOption('c');
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await expect(page.locator('.bsp-draft-heading')).toContainText('Synthetic third donor');
  await (await constructionControl(page,'button','Preview draft & triangles')).click();
  await expect(page.getByRole('button',{name:'Apply connection',exact:true,includeHidden:true})).toBeEnabled();
  expect(await page.evaluate(() => (window as any).__sparkMock.staged.bspAssembly.donorProjectId)).toBe('b');
});

test('legacy connection identities preserve an unapplied draft after upgrading', async ({ page }) => {
  await mockDesktop(page); await openFixture(page);
  await chooseTool(page,"Level editor");
  if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await (await constructionControl(page,'button','Preview joined seam & clearance')).click();
  const width = await constructionControl(page,'spinbutton','Tunnel width');
  await revealPagedControl(width);await width.fill('6'); await revealPagedControl(width);await width.press('Tab');
  await page.evaluate(() => {
    const saved = (window as any).__sparkMock.staged.bspAssembly;
    const key = 'guilty-spark-map-session-v1:a';
    const state = JSON.parse(localStorage.getItem(key)!);
    state['bsp.applied'] = JSON.stringify(saved);
    localStorage.setItem(key, JSON.stringify(state));
    localStorage.setItem('spark-test-applied-bsp', JSON.stringify(saved));
  });
  await page.reload();
  await chooseTool(page,"Map library");
  await openFixture(page);
  await chooseTool(page,"Level editor");
  await expect(width).toHaveValue('6');
  await expect(page.getByRole('button',{name:'Apply connection',exact:true,includeHidden:true})).toBeEnabled();
});

test('a delayed BSP plan cannot resurrect a draft after leaving the workspace', async ({ page }) => {
  await mockDesktop(page); await openFixture(page);
  await chooseTool(page,"Level editor");
  if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();
  await page.evaluate(() => { (window as any).__sparkMock.deferBspPlan = true; });
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await page.waitForFunction(() => !!(window as any).__sparkMock.finishBspPlan);
  await chooseTool(page,"Features & workflows");
  await expect(page.getByRole('heading', { name: 'What can Spark do?', exact: true })).toBeVisible();
  await page.evaluate(() => (window as any).__sparkMock.finishBspPlan());
  await chooseTool(page,"Level editor");
  await expect(page.locator('.bsp-draft-heading')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Plan connected tunnel',exact:true,includeHidden:true})).toBeEnabled();
});

test('a delayed replacement plan cannot overwrite edits made while it runs', async ({ page }) => {
  await mockDesktop(page); await openFixture(page);
  await chooseTool(page,"Level editor");
  if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await revealPagedControl(page.locator('.bsp-assembly:visible>summary'));await page.locator('.bsp-assembly:visible>summary').click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await page.evaluate(() => { (window as any).__sparkMock.deferBspPlan = true; });
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await page.waitForFunction(() => !!(window as any).__sparkMock.finishBspPlan);
  const width = await constructionControl(page,'spinbutton','Tunnel width');
  await revealPagedControl(width);await width.fill('5'); await revealPagedControl(width);await width.press('Tab');
  await page.evaluate(() => (window as any).__sparkMock.finishBspPlan());
  await expect(page.getByRole('button',{name:'Plan connected tunnel',exact:true,includeHidden:true})).toBeEnabled();
  await expect(width).toHaveValue('5');
});

test('friends preflight surfaces blocked proof without a network success claim', async ({ page }) => {
  await mockDesktop(page);
  await openFixture(page);
  await chooseTool(page,"Online");
  await (await pagedControl(page,'button','Runtime adapters')).click();
  await expect((await pagedControl(page,'button','Open Steam launch selector'))).toBeDisabled();
  await (await pagedControl(page,'button','Friends preflight')).click();
  await (await pagedControl(page,'button','Create manifest')).click();
  await (await pagedControl(page,'button','Import peer manifest')).click();
  await (await pagedControl(page,'button','Compare manifests')).click();
  await expect(page.getByRole('heading', { name: 'Preflight blocked', exact: true })).toBeVisible();
  await expect(page.getByText('Scope: manifest comparison only. Gameplay verified: no.')).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__sparkMock.calls.some(
        (call: any) =>
          /launch|install_package|initialize_mcc/.test(call.command) && !['launch_readiness','prepare_launch_voice','play_launch_voice','stop_launch_voice','launch_voice_status'].includes(call.command),
      ),
    ),
  ).toBe(false);
});

async function retainedLiveFixture(page: Page) {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    const state = w.__cleanup = { present: true, token: 'old-synthetic-connection', calls: [] as string[], defer: false, pending: false, fail: false, finish: null as null | (() => void) };
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'live_mcc_sample') throw Error('Synthetic map changed; snapshot unavailable');
      if (command === 'live_mcc_cleanup_status') return {hasSession: state.present, sessionToken: state.present ? state.token : null, pending: state.present ? ['camera', 'shared sizes'] : [], detail: 'Synthetic retained camera and size journals; source cache unchanged.'};
      if (command === 'live_mcc_disconnect') {
        state.calls.push(args.expectedSession);
        if (args.expectedSession !== state.token) throw Error('The live session changed in another Spark window. Refresh before releasing it.');
        if (state.defer) { state.pending = true; await new Promise<void>(resolve => { state.finish = resolve; }); state.pending = false; }
        if (state.fail) throw Error('Synthetic cleanup could not verify the target; journals retained for retry.');
        state.present = false;
        return {outcome:'retired',retiredTarget:'mapChanged',detail:'Disconnected. Obsolete records retired. No old values were written into the replacement session.'};
      }
      return original(command, args);
    };
  });
  await chooseTool(page, 'Level editor');
  await (await pagedControl(page,'button','Connect to a running Halo game')).click();
  await (await pagedControl(page,'combobox','Editing target')).selectOption('live');
  await openDrawer(page,'Game connection');
  await expect(page.getByRole('region', {name:'Previous live session',exact:true})).toBeVisible();
}

test('unavailable snapshots retain reachable cleanup and an honest retirement receipt', async ({page}) => {
  await retainedLiveFixture(page);
  const recovery = page.getByRole('region', {name:'Previous live session',exact:true});
  await page.getByRole('checkbox', {name:'I launched MCC using Anti-Cheat Disabled in Steam'}).check();
  const connect = page.getByRole('button', {name:'Connect current Halo 1 session',exact:true});
  await expect(connect).toBeEnabled();
  await page.evaluate(() => {(window as any).__cleanup.defer = true;});
  await recovery.getByRole('button', {name:'Release previous live session',exact:true}).click();
  await expect.poll(() => page.evaluate(() => (window as any).__cleanup.pending)).toBe(true);
  await expect(connect).toBeDisabled();
  await page.evaluate(() => {(window as any).__cleanup.finish();});
  await expect(page.getByText('Disconnected. Obsolete records retired. No old values were written into the replacement session.', {exact:true})).toBeVisible();
  await expect(recovery).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__cleanup.calls)).toEqual(['old-synthetic-connection']);
  await expect(page.getByText('Disconnected. Original vehicle physics restored.', {exact:true})).toHaveCount(0);
});

test('unacknowledged thread release stays visible and retries with the original connection', async ({page}) => {
  await retainedLiveFixture(page);
  await page.evaluate(() => {
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__cleanup.fail=true;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      const result=await original(command,args);
      if(command==='live_mcc_cleanup_status'&&result.hasSession)return {...result,pending:['thread release'],threadRelease:{pendingThreads:1,issue:'Synthetic resume not acknowledged'},detail:'Synthetic owned thread increment retained; new edits blocked.'};
      return result;
    };
  });
  const recovery=page.getByRole('region',{name:'Previous live session',exact:true});
  await recovery.getByRole('button',{name:'Check previous session',exact:true}).click();
  await expect(recovery).toContainText('1 recorded thread release remains');
  expect(await page.evaluate(()=>(window as any).__cleanup.calls)).toEqual([]);
  await recovery.getByRole('button',{name:'Retry thread release & cleanup',exact:true}).click();
  await expect(recovery).toContainText('journals retained for retry');
  await expect(recovery.getByRole('button',{name:'Retry thread release & cleanup',exact:true})).toBeEnabled();
  await page.evaluate(()=>{(window as any).__cleanup.fail=false;});
  await recovery.getByRole('button',{name:'Retry thread release & cleanup',exact:true}).click();await expect(recovery).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).__cleanup.calls)).toEqual(['old-synthetic-connection','old-synthetic-connection']);
});

test('connected thread-release faults disable object, sprint and camera writes while disconnect remains usable',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
    const state=w.__threadRelease={connected:false,fail:true,calls:[] as string[],reads:0};
    const object={datum:12,tagDatum:7,kind:0,scale:1,tagPath:'synthetic/biped',position:[1,2,3],velocity:[0,0,0],forward:[1,0,0],up:[0,0,1],parentDatum:4294967295,player:true};
    const status=()=>({pid:3,sessionToken:'synthetic-thread-connection',cleanupPending:true,threadRelease:{pendingThreads:1,issue:'Synthetic thread resume not acknowledged'},activeVehiclePhysics:false,activeSharedScales:false,scaleKeeperError:null,snapshot:{profile:'synthetic',identity:{scenario:'test/map',checksum:123,tagCount:1,scenarioDatum:7},objects:[object]},detail:'Synthetic pending-release contract'});
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='live_mcc_connect'){state.connected=true;return status();}
      if(command==='live_mcc_sample'){if(!state.connected)throw Error('No synthetic live session');return status();}
      if(command==='live_mcc_sprint_status'){state.reads++;return {enabled:false,sprinting:false,restorePending:false,config:{hotkey:'ShiftLeft',multiplier:1.75},observed:{playerDatum:12,multiplier:1,canSprint:true,reason:'Synthetic'},error:null,detail:'Synthetic'};}
      if(command==='live_mcc_camera_status'){state.reads++;return {enabled:false,active:false,restorePending:false,config:{back:.4,right:.3,up:.15},shortcut:{enabled:false,key:'F6'},observed:{available:true,reason:'Synthetic',weaponThirdPerson:false,trackCount:1},error:null,detail:'Synthetic'};}
      if(command==='live_mcc_disconnect'){state.calls.push(args.expectedSession);if(state.fail)throw Error('Synthetic thread release still incomplete');state.connected=false;return {outcome:'restored',retiredTarget:null,detail:'Synthetic owned thread release acknowledged and temporary data restored.'};}
      return original(command,args);
    };
  });
  await chooseTool(page,'Level editor');await (await pagedControl(page,'button','Connect to a running Halo game')).click();await (await pagedControl(page,'combobox','Editing target')).selectOption('live');await openDrawer(page,'Game connection');
  await page.getByRole('checkbox',{name:'I launched MCC using Anti-Cheat Disabled in Steam'}).check();await (await pagedControl(page,'button','Connect current Halo 1 session')).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__threadRelease.reads)).toBeGreaterThanOrEqual(2);
  await expect((await pagedControl(page,'button','Toggle in-game third person'))).toBeDisabled();
  await page.locator('.native-sprint-controls>summary').click();await expect((await pagedControl(page,'button','Enable native sprint'))).toBeDisabled();
  await (await pagedControl(page,'combobox','Live Halo object')).selectOption('12');await expect((await pagedControl(page,'button','Apply live object position'))).toBeDisabled();
  await openStudioMenu(page);await (await pagedControl(page,'combobox','Active Halo runtime')).selectOption('openCe');
  await expect(page.getByText('This connection remains bound to MCC.',{exact:false})).toBeVisible();
  const release=(await pagedControl(page,'button','Retry thread release & disconnect'));await release.click();await expect(page.getByText('Synthetic thread release still incomplete',{exact:false})).toBeVisible();await expect(release).toBeEnabled();
  await page.evaluate(()=>{(window as any).__threadRelease.fail=false;});await release.click();await expect(page.getByText('Synthetic owned thread release acknowledged and temporary data restored.',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__threadRelease.calls)).toEqual(['synthetic-thread-connection','synthetic-thread-connection']);
});

test('selecting a non-MCC game never enables the MCC connect operation',async({page})=>{
  await mockDesktop(page);
  await chooseTool(page,'Level editor');
  await page.getByRole('button',{name:'Connect to a running Halo game',exact:true}).click();
  await page.getByRole('combobox',{name:'Editing target',exact:true}).selectOption('live');
  await openDrawer(page,'Game connection');
  const consent=page.getByRole('checkbox',{name:'I launched MCC using Anti-Cheat Disabled in Steam',exact:true});
  await consent.check();
  const connect=page.getByRole('button',{name:'Connect current Halo 1 session',exact:true});
  await expect(connect).toBeEnabled();
  for(const runtime of ['haloCustomEdition','openCe','chupathingyCe']){
    await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption(runtime);
    await expect(connect).toHaveCount(0);await expect(consent).toHaveCount(0);
    if(runtime==='chupathingyCe')await expect(page.getByRole('button',{name:'Live Rebuild',exact:true})).toHaveCount(1);
    await expect(page.getByText('This runtime has no validated Spark Live Link write adapter.',{exact:false})).toBeVisible();
  }
  await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('mccSteam');
  await expect(connect).toBeEnabled();
});

test('competing live connections and uncertain cleanup preserve retry and the new identity', async ({page}) => {
  await retainedLiveFixture(page);
  const recovery = page.getByRole('region', {name:'Previous live session',exact:true});
  await page.evaluate(() => {(window as any).__cleanup.token = 'new-synthetic-connection';});
  await recovery.getByRole('button', {name:'Release previous live session',exact:true}).click();
  await expect(recovery).toContainText('The live session changed in another Spark window');
  expect(await page.evaluate(() => (window as any).__cleanup.present)).toBe(true);
  await page.evaluate(() => {(window as any).__cleanup.fail = true;});
  await recovery.getByRole('button', {name:'Release previous live session',exact:true}).click();
  await expect(recovery).toContainText('journals retained for retry');
  expect(await page.evaluate(() => (window as any).__cleanup.present)).toBe(true);
  await page.evaluate(() => {(window as any).__cleanup.fail = false;});
  await recovery.getByRole('button', {name:'Release previous live session',exact:true}).click();
  await expect(recovery).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__cleanup.calls)).toEqual(['old-synthetic-connection','new-synthetic-connection','new-synthetic-connection']);
});

test('a late old-session receipt cannot populate new live undo or replay its queued undo', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w=window as any, original=w.__TAURI_INTERNALS__.invoke;
    const object={datum:12,tagDatum:7,kind:0,scale:1,tagPath:'synthetic/biped',position:[1,2,3],velocity:[0,0,0],forward:[1,0,0],up:[0,0,1],parentDatum:4294967295,player:true};
    const state=w.__lateLive={connected:false,token:'original-connection',object,pending:false,calls:[] as string[],finish:null as null|(()=>void)};
    const status=()=>structuredClone({pid:3,sessionToken:state.token,activeVehiclePhysics:false,activeSharedScales:false,scaleKeeperError:null,snapshot:{profile:'synthetic',identity:{scenario:'same/map',checksum:123,tagCount:1,scenarioDatum:7},objects:[object]},detail:'Synthetic late receipt contract'});
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='live_mcc_connect'){state.connected=true;return status();}
      if(command==='live_mcc_sample'){if(!state.connected)throw Error('No synthetic session');return status();}
      if(command==='live_mcc_move_object'){
        state.calls.push(args.expectedSession);const acknowledged=[...args.operation.position];object.position=acknowledged;state.pending=true;
        await new Promise<void>(resolve=>{state.finish=resolve;});state.pending=false;
        return [{datum:12,applied:true,observedPosition:acknowledged,message:'Old synthetic operation acknowledged'}];
      }
      return original(command,args);
    };
  });
  await chooseTool(page,'Level editor');await page.getByRole('button',{name:'Connect to a running Halo game',exact:true}).click();
  await page.getByRole('combobox',{name:'Editing target',exact:true}).selectOption('live');await openDrawer(page,'Game connection');
  await page.getByRole('checkbox',{name:'I launched MCC using Anti-Cheat Disabled in Steam'}).check();await page.getByRole('button',{name:'Connect current Halo 1 session',exact:true}).click();
  await page.getByRole('combobox',{name:'Live Halo object',exact:true}).selectOption('12');
  const x=page.getByRole('spinbutton',{name:'Live position X',exact:true});await x.fill('4');await x.press('Tab');
  await page.getByRole('button',{name:'Apply live object position',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__lateLive.pending)).toBe(true);await page.keyboard.press('Control+z');
  await page.evaluate(()=>{const s=(window as any).__lateLive;s.token='replacement-connection';s.object.position=[100,2,3];s.finish();});
  await expect(page.getByText('Live connection changed after the edit. Its history was not carried into the new session.',{exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Undo live edit (Ctrl+Z)',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Redo live edit (Ctrl+Y)',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).__lateLive.calls)).toEqual(['original-connection']);
  expect(await page.evaluate(()=>(window as any).__lateLive.object.position)).toEqual([100,2,3]);
});


test('Transfer assets remains in Tools without a duplicate titlebar button and can reopen safely',async({page})=>{
 await mockDesktop(page);await openFixture(page);await expect(page.locator('#gs-window-header').getByRole('button',{name:'Transfer assets',exact:true})).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Transfer assets panel',exact:true})).toBeHidden();
 await openDrawer(page,'Transfer assets');const panel=page.getByRole('region',{name:'Transfer assets panel',exact:true});await expect(panel).toBeVisible();await expect(panel.getByRole('heading',{name:'Transfer assets into Synthetic baseline',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Close Transfer assets',exact:true}).click();await expect(panel).toBeHidden();await openDrawer(page,'Transfer assets');await expect(panel).toBeVisible();
 const writes=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='save_project'||c.command==='commit_workspace_history'));
 expect(writes.filter((c:any)=>c.command==='save_project')).toHaveLength(0);expect(writes.every((c:any)=>c.args.head.dirty===false&&c.args.head.past.length===0&&c.args.head.future.length===0)).toBe(true);
});


test('keyboard navigation switches maps without losing edits, exposes tab actions and closes through the save guard',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('24');await velocity.press('Tab');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Control+PageUp');await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');await expect(velocity).toHaveValue('24');
 await page.keyboard.press('Control+Tab');await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Control+Shift+Tab');const tab=page.getByRole('tab',{name:'Synthetic baseline',exact:true});await expect(tab).toHaveAttribute('aria-selected','true');await expect(tab).toBeFocused();
 await page.keyboard.press('Shift+F10');const actions=page.getByRole('menu',{name:'Map tab actions',exact:true});await expect(actions).toBeVisible();await expect(actions.getByRole('menuitem',{name:'Pin tab',exact:true})).toBeFocused();
 await page.keyboard.press('End');await expect(actions.getByRole('menuitem',{name:'Close map',exact:true})).toBeFocused();await page.keyboard.press('Escape');await expect(actions).toHaveCount(0);await expect(tab).toBeFocused();
 await page.keyboard.press('Control+w');const prompt=page.getByRole('dialog',{name:'Save changes before closing?',exact:true});await expect(prompt).toBeVisible();await expect(prompt.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
 await page.keyboard.press('Control+Tab');await expect(tab).toHaveAttribute('aria-selected','true');await page.keyboard.press('Escape');await expect(prompt).toHaveCount(0);await expect(velocity).toHaveValue('24');
 await velocity.focus();await page.keyboard.press('Control+z');await expect(velocity).toHaveValue('10');await page.keyboard.press('Control+y');await expect(velocity).toHaveValue('24');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits?.[0]?.value)).toBe(24);
 await page.keyboard.press('Control+w');await expect(tab).toHaveCount(0);await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
});

test('keyboard navigation opens Help and cycles visible work areas while retaining text-field and modal ownership',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{document.body.tabIndex=-1;document.body.focus();});await page.keyboard.press('Shift+F6');expect(await page.evaluate(()=>!!document.activeElement?.closest('.runtime-dock'))).toBe(true);await page.keyboard.press('F6');expect(await page.evaluate(()=>!!document.activeElement?.closest('#gs-window-header'))).toBe(true);
 const field=page.getByRole('spinbutton',{name:'Velocity',exact:true});await field.focus();await page.keyboard.press('F1');
 const help=page.getByRole('dialog',{name:'A familiar spark of possibility.',exact:true});await expect(help).toBeVisible();await expect(help).toContainText('F6 / Shift + F6');
 const focus=page.getByRole('button',{name:'Close help',exact:true});await expect(focus).toBeFocused();await page.keyboard.press('Shift+Tab');await expect(help.getByRole('button',{name:'Back to the workbench',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(focus).toBeFocused();
 await page.keyboard.press('F6');await expect(focus).toBeFocused();await page.keyboard.press('Escape');await expect(help).toHaveCount(0);await expect(field).toBeFocused();
 await openDrawer(page,'Changes');await page.keyboard.press('Escape'); // dismiss only an open menu if one remains
 await openDrawer(page,'Changes');await field.focus();
 const seen=new Set<string>();for(let i=0;i<5;i++){await page.keyboard.press('F6');seen.add(await page.evaluate(()=>document.activeElement?.closest('#gs-window-header,.gs-workspace-panel,.runtime-dock,main.main-content')?.getAttribute('class')??''));}
 expect([...seen].some(value=>value.includes('app-header'))).toBe(true);expect([...seen].some(value=>value.includes('runtime-dock'))).toBe(true);expect([...seen].some(value=>value.includes('gs-workspace-panel'))).toBe(true);
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).focus();await page.keyboard.press('F6');await expect(field).toBeFocused();
 const search=page.getByRole('textbox',{name:'Search tags',exact:true});await search.fill('test');await search.focus();await page.keyboard.press('Home');expect(await search.evaluate((input:HTMLInputElement)=>input.selectionStart)).toBe(0);await page.keyboard.press('End');expect(await search.evaluate((input:HTMLInputElement)=>input.selectionStart)).toBe(4);await expect(search).toHaveValue('test');
});

test('keyboard navigation uses workspace initials and arrow keys in existing Tools and section tabs',async({page})=>{
 await mockDesktop(page);await openFixture(page);const orb=page.getByRole('button',{name:'Toggle workspace navigation',exact:true});
 await orb.focus();await page.keyboard.press('ArrowDown');await expect(orb).toHaveAttribute('aria-expanded','true');await expect(page.locator('#gs-workspace-navigation [aria-current="page"]')).toBeFocused();
 await page.keyboard.type('set');await expect(page.locator('#gs-workspace-navigation').getByRole('button',{name:'Settings & tools',exact:true})).toBeFocused();await page.keyboard.press('Enter');await expect(orb).toHaveAttribute('aria-expanded','false');
 await chooseTool(page,'Creator Studio');await openMissionBeats(page);const tabs=page.getByRole('tablist',{name:'Creator Studio sections',exact:true});await tabs.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('ArrowRight');await expect(tabs.getByRole('tab',{name:'Cinematic timeline',exact:true})).toHaveAttribute('aria-selected','true');await expect(tabs.getByRole('tab',{name:'Cinematic timeline',exact:true})).toBeFocused();await page.keyboard.press('End');await expect(tabs.getByRole('tab',{name:'Playtest lab',exact:true})).toHaveAttribute('aria-selected','true');
 const tools=page.getByLabel('More workspace drawers',{exact:true});await tools.focus();await page.keyboard.press('ArrowDown');await page.keyboard.type('trans');const transfer=page.getByRole('menuitemcheckbox',{name:'Transfer assets',exact:true});await expect(transfer).toBeFocused();await page.keyboard.press('Enter');await expect(page.getByRole('region',{name:'Transfer assets panel',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('region',{name:'Transfer assets panel',exact:true})).toBeHidden();await expect(tools).toBeFocused();
});


test('native asset import cannot finish into a destination revisited after a map switch',async({page})=>{
 await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 await library.getByLabel('Asset library map',{exact:true}).selectOption('b');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{const value=await invoke(command,args);if(command==='prepare_native_asset_import'){w.__assetImportWaiting=true;await new Promise<void>(resolve=>w.__finishAssetImport=resolve);}return value;};});
 await revealPagedControl(library.getByRole('button',{name:'Add test at view',exact:true,includeHidden:true}));await library.getByRole('button',{name:'Add test at view',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__assetImportWaiting)).toBe(true);
 await page.getByRole('tab',{name:'Synthetic candidate',exact:true}).click();
 await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();
 await page.evaluate(()=>(window as any).__finishAssetImport());
 await expect(library.getByRole('button',{name:'Add test at view',exact:true})).toBeEnabled();
 await expect(page.locator('.viewport-object-actions')).toHaveCount(0);
 await page.keyboard.press('Control+s');
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene)).toEqual([]);
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.b.project.scene)).toEqual([]);
});


test('asset categories and pointer cancellation preserve the destination until a valid viewport drop',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 await library.getByLabel('Asset library map',{exact:true}).selectOption('b');const category=library.getByLabel('Asset library type',{exact:true});
 for(const kind of ['scen','vehi','bipd','eqip']){await category.selectOption(kind);await expect(library.getByRole('button',{name:'Add test at view',exact:true})).toHaveCount(0);}
 await category.selectOption('weap');const button=library.getByRole('button',{name:'Add test at view',exact:true});await expect(button).toBeEnabled();
 const picture=button.locator('..').locator('.asset-preview-drag');await expect(picture).toBeVisible();
 // Renderer controls may consume bubble events; release must still reach the existing drop owner.
 await page.getByTestId('viewport').evaluate(element=>{element.addEventListener('pointermove',event=>event.stopPropagation());element.addEventListener('pointerup',event=>event.stopPropagation());});
 const source=await picture.boundingBox(),viewport=await page.getByTestId('viewport').boundingBox(),destination={x:viewport!.x+viewport!.width*.3,y:viewport!.y+viewport!.height*.5};
 const begin=async()=>{await page.mouse.move(source!.x+source!.width/2,source!.y+source!.height/2);await page.mouse.down();await page.mouse.move(destination.x,destination.y,{steps:12});await expect(page.locator('.viewport-asset-drop-hint:visible')).toBeVisible();};
 for(const mode of ['escape','outside','blur']){await begin();if(mode==='escape')await page.keyboard.press('Escape');if(mode==='outside')await page.mouse.move(600,10,{steps:4});if(mode==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();await expect(page.locator('.viewport-asset-drop-hint:visible')).toHaveCount(0);}
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='prepare_native_asset_import'))).toEqual([]);
 await begin();await page.mouse.up();await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='prepare_native_asset_import').length)).toBe(1);
});

test('failed native dependency preparation leaves no placement and permits a deliberate retry',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});await library.getByLabel('Asset library map',{exact:true}).selectOption('b');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;let fail=true;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='prepare_native_asset_import'&&fail){fail=false;throw Error('Native donor dependencies missing: bitmaps.map');}return invoke(command,args);};});
 const button=library.getByRole('button',{name:'Add test at view',exact:true});await button.click();await expect(library.getByRole('status',{name:'Error: Native donor dependencies missing: bitmaps.map',exact:true})).toBeVisible();
 await library.getByText('Placement unavailable',{exact:true}).click();
 await expect(library.getByText('Error: Native donor dependencies missing: bitmaps.map',{exact:true})).toBeVisible();
 await expect(page.locator('.viewport-object-actions')).toHaveCount(0);await expect(button).toBeDisabled();await library.getByRole('button',{name:'Retry placing test',exact:true}).click();await expect(button).toBeEnabled();await button.click();await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');
});


test('a delayed WebView release click cannot place a second asset after a drag or cancellation',async({page})=>{
 await mockDesktop(page);await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});await library.getByLabel('Asset library map',{exact:true}).selectOption('b');
 const button=library.getByRole('button',{name:'Add test at view',exact:true}),source=await button.boundingBox(),viewport=await page.getByTestId('viewport').boundingBox();
 const begin=async()=>{await page.mouse.move(source!.x+source!.width/2,source!.y+source!.height/2);await page.mouse.down();await page.mouse.move(viewport!.x+viewport!.width*.3,viewport!.y+viewport!.height*.5,{steps:12});await expect(page.locator('.viewport-asset-drop-hint:visible')).toBeVisible();};
 const lateClick=async()=>{await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,25)));await button.dispatchEvent('click',{detail:1});};
 await begin();await page.keyboard.press('Escape');await page.mouse.up();await lateClick();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='prepare_native_asset_import').length)).toBe(0);
 await begin();await page.mouse.up();await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');await expect(button).toBeEnabled();await lateClick();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='prepare_native_asset_import').length)).toBe(1);
 await button.focus();await page.keyboard.press('Enter');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='prepare_native_asset_import').length)).toBe(2);
});


test('connected runtime and legacy donors load from the main asset selector and refresh when a runtime is connected',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__sourceRows=[['mcc',13,'MCC Halo 1'],['ce',609,'Custom Edition'],['open',5,'OpenCE'],['chupa',5,'ChupathingyCE'],['demo',6,'Halo Demo'],['pc',7,'Halo PC / Mac']].map(([id,version,engine])=>({id,name:id+'.map',location:engine,engine,cacheVersion:version,archive:false,bytes:100}));
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='discover_asset_sources')return{maps:w.__sourceRows,notices:[],elapsedMs:1};if(command==='open_asset_source'){w.__sparkMock.calls.push({command,args});return[structuredClone(w.__sparkMock.projects.b)];}return invoke(command,args);};window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));});
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true}),selector=library.getByLabel('Asset library map',{exact:true});
 for(const id of ['mcc','ce','open','chupa','demo','pc'])await expect(selector.locator(`option[value="discovered:${id}"]`)).toHaveCount(1);
 await selector.selectOption('discovered:chupa');await expect(selector).toHaveValue('b');await expect(library.getByRole('button',{name:'Add test at view',exact:true})).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.find((c:any)=>c.command==='open_asset_source')?.args)).toEqual({sourceId:'chupa',preparePreviewResources:true});
 await page.evaluate(()=>{const w=window as any;w.__sourceRows.push({id:'new-map',name:'new.map',location:'OpenCE',engine:'Halo Xbox',cacheVersion:5,archive:false,bytes:100});window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));});await expect(selector.locator('option[value="discovered:new-map"]')).toHaveCount(1);
 await page.keyboard.press('Control+s');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene)).toEqual([]);
});

test('Maps precedes the rectangular tabs and compact Tools opens another independent view',async({page})=>{
 await page.setViewportSize({width:1280,height:800});await mockDesktop(page);await openFixture(page);await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Level editor');
 const maps=await page.getByLabel('Choose open map',{exact:true}).boundingBox(),tabs=await page.getByRole('tablist',{name:'Open maps',exact:true}).boundingBox();expect(maps!.x+maps!.width).toBeLessThanOrEqual(tabs!.x+1);
 await page.getByLabel('More workspace drawers',{exact:true}).click();const menu=page.getByRole('menu',{name:'Workspace drawers',exact:true});await expect(menu).toBeVisible();const rect=await menu.boundingBox();expect(rect!.width).toBe(264);expect(rect!.y+rect!.height).toBeLessThanOrEqual(800);await expect.poll(()=>menu.locator(".gs-page-viewport").evaluate(view=>view.scrollHeight-view.clientHeight)).toBeLessThanOrEqual(1);expect(rect!.x).toBeGreaterThanOrEqual(7);expect(rect!.x+rect!.width).toBeLessThanOrEqual(1273);
 await menu.getByRole('menuitem',{name:'New workspace window',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project_window').length)).toBe(1);
 const args=await page.evaluate(()=>(window as any).__sparkMock.calls.find((c:any)=>c.command==='open_project_window').args);expect(args.id).toBe('b');expect(args.observe).toBe(true);expect(args.another).toBe(true);await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
});

test('File follows the active workspace, saves its current edit and offers a native Save As plan',async({page})=>{
 await mockDesktop(page);await openFixture(page);const field=page.getByLabel('Velocity',{exact:true});await field.fill('37');
 const file=page.getByLabel('File menu',{exact:true});await file.click();const menu=page.getByRole('menu',{name:'File commands',exact:true});
 await expect(menu.getByRole('menuitem',{name:'Export tag + dependencies…',exact:true})).toBeEnabled();await menu.getByRole('menuitem',{name:'Save',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits?.[0]?.value)).toBe(37);
 await file.click();await menu.getByRole('menuitem',{name:'Save As…',exact:true}).click();await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','build');await expect(page.locator('.smart-edit')).toHaveAttribute('open','');
 await chooseTool(page,'Machinima');await file.click();await expect(menu.getByRole('menuitem',{name:'Export camera take…',exact:true})).toBeVisible();await expect(menu.getByRole('menuitem',{name:'Export tag + dependencies…',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');await chooseTool(page,'Creator Studio');await openMissionBeats(page);await file.click();await expect(menu.getByRole('menuitem',{name:'Export CE script sources…',exact:true})).toBeVisible();await expect(menu.getByRole('menuitem',{name:'Export camera take…',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');await chooseTool(page,'Map library');await file.click();await expect(menu.getByRole('menuitem',{name:'Export CE script sources…',exact:true})).toHaveCount(0);await menu.getByRole('menuitem',{name:'Export project descriptor…',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='export_project').at(-1).args)).toEqual({id:'a'});await expect(page.getByText('Project descriptor exported.',{exact:false})).toHaveCount(0);
});

test('File Tools Maps are compact, mutually exclusive and precede even one map tab',async({page})=>{
 await page.setViewportSize({width:1280,height:800});await mockDesktop(page);await openFixture(page);
 const file=page.getByLabel('File menu',{exact:true}),tools=page.getByLabel('More workspace drawers',{exact:true}),maps=page.getByLabel('Choose open map',{exact:true}),tabs=page.getByRole('tablist',{name:'Open maps',exact:true});
 const boxes=await Promise.all([file,tools,maps,tabs].map(node=>node.boundingBox()));for(let i=1;i<boxes.length;i++)expect(boxes[i-1]!.x+boxes[i-1]!.width).toBeLessThanOrEqual(boxes[i]!.x+1);
 await file.focus();await page.keyboard.press('ArrowDown');await expect(page.getByRole('menuitem',{name:'New',exact:true})).toBeFocused();await tools.click();await expect(page.getByRole('menu',{name:'File commands',exact:true})).toBeHidden();await maps.click();await expect(page.getByRole('menu',{name:'Workspace drawers',exact:true})).toBeHidden();await page.keyboard.press('Escape');await expect(maps).toBeFocused();
});

test('terrain sculpt across a joined border saves both tiles and undoes them together', async ({page}) => {
  await page.addInitScript(() => {
    const tile = (id: string, x: number) => ({
      id, name: id, kind: 'terrain', dimensions: [8,8,2], position: [x,0,0],
      steps: 4, materialId: 'ground', rotation: [0,0,0], visible: true, locked: false,
    });
    localStorage.setItem('spark-test-forge', JSON.stringify({
      schemaVersion:1, name:'Joined terrain', template:'emptyArena', runtimeId:'mccSteam',
      gameMode:'slayer', skyPath:null, buildQuality:'draft', geometry:[tile('West',0),tile('East',8)],
      materials:[{id:'ground',name:'Ground',color:[.4,.4,.4],shaderPath:'levels/test/ground'}],
      placements:[], spawns:[], objectives:[],
    }));
  });
  await mockDesktop(page);
  await page.evaluate(()=>{
    const desktop=(window as any).__TAURI_INTERNALS__,invoke=desktop.invoke;
    desktop.invoke=(command:string,args:any)=>command==='quickforge_preview' ? Promise.resolve({
      positions:[-4,-4,0,4,-4,0,4,4,0,-4,4,0,12,-4,0,12,4,0],normals:[],uvs:[],
      indices:[0,1,2,0,2,3,1,4,5,1,5,2],
      parts:[{brushId:'West',materialId:'ground',indexStart:0,indexCount:6},{brushId:'East',materialId:'ground',indexStart:6,indexCount:6}],
    }) : invoke(command,args);
  });
  await openFixture(page); await chooseTool(page,'Level editor');
  await openDrawer(page,'Build tools');
  await page.locator('.forge-tree-select').filter({hasText:'West'}).click();
  const radius=page.getByRole('spinbutton',{name:'Terrain brush radius',exact:true});
  await revealPagedControl(radius);
  await radius.fill('0'); await radius.press('Enter');
  const raise=page.getByRole('button',{name:'raise',exact:true});
  await revealPagedControl(raise); await raise.click();
  await page.keyboard.press('Control+s');
  const heights=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.geometry.map((tile:any)=>tile.heights));
  await expect.poll(async()=>{const grids=await heights();return [grids?.[0]?.[24],grids?.[1]?.[20]];}).toEqual([0.75,0.75]);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+s');
  await expect.poll(heights).toEqual([undefined,undefined]);
  const viewportBrush=page.getByRole('combobox',{name:'Viewport terrain brush',exact:true});
  await revealPagedControl(viewportBrush);
  await viewportBrush.selectOption('lower');
  await expect(page.getByRole('button',{name:'Done sculpting',exact:true})).toBeVisible();
  const canvas=page.locator('canvas[data-gs-camera]').first();
  await expect(canvas).toBeVisible();
  const box=(await canvas.boundingBox())!;
  const {position,target}=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
  const camera=new PerspectiveCamera(55,box.width/box.height,0.03,20000);
  camera.position.set(position[0],position[1],position[2]);
  camera.up.set(0,0,1);
  camera.lookAt(target[0],target[1],target[2]);
  camera.updateMatrixWorld();
  const center=new Vector3(0,0,0).project(camera);
  await page.mouse.click(box.x+(center.x+1)*box.width/2,box.y+(1-center.y)*box.height/2);
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await heights())?.[0]?.[12]).toBe(-0.75);
  expect((await heights())?.[1]).toBeUndefined();
  await expect(viewportBrush).toHaveValue('lower');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Done sculpting',exact:true})).toBeHidden();
});

test('BSP flat square drops as editable textured source and saves in one step',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({
    schemaVersion:1,name:'Synthetic forge',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,
    buildQuality:'draft',geometry:[],materials:[{id:'metal',name:'Metal',color:'#777777',shaderPath:'levels/test/metal',uScale:1,vScale:1}],
    placements:[],spawns:[],objectives:[],workshop:{schemaVersion:1,brushes:[],portals:[]},
  })));
  await mockDesktop(page); await openFixture(page); await chooseTool(page,'Level editor');
  const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
  await workshop.locator('.bsp-shape-toolbar summary').click();
  const source=(await workshop.getByRole('button',{name:'Place BSP flat square',exact:true}).boundingBox())!;
  const target=(await workshop.getByLabel('top orthographic editing view',{exact:true}).boundingBox())!;
  await page.mouse.move(source.x+source.width/2,source.y+source.height/2); await page.mouse.down();
  await page.mouse.move(target.x+target.width*0.43,target.y+target.height*0.58,{steps:12}); await page.mouse.up();
  await expect(workshop.locator('.bsp-source-list button')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  const square=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes[0]);
  await expect.poll(square).toMatchObject({role:'solid',faces:Array.from({length:6},()=>expect.objectContaining({materialId:'metal'}))});
  const data=await square();
  const extent=(axis:number)=>Math.max(...data.vertices.map((row:number[])=>row[axis]))-Math.min(...data.vertices.map((row:number[])=>row[axis]));
  expect([extent(0),extent(1),extent(2)]).toEqual([8,8,0.25]);
  await page.locator('.runtime-dock-heading').click(); await page.keyboard.press('Control+z');
  await expect(workshop.locator('.bsp-source-list button')).toHaveCount(0);
});

test('BSP Shapes drops editable source stairs and preserves one-action Undo and immediate Save',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Synthetic forge',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[{id:'metal',name:'Metal',color:'#777777',shaderPath:'levels/test/metal',uScale:1,vScale:1}],placements:[],spawns:[],objectives:[],workshop:{schemaVersion:1,brushes:[],portals:[]}})));
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');const workshop=page.getByLabel('Native BSP Workshop',{exact:true});
 await workshop.locator('.bsp-shape-toolbar summary').click();for(const kind of ['room','wall','box','ramp','stairs'])await expect(workshop.getByRole('button',{name:'Place BSP '+kind,exact:true})).toBeEnabled();
 const source=await workshop.getByRole('button',{name:'Place BSP stairs',exact:true}).boundingBox(),top=await workshop.getByLabel('top orthographic editing view',{exact:true}).boundingBox();
 await page.mouse.move(source!.x+source!.width/2,source!.y+source!.height/2);await page.mouse.down();await page.mouse.move(top!.x+top!.width*.4,top!.y+top!.height*.5,{steps:12});await expect(workshop.getByText('Drop shape into a BSP view',{exact:true})).toBeVisible();await page.mouse.up();
 await expect(workshop.locator('.bsp-source-list button')).toHaveCount(8);await expect(workshop.getByLabel('Volume name',{exact:true})).toHaveValue(/Stairs.*step 1/);await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.length)).toBe(8);
 await page.locator('.runtime-dock-heading').click();await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect(workshop.locator('.bsp-source-list button')).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.length)).toBe(0);
 await page.keyboard.press('Control+y');await expect(workshop.locator('.bsp-source-list button')).toHaveCount(8);
 await workshop.locator('.bsp-shape-toolbar summary').click();
 await workshop.getByRole('button',{name:'Place BSP sphere',exact:true}).click();
 await expect(workshop.getByLabel('Volume name',{exact:true})).toHaveValue('Sphere cave 1');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.at(-1)?.vertices.length)).toBe(38);
 await page.locator('.runtime-dock-heading').click();await page.keyboard.press('Control+z');
 await expect(workshop.locator('.bsp-source-list button')).toHaveCount(8);
 await workshop.locator('.bsp-shape-toolbar summary').click();
 await workshop.getByRole('button',{name:'Place BSP sphere cut',exact:true}).click();
 await expect(workshop.getByLabel('Volume name',{exact:true})).toHaveValue('Sphere cut 1');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.at(-1)?.role)).toBe('cut');
 await page.locator('.runtime-dock-heading').click();await page.keyboard.press('Control+z');
 await expect(workshop.locator('.bsp-source-list button')).toHaveCount(8);
 await workshop.locator('.bsp-shape-toolbar summary').click();
 await workshop.getByRole('button',{name:'Place BSP box cut',exact:true}).click();
 await expect(workshop.getByLabel('Volume name',{exact:true})).toHaveValue('Box cut 1');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.at(-1))).toMatchObject({role:'cut',name:'Box cut 1'});
});


test('Build keeps blockers visible, compacts details and clears the Monitor from the Library breadcrumb',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.projects.a.project.source.cacheVersion=13;w.__sparkMock.projects.a.inspection.header.version=13;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='compatibility'?{target:'MCC',pipeline:'Synthetic contract',ready:true,blockers:[],warnings:['Game playtest remains separate']}:invoke(command,args);});await openFixture(page);await chooseTool(page,'Build & playtest');
 const build=page.locator('.build-page');await expect(build.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeEnabled();
 await expect(build.locator('.build-conversion')).not.toHaveAttribute('open','');await expect(build.locator('.build-resources')).not.toHaveAttribute('open','');
 await expect(build.locator('.compatibility')).not.toHaveAttribute('open','');await expect(build.locator('.build-history')).not.toHaveAttribute('open','');
 await expect(build.locator('.log-panel')).not.toHaveAttribute('open','');
 for(const [width,height] of [[800,600],[1280,720],[1920,1080],[2560,1080]]){
  await page.setViewportSize({width,height});const monitor=await page.locator('.gs-spark-emblem').boundingBox(),library=await page.locator('.editor-bar .breadcrumb').getByRole('button',{name:'Library',exact:true}).boundingBox();
  expect(library!.x).toBeGreaterThan(monitor!.x+monitor!.width+3);
  const surface=page.getByRole('region',{name:'build workspace',exact:true});
  const overflow=await surface.evaluate(node=>({x:node.scrollWidth-node.clientWidth,y:node.scrollHeight-node.clientHeight}));
  expect(overflow.x).toBeLessThanOrEqual(1);
  expect(overflow.y, 'Build workspace should fit at '+width+'×'+height).toBeLessThanOrEqual(1);
  await expect(build.getByRole('button',{name:'Launch in Steam',exact:true})).toBeInViewport({ratio:1});
  const resource=await build.locator('.build-resources').boundingBox();expect(resource!.height).toBeLessThan(60);
 }
 await build.locator('.build-resources>summary').click();await expect(build.getByRole('button',{name:'Choose source resources…',exact:true})).toBeVisible();
 await build.locator('.compatibility>summary').click();await expect(build.locator('.compatibility')).toHaveAttribute('open','');
 await build.locator('.compatibility>summary').click();
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='compatibility'?{target:'MCC',pipeline:'Synthetic contract',ready:false,blockers:['Matching source bitmap bank is required','Missing sounds.map'],warnings:['Gameplay is checked separately']}:invoke(command,args);});
 await build.getByRole('button',{name:'Refresh checks',exact:true}).click();await expect(build.getByRole('region',{name:'What to fix before building'}).getByText('Matching source bitmap bank is required',{exact:true})).toBeVisible();await expect(build.getByRole('button',{name:'Convert map to MCC',exact:true})).toBeDisabled();
 await expect(build.locator('.compatibility')).not.toHaveAttribute('open','');
 await build.getByRole('button',{name:'Review checks',exact:true}).click();
 await expect(build.getByText('Missing sounds.map',{exact:true})).toBeVisible();
 await build.locator('.log-panel>summary').click();
 await expect(build.getByRole('log',{name:'Build log'})).toBeVisible();
});


test('runtime folders can be moved independently, including Custom Edition, with reinspection before save',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(async()=>{
  const w=window as any,original=w.__TAURI_INTERNALS__.invoke,[base]=await original('runtime_report');
  w.__folderReports=[base,...['haloCustomEdition','openCe','chupathingyCe'].map(id=>({...base,id,name:id,installation:{registrationId:id,root:'D:/Old/'+id,executable:'D:/Old/'+id+(id==='haloCustomEdition'?'/haloce.exe':'/halo.exe'),dataRoot:id==='openCe'?'E:/Separate/OpenCE-data':'D:/Old/'+id,version:null,networkVersion:null,identity:'userDeclared',validation:'pass',diagnostics:[]}}))];
  w.__folderChecks=[];w.__folderSaves=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='runtime_report')return structuredClone(w.__folderReports);
   if(command==='choose_runtime_path')return 'D:/Runtimes/'+w.__folderRuntime;
   if(command==='list_runtime_registrations')return structuredClone(w.__folderSaves);
   if(command==='inspect_runtime_registration'){w.__folderChecks.push(structuredClone(args.registration));return{...args.registration,registrationId:args.registration.id,validation:'pass',identity:'userDeclared',executableSha256:'a'.repeat(64),diagnostics:[]};}
   if(command==='register_runtime'){w.__folderSaves.push(structuredClone(args.registration));w.__folderReports=w.__folderReports.map((r:any)=>r.id===args.registration.runtimeId?{...r,installation:{...args.registration,registrationId:args.registration.id,validation:'pass',identity:'userDeclared',executableSha256:'a'.repeat(64),diagnostics:[]}}:r);return structuredClone(w.__folderReports);}
   return original(command,args);
  };
 });
 await chooseTool(page,'Settings & tools');
 await page.getByText('Compatibility runtimes',{exact:true}).click();
 for(const [id,name]of [['haloCustomEdition','Custom Edition'],['openCe','OpenCE'],['chupathingyCe','ChupathingyCE']]){
  await page.evaluate(id=>(window as any).__folderRuntime=id,id);
  await page.getByRole('group',{name:id==='chupathingyCe'?'Flagship Halo runtimes':'Compatibility runtimes',exact:true}).getByRole('button',{name:new RegExp(name)}).click();
  await (await pagedControl(page,'button','Runtime folders…')).click();
  const form=page.locator('.registration:visible'),root=(await pagedControl(page,'textbox','Installation directory',form));
  const browse=form.locator('.path-input').first().getByRole('button',{name:'Browse',exact:true,includeHidden:true});await revealPagedControl(browse);await browse.click();
  await expect(root).toHaveValue('D:/Runtimes/'+id);
  await expect((await pagedControl(page,'textbox','Installed executable',form))).toHaveValue('D:/Runtimes/'+id+(id==='haloCustomEdition'?'/haloce.exe':'/halo.exe'));
  await form.getByText('Advanced folders and version',{exact:true}).click();
  await expect((await pagedControl(page,'textbox','Runtime data root',form))).toHaveValue(id==='openCe'?'E:/Separate/OpenCE-data':'D:/Runtimes/'+id);
  const save=(await pagedControl(page,'button','Save registration',form));await expect(save).toBeDisabled();await (await pagedControl(page,'button','Inspect registration',form)).click();await expect(save).toBeEnabled();
  await revealPagedControl(root);await root.fill('D:/Runtimes/'+id+'-moved');await expect(save).toBeDisabled();
  await expect((await pagedControl(page,'textbox','Installed executable',form))).toHaveValue('D:/Runtimes/'+id+'-moved'+(id==='haloCustomEdition'?'/haloce.exe':'/halo.exe'));
  await (await pagedControl(page,'button','Inspect registration',form)).click();await revealPagedControl(save);await save.click();
  await expect(form.getByText('Registration saved. Runtime files were not changed.',{exact:true})).toBeVisible();
 }
 const saved=await page.evaluate(()=>(window as any).__folderSaves);expect(saved).toHaveLength(3);
 expect(saved.map((r:any)=>r.runtimeId)).toEqual(['haloCustomEdition','openCe','chupathingyCe']);
 expect(await page.evaluate(()=>(window as any).__folderReports[0].id)).toBe('mccSteam');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>['launch_registered_runtime','launch_registered_server','launch_discovered_tool'].includes(c.command)))).toBe(false);
});


test('Forerunner is directly selectable from Dependencies and the active runtime picker', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    let profiles = [
      { id: 'upstream', runtimeId: 'openCe', root: 'D:/OpenCE', executable: 'D:/OpenCE/halo.exe', version: null },
      { id: 'reviewed-engine', runtimeId: 'openCe', root: 'D:/HaloEngine/Latest', executable: 'D:/HaloEngine/Latest/halo.exe',
        reviewedCompanion: { capabilities: { engine: 'Forerunner' } } },
    ];
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'list_runtime_registrations') return structuredClone(profiles);
      if (command === 'activate_runtime_registration') {
        const chosen = profiles.find(profile => profile.id === args.registrationId);
        if (!chosen) throw Error('Missing runtime fixture');
        profiles = [chosen, ...profiles.filter(profile => profile !== chosen)];
        w.__sparkMock.calls.push({ command, args });
        return [];
      }
      return invoke(command, args);
    };
    dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
  });
  await openFixture(page);
  await chooseTool(page, 'Settings & tools');
  await page.getByRole('tab', { name: 'Dependencies & setup', exact: true }).click();
  const target = page.getByRole('combobox', { name: 'Dependency target runtime', exact: true });
  const flagship = target.locator('optgroup[label="Flagship"] option[value="profile:reviewed-engine"]');
  await expect(flagship).toHaveText('Forerunner · Latest');
  await target.selectOption('profile:reviewed-engine');
  await expect(target).toHaveValue('profile:reviewed-engine');
  await expect(page.getByRole('tab', { name: 'Dependencies & setup', exact: true })).toHaveAttribute('aria-selected', 'true');
  await openStudioMenu(page);
  const header = page.getByRole('combobox', { name: 'Active Halo runtime', exact: true });
  await expect(header).toHaveValue('profile:reviewed-engine');
  expect(await page.evaluate(() => (window as any).__sparkMock.calls
    .filter((entry: any) => entry.command === 'activate_runtime_registration').map((entry: any) => entry.args.registrationId)))
    .toEqual(['reviewed-engine']);
  expect(await page.evaluate(() => (window as any).__sparkMock.calls
    .some((entry: any) => ['launch_registered_runtime', 'community_join'].includes(entry.command)))).toBe(false);
});

test('saved OpenCE engines switch without launching or changing the map source',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;let profiles=['OpenCE','OpenCEFaber'].map((name,i)=>({id:i?'faber':'upstream',runtimeId:'openCe',root:'D:/Runtimes/'+name,executable:'D:/Runtimes/'+name+'/halo.exe',dataRoot:'D:/SharedHalo',version:null,networkVersion:null}));
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='list_runtime_registrations')return structuredClone(profiles);
   if(command==='activate_runtime_registration'){const chosen=profiles.find(p=>p.id===args.registrationId);if(!chosen)throw Error('Missing fixture profile');profiles=[chosen,...profiles.filter(p=>p.id!==chosen.id)];w.__sparkMock.calls.push({command,args});return [];}
   return invoke(command,args);
  };
 });
 await page.evaluate(()=>dispatchEvent(new Event('guilty-spark-runtime-connections-changed')));
 await openFixture(page);
 const target=page.getByRole('combobox',{name:'Active Halo runtime',exact:true});
 await openStudioMenu(page);
 await expect(target.locator('option[value="profile:faber"]')).toHaveCount(1);
 await target.selectOption('profile:faber');await expect(target).toHaveValue('profile:faber');
 await target.selectOption('profile:upstream');await expect(target).toHaveValue('profile:upstream');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='activate_runtime_registration').map((c:any)=>c.args.registrationId))).toEqual(['faber','upstream']);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='launch_registered_runtime'||c.command==='community_join'))).toBe(false);
});

test('a missing CE map offers protected local and direct-link setup without joining',async({page})=>{
 await mockDesktop(page);await openFixture(page);await includeCommunityRuntime(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='community_listing'){const result=await invoke(command,args);if(result.listing)for(const row of result.listing.servers)row.map={family:'customEdition',name:'alpine',pack:null,displayName:'Alpine'};return result;}
  if(command==='community_join_preflight')return {runtimeId:args.runtimeId,registrationId:'synthetic-community',dataRoot:'D:/SharedHalo',readiness:'blocked',issues:[{code:'missingMap',summary:'Map missing',setupRoute:'runtimeResources'},{code:'missingMapResources',summary:'CE banks missing',setupRoute:'runtimeResources'}],limitations:[],executableSha256:'a'.repeat(64),connectionOutcome:'notObserved'};
  if(command==='prepare_runtime_ce_resources'){w.__sparkMock.calls.push({command,args});return {copied:['bitmaps.map','sounds.map','loc.map'],reused:[],bytesCopied:100};}
  return invoke(command,args);
 };});
 await chooseTool(page,'Online');await page.getByLabel('Runtime adapter',{exact:true}).selectOption('openCe');
 const advertised=page.getByRole('list',{name:'Advertised games',includeHidden:true}).getByRole('listitem',{includeHidden:true}).first();await revealPagedControl(advertised);await advertised.click();await (await pagedControl(page,'button','Check installed runtime & map')).click();
 await (await pagedControl(page,'button','Find and set up CE resource banks')).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='prepare_runtime_ce_resources'&&c.args.expectedDataRoot==='D:/SharedHalo'))).toBe(true);
 const download=page.locator('summary',{hasText:'Set up Alpine'});await revealPagedControl(download);await download.click();
 await expect((await pagedControl(page,'textbox','Direct map download URL'))).toHaveValue('https://github.com/csauve/alpine/releases/download/1.0.0/alpine.zip');
 await expect((await pagedControl(page,'button','Download, verify & set up'))).toBeEnabled();
 await expect(page.getByRole('combobox',{name:'Downloaded map action',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='download_and_import_maps'||c.command==='community_join'))).toBe(false);
 // Controlled IPC tests the explicit download action and source binding; it is not an HTTP/game acceptance claim.
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='prepare_map_download')return {id:'synthetic-map-setup',phase:'queued',bytes:0,total:null,detail:'Synthetic browser download',projectIds:[]};
  if(command==='download_and_import_maps'){w.__sparkMock.calls.push({command,args});return [{project:{id:'synthetic-alpine'},inspection:{header:{name:'alpine',version:609,scenarioType:1}}}];}
  if(command==='map_download_status')return {id:'synthetic-map-setup',phase:'imported',bytes:100,total:100,detail:'Synthetic browser import',projectIds:['synthetic-alpine']};
  if(command==='import_dialog'){
   w.__sparkMock.calls.push({command,args});
   const projects=[
    {project:{id:'wrong-edition'},inspection:{header:{name:'alpine',version:5,scenarioType:1}}},
    {project:{id:'wrong-scenario'},inspection:{header:{name:'alpine',version:609,scenarioType:0}}},
   ];
   if(w.__sparkMock.calls.filter((c:any)=>c.command==='import_dialog').length===2)projects.push({project:{id:'local-alpine'},inspection:{header:{name:'Alpine',version:609,scenarioType:1}}});
   return {projects,failures:[]};
  }
  if(command==='install_downloaded_community_map'){w.__sparkMock.calls.push({command,args});return {relativePath:'maps_ce/alpine.map',sha256:'b'.repeat(64),reused:false};}
  return invoke(command,args);
 };});
 const chooseLocal=()=>pagedControl(page,'button','Choose local file & set up');
 await (await chooseLocal()).click();
 await expect(page.getByText('No multiplayer map matched the advertised name and edition.',{exact:false})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='install_downloaded_community_map'))).toBe(false);
 await (await chooseLocal()).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.find((c:any)=>c.command==='install_downloaded_community_map')?.args)).toEqual(expect.objectContaining({runtimeId:'openCe',projectId:'local-alpine',expectedRegistrationId:'synthetic-community',expectedDataRoot:'D:/SharedHalo',expectedExecutableSha256:'a'.repeat(64)}));
 await revealPagedControl(download);
 if (!await download.evaluate(element=>element.parentElement?.hasAttribute('open'))) await download.click();
 await (await pagedControl(page,'button','Download, verify & set up')).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='install_downloaded_community_map').at(-1)?.args)).toEqual(expect.objectContaining({runtimeId:'openCe',projectId:'synthetic-alpine',expectedRegistrationId:'synthetic-community',expectedDataRoot:'D:/SharedHalo',expectedExecutableSha256:'a'.repeat(64)}));
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='community_join'))).toBe(false);
});


test('File New opens a separate multiplayer creation window without replacing the source tab',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
  if(command!=='create_quickforge_project')return invoke(command,args);w.__sparkMock.calls.push({command,args});
  const result=structuredClone(w.__sparkMock.projects.b);result.project.id='new-map';result.project.title=args.title;result.project.source=null;result.inspection=null;result.project.quickForge={schemaVersion:1,name:args.title,template:args.template,runtimeId:args.target,gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[]};w.__sparkMock.projects['new-map']=result;return result;
 };});
 const file=page.getByLabel('File menu',{exact:true});await file.focus();await page.keyboard.press('ArrowDown');await expect(page.getByRole('menuitem',{name:'New',exact:true})).toBeFocused();await page.keyboard.press('ArrowRight');await expect(page.getByRole('menuitem',{name:'Multiplayer Map',exact:true})).toBeFocused();await page.keyboard.press('Enter');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.find((row:any)=>row.command==='open_workspace_window')?.args)).toEqual({workspace:'library',creation:'multiplayer',another:true});
 await expect(page.getByRole('menu',{name:'File commands',exact:true})).toBeHidden();
 await expect(page.getByRole('dialog',{name:'New Multiplayer Map',exact:true})).toHaveCount(0);
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');
 await page.goto('/?workspace=library&create=multiplayer');
 await expect(page.getByRole('dialog',{name:'New Multiplayer Map',exact:true}).getByLabel('New map template',{exact:true})).toHaveValue('customBlank');
});

test('File New MegaWorld keeps the original project when native source setup is unavailable',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.before=structuredClone(w.__sparkMock.projects.a);w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='discover_asset_sources')return {maps:[],notices:[],elapsedMs:0};if(command!=='create_megaworld_project')return invoke(command,args);w.__sparkMock.calls.push({command,args});throw Error('Select matching editable donor tags in Project setup. Original maps were retained.');};});
 await page.goto('/?workspace=library&create=megaworld');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.before=structuredClone(w.__sparkMock.projects.a);w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='discover_asset_sources')return {maps:[],notices:[],elapsedMs:0};if(command!=='create_megaworld_project')return invoke(command,args);w.__sparkMock.calls.push({command,args});throw Error('Select matching editable donor tags in Project setup. Original maps were retained.');};});
 const dialog=page.getByRole('dialog',{name:'New MegaWorld',exact:true});await dialog.getByLabel('First region',{exact:true}).selectOption('a');await dialog.getByLabel('Second region',{exact:true}).selectOption('b');await dialog.getByRole('button',{name:'Create MegaWorld',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Original maps were retained');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.find((row:any)=>row.command==='create_megaworld_project').args)).toEqual({title:'The Great Canyon',baseProjectId:'a',donorProjectId:'b',donorBspIndex:0});
 expect(await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a)===JSON.stringify((window as any).__sparkMock.before))).toBe(true);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toBeHidden();
});


test('saved MegaWorld keeps its donor controls bound to the saved source when the donor tab is gone',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any;w.__sparkMock.projects.a.project.bspAssembly={schemaVersion:1,donorProjectId:'retired-source-document',donorTitle:'Saved Sidewinder',donorSource:structuredClone(w.__sparkMock.projects.b.project.source),donorTagsDirectory:'C:/synthetic/tags',donorBspIndex:0,translation:[20,0,0],yawDegrees:0,tunnelPoints:[[0,0,0],[20,0,0]],tunnelWidth:2,tunnelHeight:1.6,tunnelShaderPath:'synthetic/stone'};});
 await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Construction');await page.locator('.bsp-assembly>summary').click();
 await expect(page.getByLabel('BSP donor map',{exact:true})).toHaveValue('retired-source-document');await expect(page.getByLabel('BSP donor map',{exact:true}).locator('option:checked')).toContainText('Saved Sidewinder');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.find((row:any)=>row.command==='bsp_assembly_options'&&row.args.projectId==='retired-source-document')?.args)).toEqual({projectId:'retired-source-document',assemblyProjectId:'a'});
});


test('Arena Evolved uses a separate setup/provider boundary without launching or querying Delta',async({page})=>{
 await mockDesktop(page);const studio=await openStudioMenu(page);await studio.getByLabel('Active Halo runtime',{exact:true}).selectOption('arenaEvolved');await studio.getByLabel('Studio options',{exact:true}).click();await chooseTool(page,'Online');await page.getByRole('button',{name:'Browse games',exact:true}).click();
 await expect(page.getByRole('region',{name:'Arena Evolved online',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Arena Evolved',exact:true})).toBeVisible();
 await expect(page.getByText('Spark has not verified an installed Arena executable or gameplay.',{exact:false})).toBeVisible();
 await expect(page.getByRole('link',{name:'Release & compatibility guide',exact:true})).toHaveAttribute('href','https://github.com/PeterRichardsonGolf/Halo-CE-Arena-Evolved/releases/tag/v0.7.7-beta');
 await expect(page.getByRole('region',{name:'Community server browser',exact:true})).toHaveCount(0);await expect(page.getByRole('textbox',{name:'Invitation',exact:true})).toHaveCount(0);
 const calls=await page.evaluate(()=>(window as any).__sparkMock.calls);expect(calls.some((c:any)=>['community_listing','launch_registered_runtime','community_join','community_host_start'].includes(c.command))).toBe(false);
});


test('primary road and separate infantry route share Apply, per-map Undo and saved native metadata',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');if(!await page.getByRole('region',{name:'Construction panel',exact:true}).isVisible())await openDrawer(page,'Construction');await page.locator('.bsp-assembly:visible>summary').click();await page.getByRole('button',{name:'Plan connected tunnel',exact:true}).click();
 await (await constructionControl(page,'checkbox','Open-sky road')).check();await (await constructionControl(page,'button','Add infantry tunnel')).click();await expect(page.getByLabel('Connection route',{exact:true})).toHaveValue('infantry');
 const width=await constructionControl(page,'spinbutton','Tunnel width');await revealPagedControl(width);await width.fill('1.8');await revealPagedControl(width);await width.press('Enter');await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.infantryTunnel?.width)).toBe(1.8);
 let saved=await page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly);expect(saved.openRoad).toBe(true);expect(saved.tunnelWidth).toBe(4);expect(saved.infantryTunnel.width).toBe(1.8);expect(saved.infantryTunnel.points).toHaveLength(4);
 await (await constructionControl(page,'button','Remove infantry tunnel')).click();await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.infantryTunnel??null)).toBeNull();await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.infantryTunnel?.width)).toBe(1.8);
 await chooseTool(page,'Features & workflows');await chooseTool(page,'Level editor');await (await constructionControl(page,'combobox','Connection route')).selectOption('infantry');await expect(width).toHaveValue('1.8');
});


test('Chupathingy is the fresh setup default while an explicit MCC choice survives restart',async({page})=>{
 await mockDesktop(page,null);await chooseTool(page,'Start here');
 const choices=page.getByRole('group',{name:'Your Halo edition',exact:true});
 await expect(choices.getByRole('button',{name:/ChupathingyCE/})).toHaveAttribute('aria-pressed','true');
 await choices.getByRole('button',{name:/Halo CE in MCC/}).click();await revealPagedControl(page.getByRole('button',{name:'Continue to tools',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Continue to tools',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('spark-test-settings')??'{}').preferredHalo)).toBe('mccSteam');
 await page.reload();await chooseTool(page,'Start here');await openStudioMenu(page);
 await expect(page.getByRole('combobox',{name:'Active Halo runtime',exact:true})).toHaveValue('mccSteam');
});

test('Machinima greenscreen capture is saved editor metadata with Undo and reopen',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Machinima');await openDrawer(page,'Lens & composition');
 const green=page.getByRole('checkbox',{name:'Greenscreen capture',exact:true});await expect(green).not.toBeChecked();await green.check();
 await expect(page.getByTestId('director-stage').locator('.world-layout')).toHaveAttribute('data-green-screen','true');
 await page.keyboard.press('Control+z');await expect(green).not.toBeChecked();await page.keyboard.press('Control+y');await expect(green).toBeChecked();
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.machinima?.greenScreen)).toBe(true);
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Machinima');await openDrawer(page,'Lens & composition');await expect(green).toBeChecked();
});


test('Atlas plans all19 original sources with one-action transforms, overlap review and immediate Undo Save',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,names=['beavercreek','bloodgulch','boardingaction','carousel','chillout','damnation','dangercanyon','deathisland','gephyrophobia','hangemhigh','icefields','infinity','longest','prisoner','putput','ratrace','sidewinder','timberland','wizard'];w.__sparkMock.atlasSources=names.map((mapName,index)=>({id:index.toString(16).padStart(64,'0')+':0',cacheSha256:index.toString(16).padStart(64,'0'),cacheVersion:609,bspIndex:0,mapName,bspName:mapName,scenarioType:1,minimum:[-10,-5,-2],maximum:[10,5,4],translation:[0,0,0],yawDegrees:0,coordinates:'Halo Z up',collisionTriangles:2,renderTriangles:2,boundaryEdges:0,nonmanifoldEdges:0,degenerateTriangles:0,shaders:[],runtimes:['Custom Edition']}));w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='megaworld_atlas'?{regions:structuredClone(w.__sparkMock.atlasSources),caches:[],elapsedMs:1,limitations:[]}:invoke(command,args);});
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');const summary=page.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();const atlas=page.locator('.megaworld-atlas>summary');await revealPagedControl(atlas);await atlas.click();
 await (await pagedControl(page,'button','Scan installed maps')).click();await (await pagedControl(page,'combobox','Atlas runtime')).selectOption('Custom Edition');await (await pagedControl(page,'button','Add originals to layout')).click();
 const layout=page.getByLabel('Saved region layout',{exact:true});await expect(layout.getByLabel('Planned Atlas region',{exact:true}).locator('option')).toHaveCount(19);await expect(page.getByRole('list',{name:'Owned BSP regions',exact:true,includeHidden:true}).getByRole('listitem',{includeHidden:true})).toHaveCount(19);
 const x=await pagedControl(page,'spinbutton','Atlas region X',layout);await x.fill('125');await x.press('Tab');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.megaworldLayout?.regions[0]?.translation[0])).toBe(125);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect(x).toHaveValue('0');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.megaworldLayout?.regions[0]?.translation[0])).toBe(0);
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');await expect(x).toHaveValue('125');
 const yaw=await pagedControl(page,'spinbutton','Atlas region Yaw',layout);await yaw.fill('37');await yaw.press('Tab');await (await pagedControl(page,'button','Hex cluster draft',layout)).click();await expect(layout.getByText(/^Overlaps/)).toHaveCount(0);await page.keyboard.press('Control+s');
 expect(await page.evaluate(()=>(window as any).__sparkMock.saved.megaworldLayout.regions.length)).toBe(19);expect(await page.evaluate(()=>(window as any).__sparkMock.atlasSources.every((r:any)=>r.translation.every((n:number)=>n===0)&&r.yawDegrees===0))).toBe(true);
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 await expect(page.getByLabel('Saved region layout',{exact:true}).getByLabel('Planned Atlas region',{exact:true}).locator('option')).toHaveCount(19);
});

test('compact stock Atlas keeps the full native plan through Undo and reopen', async ({page})=>{
  await mockDesktop(page);
  await openFixture(page);
  const stock = JSON.parse(await readFile('docs/fixtures/c43-original-bsp-atlas.json','utf8')).regions
    .filter((region: any) => region.cacheVersion === 609 && region.scenarioType === 1 && region.bspIndex === 0);
  await page.evaluate((regions) => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) =>
      command === 'megaworld_atlas' ? {regions, caches: [], elapsedMs: 1, limitations: []} : invoke(command, args);
  }, stock);
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Construction');
  const assembly = page.locator('.bsp-assembly>summary');
  await revealPagedControl(assembly); await assembly.click();
  const atlas = page.locator('.megaworld-atlas>summary');
  await revealPagedControl(atlas); await atlas.click();
  await (await pagedControl(page,'button','Scan installed maps')).click();
  await (await pagedControl(page,'button','Load compact stock layout')).click();
  const layout = page.getByLabel('Saved region layout',{exact:true});
  await expect(layout.getByLabel('Planned Atlas region').locator('option')).toHaveCount(19);
  await page.keyboard.press('Control+z');
  await expect(layout.getByLabel('Planned Atlas region')).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+s');
  const plans = () => page.evaluate(() => (window as any).__sparkMock.saved?.megaworldLayout?.regions);
  await expect.poll(async () => (await plans())?.filter((r: any) => r.surfaceAccess).length).toBe(9);
  await (await pagedControl(page,'combobox','Atlas layout view',layout)).selectOption('underground');
  await expect(layout.getByRole('img',{name:'Planned source bounds in top view'}).locator('polygon')).toHaveCount(9);
  await chooseTool(page,'Map library');
  await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Construction');
  await expect(page.getByLabel('Saved region layout',{exact:true}).getByLabel('Planned Atlas region').locator('option')).toHaveCount(19);
});


test('Atlas authors a shared Extraction roll without changing stock placement rows', async ({page})=>{
  await mockDesktop(page);
  await openFixture(page);
  const stock = JSON.parse(await readFile('docs/fixtures/c43-original-bsp-atlas.json','utf8')).regions
    .find((region: any) => region.mapName === 'timberland' && region.cacheVersion === 609 && region.bspIndex === 0);
  await page.evaluate((region) => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    const point = (row: number, category: string, y: number) => ({row,label:category+' '+row,position:[row,y,0]});
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'megaworld_atlas') return {regions:[region],caches:[],elapsedMs:1,limitations:[]};
      if (command === 'review_atlas_extraction_points') {
        if (args.regionId !== region.id) throw Error('Wrong reviewed region');
        return {playerStarts:[0,1,2].map(row=>point(row,'Start',0)),
          weapons:[0,1,2,3].map(row=>point(row,'Weapon',1)),
          vehicles:[0,1].map(row=>point(row,'Vehicle',2))};
      }
      return invoke(command,args);
    };
  }, stock);
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Construction');
  const assembly=page.locator('.bsp-assembly>summary');
  await revealPagedControl(assembly);await assembly.click();
  const atlas=page.locator('.megaworld-atlas>summary');
  await revealPagedControl(atlas);await atlas.click();
  await (await pagedControl(page,'button','Scan installed maps')).click();
  await (await pagedControl(page,'button','Add originals to layout')).click();
  const pool=page.locator('details.atlas-region').filter({hasText:'Extraction spawns and loot'});
  await revealPagedControl(pool.locator('summary'));await pool.locator('summary').click();
  await (await pagedControl(page,'button','Read native points',pool)).click();
  const category=pool.getByRole('combobox',{name:'Configure',exact:true});
  const choosePoints=async(kind:string,labels:string[])=>{
    await category.selectOption(kind);
    for(const label of labels) await pool.getByRole('checkbox',{name:label,exact:true}).check();
  };
  await choosePoints('playerStarts',['1. Start 0','3. Start 2']);
  await choosePoints('weapons',['1. Weapon 0','2. Weapon 1','3. Weapon 2','4. Weapon 3']);
  await choosePoints('vehicles',['1. Vehicle 0','2. Vehicle 1']);
  await (await pagedControl(page,'button','Preview a roll',pool)).click();
  const roll=pool.getByRole('list',{name:'Previewed Extraction roll'});
  await expect(roll.getByRole('listitem')).toHaveCount(5);
  await expect(roll.getByText(/^Weapon points /)).toHaveText(/Weapon points (?:\d\. Weapon \d, ){2}\d\. Weapon \d/);
  await expect(roll.getByText(/^Vehicle points /)).toHaveText(/Vehicle points \d\. Vehicle \d/);
  await (await pagedControl(page,'button','Save region pool',pool)).click();
  const saved=()=>page.evaluate(id=>(window as any).__sparkMock.saved?.megaworldLayout?.extraction?.[id]??null,stock.id);
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toEqual({playerStarts:[0,2],weapons:[0,1,2,3],vehicles:[0,1]});
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toBeNull();
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toEqual({playerStarts:[0,2],weapons:[0,1,2,3],vehicles:[0,1]});
});
test('presentation packs keep engine-profile choices separate and show missing or unsupported packs honestly',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(async()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,[base]=await invoke('runtime_report');
  const installation={registrationId:'pack-engine',root:'C:/Owned/Engine',executable:'C:/Owned/Engine/halo.exe',dataRoot:'C:/Owned/Common',validation:'pass',diagnostics:[]};
  const packs=[{folder:'textures',name:'Uncompressed textures',version:'1',kind:'uncompressedTextures',enabled:true,nativeEnabled:true,toggleable:true,description:'Native local texture pack',loadAfter:[],loadBefore:[],diagnostic:null},{folder:'tasteful',name:'Tasteful enhancements',version:'1',kind:'tastefulEnhancements',enabled:true,nativeEnabled:true,toggleable:true,description:'Native enhancement pack',loadAfter:['textures'],loadBefore:[],diagnostic:null}];
  const snapshot={registrationId:'pack-engine',supported:true,dataRoot:'C:/Owned/Common',inventorySha256:'inventory',orderSha256:'native-order',saved:false,needsReview:false,packs,reason:'Saved choices apply on the next launch from Spark.'};
  w.__packCalls=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='runtime_report')return[base,{...base,id:'openCe',name:'OpenCE',installation},{...base,id:'chupathingyCe',name:'ChupathingyCE',installation:{...installation,registrationId:'other-engine'}}];
   if(command==='runtime_mod_packs')return args.registrationId==='pack-engine'?structuredClone(snapshot):{...snapshot,registrationId:'other-engine',supported:false,packs:[],reason:'No verified compatible pack loader for this build.'};
   if(command==='save_runtime_mod_packs'){w.__packCalls.push(args);if(w.__packConflict)throw Error('Native pack settings changed. Recheck before saving choices');snapshot.saved=true;snapshot.packs=snapshot.packs.map(p=>({...p,enabled:args.enabled[p.folder]}));return structuredClone(snapshot);}
   return invoke(command,args);
  };
 });
 await chooseTool(page,'Settings & tools');
 await page.getByText('Compatibility runtimes',{exact:true}).click();
 await page.getByRole('group',{name:'Compatibility runtimes'}).getByRole('button',{name:/^OpenCE ·/}).click();
 await page.getByRole('tab',{name:'Packs',exact:true}).click();
 const panel=page.getByRole('region',{name:'Runtime presentation packs',exact:true});
 await expect((await pagedControl(page,'checkbox','Uncompressed textures',panel))).toBeChecked();
 await (await pagedControl(page,'checkbox','Uncompressed textures',panel)).uncheck();
 await expect(panel.getByRole('status')).toContainText('Saved for this engine profile');
 expect(await page.evaluate(()=>(window as any).__packCalls)).toEqual([{registrationId:'pack-engine',expectedInventory:'inventory',expectedOrder:'native-order',expectedPreference:null,enabled:{textures:false,tasteful:true}}]);
 await expect((await pagedControl(page,'checkbox','Uncompressed audio',panel))).toBeDisabled();
 await page.evaluate(()=>(window as any).__packConflict=true);
 await (await pagedControl(page,'checkbox','Tasteful enhancements',panel)).click();
 await expect(panel.getByRole('alert')).toContainText('Recheck');
 await expect((await pagedControl(page,'checkbox','Tasteful enhancements',panel))).toBeChecked();
 await page.getByRole('group',{name:'Flagship Halo runtimes'}).getByRole('button',{name:/^ChupathingyCE ·/}).click();
 await expect(panel).toContainText('No verified compatible pack loader');
 await expect((await pagedControl(page,'checkbox','Uncompressed textures',panel))).toBeDisabled();
});


test('managed engine setup reviews a publisher package and shares content without launching a game',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__engineSteps=[];
  const p={id:'chupathingy',name:'Chupathingy',version:'v0.9.0c',runtimeId:'chupathingyCe',url:'https://github.com/ChupathingyCE/chupathingyce/releases/download/v0.9.0c/chupathingyce-windows64-release.zip',releasePage:'https://github.com/ChupathingyCE/chupathingyce/releases/tag/v0.9.0c',sha256:'a'.repeat(64),bytes:31227575};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='managed_runtime_packages')return[p];
   if(command==='list_runtime_registrations')return[{id:'owned-common',runtimeId:'openCe',root:'D:/Engine',executable:'D:/Engine/halo.exe',dataRoot:'D:/HaloContent'}];
   if(command==='prepare_runtime_engine_download'){w.__engineSteps.push({command,args});return{id:'engine-job'};}
   if(command==='fetch_runtime_engine_download'){w.__engineSteps.push({command,args});return{files:17,expandedBytes:31224821};}
   if(command==='install_runtime_engine_download'){w.__engineSteps.push({command,args});return{contentReady:true,installed:{root:'D:/Spark/Runtimes/engines/chupathingy-v0.9.0c',bytes:31224821,reused:false},registration:{runtimeId:'chupathingyCe'}};}
   return invoke(command,args);
  };
 });
 await chooseTool(page,'Settings & tools');
 await page.getByRole('tab',{name:'Runtime setup',exact:true}).click();
 const panel=page.locator('.managed-runtimes');await panel.getByText('Get runtimes · one shared Halo library',{exact:true}).click();
 await expect(panel.getByRole('combobox',{name:'Engine shared Halo library'})).toHaveValue('owned-common');
 await panel.getByRole('button',{name:'Download selected engine',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Publisher hash verified');
 expect(await page.evaluate(()=>(window as any).__engineSteps.map((r:any)=>r.command))).toEqual(['prepare_runtime_engine_download','fetch_runtime_engine_download']);
 await panel.getByRole('button',{name:'Install & connect engine',exact:true}).click();
 await expect(panel.getByRole('status')).toContainText('Using the shared Halo library');
 const calls=await page.evaluate(()=>(window as any).__engineSteps);
 expect(calls[0].args).toEqual({packageId:'chupathingy',contentRegistrationId:'owned-common',dynamicRoot:null});
 expect(calls[2].args).toEqual({id:'engine-job'});
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>c.command==='launch_registered_runtime'))).toBe(false);
});

test('walkthrough uses existing workspace navigation and can be disabled persistently in settings',async({page})=>{
 await mockDesktop(page);await chooseTool(page,'Settings & tools');
 await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await (await pagedControl(page,'checkbox','Guided workspace walkthrough')).check();
 const tour=page.getByRole('generic',{name:'Workspace walkthrough',exact:true});
 await expect(page.locator('.gs-walkthrough')).toBeVisible();
 const next=page.locator('.gs-walkthrough').getByRole('button',{name:/^Next:/});await next.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.gs-walkthrough')).toContainText('Map library');
 await page.locator('.gs-walkthrough').getByRole('button',{name:'Turn off walkthrough',exact:true}).click();
 await expect(page.locator('.gs-walkthrough')).toHaveCount(0);
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await expect((await pagedControl(page,'checkbox','Guided workspace walkthrough'))).not.toBeChecked();
});

test('runtime setup offers owned folders or an explicitly chosen Spark dynamic folder',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(async()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,[base]=await invoke('runtime_report');w.__dynamicRequests=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='runtime_report')return[base,{...base,id:'chupathingyCe',name:'ChupathingyCE',installation:null}];
   if(command==='managed_runtime_packages')return[{id:'chupathingy',name:'Chupathingy',version:'v0.9.0c',runtimeId:'chupathingyCe',releasePage:'https://github.com/ChupathingyCE/chupathingyce/releases/tag/v0.9.0c',bytes:31227575}];
   if(command==='list_runtime_registrations')return[];
   if(command==='choose_dynamic_runtime_root')return{root:'D:/My Halo Library'};
   if(command==='prepare_runtime_engine_download'){w.__dynamicRequests.push(args);return{id:'dynamic-job'};}
   if(command==='fetch_runtime_engine_download')return{files:17,expandedBytes:31224821};
   return invoke(command,args);
  };
 });
 await chooseTool(page,'Settings & tools');
 await page.getByRole('group',{name:'Flagship Halo runtimes',exact:true}).getByRole('button',{name:/^ChupathingyCE ·/}).click();
 await page.getByRole('tab',{name:'Runtime setup',exact:true}).click();
 const panel=page.locator('.managed-runtimes');await panel.getByText('Get runtimes · one shared Halo library',{exact:true}).click();
 await panel.getByRole('button',{name:'Use my runtime folders',exact:true}).click();
 await expect(page.locator('.registration:visible').getByRole('textbox',{name:'Installation directory',exact:true})).toBeVisible();
 await revealPagedControl(panel.getByRole('button',{name:'Choose dynamic folder…',exact:true,includeHidden:true}));await panel.getByRole('button',{name:'Choose dynamic folder…',exact:true}).click();
 await expect(panel.getByRole('textbox',{name:'Dynamic runtime folder',exact:true})).toHaveValue('D:/My Halo Library');
 await expect(panel).toContainText('player_mods');
 await panel.getByRole('button',{name:'Download selected engine',exact:true}).focus();await page.keyboard.press('Enter');
 await expect(panel.getByRole('button',{name:'Install & connect engine',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__dynamicRequests)).toEqual([{packageId:'chupathingy',contentRegistrationId:null,dynamicRoot:'D:/My Halo Library'}]);
});


for(const [width,height]of [[800,600],[1280,720],[1366,768],[1500,950],[1920,1080],[2560,1080],[3440,1440],[5120,1440]])test('compact control surfaces remain reachable at '+width+'x'+height,async({page},info)=>{
 test.setTimeout(90000);await page.setViewportSize({width,height});await mockDesktop(page);
 const evidence:any={width,height,surfaces:[]};
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
 evidence.surfaces.push(await auditPagedSurface(page.locator('[data-surface="navigation"]')));
 const settings=page.locator('.gs-navigation-drawer').getByRole('button',{name:'Settings & tools',exact:true,includeHidden:true});await revealPagedControl(settings);await settings.click();
 for(const title of ['Tools','Runtime setup','Packs','Preferences']){
  await page.getByRole('tab',{name:title,exact:true}).click();
  evidence.surfaces.push(await auditPagedSurface(page.locator('.games-tools-pane:visible > .gs-paged-surface')));
 }
 const menu=await openViewMenu(page);evidence.surfaces.push(await auditPagedSurface(menu.locator('[data-surface="view-menu"]')));await page.keyboard.press('Escape');
 await page.getByLabel('File menu',{exact:true}).click();evidence.surfaces.push(await auditPagedSurface(page.locator('[data-surface="file-menu"]')));await page.keyboard.press('Escape');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await info.attach('control-bounds',{body:JSON.stringify(evidence,null,2),contentType:'application/json'});
});


test('compact first-run workspace keeps the complete setup reachable by scrolling',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page,null);await chooseTool(page,'Start here');
 await auditPagedSurface(page.locator('[data-surface="get-started"]'));
});



for(const [width,height] of [[800,400],[800,600],[1280,600]])test('Level editor Tools menu commands receive clicks at '+width+'x'+height,async({page})=>{
 await page.setViewportSize({width,height});await mockDesktop(page);
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await page.getByLabel('More workspace drawers',{exact:true}).click();
 await auditPagedSurface(page.locator('[data-surface="tools-menu"]'));
 const menu=page.getByRole('menu',{name:'Workspace drawers',exact:true});
 const box=await menu.boundingBox();
 expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.y+box!.height).toBeLessThanOrEqual(height);
 await page.keyboard.press('Escape');await openDrawer(page,'Inspector');
 await expect(page.getByRole('region',{name:'Inspector panel',exact:true})).toBeVisible();
});

test('walkthrough can be started manually and completed through every existing step',async({page})=>{
 test.setTimeout(90000);await mockDesktop(page);await openDrawer(page,'Help');
 const start=page.getByRole('button',{name:'Start walkthrough',exact:true,includeHidden:true});await revealPagedControl(start);await start.click();
 const seen:string[]=[];for(let step=0;step<24;step++){
  const tour=page.locator('.gs-walkthrough');await expect(tour).toBeVisible();
  const heading=await tour.locator('strong').innerText();expect(seen).not.toContain(heading);seen.push(heading);
  const finish=tour.getByRole('button',{name:'Finish walkthrough',exact:true,includeHidden:true});
  if(await finish.count()){await revealPagedControl(finish);await finish.click();break;}
  const next=tour.getByRole('button',{name:/^Next:/,includeHidden:true});await revealPagedControl(next);await next.click();
 }
 expect(seen).toHaveLength(17);await expect(page.locator('.gs-walkthrough')).toHaveCount(0);
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await expect((await pagedControl(page,'checkbox','Guided workspace walkthrough'))).not.toBeChecked();
});

test('OpenH1 has a community flavor setup action without pretending Windows VR is verified',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='managed_runtime_packages'?Promise.resolve([{id:'openh1',name:'OpenH1 Windows',version:'build-1845',runtimeId:'openCe',releasePage:'https://github.com/OpenH1/OpenH1/releases/tag/build-1845',bytes:20893816,vrVerified:false}]):original(command,args);});await openStudioMenu(page);
 await page.keyboard.press('Escape');
 await chooseTool(page,'Settings & tools');
 const flavor = page.getByRole('combobox',{name:'Community engine flavor',exact:true});
 if(!await flavor.isVisible()){
  await page.getByRole('button',{name:/ChupathingyCE/}).first().click();
 }
 await flavor.selectOption('setup:openh1');
 await expect(page.getByRole('heading',{name:'Games & tools',exact:true})).toBeVisible();
 await expect(page.getByRole('tab',{name:'Runtime setup',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('combobox',{name:'Engine to download',exact:true})).toHaveValue('openh1');
 await expect(page.getByText('Desktop build; Windows VR not verified.',{exact:false})).toBeVisible();
});

test('UI scale is saved, resettable and requested through the native WebView API',async({page})=>{
 await mockDesktop(page);await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 const scale=page.getByRole('combobox',{name:'UI scale',exact:true,includeHidden:true});await revealPagedControl(scale);await scale.selectOption('1.25');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='plugin:webview|set_webview_zoom').at(-1)?.args.value)).toBe(1.2);
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();await revealPagedControl(scale);await expect(scale).toHaveValue('1.25');
 const reset=page.getByRole('button',{name:'Reset UI scale',exact:true,includeHidden:true});await revealPagedControl(reset);await reset.click();await expect(scale).toHaveValue('auto');
});


test('docked drawers resize the same canvas; floating restores its space',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 const viewport=page.getByTestId('viewport'),canvas=viewport.locator('canvas');await expect(canvas).toHaveCount(1);
 await canvas.evaluate(node=>{(window as any).__dockCanvas=node;});
 const full=(await viewport.boundingBox())!;
 await openDrawer(page,'Inspector');const panel=page.getByRole('region',{name:'Inspector panel',exact:true});
 await expect.poll(async()=>{const a=await viewport.boundingBox(),b=await panel.boundingBox();return !!a&&!!b&&a.x+a.width<=b.x+1&&a.width<full.width-200;}).toBe(true);
 expect(await canvas.evaluate(node=>node===(window as any).__dockCanvas)).toBe(true);
 await page.getByLabel('Inspector drawer options',{exact:true}).click();await page.getByLabel('Inspector position',{exact:true}).selectOption('float');
 await expect.poll(async()=>Math.round((await viewport.boundingBox())!.width)).toBe(Math.round(full.width));
 await page.keyboard.press('Escape');await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
 const navigation=page.locator('.gs-navigation-drawer');await expect.poll(async()=>{const a=await viewport.boundingBox(),b=await navigation.boundingBox();return !!a&&!!b&&a.x>=b.x+b.width;}).toBe(true);
 await page.keyboard.press('Escape');await expect.poll(async()=>Math.round((await viewport.boundingBox())!.width)).toBe(Math.round(full.width));
 expect(await canvas.evaluate(node=>node===(window as any).__dockCanvas)).toBe(true);
});

test('cache limits are validated, sent to native reuse and persist across reload',async({page})=>{
 await mockDesktop(page);await mockStorageControls(page);await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
 const summary=page.getByText('Preview memory & graphics',{exact:true,includeHidden:true});await revealPagedControl(summary);await summary.click();
 const limit=page.getByRole('spinbutton',{name:'Reusable preview cache',exact:true,includeHidden:true});await revealPagedControl(limit);await limit.fill('16');
 const nativeLimit=page.getByRole('spinbutton',{name:'Native map data cache',exact:true,includeHidden:true});await revealPagedControl(nativeLimit);await nativeLimit.fill('32');
 const save=page.getByRole('button',{name:'Save preview limits',exact:true,includeHidden:true});await revealPagedControl(save);await save.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='set_inspection_cache_budget').at(-1)?.args.bytes)).toBe(32*1024**2);
 await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('spark.previewBudgets.v1')??'null')?.decodedMiB)).toBe(16);
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();await revealPagedControl(summary);await summary.click();await revealPagedControl(limit);await expect(limit).toHaveValue('16');await revealPagedControl(nativeLimit);await expect(nativeLimit).toHaveValue('32');
});


test('three-route seam is one source edit with retained route controls and per-route source diagnostics',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const click=async(name:string)=>{const button=panel.getByRole('button',{name,exact:true,includeHidden:true});await revealPagedControl(button);await button.click();};
 const summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();await click('Plan connected tunnel');await panel.locator('.bsp-route-options>summary').click();await click('Make three-route seam');
 await expect(panel.getByLabel('Seam route requirements')).toContainText('Player cave: drafted');await expect(panel.getByLabel('Seam route requirements')).toContainText('Canyon tops: drafted');
 const route=panel.getByRole('combobox',{name:'Connection route',exact:true,includeHidden:true});await revealPagedControl(route);await route.selectOption('highGround');
 await click('Pick ridge start on this BSP');
 await expect(page.getByRole('button',{name:'Cancel ridge selection',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Cancel ridge selection',exact:true}).click();
 await click('Pick ridge end on donor BSP');
 await expect(page.getByRole('button',{name:'Cancel ridge selection',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Cancel ridge selection',exact:true}).click();
 await click('Widen ridge for Warthog');
 const width=panel.getByRole('spinbutton',{name:'Tunnel width',exact:true,includeHidden:true});await revealPagedControl(width);await width.fill('4.5');await width.press('Enter');
 await click('Apply connection');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.highGround?.width)).toBe(4.5);
 const saved=await page.evaluate(()=>(window as any).__sparkMock.saved);expect(saved.bspAssembly.infantryTunnel).toBeTruthy();expect(saved.bspAssembly.highGround.points).toHaveLength(6);expect(saved.bspAssembly.tunnelWidth).toBe(6);
 await page.keyboard.press('Control+z');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.bspAssembly??null)).toBeNull();
 await page.keyboard.press('Control+Shift+z');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.highGround?.width)).toBe(4.5);
 await chooseTool(page,'Features & workflows');await chooseTool(page,'Level editor');await revealPagedControl(route);await expect(route).toHaveValue('highGround');await revealPagedControl(width);await expect(width).toHaveValue('4.5');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   const result=await invoke(command,args);if(command!=='preview_bsp_assembly')return result;
   return {...result,sourcePreflight:{blockedFaces:1,lightingRisks:0,lightingExamples:[],examples:[{triangle:19,overlapsTriangle:12,material:'collision',center:[2,3,4],reason:'coplanar collision faces overlap'}]},routeClearance:[{label:'Primary connection',width:6,clearHeight:4,walkSamples:14},{label:'Infantry tunnel',width:2,clearHeight:1.6,walkSamples:14},{label:'High-ground route',width:4.5,clearHeight:8,walkSamples:14}]};
 };});
 await click('Preview joined seam & clearance');await expect(panel).toContainText('High-ground route: 14 center samples');
 await expect(panel.getByRole('alert').filter({hasText:'Native build blocked'})).toContainText('coplanar collision faces overlap with triangle 12');
 expect((await page.evaluate(()=>(window as any).__sparkMock.saved)).source).toEqual(saved.source);
 await click('Build & playtest connection');await expect(page.getByRole('heading',{name:'Build & playtest',exact:true})).toBeVisible();
});


test('Construction refuses to apply a draft with a failed native clearance check', async ({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{
  const w=window as any, invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='preview_bsp_assembly'&&args.draft
   ? Promise.reject(Error('Base and donor BSP volumes intersect. Move the donor clear.'))
   : invoke(command,args);
 });
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await (await constructionControl(page,'button','Plan connected tunnel')).click();
 await (await constructionControl(page,'button','Apply connection')).click();
 await expect(panel).toContainText('Base and donor BSP volumes intersect');
 expect(await page.evaluate(()=>(window as any).__sparkMock.staged?.bspAssembly??null)).toBeNull();
 await expect(panel.getByRole('button',{name:'Remove connection',exact:true})).toBeDisabled();
});

test('Construction applies and saves a flat land bridge with a separate cave', async ({page}) => {
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   const value=await invoke(command,args);
   return command==='plan_bsp_assembly'
    ? {...value,tunnelPoints:[[0,0,0],[40,0,1]],tunnelWidth:6,tunnelHeight:4,openRoad:true,terrainSeam:{
      shoulderWidth:8,bankHeight:0,baseShaderPath:'fixture/grass',donorShaderPath:'fixture/snow',
     }}
    :value;
  };
 });
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await (await constructionControl(page,'button','Plan adjacent terrain')).click();
 await (await constructionControl(page,'button','Add flat land bridge & cave')).click();
 await expect(await constructionControl(page,'combobox','Connection route')).toHaveValue('highGround');
 await (await constructionControl(page,'button','Apply connection')).click();
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.highGround?.width)).toBe(6);
 const saved=await page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly);
 expect(saved.highGround.points[2][2]).toBe(saved.highGround.points[3][2]);
 expect(saved.infantryTunnel.points[1][1]).toBeGreaterThan(0);
 expect(saved.highGround.points[2][1]).toBeLessThan(0);
 expect(saved.tunnelPoints).toEqual([[0,0,0],[40,0,1]]);
 await page.keyboard.press('Control+z');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.bspAssembly??null)).toBeNull();
});

test('Construction picks the two draft landings without moving an authored bend', async ({page}) => {
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{
  const w=window as any, invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   const value=await invoke(command,args);
   if(command!=='plan_bsp_assembly')return value;
   w.__landingDonorHash=value.donorSource.sha256;
   return {...value,translation:[5,10,2],yawDegrees:90,tunnelPoints:[[0,0,0],[3,2,0],[8,4,1]]};
  };
 });
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await (await constructionControl(page,'button','Plan connected tunnel')).click();
 await (await constructionControl(page,'button','Pick donor landing')).click();
 const cancel=page.getByRole('button',{name:'Cancel landing selection',exact:true});
 await expect(cancel).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.some((row:any)=>row.command==='open_bsp_assembly_donor'))).toBe(true);
 await page.evaluate(async()=>{
  const module='/src/mapSession.ts';
  const {writeMapSession}=await import(module);
  writeMapSession('a','world.surface-selection',{sourceHash:'f'.repeat(64),bspIndex:0,shaderTagId:1,triangle:0,point:[1,0,2]});
 });
 await expect(cancel).toBeVisible();
 await page.evaluate(async()=>{
  const module='/src/mapSession.ts';
  const {writeMapSession}=await import(module);
  writeMapSession('a','world.surface-selection',{sourceHash:(window as any).__landingDonorHash,bspIndex:0,shaderTagId:1,triangle:0,point:[1,0,2]});
 });
 await expect(cancel).toBeHidden();
 await (await constructionControl(page,'button','Pick current BSP landing')).click();
 await expect(cancel).toBeVisible();
 await page.evaluate(async()=>{
  const module='/src/mapSession.ts';
  const {writeMapSession}=await import(module);
  writeMapSession('a','world.surface-selection',{sourceHash:(window as any).__sparkMock.projects.a.project.source.sha256,bspIndex:0,shaderTagId:1,triangle:0,point:[-1,-2,0]});
 });
 await expect(cancel).toBeHidden();
 await (await constructionControl(page,'button','Apply connection')).click();
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.tunnelPoints)).toEqual([[-1,-2,0],[3,2,0],[5,11,4]]);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly??null)).toBeNull();
 await page.keyboard.press('Control+Shift+z');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.tunnelPoints)).toEqual([[-1,-2,0],[3,2,0],[5,11,4]]);
});

test('three-route Construction controls use one reachable scrolling drawer',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});const summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await panel.getByRole('button',{name:'Plan connected tunnel',exact:true}).click();
 await panel.getByText('More route options',{exact:true}).click();
 await panel.getByRole('button',{name:'Make three-route seam',exact:true}).click();
 const route=panel.getByRole('combobox',{name:'Connection route',exact:true,includeHidden:true});await revealPagedControl(route);await route.selectOption('highGround');
 for(const [width,height] of [[800,600],[1500,950]]){await page.setViewportSize({width,height});await auditPagedSurface(panel.locator('.gs-paged-surface').first());}
 const view=panel.locator('.gs-page-viewport').first();await view.focus();await page.keyboard.press('End');
 const top=await view.evaluate(node=>node.scrollTop);expect(top).toBeGreaterThan(30);
 await panel.getByRole('button',{name:'Close Construction',exact:true}).click();await openDrawer(page,'Construction');
 await expect.poll(()=>view.evaluate((node,expected)=>Math.abs(node.scrollTop-expected),top)).toBeLessThan(2);
});


async function constructionControl(page:Page,role:'button'|'spinbutton'|'checkbox'|'combobox',name:string){
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const control=panel.getByRole(role,{name,exact:true,includeHidden:true});
 const precision=control.locator('xpath=ancestor::details[contains(@class,"bsp-precision") and not(@open)]/summary');
 if(await precision.count()){await revealPagedControl(precision);await precision.click();}
 await revealPagedControl(control);return control;
}

test('corner Monitor has silhouette feedback without a square frame and leaves File close by',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const monitor=page.getByRole('button',{name:'Toggle workspace navigation',exact:true}),portrait=page.locator('.gs-spark-emblem');
 for(const [width,height]of [[800,600],[1500,950],[3440,1440]]){
  await page.setViewportSize({width,height});await monitor.hover();await page.keyboard.press('Tab');await monitor.focus();
  const frame=await monitor.evaluate(node=>{const style=getComputedStyle(node);return {shadow:style.boxShadow,outline:style.outlineStyle,before:getComputedStyle(node,'::before').content,after:getComputedStyle(node,'::after').content};});
  expect(frame).toEqual({shadow:'none',outline:'none',before:'none',after:'none'});
  const orb=await portrait.boundingBox(),file=await page.getByLabel('File menu',{exact:true}).boundingBox();
  expect(file!.x-orb!.x-orb!.width).toBeGreaterThanOrEqual(0);expect(file!.x-orb!.x-orb!.width).toBeLessThanOrEqual(12);
  await expect(portrait).toHaveCSS('filter',/drop-shadow/);
 }
 await monitor.press('Enter');await expect(page.locator('.gs-navigation-drawer')).toBeVisible();await page.keyboard.press('Escape');await expect(monitor).toBeFocused();
});

test('a flat terrain connector preserves source boundaries and can be shaped through the same controls',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  const result=await original(command,args);return command==='plan_bsp_assembly'&&args.terrainSeam?{...result,openRoad:true,terrainSeam:{shoulderWidth:8,bankHeight:4,baseShaderPath:'fixture/grass',donorShaderPath:'fixture/snow',bearingDegrees:-90}}:result;
 };});
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');const panel=page.getByRole('region',{name:'Construction panel',exact:true}),summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await (await constructionControl(page,'button','Plan adjacent terrain')).click();
 await expect(await constructionControl(page,'spinbutton','Terrain bank height')).toHaveValue('4');
 const spacing=await constructionControl(page,'spinbutton','Distance between BSP landings');
 const shorter=Number(await spacing.inputValue())-2;
 await spacing.fill(String(shorter));await spacing.press('Enter');
 await expect.poll(()=>page.evaluate(()=>{
  const draft=(window as any).__sparkMock.calls.filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft;
  const a=draft?.tunnelPoints[0],b=draft?.tunnelPoints.at(-1);
  return a&&b?Math.hypot(b[0]-a[0],b[1]-a[1]):null;
 })).toBeCloseTo(shorter,2);
 const grade=await constructionControl(page,'checkbox','Grade full road width');
 await expect(grade).not.toBeChecked();await grade.check();
 await (await constructionControl(page,'button','Start with flat connector')).click();await expect(await constructionControl(page,'spinbutton','Terrain bank height')).toHaveValue('0');
 await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.terrainSeam)).toEqual({shoulderWidth:8,bankHeight:0,baseShaderPath:'fixture/grass',donorShaderPath:'fixture/snow',bearingDegrees:-90,gradeRoad:true});const saved=await page.evaluate(()=>(window as any).__sparkMock.saved);
 const points=saved.bspAssembly.tunnelPoints,donor=saved.bspAssembly.donorSource;
 const height=await constructionControl(page,'spinbutton','Terrain bank height');await height.fill('2');await height.press('Enter');await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.terrainSeam?.bankHeight)).toBe(2);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.terrainSeam?.bankHeight)).toBe(0);
 const final=await page.evaluate(()=>(window as any).__sparkMock.saved);expect(final.bspAssembly.tunnelPoints).toEqual(points);expect(final.bspAssembly.donorSource).toEqual(donor);
 await chooseTool(page,'Features & workflows');await chooseTool(page,'Level editor');await expect(await constructionControl(page,'spinbutton','Terrain bank height')).toHaveValue('0');
 await expect(await constructionControl(page,'checkbox','Grade full road width')).toBeChecked();
});


test('workspace switcher and Tools stay compact single-column command lists',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 for(const [width,height]of [[800,600],[1500,950]]){
  await page.setViewportSize({width,height});await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();const drawer=page.locator('.gs-navigation-drawer');await expect(drawer).toBeVisible();
  const box=await drawer.boundingBox();expect(box!.width).toBeLessThanOrEqual(300);expect(box!.y+box!.height).toBeLessThanOrEqual(height-28);
  await auditPagedSurface(drawer.locator('[data-surface="navigation"]'));await page.keyboard.press('Escape');
  const tools=page.locator('.gs-tools-menu');await tools.locator('summary').click();await expect(tools.getByRole('menu',{name:'Workspace drawers',exact:true})).toBeVisible();
  expect((await tools.getByRole('menu',{name:'Workspace drawers',exact:true}).boundingBox())!.width).toBeLessThanOrEqual(270);await auditPagedSurface(tools.locator('[data-surface="tools-menu"]'));await page.keyboard.press('Escape');
 }
});


test('edge-section sliders preview an unsaved arch with an exact reported budget, then Apply is undoable',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  const value=await original(command,args);if(command==='plan_bsp_assembly'){const edge={sourceSha256:'a'.repeat(64),bspIndex:0,vertices:[[0,0,0],[0,4,0]],point:[0,2,0]};return {...value,sections:[{id:'fixture-section',name:'Existing doorway',points:[[0,2,0],[20,2,0]],width:4,height:3,shaderPath:'synthetic/stone',archSegments:6,edges:[edge,edge]}]};}
  if(command==='preview_bsp_assembly')return {...value,connectorTriangles:60,outputTriangles:240};return value;
 };});
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');const panel=page.getByRole('region',{name:'Construction panel',exact:true}),summary=panel.locator('.bsp-assembly>summary');await revealPagedControl(summary);await summary.click();
 await (await constructionControl(page,'button','Plan connected tunnel')).click();
 const beforePreview=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project'||call.command==='update_project').length);
 await (await constructionControl(page,'button','Preview draft & triangles')).click();
 await expect(panel.getByText('Connector preview ready',{exact:true})).toHaveAttribute('title',/Connector: 60 triangles/);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project'||call.command==='update_project').length)).toBe(beforePreview);
 await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');
 await (await constructionControl(page,'combobox','Connection route')).selectOption('section:fixture-section');
 const width=await constructionControl(page,'slider','Seam preview width');await width.focus();await width.press('ArrowRight');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((r:any)=>r.command==='preview_bsp_assembly').at(-1)?.args.draft?.sections[0].width)).toBe(4.1);
 await expect(panel.getByText('Connector preview ready',{exact:true})).toHaveAttribute('title',/Connector: 60 triangles/);
 const facets=await constructionControl(page,'slider','Seam arch facets');await facets.focus();await facets.press('ArrowUp');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((r:any)=>r.command==='preview_bsp_assembly').at(-1)?.args.draft?.sections[0].archSegments)).toBe(7);
 const radius=await constructionControl(page,'spinbutton','Tunnel arch radius');await radius.fill('2.3');await radius.press('Enter');
 const height=await constructionControl(page,'slider','Seam preview height');await height.focus();await height.press('ArrowDown');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((r:any)=>r.command==='preview_bsp_assembly').at(-1)?.args.draft?.sections[0].height)).toBe(2.9);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((r:any)=>r.command==='preview_bsp_assembly').at(-1)?.args.draft?.sections[0].width)).toBe(4.6);
 const beforeApply=await page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.sections[0]);
 expect(beforeApply.width).toBe(4);expect(beforeApply.archSegments).toBe(6);expect(beforeApply.height).toBe(3);
 await (await constructionControl(page,'button','Apply connection')).click();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.sections[0].width)).toBe(4.6);
 const appliedSection=await page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.sections[0]);expect(appliedSection.archSegments).toBe(7);expect(appliedSection.height).toBe(2.9);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.sections[0].width)).toBe(4);
 const restoredSection=await page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.sections[0]);expect(restoredSection.archSegments).toBe(6);expect(restoredSection.height).toBe(3);
 const stitching=panel.locator('.bsp-edge-controls > summary');await revealPagedControl(stitching);await stitching.click();
 await (await constructionControl(page,'button','Pick edge in this BSP')).click();await expect(page.getByRole('button',{name:'Cancel edge selection',exact:true}).first()).toBeVisible();
});

test('Alt drag selects multiple objects in the level viewport', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const baseline = (window as any).__sparkMock.projects.a;
    const rows = [-0.25, 0.25].map((x, index) => ({
      id: 'marquee-' + index, name: 'Marker ' + index, kind: 'Marker', tagId: null,
      position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true,
      sourceOffset: null, rotationOffset: null, assetId: null,
    }));
    baseline.project.scene = rows;
    baseline.inspection.objects = rows;
  });
  await openFixture(page); await chooseTool(page,'Level editor');
  const canvas = page.getByTestId('viewport').locator('canvas[data-gs-marquee]').first();
  await expect(canvas).toBeVisible();
  const {x,y,width,height} = (await canvas.boundingBox())!;
  const start = {x:x+width*0.14,y:y+height*0.18};
  expect(await canvas.evaluate((element,p)=>document.elementFromPoint(p.x,p.y)===element,start)).toBe(true);
  await page.keyboard.down('Alt');
  await page.mouse.move(start.x,start.y); await page.mouse.down();
  await page.mouse.move(x+width*0.91,y+height*0.82,{steps:10});
  await expect(page.locator('.viewport-marquee')).toBeVisible();
  await page.mouse.up(); await page.keyboard.up('Alt');
  await expect(page.getByText('2 objects selected',{exact:true})).toBeVisible();
  await expect(page.locator('.viewport-marquee')).toHaveCount(0);
  await page.getByRole('button', {name:'Select whole map', exact:true}).click();
  const selection = page.getByRole('status', {name:'Map selection', exact:true});
  await expect(selection).toContainText('Whole map selected');
  await expect(selection).toContainText('2 placed objects');
  await selection.getByRole('button', {name:'Deselect map', exact:true}).click();
  await expect(selection).toHaveCount(0);
});

test('construction route handles drive the same draft, preview and undo transaction', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  await chooseTool(page,'Level editor');
  await page.getByRole('button',{name:'BSP Connections',exact:true}).click();
  const panel = page.getByRole('region',{name:'Construction panel',exact:true});
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await (await constructionControl(page,'button','Add bend before imported floor')).click();
  await expect(await constructionControl(page,'button','Hide route handles')).toHaveAttribute('aria-pressed','true');
  await (await constructionControl(page,'button','Select destination floor')).click();
  const canvas=page.locator('canvas[data-gs-gizmo]:visible');
  await expect.poll(()=>canvas.count()).toBe(1);
  const g=await canvas.evaluate(node=>{
    const rect=node.getBoundingClientRect(), gizmo=JSON.parse((node as HTMLElement).dataset.gsGizmo!);
    const x=gizmo.handles.X[0], y=gizmo.handles.X[1];
    return {origin:gizmo.objectWorldOrigin,x:rect.x+(x+1)*rect.width/2,y:rect.y+(1-y)*rect.height/2,
      dx:(x-gizmo.origin[0])*rect.width/2,dy:-(y-gizmo.origin[1])*rect.height/2};
  });
  const length=Math.hypot(g.dx,g.dy); expect(length).toBeGreaterThan(1);
  await page.mouse.move(g.x,g.y); await page.mouse.down();
  await page.mouse.move(g.x+g.dx/length*36,g.y+g.dy/length*36,{steps:10}); await page.mouse.up();
  const preview=()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.tunnelPoints);
  await expect.poll(async()=>(await preview())?.length).toBe(3);
  const points=await preview(); expect(points[0][0]).not.toBe(g.origin[0]);
  expect(points[0].slice(1)).toEqual(g.origin.slice(1));
  await (await constructionControl(page,'button','Move neighboring BSP')).click();
  await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(value=>value?JSON.parse(value).objectWorldOrigin:null)).toEqual(points.at(-1));
  await (await constructionControl(page,'button','Hide BSP handle')).click();
  await (await constructionControl(page,'button','Apply connection')).click(); await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.bspAssembly.tunnelPoints)).toEqual(points);
  await page.keyboard.press('Control+z');
  await expect(panel.getByRole('button',{name:'Remove connection',exact:true,includeHidden:true})).toHaveCount(0);
});

test('viewport level yaw holds the entrance and commits one undoable connection edit', async ({page}) => {
  await mockDesktop(page); await openFixture(page); await chooseTool(page,'Level editor');
  await page.getByRole('button',{name:'BSP Connections',exact:true}).click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await page.keyboard.press('Control+s');
  const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly);
  await expect.poll(async()=>(await saved())?.yawDegrees).toBe(0);
  const original=await saved();
  await page.getByRole('button',{name:'Move level',exact:true}).click();
  const yaw=page.getByRole('spinbutton',{name:'Level yaw',exact:true});
  await yaw.fill('30'); await yaw.press('Enter');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls
    .filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.yawDegrees)).toBe(30);
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.yawDegrees).toBe(30);
  expect((await saved()).tunnelPoints).toEqual(original.tunnelPoints);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await saved())?.yawDegrees).toBe(0);
});

test('viewport tunnel transforms rebuild and commit undoable connection edits', async ({page}) => {
  await mockDesktop(page); await openFixture(page);
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    const mesh = {positions:[0,0,-1,1,0,-1,0,1,-1],indices:[0,1,2],
      label:'Synthetic native connection',source:'synthetic',parts:[{name:'synthetic/terrain',indexStart:0,indexCount:3}]};
    w.__TAURI_INTERNALS__.invoke = async (command:string, args:any) => {
      if (command === 'open_bsp_assembly_donor') {
        const donor = await invoke('open_project',{id:args.donorProjectId});
        return {...donor, inspection:{...donor.inspection,mesh,
          tags:[{id:9,class:'sbsp',path:'synthetic/terrain'}]}};
      }
      const result = await invoke(command,args);
      if (command !== 'preview_bsp_assembly' || !args.includeGeometry) return result;
      const { project, inspection } = await invoke('open_project',{ id:args.projectId });
      return {...result, viewport:{projectId:project.id, sourceSha256:inspection.sha256,
        donorSha256:args.draft.donorSource.sha256, assembly:args.draft, retainsBase:true, retainsDonor:true,
        surfaces:[{source:0,mesh}]}};
    };
  });
  await chooseTool(page,'Level editor');
  await page.getByRole('button',{name:'BSP Connections',exact:true}).click();
  await (await constructionControl(page,'button','Plan connected tunnel')).click();
  await (await constructionControl(page,'button','Apply connection')).click();
  await page.keyboard.press('Control+s');
  const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.tunnelWidth);
  await expect.poll(saved).toBeGreaterThan(0);
  const original=await saved();
  const canvas = page.getByTestId('viewport').locator('canvas[data-gs-camera]').first();
  await expect(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  const {position, target} = JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
  const camera = new PerspectiveCamera(55,bounds.width / bounds.height,0.03,20000);
  camera.position.fromArray(position);
  camera.up.set(0,0,1);
  camera.lookAt(...target as [number,number,number]);
  camera.updateMatrixWorld(true);
  const body = new Vector3(5,0,0.5).project(camera);
  await page.mouse.click(bounds.x + (body.x + 1) * bounds.width / 2, bounds.y + (1 - body.y) * bounds.height / 2);
  await expect(page.getByRole('slider',{name:'Tunnel width',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Move passage',exact:true}).click();
  const square=page.getByRole('button',{name:'Drag passage square',exact:true});
  const handle=(await square.boundingBox())!;
  const hit=await square.evaluate(button=>{
    const r=button.getBoundingClientRect();
    const element=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return element===button ? 'square' : element?.outerHTML.slice(0,220);
  });
  expect(hit).toBe('square');
  const startingPoints=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.tunnelPoints);
  const points=await startingPoints();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down();
  await page.mouse.move(handle.x+handle.width/2+46,handle.y+handle.height/2+18,{steps:6});
  await page.mouse.up();
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.tunnelPoints)).not.toEqual(points);
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).not.toEqual(points);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).toEqual(points);
  const editPoints=page.getByRole('button',{name:'Edit points',exact:true});
  if (await editPoints.isVisible()) await editPoints.click();
  const width=page.getByRole('slider',{name:'Tunnel width',exact:true});
  const previews = () => page.evaluate(() => (window as any).__sparkMock.calls
    .filter((row:any) => row.command === 'preview_bsp_assembly').length);
  await width.focus();
  const beforeResize = await previews();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await expect(width).toHaveValue(String(Math.round((original + 0.2) * 10) / 10));
  expect(await previews()).toBe(beforeResize);
  await page.keyboard.up('ArrowRight');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.tunnelWidth)).toBeGreaterThan(original);
  await expect(await constructionControl(page,'button','Remove connection')).toBeEnabled();
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toBeGreaterThan(original);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(saved).toBe(original);
  const yaw = page.getByRole('spinbutton',{name:'Tunnel yaw',exact:true});
  await yaw.fill('30');
  await yaw.press('Enter');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls
    .filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.tunnelPoints)).not.toEqual(points);
  await expect(yaw).toHaveValue('30');
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).not.toEqual(points);
  const rotated = await startingPoints();
  const length = page.getByRole('spinbutton',{name:'Tunnel length',exact:true});
  await length.fill('12');
  await length.press('Enter');
  await expect(length).toHaveValue('12');
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).not.toEqual(rotated);
  const stretched = await startingPoints();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).toEqual(rotated);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+s');
  await expect.poll(startingPoints).toEqual(stretched);
  const beforeReopen = await previews();
  await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();
  await chooseTool(page,'Map library');
  await openFixture(page);
  await chooseTool(page,'Level editor');
  await expect.poll(previews).toBeGreaterThan(beforeReopen);
  await expect(page.getByTestId('assembly-source-status')).not.toHaveAttribute('data-joined-triangles','0');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls
    .filter((row:any)=>row.command==='preview_bsp_assembly').at(-1)?.args.draft?.tunnelPoints)).toEqual(stretched);
});

test('an inherited connector can be applied and saved as an in-place native edit', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(async () => {
    const w = window as any, {a: base} = w.__sparkMock.projects;
    base.project.source.cacheVersion = base.inspection.header.version = 13;
    base.inspection.mesh.parts = ['Base', 'Connector', 'Island'].map(name => ({
      name, indexStart: 0, indexCount: base.inspection.mesh.indices.length,
    }));
    const plan = await w.__TAURI_INTERNALS__.invoke('plan_bsp_assembly', {
      projectId: 'a', donorProjectId: 'b', donorBspIndex: 0,
    });
    base.project.inheritedBspConnections = [{...plan, donorTitle: 'Test island', separateNativeBsps: true, preserveDonorBsp: true}];
  });
  await openFixture(page); await chooseTool(page, 'Level editor');
  const panel = page.getByRole('region', {name: 'Construction panel', exact: true});
  if (!await panel.isVisible()) await openDrawer(page, 'Construction');
  const summary = panel.locator('.bsp-assembly > summary');
  await revealPagedControl(summary); await summary.click();
  const existing = panel.getByText('Edit a compiled connector', {exact: true});
  await revealPagedControl(existing); await existing.click();
  await (await constructionControl(page, 'button', 'Edit Test island connector')).click();
  await (await constructionControl(page, 'button', 'Add bend before imported floor')).click();
  await expect(panel.getByRole('spinbutton', {name: 'Destination floor X', exact: true, includeHidden: true})).toBeDisabled();
  await expect(panel.getByRole('spinbutton', {name: 'Bend 1 X', exact: true, includeHidden: true})).toBeDisabled();
  const interior = await constructionControl(page, 'spinbutton', 'Bend 2 Y');
  await interior.fill('0.5');
  await interior.press('Tab');
  await (await constructionControl(page, 'button', 'Apply connection')).click();
  await page.keyboard.press('Control+s');
  const saved = () => page.evaluate(() => (window as any).__sparkMock.saved);
  await expect.poll(async () => (await saved())?.bspAssembly?.rebuildNativeConnector).toBe(true);
  const project = await saved();
  expect(project.bspAssembly.tunnelPoints).toEqual([[0,0,0],[4,0,0],[10,0.5,0],[16,0,0],[20,0,0]]);
  expect(project.inheritedBspConnections).toHaveLength(1);
  expect(project.inheritedBspConnections[0].rebuildNativeConnector).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.staged?.bspAssembly ?? null)).toBeNull();
});

test('Chupathingy Live Rebuild saves before building and never retargets another map',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    w.__rebuild={session:null,calls:[]};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
      if(!command.startsWith('runtime_rebuild_'))return invoke(command,args);
      w.__rebuild.calls.push({command,args:structuredClone(args)});
      if(command==='runtime_rebuild_status')return structuredClone(w.__rebuild.session);
      if(command==='runtime_rebuild_start'){
        w.__rebuild.session={id:'synthetic-owned-playtest',projectId:args.projectId,phase:'running',sourceFingerprint:'1'.repeat(64),compiledBuildId:'good',compiledSha256:'a'.repeat(64),gameBuildId:'good',gameSha256:'a'.repeat(64),processId:123,pendingJobId:null,detail:'Synthetic running revision',error:null,consoleTail:''};
      }else if(command==='runtime_rebuild_begin'){
        w.__rebuild.session.phase='rebuilding';w.__rebuild.session.pendingJobId='synthetic-new-build';w.__rebuild.session.detail='Synthetic compile in progress; previous revision retained.';
      }else if(command==='runtime_rebuild_stop'){w.__rebuild.session.phase='stopped';w.__rebuild.session.pendingJobId=null;w.__rebuild.session.processId=null;return null;}
      return structuredClone(w.__rebuild.session);
    };
  });
  await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
  await chooseTool(page,'Level editor');await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('chupathingyCe');await openDrawer(page,'Game connection');
  const controls=page.getByRole('region',{name:'Chupathingy Live Rebuild',exact:true});
  await(await pagedControl(page,'button','Start compiled playtest',controls)).click();
  await expect(controls.getByText('Synthetic running revision',{exact:true})).toBeVisible();
  const callsBefore=await page.evaluate(()=>(window as any).__sparkMock.calls.length);
  await(await pagedControl(page,'button','Live Rebuild',controls)).click();
  await expect(controls.getByRole('button',{name:'Building…',exact:true})).toBeDisabled();
  await expect(controls.getByText(/Game aaaaaaaa/)).toBeVisible();
  const calls=await page.evaluate((before)=>({native:(window as any).__rebuild.calls,source:(window as any).__sparkMock.calls.slice(before)}),callsBefore);
  expect(calls.native.filter((row:any)=>row.command==='runtime_rebuild_begin')).toEqual([{command:'runtime_rebuild_begin',args:{sessionId:'synthetic-owned-playtest'}}]);
  expect(calls.source.some((row:any)=>['save_project','update_project'].includes(row.command))).toBe(true);
  await page.getByRole('button',{name:'Close Game connection',exact:true}).click();await chooseTool(page,'Map library');
  await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
  await chooseTool(page,'Level editor');await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('chupathingyCe');await openDrawer(page,'Game connection');
  await expect(controls.getByText('This window is testing another map.',{exact:false})).toBeVisible();
  await expect(controls.getByRole('button',{name:'Start compiled playtest',exact:true})).toBeDisabled();
  await expect(controls.getByRole('button',{name:'Building…',exact:true})).toBeDisabled();
  await(await pagedControl(page,'button','Stop playtest',controls)).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__rebuild.session.phase)).toBe('stopped');
});


test('setup OpenCE Flavors switches a saved engine and preserves the map source',async({page})=>{
 await mockDesktop(page,null);
 await page.addInitScript(()=>{localStorage.setItem('spark-test-settings',JSON.stringify({onboardingCompleted:false}));});
 await page.goto('/?workspace=get-started');
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;let profiles=['OpenCE','OpenCEFaber','OpenH1'].map((name,i)=>({id:['upstream','faber','openh1'][i],runtimeId:'openCe',root:'D:/Runtimes/'+name,executable:'D:/Runtimes/'+name+'/halo.exe',dataRoot:'D:/SharedHalo',version:null,networkVersion:null}));
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='list_runtime_registrations')return structuredClone(profiles);if(command==='activate_runtime_registration'){w.__sparkMock.calls.push({command,args});if(w.__rejectFlavor)throw Error('Synthetic flavor activation refused');const chosen=profiles.find(p=>p.id===args.registrationId);profiles=[chosen,...profiles.filter(p=>p.id!==chosen.id)];return [];}return original(command,args);};dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
 });
 const choice=page.getByRole('combobox',{name:'Setup OpenCE flavor',exact:true,includeHidden:true});await revealPagedControl(choice);
 await expect(choice.locator('option[value="profile:faber"]')).toHaveCount(1);await expect(choice.locator('option[value="profile:openh1"]')).toHaveCount(1);
 expect(await choice.locator('xpath=ancestor::button').count()).toBe(0);
 const card=page.getByRole('group',{name:'Your Halo edition',exact:true}).getByRole('button',{name:/OpenCE Flavors/,includeHidden:true});
 await expect(card.locator('.gs-halo-emblem svg')).toHaveCount(1);
 const originalSource=await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.source);
 await choice.selectOption('profile:faber');await expect(choice).toHaveValue('profile:faber');await expect(card).toHaveAttribute('aria-pressed','true');
 await page.evaluate(()=>(window as any).__rejectFlavor=true);await choice.selectOption('profile:openh1');await expect(page.locator('.gs-first-setup').getByRole('alert')).toContainText('activation refused');await expect(choice).toHaveValue('profile:faber');await page.evaluate(()=>(window as any).__rejectFlavor=false);
 await choice.selectOption('profile:openh1');await expect(choice).toHaveValue('profile:openh1');
 await (await pagedControl(page,'button','Continue to tools')).click();await expect(page.locator('.gs-first-setup')).toContainText('Your Halo: OpenH1');
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.source)).toEqual(originalSource);
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>['launch_registered_runtime','community_join','prepare_runtime_engine_download'].includes(c.command)))).toBe(false);
});

test('setup OpenCE Flavors opens the existing selected package workflow without downloading',async({page})=>{
 await mockDesktop(page,null);await page.goto('/?workspace=get-started');
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='managed_runtime_packages'?Promise.resolve(['opence','faber','openh1'].map(id=>({id,name:id,runtimeId:'openCe',version:'test',bytes:1,releasePage:'https://example.invalid/author',vrVerified:false}))):original(command,args);});
 const choice=page.getByRole('combobox',{name:'Setup OpenCE flavor',exact:true,includeHidden:true});await revealPagedControl(choice);
 await expect(choice.locator('option[value="setup:opence"]')).toHaveCount(1);await expect(choice.locator('option[value="setup:faber"]')).toHaveCount(1);await expect(choice.locator('option[value="setup:openh1"]')).toHaveCount(1);
 await choice.selectOption('setup:openh1');await expect(page.getByRole('heading',{name:'Games & tools',exact:true})).toBeVisible();
 const engine=page.getByRole('combobox',{name:'Engine to download',exact:true,includeHidden:true});await revealPagedControl(engine);await expect(engine).toHaveValue('openh1');
 await expect(page.locator('.managed-runtimes')).toContainText('Desktop build; Windows VR not verified');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>['prepare_runtime_engine_download','fetch_runtime_engine_download','install_runtime_engine_download','launch_registered_runtime'].includes(c.command)))).toBe(false);
});


test('Start here keeps six compact runtime choices reachable at narrow and ultrawide sizes',async({page})=>{
 test.setTimeout(90000);await mockDesktop(page,null);await page.goto('/?workspace=get-started');
 const group=page.getByRole('group',{name:'Your Halo edition',exact:true});
 await expect(group.getByRole('button')).toHaveCount(6);
 for(const [width,height]of [[800,600],[1280,720],[1366,768],[1500,950],[1920,1080],[2560,1080],[3440,1440],[5120,1440]]){
  await page.setViewportSize({width,height});const surface=page.locator('[data-surface="get-started"]');await auditPagedSurface(surface);
  const choice=page.getByRole('combobox',{name:'Setup OpenCE flavor',exact:true,includeHidden:true});
  await expect(page.getByRole('button',{name:'Continue to tools',exact:true})).toBeInViewport();
  await expect(choice).toBeInViewport();
  const grid=await group.evaluate(element=>({
    gap:getComputedStyle(element).gap,columns:getComputedStyle(element).gridTemplateColumns.split(' ').length,
    height:element.getBoundingClientRect().height,
  }));
  expect(grid.gap).toBe('5px');
  if(width>=1280){expect(grid.columns).toBe(3);expect(grid.height).toBeLessThan(270);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 }
});


test('native lighting preview cannot masquerade as a bake without editable BSP source',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='inspect_source_appearance'?Promise.resolve({sourceSha256:'a'.repeat(64),skyTagId:91,skyPath:'sky/synthetic',environment:{previewEnabled:true,skyColor:[.1,.1,.1],ambientColor:[.6,.6,.6],ambientIntensity:.5,sunColor:[1,1,1],sunIntensity:1,sunAzimuth:-35,sunElevation:50,fogEnabled:false,fogColor:[.3,.4,.5],fogNear:25,fogFar:180},fogMaximumDensity:1,fogStartDistance:0,fogOpaqueDistance:0,skyMesh:null,warnings:[]}):invoke(command,args);
 });
 await openFixture(page);await chooseTool(page,'Level editor');await openDrawer(page,'Inspector');
 const panel=page.locator('.gs-world-environment-panel'),summary=panel.locator(':scope > summary');
 await revealPagedControl(summary);await summary.click();
 const bake=panel.getByRole('button',{name:'Bake lighting & rebuild',exact:true,includeHidden:true});await revealPagedControl(bake);
 await expect(bake).toBeDisabled();await expect(panel).toContainText('Choose a supported map with one scenario sky.');
 const ambient=panel.getByRole('spinbutton',{name:'Ambient brightness',exact:true,includeHidden:true});await revealPagedControl(ambient);await ambient.fill('0.55');await ambient.press('Tab');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.worldEnvironment?.ambientIntensity)).toBe(.55);
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.nativeLighting??null)).toBeNull();
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.source.sha256)).toBe('a'.repeat(64));
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>['quickforge_build','start_build'].includes(c.command)))).toBe(false);
});


for(const failSave of [false,true])test(`native lighting bake ${failSave?'stops when explicit Save fails':'acknowledges the source before compiling'}`,async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('spark-test-forge',JSON.stringify({schemaVersion:1,name:'Synthetic lighting source',template:'customBlank',runtimeId:'mccSteam',gameMode:'slayer',skyPath:'sky/synthetic',buildQuality:'draft',geometry:[],materials:[{id:'metal',name:'Metal',shaderPath:'levels/test/metal',color:[.5,.5,.5]}],spawns:[],objectives:[],placements:[]})));
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Level editor');
 await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();
 const fields=page.locator('.bsp-source-fields'),materials=fields.locator('details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});
 await materials.locator(':scope > summary').click();
 const lighting=fields.locator('.gs-native-bsp-lighting');await lighting.locator(':scope > summary').click();
 const quality=lighting.getByRole('combobox',{name:'Native lighting bake quality',exact:true,includeHidden:true});await revealPagedControl(quality);await quality.selectOption('final');
 await page.evaluate(fail=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__sparkMock.failSave=fail;w.__sparkMock.calls.length=0;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='quickforge_build'){w.__sparkMock.calls.push({command,args});return 'synthetic-lighting-job';}return invoke(command,args);};},failSave);
 const bake=lighting.getByRole('button',{name:'Bake lighting & rebuild',exact:true,includeHidden:true});await revealPagedControl(bake);await bake.click();
 if(failSave){await expect(lighting).toContainText('Synthetic save failure');expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((call:any)=>call.command==='quickforge_build'))).toBe(false);}
 else{
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='quickforge_build').length)).toBe(1);
  const calls=await page.evaluate(()=>(window as any).__sparkMock.calls),saved=calls.findIndex((call:any)=>call.command==='save_project'),build=calls.findIndex((call:any)=>call.command==='quickforge_build');
  expect(saved).toBeGreaterThanOrEqual(0);expect(saved).toBeLessThan(build);expect(calls[saved].args.project.quickForge.nativeLighting).toMatchObject({skyPath:'sky/synthetic',quality:'final'});
  await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).not.toHaveAttribute('aria-description','Unsaved changes');
 }
});

test('private dedicated controls install a server separately and retain typed session ownership',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,base=w.__TAURI_INTERNALS__.invoke;let installed=false,session:any=null;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='runtime_report'){const rows=await base(command,args);return [...rows,{...rows[0],id:'chupathingyCe',name:'Synthetic Chupathingy'}];}
   if(command.startsWith('community_server_'))w.__sparkMock.calls.push({command,args});
   if(command==='community_server_installation')return {installed,version:'v0.9.0c',downloadBytes:22043087,executable:installed?'synthetic/server.exe':null};
   if(command==='community_server_install'){installed=true;return {installed,version:'v0.9.0c',downloadBytes:22043087,executable:'synthetic/server.exe'};}
   if(command==='community_server_start'){session={id:'synthetic-private-session',phase:'ready',detail:'Synthetic native IPC contract only',map:args.request.entries[0].map,gameType:'slayer',processId:42,mapSha256:'a'.repeat(64),serverSha256:'b'.repeat(64),copiedBytes:12,sourceBuildId:null,restarts:0,originalInputsUnchanged:null,status:{version:'0.9.0c',state:'lobby',map:'bloodgulch',gameType:'slayer',players:0,maximumPlayers:2,networkVersion:32,public:false}};return session;}
   if(command==='community_server_status')return session;
   if(command==='community_server_action'){if(args.id!==session.id)throw Error('Not this session');if(args.action==='restart')session.restarts++;else if(args.action==='stop'){session.phase='stopped';session.originalInputsUnchanged=true;}else throw Error('Invalid action');return null;}
   return base(command,args);
  };
 });
 await openFixture(page);const studio=await openStudioMenu(page);await studio.getByLabel('Active Halo runtime',{exact:true}).selectOption('chupathingyCe');await studio.getByLabel('Studio options',{exact:true}).click();await chooseTool(page,'Online');await page.getByRole('button',{name:'Host game',exact:true}).click();
 const host=page.getByRole('region',{name:'Private Chupathingy dedicated server',exact:true});
 await expect(host.getByRole('button',{name:'Start private dedicated server',exact:true})).toBeDisabled();await host.getByRole('button',{name:'Download verified server · 21 MB',exact:true}).click();
 await expect(host.getByRole('checkbox',{name:/Use current CE build/})).toBeDisabled();
 await host.getByRole('button',{name:'Start private dedicated server',exact:true}).click();await expect(host.getByRole('button',{name:'Stop server',exact:true})).toBeVisible();await host.getByRole('button',{name:'Restart map',exact:true}).click();await host.getByRole('button',{name:'Stop server',exact:true}).click();await expect(host.getByRole('button',{name:'Start private dedicated server',exact:true})).toBeEnabled({timeout:10000});
 const calls=await page.evaluate(()=>(window as any).__sparkMock.calls),start=calls.find((c:any)=>c.command==='community_server_start');expect(start.args.request).toMatchObject({runtimeId:'chupathingyCe',mode:'multiplayer',network:'lan',public:false,listGames:false});expect(start.args.projectId).toBeNull();expect(start.args.clientAddresses).toEqual(['127.0.0.3']);expect(calls.filter((c:any)=>c.command==='community_server_action').map((c:any)=>c.args)).toEqual([{id:'synthetic-private-session',action:'restart'},{id:'synthetic-private-session',action:'stop'}]);expect(calls.some((c:any)=>c.command==='install_runtime_engine_download'||c.command==='launch_registered_runtime')).toBe(false);
 await expect(host).toContainText('persistent Extraction are not supplied by a playlist');
 await expect(host).toContainText('Last server observation');
});


for(const failSave of [false,true])test(`dedicated Live Rebuild ${failSave?'retains the session when Save fails':'saves first and keeps game identity while compiling'}`,async({page})=>{
 await mockDesktop(page);
 await page.evaluate(fail=>{
  const w=window as any,base=w.__TAURI_INTERNALS__.invoke;
  w.__sparkMock.failSave=fail;
  w.__dedicated={id:'owned-dedicated',projectId:'a',phase:'inGame',detail:'Synthetic running revision',map:'synthetic@ce',gameType:'slayer',processId:42,mapSha256:'a'.repeat(64),compiledSha256:'a'.repeat(64),gameSha256:'a'.repeat(64),sourceFingerprint:'b'.repeat(64),pendingJobId:null,error:null,serverSha256:'c'.repeat(64),copiedBytes:100,sourceBuildId:'good',restarts:0,originalInputsUnchanged:null,status:null};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='runtime_report'){const rows=await base(command,args);return [...rows,{...rows[0],id:'chupathingyCe',name:'Synthetic Chupathingy'}];}
   if(command==='community_server_installation')return {installed:true,version:'v0.9.0c'};
   if(command==='community_server_status')return structuredClone(w.__dedicated);
   if(command==='community_server_action'){
    w.__sparkMock.calls.push({command,args:structuredClone(args)});
    if(args.action==='rebuild'){w.__dedicated.pendingJobId='next';w.__dedicated.detail='Synthetic native compile pending';}
    else if(args.action==='stop')w.__dedicated.phase='stopped';
    return null;
   }
   return base(command,args);
  };
 },failSave);
 await openFixture(page);const value=page.getByRole('spinbutton',{name:'Velocity',exact:true});await value.fill('38');await value.press('Tab');const studio=await openStudioMenu(page);await studio.getByLabel('Active Halo runtime',{exact:true}).selectOption('chupathingyCe');await studio.getByLabel('Studio options',{exact:true}).click();await chooseTool(page,'Online');await page.getByRole('button',{name:'Host game',exact:true}).click();
 const host=page.getByRole('region',{name:'Private Chupathingy dedicated server',exact:true}),rebuild=host.getByRole('button',{name:'Live Rebuild · restart round',exact:true});
 await expect(rebuild).toBeEnabled();await expect(host.getByRole('checkbox',{name:/Use current CE build/})).toBeChecked();await page.evaluate(()=>(window as any).__sparkMock.calls.length=0);await rebuild.click();
 const calls=await page.evaluate(()=>(window as any).__sparkMock.calls),build=calls.findIndex((row:any)=>row.command==='community_server_action'&&row.args.action==='rebuild'),saved=calls.findIndex((row:any)=>row.command==='save_project');
 if(failSave){await expect(host).toContainText('Synthetic save failure');expect(build).toBe(-1);await expect(rebuild).toBeEnabled();}
 else{expect(saved).toBeGreaterThanOrEqual(0);expect(build).toBeGreaterThan(saved);await expect(page.getByRole('button',{name:'Save changes',exact:true})).toHaveCount(0);expect(calls[build].args).toEqual({id:'owned-dedicated',action:'rebuild',projectId:'a',confirmedRestart:true});await expect(host.getByRole('button',{name:'Building…',exact:true})).toBeDisabled();await expect(host.getByRole('button',{name:'Restart map',exact:true})).toBeDisabled();}
 await expect(host).toContainText('Game aaaaaaaa');
 await page.evaluate(()=>(window as any).__sparkMock.failSave=false);
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Online');await page.getByRole('button',{name:'Host game',exact:true}).click();
 await expect(host.getByRole('checkbox',{name:/Use current CE build/})).not.toBeChecked();await expect(host).toContainText("Return to this server's project");await expect(host.getByRole('button',{name:failSave?'Live Rebuild · restart round':'Building…',exact:true})).toBeDisabled();await expect(host.getByRole('button',{name:'Stop server',exact:true})).toBeEnabled();
});

test('stopped dedicated session retains reachable controls after failed rebuild at fractional layout widths',async({page})=>{
 test.setTimeout(90000);await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,base=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='runtime_report'){const rows=await base(command,args);return [...rows,{...rows[0],id:'chupathingyCe',name:'Synthetic Chupathingy'}];}
   if(command==='community_server_installation')return {installed:true,version:'v0.9.0c'};
   if(command==='community_server_status')return {id:'stopped-owned',projectId:'a',phase:'stopped',detail:'Owned dedicated session stopped; disposable copies removed. Ordinary hosting is not persistent Extraction or AI Apocalypse acceptance.',map:'c48_workshop_owner@ce',gameType:'slayer',processId:null,mapSha256:'b'.repeat(64),compiledSha256:'b'.repeat(64),gameSha256:null,sourceFingerprint:'c'.repeat(64),pendingJobId:null,error:"Build does not belong to this project's validated history",serverSha256:'d'.repeat(64),copiedBytes:541644381,sourceBuildId:'0c4d2580-11fa-406e-9fee-358f7460a2d3',restarts:2,originalInputsUnchanged:true,status:{version:'0.9.0c',state:'in_game',map:'c48_workshop_owner@ce',gameType:'slayer',players:2,maximumPlayers:128,networkVersion:32,public:false}};
   return base(command,args);
  };
 });
 await openFixture(page);const studio=await openStudioMenu(page);await studio.getByLabel('Active Halo runtime',{exact:true}).selectOption('chupathingyCe');await studio.getByLabel('Studio options',{exact:true}).click();await chooseTool(page,'Online');await page.getByRole('button',{name:'Host game',exact:true}).click();
 await expect(page.getByRole('region',{name:'Private Chupathingy dedicated server',exact:true})).toContainText('Last server observation');
 for(const [width,height] of [[1000,750],[1600,900],[1686,948],[1500,950],[1684,947],[2246,947],[2293,960],[3413,960]]){
  await page.setViewportSize({width,height});await auditPagedSurface(page.locator('[data-surface="runtimes"]'));
 }
});

test('viewport performance measures actual submitted draws only while open', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any;
    w.__sparkMock.projects.a.inspection.mesh = { label: 'Draw test surface', source: 'synthetic',
      positions: [-10, -10, 0, 10, -10, 0, 0, 10, 0], indices: [0, 1, 2] };
  });
  await page.locator('.map-card').filter({ has: page.getByRole('heading', { name: 'Synthetic baseline' }) }).click();
  const world = page.locator('.world-layout:visible');
  const canvas = world.locator('canvas');
  const panel = world.locator('details.viewport-performance');
  await expect(canvas).not.toHaveAttribute('data-gs-draw-profiling', 'true');
  await panel.locator('summary').click();
  await expect(panel.getByText('Terrain', { exact: true })).toBeVisible();
  const sample = await canvas.evaluate(canvas => JSON.parse(canvas.dataset.gsPerformance!));
  expect(sample.drawBreakdown.counts.terrain).toBeGreaterThan(0);
  expect(Object.values(sample.drawBreakdown.counts).reduce((total: number, count) => total + Number(count), 0)).toBe(sample.drawCalls);
  await panel.locator('summary').click();
  await expect(canvas).not.toHaveAttribute('data-gs-draw-profiling', 'true');
});

test('opening a map uses Level editor and the top bar reflects the current workspace', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('guilty-spark-map-session-v1:b', JSON.stringify({ workspace: 'build' }));
  });
  await mockDesktop(page);
  const workspaceButton = page.getByRole('button', { name: 'Open work and workspace windows', exact: true });
  const mapCard = (name: string) => page.locator('.map-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const mapTab = (name: string) => page.getByRole('tab', { name, exact: true });

  await expect(workspaceButton).toHaveText('Map library');
  await mapCard('Synthetic baseline').click();
  await chooseTool(page, 'Build & playtest');
  await expect(workspaceButton).toHaveText('Build & playtest');

  await chooseTool(page, 'Map library');
  await mapCard('Synthetic candidate').click();
  await expect(mapTab('Synthetic candidate')).toHaveAttribute('aria-selected', 'true');
  await expect(workspaceButton).toHaveText('Level editor');

  await mapTab('Synthetic baseline').click();
  await expect(workspaceButton).toHaveText('Build & playtest');

  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: unknown) =>
      command === 'import_dialog' ? { projects: [], libraryProjectIds: ['a'], failures: [] } : invoke(command, args);
  });
  await page.getByLabel('File menu', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'Open map or archive…', exact: true }).click();
  await expect(workspaceButton).toHaveText('Level editor');
});

test('advertised project picker opens an unopened saved project and retains the first draft and Undo',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true}),original=await velocity.inputValue();await velocity.fill('39');await velocity.press('Tab');
 await page.getByLabel('Choose open map',{exact:true}).click();
 const maps=page.getByRole('menu',{name:'Open map switcher',exact:true});
 await maps.getByRole('menuitem',{name:'Open saved project…',exact:true}).click();
 const work=page.getByRole('dialog',{name:'Open work',exact:true});
 await expect(work.getByRole('tab',{name:'Saved projects',exact:true})).toHaveAttribute('aria-selected','true');
 await work.getByLabel('Search open work',{exact:true}).fill('candidate');
 await work.getByRole('button',{name:'Open saved project Synthetic candidate',exact:true}).click();
 await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-selected','true');
 await chooseTool(page, 'Tag editor');
 await expect(velocity).toHaveValue('25');
 await page.getByRole('tab',{name:'Synthetic baseline',exact:true}).click();await expect(velocity).toHaveValue('39');
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-description','Unsaved changes');
 await velocity.focus();await page.keyboard.press('Tab');await page.keyboard.press('Control+z');await expect(velocity).toHaveValue(original);
 await page.keyboard.press('Control+Shift+z');await expect(velocity).toHaveValue('39');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(39);
 await page.keyboard.press('Control+Shift+p');await work.getByRole('tab',{name:'Saved projects',exact:true}).click();
 await work.getByLabel('Search open work',{exact:true}).fill('candidate');
 await work.getByRole('button',{name:'Open saved project Synthetic candidate in another window',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='open_project_window').at(-1)?.args)).toMatchObject({id:'b',another:true,observe:true});
 await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');
});


test('saved-project open errors keep the active draft and show the failure',async({page})=>{
 await mockDesktop(page);await openFixture(page);const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('39');await velocity.press('Tab');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='open_project'&&args.id==='b')throw Error('Selected project is unavailable');return invoke(command,args);};});
 await page.getByLabel('File menu',{exact:true}).click();await (await pagedControl(page,'menuitem','Open saved project…',page.getByRole('menu',{name:'File commands',exact:true}))).click();
 const work=page.getByRole('dialog',{name:'Open work',exact:true});await work.getByLabel('Search open work',{exact:true}).fill('candidate');await work.getByRole('button',{name:'Open saved project Synthetic candidate',exact:true}).click();
 await expect(page.getByText('Selected project is unavailable',{exact:false})).toBeVisible();await expect(page.getByRole('tab',{name:'Synthetic baseline',exact:true})).toHaveAttribute('aria-selected','true');await expect(velocity).toHaveValue('39');await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveCount(0);
});


test('immediate Save after a map tab click belongs to the selected project in the same frame',async({page})=>{
 await mockDesktop(page);await openFixture(page);let velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});await velocity.fill('39');await velocity.press('Tab');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();await chooseTool(page,'Tag editor');await velocity.fill('45');await velocity.press('Tab');
 await page.evaluate(()=>{const original=window.requestAnimationFrame,queue:FrameRequestCallback[]=[];window.requestAnimationFrame=callback=>{queue.push(callback);return 0;};try{(document.querySelector('[role="tab"][aria-label="Synthetic baseline"]') as HTMLButtonElement).click();document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'s',code:'KeyS',ctrlKey:true,bubbles:true}));for(let turn=0;queue.length&&turn<12;turn++){const batch=queue.splice(0);for(const callback of batch)callback(performance.now());}}finally{window.requestAnimationFrame=original;}});
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.id)).toBe('a');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits[0]?.value)).toBe(39);
 await expect(velocity).toHaveValue('39');await page.getByRole('tab',{name:'Synthetic candidate',exact:true}).click();await expect(velocity).toHaveValue('45');await expect(page.getByRole('tab',{name:'Synthetic candidate',exact:true})).toHaveAttribute('aria-description','Unsaved changes');
});


test('a held Save in one map does not stall another map’s saved acknowledgement',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const velocity=page.getByRole('spinbutton',{name:'Velocity',exact:true});
 const baseline=page.getByRole('tab',{name:'Synthetic baseline',exact:true});
 const candidate=page.getByRole('tab',{name:'Synthetic candidate',exact:true});
 await velocity.fill('39');await velocity.press('Tab');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await chooseTool(page,'Tag editor');await velocity.fill('45');await velocity.press('Tab');
 await expect(baseline).toHaveAttribute('aria-description','Unsaved changes');
 await expect(candidate).toHaveAttribute('aria-description','Unsaved changes');
 await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='save_project'&&args.project.id==='a')await new Promise<void>(resolve=>{w.__releaseBaselineSave=resolve;});
   return invoke(command,args);
  };
 });
 await baseline.click();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>typeof (window as any).__releaseBaselineSave)).toBe('function');
 try{
  await candidate.click();await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>{
   const saved=(window as any).__sparkMock.saved;
   return saved?.id==='b'?saved.tagEdits[0]?.value:null;
  })).toBe(45);
  await expect(candidate).not.toHaveAttribute('aria-description','Unsaved changes',{timeout:2500});
  await page.getByRole('button',{name:'Close map Synthetic candidate',exact:true}).click();
  await expect(candidate).toHaveCount(0,{timeout:2500});
  await expect(page.getByRole('dialog',{name:'Save changes before closing?',exact:true})).toHaveCount(0);
  await expect(baseline).toHaveAttribute('aria-description','Unsaved changes');
 }finally{
  await page.evaluate(()=>(window as any).__releaseBaselineSave());
 }
 await expect.poll(()=>page.evaluate(()=>{
  const saved=(window as any).__sparkMock.saved;
  return saved?.id==='a'?saved.tagEdits[0]?.value:null;
 })).toBe(39);
 await expect(baseline).not.toHaveAttribute('aria-description','Unsaved changes');
 await chooseTool(page,'Map library');
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic candidate',exact:true})}).click();
 await expect(candidate).toHaveAttribute('aria-selected','true');
 await chooseTool(page,'Tag editor');
 await expect(candidate).not.toHaveAttribute('aria-description','Unsaved changes');
 await expect(velocity).toHaveValue('45');
});

test('Tools reachability audit scrolls only after mounted commands outgrow the menu',async({page})=>{
 await page.setViewportSize({width:1280,height:600});await mockDesktop(page);
 await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).mountLateTools();});
 const surface=page.locator('[data-surface="late-tools-regression"]'), view=surface.locator('.gs-page-viewport');
 await expect.poll(()=>view.evaluate(node=>node.scrollHeight-node.clientHeight)).toBe(0);
 const result=await auditPagedSurface(surface,{afterInitialLayout:async()=>{
  await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).growLateTools();await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));});
  await expect.poll(()=>view.evaluate(node=>node.scrollHeight-node.clientHeight)).toBeGreaterThan(0);
 }});
 expect(result.controls).toBe(13);expect(result.scrollPositions.length).toBeGreaterThan(1);
 expect(await view.evaluate(node=>{const [first,second]=node.querySelectorAll('button');return second.getBoundingClientRect().top-first.getBoundingClientRect().bottom;})).toBe(5);
 await surface.getByRole('button',{name:'Fixture command 13',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__pagingClicks)).toEqual([12]);
});


test('Tools reachability still rejects a genuinely clipped command after content growth',async({page})=>{
 await page.setViewportSize({width:1280,height:600});await mockDesktop(page);
 await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).mountLateTools();});
 const surface=page.locator('[data-surface="late-tools-regression"]'), view=surface.locator('.gs-page-viewport');
 await expect.poll(()=>view.evaluate(node=>node.scrollHeight-node.clientHeight)).toBe(0);
 await expect(auditPagedSurface(surface,{afterInitialLayout:async()=>{
  await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).overflowLateTools();});
 }})).rejects.toThrow('Workspace controls must not require horizontal scrolling');
});

// Source dependency truth, independent of the selected hosting engine.
for(const [title,required,pinned] of [
 ['self-contained CE output does not request an unnecessary bitmap bank',false,false],
 ['CE output with an actual external bitmap dependency keeps its setup action',true,false],
 ['CE output with a pinned original bitmap bank does not repeat setup',true,true],
] as const)test(title,async({page})=>{
 await mockDesktop(page);
 await page.evaluate(({required,pinned})=>{const open=(window as any).__sparkMock.projects.a;open.project.source.cacheVersion=609;open.inspection.header.version=609;open.inspection.resources=[{name:'bitmaps.map',required,found:pinned,reason:'Synthetic native dependency contract'}];open.project.source.resourceSha256=pinned?{'bitmaps.map':'b'.repeat(64)}:{};},{required,pinned});
 await openFixture(page);await chooseTool(page,'Level editor');
 await expect(page.locator('.world-layout')).toBeVisible();
 const setup=page.locator('.gs-texture-setup');
 if(required&&!pinned){await expect(setup).toContainText('Map textures need their original bitmaps.map.');await expect(setup.getByRole('button',{name:'Locate Halo Textures',exact:true})).toBeEnabled();}
 else await expect(setup).toHaveCount(0);
});


test('paged stability handles recorded native fractional-zoom roundoff without accepting a changed layout',()=>{
 const before={pages:'2',width:1667.94,height:740.992,content:828,controls:[[1515.278,26.562,134.664,33.989]]};
 const after=structuredClone(before);after.controls[0][1]=26.563;
 expect(samePagedLayout(JSON.stringify(before),JSON.stringify(after))).toBe(true);
 after.controls[0][1]=26.572;expect(samePagedLayout(JSON.stringify(before),JSON.stringify(after))).toBe(false);
 after.controls[0][1]=26.563;after.pages='3';expect(samePagedLayout(JSON.stringify(before),JSON.stringify(after))).toBe(false);
 after.pages='2';after.controls.push([0,50,20,20]);expect(samePagedLayout(JSON.stringify(before),JSON.stringify(after))).toBe(false);
});

test('paged audit rechecks a layout changed between settling and the actual reachability read',async({page})=>{
 await mockDesktop(page);await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).mountLateTools();});
 let changed=false;const report=await auditPagedSurface(page.locator('[data-surface="late-tools-regression"]'),{beforePageRead:async()=>{
  if(changed)return;changed=true;await page.evaluate(async()=>{const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).growLateTools();});
 }});expect(changed).toBe(true);expect(report.controls).toBe(13);
});


test('background asset source opens its own tag editor and preserves destination history',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 const initial=page.getByRole('spinbutton',{name:'Velocity',exact:true});await initial.fill('37');await initial.press('Tab');await chooseTool(page,'Level editor');
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==='discover_asset_sources')return{maps:[{id:'source-only',name:'candidate.map',location:'Synthetic owned runtime',engine:'Custom Edition',cacheVersion:609,archive:false,bytes:100}],notices:[],elapsedMs:1};
   if(command==='open_asset_source')return[structuredClone(w.__sparkMock.projects.b)];return invoke(command,args);
  };window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
 });
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});await library.getByLabel('Asset library map',{exact:true}).selectOption('discovered:source-only');await expect(library.getByLabel('Asset library map',{exact:true})).toHaveValue('b');
 const add=library.getByRole('button',{name:'Add test at view',exact:true,includeHidden:true});await revealPagedControl(add);await add.click();await expect(page.locator('.viewport-object-actions strong')).toHaveText('test');
 await expect(page.locator('.map-tab[data-map-tab-id="b"]')).toHaveCount(0);
 await library.getByRole('button',{name:'Close Asset library',exact:true}).click();await page.locator('.viewport-object-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const drawer=page.getByRole('region',{name:'Object tags panel',exact:true}),open=drawer.getByRole('button',{name:'Open source map in Tag editor',exact:true,includeHidden:true});await expect(open).toBeEnabled();await revealPagedControl(open);await open.click();
 await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','tags');await expect(page.locator('.map-tab[data-map-tab-id="b"] [role="tab"]')).toHaveAttribute('aria-selected','true');
 const value=page.getByRole('spinbutton',{name:'Velocity',exact:true});await expect(value).toHaveValue('25');await value.fill('39');await value.press('Tab');await page.keyboard.press('Control+z');await expect(value).toHaveValue('25');await page.keyboard.press('Control+y');await expect(value).toHaveValue('39');await value.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.id)).toBe('b');
 await page.getByRole('tab',{name:'Native Output',exact:true}).click();await page.getByRole('button',{name:'Save edited map copy…',exact:true}).click();await expect(page.getByRole('tab',{name:'Properties',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.locator('.smart-edit:visible')).toHaveAttribute('open','');
 await page.locator('.map-tab[data-map-tab-id="a"] [role="tab"]').click();await chooseTool(page,'Tag editor');await expect(value).toHaveValue('37');
 await page.keyboard.press('Control+z');await expect(value).toHaveValue('37');await page.keyboard.press('Control+z');await expect(value).toHaveValue('10');
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.b.project.tagEdits[0]?.value)).toBe(39);
});


test('End retains its requested menu command across the first layout measurement',async({page})=>{
 await mockDesktop(page);await page.evaluate(async()=>{const w=window as any;w.__openingRaf=window.requestAnimationFrame;w.__openingFrames=[];window.requestAnimationFrame=callback=>{w.__openingFrames.push(callback);return w.__openingFrames.length;};const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).mountOpeningView();});
 const menu=page.getByLabel('Opening View menu',{exact:true});
 try{
  await menu.focus();await menu.press('ArrowDown');await expect(page.getByRole('button',{name:'Fullscreen fixture',exact:true})).toBeFocused();
  await menu.press('End');
 }finally{await page.evaluate(()=>{const w=window as any,frames=w.__openingFrames;window.requestAnimationFrame=w.__openingRaf;delete w.__openingFrames;delete w.__openingRaf;for(const callback of frames)callback(performance.now());});}
 const surface=page.locator('[data-surface="opening-view-regression"]');
 const reset=page.getByRole('button',{name:'Reset fixture layout',exact:true});await expect(reset).toBeFocused();await expect(reset).toBeVisible();await expect.poll(()=>surface.locator('.gs-page-viewport').evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
});


test('a later submenu input keeps focus after navigating a long menu',async({page})=>{
 await mockDesktop(page);await page.evaluate(async()=>{const w=window as any;w.__openingRaf=window.requestAnimationFrame;w.__openingFrames=[];window.requestAnimationFrame=callback=>{w.__openingFrames.push(callback);return w.__openingFrames.length;};const fixture='/tests/ui/fixtures/lateToolsSurface.tsx';(await import(fixture)).mountOpeningView();});
 const menu=page.getByLabel('Opening View menu',{exact:true}),input=page.getByRole('textbox',{name:'Later submenu input',exact:true});
 try{await menu.focus();await menu.press('ArrowDown');await menu.press('End');await input.focus();await input.press('x');}
 finally{await page.evaluate(()=>{const w=window as any,frames=w.__openingFrames;window.requestAnimationFrame=w.__openingRaf;delete w.__openingFrames;delete w.__openingRaf;for(const callback of frames)callback(performance.now());});}
 await expect(input).toBeFocused();await expect(input).toHaveValue('x');
});

async function openWorkshopControlFixture(page:Page){
 const source=workshopExample({schemaVersion:1,name:'Synthetic Workshop controls',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[{id:'metal',name:'Metal',color:[.5,.5,.5],shaderPath:'levels/test/metal',uScale:1,vScale:1}],placements:[],spawns:[],objectives:[]});
 source.workshop!.brushes.find(brush=>brush.id==='ramp')!.position=[0,0,3];
 await page.addInitScript(source=>localStorage.setItem('spark-test-forge',JSON.stringify(source)),source);
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>command==='quickforge_preview'?{
  // Synthetic collision contract: real room floor plus the selected solid's
  // upper face. End must ignore its own faces instead of snapping onto itself.
  positions:[-8,-6,0,8,-6,0,8,6,0,-8,6,0,-3,-3,4.5,3,-3,4.5,3,1,4.5,-3,1,4.5],normals:[],uvs:[],indices:[0,1,2,0,2,3,4,5,6,4,6,7],parts:[{brushId:'room-a',materialId:'metal',indexStart:0,indexCount:6},{brushId:'ramp',materialId:'metal',indexStart:6,indexCount:6}]
 }:invoke(command,args);});
 await openFixture(page);await chooseTool(page,'Level editor');
 const workshop=page.getByLabel('Native BSP Workshop',{exact:true});await expect(workshop).toBeVisible();
 await workshop.locator('.bsp-source-list').getByRole('button',{name:/Ramp/,exact:false}).click();
 await workshop.getByRole('button',{name:'Move',exact:true}).click();
 await expect(workshop.locator('canvas')).toBeVisible();
 return workshop;
}
test('BSP selected movement axes work in every orthographic view and preserve single-action Undo',async({page})=>{
 const workshop=await openWorkshopControlFixture(page),position=workshop.getByRole('group',{name:'Position',exact:true});
 const values=()=>Promise.all(['X','Y','Z'].map(async name=>Number(await position.getByRole('spinbutton',{name,exact:true}).inputValue())));
 for(const [view,axes] of [['top',['X','Y']],['front',['X','Z']],['side',['Y','Z']]] as const){
  const viewport=workshop.getByLabel(view+' orthographic editing view',{exact:true});
  for(const axis of axes){
   const handle=viewport.getByRole('button',{name:`${view} ${axis} movement axis`,exact:true});await expect(handle).toBeVisible({timeout:5000});
   const before=await values(),box=(await handle.boundingBox())!,index='XYZ'.indexOf(axis),horizontal=axis===axes[0];
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+(horizontal?24:0),box.y+box.height/2-(horizontal?0:24),{steps:8});await page.mouse.up();
   await expect.poll(async()=>(await values())[index]).toBeGreaterThan(before[index]);
   const after=await values();for(let k=0;k<3;k++)if(k!==index)expect(after[k]).toBeCloseTo(before[k],5);
   await handle.focus();await page.keyboard.press('Control+z');await expect.poll(values).toEqual(before);
   await handle.focus();await page.keyboard.press('ArrowRight');await expect.poll(async()=>(await values())[index]).toBeCloseTo(before[index]+.5,5);
   await handle.focus();await page.keyboard.press('Control+z');await expect.poll(values).toEqual(before);
  }
 }
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.find((b:any)=>b.id==='ramp').position)).toEqual([0,0,3]);
});
test('BSP End floor snap excludes the selected solid, preserves typed input, Undo and immediate Save',async({page})=>{
 const workshop=await openWorkshopControlFixture(page),position=workshop.getByRole('group',{name:'Position',exact:true}),z=position.getByRole('spinbutton',{name:'Z',exact:true});
 await z.focus();await page.keyboard.press('End');await expect(z).toHaveValue('3');
 await workshop.getByRole('button',{name:'Move',exact:true}).focus();await page.keyboard.press('End');
 await expect.poll(async()=>Number(await z.inputValue()),{timeout:5000}).toBeCloseTo(.5,5);
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.find((b:any)=>b.id==='ramp').position[2])).toBeCloseTo(.5,5);
 await page.keyboard.press('Control+z');await expect(z).toHaveValue('3');await page.keyboard.press('Control+y');await expect.poll(async()=>Number(await z.inputValue())).toBeCloseTo(.5,5);
});


test('Tools launches for the selected Halo while the monitor switches workspaces',async({page})=>{
 await page.setViewportSize({width:800,height:600});await mockDesktop(page);
 const studio=await openStudioMenu(page);
 await studio.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('haloCustomEdition');
 const tools=page.locator('.gs-tools-menu');
 await tools.locator('summary').click();
 const menu=tools.getByRole('menu',{name:'Workspace drawers',exact:true});
 expect((await menu.boundingBox())!.height).toBeLessThan(375);
 await menu.getByRole('menuitem',{name:'Launch Halo tools…',exact:true}).click();
 const launcher=page.getByRole('dialog',{name:'Launch Halo tools',exact:true});
 const runtime=launcher.getByRole('combobox',{name:'Tool launcher runtime',exact:true});
 await expect(runtime).toHaveValue('haloCustomEdition');
 await runtime.selectOption('mccSteam');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((entry:any)=>entry.command==='tool_ecosystem_report').at(-1)?.args.runtimeId)).toBe('mccSteam');
 await expect(launcher.locator('.gs-finder-workspaces')).toHaveCount(0);
 await launcher.getByRole('button',{name:'Close workspace search',exact:true}).click();
 await chooseTool(page,'Settings & tools');
 await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
 const surface=page.locator('[data-surface="settings-storage"]');
 const input=surface.getByRole('spinbutton',{name:'Reusable preview cache',exact:true,includeHidden:true});
 await expect(input).toBeHidden();
 const search=surface.getByRole('searchbox',{name:'Find in Settings storage',exact:true});
 await search.fill('Reusable preview cache');await search.press('Enter');
 await expect(input).toBeFocused();await expect(input).toBeInViewport();
});

test('workspace compaction scrolls one continuous page and restores its place after navigation and reload',async({page})=>{
 await page.setViewportSize({width:800,height:600});await mockDesktop(page);await chooseTool(page,'Settings & tools');
 await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
 const nav=page.locator('[data-surface="navigation"] > .gs-page-viewport');
 await expect.poll(()=>nav.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
 await page.keyboard.press('Escape');
 await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 const surface=page.locator('[data-surface="settings-interface"]'),view=surface.locator(':scope > .gs-page-viewport');
 await expect(surface).toHaveAttribute('data-navigation','scroll');
 await expect(surface.locator('.gs-surface-pages')).toHaveCount(0);
 await expect.poll(()=>view.evaluate(node=>node.scrollHeight-node.clientHeight)).toBeGreaterThan(100);
 await view.focus();await page.keyboard.press('PageDown');await expect.poll(()=>view.evaluate(node=>node.scrollTop)).toBeGreaterThan(30);
 await page.keyboard.press('End');await expect.poll(()=>view.evaluate(node=>Math.abs(node.scrollHeight-node.clientHeight-node.scrollTop))).toBeLessThan(2);
 // Native WebView can deliver these keys without its default scroller.
 // The focused region must own the command, while its fields keep native keys.
 await view.dispatchEvent('keydown',{key:'Home',bubbles:true,cancelable:true});await expect.poll(()=>view.evaluate(node=>node.scrollTop)).toBe(0);
 await view.dispatchEvent('keydown',{key:'End',bubbles:true,cancelable:true});await expect.poll(()=>view.evaluate(node=>Math.abs(node.scrollHeight-node.clientHeight-node.scrollTop))).toBeLessThan(2);
 const saved=await view.evaluate(node=>node.scrollTop);expect(saved).toBeGreaterThan(100);
 await expect(surface.locator('[data-gs-offpage]')).toHaveCount(0);
 expect(await view.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
 await chooseTool(page,'Map library');await chooseTool(page,'Settings & tools');
 await expect.poll(()=>view.evaluate((node,top)=>Math.abs(node.scrollTop-top),saved)).toBeLessThan(2);
 await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
 await expect.poll(()=>view.evaluate((node,top)=>Math.abs(node.scrollTop-top),saved)).toBeLessThan(2);
 await surface.getByRole('searchbox',{name:'Find in Settings interface',exact:true}).fill('Reset glow colors');
 const action=surface.getByRole('button',{name:'Reset glow colors',exact:true});await expect(action).toBeInViewport();
 await action.click();
 await page.getByLabel('File menu',{exact:true}).click();const menu=page.locator('[data-surface="file-menu"]');
 await expect(menu).toHaveAttribute('data-navigation','scroll');await auditPagedSurface(menu);
});


test('native window focus loss cancels a numeric scrub even when WebView focus stays true',async({page})=>{
 const workshop=await openWorkshopControlFixture(page),input=workshop.getByRole('group',{name:'Position',exact:true}).getByRole('spinbutton',{name:'X',exact:true});
 await expect(workshop.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();await input.focus();await expect(input).toBeInViewport();
 const initial=await input.inputValue(),box=(await input.boundingBox())!;
 await page.mouse.move(box.x+Math.min(12,(box.width-18)/2),box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+Math.min(12,(box.width-18)/2)+30,box.y+box.height/2,{steps:8});
 await expect(input).not.toHaveValue(initial);expect(await page.evaluate(()=>document.hasFocus())).toBe(true);
 await page.evaluate(async()=>{await (window as any).__sparkMock.emit('tauri://blur');});
 await expect(input).toHaveValue(initial);await page.mouse.up();await workshop.getByRole('button',{name:'Move',exact:true}).click();
 await input.fill('0.75');await page.evaluate(async()=>{await (window as any).__sparkMock.emit('tauri://blur');});await input.press('Tab');await expect(input).toHaveValue('0.75');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.find((brush:any)=>brush.id==='ramp').position[0])).toBe(.75);
 await page.keyboard.press('Control+z');await expect(input).toHaveValue(initial);await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.workshop.brushes.find((brush:any)=>brush.id==='ramp').position[0])).toBe(Number(initial));
});


for(const configured of [true,false])test(`QuickForge build paths and configure action use the selected map target (${configured?'configured':'missing source'})`,async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('spark-test-settings',JSON.stringify({hekDirectory:'C:/Global/Kit',hekTagsDirectory:'C:/Global/Tags',invaderDirectory:'C:/Global/Invader'})));
 await mockDesktop(page);
 await page.evaluate(configured=>{
  const w=window as any,p=w.__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:p.title,template:'customBlank',runtimeId:'chupathingyCe',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[]};
  p.activeBuildTarget='map-ce';p.buildTargets=[{id:'map-ce',name:'Map CE source',runtimeId:'haloCustomEdition',builder:'invader-ce',hekFlavor:'legacyHek',hekDirectory:'C:/Map/Kit',tagsDirectory:configured?'C:/Map/Tags':null,invaderDirectory:'C:/Map/Invader',ceCompatibleTagset:true,openSauce:false}];
  const invoke=w.__TAURI_INTERNALS__.invoke;
  const forerunner={id:'quickforge-forerunner',runtimeId:'openCe',root:'D:/Project Forerunner/Latest',executable:'D:/Project Forerunner/Latest/halo.exe',version:'Forerunner'};
  w.__TAURI_INTERNALS__.invoke=async (command:string,args:any)=>{
   if(command==='list_runtime_registrations')return [forerunner];
   if(command==='activate_runtime_registration'){w.__sparkMock.calls.push({command,args});return [];}
   return invoke(command,args);
  };
 },configured);
 await openFixture(page);await chooseTool(page,'Level editor');
 await page.locator('.forge-build-summary').click();
 const playRuntime=page.getByRole('combobox',{name:'QuickForge play and host runtime',exact:true});
 const buildRuntime=page.getByRole('combobox',{name:'Build runtime target',exact:true});
 await expect(buildRuntime).toHaveValue('haloCustomEdition');
 await expect(playRuntime.locator('optgroup[label="Flagship"] option[value="profile:quickforge-forerunner"]')).toHaveText('Forerunner · Latest');
 await playRuntime.selectOption('profile:quickforge-forerunner');
 await expect(playRuntime).toHaveValue('profile:quickforge-forerunner');
 await expect(buildRuntime).toHaveValue('haloCustomEdition');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='activate_runtime_registration').at(-1)?.args.registrationId)).toBe('quickforge-forerunner');
 const details=page.locator('.forge-build-details');await expect(details).not.toHaveAttribute('open','');
 if(configured)for(const [width,height] of [[800,600],[1280,720],[1366,768],[1500,950],[1920,1080],[2560,1080],[3440,1440],[5120,1440]]){
  await page.setViewportSize({width,height});
  const toolbar=page.locator('.forge-build-toolbar');await expect(toolbar).toBeVisible();
  for(const control of [buildRuntime,playRuntime,page.getByRole('button',{name:'Configure build tools',exact:true}),page.getByRole('button',{name:'Runtime & host options',exact:true})]){
   await expect(control).toBeVisible();const box=await control.boundingBox();expect(box).not.toBeNull();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);
  }
  expect((await toolbar.boundingBox())!.height).toBeLessThan(120);
 }
 await page.setViewportSize({width:1500,height:950});
 await details.locator('summary').focus();await page.keyboard.press('Enter');
 const paths=page.getByRole('group',{name:'Build tool paths',exact:true});
 await expect(paths).toContainText('Halo Tool: C:/Map/Kit');await expect(paths).toContainText('Source tag root: '+(configured?'C:/Map/Tags':'not configured'));await expect(paths).toContainText('Invader: C:/Map/Invader');
 await page.getByRole('button',{name:'Configure build tools',exact:true}).click();
 const panel=page.getByRole('region',{name:'Project setup panel',exact:true}),targets=panel.locator('.gs-build-targets');
 await expect(panel).toBeVisible();await expect(panel.locator('.gs-map-tools')).toHaveAttribute('open','');await expect(targets).toHaveAttribute('open','');
 const tags=targets.getByRole('textbox',{name:/Editable Halo Tags folder/,includeHidden:true});await revealPagedControl(tags);await expect(tags).toHaveValue(configured?'C:/Map/Tags':'');
 await tags.fill('C:/Map/Updated Tags');await tags.press('Tab');await page.getByRole('button',{name:'Close Project setup',exact:true}).click();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.buildTargets[0].tagsDirectory)).toBe('C:/Map/Updated Tags');
 await expect(paths).toContainText('Source tag root: C:/Map/Updated Tags');
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.runtimeId)).toBe('chupathingyCe');
 await page.getByRole('button',{name:'Configure build tools',exact:true}).click();await revealPagedControl(tags);await expect(tags).toHaveValue('C:/Map/Updated Tags');
});


test('Black Echo draft uses one project history action and selects its native area through real controls',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:'Synthetic campaign authoring',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],logic:{schemaVersion:1,triggers:[],devices:[],rules:[]}};
  p.studio={schemaVersion:1,missions:[],shots:[],playtests:[],server:{name:'Private source',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
  p.nativeAssetImports=[{id:'12345678-1234-4234-8234-123456789012',sourceProjectId:p.id,sourceSha256:'a'.repeat(64),tagId:42,tagClass:'snd!',tagPath:'sound/radio distress',nativePath:'gs_assets_12345678123442348234123456789012/sound/radio distress',receiptSha256:'b'.repeat(64),fileCount:1}];
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,source=w.__sparkMock.projects.b;
  source.project.source={...source.project.source,sha256:'b'.repeat(64)};source.inspection.sha256='b'.repeat(64);source.inspection.header.version=5;
  source.inspection.tags=[{id:77,class:'actv',path:'characters/marine_armored/marine_armored assault rifle',fields:[],references:[]}];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='discover_asset_sources')return{maps:[{id:'xbox-actors',name:'Xbox a10',location:'Synthetic Xbox source',engine:'Xbox',cacheVersion:5,archive:false,bytes:100}],notices:[],elapsedMs:1};
   if(command==='open_asset_source')return[structuredClone(source)];
   if(command==='prepare_native_asset_import'&&args.tagId===77)return{id:'87654321-1234-4234-8234-123456789012',sourceProjectId:source.project.id,sourceSha256:'b'.repeat(64),tagId:77,tagClass:'actv',tagPath:source.inspection.tags[0].path,nativePath:'gs_assets_87654321123442348234123456789012/characters/marine_armored/marine_armored assault rifle',receiptSha256:'c'.repeat(64),fileCount:100};
   return invoke(command,args);
  };
 });
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();
 await chooseTool(page,'Creator Studio');await openMissionBeats(page);const create=page.getByRole('button',{name:'Create Black Echo draft',exact:true,includeHidden:true});await revealPagedControl(create);await create.click();await openMissionBeats(page);
 await expect(page.locator('.studio-record')).toHaveCount(7);
 const saved=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project);

 await expect.poll(async()=>(await saved()).quickForge.logic.triggers.length).toBe(5);
 await page.keyboard.press('Control+z');await expect(page.locator('.studio-record')).toHaveCount(0);await page.keyboard.press('Control+s');await expect.poll(async()=>(await saved()).quickForge.logic.triggers.length).toBe(0);
 await page.keyboard.press('Control+y');await expect(page.locator('.studio-record')).toHaveCount(7);await openMissionBeats(page);await page.keyboard.press('Control+s');await expect.poll(async()=>(await saved()).quickForge.logic.triggers.length).toBe(5);
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions.length)).toBe(7);
 const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await ai.locator(':scope > summary').click();
 const sources=ai.locator('details').filter({has:page.locator('summary').filter({hasText:/^Include actors from a map/})});await sources.locator(':scope > summary').click();
 const browser=sources.locator('.asset-source-browser');await browser.locator('summary').click();await browser.getByRole('button',{name:'Rescan',exact:true}).click();
 await browser.getByRole('combobox',{name:'Discovered asset source',exact:true}).selectOption('xbox-actors');await browser.getByRole('button',{name:'Read campaign actor source',exact:true}).click();
 await sources.getByRole('combobox',{name:'Campaign source actor',exact:true}).selectOption('77');await sources.getByRole('button',{name:'Include actor for new encounter',exact:true}).click();
 const actorPath='gs_assets_87654321123442348234123456789012/characters/marine_armored/marine_armored assault rifle';
 await expect(ai.getByRole('combobox',{name:'New campaign actor tag',exact:true})).toHaveValue(actorPath);
 await ai.getByRole('textbox',{name:'New campaign encounter name',exact:true}).fill('be_marines');await ai.getByRole('button',{name:'Add encounter',exact:true}).click();
 await expect(ai.getByRole('combobox',{name:'Campaign encounter',exact:true})).toHaveValue('be_marines');
 await page.keyboard.press('Control+z');await expect(ai.getByRole('combobox',{name:'Campaign encounter',exact:true})).toHaveCount(0);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.nativeAssetImports?.length)).toBe(1);
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters?.[0]?.actorPath)).toBe(actorPath);
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.nativeAssetImports?.length)).toBe(2);

 const record=page.locator('.studio-record').nth(4);await record.getByLabel('Optional condition 5',{exact:true}).fill('be_artifact');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[4].conditionVolume)).toBe('be_artifact');


 await expect(page.locator('.studio-record').nth(3).getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true})).toHaveValue('manual');
 const survivor=page.locator('.studio-record').nth(1);await expect(survivor.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true})).toHaveValue('escort');
 const rally=survivor.getByRole('checkbox',{name:'A player must reach the rescue area',exact:true});await expect(rally).toBeChecked();
 await rally.press('Space');await expect(rally).not.toBeChecked();
 await page.keyboard.press('Control+z');await expect(rally).toBeChecked();await page.keyboard.press('Control+y');await expect(rally).not.toBeChecked();
 await rally.press('Space');await expect(rally).toBeChecked();
 const minimum=survivor.getByRole('spinbutton',{name:'Minimum survivors 2',exact:true});await minimum.fill('2');await minimum.press('Tab');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[1].minimumSurvivors)).toBe(2);
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[1].escortRequiresPlayer)).toBe(true);

 // Tab moved into the direction textarea. Its Ctrl+Z belongs to text editing;
 // return by keyboard to the numeric control before requesting project history.
 await page.keyboard.press('Shift+Tab');await expect(minimum).toBeFocused();
 await page.keyboard.press('Control+z');await expect(minimum).toHaveValue('1');await page.keyboard.press('Control+y');await expect(minimum).toHaveValue('2');
 const first=page.locator('.studio-record').first();await first.locator('summary').filter({hasText:'Radio / sound cue'}).click();
 await first.getByRole('combobox',{name:'Mission sound 1',exact:true}).selectOption('12345678-1234-4234-8234-123456789012');
 await first.getByRole('combobox',{name:'Cue timing 1',exact:true}).selectOption('complete');
 await first.getByLabel('Radio caption 1',{exact:true}).fill('Marine: We need help.');await first.getByLabel('Radio caption 1',{exact:true}).press('Tab');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[0].soundCue?.caption)).toBe('Marine: We need help.');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[0].soundCue?.phase)).toBe('complete');
 await first.getByRole('combobox',{name:'Mission sound 1',exact:true}).selectOption('');await expect(first.getByLabel('Radio caption 1',{exact:true})).toHaveCount(0);
 await page.keyboard.press('Control+z');await expect(first.getByLabel('Radio caption 1',{exact:true})).toHaveValue('Marine: We need help.');
 await page.keyboard.press('Control+y');await expect(first.getByLabel('Radio caption 1',{exact:true})).toHaveCount(0);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[0].soundCue?.importId)).toBe('12345678-1234-4234-8234-123456789012');
 await page.locator('.studio-record').first().getByRole('button',{name:'Select objective area in Level Editor',exact:true}).click();
 await expect(page.getByLabel('Current workspace',{exact:true})).toContainText(/Level editor/i);await expect(page.locator('.forge-viewport')).toBeVisible();
});

test('shared mission decisions bind alternate paths and preserve grouped Undo and saved source',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:'Branch source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',geometry:[],materials:[],placements:[],spawns:[],objectives:[],logic:{schemaVersion:1,triggers:[],devices:[],rules:[]}};
  p.studio={schemaVersion:1,missions:[{id:'take',title:'Containment',objective:'Inside route',trigger:'timer',timerSeconds:1,encounterName:'',conditionVolume:'first_area'},{id:'avoid',title:'Bypass',objective:'Alternate route',trigger:'timer',timerSeconds:1,encounterName:'',conditionVolume:'second_area'}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
 });
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const records=page.locator('.studio-record'),first=records.nth(0),second=records.nth(1);
 await first.getByRole('combobox',{name:'Mission branch decision 1',exact:true}).selectOption('new');
 const decision=first.getByRole('combobox',{name:'Mission branch decision 1',exact:true});await expect(decision).toHaveValue(/^group:/);const group=(await decision.inputValue()).slice(6);
 await second.getByRole('combobox',{name:'Mission branch decision 2',exact:true}).selectOption('group:'+group);
 await expect(second.getByLabel('Optional condition 2',{exact:true})).toHaveValue('first_area');
 await second.getByRole('combobox',{name:'Mission branch outcome 2',exact:true}).selectOption('outside');
 await first.getByLabel('Optional condition 1',{exact:true}).fill('new_area');await first.getByLabel('Optional condition 1',{exact:true}).press('Tab');
 await expect(second.getByLabel('Optional condition 2',{exact:true})).toHaveValue('new_area');
 await page.keyboard.press('Control+z');await expect(first.getByLabel('Optional condition 1',{exact:true})).toHaveValue('first_area');await expect(second.getByLabel('Optional condition 2',{exact:true})).toHaveValue('first_area');
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions.map((m:any)=>[m.conditionGroup,m.conditionVolume,m.conditionOutside??false]))).toEqual([[group,'new_area',false],[group,'new_area',true]]);
 await chooseTool(page,'Level editor');await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await expect(second.getByRole('combobox',{name:'Mission branch decision 2',exact:true})).toHaveValue('group:'+group);await expect(second.getByRole('combobox',{name:'Mission branch outcome 2',exact:true})).toHaveValue('outside');
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await expect(page.getByRole('combobox',{name:'Mission branch decision 2',exact:true})).toHaveValue('group:'+group);await expect(page.getByRole('combobox',{name:'Mission branch outcome 2',exact:true})).toHaveValue('outside');
 await expect(page.getByLabel('Optional condition 2',{exact:true})).toHaveValue('new_area');
});

test('rescue failure routes use reviewed source and preserve result conditions through Save and reopen',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(profile=>{const p=(window as any).__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:'Rescue source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',startingProfile:profile,geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'survivors',actorPath:'characters/marine_armored/marine_armored assault rifle',position:[0,0,0],startActive:false,count:2,spacing:1}],logic:{schemaVersion:1,triggers:[{id:'rally',nativeName:'rally',name:'Rally',position:[0,0,0],rotation:[0,0,0],dimensions:[4,4,4],visible:true,locked:false}],devices:[],rules:[]}};
  p.studio={schemaVersion:1,missions:[{id:'rescue',title:'Rescue',objective:'Escort',trigger:'escort',encounterName:'survivors',triggerRef:'rally',minimumSurvivors:1,checkpoint:true},{id:'success',title:'Continue mission',objective:'Success route',trigger:'manual',encounterName:''},{id:'failure',title:'Recover operation',objective:'Failure route',trigger:'manual',encounterName:''}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
 },defaultNativePlayerProfile());
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const records=page.locator('.studio-record'),rescue=records.nth(0);
 await rescue.getByRole('combobox',{name:'On rescue failure 1',exact:true}).selectOption('continue');
 for(const index of [1,2]){const row=records.nth(index);await row.getByRole('checkbox',{name:/^Optional step/}).check();await row.getByRole('combobox',{name:'Mission condition source '+(index+1),exact:true}).selectOption('result');}
 await records.nth(1).getByRole('combobox',{name:'Mission condition source 2',exact:true}).selectOption('both');await records.nth(1).getByLabel('Optional condition 2',{exact:true}).fill('rally');await records.nth(1).getByRole('combobox',{name:'Mission branch decision 2',exact:true}).selectOption('new');
 const outcome=records.nth(2).getByRole('combobox',{name:'Mission rescue outcome 3',exact:true});await outcome.selectOption('failure');await outcome.focus();
 await page.keyboard.press('Control+z');await expect(outcome).toHaveValue('success');await page.keyboard.press('Control+y');await expect(outcome).toHaveValue('failure');
 await expect(rescue.getByRole('button',{name:'Remove beat 1',exact:true})).toBeDisabled();await expect(rescue.getByRole('combobox',{name:/^Mission trigger \d+$/,exact:true})).toBeDisabled();
 await expect(rescue.getByRole('option',{name:'Stop this mission · world stays active',exact:true})).toHaveJSProperty('disabled',true);
 const handling=rescue.getByRole('combobox',{name:'On rescue failure 1',exact:true});await handling.focus();await handling.press('Home');await expect(handling).toHaveValue('continue');
 await page.getByText('Native mission build',{exact:true}).click();await page.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();await page.keyboard.press('Control+s');
 try{await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.logic.handwrittenSources?.find((s:any)=>s.filename==='gs_mission.hsc')?.content)).toContain('(set gs_result_1_failed true)');}catch(error){console.log('RESCUE_SOURCE_DIAGNOSTIC',JSON.stringify({notices:(await page.locator('.creator-studio .notice').allTextContents()).map(text=>text.slice(-1500)),binding:await page.getByText('A mission binding is attached.',{exact:false}).count(),saved:await page.evaluate(()=>({missions:(window as any).__sparkMock.saved?.studio.missions,sources:(window as any).__sparkMock.saved?.quickForge.logic.handwrittenSources?.map((s:any)=>s.filename)}))}));throw error;}
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[2].conditionResult)).toEqual({beatId:'rescue',failed:true});
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await expect(page.getByRole('combobox',{name:'Mission rescue outcome 3',exact:true})).toHaveValue('failure');await expect(page.getByRole('combobox',{name:'On rescue failure 1',exact:true})).toHaveValue('continue');await expect(page.getByRole('combobox',{name:'Mission condition source 2',exact:true})).toHaveValue('both');await expect(page.getByLabel('Optional condition 2',{exact:true})).toHaveValue('rally');
});


test('campaign camera handoff edits the same saved shots with history and native take settings',async({page})=>{
 await mockDesktop(page);await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();
 await page.getByRole('button',{name:'Add shot',exact:true}).click();const row=page.locator('.studio-record').first();await row.getByRole('textbox',{name:'Name',exact:true}).fill('Campaign approach');const x=row.getByRole('spinbutton',{name:'Camera XYZ X',exact:true});await x.fill('22');await x.press('Tab');
 await page.getByRole('button',{name:'Edit cameras visually',exact:true}).click();await openDrawer(page,'Lens & composition');const key=page.locator('fieldset').filter({has:page.locator('legend').filter({hasText:'Selected camera key'})});const name=key.getByRole('textbox',{name:'Camera key name',exact:true});await expect(name).toHaveValue('Campaign approach');await name.fill('Approach edited visually');await page.getByRole('button',{name:'Level editor',exact:true}).focus();await page.keyboard.press('Control+z');await expect(name).toHaveValue('Campaign approach');await page.keyboard.press('Control+y');await expect(name).toHaveValue('Approach edited visually');
 await openDrawer(page,'In-game recording');await page.getByRole('checkbox',{name:'Include native engine camera controls in the next MCC build',exact:true}).check();
 for(const [width,height] of [[800,600],[1280,720],[1366,768],[1500,950],[1920,1080],[2560,1080],[3440,1440],[5120,1440]]){
  await page.setViewportSize({width,height});await expect.poll(()=>page.locator('.engine-machinima-controls').evaluate(root=>{const rect=root.getBoundingClientRect(),controls=[...root.querySelectorAll('button,input,select,summary')].map(node=>node.getBoundingClientRect()).filter(box=>box.width>0&&box.height>0);return {nestedOverflow:root.scrollHeight-root.clientHeight,horizontal:root.scrollWidth-root.clientWidth,clipped:controls.some(box=>box.left<rect.left-1||box.right>rect.right+1)};})).toEqual({nestedOverflow:0,horizontal:0,clipped:false});
 }
 await page.setViewportSize({width:1500,height:950});await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.engineMachinima?.enabled)).toBe(true);
 await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(row.getByRole('textbox',{name:'Name',exact:true})).toHaveValue('Approach edited visually');await expect(x).toHaveValue('22');
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(row.getByRole('textbox',{name:'Name',exact:true})).toHaveValue('Approach edited visually');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.engineMachinima?.enabled)).toBe(true);
});


test('Machinima can clear an unavailable actor source without losing geometry or camera state',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('guilty-spark-map-session-v1:a',JSON.stringify({'director.source':'missing-actor-source'})));
 await openWorkshopControlFixture(page);await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='open_project'&&args.id==='missing-actor-source')throw Error('Synthetic actor source is unavailable');return invoke(command,args);};});
 await chooseTool(page,'Machinima');await expect(page.locator('.director-stage-error')).toContainText('Actor preview unavailable.');await openDrawer(page,'Camera keys');const source=page.getByRole('combobox',{name:'Director actor source',exact:true});await expect(source).toHaveValue('missing-actor-source');await expect(source.getByRole('option',{name:'Unavailable actor source — choose another map',exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Clear actor source',exact:true}).click();await expect(source).toHaveValue('');await expect(page.locator('.director-stage-error')).toHaveCount(0);await expect(page.getByTestId('director-stage').locator('canvas').first()).toBeVisible();await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('guilty-spark-map-session-v1:a')??'{}')['director.source'])).toBe('');
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Machinima');await openDrawer(page,'Camera keys');await expect(source).toHaveValue('');await expect(page.locator('.director-stage-error')).toHaveCount(0);
});


test('campaign intro prepares native camera source through controls with history and saved-shot review',async({page})=>{
 await mockDesktop(page);await page.evaluate(profile=>{const p=(window as any).__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:'Intro source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',startingProfile:profile,geometry:[],materials:[],placements:[],spawns:[],objectives:[],logic:{schemaVersion:1,triggers:[],devices:[],rules:[]}};
  p.studio={schemaVersion:1,missions:[{id:'begin',title:'Move out',objective:'Advance',trigger:'timer',timerSeconds:1,encounterName:''}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
 },defaultNativePlayerProfile());await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await page.getByRole('button',{name:'Add shot',exact:true}).click();const shot=page.locator('.studio-record').first();
 await shot.getByRole('textbox',{name:'Name',exact:true}).fill('Insertion approach');const x=shot.getByRole('spinbutton',{name:'Camera XYZ X',exact:true});await x.fill('14');await x.press('Tab');
 await page.getByRole('tab',{name:'Mission director',exact:true}).click();const build=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});await build.locator(':scope > summary').click();
 const intro=build.getByRole('checkbox',{name:'Play saved camera shots as the mission intro',exact:true});await intro.check();await build.getByRole('combobox',{name:'Native mission activation',exact:true}).selectOption('startup');
 const prepare=build.getByRole('button',{name:'Prepare mission for native build',exact:true});await prepare.click();await expect(build).toContainText('A mission binding is attached.');
 await page.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('Control+z');await expect(build).toContainText('No generated mission binding');await page.keyboard.press('Control+y');await expect(build).toContainText('A mission binding is attached.');
 await page.keyboard.press('Control+s');const source=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge?.logic?.handwrittenSources?.find((s:any)=>s.filename==='gs_mission.hsc')?.content);await expect.poll(source).toContain('(camera_set gs_cs_001 0)');
 const initial=await source();expect(JSON.parse(initial.split('\n')[0].split(': ').slice(1).join(': ')).cinematic[0].cameraPosition[0]).toBe(14);
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Mission director',exact:true}).click();if(!await intro.isVisible())await build.locator(':scope > summary').click();await expect(intro).toBeChecked();
 await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(x).toHaveValue('14');await x.fill('20');await x.press('Tab');await page.getByRole('tab',{name:'Mission director',exact:true}).click();
 if(!await intro.isVisible())await build.locator(':scope > summary').click();const review=build.locator('details').filter({has:page.locator('summary').filter({hasText:/^Review attached mission data$/})});await review.locator(':scope > summary').click();await review.getByRole('button',{name:'Review attached mission',exact:true}).click();await expect(review).toContainText('Applying also replaces local camera shots');
 await review.getByRole('checkbox',{name:/Replace local mission beats and any included camera shots/}).check();await review.getByRole('button',{name:'Use attached mission data',exact:true}).click();
 await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(x).toHaveValue('14');await page.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('Control+z');await expect(x).toHaveValue('20');await page.keyboard.press('Control+y');await expect(x).toHaveValue('14');await page.keyboard.press('Control+s');await expect.poll(source).toBe(initial);
});


test('objective camera scenes select saved ranges and preserve source history without a forced intro',async({page})=>{
 await mockDesktop(page);await page.evaluate(profile=>{const p=(window as any).__sparkMock.projects.a.project;
  p.quickForge={schemaVersion:1,name:'Objective scene source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',startingProfile:profile,geometry:[],materials:[],placements:[],spawns:[],objectives:[],logic:{schemaVersion:1,triggers:[],devices:[],rules:[]}};
  p.studio={schemaVersion:1,missions:[{id:'finish',title:'Return home',objective:'Return',trigger:'timer',timerSeconds:1,encounterName:'',completeMission:true}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
 },defaultNativePlayerProfile());await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();
 for(const name of ['Return view','Other view']){await page.getByRole('button',{name:'Add shot',exact:true}).click();await page.locator('.studio-record').last().getByRole('textbox',{name:'Name',exact:true}).fill(name);}
 await page.getByRole('tab',{name:'Mission director',exact:true}).click();const row=page.locator('.studio-record').first(),scene=row.locator('details').filter({has:page.locator('summary').filter({hasText:/^Camera scene$/})});await scene.locator(':scope > summary').click();const enabled=scene.getByRole('checkbox',{name:'Play a camera scene for this objective',exact:true});await enabled.check();
 await scene.getByRole('combobox',{name:'Mission last shot 1',exact:true}).selectOption({index:0});await scene.getByRole('combobox',{name:'Mission scene timing 1',exact:true}).selectOption('complete');await expect(scene).toContainText('1 shots · 3 seconds.');
 const build=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});await build.locator(':scope > summary').click();const intro=build.getByRole('checkbox',{name:'Play saved camera shots as the mission intro',exact:true});await expect(intro).not.toBeChecked();await build.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();await expect(build).toContainText('A mission binding is attached.');
 await page.keyboard.press('Control+s');const source=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge?.logic?.handwrittenSources?.find((s:any)=>s.filename==='gs_mission.hsc')?.content);await expect.poll(source).toContain('(script static void gs_scene_1');const prepared=await source();expect(prepared).not.toContain('(script static void gs_cinematic');expect(prepared.indexOf('(gs_scene_1)')).toBeLessThan(prepared.indexOf('(game_won)'));
 await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(page.getByRole('button',{name:'Remove shot 1',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Remove shot 2',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Edit cameras visually',exact:true}).click();await openDrawer(page,'Camera keys');await expect(page.getByRole('button',{name:'Delete key',exact:true})).toBeDisabled();
 await openDrawer(page,'Lens & composition');const name=page.getByRole('textbox',{name:'Camera key name',exact:true});await name.fill('Changed local view');await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Mission director',exact:true}).click();if(!await intro.isVisible())await build.locator(':scope > summary').click();const review=build.locator('details').filter({has:page.locator('summary').filter({hasText:/^Review attached mission data$/})});await review.locator(':scope > summary').click();await review.getByRole('button',{name:'Review attached mission',exact:true}).click();await expect(review.getByRole('textbox',{name:'Attached mission camera scene',exact:true})).toHaveValue(/^complete/);await review.getByRole('checkbox',{name:/Replace local mission beats and any included camera shots/}).check();await review.getByRole('button',{name:'Use attached mission data',exact:true}).click();await expect(intro).not.toBeChecked();
 await page.getByRole('tab',{name:'Cinematic timeline',exact:true}).click();await expect(page.locator('.studio-record').first().getByRole('textbox',{name:'Name',exact:true})).toHaveValue('Return view');await page.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('Control+z');await expect(page.locator('.studio-record').first().getByRole('textbox',{name:'Name',exact:true})).toHaveValue('Changed local view');await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await page.getByRole('tab',{name:'Mission director',exact:true}).click();if(!await enabled.isVisible())await scene.locator(':scope > summary').click();await expect(enabled).toBeChecked();await expect(scene.getByRole('combobox',{name:'Mission scene timing 1',exact:true})).toHaveValue('complete');
 await enabled.uncheck();if(!await intro.isVisible())await build.locator(':scope > summary').click();await build.getByRole('button',{name:'Prepare mission for native build',exact:true}).click();await page.keyboard.press('Control+s');await expect.poll(source).not.toContain('(script static void gs_scene_1');
});

test('campaign population batch previews native bounds and retains source through Undo Save and reopening',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;
 p.quickForge={schemaVersion:1,name:'Campaign difficulty source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'marines',actorPath:'characters/marine',position:[1,2,3],startActive:false,count:4,spacing:1},{name:'flood',actorPath:'characters/flood',position:[4,2,3],startActive:false,count:2,spacing:1}]};});
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();
 const batch=ai.locator('.campaign-difficulty-batch');await batch.locator('summary').click();const apply=batch.getByRole('button',{name:'Apply campaign population scaling',exact:true});await expect(apply).toBeDisabled();
 await batch.getByRole('spinbutton',{name:'Campaign normal population factor',exact:true}).fill('.5');await batch.getByRole('spinbutton',{name:'Campaign insane population factor',exact:true}).fill('4');
 const preview=batch.getByRole('table',{name:'Campaign population preview',exact:true});await expect(preview).toContainText('4 → 2');await expect(preview).toContainText('Capped at authored starts');
 await apply.click();const groups=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.campaignEncounters);
 await expect.poll(async()=>(await groups()).map((entry:any)=>entry.difficulty)).toEqual([{normal:2,insane:4},{normal:1,insane:2}]);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(async()=>(await groups()).every((entry:any)=>entry.difficulty===undefined)).toBe(true);
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');await expect.poll(async()=>(await groups())[1].difficulty?.normal).toBe(1);
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters[0].difficulty)).toEqual({normal:2,insane:4});
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 if(!await batch.isVisible())await ai.locator(':scope > summary').click();if(!await apply.isVisible())await batch.locator('summary').click();
 await batch.getByRole('spinbutton',{name:'Campaign normal population factor',exact:true}).fill('');await expect(apply).toBeDisabled();
 await ai.getByRole('combobox',{name:'Campaign encounter',exact:true}).selectOption('flood');await batch.getByRole('combobox',{name:'Campaign difficulty scope',exact:true}).selectOption('selected');await batch.getByRole('spinbutton',{name:'Campaign normal population factor',exact:true}).fill('0');
 await expect(preview.getByRole('row')).toHaveCount(2);await expect(preview).toContainText('flood');await expect(preview).not.toContainText('marines');await apply.click();await expect.poll(async()=>(await groups()).map((entry:any)=>entry.difficulty?.normal)).toEqual([2,0]);await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect.poll(async()=>(await groups())[1].difficulty?.normal).toBe(1);
 await expect.poll(async()=>(await groups()).map((entry:any)=>entry.position)).toEqual([[1,2,3],[4,2,3]]);
});

test('campaign individual starts share form source, editor selection, pose properties, locks and history',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;p.quickForge={schemaVersion:1,name:'Campaign poses',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2,spacing:.75}]};});
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();const poses=ai.locator('.campaign-start-poses');await poses.locator('summary').click();
 const x=poses.getByRole('spinbutton',{name:'Campaign start X',exact:true});await x.fill('2');await x.press('Tab');const heading=poses.getByRole('spinbutton',{name:'Campaign start facing degrees',exact:true});await heading.fill('90');await heading.press('Tab');
 const group=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.campaignEncounters[0]);await expect.poll(async()=>(await group()).starts?.[0].position[0]).toBe(2);await expect.poll(async()=>(await group()).starts?.[0].facingRadians).toBeCloseTo(Math.PI/2,6);
 await poses.getByRole('button',{name:'Duplicate AI start',exact:true}).click();await expect.poll(async()=>(await group()).count).toBe(3);await poses.getByRole('button',{name:'Remove AI start',exact:true}).click();await expect.poll(async()=>(await group()).count).toBe(2);
 await page.keyboard.press('Control+z');await expect.poll(async()=>(await group()).count).toBe(3);await page.keyboard.press('Control+y');await expect.poll(async()=>(await group()).count).toBe(2);
 await poses.getByRole('combobox',{name:'Campaign starting location',exact:true}).selectOption('grid-0');await poses.getByRole('checkbox',{name:'Lock start editing',exact:true}).check();await expect(x).toBeDisabled();await expect(poses.getByRole('button',{name:'Reset AI starts to grid',exact:true})).toBeDisabled();await poses.getByRole('checkbox',{name:'Lock start editing',exact:true}).uncheck();
 await poses.getByRole('button',{name:'Select AI start in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Build & check playtest',exact:true})).toBeVisible();await openDrawer(page,'Inspector');const props=page.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('button',{name:'Properties',exact:true});await revealPagedControl(props);await props.click();
 await expect(page.getByRole('textbox',{name:'Selected object name',exact:true})).toHaveValue('guards / Start 0');await expect(page.getByRole('spinbutton',{name:'Rotation X',exact:true})).toBeDisabled();await expect(page.getByRole('spinbutton',{name:'Rotation Z',exact:true})).toHaveValue('90');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters[0].starts[0].position[0])).toBe(2);
});


test('campaign behavior source has functional controls history Save and reopening',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;p.quickForge={schemaVersion:1,name:'Campaign behavior',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2}]};});
 const card=()=>page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})});await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();const initial=ai.getByRole('combobox',{name:'Campaign initial AI state',exact:true}),returned=ai.getByRole('combobox',{name:'Campaign return AI state',exact:true});
 await expect(initial).toHaveValue('alert');await expect(returned).toHaveValue('alert');await initial.selectOption('sleeping');await returned.selectOption('guarding');
 const group=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.campaignEncounters[0]);await expect.poll(async()=>(await group()).behavior).toEqual({initialState:'sleeping',returnState:'guarding'});await page.keyboard.press('Control+z');await expect(returned).toHaveValue('alert');await page.keyboard.press('Control+y');await expect(returned).toHaveValue('guarding');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters[0].behavior)).toEqual({initialState:'sleeping',returnState:'guarding'});
 await chooseTool(page,'Map library');await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await initial.isVisible())await ai.locator(':scope > summary').click();await expect(initial).toHaveValue('sleeping');await expect(returned).toHaveValue('guarding');expect((await group()).starts).toBeUndefined();
});


test('campaign patrol authoring connects native movement states viewport selection order history and Save',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;p.quickForge={schemaVersion:1,name:'Patrol',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2}]};});
 const card=()=>page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})});await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();const initial=ai.getByRole('combobox',{name:'Campaign initial AI state',exact:true});await expect(initial.locator('option[value="moving_loop"]')).toHaveJSProperty('disabled',true);const route=ai.locator('.campaign-patrol');await route.locator('summary').click();await route.getByRole('button',{name:'Add patrol point',exact:true}).click();await expect(initial.locator('option[value="moving_loop"]')).toHaveJSProperty('disabled',true);await route.getByRole('button',{name:'Add patrol point',exact:true}).click();await initial.selectOption('moving_loop');
 const group=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.campaignEncounters[0]);const x=route.getByRole('spinbutton',{name:'Campaign patrol X',exact:true});await x.fill('4');await x.press('Tab');const maximum=route.getByRole('spinbutton',{name:'Campaign patrol maximum wait',exact:true});await maximum.fill('2');await maximum.press('Tab');const minimum=route.getByRole('spinbutton',{name:'Campaign patrol minimum wait',exact:true});await minimum.fill('1');await minimum.press('Tab');await expect.poll(async()=>(await group()).patrol?.points?.[1]?.waitSeconds).toEqual([1,2]);const ids=(await group()).patrol.points.map((p:any)=>p.id);await route.getByRole('button',{name:'Move patrol point earlier',exact:true}).click();await expect.poll(async()=>(await group()).patrol.points.map((p:any)=>p.id)).toEqual([...ids].reverse());await page.keyboard.press('Control+z');await expect.poll(async()=>(await group()).patrol.points.map((p:any)=>p.id)).toEqual(ids);await page.keyboard.press('Control+y');
 await route.getByRole('checkbox',{name:'Lock patrol point editing',exact:true}).check();await expect(x).toBeDisabled();await expect(route.getByRole('button',{name:'Move patrol point later',exact:true})).toBeDisabled();await route.getByRole('checkbox',{name:'Lock patrol point editing',exact:true}).uncheck();await expect(route.getByRole('button',{name:'Remove patrol point',exact:true})).toBeDisabled();await route.getByRole('button',{name:'Select patrol point in Level Editor',exact:true}).click();await openDrawer(page,'Inspector');const properties=page.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('button',{name:'Properties',exact:true});await revealPagedControl(properties);await properties.click();await expect(page.getByRole('textbox',{name:'Selected object name',exact:true})).toHaveValue('guards / Patrol 0');await expect(page.getByRole('spinbutton',{name:'Rotation X',exact:true})).toBeDisabled();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters[0].patrol.points[0].waitSeconds)).toEqual([1,2]);
 await chooseTool(page,'Map library');await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await initial.isVisible())await ai.locator(':scope > summary').click();await expect(initial).toHaveValue('moving_loop');expect((await group()).patrol.points[0].position[0]).toBe(4);
});


test('campaign firing source separates tactical groups and placement with history Save and Inspector ownership',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;p.quickForge={schemaVersion:1,name:'Combat source',template:'customBlank',runtimeId:'mccSteam',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2}]};});const card=()=>page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})});await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);const ai=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Campaign AI encounters/})});await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();const combat=ai.locator('.campaign-combat');await combat.locator(':scope > summary').click();await combat.getByRole('button',{name:'Customize firing source',exact:true}).click();
 const x=combat.getByRole('spinbutton',{name:'Campaign firing X',exact:true});await x.fill('4');await x.press('Tab');await combat.getByRole('combobox',{name:'Campaign firing group',exact:true}).selectOption('z');await expect(combat.getByText(/not selected by any tactical context/)).toBeVisible();await combat.getByRole('combobox',{name:'Campaign tactical context',exact:true}).selectOption('attackingGuard');await combat.getByRole('checkbox',{name:'Include firing group Z for Attacking guard',exact:true}).check();const group=()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.quickForge.campaignEncounters[0]);await expect.poll(async()=>(await group()).combat?.groups?.attackingGuard).toEqual(['a','z']);await page.keyboard.press('Control+z');await expect(combat.getByRole('checkbox',{name:'Include firing group Z for Attacking guard',exact:true})).not.toBeChecked();await page.keyboard.press('Control+y');
 await combat.getByRole('combobox',{name:'Campaign tactical context',exact:true}).selectOption('attacking');await combat.getByRole('checkbox',{name:'Include firing group Z for Attacking',exact:true}).check();await expect.poll(async()=>(await group()).combat.groups.attacking).toEqual(['a','z']);const requested=(await group()).combat.groups;const compatibility=combat.locator('details').filter({has:page.locator('summary').filter({hasText:'MCC search-group compatibility'})});await compatibility.locator(':scope > summary').click();const apply=compatibility.getByRole('button',{name:'Include attacking groups in both search contexts',exact:true});await expect(apply).toBeEnabled();await apply.click();await expect.poll(async()=>(await group()).combat.groups.attackingSearch).toEqual(['a','z']);await expect.poll(async()=>(await group()).combat.groups.defendingSearch).toEqual(['a','z']);await expect(apply).toBeDisabled();await page.keyboard.press('Control+z');await expect.poll(async()=>(await group()).combat.groups).toEqual(requested);await page.keyboard.press('Control+y');await expect(apply).toBeDisabled();
 await combat.getByRole('button',{name:'Duplicate firing position',exact:true}).click();await expect.poll(async()=>(await group()).combat?.points.length).toBe(3);await combat.getByRole('button',{name:'Remove firing position',exact:true}).click();await expect.poll(async()=>(await group()).combat?.points.length).toBe(2);await combat.getByRole('combobox',{name:'Campaign firing position',exact:true}).selectOption('grid-0');await combat.getByRole('checkbox',{name:'Lock firing position editing',exact:true}).check();await expect(x).toBeDisabled();await expect(combat.getByRole('button',{name:'Reset firing source to native defaults',exact:true})).toBeDisabled();await combat.getByRole('checkbox',{name:'Lock firing position editing',exact:true}).uncheck();
 await combat.getByRole('button',{name:'Select firing position in Level Editor',exact:true}).click();await openDrawer(page,'Inspector');const properties=page.getByRole('region',{name:'Inspector panel',exact:true}).getByRole('button',{name:'Properties',exact:true});await revealPagedControl(properties);await properties.click();await expect(page.getByRole('textbox',{name:'Selected object name',exact:true})).toHaveValue('guards / Firing 0');await expect(page.getByRole('spinbutton',{name:'Rotation Z',exact:true})).toBeDisabled();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.campaignEncounters[0].combat.points[0].position[0])).toBe(4);await chooseTool(page,'Map library');await card().click();await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(!await combat.isVisible())await ai.locator(':scope > summary').click();if(!await x.isVisible())await combat.locator(':scope > summary').click();await expect(x).toHaveValue('4');expect((await group()).combat.groups.attackingSearch).toEqual(['a','z']);expect((await group()).combat.groups.defendingSearch).toEqual(['a','z']);expect((await group()).starts).toBeUndefined();await combat.getByRole('button',{name:'Reset firing source to native defaults',exact:true}).click();await expect(combat.getByRole('button',{name:'Customize firing source',exact:true})).toBeVisible();await page.keyboard.press('Control+z');await expect(x).toHaveValue('4');
});


async function mockCampaignHud(page:Page){
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,project=w.__sparkMock.projects.a.project;
    project.studio={schemaVersion:1,missions:[{id:'tech',title:'Technology',objective:'Recover technology',trigger:'manual',encounterName:'',hudObjective:true,hudText:'Recover technology.'}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[],gameTypes:[]}};
    w.__sparkMock.hudBuilds=[];
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='runtime_workbench_report'){const value=await invoke(command,args);value.sourceIssue=null;value.toolsIssue=null;value.workingSource={target:'gbx-custom',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64)};return value;}
      if(command==='prepare_mission_hud')return{projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),hud:{originalCount:1,inputMessages:[{name:'original',panels:[{kind:'text',value:'Original'}]}],messages:[{name:'original',panels:[{kind:'text',value:'Original'}]},{name:'gs_mission_obj_1',panels:[{kind:'text',value:w.__sparkMock.projects.a.project.studio.missions[0].hudText}]}],review:{inputReference:'original.hud_message_text',inputTagSha256:'d'.repeat(64),sourceSha256:'e'.repeat(64),messagesSha256:'f'.repeat(64),outputTagPath:'gs_hud/reviewed',stringToolSha256:'b'.repeat(64)}}};
      if(command==='build_working_tags'){w.__sparkMock.hudBuilds.push(structuredClone(args));return 'synthetic-hud-job';}
      return invoke(command,args);
    };
  });
  await openFixture(page);
}

test('campaign HUD review builds the saved script and preserves draft history',async({page})=>{
  await mockCampaignHud(page);
  await chooseTool(page,'Creator Studio');await openMissionBeats(page);const completion=page.getByText('Native objective & completion',{exact:true});await revealPagedControl(completion);await completion.click();
  const objective=page.getByRole('textbox',{name:'HUD objective 1',exact:true});await revealPagedControl(objective);await objective.fill('Return with the technology.');await objective.blur();
  await page.keyboard.press('Control+z');await expect(objective).toHaveValue('Recover technology.');await page.keyboard.press('Control+y');await expect(objective).toHaveValue('Return with the technology.');await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions[0].hudText)).toBe('Return with the technology.');
  await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();
  await page.evaluate(()=>{const read=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){const file=this;return file.name==='mission.hsc'?new Promise<ArrayBuffer>((resolve,reject)=>setTimeout(()=>void read.call(file).then(resolve,reject),150)):read.call(file);};});
  await editor.locator('input[type=file]').setInputFiles({name:'mission.hsc',mimeType:'text/plain',buffer:Buffer.from('(script dormant mission (sleep 1))')});await page.keyboard.press('Control+s');
  const sourceReview=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(sourceReview);await sourceReview.check();
  const hud=editor.locator('.native-mission-hud');await revealPagedControl(hud.locator('> summary'));await hud.locator('> summary').click();await hud.getByRole('button',{name:'Prepare mission HUD messages',exact:true}).click();
  const build=hud.getByRole('button',{name:'Build script & mission HUD',exact:true});await expect(build).toBeDisabled();await expect(hud).toContainText('1 original messages preserved; 2 messages');await expect(hud.getByRole('list',{name:'Campaign HUD message review'})).toContainText('gs_mission_obj_1');
  const review=hud.getByRole('checkbox',{name:'I reviewed the mission messages and their HaloScript references.',exact:true});await revealPagedControl(review);await review.check();await expect(build).toBeEnabled();await build.click();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.hudBuilds);expect(calls).toHaveLength(1);expect(calls[0]).toMatchObject({projectId:'a',compileScripts:true,expectedBuildId:'owned-ce-source',expectedSourceDirectory:'owned/tags',scriptAttachment:{filename:'mission.hsc',content:'(script dormant mission (sleep 1))'},missionHud:{outputTagPath:'gs_hud/reviewed',messagesSha256:'f'.repeat(64)}});
});


test('campaign HUD text builds without a script edit and rejects stale objective reviews',async({page})=>{
  await mockCampaignHud(page);await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();
  const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();
  const hud=editor.locator('.native-mission-hud');await revealPagedControl(hud.locator('> summary'));await hud.locator('> summary').click();await hud.getByRole('button',{name:'Prepare mission HUD messages',exact:true}).click();
  const review=hud.getByRole('checkbox',{name:'I reviewed the mission messages and their HaloScript references.',exact:true});await revealPagedControl(review);await review.check();
  await page.keyboard.press('Escape');await chooseTool(page,'Creator Studio');await openMissionBeats(page);const completion=page.getByText('Native objective & completion',{exact:true});await revealPagedControl(completion);await completion.click();const text=page.getByRole('textbox',{name:'HUD objective 1',exact:true});await revealPagedControl(text);await text.fill('Return safely.');await text.blur();await page.keyboard.press('Control+s');
  await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();await revealPagedControl(hud.locator('> summary'));if(await hud.getAttribute('open')===null)await hud.locator('> summary').click();await expect(hud.getByRole('button',{name:'Build mission HUD text',exact:true})).toHaveCount(0);
  await hud.getByRole('button',{name:'Prepare mission HUD messages',exact:true}).click();await expect(review).not.toBeChecked();await review.check();const build=hud.getByRole('button',{name:'Build mission HUD text',exact:true});await revealPagedControl(build);await build.click();
  const calls=await page.evaluate(()=>(window as any).__sparkMock.hudBuilds);expect(calls).toHaveLength(1);expect(calls[0].compileScripts).toBe(false);expect(calls[0].scriptAttachment).toBeUndefined();expect(calls[0].missionHud.outputTagPath).toBe('gs_hud/reviewed');
});


test('runtime dock serializes a burst of native source refreshes',async({page})=>{
  await mockCampaignHud(page);
  await page.evaluate(()=>{
    const internal=(window as any).__TAURI_INTERNALS__,invoke=internal.invoke.bind(internal);
    (window as any).__dockBurst={calls:0,active:0,peak:0,releases:[]};
    internal.invoke=(command:string,args:any)=>{
      if(command!=='runtime_workbench_report')return invoke(command,args);
      const state=(window as any).__dockBurst;state.calls++;state.active++;state.peak=Math.max(state.peak,state.active);
      return new Promise(resolve=>state.releases.push(async()=>{const report=await invoke(command,args);state.active--;resolve(report);}));
    };
    for(let i=0;i<20;i++)window.dispatchEvent(new CustomEvent('guilty-spark-native-source-changed',{detail:{projectId:'a'}}));
  });
  await expect.poll(()=>page.evaluate(()=>(window as any).__dockBurst.calls)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__dockBurst.peak)).toBe(1);
  await page.evaluate(()=>(window as any).__dockBurst.releases.shift()());
  await expect.poll(()=>page.evaluate(()=>(window as any).__dockBurst.calls)).toBe(2);
  await page.evaluate(()=>(window as any).__dockBurst.releases.shift()());
  expect(await page.evaluate(()=>(window as any).__dockBurst.peak)).toBe(1);
  await expect.poll(()=>page.evaluate(()=>(window as any).__dockBurst.active)).toBe(0);
});


test('build audits serialize rapid mission edits without discarding history',async({page})=>{
  await mockCampaignHud(page);
  await chooseTool(page,'Build & playtest');
  await chooseTool(page,'Creator Studio');await openMissionBeats(page);
  await page.evaluate(()=>{
    const internal=(window as any).__TAURI_INTERNALS__,invoke=internal.invoke.bind(internal);
    const state=(window as any).__buildBurst={calls:0,active:0,peak:0,releases:[],restore:()=>{internal.invoke=invoke;}};
    internal.invoke=(command:string,args:any)=>{
      if(command!=='launch_readiness')return invoke(command,args);
      state.calls++;state.active++;state.peak=Math.max(state.peak,state.active);
      return new Promise((resolve,reject)=>state.releases.push(async()=>{try{resolve(await invoke(command,args));}catch(error){reject(error);}finally{state.active--;}}));
    };
  });
  const title=page.locator('.studio-record').first().getByRole('textbox',{name:'Title',exact:true});
  for(let i=0;i<20;i++)await title.fill('Mission edit '+i);
  await expect.poll(()=>page.evaluate(()=>(window as any).__buildBurst.calls)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__buildBurst.peak)).toBe(1);
  await page.evaluate(()=>(window as any).__buildBurst.releases.shift()());
  await expect.poll(()=>page.evaluate(()=>(window as any).__buildBurst.calls)).toBe(2);
  await page.evaluate(()=>(window as any).__buildBurst.releases.shift()());
  await expect.poll(()=>page.evaluate(()=>(window as any).__buildBurst.active)).toBe(0);
  expect(await page.evaluate(()=>(window as any).__buildBurst.peak)).toBe(1);
  await page.evaluate(()=>(window as any).__buildBurst.restore());
  await title.blur();await page.keyboard.press('Control+z');await expect(title).toHaveValue('Mission edit 18');
  await page.keyboard.press('Control+y');await expect(title).toHaveValue('Mission edit 19');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions[0].title)).toBe('Mission edit 19');
});


for(const phase of ['unchanged','listing','opening','admission'] as const)test('recovered module requests '+(phase==='unchanged'?'survive unchanged runtime inspection refresh':phase==='admission'?'show native admission errors during refresh':'reject changed source during '+phase),async({page})=>{
 const changedSource=phase==='listing';
 await mockCampaignHud(page);
 await page.evaluate(async()=>{
  const w=window as any,internal=w.__TAURI_INTERNALS__,invoke=internal.invoke.bind(internal),content='(script dormant recovered (sleep 1))';
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content)),sha256=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  const selection={projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'e'.repeat(64),modules:[{filename:'recovered.hsc',sha256,bytes:content.length,unavailable:null}]};
  w.__moduleRefresh={changed:false,list:[],open:[],content};
  internal.invoke=async(command:string,args:any)=>{
   if(command==='runtime_workbench_report'){const value=await invoke(command,args);if(w.__moduleRefresh.changed)value.workingSource={...value.workingSource,buildId:'different-source',tagsDirectory:'owned/other-tags'};return value;}
   if(command==='working_script_sources')return new Promise(resolve=>w.__moduleRefresh.list.push(()=>resolve(structuredClone(selection))));
   if(command==='working_script_source')return new Promise(resolve=>w.__moduleRefresh.open.push(()=>resolve({selection:structuredClone(selection),script:{filename:'recovered.hsc',content,sha256,replacesSha256:sha256}})));
   return invoke(command,args);
  };
 });
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();
 await editor.getByRole('button',{name:'List recovered modules',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__moduleRefresh.list.length)).toBe(1);
 if(changedSource)await page.evaluate(()=>(window as any).__moduleRefresh.changed=true);
 const refresh=page.getByRole('button',{name:'Refresh inspection',exact:true});await refresh.click();await expect(refresh).toBeEnabled();
 await page.evaluate(()=>(window as any).__moduleRefresh.list.shift()());
 if(changedSource){await expect(editor.getByRole('button',{name:'Edit selected module',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft)).toBeFalsy();return;}
 const edit=editor.getByRole('button',{name:'Edit selected module',exact:true});await expect(edit).toBeEnabled();await edit.click();await expect.poll(()=>page.evaluate(()=>(window as any).__moduleRefresh.open.length)).toBe(1);
 if(phase==='opening')await page.evaluate(()=>(window as any).__moduleRefresh.changed=true);
 await refresh.click();await expect(refresh).toBeEnabled();await page.evaluate(()=>(window as any).__moduleRefresh.open.shift()());
 if(phase==='opening'){await expect(editor.getByRole('textbox',{name:'Edit source',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft)).toBeFalsy();return;}
 const text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toHaveValue('(script dormant recovered (sleep 1))');const expected='(script dormant recovered (sleep 1))'+(phase==='admission'?'\n; Reviewed source change':'');if(phase==='admission')await text.fill(expected);await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.content)).toBe(expected);
 if(phase==='admission'){
  await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='build_working_tags'?new Promise((_,reject)=>{w.__moduleRefresh.rejectBuild=()=>reject(Error('Synthetic native admission refused; previous-good retained'));}):invoke(command,args);});
  const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();
  await editor.getByRole('button',{name:'Build reviewed script revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>typeof (window as any).__moduleRefresh.rejectBuild)).toBe('function');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('guilty-spark-native-source-changed',{detail:{projectId:'a'}})));await expect(refresh).toBeEnabled();await page.evaluate(()=>(window as any).__moduleRefresh.rejectBuild());
  await expect(page.getByRole('alert')).toContainText('Synthetic native admission refused; previous-good retained');expect(await page.evaluate(()=>(window as any).__sparkMock.hudBuilds.length)).toBe(0);
 }
});

test('existing-camera cinematic uses saved timeline, source identity and explicit script review',async({page})=>{
 await mockCampaignHud(page);page.on('dialog',dialog=>dialog.accept());
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='working_script_sources')return{projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[],...(args.includeCameras?{cameraReview:{tagIdentity:'e'.repeat(64),scriptNames:['original'],cameras:[{index:0,name:'intro_a',position:[1,2,3],orientationRadians:[0,0,0],fovRadians:Math.PI/3},{index:1,name:'intro_b',position:[4,5,6],orientationRadians:[.5,.1,0],fovRadians:Math.PI/3}]}}:{})};return invoke(command,args);};});
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();let editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();const take=editor.locator('.native-cinematic-source');await revealPagedControl(take.locator('> summary'));await take.locator('> summary').click();
 await take.getByRole('button',{name:'Read native cameras & modules',exact:true}).click();await take.getByRole('button',{name:'Add native camera to take',exact:true}).click();await take.getByRole('combobox',{name:'Existing cinematic camera',exact:true}).selectOption('1');await take.getByRole('button',{name:'Add native camera to take',exact:true}).click();await page.keyboard.press('Control+s');
 await take.getByRole('button',{name:'Edit take timing in Machinima',exact:true}).click();await expect(page.locator('[role=dialog].runtime-details-dialog')).toHaveCount(0);await page.getByRole('button',{name:'intro_b',exact:true}).click();await openDrawer(page,'Lens & composition');const duration=page.getByRole('spinbutton',{name:'Key duration (seconds)',exact:true});await revealPagedControl(duration);await duration.fill('3');await duration.press('Tab');await page.keyboard.press('Control+s');
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();editor=page.locator('.native-script-attachment');const restoredTake=editor.locator('.native-cinematic-source');if(await restoredTake.getAttribute('open')===null)await restoredTake.locator('> summary').click();const prepare=editor.getByRole('button',{name:'Prepare timed cinematic source',exact:true});await revealPagedControl(prepare);await prepare.click();await page.keyboard.press('Control+s');const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();const build=editor.getByRole('button',{name:'Attach source & compile',exact:true});await expect(build).toBeEnabled();await build.click();const args=await page.evaluate(()=>(window as any).__sparkMock.hudBuilds.at(-1));expect(args.expectedTagIdentity).toBe('e'.repeat(64));expect(args.scriptAttachment.filename).toBe('gs_cinematic.hsc');expect(args.scriptAttachment.content).toContain('(camera_set intro_a 0)');expect(args.scriptAttachment.content).toContain('(camera_set intro_b 90)');
});

test('native cinematic area activation uses saved history and refuses a changed missing trigger',async({page})=>{
 await mockCampaignHud(page);page.on('dialog',dialog=>dialog.accept());
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='working_script_sources')return{projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[],...(args.includeCameras?{cameraReview:{tagIdentity:(w.__missingCinematicArea?'f':'e').repeat(64),scenarioType:0,triggerVolumes:w.__missingCinematicArea?[]:['be_insert'],scriptNames:['original'],cameras:[{index:0,name:'intro_a',position:[1,2,3],orientationRadians:[0,0,0],fovRadians:Math.PI/3}]}}:{})};return invoke(command,args);};});
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();const take=editor.locator('.native-cinematic-source');await revealPagedControl(take.locator('> summary'));await take.locator('> summary').click();const read=take.getByRole('button',{name:'Read native cameras & modules',exact:true});await read.click();await take.getByRole('button',{name:'Add native camera to take',exact:true}).click();await page.locator('.runtime-details-dialog').getByRole('button',{name:'Save map',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.shots.length)).toBe(1);
 const activation=take.getByRole('combobox',{name:'Cinematic activation',exact:true});await activation.selectOption('area');await expect(take.getByRole('combobox',{name:'Cinematic trigger area',exact:true})).toHaveValue('be_insert');await page.keyboard.press('Control+z');await expect(activation).toHaveValue('manual');await page.keyboard.press('Control+y');await expect(activation).toHaveValue('area');await take.getByRole('button',{name:'Save take settings',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.cinematicTriggerVolume)).toBe('be_insert');
 const prepare=take.getByRole('button',{name:'Prepare timed cinematic source',exact:true});await prepare.click();const saveDraft=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(saveDraft);await saveDraft.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.filename)).toBe('gs_cinematic.hsc');const original=await page.evaluate(()=>(window as any).__sparkMock.saved.scenarioScriptDraft.content);expect(original).toContain('(script startup gs_cinematic_start');expect(original).toContain('(volume_test_objects be_insert (players))');const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();const build=editor.getByRole('button',{name:'Attach source & compile',exact:true});await expect(build).toBeEnabled();
 await page.evaluate(()=>(window as any).__missingCinematicArea=true);await read.click();await expect(build).toBeDisabled();await prepare.click();await expect(page.getByRole('alert')).toContainText('trigger area is missing or ambiguous');expect(await page.evaluate(()=>(window as any).__sparkMock.saved.scenarioScriptDraft.content)).toBe(original);expect(await page.evaluate(()=>(window as any).__sparkMock.hudBuilds.length)).toBe(0);
 await page.evaluate(()=>(window as any).__missingCinematicArea=false);await read.click();await prepare.click();await page.keyboard.press('Control+s');await review.check();await expect(build).toBeEnabled();await build.click();const args=await page.evaluate(()=>(window as any).__sparkMock.hudBuilds.at(-1));expect(args.expectedTagIdentity).toBe('e'.repeat(64));expect(args.scriptAttachment.content).toContain('(gs_cinematic)');
});


test('mission beats stay compact and lazy without losing keyboard edits, history or Save',async({page},testInfo)=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 await mockDesktop(page);
 await page.evaluate(()=>{const p=(window as any).__sparkMock.projects.a.project;
  p.studio={schemaVersion:1,missions:Array.from({length:128},(_,i)=>({id:'compact-'+i,title:'Objective '+(i+1),objective:'Preserve mission '+i,trigger:'manual',encounterName:'',hudObjective:true,hudText:'Objective '+(i+1)})),shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');
 const rows=page.locator('.studio-mission-record');await expect(rows).toHaveCount(128);
 await expect(page.locator('.studio-beat-body')).toHaveCount(0);
 for(const size of [{width:800,height:600},{width:1500,height:950},{width:5120,height:1440}]){
  await page.setViewportSize(size);
  const summary=rows.first().locator(':scope > summary');await revealPagedControl(summary);
  const geometry=await summary.evaluate(node=>({height:node.getBoundingClientRect().height,width:node.clientWidth,scroll:node.scrollWidth}));
  expect(geometry.height).toBeLessThanOrEqual(40);expect(geometry.scroll).toBeLessThanOrEqual(geometry.width+1);
 }
 const row=rows.nth(6),summary=row.locator(':scope > summary');await revealPagedControl(summary);await summary.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.studio-beat-body')).toHaveCount(1);
 const title=row.getByRole('textbox',{name:'Title',exact:true});await title.fill('Return to extraction');await title.blur();
 await summary.focus();await page.keyboard.press('Control+z');await expect(title).toHaveValue('Objective 7');await page.keyboard.press('Control+y');await expect(title).toHaveValue('Return to extraction');
 await page.keyboard.press('Space');await expect(page.locator('.studio-beat-body')).toHaveCount(0);await expect(summary).toContainText('Return to extraction');
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[6].title)).toBe('Return to extraction');
 await chooseTool(page,'Level editor');await chooseTool(page,'Creator Studio');await expect(page.locator('.studio-beat-body')).toHaveCount(0);
 await revealPagedControl(summary);await summary.click();await expect(title).toHaveValue('Return to extraction');
 const native=row.locator('.studio-native-objective');await native.locator(':scope > summary').click();const hud=row.getByRole('textbox',{name:'HUD objective 7',exact:true});await hud.fill('Equipment banked. Survivors extracted.');await hud.blur();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[6].hudText)).toBe('Equipment banked. Survivors extracted.');
 await expect(page.getByRole('button',{name:'Add beat',exact:true})).toBeDisabled();await expect(rows).toHaveCount(128);
 const collapse=page.getByRole('button',{name:'Collapse all beats',exact:true});
 // A nested disclosure changes neither parent expansion nor mission/history.
 const notes=native.locator('.studio-native-notes');await notes.locator(':scope > summary').click();await notes.locator(':scope > summary').click();
 await expect(row).toHaveAttribute('open','');await expect(page.locator('.studio-beat-body')).toHaveCount(1);
 await expect(row.locator('.studio-record-heading')).toHaveCount(0);
 const measurements=[];
 for(const size of [{width:800,height:600},{width:1280,height:720},{width:1366,height:768},{width:1500,height:950},{width:1920,height:1080},{width:2560,height:1080},{width:3440,height:1440},{width:5120,height:1440}]){
  await page.setViewportSize(size);await revealPagedControl(native.locator(':scope > summary'));
  const dimensions=await native.evaluate(node=>({height:node.getBoundingClientRect().height,overflow:node.scrollWidth-node.clientWidth}));
  expect(dimensions.overflow).toBeLessThanOrEqual(1);expect(dimensions.height).toBeLessThanOrEqual(size.width<=900?240:180);
  for(const control of await native.locator('input').all()){
   const bounds=await control.evaluate(node=>{const rect=node.getBoundingClientRect(),parent=node.closest('.studio-native-objective')!.getBoundingClientRect();return {left:rect.left-parent.left,right:parent.right-rect.right,width:rect.width,height:rect.height};});
   expect(bounds.left).toBeGreaterThanOrEqual(0);expect(bounds.right).toBeGreaterThanOrEqual(-1);expect(bounds.width).toBeGreaterThan(0);expect(bounds.height).toBeGreaterThan(0);
  }
  measurements.push({...size,...dimensions});
  if(size.width===1500||size.width===800)await native.screenshot({path:testInfo.outputPath('compact-objective-'+size.width+'.png')});
 }
 console.log('Compact mission controls:',JSON.stringify(measurements));
 await testInfo.attach('compact-objective-layouts',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});
 // Several expanded rows can be collapsed at once, without delayed native toggle events reopening them.
 await revealPagedControl(rows.nth(5).locator(':scope > summary'));await rows.nth(5).locator(':scope > summary').click();
 await expect(page.locator('.studio-beat-body')).toHaveCount(2);await revealPagedControl(collapse);await collapse.focus();await page.keyboard.press('Enter');
 await expect(page.locator('.studio-beat-body')).toHaveCount(0);await expect(collapse).toBeDisabled();
 for(let i=0;i<8;i++){await revealPagedControl(summary);await summary.focus();await page.keyboard.press('Enter');await expect(page.locator('.studio-beat-body')).toHaveCount(1);await page.keyboard.press('Space');await expect(page.locator('.studio-beat-body')).toHaveCount(0);}
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[6].hudText)).toBe('Equipment banked. Survivors extracted.');
 await summary.focus();await page.keyboard.press('Control+z');await summary.press('Enter');await native.locator(':scope > summary').click();await expect(hud).toHaveValue('Objective 7');
 await summary.focus();await page.keyboard.press('Control+y');await expect(hud).toHaveValue('Equipment banked. Survivors extracted.');
 expect(errors).toEqual([]);
});


async function mockRecoveredMissionAreas(page:Page,withDevice:boolean|'vehicle'=false){
 await mockDesktop(page);
 await page.evaluate(withDevice=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,p=w.__sparkMock.projects.a.project;
  p.builds=[{id:'native-area-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic owned source'}];
  p.studio={schemaVersion:1,missions:[{id:'area-objective',title:'Containment',objective:'Reach containment',trigger:'triggerVolume',triggerRef:'entrance',encounterName:''}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
  w.__sparkMock.nativeAreaSha='a'.repeat(64);w.__sparkMock.areaReads=0;
  w.__sparkMock.nativeAreas=[{name:'entrance',kind:1,geometry:{forward:[1,0,0],up:[0,0,1],corner:[0,0,0],dimensions:[4,6,8]}}];
  if(withDevice){const vehicle=withDevice==='vehicle',open=w.__sparkMock.projects.a,id=vehicle?'Vehicle-0':'Control-0',kind=vehicle?'Vehicle':'Control',cls=vehicle?'vehi':'ctrl',tagPath=vehicle?'vehicles/pelican':'devices/terminal';p.scene=[{id,name:vehicle?'Pelican':'Terminal',kind,tagId:42,position:[1,2,3],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:20,assetId:null,sourceModel:null}];open.inspection.objects=structuredClone(p.scene);open.inspection.tags.push({id:42,class:cls,path:tagPath,fields:[],references:[]});open.inspection.modelMeshes={42:{label:'Synthetic native placement model',source:'synthetic',positions:[0,0,0,1,0,0,0,0,1],indices:[0,1,2],materialRanges:[]}};w.__sparkMock.nativeDevices=[{class:cls,index:0,nameIndex:0,name:vehicle?'extraction_pelican':'terminal',tagPath,position:[1,2,3],rotationRadians:[0,0,0]}];}
  w.__sparkMock.placementPreviews=[];w.__sparkMock.placementHistory=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:0,class:'scnr',path:'levels/test'}];
   if(command==='native_tag_context'){w.__sparkMock.areaReads++;return {projectId:args.projectId,buildId:'native-area-source',tag:'levels/test.scenario',class:'scnr',tagsDirectory:'owned/tags',canEdit:false,canRepair:false,editIssue:null,repairIssue:null,history:structuredClone(w.__sparkMock.placementHistory),tagSha256:w.__sparkMock.nativeAreaSha,boundingRadius:null,lensFlareScale:null,scenarioVolumes:structuredClone(w.__sparkMock.nativeAreas),triggerEditIssue:null,scenarioDevices:w.__sparkMock.nativeDevices??[],scenarioDeviceGroups:w.__sparkMock.nativeDeviceGroups??null,deviceEditIssue:null,scenarioPlayerStarts:w.__sparkMock.nativePlayerStarts??[],playerStartEditIssue:w.__sparkMock.playerStartEditIssue??null};}
   if(command==='native_operation_preview'&&args.operation.kind==='playerStartPosition'){const mock=w.__sparkMock;if(args.operation.sourceSha256!==mock.nativeAreaSha)throw Error('Native source changed after selection');mock.playerProposal=structuredClone(args.operation);mock.playerBefore=structuredClone(mock.nativePlayerStarts);return mock.playerPreview={id:'player-start-review',tag:'levels/test.scenario',toolId:'synthetic-invader',beforeSha256:mock.nativeAreaSha,afterSha256:(args.operation.copyFrom===undefined?'b':'c').repeat(64),changedBytes:12,fieldChanges:[{before:'Original native start',after:JSON.stringify(args.operation)}],detail:'Synthetic player source review',currentState:'before'};}
   if(command==='native_operation_accept'&&args.operationId==='player-start-review'){const mock=w.__sparkMock,proposal=mock.playerProposal,start={index:proposal.index,position:proposal.position,facingRadians:proposal.facingRadians};mock.nativePlayerStarts=args.restore?structuredClone(mock.playerBefore):proposal.copyFrom!==undefined?[...mock.playerBefore,start]:mock.playerBefore.map((p:any)=>p.index===proposal.index?start:p);mock.nativeAreaSha=args.restore?mock.playerPreview.beforeSha256:mock.playerPreview.afterSha256;mock.playerPreview.currentState=args.restore?'before':'after';mock.placementHistory=[structuredClone(mock.playerPreview)];return {operationId:'player-start-review',revisionId:'player-source-revision',tagsDirectory:'owned/tags',files:1,restored:!!args.restore,detail:'Synthetic player source revision'};}
   if(command==='native_operation_preview'&&['deviceGroupAppend','deviceGroupSettings'].includes(args.operation.kind)){
    const mock=w.__sparkMock;
    if(args.operation.sourceSha256!==mock.nativeAreaSha)throw Error('Native source changed after selection');
    mock.groupProposal=structuredClone(args.operation);
    mock.groupsBefore=structuredClone(mock.nativeDeviceGroups);
    return mock.groupPreview={id:'device-group-review',tag:'levels/test.scenario',toolId:'synthetic-invader',
     beforeSha256:mock.nativeAreaSha,afterSha256:(args.operation.kind==='deviceGroupAppend'?'d':'e').repeat(64),changedBytes:52,
     fieldChanges:[{before:'Original groups',after:args.operation.name}],detail:'Synthetic device group review',currentState:'before'};
   }
   if(command==='native_operation_accept'&&args.operationId==='device-group-review'){
    const mock=w.__sparkMock,{name,initialValue,changeOnce}=mock.groupProposal,groups=structuredClone(mock.groupsBefore);
    if(!args.restore){
     const index=mock.groupProposal.index;
     if(index===undefined)groups.push({index:groups.length,name,initialValue,changeOnce,reserved:false});
     else Object.assign(groups[index],{initialValue,changeOnce});
    }
    mock.nativeDeviceGroups=groups;
    mock.nativeAreaSha=args.restore?mock.groupPreview.beforeSha256:mock.groupPreview.afterSha256;
    mock.groupPreview.currentState=args.restore?'before':'after';
    mock.placementHistory=[structuredClone(mock.groupPreview)];
    return {operationId:'device-group-review',revisionId:'device-group-revision',tagsDirectory:'owned/tags',files:1,restored:!!args.restore,detail:'Synthetic device group revision'};
   }
   if(command==='native_operation_preview'&&args.operation.kind==='devicePlacement'){const mock=w.__sparkMock;mock.placementPreviews.push(structuredClone(args.operation));mock.placementIndex=mock.nativeDevices.findIndex((row:any)=>row.class===args.operation.device.class&&row.index===args.operation.device.index);mock.placementBefore=structuredClone(mock.nativeDevices[mock.placementIndex]);return mock.placementPreview={id:'placement-review',tag:'levels/test.scenario',toolId:'synthetic-invader',beforeSha256:mock.nativeAreaSha,afterSha256:(mock.nativeAreaSha==='a'.repeat(64)?'b':'c').repeat(64),changedBytes:12,fieldChanges:[{before:JSON.stringify(mock.placementBefore),after:JSON.stringify(args.operation.device)}],detail:'Synthetic reviewed placement',currentState:'before'};}
   if(command==='native_operation_accept'){const mock=w.__sparkMock;mock.nativeDevices[mock.placementIndex]=structuredClone(args.restore?mock.placementBefore:mock.placementPreviews.at(-1).device);mock.nativeAreaSha=args.restore?mock.placementPreview.beforeSha256:mock.placementPreview.afterSha256;mock.placementPreview.currentState=args.restore?'before':'after';mock.placementHistory=[structuredClone(mock.placementPreview)];return {operationId:'placement-review',revisionId:'placement-revision',tagsDirectory:'owned/tags',files:1,restored:!!args.restore,detail:'Synthetic source revision'};}
   return invoke(command,args);
  };
 },withDevice);
 await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 const source=page.locator('.studio-native-areas');await source.locator(':scope > summary').click();return source;
}

test('recovered campaign objectives select real native areas and review the same geometry without changing source',async({page})=>{
 const source=await mockRecoveredMissionAreas(page),row=page.locator('.studio-mission-record').first(),select=row.getByRole('button',{name:'Select objective area in Level Editor',exact:true});
 await expect(select).toBeDisabled();await source.getByRole('button',{name:'Read native scenario areas',exact:true}).click();await expect(source).toContainText('1 native areas');await expect(select).toBeEnabled();
 const area=row.getByLabel('Scenario trigger-volume identifier',{exact:true});await area.fill('missing');await area.blur();await expect(select).toBeDisabled();await row.locator(':scope > summary').focus();await page.keyboard.press('Control+z');await expect(area).toHaveValue('entrance');await page.keyboard.press('Control+y');await expect(area).toHaveValue('missing');await area.fill('entrance');await area.blur();await page.keyboard.press('Control+s');
 const references=page.locator('.studio-bindings');await references.locator(':scope > summary').click();await expect(references).toContainText('In native source');await expect(references).toContainText('Name found uniquely');
 await select.click();await expect(page.getByRole('button',{name:'Frame trigger area',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Review trigger source',exact:true}).click();
 const form=page.locator('.native-trigger-volumes:visible');await expect(form.getByRole('combobox',{name:'Native trigger area',exact:true})).toHaveValue('0');await expect(form.getByRole('spinbutton',{name:'Trigger center X',exact:true})).toBeFocused();await expect(form.getByRole('spinbutton',{name:'Trigger center X',exact:true})).toHaveValue('2');await expect(form.getByRole('spinbutton',{name:'Trigger size Y',exact:true})).toHaveValue('6');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.areaReads)).toBeGreaterThanOrEqual(3);
 expect(await page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha)).toBe('a'.repeat(64));await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[0].triggerRef)).toBe('entrance');
 await chooseTool(page,'Creator Studio');await openMissionBeats(page);await expect(area).toHaveValue('entrance');
});

test('recovered objective areas refuse stale source, duplicate names and unsupported native geometry',async({page})=>{
 const source=await mockRecoveredMissionAreas(page),row=page.locator('.studio-mission-record').first(),select=row.getByRole('button',{name:'Select objective area in Level Editor',exact:true}),read=source.getByRole('button',{name:'Read native scenario areas',exact:true});
 await read.click();await expect(select).toBeEnabled();await page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha='b'.repeat(64));await select.click();await expect(page.locator('.creator-studio .notice').filter({hasText:'Native source changed'})).toBeVisible();await expect(select).toBeDisabled();await expect(page.getByRole('button',{name:'Frame trigger area',exact:true})).toHaveCount(0);
 await page.evaluate(()=>{const mock=(window as any).__sparkMock;mock.nativeAreas.push(structuredClone(mock.nativeAreas[0]));});await read.click();await expect(source).toContainText('2 native areas');await expect(select).toBeDisabled();
 const references=page.locator('.studio-bindings');await references.locator(':scope > summary').click();await expect(references).toContainText('ambiguous in native source');
 await page.evaluate(()=>(window as any).__sparkMock.nativeAreas=[{name:'entrance',kind:0,geometry:null}]);await read.click();await expect(source).toContainText('require the matching native editor');await expect(select).toBeDisabled();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('guilty-spark-native-source-changed',{detail:{projectId:'a'}})));await expect(source).not.toContainText('1 native areas');
});

test('native control support uses the reviewed ground and mounting offset in the placement draft',async({page})=>{
 await mockRecoveredMissionAreas(page,true);
 await mockNativePointReview(page);
 await chooseTool(page,'AI & scenario');
 const operations=page.locator('.native-tag-operations');
 await operations.locator(':scope > summary').click();
 const form=operations.locator('.native-device-placements');
 await form.locator(':scope > summary').click();
 await form.getByText('Ground support for control',{exact:true}).click();
 await expect(form.getByRole('checkbox',{name:'Find ground below points'})).toBeChecked();
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toContainText('No collision surface within ±0.5');
 const offset=form.getByRole('spinbutton',{name:'Origin offset from ground',exact:true});
 await form.getByRole('button',{name:'Use model base offset',exact:true}).click();
 await expect(offset).toHaveValue('0.1');
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toHaveCount(0);
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await form.getByRole('button',{name:'Use ground for control origin · BSP 0 · Z 0 → origin Z 0.1',exact:true}).click();
 await expect(form.getByRole('spinbutton',{name:'Device position Z',exact:true})).toHaveValue('0.1');
 await expect(form.getByRole('spinbutton',{name:'Device position X',exact:true})).toHaveValue('1');
 await offset.fill('0.12');
 await offset.press('Enter');
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await expect(form.getByRole('button',{name:'Use ground for control origin · BSP 0 · Z 0 → origin Z 0.12',exact:true})).toBeEnabled();
 await offset.fill('0.125');
 await offset.press('Enter');
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toHaveCount(0);
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await form.getByRole('button',{name:'Use ground for control origin · BSP 0 · Z 0 → origin Z 0.125',exact:true}).click();
 await expect(form.getByRole('spinbutton',{name:'Device position Z',exact:true})).toHaveValue('0.125');
 const z=form.getByRole('spinbutton',{name:'Device position Z',exact:true});
 await z.fill('-0.25');
 await z.press('Enter');
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toContainText('No upward-facing ground');
 await form.getByRole('checkbox',{name:'Start ground search 0.5 units above origin'}).check();
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toHaveCount(0);
 await form.getByRole('button',{name:'Check control ground',exact:true}).click();
 await expect(form.getByRole('list',{name:'Native BSP point results'})).toContainText('Model base is 0.350 units below');
 await form.getByRole('button',{name:'Seat model on ground · BSP 0 · origin Z 0.1',exact:true}).click();
 await expect(z).toHaveValue('0.1');
 await expect(form.getByRole('spinbutton',{name:'Device position X',exact:true})).toHaveValue('1');
 await expect(form.getByRole('spinbutton',{name:'Device position Y',exact:true})).toHaveValue('2');
 expect(await page.evaluate(()=>(window as any).__sparkMock.nativeDevices[0].position)).toEqual([1,2,3]);
 await expect(form.getByRole('button',{name:'Preview device placement',exact:true})).toBeEnabled();
});

test('native Extraction terminal review names the real loadout action and opens its placement',async({page})=>{
 await mockRecoveredMissionAreas(page,true);
 await page.evaluate(()=>{const control=(window as any).__sparkMock.nativeDevices[0];control.name='extraction_loadout';});
 const controls=page.locator('.studio-native-areas');
 if(await controls.getAttribute('open')===null)await controls.locator(':scope > summary').click();
 await controls.getByRole('button',{name:'Read native controls',exact:true}).click();
 await expect(controls.getByText('Further uses can change the saved selection.',{exact:false})).toBeVisible();
 await expect(controls.getByText('Required controls missing:',{exact:false})).toBeVisible();
 await controls.getByRole('button',{name:'Locate review loadout',exact:true}).click();
 await expect(page.getByRole('button',{name:'Frame native device',exact:true})).toBeEnabled();
});

test('recovered mission terminals move the actual model through native source review without modifying the cache scene',async({page})=>{
 await mockRecoveredMissionAreas(page,true);const row=page.locator('.studio-mission-record').first();await row.getByRole('combobox',{name:'Mission trigger 1',exact:true}).selectOption('deviceActivated');const controls=page.locator('.studio-native-areas');if(await controls.getAttribute('open')===null)await controls.locator(':scope > summary').click();await controls.getByRole('button',{name:'Read native controls',exact:true}).click();await row.getByRole('combobox',{name:'Mission terminal 1',exact:true}).selectOption('terminal');await page.keyboard.press('Control+s');await row.getByRole('button',{name:'Select objective terminal in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame native device',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'Scale (R)',exact:true})).toBeDisabled();await expect(page.locator('.viewport-object-actions:visible')).toHaveCount(1);for(const width of [800,1280]){await page.setViewportSize({width,height:800});const bar=page.locator('.native-device-actions');expect(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);await expect(bar.getByRole('button',{name:'Object tags',exact:true})).toBeVisible();await expect(bar.getByRole('button',{name:'Transform',exact:true})).toBeVisible();}
 const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('translate');const h=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse((e as HTMLElement).dataset.gsGizmo!);return{x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const n=Math.hypot(h.dx,h.dy);expect(n).toBeGreaterThan(1);await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x+h.dx/n*40,h.y+h.dy/n*40,{steps:10});await page.mouse.up();
 await page.getByRole('button',{name:'Review device source',exact:true}).click();const form=page.locator('.native-device-placements:visible');await expect(form.getByRole('spinbutton',{name:'Device position X',exact:true})).toBeFocused();await expect(form.getByRole('spinbutton',{name:'Device position X',exact:true})).not.toHaveValue('1');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene[0].position)).toEqual([1,2,3]);
});

test('recovered native switches link to a machine group through source review and restore',async({page})=>{
 await mockRecoveredMissionAreas(page,true);
 await page.evaluate(()=>{
  const mock=(window as any).__sparkMock;
  Object.assign(mock.nativeDevices[0],{powerGroup:-1,positionGroup:-1,interactionDisabled:true,usableFromBothSides:false,initiallyOff:true,initiallyOpen:false});
  mock.nativeDevices.push({...mock.nativeDevices[0],class:'mach',name:'door',tagPath:'devices/door',
    interactionDisabled:undefined,usableFromBothSides:undefined,manualActivation:false,
    powerGroup:0,positionGroup:1});
  mock.nativeDeviceGroups=[
    {index:0,name:'Door power',initialValue:1,changeOnce:false,reserved:false},
    {index:1,name:'Door position',initialValue:0,changeOnce:false,reserved:false},
    {index:2,name:'extraction_spirit_called',initialValue:0,changeOnce:false,reserved:true},
  ];
 });
 await chooseTool(page,'AI & scenario');
 const operations=page.locator('.native-tag-operations');
 await operations.locator(':scope > summary').click();
 const form=operations.locator('.native-device-placements');
 await form.locator(':scope > summary').click();
 const power=form.getByLabel('Power group',{exact:true}), position=form.getByLabel('Position group',{exact:true});
 const lock=form.getByLabel('Disable player interaction',{exact:true});
 const sides=form.getByLabel('Allow use from both sides',{exact:true});
 await expect(lock).toBeChecked();
 await expect(sides).toBeDisabled();
 await lock.uncheck();
 await sides.check();
 const initiallyOff=form.getByRole('checkbox',{name:'Start powered off',exact:true});
 const initiallyOpen=form.getByRole('checkbox',{name:'Start open',exact:true});
 await initiallyOff.uncheck();
 await initiallyOpen.check();
 await expect(position.locator('option[value="2"]')).toHaveAttribute('disabled','');
 await power.selectOption('0');
 await position.selectOption('1');
 await expect(initiallyOff).toBeDisabled();
 await expect(initiallyOpen).toBeDisabled();
 await form.getByRole('button',{name:'Preview device placement',exact:true}).click();
 const proposal=await page.evaluate(()=>(window as any).__sparkMock.placementPreviews.at(-1));
 expect(proposal.device).toMatchObject({name:'terminal',powerGroup:0,positionGroup:1,position:[1,2,3],interactionDisabled:false,usableFromBothSides:true,initiallyOff:false,initiallyOpen:true});
 const preview=page.getByRole('region',{name:'Native edit preview',exact:true});
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeDevices[0].positionGroup)).toBe(1);
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeDevices[0].positionGroup)).toBe(-1);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await page.keyboard.press('Control+s');
 await expect(position).toHaveValue('1');
 await expect(lock).not.toBeChecked();
 await expect(sides).toBeChecked();
 const select=form.getByRole('combobox',{name:'Native source placement',exact:true});
 await select.selectOption('mach:0');
 await expect(position).toHaveValue('1');
 const manual=form.getByRole('checkbox',{name:'Require switch or script',exact:true});
 await expect(manual).not.toBeChecked();
 await manual.press('Space');
 await form.getByRole('button',{name:'Preview device placement',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.placementPreviews.at(-1).device))
  .toMatchObject({class:'mach',positionGroup:1,manualActivation:true});
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect(manual).toBeChecked();
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
 await expect(manual).not.toBeChecked();
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await page.keyboard.press('Control+s');
 await chooseTool(page,'Tag editor');
 await chooseTool(page,'AI & scenario');
 if(await operations.getAttribute('open')===null)await operations.locator(':scope > summary').click();
 if(await form.getAttribute('open')===null)await form.locator(':scope > summary').click();
 await select.selectOption('mach:0');
 await expect(manual).toBeChecked();
 const devices=await page.evaluate(()=>(window as any).__sparkMock.nativeDevices);
 expect(devices.find((device:any)=>device.class==='ctrl')).toMatchObject({positionGroup:1,interactionDisabled:false,initiallyOff:false,initiallyOpen:true});
 expect(devices.find((device:any)=>device.class==='mach')).toMatchObject({positionGroup:1,manualActivation:true});
});

test('a recovered scenario with no groups can create and bind a group through review and restore',async({page})=>{
 await mockRecoveredMissionAreas(page,true);
 await page.evaluate(()=>{
  const mock=(window as any).__sparkMock;
  Object.assign(mock.nativeDevices[0],{powerGroup:-1,positionGroup:-1});
  mock.nativeDeviceGroups=[];
 });
 await chooseTool(page,'AI & scenario');
 const operations=page.locator('.native-tag-operations');
 await operations.locator(':scope > summary').click();
 const form=operations.locator('.native-device-placements');
 await form.locator(':scope > summary').click();
 await form.getByText('Device groups · 0/128',{exact:true}).press('Enter');
 const name=form.getByLabel('New device group name',{exact:true});
 const previewButton=form.getByRole('button',{name:'Preview new device group',exact:true});
 await name.fill('extraction_signal');
 await expect(previewButton).toBeDisabled();
 await name.fill('vehicle_gate');
 await form.getByLabel('Device group initial value',{exact:true}).fill('0.375');
 await form.getByLabel('Allow only one change',{exact:true}).check();
 await previewButton.press('Enter');
 const preview=page.getByRole('region',{name:'Native edit preview',exact:true});
 await expect(preview).toContainText('vehicle_gate');
 expect(await page.evaluate(()=>(window as any).__sparkMock.nativeDeviceGroups)).toEqual([]);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 const position=form.getByLabel('Position group',{exact:true});
 await expect(position.locator('option[value="0"]')).toHaveText('vehicle_gate · 0');
 expect(await page.evaluate(()=>(window as any).__sparkMock.groupProposal)).toEqual({
  kind:'deviceGroupAppend',name:'vehicle_gate',initialValue:0.375,changeOnce:true,sourceSha256:'a'.repeat(64),
 });
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
 await expect(position.locator('option[value="0"]')).toHaveCount(0);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect(position.locator('option[value="0"]')).toHaveCount(1);
 await page.keyboard.press('Control+s');
 await position.selectOption('0');
 await form.getByRole('button',{name:'Preview device placement',exact:true}).click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.placementPreviews.at(-1))).toMatchObject({
  sourceSha256:'d'.repeat(64),device:{name:'terminal',positionGroup:0},
 });
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await page.keyboard.press('Control+s');
 const groupPanel=form.locator('.native-device-groups');
 if(await groupPanel.getAttribute('open')===null)await groupPanel.locator('summary').click();
 await groupPanel.getByLabel('Device group to edit',{exact:true}).selectOption('0');
 await expect(groupPanel).toContainText('1 device placement');
 const currentValue=groupPanel.getByLabel('Device group initial value',{exact:true});
 const changeOnce=groupPanel.getByLabel('Allow only one change',{exact:true});
 const updateGroup=groupPanel.getByRole('button',{name:'Preview group changes',exact:true});
 await expect(currentValue).toHaveValue('0.375');
 await expect(updateGroup).toBeDisabled();
 await currentValue.fill('0.625');
 await changeOnce.uncheck();
 await updateGroup.click();
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect(currentValue).toHaveValue('0.625');
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
 await expect(currentValue).toHaveValue('0.375');
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await page.keyboard.press('Control+s');
 await expect(currentValue).toHaveValue('0.625');
 expect(await page.evaluate(()=>(window as any).__sparkMock.nativeDeviceGroups)).toEqual([
  {index:0,name:'vehicle_gate',initialValue:0.625,changeOnce:false,reserved:false},
 ]);
 await expect(position).toHaveValue('0');
});

test('recovered aircraft use the existing viewport and reviewed native placement workflow',async({page})=>{
 await mockRecoveredMissionAreas(page,'vehicle');await chooseTool(page,'AI & scenario');const operations=page.locator('.native-tag-operations');await operations.locator(':scope > summary').click();const form=operations.locator('.native-device-placements');await form.locator(':scope > summary').click();await expect(form.getByRole('combobox',{name:'Native source placement',exact:true})).toHaveValue('vehi:0');await form.getByRole('spinbutton',{name:'Vehicle position X',exact:true}).fill('10');await form.getByRole('spinbutton',{name:'Vehicle roll',exact:true}).fill('0');await form.getByRole('button',{name:'Show vehicle in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame native vehicle',exact:true})).toBeEnabled();await expect(page.getByRole('button',{name:'Scale (R)',exact:true})).toBeDisabled();
 const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(value=>value?JSON.parse(value).objectWorldOrigin:null)).toEqual([10,2,3]);await page.locator('.native-device-actions').getByRole('button',{name:'Object tags',exact:true}).click();const instance=page.getByRole('region',{name:'Object tags panel',exact:true});const editPlacement=instance.getByRole('button',{name:'Edit this native placement',exact:true});await expect(editPlacement).toHaveAttribute('title','Pelican');await editPlacement.click();await expect(form.getByRole('spinbutton',{name:'Vehicle position X',exact:true})).toBeFocused();await expect(form.getByRole('spinbutton',{name:'Vehicle position X',exact:true})).toHaveValue('10');await form.getByRole('button',{name:'Preview vehicle placement',exact:true}).click();const preview=page.getByRole('region',{name:'Native edit preview',exact:true});await expect(preview).toContainText('Synthetic reviewed placement');await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha)).toBe('b'.repeat(64));await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha)).toBe('a'.repeat(64));await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await page.keyboard.press('Control+s');
 expect(await page.evaluate(()=>(window as any).__sparkMock.nativeDevices[0])).toMatchObject({class:'vehi',index:0,nameIndex:0,name:'extraction_pelican',position:[10,2,3]});expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene[0].position)).toEqual([1,2,3]);await chooseTool(page,'Level editor');await chooseTool(page,'AI & scenario');await expect(form.getByRole('spinbutton',{name:'Vehicle position X',exact:true})).toHaveValue('10');
});

test('AI scenario workspace keeps source tasks compact and drafts accessible across display sizes',async({page},testInfo)=>{
 await mockRecoveredMissionAreas(page,'vehicle');await chooseTool(page,'AI & scenario');
 const workspace=page.locator('.scenario-page'),source=workspace.getByRole('region',{name:'Native source authoring',exact:true}),operations=source.locator('.native-tag-operations');
 await expect(workspace.getByRole('heading',{name:'AI & scenario',exact:true})).toBeVisible();
 await expect(workspace.getByRole('region',{name:'Compiled map inspection',exact:true})).toBeVisible();
 const summary=operations.locator(':scope > summary');await summary.focus();await page.keyboard.press('Enter');
 const form=operations.locator('.native-device-placements');await form.locator(':scope > summary').focus();await page.keyboard.press('Enter');
 const x=form.getByRole('spinbutton',{name:'Vehicle position X',exact:true});await x.fill('12.5');
 const sizes=[[800,600],[1280,720],[1366,768],[1500,950],[1920,1080],[2560,1080],[3440,1440],[5120,1440]],measurements=[];
 for(const [width,height] of sizes){
  await page.setViewportSize({width,height});await x.scrollIntoViewIfNeeded();await expect(x).toHaveValue('12.5');
  const measured=await workspace.evaluate(el=>{const source=el.querySelector('.native-source-workspace')!,form=el.querySelector('.native-device-placements')!,stats=el.querySelector('.scenario-stats')!;return {workspaceOverflow:el.scrollWidth-el.clientWidth,sourceOverflow:source.scrollWidth-source.clientWidth,formOverflow:form.scrollWidth-form.clientWidth,summaryHeight:stats.getBoundingClientRect().height,editorWidthRatio:source.querySelector('.native-source-editors')!.getBoundingClientRect().width/source.clientWidth};});
  expect(measured.workspaceOverflow).toBeLessThanOrEqual(1);expect(measured.sourceOverflow).toBeLessThanOrEqual(1);expect(measured.formOverflow).toBeLessThanOrEqual(1);expect(measured.summaryHeight).toBeLessThan(85);expect(measured.editorWidthRatio).toBeGreaterThan(.9);
  for(const label of ['Vehicle position X','Vehicle position Y','Vehicle position Z']){
   const field=form.getByRole('spinbutton',{name:label,exact:true});const contained=await field.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('.native-device-placements')!.getBoundingClientRect();return r.width>0&&r.left>=p.left&&r.right<=p.right+1;});expect(contained).toBe(true);
  }
  measurements.push({width,height,...measured});
 }
 await form.locator(':scope > summary').focus();await page.keyboard.press('Space');await expect(x).toBeHidden();await page.keyboard.press('Space');await expect(x).toHaveValue('12.5');
 await page.setViewportSize({width:1500,height:950});await summary.scrollIntoViewIfNeeded();await workspace.screenshot({path:testInfo.outputPath('ai-scenario-redesign.png')});
 console.log('AI scenario layouts:',JSON.stringify(measurements));
 await testInfo.attach('ai-scenario-layouts',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});
});

test('named mission weapon uses the existing native pose review and restore', async ({page}) => {
  await mockRecoveredMissionAreas(page, 'vehicle');
  await page.evaluate(() => {
    (window as any).__sparkMock.nativeDevices.push({
      class:'weap', index:0, nameIndex:12, name:'be_technology', tagPath:'forerunner/be_native/technology_grunt',
      position:[55.84,-86.44,.078], rotationRadians:[0,0,0],
    });
  });
  await chooseTool(page, 'AI & scenario');
  const operations = page.locator('.native-tag-operations');
  await operations.locator(':scope > summary').click();
  const form = operations.locator('.native-device-placements');
  await form.locator(':scope > summary').click();
  await form.getByRole('combobox', {name:'Native source placement', exact:true}).selectOption('weap:0');
  await form.getByRole('spinbutton', {name:'Weapon position X', exact:true}).fill('50');
  await form.getByRole('button', {name:'Preview weapon placement', exact:true}).click();
  const preview = page.getByRole('region', {name:'Native edit preview', exact:true});
  await preview.getByRole('button', {name:'Accept as new source revision', exact:true}).click();
  const weapon = () => page.evaluate(() => (window as any).__sparkMock.nativeDevices.find((row:any) => row.class==='weap'));
  await expect.poll(weapon).toMatchObject({name:'be_technology', nameIndex:12, position:[50,-86.44,.078]});
  await preview.getByRole('button', {name:'Restore before-edit tag', exact:true}).click();
  await expect.poll(weapon).toMatchObject({name:'be_technology', position:[55.84,-86.44,.078]});
});

test('a single campaign co-op start gives guidance until a duplicate is accepted', async ({page}) => {
  await mockRecoveredMissionAreas(page, 'vehicle');
  await page.evaluate(() => {
    (window as any).__sparkMock.nativePlayerStarts = [{index:0, position:[40,-110,1.43], facingRadians:0}];
  });
  await chooseTool(page, 'AI & scenario');
  const operations = page.locator('.native-tag-operations');
  await operations.locator(':scope > summary').click();
  const form = operations.locator('.native-player-starts');
  await form.locator(':scope > summary').click();
  const notice = form.getByText('Only one player start is authored.', {exact:false});
  await expect(notice).toBeVisible();
  const duplicate = form.getByRole('button', {name:'Preview duplicated player start', exact:true});
  await expect(duplicate).toBeDisabled();
  await form.getByRole('spinbutton', {name:'Player start X', exact:true}).fill('36.311');
  await form.getByRole('spinbutton', {name:'Player start Z', exact:true}).fill('2.343');
  await duplicate.click();
  const preview = page.getByRole('region', {name:'Native edit preview', exact:true});
  await expect(preview).toContainText('"copyFrom":0');
  await preview.getByRole('button', {name:'Accept as new source revision', exact:true}).click();
  await expect(notice).toHaveCount(0);
  await expect(form.getByRole('option', {name:/Start 1 · 36.311/})).toHaveCount(1);
});

test('native player starts share viewport review, preserve other drafts and restore source',async({page})=>{
 await mockRecoveredMissionAreas(page,'vehicle');await page.evaluate(()=>{const m=(window as any).__sparkMock;m.nativePlayerStarts=[{index:0,position:[1,2,3],facingRadians:.25},{index:1,position:[7,8,9],facingRadians:0}];});await chooseTool(page,'AI & scenario');const operations=page.locator('.native-tag-operations');await operations.locator(':scope > summary').click();const vehicle=operations.locator('.native-device-placements');await vehicle.locator(':scope > summary').click();await vehicle.getByRole('spinbutton',{name:'Vehicle position X',exact:true}).fill('10');await vehicle.getByRole('button',{name:'Show vehicle in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame native vehicle',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Review vehicle source',exact:true}).click();const form=operations.locator('.native-player-starts');await form.locator(':scope > summary').click();await expect(form.getByRole('combobox',{name:'Native player starting location',exact:true})).toHaveValue('0');await form.getByRole('spinbutton',{name:'Player start X',exact:true}).fill('4');await form.getByRole('spinbutton',{name:'Player start facing degrees',exact:true}).fill('90');await expect(form.getByRole('combobox',{name:'AI start command list',exact:true})).toHaveCount(0);await form.getByRole('button',{name:'Show handles in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame player start',exact:true})).toBeVisible();await expect(page.locator('.native-device-actions:visible')).toHaveCount(0);await expect(page.getByRole('button',{name:'Scale (R)',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Review player start source',exact:true}).click();await expect(form.getByRole('spinbutton',{name:'Player start X',exact:true})).toBeFocused();await expect(vehicle.getByRole('spinbutton',{name:'Vehicle position X',exact:true})).toHaveValue('10');await form.getByRole('button',{name:'Preview player starting pose',exact:true}).click();const preview=page.getByRole('region',{name:'Native edit preview',exact:true});await expect(preview).toContainText('Synthetic player source review');await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha)).toBe('b'.repeat(64));await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreaSha)).toBe('a'.repeat(64));await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await page.keyboard.press('Control+s');expect(await page.evaluate(()=>(window as any).__sparkMock.nativePlayerStarts)).toEqual([{index:0,position:[4,2,3],facingRadians:Math.PI/2},{index:1,position:[7,8,9],facingRadians:0}]);
 const starts=form.getByRole('combobox',{name:'Native player starting location',exact:true});
 await starts.selectOption('1');
 const duplicate=form.getByRole('button',{name:'Preview duplicated player start',exact:true});
 await expect(duplicate).toBeDisabled();
 await form.getByRole('spinbutton',{name:'Player start X',exact:true}).fill('8');
 await duplicate.click();
 await expect(preview).toContainText('"copyFrom":1');
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect(starts.getByRole('option',{name:/Start 2 · 8, 8, 9/})).toHaveCount(1);
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
 await expect(starts.getByRole('option')).toHaveCount(2);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect(starts.getByRole('option')).toHaveCount(3);
 await page.keyboard.press('Control+s');
 await form.getByRole('combobox',{name:'Native player starting location',exact:true}).selectOption('1');await form.getByRole('spinbutton',{name:'Player start X',exact:true}).fill('8');await page.evaluate(()=>(window as any).__sparkMock.playerStartEditIssue='Use the BSP Workshop for recipe-owned player spawns');await chooseTool(page,'Level editor');await chooseTool(page,'AI & scenario');await operations.getByRole('button',{name:'Refresh source',exact:true}).click();await expect(form.getByRole('button',{name:'Preview player starting pose',exact:true})).toBeDisabled();await expect(form).toContainText('recipe-owned player spawns');
});

test('runtime source controls wait for their own report before listing recovered modules',async({page})=>{
 await mockCampaignHud(page);await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await expect(editor).toBeVisible();
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke.bind(w.__TAURI_INTERNALS__);w.__runtimeSourceWait={pending:[],lists:0};w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==='runtime_workbench_report'&&args.runtimeId==='openCe')return new Promise(resolve=>w.__runtimeSourceWait.pending.push(async()=>resolve(await invoke(command,args))));if(command==='working_script_sources'){w.__runtimeSourceWait.lists++;return{projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'e'.repeat(64),modules:[]};}return invoke(command,args);};window.dispatchEvent(new CustomEvent('guilty-spark-runtime-tool',{detail:{projectId:'a',actionId:'workingTags',runtimeId:'openCe'}}));});
 await expect.poll(()=>page.evaluate(()=>(window as any).__runtimeSourceWait.pending.length)).toBeGreaterThan(0);await expect(editor).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__runtimeSourceWait.lists)).toBe(0);
 await page.evaluate(()=>(window as any).__runtimeSourceWait.pending.shift()());await expect(editor).toBeVisible();await editor.locator('> summary').click();await editor.getByRole('button',{name:'List recovered modules',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__runtimeSourceWait.lists)).toBe(1);await expect(editor).toContainText('No recovered scenario modules are present.');
});

for(const startup of [true,false])test('Forerunner '+(startup?'startup request':'legacy menu handoff')+' preserves exact profile and reports the engine map status',async({page})=>{
 await mockDesktop(page);await page.evaluate(({startup})=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,profile={id:'synthetic-forerunner',runtimeId:'openCe',root:'D:/SyntheticForerunner',executable:'D:/SyntheticForerunner/halo.exe',dataRoot:'D:/SyntheticHaloLibrary',version:null,networkVersion:null},sha=startup?'30a989a048022bf08c32e2fb683f65395c9285f92df8d8eef3f369700fbb7169':'ebe2064750c43173b3126c18b44e3215e833a3cc304b6259743a5ad5af09ef65';w.__forerunnerHandoff={profile,sha,calls:[],session:null};w.__sparkMock.projects.a.inspection.header.scenarioType=0;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='list_runtime_registrations')return[profile];if(command==='activate_runtime_registration')return[];if(command==='inspect_runtime_launch')return{profileInterface:'forerunner',executableSha256:sha};if(command==='runtime_rebuild_status')return structuredClone(w.__forerunnerHandoff.session);if(command==='runtime_rebuild_start'){w.__forerunnerHandoff.calls.push(structuredClone(args));w.__forerunnerHandoff.savedBeforeStart=w.__sparkMock.calls.some((call:any)=>call.command==='save_project');return w.__forerunnerHandoff.session={id:'synthetic-private-forerunner',runtimeId:'openCe',projectId:args.projectId,stagedMap:'be_native',startupMap:startup?'be_native@ce':null,requiredNativeFeatures:startup?['extraction.squad_objectives.v1']:[],phase:startup?'awaitingMapStartup':'awaitingMapSelection',sourceFingerprint:'c'.repeat(64),compiledBuildId:'good',compiledSha256:'a'.repeat(64),gameBuildId:null,gameSha256:null,processId:123,pendingJobId:null,detail:startup?'Startup requested; no map acknowledgement.':'Choose the staged map in native menus.',error:null,consoleTail:''};}if(command==='runtime_rebuild_stop'){w.__forerunnerHandoff.session.phase='stopped';return null;}return invoke(command,args);};window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));}, {startup});
 await openFixture(page);await chooseTool(page,'Level editor');await openStudioMenu(page);const runtime=page.getByRole('combobox',{name:'Active Halo runtime',exact:true});await runtime.selectOption('profile:synthetic-forerunner');await page.keyboard.press('Escape');await openDrawer(page,'Game connection');const controls=page.getByRole('region',{name:'Forerunner solo playtest',exact:true});await(await pagedControl(page,'button','Start staged solo test',controls)).click();await expect(controls).toContainText('Game not confirmed');await expect(controls.getByRole('button',{name:'Live Rebuild',exact:true})).toBeDisabled();
 const trace=await page.evaluate(()=>(window as any).__forerunnerHandoff);expect(trace.calls).toEqual([{projectId:'a',confirmedRestart:true,runtimeId:'openCe',expectedRegistration:trace.profile,expectedExecutableSha256:trace.sha}]);expect(trace.savedBeforeStart).toBe(true);const details=controls.getByText('Native playtest details',{exact:true});await revealPagedControl(details);await details.click();await expect(controls).toContainText(startup?'Startup requested: be_native@ce.':'Select it in the native campaign chooser.');if(startup){
  await expect(controls).toContainText('extraction.squad_objectives.v1');
  await page.evaluate(()=>{
    Object.assign((window as any).__forerunnerHandoff.session, {
      phase:'running',gameBuildId:'good',gameSha256:'a'.repeat(64),
      detail:'Forerunner entered be_native@ce and ran its first gameplay tick.',
    });
  });
  await expect(controls).toContainText('Game aaaaaaaa');
  await expect(controls).toContainText('Map revision confirmed at startup.');
 }await(await pagedControl(page,'button','Stop playtest',controls)).click();await expect.poll(()=>page.evaluate(()=>(window as any).__forerunnerHandoff.session.phase)).toBe('stopped');
 if(startup){
  const fault="EXCEPTION halt at cache/cache_files.c,#298: expected tag group 'DeLa' but got 'schi' for e1234567";
  await page.evaluate(fault=>{const w=window as any;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{w.__copiedPrivateDiagnostic=text;}}});Object.assign(w.__forerunnerHandoff.session,{phase:'failed',processId:null,gameBuildId:null,gameSha256:null,detail:'Native playtest failed; original source and previous-good build preserved.',error:fault,consoleTail:'native startup request\n--- Private profile/logs/debug.txt ---\n'+fault+'\nwindow closed\n'});},fault);
  await expect(controls).toContainText(fault);await expect(controls).toContainText('Game not confirmed');
  await expect(controls.getByRole('button',{name:'Stop playtest',exact:true,includeHidden:true})).toBeDisabled();
  await(await pagedControl(page,'button','Copy diagnostic tail',controls)).click();
  expect(await page.evaluate(()=>(window as any).__copiedPrivateDiagnostic)).toBe('native startup request\n--- Private profile/logs/debug.txt ---\n'+fault+'\nwindow closed\n');
  expect(await page.evaluate(()=>(window as any).__forerunnerHandoff.calls.length)).toBe(1);
 }
});


test('native Logic links a placed switch to a machine and saves the undoable selection',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const opened=(window as any).__sparkMock.projects.a;
  opened.inspection.tags.push({id:710,index:1,class:'mach',path:'devices/linked_door',dataOffset:100,external:false,fields:[],references:[]});
  const common={sourceProjectId:'a',sourceSha256:'a'.repeat(64),position:[4,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false};
  opened.project.quickForge={schemaVersion:1,name:'Native switch source',template:'customBlank',runtimeId:'chupathingyCe',gameMode:'campaign',
   skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],
   placements:[{...common,id:'door',name:'Hall door',tagClass:'mach',tagPath:'devices/linked_door',tagId:710},
    {...common,id:'switch',name:'Hall switch',tagClass:'ctrl',tagPath:'devices/linked_switch',tagId:711}]};
 });
 await openFixture(page);
 await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('linked_door');
 await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('mach');
 await page.locator('.tag-row').click();
 await page.getByRole('tab',{name:'Logic',exact:true}).click();
 const logic=page.getByRole('tabpanel',{name:'Logic',exact:true});
 await expect(logic.getByRole('combobox',{name:'Logic asset instance',exact:true})).toHaveValue('door');
 const switchField=logic.getByRole('combobox',{name:'Machine position switch',exact:true});
 await switchField.selectOption('switch');
 await expect(logic.getByRole('spinbutton',{name:'Initial logic device position',exact:true})).toBeDisabled();
 await page.keyboard.press('Control+s');
 const saved=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.logic?.devices.find((device:any)=>device.placementId==='door')?.positionControlId??null);
 await expect.poll(saved).toBe('switch');
 await page.keyboard.press('Control+z');
 await expect(switchField).toHaveValue('');
 await page.keyboard.press('Control+y');
 await expect(switchField).toHaveValue('switch');
 await switchField.selectOption('');
 await page.keyboard.press('Control+s');
 await expect.poll(saved).toBe(null);
});

test('solo transport native names use actual asset instances, Save and Undo without claiming a flight controller',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const open=(window as any).__sparkMock.projects.a;open.inspection.tags.push({id:705,index:1,class:'vehi',path:'vehicles/test_transport',dataOffset:100,external:false,fields:[],references:[]});open.project.quickForge={schemaVersion:1,name:'Transport source',template:'customBlank',runtimeId:'chupathingyCe',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],placements:[{id:'ship',name:'Authored aircraft',tagClass:'vehi',tagPath:'vehicles/test_transport',tagId:705,sourceProjectId:'a',sourceSha256:'a'.repeat(64),position:[4,0,0],rotation:[0,0,Math.PI/2],team:0,respawnSeconds:0,visible:true,locked:false}]};});
 await openFixture(page);await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('test_transport');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('vehi');await page.locator('.tag-row').click();await page.getByRole('tab',{name:'Logic',exact:true}).click();
 const logic=page.getByRole('tabpanel',{name:'Logic',exact:true}),name=logic.getByRole('textbox',{name:'Native scenario name',exact:true});await expect(logic.getByRole('combobox',{name:'Logic asset instance',exact:true})).toHaveValue('ship');await logic.getByRole('button',{name:'Bind UNSC Pelican',exact:true}).click();await expect(name).toHaveValue('extraction_pelican');await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.placements[0].nativeName)).toBe('extraction_pelican');expect(await page.evaluate(()=>(window as any).__sparkMock.saved.tagEdits)).toEqual([]);
 await name.focus();await name.press('Tab');await page.keyboard.press('Control+z');await expect(name).toHaveValue('');await page.keyboard.press('Control+y');await expect(name).toHaveValue('extraction_pelican');
 const signals=logic.getByRole('checkbox',{name:'Create boarding, recall & landing groups',exact:true});await signals.check();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.placements[0].transportSignals)).toBe(true);
 await expect(name).toBeDisabled();await expect(logic.getByRole('button',{name:'Bind Covenant Spirit',exact:true})).toBeDisabled();await expect(logic.getByRole('button',{name:'Clear native vehicle name',exact:true})).toBeDisabled();await logic.getByText('Native transport signal definitions',{exact:true}).click();await expect(logic).toContainText('extraction_pelican_boarded');await expect(logic).toContainText('extraction_pelican_called');await expect(logic).toContainText('extraction_pelican_landed');await expect(logic).toContainText('both the correct pad volume');await expect(logic).toContainText('initial value 0');
 await page.keyboard.press('Control+z');await expect(signals).not.toBeChecked();await page.keyboard.press('Control+y');await expect(signals).toBeChecked();await signals.uncheck();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.placements[0].transportSignals)).toBe(false);
 await logic.getByRole('button',{name:'Bind Covenant Spirit',exact:true}).click();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.placements[0].nativeName)).toBe('extraction_spirit');
 await expect(logic).toContainText('requires physical boarding');await expect(logic).toContainText('not a flight controller');await expect(logic.getByRole('button',{name:'Enter → Open',exact:true})).toHaveCount(0);
 await page.getByRole('tab',{name:'Properties',exact:true}).click();await page.getByRole('tab',{name:'Logic',exact:true}).click();await expect(name).toHaveValue('extraction_spirit');
 await logic.getByRole('button',{name:'Clear native vehicle name',exact:true}).click();await expect(name).toHaveValue('');await page.keyboard.press('Control+z');await expect(name).toHaveValue('extraction_spirit');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.placements[0].nativeName)).toBe('extraction_spirit');
});


async function mockNativeCommandRoutes(page:Page,withFacing=false){
 await mockDesktop(page);await page.evaluate(({withFacing})=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,p=w.__sparkMock.projects.a.project;
  p.builds=[{id:'command-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic owned source'}];
  const command={atom:withFacing?'go_to_and_face':'go_to',modifier:withFacing?1:0,parameters:[0,0],point1:0,point2:withFacing?1:-1,animation:-1,script:-1,recording:-1,command:-1,objectName:-1};
  w.__sparkMock.commandLists=[{index:0,name:'pilot_insert',flags:[false,false,false,false,false,false],bsp:-1,commands:[command],points:[[0,0,1],[4,0,2]]},{index:1,name:'pilot_return',flags:[false,false,false,false,false,false],bsp:-1,commands:[command],points:[[2,3,1],[4,5,3],[8,8,1]]}];
  w.__sparkMock.commandOriginal=structuredClone(w.__sparkMock.commandLists);w.__sparkMock.commandSha='a'.repeat(64);w.__sparkMock.commandProtected=[];w.__sparkMock.commandPreviews=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   const mock=w.__sparkMock;
   if(command==='native_tag_inventory')return [{id:0,class:'scnr',path:'levels/test'}];
   if(command==='native_tag_context')return {projectId:args.projectId,buildId:'command-source',tag:'levels/test.scenario',class:'scnr',tagsDirectory:'owned/tags',canEdit:false,canRepair:false,editIssue:null,repairIssue:null,history:[],tagSha256:mock.commandSha,commandSource:{lists:structuredClone(mock.commandLists),atoms:['go_to','go_to_and_face','pause','set_radius'],referenceCounts:[0,0,0,0,1]},protectedCommandLists:mock.commandProtected};
   if(command==='native_operation_preview'){
    if(args.operation.sourceSha256!==mock.commandSha)throw Error('Source changed');mock.commandPreviews.push(structuredClone(args.operation));mock.commandBeforePreview=structuredClone(mock.commandLists);mock.commandBeforeSha=mock.commandSha;mock.commandAfterSha=(mock.commandSha==='b'.repeat(64)?'c':'b').repeat(64);
    return {id:'command-preview',tag:'levels/test.scenario',toolId:'synthetic-source-writer',beforeSha256:mock.commandSha,afterSha256:mock.commandAfterSha,changedBytes:4,fieldChanges:[{before:'point1 = 4,5,3',after:'reviewed coordinate proposal'}],detail:'Synthetic native review contract only',currentState:'before'};
   }
   if(command==='native_operation_accept'){
    if(args.restore){mock.commandLists=structuredClone(mock.commandBeforePreview);mock.commandSha=mock.commandBeforeSha;}
    else{const operation=mock.commandPreviews.at(-1);mock.commandLists[operation.list.index]=structuredClone(operation.list);mock.commandSha=mock.commandAfterSha;}
    return {operationId:args.operationId,revisionId:'reviewed-command-revision',tagsDirectory:'owned/tags',files:1,restored:args.restore,detail:'Synthetic accepted source revision'};
   }
   return invoke(command,args);
  };
 },{withFacing});
 await openFixture(page);await chooseTool(page,'AI & scenario');
 const native=page.locator('.native-tag-operations:visible');if(await native.getAttribute('open')===null)await native.locator(':scope > summary').click();
 const form=page.locator('.native-command-lists:visible');await form.locator(':scope > summary').click();return form;
}

test('native command arrival radius uses world units and refuses nonpositive authored values',async({page})=>{
 const form=await mockNativeCommandRoutes(page);
 await form.getByRole('combobox',{name:'Native command action',exact:true}).selectOption('set_radius');
 const radius=form.getByRole('spinbutton',{name:'Command Arrival radius',exact:true});
 const preview=form.getByRole('button',{name:'Preview command list',exact:true});
 await expect(radius).toHaveValue('0');
 await expect(preview).toBeDisabled();
 await expect(form.getByText('Action 0 needs an arrival radius greater than zero.',{exact:true})).toBeVisible();
 await radius.fill('-1');
 await expect(preview).toBeDisabled();
 await radius.fill('3.5');
 await preview.click();
 const proposed=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1));
 expect(proposed.list.commands[0]).toMatchObject({atom:'set_radius',parameters:[3.5,0]});
});

test('Stop without facing clears only the selected command heading',async({page})=>{
 const form=await mockNativeCommandRoutes(page,true);
 await expect(form.getByRole('combobox',{name:'Native command action',exact:true})).toHaveValue('go_to_and_face');
 await form.locator('summary').filter({hasText:'Native references'}).click();
 await expect(form.getByRole('spinbutton',{name:'Command Point 2',exact:true})).toHaveValue('1');
 await form.getByRole('button',{name:'Stop without facing',exact:true}).click();
 await expect(form.getByRole('combobox',{name:'Native command action',exact:true})).toHaveValue('go_to');
 await expect(form.getByRole('combobox',{name:'Command go-to movement',exact:true})).toHaveValue('0');
 await expect(form.getByRole('spinbutton',{name:'Command Point 2',exact:true})).toHaveValue('-1');
 await form.getByRole('button',{name:'Preview command list',exact:true}).click();
 const edit=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1));
 expect(edit.list.commands).toEqual([{atom:'go_to',modifier:0,parameters:[0,0],point1:0,point2:-1,animation:-1,script:-1,recording:-1,command:-1,objectName:-1}]);
 expect(edit.list.points).toEqual([[0,0,1],[4,0,2]]);
});

test('native command route points move visually and return to exact reviewed source and point',async({page},testInfo)=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));const form=await mockNativeCommandRoutes(page);
 await form.getByRole('combobox',{name:'Native command source list',exact:true}).selectOption('1');await form.getByRole('combobox',{name:'Native command point',exact:true}).selectOption('1');
 await form.getByRole('button',{name:'Show command route in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame command point',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Rotate (E)',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Scale (R)',exact:true})).toBeDisabled();
 for(const size of [{width:800,height:600},{width:1280,height:720}]){await page.setViewportSize(size);const bar=page.locator('.viewport-object-actions:visible');expect(await bar.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);for(const button of await bar.getByRole('button').all())await expect(button).toBeVisible();await bar.getByRole('button',{name:'Frame command route',exact:true}).click();}
 const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('translate');
 // Pick an actual unselected rendered waypoint, using existing read-only camera diagnostics.
 const bounds=await canvas.boundingBox();expect(bounds).not.toBeNull();const pose=JSON.parse((await canvas.getAttribute('data-gs-camera'))!);
 const camera=new PerspectiveCamera(55,bounds!.width/bounds!.height,.05,100000);camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);camera.updateMatrixWorld(true);const marker=new Vector3(2,3,1).project(camera);
 expect(Math.abs(marker.x)).toBeLessThan(1);expect(Math.abs(marker.y)).toBeLessThan(1);
 const markerScreen={x:bounds!.x+(marker.x+1)*bounds!.width/2,y:bounds!.y+(1-marker.y)*bounds!.height/2};
 console.log('Waypoint picking',JSON.stringify({bounds,pose,marker:marker.toArray(),markerScreen,target:await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,markerScreen)}));
 await page.screenshot({path:testInfo.outputPath('command-route-before-pick.png')});await page.mouse.click(markerScreen.x,markerScreen.y);
 await expect(page.locator('.viewport-object-actions:visible')).toContainText('Point 0');await page.getByRole('button',{name:'Review command source',exact:true}).click();await expect(form.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('0');
 await form.getByRole('combobox',{name:'Native command point',exact:true}).selectOption('1');await form.getByRole('button',{name:'Show command route in Level Editor',exact:true}).click();
 console.log('Command gizmo before source-readback admission',await canvas.getAttribute('data-gs-gizmo').then(value=>value?JSON.parse(value).objectWorldOrigin:null));
 await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(value=>value?JSON.parse(value).objectWorldOrigin:null)).toEqual([4,5,3]);
 const h=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse((e as HTMLElement).dataset.gsGizmo!);return{x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const n=Math.hypot(h.dx,h.dy);expect(n).toBeGreaterThan(1);
 await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x+h.dx/n*40,h.y+h.dy/n*40,{steps:10});await page.mouse.up();
 await page.getByRole('button',{name:'Lock command handles',exact:true}).click();await expect(page.getByRole('button',{name:'Unlock command handles',exact:true})).toBeVisible();await page.getByRole('button',{name:'Unlock command handles',exact:true}).click();
 await page.getByRole('button',{name:'Review command source',exact:true}).click();
 await expect(form.getByRole('combobox',{name:'Native command source list',exact:true})).toHaveValue('1');await expect(form.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('1');
 const x=form.getByRole('spinbutton',{name:'Command point X',exact:true});await expect(x).toBeFocused();expect(Number(await x.inputValue())).not.toBe(4);
 await form.getByRole('button',{name:'Preview command list',exact:true}).click();const preview=page.getByRole('region',{name:'Native edit preview',exact:true});await expect(preview).toContainText('reviewed coordinate proposal');
 const proposed=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1).list);expect(proposed.index).toBe(1);expect(proposed.points[0]).toEqual([2,3,1]);expect(proposed.points[2]).toEqual([8,8,1]);expect(proposed.points[1][0]).not.toBe(4);expect(proposed.commands[0].point1).toBe(0);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandSha)).toBe('b'.repeat(64));await expect(form.getByRole('combobox',{name:'Native command source list',exact:true})).toHaveValue('1');await expect(form.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('1');
 await expect(preview.getByRole('button',{name:'Restore before-edit tag',exact:true})).toBeEnabled();await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandSha)).toBe('a'.repeat(64));
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.builds[0].id)).toBe('command-source');
 await form.getByRole('combobox',{name:'Native command source list',exact:true}).selectOption('1');await form.getByRole('combobox',{name:'Native command point',exact:true}).selectOption('1');await expect(x).toHaveValue(String(proposed.points[1][0]));
 expect(errors).toEqual([]);
});

test('native command routes refuse recipe ownership and hide handles after changed source',async({page})=>{
 const form=await mockNativeCommandRoutes(page);await form.getByRole('combobox',{name:'Native command source list',exact:true}).selectOption('1');await form.getByRole('button',{name:'Show command route in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame command point',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Frame command point',exact:true})).toHaveCount(0);
 await chooseTool(page,'AI & scenario');if(await form.getAttribute('open')===null)await form.locator(':scope > summary').click();await form.getByRole('button',{name:'Show command route in Level Editor',exact:true}).click();
 await page.evaluate(()=>{(window as any).__sparkMock.commandSha='b'.repeat(64);window.dispatchEvent(new CustomEvent('guilty-spark-native-source-changed',{detail:{projectId:'a'}}));});await expect(page.getByRole('button',{name:'Frame command point',exact:true})).toHaveCount(0);
 await page.evaluate(()=>(window as any).__sparkMock.commandProtected=[0,1]);await chooseTool(page,'Level editor');await chooseTool(page,'AI & scenario');const native=page.locator('.native-tag-operations:visible');if(await native.getAttribute('open')===null)await native.locator(':scope > summary').click();await native.getByRole('button',{name:'Refresh source',exact:true}).click();if(await form.getAttribute('open')===null)await form.locator(':scope > summary').click();await expect(form).toContainText('recipe-owned AI group');await expect(form.getByRole('button',{name:'Show command route in Level Editor',exact:true})).toBeDisabled();
});


test('keyboard Save commits a focused field without depending on a render frame',async({page})=>{
 await mockDesktop(page);await openFixture(page);const field=page.getByLabel('Velocity',{exact:true});await field.fill('71');
 await page.evaluate(()=>{const w=window as any;w.__savePaint={original:window.requestAnimationFrame,callbacks:[],next:100000};window.requestAnimationFrame=callback=>{w.__savePaint.callbacks.push(callback);return ++w.__savePaint.next;};});
 try{
  await field.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits.find((row:any)=>row.fieldKey==='velocity')?.value)).toBe(71);
  expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='save_project').length)).toBe(1);
 }finally{
  console.log('SAVE_PAINT_DIAGNOSTIC',await page.evaluate(()=>{const w=window as any;const result={heldFrames:w.__savePaint.callbacks.length,saves:w.__sparkMock.calls.filter((row:any)=>row.command==='save_project').length,historyCommits:w.__sparkMock.calls.filter((row:any)=>row.command==='commit_workspace_history').length};window.requestAnimationFrame=w.__savePaint.original;for(const callback of w.__savePaint.callbacks)window.requestAnimationFrame(callback);delete w.__savePaint;return result;}));
 }
});


test('seven-objective 42-edit Save boundaries preserve later work and reopened history',async({page})=>{
 test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,p=w.__sparkMock.projects.a.project;
  p.studio={schemaVersion:1,missions:Array.from({length:7},(_,i)=>({id:'save-beat-'+i,title:'Objective '+(i+1),objective:'Preserve '+i,trigger:'manual',encounterName:'',hudObjective:true,hudText:'HUD '+(i+1)})),shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};
  const snapshots=new Map<string,any>(),race=w.__saveBoundary={held:false,release:null,mismatches:0,published:[],read:()=>invoke('read_workspace_history',{projectId:'a'})};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='commit_workspace_history'&&args.projectId==='a'){
    for(const row of args.snapshots)snapshots.set(row.key,structuredClone(row.project));const current=snapshots.get(args.head.current);
    if(!race.held&&current?.studio?.missions[3].title==='Beat 4 revision 3'){race.held=true;await new Promise<void>(resolve=>race.release=resolve);}
   }
   if((command==='save_project'||command==='update_project')&&args.project.id==='a'){
    const status=await race.read(),current=status.history?.snapshots.find((row:any)=>row.key===status.history.head.current)?.project;
    if(!current||JSON.stringify(current.studio)!==JSON.stringify(args.project.studio)){race.mismatches++;throw Error('Save differs from the acknowledged Undo selection');}
    if(command==='save_project')race.published.push(structuredClone(args.project.studio));
   }
   return invoke(command,args);
  };
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);const rows=page.locator('.studio-mission-record');await expect(rows).toHaveCount(7);
 for(let i=0;i<42;i++){
  const title=rows.nth(Math.floor(i/6)).getByRole('textbox',{name:'Title',exact:true});await title.fill('Beat '+(Math.floor(i/6)+1)+' revision '+(i%6+1));
  if(i===20){await expect.poll(()=>page.evaluate(()=>(window as any).__saveBoundary.held)).toBe(true);await title.press('Control+s');await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));}
 }
 await page.evaluate(()=>(window as any).__saveBoundary.release());
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[3].title)).toBe('Beat 4 revision 3');
 expect(await page.evaluate(()=>(window as any).__sparkMock.saved.studio.missions[6].title)).toBe('Objective 7');
 await expect(rows.nth(6).getByRole('textbox',{name:'Title',exact:true})).toHaveValue('Beat 7 revision 6');
 await expect.poll(()=>page.evaluate(async()=>(await (window as any).__saveBoundary.read()).history?.head.dirty)).toBe(true);
 await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio.missions[6].title)).toBe('Beat 7 revision 6');
 await expect.poll(()=>page.evaluate(async()=>(await (window as any).__saveBoundary.read()).history?.head.dirty)).toBe(false);
 const tab=page.getByRole('tab',{name:'Mission director',exact:true});await tab.focus();await page.keyboard.press('Control+z');await expect(rows.nth(6).getByRole('textbox',{name:'Title',exact:true})).toHaveValue('Beat 7 revision 5');await tab.focus();await page.keyboard.press('Control+y');await expect(rows.nth(6).getByRole('textbox',{name:'Title',exact:true})).toHaveValue('Beat 7 revision 6');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(async()=>(await (window as any).__saveBoundary.read()).history?.head.dirty)).toBe(false);
 await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 for(let i=0;i<7;i++)await expect(rows.nth(i).getByRole('textbox',{name:'Title',exact:true})).toHaveValue('Beat '+(i+1)+' revision 6');
 expect(await page.evaluate(()=>(window as any).__saveBoundary.mismatches)).toBe(0);expect(errors).toEqual([]);
});


test('campaign AI seating connects actual vehicle source with history Save and reopening',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const open=(window as any).__sparkMock.projects.a;open.inspection.tags.push({id:705,index:1,class:'vehi',path:'vehicles/test_transport',dataOffset:100,external:false,fields:[],references:[]});open.project.quickForge={schemaVersion:1,name:'Crew source',template:'customBlank',runtimeId:'chupathingyCe',gameMode:'campaign',skyPath:null,buildQuality:'draft',geometry:[],materials:[],spawns:[],objectives:[],placements:[{id:'ship',name:'Authored aircraft',nativeName:'extraction_pelican',tagClass:'vehi',tagPath:'vehicles/test_transport',tagId:705,sourceProjectId:'a',sourceSha256:'a'.repeat(64),position:[4,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false}],campaignEncounters:[{name:'pilot',actorPath:'characters/marine_armored/marine_armored',position:[0,0,0],startActive:true,count:1,spacing:1}]};});
 const openLogic=async()=>{await chooseTool(page,'Tag editor');await page.getByRole('textbox',{name:'Search tags',exact:true}).fill('test_transport');await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('vehi');await page.locator('.tag-row').click();await page.getByRole('tab',{name:'Logic',exact:true}).click();return page.getByRole('tabpanel',{name:'Logic',exact:true});};
 await openFixture(page);let logic=await openLogic();await logic.getByText('AI vehicle seating',{exact:true}).click();await logic.getByRole('combobox',{name:'AI crew encounter',exact:true}).selectOption('pilot');await logic.getByRole('textbox',{name:'AI crew seat text',exact:true}).fill('P-driver');await logic.getByRole('button',{name:'Seat AI at level start',exact:true}).click();
 const connection=logic.getByRole('region',{name:'Logic connection Seat pilot in Authored aircraft',exact:true});await expect(connection).toBeVisible();await expect(connection.getByRole('textbox',{name:'Connection crew seat text',exact:true})).toHaveValue('P-driver');
 await page.keyboard.press('Control+z');await expect(connection).toHaveCount(0);await page.keyboard.press('Control+y');await expect(connection).toBeVisible();await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.quickForge.logic.rules[0].actions[0])).toEqual({kind:'aiVehicleLoad',targetId:'ship',encounterName:'pilot',seat:'P-driver'});
 await logic.getByRole('button',{name:'Clear native vehicle name',exact:true}).click();await expect(logic.getByRole('alert')).toContainText('seating connections');await expect(logic.getByRole('textbox',{name:'Native scenario name',exact:true})).toHaveValue('extraction_pelican');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();logic=await openLogic();await expect(logic.getByRole('textbox',{name:'Connection crew seat text',exact:true})).toHaveValue('P-driver');await expect(logic).toContainText('does not board players');
});


test('new native pilot routes author points through shared viewport review restore Save and reopening',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));const form=await mockNativeCommandRoutes(page);const panel=page.locator('.native-tag-operations:visible');
 await page.evaluate(()=>{const mock=(window as any).__sparkMock;mock.commandLists=[];mock.commandOriginal=[];});await panel.getByRole('button',{name:'Refresh source',exact:true}).click();await expect(form).toContainText('No editable existing command list');
 await form.getByText('Create native route',{exact:true}).click();await form.getByRole('textbox',{name:'New native route name',exact:true}).fill('pelican_approach');for(const [axis,value]of [['X','2'],['Y','3'],['Z','1']])await form.getByRole('spinbutton',{name:'New route '+axis,exact:true}).fill(value);await form.getByRole('button',{name:'Create route draft',exact:true}).click();await expect(form.getByRole('button',{name:'Create route draft',exact:true})).toBeDisabled();
 await expect(form.getByRole('combobox',{name:'Native command source list',exact:true})).toHaveValue('0');await expect(form.getByRole('button',{name:'Remove last action',exact:true})).toBeDisabled();await form.getByRole('button',{name:'Add route point & go-to',exact:true}).click();await expect(form.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('1');
 await form.getByRole('combobox',{name:'Native command action index',exact:true}).selectOption('0');await form.getByRole('combobox',{name:'Command go-to movement',exact:true}).selectOption('1');await form.getByRole('combobox',{name:'Native command action index',exact:true}).selectOption('1');await expect(form.getByRole('combobox',{name:'Command go-to movement',exact:true})).toHaveValue('0');await form.getByRole('combobox',{name:'Native command action',exact:true}).selectOption('go_to_and_face');await form.getByText('Native references',{exact:true}).click();await form.getByRole('spinbutton',{name:'Command Point 2',exact:true}).fill('0');
 const x=form.getByRole('spinbutton',{name:'Command point X',exact:true});await x.fill('6');await form.getByRole('spinbutton',{name:'Command point Z',exact:true}).fill('3');await expect(form.getByRole('button',{name:'Remove last point',exact:true})).toBeDisabled();
 await form.getByRole('button',{name:'Add route point & go-to',exact:true}).click();await form.getByRole('button',{name:'Remove last action',exact:true}).click();await form.getByRole('button',{name:'Remove last point',exact:true}).click();await expect(form.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('1');
 await form.getByRole('button',{name:'Show command route in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame command route',exact:true})).toBeEnabled();const canvas=page.locator('canvas[data-gs-gizmo]');await expect.poll(()=>canvas.getAttribute('data-gs-gizmo').then(s=>s?JSON.parse(s).mode:null)).toBe('translate');
 const h=await canvas.evaluate(e=>{const r=e.getBoundingClientRect(),g=JSON.parse((e as HTMLElement).dataset.gsGizmo!);return{x:r.x+(g.handles.X[0]+1)*r.width/2,y:r.y+(1-g.handles.X[1])*r.height/2,dx:(g.handles.X[0]-g.origin[0])*r.width/2,dy:-(g.handles.X[1]-g.origin[1])*r.height/2};});const n=Math.hypot(h.dx,h.dy);expect(n).toBeGreaterThan(1);await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x+h.dx/n*40,h.y+h.dy/n*40,{steps:10});await page.mouse.up();await page.getByRole('button',{name:'Review command source',exact:true}).click();await expect(x).toBeFocused();expect(Number(await x.inputValue())).not.toBe(6);
 await form.getByRole('checkbox',{name:'Use manual BSP',exact:true}).check();const manual=form.getByRole('spinbutton',{name:'Command Manual BSP index',exact:true});await expect(form.getByRole('button',{name:'Preview command list',exact:true})).toBeDisabled();await manual.fill('0');
 for(const size of [{width:800,height:600},{width:1500,height:950},{width:3440,height:1440}]){await page.setViewportSize(size);expect(await form.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);}
 expect(await page.evaluate(()=>(window as any).__sparkMock.commandLists)).toEqual([]);await form.getByRole('button',{name:'Preview command list',exact:true}).click();const operation=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1));expect(operation).toMatchObject({append:true,list:{index:0,name:'pelican_approach'}});expect(operation.list.flags[5]).toBe(true);expect(operation.list.bsp).toBe(0);expect(operation.list.points).toHaveLength(2);expect(operation.list.commands.map((c:any)=>c.point1)).toEqual([0,1]);expect(operation.list.commands.map((c:any)=>c.modifier)).toEqual([1,0]);expect(operation.list.commands.map((c:any)=>c.atom)).toEqual(['go_to','go_to_and_face']);expect(operation.list.commands[1].point2).toBe(0);expect(operation.list.points[0]).toEqual([2,3,1]);
 const preview=page.getByRole('region',{name:'Native edit preview',exact:true});await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists.length)).toBe(1);await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists.length)).toBe(0);await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.id)).toBe('a');
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'AI & scenario');const reopened=page.locator('.native-command-lists:visible');if(await reopened.getAttribute('open')===null)await reopened.locator(':scope > summary').click();await expect(reopened.getByRole('combobox',{name:'Native command source list',exact:true})).toContainText('pelican_approach');
 await expect(reopened.getByRole('button',{name:'Remove last action',exact:true})).toBeDisabled();await expect(reopened.getByRole('button',{name:'Remove last point',exact:true})).toBeDisabled();
 const retained=await page.evaluate(()=>(window as any).__sparkMock.commandLists[0]);await reopened.getByRole('button',{name:'Add route point & go-to',exact:true}).click();await expect(reopened.getByRole('combobox',{name:'Native command point',exact:true})).toHaveValue('2');await reopened.getByRole('spinbutton',{name:'Command point X',exact:true}).fill('8');
 await reopened.getByRole('button',{name:'Preview command list',exact:true}).click();const extended=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1));expect(extended.append??false).toBe(false);expect(extended.list.points.slice(0,2)).toEqual(retained.points);expect(extended.list.commands.slice(0,2)).toEqual(retained.commands);expect(extended.list.commands[2].point1).toBe(2);expect(extended.list.points[2][0]).toBe(8);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points.length)).toBe(3);await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points.length)).toBe(2);expect(errors).toEqual([]);
});


test('SDK setup selects an external archive, preserves tool choices and remembers prepared tags',async({page})=>{
 await mockDesktop(page,null);await page.goto('/');
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='choose_setting_path'&&args.key==='hekSdkArchive'){
    w.__sparkMock.sdkPicked=true;return w.__sparkMock.sdkCancelled?null:'D:/Sources/HCEEK.7z';
   }
   if(command==='prepare_mcc_conversion_tools'){
    w.__sparkMock.sdkRequest=structuredClone(args);
    if(w.__sparkMock.sdkFailure)throw Error('SDK archive failed verification; previous tags retained');
    const before=await original('bootstrap',{});
    await original('save_settings',{settings:{...before.settings,hekDirectory:'D:/Tools/HCEEK',hekFlavor:'h1aEk',hekTagsDirectory:'C:/Managed/SDK/tags'}});
    return 'C:/Managed/SDK/tags';
   }
   return original(command,args);
  };
 });
 await chooseTool(page,'Start here');
 await page.getByRole('group',{name:'Your Halo edition',exact:true}).getByRole('button',{name:/Halo CE in MCC/}).click();
 await (await pagedControl(page,'button','Continue to tools')).click();
 await (await pagedControl(page,'textbox','Setup Map Builder folder')).fill('D:/Tools/HCEEK');
 await (await pagedControl(page,'combobox','Setup editing kit generation')).selectOption('h1aEk');
 await (await pagedControl(page,'textbox','Setup Invader tools folder')).fill('D:/Tools/Invader');
 await page.evaluate(()=>(window as any).__sparkMock.sdkCancelled=true);
 await (await pagedControl(page,'button','Choose SDK archive & prepare tags')).click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.sdkRequest??null)).toBeNull();
 await page.evaluate(()=>{const m=(window as any).__sparkMock;m.sdkCancelled=false;m.sdkFailure=true;});
 await (await pagedControl(page,'button','Choose SDK archive & prepare tags')).click();
 await expect(page.getByRole('alert').filter({hasText:'SDK archive failed verification'})).toBeVisible();
 await expect((await pagedControl(page,'textbox','Setup Editable Halo Tags folder'))).toHaveValue('');
 await page.evaluate(()=>(window as any).__sparkMock.sdkFailure=false);
 await (await pagedControl(page,'button','Choose SDK archive & prepare tags')).click();
 await expect(page.getByRole('status').filter({hasText:'Prepared MCC tags are connected and saved'})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__sparkMock.sdkRequest)).toEqual({projectId:null,sdkArchive:'D:/Sources/HCEEK.7z'});
 await expect((await pagedControl(page,'textbox','Setup Editable Halo Tags folder'))).toHaveValue('C:/Managed/SDK/tags');
 await expect((await pagedControl(page,'textbox','Setup Invader tools folder'))).toHaveValue('D:/Tools/Invader');
 await expect((await pagedControl(page,'textbox','Setup Map Builder folder'))).toHaveValue('D:/Tools/HCEEK');
 const guide=page.getByRole('link',{name:'Official tools & SDK install guide',exact:true,includeHidden:true});
 await expect(guide).toHaveAttribute('href','https://learn.microsoft.com/en-us/halo-master-chief-collection/general/overview-tools');
 await page.reload();await chooseTool(page,'Start here');
 await expect((await pagedControl(page,'textbox','Setup Editable Halo Tags folder'))).toHaveValue('C:/Managed/SDK/tags');
 await expect((await pagedControl(page,'textbox','Setup Invader tools folder'))).toHaveValue('D:/Tools/Invader');
});


test('SDK dependency picker updates only the current map source profile and retains unsaved edits',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,original=w.__TAURI_INTERNALS__.invoke,m=w.__sparkMock;
  m.projects.a.project.buildTargets=[{id:'mcc-source',name:'Map source',runtimeId:'mccSteam',builder:'h1a-tool',hekDirectory:'D:/Kit',hekFlavor:'h1aEk',tagsDirectory:null,invaderDirectory:'D:/Invader',ceCompatibleTagset:false,openSauce:false}];
  m.projects.a.project.activeBuildTarget='mcc-source';
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='dependency_report')return {schemaVersion:1,runtimeId:args.runtimeId,projectId:args.projectId,platform:'windows',diagnostics:[],items:[{id:'tags',label:'Matching editable tags',state:'setupRequired',detail:'Choose your installed SDK or matching editable tags.',actions:[{id:'h1a.sdk',kind:'chooseSetting',label:'Choose SDK archive & prepare MCC tags',target:'hekSdkArchive',requiresReview:false}]}]};
   if(command==='choose_dependency_path'){
    m.sdkDependency=structuredClone(args);const result=structuredClone(m.projects[args.projectId]);
    result.project.buildTargets[0].tagsDirectory='C:/Managed/SDK/tags';return {bootstrap:null,opened:result};
   }
   return original(command,args);
  };
 });
 await openFixture(page);
 const field=page.getByLabel('Velocity',{exact:true});await field.fill('37');await field.press('Tab');
 await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Dependencies & setup',exact:true}).click();
 await page.getByRole('button',{name:'Choose SDK archive & prepare MCC tags',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Your current scene, tag edits and map history were retained'})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).__sparkMock.sdkDependency)).toMatchObject({projectId:'a',actionId:'h1a.sdk'});
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.staged?.buildTargets?.[0]?.tagsDirectory)).toBe('C:/Managed/SDK/tags');
 await chooseTool(page,'Tag editor');await expect(page.getByLabel('Velocity',{exact:true})).toHaveValue('37');
});


for(const withCrew of [false,true,'troops'] as const)for(const faction of ['unsc','covenant'] as const){
test('Forerunner '+faction+' dropship authoring retains draft history and enters the existing reviewed native build'+(withCrew==='troops'?' with insertion troops':withCrew?' with native crew':''),async({page},testInfo)=>{
 const disembark=withCrew==='troops',holdPilot=faction==='covenant'||disembark,crewGroup=disembark?(faction==='unsc'?'be_marines':'be_covenant'):'aircrew';
 const role=faction==='unsc'?'pelican':'spirit',seat=faction==='unsc'?'P-driver':'c_dropship driver',crewSeat=faction==='unsc'?'P-riderLF':'CD-passengerL01';
 await mockCampaignHud(page);page.on('dialog',dialog=>dialog.accept());
 await page.evaluate(({role,seat,crewSeat,withCrew,crewGroup})=>{const w=window as any;w.__transportRole=role;w.__transportSeat=seat;const invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='working_script_sources')return{projectId:'a',buildId:'owned-ce-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[],transportReview:{vehicles:[{name:'extraction_'+role,tagPath:'vehicles/'+role+'/'+role,pilotSeats:w.__missingTransportSeat?[]:[seat],flight:w.__missingFlight?undefined:{throttle:w.__disabledFlight?0:0.65,avoidanceDistance:4,pathfindingRadius:1.8},flightIssue:w.__unsupportedFlight?'Not a native human-plane':undefined,seats:w.__missingTransportSeat?['P-passenger']:[seat,...(withCrew?[crewSeat,...(w.__ambiguousCrewSeat?[crewSeat+'x']:[])]:[]),...(w.__fullCrewSeats?[]:['P-passenger',...(role==='spirit'?['gunseat']:[])]),...(w.__changedOccupancySeats?['added seat']:[])]}],groups:w.__missingTransportSignal?['extraction_'+role+'_boarded','extraction_'+role+'_called']:['extraction_'+role+'_boarded','extraction_'+role+'_called','extraction_'+role+'_landed'],routes:['field_route','hub_route'],pilots:['pilot',...(withCrew?[crewGroup]:[])],protectedGroups:w.__protectedCrew?[crewGroup]:[],scriptCreatedPilots:w.__automaticPilot?[]:['pilot',...(withCrew&&!w.__automaticCrew?[crewGroup]:[])],pilotBindings:w.__missingPilotGraph?[]:[{aircraft:'extraction_'+role,pilot:'pilot',actors:['actors/'+role+'_pilot'],animationGraphs:['rig/'+role+'_pilot.model_animations'],seats:w.__incompatiblePilot?[]:[seat],issue:w.__incompatiblePilot?'Pilot animation graph lacks a unique exact driver label':null},...(withCrew?[{aircraft:'extraction_'+role,pilot:crewGroup,actors:['actors/aircrew'],animationGraphs:['rig/aircrew.model_animations'],seats:[],issue:'Crew is not a driver',crewSeats:w.__missingCrewGraph?[]:[crewSeat],crewIssue:w.__missingCrewGraph?'Crew animation has no compatible non-driver seat':null}]:[])],flightRoutes:w.__missingFlightRoutes?undefined:[{name:'field_route',points:2,commands:2,finalPosition:[2,3,1],arrivalVolumes:w.__customWrongShared?['custom_field']:w.__overlapSharedArea?['extraction_zone','extraction_return']:w.__wrongFlightPad?['extraction_return']:['extraction_zone','custom_field'],issue:w.__invalidFlightRoute?'Route must end with a go-to Stop at point':null},{name:'hub_route',points:2,commands:2,finalPosition:[0,0,1],arrivalVolumes:['extraction_return'],issue:null}]},cameraReview:{tagIdentity:'e'.repeat(64),scenarioType:0,triggerVolumes:w.__missingTransportPad?['extraction_return']:['extraction_return','extraction_zone','custom_field'],scriptNames:['original'],cameras:w.__missingRelativeCamera?[]:[{index:0,name:'tf_insertion',position:[-8,0,2],orientationRadians:[0,0,0],fovRadians:Math.PI/3},{index:1,name:'tf_departure',position:[-10,0,4],orientationRadians:[0,0,0],fovRadians:Math.PI/3}]}};
  return invoke(command,args);
 };},{role,seat,crewSeat,withCrew,crewGroup});
 await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();const editor=page.locator('.native-script-attachment');await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();
 const transport=editor.locator('.native-transport-source');await revealPagedControl(transport.locator('> summary'));await transport.locator('> summary').click();
 const read=transport.getByRole('button',{name:'Read native transport source',exact:true});await read.click();
 await revealPagedControl(transport.getByRole('combobox',{name:'Transport faction',exact:true}));await transport.getByRole('combobox',{name:'Transport faction',exact:true}).selectOption(faction);

 for(const[label,value]of [['Pilot encounter / squad','pilot'],['Pilot native seat label',seat],['Insertion command list','field_route'],['Return command list','hub_route']]){const field=transport.getByRole('combobox',{name:label,exact:true});await revealPagedControl(field);await field.selectOption(value);}
 const factionChoice=transport.getByRole('combobox',{name:'Transport faction',exact:true});
 await factionChoice.selectOption(faction==='unsc'?'covenant':'unsc');
 await expect(transport.getByRole('combobox',{name:'Insertion command list',exact:true})).toHaveValue('');
 await factionChoice.selectOption(faction);
 await expect(transport.getByRole('combobox',{name:'Insertion command list',exact:true})).toHaveValue('field_route');
 await expect(transport.getByRole('combobox',{name:'Pilot native seat label',exact:true}).getByRole('option',{name:'P-passenger',exact:true})).toHaveCount(0);await transport.getByText('Available native transport references',{exact:true}).click();await expect(transport).toContainText('final origin 2, 3, 1');await expect(transport).toContainText('final origin 0, 0, 1');
 const recall=transport.getByRole('checkbox',{name:'Return empty after insertion and recall for pickup',exact:true});
 const arrival=transport.getByRole('checkbox',{name:'Confirm player insertion',exact:true});await revealPagedControl(recall);await expect(arrival).toBeDisabled();await recall.check();if(faction==='covenant'&&disembark){await revealPagedControl(arrival);await arrival.check();}
 const cameras=transport.getByText('Aircraft-relative cameras · optional',{exact:true});await revealPagedControl(cameras);await cameras.click();for(const[label,value]of [['Insertion relative camera','tf_insertion'],['Departure relative camera','tf_departure']]){const select=transport.getByRole('combobox',{name:label,exact:true});await revealPagedControl(select);await select.selectOption(value);}const seconds=transport.getByRole('spinbutton',{name:'Departure relative camera duration',exact:true});await seconds.fill('4');
 const createPilot=transport.getByRole('checkbox',{name:'Create deferred pilot on map load',exact:true});await revealPagedControl(createPilot);const park=transport.getByRole('checkbox',{name:'Hold pilot AI while parked',exact:true});await expect(park).toBeDisabled();await createPilot.check();if(holdPilot){await revealPagedControl(park);await park.check();}
 if(withCrew){const crew=transport.locator('details').filter({has:page.locator('summary').filter({hasText:/^Permanent native NPC crew/})});await revealPagedControl(crew.locator(':scope > summary'));await crew.locator(':scope > summary').click();await crew.getByRole('button',{name:'Add native crew assignment',exact:true}).click();await crew.getByRole('combobox',{name:'Crew group 1',exact:true}).selectOption(crewGroup);await crew.getByRole('combobox',{name:'Crew seat 1',exact:true}).selectOption(crewSeat);await crew.getByRole('checkbox',{name:'Create deferred crew 1',exact:true}).check();const hold=crew.getByRole('checkbox',{name:'Hold troop until insertion 1',exact:true});await expect(hold).toBeDisabled();if(disembark){await crew.getByRole('checkbox',{name:'Disembark troop 1',exact:true}).check();await hold.check();}}
 const prepare=transport.getByRole('button',{name:'Prepare transport script draft',exact:true});if(withCrew){for(const [flag,message]of [['__missingCrewGraph','Crew animation has no compatible'],['__ambiguousCrewSeat','Native loading matches seat-name substrings'],['__protectedCrew','Recipe-owned and mission encounter groups'],['__fullCrewSeats','Leave at least one unassigned'],['__automaticCrew','Deferred crew creation needs']]){await page.evaluate(flag=>(window as any)[flag]=true,flag);await revealPagedControl(read);await read.click();await expect(prepare).toBeDisabled();await expect(transport).toContainText(message);expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();await page.evaluate(flag=>(window as any)[flag]=false,flag);await read.click();}}await revealPagedControl(prepare);await prepare.click();
 const source=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(source).toContainText('extraction_'+role+'_landed');if(withCrew){await expect(source).toContainText('(ai_place '+crewGroup+')');await expect(source).toContainText('(vehicle_load_magic (unit extraction_'+role+') "'+crewSeat+'" (ai_actors '+crewGroup+'))');}await expect(source).toContainText('; Empty return: every passenger disembarks normally before this flight.');
 await expect(source).toContainText('(vehicle_test_seat_list extraction_'+role+' "P-passenger" gs_'+role+'_occupancy_players)');
 if(role==='spirit')await expect(source).toContainText('(vehicle_test_seat_list extraction_spirit "gunseat" gs_spirit_occupancy_players)');
 await expect(source).not.toContainText('(list_count (vehicle_riders');
 if(faction==='covenant'&&disembark)await expect(source).toContainText('(set gs_spirit_player_arrived true)');
 await page.keyboard.press('Control+z');await expect(source).toHaveCount(0);await page.keyboard.press('Control+y');await expect(source).toContainText('gs_'+role+'_trip');await expect(source).toContainText('(ai_place pilot)');
 const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.filename)).toBe('gs_'+role+'_transport.hsc');await revealPagedControl(recall);await expect(recall).toBeEnabled();await recall.uncheck();await expect(arrival).toBeDisabled();await createPilot.uncheck();await expect(park).toBeDisabled();await expect(park).not.toBeChecked();const loadTransport=transport.getByRole('button',{name:'Load transport configuration from draft',exact:true});await revealPagedControl(loadTransport);await loadTransport.click();await expect(recall).toBeChecked();await expect(createPilot).toBeChecked();if(holdPilot)await expect(park).toBeChecked();if(faction==='covenant'&&disembark)await expect(arrival).toBeChecked();if(withCrew){const summary=transport.locator('summary').filter({hasText:/^Permanent native NPC crew/});await revealPagedControl(summary);if(!await summary.evaluate(node=>(node.parentElement as HTMLDetailsElement).open))await summary.click();await expect(transport.getByRole('combobox',{name:'Crew seat 1',exact:true})).toHaveValue(crewSeat);}if(disembark){await expect(transport.getByRole('checkbox',{name:'Disembark troop 1',exact:true})).toBeChecked();await expect(source).toContainText('(unit_exit_vehicle gs_'+role+'_troop_unit)');}await expect(source).toContainText('; Empty return:');
 if(holdPilot){await expect(park).toBeChecked();await expect(source).toContainText('(ai_braindead pilot true)');await expect(source).toContainText('(ai_braindead pilot false)\n  (ai_command_list pilot field_route)');}else await expect(source).not.toContainText('(ai_braindead pilot true)');
 if(withCrew){await page.getByRole('button',{name:'Close runtime details',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await page.getByRole('button',{name:'Runtime and tool details',exact:true}).click();if(await editor.getAttribute('open')===null){await revealPagedControl(editor.locator('> summary'));await editor.locator('> summary').click();}if(await transport.getAttribute('open')===null){await revealPagedControl(transport.locator('> summary'));await transport.locator('> summary').click();}await revealPagedControl(read);await read.click();await revealPagedControl(loadTransport);await loadTransport.click();const summary=transport.locator('summary').filter({hasText:/^Permanent native NPC crew/});await revealPagedControl(summary);if(!await summary.evaluate(node=>(node.parentElement as HTMLDetailsElement).open))await summary.click();await expect(transport.getByRole('combobox',{name:'Crew seat 1',exact:true})).toHaveValue(crewSeat);await expect(transport.getByRole('checkbox',{name:'Create deferred crew 1',exact:true})).toBeChecked();if(disembark){await expect(transport.getByRole('checkbox',{name:'Disembark troop 1',exact:true})).toBeChecked();await expect(transport.getByRole('checkbox',{name:'Hold troop until insertion 1',exact:true})).toBeChecked();}}
 await page.evaluate(()=>(window as any).__automaticPilot=true);await revealPagedControl(read);await read.click();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Automatic pilot creation cannot be owned by both');await page.evaluate(()=>(window as any).__automaticPilot=false);await read.click();
 await page.evaluate(()=>(window as any).__missingPilotGraph=true);await read.click();await expect(prepare).toBeDisabled();await expect(transport).toContainText('verify the pilot actor');await page.evaluate(()=>{const w=window as any;w.__missingPilotGraph=false;w.__incompatiblePilot=true;});await read.click();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Pilot animation graph lacks');await page.evaluate(()=>(window as any).__incompatiblePilot=false);await read.click();
 await page.evaluate(()=>(window as any).__missingTransportPad=true);await revealPagedControl(read);await read.click();
 const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();const build=editor.getByRole('button',{name:'Attach source & compile',exact:true});await expect(build).toBeDisabled();
 await page.evaluate(()=>{const w=window as any;w.__missingTransportPad=false;w.__incompatiblePilot=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await page.evaluate(()=>(window as any).__incompatiblePilot=false);await read.click();
 await page.evaluate(()=>{const w=window as any;w.__missingTransportPad=false;w.__missingTransportSignal=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();
 await page.evaluate(()=>{const w=window as any;w.__missingTransportSignal=false;w.__missingTransportSeat=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();
 if(role==='spirit'&&disembark){
  await page.evaluate(()=>{const w=window as any;w.__missingTransportSeat=false;w.__changedOccupancySeats=true;});
  await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();
  await expect(transport).toContainText('The saved draft uses different aircraft seats.');
  await page.evaluate(()=>(window as any).__changedOccupancySeats=false);
 }
 await page.evaluate(()=>{const w=window as any;w.__missingTransportSeat=false;w.__disabledFlight=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Native plane AI flight is disabled');
 await page.evaluate(()=>{const w=window as any;w.__disabledFlight=false;w.__missingFlight=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();
 await page.evaluate(()=>{const w=window as any;w.__missingFlight=false;w.__unsupportedFlight=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Not a native human-plane');
 await page.evaluate(()=>{const w=window as any;w.__unsupportedFlight=false;w.__missingFlightRoutes=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();
 await page.evaluate(()=>{const w=window as any;w.__missingFlightRoutes=false;w.__wrongFlightPad=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();await expect(transport).toContainText('not verified inside pad extraction_zone');
 await page.evaluate(()=>{const w=window as any;w.__wrongFlightPad=false;w.__invalidFlightRoute=true;});await revealPagedControl(read);await read.click();await expect(build).toBeDisabled();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Route must end with a go-to Stop at point');
 await page.evaluate(()=>(window as any).__invalidFlightRoute=false);await revealPagedControl(read);await read.click();await revealPagedControl(build);await expect(build).toBeEnabled();
 await page.evaluate(()=>(window as any).__missingRelativeCamera=true);await revealPagedControl(read);await read.click();await expect(prepare).toBeDisabled();await expect(transport).toContainText('Relative camera tf_insertion is missing');await expect(build).toBeDisabled();await page.evaluate(()=>(window as any).__missingRelativeCamera=false);await read.click();
 const landingPad=transport.getByRole('combobox',{name:'Landing pad volume',exact:true});await revealPagedControl(landingPad);await landingPad.selectOption('custom_field');await page.evaluate(()=>(window as any).__customWrongShared=true);await revealPagedControl(read);await read.click();await expect(prepare).toBeDisabled();await expect(build).toBeDisabled();await expect(transport).toContainText('inside extraction_zone and outside extraction_return');
 await page.evaluate(()=>{const w=window as any;w.__customWrongShared=false;w.__overlapSharedArea=true;});await read.click();await expect(prepare).toBeDisabled();await expect(build).toBeDisabled();await page.evaluate(()=>(window as any).__overlapSharedArea=false);await read.click();await expect(prepare).toBeEnabled();await revealPagedControl(landingPad);await landingPad.selectOption('extraction_zone');
 await revealPagedControl(build);await expect(build).toBeEnabled();await build.click();
 const request=await page.evaluate(()=>(window as any).__sparkMock.hudBuilds.at(-1));expect(request.expectedTagIdentity).toBe('e'.repeat(64));expect(request.compileScripts).toBe(true);expect(request.scriptAttachment.filename).toBe('gs_'+role+'_transport.hsc');expect(request.scriptAttachment.content).toContain('(script continuous forerunner_'+role+'_complete\n  (sleep -1)');expect(request.scriptAttachment.content).toContain('(camera_set_relative tf_insertion 0 (unit extraction_'+role+'))');expect(request.scriptAttachment.content).toContain('(camera_set_relative tf_departure 0 (unit extraction_'+role+'))');
 const evidenceFs=await import('node:fs/promises');await evidenceFs.mkdir(testInfo.outputDir,{recursive:true});await evidenceFs.writeFile(testInfo.outputPath(disembark?'troops-'+faction+'-transport.json':withCrew?'crew-'+faction+'-transport.json':'transport.json'),JSON.stringify(request.scriptAttachment),{flag:'wx'});
});
}



test('recovered aircraft append uses native Preview Accept Restore and retains explicit pose',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,m=w.__sparkMock;m.aircraftSha='a'.repeat(64);m.aircraftPreviews=[];m.projects.a.project.builds=[{id:'aircraft-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic owned source'}];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:0,class:'scnr',path:'levels/test'}];
   if(command==='native_tag_context')return{projectId:args.projectId,buildId:'aircraft-source',tag:'levels/test.scenario',class:'scnr',sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:m.aircraftSha,canEdit:false,canRepair:false,history:[],boundingRadius:null,lensFlareScale:null,canAppendTransport:true,vehicleSources:['vehicles/pelican/pelican'],actorVariants:[]};
   if(command==='native_operation_preview'){
    if(args.operation.sourceSha256!==m.aircraftSha)throw Error('Source changed before preview');
    m.aircraftPreviews.push(structuredClone(args.operation));return{id:'aircraft-preview',tag:'levels/test.scenario',toolId:'synthetic-source-writer',beforeSha256:m.aircraftSha,afterSha256:'b'.repeat(64),changedBytes:100,fieldChanges:[{before:'Original aircraft and signal arrays',after:'Append one aircraft plus three isolated signals'}],detail:'Synthetic native source contract only',currentState:'before'};
   }
   if(command==='native_operation_accept'){m.aircraftSha=(args.restore?'a':'b').repeat(64);return{operationId:args.operationId,revisionId:'aircraft-revision',tagsDirectory:'owned/tags',files:1,restored:args.restore,detail:'Synthetic native source selected; game untested'};}
   return invoke(command,args);
  };
 });
 await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations');const entry=native.locator(':scope > summary');await revealPagedControl(entry);if(await native.getAttribute('open')===null)await entry.click();
 const form=native.locator('.native-transport-append');await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();const preview=form.getByRole('button',{name:'Preview native aircraft append',exact:true});await expect(preview).toBeDisabled();
 await form.getByRole('combobox',{name:'Known native vehicle source',exact:true}).selectOption('vehicles/pelican/pelican');
 for(const[name,value]of [['New aircraft X','49'],['New aircraft Y','-87.472'],['New aircraft Z','0.078429'],['New aircraft yaw','90']]){const control=form.getByRole('spinbutton',{name,exact:true});await revealPagedControl(control);await control.fill(value);}
 await preview.click();await expect(native.getByRole('region',{name:'Native edit preview'})).toContainText('three isolated signals');
 const request=await page.evaluate(()=>(window as any).__sparkMock.aircraftPreviews.at(-1));expect(request).toMatchObject({kind:'appendTransport',sourceSha256:'a'.repeat(64),transport:{name:'extraction_pelican',tagPath:'vehicles/pelican/pelican',position:[49,-87.472,0.078429]}});expect(request.transport.rotationRadians[0]).toBeCloseTo(Math.PI/2,8);
 const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await expect(restore).toBeEnabled();await restore.click();await expect(accept).toBeEnabled();await expect(form.getByRole('spinbutton',{name:'New aircraft yaw',exact:true})).toHaveValue('90');
 await accept.click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.aircraftSha)).toBe('b'.repeat(64));
});

// Dependency setup routing: synthetic desktop IPC, not installation/game acceptance.
test('missing runtime setup reaches the selected existing profile and verified download controls',async({page})=>{
 await mockDesktop(page);await openFixture(page);
 await page.evaluate(async()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,[base]=await invoke('runtime_report');w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
  if(command==='runtime_report')return [base,{...base,id:'chupathingyCe',name:'ChupathingyCE',installation:null}];
  if(command==='managed_runtime_packages')return [{id:'chupathingy',name:'Chupathingy',version:'synthetic',runtimeId:'chupathingyCe',releasePage:'https://github.com/ChupathingyCE/chupathingyce/releases',bytes:1024}];
  if(command==='dependency_report')return {schemaVersion:1,runtimeId:args.runtimeId,projectId:args.projectId,platform:'windows',diagnostics:[],items:[{id:'game',label:'Selected Halo installation',state:'setupRequired',detail:'Connect an installed engine or review a supported download.',actions:[{id:'runtime.setup',kind:'chooseRuntime',label:'Locate or get this runtime',target:null,requiresReview:false}]}]};
  return invoke(command,args);
 };});
 await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Dependencies & setup',exact:true}).click();
 await page.getByRole('combobox',{name:'Dependency target runtime',exact:true}).selectOption('chupathingyCe');
 await page.getByRole('button',{name:'Locate or get this runtime',exact:true}).click();
 await expect(page.getByRole('tab',{name:'Runtime setup',exact:true})).toHaveAttribute('aria-selected','true');
 const install=page.getByRole('textbox',{name:'Installation directory',exact:true,includeHidden:true});await revealPagedControl(install);await expect(install).toBeVisible();
 const engine=page.getByRole('combobox',{name:'Engine to download',exact:true,includeHidden:true});await revealPagedControl(engine);await expect(engine).toHaveValue('chupathingy');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.some((c:any)=>['prepare_runtime_engine_download','fetch_runtime_engine_download','install_runtime_engine_download','register_runtime','save_project'].includes(c.command)))).toBe(false);
});


test('native aircraft flight settings review restore and retain the three authored values',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;
  m.projects.a.project.builds=[{id:'flight-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic source'}];
  m.flight={throttle:0.65,avoidanceDistance:4,pathfindingRadius:1.8};m.flightSha='a'.repeat(64);m.flightPreviews=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:1,class:'vehi',path:'forerunner/transport/pelican'}];
   if(command==='native_tag_context'&&args.tagId!==1)return{projectId:args.projectId,buildId:'flight-source',tag:'levels/test.scenario',class:'scnr',sourceTarget:'gbx-custom',tagSha256:'a'.repeat(64),history:[],canEdit:false,canRepair:false};
   if(command==='native_tag_context')return{projectId:args.projectId,buildId:'flight-source',tag:'forerunner/transport/pelican.vehicle',class:'vehi',sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:m.flightSha,history:[],canEdit:false,canRepair:false,vehicleFlight:m.flightUnsupported?null:structuredClone(m.flight),vehicleFlightIssue:m.flightUnsupported?'Native plane or binding unavailable':null};
   if(command==='native_operation_preview'){m.flightPreviews.push(structuredClone(args.operation));return{id:'flight-preview',tag:'forerunner/transport/pelican.vehicle',toolId:'synthetic-writer',beforeSha256:m.flightSha,afterSha256:'b'.repeat(64),changedBytes:12,fieldChanges:[{before:'throttle0.65 avoidance4 path1.8',after:'throttle0.5 avoidance5 path2'}],currentState:'before',detail:'Synthetic source contract only'};}
   if(command==='native_operation_accept'){m.flight=args.restore?{throttle:0.65,avoidanceDistance:4,pathfindingRadius:1.8}:structuredClone(m.flightPreviews.at(-1).tuning);m.flightSha=(args.restore?'a':'b').repeat(64);return{operationId:args.operationId,revisionId:'flight-revision',tagsDirectory:'owned/tags',files:1,restored:args.restore,detail:'Synthetic source selection'};}
   return invoke(command,args);
  };
 });
 await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations'),entry=native.locator(':scope > summary');await revealPagedControl(entry);await entry.click();await native.getByRole('combobox',{name:'Native tag',exact:true}).selectOption('1');
 const flight=native.locator('.native-vehicle-flight');await revealPagedControl(flight.locator(':scope > summary'));await flight.locator(':scope > summary').click();
 const preview=flight.getByRole('button',{name:'Preview native flight settings',exact:true});await expect(preview).toBeDisabled();
 for(const[name,value]of [['AI throttle maximum','0.5'],['AI avoidance distance','5'],['AI pathfinding radius','2']]){const field=flight.getByRole('spinbutton',{name,exact:true});await revealPagedControl(field);await field.fill(value);}
 await flight.getByRole('spinbutton',{name:'AI pathfinding radius',exact:true}).fill('12.1');await expect(preview).toBeDisabled();await flight.getByRole('spinbutton',{name:'AI pathfinding radius',exact:true}).fill('2');
 await revealPagedControl(preview);await preview.click();expect(await page.evaluate(()=>(window as any).__sparkMock.flightPreviews.at(-1))).toEqual({kind:'vehicleFlight',sourceSha256:'a'.repeat(64),tuning:{throttle:0.5,avoidanceDistance:5,pathfindingRadius:2}});
 const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();await expect(flight.getByRole('spinbutton',{name:'AI throttle maximum',exact:true})).toHaveValue('0.5');
 const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await revealPagedControl(restore);await restore.click();await expect(flight.getByRole('spinbutton',{name:'AI throttle maximum',exact:true})).toHaveValue('0.65');
 await accept.click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');const reopened=page.locator('.scenario-page .native-tag-operations');await revealPagedControl(reopened.locator(':scope > summary'));if(await reopened.getAttribute('open')===null)await reopened.locator(':scope > summary').click();await reopened.getByRole('combobox',{name:'Native tag',exact:true}).selectOption('1');const restoredForm=reopened.locator('.native-vehicle-flight');await revealPagedControl(restoredForm.locator(':scope > summary'));if(await restoredForm.getAttribute('open')===null)await restoredForm.locator(':scope > summary').click();await expect(restoredForm.getByRole('spinbutton',{name:'AI throttle maximum',exact:true})).toHaveValue('0.5');await page.evaluate(()=>(window as any).__sparkMock.flightUnsupported=true);await reopened.getByRole('button',{name:'Refresh source',exact:true}).click();await expect(restoredForm).toContainText('Native plane or binding unavailable');await expect(restoredForm.getByRole('button',{name:'Preview native flight settings',exact:true})).toBeDisabled();
});


async function openRecoveredMissionAction(page:Page){const details=page.locator('details.studio-handoff').filter({has:page.getByText('Native mission build',{exact:true})});if(await details.getAttribute('open')===null){await revealPagedControl(details.locator('> summary'));await details.locator('> summary').click();}const button=page.getByRole('button',{name:'Prepare recovered mission source…',exact:true});await revealPagedControl(button);await button.click();}
async function mockRecoveredMission(page:Page,blueprint=false,beforeOpen?:(page:Page)=>Promise<void>){
 await mockDesktop(page);await page.evaluate(blueprint=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;
  m.projects.a.project.quickForge=null;m.projects.a.project.studio={schemaVersion:1,missions:[{id:'arrival',title:'Arrive',objective:'Reach the pad',trigger:'triggerVolume',triggerRef:'pad',encounterName:''},{id:'clear',title:'Clear',objective:'Clear guards',trigger:'encounterCleared',encounterName:'guards'}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:8,publicListing:false,rotation:[],gameTypes:[]}};
  m.projects.a.project.builds=[{id:'mission-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic recovered source'}];m.missionBuilds=[];m.missionFlags={active:false,protected:false,collision:false,missing:false,stale:false,handwritten:false};m.missionReads=0;
  const groups=['be_marines','be_covenant','be_flood','be_defense'],areas=['be_insert','be_survivors','be_artifact','be_containment','be_extract','extraction_return','extraction_zone','spirit_return','spirit_zone'];
  if(blueprint)m.projects.a.project.studio.missions=[];
  const missionSource={encounters:groups.map(name=>({name,initiallyCreated:false})),weapons:[{tagPath:'forerunner/be_native/technology',placements:[0,2],startingEquipment:false,objects:[{index:0,name:'be_technology',notPlacedAutomatically:true,createIssue:null},{index:2,name:'already_placed',notPlacedAutomatically:false,createIssue:'Automatic placement is enabled'}]},{tagPath:'weapons/pistol/pistol',placements:[1],startingEquipment:true,objects:[{index:1,name:'loadout_pistol',notPlacedAutomatically:true,createIssue:null}]}]};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_context'&&blueprint)return{projectId:'a',buildId:'mission-source',class:'scnr',tag:'level.scenario',tagSha256:'e'.repeat(64),sourceTarget:'gbx-custom',canAppendEncounter:true,protectedSquadEncounters:[],guidanceObjects:m.guidanceObjects??[],scenarioFlags:m.guidanceFlags??[],scenarioCommandLists:m.escortCommandLists??[],scenarioSquads:groups.map((encounterName,encounter)=>({encounter,encounterName,name:'squad',normalCount:1,insaneCount:1})),scenarioVolumes:(m.missionFieldZones??areas).map((name:string)=>({name,kind:1,geometry:{forward:[1,0,0],up:[0,0,1],corner:[0,0,0],dimensions:[4,4,4]}})),scenarioDevices:(m.missionFieldControls??['extraction_deploy','extraction_activate']).map((name:string,index:number)=>({name,class:'ctrl',index,nameIndex:index,tagPath:'device/control',position:[0,0,0],rotationRadians:[0,0,0]})),missionSource};

   if(command==='runtime_workbench_report'){const value=await invoke(command,args);value.sourceIssue=null;value.toolsIssue=null;value.workingSource={target:'gbx-custom',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64)};return value;}
   if(command==='working_script_sources'){m.missionReads++;if(blueprint)return{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[...(m.insertionController&&!m.insertionMissing?[{filename:'gs_'+m.insertionRole+'_transport.hsc',sha256:'b'.repeat(64),bytes:m.insertionController.length,unavailable:null}]:[]),...(m.recoveredModule?[{filename:m.recoveredModule.filename,sha256:m.recoveredModule.sha256,bytes:m.recoveredModule.content.length,unavailable:null}]:[])],cameraReview:{tagIdentity:'e'.repeat(64),scenarioType:0,cameras:[],scriptNames:m.recoveredNames??['original'],triggerVolumes:m.missionFieldZones??areas},missionReview:{collectorAdvisories:m.collectorAdvisories,objects:m.guidanceObjects??[],flags:m.guidanceFlags??[],extractionSquads:m.scopedTerminals??[],weapons:missionSource.weapons,encounters:missionSource.encounters,squads:groups.map((encounterName,encounter)=>({encounter,encounterName,name:'squad',normalCount:1,insaneCount:1})),devices:[...(m.missionFieldControls??['extraction_deploy','extraction_activate']),...(m.scopedTerminals??[]).map((row:any)=>'extraction_squad_'+String(row.terminal.number).padStart(2,'0'))].map(name=>({name,class:'ctrl'})),protectedEncounters:[],escortRoutes:m.escortRoutes??null}};return{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:m.missionFlags.handwritten?[{filename:'gs_mission.hsc',sha256:'a'.repeat(64),bytes:128,unavailable:null}]:[],cameraReview:{tagIdentity:(m.missionFlags.stale&&m.missionReads>1?'f':'e').repeat(64),scenarioType:0,cameras:[],scriptNames:m.missionFlags.collision?['original','GS_MISSION']:['original'],triggerVolumes:['pad']},missionReview:{collectorAdvisories:m.collectorAdvisories,encounters:[{name:'guards',initiallyCreated:m.missionFlags.active}],squads:m.missionFlags.missing?[]:[{encounter:0,squad:0,encounterName:'guards',name:'squad',normalCount:1,insaneCount:1}],devices:[],protectedEncounters:m.missionFlags.protected?['guards']:[]}};}
   if(command==='working_script_source'&&m.recoveredModule&&args.filename===m.recoveredModule.filename){m.recoveredReads=(m.recoveredReads??0)+1;if(m.recoveredChanged)throw Error('Selected script changed since listing; refresh before opening a module');const result={selection:{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[]},script:{...m.recoveredModule,replacesSha256:m.recoveredModule.sha256}};if(m.holdRecovered){m.holdRecovered=false;return new Promise(resolve=>m.releaseRecovered=()=>resolve(result));}return result;}
   if(command==='working_script_source'&&m.insertionController&&args.filename==='gs_'+m.insertionRole+'_transport.hsc')return{selection:{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[]},script:{filename:args.filename,sha256:'b'.repeat(64),content:m.insertionController}};
   if(command==='working_script_source')return{selection:{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[]},script:{filename:'gs_mission.hsc',sha256:'a'.repeat(64),replacesSha256:'a'.repeat(64),content:'(script dormant gs_mission (sleep 1))\n'}};
   if(command==='build_working_tags'){m.missionBuilds.push(structuredClone(args));return 'synthetic-mission-job';}
   return invoke(command,args);
  };
 },blueprint);if(beforeOpen)await beforeOpen(page);await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);if(blueprint)return page.locator('.studio-native-areas');await openRecoveredMissionAction(page);
 const form=page.locator('.native-recovered-mission-source');await revealPagedControl(form.locator('> summary'));await expect(form).toHaveAttribute('open','');await expect(form.getByRole('button',{name:'Read native mission source',exact:true})).toBeFocused();return form;
}
test('recovered mission source shows a standing weapon compatibility advisory',async({page})=>{
 const form=await mockRecoveredMission(page);
 const warning='weapons/technology uses animation label hp. The covenant body characters/grunt/grunt has no matching standing weapon animation.';
 await page.evaluate(value=>{(window as any).__sparkMock.collectorAdvisories=[value];},warning);
 const read=form.getByRole('button',{name:'Read native mission source',exact:true});
 await revealPagedControl(read);
 await read.click();
 await expect(form.getByText(warning,{exact:true})).toBeVisible();
 await page.evaluate(()=>{(window as any).__sparkMock.collectorAdvisories=[];});
 await read.click();
 await expect(form.getByText(warning,{exact:true})).toHaveCount(0);
});
test('early extraction survives Undo Save and reopen and prepares native settlement',async({page})=>{
 await mockRecoveredMission(page,true,async page=>{
  await page.evaluate(()=>{(window as any).__sparkMock.projects.a.project.studio.missions=[
   {id:'arrival',title:'Arrive',objective:'Reach the pad',trigger:'triggerVolume',triggerRef:'extraction_zone',encounterName:''},
   {id:'contract',title:'Optional contract',objective:'Clear the guards',trigger:'encounterCleared',encounterName:'be_defense'},
   {id:'return',title:'Return',objective:'Bank the gear',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:''},
  ];});
 });
 const readScenario=page.getByRole('button',{name:'Read native Black Echo source',exact:true});
 await revealPagedControl(readScenario);await readScenario.click();
 const toggle=page.getByRole('checkbox',{name:'Allow evacuation after field arrival',exact:true});
 await revealPagedControl(toggle);await toggle.check();await toggle.focus();
 await page.keyboard.press('Control+z');await expect(toggle).not.toBeChecked();
 await page.keyboard.press('Control+y');await expect(toggle).toBeChecked();
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[2]?.earlyExtraction)).toBe(true);
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await expect(toggle).toBeChecked();
 await openRecoveredMissionAction(page);
 const form=page.locator('.native-recovered-mission-source'),read=form.getByRole('button',{name:'Read native mission source',exact:true});
 await revealPagedControl(read);await read.click();
 const prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});
 await revealPagedControl(prepare);await prepare.click();
 const editor=page.locator('.native-script-attachment').filter({has:form});
 await expect(editor.getByRole('textbox',{name:'Edit source',exact:true})).toContainText('(sleep -1 gs_optional_contracts)');
});

test('recovered mission prepares the selected faction evacuation control',async({page})=>{
 await mockRecoveredMission(page,true,async page=>{
  await page.evaluate(()=>{
   const m=(window as any).__sparkMock;
   m.projects.a.project.studio.missions=[
    {id:'return',title:'Return',objective:'Bank the gear',trigger:'forerunnerExtractionSettled',triggerRef:'extraction_activate',encounterName:''},
   ];
   m.missionFieldControls=['extraction_deploy','extraction_spirit_activate'];
   m.missionFieldZones=['extraction_return','extraction_spirit_zone'];
  });
 });
 const control=page.getByRole('combobox',{name:'Mission evacuation control 1',exact:true});
 await revealPagedControl(control);await control.selectOption('extraction_spirit_activate');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[0]?.triggerRef)).toBe('extraction_spirit_activate');
 await openRecoveredMissionAction(page);
 const form=page.locator('.native-recovered-mission-source');
 const read=form.getByRole('button',{name:'Read native mission source',exact:true});
 const prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});
 await page.evaluate(()=>{(window as any).__sparkMock.missionFieldZones=['extraction_return'];});
 await revealPagedControl(read);await read.click();
 await revealPagedControl(prepare);await prepare.click();
 await expect(page.getByText(/Native extraction pad is missing or ambiguous: extraction_spirit_zone/)).toBeVisible();
 await page.evaluate(()=>{(window as any).__sparkMock.missionFieldZones.push('extraction_spirit_zone');});
 await read.click();await prepare.click();
 const editor=page.locator('.native-script-attachment').filter({has:form}).getByRole('textbox',{name:'Edit source',exact:true});
 await expect(editor).toContainText('(device_set_power extraction_spirit_activate 1)');
 await expect(editor).not.toContainText('(device_set_power extraction_activate');
});

test('Black Echo blueprint connects a dedicated Spirit field without a shared control',async({page})=>{
 await mockRecoveredMission(page,true,async page=>{
  await page.evaluate(()=>{
   const m=(window as any).__sparkMock;
   m.missionFieldControls=['extraction_deploy','extraction_spirit_activate'];
   m.missionFieldZones=['be_insert','be_survivors','be_artifact','be_containment','be_extract','extraction_return','extraction_spirit_zone'];
  });
 });
 const read=page.getByRole('button',{name:'Read native Black Echo source',exact:true});
 await revealPagedControl(read);await read.click();
 const roles=page.getByText('Black Echo faction & encounters',{exact:true});
 await revealPagedControl(roles);await roles.click();
 await page.getByRole('combobox',{name:'Black Echo faction',exact:true}).selectOption('covenant');
 const connect=page.getByRole('button',{name:'Connect Forerunner Black Echo objectives',exact:true});
 await revealPagedControl(connect);await connect.click();
 await openMissionBeats(page);
 await expect(page.getByRole('combobox',{name:'Mission arrival source 1',exact:true})).toHaveValue('spirit');
 await expect(page.locator('.studio-mission-record').first().getByLabel('Scenario trigger-volume identifier',{exact:true})).toHaveValue('extraction_spirit_zone');
 await expect(page.getByRole('combobox',{name:'Mission evacuation control 7',exact:true})).toHaveValue('extraction_spirit_activate');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[6]?.triggerRef)).toBe('extraction_spirit_activate');
});

test('recovered escort route survives history and reopening and refuses an out-of-rally final stop',async({page})=>{
 await mockRecoveredMission(page,true,async page=>{
  await page.evaluate(()=>{
   const m=(window as any).__sparkMock;
   m.projects.a.project.studio.missions=[{id:'rescue',title:'Rescue allies',objective:'Reach the rally',trigger:'escort',encounterName:'be_covenant',encounterTeam:'source',triggerRef:'be_survivors',minimumSurvivors:1,escortRequiresPlayer:true}];
   m.guidanceFlags=[{index:0,name:'rescue_goal',position:[2,2,2],facing:[0,0]}];
   m.escortCommandLists=[{index:0,name:'rescue_rally',commands:2},{index:1,name:'ROUTE_DUP',commands:1},{index:2,name:'route_dup',commands:1},{index:3,name:'empty_route',commands:0}];
   m.escortRoutes=[{name:'rescue_rally',points:2,commands:2,finalPosition:[2,2,2],arrivalVolumes:['be_insert']}];
  });
 });
 const route=page.getByRole('combobox',{name:'Escort command list 1',exact:true});
 await expect(route).toBeDisabled();
 const readScenario=page.getByRole('button',{name:'Read native Black Echo source',exact:true});
 await revealPagedControl(readScenario);await readScenario.click();
 await expect(route.locator('option')).toHaveText(['Follow players','rescue_rally']);
 const waypoint=page.locator('.studio-mission-record').first().locator('details').filter({has:page.locator('summary').filter({hasText:/^Objective waypoint/})});
 const summary=waypoint.locator(':scope > summary');await revealPagedControl(summary);await summary.click();
 const show=waypoint.getByRole('checkbox',{name:'Show objective waypoint 1',exact:true});
 await show.check();
 await expect(waypoint.getByRole('combobox',{name:'Mission waypoint flag 1',exact:true})).toHaveValue('rescue_goal');
 await summary.click();
 await revealPagedControl(route);await route.selectOption('rescue_rally');
 await route.focus();await page.keyboard.press('Control+z');await expect(route).toHaveValue('');
 await page.keyboard.press('Control+y');await expect(route).toHaveValue('rescue_rally');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[0]?.escortRoute)).toBe('rescue_rally');
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);
 await expect(route).toHaveValue('rescue_rally');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[0]?.guidance?.flag)).toBe('rescue_goal');
 await openRecoveredMissionAction(page);
 const form=page.locator('.native-recovered-mission-source'),dialog=page.locator('.runtime-details-dialog:visible');
 const read=form.getByRole('button',{name:'Read native mission source',exact:true}),prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});
 await revealPagedControl(read);await read.click();await revealPagedControl(prepare);await prepare.click();
 await expect(dialog).toContainText('must finish inside its reviewed rescue area be_survivors');
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();
 await page.evaluate(()=>{(window as any).__sparkMock.escortRoutes[0].arrivalVolumes=['be_survivors'];});
 await revealPagedControl(read);await read.click();await revealPagedControl(prepare);await prepare.click();
 const editor=page.locator('.native-script-attachment').filter({has:form}),text=editor.getByRole('textbox',{name:'Edit source',exact:true});
 await expect(text).toContainText('(ai_command_list be_covenant rescue_rally)');
 const content=await text.inputValue(),start=content.indexOf('(ai_command_list be_covenant rescue_rally)'),arrival=content.indexOf('(volume_test_objects_all be_survivors (ai_actors be_covenant))'),follow=content.indexOf('(ai_follow_target_players be_covenant)');
 expect(start).toBeLessThan(arrival);expect(arrival).toBeLessThan(follow);
 expect(content).toContain('(volume_test_objects be_survivors (players))');
 expect(content).toContain('(activate_nav_point_flag default gs_nav_viewer rescue_goal 1)');
 expect(content).toContain('(set gs_nav_members (players))');
 const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();
 const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();
 const build=editor.getByRole('button',{name:'Attach source & compile',exact:true});await revealPagedControl(build);await expect(build).toBeEnabled();await build.click();
 const authored=await page.evaluate(()=>{const m=(window as any).__sparkMock;return {draft:m.saved.scenarioScriptDraft.content,build:m.missionBuilds.at(-1)?.scriptAttachment.content};});
 expect(authored.build).toBe(authored.draft);
 expect(authored.draft.replaceAll('\r\n','\n')).toBe(content);
});
test('recovered campaign preparation reaches reviewed source history Save reopening and the pinned native build',async({page})=>{
 const form=await mockRecoveredMission(page),editor=page.locator('.native-script-attachment').filter({has:form});const read=form.getByRole('button',{name:'Read native mission source',exact:true}),prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});await revealPagedControl(read);await read.click();await revealPagedControl(prepare);await prepare.click();
 const text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toContainText('Spark recovered campaign mission v1');await expect(text).not.toContainText('gs_logic_ready');
 await page.keyboard.press('Control+z');await expect(text).toHaveCount(0);await page.keyboard.press('Control+y');await expect(text).toContainText('(ai_place guards)');
 const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.filename)).toBe('gs_mission.hsc');
 const earlyReview=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(earlyReview);await earlyReview.check();const earlyBuild=editor.getByRole('button',{name:'Attach source & compile',exact:true});await expect(earlyBuild).toBeEnabled();await page.getByRole('button',{name:'Close runtime details',exact:true}).click();const title=page.locator('.studio-mission-record').first().getByRole('textbox',{name:'Title',exact:true});await revealPagedControl(title);await title.fill('Arrive revised');await page.keyboard.press('Control+s');await openRecoveredMissionAction(page);await revealPagedControl(earlyBuild);await expect(earlyBuild).toBeDisabled();
 const activation=form.getByRole('combobox',{name:'Recovered mission activation',exact:true});await revealPagedControl(activation);await activation.selectOption('startup');await revealPagedControl(prepare);await prepare.click();await expect(text).toContainText('(wake gs_mission)');await revealPagedControl(save);await save.click();
 await page.getByRole('button',{name:'Close runtime details',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await openRecoveredMissionAction(page);await revealPagedControl(read);await read.click();await expect(activation).toHaveValue('startup');const savedBefore=await page.evaluate(()=>(window as any).__sparkMock.saved.scenarioScriptDraft);await revealPagedControl(prepare);await prepare.click();await revealPagedControl(save);await expect(save).toBeDisabled();expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft)).toEqual(savedBefore);
 const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();const build=editor.getByRole('button',{name:'Attach source & compile',exact:true});await expect(build).toBeEnabled();await build.click();const request=await page.evaluate(()=>(window as any).__sparkMock.missionBuilds.at(-1));expect(request.expectedTagIdentity).toBe('e'.repeat(64));expect(request.compileScripts).toBe(true);expect(request.scriptAttachment.content).toContain('(ai_place guards)');expect(request.scriptAttachment.content).not.toContain('gs_logic_ready');expect(request.scriptAttachment.content).toContain('Arrive revised');
});
test('recovered mission preparation refuses active or recipe-owned AI missing references and source-name collisions',async({page})=>{
 const form=await mockRecoveredMission(page),read=form.getByRole('button',{name:'Read native mission source',exact:true}),prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});
 for(const [flag,message]of [['active','script-created'],['protected','recipe-owned'],['missing','missing or ambiguous'],['collision','already belongs to another source module'],['stale','changed during mission preparation'],['handwritten','unchanged generated recovered mission']]){await page.evaluate(flag=>{const m=(window as any).__sparkMock;for(const key of Object.keys(m.missionFlags))m.missionFlags[key]=key===flag;m.missionReads=0;},flag);await revealPagedControl(read);await read.click();await revealPagedControl(prepare);await prepare.click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText(message);expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();}
});

for(const mode of ['shared','flags','objects','covenant','insertion','covenant-insertion'])test('recovered Black Echo uses native areas weapons and source ownership through the complete saved authoring workflow'+(mode==='flags'||mode==='objects'?' with independent squads':'')+(mode==='objects'?' and moving targets':mode==='covenant'?' with Covenant roles':mode.endsWith('insertion')?' with '+mode+' troop handoff':''),async({page},testInfo)=>{const scoped=mode==='flags'||mode==='objects',moving=mode==='objects',covenant=mode.startsWith('covenant'),insertion=mode.endsWith('insertion'),role=covenant?'spirit':'pelican';
 const areas=await mockRecoveredMission(page,true,async page=>{
 if(insertion||covenant){const options={faction:covenant?'covenant':'unsc',pilot:'pilot',pilotSeat:covenant?'c_dropship driver':'P-driver',outbound:'field_route',inbound:'hub_route',hub:covenant?'spirit_return':'extraction_return',field:covenant?'spirit_zone':'extraction_zone',createPilot:true,returnAfterInsertion:true,trackPlayerInsertion:covenant,...(insertion?{crew:[{group:covenant?'be_covenant':'be_marines',seat:covenant?'CD-passengerL01':'P-riderLF',create:true,releaseAtInsertion:true}]}:{})} satisfies Parameters<typeof exportHaloCeTransport>[0];const content=exportHaloCeTransport(options).content,wrongPad=exportHaloCeTransport({...options,field:'wrong_pad'}).content;await page.evaluate(({content,wrongPad,role})=>{const m=(window as any).__sparkMock;m.insertionController=content;m.wrongPadController=wrongPad;m.insertionRole=role;},{content,wrongPad,role});}
 await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke,p=m.projects.a.project,inspection=m.projects.a.inspection;inspection.header.version=609;inspection.header.scenarioType=0;p.source.cacheVersion=609;const soundPath='sound/dialog/marines/bisenti/conditional/combat2/groupcomm/advance';inspection.tags.push({...inspection.tags[0],id:8888,index:inspection.tags.length,class:'snd!',path:soundPath,fields:[],references:[]});m.radioRequests=[];
 p.audioPreview={schemaVersion:1,master:.5,muted:false,maxVoices:24,buses:Object.fromEntries(['ambience','music','effects','dialogue'].map(key=>[key,{gain:1,muted:false,solo:false}])),emitters:[{id:'20000000-0000-4000-8000-000000000042',name:'Bisenti advance',tagId:8888,sourceProjectId:'a',sourceSha256:p.source.sha256,pitchRange:0,permutation:0,event:'manual',bus:'dialogue',position:[0,0,0],gain:.75,pitch:1,loop:false,enabled:true,minDistance:1,maxDistance:30,rolloff:1,priority:1,cooldownMs:0,spatial:false}]};
 w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='prepare_native_asset_import'){m.radioRequests.push(structuredClone(args));return{id:'10000000-0000-4000-8000-000000000042',sourceProjectId:'a',sourceSha256:p.source.sha256,tagId:8888,tagClass:'snd!',tagPath:soundPath,nativePath:'gs_assets_10000000000040008000000000000042/'+soundPath,receiptSha256:'b'.repeat(64),fileCount:1};}return invoke(command,args);};
 });
 }),create=page.getByRole('button',{name:'Create Black Echo draft',exact:true}),connect=page.getByRole('button',{name:'Connect Forerunner Black Echo objectives',exact:true});

 await expect(create).toBeDisabled();await expect(connect).toBeDisabled();const directRead=page.getByRole('button',{name:'Read native Black Echo source',exact:true});await revealPagedControl(directRead);await directRead.click();const read=areas.getByRole('button',{name:'Read native scenario areas',exact:true});await expect(create).toBeEnabled();if(covenant){const roles=page.locator('details').filter({has:page.locator('summary').filter({hasText:/^Black Echo faction & encounters$/})});await revealPagedControl(roles.locator(':scope > summary'));await roles.locator(':scope > summary').click();await roles.getByRole('combobox',{name:'Black Echo Facility opponents',exact:true}).fill('my_defenders');await roles.getByRole('combobox',{name:'Black Echo faction',exact:true}).selectOption('covenant');await expect(roles.getByRole('combobox',{name:'Black Echo Facility opponents',exact:true})).toHaveValue('my_defenders');await roles.getByRole('combobox',{name:'Black Echo Facility opponents',exact:true}).fill('be_marines');await expect(roles.getByRole('combobox',{name:'Black Echo Rescue allies',exact:true})).toHaveValue('be_covenant');await roles.getByRole('combobox',{name:'Black Echo Rescue allies',exact:true}).fill('missing_allies');await create.click();await expect(page.locator('.creator-studio')).toContainText('missing or ambiguous: missing_allies');await expect(page.locator('.studio-mission-record')).toHaveCount(0);await roles.getByRole('combobox',{name:'Black Echo Rescue allies',exact:true}).fill('be_covenant');}await revealPagedControl(create);await create.click();await expect(page.locator('.studio-mission-record')).toHaveCount(7);
 await page.keyboard.press('Control+z');await expect(page.locator('.studio-mission-record')).toHaveCount(0);await page.keyboard.press('Control+y');await expect(page.locator('.studio-mission-record')).toHaveCount(7);await revealPagedControl(connect);await connect.click();await openMissionBeats(page);
 const decision=page.getByRole('combobox',{name:'Mission branch decision 5',exact:true});await revealPagedControl(decision);const remembered=await decision.inputValue();expect(remembered).toMatch(/^pickup:/);
 await decision.selectOption('independent');await decision.focus();await page.keyboard.press('Control+z');await expect(decision).toHaveValue(remembered);await page.keyboard.press('Control+y');await expect(decision).toHaveValue('independent');if(!scoped)await decision.selectOption(remembered);
 if(covenant){
  const trigger=page.getByRole('combobox',{name:'Mission trigger 1',exact:true});await revealPagedControl(trigger);await expect(trigger).toHaveValue('triggerVolume');
  const beat=page.locator('.studio-mission-record').first(),pad=beat.getByLabel('Scenario trigger-volume identifier',{exact:true});
  const arrival=beat.getByRole('combobox',{name:'Mission arrival source 1',exact:true});await expect(pad).toHaveValue('spirit_zone');await expect(arrival).toHaveValue('spirit');
  const squad=beat.getByRole('option',{name:'Forerunner squad 01',exact:true});await expect(squad).toHaveJSProperty('disabled',true);
  await arrival.selectOption('');await expect(squad).toHaveJSProperty('disabled',false);await arrival.focus();await page.keyboard.press('Control+z');await expect(arrival).toHaveValue('spirit');await page.keyboard.press('Control+y');await expect(arrival).toHaveValue('');await arrival.selectOption('spirit');
 }
 if(insertion){const source=page.getByRole('combobox',{name:'Rescue troop source 2',exact:true});await revealPagedControl(source);await source.selectOption(role);await source.focus();await page.keyboard.press('Control+z');await expect(source).toHaveValue('mission');await page.keyboard.press('Control+y');await expect(source).toHaveValue(role);}
 if(covenant){const team=page.getByRole('combobox',{name:'Mission encounter team 2',exact:true});await revealPagedControl(team);await expect(team).toHaveValue('covenant');await team.selectOption('source');await team.focus();await page.keyboard.press('Control+z');await expect(team).toHaveValue('covenant');await page.keyboard.press('Control+y');await expect(team).toHaveValue('source');await team.selectOption('covenant');}
 const first=page.locator('.studio-mission-record').first();const radio=first.locator('details').filter({has:page.locator('summary').filter({hasText:/^Radio \/ sound cue/})});await revealPagedControl(radio.locator(':scope > summary'));await radio.locator(':scope > summary').click();await radio.getByRole('combobox',{name:'Rehearsal sound 1',exact:true}).selectOption('20000000-0000-4000-8000-000000000042');const include=radio.getByRole('button',{name:'Include sound for objective 1',exact:true});await expect(include).toBeEnabled();await include.click();await expect(radio.getByRole('combobox',{name:'Mission sound 1',exact:true})).toHaveValue('10000000-0000-4000-8000-000000000042');await radio.getByRole('textbox',{name:'Radio caption 1',exact:true}).fill('Advance to the landing zone.');await radio.getByRole('textbox',{name:'Radio caption 1',exact:true}).press('Tab');await page.keyboard.press('Control+z');await page.keyboard.press('Control+y');await first.locator(':scope > summary').click();


 if(scoped){
  await page.evaluate(()=>{(window as any).__sparkMock.guidanceObjects=[{name:'be_technology',class:'weap',index:0,nameIndex:0,tagPath:'forerunner/be_native/technology',position:[58,-87.472,.1]},{name:'extraction_pelican',class:'vehi',index:0,nameIndex:4,tagPath:'forerunner/transport/pelican',position:[49,-87.472,.1]},{name:'extraction_spirit',class:'vehi',index:1,nameIndex:5,tagPath:'forerunner/transport/spirit',position:[65,-87.472,.1]}];(window as any).__sparkMock.guidanceFlags=[{index:0,name:'be_guidance_field',position:[58.5,-87.472,.1],facingRadians:[Math.PI/2,0]},{index:1,name:'be_guidance_hub',position:[49,-87.472,.1],facingRadians:[0,0]}];(window as any).__sparkMock.scopedTerminals=[1,2].map(number=>({terminal:{number,readiness:true}}));});
  await openMissionBeats(page);
  for(let index=0;index<7;index++){const record=page.locator('.studio-mission-record').nth(index),select=record.getByRole('combobox',{name:'Mission objective scope '+(index+1),exact:true});await revealPagedControl(select);await select.selectOption('1');await record.getByRole('checkbox',{name:'Allow shared native HUD and radio for this objective',exact:true}).check();}
  await revealPagedControl(decision);await decision.selectOption(remembered);
  const firstScope=page.getByRole('combobox',{name:'Mission objective scope 1',exact:true});await revealPagedControl(firstScope);await firstScope.selectOption('2');await expect(firstScope).toHaveValue('2');await firstScope.focus();await page.keyboard.press('Control+z');await expect(firstScope).toHaveValue('1');await page.keyboard.press('Control+y');await expect(firstScope).toHaveValue('2');await firstScope.selectOption('1');
  for(let index=7;index<9;index++){const add=page.getByRole('button',{name:'Add beat',exact:true});await revealPagedControl(add);await add.click();const row=page.locator('.studio-mission-record').nth(index);await row.getByRole('combobox',{name:'Mission objective scope '+(index+1),exact:true}).selectOption('2');await row.getByRole('combobox',{name:'Mission trigger '+(index+1),exact:true}).selectOption(index===7?'triggerVolume':'forerunnerExtractionSettled');if(index===7)await row.getByLabel('Scenario trigger-volume identifier',{exact:true}).fill('be_insert');}
 }
 if(mode==='flags'){
  const reset=page.getByRole('checkbox',{name:'Reset this squad’s objectives on confirmed deployment',exact:true}).first();
  await revealPagedControl(reset);await reset.check();await reset.focus();
  await page.keyboard.press('Control+z');await expect(reset).not.toBeChecked();
  await page.keyboard.press('Control+y');await expect(reset).toBeChecked();
 }
 if(scoped){const refresh=page.getByRole('button',{name:'Refresh native Black Echo source',exact:true});await revealPagedControl(refresh);await refresh.click();for(const index of [0,3,6,7]){const row=page.locator('.studio-mission-record').nth(index),section=row.locator('details').filter({has:page.locator('summary').filter({hasText:/^Objective waypoint/})});await revealPagedControl(section.locator(':scope > summary'));await section.locator(':scope > summary').click();await section.getByRole('checkbox',{name:'Show objective waypoint '+(index+1),exact:true}).check();await section.getByRole('combobox',{name:'Mission waypoint flag '+(index+1),exact:true}).selectOption(index===0||index===6?'be_guidance_hub':'be_guidance_field');await section.locator(':scope > summary').click();}}
 if(moving){for(const[index,name]of [[0,'extraction_pelican'],[3,'be_technology'],[7,'extraction_spirit']] as const){const row=page.locator('.studio-mission-record').nth(index),section=row.locator('details').filter({has:page.locator('summary').filter({hasText:/^Objective waypoint/})});await revealPagedControl(section.locator(':scope > summary'));await section.locator(':scope > summary').click();const kind=section.getByRole('combobox',{name:'Waypoint target type '+(index+1),exact:true});await kind.selectOption('object');const object=section.getByRole('combobox',{name:'Mission waypoint object '+(index+1),exact:true});await object.selectOption(name);if(index===0){await object.focus();await page.keyboard.press('Control+z');await page.keyboard.press('Control+z');await expect(kind).toHaveValue('flag');await page.keyboard.press('Control+y');await page.keyboard.press('Control+y');await expect(object).toHaveValue(name);}await section.locator(':scope > summary').click();}}
 const weapon=page.getByRole('combobox',{name:'Choose native technology weapon 4',exact:true});await revealPagedControl(weapon);await expect(weapon.getByRole('option',{name:/granted at start/})).toHaveJSProperty('disabled',true);await weapon.selectOption('forerunner/be_native/technology');await weapon.focus();await page.keyboard.press('ArrowDown');await expect(weapon).toHaveValue('forerunner/be_native/technology');const creation=page.getByRole('combobox',{name:'Create native technology 4',exact:true});await revealPagedControl(creation);await expect(creation.getByRole('option',{name:/already_placed/})).toHaveJSProperty('disabled',true);await creation.selectOption('be_technology');await page.locator('.studio-mission-record').nth(3).locator(':scope > summary').click();await page.keyboard.press('Control+z');await page.keyboard.press('Control+y');await openMissionBeats(page);await expect(creation).toHaveValue('be_technology');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[3]?.weaponPath)).toBe('forerunner/be_native/technology');const saved=await page.evaluate(()=>(window as any).__sparkMock.saved);if(insertion)expect(saved.studio.missions[1].transportInsertion).toBe(role);expect(saved.quickForge).toBeNull();expect(saved.studio.missions[6].trigger).toBe('forerunnerExtractionSettled');expect(saved.studio.missions[3].createWeaponObject).toBe('be_technology');expect(saved.studio.missions[4].conditionVisitDuring).toBe(saved.studio.missions[3].id);if(scoped){expect(saved.studio.missions[3].guidance).toEqual(moving?{object:'be_technology',height:1}:{flag:'be_guidance_field',height:1});expect(saved.studio.missions[6].guidance.flag).toBe('be_guidance_hub');}expect(saved.studio.missions[0].soundCue).toMatchObject({importId:'10000000-0000-4000-8000-000000000042',gain:.75,caption:'Advance to the landing zone.'});expect(saved.nativeAssetImports).toHaveLength(1);expect(await page.evaluate(()=>(window as any).__sparkMock.radioRequests)).toHaveLength(1);expect(saved.studio.missions[0].trigger).toBe(covenant?'triggerVolume':'deviceActivated');expect(saved.studio.missions[0].triggerRef).toBe(covenant?'spirit_zone':'extraction_deploy');if(covenant)expect(saved.studio.missions[0].transportInsertion).toBe('spirit');expect(saved.builds[0].id).toBe('mission-source');
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await revealPagedControl(areas.locator('> summary'));if(await areas.getAttribute('open')===null)await areas.locator('> summary').click();await revealPagedControl(read);await read.click();await revealPagedControl(weapon);await expect(weapon).toHaveValue('forerunner/be_native/technology');await expect(creation).toHaveValue('be_technology');if(insertion){const source=page.getByRole('combobox',{name:'Rescue troop source 2',exact:true});await revealPagedControl(source);await expect(source).toHaveValue(role);}
 await openRecoveredMissionAction(page);const form=page.locator('.native-recovered-mission-source');await revealPagedControl(form.getByRole('button',{name:'Read native mission source',exact:true}));await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await revealPagedControl(form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}));if(covenant){await page.evaluate(()=>{const m=(window as any).__sparkMock;m.goodController=m.insertionController;m.insertionController=m.wrongPadController;});await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText('exact field pad');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();await page.evaluate(()=>{const m=(window as any).__sparkMock;m.insertionController=m.goodController;});await form.getByRole('button',{name:'Read native mission source',exact:true}).click();}if(insertion){await page.evaluate(()=>(window as any).__sparkMock.insertionMissing=true);await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText('Build the matching generated');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();await page.evaluate(()=>{const m=(window as any).__sparkMock;m.insertionMissing=false;m.goodController=m.insertionController;m.insertionController=m.insertionController.replace('releaseAtInsertion', 'unexpectedRelease');});await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText('Crew needs a native group');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();await page.evaluate(()=>{const m=(window as any).__sparkMock;m.insertionController=m.goodController;});await form.getByRole('button',{name:'Read native mission source',exact:true}).click();}if(moving){const objects=await page.evaluate(()=>(window as any).__sparkMock.guidanceObjects);for(const duplicate of [false,true]){await page.evaluate(({objects,duplicate})=>{(window as any).__sparkMock.guidanceObjects=duplicate?[...objects,{...objects.find((o:any)=>o.name==='extraction_pelican'),name:'EXTRACTION_PELICAN'}]:objects.filter((o:any)=>o.name!=='extraction_pelican');},{objects,duplicate});await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText('waypoint object is missing or ambiguous');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();}await page.evaluate(objects=>(window as any).__sparkMock.guidanceObjects=objects,objects);await form.getByRole('button',{name:'Read native mission source',exact:true}).click();}if(scoped){await page.evaluate(()=>(window as any).__sparkMock.scopedTerminals[0].terminal.readiness=false);await form.getByRole('button',{name:'Read native mission source',exact:true}).click();await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();await expect(page.locator('.runtime-details-dialog:visible')).toContainText('readiness gate');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scenarioScriptDraft??null)).toBeNull();await page.evaluate(()=>(window as any).__sparkMock.scopedTerminals[0].terminal.readiness=true);await form.getByRole('button',{name:'Read native mission source',exact:true}).click();}await form.getByRole('button',{name:'Prepare recovered mission draft',exact:true}).click();const editor=page.locator('.native-script-attachment').filter({has:form}),text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toContainText(scoped?'forerunner_squad_01_complete':'forerunner_extraction_complete');await expect(text).toContainText('forerunner/be_native/technology');if(mode==='flags'){await expect(text).toContainText('(script continuous forerunner_squad_01_begin');await expect(text).toContainText('(script continuous forerunner_squad_01_aborted');await expect(text).not.toContainText('(script continuous forerunner_squad_02_begin');}if(insertion){await expect(text).toContainText('(sleep_until gs_'+role+'_insertion_complete 1)');await expect(text).not.toContainText('(ai_place '+(covenant?'be_covenant':'be_marines')+')');}else await expect(text).toContainText('(ai_place '+(covenant?'be_covenant':'be_marines')+')');if(covenant){await expect(text).toContainText('(ai_set_team be_covenant covenant)');await expect(text).toContainText('(ai_set_team be_marines human)');await expect(text).not.toContainText('(ai_allegiance');}await expect(text).toContainText('(object_create be_technology)');await expect(text).toContainText(scoped?'(if (volume_test_objects be_containment (forerunner_squad_01_players)) (set gs_sq01_visit_5 true))':'(if (volume_test_objects be_containment (players)) (set gs_visit_5 true))');await expect(text).toContainText(scoped?'(forerunner_squad_01_players)':covenant?'(sleep_until gs_spirit_player_arrived 1)':'(device_get_position extraction_deploy)');if(moving){await expect(text).toContainText('(global object gs_sq01_nav_previous none)');await expect(text).toContainText('(activate_nav_point_object default gs_sq01_nav_viewer gs_sq01_nav_target 1)');}if(scoped){await expect(text).toContainText('(script static void gs_sq01_nav_update');await expect(text).toContainText('(global unit gs_sq01_nav_viewer none)');await expect(text).not.toContainText('(unit viewer)');await expect(text).toContainText('forerunner_squad_02_complete');await expect(text).not.toContainText('(device_set_power extraction_activate');}expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.studio.missions[3].createWeaponObject)).toBe('be_technology');await expect(text).not.toContainText('gs_complete_4');await expect(text).not.toContainText('gs_complete_7');const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.filename)).toBe('gs_mission.hsc');const evidenceFs=await import('node:fs/promises');await evidenceFs.mkdir(testInfo.outputDir,{recursive:true});await evidenceFs.writeFile(testInfo.outputPath(insertion?(covenant?'covenant-insertion-studio.json':'insertion-studio.json'):moving?'object-studio.json':scoped?'scoped-studio.json':covenant?'covenant-studio.json':'studio.json'),JSON.stringify(saved.studio),{flag:'wx'});
});

async function mockNativePointReview(page:Page){await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;m.geometryCalls=[];m.geometryStale=false;m.geometryDeferred=false;
 w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
  if(command==='native_scenario_geometry'){m.geometryCalls.push(structuredClone(args));const result={...(args.controlMountTag?{controlMount:{tagPath:args.controlMountTag,offset:0.1,issue:null}}:{}),buildId:args.expectedBuildId,tagSha256:m.geometryStale?'f'.repeat(64):args.expectedTagSha256,outputSha256:'c'.repeat(64),points:args.points.map((point:number[],index:number)=>({point:point.map(Math.fround),bsps:[0],nearPartition:false,supports:Math.abs(point[2])<=0.5?[{bsp:0,z:0}]:[],...(args.groundDrop!==undefined?{ground:m.geometryWrongGround?[{bsp:0,z:point[2]+1}]:point[2]>=0&&point[2]<=args.groundDrop?[{bsp:0,z:m.geometryTerrainCorner&&index===25?0.75:0}]:[]}: {})})),...(args.groundDrop!==undefined?{groundDrop:args.groundDrop}:{})};
   if(args.commandRoute){
    const destinations=args.commandRoute.commands.flatMap((step:any,action:number)=>step.atom.startsWith('go_to')?[{point:step.point1,action}]:[]);
    let from:number|null=null;
    const legs=destinations.flatMap(({point,action}:any,index:number)=>{
     const prior=from;from=point;
     if(prior===null&&!args.routeOrigin)return[];
     const a=args.routeOrigin&&prior===null?args.routeOrigin:args.points[prior!],b=args.points[point];
     const crossing=m.geometryCrossing&&index===0?{bsp:0,fraction:.5,point:a.map((n:number,i:number)=>(Math.fround(n)+Math.fround(b[i]))/2)}:null;
     return [{action,from:prior,to:point,sharedBsps:[0],crossing}];
    });
    Object.assign(result,{route:{origin:args.routeOrigin?.map(Math.fround)??null,issue:null,legs}});
   }
   if(m.geometryDeferred){m.geometryDeferred=false;return new Promise(resolve=>m.finishGeometry=()=>resolve(result));}
   return result;}
  if(command==='native_tag_context'){const value=await invoke(command,args);value.scenarioStartSquads=[{encounter:0,squad:0,encounterName:'guards',name:'source_squad',normalCount:1,insaneCount:1,starts:[{index:0,position:[2,3,1],facingRadians:0,commandList:-1}]}];return value;}
  return invoke(command,args);
 };
});}

test('native BSP review separates collision space from surface anchors and rejects stale or late route results',async({page})=>{
 const form=await mockNativeCommandRoutes(page);await mockNativePointReview(page);const check=form.getByRole('button',{name:'Check route against compiled BSP',exact:true}),results=form.getByRole('list',{name:'Native BSP point results',exact:true});await revealPagedControl(check);await check.click();await expect(results).toContainText('No collision surface within ±0.5');await expect(results).toContainText('inside collision space');
 const select=results.getByRole('button',{name:'Point 0',exact:true});await select.click();const x=form.getByRole('spinbutton',{name:'Command point X',exact:true}),z=form.getByRole('spinbutton',{name:'Command point Z',exact:true});await expect(x).toBeFocused();await x.fill('1.123456789');await z.fill('0.25');await expect(results).toHaveCount(0);await revealPagedControl(check);await check.click();await expect(results).toContainText('surface BSP 0 at Z 0');expect(await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1).points[0])).toEqual([1.123456789,0,0.25]);
 await page.evaluate(()=>(window as any).__sparkMock.geometryDeferred=true);await check.click();await z.fill('0.125');await page.evaluate(()=>(window as any).__sparkMock.finishGeometry());await expect(results).toHaveCount(0);await revealPagedControl(check);await check.click();await expect(results).toContainText('surface BSP 0 at Z 0');await page.evaluate(()=>(window as any).__sparkMock.geometryStale=true);await check.click();await expect(form).toContainText('different native source or coordinate revision');await expect(results).toHaveCount(0);
 await revealPagedControl(form.getByRole('button',{name:'Preview command list',exact:true}));await form.getByRole('button',{name:'Preview command list',exact:true}).click();const operation=await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1));expect(operation.list.points[0]).toEqual([1.123456789,0,0.125]);expect(await page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points[0])).toEqual([0,0,1]);
});

test('native BSP flight review checks the supplied first leg and navigates native go-to destinations',async({page})=>{
 const form=await mockNativeCommandRoutes(page);await mockNativePointReview(page);
 await page.evaluate(()=>{
  const m=(window as any).__sparkMock,route=m.commandLists[0],move=route.commands[0];
  route.points.push([99,99,99]);
  route.commands=[{...move,point1:1}, {...move,atom:'pause',point1:-1}, {...move,atom:'go_to_and_face',point1:0,point2:2}];
  m.geometryCrossing=true;
 });
 await page.locator('.native-tag-operations:visible').getByRole('button',{name:'Refresh source',exact:true}).click();
 const check=form.getByRole('button',{name:'Check route against compiled BSP',exact:true});
 const legs=form.getByRole('list',{name:'Compiled BSP flight legs',exact:true});
 await revealPagedControl(check);await check.click();
 await expect(legs.getByRole('listitem')).toHaveCount(1);
 await expect(legs).toContainText('Point 1 → Point 0 · action 2');
 const start=form.getByText('First flight leg start',{exact:true});await revealPagedControl(start);await start.click();
 const mode=form.getByRole('combobox',{name:'Flight start',exact:true});await revealPagedControl(mode);await mode.selectOption('custom');
 await expect(check).toBeDisabled();
 for(const [axis,value] of [['X','-4'],['Y','0'],['Z','3']]){const input=form.getByRole('spinbutton',{name:'Flight start '+axis,exact:true});await revealPagedControl(input);await input.fill(value);}
 await revealPagedControl(check);await check.click();
 await expect(legs.getByRole('listitem')).toHaveCount(2);
 await expect(legs).toContainText('Start → Point 1 · action 0');
 await expect(legs).toContainText('Surface crossing in BSP 0 at 0, 0, 2.5 (50% along leg).');
 await expect(legs).toContainText('No interior centerline crossing detected.');
 const destination=legs.getByRole('button',{name:'Edit destination point 1',exact:true});await revealPagedControl(destination);await destination.focus();await page.keyboard.press('Enter');
 const x=form.getByRole('spinbutton',{name:'Command point X',exact:true});
 await expect(x).toHaveValue('4');await expect(x).toBeFocused();await x.fill('6');
 await expect(legs).toHaveCount(0);
 await revealPagedControl(check);await check.click();
 await expect(legs).toContainText('Surface crossing in BSP 0 at 1, 0, 2.5 (50% along leg).');
 const requests=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls);
 expect(requests.at(-1).routeOrigin).toEqual([-4,0,3]);
 expect(requests.at(-1).commandRoute.commands[2]).toMatchObject({point1:0,point2:2});
 const terrain=form.getByText("Landing terrain at selected point",{exact:true});await revealPagedControl(terrain);await terrain.click();
 const survey=form.getByRole("button",{name:"Check landing footprint",exact:true});await revealPagedControl(survey);await survey.click();
 const result=form.getByLabel("Landing footprint results",{exact:true});
 await expect(result).toContainText("BSP 0 · Height range 0.000 units · Estimated surface up.k 1.0000");
 const probes=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1));
 expect(probes.points).toHaveLength(25);expect(probes.groundDrop).toBe(16);
 const half=form.getByRole("spinbutton",{name:"Footprint half-width",exact:true});await revealPagedControl(half);await half.fill("2.5");await half.press("Tab");
 await expect(result).toHaveCount(0);
 const compare=form.getByRole("checkbox",{name:"Compare another heading",exact:true});
 await revealPagedControl(compare);await compare.check();
 await revealPagedControl(survey);await survey.click();
 await expect(result).toContainText("Heading 0°");
 await expect(result).toContainText("Heading 90°");
 const compared=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1).points);
 expect(compared).toHaveLength(50);
 const [cx,cy,cz]=compared[12];
 expect(compared[37]).toEqual([cx,cy,cz]);
 expect(compared[0][0]).toBeCloseTo(cx-1.5);
 expect(compared[0][1]).toBeCloseTo(cy-2.5);
 expect(compared[25][0]).toBeCloseTo(cx+2.5);
 expect(compared[25][1]).toBeCloseTo(cy-1.5);
 const useObserved=form.getByRole("checkbox",{name:"Use observed touchdown coordinates",exact:true});
 await revealPagedControl(useObserved);await useObserved.check();
 await expect(result).toHaveCount(0);
 await expect(survey).toBeDisabled();
 for(const [i,axis] of ['X','Y','Z'].entries()){
  const field=form.getByRole('spinbutton',{name:'Observed touchdown '+axis,exact:true});
  await revealPagedControl(field);await field.fill(['79.221','-122.37','1.505'][i]);
 }
 await page.evaluate(()=>(window as any).__sparkMock.geometryTerrainCorner=true);
 await revealPagedControl(survey);await survey.click();
 await expect(result).toContainText("Center 79.221 / -122.37 / 1.505");
 const comparison=result.getByText(/BSP 0 · Height range 0.750 units/);
 await expect(comparison).toContainText("Estimated surface up.k 1.0000 at center");
 await expect(comparison).toContainText("Steepest sampled patch up.k "+(1/Math.hypot(1,1,0.6)).toFixed(4));
 const observed=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1).points);
 expect(observed[12]).toEqual([cx,cy,cz]);
 expect(observed[37]).toEqual([79.221,-122.37,2.505]);
 const pelican=form.getByRole("button",{name:"Use Pelican hull (10.2 × 7.6)",exact:true});
 await revealPagedControl(pelican);await pelican.click();
 await expect(result).toHaveCount(0);
 await expect(form.getByRole("spinbutton",{name:"Footprint half-length",exact:true})).toHaveValue("5.1");
 await expect(half).toHaveValue("3.8");
 await revealPagedControl(survey);await survey.click();
 const hull=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1).points);
 expect(hull[0][0]).toBeCloseTo(cx-5.1);
 expect(hull[0][1]).toBeCloseTo(cy-3.8);
 await page.evaluate(()=>(window as any).__sparkMock.commandProtected=[0]);
 await page.locator('.native-tag-operations:visible').getByRole('button',{name:'Refresh source',exact:true}).click();
 await expect(form).toContainText('recipe-owned AI group');
 await revealPagedControl(check);await check.click();
 await expect(legs).toBeVisible();
 await expect(legs.getByRole('button',{name:/Edit destination point/})).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews)).toEqual([]);
});
test('native AI starting-position review uses the same compiled BSP query without writing a tag',async({page})=>{
 await mockNativeCommandRoutes(page);await mockNativePointReview(page);const native=page.locator('.native-tag-operations:visible');await native.getByRole('button',{name:'Refresh source',exact:true}).click();const form=page.locator('.native-ai-starts');await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();const check=form.getByRole('button',{name:'Check AI start against compiled BSP',exact:true}),results=form.getByRole('list',{name:'Native BSP point results',exact:true});await revealPagedControl(check);await check.click();await expect(results).toContainText('No collision surface within ±0.5');const z=form.getByRole('spinbutton',{name:'AI start Z',exact:true});await revealPagedControl(z);await z.fill('0.125');await expect(results).toHaveCount(0);await revealPagedControl(check);await check.click();await expect(results).toContainText('surface BSP 0 at Z 0');const request=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls.at(-1));expect(request.expectedBuildId).toBe('command-source');expect(request.expectedTagSha256).toBe('a'.repeat(64));expect(request.points).toEqual([[2,3,0.125]]);expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews)).toEqual([]);
 const preview=form.getByRole('button',{name:'Preview AI starting position',exact:true});await revealPagedControl(preview);await preview.click();expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1))).toMatchObject({kind:'encounterStartPosition',encounterName:'guards',position:[2,3,0.125],sourceSha256:'a'.repeat(64)});
});


test('recovered mission composes a reviewed original controller through history Save reopening and native revision controls',async({page})=>{
 const form=await mockRecoveredMission(page);await page.evaluate(async()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;
  m.originalMission='; Creator source notice stays.\r\n(global boolean preserved_flag false)\r\n(script static void shared_helper (sleep 1))\r\n(script startup original (ai_place guards))\r\n';m.originalMissionSha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m.originalMission)))].map(n=>n.toString(16).padStart(2,'0')).join('');
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{if(command==='working_script_sources'){const value=await invoke(command,args);value.modules=m.originalMissing?[]:[{filename:'original.hsc',sha256:m.originalMissionSha,bytes:m.originalMission.length,unavailable:null}];value.cameraReview.scriptNames=['original','shared_helper'];return value;}if(command==='working_script_source')return{selection:{projectId:'a',buildId:'mission-source',tagsDirectory:'owned/tags',projectFingerprint:'c'.repeat(64),sourceSha256:'d'.repeat(64),modules:[]},script:{filename:'original.hsc',sha256:m.originalMissionSha,content:m.originalMission}};return invoke(command,args);};
 });
 const read=form.getByRole('button',{name:'Read native mission source',exact:true}),prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});await revealPagedControl(read);await read.click();const destination=form.getByRole('combobox',{name:'Mission source destination',exact:true});await revealPagedControl(destination);await destination.selectOption('original.hsc');await expect(prepare).toBeDisabled();const original=form.getByRole('button',{name:'Read original mission module',exact:true});await revealPagedControl(original);await original.click();const inspect=form.getByText('Inspect original module source',{exact:true});await revealPagedControl(inspect);await inspect.click();await expect(form.getByRole('textbox',{name:'Original mission module source',exact:true})).toHaveValue(await page.evaluate(()=>(window as any).__sparkMock.originalMission.replaceAll('\r\n','\n')));await inspect.click();const retire=form.getByRole('checkbox',{name:'Retire startup body · original',exact:true});await revealPagedControl(retire);await retire.check();const confirm=form.getByRole('checkbox',{name:'Confirm original mission ownership',exact:true});await expect(prepare).toBeDisabled();await revealPagedControl(confirm);await confirm.check();await revealPagedControl(prepare);await prepare.click();const editor=page.locator('.native-script-attachment').filter({has:form}),text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toContainText('(script startup original\n  (sleep -1)');await expect(text).toContainText('(script static void shared_helper (sleep 1))');await expect(text).toContainText('; Creator source notice stays.');await expect(text).toContainText('(ai_place guards)');
 await page.keyboard.press('Control+z');await expect(text).toHaveCount(0);await page.keyboard.press('Control+y');await expect(text).toContainText('Spark retained module body v1');const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scenarioScriptDraft?.filename)).toBe('original.hsc');
 await page.getByRole('button',{name:'Close runtime details',exact:true}).click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await openRecoveredMissionAction(page);await revealPagedControl(read);await read.click();await revealPagedControl(destination);await expect(destination).toHaveValue('original.hsc');await revealPagedControl(original);await original.click();await revealPagedControl(retire);await retire.check();await revealPagedControl(confirm);await confirm.check();await revealPagedControl(prepare);await prepare.click();await revealPagedControl(save);await expect(save).toBeDisabled();expect(await page.evaluate(()=>{const m=(window as any).__sparkMock;return m.projects.a.project.scenarioScriptDraft.content===m.saved.scenarioScriptDraft.content;})).toBe(true);const reviewed=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(reviewed);await reviewed.check();const build=editor.getByRole('button',{name:'Build reviewed script revision',exact:true});await revealPagedControl(build);await expect(build).toBeEnabled();await build.click();const request=await page.evaluate(()=>(window as any).__sparkMock.missionBuilds.at(-1));expect(request.scriptAttachment.filename).toBe('original.hsc');expect(request.scriptAttachment.replacesSha256).toBe(await page.evaluate(()=>(window as any).__sparkMock.originalMissionSha));expect(request.expectedTagIdentity).toBe('e'.repeat(64));expect(request.scriptAttachment.content).toContain('(global boolean preserved_flag false)');expect(await page.evaluate(()=>(window as any).__sparkMock.originalMission)).toContain('(script startup original (ai_place guards))');
 await page.evaluate(async()=>{const m=(window as any).__sparkMock;m.originalMission=m.missionBuilds.at(-1).scriptAttachment.content;m.originalMissionSha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m.originalMission)))].map(n=>n.toString(16).padStart(2,'0')).join('');});await chooseTool(page,'Creator Studio');await openMissionBeats(page);await openRecoveredMissionAction(page);await revealPagedControl(read);await read.click();await revealPagedControl(original);await original.click();await expect(retire).toBeChecked();await expect(retire).toBeDisabled();await expect(form).toContainText('changing retired controllers or callback ownership requires the manual source editor');await page.evaluate(()=>(window as any).__sparkMock.originalMissing=true);await revealPagedControl(read);await read.click();await expect(destination.getByRole('option',{name:'Missing selected module · original.hsc',exact:true})).toHaveJSProperty('selected',true);await expect(original).toBeDisabled();await expect(prepare).toBeDisabled();await expect(form).toContainText('choose an available module or the new-module workflow');

});


// Synthetic desktop IPC checks authoring/revision controls, not native gameplay.
async function mockNativeHubSource(page:Page){
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;m.factionSha='a'.repeat(64);m.factionPreviews=[];m.factionKits=[];m.hubDevices=[];m.hubReceipts={};m.projects.a.project.builds=[{id:'faction-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic source'}];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:0,class:'scnr',path:'levels/test'}];
   if(command==='native_tag_context')return{projectId:args.projectId,buildId:'faction-source',tag:'levels/test.scenario',class:'scnr',sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:m.factionSha,canEdit:false,canRepair:false,history:[],canAppendFactionKits:true,scenarioDevices:m.hubDevices,factionKits:m.factionKits,bipedSources:[...new Set(['characters/grunt/grunt','characters/elite/elite',...m.factionKits.flatMap((row:any)=>row.body?[row.body.bipedTagPath]:[])])],controlSources:['levels/b40/devices/holo control/b40_holo control'],weaponSources:['weapons/assault rifle/assault rifle','weapons/plasma pistol/plasma pistol']};
   if(command==='native_operation_preview'){if(args.operation.sourceSha256!==m.factionSha)throw Error('Source changed');m.factionPreviews.push(structuredClone(args.operation));const id='faction-preview-'+m.factionPreviews.length,after=String.fromCharCode(97+m.factionPreviews.length).repeat(64);m.hubReceipts[id]={operation:structuredClone(args.operation),before:m.factionSha,after,devices:structuredClone(m.hubDevices),kits:structuredClone(m.factionKits)};return{id,tag:'levels/test.scenario',toolId:'synthetic-writer',beforeSha256:m.factionSha,afterSha256:after,changedBytes:200,fieldChanges:[{before:'Original controls and profiles',after:args.operation.kind==='factionBody'?'Bind dormant faction biped':'Append paired faction terminals and equipment profiles'}],detail:'Synthetic contract only',currentState:'before'};}
   if(command==='native_operation_accept'){const receipt=m.hubReceipts[args.operationId];m.factionSha=args.restore?receipt.before:receipt.after;if(receipt.operation.kind==='factionService'){const service=receipt.operation.service;m.hubDevices=args.restore?structuredClone(receipt.devices):[...receipt.devices,{class:'ctrl',index:receipt.devices.length,nameIndex:receipt.devices.length,name:'extraction_'+service.faction+'_'+service.service,tagPath:service.controlTagPath,position:service.position,rotationRadians:service.rotationRadians}];}if(receipt.operation.kind==='squadTerminals')m.hubDevices=args.restore?structuredClone(receipt.devices):[...receipt.devices,...receipt.operation.terminals.map((terminal:any,index:number)=>({class:'ctrl',index:receipt.devices.length+index,nameIndex:receipt.devices.length+index,name:'extraction_squad_'+String(terminal.number).padStart(2,'0'),tagPath:terminal.controlTagPath,position:terminal.position,rotationRadians:terminal.rotationRadians}))];if(args.restore)m.factionKits=structuredClone(receipt.kits);else if(receipt.operation.kind==='factionKits')m.factionKits=receipt.operation.replaceExistingProfiles?m.factionKits.map((row:any)=>({...row,kit:receipt.operation.kits.find((kit:any)=>kit.faction===row.kit.faction)??row.kit})):[...receipt.kits,...receipt.operation.kits.map((kit:any)=>({kit}))];else if(receipt.operation.kind==='factionBody')m.factionKits=m.factionKits.map((row:any)=>row.kit.faction===receipt.operation.body.faction?{...row,body:{index:4,nameIndex:16,position:row.kit.position,...row.body,...receipt.operation.body,bipedTagPath:receipt.operation.body.bipedTagPath+(receipt.operation.body.usePlayerPhysics?'_gs_player_'+row.kit.faction:''),firstPersonArms:receipt.operation.body.includeFirstPersonArms??false}}:row);return{operationId:args.operationId,revisionId:'faction-revision',tagsDirectory:'owned/tags',files:1,restored:args.restore,detail:'Synthetic source revision'};}
   return invoke(command,args);
  };
 });
}
test('revise an existing faction kit without replacing its body or terminal',async({page})=>{
 await mockNativeHubSource(page);
 await page.evaluate(()=>{
  const mock=(window as any).__sparkMock;
  mock.factionKits=[{kit:{faction:'unsc',controlTagPath:'levels/b40/devices/holo control/b40_holo control',position:[49,-87,1],rotationRadians:[0,0,0],
   profile:{primaryWeapon:'weapons/assault rifle/assault rifle',primaryLoaded:30,primaryReserved:90,secondaryWeapon:'weapons/plasma pistol/plasma pistol',
    secondaryLoaded:5,secondaryReserved:10,health:0,shields:0,fragmentationGrenades:1,plasmaGrenades:0}},
    body:{bipedTagPath:'characters/elite/elite',permutation:4}}];
 });
 await openFixture(page);await chooseTool(page,'AI & scenario');
 const native=page.locator('.scenario-page .native-tag-operations');
 if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}
 const form=native.locator('.native-faction-kits');
 await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();
 const preview=form.getByRole('button',{name:'Preview faction equipment changes',exact:true});
 await expect(preview).toBeDisabled();
 const ammo=form.getByRole('spinbutton',{name:'Faction primary reserve',exact:true});
 await revealPagedControl(ammo);await ammo.fill('144');
 const secondary=form.getByLabel('Faction secondary weapon',{exact:true});
 await revealPagedControl(secondary);await secondary.clear();
 await expect(form.getByRole('spinbutton',{name:'Faction secondary loaded',exact:true})).toHaveValue('0');
 await revealPagedControl(preview);await preview.click();
 const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});
 const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});
 await revealPagedControl(accept);await accept.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.factionKits[0])).toMatchObject({
  body:{bipedTagPath:'characters/elite/elite',permutation:4},kit:{position:[49,-87,1],profile:{primaryReserved:144,secondaryWeapon:null,secondaryLoaded:0,secondaryReserved:0}}
 });
 await expect(preview).toBeDisabled();
 await revealPagedControl(restore);await restore.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.factionKits[0].kit.profile.secondaryLoaded)).toBe(5);
});

test('native faction kits and bodies preserve reviewed profiles, poses and source restoration',async({page},testInfo)=>{
 await mockNativeHubSource(page);await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations');if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}
 const form=native.locator('.native-faction-kits');await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();const preview=form.getByRole('button',{name:'Preview faction terminals & kits',exact:true});await expect(preview).toBeDisabled();
 for(const role of ['unsc','covenant']){await form.getByRole('combobox',{name:'Faction kit',exact:true}).selectOption(role);if(role==='covenant')await form.getByRole('checkbox',{name:'Include Covenant terminal and kit',exact:true}).check();for(const[axis,value]of [['X',role==='unsc'?'49':'50'],['Y','-87.472'],['Z','0.1'],['yaw','90']]){const input=form.getByRole('spinbutton',{name:'Faction terminal '+axis,exact:true});await revealPagedControl(input);await input.fill(value);}}
 await revealPagedControl(preview);await preview.click();await expect(native.getByRole('region',{name:'Native edit preview'})).toContainText('paired faction terminals');
 const request=await page.evaluate(()=>(window as any).__sparkMock.factionPreviews.at(-1));expect(request.kind).toBe('factionKits');expect(request.kits).toHaveLength(2);expect(request.kits[0]).toMatchObject({faction:'unsc',position:[49,-87.472,.1],profile:{health:0,shields:0,primaryLoaded:60,primaryReserved:180,fragmentationGrenades:1}});expect(request.kits[1]).toMatchObject({faction:'covenant',position:[50,-87.472,.1],profile:{health:0,shields:0,plasmaGrenades:1}});expect(request.kits[1].rotationRadians[0]).toBeCloseTo(Math.PI/2,8);
 await (await import('node:fs/promises')).writeFile(testInfo.outputPath('faction-kits.json'),JSON.stringify(request));
 const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await expect(restore).toBeEnabled();await restore.click();await expect(accept).toBeEnabled();await expect(form.getByRole('spinbutton',{name:'Faction terminal X',exact:true})).toHaveValue('50');await accept.click();await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.factionSha)).toBe('b'.repeat(64));
 if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}
 await native.getByRole('button',{name:'Refresh source',exact:true}).click();
 const bodies=native.locator('.native-faction-bodies');await revealPagedControl(bodies.locator('> summary'));await bodies.locator('> summary').click();
 const faction=bodies.getByRole('combobox',{name:'Faction body kit',exact:true});await expect(faction).toHaveValue('covenant');
 const previewBody=bodies.getByRole('button',{name:'Preview faction player body',exact:true});
 const biped=bodies.getByRole('combobox',{name:'Faction native biped',exact:true});await revealPagedControl(biped);await expect(biped).toHaveValue('characters/elite/elite');await expect(previewBody).toBeEnabled();await biped.selectOption('characters/grunt/grunt');
 const permutation=bodies.getByRole('spinbutton',{name:'Faction body permutation',exact:true});await revealPagedControl(permutation);await permutation.fill('2');
 await revealPagedControl(previewBody);await previewBody.click();await expect(native.getByRole('region',{name:'Native edit preview'})).toContainText('dormant faction biped');
 expect(await page.evaluate(()=>(window as any).__sparkMock.factionPreviews.at(-1))).toEqual({kind:'factionBody',sourceSha256:'b'.repeat(64),body:{faction:'covenant',bipedTagPath:'characters/grunt/grunt',permutation:2}});
 await revealPagedControl(accept);await accept.click();await expect(bodies).toContainText('characters/grunt/grunt · permutation 2');
 const rebind=bodies.getByRole('button',{name:'Preview faction body rebind',exact:true});await expect(rebind).toBeDisabled();
 await revealPagedControl(biped);await biped.selectOption('characters/elite/elite');await revealPagedControl(permutation);await permutation.fill('-1');
 const arms=bodies.getByRole('checkbox',{name:'Include authored first-person arms',exact:true});
 await revealPagedControl(arms);await arms.check();await expect(bodies).toContainText('characters/elite/elite_fp.gbxmodel');
 await revealPagedControl(rebind);await rebind.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.factionPreviews.at(-1))).toEqual({kind:'factionBody',sourceSha256:'c'.repeat(64),replaceExisting:true,body:{faction:'covenant',bipedTagPath:'characters/elite/elite',permutation:-1,includeFirstPersonArms:true}});
 await revealPagedControl(accept);await accept.click();await expect(bodies).toContainText('characters/elite/elite · permutation -1');await expect(bodies).toContainText('First-person arms included');await expect(rebind).toBeDisabled();
 const binding=await page.evaluate(()=>(window as any).__sparkMock.factionKits.find((row:any)=>row.kit.faction==='covenant').body);expect(binding).toMatchObject({index:4,nameIndex:16,position:[50,-87.472,.1]});
 await revealPagedControl(restore);await restore.click();await expect(bodies).toContainText('characters/grunt/grunt · permutation 2');await expect(biped).toHaveValue('characters/grunt/grunt');await expect(rebind).toBeDisabled();
 await revealPagedControl(biped);await biped.selectOption('characters/elite/elite');
 const physics=bodies.getByRole('checkbox',{name:'Enable player physics on a separate copy',exact:true});
 await revealPagedControl(physics);await physics.check();
 await revealPagedControl(rebind);await rebind.click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.factionPreviews.at(-1))).toMatchObject({
  kind:'factionBody',replaceExisting:true,body:{faction:'covenant',bipedTagPath:'characters/elite/elite',usePlayerPhysics:true}
 });
 await revealPagedControl(accept);await accept.click();
 await expect(bodies).toContainText('characters/elite/elite_gs_player_covenant');
 await expect(bodies).toContainText('Using a dedicated player physics copy.');
 await revealPagedControl(restore);await restore.click();
 await expect(bodies).toContainText('characters/grunt/grunt · permutation 2');
});


test('verified MegaWorld hubs enable faction kits while squad authoring stays solo scoped',async({page})=>{
 await mockNativeHubSource(page);
 await page.evaluate(()=>{
  const w=window as any,original=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   const result=await original(command,args);
   return command==='native_tag_context'?{...result,sourceTarget:'mcc-cea',regionalFactionSource:true,canAppendSquadTerminals:false}:result;
  };
 });
 await openFixture(page);await chooseTool(page,'AI & scenario');
 const panel=page.locator('.scenario-page .native-tag-operations');
 if(await panel.getAttribute('open')===null){await revealPagedControl(panel.locator(':scope > summary'));await panel.locator(':scope > summary').click();}
 const kits=panel.locator('.native-faction-kits');
 await revealPagedControl(kits.locator('> summary'));await kits.locator('> summary').click();
 await expect(kits).toContainText('inside that faction’s named hub');
 await expect(kits.getByRole('combobox',{name:'Faction kit',exact:true})).toBeEnabled();
 const services=panel.locator('.native-faction-services');
 await revealPagedControl(services.locator('> summary'));await services.locator('> summary').click();
 await expect(services.getByRole('combobox',{name:'Service faction'})).toBeDisabled();
 await page.evaluate(()=>{
  const mock=(window as any).__sparkMock;
  mock.factionKits=['unsc','covenant'].map(faction=>({kit:{faction,controlTagPath:'levels/b40/devices/holo control/b40_holo control',position:[49,-87,1],rotationRadians:[0,0,0],
   profile:{primaryWeapon:'weapons/plasma pistol/plasma pistol',primaryLoaded:0,primaryReserved:0,secondaryWeapon:null,secondaryLoaded:0,secondaryReserved:0,health:0,shields:0,fragmentationGrenades:0,plasmaGrenades:1}},
   body:{bipedTagPath:'characters/elite/elite_gs_player_'+faction,permutation:0,index:4,nameIndex:16,position:[49,-87,1]}}));
 });
 const refresh=panel.getByRole('button',{name:'Refresh source',exact:true});
 await revealPagedControl(refresh);await refresh.click();
 if(await services.getAttribute('open')===null){await revealPagedControl(services.locator('> summary'));await services.locator('> summary').click();}
 const faction=services.getByRole('combobox',{name:'Service faction'});
 await expect(faction).toBeEnabled();await revealPagedControl(faction);await faction.selectOption('covenant');
 const action=services.getByRole('combobox',{name:'Service action'});
 await revealPagedControl(action);await action.selectOption('loadout');
 const preview=services.getByRole('button',{name:'Preview faction service'});
 await expect(preview).toBeDisabled();
 for(const [field,value] of [['Service X','1318.125'],['Service Y','572.5'],['Service Z','-12.8'],['Service yaw · degrees','90']]){
  const valueInput=services.getByRole('spinbutton',{name:field,exact:true});await revealPagedControl(valueInput);await valueInput.fill(value);
 }
 await revealPagedControl(preview);await preview.click();
 expect(await page.evaluate(()=>(window as any).__sparkMock.factionPreviews.at(-1))).toEqual({
  kind:'factionService',sourceSha256:'a'.repeat(64),service:{faction:'covenant',service:'loadout',
   controlTagPath:'levels/b40/devices/holo control/b40_holo control',position:[1318.125,572.5,-12.8],rotationRadians:[Math.PI/2,0,0]}
 });
 const accept=panel.getByRole('button',{name:'Accept as new source revision',exact:true});
 await revealPagedControl(accept);await accept.click();
 await expect(services).toContainText('extraction_covenant_loadout is already placed');
 const restore=panel.getByRole('button',{name:'Restore before-edit tag',exact:true});
 await revealPagedControl(restore);await restore.click();
 await expect(preview).toBeVisible();
 const squad=panel.locator('.native-squad-terminals');
 await revealPagedControl(squad.locator('> summary'));await squad.locator('> summary').click();
 await expect(squad.getByRole('spinbutton',{name:'Squad terminal number',exact:true})).toBeDisabled();
});


// Native source revision mock; actual native append/compile is checked separately.
test('append native camera points from empty source through review restore and exact pose controls',async({page},testInfo)=>{
 await mockDesktop(page);await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;m.cameraSha='a'.repeat(64);m.appendCameras=[];m.cameraPreviews=[];m.cameraReceipts={};m.projects.a.project.builds=[{id:'camera-source',timestamp:'',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'c'.repeat(64),message:'Synthetic source'}];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:0,class:'scnr',path:'levels/test'}];
   if(command==='native_tag_context')return{projectId:args.projectId,buildId:'camera-source',tag:'levels/test.scenario',class:'scnr',sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:m.cameraSha,canEdit:false,canRepair:false,history:[],scenarioCameras:m.appendCameras};
   if(command==='native_operation_preview'){m.cameraPreviews.push(structuredClone(args.operation));const id='camera-'+m.cameraPreviews.length,after=(m.cameraPreviews.length===1?'b':'c').repeat(64);m.cameraReceipts[id]={operation:args.operation,before:m.cameraSha,after,points:structuredClone(m.appendCameras)};return{id,tag:'levels/test.scenario',toolId:'synthetic-writer',beforeSha256:m.cameraSha,afterSha256:after,changedBytes:104,fieldChanges:[{before:'Original native camera inventory',after:'Append one native camera'}],detail:'Synthetic authoring contract only',currentState:'before'};}
   if(command==='native_operation_accept'){const receipt=m.cameraReceipts[args.operationId];m.appendCameras=args.restore?structuredClone(receipt.points):[...receipt.points,structuredClone(receipt.operation.point)];m.cameraSha=args.restore?receipt.before:receipt.after;return{operationId:args.operationId,revisionId:'camera-revision',tagsDirectory:'owned/tags',files:1,restored:args.restore,detail:'Synthetic native source revision'};}
   return invoke(command,args);
  };
 });await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations');if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}const form=native.locator('.native-cutscene-cameras');await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();
 for(const[index,name,x,z]of [[0,'tf_insertion','-8','2'],[1,'tf_departure','-10','4']] as const){const add=form.getByRole('button',{name:'Add native camera point',exact:true});await revealPagedControl(add);await add.click();await form.getByRole('textbox',{name:'New native camera name',exact:true}).fill(name);for(const[axis,value]of [['X',x],['Y','0'],['Z',z]])await form.getByRole('spinbutton',{name:'Cutscene camera '+axis,exact:true}).fill(value);await form.getByRole('spinbutton',{name:'Cutscene camera FOV',exact:true}).fill('60');const preview=form.getByRole('button',{name:'Preview native camera edit',exact:true});await revealPagedControl(preview);await preview.click();const request=await page.evaluate(()=>(window as any).__sparkMock.cameraPreviews.at(-1));expect(request).toMatchObject({kind:'cutsceneCamera',append:true,point:{index,name,position:[Number(x),0,Number(z)]}});const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();if(index===0){const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await restore.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.appendCameras.length)).toBe(0);await accept.click();}await expect(form.getByRole('combobox',{name:'Native cutscene camera',exact:true})).toHaveValue(String(index));}
 const requests=await page.evaluate(()=>(window as any).__sparkMock.cameraPreviews);await (await import('node:fs/promises')).writeFile(testInfo.outputPath('camera-operations.json'),JSON.stringify(requests));await page.keyboard.press('Control+s');await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.appendCameras.map((p:any)=>p.name))).toEqual(['tf_insertion','tf_departure']);
});


test('Forerunner capability inspection displays native requirements without granting gameplay and invalidates moved profiles',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await mockDesktop(page);await page.evaluate(async()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,[base]=await invoke('runtime_report'),profile={id:'native-companion',runtimeId:'openCe',root:'D:/SyntheticForerunner',executable:'D:/SyntheticForerunner/halo.exe',dataRoot:'D:/SyntheticLibrary',version:null,networkVersion:null},sha='30a989a048022bf08c32e2fb683f65395c9285f92df8d8eef3f369700fbb7169';
  w.__companionQueries=[];w.__companionReviews=[];w.__companionProfile=profile;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='runtime_report')return[base,{...base,id:'openCe',name:'OpenCE',installation:{...profile,registrationId:profile.id,validation:'pass',identity:'userDeclared',executableSha256:sha,diagnostics:[]}}];
   if(command==='list_runtime_registrations')return[structuredClone(profile)];
   if(command==='activate_runtime_registration'){if(w.__refuseCompanionActivation)throw Error('Reviewed executable changed; inspect and review the replacement');return[];}
   if(command==='register_runtime'){w.__companionReviews.push(structuredClone(args.registration));if(w.__companionReviewFailure)throw Error('Executable changed during review; saved profile retained');Object.assign(profile,args.registration);for(const key of ['root','executable','dataRoot'])if(profile[key as keyof typeof profile]){const value=String(profile[key as keyof typeof profile]);(profile as any)[key]=value.startsWith('\\\\?\\')?value:'\\\\?\\'+value.replaceAll('/','\\');}return[base,{...base,id:'openCe',name:'OpenCE',installation:{...profile,registrationId:profile.id,validation:'pass',identity:'userDeclared',executableSha256:sha,diagnostics:[]}}];}
   if(command==='inspect_runtime_registration')return{...args.registration,registrationId:profile.id,validation:'pass',identity:'userDeclared',executableSha256:sha,executableSha256:sha,diagnostics:[]};
   if(command==='inspect_runtime_launch')return{profileInterface:'forerunner',executableSha256:sha};
   if(command==='inspect_companion_runtime'){w.__companionQueries.push(args);return{registrationId:profile.id,executableSha256:sha,capabilitiesSha256:'f'.repeat(64),dependencySha256:'d'.repeat(64),reviewIssue:null,capabilities:{schema:'spark-forerunner.runtime-capabilities',contract_version:1,engine:'Forerunner',build:{upstream_version:'0.9.1-dev',commit:'a6f7b06b',platform:'Windows',architecture:'x64'},simulation_hz:30,network:{advertised_version:45,native_layout_version:44},operations:['runtime.discover'],native_features:['extraction.squad_objectives.v1'],process_entrypoints:['--help'],upstream_projects:['OpenCE']}};}
   return invoke(command,args);
  };
 });
 await chooseTool(page,'Settings & tools');await page.getByRole('group',{name:'Flagship Halo runtimes',exact:true}).getByRole('button',{name:/Forerunner/}).click();await(await pagedControl(page,'button','Runtime folders…')).click();
 const form=page.locator('.registration:visible');await(await pagedControl(page,'button','Add another OpenCE engine',form)).click();await form.getByText('Advanced folders and version',{exact:true}).click();for(const[name,value]of [['Installation directory','D:/NewForerunner'],['Installed executable','D:/NewForerunner/halo.exe'],['Runtime data root','D:/SyntheticLibrary']])await(await pagedControl(page,'textbox',name,form)).fill(value);
 await page.evaluate(()=>(window as any).__refuseCompanionActivation=true);
 await form.getByRole('combobox',{name:'Saved engine profile',exact:true}).selectOption('native-companion');
 await expect(form).toContainText('Saved profile opened for review; activation was refused.');
 await expect(form.getByRole('textbox',{name:'Installation directory',exact:true})).toHaveValue('D:/SyntheticForerunner');
 await expect(await pagedControl(page,'button','Inspect registration',form)).toBeEnabled();
 expect(await page.evaluate(()=>(window as any).__companionProfile.root)).toBe('D:/SyntheticForerunner');
 await page.evaluate(()=>(window as any).__refuseCompanionActivation=false);
 const read=await pagedControl(page,'button','Read Forerunner capabilities',form);await expect(read).toBeDisabled();await(await pagedControl(page,'button','Inspect registration',form)).click();await(await pagedControl(page,'button','Save registration',form)).click();await expect(form).toContainText('Registration saved.');expect(await page.evaluate(()=>(window as any).__companionProfile.root)).toMatch(/^\\\\\?\\/);await revealPagedControl(read);await expect(read).toBeEnabled();await read.click();
 await expect(form).toContainText('Declared native features: extraction.squad_objectives.v1');await expect(form).toContainText('does not confirm a loaded map');expect(await page.evaluate(()=>(window as any).__companionQueries)).toHaveLength(1);
 const review=await pagedControl(page,'button','Review and save this Forerunner build',form);await expect(review).toBeEnabled();await page.evaluate(()=>(window as any).__companionReviewFailure=true);await review.click();await expect(form).toContainText('Executable changed during review');expect(await page.evaluate(()=>(window as any).__companionProfile.reviewedCompanion)).toBeUndefined();
 await page.evaluate(()=>(window as any).__companionReviewFailure=false);await revealPagedControl(review);await review.click();await expect(form).toContainText('exact Forerunner build and its SDL library are saved');const retained=await page.evaluate(()=>(window as any).__companionProfile.reviewedCompanion);expect(retained).toMatchObject({executableSha256:'30a989a048022bf08c32e2fb683f65395c9285f92df8d8eef3f369700fbb7169',dependencySha256:'d'.repeat(64),capabilities:{contract_version:1,engine:'Forerunner'}});
 await chooseTool(page,'Map library');await chooseTool(page,'Settings & tools');await page.getByRole('group',{name:'Flagship Halo runtimes',exact:true}).getByRole('button',{name:/Forerunner/}).click();await(await pagedControl(page,'button','Runtime folders…')).click();await expect(form).toContainText('Reviewed build a6f7b06b');
 const root=await pagedControl(page,'textbox','Installation directory',form);await root.fill('D:/MovedForerunner');await revealPagedControl(read);await expect(read).toBeDisabled();await expect(form.getByText('Declared native features:',{exact:false})).toHaveCount(0);
 await(await pagedControl(page,'button','Clear build review from draft',form)).click();await expect(form.getByText('Reviewed build a6f7b06b',{exact:true})).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__companionProfile.reviewedCompanion)).toEqual(retained);expect(errors).toEqual([]);
});

for(const firstGate of [false,true])test('native squad terminals preserve source restoration and save two independent gate choices'+(firstGate?' both required':''),async({page},testInfo)=>{
 await mockNativeHubSource(page);if(firstGate)await mockNativePointReview(page);await openFixture(page);await chooseTool(page,'AI & scenario');
 const native=page.locator('.scenario-page .native-tag-operations');if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}
 const form=native.locator('.native-squad-terminals');await revealPagedControl(form.locator('> summary'));await form.locator('> summary').click();
 const preview=form.getByRole('button',{name:'Preview squad terminal & gate',exact:true});await expect(preview).toBeDisabled();
 for(const[axis,value]of [['X','49'],['Y','-87.472'],['Z','0.1'],['yaw','90']]){const input=form.getByRole('spinbutton',{name:'Squad terminal '+axis,exact:true});await revealPagedControl(input);await input.fill(value);}
 await revealPagedControl(form.getByRole('spinbutton',{name:'Squad terminal number',exact:true}));await form.getByRole('spinbutton',{name:'Squad terminal number',exact:true}).fill('23');await expect(preview).toBeDisabled();await form.getByRole('spinbutton',{name:'Squad terminal number',exact:true}).fill('1');
 if(firstGate){
  const z=form.getByRole('spinbutton',{name:'Squad terminal Z',exact:true});await revealPagedControl(z);await z.fill('1.25');
  const ground=form.getByText('Ground support for control',{exact:true});await revealPagedControl(ground);await ground.click();
  const find=form.getByRole('checkbox',{name:'Find ground below points',exact:true});await revealPagedControl(find);await find.check();
  const check=form.getByRole('button',{name:'Check control ground',exact:true});await revealPagedControl(check);await check.click();
  await expect(form.getByRole('list',{name:'Native BSP point results'})).toContainText('Model base is 1.150 units above the surface');
  const useGround=form.getByRole('button',{name:'Seat model on ground · BSP 0 · origin Z 0.1',exact:true});
  await revealPagedControl(useGround);await useGround.click();await expect(z).toHaveValue('0.1');
 }
 if(firstGate)await form.getByRole('checkbox',{name:"Require this squad's objectives before extraction",exact:true}).check();
 await revealPagedControl(preview);await preview.click();const accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();
 await expect(form).toContainText('This native squad number already exists');await expect(preview).toBeDisabled();
 const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await restore.click();await expect(preview).toBeEnabled();await accept.click();
 const number=form.getByRole('spinbutton',{name:'Squad terminal number',exact:true});await revealPagedControl(number);await number.fill('2');await form.getByRole('spinbutton',{name:'Squad terminal X',exact:true}).fill('50');
 const ready=form.getByRole('checkbox',{name:"Require this squad's objectives before extraction",exact:true});await revealPagedControl(ready);await ready.check();await expect(form).toContainText('extraction_squad_02_ready');await expect(form).toContainText('starts at zero');
 await revealPagedControl(preview);await preview.click();await revealPagedControl(accept);await accept.click();await page.keyboard.press('Control+s');
 const requests=await page.evaluate(()=>(window as any).__sparkMock.factionPreviews);expect(requests).toHaveLength(2);expect(requests.map((request:any)=>request.kind)).toEqual(['squadTerminals','squadTerminals']);
 expect(requests[0].terminals[0]).toMatchObject({number:1,position:[49,-87.472,.1],readiness:firstGate});expect(requests[1].terminals[0]).toMatchObject({number:2,position:[50,-87.472,.1],readiness:true});expect(requests[1].terminals[0].rotationRadians[0]).toBeCloseTo(Math.PI/2,8);expect(requests[1].sourceSha256).toBe('b'.repeat(64));
 await (await import('node:fs/promises')).writeFile(testInfo.outputPath(firstGate?'squad-objective-terminals.json':'squad-terminals.json'),JSON.stringify(requests));
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.hubDevices.map((d:any)=>d.name))).toEqual(['extraction_squad_01','extraction_squad_02']);
});

test('native objective flags append review restore and edit stable waypoint locations',async({page},testInfo)=>{
 await mockNativeHubSource(page);await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;m.nativeFlags=[];m.flagBefore={};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_context'){const value=await invoke(command,args);value.scenarioFlags=structuredClone(m.nativeFlags);return value;}
   if(command==='native_operation_preview'&&args.operation.kind==='cutsceneFlag'){const result=await invoke(command,args);m.flagBefore[result.id]=structuredClone(m.nativeFlags);return result;}
   if(command==='native_operation_accept'){const receipt=m.hubReceipts[args.operationId],result=await invoke(command,args);if(receipt.operation.kind==='cutsceneFlag'){const op=receipt.operation;m.nativeFlags=args.restore?structuredClone(m.flagBefore[args.operationId]):op.append?[...m.nativeFlags,structuredClone(op.point)]:m.nativeFlags.map((p:any)=>p.index===op.point.index?structuredClone(op.point):p);}return result;}
   return invoke(command,args);
  };
 });await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations');if(await native.getAttribute('open')===null){await revealPagedControl(native.locator(':scope > summary'));await native.locator(':scope > summary').click();}
 const form=native.locator('.native-objective-flags');await revealPagedControl(form.locator(':scope > summary'));await form.locator(':scope > summary').click();const preview=form.getByRole('button',{name:'Preview native flag edit',exact:true}),accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});
 for(const[index,name,x]of [[0,'be_guidance_field','58'],[1,'be_guidance_hub','49']] as const){const add=form.getByRole('button',{name:'Add native objective flag',exact:true});await revealPagedControl(add);await add.click();await form.getByRole('textbox',{name:'New native flag name',exact:true}).fill(name);for(const[axis,value]of [['X',x],['Y','-87.472'],['Z','0.1']])await form.getByRole('spinbutton',{name:'Objective flag '+axis,exact:true}).fill(value);await revealPagedControl(preview);await preview.click();await revealPagedControl(accept);await accept.click();if(index===0){const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await restore.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeFlags.length)).toBe(0);await accept.click();}}
 await form.getByRole('combobox',{name:'Native objective flag',exact:true}).selectOption('0');await expect(preview).toBeDisabled();await form.getByRole('spinbutton',{name:'Objective flag X',exact:true}).fill('58.5');await form.getByRole('spinbutton',{name:'Objective flag yaw',exact:true}).fill('90');await revealPagedControl(preview);await preview.click();await revealPagedControl(accept);await accept.click();await page.keyboard.press('Control+s');
 const requests=await page.evaluate(()=>(window as any).__sparkMock.factionPreviews);expect(requests).toHaveLength(3);expect(requests[0]).toMatchObject({kind:'cutsceneFlag',append:true,point:{index:0,name:'be_guidance_field',position:[58,-87.472,.1]}});expect(requests[2].append).toBe(false);expect(requests[2].point.facingRadians[0]).toBeCloseTo(Math.PI/2,8);
 await (await import('node:fs/promises')).writeFile(testInfo.outputPath('flag-operations.json'),JSON.stringify(requests));await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeFlags[0].position[0])).toBe(58.5);
});


for(const viewport of [{width:800,height:600},{width:1920,height:1080}])test('attached campaign review preserves faction rescue conditions through adoption history Save reopen and regeneration at '+viewport.width+'x'+viewport.height,async({page},testInfo)=>{
 await page.setViewportSize(viewport);await mockDesktop(page);await page.evaluate(profile=>{const p=(window as any).__sparkMock.projects.a.project;p.quickForge={schemaVersion:1,name:'Faction rescue source',template:'customBlank',runtimeId:'haloCustomEdition',gameMode:'campaign',startingProfile:profile,geometry:[],materials:[],placements:[],spawns:[],objectives:[],campaignEncounters:[{name:'guards',actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],startActive:false,count:1,spacing:1}],logic:{schemaVersion:1,triggers:[{id:'rally',nativeName:'rally',name:'Rally',position:[0,0,0],rotation:[0,0,0],dimensions:[4,4,4],visible:true,locked:false}],devices:[],rules:[]}};p.studio={schemaVersion:1,missions:[{id:'rescue',title:'Rescue allies',objective:'Escort the survivors',trigger:'escort',encounterName:'guards',encounterTeam:'covenant',triggerRef:'rally',minimumSurvivors:1,escortFailure:'continue',conditionVolume:'rally',conditionOutside:true}],shots:[],playtests:[],server:{name:'Private',runtime:'haloCustomEdition',maxPlayers:1,publicListing:false,rotation:[]}};},defaultNativePlayerProfile());
 await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);const build=page.locator('details.studio-handoff').filter({has:page.locator('summary').filter({hasText:/^Native mission build$/})});await revealPagedControl(build.locator(':scope > summary'));await build.locator(':scope > summary').click();const prepare=build.getByRole('button',{name:'Prepare mission for native build',exact:true});await revealPagedControl(prepare);await prepare.click();await expect(build).toContainText('A mission binding is attached.');await page.keyboard.press('Control+s');const original=await page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.logic.handwrittenSources.find((source:any)=>source.filename==='gs_mission.hsc').content);expect(original).toContain('(ai_set_team guards covenant)');
 const team=page.getByRole('combobox',{name:'Mission encounter team 1',exact:true});await revealPagedControl(team);await team.selectOption('human');const outcome=page.getByRole('combobox',{name:'On rescue failure 1',exact:true});await revealPagedControl(outcome);await outcome.selectOption('stop');const branch=page.getByRole('combobox',{name:'Mission branch outcome 1',exact:true});await revealPagedControl(branch);await branch.selectOption('inside');
 const review=build.locator('details.mission-source-review');await revealPagedControl(review.locator(':scope > summary'));await review.locator(':scope > summary').click();await review.getByRole('button',{name:'Review attached mission',exact:true}).click();await expect(review.getByRole('textbox',{name:'Local mission encounterTeam',exact:true})).toHaveValue('Human / UNSC');await expect(review.getByRole('textbox',{name:'Attached mission encounterTeam',exact:true})).toHaveValue('Covenant');await expect(review.getByRole('textbox',{name:'Attached mission escortFailure',exact:true})).toHaveValue('Continue to authored failure handling');await expect(review.getByRole('textbox',{name:'Attached mission conditionOutside',exact:true})).toHaveValue('Outside');await expect(review.locator('.mission-review-gameplay[open]')).toHaveCount(2);const layout=await review.evaluate(node=>({clientWidth:node.clientWidth,scrollWidth:node.scrollWidth}));expect(layout.clientWidth).toBeGreaterThan(0);expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth+1);await (await import('node:fs/promises')).writeFile(testInfo.outputPath('mission-review-layout.json'),JSON.stringify({viewport,...layout}));const apply=review.getByRole('button',{name:'Use attached mission data',exact:true});await expect(apply).toBeDisabled();
 await review.getByRole('button',{name:'Keep local mission data',exact:true}).click();await revealPagedControl(team);await expect(team).toHaveValue('human');await revealPagedControl(review.getByRole('button',{name:'Review attached mission',exact:true}));await review.getByRole('button',{name:'Review attached mission',exact:true}).click();const consent=review.getByRole('checkbox',{name:/Replace local mission beats and any included camera shots/});await revealPagedControl(consent);await consent.check();await apply.click();await revealPagedControl(team);await expect(team).toHaveValue('covenant');await team.focus();await page.keyboard.press('Control+z');await expect(team).toHaveValue('human');await page.keyboard.press('Control+y');await expect(team).toHaveValue('covenant');await revealPagedControl(outcome);await expect(outcome).toHaveValue('continue');await revealPagedControl(branch);await expect(branch).toHaveValue('outside');await page.keyboard.press('Control+s');
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await revealPagedControl(team);await expect(team).toHaveValue('covenant');await team.selectOption('flood');await revealPagedControl(build.locator(':scope > summary'));if(await build.getAttribute('open')===null)await build.locator(':scope > summary').click();await revealPagedControl(prepare);await prepare.click();await expect(build).not.toContainText('unsupported beat fields');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.quickForge.logic.handwrittenSources.find((source:any)=>source.filename==='gs_mission.hsc').content)).toContain('(ai_set_team guards flood)');
 await revealPagedControl(review.locator(':scope > summary'));if(await review.getAttribute('open')===null)await review.locator(':scope > summary').click();await review.getByRole('button',{name:'Review attached mission',exact:true}).click();await expect(review).toContainText('Mission data already matches');
});


for(const composed of [false,true])test('recovered Black Echo data restores through reviewed source Undo Save reopen and recompile request'+(composed?' with retained ownership':''),async({page},testInfo)=>{
 const hash=(value:string)=>import('node:crypto').then(({createHash})=>createHash('sha256').update(value).digest('hex'));let index=0;const studio=emptyCreatorStudio();studio.missions=blackEchoMission(()=> 'native_'+(++index));studio.missions[1].encounterTeam='covenant';studio.missions[1].encounterName='be_covenant';studio.missions[2].encounterTeam='human';studio.missions[2].encounterName='be_marines';studio.missions[0].trigger='deviceActivated';studio.missions[0].triggerRef='extraction_deploy';studio.missions[3].trigger='weaponOwned';studio.missions[3].weaponPath='forerunner/be_native/technology';studio.missions[3].createWeaponObject='be_technology';studio.missions[6].trigger='forerunnerExtractionSettled';studio.missions[6].triggerRef='extraction_activate';
 if(!composed)studio.shots=[{id:'source-shot',name:'Recovered camera take',durationMs:1500,cameraPosition:[2,3,4],lookAt:[1,0,0],fov:60,subtitle:''}];
 const original='; Preserve original source notices.\n(global boolean original_done false)\n(script dormant forerunner_extraction_complete (set original_done true))\n(script startup original_owner (sleep 1))\n'.replaceAll('\\n','\n');
 const nativeOriginal=process.env.SPARK_NATIVE_ORIGINAL_MISSION_SOURCE;if(composed&&nativeOriginal){const f=await import('node:fs/promises'),stat=await f.lstat(nativeOriginal);expect(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=256*1024).toBe(true);}const retainedOriginal=composed&&nativeOriginal?await (await import('node:fs/promises')).readFile(nativeOriginal,'utf8'):original,retiredOwner=composed&&nativeOriginal?'be_operation':'original_owner';
 const output=composed?await composeRecoveredCampaignMission(studio,'startup',true,retainedOriginal,{filename:'black_echo_native.hsc',sourceSha256:await hash(retainedOriginal),retiredStartups:[retiredOwner],replaceExtractionCallback:true}):recoveredCampaignMission(studio,'startup',true),module={filename:output.filename,content:output.content,sha256:await hash(output.content)};
 await mockRecoveredMission(page,true,async page=>{await page.evaluate(({module,names})=>{const m=(window as any).__sparkMock,p=m.projects.a.project;m.recoveredModule=module;m.recoveredNames=names;p.source.cacheVersion=609;m.projects.a.inspection.header.version=609;p.studio.missions=[{id:'local',title:'Local notes',objective:'Preserve me until consent',trigger:'manual',encounterName:''}];p.studio.shots=[{id:'local-shot',name:'Local camera take',durationMs:1000,cameraPosition:[1,2,3],lookAt:[0,0,0],fov:60,subtitle:''}];},{module,names:haloSourceDeclarations(module.content).filter(row=>row.kind==='script').map(row=>row.name)});});
 await openRecoveredMissionAction(page);const form=page.locator('.native-recovered-mission-source'),read=form.getByRole('button',{name:'Read native mission source',exact:true});await revealPagedControl(read);await read.click();const select=form.getByRole('combobox',{name:'Mission source destination',exact:true});await revealPagedControl(select);await select.selectOption(module.filename);const review=form.locator('.mission-source-review');await revealPagedControl(review.locator(':scope > summary'));await review.locator(':scope > summary').click();const inspect=review.getByRole('button',{name:'Review recovered mission',exact:true});await inspect.click();await expect(review).toContainText('Recovered: 7 beats');await review.getByRole('combobox',{name:'Compare mission beat',exact:true}).selectOption('native_2');await expect(review.getByRole('textbox',{name:'Recovered mission encounterTeam',exact:true})).toHaveValue('Covenant');const apply=review.getByRole('button',{name:'Use recovered mission data',exact:true});await expect(apply).toBeDisabled();await review.getByRole('button',{name:'Keep local mission data',exact:true}).click();expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.studio.missions[0].id)).toBe('local');await inspect.click();const consent=review.getByRole('checkbox',{name:/Replace local mission beats and any included camera shots/});await revealPagedControl(consent);await consent.check();
 await page.evaluate(()=>(window as any).__sparkMock.recoveredChanged=true);await apply.click();await expect(review).toContainText('Selected script changed since listing');expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.studio.missions[0].id)).toBe('local');await page.evaluate(()=>(window as any).__sparkMock.recoveredChanged=false);
 await inspect.click();await revealPagedControl(consent);await consent.check();await page.evaluate(()=>(window as any).__sparkMock.holdRecovered=true);await apply.click();await expect.poll(()=>page.evaluate(()=>typeof (window as any).__sparkMock.releaseRecovered)).toBe('function');const savesBefore=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project').length);await page.keyboard.press('Control+s');await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((call:any)=>call.command==='save_project').length)).toBe(savesBefore);expect(await page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.[0]?.id??null)).not.toBe('native_1');await page.evaluate(()=>(window as any).__sparkMock.releaseRecovered());await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.projects.a.project.studio.missions.length)).toBe(7);await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.length)).toBe(7);expect(await page.evaluate(()=>(window as any).__sparkMock.saved.studio.shots)).toEqual(studio.shots);
 await page.getByRole('button',{name:'Close runtime details',exact:true}).click();await page.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('Control+z');await expect(page.locator('.studio-mission-record')).toHaveCount(1);await page.keyboard.press('Control+y');await expect(page.locator('.studio-mission-record')).toHaveCount(7);await page.keyboard.press('Control+s');await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);await expect(page.locator('.studio-mission-record')).toHaveCount(7);const activation=page.getByRole('combobox',{name:'Native mission activation',exact:true});await revealPagedControl(activation);await expect(activation).toHaveValue('startup');const team=page.getByRole('combobox',{name:'Mission encounter team 2',exact:true});await revealPagedControl(team);await team.selectOption('source');await team.focus();await page.keyboard.press('Control+z');await expect(team).toHaveValue('covenant');await page.keyboard.press('Control+y');await expect(team).toHaveValue('source');await page.keyboard.press('Control+s');const editedStudio=await page.evaluate(()=>(window as any).__sparkMock.saved.studio);
 await openRecoveredMissionAction(page);await revealPagedControl(read);await read.click();if(composed){await revealPagedControl(select);await expect(select).toHaveValue(module.filename);const ownership=form.getByRole('button',{name:'Read original mission module',exact:true});await revealPagedControl(ownership);await ownership.click();await form.getByRole('checkbox',{name:'Confirm original mission ownership',exact:true}).check();}else await expect(select).toHaveValue('');
 const prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});await revealPagedControl(prepare);await prepare.click();const editor=page.locator('.native-script-attachment').filter({has:form});await expect(editor.getByRole('textbox',{name:'Edit source',exact:true})).not.toContainText('(ai_set_team be_covenant covenant)');const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();const sourceReview=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(sourceReview);await sourceReview.check();const build=editor.getByRole('button',{name:'Build reviewed script revision',exact:true});await revealPagedControl(build);await expect(build).toBeEnabled();await build.click();const request=await page.evaluate(()=>(window as any).__sparkMock.missionBuilds.at(-1));expect(request.scriptAttachment.filename).toBe(module.filename);const expected=composed?await composeRecoveredCampaignMission(editedStudio,'startup',true,module.content,{filename:module.filename,sourceSha256:module.sha256,retiredStartups:[retiredOwner],replaceExtractionCallback:true}):recoveredCampaignMission(editedStudio,'startup',true);expect(request.scriptAttachment.content).toBe(expected.content);expect(request.scriptAttachment.content).not.toBe(module.content);expect(request.scriptAttachment.replacesSha256).toBe(module.sha256);expect(await page.evaluate(()=>(window as any).__sparkMock.recoveredModule)).toEqual(module);await (await import('node:fs/promises')).writeFile(testInfo.outputPath(composed?'recovered-composed-review.json':'recovered-review.json'),JSON.stringify({request,studio:editedStudio,...(composed?{previousGeneratedSource:{...module,replacesSha256:await hash(retainedOriginal)}}:{})}));
});


for(const delivery of [null,'pelican','spirit'] as const)test('recovered radio reconnect preserves timing caption history pending Save and reviewed native rebuild'+(delivery?' with '+delivery+' Black Echo handoff':''),async({page},testInfo)=>{
 test.setTimeout(60000);await page.setViewportSize({width:800,height:600});
 const hash=(value:string)=>import('node:crypto').then(({createHash})=>createHash('sha256').update(value).digest('hex'));
 const sound='sound/dialog/marines/bisenti/conditional/combat2/groupcomm/advance',oldId='10000000-0000-4000-8000-000000000042',newId='30000000-0000-4000-8000-000000000042';
 const oldPath='gs_assets_'+oldId.replaceAll('-','')+'/'+sound,newPath='gs_assets_'+newId.replaceAll('-','')+'/'+oldPath;
 let index=0;const studio=emptyCreatorStudio();studio.missions=blackEchoMission(()=> 'native_'+(++index));
 studio.missions[0].trigger='deviceActivated';studio.missions[0].triggerRef='extraction_deploy';studio.missions[0].soundCue={importId:oldId,soundPath:oldPath,phase:'complete',gain:.4,delayMs:750,caption:'Advance to the landing zone.'};
 studio.missions[3].trigger='weaponOwned';studio.missions[3].weaponPath='forerunner/be_native/technology';studio.missions[3].createWeaponObject='be_technology';studio.missions[6].trigger='forerunnerExtractionSettled';studio.missions[6].triggerRef='extraction_activate';
 if(delivery){studio.missions[1].transportInsertion=delivery;if(delivery==='spirit'){studio.missions[1].encounterName='be_covenant';studio.missions[1].encounterTeam='covenant';studio.missions[2].encounterName='be_marines';studio.missions[2].encounterTeam='human';}}
 const transportSource=delivery?exportHaloCeTransport({faction:delivery==='spirit'?'covenant':'unsc',pilot:'pilot',pilotSeat:delivery==='spirit'?'c_dropship driver':'P-driver',outbound:'field_route',inbound:'hub_route',hub:'extraction_return',field:'extraction_zone',createPilot:true,returnAfterInsertion:true,crew:[{group:studio.missions[1].encounterName,seat:delivery==='spirit'?'CD-passengerL01':'P-riderLF',create:true,releaseAtInsertion:true}],insertionCamera:{marker:'tf_insertion',durationMs:1500},departureCamera:{marker:'tf_departure',durationMs:2200}}):null;
 const f=await import('node:fs/promises'),nativeOriginal=process.env.SPARK_NATIVE_ORIGINAL_MISSION_SOURCE;
 if(nativeOriginal){const stat=await f.lstat(nativeOriginal);expect(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=256*1024).toBe(true);}
 const original=nativeOriginal?await f.readFile(nativeOriginal,'utf8'):'; Keep original controller.\n(global boolean original_done false)\n(script dormant forerunner_extraction_complete (set original_done true))\n(script startup original_owner (sleep 1))\n',retiredOwner=nativeOriginal?'be_operation':'original_owner';
 const initial=await composeRecoveredCampaignMission(studio,'startup',true,original,{filename:'black_echo_native.hsc',sourceSha256:await hash(original),retiredStartups:[retiredOwner],replaceExtractionCallback:true}),module={filename:initial.filename,content:initial.content,sha256:await hash(initial.content)};
 await mockRecoveredMission(page,true,async page=>{await page.evaluate(({studio,module,names,oldPath,newPath,newId})=>{
  const w=window as any,m=w.__sparkMock,p=m.projects.a.project,open=m.projects.a,invoke=w.__TAURI_INTERNALS__.invoke;
  p.studio=studio;p.source.cacheVersion=609;open.inspection.header.version=609;open.inspection.header.scenarioType=0;p.nativeAssetImports=[];m.recoveredModule=module;m.recoveredNames=names;m.radioRequests=[];
  p.audioPreview={schemaVersion:1,master:.5,muted:false,maxVoices:24,buses:Object.fromEntries(['ambience','music','effects','dialogue'].map(key=>[key,{gain:1,muted:false,solo:false}])),emitters:[{id:'saved-radio',name:'Recovered advance',tagId:8888,sourceProjectId:'a',sourceSha256:p.source.sha256,pitchRange:0,permutation:0,event:'manual',bus:'dialogue',position:[0,0,0],gain:.75,pitch:1,loop:false,enabled:true,minDistance:1,maxDistance:30,rolloff:1,priority:1,cooldownMs:0,spatial:false}]};
  const tag={...open.inspection.tags[0],id:8888,index:open.inspection.tags.length,class:'snd!',path:oldPath,fields:[],references:[]};open.inspection.tags.push(tag);m.radioTag=tag;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='open_project'&&m.radioSourceStale){const value=await invoke(command,args);value.inspection.sha256='f'.repeat(64);return value;}
   if(command==='prepare_native_asset_import'){m.radioRequests.push(structuredClone(args));if(m.holdRadio){m.holdRadio=false;await new Promise<void>(resolve=>m.releaseRadio=resolve);}return{id:newId,sourceProjectId:'a',sourceSha256:p.source.sha256,tagId:8888,tagClass:'snd!',tagPath:oldPath,nativePath:newPath,receiptSha256:'b'.repeat(64),fileCount:1};}
   return invoke(command,args);
  };
 },{studio,module,names:[...haloSourceDeclarations(module.content),...(transportSource?haloSourceDeclarations(transportSource.content):[])].filter(row=>row.kind==='script').map(row=>row.name),oldPath,newPath,newId});if(transportSource)await page.evaluate(({content,role})=>{const m=(window as any).__sparkMock;m.insertionController=content;m.insertionRole=role;},{content:transportSource.content,role:delivery});});
 const first=page.locator('.studio-mission-record').first(),radio=first.locator('details').filter({has:page.locator('summary').filter({hasText:/^Radio \/ sound cue/})});await revealPagedControl(radio.locator(':scope > summary'));await radio.locator(':scope > summary').click();
 const reconnect=radio.getByRole('button',{name:'Reconnect saved native sound for objective 1',exact:true});await expect(reconnect).toBeEnabled();await expect(radio.locator(':scope > summary')).toContainText('source missing');const sourceBox=radio.locator('.studio-radio-source');const sourceSize=await sourceBox.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));expect(sourceSize.scroll).toBeLessThanOrEqual(sourceSize.width+1);
 // Missing path and stale source refuse before the importer; no basename fallback.
 await page.evaluate(()=>{const m=(window as any).__sparkMock;m.projects.a.inspection.tags=m.projects.a.inspection.tags.filter((row:any)=>row.id!==8888);});await reconnect.click();await expect(page.locator('.creator-studio')).toContainText('saved sound path is missing or ambiguous');
 await page.evaluate(()=>{const m=(window as any).__sparkMock;m.projects.a.inspection.tags.push(m.radioTag);m.radioSourceStale=true;});await reconnect.click();await expect(page.locator('.creator-studio')).toContainText('sound source changed');expect(await page.evaluate(()=>(window as any).__sparkMock.radioRequests)).toEqual([]);
 await page.evaluate(()=>{const m=(window as any).__sparkMock;m.radioSourceStale=false;m.holdRadio=true;});const saves=await page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='save_project').length);
 await reconnect.focus();await page.keyboard.press('Enter');await expect.poll(()=>page.evaluate(()=>typeof (window as any).__sparkMock.releaseRadio)).toBe('function');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((row:any)=>row.command==='save_project').length)).toBe(saves);
 await page.evaluate(()=>(window as any).__sparkMock.releaseRadio());await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions[0].soundCue.importId)).toBe(newId);
 const expected={...studio.missions[0].soundCue,importId:newId,soundPath:newPath};expect(await page.evaluate(()=>(window as any).__sparkMock.saved.studio.missions[0].soundCue)).toEqual(expected);expect(await page.evaluate(()=>(window as any).__sparkMock.radioRequests)).toEqual([{projectId:'a',sourceProjectId:'a',sourceSha256:'a'.repeat(64),tagId:8888,existing:null}]);
 await page.getByRole('tab',{name:'Mission director',exact:true}).focus();await page.keyboard.press('Control+z');await expect(reconnect).toBeVisible();await expect(radio.getByRole('combobox',{name:'Mission sound 1',exact:true})).toHaveValue(oldId);await page.keyboard.press('Control+y');await expect(reconnect).toHaveCount(0);await page.keyboard.press('Control+s');
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');await openMissionBeats(page);expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.studio.missions[0].soundCue)).toEqual(expected);
 await revealPagedControl(radio.locator(':scope > summary'));if(await radio.getAttribute('open')===null)await radio.locator(':scope > summary').click();await radio.getByRole('combobox',{name:'Rehearsal sound 1',exact:true}).selectOption('saved-radio');await radio.getByRole('button',{name:'Include sound for objective 1',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.radioRequests.length)).toBe(2);await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved.studio.missions[0].soundCue)).toEqual(expected);expect(await page.evaluate(()=>(window as any).__sparkMock.radioRequests[1].existing.id)).toBe(newId);await first.locator(':scope > summary').click();
 await openRecoveredMissionAction(page);const form=page.locator('.native-recovered-mission-source'),read=form.getByRole('button',{name:'Read native mission source',exact:true});await revealPagedControl(read);await read.click();const destination=form.getByRole('combobox',{name:'Mission source destination',exact:true});await revealPagedControl(destination);await destination.selectOption(module.filename);const ownership=form.getByRole('button',{name:'Read original mission module',exact:true});await revealPagedControl(ownership);await ownership.click();await form.getByRole('checkbox',{name:'Confirm original mission ownership',exact:true}).check();
 const activation=form.getByRole('combobox',{name:'Recovered mission activation',exact:true});await revealPagedControl(activation);await activation.selectOption('startup');const prepare=form.getByRole('button',{name:'Prepare recovered mission draft',exact:true});await revealPagedControl(prepare);await prepare.click();const editor=page.locator('.native-script-attachment').filter({has:form}),text=editor.getByRole('textbox',{name:'Edit source',exact:true});await expect(text).toContainText(newPath.replaceAll('/','\\'));await expect(text).toContainText('0.4');
 const save=editor.getByRole('button',{name:'Save project draft',exact:true});await revealPagedControl(save);await save.click();const review=editor.getByRole('checkbox',{name:'I reviewed this source and its native scenario references.',exact:true});await revealPagedControl(review);await review.check();const build=editor.getByRole('button',{name:'Build reviewed script revision',exact:true});await revealPagedControl(build);await expect(build).toBeEnabled();await build.click();
 const request=await page.evaluate(()=>(window as any).__sparkMock.missionBuilds.at(-1)),saved=await page.evaluate(()=>(window as any).__sparkMock.saved);expect(request.scriptAttachment.replacesSha256).toBe(module.sha256);expect(saved.studio.missions[0].soundCue).toEqual(expected);expect(saved.nativeAssetImports).toHaveLength(1);if(delivery){expect(request.scriptAttachment.content).toContain('(sleep_until gs_'+delivery+'_insertion_complete 1)');expect(request.scriptAttachment.content).not.toContain('(ai_place '+studio.missions[1].encounterName+')');expect(saved.studio.missions[1].transportInsertion).toBe(delivery);}
 await f.mkdir(testInfo.outputDir,{recursive:true});await f.writeFile(testInfo.outputPath(delivery?'recovered-radio-'+delivery+'.json':'recovered-radio-reconnect.json'),JSON.stringify({studio,filename:module.filename,content:module.content,replacesSha256:await hash(original),seedHud:true,...(transportSource?{transportSource}:{ }),workingRadioRevision:{studio:saved.studio,...request.scriptAttachment,recoveredRadioPath:oldPath}}),{flag:'wx'});
});


test('native ground projection repairs route and AI drafts without writing until review and preserves source Restore',async({page},testInfo)=>{
 await page.setViewportSize({width:800,height:600});const form=await mockNativeCommandRoutes(page);await mockNativePointReview(page);
 const find=form.getByRole('checkbox',{name:'Find ground below points',exact:true}),check=form.getByRole('button',{name:'Check route against compiled BSP',exact:true}),results=form.getByRole('list',{name:'Native BSP point results',exact:true});
 await revealPagedControl(find);await find.check();const drop=form.getByRole('spinbutton',{name:'Maximum ground search drop',exact:true});await drop.fill('.5');await drop.press('Tab');await revealPagedControl(check);await check.click();await expect(results).toContainText('No upward-facing ground below within 0.5 units');
 await drop.fill('16');await drop.press('Tab');await expect(results).toHaveCount(0);await revealPagedControl(check);await check.click();const ground=form.getByRole('button',{name:'Use ground for point 0 · BSP 0 · Z 0',exact:true});await revealPagedControl(ground);const layout=await ground.evaluate(button=>{const review=button.closest('.native-bsp-point-check')!;return {client:review.clientWidth,scroll:review.scrollWidth};});expect(layout.scroll).toBeLessThanOrEqual(layout.client+1);await ground.focus();await page.keyboard.press('Enter');const z=form.getByRole('spinbutton',{name:'Command point Z',exact:true});await expect(z).toHaveValue('0');await expect(z).toBeFocused();expect(await page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points[0])).toEqual([0,0,1]);await expect(results).toHaveCount(0);
 const preview=form.getByRole('button',{name:'Preview command list',exact:true});await revealPagedControl(preview);await preview.click();const native=page.locator('.native-tag-operations:visible'),accept=native.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points[0])).toEqual([0,0,0]);
 const restore=native.getByRole('button',{name:'Restore before-edit tag',exact:true});await revealPagedControl(restore);await restore.click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points[0])).toEqual([0,0,1]);await revealPagedControl(accept);await accept.click();await page.keyboard.press('Control+s');
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'AI & scenario');const reopened=page.locator('.native-tag-operations:visible');await revealPagedControl(reopened.locator(':scope > summary'));if(await reopened.getAttribute('open')===null)await reopened.locator(':scope > summary').click();await reopened.getByRole('button',{name:'Refresh source',exact:true}).click();const ai=page.locator('.native-ai-starts');await revealPagedControl(ai.locator(':scope > summary'));await ai.locator(':scope > summary').click();
 const aiFind=ai.getByRole('checkbox',{name:'Find ground below points',exact:true});await revealPagedControl(aiFind);await aiFind.check();const aiCheck=ai.getByRole('button',{name:'Check AI start against compiled BSP',exact:true});await revealPagedControl(aiCheck);await aiCheck.click();const aiGround=ai.getByRole('button',{name:'Use ground for point 0 · BSP 0 · Z 0',exact:true});await revealPagedControl(aiGround);await aiGround.click();await expect(ai.getByRole('spinbutton',{name:'AI start Z',exact:true})).toHaveValue('0');await expect(ai.getByRole('spinbutton',{name:'AI start Z',exact:true})).toBeFocused();
 const aiPreview=ai.getByRole('button',{name:'Preview AI starting position',exact:true});await revealPagedControl(aiPreview);await aiPreview.click();expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1))).toMatchObject({kind:'encounterStartPosition',position:[2,3,0],sourceSha256:'b'.repeat(64)});
 const requests=await page.evaluate(()=>(window as any).__sparkMock.geometryCalls);expect(requests.map((row:any)=>row.groundDrop)).toEqual([.5,16,16]);await (await import('node:fs/promises')).writeFile(testInfo.outputPath('native-ground-requests.json'),JSON.stringify({requests,layout}));
});


test('native ground repair rejects invalid heights and late replies after switching equal-coordinate routes',async({page})=>{
 const form=await mockNativeCommandRoutes(page);await mockNativePointReview(page);await page.evaluate(()=>{const m=(window as any).__sparkMock;m.commandLists[1].points=structuredClone(m.commandLists[0].points);m.geometryWrongGround=true;});const native=page.locator('.native-tag-operations:visible');await native.getByRole('button',{name:'Refresh source',exact:true}).click();
 const find=form.getByRole('checkbox',{name:'Find ground below points',exact:true}),check=form.getByRole('button',{name:'Check route against compiled BSP',exact:true}),results=form.getByRole('list',{name:'Native BSP point results',exact:true});await revealPagedControl(find);await find.check();await revealPagedControl(check);await check.click();await expect(form).toContainText('invalid downward surface');await expect(results).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews)).toEqual([]);
 await page.evaluate(()=>{const m=(window as any).__sparkMock;m.geometryWrongGround=false;m.geometryDeferred=true;});await check.click();await expect.poll(()=>page.evaluate(()=>typeof (window as any).__sparkMock.finishGeometry)).toBe('function');const route=form.getByRole('combobox',{name:'Native command source list',exact:true});await revealPagedControl(route);await route.selectOption('1');await page.evaluate(()=>(window as any).__sparkMock.finishGeometry());await expect(check).toBeEnabled();await expect(results).toHaveCount(0);await expect(form.getByRole('spinbutton',{name:'Command point Z',exact:true})).toHaveValue('1');
 await revealPagedControl(check);await check.click();const ground=form.getByRole('button',{name:'Use ground for point 0 · BSP 0 · Z 0',exact:true});await revealPagedControl(ground);await ground.click();const preview=form.getByRole('button',{name:'Preview command list',exact:true});await revealPagedControl(preview);await preview.click();expect(await page.evaluate(()=>(window as any).__sparkMock.commandPreviews.at(-1))).toMatchObject({list:{index:1,name:'pilot_return',points:[[0,0,0],[4,0,2]]}});expect(await page.evaluate(()=>(window as any).__sparkMock.commandLists[0].points)).toEqual([[0,0,1],[4,0,2]]);
});


test('build badge distinguishes pending, blocked and unavailable checks',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,state=w.__buildBadge={mode:'held',release:null};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command!=='compatibility')return invoke(command,args);
   if(state.mode==='unavailable')throw Error('Synthetic build check unavailable');
   const report={target:'Synthetic MCC',pipeline:'Synthetic source check',ready:state.mode!=='blocked',blockers:state.mode==='blocked'?['Synthetic missing source dependency']:[],warnings:[],bitmapDependencies:null};
   if(state.mode==='held')return new Promise(resolve=>state.release=()=>resolve(report));
   return report;
  };
 });
 await openFixture(page);await chooseTool(page,'Build & playtest');const target=page.locator('.build-target');const build=page.getByRole('button',{name:'Convert map to MCC',exact:true});
 await expect(target).toContainText('Checking build inputs…');await expect(target).not.toContainText('Dependencies required');await expect(build).toBeDisabled();
 await expect.poll(()=>page.evaluate(()=>!!(window as any).__buildBadge.release)).toBe(true);await page.evaluate(()=>{const s=(window as any).__buildBadge;s.mode='ready';s.release();});await expect(target).toContainText('Ready to build');await expect(build).toBeEnabled();
 await page.evaluate(()=>(window as any).__buildBadge.mode='blocked');await page.getByRole('button',{name:'Refresh checks',exact:true}).click();await expect(target).toContainText('Build blocked');await expect(page.locator('.compatibility')).toContainText('Synthetic missing source dependency');await expect(build).toBeDisabled();
 await page.evaluate(()=>(window as any).__buildBadge.mode='unavailable');await page.getByRole('button',{name:'Refresh checks',exact:true}).click();await expect(target).toContainText('Build checks unavailable');await expect(page.locator('.build-page')).toContainText('Synthetic build check unavailable');await expect(build).toBeDisabled();
 await page.evaluate(()=>(window as any).__buildBadge.mode='ready');await page.getByRole('button',{name:'Refresh checks',exact:true}).click();await expect(target).toContainText('Ready to build');await expect(build).toBeEnabled();
});


test('Creator Studio Firefight controls preserve keyboard edits through Undo, Redo and Save', async ({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,project=w.__sparkMock.projects.a.project;
  const enemy={id:'grunt',name:'Grunt',actorVariantPath:'characters/grunt/grunt minor plasma pistol',points:100};
  project.firefight={schemaVersion:1,title:'Native timing',sourceSha256:project.source.sha256,seed:1,
   playerCount:1,teamLives:1,allowRevives:false,rounds:1,endless:false,preparationMs:1000,countdownMs:1000,
   intermissionMs:1000,spawnIntervalMs:500,spawnTimeoutMs:5000,stuckTimeoutMs:60000,maxSpawnAttempts:1,
   maxAlive:4,maxTotalPerWave:4,difficultyStepPercent:0,extraPlayerCountPercent:0,startingEquipment:[],
   replenishAmmoEachWave:false,supplyDropTags:[],enemies:[enemy],spawnZones:[{id:'lane',position:[4,3,.1],radius:2,enabled:true}],
   waves:[{id:'first',name:'First wave',boss:false,scoreMultiplierMilli:1000,groups:[{enemyId:enemy.id,count:1}]}]};
  const invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='firefight_catalog'
    ?Promise.resolve({sourceScenarioType:0,defaultConfig:project.firefight,enemies:[enemy],presets:[]})
    :invoke(command,args);
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');
 await page.getByRole('tab',{name:'Game modes',exact:true}).click();
 const panel=page.getByRole('region',{name:'Game mode authoring',exact:true});
 await expect(panel).toContainText('Team score for each cleared wave');
 const deadline=page.getByRole('spinbutton',{name:'Wave time limit (ms)',exact:true});
 for(const [name,value] of [['Preparation (ms)','2500'],['Spawn timeout (ms)','9000'],['Wave time limit (ms)','120000']]){
  const field=page.getByRole('spinbutton',{name,exact:true});await revealPagedControl(field);
  await field.fill(value);await field.press('Tab');await expect(field).toHaveValue(value);
 }
 await page.keyboard.press('Control+z');await expect(deadline).toHaveValue('60000');
 await page.keyboard.press('Control+y');await expect(deadline).toHaveValue('120000');
 const facing=page.getByRole('spinbutton',{name:'AI zone 1 facing (degrees)',exact:true});
 await revealPagedControl(facing);await expect(facing).toHaveValue('0');
 await facing.fill('-135');await facing.press('Tab');await expect(facing).toHaveValue('-135');
 await page.keyboard.press('Control+z');await expect(facing).toHaveValue('0');
 await page.keyboard.press('Control+y');await expect(facing).toHaveValue('-135');
 const score=panel.getByRole('spinbutton',{name:'Wave 1 score multiplier (%)',exact:true});
 await revealPagedControl(score);await score.fill('175');await score.press('Tab');
 await page.keyboard.press('Control+z');await expect(score).toHaveValue('100');
 await page.keyboard.press('Control+y');await expect(score).toHaveValue('175');
 await panel.getByRole('button',{name:'Save mode',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.firefight))
  .toMatchObject({preparationMs:2500,spawnTimeoutMs:9000,stuckTimeoutMs:120000,spawnZones:[{id:'lane',facingDegrees:-135}],waves:[{scoreMultiplierMilli:1750}]});
 await panel.getByRole('tab',{name:'Logic / Events',exact:true}).click();
 await expect(panel.getByText('Use the recovered scenario controls to edit native triggers and devices.',{exact:true})).toBeVisible();
 await panel.getByRole('button',{name:'Edit objectives',exact:true}).click();
 await expect(page.getByRole('tab',{name:'Mission director',exact:true})).toHaveAttribute('aria-selected','true');
});

test('Mission director reorders objectives through Undo, Redo and reopen', async ({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const project=(window as any).__sparkMock.projects.a.project;
  project.studio={schemaVersion:1,server:{runtime:'haloCustomEdition',name:'Private',publicListing:false,port:2302,maxPlayers:8,rotation:[]},shots:[],playtests:[],missions:[
   {id:'insertion',title:'Insertion',objective:'Regroup',trigger:'timer',timerSeconds:2,encounterName:''},
   {id:'defense',title:'Defense',objective:'Hold the beach',trigger:'timer',timerSeconds:4,encounterName:''},
  ]};
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');
 const tab=page.getByRole('tab',{name:'Mission director',exact:true});
 await tab.click();
 const summaries=page.locator('.studio-mission-record > summary');
 await summaries.nth(1).click();
 await page.getByRole('button',{name:'Move objective 2 earlier',exact:true}).click();
 await expect(summaries.first()).toContainText('01 · Defense');
 await expect(page.getByRole('button',{name:'Move objective 1 later',exact:true})).toBeVisible();
 await tab.focus();
 await page.keyboard.press('Control+z');
 await expect(summaries.first()).toContainText('01 · Insertion');
 await page.keyboard.press('Control+y');
 await expect(summaries.first()).toContainText('01 · Defense');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.missions?.map((row:any)=>row.id))).toEqual(['defense','insertion']);
 await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Creator Studio');
 await tab.click();
 await expect(summaries.first()).toContainText('01 · Defense');
});

test('Mission director saves visual retry and next-map choices', async ({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const project=(window as any).__sparkMock.projects.a.project;
  project.studio={schemaVersion:1,server:{runtime:'haloCustomEdition',name:'Private',publicListing:false,port:2302,maxPlayers:8,rotation:[]},shots:[],playtests:[],missions:[
   {id:'insertion',title:'Insertion',objective:'Regroup',trigger:'timer',timerSeconds:2,encounterName:'',checkpoint:true},
   {id:'rescue',title:'Rescue',objective:'Reach the rally',trigger:'escort',encounterName:'be_marines',triggerRef:'be_survivors'},
   {id:'evac',title:'Evacuation',objective:'Leave the island',trigger:'manual',encounterName:''},
  ]};
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');
 await page.getByRole('tab',{name:'Mission director',exact:true}).click();
 const rows=page.locator('.studio-mission-record');
 const rescue=rows.nth(1),finish=rows.nth(2);
 await rescue.locator(':scope > summary').click();
 await rescue.getByRole('combobox',{name:'On rescue failure 2',exact:true}).selectOption('retryCheckpoint');
 await finish.locator(':scope > summary').click();
 await finish.getByRole('combobox',{name:'Mission trigger 3',exact:true}).selectOption('timer');
 await finish.getByText('Native objective & completion',{exact:true}).click();
 await finish.getByRole('checkbox',{name:'Request native level completion after this beat',exact:true}).check();
 await finish.getByRole('combobox',{name:'Campaign destination 3',exact:true}).selectOption('named');
 const sequel=finish.getByRole('textbox',{name:'Next map 3',exact:true});
 await sequel.fill('be_chapter_2');await sequel.press('Tab');
 await page.keyboard.press('Control+s');
 await expect.poll(()=>page.evaluate(()=> (window as any).__sparkMock.saved?.studio?.missions?.map((row:any)=>[row.escortFailure??null,row.nextLevel??null,row.timerSeconds??null])))
   .toEqual([[null,null,2],['retryCheckpoint',null,null],[null,'be_chapter_2',5]]);
});

test('Regional warfare opens the matching native authoring controls', async ({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,entry=w.__sparkMock.projects.a;
  entry.project.source.cacheVersion=609;
  Object.assign(entry.inspection.header,{version:609,scenarioType:1});
  entry.project.builds=[{id:'regional-source',status:'validated',target:'gbx-custom',timestamp:new Date().toISOString()}];
  const invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='native_tag_context'
    ?Promise.resolve({projectId:args.projectId,buildId:'regional-source',tag:'levels/test.scenario',class:'scnr',
      sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:'a'.repeat(64),history:[],scenarioVolumes:[]})
    :invoke(command,args);
 });
 await openFixture(page);await chooseTool(page,'Creator Studio');
 await page.getByRole('tab',{name:'Game modes',exact:true}).click();
 await page.getByRole('tab',{name:'Regional warfare',exact:true}).click();
 await page.getByRole('button',{name:'Territory trigger areas',exact:true}).click();
 const authoring=page.getByRole('region',{name:'Native source authoring',exact:true});
 await expect(authoring.locator('.native-trigger-volumes')).toHaveAttribute('open','');
 await expect(authoring.locator('.native-trigger-volumes > summary')).toBeFocused();
 await chooseTool(page,'Creator Studio');
 await page.getByRole('button',{name:'Aircraft waypoints',exact:true}).click();
 await expect(authoring.locator('.native-command-lists')).toHaveAttribute('open','');
 await expect(authoring.locator('.native-command-lists > summary')).toBeFocused();
});

test('unchanged CE cache uses native validation then the existing export controls',async({page})=>{
 await mockDesktop(page);
 await page.evaluate(()=>{
  const w=window as any,p=w.__sparkMock.projects.a.project;p.source.cacheVersion=609;w.__sparkMock.projects.a.inspection.header.version=609;
  const original=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='validate_existing'){
    w.__sparkMock.calls.push({command,args:structuredClone(args)});
    p.builds.push({id:'ce-check',timestamp:new Date().toISOString(),status:'validated',target:'ce-existing',output:'Synthetic/ce-check/test.map',sha256:p.source.sha256,message:'Existing CE609 copied unchanged; no compilation or game acceptance.',projectFingerprint:'synthetic'});
    await w.__sparkMock.emit('spark:library-changed');
    return 'Existing cache checked and copied unchanged. No compilation or conversion was performed.';
   }
   if(command==='storage_map_export_options')return {cacheVersion:609,runtimes:['haloCustomEdition','openCe','chupathingyCe']};
   if(command==='storage_export_map'){
    w.__sparkMock.calls.push({command,args:structuredClone(args)});
    return {output:'Synthetic/Mods/test.map',modeMetadata:'Synthetic/Mods/test.spark-mode.json',gameplayMode:'multiplayer',credits:'Synthetic/Mods/CREDITS-5d61b56259c59eed.txt',sha256:p.source.sha256,bytes:128,cacheVersion:609,runtimeId:args.runtimeId,reused:false};
   }
   return original(command,args);
  };
 });
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:'Synthetic baseline',exact:true})}).click();await chooseTool(page,'Build & playtest');
 await page.getByText('Check an unchanged CE cache',{exact:false}).click();
 const validate=page.getByRole('button',{name:'Validate existing CE cache',exact:true});await revealPagedControl(validate);await expect(validate).toBeEnabled();await validate.click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='validate_existing').length)).toBe(1);
 const history=page.locator('.build-history');await history.locator(':scope > summary').click();
 await expect(history).toContainText('ce-existing');await expect(history).toContainText('no compilation or game acceptance');
 await history.getByText(/^Export map/,{exact:true}).click();const select=history.getByRole('combobox',{name:'Map export runtime',exact:true});await revealPagedControl(select);await expect(select).toHaveValue('haloCustomEdition');await expect(select.locator('option')).toHaveCount(3);await expect(select.locator('option[value=mccSteam]')).toHaveCount(0);await select.selectOption('openCe');await history.getByRole('button',{name:'Export to mods folder',exact:true}).click();
 await expect(history.getByRole('status')).toContainText('Native map exported and hash-verified');
 await expect(history.getByRole('status')).toContainText('Game mode · Multiplayer');
 await expect(history.getByRole('status')).toContainText('Synthetic/Mods/test.spark-mode.json');
 await expect(history.getByRole('status')).toContainText('Map attribution and permissions');
 await expect(history.getByRole('status')).toContainText('Synthetic/Mods/CREDITS-5d61b56259c59eed.txt');
 expect(await page.evaluate(()=>(window as any).__sparkMock.calls.filter((c:any)=>c.command==='storage_export_map').map((c:any)=>c.args))).toEqual([{projectId:'a',buildId:'ce-check',runtimeId:'openCe'}]);
});


test('recovered native encounters import an actor through the existing reviewed source revision',async({page})=>{
 await mockDesktop(page);await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,p=w.__sparkMock.projects.a.project,origin=w.__sparkMock.projects.b;
  p.quickForge=null;p.builds=[{id:'actor-parent',status:'validated',target:'gbx-custom',output:'owned.map',sha256:'a'.repeat(64),timestamp:'',message:'Synthetic native parent'}];
  origin.project.source={...origin.project.source,sha256:'b'.repeat(64)};origin.inspection.sha256='b'.repeat(64);origin.inspection.header.version=609;
  origin.inspection.tags=[{id:77,class:'actv',path:'forerunner\\transport\\spirit_pilot',fields:[],references:[]}];
  w.__actorBinding={id:'87654321-1234-4234-8234-123456789012',sourceProjectId:origin.project.id,sourceSha256:'b'.repeat(64),tagId:77,tagClass:'actv',tagPath:origin.inspection.tags[0].path,nativePath:'gs_assets_87654321123442348234123456789012/forerunner/transport/spirit_pilot',receiptSha256:'c'.repeat(64),fileCount:100};
  w.__actorAccepted=false;w.__actorPreviewCalls=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_inventory')return[{id:0,class:'scnr',path:'be_native'}];
   if(command==='native_tag_context')return{projectId:'a',buildId:'actor-parent',tag:'be_native.scenario',class:'scnr',sourceTarget:'gbx-custom',tagsDirectory:'owned/tags',tagSha256:(w.__actorAccepted?'d':'a').repeat(64),canEdit:false,canRepair:false,boundingRadius:null,lensFlareScale:null,canAppendEncounter:true,actorVariants:w.__actorAccepted?[w.__actorBinding.nativePath]:[],history:[]};
   if(command==='discover_asset_sources')return{maps:[{id:'spirit-actor',name:'Spirit source',location:'Synthetic owned cache',engine:'Custom Edition',cacheVersion:609,archive:false,bytes:100}],notices:[],elapsedMs:1};
   if(command==='open_asset_source')return[structuredClone(origin)];
   if(command==='prepare_native_asset_import')return structuredClone(w.__actorBinding);
   if(command==='native_operation_preview'){w.__actorPreviewCalls.push(structuredClone(args));return{id:'actor-review',tag:'be_native.scenario',toolId:'synthetic',beforeSha256:'a'.repeat(64),afterSha256:'d'.repeat(64),changedBytes:100,fieldChanges:[{before:'Original encounters preserved',after:'New imported pilot encounter'}],detail:'Synthetic source contract only',currentState:'before'};}
   if(command==='native_operation_accept'){w.__actorAccepted=!args.restore;return{operationId:'actor-review',revisionId:'actor-revision',tagsDirectory:'owned/revision/tags',files:101,restored:!!args.restore,detail:'Synthetic source revision only'};}
   return invoke(command,args);
  };
 });await openFixture(page);await chooseTool(page,'AI & scenario');const native=page.locator('.scenario-page .native-tag-operations');if(await native.getAttribute('open')===null)await native.locator(':scope > summary').click();
 const encounter=native.locator('.native-encounter-authoring');await encounter.locator(':scope > summary').click();const imported=encounter.locator('.native-actor-import');await imported.locator(':scope > summary').click();
 const browser=imported.locator('.asset-source-browser');await browser.locator(':scope > summary').click();await browser.getByRole('combobox',{name:'Discovered asset source',exact:true}).selectOption('spirit-actor');await browser.getByRole('button',{name:'Read native encounter actor source',exact:true}).click();
 await imported.getByRole('searchbox',{name:'Find native source actor',exact:true}).fill('forerunner/transport/spirit_pilot'); await imported.getByRole('combobox',{name:'Imported native encounter actor',exact:true}).selectOption('77');await imported.getByRole('button',{name:'Prepare actor dependencies',exact:true}).click();
 const actor=await page.evaluate(()=>(window as any).__actorBinding.nativePath);await expect(encounter.getByRole('combobox',{name:'Native encounter actor',exact:true})).toHaveValue(actor);
 await encounter.getByRole('textbox',{name:'Native encounter name',exact:true}).fill('spirit_pilot');
 const upgrades=encounter.getByRole('combobox',{name:'Major-variant upgrades',exact:true});
 await revealPagedControl(upgrades);
 await expect(upgrades).toHaveValue('');
 await upgrades.selectOption('none');
 await encounter.getByRole('button',{name:'Preview encounter append',exact:true}).click();
 const request=await page.evaluate(()=>(window as any).__actorPreviewCalls.at(-1));expect(request.operation).toMatchObject({kind:'appendEncounter',name:'spirit_pilot',actorPath:actor,count:1,majorUpgrade:'none'});expect(request.actorImport).toMatchObject({tagClass:'actv',sourceSha256:'b'.repeat(64)});
 await native.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__actorAccepted)).toBe(true);
 await native.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__actorAccepted)).toBe(false);await native.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await imported.getByRole('button',{name:'Clear actor selection',exact:true}).click();await expect(encounter.getByRole('combobox',{name:'Native encounter actor',exact:true}).locator('option',{hasText:actor})).toHaveCount(1);
 expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.nativeAssetImports??[])).toEqual([]);
});


test('recovered landing areas append through existing viewport review and native Restore',async({page})=>{
 await mockRecoveredMissionAreas(page);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke,m=w.__sparkMock;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_operation_preview'&&args.operation.kind==='triggerVolume'){
    if(args.operation.sourceSha256!==m.nativeAreaSha||!args.operation.append||args.operation.index!==m.nativeAreas.length)throw Error('Changed area source');
    m.areaProposal=structuredClone(args.operation);m.areaBefore=structuredClone(m.nativeAreas);
    return m.areaPreview={id:'area-append-review',tag:'levels/test.scenario',toolId:'synthetic-invader',beforeSha256:m.nativeAreaSha,afterSha256:'b'.repeat(64),changedBytes:64,fieldChanges:[{before:'Original areas',after:args.operation.name}],detail:'Synthetic appended area',currentState:'before'};
   }
   if(command==='native_operation_accept'&&args.operationId==='area-append-review'){
    m.nativeAreas=args.restore?structuredClone(m.areaBefore):[...m.areaBefore,{name:m.areaProposal.name,kind:1,geometry:structuredClone(m.areaProposal.geometry)}];m.nativeAreaSha=args.restore?'a'.repeat(64):'b'.repeat(64);m.areaPreview.currentState=args.restore?'before':'after';m.placementHistory=[structuredClone(m.areaPreview)];return{operationId:args.operationId,revisionId:'area-revision',tagsDirectory:'owned/tags',files:1,restored:!!args.restore,detail:'Synthetic source revision'};
   }
   return invoke(command,args);
  };
 });
 await chooseTool(page,'AI & scenario');const operations=page.locator('.native-tag-operations');await operations.locator(':scope > summary').click();const form=operations.locator('.native-trigger-volumes');await form.locator(':scope > summary').click();
 await revealPagedControl(form.getByRole('button',{name:'Add native trigger area',exact:true}));await form.getByRole('button',{name:'Add native trigger area',exact:true}).click();
 const name=form.getByRole('textbox',{name:'New native area name',exact:true}),previewButton=form.getByRole('button',{name:'Preview trigger geometry',exact:true});
 await name.fill('ENTRANCE');await expect(previewButton).toBeDisabled();await name.fill('spirit_return');await form.getByRole('spinbutton',{name:'Trigger center X',exact:true}).fill('12');await form.getByRole('spinbutton',{name:'Trigger size Y',exact:true}).fill('8');
 await form.getByRole('button',{name:'Show trigger area in Level Editor',exact:true}).click();await expect(page.getByRole('button',{name:'Frame trigger area',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Review trigger source',exact:true}).click();await expect(form.getByRole('spinbutton',{name:'Trigger center X',exact:true})).toBeFocused();await expect(name).toHaveValue('spirit_return');
 await previewButton.click();const preview=page.getByRole('region',{name:'Native edit preview',exact:true});await expect(preview).toContainText('spirit_return');await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreas.length)).toBe(2);expect(await page.evaluate(()=>(window as any).__sparkMock.nativeAreas[0].name)).toBe('entrance');
 await preview.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.nativeAreas.length)).toBe(1);
 await preview.getByRole('button',{name:'Accept as new source revision',exact:true}).click();await page.keyboard.press('Control+s');expect(await page.evaluate(()=>(window as any).__sparkMock.nativeAreas[1])).toEqual({name:'spirit_return',kind:1,geometry:{forward:[1,0,0],up:[0,0,1],corner:[10,-4,0],dimensions:[4,8,4]}});
});


test('Object Tags edits native terminal behavior through reviewed source without changing mission roles',async({page})=>{
 const errors:string[]=[],consoleErrors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});await mockRecoveredMissionAreas(page,true);
 const missionBefore=await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a.project.studio));
 await page.evaluate(()=>{const w=window as any,m=w.__sparkMock,invoke=w.__TAURI_INTERNALS__.invoke;
  m.controlOriginal={controlType:'toggle_switch',trigger:'touched_by_player',callValue:0,automaticActivationRadius:0,delaySeconds:0};m.control=structuredClone(m.controlOriginal);m.controlSha='a'.repeat(64);m.controlHistory=[];m.controlCalls=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==='native_tag_context'&&args.tagId===42)return{projectId:args.projectId,buildId:'native-area-source',tag:'devices/terminal.device_control',class:'ctrl',sourceTarget:'gbx-custom',tagSha256:m.controlSha,history:structuredClone(m.controlHistory),canEdit:false,canRepair:false,boundingRadius:null,lensFlareScale:null,controlSettings:structuredClone(m.control),controlSettingsIssue:m.controlIssue??null,controlRequiresPlayerActivation:!!m.controlRequired};
   if(command==='native_operation_preview'&&args.operation.kind==='controlSettings'){if(args.operation.sourceSha256!==m.controlSha)throw Error('Native source changed after selection');m.controlCalls.push(structuredClone(args.operation));m.controlProposal=structuredClone(args.operation.settings);return m.controlPreview={id:'control-preview',tag:'devices/terminal.device_control',toolId:'synthetic-native',beforeSha256:'a'.repeat(64),afterSha256:'b'.repeat(64),changedBytes:16,fieldChanges:[{before:'toggle_switch',after:JSON.stringify(args.operation.settings)}],currentState:'before',detail:'Synthetic terminal source review'};}
   if(command==='native_operation_accept'&&args.operationId==='control-preview'){m.control=args.restore?structuredClone(m.controlOriginal):structuredClone(m.controlProposal);m.controlSha=args.restore?'a'.repeat(64):'b'.repeat(64);m.controlPreview.currentState=args.restore?'before':'after';m.controlHistory=[structuredClone(m.controlPreview)];return {operationId:'control-preview',revisionId:'native-control-revision',tagsDirectory:'owned/tags',files:1,restored:!!args.restore,detail:'Synthetic source revision'};}
   return invoke(command,args);
  };
 });
 const row=page.locator('.studio-mission-record').first();await row.getByRole('combobox',{name:'Mission trigger 1',exact:true}).selectOption('deviceActivated');const controls=page.locator('.studio-native-areas');if(await controls.getAttribute('open')===null)await controls.locator(':scope > summary').click();await controls.getByRole('button',{name:'Read native controls',exact:true}).click();await row.getByRole('combobox',{name:'Mission terminal 1',exact:true}).selectOption('terminal');await page.keyboard.press('Control+s');
 const roles=await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a.project.studio));await row.getByRole('button',{name:'Select objective terminal in Level Editor',exact:true}).click();await page.locator('.native-device-actions').getByRole('button',{name:'Object tags',exact:true}).click();
 const drawer=page.getByRole('region',{name:'Object tags panel',exact:true}),panel=drawer.locator('.native-tag-operations');await drawer.getByText('More',{exact:true}).click();await revealPagedControl(panel.locator(':scope > summary'));await panel.locator(':scope > summary').click();
 const type=panel.getByRole('combobox',{name:'Native control type',exact:true}),trigger=panel.getByRole('combobox',{name:'Native control trigger',exact:true});await revealPagedControl(type);await type.selectOption('call_button');await trigger.selectOption('destroyed');
 for(const[label,value]of [['Call value','0.75'],['Automatic activation radius','3.5'],['Activation delay · seconds','1.25']]){const input=panel.getByRole('spinbutton',{name:label,exact:true});await revealPagedControl(input);await input.fill(value);}
 const layout=await panel.locator('.native-control-settings .studio-fields').evaluate(el=>({overflow:el.scrollWidth>el.clientWidth+1,fields:[...el.querySelectorAll('label')].map(label=>{const box=label.getBoundingClientRect(),input=label.querySelector('input,select')!.getBoundingClientRect();return input.left>=box.left-1&&input.right<=box.right+1&&input.top>=box.top+12;})}));expect(layout.overflow).toBe(false);expect(layout.fields).toEqual([true,true,true,true,true]);
 const preview=panel.getByRole('button',{name:'Preview native terminal behavior',exact:true});await revealPagedControl(preview);await expect(preview).toBeEnabled();await preview.click();const review=panel.getByRole('region',{name:'Native edit preview',exact:true});await expect(review).toContainText('call_button');const accept=review.getByRole('button',{name:'Accept as new source revision',exact:true});await revealPagedControl(accept);await accept.click();await expect(type).toHaveValue('call_button');
 const restore=panel.getByRole('button',{name:'Restore before-edit tag',exact:true});await revealPagedControl(restore);await restore.click();await expect(type).toHaveValue('toggle_switch');await revealPagedControl(accept);await accept.click();await expect(type).toHaveValue('call_button');await page.keyboard.press('Control+s');
 expect(await page.evaluate(()=>JSON.stringify((window as any).__sparkMock.projects.a.project.studio))).toBe(roles);expect(await page.evaluate(()=>(window as any).__sparkMock.controlCalls)).toEqual([{kind:'controlSettings',settings:{controlType:'call_button',trigger:'destroyed',callValue:.75,automaticActivationRadius:3.5,delaySeconds:1.25},sourceSha256:'a'.repeat(64)}]);
 await page.evaluate(()=>(window as any).__sparkMock.controlRequired=true);await revealPagedControl(panel.getByRole('button',{name:'Refresh source',exact:true}));await panel.getByRole('button',{name:'Refresh source',exact:true}).click();await expect(trigger.locator('option[value=destroyed]')).toHaveJSProperty('disabled',true);await expect(preview).toBeDisabled();await revealPagedControl(trigger);await trigger.selectOption('touched_by_player');await trigger.focus();await page.keyboard.press('ArrowDown');await expect(trigger).toHaveValue('touched_by_player');await expect(preview).toBeEnabled();
 await page.evaluate(()=>(window as any).__sparkMock.controlIssue='Shared source must be edited by its owning window');const refresh=panel.getByRole('button',{name:'Refresh source',exact:true});await revealPagedControl(refresh);await refresh.click();await expect(type).toBeDisabled();await expect(preview).toBeDisabled();expect(errors).toEqual([]);expect(consoleErrors).toEqual([]);expect(missionBefore).not.toBe(roles);
});


test('machine type and transition timing use the reviewed native source workflow', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, mock = w.__sparkMock, invoke = w.__TAURI_INTERNALS__.invoke;
    const original = {machineType:'gear',powerTransitionTime:3,powerAccelerationTime:0,positionTransitionTime:1,
      positionAccelerationTime:0,depoweredPositionTransitionTime:0,depoweredPositionAccelerationTime:0};
    let settings = structuredClone(original), sha = 'a'.repeat(64), history: any[] = [], proposal: any, receipt: any;
    const tag = mock.projects.a.inspection.tags[0];
    tag.class = 'mach';
    tag.path = 'devices/test';
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any = {}) => {
      if (command === 'native_tag_context') return {projectId:args.projectId,buildId:'owned-machine',
        tag:'devices/test.device_machine',class:'mach',sourceTarget:'gbx-custom',tagSha256:sha,
        machineSettings:structuredClone(settings),history:structuredClone(history),canEdit:false,canRepair:false};
      if (command === 'native_operation_preview' && args.operation.kind === 'machineSettings') {
        if (args.operation.sourceSha256 !== sha) throw Error('Stale machine source');
        proposal = structuredClone(args.operation.settings);
        return receipt = {id:'machine-review',tag:'devices/test.device_machine',toolId:'synthetic-invader',
          beforeSha256:sha,afterSha256:'b'.repeat(64),changedBytes:6,
          fieldChanges:[{before:settings.machineType,after:proposal.machineType}],currentState:'before',
          detail:'Reviewed machine type and transition fields'};
      }
      if (command === 'native_operation_accept' && args.operationId === 'machine-review') {
        settings = structuredClone(args.restore ? original : proposal);
        sha = (args.restore ? 'a' : 'b').repeat(64);
        receipt.currentState = args.restore ? 'before' : 'after';
        history = [structuredClone(receipt)];
        return {operationId:'machine-review',revisionId:'machine-revision',tagsDirectory:'owned/tags',files:1,
          restored:args.restore,detail:'Selected native machine revision'};
      }
      return invoke(command,args);
    };
  });
  await openFixture(page);
  await page.getByRole('tab',{name:'Native Output',exact:true}).click();
  const panel = page.getByRole('tabpanel',{name:'Native Output',exact:true}).locator('.native-tag-operations');
  await panel.locator(':scope > summary').click();
  const type = panel.getByRole('combobox',{name:'Machine type',exact:true});
  await revealPagedControl(type);
  await expect(type).toHaveValue('gear');
  await type.selectOption('platform');
  const ramp = panel.getByRole('spinbutton',{name:'Powered position acceleration',exact:true});
  await ramp.fill('0.125');
  await panel.getByRole('button',{name:'Preview native machine behavior'}).click();
  const review = panel.getByRole('region',{name:'Native edit preview',exact:true});
  await expect(review).toContainText('platform');
  await review.getByRole('button',{name:'Accept as new source revision'}).click();
  await expect(ramp).toHaveValue('0.125');
  await panel.getByRole('button',{name:'Restore before-edit tag',exact:true}).click();
  await expect(type).toHaveValue('gear');
  await expect(ramp).toHaveValue('0');
});

for(const missing of [false,true])test('projectile choices distinguish tank shell, rocket and duplicate bullets'+(missing?' with an unresolved current reference':''),async({page})=>{
 await mockDesktop(page);await page.evaluate(missing=>{
  const w=window as any,open=w.__sparkMock.projects.a,template=open.inspection.tags[0];
  const invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command!=='preview_owned_object_model')return invoke(command,args);
   return{sourceSha256:args.sourceSha256,objectTagId:args.tagId,modelTagId:700,resourceSha256:null,mesh:{label:'Synthetic weapon model',source:'halo-model-untextured',positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],materialRanges:[]},tags:[]};
  };
  template.fields=[{key:'projectile',label:'Trigger 1 · projectile',offset:4,kind:'reference',value:missing?999:10,min:0,max:4294967295,unit:'',targetClass:'proj'}];
  open.inspection.tags=[template,...[{id:10,path:'weapons/pistol/bullet',class:'proj'},{id:11,path:'vehicles/scorpion/bullet',class:'proj'},{id:12,path:'weapons/rocket launcher/rocket',class:'proj'},{id:13,path:'vehicles/scorpion/tank shell',class:'proj'},{id:14,path:'wrong-class/rocket',class:'weap'},{id:15,path:'vehicles/scorpion/nested/with a long custom folder name/'+ 'unbrokenfolder'.repeat(7)+'/squad cannon projectile',class:'proj'}].map((tag,index)=>({...template,...tag,index:index+1,fields:[],references:[]}))];
 },missing);await openFixture(page);
 const picker=page.getByRole('combobox',{name:'Trigger 1 · projectile',exact:true});
 await expect(picker).toHaveValue(missing?'999':'10');
 await page.setViewportSize({width:800,height:650});
 await expect(page.getByRole('region',{name:'Actual model preview',exact:true})).toBeVisible();
 const shortHeight=(await picker.boundingBox())!.height;
 await picker.press('Space');
 await expect(picker.getByRole('option',{name:'tank shell · vehicles/scorpion',exact:true})).toHaveCount(1);await expect(picker.getByRole('option',{name:'rocket · weapons/rocket launcher',exact:true})).toHaveCount(1);await expect(picker.getByRole('option',{name:'bullet · weapons/pistol',exact:true})).toHaveCount(1);await expect(picker.getByRole('option',{name:'bullet · vehicles/scorpion',exact:true})).toHaveCount(1);await expect(picker.locator('option[value="14"]')).toHaveCount(0);
 if(missing)await expect(picker.getByRole('option',{name:'Unresolved reference · 999',exact:true})).toHaveAttribute('disabled','');
 if(!missing){
  const longOption=picker.locator('option[value="15"]');
  await expect(picker).toHaveJSProperty('value','10');
  await expect(longOption).toBeVisible();
  await longOption.scrollIntoViewIfNeeded();
  const optionText=await longOption.evaluate(option=>{
   const label=option.querySelector('span')!;
   const range=document.createRange();
   range.selectNodeContents(label);
   const lines=Array.from(range.getClientRects()),bounds=option.getBoundingClientRect();
   const select=option.closest('select')!.getBoundingClientRect();
   const lastLine=lines.at(-1)!,point={x:lastLine.right-2,y:(lastLine.top+lastLine.bottom)/2};
   return {
    lines:new Set(lines.map(rect=>rect.top)).size,
    fits:lines.every(rect=>rect.right<bounds.right&&rect.left>bounds.left),
    widerThanField:bounds.width>select.width,
    withinWindow:bounds.left>=0&&bounds.right<=innerWidth,
    tailIsClickable:option.contains(document.elementFromPoint(point.x,point.y)),
    point,
   };
  });
  expect(optionText.lines).toBeGreaterThan(1);
  expect(optionText.fits).toBe(true);
  expect(optionText.withinWindow).toBe(true);
  expect(optionText.widerThanField).toBe(true);
  expect(optionText.tailIsClickable).toBe(true);
  expect(await picker.evaluate(select=>getComputedStyle(select,'::picker(select)').borderBottomRightRadius))
   .toBe(await picker.evaluate(select=>getComputedStyle(select).borderBottomRightRadius));
  await page.mouse.click(optionText.point.x,optionText.point.y);
  await expect(picker).toHaveValue('15');
  const selectedPath=page.locator('.property-projectile-picker .property-projectile-path');
  await expect(selectedPath).toHaveText(/^vehicles\/scorpion\/nested\/.+\/squad cannon projectile$/);
  await expect.poll(async()=>(await picker.boundingBox())!.height).toBeGreaterThan(shortHeight);
  const cdp=await page.context().newCDPSession(page);
  for(const [width,scale] of [[800,1],[800,1.5],[1500,1]]){
   await cdp.send("Emulation.setDeviceMetricsOverride",{width:Math.floor(width/scale),height:Math.floor(650/scale),deviceScaleFactor:scale,mobile:false});
   await selectedPath.scrollIntoViewIfNeeded();
   const wrap=await selectedPath.evaluate(label=>{
    const trigger=label.parentElement!,select=trigger.querySelector('select')!,arrow=trigger.querySelector('svg')!,row=select.closest('.property-row')!;
    const range=document.createRange();
    range.selectNodeContents(label);
    const bounds=select.getBoundingClientRect(),icon=arrow.getBoundingClientRect();
    const rects=Array.from(range.getClientRects()),last=rects.at(-1)!;
    const hit=document.elementFromPoint((last.left+last.right)/2,(last.top+last.bottom)/2);
    return {
     lines:rects.length,
     fits:rects.every(rect=>rect.left>bounds.left&&rect.top>bounds.top&&rect.right<icon.left&&rect.bottom<bounds.bottom),
     roomForArrow:icon.right<bounds.right,
     inputAtText:hit===select,
     hit:hit?.className ?? null,
     overflow:row.scrollWidth-row.clientWidth,
    };
   });
   expect(wrap.lines).toBeGreaterThan(1);
   expect(wrap.fits).toBe(true);
   expect(wrap.roomForArrow).toBe(true);
   expect(wrap.inputAtText, JSON.stringify({width,scale,...wrap})).toBe(true);
   expect(wrap.overflow, JSON.stringify({width,scale,...wrap})).toBeLessThanOrEqual(1);
  }
  await picker.press('Space');
  await longOption.scrollIntoViewIfNeeded();
  expect(await longOption.evaluate(option=>{
   const bounds=option.getBoundingClientRect(),range=document.createRange();
   range.selectNodeContents(option.querySelector('span')!);
   const tail=Array.from(range.getClientRects()).at(-1)!;
   return bounds.left>=8&&bounds.right<=innerWidth-8&&tail.right<=bounds.right-8&&
     option.contains(document.elementFromPoint(tail.right-2,(tail.top+tail.bottom)/2));
  })).toBe(true);
  await picker.press('Escape');
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await cdp.detach();
  await page.keyboard.press('Control+z');
  await expect(picker).toHaveValue('10');
 }else{
  await page.keyboard.press('Escape');
 }
 await picker.selectOption('13');await expect(picker).toHaveValue('13');await expect(page.locator('.property-diff')).toContainText('vehicles/scorpion/tank shell');await page.keyboard.press('Control+z');await expect(picker).toHaveValue(missing?'999':'10');await page.keyboard.press('Control+y');await expect(picker).toHaveValue('13');await picker.selectOption('12');await picker.press('Tab');await page.keyboard.press('Control+s');await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.tagEdits)).toEqual([{tagId:1,fieldKey:'projectile',value:12}]);
});

test('OpenCE Forge layout import preserves unsupported records through Undo, Save and export', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open=(window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion=609;
    open.inspection.header.version=609;
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const panel=page.locator('.forge-sidecar-panel');
  await page.getByRole('button',{name:'Forge layouts',exact:true}).click({timeout:6000});
  await expect(panel.getByLabel('Import Forge layout')).toBeVisible();
  const source='[OpenCE Forge Map]\r\nBase Map: custom_maps\\test\r\n[ForgeState]\r\n'
    +'OBJECT|2003132784|0|0|1.0000|2|3|0|0.25|0|-1|weapons\\test\r\nOBJECT_PROPS|0|1|5|3|0|0|0\nSPAWN|0|0|1|0|0|0';
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'test-forge.txt',mimeType:'text/plain',buffer:Buffer.from(source)});
  await expect(panel).toContainText('test-forge.txt');
  await expect(panel.getByRole('button',{name:'Export text layout as HMV'})).toBeDisabled();
  await expect(panel.getByRole('status')).toContainText('1 editable placements · 2 other records preserved.');
  await page.keyboard.press('Control+z');
  await expect(panel.getByLabel('Import Forge layout')).toBeVisible();
  await page.keyboard.press('Control+y');
  await expect(panel.getByRole('button',{name:'Export Forge layout copy'})).toBeEnabled();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.text)).toBe(source);
  await page.locator('.hierarchy').getByRole('button',{name:'test',exact:true}).click();
  await page.getByRole('button',{name:'Transform',exact:true}).click();
  const x=page.getByRole('spinbutton',{name:'Position X',exact:true});
  await x.fill('5');
  await x.press('Enter');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scene.find((row:any)=>row.id.startsWith('forge-sidecar:'))?.position)).toEqual([5,2,3]);
  await page.getByRole('button',{name:'Forge layouts',exact:true}).click();
  const downloading=page.waitForEvent('download',{timeout:8000}).catch(()=>null);
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const file=await downloading;
  expect(file,await panel.innerText()).not.toBeNull();
  expect(file!.suggestedFilename()).toBe('test-forge-spark.txt');
  const fs=await import('node:fs/promises');
  expect(await fs.readFile((await file!.path())!,'utf8')).toBe(source.replace('|1.0000|2|3|','|5|2|3|'));
});

test('Forge converts a Forerunner text layout on the exact Xbox base by keyboard', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open=(window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion=5;
    open.inspection.header.version=5;
    open.inspection.header.scenarioType=1;
    open.inspection.header.name='bloodgulch';
    open.inspection.header.crc32=56503715;
    open.inspection.scenarioPath='levels\\test\\bloodgulch\\bloodgulch';
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const panel=page.locator('.forge-sidecar-panel');
  await page.getByRole('button',{name:'Forge layouts',exact:true}).click();
  const source='[OpenCE Forge Map]\r\nForgeSource=UserCreated\r\nMap Name: bloodgulch\r\nBase Map: bloodgulch\r\nAuthor: Forerunner\r\n[ForgeState]\r\n'
    +'OBJECT|2003132784|0|0|1|2|3|0.25|0.5|-0.125|1|weapons\\test\r\n';
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'forge-bloodgulch.txt',mimeType:'text/plain',buffer:Buffer.from(source)});
  await expect(panel.getByText('Use the HMV in Chupathingy’s local Forge',{exact:false})).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.text)).toBe(source);
  const [download]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:'Export text layout as HMV'}).press('Enter')]);
  expect(download.suggestedFilename()).toBe('bloodgulch-converted.hmv');
  const fs=await import('node:fs/promises');
  const bytes=await fs.readFile((await download.path())!);
  const {readHmv}=await import('../../src/forgeHmv');
  const read=readHmv(Array.from(bytes),{header:{version:5,scenarioType:1,name:'bloodgulch',crc32:56503715}});
  expect(read.objectRecords).toMatchObject([{
    path:'weapons\\test',position:[1,2,3],rotation:[0.25,-0.5,-0.125],
    properties:{team:1,respawnSeconds:0,placeAtStart:true,physics:'normal'},
  }]);
});

test('Spark creates and authors HMV placements from a selected base-map object', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open = (window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion = 5;
    open.inspection.header.version = 5;
    open.inspection.header.crc32 = 123456;
    open.project.scene = [{id:'native-weapon',name:'Base-map weapon',kind:'Weapon',tagId:1,
      position:[4,2,3],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:20,assetId:null}];
    open.inspection.objects = structuredClone(open.project.scene);
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const panel = page.locator('.forge-sidecar-panel');
  const openLayout = page.getByRole('button',{name:'Forge layouts',exact:true});
  await openLayout.click({timeout:6000});
  const create = panel.getByRole('button',{name:'Create HMV from selected object'});
  await expect(create).toBeDisabled();
  await page.locator('.hierarchy').getByRole('button',{name:'Base-map weapon',exact:true}).click();
  await openLayout.click();
  await expect(create).toBeEnabled();
  await create.click();
  await openLayout.click();
  await expect(panel.getByRole('status')).toContainText('1 editable placements');
  await panel.getByRole('button',{name:'Add selected object to HMV'}).click();
  await openLayout.click();
  await expect(panel.getByRole('status')).toContainText('2 editable placements');
  await page.keyboard.press('Control+z');
  await expect(panel.getByRole('status')).toContainText('1 editable placements');
  await page.keyboard.press('Control+y');
  await expect(panel.getByRole('status')).toContainText('2 editable placements');
  await page.locator('.hierarchy').getByRole('button',{name:'test',exact:true}).last().click();
  await page.getByRole('button',{name:'Transform',exact:true}).click();
  await expect(page.getByRole('spinbutton',{name:'Scale X',exact:true})).toBeDisabled();
  await page.locator('.inspector-actions').getByRole('button',{name:'Remove',exact:true}).click();
  await openLayout.click();
  await expect(panel.getByRole('status')).toContainText('1 editable placements');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.recordKeys.length)).toBe(1);
  await expect(page.locator('.hierarchy').getByRole('button',{name:'Base-map weapon',exact:true})).toBeVisible();
  await page.locator('.hierarchy').getByRole('button',{name:'test',exact:true}).click();
  await openLayout.click();
  const placement = panel.getByRole('group',{name:'Placement properties'});
  const target = panel.getByRole('button',{name:'Export for Forerunner',exact:true});
  await placement.getByLabel('Team').selectOption('1');
  await placement.getByLabel('Physics').selectOption('fixed');
  await expect(target).toBeDisabled();
  const hosted = panel.getByRole('button',{name:'Export for Forerunner hosted physics',exact:true});
  await hosted.click();
  await expect(panel).toContainText('Review a Forerunner build with hosted Forge Fixed and Phased physics');
  await page.evaluate(() => {
    const w = window as any, previous = w.__TAURI_INTERNALS__.invoke;
    const sha = 'f'.repeat(64);
    const registration = {id:'hosted-forge',runtimeId:'openCe',root:'D:/Native',executable:'D:/Native/halo.exe',
      reviewedCompanion:{executableSha256:sha,dependencySha256:'c'.repeat(64),
        capabilities:{native_features:['forge.hmv_base_placements.v1', 'forge.hmv_host_physics.v1']}}};
    w.__sparkMock.staleHostedForge = true;
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if (command === 'list_runtime_registrations') return [registration];
      if (command === 'inspect_runtime_registration' && args.registration.id === registration.id) {
        if (w.__sparkMock.staleHostedForge) throw Error('SDL changed');
        return {registrationId:registration.id,validation:'pass',executableSha256:sha};
      }
      return previous(command,args);
    };
  });
  await hosted.click();
  await expect(panel).toContainText('The reviewed Hosted Forge runtime changed or is unavailable.');
  await page.evaluate(() => { (window as any).__sparkMock.staleHostedForge = false; });
  const hostedDownload = page.waitForEvent('download');
  await hosted.click();
  const hostedFile = await hostedDownload;
  const { readFile } = await import('node:fs/promises');
  const hostedBytes = await readFile((await hostedFile.path())!);
  expect(hostedFile.suggestedFilename()).toBe('import.hmv');
  expect(hostedBytes.readUInt16LE(4)).toBe(7);
  expect(hostedBytes[64 + 5 + hostedBytes[68] + 34]).toBe(0x11);
  expect(hostedBytes.readUInt32LE(60)).toBe(crc32(hostedBytes.subarray(64)));
  const guestSetup = panel.locator('.forerunner-guest-forge');
  await guestSetup.locator(':scope > summary').click();
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if (command !== 'list_runtime_registrations') return invoke(command,args);
      const profiles = await invoke(command,args);
      profiles[0].reviewedCompanion.capabilities.native_features.push('forge.guest_rotate.v1');
      return profiles;
    };
  });
  const checkGuest = guestSetup.getByRole('button',{name:'Check reviewed runtime',exact:true});
  await page.evaluate(() => { (window as any).__sparkMock.staleHostedForge = true; });
  await checkGuest.click();
  await expect(guestSetup).toContainText('The reviewed guest Forge runtime changed or is unavailable');
  await page.evaluate(() => { (window as any).__sparkMock.staleHostedForge = false; });
  await checkGuest.click();
  await expect(guestSetup.getByRole('status')).toHaveText(/ · Rotation$/);
  await expect(guestSetup).toContainText('network.forge_guest_edits = true');
  await expect(guestSetup).toContainText('Rotate Aimed Copy');
  await expect(guestSetup).not.toContainText('Move Selected Copy');
  await expect(guestSetup).not.toContainText('Change Physics');
  await placement.getByLabel('Physics').blur();
  await page.keyboard.press('Control+z');
  await expect(placement.getByLabel('Physics')).toHaveValue('normal');
  await expect(target).toBeEnabled();
  await expect(hosted).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(target).toBeDisabled();
  await placement.getByLabel('Physics').selectOption('normal');
  const timer = placement.getByRole('spinbutton',{name:'Respawn delay (seconds)'});
  await timer.fill('15');
  await timer.press('Enter');
  await expect(target).toBeDisabled();
  await timer.fill('0');
  await timer.press('Enter');
  await expect(target).toBeEnabled();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes[84])).toBe(1);
  const downloaded = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export for Forerunner',exact:true}).click();
  const file = await downloaded;
  const fs=await import('node:fs/promises');
  const output = await fs.readFile((await file.path())!);
  expect(file.suggestedFilename()).toBe('import.hmv');
  expect(output.readUInt32LE(44)).toBe(123456);
  expect(output.readUInt16LE(52)).toBe(1);
  expect(output.readInt8(64 + 5 + output[68] + 3)).toBe(1);
  expect(output.readUInt32LE(60)).toBe(crc32(output.subarray(64)));
  await placement.getByLabel('Physics').selectOption('fixed');
  const startLive = panel.getByRole('button', {name:'Start private LAN Live Link',exact:true});
  await startLive.click();
  await expect(panel).toContainText('Review a Forerunner build with private LAN Live Link');
  await page.evaluate(() => {
    const w = window as any, previous = w.__TAURI_INTERNALS__.invoke;
    const sha = 'd'.repeat(64);
    const registration = {id:'live-forge',runtimeId:'openCe',root:'D:/Native',
      reviewedCompanion:{executableSha256:sha,capabilities:{native_features:['forge.hmv_live_fixed_network_objects.v1']}}};
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if (command === 'list_runtime_registrations') return [registration];
      if (command === 'inspect_runtime_registration') return {registrationId:registration.id,validation:'pass',executableSha256:sha};
      if (command === 'start_forge_live') { w.__sparkMock.liveForgeStart = args; return; }
      if (command === 'exchange_forge_live') return null;
      return previous(command,args);
    };
  });
  await startLive.click();
  await expect(panel).toContainText(/Forge . Create Session/);
  const launched = await page.evaluate(() => (window as any).__sparkMock.liveForgeStart);
  expect(launched).toMatchObject({projectId:'a',registrationId:'live-forge'});
  expect(launched.layout.slice(48,54)).toEqual([0,0,1,0,1,0]);
  expect(launched.layout.slice(64,68)).toEqual([112,97,101,119]);
  await panel.getByRole('button', {name:'Stop Live Link',exact:true}).click();
  await expect(startLive).toBeEnabled();
});

test('campaign Live Link binds one authored scenery and waits for host readback', async ({page}) => {
  await mockDesktop(page);
  const {emptyHmv,readHmv} = await import('../../src/forgeHmv');
  const multiplayer = {header:{name:'b30',version:5,scenarioType:1,crc32:123456}};
  const campaign = {header:{...multiplayer.header,scenarioType:0}};
  const content = readHmv(Array.from(emptyHmv(multiplayer)),multiplayer);
  const layout = content.append('scen','scenery/c_storage/c_storage'.replaceAll('/','\\'),[4,2,3],[0,0,0]);
  const fixed = readHmv(Array.from(layout),multiplayer);
  fixed.writeProperties(0,{team:-1,physics:'fixed',respawnSeconds:0,placeAtStart:true});
  const snapshots = [4,6,4,6,5,7,5,9].map((x,index)=>{
    const state = readHmv(Array.from(fixed.finish()),multiplayer);
    state.write(0,[x,2,3],[0,0,0]);
    return Array.from(state.writeDetails({title:'Campaign test',author:'',description:'Spark Live '+(index===7?9:index+1)}));
  });
  expect(()=>readHmv(snapshots[0],campaign)).toThrow();
  expect(readHmv(snapshots[0],campaign,true).objectRecords[0].position).toEqual([4,2,3]);
  await page.evaluate(snapshots => {
    const w=window as any,mock=w.__sparkMock, open=mock.projects.a, invoke=w.__TAURI_INTERNALS__.invoke;
    const source={id:'Scenery-538',name:'c_storage · 539',kind:'Scenery',tagId:42,
      position:[4,2,3],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:20,assetId:null};
    open.project.scene=[source];
    open.project.modifiedAt='2026-12-03T10:00:00Z';
    open.project.builds=[
      {id:'accepted',timestamp:'2026-12-03T10:00:00Z',status:'validated',target:'gbx-custom',output:'fixture.map',sha256:'b'.repeat(64),message:'',projectFingerprint:'c'.repeat(64)},
      {id:'refused',timestamp:'2026-12-03T11:00:00Z',status:'failed',target:'gbx-custom',output:null,sha256:null,message:'',projectFingerprint:'d'.repeat(64)},
    ];
    open.project.source.cacheVersion=5;
    Object.assign(open.inspection.header,{name:'b30',version:5,scenarioType:0,crc32:123456});
    open.inspection.scenarioPath='levels/b30/b30';
    open.inspection.authoredObjectNames={'Scenery-538':'shaft_box_7'};
    open.inspection.objects=structuredClone(open.project.scene);
    open.inspection.tags.push({id:42,index:1,class:'scen',path:'scenery/c_storage/c_storage',
      external:false,dataOffset:100,fields:[],references:[]});
    let at=0,started=false;
    mock.campaignWrites=[];
    mock.reportCampaignCheckpoint=()=>{at=4;};
    const sha='a'.repeat(64);
    const registration={id:'campaign-forerunner',runtimeId:'openCe',reviewedCompanion:{executableSha256:sha,
      capabilities:{native_features:['forge.hmv_live_campaign_scenery.v1']}}};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='list_runtime_registrations')return [registration];
      if(command==='inspect_runtime_registration')return {registrationId:registration.id,validation:'pass',executableSha256:sha};
      if(command==='start_forge_live'){mock.campaignLaunch=args;started=true;return;}
      if(command==='exchange_forge_live'){
        if(args.stop){started=false;return null;}
        if(args.layout){
          if(JSON.stringify(args.expected)!==JSON.stringify(snapshots[at]))throw Error('Stale campaign request');
          const offset=69+args.layout[68]+4;
          mock.campaignWrites.push(new DataView(Uint8Array.from(args.layout).buffer).getFloat32(offset,true));
          at++;
        }
        return started?snapshots[at]:null;
      }
      return invoke(command,args);
    };
  },snapshots);
  await openFixture(page);
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Objects');
  await page.getByRole('button',{name:'shaft_box_7',exact:true}).click();
  await page.getByRole('button',{name:'Campaign Live Link',exact:true}).click();
  const panel=page.getByRole('region',{name:'Campaign Live Link',exact:true});
  const revisions=panel.getByRole('group',{name:'Campaign revisions'});
  await expect(revisions.locator('time')).toHaveAttribute('datetime','2026-12-03T10:00:00Z');
  await expect(revisions).toContainText('Compiled project map gbx-custom · bbbbbbbb');
  await expect(revisions).toContainText('Running game Disconnected');
  await panel.getByRole('button',{name:'Start private campaign Live Link',exact:true}).click();
  await expect(panel).toContainText('Game position 4.000, 2.000, 3.000');
  await expect(revisions).toContainText('Running game b30 · stock Xbox · Spark Live 1');
  const keep=panel.getByRole('button',{name:'Keep game position in project',exact:true});
  await expect(keep).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).__sparkMock.campaignLaunch))
    .toEqual({projectId:'a',registrationId:'campaign-forerunner',campaignObjectId:'Scenery-538',layout:[]});
  const x=panel.getByRole('spinbutton',{name:'Campaign position X',exact:true});
  await x.fill('6');await x.press('Tab');
  await panel.getByRole('button',{name:'Apply campaign position',exact:true}).click();
  await expect(panel).toContainText('Game position 6.000, 2.000, 3.000');
  await x.focus();await page.keyboard.press('Control+z');
  await expect(panel).toContainText('Game position 4.000, 2.000, 3.000');
  await page.keyboard.press('Control+Shift+z');
  await expect(panel).toContainText('Game position 6.000, 2.000, 3.000');
  expect(await page.evaluate(()=>(window as any).__sparkMock.campaignWrites)).toEqual([6,4,6]);
  expect(await page.evaluate(()=>(window as any).__sparkMock.projects.a.project.scene[0].position)).toEqual([4,2,3]);
  await expect(panel).toContainText('Project position 4.000, 2.000, 3.000');
  await keep.click();
  await expect(panel).toContainText('Project position 6.000, 2.000, 3.000');
  await expect(revisions).toContainText('Unsaved changes');
  await expect(revisions).toContainText('Running game b30 · stock Xbox · Spark Live 4');
  await expect(revisions.locator('time')).toHaveAttribute('datetime','2026-12-03T10:00:00Z');
  await expect(keep).toBeDisabled();
  expect(await page.evaluate(()=>(window as any).__sparkMock.saved)).toBeNull();
  const undo = panel.getByRole('button',{name:'Undo campaign move',exact:true});
  const redo = panel.getByRole('button',{name:'Redo campaign move',exact:true});
  const apply = panel.getByRole('button',{name:'Apply campaign position',exact:true});
  await expect(undo).toBeEnabled();
  await page.evaluate(()=>(window as any).__sparkMock.reportCampaignCheckpoint());
  await expect(panel).toContainText('Game position 5.000, 2.000, 3.000');
  await expect(panel).toContainText('Project position 6.000, 2.000, 3.000');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await x.focus();await page.keyboard.press('Control+z');
  expect(await page.evaluate(()=>(window as any).__sparkMock.campaignWrites)).toEqual([6,4,6]);
  await x.fill('7');await x.press('Tab');await apply.click();
  await expect(panel).toContainText('Game position 7.000, 2.000, 3.000');
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(panel).toContainText('Game position 5.000, 2.000, 3.000');
  await expect(redo).toBeEnabled();
  await x.fill('9');await x.press('Tab');await apply.click();
  await expect(panel).toContainText('The host reported a different revision.');
  await expect(panel).toContainText('Game position 9.000, 2.000, 3.000');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await panel.getByRole('button',{name:'Stop Live Link',exact:true}).click();
  await expect(panel.getByRole('button',{name:'Start private campaign Live Link',exact:true})).toBeEnabled();
  const savedPosition=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scene[0].position);
  await page.keyboard.press('Control+s');
  await expect.poll(savedPosition).toEqual([6,2,3]);
  await expect(revisions).not.toContainText('Unsaved changes');
  await expect(revisions.locator('time')).not.toHaveAttribute('datetime','2026-12-03T10:00:00Z');
  await expect(revisions).toContainText('Compiled project map gbx-custom · bbbbbbbb');
  await expect(revisions).toContainText('Running game Disconnected');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(savedPosition).toEqual([4,2,3]);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+s');
  await expect.poll(savedPosition).toEqual([6,2,3]);
  expect(await page.evaluate(()=>(window as any).__sparkMock.campaignWrites)).toEqual([6,4,6,7,5,9]);
});

test('Chupathingy Forge places and reopens a base-map control', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open = (window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion = 5;
    open.inspection.header.version = 5;
    open.inspection.header.crc32 = 123456;
    open.inspection.tags.push({id:42,index:1,class:'ctrl',path:'devices/power_switch',
      external:false,dataOffset:100,fields:[],references:[]});
    open.project.scene = [{id:'native-control',name:'Base-map control',kind:'Control',tagId:42,
      position:[4,2,3],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:8,rotationOffset:20,assetId:null}];
    open.inspection.objects = structuredClone(open.project.scene);
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const openLayout = page.getByRole('button',{name:'Forge layouts',exact:true});
  const panel = page.locator('.forge-sidecar-panel');
  await openLayout.click();
  await page.locator('.hierarchy').getByRole('button',{name:'Base-map control',exact:true}).click();
  await openLayout.click();
  await expect(panel.getByText('Forge places this device with its tag defaults.',{exact:false})).toBeVisible();
  await panel.getByRole('button',{name:'Create HMV from selected object'}).click();
  await openLayout.click();
  const localExport = panel.getByRole('button',{name:'Export for Forerunner Local Forge',exact:true});
  await localExport.click();
  await expect(panel.getByText('Review a Forerunner build with Local Forge support',{exact:false})).toBeVisible();
  await page.evaluate(() => {
    const w = window as any, previous = w.__TAURI_INTERNALS__.invoke;
    const sha = 'f'.repeat(64);
    const profile = {id:'local-forge',runtimeId:'openCe',root:'D:/Native',executable:'D:/Native/halo.exe',
      reviewedCompanion:{executableSha256:sha,dependencySha256:'c'.repeat(64),
        capabilities:{native_features:['forge.hmv_local_devices.v1']}}};
    w.__sparkMock.staleLocalForge = true;
    w.__TAURI_INTERNALS__.invoke = async (command:string,args:any) => {
      if (command === 'list_runtime_registrations') {
        const reported = structuredClone(profile);
        if (w.__sparkMock.localForgePhysics) reported.reviewedCompanion.capabilities.native_features.push('forge.hmv_local_physics.v1');
        return [reported];
      }
      if (command === 'inspect_runtime_registration') {
        if (w.__sparkMock.staleLocalForge) throw Error('SDL changed');
        return {registrationId:profile.id,validation:'pass',executableSha256:sha};
      }
      return previous(command,args);
    };
  });
  await localExport.click();
  await expect(panel.getByText('The reviewed Local Forge runtime changed or is unavailable.',{exact:false})).toBeVisible();
  await page.evaluate(() => { (window as any).__sparkMock.staleLocalForge = false; });
  const localPending = page.waitForEvent('download');
  await localExport.click();
  const localFile = await localPending;
  expect(localFile.suggestedFilename()).toBe('import.hmv');
  const { readFile: readLocal } = await import('node:fs/promises');
  const localBytes = await readLocal((await localFile.path())!);
  expect(localBytes.readUInt32LE(64)).toBe(0x6374726c);
  expect(localBytes.readUInt16LE(4)).toBe(1);
  const physics = panel.getByRole('group',{name:'Placement properties'}).getByLabel('Physics');
  await physics.selectOption('fixed');
  await expect(localExport).toBeEnabled();
  await localExport.click();
  await expect(panel.getByText('Review a Forerunner build with Local Forge Fixed and Phased physics',{exact:false})).toBeVisible();
  await page.evaluate(() => { (window as any).__sparkMock.localForgePhysics = true; });
  const fixedPending = page.waitForEvent('download');
  await localExport.click();
  const fixedExport = await readLocal((await (await fixedPending).path())!);
  const recordStart = 64 + 5 + fixedExport[68];
  expect(fixedExport.readUInt16LE(4)).toBe(7);
  expect(fixedExport[recordStart + 34]).toBe(0x11);
  await physics.selectOption('phased');
  const phasedPending = page.waitForEvent('download');
  await localExport.click();
  const phasedExport = await readLocal((await (await phasedPending).path())!);
  expect(phasedExport[recordStart + 34]).toBe(0x21);
  await page.keyboard.press('Control+z');
  await expect(physics).toHaveValue('fixed');
  await physics.blur();
  await page.keyboard.press('Control+z');
  await expect(physics).toHaveValue('normal');
  await page.keyboard.press('Control+y');
  await expect(physics).toHaveValue('fixed');
  await expect(panel.getByRole('button',{name:'Export for Forerunner',exact:true})).toBeDisabled();
  await expect(panel.getByText('Forerunner’s standard HMV import does not place devices.',{exact:false})).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes[4])).toBe(7);
  const pending = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const file = await pending;
  const { readFile } = await import('node:fs/promises');
  const output = await readFile((await file.path())!);
  expect(output.readUInt32LE(64)).toBe(0x6374726c);
  expect(output.readFloatLE(64+5+output[68]+4)).toBe(5);
  expect(output.readUInt32LE(60)).toBe(crc32(output.subarray(64)));
  await panel.getByRole('button',{name:'Remove layout from project'}).click();
  await panel.getByLabel('Import Forge layout').setInputFiles({
    name:'control.hmv', mimeType:'application/octet-stream', buffer:output,
  });
  await expect(panel.getByRole('status')).toContainText('1 editable placements');
  await page.locator('.hierarchy').getByRole('button',{name:'power_switch',exact:true}).click();
  await openLayout.click();
  await expect(physics).toHaveValue('fixed');
});

test('Forerunner HREC camera keys enter the normal Machinima timeline and Undo',async({page})=>{
  await mockDesktop(page);
  await openFixture(page);
  const identity=await page.evaluate(()=>{
    const row=(window as any).__sparkMock.projects.a.inspection;
    return {map:row.header.name.toLowerCase(),sha:row.sha256};
  });
  const u32=(v:number)=>{const b=Buffer.alloc(4);b.writeUInt32LE(v);return b;};
  const text=(v:string)=>Buffer.concat([Buffer.from([Buffer.byteLength(v)]),Buffer.from(v)]);
  const record=(kind:number,data:Buffer)=>Buffer.concat([Buffer.from([kind]),u32(data.length),data]);
  const frame=(tick:number,x:number,zoom=false)=>{
    const sample=Buffer.alloc(26); sample[1]=zoom?8:0;
    sample.writeFloatLE(x,2);sample.writeInt16LE(1600,14);sample[20]=255;
    return record(4,Buffer.concat([u32(tick),Buffer.from([1]),sample]));
  };
  const map=record(1,Buffer.concat([u32(0),Buffer.from([60,0,0]),text(identity.map),Buffer.from([0])]));
  const exact=record(16,Buffer.concat([Buffer.from([1,0]),Buffer.from(identity.sha,'hex')]));
  const payload=Buffer.concat([map,exact,frame(0,0),frame(15,2),frame(30,4,true),frame(45,6)]);
  const hrec=Buffer.concat([Buffer.from('HREC'),u32(2),Buffer.from('R'),u32(payload.length),u32(payload.length),payload]);
  await chooseTool(page,'Machinima');
  await openDrawer(page,'Camera keys');
  const box=page.locator('.director-shots');
  await box.getByText('Take files',{exact:true}).click();
  const summary=box.getByText('Forerunner camera takes',{exact:true,includeHidden:true});
  await revealPagedControl(summary);await summary.click();
  await box.locator('input[type=file][accept^=".hrec"]').setInputFiles({name:'Opening.hrec',mimeType:'application/octet-stream',buffer:hrec});
  await expect(box.getByRole('textbox',{name:'Take name'})).toHaveValue('Opening');
  const start=box.getByRole('spinbutton',{name:'Start tick',exact:true});
  const end=box.getByRole('spinbutton',{name:'End tick',exact:true});
  await revealPagedControl(start); await start.fill('15');
  await revealPagedControl(end); await end.fill('30');
  await box.getByRole('button',{name:'Append camera take',exact:true}).click();
  await page.keyboard.press('Control+s');
  const keys=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.shots);
  await expect.poll(keys).toMatchObject([{name:'Opening · 1',cameraPosition:[2,0,1.6],durationMs:250,fov:70,easing:'cut'},{name:'Opening · 2',cameraPosition:[4,0,1.6],fov:30}]);
  const imported=await keys();
  const ranges=()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.cameraTakes??[]);
  await expect.poll(ranges).toMatchObject([{name:'Opening',firstShotId:imported[0].id,lastShotId:imported[1].id}]);
  await expect(page.locator('.director-timeline button')).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await keys())?.length??0).toBe(0);
  await expect.poll(ranges).toEqual([]);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+s');
  await expect.poll(ranges).toMatchObject([{name:'Opening'}]);

  const named=box.locator('.director-named-takes');
  const namedSummary=named.locator('summary');
  await revealPagedControl(namedSummary);
  await namedSummary.click();
  const range=named.getByRole('combobox',{name:'Preview range'});
  await revealPagedControl(range);
  await range.selectOption('');
  const name=named.getByRole('textbox',{name:'Camera take name'});
  await revealPagedControl(name);
  await name.fill('End card');
  const first=named.getByRole('combobox',{name:'First key'});
  await revealPagedControl(first);
  await first.selectOption(imported[1].id);
  const create=named.getByRole('button',{name:'Save named take'});
  await revealPagedControl(create);
  await create.click();
  await expect(page.locator('.director-timeline button')).toHaveText(['Opening · 2']);

  await openDrawer(page,'In-game recording');
  await page.getByRole('combobox',{name:'Engine playback'}).selectOption('sequence');
  await page.getByRole('checkbox',{name:'Include native engine camera controls in the next MCC build'}).check();
  await expect(page.getByRole('combobox',{name:'Native sequence take'}).locator('option:checked')).toHaveText('End card');
  await page.keyboard.press('Control+s');
  await expect.poll(ranges).toMatchObject([{name:'Opening'},{name:'End card',firstShotId:imported[1].id,lastShotId:imported[1].id}]);
  const saved=await page.evaluate(()=>(window as any).__sparkMock.saved.studio);
  expect(saved.engineMachinima).toMatchObject({enabled:true,playback:'sequence',takeId:saved.cameraTakes[1].id});

  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    const first={id:'existing',name:'Existing camera',durationMs:1000,cameraPosition:[0,0,1],lookAt:[0,1,1],fov:60,roll:0,easing:'cut'};
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command==='director_session')return {projectId:'a',revision:4,recording:false,
        composition:{shots:[first],tracking:'free',target:null,selected:first.id,playing:false,startedAtMs:0,playheadMs:0}};
      if(command==='director_update'){w.__queuedCameraRange=args;return {};}
      if(command==='director_popout')return null;
      return invoke(command,args);
    };
  });
  await openDrawer(page,'Camera keys');
  const queue=named.getByRole('button',{name:'Queue range in Recording Director ↗'});
  await revealPagedControl(queue);
  await queue.click();
  const queuedArgs=()=>page.evaluate(()=>(window as any).__queuedCameraRange);
  await expect.poll(queuedArgs).toMatchObject({revision:4,idleRequired:true,composition:{playheadMs:1000,shots:[
    {id:'existing',name:'Existing camera'},{name:'Opening · 2',cameraPosition:[4,0,1.6]}]}});
  const queued=await queuedArgs();
  expect(queued.composition.selected).toBe(queued.composition.shots[1].id);
  expect(queued.composition.selected).not.toBe(imported[1].id);
});

test('advanced HMV16 placement edits save and undo without changing its effect data', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open = (window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion = 5;
    open.inspection.header.version = 5;
    open.inspection.header.crc32 = 0;
  });
  const original = Buffer.from('SEZSRwQAQAABAAAAdGVzdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIAEwCEAAAAsn6lSXBhZXcMd2VhcG9uc1x0ZXN0AAAA/wAAgD8AAABAAABAQAAAAAAAAIA+AAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAA//8C/wAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAVGVzdCBGb3JnZQBTcGFyawAAAA==','base64');
  const recordAt = 64+5+original[68];
  const metaAt = original.length-original.readUInt16LE(54);
  const tag = Buffer.from('effects/test'.replace('/','\\'));
  const reference = Buffer.concat([Buffer.from('effe'.split('').reverse().join('')),Buffer.from([tag.length]),tag]);
  const effect = Buffer.alloc(48);
  effect.writeUInt16LE(1);
  effect[2]=23;
  effect.writeFloatLE(1,4);
  effect[39]=5;
  const input = Buffer.concat([original.subarray(0,recordAt),reference,original.subarray(recordAt,metaAt),effect,original.subarray(metaAt)]);
  input.writeUInt16LE(16,4);
  input.writeUInt16LE(2,50);
  input.writeUInt16LE(3,52);
  input.writeUInt32LE(input.length-64,56);
  input.writeUInt32LE(crc32(input.subarray(64)),60);

  await openFixture(page);
  await chooseTool(page,'Level editor');
  await page.getByRole('button',{name:'Forge layouts',exact:true}).click();
  const panel=page.locator('.forge-sidecar-panel');
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'effect.hmv',mimeType:'application/octet-stream',buffer:input});
  await panel.getByText('Edit advanced Forge placements',{exact:true}).click();
  const position=panel.getByRole('spinbutton',{name:'X',exact:true});
  await expect(position).toHaveValue('1');
  await position.fill('9.25');
  await panel.getByRole('button',{name:'Apply advanced placement',exact:true}).click();
  await page.keyboard.press('Control+z');
  await expect(position).toHaveValue('1');
  await page.keyboard.press('Control+y');
  await expect(position).toHaveValue('9.25');
  await page.keyboard.press('Control+s');
  const at=recordAt+reference.length+96;
  await expect.poll(async()=>{
    const bytes=await page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes);
    return bytes ? Buffer.from(bytes).readFloatLE(at+4) : null;
  }).toBe(9.25);
  const saved=Buffer.from(await page.evaluate(()=>(window as any).__sparkMock.saved.forgeSidecar.bytes));
  expect(saved.subarray(at+20)).toEqual(input.subarray(at+20));
  await expect(panel.getByRole('button',{name:'Export for Forerunner',exact:true})).toBeDisabled();
});

test('Chupathingy Forge .hmv uses the shared history, Save and lossless export controls', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const open = (window as any).__sparkMock.projects.a;
    open.project.source.cacheVersion = 5;
    open.inspection.header.version = 5;
    open.inspection.header.crc32 = 0;
  });
  await openFixture(page);
  await chooseTool(page,'Level editor');
  const panel = page.locator('.forge-sidecar-panel');
  const openLayout = page.getByRole('button',{name:'Forge layouts',exact:true});
  await openLayout.click({timeout:6000});
  const source = Buffer.from('SEZSRwQAQAABAAAAdGVzdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAIAEwCEAAAAsn6lSXBhZXcMd2VhcG9uc1x0ZXN0AAAA/wAAgD8AAABAAABAQAAAAAAAAIA+AAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAA//8C/wAAgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAVGVzdCBGb3JnZQBTcGFyawAAAA==','base64');
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'test-forge.hmv',mimeType:'application/octet-stream',buffer:source});
  await expect(panel.getByRole('status')).toContainText('1 editable placements · 1 other records preserved.');
  await expect(panel.getByRole('button',{name:'Export for Forerunner',exact:true})).toBeDisabled();
  await expect(panel).toContainText('Forerunner cannot import record 1.');
  await page.keyboard.press('Control+z');
  await expect(panel.getByLabel('Import Forge layout')).toBeVisible();
  await page.keyboard.press('Control+y');
  await expect(panel).toContainText('test-forge.hmv');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes)).toEqual(Array.from(source));

  await page.locator('.hierarchy').getByRole('button',{name:'test',exact:true}).click();
  await page.getByRole('button',{name:'Transform',exact:true}).click();
  const x = page.getByRole('spinbutton',{name:'Position X',exact:true});
  await x.fill('8');
  await x.press('Enter');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scene.find((row:any)=>row.id.startsWith('forge-sidecar:'))?.position)).toEqual([8,2,3]);
  await openLayout.click();
  const downloading = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('test-forge-spark.hmv');
  const fs = await import('node:fs/promises');
  const output = await fs.readFile((await file.path())!);
  expect(output.readFloatLE(85)).toBe(8);
  expect(output.subarray(129)).toEqual(source.subarray(129));
  expect(output.readUInt32LE(60)).not.toBe(source.readUInt32LE(60));

  await panel.getByRole('button',{name:'Show layout spawns'}).click();
  await expect(panel.getByRole('status')).toContainText('2 editable placements');
  const spawnFields = panel.getByRole('group',{name:'Player spawn properties'});
  await spawnFields.getByLabel('Spawn team').selectOption('1');
  await spawnFields.getByLabel('Infection').check();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes[160])).toBe(32);
  const spawnExport = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const spawnOutput = await fs.readFile((await (await spawnExport).path())!);
  expect(spawnOutput.readInt8(132)).toBe(1);
  expect(spawnOutput.readUInt16LE(160)).toBe(32);
  expect(spawnOutput.subarray(81,129)).toEqual(output.subarray(81,129));

  await panel.getByRole('button',{name:'Add teleporter pair near selection'}).click();
  await expect(panel.getByRole('status')).toContainText('4 editable placements');
  const teleporterFields = panel.getByRole('group',{name:'Teleporter properties'});
  await teleporterFields.getByLabel('Channel for linked endpoints').selectOption('7');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes[180])).toBe(7);
  const teleporterExport = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const teleporterOutput = await fs.readFile((await (await teleporterExport).path())!);
  expect(teleporterOutput.readUInt16LE(4)).toBe(5);
  expect(teleporterOutput.subarray(177,181)).toEqual(Buffer.from([255,255,7,7]));
  expect(teleporterOutput.subarray(225,229)).toEqual(Buffer.from([255,255,8,7]));

  await panel.getByLabel('Forge objective type').selectOption('3');
  await panel.getByRole('button',{name:'Add objective near selection'}).click();
  await expect(panel.getByRole('status')).toContainText('5 editable placements');
  const checkpoint = panel.getByRole('group',{name:'Race checkpoint'});
  await checkpoint.getByLabel('Checkpoint order').selectOption({value:'6'});
  await expect(checkpoint.getByLabel('Checkpoint order')).toHaveValue('6');
  await page.locator('.hierarchy').getByRole('button',{name:'Race checkpoint',exact:true}).click();
  await page.keyboard.press('Control+z');
  await openLayout.click();
  await expect(checkpoint.getByLabel('Checkpoint order')).toHaveValue('0');
  await page.keyboard.press('Control+y');
  await expect(checkpoint.getByLabel('Checkpoint order')).toHaveValue('6');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes[276])).toBe(6);
  const objectiveExport = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  const objectiveOutput = await fs.readFile((await (await objectiveExport).path())!);
  expect(objectiveOutput.readUInt16LE(4)).toBe(6);
  expect(objectiveOutput.subarray(273,277)).toEqual(Buffer.from([255,255,5,6]));
  expect(objectiveOutput[306]).toBe(3);
  expect(objectiveOutput.subarray(64,273)).toEqual(teleporterOutput.subarray(64,273));
  await panel.getByRole('button',{name:'Remove layout from project'}).click();
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'objectives.hmv',mimeType:'application/octet-stream',buffer:objectiveOutput});
  await panel.getByRole('button',{name:'Show layout objectives'}).click();
  await expect(checkpoint.getByLabel('Checkpoint order')).toHaveValue('6');

  await panel.getByRole('button',{name:'Remove layout from project'}).click();
  const supported = Buffer.concat([source.subarray(0,129),source.subarray(177)]);
  supported.writeUInt8(1,111);
  supported.writeUInt16LE(1,4);
  supported.writeUInt32LE(0,8);
  supported.writeUInt16LE(1,52);
  supported.writeUInt32LE(supported.length-64,56);
  supported.writeUInt32LE(crc32(supported.subarray(64)),60);
  await panel.getByLabel('Import Forge layout').setInputFiles({name:'forerunner.hmv',mimeType:'application/octet-stream',buffer:supported});
  const exportForerunner = panel.getByRole('button',{name:'Export for Forerunner',exact:true});
  await expect(exportForerunner).toBeEnabled();
  const targetDownload = page.waitForEvent('download');
  await exportForerunner.click();
  const target = await targetDownload;
  expect(target.suggestedFilename()).toBe('import.hmv');
  expect(await fs.readFile((await target.path())!)).toEqual(supported);

  await panel.getByText('Layout details',{exact:true}).click();
  const title = panel.getByLabel('Layout title');
  const author = panel.getByLabel('Layout author');
  await expect(title).toHaveValue('Test Forge');
  await expect(author).toHaveValue('Spark');
  await author.fill('é'.repeat(16));
  const applyDetails = panel.getByRole('button',{name:'Apply layout details'});
  await applyDetails.click();
  await expect(panel).toContainText('31 UTF-8 bytes');
  await title.fill('Canyon route');
  await author.fill('Créateur');
  await panel.getByLabel('Layout description').fill('Original canyon placement');
  await applyDetails.click();
  await expect(panel.getByText('Canyon route',{exact:true})).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(title).toHaveValue('Test Forge');
  await page.keyboard.press('Control+y');
  await expect(author).toHaveValue('Créateur');
  await page.keyboard.press('Control+s');
  const detailsBytes = Buffer.from('Canyon route\0Créateur\0Original canyon placement\0\0');
  await expect.poll(async()=>Buffer.from(await page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.bytes ?? [])).subarray(129))
    .toEqual(detailsBytes);
  const namedExport = page.waitForEvent('download');
  await exportForerunner.click();
  const namedLayout = await fs.readFile((await (await namedExport).path())!);
  expect(namedLayout.subarray(0,54)).toEqual(supported.subarray(0,54));
  expect(namedLayout.subarray(64,129)).toEqual(supported.subarray(64,129));
  expect(namedLayout.subarray(129)).toEqual(detailsBytes);
  const replacement = panel.getByLabel('Replace current Forge layout');
  const tampered = Buffer.from(namedLayout);
  tampered.writeFloatLE(19,85);
  await replacement.setInputFiles({name:'invalid.hmv',mimeType:'application/octet-stream',buffer:tampered});
  await expect(panel).toContainText('payload checksum');
  await expect(panel).toContainText('forerunner.hmv');

  const revised = Buffer.from(tampered);
  revised.writeUInt32LE(crc32(revised.subarray(64)),60);
  await replacement.setInputFiles({name:'return-from-forge.hmv',mimeType:'application/octet-stream',buffer:revised});
  await expect(panel).toContainText('return-from-forge.hmv');
  await expect(author).toHaveValue('Créateur');
  await page.keyboard.press('Control+z');
  await expect(panel).toContainText('forerunner.hmv');
  await page.keyboard.press('Control+y');
  await expect(panel).toContainText('return-from-forge.hmv');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.forgeSidecar?.name)).toBe('return-from-forge.hmv');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.scene.find((row:any)=>row.id.startsWith('forge-sidecar:'))?.position[0])).toBe(19);
  await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();
  await chooseTool(page,'Map library');
  await openFixture(page);
  await chooseTool(page,'Level editor');
  await openLayout.click();
  await expect(panel).toContainText('return-from-forge.hmv');
  const returnedDownload = page.waitForEvent('download');
  await panel.getByRole('button',{name:'Export Forge layout copy'}).click();
  expect(await fs.readFile((await (await returnedDownload).path())!)).toEqual(revised);
});

for(const origin of ['drawer','viewport','region viewport'])test('creator map-source drop from '+origin+' selects the donor without switching projects', async ({ page }) => {
  await mockDesktop(page);
  const extendsWorld = origin === 'region viewport';
  await page.evaluate(async (extendsWorld) => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    if (extendsWorld) {
      const base = w.__sparkMock.projects.a;
      const donor = w.__sparkMock.projects['dropped-ce-donor'] = structuredClone(w.__sparkMock.projects.c);
      donor.project.id = 'dropped-ce-donor';
      donor.project.source.cacheVersion = 609;
      donor.inspection.header.version = 609;
      base.project.source.cacheVersion = 13;
      base.inspection.header.version = 13;
      base.inspection.mesh.parts = [
        { name: 'Base region', indexStart: 0, indexCount: base.inspection.mesh.indices.length },
        { name: 'Other region', indexStart: 0, indexCount: base.inspection.mesh.indices.length },
      ];
      const plan = await original('plan_bsp_assembly', { projectId: 'a', donorProjectId: 'b', donorBspIndex: 0 });
      base.project.inheritedBspConnections = [{ ...plan, separateNativeBsps: true }];
    }
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'plan_bsp_assembly') {
        w.__regionPlan = args;
        return {...await original(command,args),donorTagsDirectory:'',baseBspIndex:args.baseBspIndex,separateNativeBsps:extendsWorld};
      }
      if (command === 'open_bsp_assembly_donor') {
        w.__regionDonorPreview = args;
        return original('open_project',{id:args.donorProjectId});
      }
      if (command !== 'import_map_sources') return original(command, args);
      w.__sourceDropArgs = args;
      const data = await original('bootstrap', {});
      const entries = data.entries.filter((entry: any) => entry.id === 'c');
      const donors = extendsWorld ? entries.map((entry:any) => ({...entry,id:'dropped-ce-donor',version:609})) : entries;
      if (args.paths.length > 1) donors.push({...donors[0],id:'second-dropped-donor',title:'Another imported donor'});
      const result = {entries: donors, failures: []};
      return extendsWorld ? new Promise(resolve => {w.__finishDonorDrop=()=>resolve(result);}) : result;
    };
  }, extendsWorld);
  await openFixture(page);
  await chooseTool(page, 'Level editor');
  const panel = page.getByRole('region', { name: 'Construction panel', exact: true });
  const assembly = page.locator('.bsp-assembly:visible');
  let drop;
  if(origin!=='drawer'){
    if(await panel.isVisible())await panel.getByRole('button',{name:'Close Construction',exact:true}).click();
    await expect(panel).toBeHidden();
    if(extendsWorld)await page.getByRole('combobox',{name:'Visible BSP',exact:true}).selectOption('1');
    drop=page.locator('[data-bsp-donor-target="a"]:visible').locator('canvas').first();
  }else{
    if(!await panel.isVisible())await openDrawer(page,'Construction');
    await revealPagedControl(assembly.locator('summary').first());
    await assembly.locator('summary').first().click();
    drop=assembly.getByText('Drop donor maps here',{exact:true});
    await revealPagedControl(drop);
  }
  const paths = origin === 'drawer' ? ['C:/owned/donor.map','C:/owned/extra-donor.map'] : ['C:/owned/donor.map'];
  await drop.scrollIntoViewIfNeeded();
  expect(await drop.evaluate((element, paths) => {
    const box = element.getBoundingClientRect();
    return !window.dispatchEvent(new CustomEvent('guilty-spark-map-source-drop', {
      cancelable: true, detail: { paths, x: box.x + box.width / 2, y: box.y + box.height / 2 },
    }));
  }, paths)).toBe(true);
  await expect(panel).toBeVisible();
  if(extendsWorld){
    await expect.poll(()=>page.evaluate(()=>typeof (window as any).__finishDonorDrop)).toBe('function');
    await page.getByRole('combobox',{name:'Visible BSP',exact:true}).selectOption('0');
    await page.evaluate(()=>(window as any).__finishDonorDrop());
  }
  await expect(assembly.getByRole('combobox', { name: 'BSP donor map', exact: true, includeHidden: true })).toHaveValue(extendsWorld?'dropped-ce-donor':'c');
  expect(await page.evaluate(() => (window as any).__sourceDropArgs)).toEqual({ paths, single: true });
  if (paths.length > 1) {
    await expect(assembly.getByRole('combobox',{name:'BSP donor map',exact:true,includeHidden:true}).locator('option[value="second-dropped-donor"]')).toHaveCount(1);
  }
  await expect(page.getByRole('tab', { name: 'Synthetic baseline', exact: true })).toHaveAttribute('aria-selected', 'true');
  const plan=await constructionControl(page,'button','Plan connected tunnel');
  await expect(plan).toBeEnabled();
  if(extendsWorld){
    await expect(assembly.getByRole('combobox',{name:'Connect from BSP',exact:true,includeHidden:true})).toHaveValue('1');
    await plan.click();
    await expect.poll(()=>page.evaluate(()=>(window as any).__regionPlan?.baseBspIndex)).toBe(1);
    await expect(assembly.getByText('Connect matching editable tags before building this map.',{exact:true})).toBeAttached();
    const apply=await constructionControl(page,'button','Apply connection');
    await apply.click();
    await expect.poll(()=>page.evaluate(()=>(window as any).__regionDonorPreview)).toMatchObject({
      projectId:'a',donorProjectId:'dropped-ce-donor',donorSourceSha256:expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    await page.keyboard.press('Control+s');
    await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.donorTagsDirectory)).toBe('');
  }
});

test('creator batch import seeds a reviewed selection and changing the value retires the review', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, original = w.__TAURI_INTERNALS__.invoke;
    const template = { class: 'proj', path: 'weapons/projectile', field: 'velocity', label: 'Velocity', kind: 'float', unit: 'units/s' };
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      const ids = ['imported-a', 'imported-b'];
      if (command === 'import_map_sources') {
        const data = await original('bootstrap', {});
        return { entries: data.entries.filter((entry: any) => ['a', 'b'].includes(entry.id)).map((entry: any) => ({ ...entry, id: 'imported-' + entry.id, version: 609 })), failures: [] };
      }
      if (command === 'search_batch_fields') return { fields: [{ ...template, matchingProjectIds: ids }], unreadableMaps: [], totalMatches: 1 };
      if (command === 'preview_numeric_batch') {
        w.__batchReviewArgs = args;
        return { reviewSha256: 'f'.repeat(64), recoverable: false, rows: ids.map((projectId, index) => ({
          projectId, issue: null, edit: { before: 10 + index, after: args.rule.value, unit: 'units/s', sourceSha256: 'e'.repeat(64), cacheVersion: 609 },
        })) };
      }
      return original(command, args);
    };
  });
  await chooseTool(page, 'Map library');
  const batch = page.locator('.multi-map-batch');
  await batch.locator(':scope > summary').click();
  await expect(batch.getByText('Select at least two saved CE609 or MCC13 maps.')).toBeVisible();
  await expect(batch.getByRole('button', { name: 'Find fields and check selected maps' })).toHaveCount(0);
  await batch.getByRole('button', { name: 'Browse for map files' }).press('Enter');
  await expect(batch.getByText('1. Source maps · 2 selected', { exact: true })).toBeVisible();
  await batch.getByRole('textbox', { name: 'Tag or field' }).fill('Velocity');
  await batch.getByRole('button', { name: 'Find fields and check selected maps' }).click();
  await batch.getByRole('combobox', { name: 'Numeric tag field' }).selectOption({ index: 1 });
  await batch.getByRole('spinbutton', { name: 'New value' }).fill('20');
  await batch.getByRole('button', { name: 'Review every map' }).click();
  await expect(batch.getByRole('list', { name: 'Per-map review' })).toContainText('11 → 20');
  expect(await page.evaluate(() => (window as any).__batchReviewArgs.ids)).toEqual(['imported-a', 'imported-b']);
  await expect(batch.getByRole('button', { name: 'Build and verify batch' })).toBeEnabled();
  await batch.getByRole('spinbutton', { name: 'New value' }).fill('21');
  await expect(batch.getByRole('button', { name: 'Build and verify batch' })).toHaveCount(0);
});

test('End grounds a pickup on the visible BSP instead of another region above it',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,base=w.__sparkMock.projects.a,original=w.__TAURI_INTERNALS__.invoke;
    base.project.source.cacheVersion=13;
    base.inspection.header.version=13;
    const points=[[-3,-3],[3,-3],[3,3],[-3,3]];
    base.inspection.mesh={label:'Stacked BSPs',source:'fixture',
      positions:[0,5].flatMap(z=>points.flatMap(([x,y])=>[x,y,z])),
      indices:[0,1,2,0,2,3,4,5,6,4,6,7],
      parts:[{name:'Lower region',indexStart:0,indexCount:6},{name:'Upper region',indexStart:6,indexCount:6}]};
    base.inspection.renderMesh=null;
    const pickup={id:'netgame-equipment-0',name:'Floating test pickup',kind:'Netgame item',tagId:null,
      position:[0,0,8],rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:96,rotationOffset:108,assetId:null};
    base.inspection.objects=[pickup];
    base.project.scene=structuredClone(base.inspection.objects);
    w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='inspect_native_bsp_placements'
      ? Promise.resolve({cacheSha256:base.inspection.sha256,bspCount:2,memberships:{96:1}})
      : original(command,args);
  });
  await openFixture(page);await chooseTool(page,'Level editor');
  await page.getByRole('combobox',{name:'Visible BSP',exact:true}).selectOption('0');
  await openDrawer(page,'Objects');
  const pickup=page.getByRole('button',{name:'Floating test pickup',exact:true,includeHidden:true});
  await revealPagedControl(pickup);await pickup.click();
  await page.keyboard.press('End');
  const height=()=>page.evaluate(()=>(window as any).__sparkMock.staged?.scene[0].position[2]);
  await expect.poll(height).toBeCloseTo(0.0001,4);
  await openDrawer(page,'Inspector');
  const panel=page.getByRole('region',{name:'Inspector panel',exact:true});
  const z=panel.getByRole('spinbutton',{name:'Position Z',exact:true,includeHidden:true});
  await revealPagedControl(z);
  expect(Number(await z.inputValue())).toBeCloseTo(0,2);
  await page.keyboard.press('Control+z');
  await expect(z).toHaveValue('8');
});

test('Forerunner transfer review presents paired native switch observations', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, {a: base} = w.__sparkMock.projects;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    base.project.source.cacheVersion = base.inspection.header.version = 13;
    const indexCount = base.inspection.mesh.indices.length;
    base.inspection.mesh.parts = ['Base', 'Neighbor'].map(name=>({name,indexStart:0,indexCount}));
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command !== 'review_regional_transfer_log') return invoke(command, args);
      w.__regionalLogReviewArgs = args;
      const rejected = {result:'blocked_destination',tick:42,playerSlot:0,switchIndex:2,volumeIndex:3,sourceBsp:1,destinationBsp:0,
        position:[1,2,3],rootDatum:'e6a00431',definitionDatum:'e7e0066c',blockerDatum:'e7e0033d'};
      return {
        cacheSha256: base.inspection.sha256, loadedMap: 'mcc_maps/test', matchedLoads: 1,
        transfers: 1, rejections: 1, unresolvedRecords: 0,
        recent: [rejected],
        directions: [
          {switchIndex:1,volumeIndex:2,sourceBsp:0,destinationBsp:1,infantry:0,vehicles:1,unclassified:0,rejections:0,lastRejected:null},
          {switchIndex:2,volumeIndex:3,sourceBsp:1,destinationBsp:0,infantry:0,vehicles:0,unclassified:0,rejections:1,lastRejected:rejected},
        ],
      };
    };
  });
  await openFixture(page); await chooseTool(page, 'Level editor');
  const panel = page.getByRole('region',{name:'Construction panel',exact:true});
  if (!await panel.isVisible()) await openDrawer(page,'Construction');
  const summary = panel.locator('.bsp-assembly > summary');
  await revealPagedControl(summary); await summary.click();
  const details = panel.getByText('Forerunner transfer log',{exact:true});
  await revealPagedControl(details); await details.click();
  await (await constructionControl(page,'button','Review staged map and log')).click();
  const observed = panel.getByRole('list',{name:'Recent regional transfers',exact:true,includeHidden:true});
  await expect(observed).toContainText('BSP 1 → BSP 0 · blocked_destination · tick 42 · player 0');
  await expect(observed).toContainText('e7e0033d');
  expect(await page.evaluate(() => (window as any).__regionalLogReviewArgs)).toMatchObject({projectId:'a',sourceSha256:await page.evaluate(()=> (window as any).__sparkMock.projects.a.inspection.sha256)});
  const directionDetails = panel.getByText('Crossings by direction',{exact:true});
  await revealPagedControl(directionDetails); await directionDetails.click();
  const crossings = panel.getByRole('list',{name:'Crossings by direction',exact:true,includeHidden:true});
  await expect(crossings).toContainText('BSP 0 → BSP 1');
  await expect(crossings).toContainText('1 by vehicle');
  const gaps = panel.getByRole('checkbox',{name:'Without a recorded vehicle crossing',exact:true,includeHidden:true});
  await revealPagedControl(gaps); await gaps.check();
  await expect(crossings).not.toContainText('BSP 0 → BSP 1');
  await expect(crossings).toContainText('BSP 1 → BSP 0');
  await (await constructionControl(page,'button','Frame last rejection for volume 3')).click();
  await expect(page.getByRole('combobox',{name:'Visible BSP',exact:true})).toHaveValue('1');
});

test('creator converts an Atlas seam draft to a road that retains both BSPs', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(async () => {
    const w = window as any, mock = w.__sparkMock;
    const base = mock.projects.a, donor = mock.projects.b;
    for (const source of [base, donor]) {
      source.project.source.cacheVersion = 609;
      source.inspection.header.version = 609;
      source.inspection.header.scenarioType = 1;
    }
    base.inspection.mesh.parts = [
      { name: 'Atlas seed', indexStart: 0, indexCount: base.inspection.mesh.indices.length },
    ];
    const invoke = w.__TAURI_INTERNALS__.invoke;
    const plan = await invoke('plan_bsp_assembly', { projectId: 'a', donorProjectId: 'b', donorBspIndex: 0 });
    base.project.bspAssembly = { ...plan, atlasFromRegionId: 'atlas-seed',
      terrainSeam: { shoulderWidth: 2, bankHeight: 1, baseShaderPath: 'synthetic/road', donorShaderPath: 'synthetic/soil' } };
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'preview_bsp_assembly') w.__atlasRoadPreview = args;
      return invoke(command, args);
    };
  });

  await openFixture(page);
  await chooseTool(page, 'Level editor');
  if (!await page.getByRole('region', { name: 'Construction panel', exact: true }).isVisible()) await openDrawer(page, 'Construction');
  const assembly = page.locator('.bsp-assembly:visible');
  await revealPagedControl(assembly.locator('summary').first());
  await assembly.locator('summary').first().click();

  await (await constructionControl(page, 'button', 'Keep both BSPs and build the crossing')).click();
  await expect(await constructionControl(page, 'checkbox', 'Preserve both BSPs in native build')).toBeChecked();
  await expect(await constructionControl(page, 'checkbox', 'Open land bridge')).toBeChecked();
  await (await constructionControl(page, 'button', 'Preview draft & triangles')).click();
  await expect.poll(() => page.evaluate(() => (window as any).__atlasRoadPreview?.draft)).toMatchObject({
    separateNativeBsps: true, preserveDonorBsp: true, openRoad: true,
    tunnelWidth: 6, tunnelHeight: 4, tunnelShaderPath: 'synthetic/road',
  });
  expect(await page.evaluate(() => (window as any).__atlasRoadPreview?.draft.terrainSeam)).toBeUndefined();
});

test('failed native BSP build links only its own geometry to Level Editor', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(async () => {
    const w = window as any;
    w.__sparkMock.projects.a.project.bspAssembly = await w.__TAURI_INTERNALS__.invoke(
      'plan_bsp_assembly', { projectId: 'a', donorProjectId: 'b', donorBspIndex: 0 });
    w.__sparkMock.projects.a.project.scene = [{ id: 'diagnostic-start', name: 'Player start', kind: 'Player spawn', position: [100, 100, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true }];
  });
  await openFixture(page);
  await chooseTool(page, 'Build & playtest');
  const review = page.getByRole('button', { name: 'Show affected geometry in Level Editor' });
  await expect(review).toHaveCount(0);
  const text = await (await import('node:fs/promises')).readFile('tests/fixtures/synthetic_halo1_tool_errors.wrl', 'utf8');
  await page.evaluate(async text => {
    const mock = (window as any).__sparkMock;
    const project = mock.projects.a.project;
    const base = { projectId: 'a', timestamp: new Date().toISOString() };
    await mock.emit('spark:job', { ...base, jobId: 'geometry', progress: 90, severity: 'info', phase: 'bsp-structure-witness',
      message: JSON.stringify({ sourceSha256: project.source.sha256, assembly: project.bspAssembly, text }) });
    await mock.emit('spark:job', { ...base, jobId: 'different-job', progress: 100, severity: 'error', phase: 'failed', message: 'A separate build failed' });
  }, text);
  await expect(review).toHaveCount(0);
  await page.evaluate(async () => {
    await (window as any).__sparkMock.emit('spark:job', { projectId: 'a', jobId: 'geometry', progress: 100,
      severity: 'error', phase: 'failed', message: 'Collision build failed', timestamp: new Date().toISOString() });
  });
  await expect(review).toBeVisible();
  await review.click();
  await expect(page.getByLabel('Viewport object count')).toBeVisible();
  await expect(page.getByLabel('View from player start')).toHaveValue('');
  const canvas = page.getByTestId('viewport').locator('canvas');
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) =>
    JSON.parse(element.dataset.gsCameraPose ?? '{}').target)).toEqual([1, 1, 0.5]);
});

test('creator intact BSP preview preserves both sources and reports only connector triangles', async ({ page }) => {
  await mockDesktop(page);
  await page.evaluate(async () => {
    const w = window as any, mock = w.__sparkMock, original = w.__TAURI_INTERNALS__.invoke;
    const base = mock.projects.a;
    const donor = mock.projects.b;
    donor.project.source.cacheVersion = 609;
    donor.inspection.header.version = 609;
    base.project.source.cacheVersion = 13;
    base.inspection.header.version = 13;
    base.inspection.mesh.parts = [
      { name: 'Base region', indexStart: 0, indexCount: base.inspection.mesh.indices.length },
      { name: 'Other region', indexStart: 0, indexCount: base.inspection.mesh.indices.length },
    ];
    base.inspection.objects = [0,1,2,3,4].map(i=>({
      id:'scenery-'+i,name:'Tree '+i,kind:'Scenery',tagId:null,position:[i,0,0],
      rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:10+i,rotationOffset:null,assetId:null,
    }));
    base.project.scene = structuredClone(base.inspection.objects);
    base.project.scene[4].position = [4,2,0];
    const plan = await original('plan_bsp_assembly', { projectId: 'a', donorProjectId: 'b', donorBspIndex: 0 });
    base.project.bspAssembly = { ...plan, separateNativeBsps: true };
    base.project.inheritedBspConnections = [base.project.bspAssembly];
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      if (command === 'inspect_native_bsp_placements') return {
        cacheSha256:base.inspection.sha256,bspCount:2,memberships:{10:1,11:2,12:2,13:0,14:1},
      };
      if (command === 'inspect_native_bsp_transitions') return {
        cacheSha256:base.inspection.sha256,bspCount:2,bspTagPaths:['levels/base','levels/other'],
        extractionHubStarts:[{name:'extraction_unsc_hub',volumeIndex:4,bspIndex:0,startIndices:[0,2]},{name:'extraction_covenant_hub',volumeIndex:5,bspIndex:1,startIndices:[1]}],
        transitions:[
          {sourceBsp:0,destinationBsp:1,triggerIndex:2,triggerName:'bsp0,1',arrivalMarker:0,
            geometry:{forward:[1,0,0],up:[0,0,1],corner:[1,2,3],dimensions:[2,4,6]}},
          {sourceBsp:1,destinationBsp:0,triggerIndex:3,triggerName:'bsp1,0'},
        ],
      };
      if (command === 'plan_bsp_assembly' && args.regionalPreset === 'undergroundInfantryTunnel') {
        w.__regionalPlanArgs = args;
        const draft = await original(command, args);
        return {...draft,separateNativeBsps:true,preserveDonorBsp:true,openRoad:false,tunnelBakeFill:true,
          translation:[80,0,-20],tunnelPoints:[[0,0,0],[100,0,-20]],tunnelWidth:2,tunnelHeight:1.6};
      }
      if (command !== 'preview_bsp_assembly' || !args.intactConnector) return original(command, args);
      w.__intactPreviewArgs = args;
      return {
        inputTriangles: 0, outputTriangles: 56, connectorTriangles: 28, generatedUvFaces: 28,
        portalCount: 0, walkSamples: 2046, warnings: [],
        viewport: { projectId: 'a', sourceSha256: base.inspection.sha256, donorSha256: donor.inspection.sha256,
          assembly: args.draft, retainsBase: true, retainsDonor: true, surfaces: [] },
      };
    };
  });
  await openFixture(page);
  await chooseTool(page, 'Level editor');
  if (!await page.getByRole('region', { name: 'Construction panel', exact: true }).isVisible()) await openDrawer(page, 'Construction');
  const assembly = page.locator('.bsp-assembly:visible');
  await revealPagedControl(assembly.locator('summary').first());
  await assembly.locator('summary').first().click();
  const inspect=assembly.getByRole('button',{name:'Inspect native BSP transitions',exact:true});
  await revealPagedControl(inspect);await inspect.click();
  const switches=assembly.getByRole('list',{name:'Compiled BSP switches',exact:true,includeHidden:true});
  await expect(switches).toContainText('Center 2.00 / 4.00 / 6.00');
  await expect(switches).toContainText('Arrival marker 0');
  const hubs=assembly.getByRole('list',{name:'Extraction faction hub starts',exact:true,includeHidden:true});
  await expect(hubs).toContainText('extraction_unsc_hub · volume 4 · BSP 0 · starts 0, 2');
  await expect(hubs).toContainText('extraction_covenant_hub · volume 5 · BSP 1 · starts 1');
  const filter=assembly.getByRole('combobox',{name:'Filter switches by source BSP',exact:true,includeHidden:true});
  await revealPagedControl(filter);await filter.selectOption('0');
  await expect(switches.getByRole('listitem',{includeHidden:true})).toHaveCount(1);
  const frame=switches.getByRole('button',{name:'Frame switch volume 2',exact:true,includeHidden:true});
  await revealPagedControl(frame);await frame.press('Enter');
  await expect(page.getByText('Compiled switch volume 2 · BSP 0 → 1',{exact:false})).toBeVisible();
  const canvas=page.getByTestId('viewport').locator('canvas');
  await expect.poll(async()=>JSON.parse((await canvas.getAttribute('data-gs-camera'))??'{}').target).toEqual([2,4,6]);
  await page.getByRole('button',{name:'Hide switch volume',exact:true}).click();
  await expect(page.getByRole('button',{name:'Hide switch volume',exact:true})).toHaveCount(0);
  const destination=switches.getByRole('button',{name:'View destination BSP 1',exact:true,includeHidden:true});
  await revealPagedControl(destination);await destination.click();
  const bspView=page.getByRole('combobox',{name:'Visible BSP',exact:true});
  const objectCount=page.getByLabel('Viewport object count');
  await expect(bspView).toHaveValue('1');
  await expect(objectCount).toHaveText('3 objects');
  await bspView.selectOption('0');
  await expect(objectCount).toHaveText('2 objects');
  await bspView.selectOption('-1');
  await expect(objectCount).toHaveText('5 objects');
  await bspView.selectOption('1');
  await expect(objectCount).toHaveText('3 objects');
  await page.getByRole('button',{name:'Select visible region',exact:true}).click();
  const regionSelection = page.getByRole('status',{name:'Map selection',exact:true});
  await expect(regionSelection).toContainText('Other region selected');
  await expect(regionSelection).toContainText('2 placed objects');
  await page.getByRole('button',{name:'Select whole map',exact:true}).click();
  await expect(regionSelection).toContainText('5 placed objects');
  await regionSelection.getByRole('button',{name:'Deselect map',exact:true}).click();
  await bspView.selectOption('1');
  await expect(assembly.getByRole('combobox',{name:'Connect from BSP',exact:true,includeHidden:true})).toHaveValue('0');
  await (await constructionControl(page, 'button', 'Pick donor landing')).click();
  await expect(page.getByText('Click the landing floor on the donor region.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel landing selection', exact: true }).click();
  await (await constructionControl(page, 'button', 'Preview connector with donor intact')).click();
  await expect(assembly.getByText('Connector preview ready',{exact:true})).toHaveAttribute('title','Connector: 28 triangles · Output: 56 triangles');
  expect(await page.evaluate(() => (window as any).__intactPreviewArgs.intactConnector)).toBe(true);
  const preserve = await constructionControl(page, 'checkbox', 'Preserve both BSPs in native build');
  await preserve.check();
  const tunnelLighting = await constructionControl(page, 'checkbox', 'Bake tunnel lighting');
  await expect(tunnelLighting).toBeChecked();
  await tunnelLighting.uncheck();
  await tunnelLighting.check();
  await (await constructionControl(page, 'button', 'Preview draft & triangles')).click();
  await expect.poll(() => page.evaluate(() => (window as any).__intactPreviewArgs.draft.tunnelBakeFill)).toBe(true);
  await (await constructionControl(page, 'button', 'Apply connection')).click();
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => (window as any).__sparkMock.saved?.bspAssembly?.tunnelBakeFill)).toBe(true);
  await (await constructionControl(page, 'checkbox', 'Open land bridge')).check();
  await (await constructionControl(page, 'button', 'Preview draft & triangles')).click();
  await expect.poll(() => page.evaluate(() => (window as any).__intactPreviewArgs.draft.openRoad)).toBe(true);
  await (await constructionControl(page, 'button', 'Apply connection')).click();
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => {
    const plan = (window as any).__sparkMock.saved?.bspAssembly;
    return [plan?.preserveDonorBsp, plan?.openRoad, plan?.tunnelWidth, plan?.tunnelHeight, !!plan?.tunnelBakeFill];
  })).toEqual([true, true, 6, 4, false]);
  const preset=await constructionControl(page,'combobox','Connection preset');
  await preset.selectOption('undergroundInfantryTunnel');
  await (await constructionControl(page,'button','Plan underground infantry tunnel')).click();
  await expect(assembly.getByText('Enclosed native tunnel · 2.0 wide',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__regionalPlanArgs.regionalPreset)).toBe('undergroundInfantryTunnel');
  await (await constructionControl(page,'button','Preview draft & triangles')).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__intactPreviewArgs.draft.tunnelPoints[1][2])).toBe(-20);
  await (await constructionControl(page,'button','Apply connection')).click();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.bspAssembly?.translation)).toEqual([80,0,-20]);
});

test('Asset Workshop drags only the mounted part and saves its new position', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w=window as any, {inspection}=w.__sparkMock.projects.a, template=inspection.tags[0];
    inspection.header.version=13;
    inspection.header.scenarioType=1;
    inspection.tags.push(
      {...template,id:700,class:'mod2',path:'vehicles\\warthog\\warthog',references:[],fields:[]},
      {...template,id:701,class:'vehi',path:'vehicles\\warthog\\mp_warthog',references:[{label:'Model',targetId:700}],fields:[]},
    );
    const original=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=(command:string,args:any)=>command==='preview_owned_object_model'
      ? Promise.resolve({sourceSha256:args.sourceSha256,objectTagId:args.tagId,modelTagId:700,
        mesh:{positions:[-.7,-.3,0,.7,-.3,0,0,.3,0],indices:[0,1,2],rig:{nodes:[{name:'frame hull'}]}}})
      : original(command,args);
  });
  await openFixture(page);
  await chooseTool(page,'Asset workshop');
  const toggle=page.getByRole('button',{name:'Shape & paint',exact:true,includeHidden:true});
  await revealPagedControl(toggle);
  await toggle.click();
  const editor=page.getByRole('region',{name:'Shape and paint'});
  await editor.getByText('Mount part',{exact:true}).click();
  await editor.getByRole('combobox',{name:'Mount to',exact:true}).selectOption('701');
  await editor.getByRole('button',{name:'Move mount',exact:true}).click();
  const canvas=editor.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toHaveAttribute('data-gs-gizmo',/"mode":"translate"/);
  const {rect,origin,handle}=await canvas.evaluate(element=>{
    const r=element.getBoundingClientRect();
    const g=JSON.parse((element as HTMLElement).dataset.gsGizmo!);
    return {rect:{x:r.x,y:r.y,w:r.width,h:r.height},origin:g.origin,handle:g.handles.Z};
  });
  const x=rect.x+(handle[0]+1)*rect.w/2,y=rect.y+(1-handle[1])*rect.h/2;
  const dx=(handle[0]-origin[0])*rect.w/2,dy=(origin[1]-handle[1])*rect.h/2,length=Math.hypot(dx,dy);
  expect(length).toBeGreaterThan(1);
  await page.mouse.move(x,y);
  await expect(canvas).toHaveAttribute('data-gs-gizmo',/"axis":"Z"/);
  await page.mouse.down();
  await page.mouse.move(x+dx/length*32,y+dy/length*32,{steps:12});
  await page.mouse.up();
  const coordinates=async()=>Promise.all(['X','Y','Z'].map(axis=>
    editor.getByRole('spinbutton',{name:'Mount '+axis,exact:true}).inputValue().then(Number)));
  await expect.poll(async()=>Math.abs((await coordinates())[2]-.127)).toBeGreaterThan(.01);
  const moved=await coordinates();
  expect(moved.slice(0,2)).toEqual([1.098,0]);
  await editor.getByRole('button',{name:'Apply shape & paint',exact:true}).click();
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.shapeDraft?.vehicleMount?.position))
    .toEqual([moved[0],moved[1],expect.closeTo(moved[2],6)]);
});

test('Asset Workshop shapes a curved plow, paints it, and exports the source and texture', async ({page}) => {
  await mockDesktop(page);
  await openFixture(page);
  await chooseTool(page, 'Asset workshop');
  const open = page.getByRole('button',{name:'Shape & paint',exact:true,includeHidden:true});
  await revealPagedControl(open);
  await open.click();
  const editor = page.getByRole('region',{name:'Shape and paint'});
  await expect(editor.getByRole('combobox',{name:'Mesh'})).toHaveValue('plow');
  await editor.getByRole('combobox',{name:'Blade profile',exact:true}).selectOption('v');
  const sweep=editor.getByRole('spinbutton',{name:'Wing sweep (%)',exact:true});
  await sweep.fill('35');
  await sweep.press('Tab');
  const width=editor.getByRole('spinbutton',{name:'Width',exact:true});
  await width.fill('3');
  await width.press('Tab');
  const [obj] = await Promise.all([page.waitForEvent('download'),editor.getByRole('button',{name:'Export OBJ',exact:true}).click()]);
  expect(obj.suggestedFilename()).toBe('plow_steel.obj');
  const text = await readFile((await obj.path())!,'utf8');
  const rows=text.split('\n');
  const vertices=rows.filter(row=>row.startsWith('v ')).map(row=>row.slice(2));
  const faces=rows.filter(row=>row.startsWith('f '));
  expect(faces.length).toBeGreaterThan(100);
  const edgeUses=new Map<string,number[]>();
  for (const face of faces) {
    const corners=face.slice(2).split(' ').map(value=>vertices[Number(value.split('/')[0])-1]);
    for (let i=0;i<3;i++) {
      const a=corners[i],b=corners[(i+1)%3];
      const edge=[a,b].sort().join('|');
      edgeUses.set(edge,[...(edgeUses.get(edge)??[]),a<b?1:-1]);
    }
  }
  expect([...edgeUses.values()].every(uses=>uses.length===2&&uses[0]===-uses[1])).toBe(true);
  const points=vertices.map(row=>row.split(' ').map(Number));
  const front=(y:number,z:number)=>Math.max(...points.filter(point=>point[1]===y&&point[2]===z).map(point=>point[0]));
  expect(front(0,0.36)).toBeLessThan((front(0,0)+front(0,0.72))/2-0.2);
  expect(front(0,0.36)).toBeGreaterThan(front(1.5,0.36)+0.2);
  expect(text).toMatch(/usemtl part_plow_steel/);
  await editor.getByRole('button',{name:'Paint mesh',exact:true}).click();
  const canvas=editor.locator('canvas');
  await expect(canvas).toBeVisible();
  const size=editor.getByRole('slider',{name:'Brush size',exact:true});
  await size.fill('6');
  await canvas.scrollIntoViewIfNeeded();
  await canvas.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const rect=(await canvas.boundingBox())!;
  const undo=editor.getByRole('button',{name:'Undo paint',exact:true});
  let point=[rect.x+rect.width*.5,rect.y+rect.height*.5];
  for(const [x,y] of [[.5,.5],[.5,.56],[.45,.52],[.55,.48],[.5,.43]]){
    point=[rect.x+rect.width*x,rect.y+rect.height*y];
    await page.mouse.move(point[0],point[1]);
    await page.mouse.down();
    await page.mouse.move(point[0]+10,point[1]);
    await page.mouse.up();
    if(await undo.isEnabled())break;
  }
  await expect(undo).toBeEnabled();
  const [png] = await Promise.all([page.waitForEvent('download'),editor.getByRole('button',{name:'Export paint PNG',exact:true}).click()]);
  expect(png.suggestedFilename()).toBe('plow_steel.png');
  const pixels=await readFile((await png.path())!);
  expect(pixels.readUInt32BE(16)).toBe(512);
  expect(pixels.readUInt32BE(20)).toBe(512);
  const stroke=await page.evaluate(async encoded=>{
    const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
    const buffer=new OffscreenCanvas(bitmap.width,bitmap.height);
    const ctx=buffer.getContext('2d')!;
    ctx.drawImage(bitmap,0,0);
    const {data}=ctx.getImageData(0,0,bitmap.width,bitmap.height);
    const colored=new Set<number>();
    const width=bitmap.width;
    for (let i=0;i<data.length;i+=4) if (data[i]>data[i+1]+14) colored.add(i/4);
    const pixels=colored.size;
    let islands=0;
    while (colored.size) {
      const first=colored.values().next().value!;
      colored.delete(first);
      const queue=[first];
      for (let i=0;i<queue.length;i++) {
        const p=queue[i];
        for(const neighbor of [p-width,p+width,p%width?p-1:p,p%width<width-1?p+1:p])
          if (colored.delete(neighbor)) queue.push(neighbor);
      }
      islands++;
    }
    bitmap.close();
    return {pixels,islands};
  },pixels.toString('base64'));
  expect(stroke.pixels).toBeGreaterThan(30);
  expect(stroke.islands).toBe(1);
  await editor.getByRole('button',{name:'Undo paint',exact:true}).click();
  await expect(editor.getByRole('button',{name:'Undo paint',exact:true})).toBeDisabled();
  const brush=editor.getByRole('combobox',{name:'Brush',exact:true});
  await expect(brush).toHaveValue('circle');
  await brush.selectOption('block');
  await canvas.click({position:{x:point[0]-rect.x,y:point[1]-rect.y}});
  await expect(undo).toBeEnabled();
  const [block] = await Promise.all([page.waitForEvent('download'),editor.getByRole('button',{name:'Export paint PNG',exact:true}).click()]);
  const blockBytes=await readFile((await block.path())!);
  const corners=await page.evaluate(async encoded=>{
    const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+encoded)).blob());
    const buffer=new OffscreenCanvas(bitmap.width,bitmap.height);
    const ctx=buffer.getContext('2d')!;
    ctx.drawImage(bitmap,0,0);
    const {data}=ctx.getImageData(0,0,bitmap.width,bitmap.height);
    const colored=[];
    for(let i=0;i<data.length;i+=4) if(data[i]>data[i+1]+14) colored.push(i/4);
    const xs=colored.map(index=>index%bitmap.width), ys=colored.map(index=>Math.floor(index/bitmap.width));
    bitmap.close();
    return colored.length>=25 && colored.length===(Math.max(...xs)-Math.min(...xs)+1)*(Math.max(...ys)-Math.min(...ys)+1);
  },blockBytes.toString('base64'));
  expect(corners).toBe(true);
});

test('Machinima shot notes follow timeline keys through Undo and project reopen', async ({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any, invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async (command:string,args:any)=> {
      if(command!=='open_project')return invoke(command,args);
      const result=await invoke(command,args);
      result.project.studio??={schemaVersion:1,missions:[],shots:[{id:'arrival',name:'Arrival',durationMs:2500,cameraPosition:[0,0,1],lookAt:[0,1,1],fov:60,subtitle:'On-screen line'}],playtests:[],server:{name:'Test',runtime:'mcc',maxPlayers:1,publicListing:false,rotation:[],gameTypes:[]}};
      return result;
    };
  });
  await openFixture(page);
  const openNotes=async()=>{
    await chooseTool(page,'Machinima');
    await page.locator('.director-timeline').getByRole('button',{name:'Arrival',exact:true}).click();
    await openDrawer(page,'Lens & composition');
    return pagedControl(page,'textbox','Shot note');
  };
  const note=await openNotes();
  await note.fill('Wait for the door cue');
  const marker=page.locator('.director-timeline').getByRole('button',{name:'Arrival',exact:true});
  await expect(marker).toHaveAttribute('title','Wait for the door cue');
  await marker.focus();
  await page.keyboard.press('Control+z');
  await expect(note).toHaveValue('');
  await page.keyboard.press('Control+y');
  await expect(note).toHaveValue('Wait for the door cue');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.cameraNotes)).toEqual({arrival:'Wait for the door cue'});
  await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();
  await chooseTool(page,'Map library');await openFixture(page);
  await expect(await openNotes()).toHaveValue('Wait for the door cue');
  await expect(page.getByRole('textbox',{name:'Camera subtitle',exact:true})).toHaveValue('On-screen line');
});

test('Machinima markers jump between camera keys and survive Save, Undo and reopen',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command!=='open_project')return invoke(command,args);
      const opened=await invoke(command,args);
      const shot={id:'first',name:'First',durationMs:3000,cameraPosition:[0,0,1],lookAt:[0,1,1],fov:60,subtitle:''};
      opened.project.studio??={schemaVersion:1,missions:[],shots:[shot,{...shot,id:'second',name:'Second',cameraPosition:[1,0,1]}],playtests:[],server:{name:'Test',runtime:'mcc',maxPlayers:1,publicListing:false,rotation:[],gameTypes:[]}};
      return opened;
    };
  });
  await openFixture(page);await chooseTool(page,'Machinima');
  await openDrawer(page,'Camera keys');
  const disclosure=page.locator('.director-marker-controls summary:visible');
  await revealPagedControl(disclosure);await disclosure.click();
  const slider=page.getByRole('slider',{name:'Camera timeline',exact:true});
  await slider.focus();await slider.press('ArrowRight');
  await (await pagedControl(page,'button','Mark playhead')).click();
  const name=page.getByRole('textbox',{name:'Marker name',exact:true});
  await name.fill('Door cue');await name.press('Tab');
  const time=page.getByRole('spinbutton',{name:'Marker time (seconds)',exact:true});
  await time.fill('1.25');await time.press('Tab');
  const marker=page.getByRole('button',{name:'Go to marker Door cue',exact:true});
  await marker.click();
  await expect(page.locator('.director-transport output')).toHaveText('1.25 / 6.00 s');
  await marker.focus();await page.keyboard.press('Control+z');
  await expect(marker).toHaveAttribute('title','Door cue · 0.033 s');
  await page.keyboard.press('Control+y');
  await expect(marker).toHaveAttribute('title','Door cue · 1.250 s');
  await page.keyboard.press('Control+s');
  await expect.poll(()=>page.evaluate(()=>(window as any).__sparkMock.saved?.studio?.cameraMarkers)).toMatchObject([{label:'Door cue',atMs:1250}]);
  await page.getByRole('button',{name:'Close map Synthetic baseline',exact:true}).click();
  await chooseTool(page,'Map library');await openFixture(page);await chooseTool(page,'Machinima');
  await expect(marker).toHaveAttribute('title','Door cue · 1.250 s');
});

test('Machinima records the selected take once from its first key',async({page})=>{
  await mockDesktop(page);
  await page.evaluate(()=>{
    const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
      if(command!=='open_project')return invoke(command,args);
      const opened=await invoke(command,args);
      const shot={id:'first',name:'First',durationMs:1000,cameraPosition:[0,-3,1],lookAt:[0,1,1],fov:60,subtitle:''};
      opened.project.studio??={schemaVersion:1,missions:[],shots:[shot,{...shot,id:'last',name:'Last',durationMs:500,cameraPosition:[1,-3,1]}],playtests:[],server:{name:'Test',runtime:'mcc',maxPlayers:1,publicListing:false,rotation:[],gameTypes:[]}};
      return opened;
    };
    w.__takeDownload=null;
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(!this.download.endsWith('.webm'))return click.call(this);
      w.__takeDownload=this.download;
    };
  });
  await openFixture(page);await chooseTool(page,'Machinima');
  await page.locator('.director-timeline').getByRole('button',{name:'Last',exact:true}).click();
  await openDrawer(page,'Lens & composition');
  const loop=page.getByRole('checkbox',{name:'Loop playback',exact:true});
  await revealPagedControl(loop);await loop.check();
  const audio=page.getByRole('checkbox',{name:'Include map audio',exact:true});
  await expect(audio).not.toBeChecked();
  await audio.check();
  await (await pagedControl(page,'button','Record camera take')).click();
  await expect(page.locator('.director-status')).toContainText('Add an Ambient or Map start sound');
  expect(await page.evaluate(()=>(window as any).__takeDownload)).toBeNull();
  await audio.uncheck();
  await (await pagedControl(page,'button','Record camera take')).click();
  await expect(page.getByRole('button',{name:'Stop & save video',exact:true})).toBeVisible();
  await expect(page.locator('.director-status')).toHaveText('Silent viewport clip exported.');
  await expect(page.locator('.director-transport output')).toHaveText('1.50 / 1.50 s');
  await expect(loop).toBeChecked();
  expect(await page.evaluate(()=>(window as any).__takeDownload)).toMatch(/^spark-viewport-.*\.webm$/);
});

test('Machinima dialogue follows the playhead and edits follow project Undo', async ({page}) => {
  await mockDesktop(page);
  await page.evaluate(() => {
    const w = window as any, invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (command: string, args: any) => {
      const result = await invoke(command, args);
      if (command !== 'open_project') return result;
      const first = {id:'first',name:'First',durationMs:2500,cameraPosition:[0,-3,1],lookAt:[0,1,1],fov:60,subtitle:''};
      result.project.studio ??= {
        schemaVersion:1, missions:[], playtests:[], shots:[first,{...first,id:'last',name:'Last'}],
        server:{name:'Test',runtime:'mcc',maxPlayers:1,publicListing:false,rotation:[],gameTypes:[]},
      };
      return result;
    };
  });
  await openFixture(page);
  await chooseTool(page,'Machinima');
  await openDrawer(page,'Camera keys');
  const cues = page.locator('.director-dialogue-controls:visible').filter({has:page.getByText('Dialogue cues',{exact:true})});
  const summary = cues.locator('summary');
  await revealPagedControl(summary);
  await summary.click();
  const text = cues.getByLabel('Dialogue text');
  const save = cues.getByRole('button',{name:'Save dialogue cue',exact:true});
  const go = cues.getByRole('button',{name:'Go to dialogue cue',exact:true});
  await text.fill('Hold your position.');
  await cues.getByLabel('Start time (seconds)').fill('0.75');
  await cues.getByLabel('Dialogue duration (seconds)').fill('1.5');
  await save.click();
  await go.click();
  const caption = page.locator('.director-subtitle');
  await expect(caption).toHaveText('Hold your position.');
  await text.fill('Wait for my signal.');
  await save.click();
  await go.click();
  await expect(caption).toHaveText('Wait for my signal.');
  await page.keyboard.press('Control+z');
  await expect(text).toHaveValue('Hold your position.');
  await expect(caption).toHaveText('Hold your position.');
  await page.keyboard.press('Control+y');
  await expect(text).toHaveValue('Wait for my signal.');
  await page.locator('.director-timeline').getByRole('button',{name:'Last',exact:true}).click();
  await expect(caption).not.toHaveText('Wait for my signal.');
});
