import { expect, it } from 'vitest';
import { reviewedGeometryRevision } from './ceSceneryRevision';
import { historyReducer, initialHistory } from './editor';
import type { Asset, Project, SceneObject } from './types';

const old: Asset = { id:'old', kind:'obj', name:'stone.obj', path:'stone.obj', sha256:'a'.repeat(64),
  materials:['Trim','Stone','Removed'], hasUvs:true, vertices:8, triangles:12 };
const asset: Asset = { ...old, id:'new', sha256:'b'.repeat(64), materials:['Stone','trim','Added','Trim'] };
const placement = (id:string): SceneObject => ({id, name:'Rock', kind:'Workshop mesh', assetId:old.id,
  tagId:null, position:[1,2,3], rotation:[0,0,0], scale:[1,1,1], visible:true, sourceOffset:null, rotationOffset:null});
const original = { id:'map', history:[], assets:[old], scene:[placement('one'),placement('two')],
  ceSceneryMaterials:{old:{Trim:'props/metal',Stone:'props/rock',Removed:'props/wood'}} } as unknown as Project;
const imported = { ...original, assets:[old,asset] };
const result = {project:imported, asset};

it('moves all placements and only exact material names in one reversible edit', () => {
  const {count, project} = reviewedGeometryRevision(original,old.id,result,asset.sha256);
  expect(count).toBe(2);
  expect(project.scene.map(o=>o.assetId)).toEqual(['new','new']);
  expect(project.ceSceneryMaterials?.new).toEqual({Trim:'props/metal',Stone:'props/rock'});
  expect(project.ceSceneryMaterials?.old).toBe(original.ceSceneryMaterials?.old);
  expect(original.ceSceneryMaterials?.new).toBeUndefined();
  const loaded = historyReducer(initialHistory,{type:'load',project:original});
  const library = historyReducer(loaded,{type:'assets',project:imported});
  const applied = historyReducer(library,{type:'edit',project,description:'Apply reviewed Blender geometry'});
  expect(applied.past).toHaveLength(1);
  const undo = historyReducer(applied,{type:'undo'});
  expect(undo.current?.scene).toEqual(original.scene);
  expect(undo.current?.assets).toEqual(imported.assets);
  expect(undo.current?.ceSceneryMaterials).toEqual(original.ceSceneryMaterials);
  const redo = historyReducer(undo,{type:'redo'});
  expect(redo.current?.scene).toEqual(project.scene);
  expect(redo.current?.ceSceneryMaterials).toEqual(project.ceSceneryMaterials);
});

it('preserves existing destination choices and never fills a renamed or unbound slot', () => {
  const current = {...imported,ceSceneryMaterials:{...original.ceSceneryMaterials,new:{Stone:'other/rock'}}};
  const {project} = reviewedGeometryRevision(current,old.id,result,asset.sha256);
  expect(project.ceSceneryMaterials?.new).toEqual({Stone:'other/rock',Trim:'props/metal'});
  const renamed = {...asset,materials:['trim','stone']};
  const changed = {asset:renamed,project:{...imported,assets:[old,renamed]}};
  expect(reviewedGeometryRevision(original,old.id,changed,asset.sha256).project.ceSceneryMaterials)
    .toBe(original.ceSceneryMaterials);
});

it('rejects a different map, missing original asset or mismatched reviewed revision', () => {
  for (const project of [{...imported,id:'other'},{...imported,assets:[asset]},
    {...imported,assets:[{...old,sha256:'changed'},asset]}]) {
    expect(()=>reviewedGeometryRevision(original,old.id,{project,asset},asset.sha256)).toThrow();
  }
  expect(()=>reviewedGeometryRevision(original,old.id,result,'stale')).toThrow();
  expect(()=>reviewedGeometryRevision(original,asset.id,result,asset.sha256)).toThrow();
});

it('simplifies just one placement, preserving transforms, shared assignments and both library copies across history', () => {
  const {count,project}=reviewedGeometryRevision(imported,old.id,result,asset.sha256,'two');
  expect(count).toBe(1);
  expect(project.scene[0]).toBe(original.scene[0]);
  expect(project.scene[1]).toEqual({...original.scene[1],assetId:asset.id});
  expect(project.ceSceneryMaterials?.new).toEqual({Trim:'props/metal',Stone:'props/rock'});
  const loaded=historyReducer(initialHistory,{type:'load',project:imported});
  const applied=historyReducer(loaded,{type:'edit',project,description:'Simplify selected model'});
  const undo=historyReducer(applied,{type:'undo'});
  expect(undo.current?.assets).toEqual(imported.assets);
  expect(undo.current?.scene).toEqual(original.scene);
  expect(historyReducer(undo,{type:'redo'}).current?.scene).toEqual(project.scene);
  expect(()=>reviewedGeometryRevision(imported,old.id,result,asset.sha256,'missing')).toThrow(/placement/);
});
