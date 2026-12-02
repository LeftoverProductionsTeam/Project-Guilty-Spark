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
const root=path.join(qa,'desktop-8SJrgG');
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
 const id='4bab6ec1-224d-44e3-9d08-f4a88284ecf0';
 await chooseTool(page,'Map library');await page.locator('.map-card[data-project-id="'+id+'"]').click();
 await chooseTool(page,'Level editor');
 const number=async(within,name,value)=>{
   const input=within.getByRole('spinbutton',{name,exact:true,includeHidden:true});await revealPagedControl(input);
   await input.fill(String(value));await input.press('Enter');await input.press('Tab');
 };
 await openDrawer(page,'Objects');
 const objects=page.getByRole('region',{name:'Objects panel',exact:true});
 const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
 const search=objects.getByRole('textbox',{name:'Search scene objects',exact:true,includeHidden:true});
 const props=[
  ['Scenery-19','mp_tree_pine_tall · 20',[33,43,-19.58]],
  ['Scenery-20','mp_boulder_granite_large_02 · 21',[35,41.5,-20.65]],
  ['Scenery-166','mp_boulder_granite_large_01 · 167',[33,30,-21.24]],
 ];
 for(const [,name,position] of props){
  await openDrawer(page,'Objects');await revealPagedControl(search);await search.fill(name);
  const object=objects.getByRole('button',{name,exact:true,includeHidden:true});
  await revealPagedControl(object);await object.click();await openDrawer(page,'Inspector');
  for(const [i,axis] of ['X','Y','Z'].entries())await number(inspector,'Position '+axis,position[i]);
  step('Moved approach scenery',{name,position});
 }
 await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('open_project',{id})).project.scene.find(o=>o.id==='Scenery-19')?.position[1]).toBe(43);
 await openDrawer(page,'Construction');
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const control=async(role,name)=>{const n=panel.getByRole(role,{name,exact:true,includeHidden:true});await revealPagedControl(n);return n;};
 for(const selector of ['.bsp-assembly>summary','details.bsp-precision > summary']){
   const detail=panel.locator(selector).filter(selector.includes('precision')?{hasText:'Point coordinates'}:{}).first();
   await revealPagedControl(detail);if(await detail.locator('..').getAttribute('open')===null)await detail.click();
 }
 await number(panel,'Imported floor X',87);
 await page.waitForTimeout(400);
 await expect(panel.getByRole('button',{name:/Preview draft & triangles|Rebuilding preview…/,includeHidden:true})).toBeEnabled({timeout:180000});
 await number(panel,'Imported floor Y',36);
 await page.waitForTimeout(400);
 await expect(panel.getByRole('button',{name:/Preview draft & triangles|Rebuilding preview…/,includeHidden:true})).toBeEnabled({timeout:180000});
 await (await control('button','Preview draft & triangles')).click();
 await expect(panel.getByText(/^Source clearance checked at 194 points/)).toBeAttached({timeout:180000});
 await expect(panel.getByText(/The landing covers.*spawn/)).toHaveCount(0);
 await (await control('button','Apply connection')).click();await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('open_project',{id})).project.bspAssembly?.tunnelPoints?.[1]).toEqual([87,36,-21.075042829581236]);
 await page.screenshot({path:path.join(root,'refit.png')});
 step('Reopened saved project, cleared the west approach and extended road into the Sidewinder floor');
 await fs.writeFile(path.join(root,'refit-start.json'),JSON.stringify(report,null,2));
 await (await control('button','Build & playtest connection')).click();
 const build=page.getByRole('button',{name:/^Build for /}).first();await expect(build).toBeEnabled({timeout:120000});
 await build.click();
 const check=async()=>(await call('project_build_history',{id})).builds.find(b=>b.id!=='d1727798-ddd7-4384-aed3-88993beefd26');
 await expect.poll(async()=>(await check())?.status,{timeout:540000}).toMatch(/validated|failed/);
 const job=await check();step('Refit build',job);
 if(job.status!=='validated')throw Error(job.message);
 const history=page.locator('summary').filter({hasText:/Build history/}).first();
 await revealPagedControl(history);
 if(await history.locator('..').getAttribute('open')===null)await history.click();
 const exp=page.locator('.map-export>summary').first();await revealPagedControl(exp);await exp.click();
 const drawer=exp.locator('..');const select=drawer.getByRole('combobox',{name:'Map export runtime'});
 await expect(select.locator('option[value=chupathingyCe]')).toHaveCount(1);
 await select.selectOption('chupathingyCe');await drawer.getByRole('button',{name:'Export to mods folder'}).click();
 await expect(drawer.getByText('Native map exported and hash-verified.',{exact:true})).toBeVisible();
 const output=(await drawer.locator('[role=status] code').first().textContent()).trim();
 const sha256=await hash(output);if(sha256!==job.sha256)throw Error('Export changed native identity');
 step('Exported refit',{output,sha256});
 report.after=await Promise.all(maps.map(hash));
 if(JSON.stringify(report.after)!==JSON.stringify(report.originals))throw Error('Originals changed');
 await fs.writeFile(path.join(root,'refit-export.json'),JSON.stringify(report,null,2)+'\n');
} catch(e){console.error(e);report.error=String(e);await fs.writeFile(path.join(root,'refit-failure.json'),JSON.stringify(report,null,2));if(page)await fs.writeFile(path.join(root,'refit-screen.txt'),await page.locator('body').innerText().catch(()=>''));process.exitCode=1;}
finally{if(browser)await browser.close().catch(()=>{});app.kill();}