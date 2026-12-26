import { expect, it } from 'vitest';
import { assignNearModel, nearModelChoices } from './ceSceneryLods';
import { historyReducer, initialHistory } from './editor';
import type { Asset, Project } from './types';

const far: Asset = {
  id:'far', name:'Pad reduced.obj', path:'far.obj', kind:'obj', sha256:'a'.repeat(64),
  vertices:3000, triangles:4096, hasUvs:true, materials:['Rock','Trim'],
};
const near: Asset = {...far,id:'near',name:'Pad.obj',path:'near.obj',sha256:'b'.repeat(64),triangles:32768,vertices:65535};
const project = {id:'ce',assets:[far,near],history:[],ceSceneryMaterials:{far:{Trim:'props/trim'}}} as unknown as Project;

it('offers only unique, pinned, higher-detail OBJ models with matching material slots', () => {
  expect(nearModelChoices(project,far)).toEqual([near]);
  for (const patch of [
    {kind:'custom-sound'}, {hasUvs:false}, {vertices:65536}, {triangles:32769}, {triangles:4096},
    {materials:[]}, {materials:['Trim','Rock']}, {materials:['rock','Trim']}, {sha256:'invalid'},
    {sha256:far.sha256.toUpperCase()},
  ]) {
    expect(nearModelChoices({...project,assets:[far,{...near,...patch}]},far)).toEqual([]);
  }
  for (const patch of [{triangles:4097},{hasUvs:false},{materials:['Rock','Rock']},{materials:[' ']}]) {
    const changed = {...far,...patch};
    expect(nearModelChoices({...project,assets:[changed,{...near,materials:changed.materials}]},changed)).toEqual([]);
  }
  for (const duplicate of [near,far]) {
    expect(nearModelChoices({...project,assets:[far,near,duplicate]},far)).toEqual([]);
  }
  const forge = {...project,quickForge:{} as NonNullable<Project['quickForge']>};
  expect(nearModelChoices(forge,far)).toEqual([]);
  expect(() => assignNearModel(forge,far,near)).toThrow();
  expect(() => assignNearModel(project,{...far,sha256:'stale'},near)).toThrow();
  expect(() => assignNearModel(project,far,{...near,sha256:'stale'})).toThrow();
});

it('blocks chains in both directions, including a later edit to the existing near model', () => {
  const tiny = {...far,id:'tiny',sha256:'c'.repeat(64),triangles:12};
  const all = {...project,assets:[tiny,far,near]};
  expect(() => assignNearModel(assignNearModel(all,tiny,far),far,near)).toThrow();
  expect(() => assignNearModel(assignNearModel(all,far,near),tiny,far)).toThrow();
});

it('stores the two pins in a single edit, changes whole pixel cutoffs and removes the last pair', () => {
  const paired = assignNearModel(project,far,near);
  expect(project.ceSceneryLods).toBeUndefined();
  expect(paired.ceSceneryLods?.far).toEqual({nearAssetId:near.id,nearSha256:near.sha256,farSha256:far.sha256,switchPixels:128});
  expect(assignNearModel(paired,far,near,128)).toBe(paired);
  for (const pixels of [0,1.5,4097,NaN]) expect(() => assignNearModel(paired,far,near,pixels)).toThrow();
  for (const pixels of [1,4096]) expect(assignNearModel(paired,far,near,pixels).ceSceneryLods?.far.switchPixels).toBe(pixels);
  const loaded = historyReducer(initialHistory,{type:'load',project});
  const edited = historyReducer(loaded,{type:'edit',project:paired,description:'Add near model'});
  const saved = historyReducer(edited,{type:'saved',project:JSON.parse(JSON.stringify(edited.current))});
  const undo = historyReducer(saved,{type:'undo'});
  expect(undo.current?.ceSceneryLods).toBeUndefined();
  expect(undo.dirty).toBe(true);
  const redo = historyReducer(undo,{type:'redo'});
  expect(redo.current?.ceSceneryLods).toEqual(paired.ceSceneryLods);
  expect(redo.dirty).toBe(false);
  expect(assignNearModel(redo.current!,far).ceSceneryLods).toBeUndefined();
  expect(assignNearModel(redo.current!,far).ceSceneryMaterials).toEqual(project.ceSceneryMaterials);
});
