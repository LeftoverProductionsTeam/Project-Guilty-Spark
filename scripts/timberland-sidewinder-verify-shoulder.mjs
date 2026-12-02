import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const q=process.argv[2], desk=path.join(q,'desktop-8SJrgG');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
let report=null;
for(let i=0;i<520;i++){
  if(await fs.stat(path.join(desk,'shoulder-failure.json')).then(()=>true,()=>false)) throw Error('The Spark build stopped before export.');
  try {report=JSON.parse(await fs.readFile(path.join(desk,'shoulder-export.json'),'utf8'));break;} catch(error){if(error.code!=='ENOENT'&&!(error instanceof SyntaxError))throw error;}
  await sleep(1000);
}
if(!report)throw Error('No validated export receipt.');
const map=report.steps.at(-1).detail;
console.log('Exact export',map);
const one=(dir,alias)=>new Promise((resolve,reject)=>{
 const app=spawn(process.execPath,[path.join(q,'drive-refit.mjs'),path.join(q,'shoulder-'+dir),map.output,dir,alias],{stdio:'inherit',windowsHide:true});
 app.on('error',reject);app.on('exit',code=>resolve({dir,code}));
});
const results=await Promise.all([one('west','127.0.0.4'),one('east','127.0.0.5')]);
console.log('Drive results',results);
if(results.some(r=>r.code!==0))process.exitCode=1;