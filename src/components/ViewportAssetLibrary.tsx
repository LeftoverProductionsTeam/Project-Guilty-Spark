import { ArrowLeftRight, Scaling, Box, Crosshair, Car, UserRound, Package, Boxes, Settings2, DoorOpen, Volume2, Music, Image, Paintbrush, FileBox, Layers } from 'lucide-react';
import { searchMapTags } from '../tagRenames';
import AssetSourceBrowser from './AssetSourceBrowser';
import LibraryAssetPreview from './LibraryAssetPreview';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { discoverAssetSources, loadAssetSource, searchAssetSourceIndexes } from '../assetSources';
import type { AssetIndexEntry, AssetSourceCandidate, AssetSourceInventory } from '../assetSources';
import { native } from '../api';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useMapState } from '../mapSession';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { assetGroups, assetSearchText, filterViewportAssets } from '../viewportAssets';
import type { AssetSourceDocument } from '../assetSources';
import type { ViewportAsset } from '../viewportAssets';
import type { MapDocument } from '../mapDocuments';
import type { Vec3 } from '../types';
import '../viewportAssets.css';
type IndexedHit = {map: AssetSourceCandidate; tag: AssetIndexEntry};
const indexedHitLimit = 60;
const tagIcons=new Map<string,typeof Box>([
  ['weap',Crosshair],['vehi',Car],['bipd',UserRound],['scen',Box],['eqip',Package],['itmc',Boxes],
  ['mach',Settings2],['ctrl',DoorOpen],['snd!',Volume2],['lsnd',Music],['bitm',Image],['sbsp',Layers],
  ['mod2',Box],['mode',Box],['senv',Paintbrush],['soso',Paintbrush],
]);

export interface ViewportLibraryControls {
  documents: MapDocument[];
  onImportModel: (position?: Vec3, path?: string) => Promise<void>;
  onImportSound: (position?: Vec3, path?: string) => Promise<boolean>;
  onPlaceMesh: (item: ViewportAsset, position: Vec3, replaceId?: string | null) => Promise<void>;
  onSaveMap: (id: string) => Promise<void>;
  onOpenSourceTag: (id: string, tagId: number) => Promise<void>;
  busy: boolean;
}

export default function ViewportAssetLibrary({
  projectId,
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
  documents: AssetSourceDocument[];
  openTag: ViewportLibraryControls['onOpenSourceTag'];
  assets: ViewportAsset[];
  acceptClick: (event: {detail:number}) => boolean;
  begin: (item: {key:string;indexed?:IndexedHit}, event: PointerEvent) => void;
  activate: (item: ViewportAsset, event?: {detail: number}) => void;
  replace: (item: ViewportAsset) => void;
  canReplace: boolean;
  importModel?: () => void;
  importSound?: () => void;
  busy?: boolean;
  importing?: boolean;
  scenarioTools?: ReactNode;
  materialTools?: ReactNode;
  placementFailures?: ReadonlyMap<string, import('../nativeAssetImport').FailedPlacement>;
  dismissFailure?: (key:string)=>void;
  retryAsset?: (key: string) => void;
}) {
  const [inventory, setInventory] = useState<AssetSourceInventory | null>(null), [sourceBusy, setSourceBusy] = useState(false), [sourceError, setSourceError] = useState('');
  const loading = useRef(false);
  const {active} = useWorkspaceActivity();
  const [indexSearch,setIndexSearch] = useState<{key:string;maps:AssetSourceCandidate[];hits:IndexedHit[];scanning:boolean;unavailable:number}|null>(null);
  async function chooseSource(value: string) {
    if (!value.startsWith('discovered:')) {setSource(value); return;}
    if (loading.current) return;
    loading.current = true; setSourceBusy(true); setSourceError('');
    try {
      await loadAssetSource(value.slice(11), open=>setSource(open.project.id));
    }
    catch (error) {setSourceError(String(error));}
    finally {loading.current = false; setSourceBusy(false);}
  }
  async function refreshSources(force=false) {
    if(!native)return;
    try{setInventory(await discoverAssetSources(force));setSourceError('');}
    catch(error){setSourceError(String(error));}
  }
  const unavailable = busy || sourceBusy;
  const [query, setQuery] = useMapState(projectId, 'viewport.library.query', ''),
    [source, setSource] = useMapState(projectId, 'viewport.library.source', 'all'),
    [kind, setKind] = useMapState(projectId, 'viewport.library.kind', 'all');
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
  const activeSource = sources.some(([id])=>id===source)?source:'all';
  // A scene edit replaces document objects without changing the set of
  // installed maps. Keep a completed index search across those edits.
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
  const indexKey=activeSource==='all'&&!tooLong?JSON.stringify([term,kind,indexPage]):'';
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
    if(kind==='tags')return [];
    if(activeSource!=='all'&&!assets.some(item=>item.sourceId===activeSource))return [];
    const rows=filterViewportAssets(assets,activeSource,kind,query);
    if(activeSource!=='all'||rows[0]?.sourceId===projectId)return rows;
    return rows.filter(row=>row.sourceId===projectId).concat(rows.filter(row=>row.sourceId!==projectId));
  },[assets,activeSource,kind,query,projectId]);
  const tagGroups=useMemo(()=>kind!=='tags'?[]:ordered.flatMap(doc=>{
    const project=doc.history.current;
    if(!project||!doc.inspection||(activeSource!=='all'&&project.id!==activeSource))return [];
    const {matches:tags,paths}=searchMapTags(doc.inspection.tags,term,project.tagRenames);
    return [{tags,paths,id:project.id,title:project.title}];
  }),[kind,ordered,activeSource,term]);
  const byTag = useMemo(()=>{
    const rows=new Map<string,ViewportAsset>();
    if(kind==='tags')for(const item of assets) {
      if(item.placementIssue)continue;
      const id=item.kind==='model'?item.asset.tagId:item.kind==='sound'?item.tagId:null;
      if(id!==null)rows.set(item.sourceId+':'+id,item);
    }
    return rows;
  },[kind,assets]);
  const total=kind==='tags'?tagGroups.reduce((n,g)=>n+g.tags.length,0):shown.length;
  const pageSize=150;
  const page=Math.max(0,Math.min(assetPage,Math.ceil(total/pageSize)-1));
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
          const key=id+':'+tag.id, item=byTag.get(key),Icon=tagIcons.get(tag.class)??FileBox;
          return <button key={key} type="button" disabled={unavailable}
            title={title+' · '+(renamed?renamed+' (original: '+tag.path+')':tag.path)+(item?' · Drag to place':' · Open tag')}
            onPointerDown={item?event=>handlers.current.begin(item,event):undefined}
            onClick={event=>{if(!item||handlers.current.acceptClick(event))void handlers.current.openTag(id,tag.id).catch(error=>setSourceError(String(error)))}}>
            <code><Icon size={13} aria-hidden="true"/>{tag.class}</code><span>{renamed??tag.path}</span><small>{title}{renamed?' · Renamed':''}</small>
          </button>;
        }),[tagRows,byTag,unavailable]);
  const CategoryIcon=tagIcons.get(kind)??(kind==='sounds'?Volume2:kind==='models'?Box:kind==='doors'?DoorOpen:kind==='tags'?FileBox:Boxes);
  const cards=useMemo(()=>displayed.map((item) => {
          const Icon=item.kind==='model'?tagIcons.get(item.asset.class)??Box:item.kind==='mesh'?Box:Volume2;
          const block = item.placementIssue ?? placementFailures?.get(item.key)?.reason;
          const disabled = unavailable || !!block;
          const description=[item.name,item.path,[item.sourceTitle,item.sourceEdition].filter(Boolean).join(' \u00b7 ')].join('\n');
          return (
            <article key={item.key}>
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
                {canReplace && (item.kind === 'model' || item.kind === 'mesh') && (
                  <button
                    type="button"
                    className="asset-preview-replace"
                    disabled={disabled}
                    onClick={() => handlers.current.replace(item)}
                    aria-label={'Replace selected with '+item.name}
                    title={'Replace selection with '+item.name}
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
                aria-label={'Add '+item.name+' at view'}
              >
                <Icon size={15} aria-hidden="true"/><strong>{item.name}</strong>
              </button>
            </article>
          );
        }), [displayed,placementFailures,canReplace,unavailable]);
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
          onChange={event => setQuery(event.target.value)} placeholder={kind==='tags'?'Search tag paths or classes…':activeSource==='all'?'Search assets across maps…':'Search this map…'} />
        <select
          aria-label="Asset library map"
          value={activeSource}
          disabled={unavailable}
          onFocus={() => void refreshSources()}
          onChange={(event) => void chooseSource(event.target.value)}
        >
          <option value="all">All sources</option>
          {sourceOptions}
        </select>
        <CategoryIcon className="library-category-icon" size={16} aria-hidden="true"/>
        <select
          aria-label="Asset library type"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <option value="all">Models and sounds</option>
          <option value="tags">All map tags</option>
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

        {browser}
        {(importModel || importSound) && <div className="asset-library-imports" title="Build the map to include supported models. Added sounds play in the editor mix.">
          {importModel && <button type="button" aria-label="Import OBJ model" disabled={unavailable} onClick={importModel} title="Import OBJ model"><Box size={15}/><span>Import OBJ</span></button>}
          {importSound && <button type="button" aria-label="Import WAV / OGG sound" disabled={unavailable} onClick={importSound} title="Import WAV or OGG sound"><Music size={15}/><span>Import audio</span></button>}
        </div>}
        {kind!=='tags'&&<label className="asset-preview-size" title="Preview size">
          <Scaling size={14} aria-hidden="true"/>
          <span>Preview size</span>
          <input type="range" aria-label="Preview size" min={48} max={160} step={8} value={previewSize}
            onChange={event => setPreviewSize(Number(event.target.value))} />
        </label>}
      </div>
      {importing && <small role="status">Checking asset dependencies…</small>}
      {sourceBusy && <small role="status">Reading source assets…</small>}
      {sourceError && <small role="alert">{sourceError}</small>}
      {activeSource==='all'&&tooLong&&searchableMaps.length>0&&<small role="status">Searching loaded maps only. Shorten the path to 240 UTF-8 bytes to include unopened maps.</small>}
      {materialTools}
      {kind==='doors'&&<p className="subtle">Drag a door preview onto the map, then drop a Trigger volume nearby. Select either to connect an action in the Inspector.</p>}
      {sourceIssues.map(issue=><small className="asset-placement-unavailable" key={issue}>{issue}</small>)}
      {failedItems.map(item=><div className="asset-placement-unavailable" role="status" key={item.key}>
        <small><strong>{item.name}</strong> · {placementFailures?.get(item.key)?.reason}</small>
        <button type="button" disabled={unavailable} onClick={()=>retryAsset?.(item.key)} aria-label={placementFailures?.get(item.key)?.repairMelee?undefined:`Retry placing ${item.name}`}>
          {placementFailures?.get(item.key)?.repairMelee?'Import with repaired melee sound':'Retry'}
        </button>
        <button type="button" disabled={unavailable} onClick={()=>dismissFailure?.(item.key)} aria-label={`Dismiss failed placement of ${item.name}`}>Dismiss</button>
      </div>)}
      <div className="asset-results" data-cards={kind!=='tags'&&!!total||undefined}>
        {scenarioTools&&<div className="asset-shapes">{scenarioTools}</div>}
        {!!indexKey&&searchableMaps.length>0 && <section className="indexed-asset-results" data-browsing={!term||undefined} data-icon-grid={!total||undefined} aria-label="Assets in other maps" title="Drag to place or click to load the source map">
          <header className="asset-result-pages">
            <small role="status">{searching?'Searching other maps…':term?'Other matches':'Other maps'} · {searchableMaps.length}</small>
            <select aria-label="Browse indexed maps by location" value={scope} onChange={e=>setLocation(e.target.value)}>
              <option value="">All locations</option>
              {[...availableMaps].filter(([,maps])=>maps.some(map=>!map.archive)).map(([name])=><option key={name} value={name}>{name}</option>)}
            </select>
            <small className={indexed?.hits.length?"asset-index-hint":undefined}>{!searching&&!indexed?.hits.length?(indexed?.unavailable?'Incomplete search':'No matching assets in these maps'):kind==='tags'?'Drag objects or sounds · Click to load map':'Drag to place · Click for map previews'}</small>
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
              const placeable=Object.hasOwn(assetGroups,tag.class)||tag.class==='snd!'||tag.class==='lsnd';
              return <button type="button" key={map.id+':'+tag.id} disabled={unavailable}
                onPointerDown={placeable?event=>begin({key:'indexed:'+map.id+':'+tag.id,indexed:{map,tag}},event):undefined}
                onClick={event=>{if(!placeable||acceptClick(event))void chooseSource('discovered:'+map.id)}}
                title={tag.path+' · '+tag.class+' · '+map.name+' · '+map.location+(placeable?' · Drag to place or click to load map previews':' · Click to load the source map')} aria-label={`Load ${name} from ${map.name} · ${map.location}`}>
                <Icon aria-hidden="true" size={16}/><strong>{kind==='tags'?tag.class+' · ':''}{name}</strong><small>{map.name} · {map.location}</small>
              </button>;
            })}
          </div>
          {!!indexed?.unavailable && !searching && <small role="status">
            {indexed.unavailable} {indexed.unavailable===1?'map unavailable':'maps unavailable'}. Open a map directly or{' '}
            <button type="button" disabled={unavailable} onClick={()=>void refreshSources(true)}>Retry search</button>
          </small>}
        </section>}
        {(!!total||kind==='tags')&&<div className="loaded-asset-results">
          {total>pageSize&&<header className="asset-result-pages">
            <small>{kind==='tags'?'Map tags':'Loaded assets'} {page*pageSize+1}–{Math.min(total,(page+1)*pageSize)} of {total}</small>
            <button disabled={!page} onClick={()=>setAssetPage(page-1)}>Previous assets</button>
            <button disabled={(page+1)*pageSize>=total} onClick={()=>setAssetPage(page+1)}>Next assets</button>
          </header>}
          {kind==='tags'&&<section className="library-tag-results" aria-label="Loaded map tags">
            <small>{total} tags · Drag objects or sounds · Click to edit the source.</small>
            {tagButtons}
          </section>}
          {kind!=='tags'&&<div className="asset-card-window">
            <div className="viewport-asset-list" key={page}>{cards}</div>
          </div>}
        </div>}
      </div>
      {!total&&!indexed?.hits.length&&!searching&&!sourceBusy&&<div className="button-row">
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
