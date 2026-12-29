import {prepareAssetImport} from '../nativeAssetImport';
import { readModelPackage, currentModelCopy, setModelCopy, subscribeModelCopy, type CopiedModel, modelImportHelp, modelImportScope } from '../modelImport';
import {beginProjectMutation} from '../projectMutation';
import { Star, ArrowLeftRight, Scaling, Box, Crosshair, Car, UserRound, Package, Boxes, Settings2, DoorOpen, Volume2, Music, Image, Paintbrush, FileBox, Layers } from 'lucide-react';
import tagCategories from '../assetTagGroups.json';
import { searchMapTags } from '../tagRenames';
import AssetSourceBrowser from './AssetSourceBrowser';
import LibraryAssetPreview from './LibraryAssetPreview';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { discoverAssetSources, loadAssetSource, searchAssetSourceIndexes } from '../assetSources';
import type { AssetIndexEntry, AssetSourceCandidate, AssetSourceInventory } from '../assetSources';
import { call, native } from '../api';
import type { RefObject, CSSProperties, PointerEvent, ReactNode } from 'react';
import { useMapState } from '../mapSession';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { sameKitFolder, kitActorKey, kitObjectKey, assetGroups, viewportNativeAssetMatchesType, assetSearchText, filterViewportAssets, createModelDetailHints } from '../viewportAssets';
import type { AssetSourceDocument } from '../assetSources';
import type { ViewportAsset } from '../viewportAssets';
import type { MapDocument } from '../mapDocuments';
import type { Vec3 } from '../types';
import '../viewportAssets.css';
type IndexedHit = {map: AssetSourceCandidate; tag: AssetIndexEntry};
import {readKits,type KitListing} from '../kitAssets';
const collectionKey='spark.assetCollections.v1';
type Bookmark={collection:string;identity:string;source:string;title:string;name:string};
function identity(item:ViewportAsset){
  const hash=item.kind==='model'?item.asset.sourceSha256:item.kind==='sound'?item.sourceSha256:'';
  return JSON.stringify([item.key,item.path,hash]);
}
function readBookmarks():Bookmark[]{
  try{
    const data:unknown=JSON.parse(localStorage.getItem(collectionKey)??'[]');
    if(Array.isArray(data))return data.filter(b=>b&&[b.collection,b.identity,b.source,b.title,b.name].every(v=>typeof v==='string'));
  }catch{/* Storage may be unavailable. Saving reports the error. */}
  return [];
}
const indexedHitLimit = 60;
const tagIcons=new Map<string,typeof Box>([
  ['weap',Crosshair],['vehi',Car],['bipd',UserRound],['scen',Box],['eqip',Package],['itmc',Boxes],
  ['mach',Settings2],['ctrl',DoorOpen],['snd!',Volume2],['lsnd',Music],['bitm',Image],['sbsp',Layers],
  ['mod2',Box],['mode',Box],['senv',Paintbrush],['soso',Paintbrush],
]);

export interface ViewportLibraryControls {
  documents: MapDocument[];
  onImportModel: (position?: Vec3, path?: string|CopiedModel) => Promise<string | void>;
  onImportSound: (position?: Vec3, path?: string) => Promise<boolean>;
  onReplaceTexture?: (projectId:string,placementId:string,assetId:string,file:File,selected:string[],ids?:readonly string[])=>Promise<void>;
  onReduceModel?: (projectId:string, placementId:string, assetId:string, target:number, maxError:number, signal:AbortSignal) => Promise<void>;
  onPlaceMesh: (item: ViewportAsset, position: Vec3, replaceId?: string | null) => Promise<string | void>;
  onSaveMap: (id: string) => Promise<void>;
  onOpenSourceTag: (id: string, tagId: number, expected?: import('../editor').SourceTagIdentity) => Promise<void>;
  busy: boolean;
}

export default function ViewportAssetLibrary({
  projectId,
  kitTarget,
  pendingKit,
  kitSaveBlocked,
  onSaveKit,
  actorDrops=false,
  repairProject,
  onRepairBusy,
  documents,
  openTag,
  assets,
  acceptClick,
  begin,
  activate,
  replace,
  canReplace,
  importModel,
  importSound,
  busy = false,
  importing = false,
  scenarioTools,
  materialTools,
  placementFailures,
  retryAsset,
  dismissFailure,
}: {
  projectId: string;
  kitTarget?:string|null;
  pendingKit?:string|null;
  kitSaveBlocked?:string;
  onSaveKit?:()=>Promise<void>;
  actorDrops?:boolean;
  repairProject?:import('../types').Project;
  onRepairBusy?:(busy:boolean)=>void;
  documents: AssetSourceDocument[];
  openTag: ViewportLibraryControls['onOpenSourceTag'];
  assets: ViewportAsset[];
  acceptClick: (event: {detail:number}) => boolean;
  begin: (item: {key:string;indexed?:IndexedHit}, event: PointerEvent) => void;
  activate: (item: ViewportAsset, event?: {detail: number}) => void;
  replace: (item: ViewportAsset) => void;
  canReplace: boolean|{count:number;tagClass:string};
  importModel?: (copy?:CopiedModel) => void;
  importSound?: () => void;
  busy?: boolean;
  importing?: boolean;
  scenarioTools?: ReactNode;
  materialTools?: ReactNode;
  placementFailures?: ReadonlyMap<string, import('../nativeAssetImport').FailedPlacement>;
  dismissFailure?: (key:string)=>void;
  retryAsset?: (key: string) => void;
}) {
  const packagePicker=useRef<HTMLInputElement>(null);
  const [readingPackage,setReadingPackage]=useState(false);
  const [pendingPackage,setPendingPackage]=useState<CopiedModel|null>(null);
  const [packageError,setPackageError]=useState('');
  const modelCopy=useSyncExternalStore(subscribeModelCopy,currentModelCopy);
  const [inventory, setInventory] = useState<AssetSourceInventory | null>(null), [sourceBusy, setSourceBusy] = useState(false), [sourceError, setSourceError] = useState('');
  const loading = useRef(false);
  const [repairId,setRepairId]=useState<string|null>(null);
  const [repairStatus,setRepairStatus]=useState('');
  const imports=repairProject?.nativeAssetImports;
  const selectedImport=imports?.find(b=>b.id===repairId);
  useEffect(()=>{setRepairId(null);setRepairStatus('');setPackageError('');setPendingPackage(null);},[projectId]);
  async function repair(){
    if(!repairProject||!selectedImport||!active||unavailable||loading.current)return;
    const release=beginProjectMutation(projectId);
    loading.current=true;
    onRepairBusy?.(true);
    setRepairStatus('Checking imported files…');
    try {
      const binding=await prepareAssetImport(repairProject,{...selectedImport,class:selectedImport.tagClass,path:selectedImport.tagPath});
      if(binding.id!==selectedImport.id||binding.receiptSha256!==selectedImport.receiptSha256)
        throw Error('The import changed. Reopen the map and select the asset again.');
      setRepairStatus('Verified '+binding.fileCount+' files. All dependencies are present.');
    }catch(e){setRepairStatus(String(e));}
    finally{loading.current=false;onRepairBusy?.(false);release();}
  }
  const {active} = useWorkspaceActivity();
  const [indexSearch,setIndexSearch] = useState<{key:string;maps:AssetSourceCandidate[];hits:IndexedHit[];scanning:boolean;unavailable:number}|null>(null);
  async function chooseSource(value: string, selected?:AssetIndexEntry) {
    if(value==='kits')setKind('tags');
    if (!value.startsWith('discovered:')) {setSource(value); return;}
    if (loading.current) return;
    loading.current = true; setSourceBusy(true); setSourceError('');
    try {
      const sources=await loadAssetSource(value.slice(11), open=>setSource(open.project.id));
      if(selected){
        const matches=sources.filter(source=>source.inspection?.tags.some(t=>
          t.id===selected.id&&t.class===selected.class&&t.path===selected.path));
        if(matches.length!==1)throw Error('The source changed or the tag is ambiguous. Select the loaded map and search again.');
        await openTag(matches[0].project.id,selected.id);
      }
    }
    catch (error) {setSourceError(String(error));}
    finally {loading.current = false; setSourceBusy(false);}
  }
  async function refreshSources(force=false) {
    if(!native)return;
    try{setInventory(await discoverAssetSources(force));setSourceError('');}
    catch(error){setSourceError(String(error));}
  }
  const [savingKit,setSavingKit]=useState(false);
  const [kitFailure,setKitFailure]=useState<{folder:string;message:string}|null>(null);
  const kitSaveError=kitFailure?.folder===pendingKit?kitFailure?.message:undefined;
  const saving=useRef(false);
  const unavailable = busy || sourceBusy || savingKit;
  const cannotSaveKit = !active || unavailable || importing || !!kitSaveBlocked || !onSaveKit;
  useEffect(()=>setKitFailure(null),[projectId,pendingKit]);
  async function saveKit() {
    if(!pendingKit||!onSaveKit||cannotSaveKit||saving.current||loading.current)return;
    saving.current=true;
    setSavingKit(true);
    setKitFailure(null);
    try {
      // The saved document drives the existing kit scan. A later folder edit
      // must remain pending even when this particular save succeeds.
      await onSaveKit();
    } catch(error) {
      setKitFailure({folder:pendingKit,message:'Could not save this map. Check the build folder and try again. '+String(error)});
    } finally {
      saving.current=false;
      setSavingKit(false);
    }
  }
  const [query, setQuery] = useMapState(projectId, 'viewport.library.query', ''),
    [source, setSource] = useMapState(projectId, 'viewport.library.source', 'all'),
    [kind, setKind] = useMapState(projectId, 'viewport.library.kind', 'all');
  const [bookmarks,setBookmarks]=useState(readBookmarks);
  const [editing,setEditing]=useState<ViewportAsset|null>(null);
  const [group,setGroup]=useState('Favorites');
  const collections=useMemo(()=>Array.from(new Set(bookmarks.map(b=>b.collection))),[bookmarks]);
  useEffect(()=>{if(kind.startsWith('collection:')&&!collections.includes(kind.slice(11)))setKind('all');},[kind,collections,setKind]);
  const collection=kind.startsWith('collection:')?kind.slice(11):'';
  const pinned=useMemo(()=>new Set(bookmarks.filter(b=>!collection||b.collection===collection).map(b=>b.identity)),[bookmarks,collection]);
  useEffect(()=>{
    const reload=()=>setBookmarks(readBookmarks());
    window.addEventListener('storage',reload);
    window.addEventListener(collectionKey,reload);
    return ()=>{window.removeEventListener('storage',reload);window.removeEventListener(collectionKey,reload);};
  },[]);
  function updateBookmarks(entry:Bookmark,remove:boolean){
    const rest=readBookmarks().filter(b=>b.identity!==entry.identity||b.collection!==entry.collection);
    if(!remove)rest.push(entry);
    try{
      localStorage.setItem(collectionKey,JSON.stringify(rest));
      window.dispatchEvent(new Event(collectionKey));
      if(collection&&!rest.some(b=>b.collection===collection))setKind('all');
      setEditing(null);
    }catch{setSourceError('Cannot save this collection. Check available local storage.');}
  }
  const category=Object.hasOwn(tagCategories,kind)?tagCategories[kind as keyof typeof tagCategories]:undefined;
  const kitMode=source==='kits';
  const [showKitTools,setShowKitTools]=useState(false);
  const tagMode=kind==='tags'||!!category||kitMode;
  const [loadedKits,setKits]=useState<KitListing[]|null>(null);
  const kits=pendingKit?null:loadedKits;
  const [onlyBuildFolder,setOnlyBuildFolder]=useState(false);
  const hasBuildFolder=kits?.some(([root])=>sameKitFolder(kitTarget,root));
  const filterKits=!!hasBuildFolder && onlyBuildFolder;
  const [rescan,setRescan]=useState(0);
  useEffect(()=>{
    if(pendingKit){setKits(null);return;}
    if(!active||!kitMode)return;
    let current=true;
    setKits(null);
    setSourceError('');
    readKits(projectId,kitTarget).then(rows=>{if(current)setKits(rows);},error=>{
      if(current){setSourceError(String(error));setKits([]);}
    });
    return ()=>{current=false;};
  },[active,kitMode,rescan,projectId,kitTarget,pendingKit]);
  const [storedPreviewSize, setPreviewSize] = useMapState(projectId, 'viewport.library.previewSize', 0);
  const [autoSize,setAutoSize] = useState(96);
  const shelf=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const drawer=shelf.current?.closest('.gs-page-viewport');
    if(storedPreviewSize || !drawer)return;
    // Leave room for search, the name under each preview and the page controls.
    // Do not write a temporary fit into the creator's saved zoom preference.
    const resize=new ResizeObserver(([entry])=>{
      const {height,width}=entry.contentRect;
      if(!height||!width)return;
      const fit=Math.floor((height-96)/8)*8;
      setAutoSize(width<620?96:Math.max(48,Math.min(96,fit)));
    });
    resize.observe(drawer);
    return ()=>resize.disconnect();
  },[storedPreviewSize]);
  const previewSize = Math.min(160, Math.max(48, storedPreviewSize || autoSize));
  const ordered = useMemo(()=>documents.slice().sort((a,b)=>Number(b.history.current?.id===projectId)-Number(a.history.current?.id===projectId)),[documents,projectId]);
  const sources = useMemo(()=>ordered.flatMap(doc=>{
    const p=doc.history.current;
    return p && (doc.inspection || p.assets.length) ? [[p.id,p.title+' · '+(p.source?.engine??'Workshop source')] as const] : [];
  }),[ordered]);
  const activeSource = kitMode?'kits':sources.some(([id])=>id===source)?source:'all';
  // A scene edit replaces document objects without changing the set of
  // installed maps. Keep a completed index search across those edits.
  const unresolved=useMemo(()=>{
    if(!collection)return [];
    const live=new Set(assets.map(identity));
    return bookmarks.filter(b=>b.collection===collection&&!live.has(b.identity));
  },[collection,bookmarks,assets]);
  const loadedIds=JSON.stringify(sources.map(([id])=>id).sort());
  const availableMaps=useMemo(()=>{
    const grouped=new Map<string,AssetSourceCandidate[]>();
    const ids=new Set<string>(JSON.parse(loadedIds));
    for(const map of inventory?.maps??[]){
      if(map.projectId&&ids.has(map.projectId))continue;
      const group=grouped.get(map.location)??[];
      group.push(map);grouped.set(map.location,group);
    }
    return grouped;
  },[inventory,loadedIds]);
  const [location,setLocation]=useState('');
  const scope=availableMaps.has(location)?location:'';
  const searchableMaps=useMemo(()=>{
    const groups=(scope?[availableMaps.get(scope)!]:[...availableMaps.values()]).map(maps=>maps.filter(map=>!map.archive));
    groups.sort((a,b)=>Number(!!b[0]?.projectId)-Number(!!a[0]?.projectId));
    // Give each connected runtime a turn before scanning its next map.
    return groups.flatMap(maps=>maps.map((map,index)=>({map,index})))
      .sort((a,b)=>a.index-b.index).map(row=>row.map);
  },[availableMaps,scope]);
  const term=assetSearchText(query.trim());
  const tooLong=useMemo(()=>new TextEncoder().encode(term).length>240,[term]);
  const [indexPage,setIndexPage]=useState(0);
  const [assetPage,setAssetPage]=useState(0);
  useEffect(()=>{setIndexPage(0);setAssetPage(0);},[term,kind,activeSource,projectId,inventory,scope]);
  // Reuse normalized paths while typing. Only materialize the visible page below.
  const kitCatalog=useMemo(()=>kitMode&&kits?kits.map(([root,listing])=>({
    root, tags:listing.tags, search:listing.tags.map(([id,path])=>id.toLowerCase()+'\0'+assetSearchText(path))
  })):[],[kits,kitMode]);
  const kitRows=useMemo(()=>kitCatalog.filter(({root})=>!filterKits||sameKitFolder(kitTarget,root)).map(({root,tags,search})=>({
    root, tags:!term&&kind==='tags'?tags:tags.filter(([id],i)=>{
      if(term&&!search[i].includes(term))return false;
      if(category)return category.classes.includes(id);
      if(kind==='tags')return true;
      const object=Object.hasOwn(assetGroups,id);
      if(kind==='all')return object||id==='snd!'||id==='lsnd';
      return kind==='models'?object:viewportNativeAssetMatchesType(id,kind);
    })
  })),[kitCatalog,term,category,kind,filterKits,kitTarget]);
  const indexKey=!collection&&activeSource==='all'&&!tooLong?JSON.stringify([term,kind,indexPage]):'';
  useEffect(()=>{
    if(!active||!indexKey||!searchableMaps.length)return;
    // A parked panel keeps its completed page. A new inventory, query or
    // pending scan still fetches through the native revision checks.
    if(indexSearch?.key===indexKey&&indexSearch.maps===searchableMaps&&!indexSearch.scanning&&!indexSearch.unavailable)return;
    let current=true;
    const byId=new Map(searchableMaps.map(map=>[map.id,map]));
    const ids=[...byId.keys()];
    let delay=400;
    let timer=window.setTimeout(poll,140);
    async function poll() {
      try {
        const result=await searchAssetSourceIndexes(ids,term,kind,indexPage*indexedHitLimit);
        if(!current)return;
        const hits=result.hits.flatMap(({sourceId,tag})=>{
          const map=byId.get(sourceId);
          return map?[{map,tag}]:[];
        });
        const scanning=result.remaining>0;
        setIndexSearch({key:indexKey,maps:searchableMaps,hits,scanning,unavailable:result.unavailable});
        if(scanning){
          // A full browse page already gives the creator something to use.
          // Yield to material loading while background indexing catches up.
          if(!term&&hits.length>=indexedHitLimit)delay=Math.min(3200,delay*2);
          else delay=400;
          timer=window.setTimeout(poll,delay);
        }
      } catch {
        if(current)setIndexSearch({key:indexKey,maps:searchableMaps,hits:[],scanning:false,unavailable:ids.length});
      }
    }
    return()=>{current=false;window.clearTimeout(timer);};
  },[active,indexKey,searchableMaps,term,kind,indexPage]);
  const indexed=indexKey&&indexSearch?.key===indexKey&&indexSearch.maps===searchableMaps?indexSearch:null;
  const searching=!!indexKey&&searchableMaps.length>0&&(!indexed||indexed.scanning);
  const shown = useMemo(()=>{
    if(tagMode)return [];
    if(activeSource!=='all'&&!assets.some(item=>item.sourceId===activeSource))return [];
    const matches=filterViewportAssets(assets,activeSource,collection?'all':kind,query);
    const rows=collection?matches.filter(item=>pinned.has(identity(item))):matches;
    if(activeSource!=='all'||rows[0]?.sourceId===projectId)return rows;
    return rows.filter(row=>row.sourceId===projectId).concat(rows.filter(row=>row.sourceId!==projectId));
  },[assets,activeSource,kind,query,projectId,collection,pinned]);
  const tagGroups=useMemo(()=>!tagMode||kitMode?[]:ordered.flatMap(doc=>{
    const project=doc.history.current;
    if(!project||!doc.inspection||(activeSource!=='all'&&project.id!==activeSource))return [];
    const {matches:tags,paths}=searchMapTags(doc.inspection.tags,term,project.tagRenames);
    return [{tags:category?tags.filter(t=>category.classes.includes(t.class)):tags,paths,id:project.id,title:project.title}];
  }),[category,ordered,activeSource,term,tagMode,kitMode]);
  const byTag = useMemo(()=>{
    const rows=new Map<string,ViewportAsset>();
    if(tagMode&&!kitMode)for(const item of assets) {
      if(item.placementIssue)continue;
      const id=item.kind==='model'?item.asset.tagId:item.kind==='sound'?item.tagId:null;
      if(id!==null)rows.set(item.sourceId+':'+id,item);
    }
    return rows;
  },[tagMode,kitMode,assets]);
  const total=kitMode?kitRows.reduce((n,g)=>n+g.tags.length,0):tagMode?tagGroups.reduce((n,g)=>n+g.tags.length,0):shown.length;
  const pageSize=150;
  const page=Math.max(0,Math.min(assetPage,Math.ceil(total/pageSize)-1));
  const kitPage=useMemo(()=>{
    let start=page*pageSize;
    return kitRows.flatMap(({tags,root})=>{
      const from=start;
      start-=tags.length;
      if(from>=tags.length||from<=-pageSize)return [];
      return tags.slice(Math.max(0,from),from+pageSize).map(([id,path])=>({id,path,root}));
    });
  },[kitRows,page]);
  const tagRows=useMemo(()=>{
    let start=page*pageSize;
    return tagGroups.flatMap(({tags,paths,id,title})=>{
      const from=start;
      start-=tags.length;
      if(from>=tags.length||from<=-pageSize)return [];
      return tags.slice(Math.max(0,from),from+pageSize).map(tag=>({tag,id,title,renamed:paths.get(tag.id)}));
    });
  },[tagGroups,page]);
  const displayed = useMemo(()=>shown.slice(page*pageSize,(page+1)*pageSize),[shown,page]);
  const sourceOptions = useMemo(()=><>
          {sources.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
          {[...availableMaps].map(([location, maps])=><optgroup key={location} label={location}>{maps.map(candidate => (
            <option key={candidate.id} value={'discovered:'+candidate.id}>{candidate.name} · {candidate.engine}</option>
          ))}</optgroup>)}
  </>,[sources,availableMaps]);
  const browser = useMemo(()=><AssetSourceBrowser summaryLabel="Browse sources" onLoaded={open=>setSource(open.project.id)} onInventory={setInventory}/>,[projectId]);
  // Keep clicks and drops tied to the latest selection without rebuilding
  // every preview on each scene edit or background search response.
  const handlers=useRef({begin,replace,activate,openTag,acceptClick});
  useLayoutEffect(()=>{handlers.current={begin,replace,activate,openTag,acceptClick};},[begin,replace,activate,openTag,acceptClick]);
  const tagButtons=useMemo(()=>tagRows.map(({tag,id,title,renamed})=>{
          const key=id+':'+tag.id, actor=actorDrops&&tag.class==='actv';
          const item=actor?{key:'actor-map:'+JSON.stringify([id,tag.id,tag.path])}:byTag.get(key),Icon=tagIcons.get(tag.class)??FileBox;
          return <button key={key} type="button" disabled={unavailable}
            title={title+' · '+(renamed?renamed+' (original: '+tag.path+')':tag.path)+' · '+tag.references.length+' direct references'+(tag.external?' · External resources':'')+(actor?' · Drag to create an AI spawner':item?' · Drag to place':' · Open tag')}
            onPointerDown={item?event=>handlers.current.begin(item,event):undefined}
            onClick={event=>{if(!item||handlers.current.acceptClick(event))void handlers.current.openTag(id,tag.id).catch(error=>setSourceError(String(error)))}}>
            <code><Icon size={13} aria-hidden="true"/>{tag.class}</code><span>{renamed??tag.path}</span><small>{title}{renamed?' · Renamed':''}</small>
          </button>;
        }),[tagRows,byTag,unavailable,actorDrops]);
  const CategoryIcon=tagIcons.get(kind)??(kind==='sounds'?Volume2:kind==='models'?Box:kind==='doors'?DoorOpen:tagMode?FileBox:Boxes);
  const edit=useMemo(()=>(item:ViewportAsset)=>{setGroup(collection||'Favorites');setEditing(item);},[collection]);
  const detailHintsFor = useMemo(createModelDetailHints, []);
  const detailHints = useMemo(()=>detailHintsFor(documents),[documents,detailHintsFor]);
  const cards=useMemo(()=>displayed.map(item=><AssetCard key={item.key} item={item} handlers={handlers}
    detailHint={item.kind==='mesh'?detailHints.get(item.key):undefined}
    block={item.placementIssue??placementFailures?.get(item.key)?.reason} unavailable={unavailable} canReplace={typeof canReplace==='boolean'?canReplace:
      item.kind==='model'&&item.asset.class===canReplace.tagClass?canReplace.count:false}
    saved={pinned.size>0&&pinned.has(identity(item))} edit={edit}/>),[displayed,detailHints,placementFailures,canReplace,unavailable,pinned,edit]);
  const sourceIssues = [...new Set(displayed.flatMap(item=>item.placementIssue?[item.placementIssue]:[]))];
  const failedItems = useMemo(()=>{
    if(!placementFailures?.size)return [];
    const failed=assets.filter(item=>placementFailures.has(item.key)).map(({key,name})=>({key,name}));
    for(const [key,{indexed}] of placementFailures)if(indexed)failed.push({key,name:indexed.tag.path});
    return failed;
  },[assets,placementFailures]);
  return (
    <div ref={shelf} className="viewport-asset-library" aria-busy={unavailable}
      style={{'--asset-preview-size': `${previewSize}px`} as CSSProperties}>
      <div className="asset-library-toolbar">
        <input aria-label="Search loaded assets" type="search" value={query}
          onChange={event => setQuery(event.target.value)} placeholder={tagMode?'Search tag paths or classes…':activeSource==='all'?'Search assets across maps…':'Search this map…'} />
        <select
          aria-label="Asset library map"
          value={activeSource}
          disabled={unavailable}
          onFocus={() => void refreshSources()}
          onChange={(event) => void chooseSource(event.target.value)}
        >
          <option value="all">All sources</option>
          {native&&<option value="kits">Editing kit tags</option>}
          {sourceOptions}
        </select>
        <CategoryIcon className="library-category-icon" size={16} aria-hidden="true"/>
        <select
          aria-label="Asset library type"
          value={kind}
          onChange={(event) => {if(event.target.value.startsWith('collection:'))setSource('all');setKind(event.target.value);}}
        >
          <option value="all">Models and sounds</option>
          {!!collections.length&&<optgroup label="My collections">{collections.map(name=><option key={name} value={'collection:'+name}>★ {name}</option>)}</optgroup>}
          <option value="tags">All map tags</option>
          {Object.entries(tagCategories).map(([key,group])=><option key={key} value={key}>{group.label}</option>)}
          <option value="itmc">Item collections</option>
          <option value="models">All models</option>
          <option value="scen">Scenery</option>
          <option value="vehi">Vehicles</option>
          <option value="weap">Weapons</option>
          <option value="eqip">Equipment</option>
          <option value="bipd">Bipeds</option>
          <option value="doors">Doors & devices</option>
          <option value="ctrl">Control terminals</option>
          <option value="sounds">Sounds</option>
        </select>

        {kitMode&&<>
          {scenarioTools&&<button type="button" aria-expanded={showKitTools}
            title="Show placement tools without leaving your kit search"
            onClick={()=>setShowKitTools(open=>!open)}>Placement tools</button>}
          {hasBuildFolder&&kits&&kits.length>1&&<button type="button" aria-pressed={filterKits}
            className={filterKits?'active':''} title="Show only files from this map’s build folder"
            onClick={()=>{setOnlyBuildFolder(!filterKits);setAssetPage(0);}}>Build folder only</button>}
          <button type="button" disabled={!kits} onClick={()=>setRescan(n=>n+1)}>Rescan kits</button>
        </>}
        {browser}
        {(importModel || importSound) && <div className="asset-library-imports" title="Build the map to include supported models. Added sounds play in the editor mix.">
          {!!imports?.length&&<button type="button" disabled={unavailable} aria-expanded={!!selectedImport}
            title="Check an imported asset and recover missing files from its original map"
            onClick={()=>{setRepairStatus('');setRepairId(selectedImport?null:imports[0].id);}}>Repair import</button>}
          {importModel && <button type="button" aria-label="Import model" disabled={unavailable} onClick={()=>importModel()}
            title={modelImportHelp+' '+modelImportScope}><Box size={15}/><span>Import model</span></button>}
          {importModel&&<>
            <input hidden key={projectId} disabled={unavailable||!active} ref={packagePicker} type="file" accept=".zip,.obj" aria-label="Choose a Spark model ZIP or OBJ"
              onChange={async event=>{
                const input=event.currentTarget,file=input.files?.[0];
                input.value='';
                if(!file)return;
                setPackageError('');setReadingPackage(true);
                try{
                  const copy=await readModelPackage(file);
                  if(input!==packagePicker.current)return;
                  if(input.disabled)throw Error('Return to the active map and retry when the Asset Library is ready.');
                  if(copy.placement)setPendingPackage(copy);else importModel(copy);
                }catch(error){if(input===packagePicker.current)setPackageError(error instanceof Error?error.message:String(error));}
                finally{setReadingPackage(false);}
              }}/>
            <button type="button" aria-label={readingPackage?'Reading Spark model':'Import Spark model'} disabled={unavailable||readingPackage||!!pendingPackage} onClick={()=>packagePicker.current?.click()}
              title="Import a Halo 2 Spark OBJ or ZIP with its texture, linked collision and optional placement">
              <Package size={15}/><span>{readingPackage?'Reading…':'Import Spark model'}</span></button>
          </>}
          {importModel&&modelCopy&&<>
            <button type="button" disabled={unavailable} title={modelCopy.name+(modelCopy.placement?.position?' · Keep source position and rotation':modelCopy.placement?' · Keep source rotation at view center':' · Place at view center')}
              onClick={()=>importModel(modelCopy)}>Place copied model</button>
            <button type="button" aria-label="Clear copied model" title="Clear copied model" onClick={()=>setModelCopy(null)}>×</button>
          </>}
          {importSound && <button type="button" aria-label="Import WAV / OGG sound" disabled={unavailable} onClick={importSound} title="Import WAV or OGG sound"><Music size={15}/><span>Import audio</span></button>}
        </div>}
        {!tagMode&&<label className="asset-preview-size" title="Preview size">
          <Scaling size={14} aria-hidden="true"/>
          <span>Preview size</span>
          <input type="range" aria-label="Preview size" min={48} max={160} step={8} value={previewSize}
            onChange={event => setPreviewSize(Number(event.target.value))} />
        </label>}
      </div>
      {selectedImport&&<div className="button-row">
        <select aria-label="Imported asset to repair" style={{minWidth:0,maxWidth:'min(100%,32rem)'}} disabled={unavailable}
          title={selectedImport.tagPath} value={selectedImport.id} onChange={e=>{setRepairId(e.target.value);setRepairStatus('');}}>
          {imports?.map(b=><option key={b.id} value={b.id}>{b.tagPath} · {b.tagClass} · {documents.find(d=>d.history.current?.id===b.sourceProjectId)?.history.current?.title??b.sourceSha256.slice(0,8)}</option>)}
        </select>
        <button type="button" disabled={unavailable} onClick={()=>void repair()}>Restore missing files</button>
        <small role="status">{repairStatus||'Uses the original map. Changed files stay untouched.'}</small>
      </div>}
      {importing && !selectedImport && <small role="status">Checking asset dependencies…</small>}
      {editing&&<form className="button-row" onSubmit={event=>{
        event.preventDefault();
        if(group.trim())updateBookmarks({collection:group.trim(),identity:identity(editing),source:editing.sourceId,title:editing.sourceTitle,name:editing.name},false);
      }}>
        <strong title={editing.path}>{editing.name} · {editing.sourceTitle}</strong>
        <input aria-label="Collection name" placeholder="Collection name" value={group} maxLength={60} onChange={e=>setGroup(e.target.value)}/>
        {!!collections.length&&<select aria-label="Use existing collection" value={collections.includes(group)?group:''} onChange={e=>setGroup(e.target.value)}>
          <option value="">New collection</option>{collections.map(name=><option key={name}>{name}</option>)}
        </select>}
        <button type="submit" disabled={!group.trim()}>Save to collection</button>
        {bookmarks.filter(b=>b.identity===identity(editing)).map(b=><button type="button" key={b.collection} onClick={()=>updateBookmarks(b,true)}>Remove from {b.collection}</button>)}
        <button type="button" onClick={()=>setEditing(null)}>Cancel</button>
      </form>}
      {unresolved.map(b=><div className="button-row" key={b.identity}>
        <small>{b.name} · {b.title}</small>
        {sources.some(([id])=>id===b.source)?<small>Asset changed or missing. Find it again to update this collection.</small>:inventory?.maps.some(m=>m.projectId===b.source)?<button disabled={unavailable} onClick={()=>void chooseSource('discovered:saved:'+b.source)}>Load {b.title}</button>:<small>Open the original source map to use this asset.</small>}
        <button onClick={()=>updateBookmarks(b,true)}>Remove from collection</button>
      </div>)}
      {sourceBusy && <small role="status">Reading source assets…</small>}
      {pendingPackage?.placement&&importModel&&<div className="button-row" role="group" aria-label="Place Spark model">
        <small>{pendingPackage.name} · Choose where to place this model</small>
        <button disabled={unavailable} onClick={()=>{importModel({...pendingPackage,placement:undefined});setPendingPackage(null);}}>View center</button>
        <button disabled={unavailable} onClick={()=>{importModel({...pendingPackage,placement:{rotation:pendingPackage.placement!.rotation}});setPendingPackage(null);}}>View center with saved rotation</button>
        {pendingPackage.placement.position&&<button disabled={unavailable||pendingPackage.placement.position.some(n=>Math.abs(n)>2048)}
          title="For aligned maps only. CE positions must be within ±2,048 world units."
          onClick={()=>{importModel(pendingPackage);setPendingPackage(null);}}>Saved position and rotation ({pendingPackage.placement.position.map(n=>n.toFixed(2)).join(', ')})</button>}
        <button onClick={()=>setPendingPackage(null)}>Cancel</button>
      </div>}
      {packageError&&<small role="alert">{packageError}</small>}
      {sourceError && <small role="alert">{sourceError}</small>}
      {activeSource==='all'&&tooLong&&searchableMaps.length>0&&<small role="status">Searching loaded maps only. Shorten the path to 240 UTF-8 bytes to include unopened maps.</small>}
      {materialTools}
      {actorDrops&&(kind==='actors'||(kitMode&&kitPage.some(row=>row.id==='actv')))&&<small>Drag an actor variant (actv) onto the floor to create an AI spawner. Select it to edit the squad.</small>}
      {kind==='doors'&&<p className="subtle">Drag a door preview onto the map, then drop a Trigger volume nearby. Select either to connect an action in the Inspector.</p>}
      {sourceIssues.map(issue=><small className="asset-placement-unavailable" key={issue}>{issue}</small>)}
      {failedItems.map(item=><div className="asset-placement-unavailable" role="status" key={item.key}>
        <small><strong>{item.name}</strong> · {placementFailures?.get(item.key)?.reason}</small>
        <button type="button" disabled={unavailable} onClick={()=>retryAsset?.(item.key)} aria-label={placementFailures?.get(item.key)?.repairMelee?undefined:`Retry placing ${item.name}`}>
          {placementFailures?.get(item.key)?.repairMelee?'Import with repaired melee sound':'Retry'}
        </button>
        <button type="button" disabled={unavailable} onClick={()=>dismissFailure?.(item.key)} aria-label={`Dismiss failed placement of ${item.name}`}>Dismiss</button>
      </div>)}
      <div className="asset-results" data-cards={!tagMode&&!!total||undefined}>
        {(!kitMode||showKitTools)&&scenarioTools&&<div className="asset-shapes">{scenarioTools}</div>}
        {!!indexKey&&searchableMaps.length>0 && <section className="indexed-asset-results" data-browsing={!term||undefined} data-icon-grid={!total||undefined} aria-label="Assets in other maps" title="Drag to place or click to load the source map">
          <header className="asset-result-pages">
            <small role="status">{searching?'Searching other maps…':term?'Other matches':'Other maps'} · {searchableMaps.length}</small>
            <select aria-label="Browse indexed maps by location" value={scope} onChange={e=>setLocation(e.target.value)}>
              <option value="">All locations</option>
              {[...availableMaps].filter(([,maps])=>maps.some(map=>!map.archive)).map(([name])=><option key={name} value={name}>{name}</option>)}
            </select>
            <small className={indexed?.hits.length?"asset-index-hint":undefined}>{!searching&&!indexed?.hits.length?(indexed?.unavailable?'Incomplete search':'No matching assets in these maps'):tagMode?'Drag objects or sounds · Click other tags to edit':'Drag to place · Click for map previews'}</small>
            {(indexPage>0||(indexed?.hits.length??0)>indexedHitLimit)&&<span className="asset-result-nav">
              <button disabled={!indexPage} onClick={()=>setIndexPage(indexPage-1)}>Previous</button>
              <small>Page {indexPage+1}</small>
              <button disabled={searching||(indexed?.hits.length??0)<=indexedHitLimit} onClick={()=>setIndexPage(indexPage+1)}>Next</button>
            </span>}
          </header>
          <div key={indexKey}>
            {indexed?.hits.slice(0,indexedHitLimit).map(({map,tag})=>{
              const name=tag.path.split(/[\\/]/).at(-1)??tag.path;
              const Icon=tagIcons.get(tag.class)??FileBox;
              const actor=actorDrops&&tag.class==='actv';
              const placeable=actor||Object.hasOwn(assetGroups,tag.class)||tag.class==='snd!'||tag.class==='lsnd';
              return <button type="button" key={map.id+':'+tag.id} disabled={unavailable}
                onPointerDown={placeable?event=>begin({key:'indexed:'+map.id+':'+tag.id,indexed:{map,tag}},event):undefined}
                onClick={event=>{if(!placeable||acceptClick(event))void chooseSource('discovered:'+map.id,placeable?undefined:tag)}}
                title={tag.path+' · '+tag.class+' · '+map.name+' · '+map.location+(actor?' · Drag to create an AI spawner':placeable?' · Drag to place or click to load map previews':' · Open in Tag editor')} aria-label={`Load ${name} from ${map.name} · ${map.location}`}>
                <Icon aria-hidden="true" size={16}/><strong>{tagMode?tag.class+' · ':''}{name}</strong><small>{map.name} · {map.location}</small>
              </button>;
            })}
          </div>
          {!!indexed?.unavailable && !searching && <small role="status">
            {indexed.unavailable} {indexed.unavailable===1?'map unavailable':'maps unavailable'}. Open a map directly or{' '}
            <button type="button" disabled={unavailable} onClick={()=>void refreshSources(true)}>Retry search</button>
          </small>}
        </section>}
        {(!!total||tagMode)&&<div className="loaded-asset-results">
          {total>pageSize&&<header className="asset-result-pages">
            <small>{kitMode?'Kit tags':tagMode?'Map tags':'Loaded assets'} {page*pageSize+1}–{Math.min(total,(page+1)*pageSize)} of {total}</small>
            <button disabled={!page} onClick={()=>setAssetPage(page-1)}>Previous assets</button>
            <button disabled={(page+1)*pageSize>=total} onClick={()=>setAssetPage(page+1)}>Next assets</button>
          </header>}
          {kitMode&&<section className="library-tag-results" aria-label="Editing kit files">
            {pendingKit?<div className="button-row" style={{gridColumn:'1/-1'}}>
              <button type="button" className="small-button" style={{display:'inline-flex'}}
                disabled={cannotSaveKit} onClick={()=>void saveKit()}>
                {savingKit?'Saving…':'Save & load'}
              </button>
              <div role={kitSaveError?'alert':'status'} style={{overflowWrap:'anywhere'}}>
                {kitSaveError||(savingKit?'Saving the map before loading tags…':kitSaveBlocked||'Save all map changes to load tags from this folder.')}
                <div>{pendingKit}</div>
              </div>
            </div>:<small>{!kits?'Reading editing kit folders…':!kits.length?'Connect an editing kit and its tags folder in Settings.':total+' files · Click to find in maps. '+(kitTarget?'Drag objects from the build folder to place.':'To place objects, open a Workshop project and set its build tags folder.')}</small>}
            {kitTarget&&kits&&!hasBuildFolder&&<small>Build folder missing. Save the tags folder in Build &amp; playtest, then rescan kits.</small>}
            {kits?.filter(([root])=>!filterKits||sameKitFolder(kitTarget,root)).map(([root,listing])=><small key={root} title={root}>{sameKitFolder(kitTarget,root)&&<strong>Build folder · </strong>}{root} · {listing.tags.length} tags
              {listing.skipped>0?' · Some files or folders could not be read. Check the tags folder in Settings.':''}
              {listing.truncated?' · Scan limit reached. Choose a smaller tags folder.':''}</small>)}
            {kitPage.map(({root,id,path})=>{
              const Icon=tagIcons.get(id)??FileBox;
              const actor=actorDrops?kitActorKey(kitTarget,root,id,path):undefined;
              const key=actor??kitObjectKey(kitTarget,root,id,path);
              return <button key={JSON.stringify([root,id,path])} title={root+' / '+path+(key?' · Drag to place a reference or click to find in maps':' · Find in maps')}
                disabled={unavailable} onPointerDown={key?event=>begin({key},event):undefined} onClick={event=>{
                if(key&&!acceptClick(event))return;
                setQuery(path.slice(0,path.lastIndexOf('.')));setKind('tags');setSource('all');setLocation('');
              }}><code><Icon aria-hidden="true" size={13}/>{id}</code><span>{path}</span><small>{actor?'Drag to spawn':key?'Drag to place':'Find in maps'}</small></button>;
            })}
          </section>}
          {tagMode&&!kitMode&&<section className="library-tag-results" aria-label="Loaded map tags">
            <small>{total} tags · Drag objects or sounds · Click to edit the source.</small>
            {tagButtons}
          </section>}
          {!tagMode&&<div className="asset-card-window">
            <div className="viewport-asset-list" key={page}>{cards}</div>
          </div>}
        </div>}
      </div>
      {!kitMode&&!total&&!indexed?.hits.length&&!searching&&!sourceBusy&&<div className="button-row">
        {!indexed?.unavailable&&<small role="status">{kind==='doors'?'No doors in the loaded sources. Use Browse sources to load assets from a campaign map such as a10.':
          term?'No matching assets. Try another name, category or map.':activeSource!=='all'?'No assets in this category for the selected map.':'Use Browse sources to open a map or choose a different category.'}</small>}
        {(term||scope||activeSource!=='all'||kind!=='all'||indexPage>0)&&<button type="button"
          onClick={()=>{setQuery('');setKind('all');setSource('all');setLocation('');setIndexPage(0);setAssetPage(0);}}>
          Clear asset filters
        </button>}
      </div>}


    </div>
  );
}

type CardActions=Pick<Parameters<typeof ViewportAssetLibrary>[0],'begin'|'replace'|'activate'>;
const AssetCard=memo(function AssetCard({item,handlers,block,unavailable,canReplace,saved,edit,detailHint}:{
  item:ViewportAsset;handlers:RefObject<CardActions>;block?:string|null;unavailable:boolean;
  detailHint?:string;
  canReplace:boolean|number;saved:boolean;edit:(item:ViewportAsset)=>void;
}){
  const Icon=detailHint?Layers:item.kind==='model'?tagIcons.get(item.asset.class)??Box:item.kind==='mesh'?Box:Volume2;
  const disabled = unavailable || !!block;
  const description=[item.name,detailHint??item.path,[item.sourceTitle,item.sourceEdition].filter(Boolean).join(' \u00b7 ')].join('\n');
  return (
    <article>
      <div
        className="asset-preview-drag"
        aria-disabled={disabled}
        title={[description,block??(disabled?'':'Drag into the viewport')].filter(Boolean).join('\n')}
        onDragStart={event => event.preventDefault()}
        onPointerDownCapture={event => {
          if (!disabled && !(event.target as HTMLElement).closest('button,input,select,textarea,a')) {
            event.preventDefault();
            handlers.current.begin(item, event);
          }
        }}
      >
        <LibraryAssetPreview item={item} />
        <button type="button" className="asset-bookmark" aria-label={'Collections for '+item.name+' from '+item.sourceTitle}
          data-saved={saved||undefined} title={'Manage collections · '+description}
          onClick={()=>{edit(item);}}>
          <Star size={14} fill={saved?'currentColor':'none'}/>
        </button>
        {canReplace && (item.kind === 'model' || item.kind === 'mesh') && (
          <button
            type="button"
            className="asset-preview-replace"
            disabled={disabled}
            onClick={() => handlers.current.replace(item)}
            aria-label={typeof canReplace==='number'?'Replace '+canReplace+' selected objects with '+item.name:'Replace selected with '+item.name}
            title={typeof canReplace==='number'?'Replace '+canReplace+' selected objects with '+item.name:'Replace selection with '+item.name}
          >
            <ArrowLeftRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <button
        type="button"
        className="viewport-asset-source"
        disabled={disabled}
        onPointerDown={(event) => handlers.current.begin(item, event)}
        onClick={(event) => handlers.current.activate(item, event)}
        title={description}
        aria-description={detailHint}
        aria-label={'Add '+item.name+' at view'}
      >
        <Icon size={15} aria-hidden="true"/><strong>{item.name}</strong>
      </button>
    </article>
  );
});
