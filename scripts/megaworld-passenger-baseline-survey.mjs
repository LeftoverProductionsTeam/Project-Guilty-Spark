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
 const details=await page.evaluate(async file=>{
  const results=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
  const m=results[0].inspection.mesh;
  const result={sha:results[0].inspection.sha256,parts:m.parts.map((p,i)=>({i,name:p.name})),results:[]};
  const candidates=[
    {role:'unsc-base',slot:0,center:[-46,55.2,-8.63]},
    {role:'unsc-field',slot:0,center:[-9.08,45.80,-18]},
    {role:'cov-base',slot:11,center:[1319.1559,587.8411,-14.71]},
    {role:'cov-field',slot:11,center:[1327.6166,561.1763,-15]},
  ];
  for(const item of candidates){
   const {slot,center:[cx,cy,z]}=item,p=m.parts[slot],surfaces=[];
   for(let i=p.indexStart;i+2<p.indexStart+p.indexCount;i+=3){
    const [a,b,c]=m.indices.slice(i,i+3).map(v=>m.positions.slice(3*v,3*v+3));
    const xx=[a[0],b[0],c[0]],ys=[a[1],b[1],c[1]];
    if(Math.max(...xx)<cx-25||Math.min(...xx)>cx+25||Math.max(...ys)<cy-25||Math.min(...ys)>cy+25)continue;
    const d=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if(Math.abs(d)>1e-5)surfaces.push({a,b,c,d});
   }
   function vertical(x,y){
    const hits=[];
    for(const {a,b,c,d} of surfaces){
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/d;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/d;
      if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001){const height=u*a[2]+v*b[2]+(1-u-v)*c[2]; if(!hits.some(h=>Math.abs(h.z-height)<1e-3&&h.d*d>0))hits.push({z:height,d});}
    }
    return hits.sort((a,b)=>b.z-a.z);
   }
   const samples=[];
   for(let dx=-12;dx<=12;dx+=2)for(let dy=-12;dy<=12;dy+=2){
     const x=cx+dx,y=cy+dy;
     const points=[[x,y],[x+3.2,y],[x-3.2,y],[x,y+2.2],[x,y-2.2],[x+2.8,y+2],[x-2.8,y-2]];
     const ground=points.map(([x,y])=>vertical(x,y).find(r=>r.d>0&&r.z<z+4&&r.z>z-7)?.z);
     if(ground.some(z=>z===undefined))continue;
     const range=Math.max(...ground)-Math.min(...ground);
     if(range>.5)continue;
     const roof=points.map(([x,y],i)=>vertical(x,y).filter(hit=>hit.z>ground[i]+.035).at(-1)?.z??null);
     if(roof.some((ceiling,i)=>ceiling!==null&&ceiling-ground[i]<7))continue;
     samples.push({x,y,z:ground[0],range,dist:Math.hypot(dx,dy),roof});
   }
   result.results.push({...item,centerWitness:vertical(cx,cy),samples:samples.sort((a,b)=>a.dist-b.dist||a.range-b.range).slice(0,18)});
  }
  return result;
 },'D:/Spark Private Playtests/MegaWorld Supply deb86e7c/timberland.map');
 await fs.writeFile(path.join(root,'ground-survey.json'),JSON.stringify(details,null,2));
 console.log(JSON.stringify(details.results.map(({role,centerWitness,samples})=>({role,centerWitness,samples:samples.slice(0,6)}))));
}finally{if(c)await c.close().catch(()=>{});app.kill();}
