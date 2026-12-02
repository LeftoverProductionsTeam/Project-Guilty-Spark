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
const home=[1313.2,584,-15.6876],stop=[1313.2,584,-14.36];
const points={
 deploy:[[1313.2,574.1,-8.9],[1322.15,564.9,-8.55],[1329.80,560.741,-11.77],[1331.62,557.18,-13.53],[1334.79,550.94,-13.53]],
 recall:[[1313.2,574.1,-8.9],[1321.45,566.2,-8.7],[1329.80,560.741,-11.77],[1331.62,557.18,-13.53],[1334.79,550.94,-13.53]],
 home:[[1337.29,546.03,-10.55],[1313.2,588.0,-8.65],[1313.2,586.9,-10.65],stop,[1313.2,577,-14.36]],
 hold:[home],
};
for(const [name,waypoints] of Object.entries(points)){
 const route=ship.routes[name], r='command_lists['+route.i+']';
 for(const [i,p] of waypoints.entries())set(r+'.points['+i+'].position',p);
 route.points=waypoints;
 if(name!=='hold')set(r+'.commands[3].parameter1',3.1);
}
assert.equal(run(['-G','trigger_volumes[31].name']),'spirit_return');
set('vehicles[228].position',home);
set('vehicles[228].rotation',[-Math.PI/2,0,0]);
set('trigger_volumes[31].starting_corner',[1310.05,580.76,-15.91]);
set('trigger_volumes[31].ending_corner_offset',[12.1,8.25,4.45]);
set('encounters[1].squads[0].starting_locations[0].position',[1312.1,585.2,-15.68]);
set('encounters[1].squads[0].starting_locations[0].facing',-Math.PI/2);
run(args);
assert.equal(run(['-G','vehicles[227].bsp_indices','-G','vehicles[228].bsp_indices']).replaceAll('\r',''),'1\n2048');
ship.base=home;ship.baseYaw=-Math.PI/2;ship.baseExit=[1312.1,585.2,-15.68];ship.field=points.deploy[3];
await fs.writeFile(file,JSON.stringify(plan,null,2)+'\n');