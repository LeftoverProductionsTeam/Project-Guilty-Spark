import { useEffect, useMemo, useRef, useState } from 'react';
import { classNames, effectiveReferenceId, setTagValue, shortPath } from '../editor';
import { useMapState } from '../mapSession';
import { readOwnedBitmapImage } from '../ownedBitmapPreview';
import type { MapInspection, Project, TagField } from '../types';
import TagFields from './TagFields';
import NativeTagOperations from './NativeTagOperations';
import BitmapPreview from './BitmapPreview';
import SmartEditPanel from './SmartEditPanel';
import { Pill } from './ui';
import '../viewportAssets.css';
import TagRenamePanel from './TagRenamePanel';
import { renamedTagPath } from '../tagRenames';

export default function ViewportTags({
  project, inspection, requestedTagId, requestRevision, edit, notify, onFullEditor,
  onSave, onSelectMap, instance, materialStatus, onBitmapChange, dirty = false,
}: {
  dirty?: boolean;
  instance?: {name:string;busy:boolean;onEdit:()=>void};
  project: Project;
  inspection: MapInspection;
  requestedTagId: number | null;
  requestRevision: number;
  edit: (project: Project, description: string) => void;
  notify: (message: string) => void;
  onFullEditor?: (tagId: number) => void;
  onSave?: () => Promise<void>;
  onSelectMap?: (id: string) => void;
  materialStatus?: Readonly<Record<number, string>>;
  onBitmapChange?: () => void;
}) {
  const [selected, select] = useMapState<number | null>(project.id, 'viewport.tags.selected', null);
  const [advanced, setAdvanced] = useMapState(project.id, 'viewport.tags.offsets', false);
  const [loading, setLoading] = useState(false);
  const pending = useRef(0);
  const tagsById = useMemo(() => new Map(inspection.tags.map(tag => [tag.id, tag])), [inspection.tags]);
  const request = JSON.stringify([project.id, inspection.sha256, requestedTagId, requestRevision]);
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (applied.current === request || requestedTagId === null || !tagsById.has(requestedTagId)) return;
    applied.current = request;
    select(requestedTagId);
  }, [request, requestedTagId, tagsById, select]);
  useEffect(() => {
    setLoading(false);
    return () => { pending.current++; };
  }, [request, selected, project.source, project.tagEdits]);
  const tag = selected === null ? undefined : tagsById.get(selected);
  const ranges = requestedTagId === null ? [] : inspection.modelMeshes?.[requestedTagId]?.materialRanges ?? [];
  const materials = [...new Set(ranges.map(range => range.shaderTagId))]
    .flatMap(id => { const shader = tagsById.get(id); return shader ? [shader] : []; });
  if (!tag) return <p>Select an object to edit its tags.</p>;
  const links = tag.references.flatMap(ref => {
    const target = tagsById.get(effectiveReferenceId(project, tag, ref));
    return target && target.id !== tag.id ? [{ref, target}] : [];
  });
  const tagName = (target: typeof tag) => shortPath(renamedTagPath(project, target));
  const change = async (field: TagField, value: number) => {
    const revision = ++pending.current;
    try {
      if (field.kind === 'reference' && tagsById.get(value)?.class !== field.targetClass)
        throw Error('Choose a tag of the required class from this map.');
      if (field.key === 'shader-base-bitmap' && value !== field.value) {
        setLoading(true);
        await readOwnedBitmapImage(project, value, 0);
        if (revision !== pending.current) return;
      }
      edit(setTagValue(project, tag, field, value), shortPath(tag.path) + ': ' + field.label);
      if (field.key === 'shader-base-bitmap') onBitmapChange?.();
    } catch (reason) {
      if (revision === pending.current)
        notify(field.key === 'shader-base-bitmap' ? 'Could not load this bitmap. Choose a 2D bitmap available to this map.' : String(reason));
    } finally {
      if (revision === pending.current) setLoading(false);
    }
  };
  return (
    <div className="viewport-tags" data-history-project={project.id}>
      <div className="viewport-tag-heading">
        {selected !== requestedTagId && requestedTagId !== null && (
          <button onClick={() => select(requestedTagId)} title="Back to object tag" aria-label="Back to object tag">←</button>
        )}
        <strong title={renamedTagPath(project,tag)}>{tagName(tag)}</strong>
        <Pill>{classNames[tag.class] ?? tag.class}</Pill>
      </div>
      {!!materials.length && (
        <label className="viewport-tag-picker">
          <span>Material</span>
          <select aria-label="Object material" value={materials.some(shader => shader.id === selected) ? selected ?? '' : ''}
            onChange={event => select(event.currentTarget.value ? Number(event.currentTarget.value) : requestedTagId)}>
            <option value="">Choose a material…</option>
            {materials.map(shader => <option key={shader.id} value={shader.id} title={shader.path}>{tagName(shader)}</option>)}
          </select>
        </label>
      )}
      {!!links.length && (
        <label className="viewport-tag-picker">
          <span>Linked tag</span>
          <select aria-label="Linked tag" value="" onChange={event => { if (event.currentTarget.value) select(Number(event.currentTarget.value)); }}>
            <option value="">Choose a linked tag…</option>
            {links.map(({ref,target}, index) => <option key={ref.offset ?? index} value={target.id} title={target.path}>{ref.label} · {tagName(target)}</option>)}
          </select>
        </label>
      )}
      {instance && selected===requestedTagId && <button className="viewport-placement-action" title={instance.name} disabled={instance.busy} onClick={instance.onEdit}>{instance.busy?'Opening placement…':'Edit this native placement'}</button>}
      {(loading || materialStatus?.[tag.id]) && <div role="status" className="viewport-material-status">{loading ? 'Loading bitmap…' : materialStatus?.[tag.id]}</div>}
      {tag.class==='bitm' && <BitmapPreview key={project.id+':'+tag.id} project={project} tagId={tag.id}/>}
      {!!tag.fields.length && <div className="viewport-tag-fields"><TagFields project={project} tag={tag} tags={inspection.tags} compact advanced={advanced} change={(field,value) => void change(field,value)} onNavigate={select} /></div>}
      {tag.class!=='bitm' && !tag.fields.length && onFullEditor && <button onClick={() => onFullEditor(tag.id)}>Open in full Tag editor</button>}
      <details className="viewport-tag-more">
        <summary>More</summary>
        <div className="viewport-tag-actions">
          {onSave && dirty && <button onClick={() => void onSave().catch(reason => notify(String(reason)))}>Save tag changes</button>}
          {onFullEditor && !!tag.fields.length && <button onClick={() => onFullEditor(tag.id)}>Open in full Tag editor</button>}
          {!!tag.fields.length && <label><input type="checkbox" checked={advanced} onChange={event => setAdvanced(event.currentTarget.checked)} /> Show offsets</label>}
        </div>
        <TagRenamePanel key={tag.id} project={project} inspection={inspection} tag={tag} edit={edit}/>
        {tag.class==='ctrl' && <NativeTagOperations key={'native-control:'+tag.id} label="Edit native terminal behavior" project={project} tagId={tag.id} dirty={dirty}/>}
        {tag.class==='mach' && <NativeTagOperations key={'native-machine:'+tag.id} label="Edit native machine behavior" project={project} tagId={tag.id} dirty={dirty}/>}
        <SmartEditPanel project={project} onSave={onSave} onSelectMap={onSelectMap} notify={notify}/>
      </details>
    </div>
  );
}
