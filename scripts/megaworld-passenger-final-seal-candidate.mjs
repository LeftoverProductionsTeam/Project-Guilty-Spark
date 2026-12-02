import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=process.argv[2],work=path.join(root,'working'),folder=process.argv[3]??'candidate';
const linux=p=>'/mnt/'+p[0].toLowerCase()+p.slice(2).replaceAll('\\','/');
const native='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement';
const source='D:\\Spark Private Playtests\\MegaWorld Passenger 45c16fdb';
const stage=path.join(work,folder),map=path.join(stage,'timberland.map'),read=path.join(stage,'readback');
const tag='levels/test/timberland/timberland.scenario';
const hash=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const json=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const run=(tool,args)=>execFileSync('wsl.exe',['--exec',native+'/'+tool,...args],{cwd:work,windowsHide:true,encoding:'utf8',maxBuffer:24*1024*1024}).trim();
const sha=await hash(map),pre=await json(path.join(source,'passenger-readback.json'));
assert.equal(await hash(path.join(source,'timberland.map')),pre.mapSha256);
const audit=Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(k=>[k,run('invader-info',['-T',k,linux(map)])]));
assert.ok(Object.values(audit).every(v=>v==='0'||v==='false'));
await fs.mkdir(read);
run('invader-extract',['-t',linux(read),'-s','*.scenario','-s','*.scenario_structure_bsp',linux(map)]);
const fields=(dir,keys)=>run('invader-edit',['-t',linux(dir),...keys.flatMap(k=>['-G',k]),tag]).split(/\r?\n/);
const basemasks=await json(path.join(root,'baseline-vehicles.json'));
assert.deepEqual(fields(read,['vehicles[*].bsp_indices']),[...basemasks.slice(0,227),'1','2048']);
const checkTags=await Promise.all(pre.preservedStructureTags.map(async a=>{
 const actual=await hash(path.join(read,a.path));
 if(['restored-bounds','field-pad','flight-pad','south-lane','grounded-transport','approach-clearance','flight-power','passenger-airspeed','settled-pads','field-settlement','south-home-line','seat-and-pad','pad-clearance','landed-pads','field-axis'].includes(folder)&&a.path==='gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp'){
  assert.equal(actual,await hash(path.join(work,'tags',a.path)));
  const old=await fs.readFile(path.join(work,'icefields-original-bounds.scenario_structure_bsp'));
  const added=await fs.readFile(path.join(read,a.path));
  assert.equal(old.length,added.length);
  const diff=[];for(let i=0;i<old.length;i++)if(old[i]!==added[i])diff.push(i);
  assert.ok(diff.length>0&&diff.every(i=>i>=40&&i<=43||i>=80&&i<=87),'BSP11 changed outside its tag checksum and two flight bounds');
  return {...a,adjusted:actual,differentBytes:diff,originalFlightBounds:[-16.450380,-16.450380],restoredStockFlightBounds:[0,0]};
 }
 assert.equal(actual,a.sha256,a.path);return a;
}));
const authored=await json(path.join(root,'repair-authoring.json'));
const keys=['command_lists[*].name','scripts[*].name','globals[*].name','trigger_volumes[*].name','device_groups[*].name','controls[*].name'];
assert.deepEqual(fields(read,keys),fields(path.join(work,'tags'),keys));
const supply=[0,1].map(i=>'command_lists['+i+']').flatMap(f=>[f+'.name',f+'.manual_bsp_index',f+'.points[*].position',f+'.commands[*].atom_type',f+'.commands[*].atom_modifier',f+'.commands[*].parameter1',f+'.commands[*].parameter2']);
assert.deepEqual(fields(read,supply),fields(path.join(work,'tags'),supply));
const routes=authored.craft.flatMap(c=>['deploy','recall','home'].map(type=>{
 const r=c.routes[type];return {aircraft:c.short,type,list:r.i,name:r.name,homeBsp:c.slot,pointCount:r.points.length};
}));
for(const r of routes){
 const block='command_lists['+r.list+']';
 const f=[block+'.name',block+'.manual_bsp_index',block+'.points[*].position',block+'.commands[*].atom_modifier'];
 const rows=fields(read,f);
 assert.deepEqual(rows,fields(path.join(work,'tags'),f));
 r.points=rows.slice(2,2+r.pointCount);
 r.modifiers=rows.slice(2+r.pointCount);
}
const mode=await json(path.join(source,'timberland.spark-mode.json'));
assert.equal(mode.cacheSha256,pre.mapSha256);
mode.cacheSha256=sha;
await fs.writeFile(path.join(stage,'timberland.spark-mode.json'),JSON.stringify(mode,null,2)+'\n');
const receipt={status:'private gameplay candidate',parentMapSha256:pre.mapSha256,mapSha256:sha,homeBsp:[{aircraft:'pelican',vehicleRow:227,bsp:0,mask:1},{aircraft:'spirit',vehicleRow:228,bsp:11,mask:2048}],diagnostics:audit,structureTags:checkTags,routes};
await fs.writeFile(path.join(stage,'candidate-readback.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(sha);












