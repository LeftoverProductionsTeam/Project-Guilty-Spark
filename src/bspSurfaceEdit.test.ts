import {expect,test} from 'vitest';
import {nativeEdgePick} from './seamEdges';
import {applyBspVertexEdits,groupBspSelection,moveBspVertices,pickedBspVertices,selectBspSurface} from './bspSurfaceEdit';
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

test('Ctrl-click toggles BSP parts and plain click replaces the selection',()=>{
  const second=nativeEdgePick(mesh,'a'.repeat(64),1,[3.98,2,0])!;
  for(const part of ['face','edge','vertex'] as const){
    const selected=selectBspSurface([pick],second,part,true,mesh);
    expect(selected).toEqual([pick,second]);
    expect(selectBspSurface(selected,second,part,true,mesh)).toEqual([pick]);
    expect(selectBspSurface(selected,second,part,false,mesh)).toEqual([second]);
  }
});

test('shared edges and vertices toggle across UV seams and move just once',()=>{
  const sharedA=nativeEdgePick(mesh,'a'.repeat(64),0,[3.98,.03,0])!;
  const sharedB=nativeEdgePick(mesh,'a'.repeat(64),1,[3.99,.04,0])!;
  expect(selectBspSurface([sharedA],sharedB,'vertex',true,mesh)).toEqual([]);
  const seamA=nativeEdgePick(mesh,'a'.repeat(64),0,[2,1.98,0])!;
  const seamB=nativeEdgePick(mesh,'a'.repeat(64),1,[2,2.02,0])!;
  expect(selectBspSurface([seamA],seamB,'edge',true,mesh)).toEqual([]);
  const [group]=groupBspSelection([seamA,seamB],'face',mesh);
  const edits=moveBspVertices([],mesh,group.bspIndex,group.ids,[0,0,1]);
  expect(edits).toHaveLength(4);
  expect(edits.every(edit=>edit.delta[2]===1)).toBe(true);
});
