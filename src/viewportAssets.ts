import type { MapDocument } from './mapDocuments';
import type { Asset, OpenProject, Project, SceneObject, Vec3, MapInspection } from './types';
import { catalogAssets, placeAsset, pointInsideForgeRoom } from './forge';
import type { ForgeAsset, ForgeModel, ForgePlacement } from './forge';
import { isHmvPlacementGroup } from './forgeHmv';
import { loadAssetSource, type AssetIndexEntry, type AssetSourceCandidate } from './assetSources';
import { call } from './api';
import { profileStart, profileEnd } from './profiling.ts';
import { createEmitter } from './spatialAudio';
import type { SoundEmitter } from './spatialAudio';
import type { SoundInspection } from './types';
import { loopingSoundEmitters } from './loopingEmitters';

export type ViewportAsset = { placementIssue?: string } & (
  | {
      key: string;
      kind: 'model';
      sourceId: string;
      sourceTitle: string;
      sourceEdition?: string;
      name: string;
      path: string;
      asset: ForgeAsset;
    }
  | {
      key: string;
      kind: 'mesh' | 'customSound';
      sourceId: string;
      sourceTitle: string;
      sourceEdition?: string;
      name: string;
      path: string;
      asset: Asset;
    }
  | {
      key: string;
      kind: 'sound';
      sourceId: string;
      sourceTitle: string;
      sourceEdition?: string;
      name: string;
      path: string;
      tagId: number;
      sourceSha256: string;
      looping: boolean;
    });
export type IndexedAsset = {map: AssetSourceCandidate; tag: AssetIndexEntry};

// Only resolve the source after the pointer hits a valid surface. The cached
// index is a hint, never authority for placing an asset from a changed map.
export function matchingAssetSource(sources:OpenProject[],tag:AssetIndexEntry):OpenProject {
  const matches=sources.filter(s=>s.inspection?.tags.some(t=>t.id===tag.id&&t.class===tag.class&&t.path===tag.path));
  if(matches.length!==1)throw Error(matches.length
    ?'Several maps contain that tag. Load the exact source map and drag from there.'
    :'The map changed. Refresh Browse sources and drag the asset again.');
  return matches[0];
}

export async function resolveIndexedAsset({map,tag}:IndexedAsset):Promise<ViewportAsset> {
  const sources=await loadAssetSource(map.id);
  const open=sources.length===1?sources[0]:matchingAssetSource(sources,tag);
  const item=viewportAssetCatalog([{history:{current:open.project},inspection:open.inspection}]).find(row=>
    row.path===tag.path && (row.kind==='model'
      ? row.asset.tagId===tag.id && row.asset.class===tag.class
      : row.kind==='sound' && row.tagId===tag.id && (row.looping?'lsnd':'snd!')===tag.class));
  if(!item)throw Error('This source no longer matches its index. Refresh Browse sources and select the asset again.');
  if(item.placementIssue)throw Error(item.placementIssue);
  return item;
}

/** Fall back to loaded assets without overwriting the remembered donor. */
export function resolveViewportAssetSource(assets: readonly ViewportAsset[], source: string): string {
  return source === 'all' || assets.some(asset => asset.sourceId === source) ? source : 'all';
}

export function viewportNativeAssetMatchesType(tagClass: string, kind: string) {
  const sound=tagClass==='snd!'||tagClass==='lsnd';
  return kind==='all'||(kind==='sounds'?sound:kind==='models'?!sound:kind==='doors'?['mach','ctrl'].includes(tagClass):kind===tagClass);
}

// Keep derived text off the drag payload and release it with its catalog row.
export function assetSearchText(value:string) {
  return value.toLowerCase().replaceAll('\\','/');
}
const searchText = new WeakMap<ViewportAsset,string>();
function assetText(item:ViewportAsset) {
  let text=searchText.get(item);
  if(text===undefined) {
    text=assetSearchText(item.name+' '+item.path);
    searchText.set(item,text);
  }
  return text;
}

// Desktop and VR share immutable catalog snapshots. Keep one narrowed result
// per live snapshot. Backspacing and switching sources restart from all rows.
const lastFilter=new WeakMap<readonly ViewportAsset[],{
  source:string;kind:string;search:string;rows:ViewportAsset[];
}>();
export function filterViewportAssets(assets: readonly ViewportAsset[], source: string, kind: string, query: string) {
  const active = resolveViewportAssetSource(assets, source);
  const search = assetSearchText(query.trim());
  const previous=lastFilter.get(assets);
  if(previous && previous.source===active && previous.kind===kind && search.includes(previous.search)){
    if(search===previous.search)return previous.rows;
    const rows=previous.rows.filter(item=>assetText(item).includes(search));
    lastFilter.set(assets,{source:active,kind,search,rows});
    return rows;
  }
  const rows=assets.filter(item =>
    (active === 'all' || item.sourceId === active) &&
    (item.kind==='model'?viewportNativeAssetMatchesType(item.asset.class,kind):
      item.kind==='sound'?viewportNativeAssetMatchesType(item.looping?'lsnd':'snd!',kind):
      kind==='all'||kind===(item.kind==='mesh'?'models':'sounds')) &&
    (!search || assetText(item).includes(search)));
  lastFilter.set(assets,{source:active,kind,search,rows});
  return rows;
}

export const assetGroups = {
  scen:'Scenery', vehi:'Vehicles', weap:'Weapons', eqip:'Equipment', bipd:'Bipeds',
  itmc:'Item collections', mach:'Machines', ctrl:'Controls',
};

export function immersiveLibrary(assets: readonly ViewportAsset[], source: string, kind: string, query: string) {
  return filterViewportAssets(assets, source, kind, query)
    .filter(item=>!item.placementIssue)
    .map(item => ({
      key:item.key, name:item.name,
      group:(item.kind === 'model' ? assetGroups[item.asset.class] : item.kind==='mesh' ? 'Meshes' : 'Sounds')+' · '+item.sourceTitle,
    }));
}

export function viewportAssetCatalog(
  documents: { history: { current: Project | null }; inspection: MapInspection | null }[],
): ViewportAsset[] {
  const start = profileStart();
  try {
    return buildCatalog(documents);
  } finally {
    profileEnd('spark.catalog.assets', start);
  }
}
// Scene edits, Undo and camera changes retain the immutable inspected tag table.
// Keep only the latest native view per table. Imported project files stay live.
const nativeCatalogs = new WeakMap<MapInspection['tags'],{key:string; rows:ViewportAsset[]}>();
function nativeCatalog(project:Project, inspection:MapInspection, source:{sourceId:string;sourceTitle:string;sourceEdition:string}) {
  const edited=!!(project.tagEdits?.length||project.tagRenames?.length||project.tagDuplicates?.length);
  const key=JSON.stringify([project.id,source.sourceTitle,source.sourceEdition,inspection.sha256,
    inspection.header?.version,inspection.header?.extended,edited,inspection.tags.length]);
  const cached=nativeCatalogs.get(inspection.tags);
  if(cached?.key===key)return cached.rows;
  const tagKey = (tagClass: string, path: string) => tagClass + ':' + path.replaceAll('\\','/').toLowerCase();
  const counts = new Map<string, number>();
  const modelTags = catalogAssets({ project, inspection });
  const soundTags = inspection.tags.filter(tag => tag.class === 'snd!' || tag.class === 'lsnd');
  const countTag = (tag:{class:string;path:string}) => {
    const key=tagKey(tag.class,tag.path);
    counts.set(key,(counts.get(key)??0)+1);
  };
  if(!edited && !inspection.header?.extended) {
    modelTags.forEach(countTag);
    soundTags.forEach(countTag);
  }
  const placementIssue = (tagClass: string, path: string) => {
    if(inspection.header?.extended)return 'This map format supports previews only.';
    if(edited)
      return 'Save a validated map copy in Tag Editor → Native Output to use this edited donor.';
    if((counts.get(tagKey(tagClass,path))??0)>1)return 'More than one tag has this path in the source map.';
  };
  const models: ViewportAsset[] =
    modelTags.map((asset) => ({
      ...source,
      key: `${project.id}:model:${asset.tagId}`,
      kind: 'model',
      name: asset.name,
      path: asset.path,
      placementIssue: placementIssue(asset.class,asset.path),
      asset,
    }));
  const sounds: ViewportAsset[] =
    soundTags.map((tag) => ({
      ...source,
      key: `${project.id}:sound:${tag.id}`,
      kind: 'sound',
      name: tag.path.split(/[\\/]/).at(-1) ?? 'Sound',
      path: tag.path,
      placementIssue: placementIssue(tag.class,tag.path),
      tagId: tag.id,
      sourceSha256: inspection.sha256,
      looping: tag.class === 'lsnd',
    }));
  const rows=[...models,...sounds];
  nativeCatalogs.set(inspection.tags,{key,rows});
  return rows;
}

// Keep one combined list per mounted editor. Never retain entire document histories.
// Native rows are invalidated by nativeCatalog, imported rows by the asset snapshot.
export function createViewportCatalog() {
  let previous:ReturnType<typeof catalogParts>=[];
  let rows:ViewportAsset[]=[];
  const select=(documents:Parameters<typeof viewportAssetCatalog>[0])=>{
    const parts=catalogParts(documents);
    if(previous.length===parts.length && parts.every((part,i)=>{
      const prior=previous[i];
      return part.native===prior.native && part.files===prior.files &&
        part.source.sourceId===prior.source.sourceId && part.source.sourceTitle===prior.source.sourceTitle &&
        part.source.sourceEdition===prior.source.sourceEdition;
    }))return rows;
    const next=combineCatalog(parts);
    previous=parts;
    rows=next;
    return rows;
  };
  return (documents:Parameters<typeof viewportAssetCatalog>[0])=>{
    const start=profileStart();
    try{return select(documents);}
    finally{profileEnd('spark.catalog.assets',start);}
  };
}
const noNativeAssets:ViewportAsset[]=[];

// Keep display-only pairing hints out of the catalog, searches and drag data.
// Changes to the cutoff don't invalidate native rows or preview geometry.
export function createModelDetailHints() {
  let previous: {id:string; assets:Asset[]; lods:NonNullable<Project['ceSceneryLods']>}[] = [];
  let hints = new Map<string,string>();
  return (documents: Parameters<typeof viewportAssetCatalog>[0]): ReadonlyMap<string,string> => {
    const sources = documents.flatMap(({history:{current:p}}) =>
      p?.ceSceneryLods && !p.quickForge ? [{id:p.id,assets:p.assets,lods:p.ceSceneryLods}] : []);
    if (sources.length === previous.length && sources.every(({id,assets,lods},i) =>
      previous[i].id === id && previous[i].assets === assets && previous[i].lods === lods)) return hints;
    previous = sources;
    hints = new Map();
    for (const {id,assets,lods} of sources) {
      const models = new Map(assets.filter(a => a.kind === 'obj').map(a => [a.id,a]));
      for (const [farId,pair] of Object.entries(lods)) {
        const far = models.get(farId), near = models.get(pair.nearAssetId);
        if (!far || !near || far.sha256 !== pair.farSha256 || near.sha256 !== pair.nearSha256 ||
            near.triangles <= far.triangles || Object.hasOwn(lods,near.id) ||
            !Number.isInteger(pair.switchPixels) || pair.switchPixels < 1 || pair.switchPixels > 4096) continue;
        hints.set(id+':obj:'+farId, 'Paired model · Near model '+near.name+' · Switch size '+pair.switchPixels+' pixels');
      }
    }
    return hints;
  };
}

function catalogParts(documents:Parameters<typeof viewportAssetCatalog>[0]){
  return documents.flatMap(({history:{current:project},inspection})=>{
    if(!project)return [];
    const source={sourceId:project.id,sourceTitle:project.title,sourceEdition:project.source?.engine??'Workshop source'};
    const native=inspection && project.source && inspection.sha256===project.source.sha256
      ? nativeCatalog(project,inspection,source) : noNativeAssets;
    return [{source,native,files:project.assets}];
  });
}
function buildCatalog(
  documents: { history: { current: Project | null }; inspection: MapInspection | null }[],
): ViewportAsset[] {
  return combineCatalog(catalogParts(documents));
}

function combineCatalog(parts:ReturnType<typeof catalogParts>):ViewportAsset[] {
  return parts.flatMap(({source,native,files})=>{
    const imported: ViewportAsset[] = files
      .filter((asset) => asset.kind === 'obj' || asset.kind === 'custom-sound')
      .map((asset) => ({
        ...source,
        key: `${source.sourceId}:${asset.kind}:${asset.id}`,
        kind: asset.kind === 'obj' ? 'mesh' : 'customSound',
        name: asset.name,
        path: asset.name,
        asset,
      }));
    return imported.length ? [...native,...imported] : native;
  });
}
export function checkedDropPoint(position: Vec3): Vec3 {
  if (position.length !== 3 || position.some((value) => !Number.isFinite(value) || Math.abs(value) > 1e6))
    throw Error('Choose a finite position inside the editing world.');
  return [...position];
}
export function sourcePlacement(object: SceneObject): ForgePlacement | null {
  const source = object.sourceModel;
  return source
    ? {
        id: object.id,
        name: object.name,
        tagId: source.tagId,
        tagPath: source.path,
        tagClass: source.class,
        sourceProjectId: source.projectId,
        sourceSha256: source.sourceSha256,
        position: object.position,
        rotation: object.rotation,
        team: 0,
        respawnSeconds: source.pickup?.respawnSeconds ?? 0,
        ...(source.pickup ? {pickupModes:source.pickup.pickupModes} : {}),
        visible: object.visible,
        locked: false,
      }
    : null;
}
export function libraryModelDropPoint(project: Project, position: Vec3): Vec3 {
  const point = checkedDropPoint(position);
  if (project.quickForge && !pointInsideForgeRoom(project.quickForge, point)) {
    const lifted: Vec3 = [point[0], point[1], point[2] + 0.01];
    if (pointInsideForgeRoom(project.quickForge, lifted)) return lifted;
  }
  return point;
}

export function placeLibraryModel(
  project: Project,
  asset: ForgeModel,
  position: Vec3,
  replaceId?: string | null,
): { project: Project; selectedId: string } {
  const point = libraryModelDropPoint(project, position);
  if (!asset.sourceProjectId || !/^[a-f\d]{64}$/i.test(asset.sourceSha256) || !Number.isInteger(asset.tagId))
    throw Error('The model needs its original map and tag identity.');
  if(project.quickForge)return placeForgeModel(project,asset,point,replaceId);
  const old = replaceId ? project.scene.find((object) => object.id === replaceId) : undefined;
  if (replaceId && !old) throw Error('Select a model to replace.');
  if (!old && project.scene.length >= 20000) throw Error('The scene object limit is full.');
  const object: SceneObject = {
    ...(old ?? {
      id: crypto.randomUUID(),
      position: point,
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      sourceOffset: null,
      rotationOffset: null,
    }),
    name: asset.name,
    kind: 'Source model',
    tagId: null,
    assetId: null,
    sourceModel: {
      projectId: asset.sourceProjectId,
      sourceSha256: asset.sourceSha256,
      tagId: asset.tagId,
      path: asset.path,
      class: asset.class,
      // These rules belong to the placement, not the donor definition.
      ...(old?.sourceModel?.pickup && ['weap','eqip','itmc'].includes(asset.class)
        ? {pickup:old.sourceModel.pickup} : {}),
    },
  };
  return {
    project: {
      ...project,
      scene: old
        ? project.scene.map((value) => (value.id === old.id ? object : value))
        : [...project.scene, object],
    },
    selectedId: object.id,
  };
}
export async function librarySoundEmitters(
  item: Extract<ViewportAsset, { kind: 'sound' }> | Extract<ViewportAsset, { kind: 'mesh' | 'customSound' }>,
  point: Vec3,
): Promise<SoundEmitter[]> {
  const position = checkedDropPoint(point);
  if (item.kind === 'customSound') {
    const emitter = createEmitter(0, item.name.slice(0, 120), position);
    emitter.customSound = { assetId: item.asset.id, sha256: item.asset.sha256 };
    emitter.sourceProjectId = item.sourceId;
    emitter.sourceSha256 = item.asset.sha256;
    emitter.loop = false;
    emitter.event = 'manual';
    emitter.bus = 'effects';
    return [emitter];
  }
  if (item.kind !== 'sound') throw Error('Choose a sound asset.');
  if (item.looping)
    return loopingSoundEmitters(
      {
        projectId: item.sourceId,
        sha256: item.sourceSha256,
        tagId: item.tagId,
        name: item.name,
      },
      position,
    );
  const soundId = item.tagId;
  const report = await call<SoundInspection>('inspect_sound', { projectId: item.sourceId, tagId: soundId });
  if (report.sourceSha256 !== item.sourceSha256 || report.tagId !== soundId)
    throw Error('The sound source identity changed.');
  const sample = report.permutations.find((sample) => sample.available && sample.chainStart !== false);
  if (!sample) throw Error('No playable source sample. Connect this map’s original sound resources.');
  const emitter = createEmitter(soundId, item.name.slice(0, 120), position);
  emitter.sourceProjectId = item.sourceId;
  emitter.sourceSha256 = item.sourceSha256;
  emitter.pitchRange = sample.pitchRange;
  emitter.permutation = sample.permutation;
  emitter.loop = /ambient|wind|rain|water|loop|music/i.test(item.path);
  if (!emitter.loop) {
    emitter.event = 'manual';
    emitter.bus = 'effects';
  }
  return [emitter];
}


const kitExtensions: Record<ForgeModel['class'],string> = {
  scen:'scenery',vehi:'vehicle',weap:'weapon',eqip:'equipment',bipd:'biped',
  itmc:'item_collection',mach:'device_machine',ctrl:'device_control',
};
function kitFolder(root:string) {
  return root.replaceAll('\\','/').replace(/^\/\/\?\//,'').replace(/\/+$/,'').toLowerCase();
}
export function sameKitFolder(target:string|null|undefined,root:string) {
  return !!target && !!root && kitFolder(target)===kitFolder(root);
}
export function kitActorKey(target:string|null|undefined,root:string,id:string,file:string) {
  if(id!=='actv'||!sameKitFolder(target,root)||!file.toLowerCase().endsWith('.actor_variant'))return;
  const path=file.slice(0,-'.actor_variant'.length);
  if(!path||path.length>240||path.startsWith('-')||path.split('/').some(p=>!p||/[. ]$/.test(p)||!/^[a-zA-Z0-9_. -]+$/.test(p)))return;
  return 'actor-kit:'+JSON.stringify([root,file]);
}
export function kitActorPath(target:string|null|undefined,key:string) {
  const [root,file]=JSON.parse(key.slice('actor-kit:'.length)) as [string,string];
  if(kitActorKey(target,root,'actv',file)!==key)throw Error('The build folder changed. Select the actor again from the current kit.');
  return file.slice(0,-'.actor_variant'.length);
}
export function kitObjectKey(target:string|null|undefined,root:string,id:string,file:string) {
  if(!sameKitFolder(target,root)||!Object.hasOwn(kitExtensions,id))return;
  const ext='.'+kitExtensions[id as ForgeModel['class']];
  if(!file.toLowerCase().endsWith(ext))return;
  const path=file.slice(0,-ext.length);
  if(!path||path.length>254||path.split('/').some(p=>!p||/[. ]$/.test(p)||/[\\:*?"<>|\x00-\x1f]/.test(p)))return;
  return 'kit:'+JSON.stringify([root,id,file]);
}
export function placeKitObject(project:Project,target:string|null|undefined,key:string,position:Vec3) {
  if(!project.quickForge||project.quickForge.native)throw Error('Open an editable BSP Workshop project to place kit objects.');
  const [root,id,file]=JSON.parse(key.slice(4));
  if(kitObjectKey(target,root,id,file)!==key)throw Error('The build tags folder changed. Reselect the matching editing kit.');
  const path=file.slice(0,file.lastIndexOf('.'));
  return placeForgeModel(project,{class:id,name:path.split('/').at(-1)!.slice(0,48),path,
    sourceProjectId:null,sourceSha256:null,tagId:null},libraryModelDropPoint(project,position));
}
function placeForgeModel(project:Project,asset:ForgeModel|import('./forge').KitModel,point:Vec3,replaceId?:string|null){
  if (project.quickForge) {
    const old = replaceId ? project.quickForge.placements.find((p) => p.id === replaceId) : undefined;
    if (replaceId && !old) throw Error('Select a placed model to replace.');
    if (!old && project.quickForge.placements.length >= 1024)
      throw Error('The placement library is full (1024 objects).');
    if(asset.class==='ctrl'&&project.quickForge.placements.filter(p=>p.tagClass==='ctrl'&&p.id!==old?.id).length>=100)
      throw Error('The native control-terminal limit is full (100).');
    if (old?.hmvPhysics && old.hmvPhysics !== 'normal' && !isHmvPlacementGroup(asset.class)) {
      throw Error('Set HMV physics to Normal before replacing this placement with a class unsupported by HMV.');
    }
    const placement = {
      ...placeAsset(asset, old?.position ?? point),
      ...(old
        ? {
            id: old.id,
            rotation: [...old.rotation] as Vec3,
            team: old.team,
            respawnSeconds: old.respawnSeconds,
            ...(old.hmvPhysics ? { hmvPhysics: old.hmvPhysics } : {}),
            visible: old.visible,
            locked: old.locked,
          }
        : {}),
    };
    if (old?.locked) throw Error('Unlock this model before replacing it.');
    return {
      project: {
        ...project,
        quickForge: {
          ...project.quickForge,
          placements: old
            ? project.quickForge.placements.map((p) => (p.id === old.id ? placement : p))
            : [...project.quickForge.placements, placement],
        },
      },
      selectedId: placement.id,
    };
  }
  throw Error('Open a Forge project to place this object.');
}
