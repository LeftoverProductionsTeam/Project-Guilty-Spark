import { expect, test } from 'vitest';
import type { ForgeBrush } from './forge';
import { snapBrushToAuthoredMesh } from './snapGeometry';
import { exactTerrainJoins } from './terrainJoinAnalysis';

function tile(id:string,x:number,y:number,yaw=.37):ForgeBrush {
  const c=Math.cos(.37),s=Math.sin(.37);
  return {id,name:id,kind:'terrain',position:[x*c-y*s,x*s+y*c,0],rotation:[0,0,yaw],
    dimensions:[8,8,2],steps:4,materialId:'stone',locked:false,visible:true};
}

test('a rotated corner snaps to one pose when both neighbors weld there',()=>{
  const moving=tile('moving',.2,.3);
  const neighbors=[tile('west',-8,0,.37+Math.PI),tile('south',0,-8)];
  const snap=snapBrushToAuthoredMesh(moving,[...neighbors,moving]);
  expect(snap?.kind).toBe('terrain-edge');
  expect(snap!.distance).toBeCloseTo(Math.hypot(.2,.3));
  const joins=exactTerrainJoins([...neighbors,{...moving,position:snap!.position}]);
  expect(joins).toHaveLength(2);
  expect(joins[0].reversed).toBe(true);
});

test('different equidistant terrain poses and out-of-bounds positions are refused',()=>{
  const moving=tile('moving',0,0);
  expect(snapBrushToAuthoredMesh(moving,[tile('left',-8.4,0),tile('right',8.4,0)])).toBeNull();
  const at=(x:number):ForgeBrush=>({...tile(String(x),0,0,0),position:[x,0,0]});
  expect(snapBrushToAuthoredMesh(at(2048),[at(2040.2)])).toBeNull();
});

test('one-step terrain occupies a border but never welds or permits an ambiguous snap',()=>{
  const neighbor=tile('west',-8,0);
  const single={...neighbor,id:'single',steps:1};
  expect(exactTerrainJoins([single,{...tile('other',0,0),steps:1}])).toEqual([]);
  expect(snapBrushToAuthoredMesh(tile('moving',.2,0),[neighbor,single])).toBeNull();
});
