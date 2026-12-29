import {pointInsideForgeRoom,assignForgeSky,setForgeQuality,forgeNodes,mapForgeNodes,transformForgeNode,duplicateForgeNodes,removeForgeNodes} from './forge';
import {campaignMccSearchReview,campaignCombatPoints,customizeCampaignCombat,campaignAiStates,campaignEncounterStarts,campaignPatrolPoints,campaignPatrolId} from './nativeOperations';
import {copyCampaignSpawner,type NativeEncounterAppend,plotCampaignPoint,scaleCampaignDifficulty} from './nativeOperations';
import {describe,it,expect,assert} from 'vitest';
import {mergeForge,portableForge,localForge} from './forgeSession';
import {historyReducer,initialHistory} from './editor';
import type {Project} from './types';
import type {QuickForgeDocument} from './forge';
import {workshopExample, applyWorkshopPortal, updateWorkshopVolume, moveWorkshopVertices, saveVolumePrefab, placeLibrarySection, tunnelDefaults} from './bspWorkshop';
import {semanticJson} from './semanticJson';
import {DEFAULT_ENVIRONMENT} from './environment';
const base:QuickForgeDocument={schemaVersion:1,name:'shared',template:'emptyArena',runtimeId:'mccSteam',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[{id:'room',name:'Room',kind:'room',position:[0,0,0],rotation:[0,0,0],dimensions:[10,10,10],steps:4,visible:true,locked:false,materialId:'m'}],materials:[{id:'m',name:'Material',shaderPath:null,color:[1,1,1]}],placements:[],spawns:[],objectives:[]};
it('does not retrofit unchanged native portal fields into pre-portal history just because object keys were reordered',()=>{
  const early=workshopExample(base),later=structuredClone(early);
  later.materials.push({id:'portal',name:'+exactportal',shaderPath:null,color:[0,1,1]});
  later.workshop!.portals.push({id:'door',materialId:'portal',points:[[8,-2,0],[8,2,0],[8,2,3],[8,-2,3]]});
  let state=historyReducer(initialHistory,{type:'load',project:project(early)});
  state=historyReducer(state,{type:'edit',project:project(later),description:'Add portal'});
  const remote=JSON.parse(semanticJson(later)!) as QuickForgeDocument;remote.workshop!.brushes[0].name='Peer rename';
  state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:remote});
  expect(state.past[0].quickForge?.workshop?.portals).toEqual([]);expect(state.past[0].quickForge?.materials.some(m=>m.name.startsWith('+'))).toBe(false);
  expect(state.current?.quickForge?.workshop?.portals).toEqual(later.workshop!.portals);
  const noOp=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:JSON.parse(JSON.stringify(remote,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).reverse()):v))});
  expect(noOp).toBe(state);
});
function project(doc:QuickForgeDocument):Project{return {schemaVersion:1,id:'shared-project',title:'shared',createdAt:'',modifiedAt:'',source:null,provenance:{creator:'',community:'',releaseYear:null,description:'',sourceUrl:'',permissions:''},scene:[],assets:[],tagEdits:[],history:[],builds:[],quickForge:doc};}
it('refits Undo and Redo to peer passage edits without inventing portals in earlier snapshots', () => {
  const source = workshopExample(base);
  const fit = {brushId: 'corridor', faceId: 'face-3', fraction: .5};
  const attached = applyWorkshopPortal(source, fit);
  const adjusted = applyWorkshopPortal(attached, {...fit, moving: attached.workshop!.portals[0], fraction: .52});
  const translated = (d: QuickForgeDocument, x: number) => {
    const brush = d.workshop!.brushes.find(b => b.id === fit.brushId)!;
    return {...d, workshop: updateWorkshopVolume(d.workshop!, {...brush, position: [x, 0, 0]})};
  };
  let state = historyReducer(initialHistory, {type: 'load', project: project(source)});
  state = historyReducer(state, {type: 'edit', project: project(attached), description: 'Attach doorway'});
  state = historyReducer(state, {type: 'edit', project: project(adjusted), description: 'Move doorway'});
  state = historyReducer(state, {type: 'forge-remote', projectId: 'shared-project', document: translated(adjusted, 1)});
  state = historyReducer(state, {type: 'undo'});
  expect(state.current?.quickForge).toEqual(translated(attached, 1));
  state = historyReducer(state, {type: 'forge-remote', projectId: 'shared-project', document: translated(attached, 2)});
  state = historyReducer(state, {type: 'redo'});
  expect(state.current?.quickForge).toEqual(translated(adjusted, 2));
  state = historyReducer(state, {type: 'undo'});
  state = historyReducer(state, {type: 'undo'});
  expect(state.current?.quickForge).toEqual(translated(source, 2));
});
it('retains complete pre-Workshop undo snapshots when a peer edits a brush after portal creation',()=>{
  let state=historyReducer(initialHistory,{type:'load',project:project(base)});
  const workshop=workshopExample(base);workshop.materials.push({id:'portal',name:'+exactportal',shaderPath:null,color:[0,1,1]});
  workshop.workshop!.portals.push({id:'door',materialId:'portal',points:[[8,-2,0],[8,2,0],[8,2,3],[8,-2,3]]});
  state=historyReducer(state,{type:'edit',project:project(workshop),description:'Author BSP with portal'});
  const remote=structuredClone(workshop);remote.workshop!.brushes[0].name='Peer room';
  state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:remote});
  expect(state.past[0].quickForge).toEqual(base);expect(state.past[0].quickForge?.workshop).toBeUndefined();
  expect(state.current?.quickForge?.workshop?.portals).toEqual(workshop.workshop!.portals);
  expect(state.current?.quickForge?.workshop?.brushes[0].name).toBe('Peer room');
});
describe('shared QuickForge concurrent edits',()=>{
  it('keeps the selected tiling space through a simultaneous room edit and author Undo',()=>{
    const source = workshopExample(base);
    const local = structuredClone(source);
    local.workshop!.brushes[0].worldUv = false;
    const peer = structuredClone(source);
    peer.workshop!.brushes[0] = moveWorkshopVertices(peer.workshop!.brushes[0], [4], [0,0,1]);
    const merged = mergeForge(source, local, peer);
    expect(merged.workshop!.brushes[0].worldUv).toBeUndefined();
    expect(merged.workshop!.brushes[0].faces).toHaveLength(7);
    expect(mergeForge(source, peer, local)).toEqual(merged);
    expect(mergeForge(local, source, merged)).toEqual(peer);
    const legacy = structuredClone(local);
    delete legacy.workshop!.brushes[0].worldUv;
    expect(mergeForge(legacy, local, source)).toEqual(source);
    expect(mergeForge(legacy, source, legacy)).toEqual(source);
    expect(localForge(portableForge(merged), []).workshop).toEqual(merged.workshop);
    const prefab = saveVolumePrefab(merged, 'room-a');
    const saved = JSON.stringify(prefab);
    const target: QuickForgeDocument = {...base, geometry:[], materials:[{...base.materials[0],id:'local'}],
      workshop:{schemaVersion:1, brushes:[], portals:[]}};
    const placed = placeLibrarySection(target, 'prefab:'+prefab.id, [12,0,0], 'local',
      {prefabs:[prefab], prefabHeading:90, tunnel:tunnelDefaults});
    const copy = placed.document.workshop!.brushes[0];
    expect(copy.id).not.toBe(prefab.brush.id);
    expect(copy.worldUv).toBeUndefined();
    expect(copy.faces.every(f => f.materialId === 'local')).toBe(true);
    expect(copy.faces).toHaveLength(7);
    expect(moveWorkshopVertices(copy,[4],[0,0,-1]).faces).toHaveLength(6);
    expect(JSON.stringify(prefab)).toBe(saved);
  });
  it('preserves terrain paint in transport and rebases clearing it without combining competing strokes',()=>{
    const source = structuredClone(base);
    source.geometry[0].kind = 'terrain';
    source.geometry[0].steps = 2;
    source.materials.push({id:'grass',name:'Grass',shaderPath:null,color:[0,1,0]});
    const painted = structuredClone(source);
    painted.geometry[0].terrainMaterials = ['grass','','',''];
    expect(localForge(portableForge(painted), [])).toEqual(painted);
    const peer = structuredClone(source);
    peer.geometry[0].name = 'West';
    const merged = mergeForge(source,painted,peer);
    expect(merged.geometry[0].terrainMaterials).toEqual(['grass','','','']);
    expect(mergeForge(painted,source,merged)).toEqual(peer);
    peer.geometry[0].terrainMaterials = ['','grass','',''];
    expect(()=>mergeForge(source,painted,peer)).toThrow('geometry/room/terrainMaterials');
  });
  it('keeps peer cell IDs off undo snapshots with an older grid or palette',()=>{
    const old = structuredClone(base);
    old.geometry[0].kind = 'terrain';
    const ready = structuredClone(old);
    ready.materials.push({id:'grass',name:'Grass',shaderPath:null,color:[0,1,0]});
    const painted = structuredClone(ready);
    painted.geometry[0].terrainMaterials = ['grass',...Array(15).fill('')];
    painted.geometry[0].name = 'West';
    const coarse = structuredClone(ready);
    coarse.geometry[0].steps = 2;
    for (const snapshot of [old,coarse]) {
      expect(()=>mergeForge(ready,painted,snapshot)).toThrow('terrainMaterials');
      const previous = mergeForge(ready,painted,snapshot,true);
      expect(previous.geometry[0].name).toBe('West');
      expect(previous.geometry[0].terrainMaterials).toBeUndefined();
      expect(previous.materials).toEqual(snapshot.materials);
    }
  });
  it('retains a new edit made while a remote proposal was in flight',()=>{const a=structuredClone(base),b=structuredClone(base);a.geometry[0].position=[2,0,0];b.geometry[0].name='Partner';const r=mergeForge(base,a,b);expect(r.geometry[0].position).toEqual([2,0,0]);expect(r.geometry[0].name).toBe('Partner');});
  it('refuses competing transforms and edit/delete without discarding the draft',()=>{const a=structuredClone(base),b=structuredClone(base);a.geometry[0].position=[2,0,0];b.geometry[0].position=[9,0,0];expect(()=>mergeForge(base,a,b)).toThrow('Concurrent edit conflict');b.geometry=[];expect(()=>mergeForge(base,a,b)).toThrow('removed');expect(a.geometry[0].position).toEqual([2,0,0]);});
  it('undoes a local move while retaining the other editor\'s rename',()=>{let h=historyReducer(initialHistory,{type:'load',project:project(base)});const own=structuredClone(base);own.geometry[0].position=[2,0,0];h=historyReducer(h,{type:'edit',project:project(own),description:'Move room'});const remote=structuredClone(own);remote.geometry[0].name='Partner';h=historyReducer(h,{type:'forge-remote',projectId:'shared-project',document:remote});h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.geometry[0].position).toEqual([0,0,0]);expect(h.current?.quickForge?.geometry[0].name).toBe('Partner');h=historyReducer(h,{type:'redo'});expect(h.current?.quickForge?.geometry[0].position).toEqual([2,0,0]);expect(h.current?.quickForge?.geometry[0].name).toBe('Partner');});
  it('never uses another machine\'s source-project ID for asset access',()=>{const d=structuredClone(base);d.placements=[{id:'p',name:'Crate',tagId:1,tagClass:'scen',tagPath:'scenery/crate',sourceProjectId:'remote-private-id',sourceSha256:'abc',position:[0,0,0],rotation:[0,0,0],visible:true,locked:false,team:0,respawnSeconds:30}];expect(portableForge(d).placements[0].sourceProjectId).toBeNull();expect(localForge(portableForge(d),[]).placements[0].sourceProjectId).toBeNull();});
});

it('merges HMV physics undo with a peer move and rejects a competing physics change', () => {
  const normal = portableForge({...base, placements:[{
    id:'shared', name:'Warthog', tagId:9, tagClass:'vehi', tagPath:'vehicles/warthog/warthog',
    sourceSha256:'a'.repeat(64), sourceProjectId:null, position:[0,0,0], rotation:[0,0,0],
    team:-1, respawnSeconds:0, visible:true, locked:false,
  }]});
  const fixed = structuredClone(normal);
  fixed.placements[0].hmvPhysics = 'fixed';
  const peer = structuredClone(fixed);
  peer.placements[0].position = [0, 3, 0];
  const undone = mergeForge(fixed, normal, peer);
  expect(undone.placements[0]).not.toHaveProperty('hmvPhysics');
  expect(undone.placements[0].position).toEqual([0, 3, 0]);
  expect(mergeForge(normal, fixed, undone)).toEqual(peer);
  peer.placements[0].hmvPhysics = 'phased';
  expect(() => mergeForge(fixed, normal, peer)).toThrow('placements/shared/hmvPhysics');
});

it('keeps local X undo when the other editor changes Y on the same object',()=>{let h=historyReducer(initialHistory,{type:'load',project:project(base)});const own=structuredClone(base);own.geometry[0].position=[2,0,0];h=historyReducer(h,{type:'edit',project:project(own),description:'Move X'});const remote=structuredClone(own);remote.geometry[0].position[1]=5;h=historyReducer(h,{type:'forge-remote',projectId:'shared-project',document:remote});h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.geometry[0].position).toEqual([0,5,0]);});
it('retains local non-shared undo when remote source changes arrive',()=>{let h=historyReducer(initialHistory,{type:'load',project:project(base)});const local=project(base);local.title='My local title';h=historyReducer(h,{type:'edit',project:local,description:'Rename local project'});const remote=structuredClone(base);remote.geometry[0].position[1]=3;h=historyReducer(h,{type:'forge-remote',projectId:'shared-project',document:remote});h=historyReducer(h,{type:'undo'});expect(h.current?.title).toBe('shared');expect(h.current?.quickForge?.geometry[0].position[1]).toBe(3);});

it('merges native field edits with complete asset publication and preserves inverse conflicts',()=>{
  const d=structuredClone(base);d.native={source:{inventorySha256:'a'.repeat(64),fieldTag:'weapons/pistol/pistol.weapon',fieldTagSha256:'b'.repeat(64),boundingRadius:0.1,templateTag:'scenery/rock.scenery',templateSha256:'c'.repeat(64),dependencies:{'scenery/rock.gbxmodel':'d'.repeat(64)},previewSha256:'e'.repeat(64),previewTagId:1,previewTagPath:'scenery/rock'},fields:[],assets:[]};
  const tag=structuredClone(d),asset=structuredClone(d);tag.native!.fields=[{id:'pistolBoundingRadius',boundingRadius:0.3}];asset.native!.assets=[{id:'published',name:'Rock',sha256:'c'.repeat(64),bytes:[1,2,3]}];
  const merged=mergeForge(d,tag,asset);expect(merged.native!.fields).toEqual(tag.native!.fields);expect(merged.native!.assets).toEqual(asset.native!.assets);
  const conflict=structuredClone(tag);conflict.native!.fields[0].boundingRadius=0.4;expect(()=>mergeForge(d,tag,conflict)).toThrow(/conflict/);
  const undone=mergeForge(merged,{...merged,native:{...merged.native!,fields:[]}},merged);expect(undone.native!.fields).toEqual([]);expect(undone.native!.assets).toEqual(asset.native!.assets);
});

it('does not round native admission or semantic values through float32 geometry normalization',()=>{
  const d=structuredClone(base);d.native={source:{inventorySha256:'a'.repeat(64),fieldTag:'weapons/pistol/pistol.weapon',fieldTagSha256:'b'.repeat(64),boundingRadius:0.1,templateTag:'scenery/rock.scenery',templateSha256:'c'.repeat(64),dependencies:{'scenery/rock.gbxmodel':'d'.repeat(64)},previewSha256:'e'.repeat(64),previewTagId:1,previewTagPath:'scenery/rock'},fields:[{id:'pistolBoundingRadius',boundingRadius:0.225}],assets:[]};
  expect(portableForge(d).native).toEqual(d.native);expect(portableForge(portableForge(d))).toEqual(portableForge(d));
});

it('native lighting author Undo and Redo preserve an unrelated peer edit and reject a competing recipe',()=>{
  const bake=structuredClone(base);
  bake.nativeLighting={skyPath:'sky/example',quality:'draft',environment:structuredClone(DEFAULT_ENVIRONMENT)};
  const peer=structuredClone(bake);peer.geometry[0].name='Partner room';
  const removed=mergeForge(bake,base,peer);
  expect(removed.nativeLighting).toBeUndefined();expect(removed.geometry[0].name).toBe('Partner room');
  const restored=mergeForge(base,bake,removed);
  expect(restored.nativeLighting).toEqual(bake.nativeLighting);expect(restored.geometry[0].name).toBe('Partner room');
  const competing=structuredClone(peer);competing.nativeLighting!.environment.ambientIntensity=0.5;
  expect(()=>mergeForge(bake,base,competing)).toThrow(/native lighting conflict/);
  expect(competing.nativeLighting!.environment.ambientIntensity).toBe(0.5);
  expect(mergeForge(bake,base,competing,true).nativeLighting).toBeUndefined();
  let state=historyReducer(initialHistory,{type:'load',project:project(base)});
  state=historyReducer(state,{type:'edit',project:project(bake),description:'Bake lighting'});
  state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:peer});
  state=historyReducer(state,{type:'undo'});
  expect(state.current?.quickForge?.nativeLighting).toBeUndefined();
  expect(state.current?.quickForge?.geometry[0].name).toBe('Partner room');
  state=historyReducer(state,{type:'redo'});
  expect(state.current?.quickForge?.nativeLighting).toEqual(bake.nativeLighting);
  expect(state.current?.quickForge?.geometry[0].name).toBe('Partner room');
});

it('keeps native quality synchronized and detaches an old bake when changing sky',()=>{
  const source:QuickForgeDocument={...base,skyPath:'sky/test',environment:structuredClone(DEFAULT_ENVIRONMENT),
    nativeLighting:{skyPath:'sky/test',quality:'draft',environment:structuredClone(DEFAULT_ENVIRONMENT)}};
  const final=setForgeQuality(source,'final');
  expect(final.nativeLighting?.quality).toBe(final.buildQuality);
  expect(source.nativeLighting?.quality).toBe('draft');
  expect(assignForgeSky(final,final.skyPath)).toBe(final);
  for(const path of [null,'sky/other']){
    const changed=assignForgeSky(final,path);
    expect(changed.nativeLighting).toBeUndefined();
    expect(changed.environment).toEqual(source.environment);
    const merged=mergeForge(final,changed,{...final,name:'Peer edit'});
    expect(merged.skyPath).toBe(path);
    expect(merged.nativeLighting).toBeUndefined();
    expect(mergeForge(changed,final,merged).nativeLighting).toEqual(final.nativeLighting);
    expect(()=>mergeForge(final,changed,source)).toThrow(/conflict/i);
  }
});
it('rebases shared lighting into compatible history without attaching it to an older sky',()=>{
  const initial=workshopExample(base);
  let state=historyReducer(initialHistory,{type:'load',project:project(initial)});
  const selectedSky=structuredClone(initial);selectedSky.skyPath='sky/example';
  state=historyReducer(state,{type:'edit',project:project(selectedSky),description:'Choose sky'});
  const peer=structuredClone(selectedSky);peer.nativeLighting={skyPath:'sky/example',quality:'draft',environment:structuredClone(DEFAULT_ENVIRONMENT)};peer.workshop!.brushes[1].name='Peer room';
  state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:peer});
  expect(state.current?.quickForge?.nativeLighting).toEqual(peer.nativeLighting);
  expect(state.past[0].quickForge?.skyPath).toBeNull();
  expect(state.past[0].quickForge?.nativeLighting).toBeUndefined();
  expect(state.past[0].quickForge?.workshop?.brushes[1].name).toBe('Peer room');
  for(const p of [...state.past,state.current!]){
    if(p.quickForge?.nativeLighting)expect(p.quickForge.nativeLighting.skyPath).toBe(p.quickForge.skyPath);
  }
  const earlier=structuredClone(initial);earlier.skyPath='sky/earlier';earlier.nativeLighting={...peer.nativeLighting,skyPath:'sky/earlier'};
  let previous=historyReducer(initialHistory,{type:'load',project:project(earlier)});
  previous=historyReducer(previous,{type:'edit',project:project(selectedSky),description:'Choose another sky'});
  previous=historyReducer(previous,{type:'forge-remote',projectId:'shared-project',document:peer});
  expect(previous.past[0].quickForge?.nativeLighting).toEqual(earlier.nativeLighting);
  expect(previous.past[0].quickForge?.skyPath).toBe('sky/earlier');
  expect(previous.past[0].quickForge?.workshop?.brushes[1].name).toBe('Peer room');
});


it('preserves complete Undo and Redo snapshots when locally verified native source is first admitted',()=>{
  for(const cacheVersion of [13,609]){
    const initial=structuredClone(base);if(cacheVersion===609)initial.runtimeId='chupathingyCe';
    let state=historyReducer(initialHistory,{type:'load',project:project(initial)});
    const moved=structuredClone(initial);moved.geometry[0].position[0]=2;
    state=historyReducer(state,{type:'edit',project:project(moved),description:'Move authored room'});
    const renamed=project(moved);renamed.title='Local title';
    state=historyReducer(state,{type:'edit',project:renamed,description:'Rename project'});
    state=historyReducer(state,{type:'undo'});
    const previousPast=structuredClone(state.past),previousFuture=structuredClone(state.future);
    const admitted=structuredClone(state.current!.quickForge!);
    admitted.native={source:{...(cacheVersion===609?{cacheVersion}:{}),inventorySha256:'a'.repeat(64),fieldTag:'weapons/pistol/pistol.weapon',fieldTagSha256:'b'.repeat(64),boundingRadius:0.1,templateTag:'scenery/rock.scenery',templateSha256:'c'.repeat(64),dependencies:{'scenery/rock.gbxmodel':'d'.repeat(64)},previewSha256:'e'.repeat(64),previewTagId:1,previewTagPath:'scenery/rock'},fields:[],assets:[]};
    state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:admitted});
    expect(state.current?.quickForge?.native).toEqual(admitted.native);expect(state.dirty).toBe(true);
    expect(state.past).toEqual(previousPast);expect(state.future).toEqual(previousFuture);
    const peer=structuredClone(admitted);peer.native!.fields=[{id:'pistolBoundingRadius',boundingRadius:0.3}];
    state=historyReducer(state,{type:'forge-remote',projectId:'shared-project',document:peer});
    expect(state.past).toEqual(previousPast);expect(state.future).toEqual(previousFuture);
    state=historyReducer(state,{type:'undo'});expect(state.current?.quickForge?.native).toBeUndefined();
    expect(state.current?.quickForge?.geometry[0].position).toEqual([0,0,0]);
    state=historyReducer(state,{type:'redo'});expect(state.current?.quickForge?.native).toEqual(peer.native);
    expect(state.current?.quickForge?.geometry[0].position).toEqual([2,0,0]);
    // First local admission must not relax the immutable-source network merge.
    expect(()=>mergeForge(moved,admitted,moved)).toThrow(/Native source admission changed/);
  }
});

it('copies a mixed spawner as one independent rotated formation and history step',()=>{
 const squad:NativeEncounterAppend={name:'guards',actorPath:'characters/marine',position:[-3,0,0],startActive:true,
   count:2,spacing:1,grid:{total:2,offset:0},spawner:{group:'alpha',respawnSeconds:5,health:2,weapon:'weapons/pistol/pistol'},
   patrol:{points:[{id:'watch',position:[-2.5,.5,0],facingRadians:0,weight:2,waitSeconds:[2,5]}]}};
 squad.combat=customizeCampaignCombat(squad);
 const entries:NativeEncounterAppend[]=[squad,{name:'scout',actorPath:'characters/grunt',position:[-3.5,1,0],
   spawner:{group:'alpha'},startActive:true},{name:'GUARDS_COPY1',actorPath:'characters/marine',position:[0,-4,0],startActive:true}];
 const before={...structuredClone(base),gameMode:'campaign' as const,campaignEncounters:entries};
 const original=JSON.stringify(entries);
 const inside=(p:[number,number,number])=>pointInsideForgeRoom(before,p);
 const copies=copyCampaignSpawner(entries,'guards',[2,0,0],90,true,inside);
 assert.deepEqual(copies.map(e=>e.name),['guards_copy2','scout_copy1']);
 assert.equal(copies[0].spawner!.group,copies[1].spawner!.group);
 assert.notEqual(copies[0].spawner!.group,'alpha');
 assert.equal(copies[0].spawner!.respawnSeconds,5);
 assert.deepEqual(copies[0].starts!.map(p=>p.position),[[2,0,0],[2,1,0]]);
 assert.deepEqual(copies[0].patrol!.points[0].position,[1,1,0]);
 assert.deepEqual(copies[0].patrol!.points[0].waitSeconds,[2,5]);
 assert.equal(copies[0].patrol!.points[0].facingRadians,Math.PI/2);
 assert.deepEqual(copies[0].combat!.points[1].position,[2,1,0]);
 assert.equal(copies[1].starts![0].position[0],.5);
 assert.ok(Math.abs(copies[1].starts![0].position[1])<1e-6);
 assert.equal(copyCampaignSpawner(entries,'scout',[0,0,0],0,false,inside).length,1);
 assert.throws(()=>copyCampaignSpawner(entries,'guards',[4.5,0,0],0,true,inside),/outside/);
 assert.throws(()=>copyCampaignSpawner(entries,'guards',[-3.5,-.5,0],0,true,inside),/overlaps/);
 assert.equal(JSON.stringify(entries),original);
 const next={...before,campaignEncounters:[...entries,...copies]};
 let history=historyReducer(initialHistory,{type:'load',project:project(before)});
 history=historyReducer(history,{type:'edit',description:'Copy campaign spawner',project:project(next)});
 history=historyReducer(history,{type:'undo'});
 assert.equal(history.current!.quickForge!.campaignEncounters!.length,3);
 history=historyReducer(history,{type:'redo'});
 const reopened=JSON.parse(JSON.stringify(history.current!.quickForge!));
 assert.equal(reopened.campaignEncounters.length,5);
 assert.deepEqual(campaignEncounterStarts(reopened.campaignEncounters[3]),copies[0].starts);
 assert.deepEqual(mergeForge(before,before,next).campaignEncounters,next.campaignEncounters);
 const peer={...before,campaignEncounters:entries.slice(1)};
 assert.throws(()=>mergeForge(before,peer,next),/campaign encounter/i);
});
it('scales campaign native population as one immutable source/history and conflict operation',()=>{
 const before={...structuredClone(base),gameMode:'campaign' as const,campaignEncounters:[{name:'marines',actorPath:'characters/marine',position:[1,2,3] as [number,number,number],startActive:false,count:4,spacing:1},{name:'flood',actorPath:'characters/flood',position:[5,2,3] as [number,number,number],startActive:false,count:2,spacing:1}]};
 const original=JSON.stringify(before),proposal=scaleCampaignDifficulty(before.campaignEncounters,.5,4);
 expect(proposal.changed).toBe(2);expect(proposal.rows.map(row=>row.after)).toEqual([[2,4],[1,2]]);expect(proposal.rows.every(row=>row.clamped)).toBe(true);
 expect(JSON.stringify(before)).toBe(original);expect(proposal.entries[0].position).toBe(before.campaignEncounters[0].position);
 const next={...before,campaignEncounters:proposal.entries};let history=historyReducer(initialHistory,{type:'load',project:project(before)});
 history=historyReducer(history,{type:'edit',project:project(next),description:'Scale campaign populations'});expect(history.past).toHaveLength(1);
 history=historyReducer(history,{type:'undo'});expect(history.current?.quickForge?.campaignEncounters).toEqual(before.campaignEncounters);
 history=historyReducer(history,{type:'redo'});expect(history.current?.quickForge?.campaignEncounters).toEqual(proposal.entries);
 expect(mergeForge(before,before,next).campaignEncounters).toEqual(proposal.entries);
 const peer={...before,campaignEncounters:scaleCampaignDifficulty(before.campaignEncounters,.25,1).entries};expect(()=>mergeForge(before,peer,next)).toThrow(/campaign encounter/i);
 const selected=scaleCampaignDifficulty(before.campaignEncounters,0,1,'flood');expect(selected.entries[0]).toBe(before.campaignEncounters[0]);expect(selected.rows).toHaveLength(1);expect(selected.rows[0].after).toEqual([0,2]);
 expect(scaleCampaignDifficulty(before.campaignEncounters,1,1).changed).toBe(0);
 for(const bad of [NaN,Infinity,-1,4.01])expect(()=>scaleCampaignDifficulty(before.campaignEncounters,bad,1)).toThrow();
 expect(()=>scaleCampaignDifficulty(before.campaignEncounters,1,1,'missing')).toThrow();expect(()=>scaleCampaignDifficulty([],1,1)).toThrow();
 expect(()=>scaleCampaignDifficulty([{...before.campaignEncounters[0],difficulty:{normal:5,insane:4}}],1,1)).toThrow();
});

it('campaign start source shares normal selection transforms, history, identity, hiding and native counts',()=>{
 const doc:QuickForgeDocument={...structuredClone(base),gameMode:'campaign',campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[4,3,.1],startActive:false,count:2,spacing:.75}]};
 const old=JSON.stringify(doc),nodes=forgeNodes(doc).filter(node=>node.type==='campaignStart');expect(nodes).toHaveLength(2);expect(nodes[0].value.position).toEqual([3.625,2.625,Math.fround(.1)]);
 const moved=mapForgeNodes(doc,node=>node.value.id===nodes[0].value.id?transformForgeNode(node,[5,4,.1],[0,0,Math.PI/2]):node);
 expect(JSON.stringify(doc)).toBe(old);expect(moved.campaignEncounters![0].starts![0]).toMatchObject({id:'grid-0',position:[5,4,.1],facingRadians:Math.PI/2});expect(campaignEncounterStarts(moved.campaignEncounters![0])[1]).toEqual(campaignEncounterStarts(doc.campaignEncounters![0])[1]);
 expect(forgeNodes(moved).find(node=>node.value.id===nodes[0].value.id)?.value.position).toEqual([5,4,.1]);
 const hidden=mapForgeNodes(moved,node=>node.value.id===nodes[1].value.id?{...node,value:{...node.value,visible:false,locked:true}} as typeof node:node);expect(hidden.campaignEncounters![0].count).toBe(2);expect(campaignEncounterStarts(hidden.campaignEncounters![0])).toHaveLength(2);
 expect(removeForgeNodes(hidden,[nodes[1].value.id]).campaignEncounters).toEqual(hidden.campaignEncounters);
 for(const [rotation,scale]of [[[1,0,0],[1,1,1]],[[0,0,0],[2,1,1]]] as [[number,number,number],[number,number,number]][])expect(()=>transformForgeNode(nodes[0],[0,0,0],rotation,scale)).toThrow(/XYZ position and Z/);
 const copied=duplicateForgeNodes(moved,[nodes[0].value.id]);expect(copied.document.campaignEncounters![0].starts).toHaveLength(3);expect(copied.ids[0]).not.toBe(nodes[0].value.id);expect(copied.document.campaignEncounters![0].starts![2].position).toEqual([6,5,.1]);
 const removed=removeForgeNodes(copied.document,copied.ids);expect(removed.campaignEncounters![0].starts).toEqual(moved.campaignEncounters![0].starts);
 expect(()=>removeForgeNodes(moved,nodes.map(node=>node.value.id))).toThrow(/at least one/);
 const bound={...moved,campaignEncounters:[{...moved.campaignEncounters![0],difficulty:{normal:2,insane:2}}]};expect(()=>removeForgeNodes(bound,[nodes[0].value.id])).toThrow(/Lower overrides/);
 let history=historyReducer(initialHistory,{type:'load',project:project(doc)});history=historyReducer(history,{type:'edit',project:project(moved),description:'Move authored AI start'});history=historyReducer(history,{type:'undo'});expect(history.current?.quickForge?.campaignEncounters?.[0].starts).toBeUndefined();history=historyReducer(history,{type:'redo'});expect(history.current?.quickForge?.campaignEncounters).toEqual(moved.campaignEncounters);
});


it('campaign behavior follows source history and peer conflicts without rewriting poses or defaults',()=>{
 const doc:QuickForgeDocument={...structuredClone(base),gameMode:'campaign',campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2}]};
 const starts=campaignEncounterStarts(doc.campaignEncounters![0]);const next=structuredClone(doc);next.campaignEncounters![0].behavior={initialState:'sleeping',returnState:'guarding'};
 expect(campaignEncounterStarts(next.campaignEncounters![0])).toEqual(starts);expect(doc.campaignEncounters![0].behavior).toBeUndefined();
 let h=historyReducer(initialHistory,{type:'load',project:project(doc)});h=historyReducer(h,{type:'edit',project:project(next),description:'Author AI behavior'});h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(doc.campaignEncounters);h=historyReducer(h,{type:'redo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(next.campaignEncounters);
 expect(mergeForge(doc,doc,next).campaignEncounters).toEqual(next.campaignEncounters);const peer=structuredClone(next);peer.campaignEncounters![0].behavior!.returnState='searching';expect(()=>mergeForge(doc,peer,next)).toThrow(/campaign encounter/i);
 for(const state of campaignAiStates.filter(s=>!s.startsWith('moving_')))expect(campaignEncounterStarts({...doc.campaignEncounters![0],behavior:{initialState:state,returnState:state}})).toEqual(starts);
 expect(()=>campaignEncounterStarts({...doc.campaignEncounters![0],behavior:{initialState:'attacking' as any,returnState:'alert'}})).toThrow(/supported native/);
});


it('native patrol source uses shared nodes, ordered ownership, locks, history and movement prerequisites',()=>{
 const entry={name:'patrol',actorPath:'characters/grunt',position:[0,0,0] as [number,number,number],startActive:false,count:2,behavior:{initialState:'moving_loop' as const,returnState:'guarding' as const},patrol:{points:[{id:'p0',position:[1,2,3] as [number,number,number],facingRadians:0,waitSeconds:[.5,1] as [number,number],weight:2},{id:'p1',position:[4,5,3] as [number,number,number],facingRadians:1,waitSeconds:[0,0] as [number,number],weight:1}]}};
 const doc:QuickForgeDocument={...structuredClone(base),gameMode:'campaign',campaignEncounters:[entry]},nodes=forgeNodes(doc).filter(n=>n.type==='campaignPatrol');expect(nodes).toHaveLength(2);
 const moved=mapForgeNodes(doc,n=>n.value.id===nodes[0].value.id?transformForgeNode(n,[3,2,3],[0,0,Math.PI/2]):n);expect(campaignPatrolPoints(moved.campaignEncounters![0])[0]).toMatchObject({id:'p0',position:[3,2,3],facingRadians:Math.PI/2,waitSeconds:[.5,1],weight:2});expect(entry.patrol.points[0].position).toEqual([1,2,3]);
 const duplicate=duplicateForgeNodes(moved,[nodes[0].value.id]);expect(campaignPatrolPoints(duplicate.document.campaignEncounters![0])).toHaveLength(3);const removed=removeForgeNodes(duplicate.document,duplicate.ids);expect(removed.campaignEncounters).toEqual(moved.campaignEncounters);expect(()=>removeForgeNodes(doc,[nodes[0].value.id])).toThrow(/enough patrol points/);
 const locked=mapForgeNodes(doc,n=>n.value.id===nodes[0].value.id?{...n,value:{...n.value,locked:true,visible:false}} as typeof n:n);expect(removeForgeNodes(locked,[nodes[0].value.id]).campaignEncounters).toEqual(locked.campaignEncounters);expect(campaignPatrolPoints(locked.campaignEncounters![0])).toHaveLength(2);
 let h=historyReducer(initialHistory,{type:'load',project:project(doc)});h=historyReducer(h,{type:'edit',project:project(moved),description:'Move patrol point'});h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(doc.campaignEncounters);h=historyReducer(h,{type:'redo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(moved.campaignEncounters);
 for(const state of campaignAiStates)expect(campaignPatrolPoints({...entry,behavior:{initialState:state,returnState:state}})).toHaveLength(2);
 expect(()=>campaignPatrolPoints({...entry,patrol:undefined})).toThrow(/enough patrol points/);expect(()=>campaignPatrolPoints({...entry,patrol:{points:[{...entry.patrol.points[0],waitSeconds:[2,1]}]}})).toThrow(/ordered/);
 expect(()=>campaignPatrolPoints({...entry,patrol:{points:[entry.patrol.points[0],entry.patrol.points[0]]}})).toThrow(/unique/);expect(campaignPatrolId(entry.name,'p0')).toBe(nodes[0].value.id);
});


it('combat source preserves actor starts and carries firing ownership history locks and tactical conflicts',()=>{
 const doc:QuickForgeDocument={...structuredClone(base),gameMode:'campaign',campaignEncounters:[{name:'guards',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:2}]};const before=JSON.stringify(doc),entry=doc.campaignEncounters![0],combat=customizeCampaignCombat(entry);expect(combat.points).toHaveLength(2);expect(entry.combat).toBeUndefined();const custom={...doc,campaignEncounters:[{...entry,combat}]};const node=forgeNodes(custom).find(n=>n.type==='campaignFiring')!;
 const moved=mapForgeNodes(custom,n=>n.value.id===node.value.id?transformForgeNode(n,[4,5,1],[0,0,0]):n);expect(moved.campaignEncounters![0].combat!.points[0].position).toEqual([4,5,1]);expect(moved.campaignEncounters![0].starts).toBeUndefined();expect(JSON.stringify(doc)).toBe(before);expect(()=>transformForgeNode(node,[0,0,0],[0,0,1])).toThrow(/XYZ only/);
 const duplicate=duplicateForgeNodes(moved,[node.value.id]);expect(campaignCombatPoints(duplicate.document.campaignEncounters![0])).toHaveLength(3);expect(removeForgeNodes(duplicate.document,duplicate.ids).campaignEncounters).toEqual(moved.campaignEncounters);const locked=mapForgeNodes(moved,n=>n.value.id===node.value.id?{...n,value:{...n.value,locked:true,visible:false}} as typeof n:n);expect(removeForgeNodes(locked,[node.value.id]).campaignEncounters).toEqual(locked.campaignEncounters);
 let h=historyReducer(initialHistory,{type:'load',project:project(custom)});h=historyReducer(h,{type:'edit',project:project(moved),description:'Move firing position'});h=historyReducer(h,{type:'undo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(custom.campaignEncounters);h=historyReducer(h,{type:'redo'});expect(h.current?.quickForge?.campaignEncounters).toEqual(moved.campaignEncounters);expect(mergeForge(custom,custom,moved).campaignEncounters).toEqual(moved.campaignEncounters);const peer=structuredClone(custom);peer.campaignEncounters[0].combat.groups.attacking=['z'];expect(()=>mergeForge(custom,peer,moved)).toThrow(/campaign encounter/i);
 expect(()=>campaignCombatPoints({...entry,combat:{...combat,points:[]}})).toThrow(/1–512/);expect(()=>campaignCombatPoints({...entry,combat:{...combat,groups:{...combat.groups,attacking:['a','a']}}})).toThrow(/distinct/);expect(()=>campaignCombatPoints({...entry,combat:{...combat,points:[{...combat.points[0],group:'aa'}]}})).toThrow(/native group/);expect(campaignCombatPoints(entry)).toEqual([]);
});


it('MCC search review requires explicit source adoption and retains incompatible drafts for Undo',()=>{
 const entry={name:'guards',actorPath:'actors/guard',position:[0,0,0] as [number,number,number],startActive:false};const combat=customizeCampaignCombat(entry);combat.groups.attacking=['a','z'];combat.groups.attackingSearch=['b'];combat.groups.defendingSearch=[];const before=JSON.stringify(combat),review=campaignMccSearchReview(combat);expect(review.changed).toBe(true);expect(review.groups.attackingSearch).toEqual(['a','b','z']);expect(review.groups.defendingSearch).toEqual(['a','z']);expect(JSON.stringify(combat)).toBe(before);expect(campaignMccSearchReview({...combat,groups:review.groups}).changed).toBe(false);
});

it('draws campaign patrols and tactical points without replacing existing starts or group choices',()=>{
  const squad={name:'guards',actorPath:'characters/grunt',startActive:true,position:[0,0,.25] as [number,number,number],count:2};
  const first=plotCampaignPoint(squad,'patrol',[2,1,.25],'a','p1');
  const second=plotCampaignPoint(first,'patrol',[2,6,.25],'a','p2');
  const route={...second,behavior:{initialState:'moving_loop' as const,returnState:'alert' as const}};
  const combat=plotCampaignPoint(route,'firing',[1,3,.5],'a','f1');
  const reviewed=plotCampaignPoint(combat,'firing',[1,3,.5],'c','f2');
  const reopened=JSON.parse(JSON.stringify(reviewed));
  assert.equal(campaignPatrolPoints(first).length,1);
  assert.equal(campaignPatrolPoints(reopened)[1].facingRadians,Math.PI/2);
  assert.deepEqual(campaignEncounterStarts(reopened),campaignEncounterStarts(squad));
  assert.deepEqual(campaignCombatPoints(reopened).map(p=>p.group),['a','a','a','c']);
  assert.deepEqual(reopened.combat.groups,customizeCampaignCombat(squad).groups);
  assert.deepEqual(reopened.behavior,route.behavior);
  assert.throws(()=>plotCampaignPoint(first,'patrol',[2,1,.25]),/different spot/);
  assert.throws(()=>plotCampaignPoint(reopened,'firing',[1,3,.5],'c'),/already/);
  assert.throws(()=>plotCampaignPoint(first,'patrol',[1,1,2049]),/inside/);
  assert.throws(()=>plotCampaignPoint(reopened,'firing',[3,7,0],'invalid'),/group/);
  let full=second;
  for(let i=2;i<32;i++)full=plotCampaignPoint(full,'patrol',[i,2,0]);
  assert.equal(campaignPatrolPoints(full).length,32);
  assert.throws(()=>plotCampaignPoint(full,'patrol',[90,0,0]),/32 patrol/);
});
