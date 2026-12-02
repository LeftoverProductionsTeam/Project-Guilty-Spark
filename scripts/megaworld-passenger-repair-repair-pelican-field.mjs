import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=process.argv[2],work=path.join(root,'working');
const file=path.join(root,'repair-authoring.json');
const plan=JSON.parse(await fs.readFile(file,'utf8'));
const craft=plan.craft.find(c=>c.short==='pelican');
const winTags=path.join(work,'tags'),tags='/mnt/'+winTags[0].toLowerCase()+winTags.slice(2).replaceAll('\\','/');
const native='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/invader-edit';
const scenario='levels/test/timberland/timberland.scenario';
const newField=[-28,47,-15.65];
const look=[-21,47,-15.65];
const points={
 deploy:[[-39.2,46.8,-6.1],[-34.5,47,-11.25],newField,look],
 recall:[[-40,47.4,-6.0],[-34.5,47,-11.25],newField,look],
 home:[[-19.4,47,-10.5],[-38.20577,59.7,-1.4],[-42.5359,57.2,-5.432854],[-46,55.200001,-7.37],[-52.06218,51.700001,-7.37]],
};
const run=args=>execFileSync('wsl.exe',['--exec',native,'-t',tags,...args,scenario],{cwd:work,windowsHide:true,encoding:'utf8'}).trim();
const args=['-n'];
for(const [name,waypoints] of Object.entries(points)){
 const list=craft.routes[name],r='command_lists['+list.i+']';
 const first=name==='home'?0:1;
 for(const [i,p] of waypoints.entries()){
  args.push('-S',r+'.points['+(first+i)+'].position',p.join(','));
  list.points[first+i]=p;
 }
 args.push('-S',r+'.commands[3].parameter1','3.3');
}
assert.equal(run(['-G','trigger_volumes[34].name']),'extraction_pelican_zone');
craft.field=newField;
craft.fieldYaw=0;
craft.zone=[-35,41,-17.8];craft.span=[14,12,7.15];
args.push('-S','trigger_volumes[34].starting_corner',craft.zone.join(','),'-S','trigger_volumes[34].ending_corner_offset',craft.span.join(','));
run(args);
assert.equal(run(['-G','vehicles[227].bsp_indices','-G','vehicles[228].bsp_indices']).replaceAll('\r',''),'1\n2048');
await fs.writeFile(file,JSON.stringify(plan,null,2)+'\n');