import { exportMeshObj } from './haloObj';
import { expect, it } from 'vitest';
import { impactSuffix, missingArtwork, workshopTextureExport, workshopArtworkParts,workshopImpact, fillCeMaterials, placeImportedScenery, sceneryTexturePlan, retainedSceneryTextures, applyCopiedSceneryArtwork, savedScenerySlots, savedSceneryPath, assignCeShader, ceMapShaders, cePreviewMeshes, ceSceneryLightingRadius, ceShaderChoices, ceShaderPath, isCeSourceBuild, transferCeDetail, transferCeMaterials } from './ceScenery';
import { sceneModelMeshes } from './renderView';
import { planOwnedMaterialPreviews } from './ownedMaterialBatch';
import { copiedPlacement, withModelArtwork, workshopModelExport } from './modelImport';
import { historyReducer, initialHistory } from './editor';
import type { Asset, MapInspection, MeshData, Project, SceneObject, Tag } from './types';

it('retains unchanged scenery uploads across slot moves without leaking artwork between revisions or projects',()=>{
  const a={id:-1,assetId:'a',assetSha256:'one'},b={id:-2,assetId:'b',assetSha256:'two'};
  const visible=new Set([-1,-2]);
  const plan=sceneryTexturePlan('map','source',[a,b],visible);
  const first={},second={};
  const loaded=new Map([[plan[0].key,first],[plan[1].key,second]]);
  const moved=sceneryTexturePlan('map','source',[{...b,id:-1}],visible);
  expect(retainedSceneryTextures(moved,loaded)[-1]).toBe(second);
  for(const changed of [
    sceneryTexturePlan('map','source',[{...a,assetSha256:'changed'},b],visible),
    sceneryTexturePlan('map','source',[a,b],new Set([-2])),
  ]){
    const kept=retainedSceneryTextures(changed,loaded);
    expect(kept[-1]).toBeUndefined();
    expect(kept[-2]).toBe(second);
  }
  for(const [project,source] of [['other','source'],['map','revised']])
    expect(retainedSceneryTextures(sceneryTexturePlan(project,source,[a,b],visible),loaded)).toEqual({});
});

const asset: Asset = { id:'stone', name:'stone.obj', kind:'obj', path:'stone.obj', sha256:'a'.repeat(64),
  vertices:8, triangles:12, hasUvs:true, materials:['Trim','trim','__proto__'] };
const project = { id:'ce', history:[], assets:[asset], activeBuildTarget:'target', source:{sha256:'source'},
  buildTargets:[{id:'target',builder:'invader-ce',runtimeId:'haloCustomEdition',ceCompatibleTagset:true,openSauce:false}],
} as unknown as Project;
const inspection = { sha256:'source', tags:[] as MapInspection['tags'], header:{version:609,scenarioType:1,compressed:false,extended:false} } as MapInspection;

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
  expect(ceShaderChoices(ceMapShaders(tags))).toEqual([['ground/grass','senv'],['props/stone','soso']]);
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

const mapped: MeshData = {
  source:'obj', label:'two trim slots',
  positions:[0,0,0,1,0,0,1,1,0,0,1,0], indices:[0,1,2,0,2,3,0,1,3],
  uvs:[0,0,1,.25,1,1,0,-1],
  parts:[{name:'Trim',indexStart:0,indexCount:3},{name:'trim',indexStart:3,indexCount:3},
    {name:'Trim',indexStart:6,indexCount:3}],
};
const meta = {external:false,fields:[],dataOffset:null};
const mapWithShaders: MapInspection = {...inspection,sha256:'c'.repeat(64),tags:[
  {...meta,id:1,index:0,class:'soso',path:'Props\\Rock',primaryBitmapStatus:'resolved',
    references:[{class:'bitm',label:'Base map',targetId:3,offset:4}]},
  {...meta,id:2,index:1,class:'senv',path:'Ground/Grass',primaryBitmapStatus:'resolved',
    references:[{class:'bitm',label:'Base map',targetId:4,offset:8}]},
  {...meta,id:3,index:2,class:'bitm',path:'props/rock',references:[]},
  {...meta,id:4,index:3,class:'bitm',external:true,path:'ground/grass',references:[]},
]};

it('keeps copied placement separate from shared geometry, artwork and later instances',()=>{
  const base={...project,assets:[],scene:[]} as Project;
  const model={...asset,name:'sign.obj',materials:['billboard']};
  const mesh={...mapped,artworkSha256:'e'.repeat(64)};
  const file={project:{...base,assets:[model]},asset:model,mesh};
  const pose=[-13.63,29.58,-3.06,-1.36534,.2,.1,21];
  const copy=(mode:'local'|'rotation'|'exact')=>withModelArtwork({name:'sign',obj:'o sign',placement:copiedPlacement(pose,mode)},'AAAA',mesh.artworkSha256);
  const exact=copy('exact'),rotated=copy('rotation');
  expect(exact.obj).toBe(rotated.obj);
  expect(copy('local').placement).toBeUndefined();
  const first=placeImportedScenery(base,base,file,inspection,[0,0,0],false,'ice',exact.placement);
  expect(first.object.position).toEqual(pose.slice(0,3));
  expect(first.object.rotation).toEqual(pose.slice(3,6));
  const next=placeImportedScenery(first.project,first.project,{...file,project:first.project},inspection,[1,2,3],true,'',rotated.placement);
  expect(next.object.position).toEqual([1,2,3]);
  expect(next.object.rotation).toEqual(first.object.rotation);
  expect(next.project.assets).toHaveLength(1);
  expect(next.project.ceSceneryMaterials).toEqual(first.project.ceSceneryMaterials);
  const loaded=historyReducer(initialHistory,{type:'load',project:first.project});
  const edited=historyReducer(loaded,{type:'edit',project:next.project,description:'Place copy'});
  const undo=historyReducer(edited,{type:'undo'});
  expect(undo.current?.scene).toEqual([first.object]);
  expect(JSON.parse(JSON.stringify(historyReducer(undo,{type:'redo'}).current)).scene).toEqual(next.project.scene);
  expect(()=>copiedPlacement([0,0,0,NaN,0,0],'exact')).toThrow(/valid position/);
});

it('restores embedded artwork on file placement and preserves later shader choices on reuse',()=>{
  const base={...project,assets:[],scene:[]} as Project;
  const model={...asset,name:'renamed.obj',materials:['billboard']};
  const mesh={...mapped,artworkSha256:'e'.repeat(64)};
  const file={project:{...base,assets:[model]},asset:model,mesh};
  const first=placeImportedScenery(base,base,file,inspection,[4,5,6]);
  expect(first.assignedArtwork).toBe(true);
  expect(first.object.position).toEqual([4,5,6]);
  for(const [id,key] of [[10,'force_field'],[28,'water'],[29,'leaves'],[31,'ice'],[32,'hunter_shield']] as const){
    const placed=placeImportedScenery(base,base,file,inspection,[4,5,6],false,key);
    const assigned=placed.project.ceSceneryMaterials?.stone?.billboard;
    expect(assigned).toBe(savedSceneryPath(mesh.artworkSha256)+'_'+id);
    expect(workshopImpact(placed.project,model,mesh.artworkSha256)?.[0]).toBe(key);
    expect(exportMeshObj(mesh,model.name,key).text.startsWith('# CE impact '+key+'\n')).toBe(true);
  }
  for(const id of ['00','01','33','99','-1','+1'])
    expect(impactSuffix(savedSceneryPath(mesh.artworkSha256)+'_'+id)).toBe('');
  const steel=placeImportedScenery(base,base,file,inspection,[4,5,6],false,'metal_thin');
  const current=workshopImpact(steel.project,model,mesh.artworkSha256);
  expect(current?.[0]).toBe('metal_thin');
  const origin='# Halo 2 MCC map SHA-256 '+'a'.repeat(64)+'\n# Render model ab shader cd\n# Bitmap ef image 0 payload SHA-256 '+mesh.artworkSha256+'\n';
  const output=exportMeshObj({...mesh,transferOrigin:origin},model.name,current?.[0]);
  expect(output.text.startsWith(origin+'# CE impact metal_thin\n')).toBe(true);
  expect(exportMeshObj(mesh).text).not.toContain('# CE impact');
  expect(()=>exportMeshObj(mesh,model.name,'glass\nv 1 2 3')).toThrow(/impact/);
  expect(workshopImpact(steel.project,model,'d'.repeat(64))).toBeUndefined();
  const recipient=placeImportedScenery(base,base,{...file,mesh:{...mesh,artworkImpact:'metal_thin'}},inspection);
  expect(recipient.project.ceSceneryMaterials).toEqual(steel.project.ceSceneryMaterials);
  const loaded=historyReducer(initialHistory,{type:'load',project:base});
  const registered=historyReducer(loaded,{type:'assets',project:file.project});
  const placed=historyReducer(registered,{type:'edit',project:steel.project,description:'Place sign'});
  const undone=historyReducer(placed,{type:'undo'});
  const dormant=undone.current!;
  expect(dormant.assets).toHaveLength(1);
  expect(dormant.ceSceneryMaterials).toBeUndefined();
  const againFromZip=placeImportedScenery(dormant,dormant,{...file,project:dormant,
    mesh:{...mesh,artworkImpact:'metal_thin'}},inspection,[7,8,9],true);
  expect(againFromZip.project.ceSceneryMaterials).toEqual(steel.project.ceSceneryMaterials);
  const repeated=historyReducer(undone,{type:'edit',project:againFromZip.project,description:'Reimport sign'});
  const redone=historyReducer(historyReducer(repeated,{type:'undo'}),{type:'redo'});
  expect(redone.current?.assets).toHaveLength(1);
  expect(redone.current?.scene.map(row=>row.position)).toEqual([[7,8,9]]);
  expect(redone.current?.ceSceneryMaterials).toEqual(steel.project.ceSceneryMaterials);
  const cleared=assignCeShader(steel.project,model,'billboard','');
  expect(placeImportedScenery(cleared,cleared,{...file,project:cleared},inspection,undefined,true).assignedArtwork).toBe(false);
  const bindings=steel.project.ceSceneryMaterials;
  expect(bindings?.stone?.billboard).toBe(savedSceneryPath(mesh.artworkSha256)+'_6');
  expect(savedScenerySlots([model],{stone:mesh},bindings).size).toBe(1);
  expect(first.project.ceSceneryMaterials?.stone?.billboard).toBe(savedSceneryPath(mesh.artworkSha256));
  expect(base.scene).toEqual([]);
  const edited=assignCeShader(first.project,model,'billboard','props/rock');
  const again=placeImportedScenery(edited,edited,{...file,project:edited},inspection,undefined,true);
  expect(again.assignedArtwork).toBe(false);
  expect(again.project.scene).toHaveLength(2);
  expect(again.project.ceSceneryMaterials?.stone?.billboard).toBe('props/rock');
  expect(placeImportedScenery(base,base,{...file,mesh:mapped},inspection).assignedArtwork).toBe(false);
});

it('assigns copied artwork only on a new single-material CE placement',()=>{
  const model={...asset,materials:['billboard']};
  const fresh={...project,assets:[model]};
  const mesh={...mapped,artworkSha256:'d'.repeat(64)};
  const bound=applyCopiedSceneryArtwork(fresh,inspection,model,mesh,false);
  expect(bound.ceSceneryMaterials?.stone).toEqual({billboard:savedSceneryPath(mesh.artworkSha256)});
  expect(applyCopiedSceneryArtwork(fresh,inspection,model,mesh,true)).toBe(fresh);
  expect(applyCopiedSceneryArtwork(project,inspection,asset,mesh,false)).toBe(project);
  expect(applyCopiedSceneryArtwork(fresh,inspection,model,mapped,false)).toBe(fresh);
  expect(applyCopiedSceneryArtwork(fresh,null,model,mesh,false)).toBe(fresh);
  const changed=assignCeShader(bound,model,'billboard','props/rock');
  expect(applyCopiedSceneryArtwork(changed,inspection,model,mesh,false)).toBe(changed);
});

it('exchanges only the exact material names using the embedded DDS and preserves each impact',()=>{
  const digest='e'.repeat(64),base=savedSceneryPath(digest)!;
  const paths={Trim:base+'_9',trim:base};
  const source={...project,ceSceneryMaterials:{stone:paths}};
  const parts=workshopArtworkParts(source,asset,digest);
  expect(parts).toEqual({Trim:'glass',trim:'-'});
  const text=exportMeshObj(mapped,'metal',undefined,parts).text;
  expect(text.startsWith('# CE texture glass Trim\n# CE texture - trim\n')).toBe(true);
  expect(()=>exportMeshObj(mapped,'metal',undefined,{other:'glass'})).toThrow(/assignments/);
  const mesh={...mapped,artworkSha256:digest,artworkMaterials:parts};
  expect(missingArtwork(asset,mesh,new Map(),{trim:'props/rock'})).toEqual([['Trim',base+'_9']]);
  expect(missingArtwork(asset,mesh,new Map([[base+'_9',null]]))).toEqual([['trim',base]]);
  expect(missingArtwork(asset,{artworkSha256:digest},new Map())).toEqual([]);
  const library={...project,buildTargets:[]};
  expect(workshopTextureExport(library,asset,mesh).parts).toEqual(parts);
  expect(workshopTextureExport(project,asset,mesh).parts).toBeUndefined();
  expect(workshopTextureExport({...library,ceSceneryMaterials:{stone:{}}},asset,mesh).parts).toEqual({});
  expect(workshopTextureExport(library,{...asset,materials:['Trim']},mesh).impact?.[0]).toBe('glass');
  expect(workshopTextureExport(library,asset,{...mesh,artworkSha256:undefined})).toEqual({});
  const imported=applyCopiedSceneryArtwork(project,inspection,asset,mesh,false);
  expect(imported.ceSceneryMaterials?.stone).toEqual(paths);
  const copy={...asset,id:'fresh'};
  const destination={...project,id:'recipient',assets:[copy]};
  const transferred=transferCeMaterials(destination,inspection,copy,{project,inspection:null},asset,null,mesh);
  expect(transferred.ceSceneryMaterials?.fresh).toEqual(paths);
  expect(applyCopiedSceneryArtwork(project,inspection,asset,mesh,true)).toBe(project);
  const mixed={...source,ceSceneryMaterials:{stone:{...paths,trim:'props/metal'}}};
  const only=workshopArtworkParts(mixed,asset,digest);
  expect(only).toEqual({Trim:'glass'});
  const reduced={...asset,materials:['Trim']};
  expect(applyCopiedSceneryArtwork({...project,assets:[reduced]},inspection,reduced,
    {...mesh,artworkMaterials:only},false).ceSceneryMaterials?.stone).toEqual({Trim:base+'_9'});
  expect(applyCopiedSceneryArtwork(project,inspection,asset,{...mesh,artworkMaterials:only},false)
    .ceSceneryMaterials?.stone).toEqual({Trim:base+'_9'});
});

it('fills only empty parts from a chosen shader in one undoable edit',()=>{
  const model={...asset,materials:['Trim','trim','Side','Front']};
  const initial={...project,assets:[model]};
  const before=assignCeShader(assignCeShader(initial,model,'Trim','props/rock'),model,'trim','ground/grass');
  const after=fillCeMaterials(before,model,'Trim');
  expect(after.ceSceneryMaterials?.stone).toEqual({Trim:'props/rock',trim:'ground/grass',Side:'props/rock',Front:'props/rock'});
  expect(fillCeMaterials(after,model,'trim')).toBe(after);
  expect(()=>fillCeMaterials(before,model,'Side')).toThrow(/assigned/);
  expect(()=>fillCeMaterials(before,{...model,sha256:'stale'},'Trim')).toThrow();
  const loaded=historyReducer(initialHistory,{type:'load',project:before});
  const undo=historyReducer(historyReducer(loaded,{type:'edit',project:after,description:'Fill'}),{type:'undo'});
  expect(undo.current?.ceSceneryMaterials).toEqual(before.ceSceneryMaterials);
  expect(historyReducer(undo,{type:'redo'}).current?.ceSceneryMaterials).toEqual(after.ceSceneryMaterials);
});

it('brings a single embedded texture from an unbound library model into CE without guessing a replacement',()=>{
  const original={...asset,materials:['sign']},copy={...original,id:'new-sign'};
  const donor={...project,assets:[original]},target={...project,id:'other',assets:[copy]};
  const digest='c'.repeat(64),path=savedSceneryPath(digest)!;
  const transfer=(source=donor,map=inspection)=>transferCeMaterials(target,map,copy,
    {project:source,inspection:null},original,null,digest);
  const placed=transfer();
  expect(placed.ceSceneryMaterials?.[copy.id]).toEqual({sign:path});
  expect(transfer(assignCeShader(donor,original,'sign','props/rock'))).toBe(target);
  expect(transfer({...donor,assets:[]})).toBe(target);
  expect(transfer(donor,{...inspection,tags:[{...mapWithShaders.tags[0],path}]})).toBe(target);
  const loaded=historyReducer(initialHistory,{type:'load',project:target});
  const edited=historyReducer(loaded,{type:'edit',project:placed,description:'Copy sign'});
  const undo=historyReducer(edited,{type:'undo'});
  expect(undo.current?.ceSceneryMaterials).toBeUndefined();
  expect(historyReducer(undo,{type:'redo'}).current?.ceSceneryMaterials).toEqual(placed.ceSceneryMaterials);
});

it('exports both saved layers without transforming the OBJ coordinates twice',async()=>{
  const base='a'.repeat(64),detail='b'.repeat(64);
  const model={name:'shield',obj:exportMeshObj(mapped,'shield',undefined,{Trim:'metal_thin'}).text};
  const saved=await workshopModelExport(model,base,async()=>['AAAA','BBBB',[3,2,.1,.2,6]],detail);
  expect(saved.obj).toContain('# end-spark-dds\n# spark-detail-v1 '+detail+'\n#:BBBB\n# end-spark-dds\n');
  expect(saved.obj).toContain('# CE texture metal_thin Trim\n');
  expect(saved.obj).toContain('# CE artwork UV 1 1 0 0 6\no ');
  expect(saved.obj.slice(saved.obj.indexOf('\no '))).toBe(model.obj.slice(model.obj.indexOf('\no ')));
  const tiled=await workshopModelExport(model,base,async()=>['AAAA',null,[1,1,0,0,2]]);
  expect(tiled.obj).toContain('# CE artwork UV 1 1 0 0 2');
  expect(tiled.obj).not.toContain('spark-detail');
  await expect(workshopModelExport(model,base,async()=>['AAAA',null,null],detail)).rejects.toThrow(/detail image/);
  expect(await workshopModelExport(model,base)).toBe(model);
});

it('keeps independent detail images separate when the base is shared',()=>{
  const digest='a'.repeat(64),path=savedSceneryPath(digest)!;
  const base={...mapped,artworkSha256:digest};
  const meshes={stone:base,shield:{...base,artworkDetailRepeat:6,artworkDetailSha256:'d'.repeat(64)}};
  const bindings={stone:{Trim:path},shield:{Trim:path}};
  const slots=savedScenerySlots([asset,{...asset,id:'shield',sha256:'b'.repeat(64)}],meshes,bindings);
  const render=cePreviewMeshes(new Map(),slots)(meshes,bindings);
  expect(render.stone.materialRanges?.[0].shaderTagId).toBe(-1);
  expect(render.shield.materialRanges?.[0].shaderTagId).toBe(-2);
  expect(sceneryTexturePlan('map','source',slots.values(),new Set([-2]))).toMatchObject([{assetId:'shield',detail:'d'.repeat(64)}]);
});

it('shares saved artwork only across matching OBJ bindings and releases it on undo',()=>{
  const digest='e'.repeat(64), path=savedSceneryPath(digest)!;
  const raw={...mapped,artworkSha256:digest};
  const meshes={stone:raw,copy:{...raw},other:{...raw,artworkSha256:'f'.repeat(64)}};
  const assets=[asset,{...asset,id:'copy'},{...asset,id:'other'}];
  const bindings={stone:{Trim:path,trim:'ground/grass'},copy:{Trim:path},other:{Trim:path}};
  const slots=savedScenerySlots(assets,meshes,bindings);
  expect(slots.size).toBe(1);
  expect(slots.get(digest)?.assetId).toBe('stone');
  const bind=cePreviewMeshes(ceMapShaders(mapWithShaders.tags),slots);
  const preview=bind(meshes,bindings);
  expect(preview.stone.materialRanges?.map(r=>r.shaderTagId)).toEqual([-1,2,-1]);
  expect(preview.copy.materialRanges?.map(r=>r.shaderTagId)).toEqual([-1,-1]);
  expect(preview.other).toBe(meshes.other);
  expect(bind(meshes,undefined)).toBe(meshes);
  const stock={stone:{Trim:'props/rock'}};
  expect(savedScenerySlots(assets,meshes,stock).size).toBe(0);
  expect(bind(meshes,stock).stone.materialRanges?.map(r=>r.shaderTagId)).toEqual([1,1]);
  expect(cePreviewMeshes(new Map(),slots)(meshes,bindings).stone.materialRanges).toHaveLength(2);
});

it('keeps OBJ material identities across shader changes, undo and source export',()=>{
  const [a,b]=['plate trim','plate_trim'];
  const model={...asset,materials:[a,b]};
  const raw={...mapped,parts:mapped.parts!.map(p=>({...p,name:p.name==='Trim'?a:b}))};
  const bind=cePreviewMeshes(ceMapShaders(mapWithShaders.tags));
  const first=assignCeShader({...project,assets:[model]},model,a,'props/rock');
  const both=assignCeShader(first,model,b,'ground/grass');
  const loaded=historyReducer(initialHistory,{type:'load',project:first});
  const edited=historyReducer(loaded,{type:'edit',project:both,description:'Bind second material'});
  const undo=historyReducer(edited,{type:'undo'});
  const redo=historyReducer(undo,{type:'redo'});
  const original=exportMeshObj(raw).text;
  for(const [state,ids] of [[edited,[1,2,1]],[undo,[1,1]],[redo,[1,2,1]]] as const){
    const preview=bind({stone:raw},state.current!.ceSceneryMaterials).stone;
    expect(preview.materialRanges?.map(r=>r.shaderTagId)).toEqual(ids);
    expect(exportMeshObj(preview).text.match(/^usemtl .+$/gm)).toEqual(['usemtl '+a,'usemtl '+b,'usemtl '+a]);
    expect(exportMeshObj(raw).text).toEqual(original);
  }
});

it('uses the native scenery frame and scaled near and far vertices before compilation',()=>{
  const bind=cePreviewMeshes(ceMapShaders(mapWithShaders.tags));
  const mesh=bind({stone:mapped},{stone:{Trim:'props/rock',trim:'ground/grass'}}).stone;
  expect(ceSceneryLightingRadius(mesh,[2,3,1])).toBeCloseTo(Math.sqrt(13)+.01,6);
  expect(ceSceneryLightingRadius(mesh,[2,3,1],{...mapped,positions:[0,0,-5]})).toBeCloseTo(5.01,6);
  expect(ceSceneryLightingRadius(mesh,[1,1,1])).toBeCloseTo(Math.sqrt(2)+.01,6);
  expect(ceSceneryLightingRadius({...mesh,positions:[24,29,-.25]},[2,2,1])).toBeCloseTo(Math.hypot(48,58,.25)+.01,4);
  expect(ceSceneryLightingRadius(mapped,[1,1,1])).toBeNull();
  expect(ceSceneryLightingRadius(mesh,[0,3,1])).toBeNull();
  expect(ceSceneryLightingRadius(mesh,[2,3,1],{...mapped,positions:[NaN,0,0]})).toBeNull();
  expect(mesh.objectLighting).toBeUndefined();
});

it('routes visible OBJ slots through the verified bitmap queue once without changing the imported UVs',()=>{
  const bind = cePreviewMeshes(ceMapShaders(mapWithShaders.tags));
  const raw = {stone:mapped};
  const first = assignCeShader(project,asset,'Trim','props/rock');
  const both = assignCeShader(first,asset,'trim','ground/grass');
  const one = bind(raw,first.ceSceneryMaterials);
  const two = bind(raw,both.ceSceneryMaterials);
  expect(one.stone.materialRanges?.map(r=>r.indexStart)).toEqual([0,6]);
  expect(two.stone.materialRanges?.map(r=>r.shaderTagId)).toEqual([1,2,1]);
  expect(two.stone.uvs).toEqual([0,1,1,.75,1,0,0,2]);
  expect(mapped.uvs).toEqual([0,0,1,.25,1,1,0,-1]);
  expect(mapped).not.toHaveProperty('materialRanges');
  expect(two.stone.indices).toBe(mapped.indices);
  expect(bind(raw,first.ceSceneryMaterials).stone).toBe(one.stone);
  expect(bind(raw,undefined)).toBe(raw);
  const object = {kind:'Workshop mesh',assetId:'stone',visible:true,tagId:null} as SceneObject;
  const [mesh,...other] = sceneModelMeshes(mapWithShaders,[object,{...object,id:'second'}],two);
  expect(mesh).toBe(two.stone);
  expect(other).toEqual([]);
  expect(sceneModelMeshes(mapWithShaders,[{...object,visible:false}],two)).toEqual([]);
  const plan = planOwnedMaterialPreviews(mapWithShaders,mesh);
  expect(plan.shaderTasks.map(r=>[r.shaderTagId,r.bitmapTagId])).toEqual([[1,3],[2,4]]);
  expect(plan.lightmapTasks).toEqual([]);
});

it('leaves ambiguous, external-only, unknown and unmapped materials on the fallback without guessing',()=>{
  const raw = {stone:mapped};
  const index = ceMapShaders([...mapWithShaders.tags,
    {...mapWithShaders.tags[0],id:5,path:'props/rock'},
    {...mapWithShaders.tags[0],id:6,path:'other/rock',external:true}]);
  const bind = cePreviewMeshes(index);
  expect(index.get('props/rock')).toBeNull();
  expect(ceShaderChoices(index)).toEqual([['ground/grass','senv']]);
  for(const path of ['props/rock','other/rock','kit/grass','grass'])
    expect(bind(raw,{stone:{Trim:path}})).toBe(raw);
  expect(bind(raw,{stone:{TRIM:'ground/grass'}})).toBe(raw);
  for(const invalid of [{source:'halo-model'},{uvs:[]},{parts:[]}]) {
    const mesh = {stone:{...mapped,...invalid}};
    expect(bind(mesh,{stone:{Trim:'ground/grass'}})).toBe(mesh);
  }
});

it('relinks copied OBJ parts to matching destination shaders, never donor IDs or similar basenames',()=>{
  const copy = {...asset,id:'target'};
  const source = {project:assignCeShader(assignCeShader(project,asset,'Trim','props/rock'),asset,'trim','ground/grass'),
    inspection:{...mapWithShaders,sha256:'source'}};
  const destination = {...mapWithShaders, tags:mapWithShaders.tags.map(tag=>({...tag,id:tag.id+99}))};
  const target = {...project,id:'other',assets:[copy],source:{...project.source!,sha256:destination.sha256}};
  const match = transferCeMaterials(target,destination,copy,source,asset);
  expect(match.ceSceneryMaterials?.target).toEqual({Trim:'props/rock',trim:'ground/grass'});
  expect(cePreviewMeshes(ceMapShaders(destination.tags))({target:mapped},match.ceSceneryMaterials)
    .target.materialRanges?.map(r=>r.shaderTagId)).toEqual([100,101,100]);
  expect(target.ceSceneryMaterials).toBeUndefined();
  const different={...destination,tags:destination.tags.map(tag=>tag.id===100?{...tag,class:'senv'}:{...tag,path:'unrelated/grass'})};
  expect(transferCeMaterials(target,different,copy,source,asset)).toBe(target);
  expect(transferCeMaterials(target,inspection,copy,source,asset)).toBe(target);
  expect(transferCeMaterials(target,destination,copy,null,asset)).toBe(target);
  const asAssigned=assignCeShader(target,copy,'Trim','custom/rock');
  expect(transferCeMaterials(asAssigned,destination,copy,source,asset).ceSceneryMaterials?.target)
    .toEqual({Trim:'custom/rock',trim:'ground/grass'});
  expect(()=>transferCeMaterials(target,destination,copy,source,{...asset,sha256:'stale'})).toThrow(/match/);
});

it('transfers only verified saved artwork alongside matching stock materials and keeps prior assignments',()=>{
  const digest='c'.repeat(64), path=savedSceneryPath(digest)!;
  const copy={...asset,id:'target'};
  const source={project:assignCeShader(assignCeShader(project,asset,'Trim',path),asset,'trim','ground/grass'),
    inspection:{...mapWithShaders,sha256:'source'}};
  const target={...project,id:'dest',assets:[copy],source:{...project.source!,sha256:mapWithShaders.sha256}};
  const transfer=(hash?:string,into:Project=target,destination=mapWithShaders)=>
    transferCeMaterials(into,destination,copy,source,asset,null,hash);
  const offline={...source,inspection:null};
  expect(transferCeMaterials(target,mapWithShaders,copy,offline,asset,null,digest)
    .ceSceneryMaterials?.target).toEqual({Trim:path});
  expect(transferCeMaterials(target,mapWithShaders,copy,offline,asset,null,'d'.repeat(64))).toBe(target);
  const both=transfer(digest);
  expect(both.ceSceneryMaterials?.target).toEqual({Trim:path,trim:'ground/grass'});
  for(const hash of [undefined,'b'.repeat(64),'invalid'])
    expect(transfer(hash).ceSceneryMaterials?.target).toEqual({trim:'ground/grass'});
  const collision={...mapWithShaders,tags:[...mapWithShaders.tags,{...mapWithShaders.tags[0],id:55,path}]};
  expect(transfer(digest,target,collision).ceSceneryMaterials?.target).toEqual({trim:'ground/grass'});
  const prior=assignCeShader(target,copy,'Trim','props/rock');
  expect(transfer(digest,prior).ceSceneryMaterials?.target).toEqual({Trim:'props/rock',trim:'ground/grass'});
  const loaded=historyReducer(initialHistory,{type:'load',project:target});
  const edited=historyReducer(loaded,{type:'edit',project:both,description:'Copy model'});
  const undo=historyReducer(edited,{type:'undo'});
  expect(undo.current?.ceSceneryMaterials).toBeUndefined();
  expect(historyReducer(undo,{type:'redo'}).current?.ceSceneryMaterials).toEqual(both.ceSceneryMaterials);
});

const near = {...asset,id:'close',sha256:'d'.repeat(64),triangles:4352};
const pair = {nearAssetId:near.id,nearSha256:near.sha256,farSha256:asset.sha256,switchPixels:230};
const donor = {
  project:{...project,activeBuildTarget:null,assets:[asset,near],ceSceneryLods:{stone:pair}},
  inspection:{...mapWithShaders,sha256:'source'},
};
const farCopy = {...asset,id:'new-far'};
const nearCopy = {...near,id:'new-near'};
const recipient = {...project,id:'destination',assets:[farCopy,nearCopy],source:{...project.source!,sha256:mapWithShaders.sha256}};

it('remaps both detail pins even without a shader match and preserves destination assignments', () => {
  expect(transferCeDetail(recipient,mapWithShaders,donor,asset)).toEqual(pair);
  const result = transferCeMaterials(recipient,mapWithShaders,farCopy,donor,asset,nearCopy);
  expect(result.ceSceneryLods).toEqual({[farCopy.id]:{...pair,nearAssetId:nearCopy.id}});
  expect(result.ceSceneryMaterials).toBeUndefined();
  expect(recipient.ceSceneryLods).toBeUndefined();
  expect(donor.project.ceSceneryLods.stone.nearAssetId).toBe(near.id);
  const assigned = assignCeShader(recipient,farCopy,'trim','custom/grass');
  const source = {...donor,project:{...donor.project,ceSceneryMaterials:{
    stone:{Trim:'props/rock',trim:'ground/grass'},close:{Trim:'ground/grass'},
  }}};
  const linked = transferCeMaterials(assigned,mapWithShaders,farCopy,source,asset,nearCopy);
  expect(linked.ceSceneryLods).toEqual(result.ceSceneryLods);
  expect(linked.ceSceneryMaterials).toEqual({[farCopy.id]:{Trim:'props/rock',trim:'custom/grass'}});
  const different = {...mapWithShaders,tags:mapWithShaders.tags.map(t=>({...t,class:'senv'}))};
  expect(transferCeMaterials(assigned,different,farCopy,source,asset,nearCopy).ceSceneryMaterials)
    .toEqual(assigned.ceSceneryMaterials);
});

it('refuses stale, missing, chained and malformed donor pairs before copying', () => {
  for (const bad of [
    {...pair,farSha256:'a'}, {...pair,nearSha256:asset.sha256}, {...pair,nearAssetId:'missing'},
    {...pair,switchPixels:0}, {...pair,switchPixels:1.25}, {...pair,switchPixels:4097},
  ]) {
    expect(()=>transferCeDetail(recipient,mapWithShaders,
      {...donor,project:{...donor.project,ceSceneryLods:{stone:bad}}},asset)).toThrow();
  }
  for (const bad of [
    {...donor,inspection:null}, {...donor,inspection:mapWithShaders},
    {...donor,project:{...donor.project,assets:[asset]}},
    {...donor,project:{...donor.project,assets:[asset,{...near,materials:['Other']}]}},
    {...donor,project:{...donor.project,ceSceneryLods:{stone:pair,close:pair}}},
  ]) expect(()=>transferCeDetail(recipient,mapWithShaders,bad,asset)).toThrow();
  expect(()=>transferCeDetail(recipient,mapWithShaders,donor,{...asset,sha256:'changed'})).toThrow();
});

it('never downgrades a CE pair when the near copy is absent or no longer authentic', () => {
  for (const missing of [undefined,null,{...nearCopy,sha256:'changed'},near]) {
    expect(()=>transferCeMaterials(recipient,mapWithShaders,farCopy,donor,asset,missing)).toThrow();
  }
  expect(()=>transferCeMaterials({...recipient,assets:[farCopy]},mapWithShaders,farCopy,donor,asset,nearCopy)).toThrow();
  expect(()=>transferCeMaterials(recipient,mapWithShaders,farCopy,null,asset,nearCopy)).toThrow();
  const existing = {...recipient,ceSceneryLods:{[farCopy.id]:{...pair,nearAssetId:nearCopy.id,switchPixels:128}}};
  expect(()=>transferCeMaterials(existing,mapWithShaders,farCopy,donor,asset,nearCopy)).toThrow();
});

it('leaves unpaired donors, non-CE destinations and QuickForge on the single-copy path', () => {
  expect(transferCeDetail(recipient,mapWithShaders,{...donor,project},asset)).toBeUndefined();
  expect(transferCeDetail(recipient,mapWithShaders,null,asset)).toBeUndefined();
  for (const other of [{...recipient,activeBuildTarget:null},
    {...recipient,quickForge:{} as NonNullable<Project['quickForge']>}]) {
    expect(transferCeDetail(other,mapWithShaders,donor,asset)).toBeUndefined();
    expect(transferCeMaterials(other,mapWithShaders,farCopy,donor,asset)).toBe(other);
  }
});
