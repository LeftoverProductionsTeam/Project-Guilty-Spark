import {expect,test} from 'vitest';
import {nativeEdgePick} from './seamEdges';
import {applyBspVertexEdits,moveBspVertices,pickedBspVertices} from './bspSurfaceEdit';
import type {MeshData} from './types';

const mesh: MeshData = {
  label:'Two native triangles',source:'halo-render',
  positions:[0,0,0, 4,0,0, 0,4,0, 4,0,0, 4,4,0, 0,4,0],
  indices:[0,1,2,3,4,5],
  materialRanges:[{shaderTagId:1,bspIndex:0,lightmapIndex:-1,indexStart:0,indexCount:6}],
};
const pick=nativeEdgePick(mesh,'a'.repeat(64),0,[2,0.03,0])!;

test('face, edge and vertex selections resolve the displayed native vertices',()=>{
  expect(pickedBspVertices(pick,'face')).toEqual([0,1,2]);
  expect(pickedBspVertices(pick,'edge')).toEqual([0,1]);
  expect(pickedBspVertices(pick,'vertex')).toHaveLength(1);
});
test('moving an edge also moves its coincident copies and keeps material UV ranges',()=>{
  const staged=moveBspVertices([],mesh,0,pickedBspVertices(pick,'edge'),[0,0,1]);
  const preview=applyBspVertexEdits(mesh,staged);
  expect([preview.positions[2],preview.positions[5],preview.positions[11]]).toEqual([1,1,1]);
  expect(preview.indices).toBe(mesh.indices);
  expect(preview.materialRanges).toBe(mesh.materialRanges);
  expect(mesh.positions[2]).toBe(0);
  expect(moveBspVertices(staged,mesh,0,[0,1],[0,0,-1])).toEqual([]);
});
test('a move that flips a triangle is refused',()=>{
  expect(()=>applyBspVertexEdits(mesh,moveBspVertices([],mesh,0,[2],[0,-5,0]))).toThrow(/flip/);
});
