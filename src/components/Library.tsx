import HomeModel from './HomeModel';
import HomeRuntimes from './HomeRuntimes';
import FlagshipOverview from './FlagshipOverview';
import MultiMapBatchEditing, { batchMapDragType, supportsBatchMap } from './MultiMapBatchEditing';
import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  ChevronRight,
  FolderOpen,
  Globe2,
  Grid2X2,
  Layers,
  Plus,
  List,
  Search,
  ShieldCheck,
  Upload,
  Watch,
} from 'lucide-react';
import { useMapState } from '../mapSession';
import '../libraryCompact.css';
import { native } from '../api';
import type { Bootstrap, LibraryEntry, RuntimeId, Workspace } from '../types';
import { formatNumber } from '../editor';
import { Notice, PageTitle, Pill } from './ui';
export default function Library({
  data,
  onImport,
  onNew,
  onNewMap,
  onFindMaps,
  onOpen,
  onMapIntent,
  onInbox,
  onInitializeInbox,
  onRuntime,
  onForerunner,
  onMccTools,
  onBatchSources,
  onWorkspace,
  busy,
}: {
  data: Bootstrap;
  onImport: () => void;
  onNew: () => void;
  onNewMap: () => void;
  onFindMaps: () => void;
  onOpen: (e: LibraryEntry) => void;
  onMapIntent: () => void;
  onInbox: () => void;
  onInitializeInbox: () => void;
  onRuntime: (id: RuntimeId) => void;
  onForerunner: () => void;
  onMccTools: () => void;
  onBatchSources: (entries: LibraryEntry[]) => void;
  onWorkspace: (workspace:Workspace) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useMapState('global', 'library.query', '');
  const [filter, setFilter] = useMapState('global', 'library.filter', 'all');
  const [layout, setLayout] = useMapState<'tiles' | 'list'>('global', 'library.layout', 'tiles');
  const [batchOpen, setBatchOpen] = useState(false);
  const batchButton = useRef<HTMLButtonElement>(null);
  const entries = useMemo(()=>{
    if(filter==='all'&&!query)return data.entries;
    const term=query.toLowerCase();
    return data.entries.filter(e=>
      (filter === 'all' || (filter === 'maps' ? e.version !== null : e.version === null)) &&
      (!term || `${e.title} ${e.creator} ${e.engine}`.toLowerCase().includes(term)));
  },[data.entries,filter,query]);
  return (
    <div className={`library-page library-layout-${layout}`}>
      <div className="library-overview">
        <div className="library-overview-controls">
          <header className="library-header">
            <PageTitle
              actions={
                <>
                  <button
                    onClick={onFindMaps}
                    title="Browse verified community archive homepages; download only in your browser"
                  >
                    <Globe2 size={15} />
                    Find community maps
                  </button>
                  <button onClick={onNewMap} disabled={busy}>
                    <Box size={15} />
                    Create a map
                  </button>
                  <button onClick={onNew} disabled={busy}>
                    <Plus size={15} />
                    New workspace
                  </button>
                  <button className="primary" onClick={onImport} disabled={busy} title="Choose multiple maps or archives, or drop them into Spark.">
                    <Upload size={15} />
                    {busy ? 'Inspecting…' : 'Import map or archive'}
                  </button>
                </>
              }
            />
          </header>
          {!native && (
            <Notice tone="info">
              {data.diagnostics[0] ??
                'MCC was not found automatically. The local Inbox can still import maps and archives.'}
            </Notice>
          )}
          <div className="runtime-strip home-runtime-strip">
            <HomeRuntimes data={data} onSelect={onRuntime} onForerunner={onForerunner}/>
            <span className="strip-divider" />
            <div className="inbox-state">
              <Watch size={16} />
              <span>{native ? 'Local Inbox' : 'Desktop required'}</span>
            </div>
            <button className="small-button" onClick={onInbox} disabled={!native}>
              <FolderOpen size={14} />
              Open Inbox
            </button>
          </div>
        </div>
        <aside className="library-showcase" aria-label="Live Halo model showcase">
          <HomeModel data={data} busy={busy} />
        </aside>
        <div className="library-browse">
          <div className="library-toolbar">
            <div className="tabs">
              <button className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>
                All projects <span>{data.entries.length}</span>
              </button>
              <button className={filter === 'maps' ? 'selected' : ''} onClick={() => setFilter('maps')}>
                Halo maps
              </button>
              <button className={filter === 'assets' ? 'selected' : ''} onClick={() => setFilter('assets')}>
                Asset workspaces
              </button>
            </div>
            <span className="library-result-count" role="status">
              {entries.length} shown
            </span>
            <div className="search-input">
              <Search size={16} />
              <input
                aria-label="Search library"
                placeholder="Search your library…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <kbd>⌕</kbd>
            </div>
            <button ref={batchButton} type="button" className="small-button library-batch-button" aria-controls="library-batch" aria-expanded={batchOpen} onClick={() => setBatchOpen(open => !open)}>
              <Layers size={14} /> Multi Map Batch Editing
            </button>
            <div className="library-layout-switch" role="group" aria-label="Library layout">
              <button
                aria-label="Compact map tiles"
                aria-pressed={layout === 'tiles'}
                title="Compact map tiles"
                onClick={() => setLayout('tiles')}
              >
                <Grid2X2 size={15} />
              </button>
              <button
                aria-label="Map list"
                aria-pressed={layout === 'list'}
                title="Map list"
                onClick={() => setLayout('list')}
              >
                <List size={15} />
              </button>
            </div>
          </div>
          <details className="library-creator-tools"><summary>Explore creator tools</summary><FlagshipOverview compact navigate={onWorkspace}/></details>
        </div>
      </div>
      <div className="library-projects" data-batch-open={batchOpen || undefined}>
      <MultiMapBatchEditing open={batchOpen} entries={data.entries} onOpenMccTools={onMccTools} onOpenTabs={onBatchSources}
        onClose={() => { setBatchOpen(false); batchButton.current?.focus(); }} />
      {entries.length ? (
        <div className="map-grid">
          {entries.map((entry) => {
            let preview: string | null = null;
            try {
              preview = localStorage.getItem(`spark:thumbnail:${entry.sha256 ?? entry.id}`);
            } catch {
              /* Preview caching is optional. */
            }
            return (
              <button key={entry.id} className="map-card" data-project-id={entry.id} disabled={busy} onClick={() => onOpen(entry)}
                onPointerEnter={entry.sha256 && entry.scenarioType!==2 ? onMapIntent : undefined}
                onFocus={entry.sha256 && entry.scenarioType!==2 ? onMapIntent : undefined}
                draggable={native && batchOpen && supportsBatchMap(entry) && !busy}
                onDragStart={event => {
                  if (!event.currentTarget.draggable) return;
                  event.dataTransfer.setData(batchMapDragType, entry.id);
                  event.dataTransfer.effectAllowed = 'copy';
                }}>
                <div className="map-thumbnail">
                  {preview ? (
                    <img draggable={false} loading="lazy" decoding="async" src={preview} alt={`Collision geometry overview of ${entry.title}`} />
                  ) : (
                    <div className="no-thumbnail">
                      <Box size={24} />
                      <span>{entry.version ? 'No preview' : 'Asset workspace'}</span>
                    </div>
                  )}
                  <div className="thumbnail-top">
                    <Pill>{entry.version ? `CACHE ${entry.version}` : 'WORKSPACE'}</Pill>
                    <Pill tone={entry.status === 'validated' ? 'green' : 'dark'}>
                      {entry.status === 'validated'
                        ? 'Build validated'
                        : entry.status === 'failed'
                          ? 'Build failed'
                          : entry.version
                            ? 'Source preserved'
                            : 'Local project'}
                    </Pill>
                  </div>
                </div>
                <div className="map-card-content">
                  <h3>
                    <span>{entry.title}</span>
                    <ChevronRight size={13} />
                  </h3>
                  <p>
                    {entry.creator && <span title={entry.creator}>{entry.creator} ·</span>}
                    {entry.engine}
                  </p>
                  <div>
                    <span>{entry.tagCount ? `${formatNumber(entry.tagCount)} tags` : 'Asset workshop'}</span>
                    <span>{entry.objectCount} objects</span>
                    <span>
                      {new Date(entry.modifiedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="import-dropzone" onDragOver={(e) => e.preventDefault()}>
          <div className="drop-icon">
            <ArrowDownToLine size={28} />
          </div>
          <h2>
            {query || filter !== 'all' ? 'No matching projects' : 'Every restoration starts with a map.'}
          </h2>
          <p>
            {query || filter !== 'all'
              ? 'Try another search or show all your projects.'
              : 'Drop a .map or ZIP archive into this window, browse for one, or place it in the local Inbox. Original files are always preserved.'}
          </p>
          <div className="gs-empty-map-actions">
            {(query || filter !== 'all') && (
              <button
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                }}
              >
                Show all projects
              </button>
            )}
            <button onClick={onImport} disabled={busy}>
              <FolderOpen size={15} />
              {busy ? 'Reading cache…' : 'Browse local maps'}
            </button>
            <button onClick={onFindMaps}>
              <Globe2 size={15} />
              Find maps online
            </button>
          </div>
          <div className="supported-formats">
            <span>Xbox 5</span>
            <span>Demo 6</span>
            <span>PC 7</span>
            <span>MCC 13</span>
            <span>Custom Edition 609</span>
          </div>
        </div>
      )}
      </div>
      <div className="library-notes">
        <div>
          <ShieldCheck size={18} />
          <span>
            <strong>Your originals stay original.</strong>
            <small>Source copies, integrity hashes, and changes stored in a separate project.</small>
          </span>
        </div>
        {data.installation.mccPath && !data.managed && (
          <details className="library-options">
            <summary>Library options</summary>
            <div className="mcc-inbox-optin">
              <span>Add a watched import Inbox inside the detected MCC mod folder.</span>
              <button className="small-button" onClick={onInitializeInbox} disabled={busy}>
                Create MCC Inbox
              </button>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
