// Compile and independently read back a rigid Workshop plow on the classic Warthog rig.
import {buildNativeRigidPartCollision} from './native-rigid-part-collision.mjs';
import {compileNativePartPaint} from './native-rigid-part-material.mjs';
import {plowMesh,plowProfiles,solidPartMesh} from '../src/plowMesh.ts';
import {appendRecoveredJmsMaterial,attachRigidPartToRecoveredJms,normalizeRecoveredJmsChecksum,readRecoveredJms} from '../src/haloRiggedJms.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';

async function readShapeProject(file, originalMapHash){
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>32*1024**2)throw Error('Choose a physical Spark project.json within 32 MiB');
  const bytes=await fs.readFile(file);
  if(bytes.length!==stat.size)throw Error('Project size changed while reading the saved draft');
  const project=JSON.parse(bytes.toString('utf8'));
  const draft=project.shapeDraft;
  if(project.source?.sha256&&project.source.sha256!==originalMapHash)
    throw Error('Saved draft uses a different source cache from this vehicle');
  const percent=value=>Number.isFinite(value)&&value>=0&&value<=100;
  if(!draft||!['plow','box','wedge'].includes(draft.shape)||!plowProfiles.includes(draft.profile)||
     !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.id)||
     !Array.isArray(draft.dimensions)||draft.dimensions.length!==3||
     !draft.dimensions.every(value=>Number.isFinite(value)&&value>=.05&&value<=32)||
     !percent(draft.curl)||!percent(draft.sweep))throw Error('Apply and save an editable part draft in Spark first');
  if (draft.material !== undefined && !['metal_thick','metal_thin'].includes(draft.material))
    throw Error('Unsupported Workshop surface material');
  if (draft.collisionThickness !== undefined && (!Number.isFinite(draft.collisionThickness) || draft.collisionThickness < .05 || draft.collisionThickness > 1))
    throw Error('Workshop collision thickness is outside its supported range');
  const mount=draft.vehicleMount;
  const validPosition=value=>Array.isArray(value)&&value.length===3&&value.every(axis=>Number.isFinite(axis)&&Math.abs(axis)<=4);
  if(mount&&(
    mount.sourceSha256!==originalMapHash||project.source?.sha256!==originalMapHash||project.source?.cacheVersion!==13||
    !Number.isSafeInteger(mount.vehicleTagId)||mount.vehicleTagId<0||mount.vehicleTagId>0xffffffff||
    (mount.tagClass!==undefined&&mount.tagClass!=='weap')||typeof mount.vehiclePath!=='string'||mount.vehiclePath.length>240||!Array.isArray(mount.position)||
    !validPosition(mount.position)||(mount.firstPersonPosition!==undefined&&
      (mount.tagClass!=='weap'||!validPosition(mount.firstPersonPosition)))
  ))throw Error('The saved vehicle mount differs from the selected MCC source');
  const prefix='data:image/png;base64,';
  if(typeof draft.paintPng!=='string'||!draft.paintPng.startsWith(prefix)||draft.paintPng.length>prefix.length+1_500_000)
    throw Error('Saved shape paint must be a bounded PNG');
  const encoded=draft.paintPng.slice(prefix.length);
  const png=Buffer.from(encoded,'base64');
  if(png.toString('base64')!==encoded)throw Error('Saved shape paint has malformed PNG encoding');
  const vehicleRules = (project.tagEdits ?? []).map(edit => {
    const row = /^vehicle-spawn-flags-(0|[1-9]\d{0,3})$/.exec(edit.fieldKey)?.[1];
    if (row === undefined || !Number.isInteger(edit.value) || edit.value < 0 || edit.value > 0xffff) {
      throw Error('Vehicle attachment builds support only reviewed multiplayer vehicle placement rules');
    }
    return { row, flags: edit.value };
  });
  if (new Set(vehicleRules.map(rule => rule.row)).size !== vehicleRules.length) {
    throw Error('A vehicle placement has multiple edits');
  }
  return {draft,png,vehicleRules,sourceSha256:createHash('sha256').update(bytes).digest('hex')};
}
export async function buildWarthogAttachment(context,{map,kit,invader,vehicleArg,blender,paintSource,projectFile,buildPrivate,roadBlade,runtimePath,retainOutput=false}){
  for(const file of [map,kit,...['extract','recover','edit'].map(tool=>path.join(invader,'invader-'+tool+'.exe'))])
    if(!(await fs.lstat(file)).isFile())throw Error('Missing native input: '+file);
  if(projectFile&&paintSource)throw Error('Choose the saved shape draft or a separate paint fixture');
const hash=async file=>{
  const digest=createHash('sha256');
  for await(const bytes of createReadStream(file))digest.update(bytes);
  return digest.digest('hex');
};
const originalMapHash=await hash(map);
const supplied=projectFile?await readShapeProject(path.resolve(projectFile),originalMapHash):null;
const bladeProfile=supplied?.draft.profile??(roadBlade?'moldboard':'v');
const [curl,sweep]=supplied?[supplied.draft.curl,supplied.draft.sweep]:bladeProfile==='moldboard'?[80,0]:[62,30];
if(runtimePath&&!buildPrivate)throw Error('The normal-menu playtest requires a verified private cache');
if(buildPrivate&&(!blender||(!paintSource&&!supplied)))throw Error('Private cache proof requires both paint and collision');
if(blender&&!(await fs.stat(blender)).isFile())throw Error('Expected the installed Blender executable');

  const tags=path.join(context.directory,'tags'),data=path.join(context.directory,'data');
  await fs.mkdir(tags);await fs.mkdir(data);
  const launch=async (command,args,options={})=>{
    const pending=promisify(execFile)(command,args,{cwd:context.directory,windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024,env:context.env,timeout:35000,...options});
    if(pending.child)await context.trackProcess(pending.child);
    return (await pending).stdout;
  };
  const run=(tool,args)=>launch(path.join(invader,'invader-'+tool+'.exe'),args);
  const reviewedMount=supplied?.draft.vehicleMount;
  const weapon=reviewedMount?.tagClass==='weap';
  const objectExtension=weapon?'weapon':'vehicle';
  const reviewedObject=reviewedMount?reviewedMount.vehiclePath+'.'+objectExtension:null;
  if(reviewedObject&&vehicleArg&&vehicleArg.toLowerCase()!==reviewedObject.toLowerCase())
    throw Error('Override differs from the reviewed attachment target');
  const vehicle=reviewedObject??vehicleArg??'mgm\\rerout\\tags\\vehicles\\the undead demolisher.vehicle';
  const tagPath=/^[a-z0-9_ -]+(?:\\[a-z0-9_ -]+)+$/i;
  if(!vehicle.endsWith('.'+objectExtension)||!tagPath.test(vehicle.slice(0,-objectExtension.length-1)))
    throw Error('Expected a cache-relative attachment target');
  const variant='spark_workshop\\mounted_part.'+objectExtension;
  await run('extract',['-G','-t',tags,'-s',vehicle,map]);
  const readVehicle=async tag=>(await run('edit',['-t',tags,'-L',tag])).trim();
  const originalVehicle=await readVehicle(vehicle);
  const model=(await run('edit',['-t',tags,'-G','model',vehicle])).trim();
  const stem=model.slice(0,-'.gbxmodel'.length);
  if(!model.endsWith('.gbxmodel')||!tagPath.test(stem)||(!weapon&&stem!=='vehicles\\warthog\\warthog'))
    throw Error('This object does not have a supported native render model');
  await run('extract',['-G','-r','-t',tags,'-s',model,map]);
  await run('recover',['-t',tags,'-d',data,model]);
  const recoveredSource=tag=>path.join(data,path.win32.dirname(tag),'models');
  const base=recoveredSource(model);
  const numbers=row=>row.split(/\s+/).map(Number);
  const point=(source,index)=>numbers(source.rows[source.vertexStart+2+index*6]);
  const triangles=source=>{
    const faces=[];
    for(let at=source.triangleStart+1;at<source.rows.length;at+=3){
      const corners=numbers(source.rows[at+2]);
      faces.push({
        region:source.regions[Number(source.rows[at])],
        material:source.materials[Number(source.rows[at+1])],
        points:corners.map(vertex=>point(source,vertex)),
        uv:corners.map(vertex=>numbers(source.rows[source.vertexStart+6+vertex*6]).slice(0,2)),
      });
    }
    return faces;
  };
  const stock=readRecoveredJms(await fs.readFile(path.join(base,'__base superhigh.jms'),'utf8'));
  const region=weapon?stock.regions[0]:'hull';
  const hullPoints=triangles(stock).filter(face=>face.region===region).flatMap(face=>face.points);
  const points=hullPoints;
  const front=Math.max(...points.map(p=>p[0])),width=Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1])),bottom=Math.min(...points.map(p=>p[2]));
  const dimensions=supplied?.draft.dimensions??[.22,Math.min(width*1.1/100,2.5),.65];
  const bladeWidth=dimensions[1];
  const shape=supplied?.draft.shape??'plow';
  const mesh=shape==='plow'?plowMesh(dimensions,curl,sweep,bladeProfile):solidPartMesh(shape,dimensions);
  // Seat the road blade farther into the hood so the rear face crosses the
  // hull decisively instead of leaving a barely intersecting strip.
  const origin=reviewedMount?.position.map(value=>value*100)??[front+(bladeProfile==='moldboard'?13:15),0,bottom+5];
  let paintPath=paintSource?path.resolve(paintSource):null;
  if(supplied){
    paintPath=path.join(context.directory,'saved-shape-paint.png');
    await fs.writeFile(paintPath,supplied.png,{flag:'wx'});
  }
  const paint=paintPath?await compileNativePartPaint({source:paintPath,tags,data,run,materialType:supplied?.draft.material}):null;
  async function compileModel(model,stock,modelDirectory,origin,firstPerson=false){
    const source=recoveredSource(model);
    const target=path.join(data,modelDirectory,'models');
    await fs.mkdir(target,{recursive:true});
    const proof=[];
    const mount={node:weapon?stock.nodes[0]:'frame hull',region:weapon?stock.regions[0]:'hull',material:paint?.name??'warthog hull',position:origin.map(x=>x/100)};
    const modelFiles=(await fs.readdir(source)).filter(name=>name.endsWith('.jms')).sort();
    for(const name of modelFiles){
      const original=await fs.readFile(path.join(source,name),'utf8');
      let text;
      if(firstPerson||name.startsWith('__base')){
        const part=attachRigidPartToRecoveredJms(paint?appendRecoveredJmsMaterial(original,paint.name):original,mesh,mount);
        text=part.text;
        proof.push({name,original:part.originalTriangles,expected:part.originalTriangles+part.addedTriangles});
      }else text=normalizeRecoveredJmsChecksum(original);
      await fs.writeFile(path.join(target,name),text,{flag:'wx'});
    }
    const raw=await launch(kit,['model',modelDirectory]);
    const back=path.join(context.directory,'readback',modelDirectory);await fs.mkdir(back,{recursive:true});const candidate=modelDirectory+'\\'+path.win32.basename(modelDirectory)+'.gbxmodel';await run('recover',['-t',tags,'-d',back,candidate]);
    if(paint){
      const shaderCount=Number(await run('edit',['-t',tags,'-C','shaders',candidate]));
      const fields=Array.from({length:shaderCount},(_,index)=>['-G','shaders['+index+'].shader']).flat();
      const shaders=(await run('edit',['-t',tags,...fields,candidate])).trim().split(/\r?\n/);
      if(shaders.filter(shader=>shader===paint.shader).length!==1)throw Error('Compiled model did not retain the dedicated blade shader');
    }
    function markersEqual(before,after) {
      const decode=rows=>Array.from({length:Number(rows[0])},(_,index)=>rows.slice(1+index*6,7+index*6));
      const remaining=decode(after);
      for(const marker of decode(before)){
        const index=remaining.findIndex(candidate=>marker.slice(0,3).every((v,i)=>v===candidate[i])&&
          marker.slice(3).every((row,i)=>numbers(row).every((v,axis)=>Math.abs(v-numbers(candidate[3+i])[axis])<=.0001)));
        if(index<0)return false;
        remaining.splice(index,1);
      }
      return remaining.length===0;
    }
    function rigMatches(before,after) {
      return before.length===after.length && before.every((row,index)=>{
        const field=index%5;
        if(field<3)return row===after[index];
        const values=numbers(row), compiled=numbers(after[index]);
        if(values.length!==compiled.length)return false;
        // Tool normalizes quaternion representation and can round centimeters.
        const tolerance=field===3?.0001:.005;
        const compare=sign=>values.every((value,axis)=>Math.abs(value-sign*compiled[axis])<=tolerance);
        return compare(1)||(field===3&&compare(-1));
      });
    }
    const matchesTriangle=(expected,actual)=>expected.region===actual.region&&expected.material===actual.material&&
      [0,1,2].some(offset=>expected.points.every((vertex,i)=>vertex.every((value,axis)=>
        Math.abs(value-actual.points[(i+offset)%3][axis])<.005))&&
        (!expected.uv||expected.uv.every((corner,i)=>corner.every((value,axis)=>
          Math.abs(value-actual.uv[(i+offset)%3][axis])<.00005))));
    const bladeFaces=[];
    for(let at=0;at<mesh.indices.length;at+=3){
      const points=mesh.indices.slice(at,at+3).map(index=>
        mesh.positions.slice(index*3,index*3+3).map((value,axis)=>value*100+origin[axis]));
      const uv=mesh.indices.slice(at,at+3).map(index=>mesh.uvs.slice(index*2,index*2+2));
      bladeFaces.push({region:mount.region,material:mount.material,points,uv});
    }
    const recovered=path.join(back,path.win32.dirname(candidate),'models');
    const compiledLods=await fs.readdir(recovered);
    for(const detail of proof){
      const original=readRecoveredJms(await fs.readFile(path.join(source,detail.name),'utf8'));
      // Invader may recover shared low/medium geometry under the other LOD name.
      // Still compare every original and added triangle when that happens.
      const alternate=detail.name.replace(/ (low|medium)\.jms$/,(_,lod)=>lod==='low'?' medium.jms':' low.jms');
      const recoveredName=compiledLods.includes(detail.name)?detail.name:alternate;
      if(!compiledLods.includes(recoveredName))throw Error('Compiled model omitted '+detail.name+'; recovered '+compiledLods.join(', '));
      const compiled=readRecoveredJms(await fs.readFile(path.join(recovered,recoveredName),'utf8'));
      const compiledFaces=triangles(compiled);
      const consume=faces=>{
        let matched=0;
        for(const face of faces){
          const index=compiledFaces.findIndex(candidate=>matchesTriangle(face,candidate));
          if(index<0)continue;
          compiledFaces.splice(index,1);
          matched++;
        }
        return matched;
      };
      const matchedStock=consume(triangles(original));
      const matchedBlade=consume(bladeFaces);
      Object.assign(detail,{
        after:compiled.triangles,matchedStock,matchedBlade,checksum:compiled.checksum,
        rigIdentical:rigMatches(original.rig,compiled.rig),
        markersIdentical:markersEqual(original.markers,compiled.markers),
      });
    }
    const fields=(await run('edit',['-t',tags,'-l',model])).split(/\r?\n/).filter(row=>/^\S.*cutoff/.test(row)).map(row=>row.trim().split(/\s+/)[0]);
    const get=async tag=>(await run('edit',['-t',tags,...fields.flatMap(field=>['-G',field]),tag])).trim();
    if(fields.length!==5)throw Error('Could not locate all five original model cutoffs');
    const originalCutoffs=await get(model);
    const tune=originalCutoffs.split(/\r?\n/);
    await run('edit',['-t',tags,...fields.flatMap((field,i)=>['-S',field,tune[i]]),candidate]);
    if(await get(candidate)!==originalCutoffs)throw Error('Native cutoff restore failed');
    if(!proof.length||!proof.every(p=>p.after===p.expected&&p.matchedBlade===mesh.indices.length/3&&p.matchedStock===p.original&&p.checksum===stock.checksum&&p.rigIdentical&&p.markersIdentical))throw Error('H1A stock rig or part failed readback: '+JSON.stringify({model,checksum:stock.checksum,expectedPart:mesh.indices.length/3,proof}));
    return {candidate, mount, proof, tune, raw};
  }
  const {candidate,mount,proof,tune,raw}=await compileModel(model,stock,weapon?'spark_workshop\\mounted_part':stem,origin);
  let firstPerson=null;
  if(reviewedMount?.firstPersonPosition){
    const tag=(await run('edit',['-t',tags,'-G','first_person_model',vehicle])).trim();
    if(!tag.endsWith('.gbxmodel')||!tagPath.test(tag.slice(0,-'.gbxmodel'.length)))
      throw Error('The selected weapon has no supported first-person model');
    if(tag!==model){
      await run('extract',['-G','-r','-t',tags,'-s',tag,map]);
      await run('recover',['-t',tags,'-d',data,tag]);
    }
    const directory=recoveredSource(tag);
    const lods=(await fs.readdir(directory)).filter(name=>name.endsWith('.jms')).sort();
    const reference=lods.find(name=>name.endsWith(' superhigh.jms'))??lods[0];
    if(!reference)throw Error('Invader found no recoverable first-person model geometry');
    const fpStock=readRecoveredJms(await fs.readFile(path.join(directory,reference),'utf8'));
    firstPerson=await compileModel(tag,fpStock,'spark_workshop\\mounted_part_fp',reviewedMount.firstPersonPosition.map(axis=>100*axis),true);
  }
  let collision=null;
  if(blender&&!weapon){
    const sourceCollision=(await run('edit',['-t',tags,'-G','collision_model',vehicle])).trim();
    if(!/^[a-z0-9_ -]+(?:\\[a-z0-9_ -]+)+\.model_collision_geometry$/i.test(sourceCollision))
      throw Error('The selected vehicle has no supported collision tag');
    await run('extract',['-G','-t',tags,'-s',sourceCollision,map]);
    const contactWidth=bladeWidth*.42;
    collision=await buildNativeRigidPartCollision({
      context,tags,data,run,launch,compiler:kit,blender,originalTag:sourceCollision,source:stock,
      blade:shape==='plow'?plowMesh([supplied?.draft.collisionThickness ?? dimensions[0], dimensions[1], dimensions[2]],curl,sweep,bladeProfile,'collision'):mesh,mount:{...mount,material:'metal'},
      contactSamples:[[0,0],[contactWidth,0],[-contactWidth,0]],
      mergeNearlyPlanar:bladeProfile==='box-plow',
    });
  }
  if((bladeProfile==='moldboard'||bladeProfile==='box-plow'||retainOutput)&&collision?.warnings.length)
    throw Error('Blade collision compiler warning: '+collision.warnings.join('; '));
  const references=[['model',candidate]];
  if(firstPerson)references.push(['first_person_model',firstPerson.candidate]);
  if(collision)references.push(['collision_model',collision.tag]);
  await run('edit',['-t',tags,...references.flatMap(([field,tag])=>['-S',field,tag]),'-O',variant,vehicle]);
  let revisedVehicle=await readVehicle(variant);
  for(const [field,tag] of references){
    const verified=(await run('edit',['-t',tags,'-G',field,variant])).trim();
    const dependency=new RegExp('^'+field+' \\([^\\r\\n]+$','m');
    const before=originalVehicle.match(dependency);
    if(verified!==tag||!before||!dependency.test(revisedVehicle))throw Error('Missing compiled vehicle reference: '+field);
    revisedVehicle=revisedVehicle.replace(dependency,before[0]);
  }
  if(revisedVehicle!==originalVehicle)throw Error('Vehicle variant changed fields beyond reviewed model references');
  if(await readVehicle(vehicle)!==originalVehicle)throw Error('Original extracted vehicle changed');
  let privateMap=null,privateOutput=null;
  if(buildPrivate){
    const scenario=(await run('info',['-T','scenario_path',map])).trim();
    if(!/^[-a-z0-9_ '\\]+$/i.test(scenario))throw Error('Cache has an unsupported scenario path');
    await run('extract',['-G','-t',tags,map]);
    const vehicleSource=path.join(tags,vehicle);
    const variantSource=path.join(tags,variant);
    if(await readVehicle(vehicle)!==originalVehicle)throw Error('Full extraction changed the verified vehicle baseline');
    // Update only the vehicle in the disposable tag tree. The original scenario
    // still uses the same palette index and placement data.
    await fs.copyFile(variantSource,vehicleSource);
    const scenarioTag = scenario + '.scenario';
    for (const { row, flags } of supplied?.vehicleRules ?? []) {
      const fields = ['slayer', 'ctf', 'king', 'oddball'].flatMap((mode, bit) =>
        ['default', 'allowed'].flatMap((kind, column) =>
          ['-S', 'vehicles[' + row + '].multiplayer_spawn_flags.' + mode + '_' + kind, String(flags >> (bit + column * 8) & 1)]));
      await run('edit', ['-t', tags, ...fields, scenarioTag]);
    }
    const maps=path.join(context.directory,'maps');
    await fs.mkdir(maps);
    // The official H1A compiler preserves the authored 3.0 melee flash;
    // Invader's stricter guard refuses the original unchanged source.
    const compilerSha256=await hash(kit);
    if(compilerSha256!=='c492789e96dbe845891e0c0973bfb526a21230f570559e6f9fb695b8d2ca0afa')
      throw Error('Use the verified H1A Tool for the private Zombie Survival build');
    const compileLog=await launch(kit,['-data_dir','data','-tags_dir','tags','-game_root_dir','.',
      'build-cache-file',scenario,'classic','none']);
    if(!/successfully built cache file\./i.test(compileLog)||/### failed|exception halt/i.test(compileLog))
      throw Error('H1A cache compile failed: '+compileLog.split(/\r?\n/).slice(-18).join('\n'));
    const scenarioFile=path.win32.basename(scenario)+'.map';
    const output=path.join(maps,scenarioFile);
    if(!(await fs.lstat(output)).isFile()||await hash(kit)!==compilerSha256)throw Error('Invalid private H1A output');
    const mismatch=(await run('info',['-T','crc32_mismatched',output])).trim();
    const engine=(await run('info',['-T','engine',output])).trim();
    if(mismatch!=='0'||engine!=='Halo: Combat Evolved Anniversary (MCC)')throw Error('Private cache engine or CRC differs');
    const readback=path.join(context.directory,'private-map-tags');
    await fs.mkdir(readback);
    await run('extract',['-G','-r','-t',readback,'-s',vehicle,output]);
    for(const [field,tag] of references){
      if((await run('edit',['-t',readback,'-G',field,vehicle])).trim()!==tag)
        throw Error('Compiled cache omitted the reviewed vehicle '+field);
    }
    if((await run('edit',['-t',readback,'-G','base_map',paint.shader])).trim()!==paint.bitmap)
      throw Error('Compiled cache omitted the authored paint bitmap binding');
    if((await run('edit',['-t',readback,'-G','material_type',paint.shader])).trim()!==paint.materialType)
      throw Error('Compiled cache changed the authored surface material');
    privateOutput=output;
    privateMap={sha256:await hash(output),scenario,engine,compilerSha256,crcMismatch:0,vehicleReferencesVerified:true,gameplayVerified:false};
  }
  if(await hash(map)!==originalMapHash)throw Error('Original map changed during the native proof');
  if(supplied&&await hash(path.resolve(projectFile))!==supplied.sourceSha256)
    throw Error('Saved project changed during the native proof. Save your changes and try again.');
  const receipt={mapSha256:originalMapHash,cutoffs:tune.map(Number),vehicle,renderReferenceVerified:true,collision,paint,privateMap,proof,...(firstPerson?{firstPerson:{model:firstPerson.candidate,proof:firstPerson.proof}}:{}),bladeTriangles:mesh.indices.length/3,bladeProfile,curl,sweep,bladeDimensions:dimensions,collisionThickness:supplied?.draft.collisionThickness ?? dimensions[0],mountCentimeters:origin,
    shapeDraft:supplied?{id:supplied.draft.id,savedProjectSha256:supplied.sourceSha256,...(reviewedMount?{vehicleMount:reviewedMount}:{})}:null,
    compilerOutput:raw.slice(-250),scope:firstPerson?'Compiled world and first-person weapon models with paint.':weapon?'Compiled weapon world model and paint readback.':'Compiled vehicle tag readback. Gameplay requires separate validation.'};
  if(runtimePath&&!weapon){
    const runtime=path.resolve(runtimePath);
    const ui=path.join(runtime,'maps','ui.map');
    const executable=path.join(runtime,'halo.exe');
    for(const file of [executable,ui])
      if(!(await fs.lstat(file)).isFile())throw Error('Choose a physical Forerunner runtime containing halo.exe and maps/ui.map');
    const root=path.join(context.directory,'normal-menu-playtest');
    const directories=['maps','mcc_maps','saves','logs','cache'];
    await Promise.all(directories.map(folder=>fs.mkdir(path.join(root,folder),{recursive:true})));
    const name='zombie_road_plow.map';
    await fs.copyFile(ui,path.join(root,'maps','ui.map'));
    const localMap=path.join(root,'mcc_maps',name);
    await fs.rename(privateOutput,localMap);
    if(await hash(localMap)!==privateMap.sha256)throw Error('The playtest map differs from the verified native build');
    await fs.writeFile(localMap.replace(/\.map$/,'.txt'),'Zombie Apocalypse | Road plow\n',{flag:'wx'});
    await fs.writeFile(localMap.replace(/\.map$/,'.spark-mode.json'),JSON.stringify({
      cacheSha256:privateMap.sha256,cacheVersion:13,fileName:name,mode:'zombieSurvival',
      requiredNativeFeatures:[],requiredResourceBanks:[],runtimeSettings:{'network.firefight_encounter':false},
      scenarioPath:privateMap.scenario,scenarioType:1,schemaVersion:1,
    }),{flag:'wx'});
    const env=Object.fromEntries(Object.entries(context.env).filter(([key])=>!key.startsWith('HALO_')));
    Object.assign(env,{HALO_DATA_ROOT:root,HALO_SAVE_ROOT:path.join(root,'saves'),
      HALO_LOG_ROOT:path.join(root,'logs'),HALO_CACHE_ROOT:path.join(root,'cache'),
      HALO_DISPLAY_MODE:'windowed',HALO_WINDOW_SIZE:'960x720',HALO_MAX_FPS:'60',
      HALO_NET_ONLINE:'0',HALO_NET_PUBLIC_LOBBY:'0',HALO_NET_ALLOW_UPNP:'0',HALO_NET_JOIN_FROM_CLIPBOARD:'0',
      HALO_NET_ADDRESS:'127.0.0.236',HALO_NET_BROADCAST:'127.0.0.237',
      HALO_UPDATE_ANSWER:'never',HALO_CRASH_REPORTS:'no',HALO_STATS_LOG:'1',HALO_EXIT_AFTER:'480'});
    const runtimeSha256=await hash(executable);
    console.log(JSON.stringify({playtest:{mapSha256:privateMap.sha256,runtimeSha256,root,mode:'normal menus'}}));
    await launch(executable,[],{cwd:root,env,windowsHide:false,timeout:500000});
    const debug=await fs.readFile(path.join(root,'logs','debug.txt'),'utf8').catch(error=>{
      if(error.code==='ENOENT')return '';
      throw error;
    });
    if(await hash(localMap)!==privateMap.sha256||await hash(executable)!==runtimeSha256)
      throw Error('Private playtest map or runtime changed while running');
    console.log(JSON.stringify({playtest:{mapSha256:privateMap.sha256,runtimeSha256,
      matchObserved:/STATS .*mode=Slayer map=zombie_road_plow\b/i.test(debug),
      mapLoadObserved:/mcc: loaded mcc_maps[\/]zombie_road_plow\b/i.test(debug)}}));
  }
  if(retainOutput){
    if(!privateMap||runtimePath)throw Error('Retaining an attachment requires a verified private cache without a concurrent playtest');
    const output=path.join(context.directory,'attachment.map');
    await fs.rename(privateOutput,output);
    if(await hash(output)!==privateMap.sha256)throw Error('Retained native attachment differs from the validated cache');
  }
  return receipt;
}
