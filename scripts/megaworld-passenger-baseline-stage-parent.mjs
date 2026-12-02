import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
const {beginQaStorage}=await import(pathToFileURL(path.resolve('scripts/native-qa-storage.mjs')));
const root=process.env.SPARK_TRANSPORT_QA;
const parent='D:/Spark Private Playtests/MegaWorld Supply deb86e7c/timberland.map';
const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
if(await hash(parent)!=='deb86e7cd106df83e24c49cb081821fb688be504e2c1cf94f2f95f69e2f0fece') throw Error('Parent map changed');
if(await hash(parent.replace('.map','.spark-mode.json'))!=='cc2b6248e9c7abe07b813af2be06aa0d97de6019d37faacc7297aed70b129484') throw Error('Parent receipt changed');
const exe=path.resolve('tools/invader/invader-extract.exe');
const finish=await beginQaStorage(root,{workflow:'megaworld-passenger-transport',appSha256:await hash(exe),reservationBytes:3*1024**3});
let passed=false;
try{
 const work=await finish.createScratch('working'); await fs.mkdir(path.join(work,'tags'));
 const out=await fs.open(path.join(root,'extraction.log'),'wx');
 try{
  const child=spawn(exe,['-t',path.join(work,'tags'),parent],{cwd:work,windowsHide:true,stdio:['ignore',out.fd,out.fd]});
  const wait=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Invader extract exited '+code)));});
  await finish.trackProcess(child); await wait;
 }finally{await out.close();}
 await fs.writeFile(path.join(root,'source-ready.json'),JSON.stringify({parent:await hash(parent),work}));
 console.log('Recovered exact parent to '+work);
 const limit=Date.now()+20*60_000;
 while(Date.now()<limit){
   if(await fs.stat(path.join(root,'authoring-finished')).then(()=>true,()=>false)){passed=true;break;}
   await new Promise(resolve=>setTimeout(resolve,3000));
 }
}finally{await finish(passed?'passed':'interrupted');}

