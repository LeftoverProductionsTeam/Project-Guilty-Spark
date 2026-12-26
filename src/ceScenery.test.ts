import { expect, it } from 'vitest';
import { assignCeShader, ceShaderChoices, ceShaderPath, isCeSourceBuild } from './ceScenery';
import { historyReducer, initialHistory } from './editor';
import type { Asset, MapInspection, Project, Tag } from './types';

const asset: Asset = { id:'stone', name:'stone.obj', kind:'obj', path:'stone.obj', sha256:'a'.repeat(64),
  vertices:8, triangles:12, hasUvs:true, materials:['Trim','trim','__proto__'] };
const project = { id:'ce', history:[], assets:[asset], activeBuildTarget:'target', source:{sha256:'source'},
  buildTargets:[{id:'target',builder:'invader-ce',runtimeId:'haloCustomEdition',ceCompatibleTagset:true,openSauce:false}],
} as unknown as Project;
const inspection = { sha256:'source', header:{version:609,scenarioType:1,compressed:false,extended:false} } as MapInspection;

it('uses only a matching, standard CE source and leaves QuickForge on its own material path', () => {
  for (const version of [6,7,609]) expect(isCeSourceBuild(project,{...inspection,header:{...inspection.header,version}})).toBe(true);
  expect(isCeSourceBuild(project,{...inspection,sha256:'other'})).toBe(false);
  expect(isCeSourceBuild(project,{...inspection,header:{...inspection.header,version:13}})).toBe(false);
  expect(isCeSourceBuild({...project,activeBuildTarget:null},inspection)).toBe(false);
  const forge = {...project,quickForge:{} as NonNullable<Project['quickForge']>};
  expect(isCeSourceBuild(forge,inspection)).toBe(false);
  expect(() => assignCeShader(forge,asset,'Trim','shaders/stone')).toThrow();
});

it('offers local model and environment shaders with safe extensionless basenames', () => {
  const tags = [{class:'soso',path:'Props\\Stone'}, {class:'senv',path:'ground/grass'},
    {class:'senv',path:'ground/grass'}, {class:'senv',path:'other',external:true},
    {class:'bitm',path:'bitmaps/grass'}, {class:'soso',path:'props/..'}] as Tag[];
  expect(ceShaderChoices(tags)).toEqual([['ground/grass','senv'],['props/stone','soso']]);
  for (const value of ['../stone','a//b','C:\\stone','/root','bad.shader_model','con','a'.repeat(101)])
    expect(() => ceShaderPath(value)).toThrow();
});

it('shares an immutable binding per asset, keeps exact material keys and clears the final assignment', () => {
  const first = assignCeShader(project,asset,'Trim','Props\\Rock');
  const second = assignCeShader(first,asset,'trim','ground/grass');
  expect(project.ceSceneryMaterials).toBeUndefined();
  expect(first.ceSceneryMaterials?.stone).toEqual({Trim:'props/rock'});
  expect(second.ceSceneryMaterials?.stone).toEqual({Trim:'props/rock',trim:'ground/grass'});
  expect(assignCeShader(second,asset,'Trim','props/rock')).toBe(second);
  expect(assignCeShader(first,asset,'Trim','')).not.toHaveProperty('ceSceneryMaterials');
  expect(() => assignCeShader(first,asset,'TRIM','props/test')).toThrow();
  expect(() => assignCeShader(first,{...asset,sha256:'changed'},'Trim','props/test')).toThrow();
  expect(assignCeShader(first,asset,'__proto__','props/test').ceSceneryMaterials?.stone['__proto__']).toBe('props/test');
});

it('restores the exact saved binding across undo and redo', () => {
  const loaded = historyReducer(initialHistory,{type:'load',project});
  const next = assignCeShader(project,asset,'Trim','props/rock');
  const edited = historyReducer(loaded,{type:'edit',project:next,description:'Assign shader'});
  const saved = historyReducer(edited,{type:'saved',project:edited.current!});
  const undo = historyReducer(saved,{type:'undo'});
  expect(undo.dirty).toBe(true);
  expect(undo.current?.ceSceneryMaterials).toBeUndefined();
  const redo = historyReducer(undo,{type:'redo'});
  expect(redo.dirty).toBe(false);
  expect(redo.current?.ceSceneryMaterials).toEqual(next.ceSceneryMaterials);
});
