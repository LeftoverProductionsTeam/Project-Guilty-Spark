import { describe, expect, it } from 'vitest';
import { workshopExample } from './bspWorkshop';
import { cameraOutline, remoteCameras, creatorColor, workshopPresence, studioDifferences, type StudioView, type StudioCamera } from './studioClient';
import { DEFAULT_ENVIRONMENT } from './environment';
import type { QuickForgeDocument } from './forge';
const base: QuickForgeDocument = {
  schemaVersion: 1,
  name: 'shared',
  template: 'emptyArena',
  runtimeId: 'mccSteam',
  gameMode: 'slayer',
  skyPath: null,
  buildQuality: 'draft',
  geometry: [],
  materials: [],
  placements: [],
  spawns: [],
  objectives: [],
};

it('keeps camera guides separate from local views and requires an encrypted, supported host',()=>{
  const camera:StudioCamera={origin:[2,3,4],rays:[[1,0,0],[0,1,0],[-1,0,0],[0,-1,0]]};
  const person={id:'artist',name:'Artist',role:'editor' as const,online:true,camera};
  const view:StudioView={authorId:'self',sessionId:'test',document:base,peers:2,revision:0,lastAuthor:'self',
    detail:'',encrypted:true,cameraPresence:true,participants:[person,{...person,id:'self'},{...person,id:'away',online:false}]};
  const guides=remoteCameras(view);
  expect(guides.map(g=>g.name)).toEqual(['Artist']);
  const points=cameraOutline(guides[0].camera);
  expect(points).toHaveLength(16);
  expect(points.slice(0,4)).toEqual([[2,3,4],[5,3,4],[5,3,4],[2,6,4]]);
  expect(points.at(-1)).toEqual(points[1]);
  expect(remoteCameras({...view,encrypted:false})).toEqual([]);
  expect(remoteCameras({...view,cameraPresence:undefined})).toEqual([]);
  expect(remoteCameras(null)).toEqual([]);
});

it('shows only other online creators on Workshop volumes without invalidating unchanged polls', () => {
  const document = workshopExample({...base, materials:[{id:'surface',name:'metal',shaderPath:null,color:[1,1,1]}]});
  const person = (id:string, online=true) => ({
    id, name:id, role:'editor' as const, online, selectedObjects:['corridor','corridor','unknown'],
  });
  const view = {document, selectionPresence:true, authorId:'self',
    participants:[person('self'),person('Lee'),person('offline',false),person('Sam')]};
  const markers = workshopPresence(view,new Map());
  expect([...markers]).toEqual([['corridor',{names:'Lee, Sam',color:creatorColor('Lee')}]]);
  expect(workshopPresence(structuredClone(view),markers)).toBe(markers);
  expect(workshopPresence({...view,participants:[person('Sam')]},markers).get('corridor')?.names).toBe('Sam');
  expect(workshopPresence({...view,selectionPresence:false},markers).size).toBe(0);
  expect(workshopPresence(null,markers).size).toBe(0);
});
describe('shared conflict review', () => {
  it('shows campaign difficulty fields added only by a peer and removed locally',()=>{
    const mine=structuredClone(base),shared=structuredClone(base);
    mine.gameMode=shared.gameMode='campaign';
    mine.campaignEncounters=[{name:'patrol',actorPath:'characters/grunt',position:[0,0,0],startActive:false,count:4,spacing:.75}];
    shared.campaignEncounters=structuredClone(mine.campaignEncounters);
    shared.campaignEncounters[0].difficulty={normal:2,insane:4};
    const forward=studioDifferences(mine,shared).find(row=>row.target==='campaignEncounters/patrol/difficulty');
    expect(forward?.mine).toBe('(absent)');expect(forward?.shared).toContain('"normal":2');
    const reverse=studioDifferences(shared,mine).find(row=>row.target==='campaignEncounters/patrol/difficulty');
    expect(reverse?.shared).toBe('(absent)');
  });
  it('explains semantic field and publication conflicts without dumping tag bytes',()=>{
    const mine=structuredClone(base),shared=structuredClone(base);
    mine.native={source:{inventorySha256:'a'.repeat(64),fieldTag:'weapons/pistol/pistol.weapon',fieldTagSha256:'b'.repeat(64),boundingRadius:.1,templateTag:'boulder.scenery',templateSha256:'c'.repeat(64),dependencies:{},previewSha256:'d'.repeat(64),previewTagId:1,previewTagPath:'boulder'},fields:[{id:'pistolBoundingRadius',boundingRadius:.3}],assets:[{id:'asset',name:'Rock',sha256:'c'.repeat(64),bytes:Array(632).fill(0)}]};
    shared.native=structuredClone(mine.native);shared.native.fields[0].boundingRadius=.4;shared.native.assets=[];
    const rows=studioDifferences(mine,shared);
    expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({mine:'0.3',shared:'0.4'});expect(rows[1]).toMatchObject({shared:'Not published'});expect(JSON.stringify(rows).length).toBeLessThan(400);
  });
  it('shows remote additions, local deletions and scalar differences', () => {
    const shared = structuredClone(base);
    shared.name = 'other revision';
    shared.spawns.push({
      id: 'spawn',
      name: 'Start',
      position: [0, 0, 1],
      facing: 0,
      team: 0,
      gameModes: ['slayer'],
      visible: true,
      locked: false,
    });
    expect(studioDifferences(base, shared)).toEqual([
      { target: 'spawns/spawn', mine: 'Absent', shared: 'Present' },
      { target: 'name', mine: '"shared"', shared: '"other revision"' },
    ]);
  });
  it('does not report another PCs library identity as a shared conflict', () => {
    const mine = structuredClone(base);
    mine.placements.push({
      id: 'vehicle',
      name: 'Warthog',
      tagClass: 'vehi',
      tagPath: 'vehicles/warthog/mp_warthog',
      tagId: 1,
      sourceSha256: 'a'.repeat(64),
      sourceProjectId: 'local-only',
      position: [0, 0, 1],
      rotation: [0, 0, 0],
      team: 0,
      respawnSeconds: 30,
      visible: true,
      locked: false,
    });
    const shared = structuredClone(mine);
    shared.placements[0].sourceProjectId = null;
    expect(studioDifferences(mine, shared)).toEqual([]);
  });
  it('keeps a large conflict review bounded while retaining the full source separately', () => {
    const shared = structuredClone(base);
    shared.spawns = Array.from({ length: 100 }, (_, i) => ({
      id: String(i),
      name: 'Start',
      position: [i, 0, 1],
      facing: 0,
      team: 0,
      gameModes: ['slayer'],
      visible: true,
      locked: false,
    }));
    expect(studioDifferences(base, shared)).toHaveLength(12);
    expect(shared.spawns).toHaveLength(100);
  });
});

it('shows exact native bake differences rather than truncating matching recipe prefixes',()=>{
  const mine=structuredClone(base),shared=structuredClone(base);
  mine.nativeLighting={skyPath:'sky/example',quality:'draft',environment:structuredClone(DEFAULT_ENVIRONMENT)};
  shared.nativeLighting=structuredClone(mine.nativeLighting);
  shared.nativeLighting.environment.fogEnabled=true;shared.nativeLighting.environment.fogFar=200;
  expect(studioDifferences(mine,shared)).toEqual([
    {target:'nativeLighting/environment/fogEnabled',mine:'false',shared:'true'},
    {target:'nativeLighting/environment/fogFar',mine:'180',shared:'200'},
  ]);
  expect(studioDifferences(base,mine)).toEqual([{target:'nativeLighting',mine:'Absent',shared:'Present'}]);
});

it('shows base, local and shared logic values and prioritizes overlapping edits', () => {
  const ancestor = structuredClone(base);
  ancestor.logic = {schemaVersion:1,triggers:[],devices:[],rules:[
    {id:'timer',name:'Evacuate',enabled:true,once:false,event:{kind:'timer',seconds:5},actions:[]},
  ],handwrittenSources:[{filename:'arrival.hsc',content:'(script startup arrival (sleep 30))'}]};
  const mine = structuredClone(ancestor), remote = structuredClone(ancestor);
  mine.logic!.rules[0].event = {kind:'timer',seconds:8};
  remote.logic!.rules[0].event = {kind:'timer',seconds:10};
  remote.logic!.rules[0].once = true;
  mine.logic!.handwrittenSources![0].content = '(script startup arrival (sleep 60))';
  const rows = studioDifferences(mine,remote,ancestor);
  expect(rows[0]).toEqual({target:'Logic rules/timer/event',base:'{"kind":"timer","seconds":5}',
    mine:'{"kind":"timer","seconds":8}',shared:'{"kind":"timer","seconds":10}',overlapping:true});
  expect(rows.find(row=>row.target.endsWith('/once'))).toMatchObject({base:'false',mine:'false',shared:'true',overlapping:false});
  expect(rows.find(row=>row.target==='Logic source files/arrival.hsc/content')).toMatchObject({overlapping:false});
  expect(studioDifferences(mine,remote)[0]).not.toHaveProperty('base');
});

it('reports optional terrain edits in both directions without field order noise',()=>{
  const before=structuredClone(base),after=structuredClone(base);
  before.geometry=[{id:'slope',name:'Slope',kind:'terrain',visible:true,locked:false,position:[0,0,0],rotation:[0,0,0],dimensions:[2,2,2],steps:1,materialId:'ground'}];
  after.geometry=structuredClone(before.geometry);
  after.geometry[0].heights=[0,1,0,1];
  expect(studioDifferences(before,after)).toEqual([{target:'geometry/slope/heights',mine:'(absent)',shared:'[0,1,0,1]'}]);
  expect(studioDifferences(after,before)[0].shared).toBe('(absent)');
});
