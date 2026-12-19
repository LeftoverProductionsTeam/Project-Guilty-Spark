import {expect, test} from 'vitest';
import type {ForgeBrush} from './forge';
import {terrainGridAt, sculptJoinedTerrain, terrainVertexHeight} from './terrain';
import {blendTerrainBorder,terrainBlendTargets,exactTerrainJoins} from './terrainJoinAnalysis';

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
