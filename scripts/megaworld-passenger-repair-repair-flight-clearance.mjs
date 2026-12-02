import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=process.argv[2],work=path.join(root,'working');
const file=path.join(root,'repair-authoring.json');
const plan=JSON.parse(await fs.readFile(file,'utf8'));
const ship=plan.craft.find(c=>c.short==='spirit');
const w=path.join(work,'tags'),tags='/mnt/'+w[0].toLowerCase()+w.slice(2).replaceAll('\\','/');
const native='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/invader-edit';
const scenario='levels/test/timberland/timberland.scenario';
const run=args=>execFileSync('wsl.exe',['--exec',native,'-t',tags,...args,scenario],{cwd:work,windowsHide:true,encoding:'utf8'}).trim();
const args=['-n'];
const set=(name,value)=>args.push('-S',name,Array.isArray(value)?value.join(','):String(value));
const home=[1316,563,-15.49],stop=[1316,563,-12.88];
const points={
 deploy:[[1324,568,-10.1],[1326,559.5,-5.5],[1329.80,560.741,-9.7],[1331.62,557.18,-13.53],[1334.79,550.94,-13.53]],
 recall:[[1324,568,-10.1],[1326,559.1,-5.5],[1329.80,560.741,-9.7],[1331.62,557.18,-13.53],[1334.79,550.94,-13.53]],
 home:[[1337.29,546.03,-6.25],[1326.3,558.9,-5.4],[1313.5,564.25,-8.1],stop,[1323,567.375,-12.88]],
 hold:[home],
};
for(const [name,waypoints] of Object.entries(points)){
 const route=ship.routes[name], r='command_lists['+route.i+']';
 for(const [i,p] of waypoints.entries())set(r+'.points['+i+'].position',p);
 route.points=waypoints;
 if(name!=='hold')set(r+'.commands[3].parameter1',3.1);
}
assert.equal(run(['-G','trigger_volumes[31].name']),'spirit_return');
set('command_lists[4].commands[5].parameter1',3.05);
set('command_lists[8].commands[5].parameter1',2.1);
set('vehicles[228].position',home);
set('vehicles[228].rotation',[0.5585993153,0,0]);
set('trigger_volumes[31].starting_corner',[1310,559,-15.94]);
set('trigger_volumes[31].ending_corner_offset',[11.5,8.25,4.6]);
set('encounters[1].squads[0].starting_locations[0].position',[1314.75,563.8,-15.48]);
set('encounters[1].squads[0].starting_locations[0].facing',0.5585993153);
run(args);
assert.equal(run(['-G','vehicles[227].bsp_indices','-G','vehicles[228].bsp_indices']).replaceAll('\r',''),'1\n2048');
ship.base=home;ship.baseYaw=0.5585993153;ship.baseExit=[1314.75,563.8,-15.48];ship.field=points.deploy[3];
await fs.writeFile(file,JSON.stringify(plan,null,2)+'\n');

