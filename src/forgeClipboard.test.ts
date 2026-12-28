import {matchingForgeModels,placeLibraryModel,replaceForgeModels} from './viewportAssets';
import {SavedSurfaceError,transformWorkshopSet,boxBrush,addWorkshopPortal,workshopPortalSection,saveVolumePrefab,placeLibrarySection,tunnelDefaults} from './bspWorkshop';
import { assert, beforeEach, expect, it, vi } from 'vitest';
import {auditClassicNetgame,classicModeChecklist,linkedMarkers,makeFourPointHill,makeTeleporterPair,netgameUsageId,orderGameMarkers,teleporterLinks} from './haloGametypeScenario';
import { copiedCtfAnchor, positionCtfCopy, planTeamCopy, copyWorkshopSet, placeCtfBase, removeForgeNodes, duplicateForgeNodes, createBrush, appendForgeNodes, forgeNodes } from './forge';
import {attachAssetImport} from './nativeAssetImport';
import {copyCampaignSpawner,customizeCampaignCombat,type NativeEncounterAppend} from './nativeOperations';
import {connectGarageDoor,connectDoor,setDevicePositionControl,addLogicTrigger,addCampaignFight,readCampaignFight,combatStages,combatSteps,moveCombatStage} from './nativeLogic';
import { PlacementImportError, placeTransferredFight,planSquadTransfer,prepareSquadTransfer,pastePlacementOptions,pasteMaterialOptions, saveVolumeItems, prepareSavedVolume, prepareVolumeMaterials, applyForgePaste, copyForgeSelection, prepareForgePaste, readForgeSelection } from './forgeClipboard';
import { historyReducer, initialHistory } from './editor';
import type { Project, NativeAssetImport } from './types';
const project = (): Project => ({
  schemaVersion: 1,
  id: 'origin',
  title: 'Source',
  createdAt: '',
  modifiedAt: '',
  source: null,
  provenance: {
    creator: '',
    community: '',
    releaseYear: null,
    description: '',
    sourceUrl: '',
    permissions: '',
  },
  scene: [],
  assets: [],
  tagEdits: [],
  history: [],
  builds: [],
  quickForge: {
    schemaVersion: 1,
    name: 'Source',
    template: 'customBlank',
    runtimeId: 'mccSteam',
    gameMode: 'slayer',
    skyPath: null,
    buildQuality: 'draft',
    geometry: [],
    materials: [],
    spawns: [],
    objectives: [],
    placements: [
      {
        id: 'boulder',
        name: 'Boulder',
        tagId: 7,
        tagPath: 'scenery/rocks/boulder',
        tagClass: 'scen',
        sourceProjectId: 'native-source',
        sourceSha256: 'a'.repeat(64),
        position: [1, 2, 0],
        rotation: [0, 0, 0.25],
        visible: true,
        locked: false,
        team: 0,
        respawnSeconds: 30,
      },
    ],
  },
});
const binding = {
  id: 'new-binding',
  sourceProjectId: 'native-source',
  sourceSha256: 'a'.repeat(64),
  tagId: 7,
  tagClass: 'scen',
  tagPath: 'scenery/rocks/boulder',
  nativePath: 'gs_assets_new/scenery/rocks/boulder',
  receiptSha256: 'b'.repeat(64),
  fileCount: 5,
} as NativeAssetImport;
let storage: Map<string, string>;
beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
});
it('Alt-drag clones transformed placements with fresh identity while retaining original sources and one Undo', () => {
  const p = project(),
    before = structuredClone(p);
  const node = forgeNodes(p.quickForge!)[0];
  node.value = { ...node.value, position: [8, 9, 2] };
  const result = appendForgeNodes(p.quickForge!, [node]);
  expect(p).toEqual(before);
  expect(result.document.placements[0].position).toEqual([1, 2, 0]);
  expect(result.document.placements[1].position).toEqual([8, 9, 2]);
  expect(result.ids[0]).not.toBe('boulder');
  expect(result.document.placements[1].sourceSha256).toBe('a'.repeat(64));
  let history = historyReducer(initialHistory, { type: 'load', project: p });
  history = historyReducer(history, {
    type: 'edit',
    project: { ...p, quickForge: result.document },
    description: 'Duplicate and move',
  });
  expect(history.past).toHaveLength(1);
  expect(historyReducer(history, { type: 'undo' }).current).toEqual(p);
});
it('same-map copy/paste preserves native dependency bindings without extraction or shared mutable objects', async () => {
  const p = project();
  copyForgeSelection(p, ['boulder']);
  const clip = readForgeSelection()!;
  clip.nodes[0].value.position[0] = 50;
  expect(readForgeSelection()!.nodes[0].value.position[0]).toBe(1);
  const prepare = vi.fn().mockResolvedValue(binding);
  const first = applyForgePaste(p, await prepareForgePaste(p, readForgeSelection()!, prepare));
  const second = applyForgePaste(
    first.project,
    await prepareForgePaste(first.project, readForgeSelection()!, prepare),
  );
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(second.project.nativeAssetImports).toEqual([binding]);
  expect(second.project.quickForge!.placements).toHaveLength(3);
  expect(new Set(second.project.quickForge!.placements.map((p) => p.id)).size).toBe(3);
  expect(first.project.quickForge!.placements[1].position).toEqual([2, 3, 0]);
  expect(first.project.quickForge!.placements[1].tagPath).toBe(binding.tagPath);
});
it('copies imported bindings with the original document path and keeps native namespaces in the admission receipt', async () => {
  const source = project();
  source.nativeAssetImports = [binding];
  source.quickForge!.placements[0].tagPath = binding.nativePath;
  copyForgeSelection(source, ['boulder']);
  const clip = readForgeSelection()!;
  expect(clip.nativeImports).toEqual([binding]);
  const target = { ...project(), id: 'other-map', quickForge: { ...project().quickForge!, placements: [] } };
  const admitted = { ...binding, id: 'destination-binding', nativePath: 'gs_other/scenery/rocks/boulder' };
  const prepare = vi.fn().mockResolvedValue(admitted);
  const pasted = applyForgePaste(target, await prepareForgePaste(target, clip, prepare));
  expect(prepare.mock.calls[0][1].path).toBe(binding.tagPath);
  expect(pasted.project.quickForge!.placements[0].tagPath).toBe(binding.tagPath);
  expect(pasted.project.nativeAssetImports).toEqual([admitted]);
  expect(source.quickForge!.placements[0].tagPath).toBe(binding.nativePath);
  const wrong = structuredClone(clip);
  wrong.nativeImports[0].tagPath = 'another/native/tag';
  await expect(prepareForgePaste(target, wrong, prepare)).rejects.toThrow(/differs/);
});
it('connects and transfers independent campaign garage doors',async()=>{
  const source=project(),doc=source.quickForge!;
  const vehicle=doc.placements[0];
  Object.assign(vehicle,{id:'car',tagClass:'vehi',name:'Hog',tagPath:'vehicles/hog'});
  doc.placements.push({...vehicle,id:'gate',tagClass:'mach',name:'Door',tagId:8,tagPath:'devices/door'});
  assert.throws(()=>connectGarageDoor(doc,'car','gate'),/campaign/);
  doc.gameMode='campaign';
  source.quickForge=connectGarageDoor(doc,'car','gate');
  assert.equal(vehicle.nativeName,undefined);
  assert.equal(source.quickForge.placements[0].nativeName,'garage_vehicle_1');
  const open={...doc,logic:{schemaVersion:1 as const,triggers:[],rules:[],devices:[{placementId:'gate',powered:true,initialPosition:1}]}};
  assert.throws(()=>connectGarageDoor(open,'car','gate'),/closed/);
  const named=structuredClone(doc);
  named.placements[0].nativeName='scout_vehicle';
  assert.equal(connectGarageDoor(named,'car','gate').placements[0].nativeName,'scout_vehicle');
  assert.throws(()=>connectGarageDoor(source.quickForge!,'car','gate'),/controller/);
  const missing=saveVolumeItems(source,['gate'],true);
  assert.equal(missing.wiring!.omitted,2);
  assert.equal(missing.wiring!.rules.length,0);
  const clip=saveVolumeItems(source,['gate','car'],true);
  const extract=async(_p:Project,asset:{tagId:number;class:string;path:string})=>
    ({...binding,id:'local'+asset.tagId,tagId:asset.tagId,tagClass:asset.class,tagPath:asset.path,nativePath:'gs_assets_dest/'+asset.path});
  const target={...project(),id:'dest'};
  assert.match(String(await prepareForgePaste(target,clip,extract).catch(String)),/require a campaign/);
  target.quickForge!.gameMode='campaign';
  const invalid=structuredClone(clip);
  invalid.wiring!.rules[0].event={kind:'vehicleOccupied',targetId:'gate'};
  assert.match(String(await prepareForgePaste(target,invalid,extract).catch(String)),/incomplete or unsupported/);
  const ready=await prepareForgePaste(target,clip,extract);
  const first=applyForgePaste(target,ready).project;
  const second=applyForgePaste(first,ready,[5,0,0]).project;
  const reopened=JSON.parse(JSON.stringify(second)) as Project;
  const cars=reopened.quickForge!.placements.filter(p=>p.tagClass==='vehi');
  const doors=reopened.quickForge!.placements.filter(p=>p.tagClass==='mach');
  assert.deepEqual(cars.map(p=>p.nativeName),['garage_vehicle_1','garage_vehicle_2']);
  for(const i of [0,1]){
    const pair=reopened.quickForge!.logic!.rules.slice(i*2,i*2+2);
    assert.deepEqual(pair.map(r=>r.event),(['vehicleOccupied','vehicleEmpty'] as const).map(kind=>({kind,targetId:cars[i].id})));
    assert.deepEqual(pair.map(r=>r.actions),[1,0].map(value=>[{kind:'devicePosition' as const,targetId:doors[i].id,value}]));
    assert.ok(pair.every(r=>r.enabled&&!r.once));
  }
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:first}),{type:'edit',project:second,description:'Copy garage'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,first);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current!.quickForge,second.quickForge);
});

it('remaps connected doors, switch conditions and triggers as one paste and refuses external links',async()=>{
  const from=project(),door=from.quickForge!.placements[0];
  Object.assign(door,{id:'door',name:'Door',tagClass:'mach',tagPath:'devices/door'});
  from.quickForge!.placements.push({...door,id:'button',name:'Button',tagClass:'ctrl',tagPath:'devices/switch',tagId:8});
  const gate=addLogicTrigger(from.quickForge!,[1,2,1]);
  const linked=setDevicePositionControl(gate.document,'door','button');
  from.quickForge=connectDoor(linked,gate.id,'door');
  const logic=from.quickForge.logic!;
  logic.triggers[0].nativeName='source_area';
  const machine=logic.devices.find(d=>d.placementId==='door')!;
  machine.nativeName='source_door';
  machine.initialPosition=.25;
  const rule=logic.rules[0];
  rule.condition={targetId:'button',atLeast:.5};
  rule.actions.unshift({kind:'delay',seconds:2});
  rule.actions.push({kind:'devicePower',targetId:'button',value:0});
  const target={...project(),id:'destination'};
  const before=JSON.stringify([from,target]);
  copyForgeSelection(from,['button','door',gate.id]);
  const clip=readForgeSelection()!;
  assert.equal(clip.wiring!.omitted,0);
  let calls=0;
  const extract=async(_p:Project,asset:{tagId:number;class:string;path:string})=>{
    calls++;
    return {...binding,id:'import-'+asset.tagId,tagId:asset.tagId,tagClass:asset.class,tagPath:asset.path,nativePath:'gs_assets_dest/'+asset.path};
  };
  const invalid=structuredClone(clip);
  invalid.wiring!.rules[0].actions.push({kind:'devicePower',targetId:'boulder',value:0});
  assert.match(String(await prepareForgePaste(target,invalid,extract).catch(String)),/incomplete or unsupported/);
  const manual=structuredClone(target);
  manual.quickForge!.logic={schemaVersion:1,devices:[],rules:[],triggers:[],manualSource:'custom'};
  assert.match(String(await prepareForgePaste(manual,clip,extract).catch(String)),/visual events/);
  const full=structuredClone(target);
  full.quickForge!.logic={schemaVersion:1,devices:[],triggers:[],rules:Array.from({length:32},(_,i)=>({...rule,id:'rule'+i}))};
  assert.match(String(await prepareForgePaste(full,clip,extract).catch(String)),/32 sequences/);
  assert.equal(calls,0);
  const paste=await prepareForgePaste(target,clip,extract);
  assert.equal(calls,2);
  assert.throws(()=>applyForgePaste(manual,paste),/visual events/);
  const result=applyForgePaste(target,paste).project;
  const saved=JSON.parse(JSON.stringify(result)) as Project;
  const doc=saved.quickForge!,next=doc.logic!,copy=next.rules[0];
  const machineId=doc.placements.find(p=>p.tagClass==='mach')!.id;
  const buttonId=doc.placements.find(p=>p.tagClass==='ctrl')!.id;
  const areaId=next.triggers[0].id;
  assert.ok(machineId!=='door'&&buttonId!=='button'&&areaId!==gate.id&&copy.id!==rule.id);
  assert.deepEqual(next.devices.find(d=>d.placementId===machineId),{placementId:machineId,initialPosition:.25,powered:true,positionControlId:buttonId});
  assert.equal(next.triggers[0].nativeName,undefined);
  assert.deepEqual(copy.event,{kind:'enter',triggerId:areaId});
  assert.deepEqual(copy.condition,{targetId:buttonId,atLeast:.5});
  assert.deepEqual(copy.actions,[{kind:'delay',seconds:2},{kind:'devicePosition',targetId:machineId,value:1},{kind:'devicePower',targetId:buttonId,value:0}]);
  assert.equal(JSON.stringify([from,target]),before);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:target}),{type:'edit',project:result,description:'Paste door'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,target);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current!.quickForge!.logic,next);
  const plain=await prepareForgePaste(manual,clip,extract,undefined,undefined,false);
  assert.deepEqual(applyForgePaste(manual,plain).project.quickForge!.logic!.rules,[]);
  copyForgeSelection(from,['door',gate.id]);
  const partial=readForgeSelection()!;
  assert.ok(partial.wiring!.omitted>0);
  assert.equal(partial.wiring!.rules.length,0);
  assert.equal(partial.wiring!.devices[0].positionControlId,undefined);
  from.quickForge!.gameMode='campaign';
  const counter='Doors opened';
  const timer={...rule,id:'init',condition:undefined,event:{kind:'timer' as const,seconds:1},
    actions:[{kind:'setVariable' as const,name:counter,number:0}]};
  logic.rules.unshift(timer);
  rule.actions.unshift({kind:'changeVariable',name:counter,number:1});
  logic.rules.push({...rule,id:'unlock',event:{kind:'variable',name:counter,atLeast:2},
    branch:{name:counter,comparison:'equal',value:2,otherwiseFrom:3},
    actions:[{kind:'waitForVariable',name:counter,atLeast:2},{kind:'waitForArea',triggerId:gate.id},
      {kind:'devicePower',targetId:'door',value:1},{kind:'devicePower',targetId:'door',value:0}]});
  copyForgeSelection(from,['button','door',gate.id]);
  const circuit=readForgeSelection()!;
  assert.equal(circuit.wiring!.rules.length,3);
  const wrongMode=structuredClone(target);
  const savedSet=saveVolumeItems(from,['button','door',gate.id],true);
  assert.deepEqual(JSON.parse(JSON.stringify(savedSet)).wiring,circuit.wiring);
  assert.equal(saveVolumeItems(from,['button','door',gate.id],false).wiring,undefined);
  assert.match(String(await prepareForgePaste(wrongMode,circuit,extract).catch(String)),/requires a campaign/);
  const campaign=structuredClone(target);
  campaign.quickForge!.gameMode='campaign';
  const invalidBranch=structuredClone(circuit);
  invalidBranch.wiring!.rules[2].branch!.otherwiseFrom=4;
  assert.match(String(await prepareForgePaste(campaign,invalidBranch,extract).catch(String)),/incomplete or unsupported/);
  const detached=structuredClone(circuit);
  detached.wiring!.rules.push({...timer,id:'orphan',actions:[{kind:'setVariable',name:'Outside',number:0}]});
  assert.match(String(await prepareForgePaste(campaign,detached,extract).catch(String)),/incomplete or unsupported/);
  const ready=await prepareForgePaste(campaign,circuit,extract);
  const one=applyForgePaste(campaign,ready).project;
  const two=applyForgePaste(one,ready,[3,3,0]).project;
  const reopened=JSON.parse(JSON.stringify(two)) as Project;
  const events=reopened.quickForge!.logic!;
  assert.equal(events.rules.length,6);
  for(const i of [0,1]){
    const [init,increment,unlock]=events.rules.slice(i*3,i*3+3);
    const name=counter+' copy '+(i+1);
    assert.deepEqual(init.actions,[{kind:'setVariable',name,number:0}]);
    assert.deepEqual(increment.actions[0],{kind:'changeVariable',name,number:1});
    assert.deepEqual(unlock.event,{kind:'variable',name,atLeast:2});
    assert.deepEqual(unlock.branch,{name,comparison:'equal',value:2,otherwiseFrom:3});
    assert.deepEqual(unlock.actions[0],{kind:'waitForVariable',name,atLeast:2});
    assert.deepEqual(unlock.actions[1],{kind:'waitForArea',triggerId:events.triggers[i].id});
    assert.deepEqual(unlock.actions[2],{kind:'devicePower',targetId:reopened.quickForge!.placements.filter(p=>p.tagClass==='mach')[i].id,value:1});
  }
  logic.rules.push({...timer,id:'outside',event:{kind:'enter',triggerId:'elsewhere'}});
  copyForgeSelection(from,['button','door',gate.id]);
  const excluded=readForgeSelection()!.wiring!;
  assert.equal(excluded.omitted,4);
  assert.equal(excluded.rules.length,0);
});

it('replaces selected models in one edit without losing device, vehicle or pickup settings',()=>{
  const input=project(),doc=input.quickForge!;
  const first=doc.placements[0];
  Object.assign(first,{tagClass:'vehi',tagPath:'vehicles/hog',name:'Hog',vehicleSpawnFlags:7,nativeName:'arrival',transportSignals:true});
  const other={...first,id:'other',name:'North patrol',team:1,tagPath:'VEHICLES\\HOG',vehicleSpawnFlags:3,respawnSeconds:40};
  delete other.nativeName;delete other.transportSignals;
  doc.placements.push(other,{...other,id:'outside',tagId:111,tagPath:'vehicles/tank'});
  const targets=matchingForgeModels(doc.placements,first);
  assert.equal(targets.length,2);
  const before=JSON.stringify(input);
  const asset={name:'Ghost',tagId:12,path:'vehicles/ghost',class:'vehi' as const,sourceProjectId:'map',sourceSha256:'c'.repeat(64)};
  const result=replaceForgeModels(input,asset,targets).project;
  const [a,b,c]=result.quickForge!.placements;
  assert.deepEqual(a,{...first,name:'Ghost',tagId:12,tagPath:asset.path,sourceProjectId:'map',sourceSha256:asset.sourceSha256});
  assert.deepEqual(b,{...other,tagId:12,tagPath:asset.path,sourceProjectId:'map',sourceSha256:asset.sourceSha256});
  assert.equal(c,doc.placements[2]);
  const changed=structuredClone(input);
  changed.quickForge!.placements[1].rotation[2]=1;
  assert.throws(()=>replaceForgeModels(changed,asset,targets),/changed/);
  assert.throws(()=>replaceForgeModels(input,{...asset,class:'scen'},targets),/same type/);
  assert.throws(()=>replaceForgeModels(input,{...asset,path:'vehicles/hog'},[first]),/another object/i);
  const locked=structuredClone(input);
  locked.quickForge!.placements[1].locked=true;
  assert.throws(()=>replaceForgeModels(locked,asset,locked.quickForge!.placements.slice(0,2)),/Unlock/);
  const single=placeLibraryModel(input,asset,[99,99,99],first.id);
  assert.deepEqual(single.project.quickForge!.placements[0],a);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:input}),{type:'edit',project:result,description:'Replace selected models'});
  const undo=historyReducer(history,{type:'undo'});
  assert.deepEqual(undo.current,input);
  assert.deepEqual(historyReducer(undo,{type:'redo'}).current,history.current);
  assert.equal(JSON.stringify(input),before);
  const room=project(),door=room.quickForge!.placements[0];
  Object.assign(door,{tagClass:'mach',tagPath:'devices/door'});
  room.quickForge!.placements.push({...door,id:'switch',tagClass:'ctrl',tagPath:'devices/button'});
  room.quickForge=setDevicePositionControl(room.quickForge!,door.id,'switch');
  assert.throws(()=>placeLibraryModel(room,{...asset,class:'scen'},[0,0,0],'switch'),/linked/);
  const wired=placeLibraryModel(room,{...asset,class:'ctrl',path:'devices/panel'},[0,0,0],'switch');
  assert.equal(wired.project.quickForge!.logic!.devices.find(d=>d.placementId===door.id)!.positionControlId,'switch');
  const pickup=project(),weapon=pickup.quickForge!.placements[0];
  Object.assign(weapon,{tagClass:'weap',pickupModes:['slayer','ctf']});
  const swapped=placeLibraryModel(pickup,{...asset,class:'weap',path:'weapons/rifle'},[0,0,0],weapon.id);
  assert.deepEqual(swapped.project.quickForge!.placements[0].pickupModes,['slayer','ctf']);
});

it('recovers grouped objects from project imports without temporary placements',async()=>{
  const from=project(),doc=from.quickForge!;
  doc.placements.push({...doc.placements[0],id:'second',position:[-1,0,0],team:1});
  doc.workshop={schemaVersion:1,brushes:[boxBrush('room','space',[-4,-4,0],[4,4,4],'rock')],portals:[]};
  doc.materials=[{id:'rock',name:'Rock',shaderPath:'gs_assets_source/missing',color:[1,1,1]}];
  const prefab=saveVolumePrefab(doc,'room');
  prefab.items=saveVolumeItems(from,['boulder','second'],false);
  const target=project(),dest=target.quickForge!;
  target.id='other';dest.placements=[];
  dest.workshop={schemaVersion:1,brushes:[],portals:[]};
  dest.materials=[{id:'stone',name:'Stone',shaderPath:'stone',color:[1,1,1]}];
  const alternate={...binding,id:'stored',sourceSha256:'c'.repeat(64),tagId:99,tagPath:'rocks/small',nativePath:'gs_assets_dest/rocks/small'};
  target.nativeAssetImports=[alternate,{...alternate,id:'other-class',tagClass:'weap'}];
  const blocked=structuredClone(target);
  blocked.quickForge!.placements.push({...doc.placements[0],tagPath:alternate.tagPath});
  const allowed=pastePlacementOptions(blocked,prefab.items)[0].alternatives;
  assert.deepEqual(allowed.map(([,choice])=>choice.sourceSha256),[doc.placements[0].sourceSha256]);
  const before=JSON.stringify([from,target,prefab]);
  const [row]=pastePlacementOptions(target,prefab.items);
  assert.equal(row.count,2);
  assert.equal(row.alternatives.length,1);
  const options={tunnel:tunnelDefaults,prefabs:[prefab],prefabHeading:90,
    replacements:{prefabId:prefab.id,materials:new Map([['rock','stone']])}};
  const items={assets:new Map<string,string>(),wire:false};
  const offline=async()=>{throw Error('Source unavailable');};
  const drop=async(prepare:()=>Promise<NativeAssetImport>)=>prepareSavedVolume(target,prefab,[12,3,0],'stone',options,items,prepare);
  const fails=async(task:Promise<unknown>,reason:RegExp)=>{
    const error=await task.catch(e=>e);
    assert.ok(error instanceof PlacementImportError);
    assert.equal(error.key,row.key);
    assert.match(error.message,reason);
  };
  await fails(drop(offline),/unavailable/);
  items.assets.set(row.key,row.alternatives[0][0]);
  await fails(drop(offline),/unavailable/);
  await fails(drop(async()=>({...alternate,tagId:90})),/identity/);
  await fails(drop(async()=>({...alternate,receiptSha256:'f'.repeat(64)})),/changed/);
  let calls=0;
  const result=await drop(async()=>{calls++;return alternate;});
  assert.equal(calls,1);
  assert.deepEqual(result.document.placements.map(p=>p.position),[[10,4,0],[12,2,0]]);
  assert.ok(result.document.placements.every(p=>p.tagId===99&&p.tagPath===alternate.tagPath));
  assert.ok(result.document.workshop!.brushes[0].faces.every(f=>f.materialId==='stone'));
  const prepared=await prepareForgePaste(target,prefab.items,async()=>alternate,undefined,items.assets);
  const stale=structuredClone(target);
  stale.nativeAssetImports![0].receiptSha256='d'.repeat(64);
  assert.throws(()=>applyForgePaste(stale,prepared),/replacement changed/);
  const applied=applyForgePaste(target,prepared);
  assert.equal(applied.project.nativeAssetImports!.length,2);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:target}),{type:'edit',project:applied.project,description:'Paste recovered group'});
  const undo=historyReducer(history,{type:'undo'});
  assert.deepEqual(undo.current,target);
  assert.deepEqual(historyReducer(undo,{type:'redo'}).current,history.current);
  assert.equal(JSON.stringify([from,target,prefab]),before);
});

it('resolves repeated placement conflicts as a group and rejects stale choices before commit',async()=>{
  const from=project(),base=from.quickForge!.placements[0];
  from.quickForge!.placements.push({...base,id:'other',position:[4,1,0],rotation:[0,0,1],team:1});
  copyForgeSelection(from,['boulder','other']);
  const clip=readForgeSelection()!;
  const target={...project(),id:'new-map'};
  const local=target.quickForge!.placements[0];
  local.sourceSha256='c'.repeat(64);local.sourceProjectId='native-other';local.tagId=91;
  local.tagPath='SCENERY\\rocks\\boulder';
  target.quickForge!.placements.push({...local,id:'gun',tagClass:'weap'});
  const snapshot=JSON.stringify([from,target,clip]);
  const rows=pastePlacementOptions(target,clip);
  const preview=pastePlacementOptions(target,clip,false);
  assert.equal(preview[0].issue,rows[0].issue);
  assert.equal(preview[0].alternatives.length,0);
  assert.equal(rows.length,1);assert.equal(rows[0].count,2);
  assert.equal(rows[0].alternatives.length,1);
  assert.match(rows[0].issue,/Different source/);
  let calls=0;
  const extract=async()=>{calls++;return binding;};
  const denied=await prepareForgePaste(target,clip,extract).catch(String);
  assert.match(String(denied),/same tag path/);
  assert.equal(calls,0);
  const replacements=new Map([[rows[0].key,rows[0].alternatives[0][0]]]);
  const ready=await prepareForgePaste(target,clip,extract,undefined,replacements);
  const result=applyForgePaste(target,ready).project;
  assert.equal(calls,0);
  const copies=result.quickForge!.placements.slice(-2);
  assert.deepEqual(copies.map(p=>p.position),[[2,3,0],[5,2,0]]);
  assert.deepEqual(copies.map(p=>p.rotation[2]),[.25,1]);
  assert.deepEqual(copies.map(p=>p.team),[0,1]);
  assert.ok(copies.every(p=>p.sourceSha256===local.sourceSha256&&p.tagId===91&&p.tagClass==='scen'));
  assert.equal(JSON.stringify([from,target,clip]),snapshot);
  const changed=structuredClone(target);changed.quickForge!.placements.shift();
  assert.throws(()=>applyForgePaste(changed,ready),/replacement asset changed/);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:target}),{type:'edit',project:result,description:'Paste assets'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,target);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current,history.current);
  const imported=await prepareForgePaste(changed,clip,extract);
  assert.equal(calls,1);
  assert.throws(()=>applyForgePaste(target,imported),/same tag path/);
  assert.equal(applyForgePaste(changed,imported).project.nativeAssetImports!.length,1);
  const loose=structuredClone(clip);
  for(const n of loose.nodes)if(n.type==='placement')Object.assign(n.value,{sourceProjectId:null,sourceSha256:null,tagId:null,tagPath:'scenery/local'});
  const [row]=pastePlacementOptions(target,loose);
  assert.match(row.issue,/local tag/);
  const rebound=await prepareForgePaste(target,loose,extract,undefined,new Map([[row.key,row.alternatives[0][0]]]));
  assert.equal(applyForgePaste(target,rebound).ids.length,2);
  assert.equal(calls,1);
  const stale=structuredClone(changed);
  stale.nativeAssetImports=[{...binding,sourceSha256:'b'.repeat(64)}];
  assert.throws(()=>applyForgePaste(stale,imported),/different asset/);
});

it('requires an explicit destination choice for a loose tag with the same path',async()=>{
  const from=project();
  const rock=from.quickForge!.placements[0];
  Object.assign(rock,{sourceProjectId:null,sourceSha256:null,tagId:null});
  const target=structuredClone(from);
  target.id='other';
  const local=target.quickForge!.placements[0];
  local.id='placed';
  local.name='Local rock';
  local.tagPath='SCENERY\\rocks\\boulder';
  copyForgeSelection(from,[rock.id]);
  const clip=readForgeSelection()!;
  const [row]=pastePlacementOptions(target,clip);
  assert.match(row.issue,/local tag/);
  assert.equal(row.alternatives.length,1);
  const [key,choice]=row.alternatives[0];
  assert.equal(choice.name,'Local rock');
  assert.equal(key,row.key);
  const extract=vi.fn();
  await expect(prepareForgePaste(target,clip,extract)).rejects.toThrow(/Choose a local tag/);
  const paste=await prepareForgePaste(target,clip,extract,undefined,new Map([[row.key,key]]));
  assert.equal(applyForgePaste(target,paste).project.quickForge!.placements.at(-1)!.tagPath,local.tagPath);
  expect(extract).not.toHaveBeenCalled();
  assert.equal(pastePlacementOptions(from,clip)[0].alternatives.length,0);
  target.quickForge!.placements=[];
  assert.throws(()=>applyForgePaste(target,paste),/replacement asset changed/);
  assert.equal(pastePlacementOptions(target,clip)[0].alternatives.length,0);
});

it('cross-map/runtime paste resolves original identity and rebases onto concurrent destination edits', async () => {
  const source = project();
  copyForgeSelection(source, ['boulder']);
  const target = {
    ...project(),
    id: 'destination',
    title: 'Target',
    quickForge: { ...project().quickForge!, runtimeId: 'haloCustomEdition' as const, placements: [] },
  };
  const prepare = vi.fn().mockResolvedValue(binding),
    prepared = await prepareForgePaste(target, readForgeSelection()!, prepare);
  expect(prepare.mock.calls[0][1]).toMatchObject({
    sourceProjectId: 'native-source',
    sourceSha256: 'a'.repeat(64),
    tagId: 7,
    class: 'scen',
  });
  const current = { ...target, title: 'Unrelated edit while extracting' },
    pasted = applyForgePaste(current, prepared);
  expect(pasted.project.title).toBe(current.title);
  expect(pasted.project.nativeAssetImports).toEqual([binding]);
  expect(pasted.project.quickForge!.placements).toHaveLength(1);
  expect(target.nativeAssetImports).toBeUndefined();
  expect(() => applyForgePaste({ ...current, id: 'different-map' }, prepared)).toThrow(
    /destination map changed/,
  );
  expect(() =>
    applyForgePaste({ ...current, quickForge: { ...current.quickForge, runtimeId: 'mccSteam' } }, prepared),
  ).toThrow(/destination map changed/);
});
it('paste after Undo restores the original native closure and refuses material changes during asynchronous preparation', async () => {
  const source = project();
  source.nativeAssetImports = [binding];
  copyForgeSelection(source, ['boulder']);
  const undone = { ...source, nativeAssetImports: [], quickForge: { ...source.quickForge!, placements: [] } };
  const prepare = vi.fn().mockResolvedValue(binding),
    pasted = applyForgePaste(undone, await prepareForgePaste(undone, readForgeSelection()!, prepare));
  expect(pasted.project.nativeAssetImports).toEqual([binding]);
  expect(pasted.project.quickForge!.placements).toHaveLength(1);
  const material = {
    id: 'metal',
    name: 'Metal',
    shaderPath: null,
    color: [1, 1, 1] as [number, number, number],
  };
  source.quickForge!.materials = [material];
  source.quickForge!.geometry = [
    {
      id: 'floor',
      name: 'Floor',
      kind: 'box',
      materialId: 'metal',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      dimensions: [4, 4, 1],
      steps: 1,
      visible: true,
      locked: false,
    },
  ];
  copyForgeSelection(source, ['floor']);
  const prepared = await prepareForgePaste(source, readForgeSelection()!, prepare);
  expect(() =>
    applyForgePaste({ ...source, quickForge: { ...source.quickForge!, materials: [] } }, prepared),
  ).toThrow(/material changed during paste/);
});
it('an unsupported native cross-runtime import refuses the whole paste without modifying either project', async () => {
  const source = project();
  copyForgeSelection(source, ['boulder']);
  const target = { ...project(), id: 'other' };
  const before = structuredClone(target);
  await expect(
    prepareForgePaste(
      target,
      readForgeSelection()!,
      vi.fn().mockRejectedValue(Error('Unsupported Xbox native extraction')),
    ),
  ).rejects.toThrow('Unsupported Xbox');
  expect(target).toEqual(before);
  expect(source.quickForge!.placements).toHaveLength(1);
});
it('refuses a native result for a different copied tag or class before admitting any document changes', async () => {
  const source = project();
  copyForgeSelection(source, ['boulder']);
  const target = { ...source, id: 'different' };
  await expect(
    prepareForgePaste(
      target,
      readForgeSelection()!,
      vi.fn().mockResolvedValue({ ...binding, tagClass: 'weap' }),
    ),
  ).rejects.toThrow(/differs from the copied asset/);
  expect(target.nativeAssetImports).toBeUndefined();
});
it('refuses corrupt transforms and foreign material paths rather than substituting a gray material', async () => {
  const source = project();
  source.quickForge!.geometry = [
    {
      id: 'floor',
      name: 'Floor',
      kind: 'box',
      materialId: 'metal',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      dimensions: [4, 4, 1],
      steps: 1,
      visible: true,
      locked: false,
    },
  ];
  source.quickForge!.materials = [
    { id: 'metal', name: 'Authored metal', shaderPath: 'some/unverified/shader', color: [1, 1, 1] },
  ];
  copyForgeSelection(source, ['floor']);
  const target = { ...project(), id: 'other' };
  await expect(prepareForgePaste(target, readForgeSelection()!, vi.fn())).rejects.toThrow(
    /verified recursive source/,
  );
  const raw = JSON.parse(storage.get('guilty-spark:forge-clipboard-v1')!);
  raw.nodes[0].value.position = [0, 0, 999999];
  storage.set('guilty-spark:forge-clipboard-v1', JSON.stringify(raw));
  expect(readForgeSelection()).toBeNull();
});

it('duplicates campaign starts within the same source group and refuses silent cross-map actor ownership',async()=>{
 const original=project();original.quickForge!.gameMode='campaign';original.quickForge!.campaignEncounters=[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:1}];
 const start=forgeNodes(original.quickForge!).find(node=>node.type==='campaignStart')!;expect(copyForgeSelection(original,[start.value.id])).toBe(1);const clip=readForgeSelection()!;
 const prepared=await prepareForgePaste(original,clip);const next=applyForgePaste(original,prepared);expect(next.project.quickForge!.campaignEncounters![0].starts).toHaveLength(2);
 await expect(prepareForgePaste({...original,id:'different-map'},clip)).rejects.toThrow(/belong to their source encounter/);expect(original.quickForge!.campaignEncounters![0].starts).toBeUndefined();
});


it('copies native patrol source within its encounter and rejects malformed waits or cross-map ownership',async()=>{
 const original=project();original.quickForge!.gameMode='campaign';original.quickForge!.campaignEncounters=[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:1,patrol:{points:[{id:'p0',position:[1,2,3],facingRadians:1,waitSeconds:[.5,2],weight:3}]}}];
 const point=forgeNodes(original.quickForge!).find(n=>n.type==='campaignPatrol')!;copyForgeSelection(original,[point.value.id]);const clip=readForgeSelection()!;const next=applyForgePaste(original,await prepareForgePaste(original,clip));expect(next.project.quickForge!.campaignEncounters![0].patrol!.points).toHaveLength(2);expect(next.project.quickForge!.campaignEncounters![0].patrol!.points[1]).toMatchObject({facingRadians:1,waitSeconds:[.5,2],weight:3});await expect(prepareForgePaste({...original,id:'elsewhere'},clip)).rejects.toThrow(/belong to their source encounter/);
 const raw=JSON.parse(storage.get('guilty-spark:forge-clipboard-v1')!);raw.nodes[0].value.waitSeconds=[4,2];storage.set('guilty-spark:forge-clipboard-v1',JSON.stringify(raw));expect(readForgeSelection()).toBeNull();
});


it('firing points preserve native group on same-map paste and refuse cross-map ownership or malformed groups',async()=>{
 const original=project();original.quickForge!.gameMode='campaign';original.quickForge!.campaignEncounters=[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:1,combat:{points:[{id:'f',position:[1,2,3],group:'z'}],groups:{attacking:['z'],attackingSearch:[],attackingGuard:['z'],defending:[],defendingSearch:[],defendingGuard:[]}}}];const point=forgeNodes(original.quickForge!).find(n=>n.type==='campaignFiring')!;copyForgeSelection(original,[point.value.id]);const clip=readForgeSelection()!;const next=applyForgePaste(original,await prepareForgePaste(original,clip));expect(next.project.quickForge!.campaignEncounters![0].combat!.points[1].group).toBe('z');await expect(prepareForgePaste({...original,id:'elsewhere'},clip)).rejects.toThrow(/belong to their source encounter/);const raw=JSON.parse(storage.get('guilty-spark:forge-clipboard-v1')!);raw.nodes[0].value.group='bad';storage.set('guilty-spark:forge-clipboard-v1',JSON.stringify(raw));expect(readForgeSelection()).toBeNull();
});

function campaignTransferFixture(){
  const origin=project(),dest={...project(),id:'dest'};
  origin.quickForge!.gameMode=dest.quickForge!.gameMode='campaign';
  dest.quickForge!.runtimeId='haloCustomEdition';
  const actor={...binding,id:'enemy',tagClass:'actv',tagPath:'characters/grunt',nativePath:'gs_assets_a/grunt'};
  const gun={...binding,id:'rifle',tagId:12,tagClass:'weap',tagPath:'weapons/rifle',nativePath:'gs_assets_b/rifle'};
  origin.nativeAssetImports=[actor,gun];
  const squad:NativeEncounterAppend={name:'guards',actorPath:actor.nativePath,startActive:true,position:[0,0,0],
    spawner:{group:'a',health:2,weapon:gun.nativePath},patrol:{points:[{id:'watch',position:[1,0,0],facingRadians:0,weight:1,waitSeconds:[1,2]}]}};
  squad.combat=customizeCampaignCombat(squad);
  origin.quickForge!.campaignEncounters=[squad,{...squad,name:'scout',position:[0,2,0],patrol:undefined,combat:undefined}];
  origin.quickForge!.campaignEncounters.push({...squad,name:'backup',position:[2,1,0],spawner:{group:'reserve'},combat:undefined,patrol:undefined});
  const start=addLogicTrigger(origin.quickForge!,[2,0,1]);
  const end=addLogicTrigger(start.document,[3,0,1]);
  end.document.logic!.triggers[0].nativeName='old';
  const bridge=addLogicTrigger(end.document,[1,1,1]);
  const mission={...origin,quickForge:addCampaignFight(bridge.document,{travel:[{id:bridge.id,objective:'Reach bridge'}],first:'guards',additionalFirst:['scout'],
    second:'backup',triggerId:start.id,objective:'Secure',nextObjective:'Hold',
    destinationId:end.id,destinationObjective:'Return',finish:true})};
  const existing=addLogicTrigger(dest.quickForge!,[-2,1,1]);
  dest.quickForge=existing.document;
  const id=mission.quickForge.logic!.rules[0].id;
  const local=structuredClone(dest);
  local.quickForge!.placements.push({id:'local',tagClass:'weap',name:'Local weapon',tagPath:'weapons/rifle',
    tagId:3,sourceProjectId:null,sourceSha256:null,position:[0,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:false});
  return {dest,mission,actor,gun,id,end,existing,local};
}

it('moves a staged fight to another campaign with new and existing areas as one edit',async()=>{
  const {dest,mission,actor,gun,id,end,existing,local}=campaignTransferFixture();
  const snapshot=JSON.stringify([mission,dest]);
  const calls:string[]=[];
  const scripted=structuredClone(dest);
  scripted.quickForge!.logic!.manualSource='(script startup example (sleep 1))';
  const refusal=await prepareSquadTransfer(scripted,mission,'backup',false,false,async()=>{
    throw Error('Unexpected asset extraction');
  },id).then(()=>'',e=>String(e));
  assert.match(refusal,/visual rules/);
  const prepared=await prepareSquadTransfer(dest,mission,'backup',false,false,async(_p,asset)=>{
    calls.push(asset.class);
    return {...(asset.class==='actv'?actor:gun),id:'new'+asset.class,nativePath:'gs_assets_dest/'+asset.class};
  },id);
  assert.deepEqual(calls,['actv','weap']);
  const place=(links:Map<string,string>)=>placeTransferredFight(dest,mission,prepared,[5,2,0],90,links);
  const imported=place(new Map([[end.id,existing.id]]));
  const next=imported.project;
  assert.equal(imported.first.name,'guards_copy1');
  const reopened=JSON.parse(JSON.stringify(next)) as Project;
  const logic=reopened.quickForge!.logic!,groups=reopened.quickForge!.campaignEncounters!;
  assert.equal(groups.length,3);
  assert.equal(groups[0].spawner!.group,groups[1].spawner!.group);
  assert.ok(groups[0].spawner!.group!==groups[2].spawner!.group);
  assert.ok(groups.every(g=>!g.startActive));
  assert.equal(logic.triggers.length,3);
  assert.deepEqual(logic.triggers[1].position,[5,4,1]);
  assert.equal(logic.triggers[1].nativeName,undefined);
  const parsed=readCampaignFight(logic.rules[0])!;
  assert.equal(parsed.triggerId,logic.triggers[1].id);
  assert.equal(parsed.destinationId,existing.id);
  assert.equal(parsed.destinationObjective,'Return');
  assert.equal(parsed.finish,false);
  const stop=logic.triggers[2];
  assert.deepEqual(stop.position,[4,3,1]);
  assert.deepEqual(parsed.travel,[{id:stop.id,objective:'Reach bridge'}]);
  const rule=logic.rules[0];
  assert.equal(combatSteps(parsed),rule.actions.length);
  assert.deepEqual(rule.actions.slice(5,9),[{kind:'objective',text:'Reach bridge'},
    {kind:'waitForArea',triggerId:stop.id},{kind:'saveAndWait'},{kind:'objective',text:'Hold'}]);
  const reversed=moveCombatStage(parsed,1,-1);
  const timed=addCampaignFight(reopened.quickForge!,{...reversed,retrySeconds:[undefined,45]},rule);
  const revised=timed.logic!.rules[0];
  assert.deepEqual(readCampaignFight(revised)!.travel,parsed.travel);
  assert.equal(revised.actions[4].kind,'waitForArea');
  assert.equal(revised.actions[6].kind,'timedEncounter');
  assert.throws(()=>addCampaignFight(reopened.quickForge!,{...parsed,travel:[{id:'missing',objective:'Move'}]},rule),/existing area/);
  assert.deepEqual(combatStages(parsed),[{groups:['guards_copy1','scout_copy1'],objective:'Secure'},
    {groups:['backup_copy1'],objective:'Hold'}]);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:dest}),{type:'edit',project:next,description:'Transfer fight'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,dest);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current!.quickForge!.logic,logic);
  assert.throws(()=>place(new Map([[end.id,'gone']])),/existing destination/);
  assert.equal(JSON.stringify([mission,dest]),snapshot);
  const withPrize={...prepared,fight:{...prepared.fight!,rewards:[['source']]}};
  assert.throws(()=>placeTransferredFight(local,mission,withPrize,[5,2,0],90,new Map()),/pickup/);
  const bound=placeTransferredFight(local,mission,withPrize,[5,2,0],90,new Map(),new Map([['source','local']]));
  const rebound=readCampaignFight(bound.project.quickForge.logic!.rules[0])!;
  assert.deepEqual(rebound.rewards,[['local'],[]]);
});

it('copies fight rewards with shared dependency recovery or individual substitutions',async()=>{
  const {dest,mission,actor,gun,id,local}=campaignTransferFixture();
  const calls:string[]=[];
  const prizeDoc=structuredClone(mission.quickForge);
  const template=local.quickForge!.placements.find(p=>p.id==='local')!;
  const kit={...gun,id:'med',tagClass:'eqip',tagPath:'powerups/health',tagId:14,nativePath:'gs_assets_c/health'};
  for(const b of [gun,kit]){
    prizeDoc.placements.push({...template,id:b.id,tagPath:b.nativePath,tagClass:b.tagClass as 'weap'|'eqip',
      sourceProjectId:b.sourceProjectId,sourceSha256:b.sourceSha256,tagId:b.tagId,locked:true,position:[2,1,0]});
  }
  const ruleBefore=prizeDoc.logic!.rules[0];
  const prizeMission={...mission,nativeAssetImports:[actor,gun,kit],quickForge:addCampaignFight(prizeDoc,
    {...readCampaignFight(ruleBefore)!,rewards:[['rifle'],['med']]},ruleBefore)};
  const prizeSnapshot=JSON.stringify(prizeMission);
  const extract=async(_p:Project,asset:{class:string})=>{
    calls.push(asset.class);
    return {...(asset.class==='actv'?actor:asset.class==='weap'?gun:kit),id:'new'+asset.class,nativePath:'gs_assets_dest/'+asset.class};
  };
  calls.length=0;
  const longer={...prizeMission,quickForge:addCampaignFight(prizeDoc,{
    ...readCampaignFight(ruleBefore)!,destinationId:undefined,destinationObjective:undefined,additionalFirst:[],second:'scout',nextObjective:'Sweep',
    reinforcements:[{groups:['backup'],objective:'Hold'}],
    travel:[readCampaignFight(ruleBefore)!.travel![0],{id:ruleBefore.event.kind==='enter'?ruleBefore.event.triggerId:'',objective:'Regroup'}],
    rewards:[['rifle'],[],['med']],retrySeconds:[undefined,45,undefined]
  },ruleBefore)};
  const middle=await prepareSquadTransfer(dest,longer,'guards',false,false,extract,id,new Map(),
    {links:new Map(),stages:{from:1,through:2}});
  const route=placeTransferredFight(dest,longer,middle,[0,0,0],0,new Map()).project.quickForge!;
  const parsedRoute=readCampaignFight(route.logic!.rules[0])!;
  assert.deepEqual(combatStages(parsedRoute).map(s=>s.objective),['Sweep','Hold']);
  assert.equal(parsedRoute.retrySeconds![0],45);
  assert.equal(parsedRoute.travel![0]!.objective,'Regroup');
  assert.ok(route.logic!.triggers.some(t=>t.id===parsedRoute.travel![0]!.id));
  assert.equal(parsedRoute.rewards![1].length,1);
  const tailored=placeTransferredFight(dest,longer,middle,[0,0,0],0,new Map(),new Map(),undefined,{
    objectives:{0:'Secure the landing.',1:'Hold the ridge.'},directions:{0:'Reach the ridge.'},
    deadlines:{0:'',1:'60'},finish:true,nextLevel:'ridge'
  }).project.quickForge!;
  const editedRoute=readCampaignFight(tailored.logic!.rules[0])!;
  assert.deepEqual(combatStages(editedRoute).map(s=>s.objective),['Secure the landing.','Hold the ridge.']);
  assert.equal(editedRoute.retrySeconds?.[0],undefined);
  assert.equal(editedRoute.retrySeconds?.[1],60);
  assert.equal(editedRoute.travel?.[0]?.objective,'Reach the ridge.');
  assert.equal(editedRoute.nextLevel,'ridge');
  assert.equal(editedRoute.finish,true);
  assert.ok(tailored.placements.some(p=>p.id===editedRoute.rewards![1][0]));
  assert.equal(middle.fight?.retrySeconds?.[0],45);
  assert.equal(middle.fight?.travel?.[0]?.objective,'Regroup');
  for(const edits of [{directions:{0:' '}},{objectives:{1:'100%'}},{deadlines:{0:'1093'}},{deadlines:{1:'2.5'}}])
    assert.throws(()=>placeTransferredFight(dest,longer,middle,[0,0,0],0,new Map(),new Map(),undefined,edits),/objective|percent|whole seconds/);
  calls.length=0;
  const lastOnly=await prepareSquadTransfer(dest,prizeMission,'guards',false,false,extract,id,new Map(),
    {links:new Map(),stages:{from:1,through:1}});
  assert.deepEqual(calls,['actv','eqip']);
  assert.deepEqual(lastOnly.members.map(m=>m.name),['backup']);
  assert.equal(lastOnly.fight!.triggerId,readCampaignFight(ruleBefore)!.travel![0]!.id);
  assert.equal(lastOnly.fight!.objective,'Hold');
  const startHere=dest.quickForge!.logic!.triggers[0].id;
  const drop=(start?:string)=>placeTransferredFight(dest,prizeMission,lastOnly,[0,0,0],0,new Map(),new Map(),start).project.quickForge!;
  assert.equal(drop().logic!.triggers.length,3);
  assert.equal(drop('').logic!.triggers.length,2);
  assert.throws(()=>drop('gone'),/starting area/);
  const part=JSON.parse(JSON.stringify(drop(startHere))) as typeof prizeDoc;
  const stage=readCampaignFight(part.logic!.rules[0])!;
  assert.equal(stage.triggerId,startHere);
  assert.equal(stage.destinationObjective,'Return');
  assert.equal(stage.finish,false);
  assert.deepEqual(combatStages(stage),[{objective:'Hold',groups:['backup_copy1']}]);
  assert.equal(part.placements.find(p=>p.id===stage.rewards![0][0])?.tagPath,kit.tagPath);
  calls.length=0;
  const firstOnly=await prepareSquadTransfer(dest,prizeMission,'guards',false,false,extract,id,new Map(),
    {links:new Map(),stages:{from:0,through:0}});
  assert.deepEqual(calls,['actv','weap']);
  assert.equal(firstOnly.fight!.destinationId,undefined);
  assert.deepEqual(firstOnly.fight!.travel,[]);
  assert.equal(firstOnly.members.length,2);
  assert.throws(()=>planSquadTransfer(prizeMission,'guards',false,id,new Map(),{links:new Map(),stages:{from:1,through:0}}),/valid first/);
  calls.length=0;
  const changed=await prepareSquadTransfer(dest,prizeMission,'guards',false,false,extract,id,new Map(),{
    kit:{actors:['characters/elite'],weapons:['weapons/pistol']},
    links:new Map([['actv:'+actor.nativePath,'characters/elite'],['weap:'+gun.nativePath,'weapons/pistol']])
  });
  assert.deepEqual(calls,['weap','eqip']);
  const revised=placeTransferredFight(dest,prizeMission,changed,[5,2,0],90,new Map());
  const savedFight=JSON.parse(JSON.stringify(revised.project.quickForge)) as typeof prizeDoc;
  assert.deepEqual(savedFight.campaignEncounters!.map(e=>[e.actorPath,e.spawner?.weapon]),[
    ['characters/elite','weapons/pistol'],['characters/elite','weapons/pistol'],['characters/elite',undefined]]);
  const rifle=readCampaignFight(savedFight.logic!.rules[0])!.rewards![0][0];
  assert.equal(savedFight.placements.find(p=>p.id===rifle)?.tagPath,gun.tagPath);
  calls.length=0;
  const all=await prepareSquadTransfer(dest,prizeMission,'guards',false,false,extract,id);
  assert.deepEqual(calls,['actv','weap','eqip']);
  const moved=placeTransferredFight(dest,prizeMission,all,[5,2,0],90,new Map());
  const roundTrip=JSON.parse(JSON.stringify(moved.project)) as Project;
  const after=roundTrip.quickForge!;
  const rewards=readCampaignFight(after.logic!.rules[0])!.rewards!;
  for(const [i,b] of [gun,kit].entries()){
    const placed=after.placements.find(p=>p.id===rewards[i][0])!;
    assert.ok(placed.id!==b.id&&!placed.locked);
    assert.equal(placed.tagPath,b.tagPath);
    assert.deepEqual(placed.position,[4,4,0]);
    assert.ok(Math.abs(placed.rotation[2]-Math.PI/2)<1e-5);
  }
  assert.equal(JSON.stringify(prizeMission),prizeSnapshot);
  calls.length=0;
  const localLinks=new Map([['med','local']]);
  const mixed=await prepareSquadTransfer(local,prizeMission,'guards',false,false,extract,id,localLinks).catch(e=>String(e));
  assert.match(String(mixed),/different version/);
  assert.deepEqual(calls,[]);
  local.quickForge!.placements.find(p=>p.id==='local')!.tagPath='weapons/pistol';
  const mixedReady=await prepareSquadTransfer(local,prizeMission,'guards',false,false,extract,id,localLinks);
  assert.deepEqual(calls,['actv','weap']);
  const mixedDoc=placeTransferredFight(local,prizeMission,mixedReady,[5,2,0],90,new Map(),localLinks).project.quickForge;
  assert.deepEqual(readCampaignFight(mixedDoc.logic!.rules[0])!.rewards![1],['local']);
  assert.equal(mixedDoc.placements.length,local.quickForge!.placements.length+1);
  const loose=structuredClone(prizeMission);
  const medicine=loose.quickForge.placements.find(p=>p.id==='med')!;
  Object.assign(medicine,{tagPath:'powerups/health',tagId:null,sourceProjectId:null,sourceSha256:null});
  calls.length=0;
  const unconfirmed=await prepareSquadTransfer(dest,loose,'guards',false,false,extract,id).catch(String);
  assert.match(String(unconfirmed),/editing kit/);
  assert.deepEqual(calls,[]);
  const checkKit=(equipment:string[])=>planSquadTransfer(loose,'guards',false,id,new Map(),
    {links:new Map(),kit:{actors:[],weapons:['powerups/health'],equipment}});
  assert.deepEqual(checkKit([]).unmatched,['powerups/health.equipment']);
  assert.deepEqual(checkKit(['POWERUPS\\Health']).unmatched,[]);
  const confirmed=await prepareSquadTransfer(dest,loose,'guards',false,true,extract,id);
  assert.equal(confirmed.pending.find(p=>p.id==='med')!.tagPath,'powerups/health');
  assert.deepEqual(calls,['actv','weap']);
  medicine.publishedAssetId='published';
  calls.length=0;
  const shared=await prepareSquadTransfer(dest,loose,'guards',false,true,extract,id).catch(String);
  assert.match(String(shared),/shared item/);
  assert.deepEqual(calls,[]);
  const substitute=await prepareSquadTransfer(local,loose,'guards',false,false,extract,id,localLinks);
  assert.deepEqual(substitute.pending.map(p=>p.id),['rifle']);
  const historyWithRewards=historyReducer(historyReducer(initialHistory,{type:'load',project:dest}),{type:'edit',project:moved.project,description:'Import rewards'});
  const beforeRewards=historyReducer(historyWithRewards,{type:'undo'});
  assert.deepEqual(beforeRewards.current,dest);
  assert.deepEqual(historyReducer(beforeRewards,{type:'redo'}).current!.quickForge!.placements,after.placements);
});

it('transfers a mixed campaign squad with shared actor and weapon ownership in one edit',async()=>{
  const origin=project(),dest={...project(),id:'dest'};
  origin.quickForge!.gameMode=dest.quickForge!.gameMode='campaign';
  dest.quickForge!.runtimeId='haloCustomEdition';
  const actor={...binding,id:'enemy',tagClass:'actv',tagPath:'characters/grunt',nativePath:'gs_assets_a/grunt'};
  const gun={...binding,id:'rifle',tagId:12,tagClass:'weap',tagPath:'weapons/rifle',nativePath:'gs_assets_b/rifle'};
  origin.nativeAssetImports=[actor,gun];
  const squad:NativeEncounterAppend={name:'guards',actorPath:actor.nativePath,startActive:true,position:[0,0,0],
    spawner:{group:'a',health:2,weapon:gun.nativePath},patrol:{points:[{id:'watch',position:[1,0,0],facingRadians:0,weight:1,waitSeconds:[1,2]}]}};
  squad.combat=customizeCampaignCombat(squad);
  origin.quickForge!.campaignEncounters=[squad,{...squad,name:'scout',position:[0,2,0],patrol:undefined,combat:undefined}];
  const before=JSON.stringify(origin);
  const calls:string[]=[];
  const result=await prepareSquadTransfer(dest,origin,'scout',true,false,async(_p,asset)=>{
    calls.push(asset.class);
    return {...(asset.class==='actv'?actor:gun),id:'new'+asset.class,nativePath:'gs_assets_dest/'+asset.class};
  });
  assert.deepEqual(calls,['actv','weap']);
  const copies=copyCampaignSpawner([],'scout',[5,2,0],90,true,p=>p[0]<10,result.members);
  assert.equal(copies.length,2);
  assert.equal(copies[0].spawner!.group,copies[1].spawner!.group);
  assert.ok(copies[0].spawner!.group!=='a');
  assert.equal(copies[0].actorPath,'gs_assets_dest/actv');
  assert.equal(copies[0].spawner!.weapon,'gs_assets_dest/weap');
  assert.deepEqual(copies[0].starts![0].position,[7,2,0]);
  assert.deepEqual(copies[0].patrol!.points[0].position,[7,3,0]);
  assert.deepEqual(copies[0].combat!.points[0].position,[7,2,0]);
  const mapped=result.bindings.reduce(attachAssetImport,dest);
  const edited={...mapped,quickForge:{...mapped.quickForge!,campaignEncounters:copies}};
  const saved=JSON.parse(JSON.stringify(edited));
  assert.equal(saved.nativeAssetImports.length,2);
  assert.equal(saved.quickForge.campaignEncounters[0].actorPath,saved.nativeAssetImports[0].nativePath);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:dest}),{type:'edit',project:edited,description:'Import squad'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,dest);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current!.quickForge!.campaignEncounters,copies);
  assert.equal(JSON.stringify(origin),before);
  assert.throws(()=>copyCampaignSpawner(copies,'scout',[5,2,0],90,true,()=>true,result.members),/overlaps/);
  const localActor={...actor,id:'local',nativePath:'gs_assets_local/elite',tagId:42,tagPath:'characters/elite'};
  const local={...dest,nativeAssetImports:[localActor]};
  const damaged={...origin,nativeAssetImports:[gun]};
  const links=new Map([['actv:gs_assets_a/grunt',localActor.nativePath],['weap:gs_assets_b/rifle','weapons/pistol']]);
  const kit={actors:[],weapons:['weapons/pistol']};
  const rejectImport=async()=>{throw Error('Unexpected import');};
  const remap=await prepareSquadTransfer(local,damaged,'scout',true,false,rejectImport,undefined,new Map(),{links,kit});
  assert.equal(remap.bindings.length,0);
  assert.deepEqual(remap.members.map(m=>[m.actorPath,m.spawner?.weapon]),Array(2).fill([localActor.nativePath,'weapons/pistol']));
  assert.deepEqual(remap.members[0].patrol,squad.patrol);
  assert.deepEqual(remap.members[0].combat,squad.combat);
  for(const bad of ['gs_assets_missing/elite','weapons/pistol']){
    const invalid=new Map(links).set('actv:gs_assets_a/grunt',bad);
    const issue=await prepareSquadTransfer(local,damaged,'scout',true,true,rejectImport,undefined,new Map(),{links:invalid,kit}).catch(String);
    assert.match(String(issue),/Replacement unavailable/);
  }
  const partial=await prepareSquadTransfer(local,damaged,'scout',true,false,async()=>gun,undefined,new Map(),
    {links:new Map([['actv:gs_assets_a/grunt',localActor.nativePath]])});
  assert.equal(partial.members[0].actorPath,localActor.nativePath);
  assert.equal(partial.bindings.length,1);
  assert.equal(JSON.stringify(origin),before);
  origin.nativeAssetImports=[];
  assert.throws(()=>planSquadTransfer(origin,'scout',true),/Reimport/);
  squad.actorPath='characters/grunt';
  delete squad.spawner!.weapon;
  let error='';
  try{await prepareSquadTransfer(dest,origin,'guards',false,false);}catch(e){error=String(e);}
  assert.match(error,/editing kit/);
  assert.equal((await prepareSquadTransfer(dest,origin,'guards',false,true)).members.length,1);
});

it('keeps terrain paint through cross-map admission, material replacement, history and repeated paste',async()=>{
  const source=project(),dest={...project(),id:'other'};
  const tile=createBrush('terrain',[1,2,3],'sand');
  tile.heights![2]=.75;
  tile.terrainMaterials=Array.from({length:tile.steps**2},(_,i)=>['','grass','stone','grass'][i%4]);
  source.quickForge!.geometry=[tile];
  const shader={...binding,tagClass:'senv',tagPath:'levels/grass',nativePath:'gs_assets_src/grass'};
  source.nativeAssetImports=[shader];
  source.quickForge!.materials=[
    {id:'sand',name:'Sand',color:[1,1,0],shaderPath:null},
    {id:'grass',name:'Grass',color:[0,1,0],shaderPath:'GS_ASSETS_SRC\\Grass'},
    {id:'stone',name:'Stone',color:[.5,.5,.5],shaderPath:'levels/stone'}];
  dest.quickForge!.materials=[{id:'grass',name:'Marble',color:[1,1,1],shaderPath:null}];
  const before=JSON.stringify(source);
  copyForgeSelection(source,[tile.id]);
  const clip=readForgeSelection()!;
  assert.equal(clip.materials.length,3);
  assert.deepEqual(pasteMaterialOptions(dest,clip).filter(r=>r.required).map(r=>r.material.id),['stone']);
  let calls=0;
  const prepare=async()=>{calls++;return {...shader,id:'dest',nativePath:'gs_assets_dest/grass'};};
  const choices=new Map([['stone','grass']]);
  const prepared=await prepareForgePaste(dest,clip,prepare,choices);
  assert.equal(calls,1);
  const pasted=applyForgePaste(dest,prepared);
  const reopened=JSON.parse(JSON.stringify(pasted.project)) as Project;
  const map=reopened.quickForge!,copy=map.geometry[0];
  const grass=map.materials.find(m=>m.shaderPath==='gs_assets_dest/grass')!;
  assert.ok(grass.id!=='grass');
  assert.deepEqual(copy.heights,tile.heights);
  assert.deepEqual(copy.terrainMaterials,tile.terrainMaterials.map(id=>id==='grass'?grass.id:id==='stone'?'grass':''));
  assert.equal(copy.materialId,map.materials.find(m=>m.name==='Sand')!.id);
  assert.equal(JSON.stringify(source),before);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:dest}),{type:'edit',project:pasted.project,description:'Paste terrain'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,dest);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current!.quickForge!.geometry[0].terrainMaterials,copy.terrainMaterials);
  const same=await prepareForgePaste(source,clip,prepare);
  assert.equal(same.materials.length,0);
  assert.equal(same.reusedMaterials.length,3);
  assert.equal(calls,1);
  const again=await prepareForgePaste(reopened,clip,prepare,choices);
  assert.equal(again.materials.length,0);
  assert.equal(again.reusedMaterials.length,3);
  assert.equal(calls,1);
  const conflict={...dest,nativeAssetImports:[{...shader,id:'foreign',nativePath:'gs_assets_dest/grass',tagId:97}]};
  assert.throws(()=>applyForgePaste(conflict,prepared),/different shader/);
  const changed=structuredClone(dest);
  changed.quickForge!.materials[0].name='Changed';
  assert.throws(()=>applyForgePaste(changed,prepared),/material changed/);
  const missing=structuredClone(clip);
  missing.materials=missing.materials.filter(m=>m.id!=='grass');
  let issue='';
  try{await prepareForgePaste(dest,missing,prepare,choices);}catch(e){issue=String(e);}
  assert.match(issue,/missing its source material/);
  tile.terrainMaterials.pop();
  assert.throws(()=>copyForgeSelection(source,[tile.id]),/terrain grid/);
});

it('reuses a team base with independent flags, channels and dedicated starts',async()=>{
  const input=project(),doc=input.quickForge!;
  const object=doc.placements[0];
  const mixed=planTeamCopy([],[
    {type:'placement',value:{...object,tagClass:'vehi',team:0}},
    {type:'placement',value:{...object,tagClass:'itmc',team:1}},
    {type:'placement',value:{...object,tagClass:'weap',team:-1}},
    {type:'placement',value:{...object,tagClass:'scen',team:0}},
    {type:'objective',value:makeFourPointHill([2,0,0],1)[0]},
    ...makeTeleporterPair([0,0,0],[3,0,0],0).map(value=>({type:'objective' as const,value})),
  ],{swap:true});
  assert.deepEqual(mixed.nodes.map(n=>'team' in n.value?n.value.team:null),[1,0,-1,0,1,0,0]);
  doc.gameMode='ctf';doc.placements=[];
  doc.materials=[{id:'floor',name:'Floor',shaderPath:'metal',color:[1,1,1]}];
  doc.workshop={schemaVersion:1,brushes:[boxBrush('base','space',[-5,-5,0],[5,5,4],'floor')],portals:[]};
  const red=placeCtfBase(doc,0,[0,0,0]);
  const source=red.document;
  source.objectives[0].name='North tower';
  const channel=makeTeleporterPair([-2,0,0],[2,0,0],0);
  source.objectives.push(...channel);
  const ids=[...red.ids,...channel.map(o=>o.id)];
  const map={...input,quickForge:source};
  const before=JSON.stringify(map);
  const move=transformWorkshopSet(source.workshop!,{anchorId:'base',volumes:[],portals:[]},{kind:'move',offset:[20,0,0],degrees:180,percent:100});
  assert.throws(()=>copyWorkshopSet(source,move,ids),/two flags/);
  const both=copyWorkshopSet(source,move,ids,undefined,false,{swap:true});
  assert.deepEqual(both.objectives.filter(o=>o.kind==='ctfFlag').map(o=>o.team),[0,1]);
  assert.equal(classicModeChecklist(both).find(s=>s.mode==='ctf')!.ready,true);
  assert.deepEqual(teleporterLinks(both.objectives).map(l=>l.channel),[0,1]);
  assert.ok(both.spawns.slice(4).every(s=>s.team===1&&s.name.startsWith('Blue CTF start')));
  assert.throws(()=>duplicateForgeNodes(source,ids),/one flag/);
  copyForgeSelection(map,ids);
  const clip=readForgeSelection()!;
  const dest={...map,id:'other',quickForge:structuredClone(source)};
  await expect(prepareForgePaste(dest,clip)).rejects.toThrow(/two flags/);
  const prepared=await prepareForgePaste(dest,clip,undefined,undefined,undefined,true,{swap:true});
  const pasted=applyForgePaste(dest,prepared);
  assert.equal(pasted.ids.length,7);
  assert.equal(pasted.project.quickForge!.objectives[3].team,1);
  const saved=saveVolumePrefab(source,'base');
  saved.items=saveVolumeItems(map,ids,false);
  const options={tunnel:tunnelDefaults,prefabs:[saved],prefabHeading:180};
  const items={assets:new Map<string,string>(),wire:false,teams:{swap:true}};
  const placed=await prepareSavedVolume(dest,saved,[20,0,0],'floor',options,items);
  assert.equal(placed.itemIds.length,7);
  assert.equal(placed.document.objectives[3].team,1);
  assert.equal(placed.document.objectives[3].name,'North tower copy');
  assert.deepEqual(placed.document.objectives[3].position,[20,0,.1]);
  assert.deepEqual(placed.document.spawns.map(s=>s.team),[0,0,0,0,1,1,1,1]);
  const restore=JSON.parse(JSON.stringify(placed.document)) as typeof source;
  const extra=await prepareSavedVolume({...dest,quickForge:restore},saved,[40,0,0],'floor',options,{...items,teams:{swap:true,omitFlags:true}});
  assert.equal(extra.itemIds.length,6);
  assert.equal(extra.document.objectives.filter(o=>o.kind==='ctfFlag').length,2);
  assert.ok(extra.document.spawns.slice(-4).every(s=>s.team===1));
  assert.equal(JSON.stringify(map),before);
  assert.deepEqual(readForgeSelection(),clip);
});

it('aims a pasted CTF formation at its opponent, retries invalid floors and keeps omissions flag-free',async()=>{
  const input=project(),doc=input.quickForge!;
  doc.gameMode='ctf';
  doc.workshop={schemaVersion:1,brushes:[boxBrush('arena','space',[-12,-9,0],[12,9,4],'floor')],portals:[]};
  const red=placeCtfBase(doc,0,[-5,0,0]);
  const map={...input,quickForge:red.document};
  copyForgeSelection(map,red.ids);
  const clip=readForgeSelection()!,anchor=copiedCtfAnchor(clip.nodes)!;
  const prepared=await prepareForgePaste(map,clip,undefined,undefined,undefined,true,{swap:true});
  const place=(p:[number,number,number])=>positionCtfCopy(red.document,anchor,prepared.nodes,p);
  const before=JSON.stringify(prepared.nodes);
  assert.throws(()=>place([-4,0,0]),/apart|closer|flat/);
  assert.throws(()=>place([11.8,0,0]),/flat/);
  const nodes=place([5,0,0]);
  const pasted=applyForgePaste(map,{...prepared,nodes},[0,0,0]).project.quickForge!;
  assert.deepEqual(pasted.objectives[1].position,[5,0,.1]);
  assert.equal(pasted.objectives[1].team,1);
  for(const [i,start] of pasted.spawns.slice(4).entries()){
    assert.equal(start.team,1);
    assert.ok(Math.cos(start.facing)<-.99);
    assert.ok(Math.abs(start.position[0]+pasted.spawns[i].position[0])<.0001);
    assert.ok(Math.abs(start.position[1]+pasted.spawns[i].position[1])<.0001);
  }
  assert.equal(JSON.stringify(prepared.nodes),before);
  assert.equal(red.document.spawns.length,4);
  const extra=await prepareForgePaste(map,clip,undefined,undefined,undefined,true,{omitFlags:true});
  const more=positionCtfCopy(red.document,anchor,extra.nodes,[-5,5,0]);
  const result=applyForgePaste(map,{...extra,nodes:more},[0,0,0]).project.quickForge!;
  assert.equal(result.objectives.length,1);
  assert.equal(result.spawns.length,8);
  assert.ok(result.spawns.every(s=>s.team===0));
});

it('places paired CTF bases and keeps team starts and ordered objectives editable',()=>{
  const input=project(),doc=input.quickForge!;
  doc.gameMode='ctf';
  doc.workshop={schemaVersion:1,brushes:[boxBrush('arena','space',[-10,-6,0],[10,6,4],'floor')],portals:[]};
  const before=JSON.stringify(doc);
  const red=placeCtfBase(doc,0,[-5,0,0]);
  const blue=placeCtfBase(red.document,1,[5,0,0]);
  assert.equal(red.ids.length,5);
  const both=blue.document;
  assert.equal(both.spawns.length,8);
  assert.equal(both.objectives.length,2);
  assert.equal(classicModeChecklist(both).find(s=>s.mode==='ctf')!.ready,true);
  assert.deepEqual(auditClassicNetgame(both).filter(i=>i.code.includes('CTF')),[]);
  const expanded=placeCtfBase(both,1,undefined,2);
  assert.equal(expanded.ids.length,2);
  assert.deepEqual(expanded.document.objectives,both.objectives);
  assert.deepEqual(expanded.document.spawns.slice(0,8),both.spawns);
  for(const start of expanded.document.spawns){
    assert.deepEqual(start.gameModes,['ctf']);
    assert.equal(start.team,start.position[0]<0?0:1);
    for(const other of expanded.document.spawns)if(other!==start)
      assert.ok(Math.hypot(...start.position.map((n,i)=>n-other.position[i]))>=1);
  }
  assert.throws(()=>placeCtfBase(doc,0,[0,0,1]),/flat floor/);
  assert.throws(()=>placeCtfBase(doc,0,[1,2,0]),/clear/);
  assert.throws(()=>placeCtfBase(red.document,0,[4,2,0]),/already/);
  assert.throws(()=>placeCtfBase(red.document,1,[-3,0,0]),/apart/);
  assert.throws(()=>placeCtfBase({...doc,gameMode:'campaign'},0,[0,0,0]),/multiplayer/);
  assert.equal(JSON.stringify(doc),before);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:input}),{type:'edit',project:{...input,quickForge:red.document},description:'Place Red base'});
  const undo=historyReducer(history,{type:'undo'});
  assert.deepEqual(undo.current,input);
  assert.deepEqual(historyReducer(undo,{type:'redo'}).current,history.current);
  const room=createBrush('room',[0,0,3],'floor');
  room.position=[0,0,3];room.dimensions=[16,20,6];
  const wall=createBrush('wall',[0,0,1],'floor');
  wall.position=[0,0,1];wall.rotation=[0,0,Math.PI/4];
  const classic={...doc,workshop:undefined,geometry:[room,wall]};
  assert.throws(()=>placeCtfBase(classic,0,[0,0,0]),/clear/);
  assert.equal(placeCtfBase(classic,1,[5,0,0]).ids.length,5);
  const course={...both,objectives:[...both.objectives,...[0,1,2].map(sequence=>({...both.objectives[0],id:'race'+sequence,kind:'raceCheckpoint' as const,sequence}))]};
  const shortened=removeForgeNodes(course,['race1']);
  assert.deepEqual(shortened.objectives.map(netgameUsageId),[0,1,0,1]);
  course.objectives[4].locked=true;
  assert.throws(()=>removeForgeNodes(course,['race1']),/Unlock/);
  assert.equal(course.objectives.length,5);
});

it('isolates copied links and hills and keeps a reversible native marker order',async()=>{
  const source=project(),dest=project();
  dest.id='destination';
  const doc=source.quickForge!,target=dest.quickForge!;
  const pair=makeTeleporterPair([0,0,0],[5,0,0],0);
  const other=makeTeleporterPair([0,3,0],[5,3,0],1);
  const hill=makeFourPointHill([8,8,0],0);
  const race=pair.map((o,i)=>({...o,id:'race'+i,kind:'raceCheckpoint' as const,sequence:i}));
  const balls=pair.map((o,i)=>({...o,id:'ball'+i,kind:'oddball' as const,team:i}));
  doc.objectives=[...pair,...other,...hill,...race.reverse(),...balls.reverse()];
  target.objectives=[...makeTeleporterPair([-5,0,0],[-8,0,0],0),...makeFourPointHill([-6,-6,0],0),
    {...race[1],id:'oldRace'},{...balls[1],id:'oldBall'}];
  const before=JSON.stringify([source,dest]);
  copyForgeSelection(source,doc.objectives.map(o=>o.id));
  const prepared=await prepareForgePaste(dest,readForgeSelection()!);
  const pasted=applyForgePaste(dest,prepared);
  const markers=pasted.project.quickForge!.objectives;
  const added=markers.slice(target.objectives.length);
  assert.deepEqual(teleporterLinks(markers).map(link=>link.channel),[0,2,1]);
  assert.equal(linkedMarkers(markers,added[0]).length,2);
  assert.equal(linkedMarkers(markers,added[4]).length,4);
  assert.deepEqual(added.map(netgameUsageId),[2,2,1,1,1,1,1,1,2,1,2,1]);
  assert.match(added[0].name,/^Teleporter channel 2 /);
  assert.match(added[4].name,/^Hill 1 corner /);
  const again=duplicateForgeNodes(doc,pair.map(o=>o.id));
  assert.deepEqual(teleporterLinks(again.document.objectives).map(link=>link.channel),[0,1,2]);
  assert.equal(duplicateForgeNodes(doc,[pair[0].id]).document.objectives.at(-1)!.team,0);
  assert.equal(JSON.stringify([source,dest]),before);
  const full={...doc,objectives:Array.from({length:16},(_,i)=>makeTeleporterPair([0,i,0],[5,i,0],i)).flat()};
  assert.throws(()=>duplicateForgeNodes(full,full.objectives.slice(0,2).map(o=>o.id)),/16 teleporter channels/);
  assert.equal(full.objectives.length,32);
  const single={...doc,objectives:[hill[0]]};
  assert.deepEqual(duplicateForgeNodes(single,[hill[0].id]).document.objectives.map(netgameUsageId),[0,1]);
  const moved=orderGameMarkers(doc,race[0],0);
  assert.deepEqual(moved.objectives.slice(-4).map(netgameUsageId),[0,1,1,0]);
  const broken={...doc,objectives:balls.map(o=>({...o,team:7}))};
  assert.deepEqual(orderGameMarkers(broken,broken.objectives[0]).objectives.map(netgameUsageId),[0,1]);
  broken.objectives[1].locked=true;
  assert.throws(()=>orderGameMarkers(broken,broken.objectives[0]),/Unlock/);
  assert.deepEqual(broken.objectives.map(netgameUsageId),[7,7]);
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:source}),{type:'edit',project:{...source,quickForge:moved},description:'Reorder'});
  const undo=historyReducer(history,{type:'undo'});
  assert.deepEqual(undo.current,source);
  assert.deepEqual(historyReducer(undo,{type:'redo'}).current,history.current);
});

it('saves and places a populated Workshop room without overwriting the clipboard',async()=>{
  const from=project(),door=from.quickForge!.placements[0];
  Object.assign(door,{id:'door',name:'Door',tagClass:'mach',tagPath:'devices/door'});
  from.quickForge!.placements.push({...door,id:'button',name:'Button',tagClass:'ctrl',tagPath:'devices/switch',tagId:8});
  const gate=addLogicTrigger(from.quickForge!,[1,2,1]);
  const linked=setDevicePositionControl(gate.document,'door','button');
  from.quickForge=connectDoor(linked,gate.id,'door');
  const logic=from.quickForge.logic!;
  logic.triggers[0].nativeName='source_area';
  const machine=logic.devices.find(d=>d.placementId==='door')!;
  machine.nativeName='source_door';
  machine.initialPosition=.25;
  const rule=logic.rules[0];
  rule.condition={targetId:'button',atLeast:.5};
  rule.actions.unshift({kind:'delay',seconds:2});
  rule.actions.push({kind:'devicePower',targetId:'button',value:0});
  const target={...project(),id:'destination'};

  const hall=boxBrush('hall','space',[-4,-4,0],[4,4,4],'floor');
  const src=from.quickForge!;
  src.workshop={schemaVersion:1,brushes:[hall],portals:[]};
  src.materials=[{id:'floor',name:'Floor',shaderPath:'metal',color:[1,1,1]}];
  src.placements[1].position=[2,1,0];
  src.spawns=[{id:'start',name:'Start',position:[-1,0,.1],facing:0,team:0,gameModes:['slayer'],visible:true,locked:false}];
  src.objectives=[{id:'race',name:'Marker',position:[1,0,0],facing:0,team:0,sequence:1,kind:'raceCheckpoint',visible:true,locked:false}];
  const dest=target.quickForge!;
  dest.workshop={schemaVersion:1,brushes:[],portals:[]};
  dest.materials=structuredClone(src.materials);
  copyForgeSelection(target,['boulder']);
  const clip=readForgeSelection();
  const snapshot=JSON.stringify([from,target]);
  const saved=saveVolumePrefab(src,'hall');
  saved.items=saveVolumeItems(from,['door','button',gate.id,'start','race'],true);
  assert.deepEqual(readForgeSelection(),clip);
  const prefab=JSON.parse(JSON.stringify(saved)) as typeof saved;
  const options={tunnel:tunnelDefaults,prefabs:[prefab],prefabHeading:90};
  const items={assets:new Map<string,string>(),wire:true};
  let calls=0;
  const extract=async(_p:Project,asset:{tagId:number;class:string;path:string})=>{
    calls++;
    return {...binding,id:'import-'+asset.tagId,tagId:asset.tagId,tagClass:asset.class,tagPath:asset.path,nativePath:'gs_assets_dest/'+asset.path};
  };
  const drop=await prepareSavedVolume(target,prefab,[10,4,2],'floor',options,items,extract);
  assert.equal(calls,2);
  const doc=drop.document;
  const placed=doc.placements[1];
  assert.deepEqual(new Set(drop.itemIds),new Set([placed.id,doc.placements[2].id,doc.spawns[0].id,doc.objectives[0].id,doc.logic!.triggers[0].id]));
  assert.deepEqual(placed.position,[8,5,2]);
  assert.deepEqual(doc.placements[2].position,[9,6,2]);
  assert.deepEqual(doc.spawns[0].position,[10,3,2.1]);
  assert.deepEqual(doc.objectives[0].position,[10,5,2]);
  assert.ok(Math.abs(doc.spawns[0].facing-Math.PI/2)<1e-6);
  assert.deepEqual(doc.logic!.triggers[0].position,[8,5,3]);
  assert.deepEqual(doc.logic!.rules[0].event,{kind:'enter',triggerId:doc.logic!.triggers[0].id});
  assert.deepEqual(doc.logic!.rules[0].actions[1],{kind:'devicePosition',targetId:placed.id,value:1});
  assert.equal(doc.logic!.devices.find(d=>d.placementId===placed.id)!.positionControlId,doc.placements[2].id);
  const result={...drop.bindings.reduce(attachAssetImport,target),quickForge:doc};
  const history=historyReducer(historyReducer(initialHistory,{type:'load',project:target}),{type:'edit',project:result,description:'Place saved set'});
  const undone=historyReducer(history,{type:'undo'});
  assert.deepEqual(undone.current,target);
  assert.deepEqual(historyReducer(undone,{type:'redo'}).current,history.current);
  const empty=await prepareSavedVolume(target,prefab,[10,4,2],'floor',options,undefined,extract);
  assert.equal(calls,2);
  assert.deepEqual(empty.itemIds,[]);
  assert.equal(empty.document.workshop!.brushes.length,1);
  assert.equal(empty.document.placements.length,1);
  assert.equal(JSON.stringify([from,target]),snapshot);
  assert.deepEqual(prefab,saved);
});

it('recovers missing saved surfaces and full palettes without losing the populated drop',async()=>{
  const from=project(),src=from.quickForge!;
  const room=boxBrush('store','space',[-3,-3,0],[3,3,4],'a');
  room.faces[0].materialId='b';
  room.faces[1].materialId='c';
  src.workshop={schemaVersion:1,brushes:[room],portals:[]};
  const shader={...binding,id:'wall-shader',tagClass:'senv',tagPath:'walls/stone',nativePath:'gs_assets_map/stone'};
  src.materials=[
    {id:'a',name:'Stone',shaderPath:shader.nativePath,color:[1,1,1]},
    {id:'b',name:'Stone trim',shaderPath:'GS_ASSETS_MAP\\stone',color:[1,1,1]},
    {id:'c',name:'Floor',shaderPath:'gs_assets_other/gone',color:[1,1,1]},
  ];
  const start=placeCtfBase(src,0,[0,0,0]);
  from.quickForge=start.document;
  const prefab=saveVolumePrefab(src,'store',[],[],[shader]);
  prefab.items=saveVolumeItems(from,start.ids,false);
  const target=project();
  target.id='target';
  target.nativeAssetImports=[shader,{...shader,id:'other',tagId:777,nativePath:'gs_assets_other/gone'}];
  const doc=target.quickForge!;
  doc.workshop={schemaVersion:1,brushes:[],portals:[]};
  doc.materials=[{id:'dark',name:'Basalt',shaderPath:'dark',color:[0,0,0]},
    {id:'light',name:'Ice',shaderPath:'ice',color:[1,1,1]}];
  const before=JSON.stringify([from,target,prefab]);
  const choices=new Map<string,string>();
  const options={tunnel:tunnelDefaults,prefabs:[prefab],prefabHeading:90,replacements:{prefabId:prefab.id,materials:choices}};
  const items={assets:new Map<string,string>(),wire:false,teams:{swap:true}};
  let calls=0;
  const offline=async()=>{calls++;throw Error('Filesystem error: The system cannot find the path specified. (os error 3)');};
  const place=()=>prepareSavedVolume(target,prefab,[11,8,2],'dark',options,items,offline);
  const recover=async(ids:string[])=>{
    let problem:unknown;
    try{await place();}catch(error){problem=error;}
    assert.ok(problem instanceof SavedSurfaceError);
    assert.deepEqual((problem as SavedSurfaceError).ids,ids);
    if(calls){
      assert.match(problem.message,/walls\/stone/);
      expect(problem.message).not.toMatch(/os error|Filesystem/);
    }
  };
  await recover(['c']);
  assert.equal(calls,0);
  choices.set('c','light');
  await recover(['a','b']);
  assert.equal(calls,1);
  choices.set('a','dark');choices.set('b','light');
  const result=await place();
  assert.equal(calls,1);
  assert.equal(result.bindings.length,0);
  assert.deepEqual(result.document.workshop!.brushes[0].faces.map(f=>f.materialId),['light','light','dark','dark','dark','dark']);
  assert.equal(result.document.objectives[0].team,1);
  assert.deepEqual(result.document.objectives[0].position,[11,8,2.1]);
  assert.equal(result.document.spawns.length,4);
  const recovered=await prepareVolumeMaterials(target,prefab,async()=>{calls++;return shader;},new Map([['c','light']]));
  assert.equal(calls,2);
  assert.equal(recovered.bindings.length,1);
  assert.equal(JSON.stringify([from,target,prefab]),before);
  const full=project(),dest=full.quickForge!;
  dest.workshop={schemaVersion:1,brushes:[],portals:[]};
  dest.materials=Array.from({length:64},(_,i)=>({id:'m'+i,name:'Surface '+i,shaderPath:'surface'+i,color:[1,1,1] as [number,number,number]}));
  const extra=saveVolumePrefab(src,'store');
  extra.materials.forEach(m=>{m.shaderPath='surface0';});
  extra.materials[0].shaderPath='extra';
  const setup={tunnel:tunnelDefaults,prefabs:[extra]};
  let limit:unknown;
  try{await prepareSavedVolume(full,extra,[0,0,0],'m0',setup);}catch(error){limit=error;}
  assert.ok(limit instanceof SavedSurfaceError);
  assert.equal((limit as SavedSurfaceError).canRetry,false);
  assert.deepEqual((limit as SavedSurfaceError).ids,['a']);
  const fit=await prepareSavedVolume(full,extra,[0,0,0],'m0',{...setup,replacements:{prefabId:extra.id,materials:new Map([['a','m63']])}});
  assert.equal(fit.document.materials.length,64);
  assert.equal(fit.document.workshop!.brushes[0].faces[3].materialId,'m63');
  assert.equal(dest.workshop!.brushes.length,0);
});

it('substitutes exact destination materials before staging and protects original and portal surfaces',async()=>{
  const src=project(), target=project();
  const shader={...binding,tagClass:'senv',nativePath:'gs_assets_old/stone',tagPath:'walls/stone'};
  const doc=src.quickForge!,dest=target.quickForge!;
  const wall=boxBrush('hall','space',[-4,-4,0],[4,4,4],'stone');
  wall.faces[0].materialId='floor';
  doc.workshop={schemaVersion:1,brushes:[wall],portals:[]};
  doc.materials=[{id:'stone',name:'Stone',shaderPath:'GS_ASSETS_OLD\\stone',color:[1,1,1]},
    {id:'floor',name:'Floor',shaderPath:'gs_assets_old/missing',color:[1,0,0]}];
  const original=addWorkshopPortal(doc,workshopPortalSection(wall,'face-3',.5),{brushId:'hall',faceId:'face-3',fraction:.5});
  const portal=original.workshop!.portals[0];
  const prefab=saveVolumePrefab(original,'hall',[],[portal.id],[shader]);
  const saved=JSON.stringify(prefab);
  dest.workshop={schemaVersion:1,brushes:[],portals:[]};
  dest.materials=[{id:'a',name:'Metal',shaderPath:'metal',color:[1,1,1]},
    {id:'b',name:'Metal blue',shaderPath:'metal',color:[0,0,1]}];
  target.nativeAssetImports=[{...shader,tagId:42,id:'other'}];
  const before=JSON.stringify(target);
  const choices=new Map([['floor','b']]);
  let calls=0;
  const prepare=async()=>{calls++;return {...shader,id:'new',nativePath:'gs_assets_new/stone'};};
  const prepared=await prepareVolumeMaterials(target,prefab,prepare,choices);
  assert.equal(calls,1);
  assert.equal(prepared.bindings.length,1);
  const drop=placeLibrarySection(dest,'prefab:'+prefab.id,[8,0,0],'a',{tunnel:tunnelDefaults,prefabs:[prepared.prefab],
    replacements:{prefabId:prefab.id,materials:choices}}).document;
  const placed=JSON.parse(JSON.stringify(drop)) as typeof dest;
  const faces=placed.workshop!.brushes[0].faces;
  assert.equal(faces[0].materialId,'b');
  assert.equal(placed.materials.find(m=>m.id===faces[1].materialId)?.shaderPath,'gs_assets_new/stone');
  assert.equal(placed.materials.find(m=>m.id===placed.workshop!.portals[0].materialId)?.name,'+exactportal');
  const failure=async(task:Promise<unknown>,pattern:RegExp)=>{
    let message='';
    try{await task;}catch(e){message=String(e);}
    assert.match(message,pattern);
  };
  await failure(prepareVolumeMaterials(target,prefab,async()=>shader,choices),/different shader/);
  await failure(prepareVolumeMaterials(target,prefab,prepare,new Map([[portal.materialId,'b']])),/special/);
  await failure(prepareVolumeMaterials(target,prefab,prepare,new Map([['floor','gone']])),/changed/);
  const floor={...shader,id:'floor-source',tagId:15,tagPath:'floor',nativePath:'gs_assets_old/missing'};
  await failure(prepareVolumeMaterials(target,{...prefab,shaderSources:[shader,floor]},async(_project,item)=>({
    ...(item.tagId===15?floor:shader),id:'local-'+item.tagId,nativePath:'gs_assets_new/shared'
  })),/different shader/);
  choices.set('stone','a');
  const replaced=await prepareVolumeMaterials(target,prefab,prepare,choices);
  assert.equal(replaced.bindings.length,0);
  assert.equal(calls,1);
  assert.equal(JSON.stringify(target),before);
  assert.equal(JSON.stringify(prefab),saved);
});

it('admits a foreign set shader once and refuses missing or mismatched sources before placing anything',async()=>{
  const source={...binding,tagClass:'senv',nativePath:'gs_assets_source/metal',tagPath:'metal'};
  const material={id:'m',name:'metal',color:[0,0,0],shaderPath:source.nativePath};
  const prefab={materials:[material,{...material,id:'n'}],shaderSources:[source]} as unknown as import('./bspWorkshop').VolumePrefab;
  const target=project(), before=structuredClone(target);
  const local={...source,id:'destination',nativePath:'gs_assets_destination/metal'};
  const prepare=vi.fn(async()=>local);
  const result=await prepareVolumeMaterials(target,prefab,prepare);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(result.bindings).toEqual([local]);
  expect(result.prefab.materials.map(m=>m.shaderPath)).toEqual([local.nativePath,local.nativePath]);
  expect(material.shaderPath).toBe(source.nativePath);
  await expect(prepareVolumeMaterials(target,{...prefab,shaderSources:[]},prepare)).rejects.toThrow(/original map/);
  await expect(prepareVolumeMaterials(target,prefab,async()=>({...local,tagId:111}))).rejects.toThrow(/identity/);
  expect(target).toEqual(before);
});
