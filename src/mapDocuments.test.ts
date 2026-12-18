import {describe,it,expect} from 'vitest';
import {documentReducer,emptyMapDocuments,activeDocument} from './mapDocuments';
import type {MapDocuments} from './mapDocuments';
import type {Asset, MeshData, Project} from './types';
const project=(id:string):Project=>({schemaVersion:1,id,title:id,createdAt:'',modifiedAt:'',source:null,provenance:{creator:'',community:'',releaseYear:null,description:'',sourceUrl:'',permissions:''},scene:[],assets:[],tagEdits:[],history:[],builds:[]});
const open=(state:MapDocuments,p:Project)=>documentReducer(state,{type:'open',open:{project:p,inspection:null}});
const obj: Asset = { id:'asset-a', name:'test.obj', kind:'obj', sha256:'a'.repeat(64), path:'owned/test.obj', vertices:3, triangles:1, hasUvs:false, materials:[] };
const importedMesh: MeshData = { label:'Imported model', source:'OBJ', positions:[0,0,0,1,0,0,0,1,0], indices:[0,1,2] };
const meshReply = (p: Project, asset = p.assets[0], mesh = importedMesh) => ({
  type:'mesh' as const, id:p.id, assetId:asset.id, assetSha256:asset.sha256, sourceSha256:p.source?.sha256??null, mesh,
});
describe('Independent open map documents',()=>{
  it('background panel returns update their map without restoring an earlier active tab',()=>{
    const a=project('a'),b=project('b'),openMaps=open(open(emptyMapDocuments(100),a),b);
    const returning={...a,title:'Returned A'};
    const background=documentReducer(openMaps,{type:'open',open:{project:returning,inspection:null},activate:false});
    expect(background.activeId).toBe('b');expect(background.documents.find(d=>d.id==='a')!.history.current).toBe(returning);
    expect(background.documents.find(d=>d.id==='b')).toBe(openMaps.documents.find(d=>d.id==='b'));
    const latestChoice=documentReducer(openMaps,{type:'select',id:'a'});
    expect(documentReducer(latestChoice,{type:'open',open:{project:returning,inspection:null},activate:false}).activeId).toBe('a');
    expect(open(background,b).activeId).toBe('b');
  });
  it('reorders only the existing document objects without editing source or histories',()=>{
    const before=open(open(emptyMapDocuments(100),project('a')),project('b'));
    const after=documentReducer(before,{type:'reorder',ids:['b','a']});
    expect(after.activeId).toBe('b');expect(after.documents[0]).toBe(before.documents[1]);expect(after.documents[1].history).toBe(before.documents[0].history);
    for(const ids of [['a','a'],['a'],['b','foreign']])expect(documentReducer(before,{type:'reorder',ids})).toBe(before);
  });
  it('invalidates only the saved map and retains edits made while its save was pending',()=>{
    const a=project('a'),b=project('b');let state=open(open(emptyMapDocuments(100),a),b);
    state=documentReducer(state,{type:'history',id:'a',action:{type:'edit',project:{...a,title:'Saved A'},description:'First edit'}});
    const pending=state.documents.find(d=>d.id==='a')!.history.current!;
    const latest={...pending,title:'Newer unsaved A'};
    state=documentReducer(state,{type:'history',id:'a',action:{type:'edit',project:latest,description:'Edit during save'}});
    const latestStored=state.documents.find(d=>d.id==='a')!.history.current;
    const bBefore=state.documents.find(d=>d.id==='b');
    state=documentReducer(state,{type:'saved',id:'a',project:pending});
    const saved=state.documents.find(d=>d.id==='a')!;
    expect(saved.savedRevision).toBe(1);expect(saved.history.current).toBe(latestStored);expect(saved.history.dirty).toBe(true);
    expect(saved.history.past.at(-1)).toBe(pending);expect(state.documents.find(d=>d.id==='b')).toBe(bBefore);
    const move=(action:'undo'|'redo')=>{state=documentReducer(state,{type:'history',id:'a',action:{type:action}});return state.documents.find(d=>d.id==='a')!.history;};
    const undone=move('undo');expect(undone.current).toBe(pending);expect(undone.dirty).toBe(false);expect(undone.future).toEqual([latestStored]);
    expect(move('undo').dirty).toBe(true);
    expect(move('redo').dirty).toBe(false);
    expect(move('redo').dirty).toBe(true);
    expect(state.activeId).toBe('b');
  });
  it('retains verified immutable geometry on reopen and invalidates it for source or resource changes',()=>{
    const p={...project('a'),source:{originalPath:'owned/map.map',preservedPath:'preserved/map.map',cacheVersion:7,engine:'Halo PC',scenarioPath:'levels/test/map',sha256:'a'.repeat(64),resourceDirectory:'owned',resourceSha256:{'bitmaps.map':'b'.repeat(64)}}} as Project;
    const inspection={sha256:p.source!.sha256,header:{version:7},renderMesh:{positions:[0,0,0]}} as unknown as import('./types').MapInspection;
    let s=documentReducer(emptyMapDocuments(100),{type:'open',open:{project:p,inspection}});
    const incoming=structuredClone(inspection);
    s=documentReducer(s,{type:'open',open:{project:p,inspection:incoming}});
    expect(s.documents[0].inspection).toBe(inspection);
    const changed={...p,source:{...p.source!,resourceSha256:{'bitmaps.map':'c'.repeat(64)}}};
    s=documentReducer(s,{type:'open',open:{project:changed,inspection:incoming}});
    expect(s.documents[0].inspection).toBe(incoming);
    const next={...changed,source:{...changed.source!,sha256:'d'.repeat(64)}};
    const decoded={...inspection,sha256:next.source.sha256};
    s=documentReducer(s,{type:'open',open:{project:next,inspection:decoded}});
    expect(s.documents[0].inspection).toBe(decoded);
  });
  it('merges a lightweight pack update without replacing geometry or another map’s bindings',()=>{
    const p={...project('a'),source:{cacheVersion:13,sha256:'a'.repeat(64),resourceSha256:{}}} as Project;
    const inspection={sha256:p.source!.sha256} as import('./types').MapInspection;
    const initial=documentReducer(emptyMapDocuments(100),{type:'open',open:{project:p,inspection}});
    const source={...p.source!,resourceDirectory:'packs',resourceSha256:{'mcc-textures':'b'.repeat(64)}};
    const state=documentReducer(initial,{type:'resources',project:{...p,source},inspection:null});
    expect(state.documents[0].inspection).toBe(inspection);
    expect(state.documents[0].history.current?.source).toMatchObject(source);
    const stale={...source,sha256:'c'.repeat(64),resourceDirectory:'wrong'};
    const next=documentReducer(state,{type:'resources',project:{...p,source:stale},inspection:null});
    expect(next.documents[0].history.current?.source).toMatchObject(source);
    expect(next.documents[0].inspection).toBe(inspection);
  });
  it('refreshes recovered resource diagnostics only for the matching preserved map and keeps undo',()=>{
    const p={...project('a'),source:{sha256:'owned',resourceSha256:{}}} as Project;
    let s=open(emptyMapDocuments(100),p);
    s=documentReducer(s,{type:'history',action:{type:'edit',project:{...p,title:'unsaved draft'},description:'keep draft'}});
    const history=s.documents[0].history;
    const inspection={sha256:'owned',diagnostics:[]} as unknown as import('./types').MapInspection;
    s=documentReducer(s,{type:'resources',project:p,inspection});
    expect(s.documents[0].inspection).toBe(inspection);
    expect(s.documents[0].history.current?.title).toBe('unsaved draft');
    expect(s.documents[0].history.past.length).toBe(history.past.length);
    s=documentReducer(s,{type:'resources',project:p,inspection:{...inspection,sha256:'another'}});
    expect(s.documents[0].inspection).toBe(inspection);
  });
  it('late texture pins update only resource metadata without changing selection or undo',()=>{
    const a={...project('a'),source:{sha256:'a'.repeat(64),resourceSha256:{}}}as Project;let s=open(emptyMapDocuments(100),a);s=documentReducer(s,{type:'history',action:{type:'edit',project:{...a,title:'edited A'},description:'edit during resource scan'}});s=open(s,project('b'));
    s=documentReducer(s,{type:'resources',project:{...a,source:{...a.source!,resourceDirectory:'owned',resourceSha256:{'bitmaps.map':'b'.repeat(64)}}}});expect(s.activeId).toBe('b');expect(s.documents[0].history.current?.title).toBe('edited A');expect(s.documents[0].history.past[0].source?.resourceDirectory).toBe('owned');expect(s.documents[0].history.dirty).toBe(true);
  });
  it('keeps edits, undo and redo isolated across tab switches',()=>{
    let s=open(emptyMapDocuments(100),project('a'));s=documentReducer(s,{type:'history',action:{type:'edit',project:{...project('a'),title:'edited A'},description:'A edit'}});
    s=open(s,project('b'));s=documentReducer(s,{type:'history',action:{type:'edit',project:{...project('b'),title:'edited B'},description:'B edit'}});
    s=documentReducer(s,{type:'select',id:'a'});expect(activeDocument(s)?.history.current?.title).toBe('edited A');
    s=documentReducer(s,{type:'history',action:{type:'undo'}});expect(activeDocument(s)?.history.current?.title).toBe('a');expect(s.documents[1].history.current?.title).toBe('edited B');
    s=documentReducer(s,{type:'history',action:{type:'redo'}});expect(activeDocument(s)?.history.current?.title).toBe('edited A');
  });
  it('keeps audio pins across undo and a late response containing only texture metadata',()=>{
    const a={...project('a'),source:{sha256:'a'.repeat(64),resourceSha256:{}}}as Project;
    const audio={kind:'classic' as const,directory:'C:/owned',sha256:{'sounds.map':'c'.repeat(64)}};
    let s=open(emptyMapDocuments(100),a);
    s=documentReducer(s,{type:'history',action:{type:'edit',project:{...a,title:'edited'},description:'edit during sound scan'}});
    s=documentReducer(s,{type:'resources',project:{...a,source:{...a.source!,audioResources:audio}}});
    s=documentReducer(s,{type:'resources',project:{...a,source:{...a.source!,resourceDirectory:'textures',resourceSha256:{'bitmaps.map':'b'.repeat(64)}}}});
    s=documentReducer(s,{type:'resources',kind:'audio',project:{...a,source:{...a.source!,audioResources:audio}}});
    expect(s.documents[0].history.current?.title).toBe('edited');
    expect(s.documents[0].history.current?.source?.resourceDirectory).toBe('textures');
    expect(s.documents[0].history.current?.source?.audioResources).toEqual(audio);
    s=documentReducer(s,{type:'history',action:{type:'undo'}});
    expect(s.documents[0].history.current?.title).toBe('a');
    expect(s.documents[0].history.current?.source?.audioResources).toEqual(audio);
  });
  it('routes late asset loads and save acknowledgements to their own document',()=>{
    const a={...project('a'),assets:[obj]};let s=open(open(emptyMapDocuments(100),a),project('b'));
    s=documentReducer(s,meshReply(a));
    expect(s.documents[0].meshes['asset-a']).toBeDefined();expect(s.documents[1].meshes).toEqual({});
    s=documentReducer(s,{type:'history',action:{type:'edit',project:{...a,title:'new'},description:'edit while saving'}});
    s=documentReducer(s,{type:'saved',id:'a',project:a});expect(s.documents[0].history.dirty).toBe(true);
    const edited=s.documents[0].history.current!;s=documentReducer(s,{type:'saved',id:'a',project:edited});expect(s.documents[0].history.dirty).toBe(false);expect(s.activeId).toBe('b');
  });
  it('drops cached and delayed OBJ geometry when the same asset id gets a different hash',()=>{
    const starting = {...project('a'),assets:[obj]};
    const replacement = {...starting,assets:[{...obj,sha256:'b'.repeat(64)}]};
    let state = documentReducer(open(emptyMapDocuments(100),starting),meshReply(starting));
    const adjusted = {...starting,title:'Unrelated edit'};
    state = documentReducer(state,{type:'history',action:{type:'edit',project:adjusted,description:'Rename project'}});
    expect(state.documents[0].meshes[obj.id]).toBe(importedMesh);
    state = documentReducer(state,{type:'history',action:{type:'assets',project:replacement}});
    expect(state.documents[0].meshes[obj.id]).toBeUndefined();
    const currentMesh = {...importedMesh,positions:[0,0,0,2,0,0,0,2,0]};
    state = documentReducer(state,meshReply(replacement,replacement.assets[0],currentMesh));
    state = documentReducer(state,meshReply(starting));
    expect(state.documents[0].meshes[obj.id]).toBe(currentMesh);
  });
  it('binds OBJ geometry to the map source and rejects replies for removed assets',()=>{
    const base = {...project('a'),assets:[obj],source:{sha256:'c'.repeat(64)}} as Project;
    const changed = {...base,source:{...base.source!,sha256:'d'.repeat(64)}};
    let state = documentReducer(open(emptyMapDocuments(100),base),meshReply(base));
    state = open(state,{...base,assets:[{...obj}]});
    expect(state.documents[0].meshes[obj.id]).toBe(importedMesh);
    state = open(state,changed);
    expect(state.documents[0].meshes[obj.id]).toBeUndefined();
    expect(documentReducer(state,meshReply(base)).documents[0].meshes[obj.id]).toBeUndefined();
    state = documentReducer(state,meshReply(changed));
    const history = state.documents[0].history;
    const withoutAsset = {...changed,assets:[]};
    state = documentReducer(state,{type:'window-history',id:base.id,history:{...history,current:withoutAsset}});
    expect(state.documents[0].meshes[obj.id]).toBeUndefined();
    expect(documentReducer(state,meshReply(changed)).documents[0].meshes[obj.id]).toBeUndefined();
  });
  it('updates all limits and closes only the requested tab',()=>{
    let s=open(open(emptyMapDocuments(100),project('a')),project('b'));s=documentReducer(s,{type:'history',action:{type:'history-limit',limit:50}});expect(s.documents.every(d=>d.history.limit===50)).toBe(true);
    s=documentReducer(s,{type:'close',id:'a'});expect(s.activeId).toBe('b');s=documentReducer(s,{type:'close',id:'b'});expect(s.activeId).toBeNull();expect(s.documents).toEqual([]);
  });
});
