import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root=path.resolve(process.argv[2]),w=path.join(root,'working');
const tags=path.join(w,'tags'), borrowed=path.join(w,'black-echo'), data=path.join(w,'data');
const suite=path.resolve('tools/invader');
const scenario='levels/test/timberland/timberland.scenario';
const src=path.join(tags,scenario);
const native=(name,args)=>execFileSync(path.join(suite,name+'.exe'),args,{cwd:w,windowsHide:true,encoding:'utf8',maxBuffer:28*1024*1024}).trim();
const edit=(args,root=tags,tag=scenario)=>native('invader-edit',['-t',root,...(args.some(arg=>arg==='-S'||arg==='-I')?['-n']:[]),...args,tag]);
const sha=async p=>crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
const parent='D:/Spark Private Playtests/MegaWorld Supply deb86e7c/timberland.map';
const parentSha='deb86e7cd106df83e24c49cb081821fb688be504e2c1cf94f2f95f69e2f0fece';
assert.equal(await sha(parent),parentSha);
assert.equal(await sha(path.join(w,'parent-rebuild.map')),parentSha);
const original='levels/test/timberland/scripts/extracted.hsc';
const originalHsc=await sha(path.join(data,original));
const copyKeep=await fs.readFile(src);
const backup=path.join(w,'working-parent.scenario');
if(await fs.stat(backup).then(()=>true,()=>false)){assert.ok((await fs.readFile(backup)).equals(copyKeep));}else{await fs.writeFile(backup,copyKeep,{flag:'wx'});}
const originalScripts=edit(['-G','scripts[*].name']).split(/\r?\n/);
const originalGlobals=edit(['-G','globals[*].name']).split(/\r?\n/);
assert.deepEqual(edit(['-C','actor_palette','-C','encounters','-C','command_lists','-C','controls','-C','trigger_volumes','-C','object_names','-C','device_groups']).split(/\s+/).map(Number),[0,0,2,8,34,12,26]);
const craft=[
 {faction:'unsc',short:'pelican',team:'human',slot:0,nameIndex:7,vehicle:227,baseGroup:10,retIndex:30,control:8,
  pilot:'characters/marine_armored/marine_armored assault rifle.actor_variant',biped:'characters/marine_armored/marine_armored.biped',driver:'P-driver',
  seats:['P-riderLF','P-riderLM','P-riderLB','P-riderRF','P-riderRM','P-riderRB','P-riderRB01','P-riderRB02','P-riderLB02','P-riderLB01'],
  base:[-46,55.200001,-8.632854], baseYaw:-2.617993878, baseExit:[-48.5,54.2,-8.7],
  field:[-13.08,41.8,-18.094687],fieldYaw:-0.25,
  radio:[-10.879012,45.796288,-17.399368],
  zone:[-16.079012,38.796288,-18.699368],span:[14,14,5.3],cruise:0.1},
 {faction:'covenant',short:'spirit',team:'covenant',slot:11,nameIndex:9,vehicle:228,baseGroup:15,retIndex:31,control:9,
  pilot:'gs_assets_a60d7776035d49b5969e53cbcfccc9db/forerunner/transport/spirit_pilot.actor_variant',
  biped:'gs_assets_a60d7776035d49b5969e53cbcfccc9db/forerunner/transport/spirit_pilot.biped',driver:'c_dropship driver',
  seats:['CD-passengerL01','CD-passengerL02','CD-passengerL03','CD-passengerL04','CD-passengerR01','CD-passengerR02','CD-passengerR03','CD-passengerR04'],
  base:[1319.155884,587.841125,-14.707323],baseYaw:0,baseExit:[1317.35,589.0,-14.465],
  field:[1331.6166,557.1763,-14.9739495],fieldYaw:-1.1,
  radio:[1327.616577,562.976270,-14.963667],
  zone:[1320.616577,554.176270,-15.963667],span:[14,14,5],cruise:-4.4},
];
const normalize=value=>value.replaceAll('\\','/').trim();
const baseScenario=copyKeep.length;
const actor2=craft[1].pilot;
edit(['-S','major_variant','-S_PLACEHOLDER'].map(x=>x==='-S_PLACEHOLDER'?'':x),borrowed,actor2);
edit(['-S','weapon','weapons/plasma pistol/plasma pistol.weapon'],borrowed,actor2);
let added=0;
async function stageNew(input, relative=''){
 for(const entry of await fs.readdir(input,{withFileTypes:true})){
  assert.ok(!entry.isSymbolicLink(),'Linked pilot dependency is out of scope');
  const rel=path.join(relative,entry.name),file=path.join(tags,rel);
  if(entry.isDirectory()){await stageNew(path.join(input,entry.name),rel);continue;}
  if(!entry.isFile()||entry.name.endsWith('.scenario'))continue;
  await fs.mkdir(path.dirname(file),{recursive:true});
  if(await fs.stat(file).then(()=>true,e=>e.code==='ENOENT'?false:Promise.reject(e)))continue;
  await fs.copyFile(path.join(input,entry.name),file,fs.constants.COPYFILE_EXCL);
  added++;
 }
}
await stageNew(borrowed);
const verifyTag=(name,tag)=>edit(['-G',name],tags,tag);
const set=(args,key,value)=>args.push('-S',key,Array.isArray(value)?value.join(','):String(value));
const ins=(args,key,count)=>args.push('-I',key,String(count),'end');
const bits=(args,key,object)=>{for(const [field,value] of Object.entries(object))set(args,key+'.'+field,value);};
const createRoute=(name,slot,points,commands)=>{
 const i=Number(edit(['-C','command_lists']));
 const row='command_lists['+i+']';
 const args=[];
 ins(args,'command_lists',1);ins(args,row+'.commands',commands.length);ins(args,row+'.points',points.length);
 set(args,row+'.name',name);
 set(args,row+'.manual_bsp_index',slot);
 bits(args,row+'.flags',{allow_initiative:0,allow_targeting:0,disable_looking:1,disable_communication:1,disable_falling_damage:1,manual_bsp_index:1});
 for (const [i,[atom,parameter,point1,point2]] of commands.entries()) {
  bits(args,row+'.commands['+i+']',{atom_type:atom,atom_modifier:0,parameter1:parameter??0,parameter2:0,
    point_1:point1??-1,point_2:point2??-1,animation:-1,script:-1,recording:-1,command:atom==='loop'?parameter:-1,object_name:-1});
 }
 for(const [i,p] of points.entries())set(args,row+'.points['+i+'].position',p);
 edit(args);
 return {i,name,slot,points,commands};
};
const step=(p,dist,yaw,z)=>[p[0]+dist*Math.cos(yaw),p[1]+dist*Math.sin(yaw),z];
const flight=(owner,name,from,yawOut,to,yawIn,alternate=false)=>{
 const {cruise,slot}=owner;
 // Ascend clear of the original pad, line up on the ground-facing heading,
 // then descend on the last short native leg.
 const above=step(from,5,yawOut,cruise);
 const outer=step(to,alternate?-11:-9,yawIn,cruise);
 const align=step(to,-4,yawIn,to[2]+3.2);
 const look=step(to,7,yawIn,to[2]);
 return createRoute(name,slot,[above,outer,align,to,look],[
  ['set_radius',2.3],['go_to',0,0],['go_to',0,1],['set_radius',1.5],
  ['go_to',0,2],['set_radius',0.72],['go_to_and_face',0,3,4],['pause',2],
 ]);
};
for(const [index,row] of craft.entries()){
 const args=[];
 const {short,nameIndex,baseGroup,retIndex,control,vehicle,pilot,slot}=row;
 const ship='extraction_'+short;
 const field=ship+'_zone',hub=short+'_return';
 assert.equal(edit(['-G','object_names['+nameIndex+'].name']),'gs_deferred_'+short);
 set(args,'object_names['+nameIndex+'].name',ship);
 set(args,'trigger_volumes['+retIndex+'].name',hub);
 for(const [n,suffix] of ['boarded','called','landed'].entries())set(args,'device_groups['+(baseGroup+n)+'].name',ship+'_'+suffix);
 const nameCount=Number(edit(['-C','object_names'])),groupCount=Number(edit(['-C','device_groups'])),zoneCount=Number(edit(['-C','trigger_volumes']));
 ins(args,'object_names',1);ins(args,'trigger_volumes',1);ins(args,'device_groups',2);ins(args,'controls',1);
 set(args,'object_names['+nameCount+'].name',ship+'_activate');
 bits(args,'device_groups['+groupCount+']',{name:'pt_'+short+'_call_pwr',initial_value:1});
 bits(args,'device_groups['+(groupCount+1)+']',{name:'pt_'+short+'_call_pos',initial_value:0});
 bits(args,'controls['+control+']',{type:0,name:nameCount,position:row.radio,rotation:index?[Math.PI,0,0]:[Math.PI*1.625,0,0],power_group:groupCount,
   position_group:groupCount+1,'control_flags.usable_from_both_sides':1,'not_placed.automatically':0});
 bits(args,'trigger_volumes['+zoneCount+']',{type:'rotational',name:field,
   rotation_vector_forward:[1,0,0],rotation_vector_up:[0,0,1],starting_corner:row.zone,ending_corner_offset:row.span});
 set(args,'vehicles['+vehicle+'].multiplayer_team_index',index);
 ins(args,'actor_palette',1);set(args,'actor_palette['+index+'].reference',pilot);
 ins(args,'encounters',1);
 const e='encounters['+index+']',s=e+'.squads[0]',start=s+'.starting_locations[0]';
 ins(args,e+'.squads',1);ins(args,s+'.starting_locations',1);
 bits(args,e,{name:'pt_'+short+'_pilot','flags.not_initially_created':1,'flags.manual_bsp_index_specified':1,manual_bsp_index:slot,team_index:row.team});
 bits(args,s,{name:'source_squad',actor_type:index,normal_diff_count:1,insane_diff_count:1,initial_state:'alert',return_state:'alert',major_upgrade:'none'});
 bits(args,start,{position:row.baseExit,facing:row.baseYaw,'flags.required':1,actor_type:-1,sequence_id:-1,command_list:-1,
    initial_state:'alert',return_state:'alert'});
 edit(args);
 const base='pt_'+short;
 row.ship=ship;row.returnVolume=hub;row.fieldVolume=field;row.callControl=ship+'_activate';
 row.routes={
   deploy:flight(row,base+'_deploy',row.base,row.baseYaw,row.field,row.fieldYaw),
   recall:flight(row,base+'_recall',row.base,row.baseYaw,row.field,row.fieldYaw,true),
   home:flight(row,base+'_home',row.field,row.fieldYaw,row.base,row.baseYaw),
   hold:createRoute(base+'_hold',slot,[row.base],[['pause',2],['loop',0]]),
 };
 const classTag='forerunner/transport/'+short+'.vehicle';
 const labels=verifyTag('seats[*].label',classTag).split(/\r?\n/);
 assert.ok([row.driver,...row.seats].every(label=>labels.includes(label)),short+' lacks required seat labels');
 assert.equal(normalize(verifyTag('unit',pilot)),row.biped);
}
function author(row){
 const {ship,short,team,driver,returnVolume,fieldVolume,callControl,seats,routes}=row;
 const p='pt_'+short,group=s=>ship+'_'+s, pilot=p+'_pilot/source_squad';
 const ready=volume=>`(and (volume_test_object ${volume} ${ship}) (>= (device_group_get ${group('landed')}) 0.5))`;
 const wait=point=>`(sleep_until ${ready(point)} 1)`;
 const hold=`(ai_command_list ${pilot} ${routes.hold.name})\n  (vehicle_hover ${ship} true)\n  (unit_open ${ship})`;
 const fly=target=>`(unit_set_enterable_by_player ${ship} false)\n  (unit_close ${ship})\n  (vehicle_hover ${ship} false)\n  (ai_command_list ${pilot} ${target.name})`;
 const calls=`(>= (device_group_get ${group('called')}) 0.5)`;
 const boarded=`(and (${p}_seated) (>= (device_group_get ${group('boarded')}) 0.5))`;
 return `
(global boolean ${p}_initialized false)
(global boolean ${p}_banked false)
(global boolean ${p}_aborted false)
(global boolean ${p}_return_crew false)

(script static boolean ${p}_seated
  (or ${seats.map(s=>`(vehicle_test_seat_list ${ship} "${s}" (players))`).join('\n      ')}))

(script continuous forerunner_${short}_complete
  (sleep -1)
  (set ${p}_banked true))
(script continuous forerunner_${short}_aborted
  (sleep -1)
  (set ${p}_aborted true))

(script startup ${p}_initialize
  (sleep 90)
  (object_create ${ship})
  (unit_set_enterable_by_player ${ship} false)
  (vehicle_hover ${ship} false)
  (unit_open ${ship})
  (ai_place ${pilot})
  (ai_set_team ${pilot} ${team})
  (object_cannot_take_damage (ai_actors ${pilot}))
  (vehicle_load_magic ${ship} "${driver}" (ai_actors ${pilot}))
  (sleep_until (vehicle_test_seat_list ${ship} "${driver}" (ai_actors ${pilot})) 1)
  ${hold}
  (set ${p}_initialized true))

(script static void ${p}_insert
  ${fly(routes.deploy)}
  ${wait(fieldVolume)}
  ${hold}
  (unit_set_enterable_by_player ${ship} true)
  (sleep_until (not (${p}_seated)) 1)
  ${fly(routes.home)}
  ${wait(returnVolume)}
  ${hold})

(script static void ${p}_extract
  ${fly(routes.recall)}
  ${wait(fieldVolume)}
  ${hold}
  (unit_set_enterable_by_player ${ship} true)
  (sleep_until (or ${boarded}
                   (and (not (${p}_seated)) (not ${calls}))) 1)
  (set ${p}_banked false)
  (set ${p}_aborted false)
  (set ${p}_return_crew ${boarded})
  ${fly(routes.home)}
  ${wait(returnVolume)}
  ${hold}
  (if ${p}_return_crew
      (sleep_until (or ${p}_banked ${p}_aborted) 1))
  (sleep_until (not (${p}_seated)) 1))

(script continuous ${p}_operation
  (sleep_until ${p}_initialized 1)
  ${wait(returnVolume)}
  (unit_set_enterable_by_player ${ship} true)
  (sleep_until (or ${boarded} ${calls}) 1)
  (if ${boarded} (${p}_insert) (${p}_extract))
  (sleep 15))
`;
}
const module='gs_passenger_transports';
await fs.writeFile(path.join(data,'levels/test/timberland/scripts',module+'.hsc'),
  '; Native passenger pilot and crew coordination. Runtime ownership and banking remain authoritative.\n'+craft.map(author).join('\n'),
  {flag:'wx'});
const report={parentSha,originalHsc,originalScripts,originalGlobals,craft,addedPilotTagFiles:added,originalScenarioBytes:baseScenario};
await fs.writeFile(path.join(root,'authored.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));


