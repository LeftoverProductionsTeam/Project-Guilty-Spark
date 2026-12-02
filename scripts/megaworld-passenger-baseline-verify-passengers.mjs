import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root=path.resolve(process.argv[2]),work=path.join(root,'working');
const parent='D:/Spark Private Playtests/MegaWorld Supply deb86e7c/timberland.map';
const map=path.join(work,'timberland.map');
const fields='levels/test/timberland/timberland.scenario';
const suite=path.resolve('tools/invader');
const authored=JSON.parse(await fs.readFile(path.join(root,'authored.json'),'utf8'));
const parentMode=JSON.parse(await fs.readFile(parent.replace('.map','.spark-mode.json'),'utf8'));
const sha=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
const run=(ex,args)=>execFileSync(path.join(suite,ex+'.exe'),args,{cwd:work,windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024}).trim();
const get=(tag,keys,tags=finalTags)=>run('invader-edit',['-t',tags,...keys.flatMap(key=>['-G',key]),tag]).split(/\r?\n/);
const count=(tag,key,tags=finalTags)=>Number(run('invader-edit',['-t',tags,'-C',key,tag]));
const diagnostics=Object.fromEntries(['crc32_mismatched','is_protected','stub_count'].map(k=>[k,run('invader-info',['-T',k,map])]));
assert.ok(Object.values(diagnostics).every(v=>v==='0'||v==='false'));
assert.equal(await sha(parent),authored.parentSha);
const hash=await sha(map);
assert.notEqual(hash,authored.parentSha);
const finalTags=await fs.mkdtemp(path.join(work,'readback-tags-'));
run('invader-extract',['-t',finalTags,'-s','*.scenario','-s','*.scenario_structure_bsp',map]);
const original=await fs.readFile(path.join(root,'parent-fields.txt'),'utf8');
const readback=run('invader-edit',['-t',finalTags,'-L',fields]);
function arrayRows(text,name) {
 const lines=text.split(/\r?\n/);
 const start=lines.findIndex(line=>line.startsWith(name+'['));
 assert.ok(start>=0,name+' unavailable');
 const section=lines.slice(start+1);
 const end=section.findIndex(line=>/^\w/.test(line)); 
 const body=section.slice(0,end<0?section.length:end);
 const rows=[];
 for (const line of body) {
   if(line.startsWith(' ├──'+name+'[')||line.startsWith(' └──'+name+'['))rows.push([]);
   if(rows.length)rows.at(-1).push(line.replace(/^ [├└│ │]../,'').trim());
 }
 return rows.map(lines=>lines.map(line=>line.replace(/^[\s│├└─]*/,'').replace(/\s+/g,' ').trim()).filter(Boolean));
}
for(const name of ['scenery','bipeds','player_starting_locations','netgame_flags','netgame_equipment','player_starting_profile','cutscene_flags','structure_bsps']){
 const a=arrayRows(original,name);
 const b=arrayRows(readback,name);
 assert.deepEqual(b,a,name+' changed in compiled readback');
}
const plots=arrayRows(readback,'command_lists');
assert.deepEqual(plots.slice(0,2),arrayRows(original,'command_lists'),'Existing supply flight route changed');
assert.equal(plots.length,10);
const refs=get(fields,['structure_bsps[*].structure_bsp']);
assert.equal(refs.length,14);
const structures=[];
for(const reference of refs){
 const rel=reference.replaceAll('\\','/');
 const current=await sha(path.join(finalTags,rel));
 const retained=await sha(path.join(work,'tags',rel));
 assert.equal(current,retained,'Compiled BSP or baked geometry changed: '+rel);
 structures.push({path:rel,sha256:current});
}
const oldScripts=authored.originalScripts;
const oldGlobals=authored.originalGlobals;
const scripts=get(fields,['scripts[*].name','scripts[*].script_type']);
const scriptNames=scripts.slice(0,scripts.length/2);
const scriptTypes=scripts.slice(scripts.length/2);
assert.deepEqual(scriptNames.slice(0,oldScripts.length),oldScripts);
assert.deepEqual(get(fields,['globals[*].name']).slice(0,oldGlobals.length),oldGlobals);
const tags=path.join(work,'tags');
const vehiclePaths=get(fields,['vehicle_palette[*].name']);
const knownBodies=[
 'characters/cyborg_mp/cyborg_mp.biped',
 'gs_assets_04f1039aa23e4ef98e06328f629bf34a/characters/elite/elite_gs_player_covenant.biped',
];
const travel=[];
for(const [i,row] of authored.craft.entries()){
 const source='extraction_'+row.short;
 assert.equal(get(fields,[`object_names[${row.nameIndex}].name`])[0],row.ship);
 assert.equal(get(fields,[`vehicles[${row.vehicle}].name`])[0],String(row.nameIndex));
 const tag=vehiclePaths[Number(get(fields,[`vehicles[${row.vehicle}].type`])[0])];
 assert.equal(tag.replaceAll('\\','/'),'forerunner/transport/'+row.short+'.vehicle');
 assert.equal(get(fields,[`trigger_volumes[${row.retIndex}].name`])[0],row.returnVolume);
 assert.deepEqual(get(fields,['trigger_volumes[*].name']).filter(x=>x===row.fieldVolume),[row.fieldVolume]);
 assert.deepEqual(get(fields,['object_names[*].name']).filter(x=>x===row.callControl),[row.callControl]);
 for(const [groupIndex,value] of ['boarded','called','landed'].entries()){
   assert.deepEqual(get(fields,[`device_groups[${row.baseGroup+groupIndex}].name`,`device_groups[${row.baseGroup+groupIndex}].initial_value`]),[source+'_'+value,'0.000000']);
 }
 for(const [name,route] of Object.entries(row.routes)){
   const prefix=`command_lists[${route.i}]`;
   assert.deepEqual(get(fields,[prefix+'.name',prefix+'.manual_bsp_index']),[route.name,String(row.slot)]);
   assert.equal(count(fields,prefix+'.commands'),route.commands.length);
   const position=get(fields,[prefix+'.points[*].position']).map(value=>value.split(',').map(Number));
   assert.ok(position.every((point,j)=>point.every((axis,k)=>Math.abs(axis-route.points[j][k])<0.001)));
 }
 assert.deepEqual(get(fields,[`encounters[${i}].name`,`encounters[${i}].manual_bsp_index`]),['pt_'+row.short+'_pilot',String(row.slot)]);
 for(const event of ['complete','aborted'])assert.equal(scriptTypes[scriptNames.indexOf('forerunner_'+row.short+'_'+event)],'continuous');
 const playerGraph=get(knownBodies[i],['animation_graph'],tags)[0];
 const pilotGraph=get(row.biped,['animation_graph'],tags)[0];
 assert.ok(get(pilotGraph,['units[*].label'],tags).includes(row.driver));
 const classes=[tag,playerGraph,pilotGraph].map(value=>value.replaceAll('\\','/'));
 run('invader-extract',['-t',finalTags,...classes.flatMap(value=>['-s',value]),map]);
 const pilotLabels=get(pilotGraph,['units[*].label']);
 assert.equal(pilotLabels.filter(label=>label===row.driver).length,1);
 const avatar=get(playerGraph,['units[*].label']);
 const passengerEntries=[];
 for(const [index,label] of avatar.entries()){
   if(!row.seats.includes(label))continue;
   const animations=get(playerGraph,[`units[${index}].animations[*].animation`]).map(Number);
   const [enter,exit]=animations.slice(7,9);
   if(Number.isInteger(exit)&&exit!==65535){
     const exitFrames=Number(get(playerGraph,[`animations[${exit}].frame_count`])[0]);
     if(exitFrames>0)passengerEntries.push({label,enter:enter===65535?null:enter,exit,exitFrames,
       nativeEntry:enter===65535?'Forerunner exit-clip endpoint':'authored entry clip'});
   }
 }
 assert.ok(passengerEntries.length>=2,'Unusable '+row.short+' passenger seat binding');
 travel.push({...row,nativeVehicleTag:tag,playerGraph,confirmedPassengerLabels:passengerEntries,pilotGraph});
}
const recordings=count(fields,'recorded_animations');
assert.equal(await sha(parent),authored.parentSha);
const mode={...parentMode,cacheSha256:hash};
const scope={
  schemaVersion:1, parentMapSha256:authored.parentSha,mapSha256:hash, scenario:parentMode.scenarioPath,
  nativeMode:'extraction',modeReceiptSchemaVersion:mode.schemaVersion, compiledCacheVersion:mode.cacheVersion,
  flightTechnology:'native AI command lists and HaloScript',recordedAnimations:recordings,
  diagnostics, originalScripts:oldScripts.length, preservedStructureTags:structures, transportBindings:travel,
  runtimeVerified:false,
};
const output=path.join(work,'handoff');
await fs.mkdir(output);
await fs.copyFile(map,path.join(output,'timberland.map'),fs.constants.COPYFILE_EXCL);
await fs.writeFile(path.join(output,'timberland.spark-mode.json'),JSON.stringify(mode,null,2)+'\n');
scope.modeReceiptSha256=await sha(path.join(output,'timberland.spark-mode.json'));
await fs.writeFile(path.join(output,'passenger-readback.json'),JSON.stringify(scope,null,2)+'\n');
console.log(JSON.stringify({output,hash,modeReceiptSha256:scope.modeReceiptSha256,recordings,aircraft:travel.map(r=>({name:r.ship,labels:r.confirmedPassengerLabels})),structures:structures.length}));



