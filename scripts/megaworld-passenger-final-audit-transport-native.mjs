import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const [root,label]=process.argv.slice(2), work=path.join(root,'working'),stage=path.join(work,label);
const original='D:/Spark Private Playtests/MegaWorld Passenger 45c16fdb';
const baseline=path.join(work,'passenger-original-scenario');
const native='/mnt/d/Project Guilty Spark/tools/invader-mcc-placement/';
const linux=p=>'/mnt/'+p[0].toLowerCase()+p.slice(2).replaceAll('\\','/');
const tool=(exe,args)=>execFileSync('wsl.exe',['--exec',native+exe,...args],{cwd:work,encoding:'utf8',maxBuffer:24*1024*1024}).trim();
const hash=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const stat=await fs.stat(baseline).catch(()=>null);
const scenario='levels/test/timberland/timberland.scenario';
if(!stat){
  await fs.mkdir(baseline);
  tool('invader-extract',['-t',linux(baseline),'-s','*.scenario',linux(path.join(original,'timberland.map'))]);
}
const names=(block,fields)=>fields.split(' ').map(f=>block+'.'+f);
const route=(i)=>names(`command_lists[${i}]`,'name manual_bsp_index points[*].position commands[*].atom_type commands[*].atom_modifier commands[*].parameter1 commands[*].parameter2 commands[*].point_1 commands[*].point_2');
const control=(i)=>names(`controls[${i}]`,'name type position rotation power_group position_group');
const volume=(i)=>names(`trigger_volumes[${i}]`,'name starting_corner ending_corner_offset');
const groups=[20,21,24,25].flatMap(i=>names(`device_groups[${i}]`,'name initial_value'));
const read=(tree,keys)=>tool('invader-edit',['-t',linux(tree),...keys.flatMap(k=>['-G',k]),scenario]).split(/\r?\n/);
const supplied=[...route(0),...route(1),...control(6),...control(7),...volume(32),...volume(33),...groups];
const preserved=read(path.join(stage,'readback'),supplied);
assert.deepEqual(preserved,read(baseline,supplied));
const bindingFields=[...volume(30),...volume(31),...volume(34),...volume(35),...control(8),...control(9),...names('vehicles[227]','name position rotation bsp_indices'),...names('vehicles[228]','name position rotation bsp_indices'),...[[4,5],[6,5],[7,5],[8,6]].map(([i,j])=>`command_lists[${i}].commands[${j}].parameter1`)];
const evaluated=Object.fromEntries(bindingFields.map((key,i,all)=>[key,i===0?read(path.join(stage,'readback'),all):null]));
const values=evaluated[bindingFields[0]];
assert.equal(values.length,bindingFields.length);
const previousReadback=JSON.parse(await fs.readFile(path.join(stage,'candidate-readback.json'),'utf8'));
const mode=JSON.parse(await fs.readFile(path.join(stage,'timberland.spark-mode.json'),'utf8'));
assert.equal(await hash(path.join(stage,'timberland.map')),mode.cacheSha256);
assert.equal(mode.cacheSha256,previousReadback.mapSha256);
const receipt={...previousReadback,modeReceiptSha256:await hash(path.join(stage,'timberland.spark-mode.json')),bindings:Object.fromEntries(bindingFields.map((f,i)=>[f,values[i]])),supplyUnchanged:true};
await fs.writeFile(path.join(stage,'transport-native-audit.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(receipt.mapSha256,receipt.modeReceiptSha256);

