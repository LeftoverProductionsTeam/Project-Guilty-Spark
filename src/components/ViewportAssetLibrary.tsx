import { ArrowLeftRight } from 'lucide-react';
import AssetSourceBrowser from './AssetSourceBrowser';
import LibraryAssetPreview from './LibraryAssetPreview';
import { useEffect, useMemo, useRef, useState } from 'react';
import { discoverAssetSources, loadAssetSource, readAssetSourceIndex } from '../assetSources';
import type { AssetIndexEntry, AssetSourceCandidate, AssetSourceInventory } from '../assetSources';
import { native } from '../api';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useMapState } from '../mapSession';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { filterViewportAssets, resolveViewportAssetSource, viewportNativeAssetMatchesType } from '../viewportAssets';
import type { ViewportAsset } from '../viewportAssets';
import type { MapDocument } from '../mapDocuments';
import type { Vec3 } from '../types';
import '../viewportAssets.css';
type IndexedHit = {map: AssetSourceCandidate; tag: AssetIndexEntry};
const indexedHitLimit = 60;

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
  assets,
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
  blockedAsset,
  retryAsset,
}: {
  projectId: string;
  assets: ViewportAsset[];
  begin: (item: ViewportAsset, event: PointerEvent) => void;
  activate: (item: ViewportAsset, event?: {detail: number}) => void;
  replace: (item: ViewportAsset) => void;
  canReplace: boolean;
  importModel?: () => void;
  importSound?: () => void;
  busy?: boolean;
  importing?: boolean;
  scenarioTools?: ReactNode;
  materialTools?: ReactNode;
  blockedAsset?: { key: string; reason: string } | null;
  retryAsset?: () => void;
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
  async function refreshSources() {if(native)try{setInventory(await discoverAssetSources());}catch(error){setSourceError(String(error));}}
  const unavailable = busy || sourceBusy;
  const [query, setQuery] = useMapState(projectId, 'viewport.library.query', ''),
    [source, setSource] = useMapState(projectId, 'viewport.library.source', 'all'),
    [kind, setKind] = useMapState(projectId, 'viewport.library.kind', 'all');
  const [storedPreviewSize, setPreviewSize] = useMapState(projectId, 'viewport.library.previewSize', 80);
  const previewSize = Math.min(160, Math.max(48, storedPreviewSize));
  const sources = useMemo(
    () => [...new Map(assets.map((item) => [item.sourceId, item.sourceTitle+(item.sourceEdition ? ' · '+item.sourceEdition : '')])).entries()],
    [assets],
  );
  const activeSource = resolveViewportAssetSource(assets, source);
  const availableMaps=useMemo(()=>{
    const grouped=new Map<string,AssetSourceCandidate[]>();
    for(const map of inventory?.maps??[]){
      if(map.projectId&&sources.some(([id])=>id===map.projectId))continue;
      const group=grouped.get(map.location)??[];
      group.push(map);grouped.set(map.location,group);
    }
    return grouped;
  },[inventory,sources]);
  const searchableMaps=useMemo(()=>{
    const groups=[...availableMaps.values()].map(maps=>maps.filter(map=>!map.archive));
    groups.sort((a,b)=>Number(!!b[0]?.projectId)-Number(!!a[0]?.projectId));
    // Give each connected runtime a turn before scanning its next map.
    return groups.flatMap(maps=>maps.map((map,index)=>({map,index})))
      .sort((a,b)=>a.index-b.index).map(row=>row.map);
  },[availableMaps]);
  const term=query.trim().toLowerCase();
  const indexKey=active&&activeSource==='all'&&term.length>=2?JSON.stringify([term,kind]):'';
  useEffect(()=>{
    if(!indexKey||!searchableMaps.length)return;
    let current=true;
    const timer=window.setTimeout(async()=>{
      let unavailable=0, nextMap=0;
      const hits:IndexedHit[]=[];
      setIndexSearch({key:indexKey,maps:searchableMaps,hits:[],scanning:true,unavailable});
      async function scan() {
        while(current&&hits.length<=indexedHitLimit&&nextMap<searchableMaps.length){
          const map=searchableMaps[nextMap++];
          try {
            const tags=await readAssetSourceIndex(map);
            if(!current||hits.length>indexedHitLimit)return;
            const before=hits.length;
            for(const tag of tags){
              if(viewportNativeAssetMatchesType(tag.class,kind)&&tag.path.toLowerCase().includes(term))hits.push({map,tag});
              if(hits.length>indexedHitLimit)break;
            }
            if(hits.length!==before)setIndexSearch({key:indexKey,maps:searchableMaps,hits:[...hits],scanning:true,unavailable});
          } catch { unavailable++; }
        }
      }
      // Slow Xbox tag windows can decode alongside an independent map.
      await Promise.all([scan(),scan()]);
      if(current)setIndexSearch({key:indexKey,maps:searchableMaps,hits,scanning:false,unavailable});
    },180);
    return()=>{current=false;window.clearTimeout(timer);};
  },[indexKey,searchableMaps,term,kind]);
  const indexed=indexKey&&indexSearch?.key===indexKey&&indexSearch.maps===searchableMaps?indexSearch:null;
  const searching=!!indexKey&&searchableMaps.length>0&&(!indexed||indexed.scanning);
  const shown = useMemo(
    () => filterViewportAssets(assets, source, kind, query),
    [assets, source, kind, query],
  );
  const displayed = shown.slice(0, 150);
  const blockedItem = blockedAsset && displayed.find(item => item.key === blockedAsset.key);
  return (
    <div className="viewport-asset-library" aria-busy={unavailable}
      style={{'--asset-preview-size': `${previewSize}px`} as CSSProperties}>
      <div className="asset-library-toolbar">
        <input aria-label="Search loaded assets" type="search" value={query}
          onChange={event => setQuery(event.target.value)} placeholder="Search assets across maps…" />
        <select
          aria-label="Asset library map"
          value={activeSource}
          disabled={unavailable}
          onFocus={() => void refreshSources()}
          onChange={(event) => void chooseSource(event.target.value)}
        >
          <option value="all">All sources</option>
          {sources.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
          {[...availableMaps].map(([location, maps])=><optgroup key={location} label={location}>{maps.map(candidate => (
            <option key={candidate.id} value={'discovered:'+candidate.id}>{candidate.name} · {candidate.engine}</option>
          ))}</optgroup>)}
        </select>
        <select
          aria-label="Asset library type"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <option value="all">Models and sounds</option>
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

        <AssetSourceBrowser summaryLabel="Browse sources" onLoaded={open => setSource(open.project.id)} onInventory={setInventory} />
        {(importModel || importSound) && <div className="asset-library-imports">
          {importModel && <button type="button" aria-label="Import OBJ model" disabled={unavailable} onClick={importModel}>Import OBJ</button>}
          {importSound && <button type="button" aria-label="Import WAV / OGG sound" disabled={unavailable} onClick={importSound}>Import audio</button>}
        </div>}
        <label className="asset-preview-size">
          <span>Preview size</span>
          <input type="range" min={48} max={160} step={8} value={previewSize}
            onChange={event => setPreviewSize(Number(event.target.value))} />
        </label>
      </div>
      {importing && <small role="status">Checking asset dependencies…</small>}
      {sourceBusy && <small role="status">Reading source assets…</small>}
      {sourceError && <small role="alert">{sourceError}</small>}
      {materialTools}
      {scenarioTools}
      {kind==='doors'&&<p className="subtle">Drag a door preview onto the map, then drop a Trigger volume nearby. Select either to connect an action in the Inspector.</p>}
      {blockedAsset && blockedItem && <div className="asset-placement-unavailable" role="status">
        <small><strong>{blockedItem.name}</strong> · {blockedAsset.reason}</small>
        <button type="button" disabled={unavailable} onClick={retryAsset} aria-label={`Retry placing ${blockedItem.name}`}>Retry</button>
      </div>}
      {(searching||!!indexed?.hits.length||!!indexed?.unavailable) && <section className="indexed-asset-results" aria-label="Assets in other maps">
        <small role="status">{searching?'Searching other maps…':(indexed?.hits.length??0)>indexedHitLimit?'Showing the first 60 matches in other maps':'Matches in other maps'}</small>
        <div>
          {indexed?.hits.slice(0,indexedHitLimit).map(({map,tag})=>{
            const name=tag.path.split(/[\\/]/).at(-1)??tag.path;
            return <button type="button" key={map.id+':'+tag.id} disabled={unavailable} onClick={()=>void chooseSource('discovered:'+map.id)}
              title={tag.path} aria-label={`Load ${name} from ${map.name} · ${map.location}`}>
              <strong>{name}</strong><small>{map.name} · {map.location}</small>
            </button>;
          })}
        </div>
        {!!indexed?.unavailable && !searching && <small>Search index unavailable for {indexed.unavailable} maps. Try opening a map directly.</small>}
      </section>}
      <div className="viewport-asset-list">
        {displayed.map((item) => {
          const block = blockedAsset?.key === item.key ? blockedAsset : null;
          const disabled = unavailable || !!block;
          return (
            <article key={item.key}>
              <div
                className="asset-preview-drag"
                aria-disabled={disabled}
                title={disabled ? undefined : `Drag ${item.name} into the viewport`}
                onDragStart={event => event.preventDefault()}
                onPointerDownCapture={event => {
                  if (!disabled && !(event.target as HTMLElement).closest('button,input,select,textarea,a')) {
                    event.preventDefault();
                    begin(item, event);
                  }
                }}
              >
                <LibraryAssetPreview item={item} />
                {canReplace && (item.kind === 'model' || item.kind === 'mesh') && (
                  <button
                    type="button"
                    className="asset-preview-replace"
                    disabled={disabled}
                    onClick={() => replace(item)}
                    aria-label={'Replace selected with '+item.name}
                    title="Replace selected"
                  >
                    <ArrowLeftRight size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="viewport-asset-source"
                disabled={disabled}
                onPointerDown={(event) => begin(item, event)}
                onClick={(event) => activate(item, event)}
                title={[item.name, item.path, [item.sourceTitle, item.sourceEdition].filter(Boolean).join(' · ')].join('\n')}
                aria-label={'Add '+item.name+' at view'}
              >
                <strong>{item.name}</strong>
              </button>
            </article>
          );
        })}
      </div>
      {!shown.length && !indexed?.hits.length && !searching && <p>{kind==='doors'?'No doors in the loaded sources. Use Browse sources to load assets from a campaign map such as a10.':'No matching assets. Try another name, category or map.'}</p>}
      {shown.length > 150 && (
        <small>150 of {shown.length} shown. Narrow the search to find another asset.</small>
      )}
      <p className="subtle">
        QuickForge/Workshop builds native tag placements and closed OBJ static scenery with assigned Halo
        materials. Imported compiled-map model additions/replacements still require a supported rebuild.
        Sounds here use the editor’s saved spatial mix.
      </p>
    </div>
  );
}
