import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
const require=createRequire(path.resolve('package.json'));
const {chromium,expect:assertion}=require('@playwright/test');
const {chooseTool,openDrawer,revealPagedControl}=await import(pathToFileURL(path.resolve('tests/ui/helpers/navigation.ts')));
const expect=assertion.configure({timeout:90000});
const [exe,qa]=process.argv.slice(2).map(file=>path.resolve(file));
const root=await fs.mkdtemp(path.join(qa,'desktop-'));
console.log(root);
const originalRoot=path.resolve('Runtimes/Halo Custom Edition/maps');
const maps=['timberland.map','sidewinder.map'].map(f=>path.join(originalRoot,f));
const retained=path.join(process.env.TEMP,'GuiltySpark-Atlas-Seam-fe3567ffb82e495a9249fccfcb405855');
const known=JSON.parse(await fs.readFile(path.join(retained,'compiled.gsproject'),'utf8'));
const fixture=known.buildTargets[0], invader=path.resolve('tools/invader');
const server=net.createServer();
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
await new Promise(r=>server.close(r));
const app=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,GUILTY_SPARK_DATA_DIR:path.join(root,'data'),
 WEBVIEW2_USER_DATA_FOLDER:path.join(root,'webview'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}});
const hash=async f=>crypto.createHash('sha256').update(await fs.readFile(f)).digest('hex');
const report={binary:await hash(exe),originals:await Promise.all(maps.map(hash)),steps:[]};
const step=(name,detail=null)=>{console.log(name,JSON.stringify(detail));report.steps.push({name,detail});};
let browser,page;
try {
 const endpoint='http://127.0.0.1:'+port;
 await expect.poll(()=>fetch(endpoint+'/json/version').then(r=>r.ok,()=>false)).toBe(true);
 browser=await chromium.connectOverCDP(endpoint);
 await expect.poll(()=>!!(page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost')))).toBe(true);
 const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
 const boot=await call('bootstrap');
 await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,preferredHalo:'chupathingyCe',
   hekDirectory:fixture.hekDirectory,hekTagsDirectory:known.bspAssembly.donorTagsDirectory,invaderDirectory:invader,hekFlavor:'h1aEk',
   runtimeExportDirectories:{'chupathingyCe':root}}});
 const [base,donor]=await call('import_paths',{paths:maps});
 base.project.buildTargets=[fixture];base.project.activeBuildTarget=fixture.id;
 await call('save_project',{project:base.project});
 step('Imported exact native maps',maps);
 await page.reload();await chooseTool(page,'Map library');await page.locator('.map-card[data-project-id="'+base.project.id+'"]').click();
 await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const control=async(role,name)=>{const node=panel.getByRole(role,{name,exact:true,includeHidden:true});await revealPagedControl(node);return node;};
 const click=async name=>(await control('button',name)).click();
 const summary=panel.locator('.bsp-assembly>summary');
 await revealPagedControl(summary);
 if(await panel.locator('.bsp-assembly').getAttribute('open')===null)await summary.click();
 await (await control('combobox','BSP donor map')).selectOption(donor.project.id);
 await click('Plan adjacent terrain'); step('Planned adjacent terrain');
 await expect(panel.getByText('Connection draft · sidewinder',{exact:true,includeHidden:true})).toBeAttached();
 const show=(key)=>page.evaluate((key)=>[...document.querySelectorAll('canvas')].filter(n=>n.offsetWidth&&n.offsetHeight).map(node=>({pose:node.getAttribute('data-gs-camera-pose'),gizmo:node.getAttribute('data-gs-gizmo'),w:node.clientWidth,h:node.clientHeight})),key);
 if(process.env.SWEEP_BSP_OFFSETS==='1'){
   const saved=(await call('open_project',{id:base.project.id})).project;
   const plan=await call('plan_bsp_assembly',{projectId:base.project.id,donorProjectId:donor.project.id,donorBspIndex:0,terrainSeam:true});
   const graded={...plan.terrainSeam,bankHeight:0,bearingDegrees:0,gradeRoad:true};
   const shifted=plan.tunnelPoints.map(([x,y,z],i)=>[i?75.25:x,i?35.65:36.5,z]);
   const options=[['flat',{terrainSeam:{...plan.terrainSeam,bankHeight:0}}],['grade',{terrainSeam:graded}],
     ['shifted',{terrainSeam:graded,tunnelPoints:shifted,tunnelWidth:6.5}]];
   for(const dx of [0.25,0.5,1,1.5,-0.25]){
     options.push(['shifted '+dx,{terrainSeam:graded,translation:plan.translation.map((v,i)=>v+(i===0?dx:0)),
       tunnelPoints:shifted.map((p,j)=>p.map((v,i)=>v+(i===0&&j===1?dx:0))),tunnelWidth:6.5}]);
   }
   for(const [name,change] of options){
     const draft={...plan,...change};
     try{
       const preview=await call('preview_bsp_assembly',{projectId:saved.id,draft,includeGeometry:true});
       step(name,{end:draft.tunnelPoints.at(-1),blocked:preview.sourcePreflight?.blockedFaces,starts:preview.terrainStartIssues,scenery:preview.terrainSceneryIssues?.map(({name,imported})=>({name,imported}))});
     }catch(error){step(name,String(error));}
   }
   await fs.writeFile(path.join(root,'checked-offsets.json'),JSON.stringify(report.steps,null,2));
   process.exitCode=0;
 }else{
 await click('Move neighboring BSP');
 if(process.env.DIAGNOSE_BSP_OVERLAY==='1')await page.addStyleTag({content:'.viewport > .viewport-placement-prompt { height:max-content !important; pointer-events:none !important; }'});
 const canvas=page.locator('canvas[data-gs-gizmo]:visible');
 await expect.poll(()=>canvas.count()).toBe(1);
 const g=await canvas.evaluate(node=>{
  const rect=node.getBoundingClientRect(),gizmo=JSON.parse(node.dataset.gsGizmo),[x,y]=gizmo.handles.X;
  return {origin:gizmo.objectWorldOrigin,x:rect.x+(x+1)*rect.width/2,y:rect.y+(1-y)*rect.height/2,dx:(x-gizmo.origin[0])*rect.width/2,dy:-(y-gizmo.origin[1])*rect.height/2};
 });
 const size=Math.hypot(g.dx,g.dy);
 step('Viewport handle ready',{...g,hit:await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.outerHTML?.slice(0,160),g)});
 if(g.x<0 || g.y<0)throw Error('Viewport gizmo outside window: '+JSON.stringify(g));
 await page.mouse.move(g.x,g.y);await page.mouse.down();
 await page.mouse.move(g.x+g.dx/size*3,g.y+g.dy/size*3,{steps:10});await page.mouse.up();
 await expect.poll(async()=>Math.abs(JSON.parse(await canvas.getAttribute('data-gs-gizmo')).objectWorldOrigin[0]-g.origin[0])).toBeGreaterThan(.01);
 const movedOrigin=JSON.parse(await canvas.getAttribute('data-gs-gizmo')).objectWorldOrigin;
 const dx=movedOrigin[0]-g.origin[0];
 if(dx<.05||dx>1.5)throw Error('Expected a small donor displacement, got '+dx);
 step('Moved donor using native viewport X axis',{dx,...movedOrigin});
 await page.screenshot({path:path.join(root,'placement.png')});
 await expect(panel.getByText(/^Source clearance checked at /).or(panel.locator('.bsp-error')).first()).toBeAttached({timeout:180000});
 await click('Hide BSP handle');
 await expect(page.getByTestId('assembly-source-status')).toHaveAttribute('data-source-sha',donor.project.source.sha256);
 step('Donor stays visible with its controls hidden');
 const number=async(name,value,within=panel)=>{
   const input=within.getByRole('spinbutton',{name,exact:true,includeHidden:true});
   await revealPagedControl(input);await input.fill(String(value));await input.press('Enter');await input.press('Tab');
 };
 const clearBusy=async()=>{await page.waitForTimeout(350);await expect(panel.getByRole('button',{name:/Preview draft & triangles|Rebuilding preview…/,includeHidden:true})).toBeEnabled({timeout:180000});};
 await click('Start with flat connector');
 await clearBusy();
 const grade=await control('checkbox','Grade full road width');
 await grade.focus();await grade.press('Space');await expect(grade).toBeChecked({timeout:20000});await clearBusy();
 const coords=panel.locator('details.bsp-precision > summary').filter({hasText:'Point coordinates'});
 await revealPagedControl(coords);
 await coords.click();
 await number('Destination floor Y',36.5);
 await number('Imported floor X',75.25+dx);
 await number('Imported floor Y',35.65);
 await number('Tunnel width',6.5);
 await click('Preview draft & triangles');
 await expect(panel.getByText(/^Source clearance checked at /)).toBeAttached({timeout:180000});
 await expect(panel.getByText('The landing covers one spawn.',{exact:false})).toBeAttached();
 const spawn=panel.getByRole('button',{name:'Select spawn',exact:true,includeHidden:true});
 await revealPagedControl(spawn);await spawn.click();
 const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
 await number('Position Z',-21.246,inspector); await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('open_project',{id:base.project.id})).project.scene.find(o=>o.id==='spawn-29')?.position[2]).toBeCloseTo(-21.246,3);
 step('Raised the covered destination spawn in Inspector');
 await openDrawer(page,'Construction');
 await click('Preview draft & triangles');
 await expect(panel.getByText(/^Source clearance checked at /)).toBeAttached({timeout:180000});
 await expect(panel.getByText('The landing covers one spawn.',{exact:false})).toHaveCount(0);
 step('Graded road clearance and spawn checked');
 await page.screenshot({path:path.join(root,'preview.png')});
 await click('Apply connection');
 await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('open_project',{id:base.project.id})).project.bspAssembly?.translation?.[0]).toBeCloseTo(known.bspAssembly.translation[0]+dx,4);
 step('Saved the moved donor and graded connection');
 await click('Preview joined seam & clearance');
 await expect(page.getByTestId('assembly-source-status')).not.toHaveAttribute('data-joined-triangles','0',{timeout:120000});
 await page.screenshot({path:path.join(root,'joined.png')});
 await click('Build & playtest connection');
 const build=page.getByRole('button',{name:/^Build for /}).first();
 await expect(build).toBeEnabled({timeout:120000}); step('Starting native structure, collision, and lighting');
 await build.click();
 await page.waitForTimeout(1200);
 const check=async()=>(await call('project_build_history',{id:base.project.id}));
 await expect.poll(async()=>{const h=await check();const r=h.latest??h.records?.[0]??h.builds?.[0];return r?.status;},{timeout:480000}).toMatch(/validated|failed/);
 const nativeResult=(await check()).builds[0]; step('Native build',nativeResult); if(nativeResult.status!=='validated')throw Error(nativeResult.message);
 await page.locator('.map-export>summary').first().click();
 await page.getByRole('button',{name:'Export to mods folder'}).click();
 await expect(page.getByText('Native map exported and hash-verified.',{exact:true})).toBeVisible();
 const output=(await page.locator('.map-export [role=status] code').first().textContent()).trim(); step('Export UI',{output,sha256:await hash(output)}); }
} catch (e) {
 report.error=String(e);console.error(e);if(page){await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});await fs.writeFile(path.join(root,'screen.txt'),await page.locator('body').innerText().catch(()=>''));}process.exitCode=1;
} finally{
 report.after=await Promise.all(maps.map(hash));
 await fs.writeFile(path.join(root,'evidence.json'),JSON.stringify(report,null,2));
 if(browser)await browser.close().catch(()=>{});
 app.kill();
}
