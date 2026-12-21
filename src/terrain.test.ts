import {expect, test} from 'vitest';
import type {ForgeBrush} from './forge';
import {terrainGridAt, sculptJoinedTerrain, terrainVertexHeight} from './terrain';
import {extendTerrain,stitchTerrain,blendTerrainBorder,terrainBlendTargets,exactTerrainJoins} from './terrainJoinAnalysis';

const tile = (id: string, x: number, y: number, locked = false): ForgeBrush => ({
  id, name: id, kind: 'terrain', dimensions: [8, 8, 2], position: [x, y, 0],
  steps: 4, materialId: 'ground', rotation: [0, 0, 0], visible: true, locked,
});

test('sculpting the shared corner keeps four source tiles joined in one edit', () => {
  const original = [tile('sw', 0, 0), tile('se', 8, 0), tile('nw', 0, 8), tile('ne', 8, 8)];
  const joins = exactTerrainJoins(original);
  expect(joins).toHaveLength(4);
  const result = sculptJoinedTerrain(original, 'sw', 4, 4, 0, 0.75, 'raise');
  expect(exactTerrainJoins(result)).toEqual(joins);
  const corners = [[4,4], [0,4], [4,0], [0,0]];
  expect(result.map((brush, i) => terrainVertexHeight(brush, corners[i][0], corners[i][1])))
    .toEqual([0.75, 0.75, 0.75, 0.75]);
  expect(terrainVertexHeight(result[1], 1, 4)).toBe(0);
  expect(original.every(brush => brush.heights === undefined)).toBe(true);
});

test('an unrelated tile stays untouched and a locked common edge rejects the whole stroke', () => {
  const tiles = [tile('west', 0, 0), tile('east', 8, 0, true), tile('far', 24, 0)];
  const inside = sculptJoinedTerrain(tiles, 'west', 3, 2, 0, 1, 'raise');
  expect(inside[1]).toBe(tiles[1]);
  expect(inside[2]).toBe(tiles[2]);
  expect(() => sculptJoinedTerrain(tiles, 'west', 4, 2, 0, 1, 'raise')).toThrow(/Unlock/);
  expect(tiles.every(brush => brush.heights === undefined)).toBe(true);
});

test('controller and mouse map local terrain hits to the same bounded heightfield',()=>{
  const brush=tile('ridge',0,0);
  expect(terrainGridAt(brush,{x:-4.0001,y:4.0001})).toEqual([0,brush.steps]);
  expect(terrainGridAt(brush,{x:0,y:0})).toEqual([Math.round(brush.steps/2),Math.round(brush.steps/2)]);
});

test('an ambiguous border stays disconnected and an interior stroke keeps the safety bound',()=>{
  const tiles=[tile('a',0,0),tile('b',8,0),tile('c',8,0)];
  expect(exactTerrainJoins(tiles)).toEqual([]);
  const moved=sculptJoinedTerrain(tiles,'a',4,2,1.5,1,'raise');
  expect(moved[1]).toBe(tiles[1]);
  expect(moved[2]).toBe(tiles[2]);
  expect(terrainVertexHeight(moved[0],3,1)).toBeGreaterThan(terrainVertexHeight(tiles[0],3,1));
  expect(sculptJoinedTerrain(tiles,'a',2,2,1,1,'smooth')).toBe(tiles);
  expect(()=>sculptJoinedTerrain(Array.from({length:257},(_,i)=>tile(String(i),i*8,0)),'0',2,2,0,1,'raise')).toThrow(/bound/);
});

test('blend a selected border into a locked neighbor and retain its material and opposite edge',()=>{
  for(const [x,y,edge,inner,far] of [[8,0,14,13,10],[-8,0,10,11,14],[0,8,22,17,2],[0,-8,2,7,22]]){
    const src=tile('source',0,0);
    const target={...tile('target',x,y,true),heights:Array(25).fill(1)};
    const input=[src,target];
    expect(terrainBlendTargets(input,'source')).toHaveLength(1);
    const out=blendTerrainBorder(input,'source','target',2);
    expect(out[0].heights![edge]).toBe(1);
    expect(out[0].heights![inner]).toBe(0.5);
    expect(out[0].heights![far]).toBe(0);
    expect(out[0].materialId).toBe(src.materialId);
    expect(out[1]).toBe(target);
    expect(src.heights).toBeUndefined();
    expect(exactTerrainJoins(out)).toHaveLength(1);
    expect(terrainBlendTargets(out,'source')).toEqual([]);
    expect(()=>blendTerrainBorder(input,'target','source',2)).toThrow(/unlocked/);
  }
});
test('refuse a blend that pulls a third tile apart or introduces an ambiguous seam',()=>{
  const a=tile('a',0,0), b={...tile('b',8,0),heights:Array(25).fill(1)};
  expect(()=>blendTerrainBorder([a,b,tile('c',0,8)],'a','b',2)).toThrow(/split another seam/);
  expect(()=>blendTerrainBorder([a,b,{...b,id:'c'}],'a','b',2)).toThrow(/duplicate tiles/);
  expect(terrainBlendTargets([a,{...b,steps:8}],'a')).toEqual([]);
});

test('stitching blends the entire grid once and keeps unrelated tiles and the source intact',()=>{
  const grid=[tile('a',0,0),tile('b',8,0),tile('c',0,8),tile('d',8,8)]
    .map((b,i)=>({...b,heights:Array(25).fill(i*2)}));
  const far=tile('alone',40,0);
  const out=stitchTerrain([...grid,far],'a',2);
  expect(out).toMatchObject({tiles:4,borders:4});
  expect(exactTerrainJoins(out.geometry)).toHaveLength(4);
  expect([24,20,4,0].map((corner,i)=>out.geometry[i].heights![corner])).toEqual([3,3,3,3]);
  expect(out.geometry[0].heights![13]).toBe(.5);
  expect(out.geometry[0].heights![12]).toBe(0);
  expect(out.geometry[4]).toBe(far);
  expect(grid[0].heights[24]).toBe(0);
  expect(stitchTerrain(out.geometry,'c',2).geometry.every((t,i)=>t===out.geometry[i])).toBe(true);
});

test('stitching respects fixed neighbors and rejects conflicting corner pins and duplicates atomically',()=>{
  const a=tile('a',0,0),b={...tile('b',8,0,true),heights:Array(25).fill(1)};
  const out=stitchTerrain([a,b],'a',2);
  expect(out.geometry[1]).toBe(b);
  expect(out.geometry[0].heights![4]).toBe(1);
  expect(()=>stitchTerrain([a,b,tile('c',0,8,true)],'a',2)).toThrow(/Locked heights/);
  expect(()=>stitchTerrain([a,b,{...b,id:'copy'}],'a',2)).toThrow(/duplicate/);
  expect(a.heights).toBeUndefined();
});

test('extend sculpted edges in every direction without changing existing tiles',()=>{
  const start={...tile('first',0,0),heights:Array.from({length:25},(_,i)=>i/10)};
  const original=structuredClone(start);
  for(const side of [0,1,2,3] as const){
    const added=extendTerrain([start],start.id,side,1);
    expect(exactTerrainJoins([start,added])).toHaveLength(1);
    expect(added.materialId).toBe(start.materialId);
    const at=[10,14,2,22][side];
    expect(added.heights![at]).toBeCloseTo(start.heights[at]+1);
    expect(()=>extendTerrain([start,added],start.id,side,0)).toThrow(/occupied/);
  }
  expect(start).toEqual(original);
});
test('span a gap with a locked landing and a sculpted side',()=>{
  const west=tile('west',0,0);
  const east={...tile('east',16,0,true),heights:Array(25).fill(2)};
  const north={...tile('north',8,8),heights:Array(25).fill(0)};
  north.heights.splice(0,5,0,.25,.5,1,2);
  const region=[west,east,north];
  const next=extendTerrain(region,'west',1,0);
  expect(exactTerrainJoins([...region,next])).toHaveLength(3);
  expect(next.heights![12]).toBeCloseTo(.75);
  expect(()=>extendTerrain(region,'west',1,1)).toThrow(/far edge/);
  north.heights[0]=2;
  expect(()=>extendTerrain(region,'west',1,0)).toThrow(/corners/);
  expect(()=>extendTerrain([west],'west',1,-3)).toThrow(/thickness/);
});
