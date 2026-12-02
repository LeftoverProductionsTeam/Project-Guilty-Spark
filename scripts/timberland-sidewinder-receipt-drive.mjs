import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const q=process.argv[2], hash=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const file=(...v)=>path.join(q,...v);
const json=async (...names)=>JSON.parse(await fs.readFile(file(...names),'utf8'));
const spark=await json('desktop-8SJrgG','shoulder-export.json');
const map=spark.steps.at(-1).detail, build=spark.steps.at(-2).detail;
if(!map.sha256||map.sha256!==build.sha256||map.sha256!==await hash(map.output)||spark.after.some((sum,i)=>sum!==spark.originals[i]))throw Error('Native export identity failed');
const runs=[];
for(const dir of ['east','west']){
 const root='shoulder-'+dir;
 const result=await json(root,'drive-result.json'), ids=await json(root,'hashes.json');
 const direction=dir==='east'?1:-1;
 if(ids.stage.toLowerCase()!==map.sha256||await hash(file(root,'maps_ce','timberland.map'))!==map.sha256)throw Error('Drive did not run exact export');
 const log=await fs.readFile(file(root,'stderr.log'),'utf8');
 const start=Number(result.start[0]), end=Number(result.farLanding[0]);
 const poses=[...log.matchAll(/network test: tick (\d+) player 0: \(([^)]+)\) h([\d.]+)\/([\d.]+)( riding)?[^|\r\n]*/g)]
   .filter(m=>+m[1]>=start&&+m[1]<=end)
   .map(m=>({tick:+m[1],position:m[2].split(/ +/).map(Number),health:+m[3],shields:+m[4],riding:!!m[5]}));
 const seats=[...log.matchAll(/network test: seated (\d+) (\d+) ([a-f\d]+) seat (\d+)/gi)].filter(m=>+m[1]>=start&&+m[1]<=end);
 const sameCar=seats.length>=3&&seats.every(m=>m[3]===seats[0][3]&&m[4]==='0');
 if(poses.length<6||poses.some(p=>!p.riding||p.health!==1||p.shields!==1)||!sameCar)throw Error(dir+' did not have continuous healthy driver samples');
 if(!poses.some(p=>p.position[0]>47&&p.position[0]<77)||poses.some(p=>p.position[1]<32.5||p.position[1]>40))throw Error(dir+' missed the intended lane');
 const cues=[...log.matchAll(/cue at tick (\d+):/g)];
 if(cues.some(m=>+m[1]>=start&&+m[1]<=end))throw Error(dir+' has non-driving commands during the crossing');
 const carIndex=Number.parseInt(seats[0][3],16)&0xffff;
 const stockWarthog=new RegExp('network test: item \\d+ '+carIndex+' [^\\r\\n]* vehicles\\\\warthog\\\\mp_warthog\\r?$','mi').test(log);
 if(!stockWarthog)throw Error(dir+' selected a different vehicle');
 runs.push({direction:dir,exeSha256:ids.exe.toLowerCase(),car:seats[0][3],seat:0,poses});
}
if(runs[0].exeSha256!==runs[1].exeSha256)throw Error('The runtime changed between drives');
const filePath=file('shoulder-drive-receipt.json');
await fs.writeFile(filePath,JSON.stringify({schemaVersion:1,candidateSha256:spark.binary,map,build,sources:spark.originals,runs},null,2)+'\n');
console.log(filePath);
for(const run of runs)console.log(run.direction,run.car,run.poses[0],run.poses.at(-1),run.poses.length);