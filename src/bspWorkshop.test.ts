import { describe, it, expect, assert } from 'vitest';
import type { Vec3 } from './types';
import {connectDoor,setDevicePositionControl,addCampaignFight,readCampaignFight,combatStages,workshopFightItems} from './nativeLogic';
import {backAndForthOrders,plotCampaignPoint,campaignPatrolPoints,type NativeEncounterAppend} from './nativeOperations';
import {
  placeWorkshopPrimitive,placeLibrarySection,saveVolumePrefab,tunnelDefaults,sectionNames,
  finishWorkshopSpaces,transformWorkshopSet,workshopWalls,worldFaceNormal,
  pointInsideWorkshop, reviewSquadPatrol, reviewWorkshopPatrol, reviewWorkshopPassage, patrolWorkshopPassage,
  boxBrush, passageEndsAvailable,
  clipBrush, workshopCutLine, cutWorkshopVolume,
  extrudeFace,
  rampBrush,
  worldVertex,
  workshopPivot,
  localVertex,
  viewAxes,
  snapNumber,
  workshopFromPrimitives,
  workshopSurfaceSelection,
  drawWorkshopShape,
  renameWorkshopBrush,
  moveWorkshopVertices, workshopPartFace,
  joinWorkshopFaces, passageClearance,
  connectWorkshopRooms, connectWorkshopBend, updateWorkshopVolume, duplicateWorkshopVolume, matchPortalFit,
  workshopPortalSection,
  addWorkshopPortal,
} from './bspWorkshop';
import { beginProjectMutation, projectMutationPending } from './projectMutation';
import { cross, sub, dot } from './bspWorkshop';
import type { BspBrush } from './bspWorkshop';
import {workshopSpawnerGroups,remainingSquadPoints,copyWorkshopSet,applyWorkshopSet,forgeNodes,workshopRoomContents,removeForgeNodes,duplicateForgeNodes,forgePlayerStart,workshopArrivalArea,lineUpCampaignStarts,mapForgeNodes,transformForgeNode,type QuickForgeDocument} from './forge';
import {campaignEncounterStarts,customizeCampaignCombat} from './nativeOperations';
function volume(b: BspBrush) {
  return b.faces.reduce(
    (sum, f) =>
      sum +
      f.vertices
        .slice(1, -1)
        .reduce(
          (s, i, j) =>
            s + dot(b.vertices[f.vertices[0]], cross(b.vertices[i], b.vertices[f.vertices[j + 2]])) / 6,
          0,
        ),
    0,
  );
}
function manifold(b: BspBrush) {
  const edges = new Map<string, string[]>();
  for (const f of b.faces)
    for (let i = 0; i < f.vertices.length; i++) {
      const a = f.vertices[i],
        c = f.vertices[(i + 1) % f.vertices.length],
        key = [Math.min(a, c), Math.max(a, c)].join(':');
      edges.set(key, [...(edges.get(key) ?? []), `${a}:${c}`]);
    }
  return [...edges.values()].every((v) => v.length === 2 && v[0] !== v[1]);
}
describe('Campaign start rows',()=>{
  function fixture(){
    const source={schemaVersion:1 as const,brushes:[],portals:[]};
    const room=drawWorkshopShape(source,'room',[-8,-6,0],[8,6,5],'m','first');
    const other=drawWorkshopShape(source,'room',[12,-6,0],[28,6,5],'m','second');
    const doc={gameMode:'campaign',workshop:{...source,brushes:[room,other]},placements:[],
      spawns:[forgePlayerStart('campaign',0,[1,-1,0]),forgePlayerStart('campaign',1,[3,-1,0]),forgePlayerStart('campaign',2,[18,1,0])]} as unknown as QuickForgeDocument;
    return {room,doc};
  }
  it('adds an editable objective area away from starts without duplicating or changing source',()=>{
    const {room,doc}=fixture();
    const {document,id}=workshopArrivalArea(doc,room);
    const area=document.logic!.triggers[0];
    expect(area).toMatchObject({id,name:room.name,dimensions:[2,2,1]});
    expect(area.position[2]).toBe(.5);
    expect(area.position[0]).not.toBe(0);
    expect(doc.logic).toBeUndefined();
    expect(()=>workshopArrivalArea(document,room)).toThrow(/already occupies/);
    area.nativeName='destination';
    const other=document.workshop!.brushes[1];
    const revised=workshopArrivalArea(document,other,id);
    expect(revised.document.logic!.triggers).toEqual([{...area,position:[20,0,.5]}]);
    expect(area.position[0]).not.toBe(20);
    area.locked=true;
    expect(()=>workshopArrivalArea(document,other,id)).toThrow(/unlocked/);
    expect(()=>workshopArrivalArea({...doc,gameMode:'slayer'},room)).toThrow(/campaign/);
  });
  it('moves only this room, keeps identities and adds the missing positions without mutating history',()=>{
    const {room,doc}=fixture();
    const before=JSON.stringify(doc);
    const row=lineUpCampaignStarts(doc,room,4,0,2);
    expect(row.map(s=>s.position)).toEqual([[0,-3,.1],[0,-1,.1],[18,1,.1],[0,1,.1],[0,3,.1]]);
    expect(row.slice(0,3).map(s=>s.id)).toEqual(doc.spawns.map(s=>s.id));
    expect(row[2]).toBe(doc.spawns[2]);
    expect(new Set(row.map(s=>s.id)).size).toBe(5);
    expect(JSON.stringify(doc)).toBe(before);
    const turned=lineUpCampaignStarts({...doc,spawns:[]},room,2,90,3);
    expect(turned.map(s=>s.position[0])).toEqual([1.5,-1.5]);
    expect(turned.every(s=>s.facing===Math.PI/2)).toBe(true);
  });
  it('recovers stranded starts without adding players or moving valid starts',()=>{
    const {room,doc}=fixture();
    doc.spawns[0].position=[0,-11,.1];
    const fixed=doc.spawns.slice(1),saved=structuredClone(doc);
    const row=lineUpCampaignStarts(doc,room,1,0,2,true);
    expect(row[0]).toEqual({...doc.spawns[0],position:[0,0,.1],facing:0});
    expect(row.slice(1)).toEqual(fixed);
    expect(doc).toEqual(saved);
    doc.spawns[0].locked=true;
    expect(()=>lineUpCampaignStarts(doc,room,1,0,2,true)).toThrow(/unlock/);
    expect(()=>lineUpCampaignStarts(doc,room,2,0,2,true)).toThrow(/changed/);
  });
  it('refuses losing starts or walking through a blocked exit lane',()=>{
    const {room,doc}=fixture();
    const row=lineUpCampaignStarts(doc,room,4,0,2);
    expect(()=>lineUpCampaignStarts({...doc,spawns:row},room,2,0,2)).toThrow(/at least 4/);
    expect(()=>lineUpCampaignStarts(doc,room,4,0,5)).toThrow(/more room/);
    doc.spawns[0].locked=true;
    expect(()=>lineUpCampaignStarts(doc,room,2,0,2)).toThrow(/unlock/);
    doc.spawns[0].locked=false;
    doc.placements.push({position:[1,1,0]} as QuickForgeDocument['placements'][number]);
    expect(()=>lineUpCampaignStarts(doc,room,2,0,2)).toThrow(/walk forward/);
    expect(doc.spawns[0].position).toEqual([1,-1,.1]);
  });
});

describe('editable Workshop source', () => {
  it('draws the same named room, corridor and ramp sources available in the demo', () => {
    const source = {schemaVersion: 1 as const, brushes: [], portals: []};
    const a = drawWorkshopShape(source, 'room', [-8, -6, 0], [8, 6, 5], 'm', 'a');
    const b = drawWorkshopShape({...source, brushes: [a]}, 'room', [20, -6, 0], [36, 6, 5], 'm', 'b');
    const corridor = drawWorkshopShape(source, 'corridor', [7, -2, 0], [21, 2, 3], 'm', 'c');
    const ramp = drawWorkshopShape(source, 'ramp', [-3, -3, 0], [3, 1, 1.5], 'm', 'r');
    expect([a.name, b.name, corridor.name, ramp.name]).toEqual(['Room 1', 'Room 2', 'Corridor 1', 'Ramp 1']);
    expect([a.role, b.role, corridor.role, ramp.role]).toEqual(['space', 'space', 'space', 'solid']);
    expect(manifold(ramp)).toBe(true);
    const renamed = renameWorkshopBrush(a, '  Control room  ');
    expect(renamed.name).toBe('Control room'); expect(renamed.id).toBe(a.id); expect(renamed.faces).toEqual(a.faces);
    expect(a.name).toBe('Room 1');
    for (const name of ['', '\n', 'bad\u0000name', '🙂'.repeat(26)]) expect(() => renameWorkshopBrush(a, name)).toThrow();
  });
  it('returns to the same walls after moving or deleting a blocker, never a fallback room',()=>{
    const a=boxBrush('a','space',[0,0,0],[4,4,4],'m');
    const b=boxBrush('b','space',[8,0,0],[12,4,4],'m');
    const solid=boxBrush('block','solid',[5,0,0],[6,4,4],'m');
    const ends={from:a.id,wall:a.faces[0].id,to:b.id,end:b.faces[1].id};
    expect(passageEndsAvailable([b,solid,a],ends)).toBe(true);
    expect(passageEndsAvailable([a,b],ends)).toBe(true);
    expect(passageEndsAvailable([a,solid],ends)).toBe(false);
    expect(passageEndsAvailable([a,{...b,faces:b.faces.slice(2)}],ends)).toBe(false);
    expect(passageEndsAvailable([a,{...b,role:'solid'}],ends)).toBe(false);
  });
  it('keeps perspective and orthographic pivots on the same transformed volume or selected face', () => {
    const brush=boxBrush('box','solid',[-2,-3,0],[2,3,4],'metal');
    brush.position=[8,9,10];brush.rotation=[.1,.2,.7];brush.scale=[2,3,4];
    const all=brush.vertices.map(vertex=>worldVertex(brush,vertex));
    expect(workshopPivot(brush)).toEqual(all.reduce((center,p)=>center.map((v,k)=>v+p[k]/all.length) as [number,number,number],[0,0,0] as [number,number,number]));
    const selected=brush.faces[3].vertices,pivot=workshopPivot(brush,selected);
    for(let k=0;k<3;k++)expect(pivot[k]).toBeCloseTo(selected.reduce((sum,index)=>sum+all[index][k]/selected.length,0),8);
    expect(workshopPivot(brush,[...selected,...selected])).toEqual(pivot);
    expect(()=>workshopPivot(brush,[999])).toThrow(/no longer exist/);
  });
  it('moves only the selected source vertices along world axes under rotated nonuniform transforms', () => {
    const b = boxBrush('box', 'space', [-1, -1, 0], [1, 1, 2], 'm');
    b.rotation = [0.1, 0.2, 0.5]; b.scale = [2, 3, 4]; b.position = [5, 6, 7];
    const before = structuredClone(b), selected = b.faces[3].vertices;
    const moved = moveWorkshopVertices(b, selected, [1, -2, 0.5]);
    for (let i = 0; i < b.vertices.length; i++) {
      const a = worldVertex(b, b.vertices[i]), next = worldVertex(moved, moved.vertices[i]);
      next.forEach((value, k) => expect(value - a[k]).toBeCloseTo(selected.includes(i) ? [1, -2, 0.5][k] : 0, 8));
    }
    expect(b).toEqual(before); expect(moved.faces).toEqual(b.faces);
    expect(() => moveWorkshopVertices(b, [999], [1, 0, 0])).toThrow();
    expect(() => moveWorkshopVertices(b, [0], [Infinity, 0, 0])).toThrow();
  });
  it('raises one outer corner of an extruded wall, keeping a closed volume and its roof finish', () => {
    const room = boxBrush('room', 'space', [-8, -6, 0], [8, 6, 5], 'm');
    const extension = extrudeFace(room, 'face-5', 2, 'extension');
    const roof = extension.faces.find(f => f.vertices.every(i => extension.vertices[i][2] === 5))!;
    roof.materialId = 'roof';
    roof.uvScale = [2, 3]; roof.uvOffset = [0.1, -2]; roof.uvRotation = 45;
    const before = structuredClone(extension);
    const corner = extension.faces.find(f => f.id === 'end')!.vertices.find(i => extension.vertices[i][2] === 5)!;
    const next = moveWorkshopVertices(extension, [corner], [0, 0, 1]);
    expect(next.vertices[corner][2]).toBe(6);
    expect(extension).toEqual(before);
    expect(next.faces).toHaveLength(7);
    const panels = next.faces.filter(f => f.materialId === 'roof');
    expect(panels).toHaveLength(2);
    for (const f of panels) {
      expect(f.vertices).toHaveLength(3);
      expect(f).toEqual({...roof, id:f.id, vertices:f.vertices});
    }
    expect(manifold(next)).toBe(true);
    expect(volume(next)).toBeGreaterThan(volume(extension));
    for (const f of next.faces) {
      const normal = worldFaceNormal(next, f);
      next.vertices.forEach((p,i) => {
        const distance = dot(normal, sub(p, next.vertices[f.vertices[0]]));
        expect(distance).toBeLessThanOrEqual(1e-5);
        if (f.vertices.includes(i)) expect(Math.abs(distance)).toBeLessThanOrEqual(1e-5);
      });
    }
  });
  it('reverses a corner stroke across a flat wall after serialization, including a clipped roof', () => {
    const box = boxBrush('b', 'space', [-4,-4,0], [4,4,5], 'metal');
    for (const b of [box, clipBrush(box,[1,1,0],6,'bevel')]) {
      const roof = b.faces.find(f => f.id === 'face-1')!;
      for (const corner of roof.vertices) {
        const raised = moveWorkshopVertices(b,[corner],[0,0,1]);
        const saved: BspBrush = JSON.parse(JSON.stringify(raised));
        const lowered = moveWorkshopVertices(saved,[corner],[0,0,-2]);
        expect(manifold(lowered)).toBe(true);
        expect(lowered).toEqual(moveWorkshopVertices(b,[corner],[0,0,-1]));
        expect(moveWorkshopVertices(lowered,[corner],[0,0,1])).toEqual(b);
      }
    }
  });
  it('preserves painted diagonals, keeps the moved handle and protects fitted portals', () => {
    const b = boxBrush('b', 'space', [-4,-4,0], [4,4,5], 'metal');
    const source = (faceId:string) => ({schemaVersion:1 as const, brushes:[b], portals:[{
      id:'portal', materialId:'portal', fit:{brushId:b.id, faceId, fraction:.5},
      points:workshopPortalSection(b,faceId,.5),
    }]});
    const moved = moveWorkshopVertices(b,[7],[0,0,-1]);
    expect(workshopPartFace(moved,[4,6],'face-1')).toBe('face-1');
    expect(workshopPartFace(b,[4,6],'face-1')).toBeUndefined();
    const active = workshopPartFace(moved,[7],'face-1');
    expect(moved.faces.find(f => f.id === active)?.vertices).toContain(7);
    expect(active).not.toBe('face-1');
    expect(() => updateWorkshopVolume(source('face-1'), moved)).toThrow(/fitted portal/);
    const passage = source('face-3');
    const next = updateWorkshopVolume(passage, moved);
    expect(next.portals[0].points).toHaveLength(5);
    expect(next.portals[0].fit).toEqual(passage.portals[0].fit);
    const painted = {...moved, faces:moved.faces.map(f => f.id === active ? {...f,materialId:'stone'} : f)};
    const flat = moveWorkshopVertices(painted,[7],[0,0,1]);
    expect(flat.faces).toEqual(painted.faces);
    expect(manifold(flat)).toBe(true);
    const restored = updateWorkshopVolume(next, flat).portals[0];
    expect(restored.fit).toEqual(passage.portals[0].fit);
    expect(restored.points).toHaveLength(4);
    // A cyclic shift of the first point is valid. Reversed winding is not.
    expect(matchPortalFit(b, restored.points)).toEqual(restored.fit);
  });
  it('resolves a clicked evaluated face only against its current source brush', () => {
    const brush = boxBrush('room', 'space', [-2, -2, 0], [2, 2, 3], 'metal');
    const source = {schemaVersion: 1 as const, brushes: [brush], portals: []};
    const pick = {brushId: brush.id, faceId: brush.faces[0].id};
    const selection = workshopSurfaceSelection(source, pick)!;
    expect(selection.vertices).toEqual(brush.faces[0].vertices);
    selection.vertices.reverse();
    expect(selection.vertices).not.toEqual(brush.faces[0].vertices);
    expect(workshopSurfaceSelection(source, {...pick, brushId: 'foreign'})).toBeNull();
    expect(workshopSurfaceSelection(source, {...pick, faceId: 'stale-face'})).toBeNull();
    expect(workshopSurfaceSelection({...source, brushes: []}, pick)).toBeNull();
    expect(workshopSurfaceSelection(undefined, pick)).toBeNull();
    expect(workshopSurfaceSelection(source, null)).toBeNull();
  });
  it('creates a closed box and true triangular ramp with positive solid orientation', () => {
    const b = boxBrush('box', 'space', [-1, -2, 0], [1, 2, 3], 'metal');
    expect(volume(b)).toBe(24);
    expect(manifold(b)).toBe(true);
    const r = rampBrush('ramp', [-1, -2, 0], [1, 2, 3], 'metal');
    expect(volume(r)).toBe(12);
    expect(manifold(r)).toBe(true);
    expect(r.vertices.length).toBe(6);
  });
  it('preserves local/world coordinates under all rotation axes and nonuniform scale', () => {
    const b = boxBrush('b', 'solid', [0, 0, 0], [2, 2, 2], 'm');
    b.position = [4, -8, 7];
    b.rotation = [0.12, -0.3, 0.95];
    b.scale = [0.5, 2, 3];
    const point: [number, number, number] = [0.2, 0.8, 1.3],
      world = worldVertex(b, point);
    localVertex(b, world).forEach((x, k) => expect(x).toBeCloseTo(point[k], 10));
    expect(viewAxes).toEqual({ top: [0, 1, 2], front: [0, 2, 1], side: [1, 2, 0] });
    expect(snapNumber(-1.26, 0.5)).toBe(-1.5);
  });
  it('clips a volume with a real closing face while retaining original face UVs', () => {
    const b = boxBrush('b', 'solid', [-2, -2, -2], [2, 2, 2], 'm');
    b.faces[0].uvScale = [2, 3];
    b.faces[0].uvOffset = [0.2, 0.3];
    b.faces[0].uvRotation = 45;
    const clipped = clipBrush(b, [1, 0, 0], 0, 'cap');
    expect(volume(clipped)).toBeCloseTo(32);
    expect(manifold(clipped)).toBe(true);
    expect(clipped.faces.find((f) => f.id === 'face-0')).toMatchObject({
      uvScale: [2, 3],
      uvOffset: [0.2, 0.3],
      uvRotation: 45,
    });
    expect(clipped.faces.find((f) => f.id === 'cap')).toBeTruthy();
    expect(b.vertices.length).toBe(8);
    expect(() => clipBrush(b, [0, 0, 0], 0, 'cap')).toThrow();
    expect(() => clipBrush(b, [1, 0, 0], 50, 'cap')).toThrow();
    expect(() => clipBrush(b, [1, 0, 0], -50, 'cap')).toThrow();
  });
  it('splits rotated and scaled volumes on a drawn world line in every flat view',()=>{
    const b=boxBrush('source','space',[-2,-2,-2],[2,2,2],'old');
    b.position=[3,5,7];b.rotation=[0.12,0.6,-0.22];b.scale=[2,0.7,1.1];b.worldUv=true;
    const source={schemaVersion:1 as const,brushes:[b],portals:[]};
    for(const view of ['top','front','side'] as const){
      const [x,y]=viewAxes[view];
      const start:[number,number,number]=[...b.position],end:[number,number,number]=[...b.position];
      start[x]-=3;start[y]-=1;end[x]+=3;end[y]+=1;
      const plane=workshopCutLine(b,view,start,end);
      const result=cutWorkshopVolume(source,b.id,plane,'both','stone');
      expect(result.brushes).toHaveLength(2);
      expect(result.brushes[0].id).toBe(b.id);
      expect(result.brushes[1].id).not.toBe(b.id);
      expect(result.portals).toBe(source.portals);
      expect(volume(result.brushes[0])+volume(result.brushes[1])).toBeCloseTo(volume(b),8);
      for(const [index,part] of result.brushes.entries()){
        expect(manifold(part)).toBe(true);
        expect(part.worldUv).toBe(true);
        expect(part.faces.at(-1)?.materialId).toBe('stone');
        expect(part.faces.slice(0,-1).every(f=>f.materialId==='old')).toBe(true);
        for(const v of part.vertices){
          const p=worldVertex(part,v);
          const side=3*(p[y]-start[y])-(p[x]-start[x]);
          expect(side*(index?1:-1)).toBeGreaterThanOrEqual(-1e-7);
        }
      }
      const single=cutWorkshopVolume(source,b.id,plane,'positive','stone');
      expect(single.brushes[0].vertices).toEqual(result.brushes[1].vertices);
    }
    expect(b.faces).toHaveLength(6);
    expect(()=>workshopCutLine(b,'top',[0,0,0],[0,0,1])).toThrow();
    expect(()=>cutWorkshopVolume({...source,brushes:Array(64).fill(b)},b.id,{normal:[1,0,0],distance:0},'both','stone')).toThrow(/free volume/);
  });
  it('closes diagonal cuts through existing edges and refuses tangencies',()=>{
    const b=boxBrush('s','solid',[-1,-1,-1],[1,1,1],'metal');
    const source={schemaVersion:1 as const,brushes:[b],portals:[]};
    const cut=cutWorkshopVolume(source,'s',{normal:[1,-1,0],distance:0},'both','wood');
    for(const part of cut.brushes){
      expect(volume(part)).toBeCloseTo(4);
      expect(manifold(part)).toBe(true);
    }
    expect(()=>cutWorkshopVolume(source,'s',{normal:[1,0,0],distance:1},'both','wood')).toThrow();
  });
  it('extrudes the selected polygon into a separate convex source brush', () => {
    const b = boxBrush('b', 'space', [-1, -1, 0], [1, 1, 2], 'm'),
      e = extrudeFace(b, 'face-3', 5, 'extruded');
    expect(volume(e)).toBeCloseTo(20);
    expect(manifold(e)).toBe(true);
    expect(e.vertices.every((v) => v[0] >= 1)).toBe(true);
    expect(e.faces.every((f) => f.materialId === 'm')).toBe(true);
    expect(() => extrudeFace(b, 'missing', 2, 'e')).toThrow();
    expect(() => extrudeFace(b, 'face-3', 0, 'e')).toThrow();
  });
  it('extrudes a scaled sloped face along its world normal by the requested distance',()=>{
    const b=rampBrush('s',[-1,-1,0],[1,1,2],'metal');
    b.rotation=[.17,-.35,.6];b.scale=[2,3,.5];b.position=[5,-10,2];
    const e=extrudeFace(b,'face-1',4,'ramp');
    const [a,c,d]=e.vertices.map(v=>worldVertex(e,v));
    const delta=sub(worldVertex(e,e.vertices[4]),a);
    expect(Math.hypot(...delta)).toBeCloseTo(4);
    expect(dot(delta,sub(c,a))).toBeCloseTo(0);
    expect(dot(delta,sub(d,a))).toBeCloseTo(0);
    expect(manifold(e)).toBe(true);
  });
  it('measures usable passage width on the authored polygon and fits the requested headroom',()=>{
    const opening={width:6,height:4};
    expect(passageClearance('rectangle',opening,4,7)).toMatchObject({usable:6,widenTo:7});
    expect(passageClearance('rectangle',opening,4.1,7)).toMatchObject({usable:0,widenTo:null});
    expect(passageClearance('gallery',opening,2.5,6)).toMatchObject({usable:6,widenTo:null});
    expect(passageClearance('gallery',opening,3.25,5)!.usable).toBeCloseTo(4.6);
    expect(passageClearance('gallery',opening,4,5)!.usable).toBeCloseTo(3.2);
    expect(passageClearance('arch',opening,4,1)).toMatchObject({usable:0,widenTo:null});
    expect(passageClearance('arch',opening,NaN,1)).toBeNull();
    // Midway along the last straight facet, not a circular approximation.
    const headroom=4*(2.5+Math.sin(3*Math.PI/8))/3.5;
    const arch=passageClearance('arch',opening,headroom,3)!;
    expect(arch.usable).toBeCloseTo(3*Math.cos(3*Math.PI/8),8);
    const width=arch.widenTo!;
    expect(passageClearance('arch',{...opening,width},headroom,3)!.usable).toBeGreaterThanOrEqual(3);
    const a=boxBrush('a','space',[-8,-6,0],[8,6,5],'m');
    const b=boxBrush('b','space',[20,-6,0],[36,6,5],'m');
    expect(()=>joinWorkshopFaces(a,'face-3',b,'face-5','c','Hall',undefined,
      {width,height:4,shape:'arch'})).toThrow(/12 wide/);
  });
  it('fits a smaller opening to the shared span of unequal offset walls and keeps portal winding', () => {
    const a = boxBrush('a','space',[-8,-6,0],[8,6,5],'m');
    const b = boxBrush('b','space',[20,-1,0],[36,9,4],'m');
    const fit = (width:number,height:number) => joinWorkshopFaces(a,'face-3',b,'face-5','c','Hall',undefined,{width,height});
    const hall = fit(6,4);
    expect(manifold(hall)).toBe(true);
    expect(volume(hall)).toBeCloseTo(12.25*6*4);
    expect(Math.min(...hall.vertices.map(v=>v[1]))).toBeCloseTo(-0.5);
    expect(workshopPortalSection(hall,'end',0.5).every(p=>Math.abs(p[0]-14)<1e-5)).toBe(true);
    expect(()=>fit(8,3)).toThrow(/7 wide/);
    expect(()=>fit(4,5)).toThrow(/4 high/);
    b.position[2]+=1;
    expect(()=>fit(4,3)).toThrow(/floor heights/);
  });
  describe('upright passage bends',()=>{
    function rooms(){
      const a=boxBrush('a','space',[-8,-6,0],[8,6,6],'stone');
      const b=boxBrush('b','space',[22,20,0],[34,36,6],'stone');
      const doc={workshop:{schemaVersion:1,brushes:[a,b],portals:[]},materials:[]} as unknown as QuickForgeDocument;
      return {a,b,doc};
    }
    it('paints sloped passage sets and shelf tunnels without changing routes, portals or saved finishes',()=>{
      const {doc,a,b}=rooms();
      doc.materials=['stone','deck','panels','roof','+sky'].map(id=>({id,name:id,shaderPath:null,color:[1,1,1] as [number,number,number]}));
      const finish={floor:'deck',walls:'panels',ceiling:'roof'};
      b.position=[-22,-8,4];
      for(const shape of ['arch','gallery','rectangle'] as const){
        const turn=connectWorkshopBend(doc,a,'face-3',b,'face-3','u','Return',.125,{width:6,height:4,shape,ramp:true,returnDepth:12});
        const source=turn.document.workshop!;
        const materials=turn.document.materials;
        const ids=turn.brushes.map(s=>s.id);
        const result=finishWorkshopSpaces(source,materials,ids,finish);
        assert.equal(result.portals,source.portals);
        assert.equal(result.brushes[0],a);
        assert.equal(result.brushes[1],b);
        for(const segment of result.brushes.slice(2)){
          const original=source.brushes.find(s=>s.id===segment.id)!;
          assert.equal(segment.vertices,original.vertices);
          assert.equal(segment.faces.find(f=>f.id==='side-0')!.materialId,'deck');
          assert.equal(segment.faces.find(f=>f.id==='side-1')!.materialId,'panels');
          assert.equal(segment.faces.filter(f=>f.materialId==='roof').length,shape==='arch'?8:shape==='gallery'?3:1);
          assert.ok(original.faces.every(f=>f.materialId==='stone'));
          assert.deepEqual(segment.faces.map(f=>({...f,materialId:'stone'})),original.faces);
        }
        assert.deepEqual(reviewWorkshopPassage(doc.workshop!,result.brushes.slice(2),2,2),
          reviewWorkshopPassage(doc.workshop!,turn.brushes,2,2));
        const saved=saveVolumePrefab({...turn.document,workshop:result},ids[0],ids.slice(1),result.portals.map(p=>p.id));
        const reopened=JSON.parse(JSON.stringify(saved)) as typeof saved;
        const drop=placeLibrarySection({...doc,materials},'prefab:'+saved.id,[30,0,0],'stone',
          {prefabs:[reopened],tunnel:tunnelDefaults,passageMaterials:{floor:'roof'}});
        assert.ok(drop.document.workshop!.brushes.slice(2).every(s=>s.faces.find(f=>f.id==='side-0')!.materialId==='deck'));
        assert.equal(drop.document.workshop!.portals.length,2);
      }
      for(const key of ['corridor','gallery','bend','archedTunnel']){
        const placed=placeLibrarySection(doc,key,[0,0,0],'stone',{prefabs:[],tunnel:{...tunnelDefaults,heading:37},passageMaterials:finish});
        for(const part of placed.document.workshop!.brushes.slice(2)){
          assert.equal(part.faces.filter(f=>f.materialId==='deck').length,1);
          assert.ok(part.faces.some(f=>f.materialId==='roof'));
          assert.ok(part.faces.some(f=>f.materialId==='panels'));
        }
      }
      a.faces[1].materialId='+sky';
      const painted=finishWorkshopSpaces(doc.workshop!,doc.materials,['a'],finish);
      assert.equal(painted.brushes[0].faces[1].materialId,'+sky');
      assert.throws(()=>finishWorkshopSpaces(doc.workshop!,doc.materials,['a'],{walls:'+sky'}),/unavailable/);
      assert.throws(()=>finishWorkshopSpaces(doc.workshop!,doc.materials,['a'],{floor:'gone'}),/unavailable/);
    });
    it('fits sloped bends with level turns and checks floor clearance across the proposed route',()=>{
      for(const shape of ['rectangle','arch','gallery'] as const)for(const reverse of [false,true]){
        const {doc,a,b}=rooms();
        b.position=[0,6,5];
        const original=JSON.stringify(doc);
        const opening={width:6,height:4,shape,ramp:true};
        const result=reverse?connectWorkshopBend(doc,b,'face-2',a,'face-3','c','Bend',.125,opening):
          connectWorkshopBend(doc,a,'face-3',b,'face-2','c','Bend',.125,opening);
        const {brushes,grade,landing,corner,portals}=result;
        assert.equal(JSON.stringify(doc),original);
        assert.equal(brushes.length,4);
        assert.ok(Math.abs(grade-(reverse?-5:5)/(46-2*landing))<1e-8);
        assert.ok(Math.abs(corner[2]-(20-landing)*Math.abs(grade))<1e-8);
        for(const [i,brush] of brushes.entries()){
          assert.ok(manifold(brush)&&volume(brush)>0);
          const n=brush.vertices.length/2;
          if(i)assert.deepEqual(brush.vertices.slice(0,n),brushes[i-1].vertices.slice(n));
          for(const face of brush.faces){
            const normal=worldFaceNormal(brush,face);
            for(const index of face.vertices)
              assert.ok(Math.abs(dot(normal,sub(brush.vertices[index],brush.vertices[face.vertices[0]])))<1e-6);
          }
        }
        assert.equal(portals.length,2);
        portals.forEach((p,i)=>{
          const end=brushes[i?3:0];
          assert.equal(p.fit!.brushId,end.id);
          assert.deepEqual(workshopPortalSection(end,p.fit!.faceId,p.fit!.fraction),p.points);
        });
        const restored=JSON.parse(JSON.stringify(result.document.workshop));
        const path:[number,number,number][]=[[8,0,0],[28-landing,0,corner[2]],corner,[28,landing,corner[2]],[28,26,5]];
        assert.deepEqual(reviewWorkshopPatrol(restored,path,false,2,2,.25),[]);
        const trace=reviewWorkshopPassage(doc.workshop!,brushes,2,2);
        assert.deepEqual(trace.conflicts,[]);
        if(reverse)path.reverse();
        trace.route.forEach((p,i)=>assert.ok(Math.hypot(...sub(p,path[i]))<1e-6));
        const floor=(14-8)*Math.abs(grade);
        const lip=boxBrush('lip','solid',[14,.28,floor+1.88],[14.02,.38,floor+2.1],'stone');
        lip.name='Low beam';
        const crowded={...doc.workshop!,brushes:[a,b,lip]};
        const conflicts=reviewWorkshopPassage(crowded,brushes,2,2).conflicts;
        assert.equal(conflicts.length,1);
        assert.equal(conflicts[0].reason,'Blocked by Low beam');
        assert.equal(conflicts[0].from,reverse?3:0);
        assert.deepEqual(reviewWorkshopPassage(crowded,brushes,2,1.8).conflicts,[]);
        const wall=boxBrush('obstruction','solid',[14,-2,-2],[14.02,2,5],'stone');
        wall.name='Column';
        const blocked=reviewWorkshopPassage({...doc.workshop!,brushes:[a,b,wall]},brushes,2,2);
        assert.equal(blocked.conflicts.length,1);
        assert.equal(blocked.conflicts[0].reason,'Blocked by Column');
      }
      const {doc,a,b}=rooms();
      b.position=[0,0,4];
      const full={...doc,workshop:{...doc.workshop!,brushes:[a,...Array(60).fill(b)]}};
      assert.throws(()=>connectWorkshopBend(full,a,'face-3',b,'face-2','c','Hall',.125,{width:6,height:4,ramp:true}),/four free/);
      const flat=rooms();
      const turn=connectWorkshopBend(flat.doc,flat.a,'face-3',flat.b,'face-2','c','Hall',.125,{width:6,height:4});
      assert.equal(turn.brushes.length,2);
      assert.deepEqual(reviewWorkshopPassage(flat.doc.workshop!,turn.brushes,2,2).conflicts,[]);
      const far=boxBrush('far','space',[24,6,4],[40,18,10],'stone');
      const hall=joinWorkshopFaces(a,'face-3',far,'face-5','hall','Hall',.125,{width:4,height:4,diagonal:true,ramp:true});
      const diagonal=reviewWorkshopPassage({...doc.workshop!,brushes:[a,far]},[hall],2,2);
      assert.deepEqual(diagonal.conflicts,[]);
      assert.deepEqual(diagonal.route,[[8,0,0],[24,12,4]]);
      const angled=rooms();
      Object.assign(angled.b,boxBrush('b','space',[-6,0,0],[6,16,6],'stone'));
      angled.b.rotation[2]=-Math.PI/4;
      angled.b.position=[28+10*Math.SQRT2,10*Math.SQRT2,3];
      const slope=connectWorkshopBend(angled.doc,angled.a,'face-3',angled.b,'face-2','c','Hall',.125,{width:6,height:4,ramp:true,shape:'arch'},false);
      assert.ok(Math.abs(slope.angleDegrees-45)<1e-6);
      assert.equal(slope.portals.length,0);
      assert.deepEqual(reviewWorkshopPassage(angled.doc.workshop!,slope.brushes,2,2).conflicts,[]);
    });
    it('joins same-facing walls across a level return with optional ramps and checks the full route',()=>{
      for(const shape of ['rectangle','arch','gallery'] as const)for(const reverse of [false,true])for(const rise of [0,4]){
        const {doc,a,b}=rooms();
        b.position=[-22,-8,rise];
        const opening={width:6,height:4,shape,ramp:true,returnDepth:12};
        const result=connectWorkshopBend(doc,reverse?b:a,'face-3',reverse?a:b,'face-3','u','Return',.125,opening);
        const {brushes,portals,corner,landing,grade}=result;
        assert.equal(result.length,48);
        assert.equal(result.angleDegrees,180);
        assert.equal(brushes.length,rise?5:3);
        if(rise){
          assert.equal(brushes[0].vertices[0][2],reverse?rise:0);
          assert.equal(brushes.at(-1)!.vertices[brushes.at(-1)!.vertices.length/2][2],reverse?0:rise);
        }
        assert.equal(doc.workshop!.brushes.length,2);
        assert.ok(Math.abs(grade-(reverse?-rise:rise)/(28-2*landing))<1e-8);
        for(const [i,brush] of brushes.entries()){
          assert.ok(manifold(brush)&&volume(brush)>0);
          const n=brush.vertices.length/2;
          if(i)assert.deepEqual(brush.vertices.slice(0,n),brushes[i-1].vertices.slice(n));
        }
        assert.equal(portals.length,2);
        portals.forEach((p,i)=>{
          const end=brushes[i?brushes.length-1:0];
          assert.deepEqual(workshopPortalSection(end,p.fit!.faceId,p.fit!.fraction),p.points);
        });
        const path:[number,number,number][]=[[8,0,0],[24,0,corner[2]],[24,20,corner[2]],[12,20,rise]];
        if(rise){
          path.splice(3,0,[24-landing,20,corner[2]]);
          path.splice(1,0,[24-landing,0,corner[2]]);
        }
        if(reverse)path.reverse();
        const trace=reviewWorkshopPassage(doc.workshop!,brushes,2,2);
        assert.deepEqual(trace.conflicts,[]);
        assert.equal(trace.route.length,path.length);
        trace.route.forEach((p,i)=>assert.ok(Math.hypot(...sub(p,path[i]))<1e-6));
        const restored=JSON.parse(JSON.stringify(result.document.workshop));
        assert.deepEqual(reviewWorkshopPatrol(restored,path,false,2,2,.25),[]);
        const wall=boxBrush('column','solid',[22,10,-1],[26,10.05,6],'stone');
        assert.ok(reviewWorkshopPassage({...doc.workshop!,brushes:[a,b,wall]},brushes,2,2).conflicts.length);
      }
      const {doc,a,b}=rooms();
      const make=(returnDepth?:number)=>connectWorkshopBend(doc,a,'face-3',b,'face-3','u','Hall',.125,{width:6,height:4,returnDepth});
      assert.throws(()=>make(),/parallel/);
      assert.throws(()=>make(NaN),/positive/);
      assert.throws(()=>make(2),/short/);
      b.position=[-22,-23,0];
      assert.throws(()=>make(12),/door centers/);
      b.position=[-22,-8,0];
      doc.workshop!.brushes.push(...Array(60).fill(b));
      assert.throws(()=>make(12),/three free/);
    });
    it('creates and extends campaign patrols through fitted passages without replacing other orders',()=>{
      for(const reverse of [true,false]){
        const {a,b,doc}=rooms();
        b.position=[-22,-8,4];
        const squad:NativeEncounterAppend={name:'sentries',actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],startActive:true};
        const other={...squad,name:'guards'};
        doc.gameMode='campaign';
        doc.campaignEncounters=[squad,other];
        const turn=connectWorkshopBend(doc,a,'face-3',b,'face-3','u','Return',.125,{width:6,height:4,returnDepth:12,ramp:true,shape:'arch'});
        const assign=(source:QuickForgeDocument)=>patrolWorkshopPassage(source,turn.brushes,squad.name,reverse,1,1);
        const edited=assign(turn.document);
        assert.equal(edited.workshop,turn.document.workshop);
        assert.equal(edited.campaignEncounters![1],other);
        assert.equal(squad.patrol,undefined);
        const restored=JSON.parse(JSON.stringify(edited)) as QuickForgeDocument;
        const leader=restored.campaignEncounters![0];
        const points=campaignPatrolPoints(leader);
        assert.equal(points.length,6);
        assert.ok(Math.hypot(...sub(points[0].position,reverse?[12,20,4]:[8,0,0]))<1e-6);
        assert.deepEqual(leader.behavior,{initialState:'moving_loop_back_and_forth',returnState:'moving_loop_back_and_forth'});
        points[0].locked=true;
        const extended=patrolWorkshopPassage(restored,turn.brushes,squad.name,!reverse,1,1);
        const route=campaignPatrolPoints(extended.campaignEncounters![0]);
        assert.equal(route.length,11);
        assert.deepEqual(route.slice(0,6),points);
        assert.deepEqual(route[10].position,points[0].position);
        leader.behavior!.returnState='guarding';
        assert.throws(()=>assign(restored),/back and forth/);
        turn.document.workshop!.brushes.push(boxBrush('block','solid',[22,10,-1],[26,11,6],'stone'));
        assert.throws(()=>assign(turn.document),/Passage patrol/);
      }
      for(const offset of [0,12]){
        const {doc,a,b}=rooms();
        Object.assign(b,boxBrush('b','space',[24,offset-6,4],[40,offset+6,10],'stone'));
        doc.gameMode='campaign';
        doc.campaignEncounters=[{name:'guards',actorPath:'characters/grunt/grunt minor plasma pistol',position:[0,0,0],startActive:true}];
        const hall=joinWorkshopFaces(a,'face-3',b,'face-5','hall','Hall',.125,{width:4,height:4,diagonal:!!offset,ramp:true});
        const source=connectWorkshopRooms(doc,hall,true);
        const result=patrolWorkshopPassage(source,[hall],'guards',false,1,1);
        const route=campaignPatrolPoints(result.campaignEncounters![0]);
        assert.deepEqual(route.map(p=>p.position),[[8,0,0],[24,offset,4]]);
      }
    });
    it('shares the miter exactly and fits one portal outside each room in either direction',()=>{
      const {doc,a,b}=rooms();
      const opening={width:6,height:4};
      const forward=connectWorkshopBend(doc,a,'face-3',b,'face-2','c','Hall',0.125,opening);
      expect(forward.brushes[0].vertices.slice(4)).toEqual([[31,-3,0],[25,3,0],[25,3,4],[31,-3,4]]);
      expect(forward.portals[0].points.every(p=>Math.abs(p[0]-10.125)<1e-6)).toBe(true);
      expect(forward.portals[1].points.every(p=>Math.abs(p[1]-17.875)<1e-6)).toBe(true);
      for(const result of [forward,connectWorkshopBend(doc,b,'face-2',a,'face-3','c','Hall',0.125,opening)]){
        expect(result).toMatchObject({corner:[28,0,0],angleDegrees:90,length:40,legLengths:[20,20]});
        const [first,last]=result.brushes;
        expect(first.vertices.slice(4)).toEqual(last.vertices.slice(0,4));
        expect(result.document.workshop!.brushes).toEqual([a,b,first,last]);
        expect(result.document.materials).toHaveLength(1);
        expect(result.portals).toHaveLength(2);
        result.brushes.forEach((brush,i)=>{
          expect(manifold(brush)).toBe(true);
          expect(volume(brush)).toBeCloseTo(20.125*6*4);
          const portal=result.portals[i];
          expect(portal.fit).toMatchObject({brushId:brush.id,faceId:i===0?'base':'end'});
          expect(workshopPortalSection(brush,portal.fit!.faceId,portal.fit!.fraction)).toEqual(portal.points);
        });
      }
      expect(doc.workshop!.brushes).toHaveLength(2);
      expect(doc.workshop!.portals).toEqual([]);
      expect(doc.materials).toEqual([]);
    });
    it.each(['gallery','arch'] as const)('keeps the %s section perpendicular to both legs of a 45 degree bend',shape=>{
      const {a,b,doc}=rooms();
      Object.assign(b,boxBrush('b','space',[-6,0,0],[6,16,6],'stone'));
      b.rotation[2]=-Math.PI/4;
      b.position=[28+10*Math.SQRT2,10*Math.SQRT2,0];
      const {brushes,angleDegrees,length,portals,document}=connectWorkshopBend(
        doc,a,'face-3',b,'face-2','c','Passage',0.125,{width:6,height:4,shape},false);
      expect(angleDegrees).toBeCloseTo(45);
      expect(length).toBeCloseTo(40);
      expect(portals).toEqual([]);
      expect(document.materials).toEqual([]);
      const n=shape==='gallery'?6:11;
      expect(brushes[0].vertices.slice(n)).toEqual(brushes[1].vertices.slice(0,n));
      for(const brush of brushes){
        expect(manifold(brush)).toBe(true);
        expect(volume(brush)).toBeGreaterThan(0);
        for(let i=0;i<n;i++){
          const delta=sub(brush.vertices[n+i],brush.vertices[i]);
          expect(delta[2]).toBeCloseTo(0);
          expect(delta[1]).toBeCloseTo(brush===brushes[0]?0:delta[0]);
        }
      }
    });
    it('rejects invalid walls, backwards rays, mismatched floors, short inside legs and portal overflow',()=>{
      const {doc,a,b}=rooms();
      const bend=(face='face-2',width=6,portals=true)=>connectWorkshopBend(doc,a,'face-3',b,face,'c','Hall',0.125,{width,height:4},portals);
      expect(()=>bend('face-0')).toThrow(/upright/);
      expect(()=>bend('face-5')).toThrow(/parallel/);
      expect(()=>bend('face-4')).toThrow(/ahead/);
      expect(()=>bend('face-2',13)).toThrow(/fit/);
      expect(()=>bend('face-2',NaN)).toThrow(/positive/);
      b.position=[0,0,1];
      expect(()=>bend()).toThrow(/floor heights/);
      b.position=[-17,0,0];
      expect(()=>bend()).toThrow(/short/);
      b.position=[0,0,0];
      doc.workshop!.portals=Array(31).fill(bend().portals[0]);
      expect(()=>bend()).toThrow(/portal slots/);
      expect(bend('face-2',6,false).document.workshop!.portals).toHaveLength(31);
    });
  });
  it('connects disjoint walls in either direction with full diagonal clearance and sloped portals',()=>{
    const a=boxBrush('a','space',[-8,-6,0],[8,6,6],'stone');
    const b=boxBrush('b','space',[28,9,2],[44,21,8],'stone');
    const opening={width:6,height:4,ramp:true};
    expect(()=>joinWorkshopFaces(a,'face-3',b,'face-5','c','Hall',0.125,opening)).toThrow(/diagonal/);
    const diagonal={...opening,diagonal:true};
    expect(()=>joinWorkshopFaces(a,'face-3',b,'face-5','c','Hall',0.125,{...diagonal,width:10})).toThrow(/9.6 wide/);
    for(const hall of [joinWorkshopFaces(a,'face-3',b,'face-5','c','Hall',0.125,diagonal),
      joinWorkshopFaces(b,'face-5',a,'face-3','c','Hall',0.125,diagonal)]){
      expect(manifold(hall)).toBe(true);
      expect(volume(hall)).toBeCloseTo(20.25*7.5*4);
      const doc={workshop:{schemaVersion:1,brushes:[a,b],portals:[]},materials:[]} as unknown as QuickForgeDocument;
      const portals=connectWorkshopRooms(doc,hall,true).workshop!.portals;
      expect(portals).toHaveLength(2);
      for(const p of [...hall.vertices,...portals.flatMap(portal=>portal.points)]){
        const [x,y,z]=p;
        expect(Math.abs((x-8)*0.6-y*0.8)).toBeCloseTo(3);
        expect(Math.abs(z-(x-8)/10-2)).toBeCloseTo(2);
      }
    }
  });
  it.each([['arch',11],['gallery',6]] as const)('fits a sloped %s under clipped shoulders and cuts matching portals',(shape,count)=>{
    const a=boxBrush('a','space',[-8,-6,0],[8,6,6],'stone');
    const b=boxBrush('b','space',[20,6,1],[36,18,7],'stone');
    const fit=(brush:BspBrush,style:'arch'|'gallery'|'rectangle')=>
      joinWorkshopFaces(brush,'face-3',b,'face-5','link','Link',0.125,{width:4,height:4,ramp:true,diagonal:true,shape:style});
    const bevel=clipBrush(clipBrush(a,[0,1,1],6,'bevel'),[0,-1,1],6,'bevel');
    expect(()=>fit(bevel,'rectangle')).toThrow(/Opening fits/);
    const brush=fit(bevel,shape);
    expect(manifold(brush)).toBe(true);
    expect(volume(brush)).toBeGreaterThan(0);
    expect(brush.vertices).toHaveLength(count*2);
    const doc={workshop:{schemaVersion:1,brushes:[bevel,b],portals:[]},materials:[]} as unknown as QuickForgeDocument;
    const {portals}=connectWorkshopRooms(doc,brush,true).workshop!;
    expect(portals).toHaveLength(2);
    for(const {points} of portals){
      expect(points).toHaveLength(count);
      const heights=points.map(([x,,z])=>z-(x-8)/12);
      expect(Math.min(...heights)).toBeCloseTo(0);
      expect(Math.max(...heights)).toBeCloseTo(4);
      expect(Math.max(...points.map(([x,y])=>Math.abs(x-8-y)/Math.SQRT2))).toBeCloseTo(2);
    }
  });
  it('fits a ramp through clipped wall spans with exact floor heights at both thresholds',()=>{
    const a=clipBrush(boxBrush('a','space',[-8,-6,0],[8,6,5],'stone'),[0,1,1],7,'bevel');
    const b=clipBrush(boxBrush('b','space',[20,-6,2],[36,6,7],'stone'),[0,1,1],9,'bevel');
    const join=(width:number)=>joinWorkshopFaces(a,'face-3',b,'face-5','link','Link',0.125,{width,height:4,ramp:true});
    const ramp=join(6);
    const doc={workshop:{schemaVersion:1,brushes:[a,b],portals:[]},materials:[]} as unknown as QuickForgeDocument;
    const joined=connectWorkshopRooms(doc,ramp,true);
    expect(joined.workshop!.brushes).toHaveLength(3);
    expect(joined.materials.map(m=>m.name)).toEqual(['+exactportal']);
    expect(joined.workshop!.portals).toHaveLength(2);
    joined.workshop!.portals.forEach(({points},i)=>{
      expect(points).toHaveLength(4);
      const ys=points.map(p=>p[1]);
      expect(Math.max(...ys)-Math.min(...ys)).toBeCloseTo(6);
      for(const [x,,z] of points){
        expect(x).toBeCloseTo(i?18.5:9.5);
        expect(z-(x-8)/6).toBeCloseTo(z>3?4:0);
      }
    });
    const source=joined.workshop!;
    const moved=updateWorkshopVolume(source,{...ramp,position:[1,2,3],rotation:[0,0,Math.PI/2],scale:[1,2,1]});
    for(const [i,p] of moved.portals.entries()){
      expect(p.points.every(v=>Math.abs(v[1]-(i?20.5:11.5))<1e-5)).toBe(true);
      expect(matchPortalFit(moved.brushes[2],p.points)?.brushId).toBe(ramp.id);
      expect(matchPortalFit(a,p.points)).toBeUndefined();
    }
    const standalone={id:'fixed',points:source.portals[0].points,materialId:source.portals[0].materialId};
    expect(updateWorkshopVolume({...source,portals:[standalone]},moved.brushes[2]).portals[0]).toBe(standalone);
    const copy=duplicateWorkshopVolume(source,ramp.id,{...ramp,id:'copy',position:[0,8,0]});
    expect(copy.portals.map(p=>p.fit?.brushId)).toEqual(['link','link','copy','copy']);
    expect(new Set(copy.portals.map(p=>p.id)).size).toBe(4);
    const split=cutWorkshopVolume(source,ramp.id,{normal:[1,0,0],distance:14},'both','stone');
    expect(split.portals.map(p=>p.fit?.brushId)).toEqual(split.brushes.slice(2).map(b=>b.id));
    expect(()=>cutWorkshopVolume(source,ramp.id,{normal:[1,0,0],distance:14},'negative','stone')).toThrow(/portal/);
    expect(doc.workshop!.portals).toEqual([]);
    const fullDoc={...doc,workshop:{...doc.workshop!,portals:Array(31).fill(joined.workshop!.portals[0])}};
    expect(()=>connectWorkshopRooms(fullDoc,ramp,true)).toThrow(/slots/);
    expect(connectWorkshopRooms(fullDoc,ramp,false).workshop!.portals).toHaveLength(31);
    expect(manifold(ramp)).toBe(true);
    expect(volume(ramp)).toBeCloseTo(12.25*6*4);
    for(const i of [0,1,4,5]){
      const [x,,z]=ramp.vertices[i];
      expect(z).toBeCloseTo((x-8)/6);
    }
    expect(workshopPortalSection(ramp,'base',0.5)).toHaveLength(4);
    expect(()=>join(10)).toThrow(/9 wide/);
    const full=joinWorkshopFaces(a,'face-3',b,'face-5','link','Link');
    expect(manifold(full)).toBe(true);
    expect(full.faces).toHaveLength(7);
    expect(workshopPortalSection(full,'base',0.5)).toHaveLength(5);
  });
  it('joins matching opposed source walls with a closed overlapping corridor and refuses incompatible seams', () => {
    const a = boxBrush('a', 'space', [-8, -6, 0], [8, 6, 5], 'm');
    const b = boxBrush('b', 'space', [20, -6, 0], [36, 6, 5], 'm');
    a.faces[3].uvScale = [2, 3];
    const before = JSON.stringify([a, b]), corridor = joinWorkshopFaces(a, 'face-3', b, 'face-5', 'c', 'Hallway');
    expect(manifold(corridor)).toBe(true); expect(volume(corridor)).toBeCloseTo(12.25 * 12 * 5);
    expect(Math.min(...corridor.vertices.map(v => v[0]))).toBe(7.875);
    expect(Math.max(...corridor.vertices.map(v => v[0]))).toBe(20.125);
    expect(corridor.worldUv).toBe(true); expect(corridor.faces.every(f => f.uvScale[0] === 2 && f.uvScale[1] === 3)).toBe(true);
    expect(JSON.stringify([a, b])).toBe(before);
    expect(() => joinWorkshopFaces(a, 'face-3', b, 'face-3', 'bad', 'Bad')).toThrow(/parallel/);
    expect(() => joinWorkshopFaces(a, 'face-3', {...b, scale: [1, 0.5, 1]}, 'face-5', 'bad', 'Bad')).toThrow(/matching width/);
    expect(() => joinWorkshopFaces(a, 'face-3', a, 'face-5', 'bad', 'Bad')).toThrow(/different/);
  });
  it('keeps opposed saved quarter turns coplanar at a cave lip without snapping oblique ramps', () => {
    const room = {id:'r',name:'Room',kind:'room',visible:true,locked:false,steps:4,
      rotation:[0,0,0],position:[0,0,4],dimensions:[40,24,8],materialId:'m'};
    const tunnel = {...room,id:'tube',kind:'caveTunnel',position:[0,0,.82],dimensions:[12,12,1.6],
      steps:12,rotation:[0,0,-1.5707964]};
    const ramp = {...room,id:'rise',kind:'ramp',position:[7,0,.105],dimensions:[8,2,.21]};
    const convert = (yaw: number) => workshopFromPrimitives({
      geometry:[room,tunnel,{...ramp,rotation:[0,0,yaw]}],
    } as QuickForgeDocument).workshop!.brushes;
    const brushes = convert(Math.fround(Math.PI / 2));
    for (const face of brushes.slice(1,-1)) {
      expect(new Set(face.vertices.map(v => v[0]))).toEqual(new Set([-6,6]));
    }
    expect(new Set(brushes.at(-1)!.vertices.map(v => v[0]))).toEqual(new Set([-1,1]));
    expect(convert(Math.PI / 2 + .0001).at(-1)!.vertices.some(v => Math.abs(v[0]) > 1)).toBe(true);
  });
  it('converts a rotated legacy cave without filling its bore or clipping its rim', () => {
    const room = {id:'room', name:'Room', kind:'room' as const, position:[0,0,4] as const,
      rotation:[0,0,0] as const, dimensions:[24,32,8] as const, materialId:'m',
      visible:true, locked:false, steps:4, heights:[]};
    const cave = {...room, id:'cave', name:'Cave', kind:'caveTunnel' as const, steps:12,
      dimensions:[4,12,4], rotation:[.1,.3,.2]};
    const doc = {geometry:[room,cave],materials:[{id:'m',name:'Stone'}],gameMode:'slayer',
      placements:[{id:'pickup',tagClass:'weap',position:[6,0,1]}],
      spawns:[{id:'start',position:[0,0,4]}]} as unknown as QuickForgeDocument;
    const before = structuredClone(doc);
    const converted = workshopFromPrimitives(doc);
    expect(converted).toMatchObject({...before,geometry:[]});
    expect(converted.placements).not.toBe(doc.placements);
    expect(() => workshopFromPrimitives(converted)).toThrow(/already has Workshop/);
    const source = converted.workshop!;
    expect(source.brushes).toHaveLength(13);
    const sectors = source.brushes.slice(1);
    expect(sectors.every(sector => sector.role === 'solid' && manifold(sector) && volume(sector) > 0)).toBe(true);
    expect(sectors.reduce((sum, sector) => sum + volume(sector), 0)).toBeCloseTo(63);
    expect(pointInsideWorkshop(source, [0,0,4])).toBe(true);
    expect(pointInsideWorkshop(source, [1.65,.42,3.56])).toBe(false);
    expect(doc).toEqual(before);
    expect(() => workshopFromPrimitives({
      ...doc, geometry:[doc.geometry[0],{...doc.geometry[1],position:[0,14,4]}],
    })).toThrow(/whole cave shell/);
  });
  it('rejects incomplete or lossy cave conversions without changing the source', () => {
    const room = {id:'r',name:'Room',kind:'room',visible:true,locked:false,steps:4,
      rotation:[0,0,0],position:[0,0,4],dimensions:[24,32,8],materialId:'m'};
    const cave = {...room,id:'c',name:'Tunnel',kind:'caveTunnel',steps:12,dimensions:[4,12,4]};
    const terrain = {...room,id:'t',name:'Hill',kind:'terrain',terrainMaterials:['snow',...Array(15).fill('')]};
    function reject(geometry: unknown[], error: RegExp) {
      const doc = {geometry} as QuickForgeDocument;
      const before = structuredClone(doc);
      expect(() => workshopFromPrimitives(doc)).toThrow(error);
      expect(doc).toEqual(before);
    }
    reject([cave], /room shell/);
    reject([room,cave,terrain], /Hill.*painted cells/);
    reject([room,{...cave,steps:64}], /65 volumes.*64 source volumes/);
    reject([room,{...cave,locked:true}], /show and unlock/);
    reject([room,{...cave,visible:false}], /show and unlock/);
    reject([room,{...cave,position:[0,10,4]}], /TUNNEL_ROOM_UNCUT/);
    reject([room,{...cave,position:[0,-6,4]},
      {...cave,id:'other',position:[0,6,4],steps:16}], /TUNNEL_INCOMPATIBLE/);
  });
  it('retains pre-existing source rather than accepting unsupported primitive conversion', () => {
    const doc = {
      native: undefined,
      geometry: [
        {
          id: 'a',
          name: 'Terrain',
          kind: 'terrain',
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          dimensions: [8, 8, 2],
          materialId: 'm',
          steps: 4,
        },
      ],
      materials: [],
      placements: [],
    } as unknown as QuickForgeDocument;
    const before = JSON.stringify(doc);
    expect(() => workshopFromPrimitives(doc)).toThrow(/separate Workshop/);
    expect(JSON.stringify(doc)).toBe(before);
  });
  it('locks only the affected project until every concurrent local lease releases', () => {
    const a = beginProjectMutation('a'),
      b = beginProjectMutation('a');
    expect(projectMutationPending('a')).toBe(true);
    expect(projectMutationPending('b')).toBe(false);
    a();
    a();
    expect(projectMutationPending('a')).toBe(true);
    b();
    expect(projectMutationPending('a')).toBe(false);
  });
});

it('drop-in Workshop stairs preserve material density, have eight finite solid treads and undo as one source edit',()=>{
  const doc={workshop:{schemaVersion:1,brushes:[boxBrush('room','space',[-12,-12,0],[12,12,8],'metal')],portals:[]},materials:[{id:'metal'}],geometry:[],native:undefined} as unknown as QuickForgeDocument;
  const original=JSON.stringify(doc);const placed=placeWorkshopPrimitive(doc,'stairs',[1,2,0],'metal');
  expect(JSON.stringify(doc)).toBe(original);expect(placed.document.workshop!.brushes).toHaveLength(9);
  const steps=placed.document.workshop!.brushes.slice(1);expect(new Set(steps.map(s=>s.id)).size).toBe(8);
  expect(steps.map(s=>Math.max(...s.vertices.map(v=>worldVertex(s,v)[2])))).toEqual([.27,.52,.77,1.02,1.27,1.52,1.77,2.02]);
  for(const step of steps){expect(step.role).toBe('solid');expect(step.worldUv).toBe(true);expect(step.faces.every(face=>face.materialId==='metal')).toBe(true);expect(volume(step)).toBeGreaterThan(0);}
  for(const kind of ['room','wall','ramp','box'] as const){const next=placeWorkshopPrimitive(doc,kind,[2,3,0],'metal');expect(next.document.workshop!.brushes).toHaveLength(2);expect(next.document.workshop!.brushes[1].role).toBe(kind==='room'?'space':'solid');}
  expect(()=>placeWorkshopPrimitive(doc,'wall',[NaN,0,0],'metal')).toThrow(/position/);
  expect(()=>placeWorkshopPrimitive(doc,'wall',[0,0,0],'missing')).toThrow(/material/);
});

it.each(['sphereCut','boxCut'] as const)('%s opens a solid wall while respecting the existing room boundary',kind=>{
  const room=boxBrush('room','space',[-6,-6,0],[6,6,4],'metal');
  const wall=boxBrush('wall','solid',[-0.5,-4,0],[0.5,4,4],'metal');
  const doc={workshop:{schemaVersion:1,brushes:[room,wall],portals:[]},
    materials:[{id:'metal'}],geometry:[]} as unknown as QuickForgeDocument;
  const result=placeWorkshopPrimitive(doc,kind,[0,0,1],'metal').document.workshop!;
  expect(result.brushes[2].role).toBe('cut');
  expect(pointInsideWorkshop(doc.workshop!,[0,0,1])).toBe(false);
  expect(pointInsideWorkshop(result,[0,0,1])).toBe(true);
  expect(pointInsideWorkshop(result,[0,3.5,1])).toBe(false);
  expect(pointInsideWorkshop(result,[0,0,-1])).toBe(false);
});

it('sphere cave extends playable space through a room wall with closed convex source',()=>{
  const doc={workshop:{schemaVersion:1,brushes:[boxBrush('room','space',[-6,-6,-4],[6,6,4],'metal')],portals:[]},
    materials:[{id:'metal'}],geometry:[]} as unknown as QuickForgeDocument;
  const sphere=placeWorkshopPrimitive(doc,'sphere',[6.3,0,0],'metal').document.workshop!;
  const cave=sphere.brushes[1];
  expect(cave.role).toBe('space');
  expect(cave.vertices).toHaveLength(38);
  expect(cave.faces).toHaveLength(48);
  expect(volume(cave)).toBeGreaterThan(0);
  expect(pointInsideWorkshop(doc.workshop!,[8,0,0])).toBe(false);
  expect(pointInsideWorkshop(sphere,[8,0,0])).toBe(true);
  expect(pointInsideWorkshop(sphere,[9.4,0,0])).toBe(false);
  expect(sphere.brushes[0]).toEqual(doc.workshop!.brushes[0]);
});

it('adds a flat-floor cavern without changing the neighboring room source',()=>{
  const room=boxBrush('room','space',[-6,-6,0],[6,6,5],'metal');
  const doc={workshop:{schemaVersion:1,brushes:[room],portals:[]},
    materials:[{id:'metal'}],geometry:[]} as unknown as QuickForgeDocument;
  const result=placeWorkshopPrimitive(doc,'cavern',[6.5,0,0],'metal').document.workshop!;
  const cave=result.brushes[1];
  expect(cave.name).toBe('Cavern 1');
  expect(manifold(cave)).toBe(true);
  expect(volume(cave)).toBeGreaterThan(0);
  expect(cave.faces[0].vertices.every(index=>cave.vertices[index][2]===0)).toBe(true);
  expect(pointInsideWorkshop(result,[7,0,0.1])).toBe(true);
  expect(pointInsideWorkshop(result,[7,0,-0.05])).toBe(false);
  expect(result.brushes[0]).toEqual(room);
});

it('arched tunnel adds flat-floored playable space while keeping the authored room intact',()=>{
  const room=boxBrush('room','space',[-6,-6,0],[6,6,4],'metal');
  const doc={workshop:{schemaVersion:1,brushes:[room],portals:[]},
    materials:[{id:'metal'}],geometry:[]} as unknown as QuickForgeDocument;
  const source=placeWorkshopPrimitive(doc,'archedTunnel',[0,7,0],'metal').document.workshop!;
  expect(volume(source.brushes[1])).toBeGreaterThan(0);
  expect(pointInsideWorkshop(source,[0,10,.2])).toBe(true);
  expect(pointInsideWorkshop(source,[1.95,10,3])).toBe(false);
  expect(pointInsideWorkshop(source,[0,10,-.1])).toBe(false);
  expect(source.brushes[0]).toEqual(room);
});

it('Workshop shape placement respects the native64-volume limit without changing prior source',()=>{
  const doc={workshop:{schemaVersion:1,brushes:Array.from({length:56},(_,i)=>boxBrush('room-'+i,'space',[-12,-12,0],[12,12,8],'metal')),portals:[]},materials:[{id:'metal'}],geometry:[]} as unknown as QuickForgeDocument;
  expect(placeWorkshopPrimitive(doc,'stairs',[0,0,0],'metal').document.workshop!.brushes).toHaveLength(64);
  doc.workshop!.brushes.push(boxBrush('extra','space',[-12,-12,0],[12,12,8],'metal'));const before=JSON.stringify(doc);
  expect(()=>placeWorkshopPrimitive(doc,'stairs',[0,0,0],'metal')).toThrow(/64 source volumes/);expect(JSON.stringify(doc)).toBe(before);
});

it('fits a passage portal through a rotated and resized arched tunnel',()=>{
  const blank = {
    materials: [{id:'stone',name:'Stone',color:[0.5,0.5,0.5]}],
    workshop: {schemaVersion:1,brushes:[],portals:[]},
  } as unknown as QuickForgeDocument;
  const {document:placed,brushId}=placeWorkshopPrimitive(blank,'archedTunnel',[4,7,1],'stone');
  const original=placed.workshop!.brushes.find(brush=>brush.id===brushId)!;
  const brush={...original,rotation:[0,0,Math.PI/4] as [number,number,number],scale:[2,1.5,1] as [number,number,number]};
  const face=brush.faces.find(face=>face.id==='entrance')!;
  const points=workshopPortalSection(brush,face.id,0.5);
  const normal=worldFaceNormalForTest(brush,face.vertices);
  expect(points.length).toBeGreaterThan(4);
  expect(points.every(point=>Math.abs(dot(sub(point,points[0]),normal))<1e-8)).toBe(true);
  expect(points.every(point=>point.every(Number.isFinite))).toBe(true);
  const withPortal=addWorkshopPortal(placed,points);
  expect(withPortal.workshop!.portals[0].points).toEqual(points);
  expect(placed.workshop?.portals).toEqual([]);
  expect(addWorkshopPortal(withPortal,points).materials).toHaveLength(2);
  expect(()=>workshopPortalSection({...brush,role:'solid'},face.id,.5)).toThrow(/passage/);
});
function worldFaceNormalForTest(brush:BspBrush,vertices:number[]) {
  const [a,b,c]=vertices.slice(0,3).map(index=>worldVertex(brush,brush.vertices[index]));
  return cross(sub(b,a),sub(c,a));
}

it('checks all squad approaches and repairs a shared route without reordering locked or changed waypoints',()=>{
  const room=boxBrush('r','space',[-8,-6,0],[8,6,4],'m');
  const wall=boxBrush('w','solid',[-.01,-2,0],[.01,2,3],'m');
  wall.name='Fence';
  const src={schemaVersion:1 as const,brushes:[room,wall],portals:[]};
  const squad:NativeEncounterAppend={name:'guards',actorPath:'guard',position:[-4,0,.1],startActive:true,count:2,
    starts:[{id:'east',position:[4,0,.1],facingRadians:0},{id:'west',position:[-4,0,.1],facingRadians:0}]};
  const single=plotCampaignPoint(squad,'patrol',[4,0,.1],'a','east');
  const check=(s:NativeEncounterAppend)=>reviewSquadPatrol(src,s,.5,1,.25);
  const hits=check(single);
  assert.deepEqual(hits.map(h=>[h.startIndex,h.to,h.reason]),[[1,0,'Blocked by Fence']]);
  const grid={...single,starts:undefined};
  assert.deepEqual(check(grid).map(h=>h.startIndex),[0,1]);
  const fixed=plotCampaignPoint(single,'patrol',[0,4,.1],'a','north',{beforeFirst:'east'});
  assert.deepEqual(check(JSON.parse(JSON.stringify(fixed))),[]);
  assert.deepEqual(campaignPatrolPoints(fixed).map(p=>p.id),['north','east']);
  assert.deepEqual(campaignPatrolPoints(single).map(p=>p.id),['east']);
  assert.throws(()=>plotCampaignPoint(fixed,'patrol',[1,3,.1],'a','stale',{beforeFirst:'east'}),/changed/);
  const locked={...single,patrol:{points:campaignPatrolPoints(single).map(p=>({...p,locked:true}))}};
  assert.throws(()=>plotCampaignPoint(locked,'patrol',[0,4,.1],'a','north',{beforeFirst:'east'}),/Unlock/);
  const loop:NativeEncounterAppend={...plotCampaignPoint(single,'patrol',[0,4,.1],'a','north'),behavior:{initialState:'moving_loop',returnState:'alert'}};
  assert.throws(()=>plotCampaignPoint(loop,'patrol',[0,4,.1],'a','again',{beforeFirst:'east'}),/different spot/);
  const back=plotCampaignPoint(loop,'patrol',[-4,0,.1],'a','west');
  assert.deepEqual(check(back).map(h=>[h.startIndex,h.from,h.to]),[[1,1,0],[undefined,2,0]]);
  assert.throws(()=>backAndForthOrders(single),/two patrol points/);
  const retrace={...back,behavior:backAndForthOrders(back)};
  assert.deepEqual(retrace.behavior,{initialState:'moving_loop_back_and_forth',returnState:'moving_loop_back_and_forth'});
  assert.deepEqual(check(retrace).map(h=>[h.startIndex,h.from,h.to]),[[1,1,0]]);
  assert.equal(back.behavior?.returnState,'alert');
  const inside=plotCampaignPoint({...squad,count:1,starts:undefined,position:[0,0,.1]},'patrol',[0,0,.1],'a','inside');
  assert.equal(check(inside)[0].reason,'Blocked by Fence');
});

it('checks the outside of a level turn without blocking clear corners or openings',()=>{
  const room=boxBrush('room','space',[-6,-6,0],[6,6,4],'m');
  const post=boxBrush('post','solid',[.28,-.34,.4],[.32,-.30,.6],'m');
  const source={schemaVersion:1 as const,brushes:[room,post],portals:[]};
  const path:[number,number,number][]=[[-4,0,.1],[0,0,.1],[0,4,.1]];
  const check=()=>reviewWorkshopPatrol(source,path,false,1,2,.25);
  for(const i of [0,1])assert.deepEqual(reviewWorkshopPatrol(source,path.slice(i,i+2),false,1,2,.25),[]);
  const [hit]=check();
  assert.equal(hit.brushId,'post');
  assert.equal(hit.part,'Turning clearance');
  assert.equal(hit.to,1);
  const squad:NativeEncounterAppend={name:'guard',actorPath:'guard',position:[0,0,.1],startActive:true,
    patrol:{points:[{id:'first',position:[0,0,.1],facingRadians:0,weight:1,waitSeconds:[0,0]}]}};
  assert.equal(reviewSquadPatrol(source,squad,1,2,.25)[0].part,'Start clearance');
  assert.equal(hit.distance,4);
  assert.equal(reviewWorkshopPatrol(source,[...path].reverse(),false,1,2,.25)[0].brushId,'post');
  post.position=[.14,-.12,0];
  assert.deepEqual(check(),[]);
  post.position=[0,0,0];
  source.brushes.push(boxBrush('clear','cut',[.24,-.4,.2],[.4,-.2,.8],'m'));
  assert.deepEqual(check(),[]);
  source.brushes=[room,boxBrush('hole','space',[.28,-.34,-1],[.32,-.30,1],'m')];
  assert.equal(check()[0].reason,'Open space below the route');
});

it('finds off-center obstructions between probes and respects overlapping openings',()=>{
  const room=boxBrush('room','space',[-6,-4,0],[6,4,5],'m');
  const post=boxBrush('post','solid',[-.01,.21,.4],[.01,.41,.6],'m');
  post.name='Bracket';
  const src={schemaVersion:1 as const,brushes:[room,post],portals:[]};
  const points:[number,number,number][]=[[-4,0,.1],[4,0,.1]];
  const check=()=>reviewWorkshopPatrol(src,points,false,1,2,.25);
  const [hit]=check();
  assert.equal(hit.reason,'Blocked by Bracket');
  assert.equal(hit.brushId,'post');
  assert.closeTo(hit.distance,3.99,.001);
  const lower=boxBrush('lower','cut',[-1,-1,0],[1,1,.52],'m');
  src.brushes.push(lower);
  assert.equal(check().length,1);
  src.brushes.push(boxBrush('upper','cut',[-1,-1,.51],[1,1,1],'m'));
  assert.deepEqual(check(),[]);
  post.position=[2,0,0];
  post.rotation=[0,0,.25];
  assert.equal(check().length,1);
  post.position=[2,1,0];
  assert.deepEqual(check(),[]);
});

it('finds an off-center low ceiling between room sections and accepts a flush repair',()=>{
  const space=(id:string,lo:Vec3,hi:Vec3)=>boxBrush(id,'space',lo,hi,'m');
  const source={schemaVersion:1 as const,portals:[],brushes:[
    space('main',[-5,-2,0],[5,2,1.7]),
    space('left',[-5,-2,1.7],[5,.21,3]),space('right',[-5,.24,1.7],[5,2,3]),
    space('before',[-5,.21,1.7],[1,.24,3]),space('after',[1.1,.21,1.7],[5,.24,3]),
  ]};
  const route:Vec3[]=[[-4,0,.1],[4,0,.1]];
  const check=()=>reviewWorkshopPatrol(source,route,false,1,2,.25);
  const [hit]=check();
  assert.equal(hit.reason,'Outside the room or passage');
  assert.closeTo(hit.distance,5,.001);
  assert.deepEqual(reviewWorkshopPatrol(source,route,false,1,1.6,.25),[]);
  source.brushes.push(space('repair',[1,.21,1.7],[1.1,.24,3]));
  assert.deepEqual(check(),[]);
});

it('checks the full patrol footprint across narrow floor cuts and multiple supports',()=>{
  const room=boxBrush('r','space',[-6,-4,-2],[6,4,4],'m');
  const deck=boxBrush('deck','solid',[-6,-4,-2],[6,4,0],'m');
  const slot=boxBrush('slot','cut',[1,.17,-1],[1.03,.22,.2],'m');
  const src={schemaVersion:1 as const,brushes:[room,deck,slot],portals:[]};
  const route:[number,number,number][]=[[-4,0,.1],[4,0,.1]];
  const check=()=>reviewWorkshopPatrol(src,route,false,1,2,.25);
  assert.equal(check()[0].part,'Floor gap');
  assert.closeTo(check()[0].distance,5,.001);
  assert.deepEqual(reviewWorkshopPatrol(src,route,false,.3,2,.25),[]);
  slot.position[2]=.95;
  assert.deepEqual(check(),[]);
  src.brushes=[room,boxBrush('a','solid',[-6,-4,-2],[6,.17,0],'m'),
    boxBrush('b','solid',[-6,.22,-2],[6,4,0],'m')];
  assert.equal(check()[0].part,'Floor gap');
  src.brushes.push(boxBrush('bridge','solid',[-6,.17,-2],[6,.22,0],'m'));
  assert.deepEqual(check(),[]);
});

it('checks patrol clearance through cuts, across gaps and back to the first point after insertion',()=>{
  const room=boxBrush('r','space',[-8,-5,0],[8,5,4],'m');
  const thin=boxBrush('w','solid',[-.01,-2,0],[.01,2,3],'m');
  thin.name='Fence';
  const src={schemaVersion:1 as const,brushes:[room,thin],portals:[]};
  const points:[number,number,number][]=[[-4,0,.1],[4,0,.1]];
  const hits=reviewWorkshopPatrol(src,points,false,1,2,.25);
  assert.equal(hits.length,1);
  assert.ok(hits[0].reason.includes('Fence'));
  assert.equal(hits[0].brushId,'w');
  const door=boxBrush('door','cut',[-1,-1,-1],[1,1,1.8],'m');
  const passage={...src,brushes:[room,thin,door]};
  assert.deepEqual(reviewWorkshopPatrol(passage,points,false,1,1,.25),[]);
  assert.equal(reviewWorkshopPatrol(passage,points,false,3,1,.25).length,1);
  assert.equal(reviewWorkshopPatrol(passage,points,false,1,2,.25).length,1);
  const gap={...src,brushes:[boxBrush('pit','space',[-8,-5,-1],[8,5,4],'m'),
    boxBrush('left','solid',[-8,-5,-1],[-.03,5,0],'m'),boxBrush('right','solid',[.03,-5,-1],[8,5,0],'m')]};
  assert.equal(reviewWorkshopPatrol(gap,points,false,1,1,.25)[0].part,'Center floor');
  const squad:NativeEncounterAppend={name:'guards',actorPath:'guard',position:[0,0,0],startActive:true,
    patrol:{points:points.map((position,i)=>({id:'p'+i,position,facingRadians:0,weight:1,waitSeconds:[0,0]}))}};
  const changed=plotCampaignPoint(squad,'patrol',[0,4,.1],'a','added','p0');
  const route=campaignPatrolPoints(changed);
  assert.deepEqual(route.map(p=>p.id),['p0','added','p1']);
  assert.equal(campaignPatrolPoints(squad).length,2);
  const path=route.map(p=>p.position);
  assert.deepEqual(reviewWorkshopPatrol(src,path,false,.5,1,.25),[]);
  assert.deepEqual(reviewWorkshopPatrol(src,path,true,.5,1,.25).map(h=>[h.from,h.to]),[[2,0]]);
  assert.throws(()=>plotCampaignPoint(squad,'patrol',[0,4,.1],'a','extra','gone'),/changed/);
  const locked={...squad,patrol:{points:route.map(p=>({...p,locked:p.id==='p1'}))}};
  assert.throws(()=>plotCampaignPoint(locked,'patrol',[1,2,.1],'a','extra','added'),/Unlock/);
});

describe('Workshop sets with gameplay items',()=>{
  function fixture(){
    const room=boxBrush('a','space',[-4,-4,0],[4,4,4],'metal'),fixed=boxBrush('b','space',[3,-3,0],[11,3,4],'metal');
    const source={schemaVersion:1 as const,brushes:[room,fixed],portals:[]};
    const guard={name:'guards',actorPath:'characters/grunt',position:[1,1,.25] as [number,number,number],startActive:true,
      count:2,spacing:1,grid:{total:4,offset:1,facingRadians:.25},patrol:{points:[{id:'pt',position:[2,1,.25] as [number,number,number],
        facingRadians:.5,waitSeconds:[1,2] as [number,number],weight:2}]}};
    const player=forgePlayerStart('campaign',0,[0,1,0],.5);
    const doc:QuickForgeDocument={workshop:source,geometry:[],schemaVersion:1,name:'Rooms',template:'blank',
      runtimeId:'haloCustomEdition',gameMode:'campaign',skyPath:null,buildQuality:'draft',materials:[],
      campaignEncounters:[{...guard,combat:customizeCampaignCombat(guard)}],
      spawns:[player,{...player,id:'edge',position:[3.5,0,.1]},{...player,id:'locked',locked:true},
        {...player,id:'other',position:[9,0,.1]},{...player,id:'hidden',visible:false}],
      objectives:[{...player,id:'marker',kind:'raceCheckpoint',sequence:1}],
      placements:[{id:'vehicle',name:'Car',position:[2,0,.1],visible:true,locked:false,rotation:[.1,.2,0],
        team:0,tagId:5,tagPath:'vehicles/warthog',tagClass:'vehi',sourceProjectId:null,sourceSha256:null,respawnSeconds:10}],
      logic:{schemaVersion:1,triggers:[{id:'switch',name:'Go',position:[1,2,.25],rotation:[0,0,0],dimensions:[2,3,4],visible:true,locked:false}],devices:[],rules:[]}};
    const pick={anchorId:'a',volumes:[],portals:[]};
    const plan=transformWorkshopSet(source,pick,{kind:'move',offset:[5,1,2],degrees:90,percent:150});
    const nodes=forgeNodes(doc);
    const selection=workshopRoomContents(source,pick,nodes);
    return {guard,doc,source,nodes,pick,plan,selection};
  }
  it('copies machine wiring onto a rotated Workshop set only when requested',()=>{
    const {doc,source,pick}=fixture();
    const vehicle=doc.placements[0];
    doc.placements.push({...vehicle,id:'door',tagClass:'mach',tagPath:'devices/door'},
      {...vehicle,id:'button',tagClass:'ctrl',tagPath:'devices/button',position:[1,0,.1]});
    const setup=connectDoor(setDevicePositionControl(doc,'door','button'),'switch','door','exit',0);
    const plan=transformWorkshopSet(source,pick,{kind:'move',offset:[25,1,0],degrees:90,percent:100});
    const ids=['switch','door','button'];
    const plain=copyWorkshopSet(setup,plan,ids);
    assert.equal(plain.logic!.rules.length,1);
    const next=copyWorkshopSet(setup,plan,ids,undefined,true);
    const logic=next.logic!,rule=logic.rules[1];
    const [door,button]=next.placements.slice(-2);
    assert.equal(logic.devices.length,4);
    assert.equal(logic.devices.find(d=>d.placementId===door.id)!.positionControlId,button.id);
    assert.deepEqual(rule.event,{kind:'exit',triggerId:logic.triggers[1].id});
    assert.deepEqual(rule.actions,[{kind:'devicePosition',targetId:door.id,value:0}]);
    assert.deepEqual(logic.rules[0],setup.logic!.rules[0]);
    assert.equal(setup.logic!.devices.length,2);
  });

  it('moves intermediate mission areas with a Workshop fight',()=>{
    const {doc,source,pick}=fixture();
    const gate=doc.logic!.triggers[0];
    doc.logic!.triggers.push({...gate,id:'bridge',name:'Bridge',position:[-2,0,.2]});
    doc.campaignEncounters!.push({name:'east',actorPath:'characters/grunt',position:[-2,1,.1],startActive:true});
    doc.placements.push({...doc.placements[0],name:'Prize',id:'gun',tagClass:'weap',tagPath:'weapons/rifle'});
    const mission=addCampaignFight(doc,{first:'guards',second:'east',objective:'Hold',nextObjective:'Defend',
      rewards:[['gun']],travel:[{id:'bridge',objective:'Cross'}],triggerId:gate.id,finish:true});
    const fight=workshopFightItems(mission.logic!.rules[0],forgeNodes(mission))!;
    assert.ok(fight.ids.includes('bridge'));
    const plan=transformWorkshopSet(source,pick,{kind:'move',offset:[25,1,0],degrees:90,percent:100});
    const result=copyWorkshopSet(mission,plan,fight.ids,fight.id);
    const logic=result.logic!;
    const reward=readCampaignFight(logic.rules[1])!.rewards![0][0];
    assert.ok(reward!=='gun'&&result.placements.some(p=>p.id===reward&&p.tagClass==='weap'));
    assert.throws(()=>copyWorkshopSet(mission,plan,fight.ids.filter(id=>id!=='gun'),fight.id),/pickup/);
    assert.deepEqual(readCampaignFight(logic.rules[1])!.travel,[{id:logic.triggers[3].id,objective:'Cross'}]);
    assert.throws(()=>copyWorkshopSet(mission,plan,fight.ids.filter(id=>id!=='bridge'),fight.id),/Include all/);
  });

  it('snaps a complete copy to the original without moving the only room',()=>{
    const {source,doc,pick}=fixture();
    source.brushes=source.brushes.slice(0,1);
    const original=JSON.stringify(doc);
    const edit={kind:'join' as const,wallId:'face-5',targetId:'a',targetWallId:'face-3',headroom:2};
    assert.throws(()=>transformWorkshopSet(source,pick,edit),/outside/);
    const plan=transformWorkshopSet(source,pick,{...edit,copyToOriginal:true});
    assert.equal(plan.copyOnly,true);
    assert.ok(Math.abs(Math.hypot(...plan.offset)-7.875)<1e-6);
    assert.equal(plan.openingWidth,8);
    assert.throws(()=>applyWorkshopSet(doc,plan,[]),/Copy set/);
    const result=copyWorkshopSet(doc,plan,[]);
    assert.equal(result.workshop!.brushes.length,2);
    assert.equal(JSON.stringify(doc),original);
    assert.notEqual(result.workshop!.brushes[1].id,'a');
  });

  it('copies mixed spawners with every route and independent group identity',()=>{
    const {doc,source,pick}=fixture();
    const first=doc.campaignEncounters![0];
    first.spawner={group:'mixed',health:135,respawnSeconds:15};
    const other=structuredClone(first);
    other.name='backup';
    other.position[0]+=.5;
    doc.campaignEncounters!.push(other);
    const list=(d:QuickForgeDocument)=>workshopSpawnerGroups(d.campaignEncounters,forgeNodes(d));
    const [unit]=list(doc);
    assert.deepEqual(unit.names,[first.name,other.name]);
    assert.ok(unit.ids.includes('campaignPatrol:backup:pt'));
    const plan=transformWorkshopSet(source,pick,{kind:'move',offset:[30,2,1],degrees:90,percent:150});
    const copy=JSON.parse(JSON.stringify(copyWorkshopSet(doc,plan,unit.ids))) as QuickForgeDocument;
    const groups=list(copy);
    assert.equal(groups.length,2);
    assert.deepEqual(groups[0],unit);
    assert.equal(groups[1].ids.length,unit.ids.length);
    assert.equal(copy.campaignEncounters![3].spawner?.health,135);
    other.patrol!.points[0].locked=true;
    assert.match(list(doc)[0].blocked!,/backup/);
  });

  it('copies fitted and loose portals, objects and whole independent squads with the set',()=>{
    const {doc,source,pick,selection}=fixture();
    const face=source.brushes[0].faces.find(f=>f.id==='face-3')!;
    const fit={brushId:'a',faceId:face.id,fraction:.25};
    const points=workshopPortalSection(source.brushes[0],face.id,fit.fraction);
    const basis={...source,portals:[{id:'door',points,fit,materialId:'metal'},{id:'loose',points,materialId:'metal'}]};
    doc.workshop=basis;
    const original=doc.campaignEncounters![0];
    original.spawner={group:'original',health:2};
    const before=JSON.stringify(doc);
    const plan=transformWorkshopSet(basis,{...pick,portals:['loose']},{kind:'move',offset:[30,2,1],degrees:90,percent:150});
    const partial=selection.included.filter(id=>!id.startsWith('campaignPatrol:'));
    const missing=remainingSquadPoints(forgeNodes(doc),new Set(partial));
    assert.deepEqual(missing.map(p=>p.id),['campaignPatrol:guards:pt']);
    const moved=applyWorkshopSet(doc,plan,selection.included);
    const copy=copyWorkshopSet(doc,plan,selection.included);
    const w=copy.workshop!;
    assert.equal(w.brushes.length,3);
    assert.equal(w.portals.length,4);
    assert.equal(w.portals[2].fit?.brushId,w.brushes[2].id);
    assert.deepEqual(w.portals[3].points,plan.source.portals[1].points);
    assert.equal(copy.placements.length,2);
    assert.deepEqual(copy.placements[1].position,moved.placements[0].position);
    assert.deepEqual(copy.logic!.triggers[1].dimensions,moved.logic!.triggers[0].dimensions);
    const squad=copy.campaignEncounters![1];
    assert.equal(squad.name,'guards_copy1');
    assert.ok(squad.spawner?.group!=='original');
    assert.deepEqual(squad.starts,moved.campaignEncounters![0].starts);
    assert.deepEqual(squad.patrol,moved.campaignEncounters![0].patrol);
    assert.deepEqual(squad.combat,moved.campaignEncounters![0].combat);
    const nodes=forgeNodes(JSON.parse(JSON.stringify(copy)));
    assert.equal(new Set(nodes.map(n=>n.value.id)).size,nodes.length);
    assert.throws(()=>copyWorkshopSet(doc,plan,selection.included.filter(id=>!id.startsWith('campaignPatrol:'))),/every start/);
    assert.equal(JSON.stringify(doc),before);
  });
  it('copies a complete area fight with separate mission ownership and a checkpoint',()=>{
    const {doc,source,pick}=fixture();
    const gate=doc.logic!.triggers[0];
    doc.logic!.triggers.push({...gate,id:'exit',name:'Exit',position:[-2,0,.2]});
    for(const [i,name] of ['west','north','south'].entries())
      doc.campaignEncounters!.push({name,actorPath:'characters/grunt',position:[-2,i-1,.1],startActive:true});
    const mission=addCampaignFight(doc,{first:'guards',additionalFirst:['west'],second:'north',
      objective:'Defend',nextObjective:'Regroup',reinforcements:[{groups:['south'],objective:'Hold'}],
      triggerId:gate.id,destinationId:'exit',destinationObjective:'Leave',finish:true});
    const original=JSON.stringify(mission);
    const rule=mission.logic!.rules[0];
    const fight=workshopFightItems(rule,forgeNodes(mission))!;
    const plan=transformWorkshopSet(source,pick,{kind:'move',offset:[25,1,0],degrees:90,percent:100});
    const copy=copyWorkshopSet(mission,plan,['vehicle',...fight.ids],fight.id);
    assert.equal(JSON.stringify(mission),original);
    const saved=JSON.parse(JSON.stringify(copy)) as QuickForgeDocument;
    const logic=saved.logic!;
    assert.equal(logic.rules.length,2);
    assert.equal(logic.triggers.length,4);
    assert.deepEqual(logic.rules[0],rule);
    const parsed=readCampaignFight(logic.rules[1])!;
    assert.equal(parsed.triggerId,logic.triggers[2].id);
    assert.equal(parsed.destinationId,logic.triggers[3].id);
    assert.equal(parsed.destinationObjective,'Leave');
    assert.equal(parsed.finish,false);
    assert.deepEqual(combatStages(parsed),[
      {groups:['guards_copy1','west_copy1'],objective:'Defend'},
      {groups:['north_copy1'],objective:'Regroup'},
      {groups:['south_copy1'],objective:'Hold'}]);
    assert.ok(saved.campaignEncounters!.every(e=>!e.startActive));
    assert.throws(()=>copyWorkshopSet(mission,plan,fight.ids.filter(id=>id!=='exit'),fight.id),/Include all/);
    assert.throws(()=>copyWorkshopSet(mission,plan,fight.ids.filter(id=>!id.startsWith('campaign:south:')),fight.id),/Include all/);
    assert.equal(workshopFightItems({...rule,event:{kind:'timer',seconds:1}},forgeNodes(mission)),undefined);
    const outside=structuredClone(mission);
    outside.logic!.triggers[1].position=[90,0,1];
    const outsidePlan=transformWorkshopSet(outside.workshop!,pick,{kind:'move',offset:[25,1,0],degrees:90,percent:100});
    assert.throws(()=>copyWorkshopSet(outside,outsidePlan,fight.ids,fight.id),/playable space/);
    const full={...mission,logic:{...mission.logic!,triggers:[...mission.logic!.triggers,...Array.from({length:61},(_,i)=>({...gate,id:'area'+i}))]}};
    assert.throws(()=>copyWorkshopSet(full,plan,fight.ids,fight.id),/64/);
  });
  it('carries gameplay and individual AI poses while keeping campaign references intact',()=>{
    const {doc,source,nodes,plan,selection}=fixture();
    const before=JSON.stringify(doc);
    assert.equal(selection.included.length,9);
    assert.deepEqual(selection.shared,['edge']);
    const revised=applyWorkshopSet(doc,plan,selection.included);
    assert.equal(revised.workshop,plan.source);
    assert.equal(revised.placements[0].tagId,5);
    assert.deepEqual(revised.placements[0].rotation,[.1,.2,Math.PI/2]);
    assert.deepEqual(revised.placements[0].position,[5,4,2.15]);
    assert.deepEqual(revised.logic!.triggers[0].dimensions,[3,4.5,6]);
    assert.deepEqual(revised.logic!.triggers[0].position,[2,2.5,2.375]);
    assert.deepEqual(revised.spawns[0].position,[3.5,1,2.15]);
    assert.equal(revised.objectives[0].id,'marker');
    assert.ok(Math.abs(revised.objectives[0].facing-.5-Math.PI/2)<1e-7);
    for(let i=1;i<doc.spawns.length;i++)assert.equal(revised.spawns[i],doc.spawns[i]);
    const reopened=JSON.parse(JSON.stringify(revised)) as QuickForgeDocument;
    const encounter=reopened.campaignEncounters![0];
    assert.deepEqual(encounter.position,[3.5,2.5,2.375]);
    assert.equal(encounter.grid,undefined);
    const starts=campaignEncounterStarts(encounter);
    assert.equal(starts.length,2);
    assert.ok(Math.abs(starts[1].facingRadians-.25-Math.PI/2)<1e-7);
    assert.deepEqual(encounter.combat!.points.map(p=>p.position),starts.map(p=>p.position));
    assert.deepEqual(encounter.combat!.groups,doc.campaignEncounters![0].combat!.groups);
    assert.deepEqual(encounter.patrol!.points[0].position,[3.5,4,2.375]);
    assert.deepEqual(encounter.patrol!.points[0].waitSeconds,[1,2]);
    assert.deepEqual(forgeNodes(reopened).map(n=>n.value.id),nodes.map(n=>n.value.id));
    assert.equal(JSON.stringify(doc),before);
  });
  it('keeps gameplay stationary by default and refuses stale, locked, duplicate and oversized edits',()=>{
    const {doc,source,pick,plan}=fixture();
    const before=JSON.stringify(doc);
    const geometryOnly=applyWorkshopSet(doc,plan,[]);
    assert.equal(geometryOnly.spawns,doc.spawns);
    assert.equal(geometryOnly.campaignEncounters,doc.campaignEncounters);
    assert.throws(()=>applyWorkshopSet(geometryOnly,plan,['edge']),/changed/);
    assert.throws(()=>applyWorkshopSet(doc,plan,['locked']),/Unlock/);
    assert.throws(()=>applyWorkshopSet(doc,plan,['hidden']),/Unlock/);
    assert.throws(()=>applyWorkshopSet(doc,plan,['edge','edge']),/once/);
    assert.throws(()=>applyWorkshopSet(doc,plan,['unknown']),/changed/);
    const enlarged=transformWorkshopSet(source,pick,{kind:'move',offset:[0,0,0],degrees:0,percent:3300});
    assert.throws(()=>applyWorkshopSet(doc,enlarged,['switch']),/Trigger dimensions/);
    assert.equal(JSON.stringify(doc),before);
  });
  it('materializes partitioned campaign grids once for edits, duplicates and removal',()=>{
    const {guard,doc,nodes}=fixture();
    const id=nodes.find(n=>n.type==='campaignStart')!.value.id;
    const edited=mapForgeNodes(doc,node=>node.value.id===id?transformForgeNode(node,[1,0,0],[0,0,.4]):node);
    const duplicated=duplicateForgeNodes(doc,[id]).document;
    const reduced=removeForgeNodes(doc,[id]);
    for(const revised of [edited,duplicated,reduced]){
      const entry=revised.campaignEncounters![0];
      assert.equal(entry.grid,undefined);
      assert.equal(campaignEncounterStarts(entry).length,entry.count);
    }
    assert.deepEqual(campaignEncounterStarts(edited.campaignEncounters![0])[1],campaignEncounterStarts(guard)[1]);
    assert.equal(duplicated.campaignEncounters![0].count,3);
    assert.equal(reduced.campaignEncounters![0].count,1);
    assert.equal(doc.campaignEncounters![0].grid,guard.grid);
  });
});

describe('Workshop set transforms and direct connections',()=>{
  it('measures centered clearance through the full overlap without assuming all tunnels are rectangular',()=>{
    const a=boxBrush('a','space',[-4,-2,0],[4,2,4],'m');
    const target=boxBrush('b','space',[12,-5,0],[20,5,3],'m');
    const source={schemaVersion:1 as const,brushes:[a,target],portals:[]};
    const picked={anchorId:'a',volumes:[],portals:[]};
    const width=(headroom:number)=>transformWorkshopSet(source,picked,
      {kind:'join',wallId:'face-3',targetId:'b',targetWallId:'face-5',headroom}).openingWidth;
    assert.equal(width(2),4);
    assert.equal(width(3.1),0);
    assert.throws(()=>width(0),/positive height/);
    for(const p of a.vertices)if(p[2])p[1]*=.5;
    assert.equal(width(2),3);
    assert.ok(Math.abs(width(3)!-2.5)<1e-7);
    // The narrowest section of the moving room is behind its end wall.
    for(const p of a.vertices)if(p[0]<0)p[1]-=Math.sign(p[1])*.5;
    assert.ok(Math.abs(width(2)!-2.984375)<1e-7);
  });
  it('moves and uniformly resizes a tilted set about its base with linked and independent portals',()=>{
    const a=boxBrush('a','space',[-4,-2,0],[4,2,4],'steel');
    a.position=[3,1,2];
    const b=boxBrush('b','space',[-2,-2,0],[2,2,3],'stone');
    b.rotation=[.11,-.15,.64];
    b.position=[5,1,2];
    b.scale=[1.25,2,1];
    const other=boxBrush('c','space',[5,15,0],[13,22,4],'metal');
    const portal={id:'p',materialId:'split',fit:{brushId:'b',faceId:'face-3',fraction:.5},points:workshopPortalSection(b,'face-3',.5)};
    const free={id:'free',materialId:'split',points:workshopPortalSection(a,'face-3',.5)};
    const fixed={...free,id:'fixed',points:workshopPortalSection(other,'face-2',.5)};
    const source={schemaVersion:1 as const,brushes:[a,b,other],portals:[portal,free,fixed]};
    const original=JSON.stringify(source);
    const selection={anchorId:'a',volumes:['b'],portals:['free']};
    const moved=transformWorkshopSet(source,selection,{kind:'move',offset:[2,-1,3],degrees:90,percent:150});
    assert.equal(moved.portalCount,2);
    const [left,right,untouched]=moved.source.brushes;
    assert.equal(other,untouched);
    assert.equal(right.faces,b.faces);
    assert.equal(left.id,a.id);
    assert.equal(right.id,b.id);
    for(const [before,after] of [[a,left],[b,right]]){
      for(const v of before.vertices){
        const [x,y,z]=worldVertex(before,v);
        const [u,w,h]=worldVertex(after,v);
        assert.ok(Math.hypot(u-(5-1.5*(y-1)),w-1.5*(x-3),h-(5+1.5*(z-2)))<1e-8);
      }
    }
    const [relinked,shifted,stayed]=moved.source.portals;
    assert.deepEqual(relinked.points,workshopPortalSection(right,'face-3',.5));
    assert.equal(relinked.fit,portal.fit);
    assert.deepEqual(shifted.points,free.points.map(([x,y,z])=>[5-1.5*(y-1),1.5*(x-3),5+1.5*(z-2)]));
    assert.equal(stayed,fixed);
    assert.equal(original,JSON.stringify(source));
  });
  it('joins floor centers on turned walls, keeping the adjoining chamber and its doorway together',()=>{
    for(const turn of [0,Math.PI/2,-Math.PI/2,.43]){
      const a=boxBrush('a','space',[-4,-2,0],[4,2,4],'m');
      a.rotation[2]=-.23;a.position=[3,-18,5];
      const b=boxBrush('b','space',[-8,-1,0],[-3,1,3],'m');
      b.rotation[2]=a.rotation[2];b.position=a.position;
      const target=boxBrush('c','space',[-5,-3,0],[5,3,5],'metal');
      target.position=[30,5,1];target.rotation[2]=turn;target.scale=[.8,1.25,.5];
      const linked={id:'p',materialId:'split',fit:{brushId:'b',faceId:'face-3',fraction:.5},points:workshopPortalSection(b,'face-3',.5)};
      const source={schemaVersion:1 as const,brushes:[a,b,target],portals:[linked]};
      assert.deepEqual(workshopWalls(a).map(f=>f.id),['face-2','face-3','face-4','face-5']);
      const joined=transformWorkshopSet(source,{anchorId:'a',volumes:['b'],portals:[]},
        {kind:'join',wallId:'face-3',targetId:'c',targetWallId:'face-2'});
      const [room,passage,base]=joined.source.brushes;
      assert.equal(base,target);
      assert.equal(joined.source.brushes.length,3);
      assert.deepEqual(joined.source.portals[0].points,workshopPortalSection(passage,'face-3',.5));
      const normal=worldFaceNormal(target,target.faces[2]);
      const other=worldFaceNormal(room,room.faces[3]);
      assert.ok(Math.hypot(normal[0]+other[0],normal[1]+other[1])<1e-8);
      const start=worldVertex(target,[0,-3,0]);
      const end=worldVertex(room,[4,0,0]);
      assert.ok(Math.hypot(start[0]-end[0]-.125*normal[0],start[1]-end[1]-.125*normal[1],start[2]-end[2])<1e-8);
      const reopened=JSON.parse(JSON.stringify(joined.source));
      for(let step=-2;step<=11;step+=.25){
        assert.ok(pointInsideWorkshop(reopened,[start[0]+step*normal[0],start[1]+step*normal[1],start[2]+1]));
      }
    }
  });
  it('refuses stale, detached, oversized or obstructed joins without changing the source',()=>{
    const a=boxBrush('a','space',[-4,-2,0],[4,2,4],'a');
    const b=boxBrush('b','space',[8,-3,0],[16,3,4],'b');
    const wall=boxBrush('wall','solid',[7.5,-1,0],[8.5,1,3],'m');
    const portal={id:'pb',materialId:'split',fit:{brushId:'b',faceId:'face-5',fraction:.5},points:workshopPortalSection(b,'face-5',.5)};
    const source={schemaVersion:1 as const,brushes:[a,b,wall],portals:[portal]};
    const before=JSON.stringify(source),pick={anchorId:'a',volumes:[],portals:[]};
    const join={kind:'join' as const,wallId:'face-3',targetId:'b',targetWallId:'face-5'};
    const move={kind:'move' as const,offset:[1,0,0] as [number,number,number],degrees:0,percent:100};
    assert.throws(()=>transformWorkshopSet(source,pick,join),/solid blocks/);
    assert.throws(()=>transformWorkshopSet(source,pick,{...join,wallId:'face-1'}),/upright/);
    assert.throws(()=>transformWorkshopSet(source,{...pick,volumes:['b']},join),/outside/);
    assert.throws(()=>transformWorkshopSet(source,{...pick,volumes:['gone']},move),/changed/);
    assert.throws(()=>transformWorkshopSet(source,{...pick,portals:['pb']},move),/attached/);
    assert.throws(()=>transformWorkshopSet(source,pick,{...move,percent:10100}),/scale/);
    assert.throws(()=>transformWorkshopSet(source,pick,{...move,offset:[1500,0,0]}),/outside/);
    assert.throws(()=>transformWorkshopSet(source,pick,{...move,degrees:Infinity}),/numbers/);
    assert.equal(JSON.stringify(source),before);
  });
  it('places a saved wing, directly joins it to the starter room and preserves the fitted portal',()=>{
    const room=boxBrush('room-a','space',[-8,-6,0],[8,6,5],'surface');
    const passage=boxBrush('corridor','space',[7,-2,0],[21,2,3],'surface');
    const wing=boxBrush('room-b','space',[20,-6,0],[36,6,5],'surface');
    const blank={workshop:{schemaVersion:1,brushes:[room,passage,wing],portals:[]},materials:[{id:'surface',name:'metal',color:[.5,.5,.5],shaderPath:'surface'}]} as unknown as QuickForgeDocument;
    const original=addWorkshopPortal(blank,workshopPortalSection(passage,'face-3',.5),{brushId:passage.id,faceId:'face-3',fraction:.5});
    const prefab=saveVolumePrefab(original,'room-a',['room-b','corridor'],[original.workshop!.portals[0].id]);
    const snapshot=JSON.stringify(prefab);
    const placed=placeLibrarySection({...blank,workshop:{schemaVersion:1,brushes:[room],portals:[]}},'prefab:'+prefab.id,
      [0,10,0],'surface',{tunnel:tunnelDefaults,prefabs:[prefab],prefabHeading:90});
    const set=placed.document.workshop!;
    const picked={anchorId:placed.brushId,volumes:set.brushes.slice(2).map(b=>b.id),portals:set.portals.map(p=>p.id)};
    const match={kind:'join' as const,wallId:'face-5',targetId:'room-a',targetWallId:'face-4'};
    const {source}=transformWorkshopSet(set,picked,match);
    assert.equal(source.brushes.length,4);
    assert.equal(source.portals.length,1);
    assert.equal(source.portals[0].fit?.brushId,source.brushes[2].id);
    assert.ok(source.portals[0].points.every(p=>Math.abs(p[1]-27.875)<1e-6));
    assert.ok(set.portals[0].points.every(p=>Math.abs(p[1]-24)<1e-6));
    assert.throws(()=>transformWorkshopSet(source,picked,match),/already aligned/);
    for(let y=0;y<=48;y+=.25)assert.ok(pointInsideWorkshop(source,[.25,y,1]));
    assert.equal(snapshot,JSON.stringify(prefab));
  });
  it('moves every chord of a curved tunnel onto an existing room without opening seams',()=>{
    const room=boxBrush('room','space',[-8,-6,0],[8,6,5],'surface');
    const blank={workshop:{schemaVersion:1,brushes:[room],portals:[]},materials:[{id:'surface',name:'stone'}]} as unknown as QuickForgeDocument;
    const placed=placeLibrarySection(blank,'bend',[5,22,4],'surface',{tunnel:{...tunnelDefaults,heading:38,bend:-90,length:16},prefabs:[]});
    const set=placed.document.workshop!,first=set.brushes[1];
    const wall=workshopWalls(first).find(f=>f.vertices.length===11&&f.vertices.every(i=>i<11));
    if(!wall)throw Error('Missing tunnel entrance');
    const picked={anchorId:placed.brushId,volumes:set.brushes.slice(2).map(b=>b.id),portals:[]};
    const {source}=transformWorkshopSet(set,picked,{kind:'join',wallId:wall.id,targetId:'room',targetWallId:'face-4'});
    assert.equal(source.brushes.length,5);
    for(let i=1;i<source.brushes.length;i++){
      const brush=source.brushes[i];
      const p=worldVertex(brush,brush.vertices[0]),q=worldVertex(brush,brush.vertices[1]);
      const shared:[number,number,number]=[(p[0]+q[0])/2,(p[1]+q[1])/2,1];
      for(const b of [source.brushes[i-1],brush])assert.ok(pointInsideWorkshop({...source,brushes:[b]},shared));
    }
  });
});

describe('Asset Library construction',()=>{
 const doc={workshop:{schemaVersion:1,brushes:[],portals:[]},materials:[{id:'metal',name:'Metal',color:[1,.5,0],shaderPath:'test/metal'}],geometry:[]} as unknown as QuickForgeDocument;
 const options={tunnel:tunnelDefaults,prefabs:[]};
 it('joins curved tunnel rings at both turns and rejects a collapsed inner radius',()=>{
   for(const bend of [-90,90]){
     const parts=placeLibrarySection(doc,'bend',[3,1,0],'metal',{...options,tunnel:{...tunnelDefaults,bend,length:12,heading:35}}).document.workshop!.brushes;
     expect(parts).toHaveLength(4);
     for(let i=1;i<parts.length;i++){
       const yaw=(35+bend*i/parts.length)*Math.PI/180;
       parts[i-1].vertices.slice(11).forEach(([x,y,z],j)=>{
         const [u,v,w]=parts[i].vertices[j];
         expect(w).toBe(z);
         expect((y-v)*Math.cos(yaw)-(x-u)*Math.sin(yaw)).toBeCloseTo(.1*Math.cos(Math.PI/16),6);
       });
     }
     expect(new Set(parts.map(b=>b.name)).size).toBe(4);
   }
   expect(()=>placeLibrarySection(doc,'bend',[0,0,0],'metal',{...options,tunnel:{...tunnelDefaults,length:1}})).toThrow(/tight/);
 });
 it('moves a saved room, corridor and portal as a rigid set with fresh identities and shared materials',()=>{
   const room=boxBrush('a','space',[-4,-4,0],[4,4,4],'metal');
   room.position=[15,2,4];
   const corridor=boxBrush('b','space',[18,-0.5,4],[28,4.5,8],'metal');
   const original=addWorkshopPortal({...doc,workshop:{schemaVersion:1,brushes:[room,corridor],portals:[]}},
     workshopPortalSection(corridor,'face-3',0.5),{brushId:'b',faceId:'face-3',fraction:0.5});
   const portal=original.workshop!.portals[0];
   const prefab=saveVolumePrefab(original,'a',['b'],[portal.id]);
   const before=JSON.stringify(prefab);
   const target={...doc,materials:[{...doc.materials[0],id:'local'}]};
   const place=(d:QuickForgeDocument)=>placeLibrarySection(d,'prefab:'+prefab.id,[0,0,1],'local',
     {...options,prefabHeading:90,prefabs:[JSON.parse(before)]}).document;
   const out=place(target),[a,b]=out.workshop!.brushes;
   expect(workshopPivot(a)[2]).toBeCloseTo(3);
   expect(workshopPivot(b)[1]).toBeCloseTo(8);
   expect(out.workshop!.portals[0].points.every(p=>Math.abs(p[1]-8)<1e-6)).toBe(true);
   expect(out.workshop!.portals[0].id).not.toBe(portal.id);
   expect(out.workshop!.portals[0].fit?.brushId).toBe(b.id);
   expect(out.materials.find(m=>m.id===out.workshop!.portals[0].materialId)?.name).toBe('+exactportal');
   expect([a,b].every(b=>b.faces.every(f=>f.materialId==='local'))).toBe(true);
   expect(place(out).materials).toBe(out.materials);
   expect(JSON.stringify(prefab)).toBe(before);
   expect(target.workshop!.brushes).toHaveLength(0);
   expect(()=>place({...target,workshop:{...target.workshop!,portals:Array(32).fill(portal)}})).toThrow(/32 portals/);
   expect(()=>saveVolumePrefab(original,'a',['missing'])).toThrow(/selection changed/);
 });
 it('brings materials into another project once and preserves a local shader with the same name',()=>{
   const floor=placeLibrarySection(doc,'floor',[0,0,0],'metal',options);
   const prefab=saveVolumePrefab(floor.document,floor.brushId);
   const target={...doc,materials:[{...doc.materials[0],shaderPath:'local/metal'}]};
   const drop=(d:QuickForgeDocument)=>placeLibrarySection(d,'prefab:'+prefab.id,[2,4,1],'metal',{...options,prefabs:[prefab]}).document;
   const result=drop(target);
   expect(result.materials).toHaveLength(2);
   expect(result.materials[1]).toMatchObject({name:'Metal_2',shaderPath:'test/metal',color:[1,.5,0]});
   expect(result.workshop!.brushes[0].faces.every(f=>f.materialId===result.materials[1].id)).toBe(true);
   expect(drop(result).materials).toBe(result.materials);
   expect(target.materials).toHaveLength(1);
   expect(()=>drop({...target,materials:Array.from({length:64},(_,i)=>({...target.materials[0],id:i?String(i):'metal'}))})).toThrow(/64 material slots are in use\. Reuse a surface for Metal/);
   prefab.materials=[];
   expect(()=>drop(target)).toThrow(/missing a face material/);
 });
 it('creates editable sections and preserves the saved source through material remapping',()=>{
   for(const key of Object.keys(sectionNames)){
     const result=placeLibrarySection(doc,key,[0,0,0],'metal',options);
     for(const brush of result.document.workshop!.brushes)expect(volume(brush)).toBeGreaterThan(0);
   }
   const straight=placeLibrarySection(doc,'archedTunnel',[0,0,0],'metal',{...options,tunnel:{...tunnelDefaults,width:6,height:5,length:14}});
   const prefab=saveVolumePrefab(straight.document,straight.brushId);
   expect(Math.max(...prefab.brush.vertices.map(v=>v[2]))).toBe(5);
   expect(Math.max(...prefab.brush.vertices.map(v=>v[1]))).toBe(7);
   const copy=placeLibrarySection({...doc,materials:[{...doc.materials[0],id:'local'}]},'prefab:'+prefab.id,[2,4,1],'local',{...options,prefabs:[prefab]});
   expect(copy.brushId).not.toBe(straight.brushId);
   expect(copy.document.workshop!.brushes[0].faces.every(f=>f.materialId==='local')).toBe(true);
   expect(prefab.brush.faces[0].materialId).toBe('metal');
   expect(doc.workshop!.brushes).toHaveLength(0);
 });
});
