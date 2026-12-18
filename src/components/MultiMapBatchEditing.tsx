import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { call, native } from '../api';
import type { LibraryEntry } from '../types';
import MapSourceDrop from './MapSourceDrop';

type Field = { class: string; path: string; field: string; label: string; kind: string; unit: string; matchingProjectIds: string[] };
type FieldSearch = { fields: Field[]; unreadableMaps: { projectId: string; problem: string }[]; totalMatches: number };
type Edit = { before: number; after: number; kind: string; unit: string; sourceSha256: string; cacheVersion: number };
type Preview = { rows: { projectId: string; edit: Edit | null; problem: string | null }[]; reviewSha256: string | null; recoverable: boolean };
type Outcome = { batchId: string; published: boolean; recoverable: boolean; problem: string | null; rows: { projectId: string; status: string; detail: string; output: string | null; sha256: string | null }[] };

export const batchMapDragType = 'application/x-spark-library-map';
export const supportsBatchMap = (entry: LibraryEntry) => (entry.version === 609 || entry.version === 13) && !entry.sessionOnly;

export default function MultiMapBatchEditing({ open, entries, onClose, onOpenMccTools, onOpenTabs }: {
  open: boolean;
  entries: LibraryEntry[];
  onClose: () => void;
  onOpenMccTools: () => void;
  onOpenTabs: (entries: LibraryEntry[]) => void;
}) {
  const [importedMaps, setImportedMaps] = useState<LibraryEntry[]>([]);
  const mapsById = new Map(entries.map(entry => [entry.id, entry]));
  for (const entry of importedMaps) {
    if (!mapsById.has(entry.id) || mapsById.get(entry.id)?.sessionOnly) mapsById.set(entry.id, entry);
  }
  const maps = [...mapsById.values()];
  const savedMaps = maps.filter(supportsBatchMap);
  const [selected, setSelected] = useState<string[]>([]);
  const ids = selected.filter((id) => savedMaps.some((entry) => entry.id === id));
  const [mapQuery, setMapQuery] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<FieldSearch>();
  const [searching, setSearching] = useState(false);
  const [searchProblem, setSearchProblem] = useState('');
  const [includePartial, setIncludePartial] = useState(false);
  const [pages, setPages] = useState([0]);
  const offset = pages.at(-1) ?? 0;
  const selection = JSON.stringify(ids);
  const [field, setField] = useState<Field>();
  const [value, setValue] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const [job, setJob] = useState<string>();
  const [cancelRequested, setCancelRequested] = useState(false);
  const title = (id: string) => mapsById.get(id)?.title ?? id;
  const [repairVehicles, setRepairVehicles] = useState(false);
  const stockCandidates = ids.length >= 2 && ids.every(id => {
    const map = mapsById.get(id);
    return map?.version === 609 && map.scenarioType === 1;
  });
  const rule = field && { class: field.class, path: field.path, field: field.field, value: Number(value),
    repairStockVehicles: stockCandidates && repairVehicles };
  const filtered = savedMaps.filter((entry) => `${entry.title} ${entry.engine}`.toLowerCase().includes(mapQuery.toLowerCase()));
  const unreadable = search?.unreadableMaps.filter((map) => ids.includes(map.projectId)) ?? [];
  const compatible = field ? ids.filter((id) => field.matchingProjectIds.includes(id)) : [];
  const missing = field ? ids.filter((id) => !compatible.includes(id) && !unreadable.some((map) => map.projectId === id)) : [];
  const tags = new Map<string, Field[]>();
  for (const match of search?.fields ?? []) {
    const label = match.path + ' (' + match.class + ')';
    const group = tags.get(label);
    if (group) group.push(match);
    else tags.set(label, [match]);
  }
  const canReview = !!rule && !!value.trim() && Number.isFinite(rule.value);
  const canBuild = preview?.reviewSha256 && preview.rows.length === ids.length &&
    preview.rows.every((row, index) => row.projectId === ids[index]);
  const additions = filtered.filter(entry => !ids.includes(entry.id)).map(entry => entry.id);
  const campaign = savedMaps.filter(entry => entry.scenarioType === 0).map(entry => entry.id);

  useEffect(() => {
    const mapIds: string[] = JSON.parse(selection);
    setSearch(undefined);
    setSearchProblem('');
    const ready = native && mapIds.length >= 2;
    setSearching(ready);
    if (!ready) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void call<FieldSearch>('search_batch_fields', { ids: mapIds, query: query.trim(), sharedOnly: !includePartial, offset })
        .then(result => { if (current) setSearch(result); })
        .catch(error => { if (current) setSearchProblem(String(error)); })
        .finally(() => { if (current) setSearching(false); });
    }, 160);
    return () => { current = false; window.clearTimeout(timer); };
  }, [selection, query, includePartial, offset]);

  function clearEdit() {
    setRepairVehicles(false);
    setField(undefined);
    setValue('');
    setPreview(undefined);
    setOutcome(undefined);
    setProblem('');
  }

  function select(next: string[]) {
    if (JSON.stringify(next) === selection) return;
    setSelected(next);
    setSearch(undefined);
    setPages([0]);
    clearEdit();
  }

  async function perform(action: () => Promise<void>) {
    setPending(true);
    setProblem('');
    try {
      await action();
    } catch (error) {
      setProblem(String(error));
    } finally {
      setPending(false);
    }
  }

  function review(maps: string[]) {
    if (!canReview || !rule || maps.length < 2 || maps.length > 32) return;
    setSelected(maps);
    setPages([0]);
    setPreview(undefined);
    setOutcome(undefined);
    void perform(async () => {
      setPreview(await call<Preview>('preview_numeric_batch', { ids: maps, rule }));
    });
  }

  return (
    <section id="library-batch" className="panel multi-map-batch" aria-labelledby="library-batch-title" hidden={!open}>
      <header>
        <h2 id="library-batch-title">Multi Map Batch Editing</h2>
        <button type="button" className="small-button" aria-label="Close batch editing" title="Close batch editing" onClick={onClose}><X size={15} /></button>
      </header>
      {!native ? <p>Batch review and compilation are available in the desktop app.</p> : (
        <div className="batch-layout">
          <fieldset className="batch-source-step" disabled={pending || Boolean(job)}>
            <legend>Maps · {ids.length} selected</legend>
            <div data-library-map-drop
              onDragOver={event => {
                if (pending || job || ids.length >= 32 || !event.dataTransfer.types.includes(batchMapDragType)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }}
              onDrop={event => {
                if (!event.dataTransfer.types.includes(batchMapDragType)) return;
                event.preventDefault();
                const id = event.dataTransfer.getData(batchMapDragType);
                if (!pending && !job && ids.length < 32 && !ids.includes(id) && savedMaps.some(entry => entry.id === id)) select([...ids, id]);
              }}>
              <MapSourceDrop batch disabled={pending || Boolean(job)} onImported={rows => {
                onOpenTabs(rows);
                const eligible = rows.filter(supportsBatchMap);
                const combined = [...new Set([...ids, ...eligible.map(entry => entry.id)])];
                setImportedMaps(old => [...new Map([...old, ...rows].map(entry => [entry.id, entry])).values()]);
                select(combined.slice(0, 32));
                const excluded = rows.length - eligible.length;
                return [
                  excluded ? excluded + ' opened for inspection. Batch editing supports saved Custom Edition and MCC maps.' : '',
                  combined.length > 32 ? '32 maps are selected. Remove a map to add another.' : '',
                ].filter(Boolean).join(' ');
              }} />
            </div>
            <div className="batch-toolbar">
              <input type="search" aria-label="Find saved maps" placeholder="Find saved maps" value={mapQuery} onChange={event => setMapQuery(event.target.value)} />
              <button type="button" disabled={!additions.length || ids.length >= 32} onClick={() => select([...ids, ...additions].slice(0, 32))}>Add visible maps</button>
              <button type="button" disabled={!campaign.length || campaign.length > 32} onClick={() => select(campaign)}>Select saved solo maps</button>
              <button type="button" disabled={!ids.length} onClick={() => select([])}>Clear selection</button>
            </div>
            <div className="batch-map-list">
              {filtered.map(entry => (
                <label key={entry.id}>
                  <input type="checkbox" checked={ids.includes(entry.id)} disabled={ids.length >= 32 && !ids.includes(entry.id)} onChange={event => select(event.target.checked ? [...ids, entry.id] : ids.filter(id => id !== entry.id))} />
                  <span>{entry.title} <small>{entry.engine}</small></span>
                </label>
              ))}
              {!filtered.length && <p>No matching saved maps.</p>}
            </div>
            {ids.length === 32 && <p role="status">32-map limit reached. Remove a map to add another.</p>}
            {ids.length < 2 && <p>Add at least two Custom Edition or MCC maps.</p>}
          </fieldset>
          {ids.length >= 2 && <fieldset className="batch-edit-step" disabled={pending || Boolean(job)}>
            <legend>Shared tag fields</legend>
            <input type="search" aria-label="Tag or field" placeholder="Search tags or fields…" value={query} maxLength={192} onChange={event => {
              setQuery(event.target.value);
              setSearch(undefined);
              setPages([0]);
              clearEdit();
            }} />
            <label><input type="checkbox" checked={includePartial} onChange={event => {
              setIncludePartial(event.target.checked);
              setSearch(undefined);
              setPages([0]);
              clearEdit();
            }} /> Include fields missing from some maps</label>
            {searching && <p role="status">Checking selected maps…</p>}
            {searchProblem && <p role="alert">{searchProblem}</p>}
            {search && tags.size > 0 && <select aria-label="Editable tag field" size={6} value={field ? JSON.stringify(field) : ''} onChange={event => {
              const selected = search.fields.find(match => JSON.stringify(match) === event.target.value);
              clearEdit();
              setField(selected);
            }}>
              {[...tags].map(([tag, matches]) => <optgroup key={tag} label={tag}>
                {matches.map(match => <option key={JSON.stringify(match)} value={JSON.stringify(match)}>
                  {match.label}{match.unit && ' · ' + match.unit}{includePartial && ' · ' + match.matchingProjectIds.length + '/' + ids.length + ' maps'}
                </option>)}
              </optgroup>)}
            </select>}
            {search && search.fields.length === 0 && <p>{unreadable.length ? 'Resolve the map issues below or change the selection.' :
              includePartial ? 'No editable numeric fields match.' : 'No shared editable numeric fields match.'}</p>}
            {search && (offset > 0 || search.totalMatches > search.fields.length) && <div className="batch-toolbar" aria-label="Field pages">
              {search.fields.length > 0 && <span role="status">{offset + 1}–{offset + search.fields.length} of {search.totalMatches} fields</span>}
              <button type="button" disabled={offset === 0} onClick={() => { clearEdit(); setPages(pages.slice(0, -1)); }}>Previous fields</button>
              <button type="button" disabled={!search.fields.length || offset + search.fields.length >= search.totalMatches} onClick={() => { clearEdit(); setPages([...pages, offset + search.fields.length]); }}>Next fields</button>
            </div>}
            {unreadable.map(map => <p key={map.projectId} role="status">{title(map.projectId)} · {map.problem}</p>)}
            {missing.length > 0 && <p>Missing or incompatible field in {missing.map(title).join(', ')}.</p>}
            {field && stockCandidates && <label>
              <input type="checkbox" checked={repairVehicles} aria-label="Repair stock CE vehicle tags"
                onChange={event => {
                  setRepairVehicles(event.target.checked);
                  setPreview(undefined);
                  setOutcome(undefined);
                  setProblem('');
                }}/> Repair stock CE vehicle tags
              <small>Invader MCC builds only. Resets Warthog gunner grenade settings and fixes Scorpion headlight and effect references in each build copy. Behavior can change. Missing or modified stock tags stop the build.</small>
            </label>}
            {field && <div className="batch-toolbar">
              <label>New value <input type="number" step="any" value={value} onChange={event => {
                setValue(event.target.value);
                setPreview(undefined);
                setOutcome(undefined);
              }} /></label>
              <button type="button" disabled={!canReview} onClick={() => review(ids)}>Review every map</button>
              {compatible.length >= 2 && compatible.length < ids.length && <button type="button" disabled={!canReview}
                onClick={() => review(compatible)}>Review {compatible.length} compatible maps</button>}
            </div>}
          </fieldset>}
          {preview && (
            <fieldset>
              <legend>Review and build</legend>
              {rule?.repairStockVehicles && <p>Each map must match the reviewed stock tags. Spark checks all seven repairs during compilation.</p>}
              <button type="button" disabled={pending || Boolean(job)} onClick={onOpenMccTools}>MCC editing tools</button>
              <ul aria-label="Per-map review">
                {preview.rows.map(({ projectId, edit, problem: issue }) => (
                  <li key={projectId}><strong>{title(projectId)}</strong>{edit
                    ? <> · cache {edit.cacheVersion} · {edit.before} → {edit.after} {edit.unit} · <code title={edit.sourceSha256}>{edit.sourceSha256.slice(0, 12)}</code></>
                    : <> · {issue}</>}</li>
                ))}
              </ul>
              <button type="button" disabled={!canBuild || pending || Boolean(job) || outcome?.published} onClick={() => {
                const batchId = crypto.randomUUID();
                setJob(batchId);
                setCancelRequested(false);
                setOutcome(undefined);
                void perform(async () => {
                  try {
                    const result = await call<Outcome>('build_numeric_batch', { ids, rule, reviewSha256: preview.reviewSha256, batchId });
                    setOutcome(result);
                    setPreview({ ...preview, recoverable: result.recoverable });
                  } finally {
                    setJob(undefined);
                  }
                });
              }}>{preview.recoverable ? 'Resume and verify batch' : 'Build and verify batch'}</button>
            </fieldset>
          )}
          {job && <button type="button" disabled={cancelRequested} onClick={() => {
            setCancelRequested(true);
            void call('cancel_build', { jobId: job }).catch((error) => {
              setProblem(String(error));
              setCancelRequested(false);
            });
          }}>{cancelRequested ? 'Cancellation requested' : 'Cancel batch'}</button>}
          {pending && <p role="status">{job ? 'Building and checking each map…' : 'Reviewing the change…'}</p>}
          {problem && <p role="alert">{problem}</p>}
          {outcome && (
            <>
              <p role="status">{outcome.published ? 'Batch published to your local Spark data folder.' : outcome.problem}</p>
              {outcome.recoverable && <p>Verified maps were kept privately. Resume this same review to continue.</p>}
              {outcome.published && <button type="button" onClick={() => void call('reveal_folder', { kind: 'mapBatch', id: outcome.batchId }).catch((error) => setProblem(String(error)))}>Open batch output</button>}
              <ul aria-label="Per-map build results">
                {outcome.rows.map((row) => <li key={row.projectId}>{title(row.projectId)} · {row.status} · {row.detail}{outcome.published && row.sha256 && <> · {row.output} <code title={row.sha256}>{row.sha256.slice(0, 12)}</code></>}</li>)}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
