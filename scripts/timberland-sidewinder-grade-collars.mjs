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
 const project=(await call('open_project',{id})).project;
 const old=project.bspAssembly;
 const options=[[87,36.5,6.25,7.5],[87.4,36.5,6.5,7.75],[86.9,36.5,6.75,7.25],[86.75,36.5,6.5,8]];
 const checks=[];
 for(const [x,y,width,shoulder] of options){
  const draft={...old,tunnelPoints:[old.tunnelPoints[0],[x,y,-21.075042829581236]],tunnelWidth:width,terrainSeam:{...old.terrainSeam,shoulderWidth:shoulder}};
  try {
    const p=await call('preview_bsp_assembly',{projectId:id,draft,includeGeometry:true});
    const detail={x,y,width,shoulder,light:p.sourcePreflight?.lightingRisks,walk:p.walkSamples,blocked:p.sourcePreflight?.blockedFaces,notes:p.warnings,issues:p.terrainStartIssues,scenery:p.terrainSceneryIssues};
    step('Readiness',detail);checks.push(detail);
  }catch(e){const detail={x,y,width,error:String(e)};step('Readiness',detail);checks.push(detail);}
  await fs.writeFile(path.join(root,'grade-options.json'),JSON.stringify(checks,null,2));
 }
} catch(e){console.error(e);process.exitCode=1;}
finally{if(browser)await browser.close().catch(()=>{});app.kill();}