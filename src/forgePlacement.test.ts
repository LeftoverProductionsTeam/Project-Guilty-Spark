import {describe,it,expect} from 'vitest';
import {makeFourPointHill,makeTeleporterPair} from './haloGametypeScenario';
import {forgeNodes,objectiveGroup,floorMarkerRepair,raisedMarker,objectiveFloor,duplicateForgeNodes,trackedMotionAxes,forgeAreaFits,teleportPlacement,blocksWorkshopEdit,pointInsideForgeRoom} from './forge';
import type {GeometryReport,QuickForgeDocument} from './forge';
const document:QuickForgeDocument={schemaVersion:1,name:'Placement test',template:'customBlank',runtimeId:'haloCustomEdition',gameMode:'slayer',skyPath:null,buildQuality:'draft',geometry:[{id:'room',name:'Room',kind:'room',position:[0,0,4],rotation:[0,0,0],dimensions:[24,32,8],materialId:'m',visible:true,locked:false,steps:4,heights:[]}],materials:[],placements:[],spawns:[],objectives:[]};
describe('Existing map placements',()=>{
  it('traces kit links once per source while keeping each repair location and stopping between files',async()=>{
    const {traceKitLinks}=await import('./components/EditionMaps');
    const root={group:'scnr',name:'levels/test'};
    const linked=(path:string,group='mode')=>({field:'model',reference:path,class:group,path,status:'matched' as const});
    const seen:string[]=[];
    const load=async({name}:{name:string})=>{
      seen.push(name);
      if(name===root.name)return [linked('units/marine'),linked('UNITS\\MARINE'),linked('units/marine','coll')];
      return [linked('LEVELS\\test','scnr'),{...linked('old.texture'),status:'missing' as const}];
    };
    const report=await traceKitLinks(root,load,()=>false,()=>{});
    expect(report.done).toBe(3);
    expect(report.edges).toBe(7);
    expect(report.problems.map(p=>p.owner.group)).toEqual(['mode','coll']);
    expect(report.problems[0].owner.parent).toBe(root);
    seen.length=0;
    const stopped=await traceKitLinks(root,load,()=>seen.length>0,()=>{});
    expect(stopped.stopped).toBe(true);
    expect(seen).toEqual([root.name]);
    await expect(traceKitLinks(root,async()=>{throw Error('stale source');},()=>false,()=>{})).rejects.toThrow('stale source');
  });
  it('recalculates block size from the active undo and redo range',async()=>{
    const {blockSize}=await import('./components/EditionMaps');
    const changes:Parameters<typeof blockSize>[1]=[
      {action:'duplicate',indices:[1]},{action:'move',indices:[2,0]},
      {action:'swap',indices:[0,1]},{action:'delete',indices:[2]},
      {action:'insert',indices:[0]},{action:'clear',indices:[]},{action:'add',indices:[]}
    ];
    expect(Array.from({length:8},(_,i)=>blockSize(2,changes.slice(0,i)))).toEqual([2,3,3,3,2,3,0,1]);
  });
  it('keeps nested source arrays and pageable fields at their native block paths',async()=>{
    const {sourceFieldRows}=await import('./components/EditionMaps');
    const rows=sourceFieldRows([
      {name:'body',type:'struct',fields:[{name:'parts',type:'block',count:3}]},
      {name:'slots',type:'array',count:2,elements:[
        [{name:'item',type:'ref',value:'example.weapon'}],[{name:'item',type:'ref',value:null}]
      ]},
      {name:'geometry',type:'resource',fields:[{name:'size',type:'long',value:0}]}
    ],'objects[2]');
    expect(rows.map(row=>row.path)).toEqual([
      'objects[2]/body','objects[2]/body/parts','objects[2]/slots','objects[2]/slots[0]/item',
      'objects[2]/slots[1]/item','objects[2]/geometry','objects[2]/geometry/size'
    ]);
    expect(rows[1].field.count).toBe(3);
    const nested=sourceFieldRows([{name:'a/b',type:'array',elements:[
      [{name:'mode#help',type:'short_enum'},{name:'mode',type:'pad'},{name:'mode!',type:'block'}],
      [{name:'mode',type:'block'}]
    ]}],'objects[2]');
    expect(nested.map(row=>row.path)).toEqual([
      'objects[2]/a\\b','objects[2]/a\\b[0]/mode#0','objects[2]/a\\b[0]/mode#2','objects[2]/a\\b[1]/mode'
    ]);
    expect(rows[6].field.value).toBe(0);
  });
  it('distinguishes matching embedded layouts from incomplete shell output',async()=>{
    const {layoutChanges}=await import('./components/EditionMaps');
    const header='Layout diff: a.weapon vs b.weapon\r\n\r\n';
    expect(layoutChanges(header+'  (same layout)\r\n')).toEqual([]);
    expect(()=>layoutChanges(header)).toThrow();
    const rows=layoutChanges(header+'  group_version: 1 -> 2\n  struct weapon at (root):\n    + offset : real @ 12\n    # parts : block max_count 3 -> 4');
    expect(rows[2].path).toBe('weapon at (root)');
    expect(rows[2].detail).toBe('Added · offset : real @ 12');
    expect(rows[3].detail).toBe('Limit changed · parts : block max_count 3 -> 4');
  });
  it('links loose dependencies only to an unambiguous native tag of the same class',async()=>{
    const {looseTargets}=await import('./components/EditionMaps');
    const link={field:'model',reference:'objects/rifle.model',class:'hlmt',path:'objects/rifle',status:'matched' as const};
    const tags:[number,string,string][]=[[30,'hlmt','Objects\\Rifle'],[31,'mode','objects\\rifle']];
    expect(looseTargets(tags,[link])[0].target?.[0]).toBe(30);
    expect(looseTargets(tags,[{...link,class:'weap'}])[0].target).toBeUndefined();
    expect(looseTargets([...tags,[42,'hlmt','objects/rifle']],[link])[0].target).toBeNull();
  });
  it('resolves Assembly overrides before shared definitions and ignores other builds',async()=>{
    const {assemblyFiles,assemblyFilename}=await import('./components/EditionMaps');
    const file=(folder:string,name:string)=>({name,webkitRelativePath:'Plugins/'+folder+'/'+name});
    for(const [game,folder,shared] of [
      ['Halo 2 · Xbox','Halo2Xbox','Halo2'],['Halo 2 · MCC','Halo2MCC','Halo2'],
      ['Halo 3','Halo3MCC','Halo3'],['Halo 3: ODST','ODSTMCC','ODST']
    ]){
      const override=file(folder,'SCNR.xml'),base=file(shared,'scnr.xml'),graph=file(shared,'jmad.xml');
      const files=[override,base,graph,file('Reach','jmad.xml'),file(folder+'/older','scnr.xml')];
      for(const order of [files,[...files].reverse()]){
        const plugins=assemblyFiles(game,order,true);
        expect(plugins.size).toBe(2);
        expect(plugins.get('scnr.xml')).toBe(override);
        expect(plugins.get('jmad.xml')).toBe(graph);
      }
      expect(()=>assemblyFiles(game,[base],true)).toThrow();
      expect(()=>assemblyFiles(game,[override,override],true)).toThrow();
    }
    expect(assemblyFilename('snd!')).toBe('snd!.xml');
    expect(assemblyFilename('<fx>')).toBe('_fx_.xml');
    expect(assemblyFilename('rmd ')).toBe('rmd.xml');
  });
  it('resolves palette choices by physical tag slot, class and path together',async()=>{
    const {paletteTarget}=await import('./components/EditionMaps');
    const map={native_slots:[21,0,400],tags:['scnr · Scenario','weap · shared','vehi · shared','weap · shared']};
    expect(paletteTarget(map,[400,'weap','shared'],'weap')).toBe(3);
    expect(paletteTarget(map,[0,'vehi','shared'],'vehi')).toBe(2);
    expect(paletteTarget(map,[0,'vehi','shared'],'weap')).toBeNull();
    expect(paletteTarget(map,[21,'weap','changed'],'weap')).toBeNull();
    expect(paletteTarget(map,[1,'weap','shared'],'weap')).toBeNull();
  });
  it('groups multiplayer markers without changing the native placement type',async()=>{
    const {markerGroup}=await import('./components/EditionMaps');
    expect(markerGroup('objects\\multi\\spawning\\respawn_point · 2')).toBe('Player spawns');
    expect(markerGroup('objects/multi/slayer/slayer_initial_spawn_point')).toBe('Player spawns');
    expect(markerGroup('objects/multi/ctf/ctf_respawn_zone')).toBe('Respawn zones');
    expect(markerGroup('objects/multi/teleporter/sender')).toBe('Teleporters');
    expect(markerGroup('objects/multi/koth/koth_hill')).toBe('Multiplayer objectives');
    expect(markerGroup('objects/vehicles/warthog')).toBe('');
    expect(markerGroup('objects/multi/wall_l/wall_l')).toBe('');
    expect(markerGroup('levels/multi/guardian/sky/sky')).toBe('');
  });
  it('copies edited loadout fields by role and rejects incompatible slots',async()=>{
    const {loadoutRows,copyLoadout}=await import('./components/EditionMaps');
    const [a,b,c]=['Profile 1 · intro','Profile 2 · respawn','Profile 3 · no gun'];
    const rows=loadoutRows([a+' · Primary weapon',a+' · Frag grenades',b+' · Frag grenades',
      b+' · Primary weapon',c+' · Frag grenades'].map(label=>({label})));
    const values=[9,2,1,6,3];
    expect(copyLoadout(rows,values,a,b)).toEqual([9,2,2,9,3]);
    expect(copyLoadout(rows,values,a,c)).toBeUndefined();
    expect(values).toEqual([9,2,1,6,3]);
  });
  it('copies selected profile settings atomically without replacing unrelated slots',async()=>{
    const {loadoutRows,applyProfileFields}=await import('./components/EditionMaps');
    const names=['Profile 1 · intro','Profile 2 · base','Profile 3 · checkpoint'];
    const fields=['Primary weapon','Primary loaded','Primary total'];
    const rows=loadoutRows(names.flatMap(n=>[...fields,'Health damage'].map(k=>({label:n+' · '+k}))));
    const values=[0,-1,-1,.1,5,7,24,.2,6,3,5,.3];
    expect(applyProfileFields(rows,values,names[0],names.slice(1),fields)).toEqual(
      [0,-1,-1,.1,0,-1,-1,.2,0,-1,-1,.3]);
    rows.get(names[2])!.delete('Primary total');
    expect(applyProfileFields(rows,values,names[0],names.slice(1),fields)).toBeUndefined();
    expect(values[4]).toBe(5);
  });
  it('gets the same Sierra 117 midpoint from a save reply and a fresh map read',async()=>{
    const {resizeGroup}=await import('./components/EditionMaps');
    const rows=[174.62085,174.72316].map(y=>({pose:[0,y,0,0,0,0,0,0]}));
    const midpoint=(input:typeof rows)=>resizeGroup(input,new Map(),[0,1],0.5,true)[1].after[1];
    expect(midpoint(rows)).toBe(174.6719970703125);
    expect(midpoint(rows)).toBe(midpoint(rows.map(({pose})=>({pose:pose.map(Math.fround)}))));
  });
  it('scales around the edited pivot without changing rotations, assets or timers',async()=>{
    const {resizeGroup}=await import('./components/EditionMaps');
    const rows=[{pose:[5,6,-2,1,2,3,7,0,90]},{pose:[0,0,0,0,0,0,4,1]}];
    const edits=new Map([[1,[3,2,4,0,0,0,6,1.5]]]);
    const batch=resizeGroup(rows,edits,[1,0],2,true);
    expect(batch).toEqual([{index:1,after:[3,2,4,0,0,0,6,3]},{index:0,after:[7,10,-8,1,2,3,7,2,90]}]);
    expect(edits.get(1)?.[7]).toBe(1.5);
    expect(rows[0].pose[7]).toBe(0);
    expect(resizeGroup(rows,edits,[1,0],1,true)).toEqual([]);
    for(const factor of [0,NaN,Infinity,0.01,100])
      expect(()=>resizeGroup(rows,edits,[1,0],factor,true)).toThrow();
    expect(()=>resizeGroup(rows,edits,[1,0],100,false)).not.toThrow();
    expect(()=>resizeGroup(rows,edits,[1,0],10000,false)).toThrow(/leave the map/);
  });
  it('names an out-of-room terminal and explains how to make it reachable',async()=>{
    const {roomPlacementProblem}=await import('./sourcePreflight');
    const doc:QuickForgeDocument={...document,placements:[{id:'gate',name:'Gate switch',tagClass:'ctrl',tagPath:'devices/gate',tagId:null,sourceProjectId:null,sourceSha256:null,position:[0,0,0],rotation:[0,0,0],team:0,respawnSeconds:0,visible:true,locked:true}]};
    const issue:GeometryReport['issues'][number]={code:'PLACEMENT_OUTSIDE_ROOM',message:'Outside',severity:'error',brushIds:['gate'],triangleIndices:[]};
    expect(roomPlacementProblem(doc,issue)).toMatch(/Gate switch.*Unlock.*above the floor.*aim/);
    expect(roomPlacementProblem(document,issue)).toBeUndefined();
  });
  it('selects the whole native squad with the chosen pivot first or refuses unsafe groups',async()=>{
    const {squadSelection}=await import('./components/EditionMaps');
    const start=(squad:number,frame=-1,owners=1)=>({pose:[0,0,0,0,0],ai:{squad,frame,owners,axes:5,choices:[]}});
    const rows=[start(0),start(20),start(0),start(0)];
    expect(squadSelection(rows,2)).toEqual([2,0,3]);
    expect(squadSelection(rows,1)).toEqual([]);
    expect(squadSelection([...rows,start(0,2)],2)).toEqual([]);
    expect(squadSelection([...rows,start(0,-1,2)],2)).toEqual([]);
  });
  it('copies loadouts by role in one reversible group without moving starts or resolving inherited defaults',async()=>{
    const {copyStartLoadout}=await import('./components/EditionMaps');
    const choices=['Primary weapon','Secondary weapon'].map(label=>({label,palette:'AI weapon',default:2}));
    const ai={frame:-1,owners:1,axes:4,choices};
    const target={...ai,axes:5,choices:[...choices].reverse()};
    const objects=[{ai,pose:[0,0,0,0,1,2]},{ai:target,pose:[1,2,3,4,.5,3,4]}];
    const edits=new Map([[0,[0,0,0,0,5,-1]],[1,[6,2,3,4,.5,3,4]]]);
    const batch=copyStartLoadout(objects,edits,[0,1]);
    expect(batch[1].after).toEqual([6,2,3,4,.5,-1,5]);
    expect(edits.get(1)).toEqual([6,2,3,4,.5,3,4]);
    expect(copyStartLoadout(objects,new Map(batch.map(e=>[e.index,e.after])),[0,1])).toEqual([]);
    target.choices.pop();
    expect(()=>copyStartLoadout(objects,edits,[0,1])).toThrow(/cannot use/);
    target.owners=2;
    expect(()=>copyStartLoadout(objects,edits,[0,1])).toThrow(/individual/);
  });
  it('turns a formation while keeping individual pitch and equipment, excluding shared starts',async()=>{
    const {transformPlacements,canGroupPlacement}=await import('./components/EditionMaps');
    for(const axes of [4,5]){
      const ai={axes,frame:-1,owners:1,choices:[]};
      const tail=axes===5?[.25,7,-1,2]:[7,-1,2];
      const objects=[{ai,pose:[1,1,1,0,...tail]},{ai,pose:[3,1,1,0,...tail]}];
      const edits=new Map([[1,[3,1,1,0,...tail.slice(0,-1),9]]]);
      const turn=Math.fround(Math.PI/2);
      const batch=transformPlacements(objects,edits,[0,1],[2,2,3,turn,...tail]);
      expect(batch[1].after[0]).toBeCloseTo(2);
      expect(batch[1].after.slice(1)).toEqual([4,3,turn,...edits.get(1)!.slice(4)]);
      objects[1].ai={...ai,frame:1};
      expect(()=>transformPlacements(objects,edits,[0,1],objects[0].pose)).toThrow(/coordinate systems/);
      ai.owners=2;
      expect(canGroupPlacement(objects[0])).toBe(false);
      expect(()=>transformPlacements(objects,edits,[0,1],objects[0].pose)).toThrow(/shared/);
    }
  });
  it('moves and rotates edited placements around the first selection without changing other fields',async()=>{
    const {transformPlacements}=await import('./components/EditionMaps');
    const objects=[{pose:[2,1,0,0,1,2,4]},{pose:[9,8,7,0,0,0]},{pose:[5,1,1,0,.2,.3,12]}];
    const edits=new Map([[2,[6,1,1,0,.2,.3,7]]]);
    const turn=Math.fround(Math.PI/2);
    const moved=transformPlacements(objects,edits,[0,2],[3,2,4,turn,1,2,4]);
    expect(moved.map(row=>row.index)).toEqual([0,2]);
    expect(moved[1].after[0]).toBeCloseTo(3,5);
    expect(moved[1].after.slice(1)).toEqual([6,5,turn,.2,.3,7]);
    expect(()=>transformPlacements(objects,edits,[0,2],[32768,1,0,0,1,2,4])).toThrow(/outside/);
    expect(edits.get(2)).toEqual([6,1,1,0,.2,.3,7]);
    expect(objects[2].pose).toEqual([5,1,1,0,.2,.3,12]);
  });
});
describe('QuickForge source placement containment',()=>{
  it('rejects wall/roof/exterior drops and accepts the interior',()=>{
    expect(pointInsideForgeRoom(document,[0,0,0.1])).toBe(true);
    for(const p of [[12,0,2],[0,0,8],[12,-11,8.1],[0,0,0],[NaN,0,1]])expect(pointInsideForgeRoom(document,p as [number,number,number])).toBe(false);
  });
  it('uses room rotation and preserves blank project authoring',()=>{
    const rotated=structuredClone(document);rotated.geometry[0].rotation=[0,0,Math.PI/2];
    expect(pointInsideForgeRoom(rotated,[15,0,1])).toBe(true);
    expect(pointInsideForgeRoom(rotated,[0,13,1])).toBe(false);
    expect(pointInsideForgeRoom({...document,geometry:[]},[100,100,1])).toBe(true);
  });
});

import {boxBrush, worldVertex, workshopExample} from './bspWorkshop';
import {forgeGeometryKey} from './forge';
describe('shared Workshop object authoring',()=>{
  it('places into transformed space and rejects solid interiors and the exterior',()=>{
    const room=boxBrush('space','space',[-4,-4,0],[4,4,5],'m');room.position=[12,-3,2];room.rotation=[.3,-.4,.8];room.scale=[2,.5,1.5];
    const solid={...boxBrush('solid','solid',[-1,-1,0],[1,1,2],'m'),position:room.position,rotation:room.rotation,scale:room.scale};
    const doc={...document,geometry:[],workshop:{schemaVersion:1 as const,brushes:[room,solid],portals:[]}};
    expect(pointInsideForgeRoom(doc,worldVertex(room,[3,0,1]))).toBe(true);
    expect(pointInsideForgeRoom(doc,worldVertex(room,[0,0,1]))).toBe(false);
    expect(pointInsideForgeRoom(doc,worldVertex(room,[0,0,3]))).toBe(true);
    expect(pointInsideForgeRoom(doc,worldVertex(room,[5,0,1]))).toBe(false);
  });
  it('uses the selected mode, separate team rooms and optional starts in the connected layout',()=>{
    const doc={...document,materials:[{id:'m',name:'surface',shaderPath:null,color:[.2,.3,.4] as [number,number,number]}]};
    expect(workshopExample(doc,false).spawns).toEqual([]);
    for(const gameMode of ['ctf','teamSlayer','king','slayer','race','oddball','campaign','zombie','firefight'] as const){
      const next=workshopExample({...doc,gameMode});
      expect(next.spawns).toHaveLength(['campaign','firefight','zombie'].includes(gameMode)?1:4);
      for(const start of next.spawns){
        expect(start.gameModes).toEqual([gameMode]);
        expect(pointInsideForgeRoom(next,start.position)).toBe(true);
        if(gameMode==='teamSlayer'||gameMode==='ctf'){
          expect(start.team).toBe(start.position[0]>20?1:0);
          expect(Math.cos(start.facing)).toBe(start.team===1?-1:1);
        }
      }
    }
  });
  it('keeps gameplay when generating example geometry and invalidates mesh only for source changes',()=>{
    const doc={...structuredClone(document),materials:[{id:'m',name:'surface',shaderPath:null,color:[.2,.3,.4] as [number,number,number]}],gameMode:'king' as const,spawns:[{id:'authored-start',name:'Keep me',position:[1,2,1] as [number,number,number],facing:.3,team:1,gameModes:['king'],visible:true,locked:false}],objectives:[{id:'hill',kind:'hill' as const,name:'Keep hill',position:[2,2,1] as [number,number,number],facing:0,team:0,sequence:0,visible:true,locked:false}]};
    const next=workshopExample(doc);expect(next.spawns).toEqual(doc.spawns);expect(next.objectives).toEqual(doc.objectives);expect(next.gameMode).toBe('king');expect(doc.geometry.length).toBe(1);
    const key=forgeGeometryKey(next);next.materials[0].name='bound material';next.materials[0].shaderPath='levels/test/tutorial/shaders/example_tutorial_metal_floor';expect(forgeGeometryKey(next)).toBe(key);next.spawns[0].position[0]+=1;expect(forgeGeometryKey(next)).toBe(key);next.workshop!.brushes[0].position[0]+=1;expect(forgeGeometryKey(next)).not.toBe(key);
  });
  it('inverts multi-axis legacy room rotation in the correct order',()=>{
    const doc=structuredClone(document),b=doc.geometry[0];b.rotation=[.7,-.5,.9];
    const brush={...boxBrush('b','space',[-12,-16,-4],[12,16,4],'m'),position:b.position,rotation:b.rotation};
    expect(pointInsideForgeRoom(doc,worldVertex(brush,[11,15,3]))).toBe(true);
    expect(pointInsideForgeRoom(doc,worldVertex(brush,[13,15,3]))).toBe(false);
  });
});

it('allows unfinished layouts in the Workshop without muting geometry or build errors',()=>{
  const issues=['SPAWN_MINIMUM','CTF_SETUP','HILL_REQUIRED','ODDBALL_REQUIRED','RACE_CHECKPOINTS','WORKSHOP_DISCONNECTED','WORKSHOP_SPAWN_CLEARANCE','INVALID_FACE','UNKNOWN_ERROR'].map(code=>({code,severity:'error' as const}));
  expect(issues.filter(blocksWorkshopEdit).map(issue=>issue.code)).toEqual(['INVALID_FACE','UNKNOWN_ERROR']);
  expect(issues.every(issue=>issue.severity==='error')).toBe(true);
  expect(blocksWorkshopEdit({severity:'warning',code:'INFO'})).toBe(false);
});

describe('grouped objective clearance',()=>{
  it('keeps grouped markers inside the room and separates copied hills',()=>{
    const floor=objectiveFloor([.19,.15,.23],.5);
    expect(floor).toEqual([0,0,.23]);
    const hill=makeFourPointHill(raisedMarker([0,0,0]),0,2.5,2.5);
    const [a,b]=teleportPlacement(document);
    const doc={...document,objectives:[...hill,...makeTeleporterPair(raisedMarker(a),raisedMarker(b),0)]};
    const copy=duplicateForgeNodes(doc,hill.map(o=>o.id)).document;
    expect(copy.objectives.every(o=>pointInsideForgeRoom(doc,o.position))).toBe(true);
    expect(copy.objectives.slice(-4).every(o=>o.team===1&&o.position[0]>2.5)).toBe(true);
    expect(doc.objectives).toHaveLength(6);
  });
  it('edits only a whole hill and protects locked corners, identity and room limits',()=>{
    const hill=makeFourPointHill([0,0,.1],0,2.5,2.5);
    const doc={...document,objectives:hill};
    const nodes=forgeNodes(doc).filter(n=>n.type==='objective');
    expect(objectiveGroup(doc,nodes.slice(1))).toBeUndefined();
    const group=objectiveGroup(doc,nodes)!;
    expect(group.center).toEqual([0,0,.1]);
    const wider=group.change('size',0,8);
    expect(wider.objectives.map(o=>Math.abs(o.position[0]))).toEqual([4,4,4,4]);
    expect(wider.objectives.map(o=>o.id)).toEqual(hill.map(o=>o.id));
    expect(()=>group.change('center',0,11)).toThrow(/inside/);
    expect(()=>group.change('center',2,0)).toThrow(/floor/);
    expect(hill[0].position[0]).toBe(-2.5);
    hill[0].locked=true;
    expect(()=>objectiveGroup(doc,nodes)!.change('size',1,2)).toThrow(/Unlock/);
  });
  it('translates a whole channel together and changes just the exit heading',()=>{
    const pair=makeTeleporterPair([0,0,.1],[4,0,.1],0);
    const doc={...document,objectives:pair};
    const group=objectiveGroup(doc,forgeNodes(doc).filter(n=>n.type==='objective'))!;
    expect(group.change('center',1,-6).objectives.map(o=>o.position)).toEqual([[0,-6,.1],[4,-6,.1]]);
    expect(group.change('facing',2,90).objectives.map(o=>o.facing)).toEqual([0,Math.PI/2]);
    expect(()=>group.change('size',0,1)).toThrow();
  });
  it('repairs only identified legacy floor markers, preserving the source and other errors',()=>{
    const objectives=makeFourPointHill([0,0,0],0);
    objectives[1].locked=true;
    objectives[2].position[0]=12;
    objectives[3].position[2]=-.5;
    const doc={...document,objectives};
    const report:GeometryReport={valid:false,vertices:0,triangles:0,closedComponents:0,sourceSha256:'',
      issues:[{code:'PLACEMENT_OUTSIDE_ROOM',severity:'error',message:'Outside',triangleIndices:[],brushIds:objectives.map(o=>o.id)}]};
    const result=floorMarkerRepair(doc,report)!;
    expect(result.ids).toEqual([objectives[0].id]);
    expect(result.document.objectives[0].position[2]).toBe(.1);
    expect(objectives[0].position[2]).toBe(0);
    expect(result.document.objectives.slice(1)).toEqual(objectives.slice(1));
    expect(floorMarkerRepair(result.document,report)).toBeUndefined();
  });
  it('preserves the requested entrance and turns the exit away from walls',()=>{
    expect(teleportPlacement(document,[10,0,0])).toEqual([[10,0,0],[6,0,0]]);
    expect(forgeAreaFits(document,[10,0,0],2.5)).toBe(false);
    expect(()=>teleportPlacement(document,[11.9,0,0])).toThrow(/open floor/);
  });
  it('uses the translated room floor and avoids solids and previous pairs',()=>{
    const room=boxBrush('room','space',[15,-6,2],[25,6,6],'m');
    const solid=boxBrush('block','solid',[23,-1,2],[25,1,5],'m');
    const doc={...document,geometry:[],workshop:{schemaVersion:1 as const,brushes:[room,solid],portals:[]}};
    const pair=teleportPlacement(doc);
    expect(pair).toEqual([[20,0,2],[16,0,2]]);
    let id=0;
    const placed={...doc,objectives:makeTeleporterPair(pair[0],pair[1],0,()=>String(++id))};
    expect(teleportPlacement(placed).every(p=>p[1]!==0||![16,20].includes(p[0]))).toBe(true);
    expect(()=>teleportPlacement(placed,pair[0])).toThrow(/other teleporters/);
  });
  it('rejects a blocked exit without mutating the project',()=>{
    const small=structuredClone(document);
    small.geometry[0].dimensions=[3,3,8];
    expect(()=>teleportPlacement(small)).toThrow(/four units/);
    expect(small.objectives).toEqual([]);
  });
});

it('reads wand pads, stick-only and dual inputs without blending hands or extra axes',()=>{
 expect(trackedMotionAxes([.4,-.8])).toEqual([.4,-.8]);
 expect(trackedMotionAxes([.4,-.8,0,0])).toEqual([.4,-.8]);
 expect(trackedMotionAxes([0,0,.5,.7])).toEqual([.5,.7]);
 expect(trackedMotionAxes([.8,.6,-.5,0,1,1])).toEqual([-.5,0]);
 expect(trackedMotionAxes([NaN,Infinity])).toEqual([0,0]);
});
