import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=process.argv[2],work=path.join(root,'working');
const spec=path.join(root,'repair-authoring.json');
const plan=JSON.parse(await fs.readFile(spec,'utf8'));
const spirit=plan.craft.find(c=>c.short==='spirit');
const winTags=path.join(work,'tags');
const tags='/mnt/'+winTags[0].toLowerCase()+winTags.slice(2).replaceAll('\\','/');
const native='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/invader-edit';
const scenario='levels/test/timberland/timberland.scenario';
const base=[1323.12,584.90,-11.30];
const points={deploy:[base,[1323.9,573.65,-7.1]],recall:[base,[1323.65,575.30,-7.45]]};
const args=['-n'];
for(const [name,waypoints] of Object.entries(points)){
 const list=spirit.routes[name];
 for(const [i,p] of waypoints.entries()){
  args.push('-S','command_lists['+list.i+'].points['+i+'].position',p.join(','));
  list.points[i]=p;
 }
}
const run=(args)=>execFileSync('wsl.exe',['--exec',native,'-t',tags,...args,scenario],{cwd:work,windowsHide:true,encoding:'utf8'}).trim();
run(args);
assert.equal(run(['-G','vehicles[227].bsp_indices','-G','vehicles[228].bsp_indices']).replaceAll('\r',''),'1\n2048');
await fs.writeFile(spec,JSON.stringify(plan,null,2)+'\n');