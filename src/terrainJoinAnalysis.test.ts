import { expect, test } from 'vitest';
import type { ForgeBrush } from './forge';
import { blendTerrainBorder, exactTerrainJoins, extendTerrain, matchedTerrainSides,
  stitchTerrain, terrainBlendTargets, terrainEdgeIndex, terrainSnapCandidates } from './terrainJoinAnalysis';

// Coordinates given in the first tile's frame, away from the world origin.
const yaw = .63;
function tile(id:string, x:number, y:number, turns=0, width=8, depth=6):ForgeBrush {
  const c=Math.cos(yaw),s=Math.sin(yaw);
  return {id,name:id,kind:'terrain',materialId:'earth',visible:true,locked:false,
    position:[12+x*c-y*s,-8+x*s+y*c,3],rotation:[0,0,yaw+turns*Math.PI/2],
    dimensions:[width,depth,2],steps:2,heights:Array(9).fill(0)};
}

test('yawed terrain matches reversed samples across unequal perpendicular lengths',()=>{
  const a=tile('a',0,0), b=tile('b',9,0,-1,6,10);
  for(let k=0;k<=2;k++)b.heights![terrainEdgeIndex(2,2,k)]=k+1;
  b.locked=true;
  const join={firstId:'a',secondId:'b',firstSide:1,secondSide:2,reversed:true};
  expect(matchedTerrainSides([a,b])).toEqual([join]);
  expect(exactTerrainJoins([a,b])).toEqual([]);
  expect(terrainBlendTargets([b,a],'a')[0]).toMatchObject({side:1,opposite:2,difference:3,reversed:true});
  const out=blendTerrainBorder([a,b],'a','b',2);
  expect(out[0].heights).toEqual([0,1.5,3,0,1,2,0,.5,1]);
  expect(out[1]).toBe(b);
  expect(exactTerrainJoins(out)).toEqual([join]);
  expect(terrainBlendTargets(out,'b')).toEqual([]);
  const moved={...out[0],position:tile('a',-.3,.1).position};
  expect(terrainSnapCandidates(moved,b,.3)).toEqual([]);
  const snap=terrainSnapCandidates(moved,b,.4);
  expect(snap).toHaveLength(1);
  expect(snap[0].distance).toBeCloseTo(Math.hypot(.3,.1));
  expect(exactTerrainJoins([{...moved,position:snap[0].position},b])).toEqual([join]);
  expect(terrainSnapCandidates(b,moved,.4)).toEqual([]);
});

test('stitching links rotated shared corners once and respects locked heights',()=>{
  const grid=[tile('sw',0,0),tile('se',9,0,2,10,6),tile('nw',0,7,1,8,8),tile('ne',9,7,-1,8,10)];
  grid.forEach((t,i)=>t.heights!.fill(i*2));
  const result=stitchTerrain(grid,'sw',2);
  expect(result).toMatchObject({tiles:4,borders:4});
  expect(exactTerrainJoins(result.geometry)).toHaveLength(4);
  const corners=[8,2,0,2];
  expect(result.geometry.map((tile,i)=>tile.heights![corners[i]])).toEqual([3,3,3,3]);
  grid[3].locked=true;
  const pinned=stitchTerrain(grid,'sw',1);
  expect(pinned.geometry.map((tile,i)=>tile.heights![corners[i]])).toEqual([6,6,6,6]);
  grid[1].locked=true;
  expect(()=>stitchTerrain(grid,'sw',1)).toThrow(/Locked heights/);
  expect(grid[0].heights).toEqual(Array(9).fill(0));
});

test('partial and competing seams never weld and differing steps require explicit resampling',()=>{
  const a=tile('a',0,0),b=tile('b',8,0),partial=tile('partial',8,1,0,8,4);
  const finer={...b,id:'fine',steps:4,heights:Array(25).fill(2)};
  expect(matchedTerrainSides([a,finer])).toHaveLength(1);
  expect(exactTerrainJoins([a,finer])).toEqual([]);
  expect(()=>stitchTerrain([a,finer],'a',1)).toThrow(/steps/);
  for(const other of [partial,finer]){
    expect(matchedTerrainSides([a,b,other])).toEqual([]);
    expect(()=>stitchTerrain([a,b,other],'a',1)).toThrow(/duplicate/);
  }
  const invalidTiles:ForgeBrush[]=[tile('wrong',8,0,.01),tile('short',8,0,0,8,5.9),
    {...b,rotation:[1e-7,0,yaw]},{...b,position:[b.position[0],b.position[1],3.1]},
    {...b,dimensions:[8,6,3]}];
  for(const invalid of invalidTiles){
    expect(matchedTerrainSides([a,invalid])).toEqual([]);
  }
});

test('extension follows the local axis, bridges a reversed landing and refuses occupied space',()=>{
  const a=tile('a',0,0),far=tile('far',17,0,-1,6,10);
  far.locked=true;
  far.heights!.splice(0,3,1,2,3);
  const bridge=extendTerrain([a,far],'a',1,0);
  expect(bridge.position[0]).toBeCloseTo(tile('mid',8,0).position[0]);
  expect(bridge.position[1]).toBeCloseTo(tile('mid',8,0).position[1]);
  expect(bridge.heights).toEqual([0,1.5,3,0,1,2,0,.5,1]);
  expect(exactTerrainJoins([a,far,bridge])).toHaveLength(2);
  expect(()=>extendTerrain([a,far],'a',1,1)).toThrow(/far edge/);
  expect(()=>extendTerrain([a,tile('blocker',9,2,.35)],'a',1,0)).toThrow(/occupied/);
  expect(()=>extendTerrain([a,{...far,steps:4,heights:[]}],'a',1,0)).toThrow(/steps/);
});
