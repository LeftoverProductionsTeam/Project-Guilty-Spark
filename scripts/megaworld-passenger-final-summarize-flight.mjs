import fs from 'node:fs/promises';
const [file,ship]=process.argv.slice(2);
const log=await fs.readFile(file,'utf8');
const bsp=ship==='pelican'?0:11;
const phaseMarks=[...log.matchAll(new RegExp(`cue at tick (\\d+):\\s+ai_command_list pt_${ship}_pilot/source_squad pt_${ship}_(deploy|home|recall)`, 'g'))].map((m)=>[Number(m[1]),m[2]]);
const numbers=/aircraft (\d+) (\d+) ground ([01]) rest ([01]) landed ([01]) up ([\d.]+) motion ([\d.]+) spin ([\d.]+) throttle ([\d.]+) facing [-. \d]+ origin ([-.\d]+) ([-.\d]+) ([-.\d]+).* bsp (\d+)\b/g;
const sample=[...log.matchAll(numbers)].map((m)=>m.slice(1).map(Number)).filter((x)=>x[12]===bsp);
const pads=ship==='pelican'?{home:[-46,55.2,-7.37],field:[-28,47,-15.65]}:{home:[1316,563,-12.88],field:[1331.62,557.18,-13.53]};
const field=x=>Math.hypot(x[9]-pads.field[0],x[10]-pads.field[1],x[11]-pads.field[2])<4;
const home=x=>ship==="spirit" ? x[9]>=1310 && x[9]<=1321.5 && x[10]>=559 && x[10]<=568.7 && x[11]>=-15.94 && x[11]<=-11.34 : Math.hypot(x[9]-pads.home[0],x[10]-pads.home[1],x[11]-pads.home[2])<4;
function point(a){return a&&{tick:a[0],ground:!!a[2],rest:!!a[3],landed:!!a[4],upright:a[5],linearSpeed:a[6],angularSpeed:a[7],throttle:a[8],pose:a.slice(9,12),bsp:a[12]};}
const report=Object.fromEntries(phaseMarks.map(([start,name],i)=>{
  const options=sample.filter((x)=>x[0]>=start&&x[0]<(phaseMarks[i+1]?.[0]??Infinity));
  const focus=options.filter(name==='home'?home:field);
  const acceptable=x=>x[2]&&x[4]&&x[6]<=0.005&&x[7]<=0.01&&x[8]===0&&(name==='home'||x[3]);
  return [name,{start,tickEnd:options.at(-1)?.[0],airborneWitness:point(options.find((x)=>!x[2])),safeStop:point(focus.find(acceptable)),lastNearPad:point(focus.at(-1)),last:point(options.at(-1))}];
}));
console.log(JSON.stringify({ship,nativeAdmission:log.includes('native hub admitted'),phases:report},null,2));

