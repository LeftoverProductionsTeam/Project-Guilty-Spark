import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {withDevelopmentWorkspace} from './native-qa-storage.mjs';
import {compiledScenario} from './megaworld-boarding-structure.mjs';
// Replays native authoring on the pinned integrated input inside the shared QA workspace.
const [input, stockDirectory, ...interactionOptions] = process.argv.slice(2);
const menuOnlyBase = interactionOptions.includes('--menu-only-deploy-and-squad');
const directFieldAction = interactionOptions.includes('--field-evacuation-action');
const hideLegacyControls = interactionOptions.includes('--hide-legacy-controls');
const handoff = interactionOptions.find(option => option.startsWith('--handoff='));
assert.equal(interactionOptions.length, Number(menuOnlyBase) + Number(directFieldAction) + Number(hideLegacyControls) + Number(Boolean(handoff)), 'Unrecognized or duplicate interaction option');
assert.ok(!hideLegacyControls || (menuOnlyBase && directFieldAction), 'Model-free controls require both replacement interaction paths');
assert.ok(input && /\.map$/iu.test(input) && stockDirectory, 'Pass the integrated .map and installed MCC classic map directory.');
const parent = path.resolve(input);
const stockRoot = path.resolve(stockDirectory);
const donorSkies = [
  ["bloodgulch","1b712ba7e0f634716f55cd7c840737ab2aa9dd9ae17c1bb161a158e7c4e6b102","levels/test/bloodgulch/bloodgulch.sky",17,11],
  ["beavercreek","893ed257ae92bbd000406cebeba403d5adb258a558e45df47a6368227be0c46c","levels/test/beavercreek/beavercreek sky.sky",19,7],
  ["wizard","97da0f07e030e7e859eaeea53ba33daebaae26281b9c78834158449d7b895c98","levels/test/wizard/wizard sky.sky",2,8],
  ["chillout","762f2ab800f259b2781168d9c97157517e84abfdcf9a187745ef7b95682c64cd","levels/test/chillout/chillout sky.sky",10,12,65535],
  ["prisoner","1b2c0dd42d54725e50c83b029b2911a87bafc55d1fb0687c9de73ca913a972fd","levels/test/prisoner/prisoner sky.sky",24,13],
  ["damnation","59490c58ced66416e0824692d532a7025041e90574aa58f6e1e579d012646153","sky/mp_dusk/mp_dusk.sky",26,14],
  ["hangemhigh","6b6d11f4097528e053687be9221be154c50150a49e53b5affc70092d00ada06a","levels/test/hangemhigh/hangemhigh.sky",14,15],
];
const sha=b=>createHash('sha256').update(b).digest('hex');
const key='levels/test/timberland/timberland', scenario=key+'.scenario';
const winTag=s=>s.replaceAll('/','\\'), linux=file=>'/mnt/'+file[0].toLowerCase()+file.slice(2).replaceAll('\\','/');
await withDevelopmentWorkspace('integrated-stock-skies-and-base-mounts',async ctx=>{
 const own=ctx.directory, overlay=path.join(own,'overlay'), base=path.join(own,'base'), donor=path.join(own,'donor'), data=path.join(own,'data'), readback=path.join(own,'readback');
 await Promise.all([overlay,base,donor,data,readback].map(d=>fs.mkdir(d)));
 async function run(executable,args,reviewFailedExtraction){
  const child=spawn(executable,args,{cwd:own,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let out='',error='';
  child.stdout.setEncoding('utf8').on('data',s=>out+=s);
  child.stderr.setEncoding('utf8').on('data',s=>error+=s);
  const exit=new Promise((res,rej)=>{child.on('error',rej);child.on('close',res)});
  if(child.pid)await ctx.trackProcess(child);
  const status = await exit;
  if (reviewFailedExtraction) reviewFailedExtraction(status,error,out);
  else if (status!==0 || /ERROR:/i.test(error)) throw Error(path.basename(executable)+' '+error.slice(-1900)+' '+out.slice(-1200));
  return out.trim();
 }
 const win=(tool,args,reviewFailedExtraction)=>run(path.resolve('tools/invader/invader-'+tool+'.exe'),args,reviewFailedExtraction);
 const wsl=(tool,args)=>run('wsl.exe',['--exec',linux(path.resolve('tools/invader-mcc-placement/invader-'+tool)),...args]);
 const fixture = JSON.parse(await fs.readFile('docs/fixtures/megaworld-extraction-wall-mounts.json', 'utf8'));
 const sourceCache = await fs.readFile(parent);
 assert.equal(sha(sourceCache), fixture.sourceCacheSha256);
 const sourceMode = await fs.readFile(parent.replace(/\.map$/iu,'.spark-mode.json'));
 assert.equal(sha(sourceMode), fixture.sourceModeSha256);
 await win('extract',['-t',base,parent]);
 await wsl('extract',['-t',linux(overlay),'-s',scenario,linux(parent)]);
 const donorPaths = [];
 for (const [region, hash, sky] of donorSkies) {
   const cache = path.join(stockRoot, region + '.map');
   assert.equal(sha(await fs.readFile(cache)), hash, region);
   const tags = path.join(donor, region);
   await fs.mkdir(tags);
   await win('extract', ['-t', tags, '-m', stockRoot, '-s', winTag(sky), '-r', cache]);
   donorPaths.push(tags);
 }
 const combined = new Map();
 const refactored = [];
 const files = async tags => (await fs.readdir(tags,{recursive:true,withFileTypes:true}))
   .filter(entry=>entry.isFile())
   .map(entry=>path.relative(tags,path.join(entry.parentPath,entry.name)).replaceAll('\\','/')).sort();
 for (let index=0;index<donorPaths.length;index++) {
   const tags=donorPaths[index], [region,,sky]=donorSkies[index];
   const moves=[];
   for (const file of await files(tags)) {
     const donorHash=sha(await fs.readFile(path.join(tags,file)));
     const retained=await fs.readFile(path.join(base,file)).catch(error=>{
       if (error.code!=='ENOENT') throw error;
       return null;
     });
     if ((retained && donorHash!==sha(retained)) || (combined.has(file) && donorHash!==combined.get(file))) {
       assert.notEqual(file,sky,'Stock sky root collision');
       const target=`gs_sky_${region}/${file}`;
       moves.push('-T',winTag(file),winTag(target));
       refactored.push({region,file,target});
     }
   }
   if (moves.length) await win('refactor',['-M','move','-t',tags,...moves]);
   for (const file of await files(tags)) {
     const hash=sha(await fs.readFile(path.join(tags,file)));
     if (combined.has(file)) assert.equal(combined.get(file),hash,'Conflicting stock sky tag '+file);
     combined.set(file,hash);
   }
 }
 console.log(JSON.stringify({phase:'staged stock sky dependencies',refactored}));
 const edit=(root,tag,args)=>wsl('edit',['-t',linux(root),...args,tag]);
 const get=(root,tag,field)=>edit(root,tag,['-G',field]);
 const bsp=(await get(overlay,scenario,'structure_bsps[0].structure_bsp')).replaceAll('\\','/');
 assert.equal(bsp,'levels/spark/assembly_0cbf51dd/base.scenario_structure_bsp');
 const bspOverlay=path.join(overlay,bsp);
 await fs.mkdir(path.dirname(bspOverlay),{recursive:true});
 await fs.copyFile(path.join(base,bsp),bspOverlay);
 assert.equal(await edit(overlay,scenario,['-C','skies']),'11');
 const baselineSky=(await get(overlay,bsp,'clusters[*].sky')).split(/\r?\n/);
 const sourceBspTags = (await get(overlay,scenario,'structure_bsps[*].structure_bsp')).split(/\r?\n/);
 assert.equal(sourceBspTags.length,14);
 const duplicateSlots = await Promise.all([6,7,8].map(slot=>get(overlay,scenario,`skies[${slot}].sky`)));
 assert.ok(duplicateSlots[0] && duplicateSlots.every(sky=>sky===duplicateSlots[0]));
 for (const tag of sourceBspTags) {
   const slots = (await get(base,tag.replaceAll('\\','/'),'clusters[*].sky')).split(/\r?\n/).map(Number);
   assert.ok(!slots.some(slot=>slot===7 || slot===8), 'Gephyrophobia duplicates are still used by ' + tag);
 }
 await edit(overlay,scenario,['-I','skies','5','end',...donorSkies.flatMap(([, ,sky,,slot])=>['-S',`skies[${slot}].sky`,sky])]);
 // Stock Chill Out keeps its sky reference but all ten interior clusters use the native no-sky sentinel.
 for (const [, , ,cluster,slot,clusterSlot=slot] of donorSkies) {
   assert.equal(baselineSky[cluster],'0');
   await edit(overlay,bsp,['-S',`clusters[${cluster}].sky`,String(clusterSlot)]);
 }
 const anchor = (row,start,end) => row.toString('ascii',start,end).split('\0',1)[0];
 const before=compiledScenario(sourceCache);
 const names = before(0x204,36);
 const controls = before(0x2ac,64);
 const flags = before(0x4e4,92);
 const fields = [];
 const unscMount=fixture.mounts.find(({row})=>row===0);
 const covenantMount=fixture.mounts.find(({row})=>row===1);
 const covenantCourtWall=fixture.mounts.find(({row})=>row===7);
 assert.ok(unscMount && covenantMount && covenantCourtWall);
 // The first Covenant wall was across a solid face from the ordinary
 // lower-court route. Keep the terminal identity on the reviewed Store wall.
 const baseMounts=[unscMount,{...covenantMount,position:covenantCourtWall.position,
   approach:covenantCourtWall.approach,yaw:covenantCourtWall.yaw}];
 // Runtime 9467056c60 supports menu-only Deploy and Squad. Runtime 43cbf890c8 supports in-zone Action for field evacuation.
 for (const {row,name,position,yaw,guidance} of baseMounts) {
  const control=controls[row];
  assert.equal(anchor(names[control.readInt16LE(2)],0,32),name);
  fields.push('-S',`controls[${row}].position`,position.join(','),'-S',`controls[${row}].rotation`,[yaw,0,0].join(','));
  position.forEach((value,axis)=>control.writeFloatLE(value,8+4*axis));
  control.writeFloatLE(yaw,20);
  if (!guidance) continue;
  const matching = flags.map((flag,index)=>anchor(flag,4,36)===guidance?index:-1).filter(index=>index>=0);
  assert.equal(matching.length,1,guidance);
  const [index]=matching;
  fields.push('-S',`cutscene_flags[${index}].position`,position.join(','));
  position.forEach((value,axis)=>flags[index].writeFloatLE(value,36+4*axis));
 }
 const menuBindings = new Map([[2,'extraction_unsc_deploy'],[3,'extraction_covenant_deploy'],
   [10,'extraction_squad_01'],[11,'extraction_squad_02']]);
 const fieldBindings = new Map([[4,'extraction_unsc_ground_call'],[5,'extraction_cov_ground_call'],
   [8,'extraction_pelican_activate'],[9,'extraction_spirit_activate']]);
 const storeBindings = new Map([[6,'extraction_unsc_store'],[7,'extraction_covenant_store']]);
 const legacyBindings = new Map([...menuBindings, ...fieldBindings, ...storeBindings]);
 const playerTargetDisabled = new Set([
   ...(menuOnlyBase ? menuBindings.keys() : []),
   ...(directFieldAction ? fieldBindings.keys() : []),
   ...(hideLegacyControls ? storeBindings.keys() : []),
 ]);
 const interactionFlag = row => `controls[${row}].device_flags.not_usable_from_any_side`;
 for (const [row,name] of legacyBindings) {
   assert.equal(anchor(names[controls[row].readInt16LE(2)],0,32),name);
   assert.equal(await get(overlay,scenario,interactionFlag(row)),'0');
   if (playerTargetDisabled.has(row)) fields.push('-S',interactionFlag(row),'1');
 }
 const visibleControl='levels/b40/devices/holo control/b40_holo control.device_control';
 const anchorControl='levels/test/timberland/extraction service anchor.device_control';
 const mountedModel='levels/b30/devices/interior tech objects/holo control/holo control.gbxmodel';
 const frontMarker='regions[0].permutations[0].markers[0]';
 const mountedRadius='0.82';
 if (hideLegacyControls) {
   assert.equal((await get(overlay,scenario,'control_palette[*].name')).replaceAll('\\','/'),visibleControl);
   for (const row of controls) assert.equal(row.readUInt16LE(0),0);
   const target=path.join(overlay,anchorControl);
   await fs.mkdir(path.dirname(target),{recursive:true});
   await fs.copyFile(path.join(base,visibleControl),target,constants.COPYFILE_EXCL);
   assert.equal(await get(overlay,anchorControl,'animation_graph'),'.model_animations');
   assert.equal(await get(overlay,anchorControl,'physics'),'.physics');
   await edit(overlay,anchorControl,['-S','model','.gbxmodel','-S','collision_model','.model_collision_geometry']);
   fields.push('-I','control_palette','1','end','-S','control_palette[1].name',anchorControl);
   for (const row of legacyBindings.keys()) {
     fields.push('-S',`controls[${row}].type`,'1');
     controls[row].writeUInt16LE(1,0);
   }
   combined.set(anchorControl,sha(await fs.readFile(target)));
   // Both mounts face the accessible side along local +X. The stock front
   // marker faces -X. Keep the wall pose and collision, and align that marker.
   const stockModel=(await get(base,visibleControl,'model')).replaceAll('\\','/');
   assert.equal(stockModel,mountedModel);
   assert.equal(await get(base,stockModel,frontMarker+'.name'),'front');
   assert.equal(await get(base,stockModel,frontMarker+'.rotation'),'0.000000,0.000000,-1.000000,0.000000');
   const controlFile=path.join(overlay,visibleControl);
   await fs.mkdir(path.dirname(controlFile),{recursive:true});
   await fs.copyFile(path.join(base,visibleControl),controlFile,constants.COPYFILE_EXCL);
   const modelFile=path.join(overlay,mountedModel);
   await fs.mkdir(path.dirname(modelFile),{recursive:true});
   await fs.copyFile(path.join(base,stockModel),modelFile,constants.COPYFILE_EXCL);
   // Invader exposes model marker rotations as generated fields. This owned
   // model copy is the only tag edited with its native write override.
   await edit(overlay,mountedModel,['-n','-S',frontMarker+'.rotation','0,0,0,1']);
   // The original 0.35 sphere and the player's 0.42 sphere do not overlap
   // at the recorded stand-off. Only the two visible consoles get this radius.
   await edit(overlay,visibleControl,['-S','bounding_radius',mountedRadius]);
 }
 // The Ice Fields defense was moved, but its inherited firing positions still
 // point into Timberland. Use the two existing Ice Fields defender positions.
 const icefieldsDefense='encounters[9]';
 assert.equal(await get(overlay,scenario,icefieldsDefense+'.name'),'gs_icefields_defenders');
 const icefieldsStarts=(await get(overlay,scenario,icefieldsDefense+'.squads[0].starting_locations[*].position')).split(/\r?\n/);
 assert.equal(icefieldsStarts.length,2);
 assert.deepEqual(
   (await get(overlay,scenario,icefieldsDefense+'.firing_positions[*].position')).split(/\r?\n/),
   (await get(overlay,scenario,'encounters[2].firing_positions[*].position')).split(/\r?\n/),
 );
 assert.ok(icefieldsStarts.every(point=>Number(point.split(',')[0])>1300));
 for (const [index,position] of icefieldsStarts.entries()) {
   fields.push('-S',`${icefieldsDefense}.firing_positions[${index}].position`,position);
 }
 await edit(overlay,scenario,fields);
 await win('recover',['-t',overlay,'-d',data,'-O',scenario]);
 const hsc=path.join(data,'levels/test/timberland/scripts/extracted.hsc');
 const decoded=await fs.readFile(hsc,'utf8');
 const legacy='(ai_set_team pt_pelican_pilot/source_squad none)';
 assert.equal(decoded.split(legacy).length,2,'One reviewed Invader recovery spelling');
 await fs.writeFile(hsc,decoded.replace(legacy,'(ai_set_team pt_pelican_pilot/source_squad default)'));
 const order=(await win('info',['-T','tags',parent])).split(/\r?\n/);
 const normalized=new Set(order.map(s=>s.replaceAll('\\','/').toLowerCase()));
 // Replace the visual HUD family in one overlay. Retain the integrated,
 // self-contained shield/health sounds, whose original MCC samples are external.
 const hudDonor=path.join(stockRoot,'bloodgulch.map');
 const hudExtract=path.join(own,'stock-hud'), hudOverlay=path.join(own,'hud');
 await fs.mkdir(hudExtract);
 await fs.mkdir(hudOverlay);
 const hudDefinition = /\.(hud_globals|unit_hud_interface|grenade_hud_interface|hud_number|weapon_hud_interface)$/u;
 const hudRoots=(await win('info',['-T','tags',hudDonor])).split(/\r?\n/).filter(name=>hudDefinition.test(name));
 assert.equal(hudRoots.length,31);
 const retainedSounds=['health_low_heart','shield_charge','shield_depleted','shield_hit','shield_low']
   .map(name=>'sound/sfx/ui/'+name+'.sound');
 for (const name of retainedSounds) assert.ok(normalized.has(name), name);
 await win('extract',['-t',hudExtract,'-m',stockRoot,...hudRoots.flatMap(tag=>['-s',tag]),'-r',hudDonor],(status,stderr,stdout)=>{
   assert.deepEqual([...stderr.matchAll(/ERROR: Failed to extract (.*?):/giu)]
     .map(match=>match[1].replaceAll('\\','/')).sort(),retainedSounds);
   assert.match(stdout,/Extracted 80 out of 85 matched tags with 5 errors/u);
 });
 const extractedHud=await files(hudExtract);
 assert.equal(extractedHud.length,80);
 const stagedHud=extractedHud.filter(name=>hudDefinition.test(name) ||
   /^ui\/hud\/.*\.bitmap$/u.test(name) ||
   /^weapons\/sniper rifle\/bitmaps\/angle_ticks(?:2|_black|_mask)?\.bitmap$/u.test(name));
 for (const name of extractedHud.filter(name=>!stagedHud.includes(name))) assert.ok(normalized.has(name), name);
 const stockPlasma='weapons/plasma rifle/plasma rifle.weapon_hud_interface';
 // The imported Plasma Rifle uses a separate native dependency graph.
 // Keep its alias and descendants intact until its geometry and artwork can be validated together.
 for (const name of stagedHud) {
   const target=path.join(hudOverlay,name);
   await fs.mkdir(path.dirname(target),{recursive:true});
   await fs.copyFile(path.join(hudExtract,name),target);
   if(!normalized.has(name)) combined.set(name,null);
 }
 console.log(JSON.stringify({phase:'staged stock HUD visual family',tags:stagedHud.length,retainedSounds:retainedSounds.length}));
 const added = [...combined.keys()].filter(s=>!normalized.has(s.toLowerCase())).sort().map(winTag);
 const list=path.join(own,'tag-order.txt');
 await fs.writeFile(list,[...order,...added].join('\n')+'\n');
 console.log(JSON.stringify({phase:'native stock sky staged',stockSkies:donorSkies.length,newDependencies:added.length}));
 await wsl('build',['-g','mcc-cea','-w',linux(list),'-S','data','-d',linux(data),'-t',linux(overlay),'-t',linux(hudOverlay),'-t',linux(base),...donorPaths.flatMap(tags=>['-t',linux(tags)]),'-m',linux(own),'--resource-usage','none',key]);
 const result=path.join(own,'timberland.map'),after=await fs.readFile(result);
 const compiled = compiledScenario(after);
 // Loose scenario tags do not encode the placed objects' compiled MCC BSP masks.
 for (const [offset, stride] of [[0x210,72],[0x228,120],[0x240,120],[0x258,40],[0x270,92],[0x294,64],[0x2ac,64],[0x2c4,88],[0x2dc,40]]) {
   const expected = before(offset,stride), actual = compiled(offset,stride);
   assert.equal(expected.length, actual.length);
   for (const [index, row] of expected.entries()) {
     assert.ok(actual[index].subarray(0,32).equals(row.subarray(0,32)),
       `Placement ${offset.toString(16)}[${index}] differs from the reviewed source`);
     actual[index].writeUInt16LE(row.readUInt16LE(32),32);
   }
 }
 for (const [offset, stride] of [[0x354,52],[0x360,96],[0x39c,8],[0x4e4,92]]) {
   const expected = before(offset,stride), actual = compiled(offset,stride);
   assert.equal(actual.length, expected.length);
   for (const [index, row] of actual.entries()) {
     assert.ok(row.equals(expected[index]), `Scenario ${offset.toString(16)}[${index}] differs from the reviewed source`);
   }
 }
 await fs.writeFile(result,after);
 await win('crc',['-f',result]);
 const outputOrder=(await win('info',['-T','tags',result])).split(/\r?\n/);
 assert.ok(outputOrder.length>=order.length);
 for (const [index,name] of order.entries()) {
   assert.equal(outputOrder[index],name,`Retained tag index ${index}: ${name}`);
 }
 for(const field of ['crc32_mismatched','is_protected','stub_count','external_tags_count'])assert.ok(['false','0'].includes(await wsl('info',['-T',field,linux(result)])),field);
 await wsl('extract',['-t',linux(readback),'-s',scenario,'-s',bsp,...(hideLegacyControls?['-s',anchorControl,'-s',visibleControl,'-s',mountedModel]:[]),linux(result)]);
 const assigned=(await get(readback,bsp,'clusters[*].sky')).split(/\r?\n/);
 assert.equal(await edit(readback,scenario,['-C','skies']),'16');
 for (const [, ,sky,cluster,slot,clusterSlot=slot] of donorSkies) {
   baselineSky[cluster]=String(clusterSlot);
   assert.equal((await get(readback,scenario,`skies[${slot}].sky`)).replaceAll('\\','/'),sky);
 }
 assert.deepEqual(assigned,baselineSky);
 const compiledInteraction = await edit(readback,scenario,controls.flatMap((_,row)=>['-G',interactionFlag(row)]));
 assert.deepEqual(compiledInteraction.split(/\r?\n/),controls.map((_,row)=>playerTargetDisabled.has(row)?'1':'0'));
 assert.deepEqual((await get(readback,scenario,icefieldsDefense+'.firing_positions[*].position')).split(/\r?\n/),icefieldsStarts);
 if (hideLegacyControls) {
   assert.deepEqual((await get(readback,scenario,'control_palette[*].name')).replaceAll('\\','/').split(/\r?\n/),[visibleControl,anchorControl]);
   assert.equal(await get(readback,anchorControl,'model'),'.gbxmodel');
   assert.equal(await get(readback,anchorControl,'collision_model'),'.model_collision_geometry');
   assert.equal(await get(readback,anchorControl,'triggers_when'),'touched_by_player');
   assert.equal((await get(readback,visibleControl,'model')).replaceAll('\\','/'),mountedModel);
   assert.equal(await get(readback,mountedModel,frontMarker+'.rotation'),'0.000000,0.000000,0.000000,1.000000');
   assert.equal(Number(await get(readback,visibleControl,'bounding_radius')),Number(mountedRadius));
   assert.equal(Number(await get(readback,anchorControl,'bounding_radius')),0.35);
   assert.equal(await get(readback,visibleControl,'collision_model'),await get(base,visibleControl,'collision_model'));
   // Invader recomputes the render culling radius from bounding_radius.
   // The collision tag reference above remains stock.
   assert.equal(Number(await get(readback,visibleControl,'render_bounding_radius')),Number(mountedRadius));
 }
 const hudReadback=path.join(own,'hud-readback');
 await fs.mkdir(hudReadback);
 const checks=[
   'ui/hud/bitmaps/combined/hud_weapon_backgrounds_r.bitmap',
   'ui/hud/bitmaps/combined/hud_unit_meters_r.bitmap',
   stockPlasma,
 ];
 await win('extract',['-t',hudReadback,...checks.flatMap(tag=>['-s',winTag(tag)]),result]);
 for(const name of checks) {
   assert.equal(sha(await fs.readFile(path.join(hudReadback,name))),
     sha(await fs.readFile(path.join(hudExtract,name))), 'Compiled HUD source differs: '+name);
 }
 const mapSha256 = sha(await fs.readFile(result));
 if (handoff) {
   const requested = handoff.slice('--handoff='.length);
   assert.ok(path.isAbsolute(requested), 'Pass an existing absolute private handoff directory');
   const destination = await fs.realpath(requested);
   assert.ok((await fs.stat(destination)).isDirectory(), 'Pass an existing private handoff directory');
   const mode = JSON.parse(sourceMode);
   assert.equal(mode.fileName, path.basename(parent));
   assert.equal(mode.cacheSha256, fixture.sourceCacheSha256);
   const mapFile = path.join(destination, mode.fileName);
   const modeFile = mapFile.replace(/\.map$/iu,'.spark-mode.json');
   const modeText = JSON.stringify({...mode,cacheSha256:mapSha256},null,2) + '\n';
   await fs.writeFile(modeFile,modeText,{flag:'wx'});
   try {
     await fs.copyFile(result,mapFile,constants.COPYFILE_EXCL);
   } catch (error) {
     await fs.unlink(modeFile);
     throw error;
   }
   assert.equal(sha(await fs.readFile(mapFile)),mapSha256);
   assert.equal(await fs.readFile(modeFile,'utf8'),modeText);
   console.log(JSON.stringify({mapFile,modeFile,mapSha256,modeSha256:sha(modeText)}));
 }
 console.log(JSON.stringify({phase:'validated stock sky references, HUD tags and faction base mounts',sha256:mapSha256,baseMounts:baseMounts.map(m=>m.name),menuOnly:menuOnlyBase?[...menuBindings.values()]:[],fieldAction:directFieldAction?[...fieldBindings.values()]:[],skies:donorSkies.map(([region,,,cluster,slot,clusterSlot=slot])=>({region,cluster,slot,clusterSlot})),oldTags:order.length,tags:outputOrder.length}));
},{reservationBytes:2400*1024**2});
