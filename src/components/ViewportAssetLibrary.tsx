import { ArrowLeftRight } from 'lucide-react';
import AssetSourceBrowser from './AssetSourceBrowser';
import LibraryAssetPreview from './LibraryAssetPreview';
import { useMemo, useRef, useState } from 'react';
import { discoverAssetSources, loadAssetSource } from '../assetSources';
import type { AssetSourceInventory } from '../assetSources';
import { native } from '../api';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useMapState } from '../mapSession';
import { resolveViewportAssetSource } from '../viewportAssets';
import type { ViewportAsset } from '../viewportAssets';
import type { MapDocument } from '../mapDocuments';
import type { Vec3 } from '../types';
import '../viewportAssets.css';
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
  async function chooseSource(value: string) {
    if (!value.startsWith('discovered:')) {setSource(value); return;}
    if (loading.current) return;
    loading.current = true; setSourceBusy(true); setSourceError('');
    try {const sources = await loadAssetSource(value.slice(11)); setSource(sources[sources.length - 1].project.id);}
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
  const shown = useMemo(
    () =>
      assets.filter(
        (item) =>
          (activeSource === 'all' || item.sourceId === activeSource) &&
          (kind === 'all' ||
            (kind === 'models' ? item.kind === 'model' || item.kind === 'mesh' :
             kind === 'sounds' ? item.kind === 'sound' || item.kind === 'customSound' :
             item.kind === 'model' && (kind === 'doors' ? ['mach','ctrl'].includes(item.asset.class) : item.asset.class === kind))) &&
          `${item.name} ${item.path}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [assets, activeSource, kind, query],
  );
  const displayed = shown.slice(0, 150);
  const blockedItem = blockedAsset && displayed.find(item => item.key === blockedAsset.key);
  return (
    <div className="viewport-asset-library" aria-busy={unavailable}
      style={{'--asset-preview-size': `${previewSize}px`} as CSSProperties}>
      <div className="asset-library-toolbar">
        <input aria-label="Search loaded assets" type="search" value={query}
          onChange={event => setQuery(event.target.value)} placeholder="Search assets…" />
        <select
          aria-label="Asset library map"
          value={activeSource}
          disabled={unavailable}
          onFocus={() => void refreshSources()}
          onChange={(event) => void chooseSource(event.target.value)}
        >
          <option value="all">All loaded sources</option>
          {sources.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
          {!!inventory?.maps.length && <optgroup label="Connected runtimes & linked folders">{inventory.maps.map(candidate => (
            <option key={candidate.id} value={'discovered:'+candidate.id}>{candidate.name} · {candidate.location} · {candidate.engine}</option>
          ))}</optgroup>}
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
      {importing && <small role="status">Preparing native dependencies before placement…</small>}
      {sourceBusy && <small role="status">Reading source assets…</small>}
      {sourceError && <small role="alert">{sourceError}</small>}
      {materialTools}
      {scenarioTools}
      {kind==='doors'&&<p className="subtle">Drag a door preview onto the map, then drop a Trigger volume nearby. Select either to connect an action in the Inspector.</p>}
      {blockedAsset && blockedItem && <div className="asset-placement-unavailable" role="status">
        <small><strong>{blockedItem.name}</strong> · {blockedAsset.reason}</small>
        <button type="button" disabled={unavailable} onClick={retryAsset} aria-label={`Retry placing ${blockedItem.name}`}>Retry</button>
      </div>}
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
      {!shown.length && <p>{kind==='doors'?'No doors in the loaded sources. Use Browse sources to load assets from a campaign map such as a10.':'No matching assets. Open another map or import a custom model or sound.'}</p>}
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
