import { useEffect, useMemo, useRef, useState } from 'react';
import { classNames, effectiveReferenceId, setTagValue, shortPath } from '../editor';
import { useMapState } from '../mapSession';
import MaterialBitmapSwap, { materialBitmapField, materialBitmapFields, materialBitmapRole } from './MaterialBitmapSwap';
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
  project, inspection, requestedTagId, requestRevision, requestedMaterial, edit, notify, onFullEditor,
  onSave, onSelectMap, instance, materialStatus, onBitmapChange, dirty = false,
}: {
  dirty?: boolean;
  instance?: {name:string;busy:boolean;onEdit:()=>void};
  project: Project;
  inspection: MapInspection;
  requestedTagId: number | null;
  requestRevision: number;
  requestedMaterial?: number;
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
  const [materialSelection, setMaterialSelection] = useState<{request:string;id:number} | null>(null);
  const tagsById = useMemo(() => new Map(inspection.tags.map(tag => [tag.id, tag])), [inspection.tags]);
  const request = JSON.stringify([project.id, inspection.sha256, requestedTagId, requestRevision]);
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (applied.current === request || requestedTagId === null || !tagsById.has(requestedTagId)) return;
    applied.current = request;
    select(requestedTagId);
  }, [request, requestedTagId, tagsById, select]);
  const [itemSelection, setItemSelection] = useState<{request:string;id:number} | null>(null);
  const selectedTag = selected === null ? undefined : tagsById.get(selected);
  const itemIds = selectedTag?.class === 'itmc' ? new Set(selectedTag.references.map(ref =>
    effectiveReferenceId(project, selectedTag, ref))) : new Set<number>();
  const items = [...itemIds].flatMap(id => {
    const item = tagsById.get(id);
    return item && item.id !== selectedTag?.id ? [item] : [];
  });
  const item = items.find(tag => itemSelection?.request === request && tag.id === itemSelection.id) ?? items[0];
  const tag = item ?? selectedTag;
  const ranges = requestedTagId === null ? [] : inspection.modelMeshes?.[requestedTagId]?.materialRanges ?? [];
  const counts = new Map<number, number>();
  for (const range of ranges) counts.set(range.shaderTagId, (counts.get(range.shaderTagId) ?? 0) + range.indexCount);
  const materials = [...counts].sort(([,a],[,b]) => b-a)
    .flatMap(([id]) => { const shader = tagsById.get(id); return shader ? [shader] : []; });
  if (!tag) return <p>Select an object to edit its tags.</p>;
  const shader = materialBitmapField(tag) ? tag : selected === requestedTagId
    ? materials.find(shader => materialSelection?.request === request && shader.id === materialSelection.id) ??
      materials.find(shader => shader.id === requestedMaterial) ??
      materials.find(shader => materialBitmapField(shader)) ?? materials[0]
    : undefined;
  const bitmapFields = materialBitmapFields(shader);
  const collisionRef = tag.references.find(ref => ref.class === 'coll' && ref.label === 'Collision model');
  const collision = collisionRef ? tagsById.get(effectiveReferenceId(project, tag, collisionRef)) : undefined;
  const healthFields = collision?.fields.filter(field => field.key === 'maximum-body-vitality' || field.key === 'maximum-shield-vitality') ?? [];
  const links = tag.references.flatMap(ref => {
    const target = tagsById.get(effectiveReferenceId(project, tag, ref));
    const directControl = tag.fields.some(field => field.kind === 'reference' && field.offset === ref.offset);
    return target && target.id !== tag.id && !directControl && !materials.some(material => material.id === target.id)
      ? [{ref, target}] : [];
  });
  const tagName = (target: typeof tag) => shortPath(renamedTagPath(project, target));
  const change = (target: typeof tag, field: TagField, value: number) => {
    try {
      if (field.kind === 'reference' && tagsById.get(value)?.class !== field.targetClass)
        throw Error('Choose a tag of the required class from this map.');
      edit(setTagValue(project, target, field, value), shortPath(target.path) + ': ' + field.label);
      if (materialBitmapRole(field.key)) onBitmapChange?.();
    } catch (reason) {
      notify(String(reason));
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
      {items.length > 1 && <label className="viewport-tag-picker">
        <span>Item</span>
        <select aria-label="Pickup item" value={item?.id ?? ''}
          onChange={event => setItemSelection({request, id:Number(event.currentTarget.value)})}>
          {items.map(item => <option key={item.id} value={item.id} title={item.path}>{tagName(item)}</option>)}
        </select>
      </label>}
      {selected === requestedTagId && materials.length > 1 && (
        <label className="viewport-tag-picker">
          <span>Material</span>
          <select aria-label="Object material" value={shader?.id ?? ''}
            onChange={event => setMaterialSelection({request, id:Number(event.currentTarget.value)})}>
            {materials.map(shader => <option key={shader.id} value={shader.id} title={shader.path}>{tagName(shader)}</option>)}
          </select>
        </label>
      )}
      {shader && bitmapFields.map(field => <MaterialBitmapSwap key={shader.id + ':' + field.key} project={project} shader={shader}
        field={field} tags={inspection.tags} change={(field,value) => change(shader,field,value)} />)}
      {shader && !bitmapFields.length && onFullEditor && <button onClick={() => onFullEditor(shader.id)}>Open material in Tag editor</button>}
      {instance && selected===requestedTagId && <button className="viewport-placement-action" title={instance.name} disabled={instance.busy} onClick={instance.onEdit}>{instance.busy?'Opening placement…':'Edit this native placement'}</button>}
      {shader && materialStatus?.[shader.id] && <div role="status" className="viewport-material-status">{materialStatus[shader.id]}</div>}
      {tag.class==='bitm' && <BitmapPreview key={project.id+':'+tag.id} project={project} tagId={tag.id}/>}
      {collision && healthFields.length > 0 && <div className="viewport-tag-fields" aria-label="Health"
        title="Health settings are shared by objects using this collision model.">
        <TagFields project={project} tag={{...collision,fields:healthFields}} tags={inspection.tags} compact
          advanced={advanced} change={(field,value) => change(collision,field,value)} />
      </div>}
      {!!tag.fields.length && <div className="viewport-tag-fields"><TagFields project={project} tag={tag} tags={inspection.tags} compact hideMaterialBitmap advanced={advanced} change={(field,value) => change(tag,field,value)} onNavigate={select} /></div>}
      {tag.class!=='bitm' && !tag.fields.length && onFullEditor && <button onClick={() => onFullEditor(tag.id)}>Open in full Tag editor</button>}
      {links.length > 0 && <details>
        <summary>Related tags</summary>
        <div className="viewport-tag-related">
          {links.map(({ref,target}, index) => <button key={ref.offset ?? index} type="button"
            onClick={() => select(target.id)} title={target.path}>{ref.label} · {tagName(target)}</button>)}
        </div>
      </details>}
      <details className="viewport-tag-more">
        <summary>More</summary>
        <div className="viewport-tag-actions">
          {item && selectedTag && onFullEditor && <button type="button" onClick={() => onFullEditor(selectedTag.id)}>Open item collection</button>}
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
