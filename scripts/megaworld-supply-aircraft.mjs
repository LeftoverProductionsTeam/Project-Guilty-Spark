// Complete the two supply routes on the exact private MegaWorld handoff.
// Usage: node scripts/megaworld-supply-aircraft.mjs <deb86e7c.map> <supply tags> <pilot tags> <new output folder>
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {withDevelopmentWorkspace} from './native-qa-storage.mjs';

const [input, base, pilots, destination] = process.argv.slice(2).map(value=>path.resolve(value));
const parentHash='deb86e7cd106df83e24c49cb081821fb688be504e2c1cf94f2f95f69e2f0fece';
const sha=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
assert.equal(await sha(input),parentHash,'Expected the original supply route cache');
const originalMode=await json(input.replace(/\.map$/i,'.spark-mode.json'));
assert.equal(originalMode.cacheSha256,parentHash);
assert.equal(originalMode.mode,'extraction');
const stock=path.resolve('tools/invader');
const native=path.resolve('tools/invader-mcc-placement');
const linux=file=>'/mnt/'+file[0].toLowerCase()+file.slice(2).replaceAll('\\','/');
const scenario='levels/test/timberland/timberland';
const tag=scenario+'.scenario';
const craft=[
  {faction:'unsc',bsp:0,team:'human',sourceRow:227,driver:'P-driver',
    pilot:'characters/marine_armored/marine_armored assault rifle.actor_variant'},
  {faction:'cov',bsp:11,team:'covenant',sourceRow:228,driver:'c_dropship driver',
    vehicleTag:'forerunner/transport/passenger_spirit.vehicle',
    pilot:'gs_assets_a60d7776035d49b5969e53cbcfccc9db/forerunner/transport/spirit_pilot.actor_variant'},
];

function script(row){
  const p='supply_'+row.faction;
  const ship=p+'_ship', pilot=p+'_pilot/crew';
  const seated='(vehicle_test_seat_list '+ship+' "'+row.driver+'" (ai_actors '+pilot+'))';
  const failed='(or '+p+'_cancelled (<= (ai_living_count '+pilot+') 0) (<= (unit_get_health '+ship+') 0))';
  return [
    '(global boolean '+p+'_busy false)',
    '(global boolean '+p+'_cancelled false)',
    '(global long '+p+'_deadline 0)',
    '(script continuous '+p+'_flight',
    '  (sleep -1)',
    '  (object_create '+ship+')',
    '  (unit_set_enterable_by_player '+ship+' false)',
    '  (vehicle_hover '+ship+' false)',
    '  (unit_open '+ship+')',
    '  (ai_place '+pilot+')',
    '  (ai_set_team '+pilot+' '+row.team+')',
    '  (vehicle_load_magic '+ship+' "'+row.driver+'" (ai_actors '+pilot+'))',
    '  (set '+p+'_deadline (+ (game_time) 120))',
    '  (sleep_until (or '+seated+' '+failed+' (>= (game_time) '+p+'_deadline)) 1)',
    '  (if (and '+seated+' (not '+failed+'))',
    '    (begin',
    '      (unit_close '+ship+')',
    '      (ai_command_list '+pilot+' '+p+'_delivery)',
    '      (set '+p+'_deadline (+ (game_time) 840))',
    '      (sleep_until (or (volume_test_object '+p+'_release_air '+ship+')',
    '                       (not '+seated+') '+failed+' (>= (game_time) '+p+'_deadline)) 1)',
    '      (if (and (volume_test_object '+p+'_release_air '+ship+') '+seated+' (not '+failed+'))',
    '        (begin',
    '          (device_group_set_immediate '+p+'_delivered 1)',
    '          (ai_command_list_advance '+pilot+')',
    '          (set '+p+'_deadline (+ (game_time) 450))',
    '          (sleep_until (or (volume_test_object '+p+'_exit_air '+ship+')',
    '                           (not '+seated+') '+failed+' (>= (game_time) '+p+'_deadline)) 1)))))',
    '  (if (< (device_group_get '+p+'_delivered) 0.5)',
    '    (device_group_set_immediate '+p+'_aborted 1))',
    '  (ai_erase '+pilot+')',
    '  (object_destroy '+ship+')',
    '  (set '+p+'_busy false))',
    '(script static void '+p+'_dispatch',
    '  (if (not '+p+'_busy)',
    '    (begin',
    '      (set '+p+'_busy true)',
    '      (set '+p+'_cancelled false)',
    '      (device_group_set_immediate '+p+'_delivered 0)',
    '      (device_group_set_immediate '+p+'_aborted 0)',
    '      (wake '+p+'_flight))))',
    '(script static void '+p+'_cancel',
    '  (if '+p+'_busy (set '+p+'_cancelled true)))',
  ].join('\n');
}

await withDevelopmentWorkspace('megaworld-supply-aircraft',async context=>{
  const work=context.directory;
  const overlay=path.join(work,'overlay'), source=path.join(work,'source'), data=path.join(work,'data');
  const readback=path.join(work,'readback');
  const tiers=[overlay,base,pilots].flatMap(directory=>['-t',linux(directory)]);
  const run=async (exe,args)=>{
    const child=spawn(exe,args,{cwd:work,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';
    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;});
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
    const done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});
    if(child.pid)await context.trackProcess(child);
    const status=await done;
    if(status!==0)throw Error(path.basename(exe)+' '+args.slice(0,2).join(' ')+' exited '+status+'\n'+stderr+'\n'+stdout.slice(-5000));
    return stdout.trim();
  };
  const wsl=(tool,args)=>run('wsl.exe',['--exec',linux(path.join(native,tool)),...args]);
  const win=(tool,args)=>run(path.join(stock,tool+'.exe'),args);
  const edit=(args,root=overlay)=>wsl('invader-edit',['-t',linux(root),...args,tag]);
  const get=async (keys,root=overlay)=>(await edit(keys.flatMap(key=>['-G',key]),root)).split(/\r?\n/);
  const count=async keys=>(await edit(keys.flatMap(key=>['-C',key]))).split(/\s+/).map(Number);
  const set=(args,key,value)=>args.push('-S',key,Array.isArray(value)?value.join(','):String(value));
  const pos=value=>value.split(',').map(Number);
  await Promise.all([overlay,source,data,readback].map(directory=>fs.mkdir(directory)));
  // The placement-aware extractor preserves the exact scenario's stock masks.
  await wsl('invader-extract',['-t',linux(source),'-s',tag,linux(input)]);
  await fs.mkdir(path.dirname(path.join(overlay,tag)),{recursive:true});
  await fs.copyFile(path.join(source,tag),path.join(overlay,tag));
  await win('invader-recover',['-t',overlay,'-d',data,'-b',tag]);
  const [vehicles,names,actors,encounters,volumes,routes,groups]=await count(
    ['vehicles','object_names','actor_palette','encounters','trigger_volumes','command_lists','device_groups']);
  assert.deepEqual([vehicles,actors,encounters,volumes,routes,groups],[229,0,0,34,2,26]);
  const preserved=[
    'command_lists[*].name','command_lists[*].points[*].position','command_lists[*].commands[*].atom_type',
    'command_lists[*].commands[*].parameter1','command_lists[*].commands[*].point_1',
    'controls[*].name','controls[*].position','controls[*].power_group','controls[*].position_group',
    'cutscene_flags[*].name','cutscene_flags[*].position','device_groups[*].name','device_groups[*].initial_value',
  ];
  const originalFields=await get(preserved);
  // Ice Fields inherited a lower-deck vehicle ceiling near -16.45. The
  // already verified Ice Fields flight build uses 0 for both native limits.
  // Correct only these fields in the authored overlay, preserving the BSP.
  const [covenantStructure]=await get(['structure_bsps[11].structure_bsp']);
  const flightBsp=covenantStructure.replaceAll('\\','/');
  assert.equal(flightBsp,'gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp');
  const structure=path.join(overlay,flightBsp);
  const limits=['vehicle_floor','vehicle_ceiling'];
  const bspArgs=limits.flatMap(key=>['-G',key]);
  await fs.mkdir(path.dirname(structure),{recursive:true});
  await fs.copyFile(path.join(base,flightBsp),structure,fs.constants.COPYFILE_EXCL);
  const editBsp=(root,args)=>wsl('invader-edit',['-t',linux(root),...args,flightBsp]);
  const inherited=(await editBsp(overlay,bspArgs)).split(/\s+/).map(Number);
  assert.deepEqual(inherited,[-16.45038,-16.45038]);
  await editBsp(overlay,limits.flatMap(key=>['-S',key,'0']));
  const paletteField='vehicle_palette[*].name';
  const originalPalette=await get([paletteField]);
  const supplySpirit=craft.find(row=>row.vehicleTag);
  assert.equal(await sha(path.join(pilots,supplySpirit.vehicleTag)),
    '19faa0894e30dff66037c31b7eb8119ba1a0fba934eca89a5afe392cc1ce2ade',
    'Expected the flight-tested passenger Spirit');
  const spiritPalette=originalPalette.indexOf(supplySpirit.vehicleTag);
  const spiritIndex=spiritPalette<0 ? originalPalette.length : spiritPalette;
  const expectedPalette=spiritPalette<0 ? [...originalPalette,supplySpirit.vehicleTag] : originalPalette;
  if(spiritPalette<0){
    await edit(['-I','vehicle_palette','1','end','-S','vehicle_palette['+spiritIndex+'].name',supplySpirit.vehicleTag]);
  }
  const originalMasks=await get(['vehicles[*].bsp_indices']);
  const sourceMasks=[...originalMasks,...craft.map(row=>String(1<<row.bsp))];
  const baselineScripts=await get(['scripts[*].name','globals[*].name']);
  const metadata=[];
  for(const [index,row] of craft.entries()){
    const p='supply_'+row.faction;
    const field='command_lists['+index+']';
    const [routeName,bsp,releaseText,exitText]=await get([field+'.name',field+'.manual_bsp_index',field+'.points[0].position',field+'.points[2].position']);
    assert.equal(routeName,p+'_delivery');
    assert.equal(Number(bsp),row.bsp);
    const volumeNames=await get(['trigger_volumes[*].name']);
    const dropIndex=volumeNames.indexOf(p+'_drop_zone');
    assert.ok(dropIndex>=0 && volumeNames.lastIndexOf(p+'_drop_zone')===dropIndex);
    const drop='trigger_volumes['+dropIndex+']';
    const [dropCorner,dropSize,dropForward,dropUp]=(await get([
      drop+'.starting_corner',drop+'.ending_corner_offset',
      drop+'.rotation_vector_forward',drop+'.rotation_vector_up',
    ])).map(pos);
    assert.deepEqual(dropForward,[1,0,0]);
    assert.deepEqual(dropUp,[0,0,1]);
    const flagNames=await get(['cutscene_flags[*].name']);
    const findFlag=name=>{
      const i=flagNames.indexOf(name);
      assert.ok(i>=0 && flagNames.lastIndexOf(name)===i,name);
      return i;
    };
    const [origin,cargo]=await get(['in','cargo'].map(name=>'cutscene_flags['+findFlag(p+'_'+name)+'].position'));
    const release=pos(releaseText), exit=pos(exitText), pad=pos(cargo);
    // The original Spirit marker resolves to BSP 11 but native creation of
    // the full vehicle there fails. Start on the same approach further in.
    const start=row.faction==='cov' ? [1337,539,4] : pos(origin);
    const yaw=Math.atan2(release[1]-start[1],release[0]-start[0]);
    assert.ok([start,release,exit,pad].flat().every(Number.isFinite));
    const rowId=vehicles+index, nameId=names+index, actorId=actors+index, encounterId=encounters+index;
    const args=['-n','-c','vehicles['+row.sourceRow+']','end','-I','object_names','1','end',
      '-I','actor_palette','1','end','-I','encounters','1','end','-I','trigger_volumes','2','end'];
    const vehicle='vehicles['+rowId+']', encounter='encounters['+encounterId+']', squad=encounter+'.squads[0]';
    args.push('-I',encounter+'.squads','1','end','-I',squad+'.starting_locations','1','end');
    const spawn=squad+'.starting_locations[0]';
    const values={
      ['object_names['+nameId+'].name']:p+'_ship',
      [vehicle+'.name']:nameId,[vehicle+'.position']:start,[vehicle+'.rotation']:[yaw,0,0],
      ...(row.vehicleTag ? {[vehicle+'.type']:spiritIndex} : {}),
      [vehicle+'.bsp_indices']:1<<row.bsp,[vehicle+'.not_placed.automatically']:1,
      ['actor_palette['+actorId+'].reference']:row.pilot,
      [encounter+'.name']:p+'_pilot',[encounter+'.flags.not_initially_created']:1,
      [encounter+'.flags.manual_bsp_index_specified']:1,[encounter+'.manual_bsp_index']:row.bsp,[encounter+'.team_index']:row.team,
      [squad+'.name']:'crew',[squad+'.actor_type']:actorId,[squad+'.normal_diff_count']:1,[squad+'.insane_diff_count']:1,
      [squad+'.initial_state']:'alert',[squad+'.return_state']:'alert',[squad+'.major_upgrade']:'none',
      [spawn+'.position']:pad,[spawn+'.facing']:yaw,[spawn+'.flags.required']:1,[spawn+'.actor_type']:-1,
      [spawn+'.sequence_id']:-1,[spawn+'.command_list']:-1,[spawn+'.initial_state']:'alert',[spawn+'.return_state']:'alert',
    };
    for(const [sector,name,point] of [[0,'release',release],[1,'exit',exit]]){
      const volume='trigger_volumes['+(volumes+index*2+sector)+']';
      values[volume+'.type']='rotational';
      values[volume+'.name']=p+'_'+name+'_air';
      values[volume+'.rotation_vector_forward']=[1,0,0];
      values[volume+'.rotation_vector_up']=[0,0,1];
      // The craft releases only above the original cargo pad. Its flyover
      // may pass through the pad before arriving at the exact flight waypoint.
      values[volume+'.starting_corner']=sector===0
        ? [dropCorner[0],dropCorner[1],release[2]-1.5] : point.map(axis=>axis-2.0);
      values[volume+'.ending_corner_offset']=sector===0
        ? [dropSize[0],dropSize[1],4.5] : [4,4,4];
    }
    for(const [key,value] of Object.entries(values))set(args,key,value);
    await edit(args);
    metadata.push({faction:row.faction,bsp:row.bsp,route:index,craft:rowId,
      pilot:encounterId,driver:row.driver,launch:start,dispatch:p+'_dispatch',cancel:p+'_cancel',busy:p+'_busy',
      delivered:p+'_delivered',aborted:p+'_aborted',release:p+'_release_air',cargo:findFlag(p+'_cargo')});
  }

  const scripts=path.join(data,path.posix.dirname(scenario),'scripts');
  const hsc=craft.map(script).join('\n\n')+'\n';
  await fs.writeFile(path.join(scripts,'gs_supply_aircraft.hsc'),hsc,{flag:'wx'});
  await win('invader-script',['-g','mcc-cea','-E','-d',data,'-t',overlay,'-t',base,'-t',pilots,scenario]);
  // The stock HaloScript writer predates the native placement fields.
  const masks=await get(['vehicles[*].bsp_indices']);
  assert.equal(masks.length,sourceMasks.length);
  const restore=['-n'];
  for(const [index,mask] of sourceMasks.entries())if(mask!==masks[index])set(restore,'vehicles['+index+'].bsp_indices',mask);
  if(restore.length>1)await edit(restore);
  assert.deepEqual(await get(['vehicles[*].bsp_indices']),sourceMasks);
  assert.deepEqual(await get(preserved),originalFields);

  await wsl('invader-build',['-g','mcc-cea',...tiers,'-m',linux(work),'--resource-usage','none',scenario]);
  const map=path.join(work,'timberland.map');
  const integrity=await Promise.all(['crc32_mismatched','is_protected','stub_count'].map(key=>wsl('invader-info',['-T',key,linux(map)])));
  assert.ok(integrity.every(result=>['0','false'].includes(result)),integrity.join(', '));
  await wsl('invader-extract',['-t',linux(readback),'-s',tag,'-s',flightBsp,linux(map)]);
  assert.deepEqual((await editBsp(readback,bspArgs)).split(/\s+/).map(Number),[0,0]);
  assert.deepEqual(await get(preserved,readback),originalFields);
  assert.deepEqual(await get(['vehicles[*].bsp_indices'],readback),sourceMasks);
  assert.deepEqual(await get([paletteField,'vehicles['+(vehicles+1)+'].type'],readback),
    [...expectedPalette,String(spiritIndex)]);
  const compiled=await get(['scripts[*].name','globals[*].name','encounters[*].name','actor_palette[*].reference','trigger_volumes[*].name'],readback);
  assert.ok(baselineScripts.every(name=>compiled.includes(name) || name===''));
  for(const row of metadata){
    for(const name of [row.dispatch,row.cancel,row.busy,'supply_'+row.faction+'_pilot',row.release]){
      assert.ok(compiled.includes(name),name);
    }
  }
  const cacheSha256=await sha(map);
  assert.equal(await sha(input),parentHash);
  await fs.mkdir(destination);
  await fs.copyFile(map,path.join(destination,'timberland.map'),fs.constants.COPYFILE_EXCL);
  await fs.writeFile(path.join(destination,'timberland.spark-mode.json'),
    JSON.stringify({...originalMode,cacheSha256,extractionSupplyFlights:metadata},null,2)+'\n',{flag:'wx'});
  await fs.writeFile(path.join(destination,'gs_supply_aircraft.hsc'),hsc,{flag:'wx'});
  assert.equal(await sha(path.join(destination,'timberland.map')),cacheSha256);
  console.log(JSON.stringify({destination,cacheSha256,modeReceiptSha256:await sha(path.join(destination,'timberland.spark-mode.json')),flights:metadata}));
});

