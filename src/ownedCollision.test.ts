import { beforeEach, expect, test, vi } from 'vitest';
import type {Project,SceneObject,MeshData} from './types';
import {collisionBounds,floorSnapDelta} from './floorSnap';
import {Matrix4} from 'three';
test('snaps rotated scenery with offset linked collision and reads the pinned hull on every drop',async()=>{
  const {importedDropBody,collider}=await import('./useEndToFloor');
  const project={id:'map',assets:[{id:'sign',sha256:'a'.repeat(64)}]} as Project;
  const object={id:'instance',assetId:'sign',position:[1,2,9],rotation:[Math.PI/2,0,0],scale:[2,1,3]} as SceneObject;
  const visual={positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],linkedCollisionBounds:[[2,0,-1],[3,1,0]]} as MeshData;
  const body=importedDropBody(project,object,visual);
  const bounds=collisionBounds(body.preview,body.matrix);
  expect(bounds.min.y).toBeCloseTo(6);
  expect(bounds.max.y).toBeCloseTo(8);
  expect(bounds.min.z).toBe(6);
  const hull={positions:[2,0,-1,3,0,-1,2,1,-1],indices:[0,1,2]};
  invoke.mockResolvedValueOnce(hull).mockRejectedValueOnce(Error('Source changed'));
  const actual=await collider(body);
  expect(invoke).toHaveBeenCalledWith('preview_imported_collision',{projectId:'map',assetId:'sign',
    sourceSha256:'a'.repeat(64),rotation:object.rotation,scale:object.scale});
  const ground={matrix:new Matrix4(),mesh:{positions:[-20,-20,0,20,-20,0,0,20,0],indices:[0,1,2]}};
  expect(floorSnapDelta([collisionBounds(actual!,body.matrix)],[ground])).toBeCloseTo(-5.9999,6);
  await expect(collider(body)).rejects.toThrow('Source changed');
});
const invoke=vi.hoisted(()=>vi.fn());
vi.mock('./api',()=>({call:invoke}));
beforeEach(()=>{vi.resetModules();invoke.mockReset();});
test('the preview and snap loader share one exact source request and retry a rejected read',async()=>{
  const {loadOwnedCollision}=await import('./useEndToFloor');
  const source={projectId:'a',sourceSha256:'a'.repeat(64),tagId:1},mesh={positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2],label:'native',source:'halo-model-collision'};
  let finish!:(value:unknown)=>void;invoke.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const first=loadOwnedCollision(source),second=loadOwnedCollision({...source});expect(second).toBe(first);expect(invoke).toHaveBeenCalledTimes(1);finish(mesh);expect(await first).toBe(mesh);
  invoke.mockRejectedValueOnce(Error('Source changed'));
  const changed={...source,sourceSha256:'b'.repeat(64)};
  await expect(loadOwnedCollision(changed)).rejects.toThrow('Source changed');
  invoke.mockResolvedValueOnce(null);expect(await loadOwnedCollision(changed)).toBeNull();expect(invoke).toHaveBeenCalledTimes(3);
  expect(await loadOwnedCollision(source)).toBe(mesh);expect(invoke).toHaveBeenCalledTimes(3);
});
test('collision entries are bounded and a failed evicted request cannot remove its newer replacement',async()=>{
  const {loadOwnedCollision}=await import('./useEndToFloor');
  const source={projectId:'a',sourceSha256:'a'.repeat(64),tagId:0};
  let reject!:(error:Error)=>void;invoke.mockImplementationOnce(()=>new Promise((_,fail)=>{reject=fail;}));
  const oldest=loadOwnedCollision(source);const rejection=expect(oldest).rejects.toThrow('late failure');
  invoke.mockResolvedValue(null);
  for(let tagId=1;tagId<=96;tagId++)await loadOwnedCollision({...source,tagId});
  const replacement=loadOwnedCollision(source);reject(Error('late failure'));await rejection;
  expect(loadOwnedCollision(source)).toBe(replacement);expect(invoke).toHaveBeenCalledTimes(98);
});
