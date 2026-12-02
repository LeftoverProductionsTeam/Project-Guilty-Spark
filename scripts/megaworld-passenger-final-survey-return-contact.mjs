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
 const authored=JSON.parse(await fs.readFile(path.join(root,'repair-authoring.json'),'utf8'));
 const traces=await page.evaluate(async ({file,craft})=>{
  const [{inspection}]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
  const mesh=inspection.mesh, traces=[];
  for(const c of craft){
   const part=mesh.parts[c.slot], tris=[];
   for(let i=part.indexStart;i+2<part.indexStart+part.indexCount;i+=3){
    const [a,b,d]=mesh.indices.slice(i,i+3).map(v=>mesh.positions.slice(3*v,3*v+3));
    const determinant=(b[1]-d[1])*(a[0]-d[0])+(d[0]-b[0])*(a[1]-d[1]);
    if(Math.abs(determinant)<1e-6)continue;
    if(Math.max(a[0],b[0],d[0])<Math.min(c.base[0],c.field[0])-20||Math.min(a[0],b[0],d[0])>Math.max(c.base[0],c.field[0])+20||
       Math.max(a[1],b[1],d[1])<Math.min(c.base[1],c.field[1])-20||Math.min(a[1],b[1],d[1])>Math.max(c.base[1],c.field[1])+20)continue;
    tris.push({a,b,d,determinant});
   }
   function samples(x,y){
    const zs=[];
    for(const {a,b,d,determinant} of tris){
     const u=((b[1]-d[1])*(x-d[0])+(d[0]-b[0])*(y-d[1]))/determinant;
     const v=((d[1]-a[1])*(x-d[0])+(a[0]-d[0])*(y-d[1]))/determinant;
     if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)zs.push({z:u*a[2]+v*b[2]+(1-u-v)*d[2],up:determinant>0});
    }
    return zs;
   }
   if(c.short==='spirit'){
    const out={kind:'field-landing-grid',rows:[]};
    const kind=o=>o.kind==='Vehicle'?'v':o.kind==='Control'?'c':o.kind==='Scenery'&&/pine|boulder|rock/.test(o.name)?'s':null;
    const relevant=inspection.objects.filter(o=>kind(o)&&o.position[0]>1300&&o.position[0]<1336&&o.position[1]>552&&o.position[1]<601);
    const origin=[1322.589,564.807,-12.515];
    traces.push({kind:'return-contact-neighborhood',origin,neighboringPlacements:relevant.map(o=>({name:o.name,kind:o.kind,position:o.position,horizontalDistance:Math.hypot(o.position[0]-origin[0],o.position[1]-origin[1])})).sort((a,b)=>a.horizontalDistance-b.horizontalDistance).slice(0,12),terrain:[[-4,-2],[-2,0],[0,0],[0,2],[2,0],[4,0],[0,-2]].map(([dx,dy])=>({offset:[dx,dy],surface:samples(origin[0]+dx,origin[1]+dy).sort((a,b)=>b.z-a.z)}))});
    const positions=[];
    for(let y=579;y<=589;y++)for(let x=1308;x<=1321;x++){
      const samplesAt=[[x,y],[x+2,y],[x-2,y],[x,y+2],[x,y-2]].map(p=>samples(...p).filter(z=>z.up&&z.z<-7&&z.z>-23).sort((a,b)=>b.z-a.z)[0]?.z);
      if(samplesAt.some(z=>z===undefined)||samplesAt[0]>-13.5)continue;
      const span=Math.max(...samplesAt)-Math.min(...samplesAt);
      const obstacles=relevant.map(o=>({name:o.name,d:Math.hypot(o.position[0]-x,o.position[1]-y)-(kind(o)==='v'?1.6:kind(o)==='c'?0.4:1.2)})).sort((a,b)=>a.d-b.d);
      if(span<0.7)positions.push({x,y,z:samplesAt[0],span,clearance:obstacles[0].d,near:obstacles[0].name});
    }
    out.rows=positions.sort((a,b)=>b.clearance-a.clearance);
    traces.push(out);
   }
   if(c.short==='spirit'){
    const result={kind:'spirit-grid',x:[1310,1314,1318,1320,1322,1324,1326,1328,1330,1332,1334,1336],rows:[]};
    for(let y=551;y<=597;y+=2)result.rows.push({y,levels:result.x.map(x=>samples(x,y).filter(h=>h.z>-25&&h.z<8).sort((a,b)=>b.z-a.z).map(k=>[+k.z.toFixed(2),k.up?1:0]))});
    traces.push(result);
   }
   for(const route of ['deploy','recall','home']){
    const path=[route==='home'?c.field:c.base,...c.routes[route].points.slice(0,4)];
    const points=[];
    for(let i=0;i<path.length-1;i++)for(let j=0;j<=12;j++){
     const t=j/12,p=path[i].map((v,k)=>v+(path[i+1][k]-v)*t);
     const [x,y,z]=p;
     const terrain=samples(x,y).filter(h=>h.up&&h.z<z+10).map(h=>h.z).sort((a,b)=>b-a)[0]??null;
     points.push({segment:i,t,point:p,terrain,verticalClearance:terrain===null?null:z-terrain});
    }
    traces.push({aircraft:c.short,route,points});
   }
  }
  return {mapSha256:inspection.sha256,traces};
 },{file:'D:/Spark Private Playtests/MegaWorld Passenger Validation 9cdb6c77/timberland.map',craft:authored.craft});
 await fs.writeFile(path.join(root,'spirit-return-contact-neighborhood.json'),JSON.stringify(traces,null,2)+'\n');
 console.log(JSON.stringify(traces.traces.find(r=>r.kind==='return-contact-neighborhood'),null,2));
}finally{await c?.close().catch(()=>{});app.kill();}
