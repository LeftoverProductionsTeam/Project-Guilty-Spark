import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=process.argv[2],require=createRequire(path.resolve('package.json'));
const {chromium,expect}=require('@playwright/test');
const server=net.createServer();
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const port=server.address().port;
await new Promise(r=>server.close(r));
const app=spawn(path.resolve('Latest/GuiltySpark.exe'),[],{windowsHide:true,stdio:'ignore',env:{...process.env,GUILTY_SPARK_DATA_DIR:path.join(root,'working','mesh-library'),WEBVIEW2_USER_DATA_FOLDER:path.join(root,'working','mesh-webview'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port}});
let c;
try{
 let endpoint='http://127.0.0.1:'+port;
 await expect.poll(()=>fetch(endpoint+'/json/version').then(r=>r.ok,()=>false),{timeout:45000}).toBe(true);
 c=await chromium.connectOverCDP(endpoint);
 let page;
 await expect.poll(()=>!!(page=c.contexts().flatMap(x=>x.pages()).find(p=>p.url().includes('tauri.localhost'))),{timeout:45000}).toBe(true);
 const points=[[-17,40.25,-15.3],[-13.08,41.8,-18.09],[1323.12,584.9,-11.3]];
 const result=await page.evaluate(async ({file,points})=>{
   const [{inspection:m}]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
   return points.map(([x,y,z])=>m.objects.filter(o=>Math.hypot(o.position[0]-x,o.position[1]-y)<6.5&&Math.abs(o.position[2]-z)<8).map(o=>[o.kind,o.name,o.position]));
 },{file:'D:/Spark Private Playtests/MegaWorld Passenger 45c16fdb/timberland.map',points});
 console.log(JSON.stringify(result));
 await fs.writeFile(path.join(root,'landing-nearby.json'),JSON.stringify(result,null,2));
}finally{await c?.close().catch(()=>{});app.kill();}