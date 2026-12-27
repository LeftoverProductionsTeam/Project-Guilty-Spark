import {pickupModeFilter,spawnModeFilters,validSpawnForMode,auditClassicNetgame,conquestMarker,conquestReview,makeFourPointHill} from './haloGametypeScenario';
import {defaultNativePlayerProfile} from './firefight';
import { assert, expect, it } from 'vitest';
import {
  setNativeLogicName,
  setConquest,
  setDevicePositionControl,
  setNativeTransportSignals,
  transportSignalNames,
  addLogicTrigger, addLogicSequence, duplicateLogicSequence,
  addHandwrittenSource,
  centerDoorTrigger,
  connectDoor,
  connectVehicleCrew, crewSeatReview, passengerSeatIssue, removeLogicReferences,
  referencesLogicTarget, reservedSequenceTargets, sequenceTextIssue, sequenceVariables, renameSequenceWriter, variableSequenceIssue, campaignSequenceIssue, eligibleCrew,
  type LogicRule, type LogicAction, removeSequenceStep, checkpointAfterFight, campaignPickups, joinCampaignFights, addCampaignFight, readCampaignFight, moveCombatStage,
  type CampaignFight, changeFightCount, fightPopulation,
  copyDeviceBehavior,
  extractionLayout,
} from './nativeLogic';
import {
  duplicateForgeNodes,
  appendForgeNodes,
  forgeGeometryKey,
  forgeNodes,
  removeForgeNodes,
  transformForgeNode,
} from './forge';
import { mergeForge } from './forgeSession';
import { historyReducer, initialHistory } from './editor';
import type { Project } from './types';
import type { QuickForgeDocument } from './forge';
const base: QuickForgeDocument = {
  schemaVersion: 1,
  name: 'Native events',
  template: 'customBlank',
  runtimeId: 'mccSteam',
  gameMode: 'slayer',
  skyPath: null,
  buildQuality: 'draft',
  materials: [],
  geometry: [],
  spawns: [],
  objectives: [],
  placements: [
    {
      id: 'door',
      name: 'Door',
      tagClass: 'mach',
      tagPath: 'levels/a10/devices/doors/door small/door small',
      tagId: 7,
      sourceProjectId: 'source',
      sourceSha256: 'a'.repeat(64),
      position: [14, 0, 0],
      rotation: [0, 0, 0],
      team: 0,
      respawnSeconds: 0,
      visible: true,
      locked: false,
    },
  ],
};
function level() {
  const added = addLogicTrigger(base, [11, 0, 1.5]);
  return connectDoor(added.document, added.id, 'door');
}
it('links a native switch to a machine without mutating the prior project',()=>{
  const initial:QuickForgeDocument={...base,placements:[{...base.placements[0]},
    {...base.placements[0],id:'switch',tagClass:'ctrl',name:'Hall switch'}]};
  const linked=setDevicePositionControl(initial,'door','switch');
  expect(initial.logic).toBeUndefined();
  expect(linked.logic?.devices).toMatchObject([
    {placementId:'switch',initialPosition:0,powered:true},
    {placementId:'door',positionControlId:'switch',initialPosition:0,powered:true},
  ]);
  expect(setDevicePositionControl(linked,'door','switch')).toBe(linked);
  const reopened=JSON.parse(JSON.stringify(linked)) as QuickForgeDocument;
  expect(reopened.logic?.devices.find(device=>device.placementId==='door')?.positionControlId).toBe('switch');
  const disconnected=setDevicePositionControl(reopened,'door','');
  expect(disconnected.logic?.devices.find(device=>device.placementId==='door')?.positionControlId).toBeUndefined();
  const removed=removeForgeNodes(linked,['switch']);
  expect(removed.logic?.devices).toMatchObject([{placementId:'door'}]);
  expect(removed.logic?.devices[0].positionControlId).toBeUndefined();
  expect(()=>setDevicePositionControl(initial,'door','door')).toThrow(/non-Extraction control/);
});

it('makes simple door entry repeatable and explicitly centers a return-accessible trigger', () => {
  const d = level(),
    id = d.logic!.triggers[0].id;
  expect(d.logic!.rules[0].once).toBe(false);
  const fitted = centerDoorTrigger(d, id, 'door');
  expect(fitted.logic!.triggers[0]).toMatchObject({ id, position: [14, 0, 1.5], dimensions: [6, 3, 3] });
  expect(fitted.logic!.rules).toEqual(d.logic!.rules);
  expect(d.logic!.triggers[0].position).toEqual([11, 0, 1.5]);
  d.logic!.triggers[0].locked = true;
  expect(() => centerDoorTrigger(d, id, 'door')).toThrow(/Unlock/);
});
function project(doc: QuickForgeDocument): Project {
  return {
    schemaVersion: 1,
    id: 'local',
    title: 'Logic',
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
    quickForge: doc,
  };
}
it('binds a trigger to the placed native device, preserves source identity and reuses geometry', () => {
  const d = level();
  expect(base.logic).toBeUndefined();
  expect(d.logic?.devices).toEqual([{ placementId: 'door', initialPosition: 0, powered: true }]);
  expect(d.placements).toEqual(base.placements);
  expect(forgeGeometryKey(d)).toBe(forgeGeometryKey(base));
  expect(d.logic?.rules[0].event.kind).toBe('enter');
  expect(() => connectDoor(d, 'missing', 'door')).toThrow();
  const bad = structuredClone(d);
  bad.placements[0].tagClass = 'scen';
  expect(() => connectDoor(bad, bad.logic!.triggers[0].id, 'door')).toThrow();
});
it('undo restores deletion and all dependent logic in one document transaction', () => {
  const d = level(),
    deleted = removeForgeNodes(d, ['door']);
  expect(deleted.logic?.rules).toHaveLength(0);
  expect(deleted.logic?.devices).toHaveLength(0);
  expect(deleted.logic?.triggers).toHaveLength(1);
  let h = historyReducer(initialHistory, { type: 'load', project: project(d) });
  h = historyReducer(h, {
    type: 'edit',
    project: project(deleted),
    description: 'Delete door and connections',
  });
  h = historyReducer(h, { type: 'undo' });
  expect(h.current?.quickForge).toEqual(d);
  h = historyReducer(h, { type: 'redo' });
  expect(h.current?.quickForge).toEqual(deleted);
});
it('duplicates only trigger geometry with a new identity and requires explicit new bindings', () => {
  const d = level(),
    trigger = forgeNodes(d).find((n) => n.type === 'trigger')!;
  const copied = appendForgeNodes(d, [trigger], [0, 4, 0]);
  expect(copied.ids[0]).not.toBe(trigger.value.id);
  expect(copied.document.logic?.triggers).toHaveLength(2);
  expect(copied.document.logic?.rules).toEqual(d.logic?.rules);
  expect(copied.document.logic?.triggers[1].position).toEqual([11, 4, 1.5]);
  expect(() => transformForgeNode(trigger, [0, 0, 1], [0.1, 0, 0])).toThrow(/yaw/);
  expect(() => transformForgeNode(trigger, [1600, 0, 1], [0, 0, 0])).toThrow();
  expect(() => transformForgeNode(trigger, [0, 0, 1], [0, 0, 0], [100, 1, 1])).toThrow(/128/);
});
it('preserves locked trigger rules and merges or rejects graphs without overwriting the peer draft', () => {
  const d = level();
  d.logic!.triggers[0].locked = true;
  expect(removeForgeNodes(d, [d.logic!.triggers[0].id])).toEqual(d);
  const own = structuredClone(d),
    peer = structuredClone(d);
  own.logic!.rules[0].once = !d.logic!.rules[0].once;
  peer.name = 'Peer rename';
  expect(mergeForge(d, own, peer).name).toBe('Peer rename');
  peer.logic!.rules[0].enabled = false;
  expect(() => mergeForge(d, own, peer)).toThrow(/Logic/);
  expect(peer.logic!.rules[0].enabled).toBe(false);
  const clear = { ...d, logic: undefined };
  expect(mergeForge(d, clear, d).logic).toBeUndefined();
});
it('copies a complete device setup into independent rotated instance bindings with one Undo', () => {
  const d = level();
  d.placements.push({
    ...structuredClone(d.placements[0]),
    id: 'second-door',
    name: 'Second door',
    position: [28, 6, 0],
    rotation: [0, 0, Math.PI / 2],
  });
  const original = structuredClone(d);
  const copied = copyDeviceBehavior(d, 'door', 'second-door');
  expect(d).toEqual(original);
  const logic = copied.document.logic!;
  expect(logic.devices.map((b) => b.placementId)).toEqual(['door', 'second-door']);
  expect(logic.triggers[1].position).toEqual([28, 3, 1.5]);
  expect(logic.triggers[1].rotation[2]).toBeCloseTo(Math.PI / 2);
  expect(logic.rules[1].actions).toEqual([{ kind: 'devicePosition', targetId: 'second-door', value: 1 }]);
  expect(logic.rules[1].event).toEqual({ kind: 'enter', triggerId: copied.triggerIds[0] });
  expect(new Set(logic.rules.map((r) => r.id)).size).toBe(2);
  const h = historyReducer(historyReducer(initialHistory, { type: 'load', project: project(d) }), {
    type: 'edit',
    project: project(copied.document),
    description: 'Copy behavior',
  });
  expect(historyReducer(h, { type: 'undo' }).current?.quickForge).toEqual(d);
  expect(() => copyDeviceBehavior(copied.document, 'door', 'second-door')).toThrow(/already has/);
  const shared = structuredClone(d);
  shared.logic!.rules[0].actions.push({ kind: 'devicePower', targetId: 'second-door', value: 1 });
  expect(() => copyDeviceBehavior(shared, 'door', 'second-door')).toThrow();
});
it('preserves handwritten source bytes and refuses ambiguous imports or invisible graph changes', () => {
  const d = level(),
    content = '; original comment\r\n(global short user_counter 41)\r\n';
  const added = addHandwrittenSource(d, 'mission notes.hsc', content);
  expect(added.logic?.handwrittenSources).toEqual([{ filename: 'mission notes.hsc', content }]);
  expect(d.logic?.handwrittenSources).toBeUndefined();
  expect(() => addHandwrittenSource(added, 'MISSION NOTES.hsc', '; replacement')).toThrow(/already exists/);
  for (const name of [
    '../escape.hsc',
    'CON.hsc',
    'NUL.any.hsc',
    'gs_logic.hsc',
    'global_scripts.hsc',
    'file.HSC',
  ])
    expect(() => addHandwrittenSource(d, name, content)).toThrow();
  expect(() => addHandwrittenSource(d, 'user.hsc', '\ufeff; BOM')).toThrow(/ASCII/);
  const manual = structuredClone(d);
  manual.logic!.manualSource = '; retained manual override';
  expect(() => connectDoor(manual, manual.logic!.triggers[0].id, 'door')).toThrow(/paused/);
  expect(addHandwrittenSource(manual, 'user.hsc', content).logic?.manualSource).toBe(
    manual.logic!.manualSource,
  );
  const peer = structuredClone(added);
  peer.logic!.handwrittenSources![0].content = '; peer changed source';
  const own = structuredClone(added);
  own.logic!.rules[0].once = true;
  expect(() => mergeForge(added, own, peer)).toThrow(/Logic/);
});


function extractionSource():QuickForgeDocument {
 const terminal=(id:string,x:number)=>({...base.placements[0],id,name:id,tagClass:'ctrl' as const,position:[x,0,0] as [number,number,number]});
 const zone=(id:string,x:number,nativeName:string)=>({id,name:id,nativeName,position:[x,0,1] as [number,number,number],rotation:[0,0,0] as [number,number,number],dimensions:[6,6,4] as [number,number,number],visible:true,locked:false});
 return {...base,runtimeId:'haloCustomEdition',gameMode:'campaign',startingProfile:defaultNativePlayerProfile(),
   placements:[terminal('deploy',0),terminal('activate',20)],
   spawns:[{id:'safe',name:'Safe start',position:[0,0,0],facing:0,team:0,gameModes:[],visible:true,locked:false}],
   logic:{schemaVersion:1,rules:[],triggers:[zone('hub',0,'extraction_return'),zone('field',20,'extraction_zone')],
     devices:[{placementId:'deploy',nativeName:'extraction_deploy',powered:true,initialPosition:0},{placementId:'activate',nativeName:'extraction_activate',powered:true,initialPosition:0}]}};
}
it('requires every selectable Extraction start in the hub, including hidden and multiplayer-filtered starts',()=>{
 const doc=extractionSource(),original=structuredClone(doc);
 expect(extractionLayout(doc).issues).toEqual([]);
 doc.spawns.push({...doc.spawns[0],id:'unsafe',name:'Field start',position:[20,0,0],visible:false,locked:true,team:1,gameModes:['slayer']});
 const review=extractionLayout(doc);
 expect(review.playerStarts).toEqual({total:2,safe:1});
 expect(review.issues.filter(issue=>issue.objectId==='unsafe').map(issue=>issue.message)).toEqual([
   'Player start Field start is outside the safe hub return volume.',
   'Player start Field start is inside activation; move it into the safe hub outside activation.',
 ]);
 expect(doc.spawns[1].position).toEqual([20,0,0]); // Review must not silently move or discard authored data.
 expect(doc.spawns[0]).toEqual(original.spawns[0]);
 doc.spawns[1].position=[1,1,0];expect(extractionLayout(doc).issues).toEqual([]);
});
it('reports missing Extraction starts and does not call unknown hub bindings safe',()=>{
 const doc=extractionSource();doc.spawns=[];
 expect(extractionLayout(doc).issues.some(issue=>issue.message.includes('at least one player start'))).toBe(true);
 doc.logic!.triggers=doc.logic!.triggers.filter(zone=>zone.nativeName!=='extraction_zone');
 expect(extractionLayout(doc).playerStarts.safe).toBeNull();
});

it('validates optional loadout and debrief controls inside the safe hub',()=>{
 const doc=extractionSource();
 const [deploy]=doc.placements;
 const loadout={...deploy,id:'loadout',position:[1,0,0] as typeof deploy.position};
 const debrief={...deploy,id:'debrief',position:[-1,0,0] as typeof deploy.position};
 doc.placements.push(loadout,debrief);
 doc.logic!.devices.push(
  {placementId:'loadout',nativeName:'extraction_loadout',powered:true,initialPosition:0},
  {placementId:'debrief',nativeName:'extraction_debrief',powered:true,initialPosition:0},
 );
 expect(extractionLayout(doc)).toMatchObject({loadout,debrief,issues:[]});
 doc.logic!.devices.at(-1)!.powered=false;
 loadout.position=[20,0,0];
 const review=extractionLayout(doc);
 expect(review.issues.map(issue=>issue.objectId)).toEqual(['debrief','loadout']);
 expect(review.bindings).toBe(4);
});

it('retains the same safe-hub checks while mission objectives gate activation power',()=>{const doc=extractionSource();doc.logic!.devices[1].powered=false;expect(extractionLayout(doc,{activationPowered:false}).issues).toEqual([]);expect(extractionLayout(doc).issues.some(i=>i.message.includes('power'))).toBe(true);doc.spawns[0].position=[20,0,0];expect(extractionLayout(doc,{activationPowered:false}).issues.some(i=>i.objectId==='safe')).toBe(true);});


it('names a solo transport through native placement source, history and collaboration without changing display identity',()=>{
 const doc=structuredClone(base);doc.gameMode='campaign';doc.placements=[{...doc.placements[0],id:'ship',name:'My aircraft',tagClass:'vehi',tagPath:'vehicles/pelican/pelican'}];
 const node=forgeNodes(doc).find(n=>n.value.id==='ship')!;
 const named=setNativeLogicName(doc,node,'extraction_pelican');
 expect(named.placements[0]).toEqual({...doc.placements[0],nativeName:'extraction_pelican'});
 expect(doc.placements[0].nativeName).toBeUndefined();
 const initial=project(doc);
 let history=historyReducer(historyReducer(initialHistory,{type:'load',project:initial}),{type:'edit',project:{...initial,quickForge:named},description:'Bind transport'});
 history=historyReducer(history,{type:'undo'});expect(history.current?.quickForge?.placements[0].nativeName).toBeUndefined();
 history=historyReducer(history,{type:'redo'});expect(history.current?.quickForge?.placements[0].nativeName).toBe('extraction_pelican');
 expect(mergeForge(doc,named,doc).placements[0].nativeName).toBe('extraction_pelican');
 const copy=duplicateForgeNodes(named,['ship']);expect(copy.document.placements[0].nativeName).toBe('extraction_pelican');expect(copy.document.placements[1].nativeName).toBeUndefined();
 expect(setNativeLogicName(named,forgeNodes(named).find(n=>n.value.id==='ship')!,'').placements[0].nativeName).toBeUndefined();
});
it('refuses ambiguous, locked, multiplayer and manually-owned transport bindings without replacing source',()=>{
 const doc=structuredClone(base);doc.gameMode='campaign';doc.placements=[{...doc.placements[0],id:'ship',tagClass:'vehi',tagPath:'vehicles/pelican/pelican'}];
 const node=forgeNodes(doc).find(n=>n.value.id==='ship')!;
 for(const name of ['gs_reserved','../map','with space','UPPER'])expect(()=>setNativeLogicName(doc,node,name)).toThrow();
 doc.logic={schemaVersion:1,triggers:[],devices:[],rules:[]};doc.logic.triggers.push({id:'zone',name:'Existing zone',nativeName:'extraction_pelican',position:[0,0,0],rotation:[0,0,0],dimensions:[2,2,2],visible:true,locked:false});
 expect(()=>setNativeLogicName(doc,node,'extraction_pelican')).toThrow(/unique/);
 doc.logic.triggers=[];doc.placements[0].locked=true;expect(()=>setNativeLogicName(doc,node,'ship')).toThrow(/Unlock/);doc.placements[0].locked=false;
 doc.gameMode='slayer';expect(()=>setNativeLogicName(doc,node,'ship')).toThrow(/solo/);doc.gameMode='campaign';
 doc.logic.manualSource='; original';expect(()=>setNativeLogicName(doc,node,'ship')).toThrow(/handwritten/);
 expect(doc.placements[0].nativeName).toBeUndefined();
});


it('authors dedicated transport groups through history, sharing and copying without claiming live readiness',()=>{
 let doc=structuredClone(base);doc.gameMode='campaign';doc.placements=[{...doc.placements[0],id:'ship',name:'Aircraft',tagClass:'vehi',tagPath:'vehicles/pelican/pelican'}];
 const selected=()=>forgeNodes(doc).find(n=>n.value.id==='ship')!;
 expect(()=>setNativeTransportSignals(doc,selected(),true)).toThrow(/Bind one unique/);
 doc=setNativeLogicName(doc,selected(),'extraction_pelican');const enabled=setNativeTransportSignals(doc,selected(),true);
 expect(enabled.placements[0].transportSignals).toBe(true);expect(doc.placements[0].transportSignals).toBeUndefined();
 expect(transportSignalNames(enabled.placements[0].nativeName!)).toEqual(['extraction_pelican_boarded','extraction_pelican_called','extraction_pelican_landed']);
 expect(()=>setNativeLogicName(enabled,forgeNodes(enabled).find(n=>n.value.id==='ship')!,'extraction_spirit')).toThrow(/Disable/);
 expect(()=>setNativeLogicName(enabled,forgeNodes(enabled).find(n=>n.value.id==='ship')!,'')).toThrow(/Disable/);
 let history=historyReducer(historyReducer(initialHistory,{type:'load',project:project(doc)}),{type:'edit',project:project(enabled),description:'Enable transport groups'});
 history=historyReducer(history,{type:'undo'});expect(history.current?.quickForge?.placements[0].transportSignals).toBeUndefined();history=historyReducer(history,{type:'redo'});expect(history.current?.quickForge?.placements[0].transportSignals).toBe(true);
 expect(mergeForge(doc,enabled,doc).placements[0].transportSignals).toBe(true);
 const duplicate=duplicateForgeNodes(enabled,['ship']);expect(duplicate.document.placements[1].nativeName).toBeUndefined();expect(duplicate.document.placements[1].transportSignals).toBeUndefined();expect(duplicate.document.placements[0]).toEqual(enabled.placements[0]);
 const disabled=setNativeTransportSignals(enabled,forgeNodes(enabled).find(n=>n.value.id==='ship')!,false);expect(disabled.placements[0].transportSignals).toBe(false);
 expect(setNativeLogicName(disabled,forgeNodes(disabled).find(n=>n.value.id==='ship')!,'extraction_spirit').placements[0].nativeName).toBe('extraction_spirit');
});


it('keeps drop-off destinations bound to the vehicle and assigned passengers through history',()=>{
 const doc=structuredClone(base);
 doc.gameMode='campaign';
 doc.placements=[{...doc.placements[0],id:'ship',tagClass:'vehi',name:'Dropship',tagPath:'vehicles/pelican/pelican',nativeName:'transport'}];
 doc.campaignEncounters=[{name:'crew',actorPath:'characters/marine',position:[0,0,0],startActive:false,count:2}];
 const labels=['P-driver','P-rider','P-rider'];
 assert.equal(passengerSeatIssue(labels,['P-driver'],'P-rider'),'');
 assert.match(passengerSeatIssue(labels,['P-driver'],'P-driver'),/Drivers/);
 assert.match(passengerSeatIssue(labels,[],'rider'),/full/);
 assert.match(passengerSeatIssue([...labels,'P-rider2'],[],'P-rider'),/full/);
 assert.match(passengerSeatIssue(labels,null,'P-rider'),/could not/);
 const zone=addLogicTrigger(doc,[5,0,0]);
 const next=connectVehicleCrew(zone.document,'ship','crew','P-rider',undefined,true,zone.id,4);
 for(const seconds of [-1,3601,NaN])assert.throws(()=>connectVehicleCrew(zone.document,'ship','crew','P-rider',undefined,true,zone.id,seconds),/ride time/);
 assert.throws(()=>connectVehicleCrew(zone.document,'ship','crew','P-rider',undefined,true,undefined,4),/ride time/);
 const rule=next.logic!.rules[0];
 assert.ok(referencesLogicTarget(rule,zone.id)&&referencesLogicTarget(rule,'ship'));
 assert.equal(removeLogicReferences(next,new Set([zone.id]))!.rules.length,0);
 assert.throws(()=>connectVehicleCrew(doc,'ship','crew','P-rider',undefined,true,'stale'),/drop-off/);
 const legacy=connectVehicleCrew(doc,'ship','crew','P-rider',undefined,true);
 assert.ok(!('unloadAt' in legacy.logic!.rules[0].actions[1]));
 let h=historyReducer(initialHistory,{type:'load',project:project(zone.document)});
 h=historyReducer(h,{type:'edit',project:project(next),description:'Deliver passengers'});
 h=historyReducer(h,{type:'undo'});
 assert.deepEqual(h.current!.quickForge!.logic,zone.document.logic);
 h=historyReducer(h,{type:'redo'});
 const restored=JSON.parse(JSON.stringify(h.current!.quickForge!.logic));
 assert.equal(restored.rules[0].actions[1].unloadAt,zone.id);
 assert.equal(restored.rules[0].actions[1].minimumRideSeconds,4);
});

it('reviews native seat capacity and reserves a single crew spawn and boarding step together',()=>{
 const original=structuredClone(base);
 original.gameMode='campaign';
 original.placements=[{...original.placements[0],id:'ship',tagClass:'vehi',name:'Aircraft',tagPath:'vehicles/pelican/pelican',nativeName:'transport'}];
 const crew={name:'boarding',actorPath:'characters/marine',position:[0,0,0] as [number,number,number],startActive:false,count:3,difficulty:{normal:1,insane:2}};
 original.campaignEncounters=[crew];
 const labels=['P-driver','P-rider','P-rider',''];
 const check=(value:string,rules:LogicRule[]=[])=>crewSeatReview(labels,value,crew,'ship',rules);
 assert.deepEqual(check('rider'),{count:2,required:2,issue:''});
 assert.match(check('driver').issue,/Needs 2/);
 assert.equal(check('Rider').count,0);
 const area=addLogicTrigger(original,[2,3,0]);
 const event={kind:'enter' as const,triggerId:area.id};
 const next=connectVehicleCrew(area.document,'ship',crew.name,'rider',event,true);
 const rules=next.logic!.rules;
 assert.deepEqual(rules[0].actions.map(a=>a.kind),['aiPlace','aiVehicleLoad']);
 assert.deepEqual(rules[0].event,event);
 assert.match(check('P-',rules).issue,/boarding/);
 assert.equal(crewSeatReview(labels,'rider',crew,'ship',rules,{ruleId:rules[0].id,step:1}).issue,'');
 assert.equal(check('rider',[{...rules[0],enabled:false}]).issue,'');
 assert.equal(crewSeatReview(labels,'rider',crew,'other',rules).issue,'');
 const active={...area.document,campaignEncounters:[{...crew,startActive:true}]};
 assert.throws(()=>connectVehicleCrew(active,'ship',crew.name,'rider',event,true),/automatically/);
 const owned=addLogicSequence(area.document,event,{kind:'aiPlace',encounterName:crew.name});
 assert.throws(()=>connectVehicleCrew(owned,'ship',crew.name,'rider',event,true),/already spawns/);
 assert.equal(connectVehicleCrew(owned,'ship',crew.name,'rider',event).logic!.rules[1].actions.length,1);
 let h=historyReducer(initialHistory,{type:'load',project:project(area.document)});
 h=historyReducer(h,{type:'edit',project:project(next),description:'Spawn and board'});
 h=historyReducer(h,{type:'undo'});
 assert.equal(h.current!.quickForge!.logic!.rules.length,0);
 h=historyReducer(h,{type:'redo'});
 assert.deepEqual(JSON.parse(JSON.stringify(h.current!.quickForge!.logic!.rules)),rules);
});

it('connects named campaign aircraft to existing AI through immutable source and project history',()=>{
 const original=structuredClone(base);original.gameMode='campaign';original.placements=[{...original.placements[0],id:'ship',tagClass:'vehi',name:'Aircraft',tagPath:'vehicles/pelican/pelican',nativeName:'extraction_pelican'}];
 original.campaignEncounters=[{name:'pilot',actorPath:'characters/marine_armored/marine_armored',position:[0,0,0],startActive:true,count:1,spacing:1}];
 const next=connectVehicleCrew(original,'ship','pilot','P-driver');
 expect(original.logic?.rules??[]).toHaveLength(0);expect(next.logic?.rules[0]).toMatchObject({enabled:true,once:true,event:{kind:'timer',seconds:.1},actions:[{kind:'aiVehicleLoad',targetId:'ship',encounterName:'pilot',seat:'P-driver'}]});
 let h=historyReducer(historyReducer(initialHistory,{type:'load',project:project(original)}),{type:'edit',project:project(next),description:'Seat pilot'});
 h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.logic?.rules??[]).toHaveLength(0);h=historyReducer(h,{type:'redo'});expect(h.current?.quickForge?.logic?.rules).toEqual(next.logic?.rules);
 expect(JSON.parse(JSON.stringify(h.current)).quickForge.logic.rules).toEqual(next.logic?.rules);expect(mergeForge(original,next,original).logic?.rules).toEqual(next.logic?.rules);
 expect(removeForgeNodes(next,['ship']).logic?.rules).toHaveLength(0);
 expect(()=>setNativeLogicName(next,forgeNodes(next).find(node=>node.value.id==='ship')!,'')).toThrow(/seating connections/);
 expect(()=>connectVehicleCrew(next,'ship','pilot','P-passenger')).toThrow(/owner/);
});
it('refuses invalid AI seating without changing the original generated or manual source',()=>{
 const doc=structuredClone(base);doc.gameMode='campaign';doc.placements=[{...doc.placements[0],id:'ship',tagClass:'vehi',nativeName:'extraction_spirit'}];doc.campaignEncounters=[{name:'crew',actorPath:'characters/elite/elite',position:[0,0,0],startActive:false,count:2,spacing:1,difficulty:{normal:2,insane:2}}];
 const before=JSON.stringify(doc);
 for(const seat of ['', ' ', '\n', '"driver"', 'x'.repeat(32)])expect(()=>connectVehicleCrew(doc,'ship','crew',seat)).toThrow();
 expect(()=>connectVehicleCrew(doc,'missing','crew','driver')).toThrow();expect(()=>connectVehicleCrew(doc,'ship','missing','driver')).toThrow();expect(()=>connectVehicleCrew(doc,'ship','crew','driver',{kind:'enter',triggerId:'missing'})).toThrow();
 expect(JSON.stringify(doc)).toBe(before);doc.campaignEncounters[0].difficulty!.normal=0;expect(()=>connectVehicleCrew(doc,'ship','crew','driver')).toThrow(/every difficulty/);doc.campaignEncounters[0].difficulty!.normal=2;
 doc.logic={schemaVersion:1,triggers:[],devices:[],rules:[],manualSource:'; owned source'};expect(()=>connectVehicleCrew(doc,'ship','crew','driver')).toThrow(/manual/);expect(doc.logic.manualSource).toBe('; owned source');
});

it('requires separate playable Conquest polygons and rechecks changes after enabling',()=>{
 const hills=Array.from({length:6},(_,id)=>makeFourPointHill([id*10,0,1],id));
 const king={...base,gameMode:'king' as const,objectives:hills.slice(0,2).flat()};
 for(const objectives of [[],hills[0],hills.flat(),[...hills[0],hills[1][0]],[...hills[0],...makeFourPointHill([0,0,1],1)]]){
   expect(()=>setConquest({...king,objectives},true)).toThrow();
 }
 const enabled=setConquest(king,true);
 expect(conquestReview(enabled)).toMatchObject({enabled:true,problem:''});
 expect(auditClassicNetgame({...enabled,objectives:hills[0]}).some(i=>i.code==='CONQUEST_LAYOUT')).toBe(true);
 expect(conquestReview(setConquest(enabled,false)).enabled).toBe(false);
 expect(()=>setConquest({...king,gameMode:'campaign'},true)).toThrow();
 expect(()=>setConquest({...king,runtimeId:'haloPc'},true)).toThrow();
});
it('never replaces an existing Conquest script or removes a creator modification',()=>{
 const king={...base,gameMode:'king' as const,objectives:[...makeFourPointHill([0,0,1],0),...makeFourPointHill([10,0,1],1)]};
 for(const filename of ['custom.hsc',conquestMarker.filename]){
   const custom=addHandwrittenSource(king,filename,conquestMarker.content+'; my notes');
   expect(()=>setConquest(custom,true)).toThrow(/preserved/);
   expect(setConquest(custom,false)).toBe(custom);
 }
});

it('keeps door conditions visible and reserves hidden sequences across the whole level',()=>{
  const visible:LogicRule={id:'visible',name:'Gate',enabled:true,once:true,event:{kind:'timer',seconds:1},
    condition:{targetId:'gate',atLeast:.65},actions:[{kind:'delay',seconds:1}]};
  const hidden:LogicRule={...visible,id:'other',condition:null,actions:[
    {kind:'releaseSupplies',targetId:'ammo'},
    {kind:'aiVehicleLoad',targetId:'transport',encounterName:'team',seat:'driver'}]};
  const rules=[visible,hidden];
  expect(rules.filter(rule=>referencesLogicTarget(rule,'gate'))).toEqual([visible]);
  const free={timed:new Set(),spawns:new Set(),otherSave:false,otherTimer:false};
  expect(reservedSequenceTargets(rules,visible,0)).toEqual({...free,supplies:new Set(['ammo']),crews:new Set(['team'])});
  expect(reservedSequenceTargets(rules,hidden,1).crews.size).toBe(0);
  hidden.enabled=false;
  expect(reservedSequenceTargets(rules,visible,0)).toEqual({...free,supplies:new Set(),crews:new Set()});
  expect(reservedSequenceTargets(rules,hidden,1).supplies.has('ammo')).toBe(true);
});
it('offers only crews with valid populations on every difficulty',()=>{
  const crew:Parameters<typeof eligibleCrew>[0]={name:'squad',actorPath:'characters/marine/marine',position:[0,0,0],startActive:true,count:2};
  expect(eligibleCrew(crew)).toBe(true);
  for(const normal of [0,3])expect(eligibleCrew({...crew,difficulty:{normal,insane:1}})).toBe(false);
});

it('copies a sequence beside its source without firing a second reward or sharing mutable steps',()=>{
  const doc=addLogicSequence(base,{kind:'variable',name:'Blue',atLeast:2},{kind:'awardTicket',team:'blue'});
  const original=doc.logic!.rules[0];
  original.condition={targetId:'door',atLeast:0.8};
  const copied=duplicateLogicSequence(doc,original.id);
  const [source,copy]=copied.logic!.rules;
  expect(doc.logic!.rules).toHaveLength(1);
  expect(copy).toEqual({...source,id:expect.any(String),name:'New sequence (copy)',enabled:false});
  expect(copy.id).not.toBe(source.id);
  expect(copy.actions[0]).not.toBe(source.actions[0]);
  expect(copy.condition).not.toBe(source.condition);
  expect(copy.event).not.toBe(source.event);
  expect(duplicateLogicSequence(copied,source.id).logic!.rules[1].name).toBe('New sequence (copy 2)');
  expect(()=>duplicateLogicSequence(doc,'missing')).toThrow();
  copied.logic!.manualSource='custom';
  expect(()=>duplicateLogicSequence(copied,source.id)).toThrow();
  copied.logic!.manualSource=null;
  copied.logic!.rules=Array(32).fill(source);
  expect(()=>duplicateLogicSequence(copied,source.id)).toThrow();
});

it('keeps pickup filters independent from map changes and compresses five modes into four slots',()=>{
  const item={tagClass:'weap'} as const;
  const initial=pickupModeFilter({...base,gameMode:'teamSlayer'},item)!;
  expect(initial.gameModes).toEqual(['slayer']);
  const pickupModes=spawnModeFilters(initial,'king',true);
  expect(pickupModes).toEqual(['slayer','king']);
  const custom=pickupModeFilter({...base,gameMode:'race'},{...item,pickupModes})!;
  expect(validSpawnForMode(custom,custom.current)).toBe(false);
  expect(spawnModeFilters({gameModes:['slayer','ctf','king','race']},'oddball',true)).toEqual(['allGames']);
  expect(spawnModeFilters({gameModes:['allGames']},'ctf',false)).toEqual(['slayer','oddball','king','race']);
  expect(pickupModeFilter({...base,gameMode:'campaign'},item)).toBeNull();
  expect(pickupModeFilter(base,{tagClass:'vehi'})).toBeNull();
});

it('builds two editable combat objectives in one document change and preserves other squads',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['alpha','bravo','other'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true}))};
  const plan={first:'alpha',second:'bravo',objective:'Secure the gate',nextObjective:'Clear the hangar',triggerId:'',finish:true};
  const added=addCampaignFight(doc,plan);
  expect(doc.campaignEncounters!.every(g=>g.startActive)).toBe(true);
  expect(added.campaignEncounters!.map(g=>g.startActive)).toEqual([false,false,true]);
  const rule=added.logic!.rules.at(-1)!;
  expect(rule.event).toEqual({kind:'timer',seconds:1});
  expect(rule.actions).toEqual([{kind:'objective',text:plan.objective},{kind:'aiPlace',encounterName:'alpha'},
    {kind:'waitForEncounterClear',encounterName:'alpha'},{kind:'saveAndWait'},{kind:'objective',text:plan.nextObjective},
    {kind:'aiPlace',encounterName:'bravo'},{kind:'waitForEncounterClear',encounterName:'bravo'},{kind:'finishMission'}]);
  expect(()=>addCampaignFight(added,plan)).toThrow(/already used/);
  expect(()=>addCampaignFight(doc,{...plan,second:'alpha'})).toThrow(/different/);
  expect(()=>addCampaignFight(doc,{...plan,nextObjective:'50%'})).toThrow(/percent/);
  expect(()=>addCampaignFight(doc,{...plan,triggerId:'gone'})).toThrow(/starting area/);
  const area=addLogicTrigger(doc,[1,2,3]);
  const destination={...plan,destinationId:area.id,destinationObjective:'Reach the hangar'};
  expect(()=>addCampaignFight(doc,destination)).toThrow(/destination area/);
  expect(()=>addCampaignFight(area.document,{...destination,destinationObjective:''})).toThrow(/Destination/);
  const exit=addCampaignFight(area.document,destination).logic!.rules.at(-1)!;
  expect(exit.actions.slice(-3)).toEqual([{kind:'objective',text:'Reach the hangar'},
    {kind:'waitForArea',triggerId:area.id},{kind:'finishMission'}]);
  expect(referencesLogicTarget(exit,area.id)).toBe(true);
  const single=addCampaignFight(area.document,{...plan,triggerId:area.id,second:'',finish:false});
  expect(single.logic!.rules.at(-1)!.event.kind).toBe('enter');
  expect(single.logic!.rules.at(-1)!.actions.at(-1)).toEqual({kind:'saveAndWait'});
  doc.campaignEncounters![0].spawner={group:'a',respawnSeconds:10};
  expect(()=>addCampaignFight(doc,plan)).toThrow(/Respawn/);
});

it('spawns each stage together, waits for every group, then checkpoints before reinforcements',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['a','b','c','d','e','f'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true}))};
  const plan={first:'a',additionalFirst:['b'],second:'c',additionalSecond:['d'],objective:'Hold',nextObjective:'Push',triggerId:'',finish:true,
    reinforcements:[{groups:['e'],objective:'Escape'}]};
  const next=addCampaignFight(doc,plan);
  expect(next.logic!.rules.at(-1)!.actions.map(a=>a.kind+('encounterName' in a?':'+a.encounterName:''))).toEqual([
    'objective','aiPlace:a','aiPlace:b','waitForEncounterClear:a','waitForEncounterClear:b','saveAndWait',
    'objective','aiPlace:c','aiPlace:d','waitForEncounterClear:c','waitForEncounterClear:d','saveAndWait',
    'objective','aiPlace:e','waitForEncounterClear:e','finishMission']);
  expect(next.campaignEncounters!.filter(g=>g.startActive).map(g=>g.name)).toEqual(['f']);
  expect(()=>addCampaignFight(doc,{...plan,additionalSecond:['b']})).toThrow(/already appears/);
  expect(()=>addCampaignFight(doc,{...plan,additionalSecond:['d','f']})).toThrow(/18 steps/);
});

it('reopens and revises combat stages without replacing unrelated or custom steps',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['a','b','c','d','e'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true}))};
  const area=addLogicTrigger(doc,[1,2,0]);
  const plan={first:'a',additionalFirst:['b'],second:'c',objective:'Hold',nextObjective:'Advance',triggerId:area.id,
    finish:true,nextLevel:'a30',destinationId:area.id,destinationObjective:'Return',retrySeconds:[30,undefined,45],
    reinforcements:[{groups:['d'],objective:'Secure'}]};
  const created=addCampaignFight(area.document,plan);
  const rule=created.logic!.rules[0];
  rule.name='North gate';
  const reopened:QuickForgeDocument=JSON.parse(JSON.stringify(created));
  const recovered=readCampaignFight(reopened.logic!.rules[0])!;
  assert.deepEqual(addCampaignFight(reopened,recovered,rule).logic,reopened.logic);
  const swapped=moveCombatStage(recovered,1,-1);
  assert.deepEqual(swapped.retrySeconds,[undefined,30,45]);
  assert.equal(swapped.nextObjective,'Hold');
  assert.deepEqual(swapped.additionalSecond,['b']);
  const revised=addCampaignFight(reopened,{...swapped,first:'e'},rule);
  const changed=revised.logic!.rules[0];
  assert.equal(changed.id,rule.id);
  assert.equal(changed.name,'North gate');
  assert.equal(revised.logic!.rules.length,1);
  assert.equal(revised.campaignEncounters!.find(e=>e.name==='e')!.startActive,false);
  assert.deepEqual(changed.actions.at(-1),{kind:'finishMission',nextLevel:'a30'});
  assert.equal(readCampaignFight(changed)!.destinationId,area.id);
  assert.throws(()=>addCampaignFight(revised,recovered,rule),/changed/);
  assert.equal(readCampaignFight({...rule,actions:[...rule.actions.slice(0,-1),{kind:'delay',seconds:1},rule.actions.at(-1)!]}),undefined);
  assert.equal(readCampaignFight({...rule,condition:{targetId:'gate',atLeast:1}}),undefined);
  assert.equal(readCampaignFight({...rule,enabled:false}),undefined);
  const checkpoint=addCampaignFight(doc,{...plan,triggerId:'',destinationId:undefined,finish:false,retrySeconds:[]});
  assert.equal(readCampaignFight(checkpoint.logic!.rules[0])!.finish,false);
  let history=historyReducer(initialHistory,{type:'load',project:project(reopened)});
  history=historyReducer(history,{type:'edit',project:project(revised),description:'Revise combat objective'});
  history=historyReducer(history,{type:'undo'});
  assert.deepEqual(history.current!.quickForge!.logic,reopened.logic);
  history=historyReducer(history,{type:'redo'});
  assert.deepEqual(history.current!.quickForge!.logic,revised.logic);
  for(let mask=0;mask<8;mask++){
    const retrySeconds=[1,2,4].map(flag=>mask&flag?flag*10:undefined);
    const current=addCampaignFight(area.document,{...plan,retrySeconds,destinationId:undefined});
    const saved=JSON.parse(JSON.stringify(current));
    const prior=saved.logic.rules[0];
    const draft=readCampaignFight(prior)!;
    assert.deepEqual(addCampaignFight(saved,draft,prior).logic,saved.logic);
  }
});

it('keeps supply releases tied to their fight across joins, retries and pickup deletion',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['pier','ridge'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true})),
    placements:[{...base.placements[0],tagClass:'weap',id:'gun'},{...base.placements[0],tagClass:'eqip',id:'kit'}]};
  const first:CampaignFight={first:'pier',second:'',triggerId:'',objective:'Clear',nextObjective:'',finish:false,rewards:[['gun']]};
  const mission=addCampaignFight(doc,first);
  assert.deepEqual(campaignPickups(mission).map(p=>p.id),['kit']);
  const tail={...first,first:'ridge',objective:'Hold',finish:true,rewards:[['kit']]};
  assert.throws(()=>addCampaignFight(mission,{...tail,rewards:[['gun']]}),/placed weapon/);
  const saved=addCampaignFight(mission,tail);
  const [start,end]=saved.logic!.rules;
  const merged=joinCampaignFights(saved,start,first,end,'');
  const rule=merged.logic!.rules[0];
  const recovered=readCampaignFight(JSON.parse(JSON.stringify(rule)))!;
  assert.deepEqual(recovered.rewards,[['gun'],['kit']]);
  assert.deepEqual(rule.actions.map(a=>a.kind),['objective','aiPlace','waitForEncounterClear','releaseSupplies',
    'saveAndWait','objective','aiPlace','waitForEncounterClear','releaseSupplies','finishMission']);
  const swap=moveCombatStage(recovered,1,-1);
  const revised=addCampaignFight(merged,{...swap,retrySeconds:[20]},rule);
  const updated=revised.logic!.rules[0];
  assert.deepEqual(updated.actions[2],{kind:'releaseSupplies',targetId:'kit'});
  assert.equal(updated.actions[1].kind,'timedEncounter');
  assert.deepEqual(readCampaignFight(updated)!.rewards,[['kit'],['gun']]);
  assert.throws(()=>addCampaignFight(doc,{...first,rewards:[['kit','kit']]}),/placed weapon/);
  const kept=removeLogicReferences(merged,new Set(['gun']))!;
  assert.deepEqual(readCampaignFight(kept.rules[0])!.rewards,[[],['kit']]);
  assert.deepEqual(readCampaignFight(rule)!.rewards,[['gun'],['kit']]);
});

it('joins two visual fights into one guarded route with a single mission outcome',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['pier','ridge','tower'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true}))};
  const bridge=addLogicTrigger(doc,[1,0,0]);
  const high=addLogicTrigger(bridge.document,[3,0,0]);
  const first={first:'pier',second:'',triggerId:'',objective:'Secure',nextObjective:'',finish:false};
  const mission=addCampaignFight(addCampaignFight(high.document,first),{
    first:'ridge',second:'tower',objective:'Defend',nextObjective:'Hold',triggerId:bridge.id,
    travel:[{id:high.id,objective:'Climb'}],finish:true,nextLevel:'a30'});
  const [start,end]=mission.logic!.rules;
  const snapshot=JSON.stringify(mission);
  const join=(draft:CampaignFight,following=end)=>joinCampaignFights(mission,start,draft,following,'Cross');
  const result=join(first);
  const restored:QuickForgeDocument=JSON.parse(JSON.stringify(result));
  const rules=restored.logic!.rules;
  assert.equal(rules.length,1);
  assert.equal(rules[0].id,start.id);
  const plan=readCampaignFight(rules[0])!;
  assert.equal(plan.nextLevel,'a30');
  assert.deepEqual(plan.travel,[{id:bridge.id,objective:'Cross'},{id:high.id,objective:'Climb'}]);
  assert.equal(rules[0].actions.length,16);
  assert.deepEqual(addCampaignFight(restored,plan,rules[0]).logic,restored.logic);
  const shared=join({...first,destinationId:bridge.id,destinationObjective:'Reach'});
  assert.equal(readCampaignFight(shared.logic!.rules[0])!.travel![0]!.objective,'Reach');
  assert.throws(()=>join({...first,destinationId:high.id,destinationObjective:'Reach'}),/same area/);
  assert.throws(()=>join(first,{...end,name:'Changed'}),/changed/);
  assert.throws(()=>join(first,start),/another combat/);
  assert.throws(()=>join({...first,finish:true}),/checkpoint/);
  const timed=join({...first,retrySeconds:[25]});
  assert.equal(readCampaignFight(timed.logic!.rules[0])!.retrySeconds![0],25);
  const longer=addCampaignFight(mission,{...readCampaignFight(end)!,destinationId:high.id,destinationObjective:'Return'},end);
  assert.throws(()=>joinCampaignFights(longer,start,first,longer.logic!.rules[1],'Cross'),/18 steps/);
  assert.equal(longer.logic!.rules.length,2);
  const auto=addCampaignFight(mission,{...readCampaignFight(end)!,triggerId:''},end);
  const chained=joinCampaignFights(auto,start,first,auto.logic!.rules[1],'');
  const chain=readCampaignFight(chained.logic!.rules[0])!;
  assert.equal(chain.travel?.[0],undefined);
  assert.equal(chain.travel?.[1]?.id,high.id);
  assert.equal(JSON.stringify(mission),snapshot);
});

it('keeps mixed fight populations with their squads and protects timed retries across difficulty edits',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['alpha','bravo','third'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true,count:3}))};
  const [a,b]=doc.campaignEncounters!;
  const plan:CampaignFight={first:a.name,additionalFirst:[b.name],objective:'Hold',second:'third',
    nextObjective:'Leave',triggerId:'',finish:true,retrySeconds:[30]};
  plan.populations=changeFightCount(plan,a,'normal',0);
  plan.populations=changeFightCount(plan,b,'insane',0);
  const mixed=moveCombatStage(plan,0,1);
  const next=addCampaignFight(doc,mixed);
  assert.deepEqual(next.campaignEncounters![0].difficulty,{normal:0,insane:3});
  assert.deepEqual(next.campaignEncounters![1].difficulty,{normal:3,insane:0});
  assert.equal(doc.campaignEncounters![0].difficulty,undefined);
  const restored:QuickForgeDocument=JSON.parse(JSON.stringify(next));
  const rule=restored.logic!.rules[0];
  const draft=readCampaignFight(rule)!;
  const totals=fightPopulation(restored.campaignEncounters!,['alpha','bravo'],draft);
  assert.deepEqual([totals.normal,totals.insane],[3,3]);
  draft.populations=changeFightCount(draft,restored.campaignEncounters![0],'insane',0);
  assert.throws(()=>addCampaignFight(restored,draft,rule),/Fight 2.*Insane/);
  const empty=structuredClone(restored);
  empty.campaignEncounters![0].difficulty!.insane=0;
  assert.match(campaignSequenceIssue([rule],empty.campaignEncounters!),/Insane/);
  assert.throws(()=>addCampaignFight(empty,draft,rule),/changed/);
  const over={...plan,populations:changeFightCount(plan,a,'normal',4)};
  assert.throws(()=>addCampaignFight(doc,over),/starts/);
  const removed=addCampaignFight(doc,{...plan,additionalFirst:[],retrySeconds:[]});
  assert.equal(removed.campaignEncounters![1].difficulty,undefined);
  let h=historyReducer(initialHistory,{type:'load',project:project(doc)});
  h=historyReducer(h,{type:'edit',project:project(next),description:'Set fight counts'});
  h=historyReducer(h,{type:'undo'});
  assert.deepEqual(h.current!.quickForge!.campaignEncounters,doc.campaignEncounters);
  h=historyReducer(h,{type:'redo'});
  assert.deepEqual(h.current!.quickForge!.campaignEncounters,next.campaignEncounters);
});

it('shares one deadline across a mixed fight and reserves every participant',()=>{
  const doc:QuickForgeDocument={...base,gameMode:'campaign',campaignEncounters:['front','side','reserve'].map(name=>({
    name,position:[0,0,0],actorPath:'characters/grunt/grunt',startActive:true}))};
  const plan={first:'front',additionalFirst:['side'],second:'reserve',objective:'Hold',nextObjective:'Push',triggerId:'',finish:true,retrySeconds:[30,15]};
  const next=addCampaignFight(doc,plan);
  const rules=next.logic!.rules;
  expect(rules[0].actions).toEqual([{kind:'objective',text:'Hold'},{kind:'timedEncounter',seconds:30,encounterName:'front',additionalGroups:['side']},
    {kind:'objective',text:'Push'},{kind:'timedEncounter',seconds:15,encounterName:'reserve'},{kind:'finishMission'}]);
  expect(reservedSequenceTargets(rules,rules[0],0).timed.has('side')).toBe(true);
  expect(campaignSequenceIssue(rules,next.campaignEncounters!.filter(g=>g.name!=='side'))).toContain('removing');
  expect(()=>addCampaignFight(doc,{...plan,retrySeconds:[0]})).toThrow(/deadline/);
});

it('adds one editable post-fight checkpoint without changing the original sequence',()=>{
  const rule:LogicRule={id:'a',name:'Hall',enabled:true,once:true,event:{kind:'timer',seconds:1},
    actions:[{kind:'aiPlace',encounterName:'guards'},{kind:'finishMission'}]};
  const after=checkpointAfterFight(rule,0,false)!;
  expect(after.issue).toBe('');
  expect(after.actions).toEqual([rule.actions[0],{kind:'waitForEncounterClear',encounterName:'guards'},
    {kind:'saveAndWait'},rule.actions[1]]);
  expect(rule.actions).toHaveLength(2);
  expect(checkpointAfterFight({...rule,actions:[rule.actions[0],{kind:'saveAndWait'}]},0,false)?.actions)
    .toEqual(after.actions.slice(0,3));
  const existing={...rule,actions:after.actions};
  expect(checkpointAfterFight(existing,0,false)).toBeNull();
  expect(checkpointAfterFight(existing,1,false)).toBeNull();
  expect(checkpointAfterFight(rule,0,true)?.issue).toContain('timed encounter');
  const full={...rule,actions:Array<LogicAction>(14).fill({kind:'delay',seconds:1}).concat(rule.actions[0])};
  expect(checkpointAfterFight(full,14,false)?.issue).toContain('Free 1 step');
  full.actions[14]={kind:'timedEncounter',encounterName:'guards',seconds:30};
  expect(checkpointAfterFight(full,14,false)?.actions).toHaveLength(16);
  expect(checkpointAfterFight({...rule,actions:[after.actions[1],rule.actions[1]]},0,false)?.actions)
    .toEqual(after.actions.slice(1));
});

it('keeps retry groups and checkpoints exclusive before journaling a sequence',()=>{
  const rule:LogicRule={id:'a',name:'Room',once:true,enabled:true,event:{kind:'timer',seconds:1},
    actions:[{kind:'timedEncounter',encounterName:'guard',seconds:8},{kind:'aiPlace',encounterName:'reserve'}]};
  const groups=['guard','reserve'].map(name=>({name,position:[1,2,3] as [number,number,number],actorPath:'characters/grunt/grunt',startActive:false}));
  const copy={...rule,id:'b',enabled:false};
  expect(campaignSequenceIssue([rule,copy],groups)).toBe('');
  expect(reservedSequenceTargets([rule],rule,1).timed.has('guard')).toBe(true);
  expect(reservedSequenceTargets([rule],rule,0).spawns.has('reserve')).toBe(true);
  copy.enabled=true;
  expect(campaignSequenceIssue([rule,copy],groups)).toContain('already spawns');
  copy.actions=[{kind:'saveAndWait'}];
  expect(campaignSequenceIssue([rule,copy],groups)).toContain('checkpoints');
  expect(campaignSequenceIssue([rule],groups.slice(1))).toContain('removing');
  groups[0].startActive=true;
  expect(campaignSequenceIssue([rule],groups)).toContain('map start');
});

it('keeps variable readers attached to the only active writer and protects their source',()=>{
  const doc=addLogicSequence(base,{kind:'timer',seconds:1},{kind:'setVariable',name:'Stage',number:2});
  const rules=addLogicSequence(doc,{kind:'variable',name:'Stage',atLeast:1},{kind:'waitForVariable',name:'Stage',atLeast:2}).logic!.rules;
  expect(variableSequenceIssue(rules)).toBe('');
  renameSequenceWriter(rules,rules[0].id,0,'Gates open');
  expect(sequenceVariables(rules)).toEqual(['Gates open']);
  expect(rules[1].event).toMatchObject({name:'Gates open'});
  expect(rules[1].actions[0]).toMatchObject({name:'Gates open'});
  expect(doc.logic!.rules[0].actions[0]).toMatchObject({name:'Stage'});
  expect(variableSequenceIssue(rules.slice(1))).toContain('Gates open');
  rules[0].enabled=false;
  expect(variableSequenceIssue(rules)).toContain('Gates open');
  rules[0].enabled=true;
  rules[0].actions.push({kind:'changeVariable',name:'Gates open',number:1});
  renameSequenceWriter(rules,rules[0].id,1,'Switches');
  expect(sequenceVariables(rules)).toEqual(['Gates open','Switches']);
  expect(rules[1].event).toMatchObject({name:'Gates open'});
  expect(variableSequenceIssue(rules)).toBe('');
});

it('checks objective characters and native name byte lengths before history',()=>{
  expect(sequenceTextIssue('objective','')).toContain('objective');
  expect(sequenceTextIssue('objective','Reach 90%')).toContain('percent');
  expect(sequenceTextIssue('objective','Reach 90 percent')).toBe('');
  expect(sequenceTextIssue('variable','Gate\t1')).toContain('control');
  expect(sequenceTextIssue('sequence','✦'.repeat(54))).toContain('Shorten');
  expect(sequenceTextIssue('sequence','✦'.repeat(53))).toBe('');
});

it('keeps the false path separate when editing combat steps or renaming the counter',()=>{
  const rule:LogicRule={id:'r',name:'Gate',enabled:true,once:true,event:{kind:'timer',seconds:1},
    branch:{name:'Stage',comparison:'equal',value:1,otherwiseFrom:1},
    actions:[{kind:'aiPlace',encounterName:'West'},{kind:'saveAndWait'}]};
  const plan=checkpointAfterFight(rule,0,false)!;
  expect(plan.branch?.otherwiseFrom).toBe(3);
  expect(plan.actions.map(a=>a.kind)).toEqual(['aiPlace','waitForEncounterClear','saveAndWait','saveAndWait']);
  expect(removeSequenceStep(rule,0)).toBe(rule);
  expect(removeSequenceStep(rule,1).branch?.otherwiseFrom).toBeUndefined();
  expect(removeSequenceStep({...rule,...plan},1).branch?.otherwiseFrom).toBe(2);
  const writer:LogicRule={id:'w',name:'Count',enabled:true,once:true,event:{kind:'timer',seconds:1},
    actions:[{kind:'setVariable',name:'Stage',number:1}]};
  expect(variableSequenceIssue([rule])).toContain('Stage');
  renameSequenceWriter([writer,rule],'w',0,'Score');
  expect(rule.branch?.name).toBe('Score');
  expect(variableSequenceIssue([writer,rule])).toBe('');
});
