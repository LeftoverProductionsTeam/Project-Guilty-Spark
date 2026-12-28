import { expect, it } from 'vitest';
import { hasImportedPickup, hasPickupRules, hasVehicleRules } from './components/WorkspaceActivity';
import { nativeStartAvailability, nativeStartGroup, editStartGroup, nativePickupGroup, editPickupGroup, nativePickupRule, editNativePickup, vehiclePlacementRule, kitActorKey, kitActorPath, matchingAssetSource, sameKitFolder, kitObjectKey, placeKitObject, createViewportCatalog, createModelDetailHints, filterViewportAssets, immersiveLibrary, placeLibraryModel, sourcePlacement, viewportAssetCatalog, checkedDropPoint } from './viewportAssets';
import type { Project, SceneObject, MapInspection } from './types';

it('offers pickup setting checks only for native CE pickup edits',()=>{
  const map={source:{cacheVersion:609},tagEdits:[]} as unknown as Project;
  const edited=(fieldKey:string)=>({...map,tagEdits:[{tagId:1,fieldKey,value:0}]});
  for(const key of ['pickup-0-flags','pickup-2-seconds','pickup-11-mode-0','pickup-11-mode-3']){
    const project=edited(key);
    expect(hasPickupRules(project)).toBe(true);
    expect(hasImportedPickup(project)).toBe(false);
    expect(hasPickupRules({...project,source:{...project.source!,cacheVersion:13}})).toBe(false);
  }
  expect(hasPickupRules(map)).toBe(false);
  for(const key of ['pickup-00-seconds','pickup-1-mode-4','pickup-2-mode','pickup-0-flags-old','vehicle-spawn-flags-1']){
    expect(hasPickupRules(edited(key))).toBe(false);
  }
});

it('offers live vehicle counts only for original CE vehicle mode edits',()=>{
  const source={cacheVersion:609};
  const edit=(fieldKey:string)=>({tagId:1,fieldKey,value:1});
  const map={source,tagEdits:[edit('vehicle-spawn-flags-0')]} as Project;
  expect(hasVehicleRules(map)).toBe(true);
  expect(hasVehicleRules({...map,tagEdits:[]})).toBe(false);
  expect(hasVehicleRules({...map,source:{...map.source!,cacheVersion:13}})).toBe(false);
  expect(hasVehicleRules({...map,tagEdits:[edit('vehicle-spawn-flags-01')]})).toBe(false);
});
import type { ForgeAsset } from './forge';
import type { MapDocument } from './mapDocuments';
it('uses the same donor, type and search filters for controller placement and preserves distinct keys',()=>{
 const assets=['Ice','Gulch'].flatMap(sourceTitle=>[
   {key:sourceTitle+'-vehicle',sourceTitle,sourceId:sourceTitle,kind:'model' as const,name:'Hog',path:'vehicles/hog',asset:{...asset,class:'vehi' as const}},
   {key:sourceTitle+'-door',sourceTitle,sourceId:sourceTitle,kind:'model' as const,name:'Door',path:'doors/hog',asset:{...asset,class:'mach' as const}},
 ]);
 expect(immersiveLibrary(assets,'Gulch','vehi','HOG')).toEqual([{key:'Gulch-vehicle',name:'Hog',group:'Vehicles · Gulch'}]);
 expect(immersiveLibrary(assets,'all','doors','').map(item=>item.key)).toEqual(['Ice-door','Gulch-door']);
 expect(immersiveLibrary(assets,'all','sounds','')).toEqual([]);
 expect(immersiveLibrary(assets,'missing','models','vehicles').map(item=>item.key)).toEqual(['Ice-vehicle','Gulch-vehicle']);
});
const source = '11111111-1111-4111-8111-111111111111',
  hash = 'a'.repeat(64);
const asset = {
  tagId: 7,
  name: 'Donor model',
  path: 'scenery/test',
  class: 'scen',
  sourceProjectId: source,
  sourceSha256: hash,
} as ForgeAsset;
const project = () =>
  ({ id: '22222222-2222-4222-8222-222222222222', scene: [], assets: [] }) as unknown as Project;
it('preserves donor identity and replacement pose in a source-bound model preview', () => {
  let p = project();
  const added = placeLibraryModel(p, asset, [1, 2, 3]);
  p = added.project;
  expect(p.scene[0].tagId).toBeNull();
  expect(p.scene[0].sourceModel).toEqual({
    projectId: source,
    sourceSha256: hash,
    tagId: 7,
    path: 'scenery/test',
    class: 'scen',
  });
  p.scene[0].rotation = [0.1, 0.2, 0.3];
  p.scene[0].scale = [2, 2, 2];
  p.scene[0].visible = false;
  const replaced = placeLibraryModel(p, { ...asset, tagId: 8 }, [100, 100, 100], added.selectedId);
  expect(replaced.project.scene[0]).toMatchObject({
    id: added.selectedId,
    position: [1, 2, 3],
    rotation: [0.1, 0.2, 0.3],
    scale: [2, 2, 2],
    visible: false,
    sourceModel: { tagId: 8 },
  });
  expect(sourcePlacement(replaced.project.scene[0])).toMatchObject({
    sourceProjectId: source,
    sourceSha256: hash,
    tagId: 8,
    position: [1, 2, 3],
  });
  expect(p.scene[0].sourceModel?.tagId).toBe(7);
});
it('creates native forge placements, retains gameplay settings on swap, and respects locks and limits', () => {
  let p = { ...project(), quickForge: { placements: [], geometry: [] } } as unknown as Project;
  const added = placeLibraryModel(p, asset, [1, 2, 3]);
  p = added.project;
  Object.assign(p.quickForge!.placements[0], {
    rotation: [1, 2, 3],
    team: 2,
    respawnSeconds: 25,
    visible: false,
  });
  const replaced = placeLibraryModel(p, { ...asset, tagId: 8 }, [9, 9, 9], added.selectedId);
  expect(replaced.project.quickForge!.placements[0]).toMatchObject({
    id: added.selectedId,
    tagId: 8,
    position: [1, 2, 3],
    rotation: [1, 2, 3],
    team: 2,
    respawnSeconds: 25,
    visible: false,
  });
  p.quickForge!.placements[0].locked = true;
  expect(() => placeLibraryModel(p, asset, [0, 0, 0], added.selectedId)).toThrow(/Unlock/);
  p.quickForge!.placements = Array.from({ length: 1024 }, () => p.quickForge!.placements[0]);
  expect(() => placeLibraryModel(p, asset, [0, 0, 0])).toThrow(/1024/);
  expect(() => checkedDropPoint([NaN, 0, 0])).toThrow(/finite/);
  expect(() => placeLibraryModel(project(), { ...asset, sourceSha256: '' }, [0, 0, 0])).toThrow(/identity/);
});
it('offers only open map assets with exact inspection identity and includes registered custom sound', () => {
  const p = {
    ...project(),
    source: { sha256: hash },
    assets: [{ id: 'sound', name: 'wind.wav', kind: 'custom-sound' }],
  } as unknown as Project;
  const document = {
    id: p.id,
    history: { current: p },
    inspection: { sha256: hash, tags: [{ id: 3, class: 'snd!', path: 'sound/wind' }] },
  } as unknown as MapDocument;
  expect(viewportAssetCatalog([document]).map((item) => item.kind)).toEqual(['sound', 'customSound']);
  expect(
    viewportAssetCatalog([
      { ...document, inspection: { ...document.inspection!, sha256: 'b'.repeat(64) } },
    ]).map((item) => item.kind),
  ).toEqual(['customSound']);
  expect(viewportAssetCatalog([])).toEqual([]);
});

it('marks only the paired model and refreshes the cutoff independently of catalog rows',()=>{
  const far = {id:'far',kind:'obj',name:'far.obj',path:'far.obj',sha256:'a'.repeat(64),
    triangles:12,vertices:24,hasUvs:true,materials:['metal']};
  const near = {...far,id:'near',name:'sign.obj',path:'sign.obj',sha256:'b'.repeat(64),triangles:120};
  const pair = {nearAssetId:near.id,nearSha256:near.sha256,farSha256:far.sha256,switchPixels:230};
  const paired = {...project(),assets:[far,near],ceSceneryLods:{far:pair}};
  const docs = (current:Project)=>[{history:{current},inspection:null}];
  const catalog = createViewportCatalog(), hints = createModelDetailHints();
  const rows = catalog(docs(paired)), first = hints(docs(paired));
  expect(first.size).toBe(1);
  expect(first.get(rows[0].key)).toContain('Near model sign.obj · Switch size 230 pixels');
  expect(first.has(rows[1].key)).toBe(false);
  expect(hints(docs({...paired,scene:[]}))).toBe(first);
  const changed = {...paired,ceSceneryLods:{far:{...pair,switchPixels:128}}};
  expect(catalog(docs(changed))).toBe(rows);
  expect(hints(docs(changed)).get(rows[0].key)).toContain('Switch size 128 pixels');
  expect(hints(docs({...paired,assets:[far,{...near,sha256:'changed'}]})).size).toBe(0);
  expect(hints(docs({...paired,ceSceneryLods:undefined})).size).toBe(0);
});

it('reuses inspected assets across scene edits and invalidates donor restrictions and renamed sources',()=>{
  const p={...project(),source:{sha256:hash,engine:'CE'},assets:[]} as unknown as Project;
  const tags=[{id:1,class:'scen',path:'trees/Oak'},{id:2,class:'snd!',path:'wind'}];
  const inspection={sha256:hash,header:{version:609},tags} as unknown as MapDocument['inspection'];
  const rows=(current:Project)=>viewportAssetCatalog([{history:{current},inspection}]);
  const original=rows(p);
  expect(rows({...p,scene:[]})[0]).toBe(original[0]);
  expect(filterViewportAssets(original,'all','all','TREES/oak')).toEqual([original[0]]);
  expect(filterViewportAssets(original,'all','all','TREES\\oak')).toEqual([original[0]]);
  expect(rows({...p,title:'New source'})[0].sourceTitle).toBe('New source');
  expect(rows({...p,tagEdits:[{tagId:1,fieldKey:'radius',value:1}]})[0].placementIssue).toMatch(/edited donor/);
  expect(rows(p)[0].placementIssue).toBeUndefined();
  const duplicate={...inspection!,tags:[...inspection!.tags,{...inspection!.tags[0],id:3,path:'trees/oak'}]};
  const updated=viewportAssetCatalog([{history:{current:p},inspection:duplicate}]);
  expect(updated[0].placementIssue).toMatch(/More than one/);
  expect(updated[2].placementIssue).toBeUndefined();
});

it('narrows a loaded asset search and resets on edits, source or category changes',()=>{
 const rows=Array.from({length:30000},(_,i)=>({kind:'model' as const,sourceId:i%2?'Ice':'Gulch',sourceTitle:'Donor',key:String(i),asset,name:i%100===0?'Pelican':'Crate',path:'props/'+i}));
 const queries=['p','pe','pel','peli','pelic','pelica','pelican'];
 for(const q of queries)expect(filterViewportAssets(rows,'all','models',q)).toHaveLength(q==='p'?30000:300);
 expect(filterViewportAssets(rows,'all','models','p')).toHaveLength(30000);
 expect(filterViewportAssets(rows,'all','models','pelican')).toHaveLength(300);
 expect(filterViewportAssets(rows,'Ice','models','pelican')).toHaveLength(0);
 expect(filterViewportAssets(rows,'all','sounds','pelican')).toHaveLength(0);
 expect(filterViewportAssets(rows,'all','models','crate')).toHaveLength(29700);
 expect(filterViewportAssets(rows,'all','models','')).toHaveLength(30000);
});

it('keeps ordered multi-map catalog searches correct through unrelated scene edits',()=>{
  const maps=Array.from({length:6},(_,i)=>({
    history:{current:{...project(),id:'map'+i,source:{sha256:hash,engine:'CE'},assets:[]} as unknown as Project},
    inspection:{sha256:hash,header:{version:609},tags:Array.from({length:3000},(_,id)=>({id,class:'scen',path:'trees/oak'+id}))} as unknown as MapDocument['inspection'],
  }));
  const catalog=createViewportCatalog();
  const original=catalog(maps);
  const filtered=filterViewportAssets(original,'all','models','oak2');
  const start=performance.now();
  let result=filtered;
  for(let i=0;i<100;i++){
    maps[0].history.current={...maps[0].history.current,scene:[]};
    result=filterViewportAssets(catalog(maps),'all','models','oak2');
  }
  console.log('100 scene edits and shelf lookups, 18000 assets (ms)',performance.now()-start);
  expect(result.length).toBe(6666);
  expect(result).toBe(filtered);
  expect(catalog(maps)).toBe(original);
  maps[0].history.current={...maps[0].history.current,title:'Renamed'};
  expect(catalog(maps)[0].sourceTitle).toBe('Renamed');
  maps[0].history.current={...maps[0].history.current,assets:[{kind:'obj',id:'new',name:'Rock'}] as Project['assets']};
  expect(catalog(maps)[3000].name).toBe('Rock');
  expect(catalog([...maps].reverse())[0].sourceId).toBe('map5');
});

it('places local kit references only in editable worlds with the matching tag root',()=>{
  const p={...project(),quickForge:{placements:[],geometry:[]}} as unknown as Project;
  const target='D:/Kit/tags',root='d:/kit/TAGS/';
  expect(sameKitFolder(target,'//?/D:/Kit/TAGS/')).toBe(true);
  expect(sameKitFolder(target,'D:/Kit/tags_backup')).toBe(false);
  expect(sameKitFolder(undefined,root)).toBe(false);
  const key=kitObjectKey(target,root,'weap','weapons/test.weapon')!;
  expect(key).toBeTruthy();
  expect(kitObjectKey(target,root,'weap','../test.weapon')).toBeUndefined();
  expect(kitObjectKey(target,root,'weap','test.vehicle')).toBeUndefined();
  expect(kitObjectKey(target,root,'bitm','ui/test.bitmap')).toBeUndefined();
  expect(kitObjectKey(target,'other','weap','test.weapon')).toBeUndefined();
  expect(()=>placeKitObject(p,'other',key,[1,2,3])).toThrow(/folder changed/);
  const result=placeKitObject(p,target,key,[1,2,3]);
  expect(p.quickForge!.placements).toHaveLength(0);
  expect(JSON.parse(JSON.stringify(result.project)).quickForge.placements[0]).toMatchObject({
    id:result.selectedId,tagPath:'weapons/test',tagClass:'weap',tagId:null,sourceProjectId:null,sourceSha256:null,position:[1,2,3]
  });
});

it('ties an AI spawner reference to the active kit and rejects non-actor or unsafe paths',()=>{
  const root='D:/kit/tags',file='characters/grunt/grunt minor plasma pistol.actor_variant';
  const key=kitActorKey(root,root,'actv',file)!;
  expect(kitActorPath(root,key)).toBe('characters/grunt/grunt minor plasma pistol');
  expect(()=>kitActorPath('D:/other',key)).toThrow(/folder changed/);
  expect(kitActorKey(root,root,'actr',file)).toBeUndefined();
  expect(kitActorKey(root,root,'actv','../'+file)).toBeUndefined();
});
it('identifies the matching archive member and rejects missing or ambiguous donors',()=>{
  const tag={id:145,class:'actv',path:'characters/grunt/grunt minor plasma pistol'};
  const source=(path:string)=>({inspection:{tags:[{...tag,path}]}} as unknown as import('./types').OpenProject);
  const right=source(tag.path),wrong=source('other');
  expect(matchingAssetSource([wrong,right],tag)).toBe(right);
  expect(()=>matchingAssetSource([wrong],tag)).toThrow(/changed/);
  expect(()=>matchingAssetSource([right,source(tag.path)],tag)).toThrow(/Several/);
});

it('keeps pickup rules on replacement, without attaching them to scenery or changing the old revision', () => {
  const first = placeLibraryModel(project(), {...asset,class:'weap'}, [1,2,3]);
  const rule = {respawnSeconds:45,levitate:true,pickupModes:['slayer','king']};
  first.project.scene[0].sourceModel!.pickup = rule;
  expect(hasImportedPickup(first.project)).toBe(false);
  const binding={id:'binding',sourceProjectId:asset.sourceProjectId,sourceSha256:asset.sourceSha256,
    tagId:asset.tagId,tagClass:'weap',tagPath:asset.path,nativePath:'import/shotgun',receiptSha256:'receipt',fileCount:2};
  first.project.nativeAssetImports=[binding];
  expect(hasImportedPickup(first.project)).toBe(true);
  expect(hasImportedPickup({...first.project,nativeAssetImports:[{...binding,sourceSha256:'other revision'}]})).toBe(false);
  const second = placeLibraryModel(first.project, {...asset,class:'eqip',tagId:17}, [9,8,7], first.selectedId);
  expect(second.project.scene[0].position).toEqual([1,2,3]);
  expect(second.project.scene[0].sourceModel).toMatchObject({tagId:17,pickup:rule});
  expect(hasImportedPickup(second.project)).toBe(false);
  expect(hasImportedPickup({...second.project,nativeAssetImports:[binding,{...binding,tagClass:'eqip',tagId:17}]})).toBe(true);
  expect(sourcePlacement(second.project.scene[0])).toMatchObject({respawnSeconds:45,pickupModes:['slayer','king']});
  const third = placeLibraryModel(second.project, asset, [9,8,7], first.selectedId);
  expect(third.project.scene[0].sourceModel?.pickup).toBeUndefined();
  expect(first.project.scene[0].sourceModel).toMatchObject({tagId:7,pickup:rule});
});

it.each([609,13])('binds the selected vehicle to its original multiplayer rules without a kit (%i)',version=>{
  const row={id:'Vehicle-3',kind:'Vehicle',sourceOffset:8200,tagId:9} as SceneObject;
  const field={key:'vehicle-spawn-flags-3',value:257,kind:'u16'};
  const inspection={sha256:'original',header:{version,scenarioType:1},scenarioPath:'levels/arena',
    tags:[{class:'scnr',path:'levels/arena',external:false,fields:[field]}]} as MapInspection;
  const project={source:{sha256:'original',cacheVersion:version}} as Project;
  const find=(selected:SceneObject=row)=>vehiclePlacementRule(project,inspection,row,selected,false);
  expect(find()?.field).toBe(field);
  expect(find({...row,id:'Vehicle-1'})).toBeUndefined();
  expect(find({...row,sourceOffset:8320})).toBeUndefined();
  expect(find({...row,tagId:10})).toBeUndefined();
  expect(find({...row,assetId:'replacement'})).toBeUndefined();
  inspection.header.compressed=true;
  expect(find()).toBeUndefined();
  inspection.header.compressed=false;
  inspection.header.scenarioType=0;
  expect(find()).toBeUndefined();
  inspection.header.scenarioType=1;
  inspection.sha256='other';
  expect(find()).toBeUndefined();
});

function pickupFixture(version:number){
  const markers=[1,2,3].map(index=>({
    kind:'Netgame item',id:'netgame-equipment-'+index,tagId:7,sourceOffset:8256+(index-2)*144,
  } as SceneObject));
  const fields=[1,2,3].flatMap(index=>{
    const values=index===2?[0x8100,-1,13,0,0,0]:[0x201,30,2,5,0,0];
    return ['flags','seconds','mode-0','mode-1','mode-2','mode-3'].map((suffix,i)=>({
      key:'pickup-'+index+'-'+suffix,kind:i===1?'i16':'u16',value:values[i],min:i===1?-32768:0,max:65535,
    }));
  });
  const inspection={header:{version,scenarioType:1},sha256:'map',scenarioPath:'arena',objects:markers,
    tags:[{class:'scnr',id:3,path:'arena',external:false,fields}]} as MapInspection;
  const original={source:{sha256:'map',cacheVersion:version},scene:markers,
    tagEdits:[{tagId:3,fieldKey:'pickup-1-seconds',value:40}]} as Project;
  return {inspection,original,markers,originals:new Map(markers.map(row=>[row.id,row] as const))};
}

it.each([609,13])('edits native pickup settings as one change and preserves other fields (%i)',version=>{
  const {inspection,original,markers:[,marker]}=pickupFixture(version);
  const read=(project:Project)=>nativePickupRule(project,inspection,marker,marker)!;
  expect(read(original)).toMatchObject({pickupModes:null,respawnSeconds:-1,changed:false});
  const floating=editNativePickup(original,read(original),{levitate:true});
  expect(floating.tagEdits.slice(1)).toEqual([{tagId:3,fieldKey:'pickup-2-flags',value:0x8101}]);
  expect(read(floating)).toMatchObject({pickupModes:null,respawnSeconds:-1,levitate:true});
  const modes=['slayer','ctf','king','race'];
  const edited=editNativePickup(floating,read(floating),{respawnSeconds:0,pickupModes:modes});
  expect(read(edited)).toMatchObject({pickupModes:modes,respawnSeconds:0,changed:true});
  expect(edited.tagEdits.slice(-4).map(e=>e.value)).toEqual([2,1,4,5]);
  const all=editNativePickup(edited,read(edited),{pickupModes:['allGames']});
  expect(read(all).pickupModes).toEqual(['allGames']);
  expect(all.tagEdits.filter(e=>e.fieldKey.includes('-mode-')).map(e=>e.value)).toEqual([12]);
  expect(editNativePickup(all,read(all),'reset')).toEqual(original);
  expect(()=>editNativePickup(all,read(all),{pickupModes:['allGames','ctf']})).toThrow();
  expect(()=>editNativePickup(all,read(all),{respawnSeconds:3601})).toThrow();
  expect(nativePickupRule(original,inspection,marker,{...marker,sourceOffset:99})).toBeUndefined();
  inspection.header.scenarioType=0;
  expect(read(original)).toBeUndefined();
});

it.each([609,13])('batch pickup changes preserve mixed fields and unselected placements (%i)',version=>{
  const {original,inspection,markers:[other,a,b],originals}=pickupFixture(version);
  const group=(project:Project)=>nativePickupGroup(project,inspection,originals,[a,b])!;
  expect(group(original)).toMatchObject({count:2,respawnSeconds:null,levitate:null,pickupModes:null,changed:false});
  const delayed=editPickupGroup(original,group(original),{respawnSeconds:47});
  expect(group(delayed)).toMatchObject({respawnSeconds:47,levitate:null,pickupModes:null,changed:true});
  expect(delayed.tagEdits).toHaveLength(3);
  expect(delayed.tagEdits).toEqual(expect.arrayContaining([...original.tagEdits,
    {tagId:3,fieldKey:'pickup-2-seconds',value:47},{tagId:3,fieldKey:'pickup-3-seconds',value:47}]));
  const read=(row:SceneObject)=>nativePickupRule(delayed,inspection,row,row);
  expect(read(a)).toMatchObject({levitate:false,pickupModes:null});
  expect(read(b)).toMatchObject({levitate:true,pickupModes:['slayer','race']});
  expect(read(other)?.respawnSeconds).toBe(40);
  const revised=editPickupGroup(delayed,group(delayed),{levitate:true,pickupModes:['ctf','king']});
  expect(group(revised)).toMatchObject({levitate:true,pickupModes:['ctf','king'],respawnSeconds:47});
  expect(revised.tagEdits.filter(e=>e.fieldKey.endsWith('-flags'))).toEqual([
    {tagId:3,fieldKey:'pickup-2-flags',value:0x8101}]);
  expect(editPickupGroup(revised,group(revised),'reset')).toEqual(original);
  expect(original.tagEdits).toEqual([{tagId:3,fieldKey:'pickup-1-seconds',value:40}]);
});

it('rejects incomplete pickup selections and invalid batch edits without partial changes',()=>{
  const {original,inspection,markers:[,a,b],originals}=pickupFixture(609);
  const group=(...selection:SceneObject[])=>nativePickupGroup(original,inspection,originals,selection);
  for(const rows of [[],[a],[a,a],[a,b,{...b}],[a,{...b,kind:'Vehicle'}],[a,{...b,sourceOffset:0}]]){
    expect(group(...rows)).toBeUndefined();
  }
  const valid=group(a,b)!;
  expect(valid).toBeDefined();
  for(const change of [{respawnSeconds:3601},{respawnSeconds:0.5},{pickupModes:[]},
    {pickupModes:['king','king']},{respawnSeconds:25,pickupModes:['ctf','allGames']}]){
    expect(()=>editPickupGroup(original,valid,change)).toThrow();
  }
  expect(original.tagEdits).toEqual([{tagId:3,fieldKey:'pickup-1-seconds',value:40}]);
});

it('offers a start at the missing CTF team before another same-team row',()=>{
  const fields=[[0,12],[0,13],[1,14]].flatMap(([team,mode],n)=>
    ['team','mode-0','mode-1','mode-2','mode-3'].map((key,i)=>({
      key:'start-'+n+'-'+key,kind:'u16',value:[team,mode,0,0,0][i],min:0,max:65535,
    })));
  const info={header:{version:609,scenarioType:1},sha256:'map',scenarioPath:'arena',
    tags:[{class:'scnr',id:3,path:'arena',external:false,fields}]} as MapInspection;
  const read=(edits:Project['tagEdits'])=>nativeStartAvailability(edits,info)!;
  const team=(index:number,value:number)=>({tagId:3,fieldKey:'start-'+index+'-team',value});
  expect(read([]).get('ctf')).toEqual({count:1,firstExcluded:'spawn-2'});
  expect(read([team(0,1)]).get('ctf')).toEqual({count:1,firstExcluded:'spawn-1'});
  expect(read([team(2,0)]).get('ctf')).toEqual({count:1,firstExcluded:'spawn-1'});
  expect(read([{tagId:3,fieldKey:'start-0-mode-0',value:13}]).get('ctf'))
    .toEqual({count:0,firstExcluded:'spawn-0'});
  expect(read([]).get('slayer')).toEqual({count:3});
});

it.each([609,13])('edits original player starts as one change without replacing custom rules (%i)',version=>{
  const rows=[0,1].map(n=>({kind:'Player spawn',id:'spawn-'+n,tagId:null,sourceOffset:4096+52*n} as SceneObject));
  const originals=new Map(rows.map(row=>[row.id,row]));
  const fields=rows.flatMap((_,n)=>['team','mode-0','mode-1','mode-2','mode-3'].map((key,i)=>({
    key:'start-'+n+'-'+key,kind:'u16',value:(n?[9,13,0,0,0]:[0,12,0,0,0])[i],min:0,max:65535,
  })));
  const info={header:{version,scenarioType:1},sha256:'map',scenarioPath:'arena',
    tags:[{class:'scnr',id:3,path:'arena',external:false,fields}]} as MapInspection;
  const original={source:{sha256:'map',cacheVersion:version},
    tagEdits:[{tagId:3,fieldKey:'pickup-0-seconds',value:40}]} as Project;
  const read=(project:Project,selection=rows)=>nativeStartGroup(project,info,originals,selection)!;
  expect(read(original,[rows[0]])).toMatchObject({team:0,modes:['allGames'],changed:false,count:1});
  expect(read(original,[rows[1]])).toMatchObject({team:9,modes:null});
  const eligible=nativeStartAvailability(original.tagEdits,info)!;
  expect(eligible.get('ctf')).toEqual({count:1,firstExcluded:'spawn-1'});
  expect(eligible.get('slayer')).toEqual({count:2});
  expect(nativeStartAvailability([{tagId:3,fieldKey:'start-1-mode-0',value:7}],info)).toBeUndefined();
  expect(read(original)).toMatchObject({team:null,modes:null,changed:false,count:2});
  const blue=editStartGroup(original,read(original),{team:1});
  expect(blue.tagEdits.slice(1).map(e=>e.fieldKey)).toEqual(['start-0-team','start-1-team']);
  expect(read(blue)).toMatchObject({team:1,modes:null,changed:true});
  expect(read(blue,[rows[1]]).lostCoverage).toEqual([{team:'Red',modes:['CTF','Team Slayer','Oddball','King of the Hill','Race']}]);
  const split=editStartGroup(blue,read(blue,[rows[1]]),{team:0});
  expect(read(split).lostCoverage).toEqual([{team:'Red',modes:['CTF']}]);
  const restored=editStartGroup(split,read(split,[rows[1]]),{modes:['allGames']});
  expect(read(restored).lostCoverage).toEqual([]);
  const modes=['slayer','ctf','race','king'];
  const filtered=editStartGroup(blue,read(blue),{modes});
  expect(read(filtered)).toMatchObject({team:1,modes});
  const updated=nativeStartAvailability(filtered.tagEdits,info)!;
  expect(updated.get('oddball')).toEqual({count:0,firstExcluded:'spawn-0'});
  expect(updated.get('ctf')).toEqual({count:2});
  expect(editStartGroup(filtered,read(filtered),'reset')).toEqual(original);
  expect(()=>editStartGroup(blue,read(blue),{team:2})).toThrow();
  expect(()=>editStartGroup(blue,read(blue),{modes:['king','king']})).toThrow();
  expect(read(blue,[rows[0],rows[0]])).toBeUndefined();
  expect(read(blue,[{...rows[0],tagId:2}])).toBeUndefined();
  expect(read(blue,[{...rows[0],sourceOffset:15}])).toBeUndefined();
  info.header.scenarioType=0;
  expect(read(blue)).toBeUndefined();
});
