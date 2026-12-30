import { expect, it } from 'vitest';
import { importedPlacement, matchingModelCopy,packagePlacement } from './modelImport';
import { artworkRevisionSlots, reviewedGeometryRevision,reviseSceneryArtwork } from './ceSceneryRevision';
import { assignNearModel } from './ceSceneryLods';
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

it('records the exact linked parts and their distinct impacts on revision',()=>{
  const path='scenery/spark_art/gs_'+'c'.repeat(32)+'_art';
  const bound={...original,ceSceneryMaterials:{old:{Trim:path+'_9',Stone:path,Removed:'props/rock'}}};
  expect(artworkRevisionSlots(bound,old,['Trim','Stone'])).toEqual([['Trim','glass'],['Stone','-']]);
  expect(artworkRevisionSlots({...bound,ceSceneryMaterials:{old:{Trim:path+'_29',Stone:path+'_32'}}},old,['Trim','Stone']))
    .toEqual([['Trim','leaves'],['Stone','hunter_shield']]);
  expect(()=>artworkRevisionSlots(bound,old,['Trim'])).toThrow(/share/);
  expect(artworkRevisionSlots(original,old,['Stone'])).toEqual([['Stone','-']]);
});

it('changes only the selected texture and keeps both models across Undo, Redo and serialization',()=>{
  const source={...old,materials:['Trim']},copy={...asset,materials:['Trim']};
  const start={...original,assets:[source],ceSceneryMaterials:{old:{Trim:'props/metal'}}};
  const revised={project:{...start,assets:[source,copy]},asset:copy,warnings:[],
    mesh:{source:'obj',label:'copy',positions:[],indices:[],artworkSha256:'d'.repeat(64)}};
  const next=reviseSceneryArtwork(start,'one',source,revised);
  const metal={...start,ceSceneryMaterials:{old:{Trim:'scenery/spark_art/gs_'+'a'.repeat(32)+'_art_6'}}};
  expect(reviseSceneryArtwork(metal,'one',source,revised).ceSceneryMaterials?.new?.Trim)
    .toBe('scenery/spark_art/gs_'+'d'.repeat(32)+'_art_6');
  expect(next.scene[0]).toEqual({...start.scene[0],assetId:'new'});
  expect(next.scene[1]).toEqual(start.scene[1]);
  const ids=['one','two'];
  const shared=reviseSceneryArtwork(metal,'one',source,revised,['Trim'],ids);
  expect(shared.scene).toEqual(metal.scene.map(row=>({...row,assetId:'new'})));
  expect(shared.assets).toHaveLength(2);
  expect(shared.ceSceneryMaterials?.new.Trim).toBe('scenery/spark_art/gs_'+'d'.repeat(32)+'_art_6');
  const history=historyReducer({...initialHistory,current:metal},{type:'edit',project:shared,description:'Shared texture'});
  const reverted=historyReducer(history,{type:'undo'});
  expect(reverted.current?.scene).toEqual(metal.scene);
  expect(JSON.parse(JSON.stringify(historyReducer(reverted,{type:'redo'}).current)).scene).toEqual(shared.scene);
  for(const stale of [['one'],['one','other'],['one','one'],['two','other']])
    expect(()=>reviseSceneryArtwork(metal,'one',source,revised,['Trim'],stale)).toThrow(/placements changed/);
  expect(next.ceSceneryMaterials).toEqual({old:{Trim:'props/metal'},new:{Trim:'scenery/spark_art/gs_'+'d'.repeat(32)+'_art'}});
  const loaded=historyReducer(initialHistory,{type:'load',project:start});
  const library=historyReducer(loaded,{type:'assets',project:revised.project});
  const change=historyReducer(library,{type:'edit',project:next,description:'Texture'});
  const undo=historyReducer(change,{type:'undo'});
  expect(undo.current?.scene).toEqual(start.scene);
  expect(undo.current?.assets).toEqual(revised.project.assets);
  const redo=historyReducer(undo,{type:'redo'});
  expect(change.current?.history.at(-1)?.description).toBe('Texture');
  expect(JSON.parse(JSON.stringify(redo.current))).toEqual(JSON.parse(JSON.stringify(change.current)));
  expect(()=>reviseSceneryArtwork(start,'one',source,{...revised,asset:{...copy,triangles:99}})).toThrow(/matched/);
  expect(()=>reviseSceneryArtwork(start,'missing',source,revised)).toThrow(/placement changed/);
});

it('replaces a selected slot or all users of one saved DDS without changing other surfaces',()=>{
  const copy={...asset,materials:old.materials};
  const revised={project:{...original,assets:[old,copy]},asset:copy,warnings:[],
    mesh:{source:'obj',label:'copy',positions:[],indices:[],artworkSha256:'d'.repeat(64)}};
  const path='scenery/spark_art/gs_'+'d'.repeat(32)+'_art';
  const next=reviseSceneryArtwork(original,'one',old,revised,['Stone']);
  expect(next.ceSceneryMaterials?.new).toEqual({Trim:'props/metal',Stone:path,Removed:'props/wood'});
  expect(next.scene[1]).toBe(original.scene[1]);
  const prior='scenery/spark_art/gs_'+'a'.repeat(32)+'_art';
  const linked={...original,ceSceneryMaterials:{old:{Trim:prior+'_6',Stone:prior+'_9',Removed:'props/wood'}}};
  for(const selection of [['Trim'],['Removed'],[]])
    expect(()=>reviseSceneryArtwork(linked,'one',old,revised,selection)).toThrow(/share/);
  const replaced=reviseSceneryArtwork(linked,'one',old,revised,['Trim','Stone']);
  expect(replaced.ceSceneryMaterials?.new).toEqual({Trim:path+'_6',Stone:path+'_9',Removed:'props/wood'});
  expect(replaced.ceSceneryMaterials?.old).toEqual(linked.ceSceneryMaterials.old);
  expect(()=>reviseSceneryArtwork(original,'one',old,{...revised,asset},['Trim'])).toThrow(/matched/);
});

it('keeps package placement separate from source identity and rejects malformed coordinates',()=>{
  const pose={position:[1,2,3],rotation:[0.5,0,0]};
  const placement=packagePlacement(pose);
  pose.position[0]=8;
  expect(placement?.position).toEqual([1,2,3]);
  expect(packagePlacement({rotation:pose.rotation})).toEqual({rotation:pose.rotation});
  for(const invalid of [null,{}, {rotation:[1,2]}, {...pose,position:[1,NaN,2]}, {...pose,rotation:[1,'2',3]}])
    expect(()=>packagePlacement(invalid)).toThrow(/model package/);
});

it('registers a model once and records only its requested position in Undo and Redo',()=>{
  const latest={...original,scene:[...original.scene,placement('during-import')]};
  const placed=importedPlacement(original,latest,result,[12,8,4]);
  const loaded=historyReducer(initialHistory,{type:'load',project:latest});
  const library=historyReducer(loaded,{type:'assets',project:imported});
  const edited=historyReducer(library,{type:'edit',project:placed.project,description:'Place model'});
  expect(edited.past).toHaveLength(1);
  const undo=historyReducer(edited,{type:'undo'});
  expect(undo.current?.scene).toEqual(latest.scene);
  expect(undo.current?.assets).toEqual(imported.assets);
  const redo=historyReducer(undo,{type:'redo'});
  expect(redo.current?.scene.filter(row=>row.assetId===asset.id)).toEqual([placed.object]);
  expect(placed.object.position).toEqual([12,8,4]);
  expect(()=>importedPlacement(original,{...latest,id:'other'},result)).toThrow(/map changed/);
  expect(()=>importedPlacement(original,latest,{...result,project:placed.project})).toThrow(/unplaced/);
});

it('reuses only an identical copied source and undoes just the added placement',async()=>{
  const copy={name:'stone',obj:'abc'};
  const saved={...old,sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'};
  const project={...original,assets:[saved]};
  expect(await matchingModelCopy(project,copy)).toBe(saved);
  expect(await matchingModelCopy(project,{...copy,obj:'abc\n# spark-collision-v1'})).toBeUndefined();
  await expect(matchingModelCopy({...project,assets:[saved,{...saved,id:'other'}]},copy)).rejects.toThrow(/preferred material/);
  const latest={...project,assets:[saved,asset]};
  const result={project,asset:saved};
  expect(()=>importedPlacement(project,original,result,[0,0,0],true)).toThrow(/changed/);
  const placed=importedPlacement(project,latest,result,[4,5,6],true);
  expect(placed.project.assets).toBe(latest.assets);
  expect(placed.object.assetId).toBe(saved.id);
  expect(placed.project.ceSceneryMaterials).toBe(project.ceSceneryMaterials);
  const loaded=historyReducer(initialHistory,{type:'load',project:latest});
  const edited=historyReducer(loaded,{type:'edit',project:placed.project,description:'Place again'});
  expect(historyReducer(edited,{type:'undo'}).current?.scene).toEqual(project.scene);
});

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

it('keeps imports that finish while a reviewed model is being applied across Undo and Redo',()=>{
  const sound:Asset={...old,id:'audio',name:'wind.wav',kind:'sound',sha256:'d'.repeat(64)};
  const latest={...original,assets:[old,sound]};
  const loaded=historyReducer(initialHistory,{type:'load',project:latest});
  const registered=historyReducer(loaded,{type:'assets',project:imported});
  const {project}=reviewedGeometryRevision(latest,old.id,result,asset.sha256);
  const applied=historyReducer(registered,{type:'edit',project,description:'Apply reviewed geometry'});
  const undo=historyReducer(applied,{type:'undo'});
  const late=historyReducer(undo,{type:'assets',project:latest});
  const redo=historyReducer(late,{type:'redo'});
  for(const state of [registered,applied,undo,late,redo])
    expect(state.current?.assets).toEqual([old,sound,asset]);
  expect(undo.current?.scene).toEqual(original.scene);
  expect(redo.current?.scene).toEqual(project.scene);
});

it('preserves unassigned materials on an existing placement during replacement', () => {
  const current = {...imported, scene:[...original.scene,{...placement('third'),assetId:asset.id}],
    ceSceneryMaterials:{...original.ceSceneryMaterials,new:{Stone:'props/local'}}};
  const {project,count}=reviewedGeometryRevision(current,old.id,result,asset.sha256,'one');
  expect(count).toBe(1);
  expect(project.scene.map(row=>row.assetId)).toEqual(['new','old','new']);
  expect(project.ceSceneryMaterials).toBe(current.ceSceneryMaterials);
});

it('rejects changed geometry metadata even when a stored digest was reused', () => {
  const stale={...asset,materials:[...asset.materials].reverse()};
  const changed={...imported,assets:[old,stale]};
  expect(()=>reviewedGeometryRevision(changed,old.id,result,asset.sha256)).toThrow(/review/i);
  expect(()=>reviewedGeometryRevision(original,old.id,{project:changed,asset},asset.sha256)).toThrow(/review/i);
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

const near = {...old,id:'near',sha256:'c'.repeat(64),triangles:200};
const other = {...near,id:'other',sha256:'d'.repeat(64)};
const far = {...asset,materials:old.materials,triangles:8};
const paired = assignNearModel({...original,assets:[old,other,near]},old,near,352);
const revision = (replacement:Asset = far) => ({
  project:{...paired,assets:[...paired.assets,replacement]}, asset:replacement,
});

it('repins only the new far bytes and keeps the exact near model and live cutoff through Undo and Redo', () => {
  const latest = assignNearModel(paired,old,near,256);
  const copy = revision();
  const {count,project} = reviewedGeometryRevision(latest,old.id,copy,far.sha256,'two');
  expect(count).toBe(1);
  expect(project.scene[0]).toBe(latest.scene[0]);
  expect(project.scene[1]).toEqual({...latest.scene[1],assetId:far.id});
  expect(project.ceSceneryLods?.old).toBe(latest.ceSceneryLods?.old);
  expect(project.ceSceneryLods?.new).toEqual({
    nearAssetId:near.id,nearSha256:near.sha256,farSha256:far.sha256,switchPixels:256,
  });
  expect(project.ceSceneryMaterials?.new).toEqual(latest.ceSceneryMaterials?.old);
  expect(latest.ceSceneryLods?.new).toBeUndefined();
  const loaded = historyReducer(initialHistory,{type:'load',project:latest});
  const library = historyReducer(loaded,{type:'assets',project:copy.project});
  const applied = historyReducer(library,{type:'edit',project,description:'Replace a paired far model'});
  const undo = historyReducer(applied,{type:'undo'});
  expect(undo.current?.ceSceneryLods).toEqual(latest.ceSceneryLods);
  expect(undo.current?.scene).toEqual(latest.scene);
  expect(historyReducer(undo,{type:'redo'}).current?.ceSceneryLods).toEqual(project.ceSceneryLods);
});

it('accepts an identical destination pairing and rejects conflicting destination choices', () => {
  const copy = revision();
  const current = assignNearModel(copy.project,far,near,352);
  const {project,count} = reviewedGeometryRevision(current,old.id,copy,far.sha256);
  expect(count).toBe(2);
  expect(project.ceSceneryLods).toBe(current.ceSceneryLods);
  for (const conflict of [assignNearModel(current,far,other,352), assignNearModel(current,far,near,128)]) {
    expect(()=>reviewedGeometryRevision(conflict,old.id,copy,far.sha256)).toThrow(/different near model/);
    expect(()=>reviewedGeometryRevision(paired,old.id,{project:conflict,asset:far},far.sha256)).toThrow(/different near model/);
  }
  const placed = {...copy.project,scene:[...paired.scene,{...placement('existing'),assetId:far.id}]};
  expect(()=>reviewedGeometryRevision(placed,old.id,copy,far.sha256)).toThrow(/Other placements/);
});

it('refuses stale detail pins, lost near geometry and incompatible replacement slots without moving placements', () => {
  const copy = revision();
  for (const patch of [{farSha256:'f'.repeat(64)}, {nearSha256:'e'.repeat(64)}, {nearAssetId:'missing'}]) {
    const current = {...paired,ceSceneryLods:{old:{...paired.ceSceneryLods!.old,...patch}}};
    expect(()=>reviewedGeometryRevision(current,old.id,copy,far.sha256)).toThrow(/detail pair/);
  }
  const missing = {...copy.project,assets:[old,other,far]};
  expect(()=>reviewedGeometryRevision(paired,old.id,{project:missing,asset:far},far.sha256)).toThrow(/detail pair/);
  for (const replacement of [asset,{...far,hasUvs:false},{...far,triangles:near.triangles},
    {...far,materials:[...old.materials].reverse()},{...far,sha256:near.sha256}]) {
    expect(()=>reviewedGeometryRevision(paired,old.id,revision(replacement),replacement.sha256)).toThrow(/current near model/);
  }
  expect(paired.scene).toEqual(original.scene);
  expect(paired.ceSceneryLods?.new).toBeUndefined();
});
