import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root=process.argv[2],w=path.join(root,'working');
const latin=p=>'/mnt/'+p[0].toLowerCase()+p.slice(2).replaceAll('\\','/');
const tool='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement';
const tags=latin(path.join(w,'tags')),scenario='levels/test/timberland/timberland.scenario';
const original='D:\\Spark Private Playtests\\MegaWorld Passenger 45c16fdb';
const source=JSON.parse(await fs.readFile(path.join(original,'authoring/authored.json'),'utf8'));
const run=(name,args)=>execFileSync('wsl.exe',['--exec',tool+'/'+name,...args],{cwd:w,windowsHide:true,encoding:'utf8',maxBuffer:12*1024*1024}).trim();
const edit=(args)=>run('invader-edit',['-t',tags,...args,scenario]);
const lines=s=>s.split(/\r?\n/);
const set=(a,key,val)=>a.push('-S',key,Array.isArray(val)?val.join(','):String(val));
run('invader-extract',['-O','-t',tags,'-s','*.scenario',latin(path.join(original,'timberland.map'))]);
const oldMasks=lines(edit(['-G','vehicles[*].bsp_indices']));
assert.equal(oldMasks.length,229);
assert.deepEqual(oldMasks.slice(227),['0','0']);
await fs.writeFile(path.join(root,'baseline-vehicles.json'),JSON.stringify(oldMasks));
const patch = {
 pelican:{
  deploy:[[-54.4,50.35,-3.1],[-28.8,45.2,-1.4]],
  recall:[[-54.4,50.35,-3.1],[-30.8,46.1,-1.4]],
  home:[[-2.4,39.07,-12.4],[-38.20577,59.7,-1.4]],
 },
 spirit:{
  deploy:[[1331.65,587.841,-10.65],[1336.25,573.4,-8.7]],
  recall:[[1331.65,587.841,-10.65],[1335.45,575.1,-8.7]],
  home:[[1337.29,546.03,-10.55],[1310.155884,587.841125,-8.45]],
 }
};
const args=['-n'];
for(const c of source.craft) {
 const mask=1<<c.slot;
 set(args,'vehicles['+c.vehicle+'].bsp_indices',mask);
 for(const variant of ['deploy','recall','home']){
  const route=c.routes[variant];
  const row='command_lists['+route.i+']';
  assert.equal(edit(['-G',row+'.name']),route.name);
  for(const [i,p] of patch[c.short][variant].entries()) {
    set(args,row+'.points['+i+'].position',p);
    route.points[i]=p;
  }
  set(args,row+'.commands[0].parameter1',c.short==='pelican'?3.15:3.4);
  for(const command of [1,2,4])set(args,row+'.commands['+command+'].atom_modifier',1);
 }
}
edit(args);
assert.deepEqual(lines(edit(['-G','vehicles[*].bsp_indices'])),[...oldMasks.slice(0,227),'1','2048']);
await fs.writeFile(path.join(root,'repair-authoring.json'),JSON.stringify(source,null,2)+'\n');
console.log('Authored home masks and continuous climb/cruise waypoints in six native lists.');