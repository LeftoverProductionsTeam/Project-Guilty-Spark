import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import { firstPersonClipSource, fieldValue, classNames, effectiveReferenceId, setTagValue, shortPath } from '../editor';
import { useMapState } from '../mapSession';
import MaterialBitmapSwap, { materialBitmapField, materialBitmapFields, materialBitmapRole } from './MaterialBitmapSwap';
import type { MapInspection, Project, Tag, TagField } from '../types';
import TagFields from './TagFields';
import NativeTagOperations from './NativeTagOperations';
import BitmapPreview from './BitmapPreview';
import SmartEditPanel from './SmartEditPanel';
import { Pill } from './ui';
import '../viewportAssets.css';
import TagRenamePanel from './TagRenamePanel';
import { renamedTagPath } from '../tagRenames';

const NativeModelPreview = lazy(() => import('./NativeModelPreview'));

export default function ViewportTags({
  project, inspection, requestedTagId, requestRevision, requestedMaterial, edit, notify, onFullEditor,
  onSave, onSelectMap, instance, materialStatus, onBitmapChange, sourceTitle, dirty = false, materialsOnly = false, localPreview, emptySelectionMessage,
}: {
  dirty?: boolean;
  emptySelectionMessage?: string;
  materialsOnly?: boolean;
  localPreview?: (shader:Tag) => import('./MaterialBitmapSwap').LocalBitmapPreview | undefined;
  sourceTitle?: string;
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
  const [savedSelected, select] = useMapState<number | null>(project.id, 'viewport.tags.selected', null);
  const [advanced, setAdvanced] = useMapState(project.id, 'viewport.tags.offsets', false);
  const [materialSelection, setMaterialSelection] = useState<{request:string;id:number} | null>(null);
  const tagsById = useMemo(() => new Map(inspection.tags.map(tag => [tag.id, tag])), [inspection.tags]);
  const request = JSON.stringify([project.id, inspection.sha256, requestedTagId, requestRevision]);
  const applied = useRef<string | null>(null);
  const [trail, setTrail] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [workingTag, setWorkingTag] = useState<number | null>(null);
  const selected=materialsOnly ? requestedTagId : applied.current!==request && requestRevision>0 ? requestedTagId : savedSelected;
  useEffect(() => {
    if (materialsOnly||applied.current === request || requestedTagId === null && requestRevision===0) return;
    applied.current = request;
    setTrail([]);
    setQuery('');
    select(requestedTagId!==null&&tagsById.has(requestedTagId)?requestedTagId:null);
  }, [request, requestedTagId, requestRevision, tagsById, select, materialsOnly]);
  const [itemSelection, setItemSelection] = useState<{request:string;id:number} | null>(null);
  const selectedTag = selected === null ? undefined : tagsById.get(selected);
  function openTag(id: number) {
    if (selected === id || !tagsById.has(id)) return;
    if (selected !== null) setTrail(previous => [...previous, selected]);
    setQuery('');
    select(id);
  }
  function backToTag() {
    const back = trail.at(-1) ?? requestedTagId;
    setTrail(previous => previous.slice(0, -1));
    setQuery('');
    select(back);
  }
  const itemIds = selectedTag?.class === 'itmc' ? new Set(selectedTag.references.map(ref =>
    effectiveReferenceId(project, selectedTag, ref))) : new Set<number>();
  const items = [...itemIds].flatMap(id => {
    const item = tagsById.get(id);
    return item && item.id !== selectedTag?.id ? [item] : [];
  });
  const item = items.find(tag => itemSelection?.request === request && tag.id === itemSelection.id) ?? items[0];
  const tag = item ?? selectedTag;
  const [copyFrom,setCopyFrom]=useState<number|null>(null);
  const [previewWeapon,setPreviewWeapon]=useState<number|null>(null);
  const fpRef=tag?.class==='weap'?tag.references.find(ref=>ref.label==='First-person model'):undefined;
  const fpModel=tag&&fpRef?tagsById.get(effectiveReferenceId(project,tag,fpRef)):undefined;
  const firstPerson = !!tag && previewWeapon===tag.id && !!fpModel && !fpModel.external;
  const clips=useMemo(()=>firstPerson ? firstPersonClipSource(inspection.tags,fpModel,tag) : undefined,
    [firstPerson,inspection.tags,fpModel,tag]);
  const materialScope = firstPerson ? JSON.stringify([request,tag.id,fpModel.id]) : request;
  const [previewMaterials,setPreviewMaterials]=useState<{scope:string;ids:number[]}>();
  const captureMaterials=useCallback((ids:number[])=>setPreviewMaterials({scope:materialScope,ids}),[materialScope]);
  const bitmapPreview=useMemo(()=>{
    if(previewWeapon===null)return;
    const swaps=project.tagEdits.flatMap(edit=>{
      const role=materialBitmapRole(edit.fieldKey);
      return role?[{shader:edit.tagId,role,bitmap:edit.value}]:[];
    });
    return swaps.length?{project:{id:project.id,source:project.source},swaps}:undefined;
  },[previewWeapon,project.id,project.source,project.tagEdits]);
  const modelRanges = (id: number | undefined) => id === undefined ? undefined : inspection.modelMeshes?.[id]?.materialRanges;
  const ranges = modelRanges(tag?.id) ?? modelRanges(selectedTag?.id) ?? [];
  const counts = new Map<number, number>();
  for (const range of ranges) counts.set(range.shaderTagId, (counts.get(range.shaderTagId) ?? 0) + range.indexCount);
  // A weapon's pickup mesh often uses completely different shaders from its view model.
  // While a preview is loading, never offer the pickup's slots as a fallback.
  const materialIds = firstPerson
    ? (previewMaterials?.scope===materialScope ? previewMaterials.ids : [])
    : [...counts].sort(([,a],[,b]) => b-a).map(([id])=>id);
  const materials = materialIds.flatMap(id => { const shader = tagsById.get(id); return shader ? [shader] : []; });
  const tagName = (target: Tag) => shortPath(renamedTagPath(project, target));
  const normalizedQuery = query.trim().toLowerCase();
  const matchingTags = normalizedQuery ? inspection.tags.filter(candidate =>
    [renamedTagPath(project, candidate), candidate.class, classNames[candidate.class] ?? '']
      .some(label => label.toLowerCase().includes(normalizedQuery))) : [];
  const tagBrowser = (
    <section className="viewport-tag-browser" aria-label="Find any map tag">
        <input type="search" aria-label="Find any map tag" placeholder="Tag name, path or class" value={query}
          onChange={event => setQuery(event.currentTarget.value)} />
        {normalizedQuery && <div className="viewport-tag-related" aria-label="Matching map tags">
          {matchingTags.slice(0, 60).map(candidate => <button type="button" key={candidate.id}
            title={renamedTagPath(project, candidate)} onClick={() => openTag(candidate.id)}>
            {tagName(candidate)} · {classNames[candidate.class] ?? candidate.class}
          </button>)}
          {matchingTags.length === 0 && <small role="status">No matching tags</small>}
          {matchingTags.length > 60 && <small role="status">Showing 60 of {matchingTags.length} matches</small>}
        </div>}
    </section>
  );
  if (!tag && materialsOnly) return null;
  if (!tag) return <div className="viewport-tags" data-history-project={project.id}>
    {tagBrowser}
    <p>{emptySelectionMessage??'Select an object or find a tag in this map.'}</p>
  </div>;
  const shader = materialBitmapField(tag) ? tag : materials.length
    ? materials.find(shader => materialSelection?.request === materialScope && shader.id === materialSelection.id) ??
      materials.find(shader => !firstPerson && selected === requestedTagId && shader.id === requestedMaterial) ??
      materials.find(shader => materialBitmapField(shader)) ?? materials[0]
    : undefined;
  const bitmapFields = materialBitmapFields(shader);
  const collisionRef = tag.references.find(ref => ref.class === 'coll' && ref.label === 'Collision model');
  const collision = collisionRef ? tagsById.get(effectiveReferenceId(project, tag, collisionRef)) : undefined;
  const healthFields = collision?.fields.filter(field => field.key === 'maximum-body-vitality' || field.key === 'maximum-shield-vitality') ?? [];
  const links = tag.references.flatMap(ref => {
    const target = tagsById.get(effectiveReferenceId(project, tag, ref));
    const directControl = tag.fields.some(field => field.kind === 'reference' && field.offset === ref.offset);
    return target && target.id !== tag.id && !directControl
      ? [{ref, target}] : [];
  });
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
  const editedMaterials=new Set(project.tagEdits.filter(e=>materialBitmapRole(e.fieldKey)).map(e=>e.tagId));
  const copyLayers=shader?.id===copyFrom;
  const baseField=shader?.fields.find(f=>f.kind==='reference'&&f.key==='shader-base-bitmap'&&f.targetClass==='bitm');
  const base=shader&&baseField?fieldValue(project,shader,baseField):undefined;
  // Copy only slots that exist on both shaders. Mask channels differ between
  // shader classes, so only the colour texture may cross shader types.
  const otherSurfaces=materials.flatMap(material=>{
    if(!shader||material.id===shader.id)return [];
    const changes=materialBitmapFields(material).flatMap(field=>{
      if(field.targetClass!=='bitm'||(field.key!=='shader-base-bitmap'&&
        (!copyLayers||material.class!==shader.class)))return [];
      const source=bitmapFields.find(f=>f.key===field.key&&f.targetClass==='bitm');
      if(!source)return [];
      const value=fieldValue(project,shader,source);
      return tagsById.get(value)?.class==='bitm'&&fieldValue(project,material,field)!==value
        ?[{field,value}]:[];
    });
    return changes.length?[{material,changes}]:[];
  });
  const materialControls = <>
      {items.length > 1 && <label className="viewport-tag-picker">
        <span>Item</span>
        <select aria-label="Pickup item" value={item?.id ?? ''}
          onChange={event => setItemSelection({request, id:Number(event.currentTarget.value)})}>
          {items.map(item => <option key={item.id} value={item.id} title={item.path}>{tagName(item)}</option>)}
        </select>
      </label>}
      {materials.length > 1 && (
        <label className="viewport-tag-picker">
          <span>Material</span>
          <select aria-label="Object material" value={shader?.id ?? ''}
            onChange={event => {setCopyFrom(null);setMaterialSelection({request:materialScope, id:Number(event.currentTarget.value)});}}>
            {materials.map(shader => <option key={shader.id} value={shader.id} title={shader.path}>{editedMaterials.has(shader.id)?'✓ ':''}{tagName(shader)}</option>)}
          </select>
        </label>
      )}
      {materials.length>1&&<small>{materials.filter(m=>editedMaterials.has(m.id)).length} of {materials.length} materials edited</small>}
      {inspection.header.version===609 && shader && editedMaterials.has(shader.id) &&
        <small>Save, then use Build &amp; playtest with matching Custom Edition tags to include these textures.</small>}
      {shader&&!bitmapFields.length&&<small>This material has no editable image slots.</small>}
      {materials.length>1&&bitmapFields.length>1&&shader&&materials.some(m=>m.id!==shader.id&&m.class===shader.class)&&
        <label><input type="checkbox" checked={copyLayers} onChange={e=>setCopyFrom(e.target.checked?shader.id:null)}/> Include matching detail and mask layers</label>}
      {base!==undefined&&shader&&!localPreview?.(shader)?.file&&tagsById.get(base)?.class==='bitm'&&otherSurfaces.length>0&&
        <button type="button" className="small-button" title={'Also changes every object using '+otherSurfaces.map(s=>s.material.path).join(', ')}
          onClick={()=>{
            try {
              let next=project;
              for(const {material,changes} of otherSurfaces)
                for(const {field,value} of changes)next=setTagValue(next,material,field,value);
              edit(next,'Match textures across shared materials');
              for(const {material} of otherSurfaces)localPreview?.(material)?.clear();
              onBitmapChange?.();
            }catch(reason){notify(String(reason));}
          }}>{copyLayers?'Copy matching textures':'Copy base texture'} to {otherSurfaces.length} other shared {otherSurfaces.length===1?'material':'materials'}</button>}
      {shader && bitmapFields.map(field => <MaterialBitmapSwap key={shader.id + ':' + field.key} project={project} shader={shader}
        field={field} tags={inspection.tags} localPreview={field.key==='shader-base-bitmap'?localPreview?.(shader):undefined}
        nativeEdit={{version:inspection.header.version,dirty,scope:request}}
        change={(field,value) => change(shader,field,value)} />)}
  </>;
  if(materialsOnly){
    if(!bitmapFields.length&&!materials.length)return null;
    return <section className="viewport-tags selection-materials" aria-label="Textures & materials">
      <strong>Textures & materials</strong>
      {materials.length<=1&&<small>Edits affect all uses of this material.</small>}
      {materialControls}
      {shader && materialStatus?.[shader.id] && <div role="status" className="viewport-material-status">{materialStatus[shader.id]}</div>}
    </section>;
  }
  return (
    <div className="viewport-tags" data-history-project={project.id}>
      <div className="viewport-tag-heading">
        {(trail.length > 0 || selected !== requestedTagId && requestedTagId !== null) && (
          <button type="button" onClick={backToTag} title="Back to previous tag" aria-label="Back to previous tag">←</button>
        )}
        {trail.length > 1 && requestedTagId !== null && selected !== requestedTagId && (
          <button type="button" onClick={() => { setTrail([]); setQuery(''); select(requestedTagId); }}
            title="Return to selected object" aria-label="Return to selected object">⌂</button>
        )}
        <strong title={renamedTagPath(project,tag)}>{tagName(tag)}</strong>
        <Pill>{classNames[tag.class] ?? tag.class}</Pill>
      </div>
      <small>Edits affect every use of this tag.</small>
      {sourceTitle && <div className="viewport-tag-source" title={sourceTitle}>{sourceTitle}</div>}
      {tagBrowser}
      {fpRef && tag.fields.some(field=>field.offset===fpRef.offset) && <div className="viewport-tag-fields"><TagFields project={project} tag={tag} tags={inspection.tags} compact
        advanced={advanced} firstPersonField="only" change={(field,value) => change(tag,field,value)} onNavigate={openTag} /></div>}
      {fpRef&&fpModel&&project.source&&<div className="gs-first-person">
        <button type="button" disabled={fpModel.external||!['mod2','mode'].includes(fpModel.class)}
          aria-expanded={previewWeapon===tag.id} onClick={()=>setPreviewWeapon(previewWeapon===tag.id?null:tag.id)}>
          {fpModel.external?'First-person model unavailable':previewWeapon===tag.id?'Hide first-person model':'Preview first-person model'}
        </button>
        {firstPerson && fpModel.id!==fpRef.targetId && <small>{clips
          ? 'Previewing '+tagName(clips.weapon)+' animations. The weapon’s saved animation stays unchanged.'
          : 'Static preview. No single matching animation set was found.'}</small>}
        {previewWeapon===tag.id&&!fpModel.external&&<div className="gs-weapon-view">
          <Suspense fallback={<small>Loading model…</small>}><NativeModelPreview key={materialScope} onMaterials={captureMaterials}
            asset={{tagId:fpModel.id,sourceProjectId:project.id,sourceSha256:project.source.sha256}}
            environment={project.worldEnvironment} bitmapPreview={bitmapPreview} reflectionEdits={project.tagEdits}
            animate={!!clips}
            firstPersonWeaponId={clips?.weapon.id}/></Suspense>
        </div>}
      </div>}
      {materials.length || bitmapFields.length ? <details key={tag.id} className="viewport-tag-section"><summary>Textures &amp; materials{firstPerson?' · First person':fpRef?' · World':''}</summary>{materialControls}</details> : materialControls}
      {shader && shader.id !== tag.id && !bitmapFields.length && <button type="button" onClick={() => openTag(shader.id)}>Open material tag</button>}
      {instance && selected===requestedTagId && <button className="viewport-placement-action" title={instance.name} disabled={instance.busy} onClick={instance.onEdit}>{instance.busy?'Opening placement…':'Edit this native placement'}</button>}
      {shader && materialStatus?.[shader.id] && <div role="status" className="viewport-material-status">{materialStatus[shader.id]}</div>}
      {tag.class==='bitm' && <BitmapPreview key={project.id+':'+tag.id} project={project} tagId={tag.id}/>}
      {collision && healthFields.length > 0 && <div className="viewport-tag-fields" aria-label="Health"
        title="Health settings are shared by objects using this collision model.">
        <TagFields project={project} tag={{...collision,fields:healthFields}} tags={inspection.tags} compact
          advanced={advanced} change={(field,value) => change(collision,field,value)} />
      </div>}
      {!!tag.fields.length && <div className="viewport-tag-fields"><TagFields project={project} tag={tag} tags={inspection.tags} compact hideMaterialBitmap firstPersonField={fpRef?'omit':undefined} advanced={advanced} change={(field,value) => change(tag,field,value)} onNavigate={openTag} /></div>}
      {tag.class!=='bitm' && !tag.fields.length && onFullEditor && <button onClick={() => onFullEditor(tag.id)}>Open in full Tag editor</button>}
      {links.length > 0 && <details className="viewport-tag-section"><summary>Related tags · {links.length}</summary>
        <div className="viewport-tag-related">
          {links.map(({ref,target}, index) => <button key={ref.offset ?? index} type="button"
            onClick={() => openTag(target.id)} title={target.path}>{ref.label} · {tagName(target)}</button>)}
        </div>
      </details>}
      <section className="viewport-tag-section" aria-label="Tag actions">
        <div className="viewport-tag-actions">
          {item && selectedTag && onFullEditor && <button type="button" onClick={() => onFullEditor(selectedTag.id)}>Open item collection</button>}
          {onSave && dirty && <button onClick={() => void onSave().catch(reason => notify(String(reason)))}>Save tag changes</button>}
          {onFullEditor && !!tag.fields.length && <button onClick={() => onFullEditor(tag.id)}>Open in full Tag editor</button>}
          {!!tag.fields.length && <label><input type="checkbox" checked={advanced} onChange={event => setAdvanced(event.currentTarget.checked)} /> Show offsets</label>}
        </div>
        <TagRenamePanel key={tag.id} project={project} inspection={inspection} tag={tag} edit={edit}/>
        {(tag.class === 'ctrl' || tag.class === 'mach') && <>
          <button type="button" aria-expanded={workingTag === tag.id}
            onClick={() => setWorkingTag(workingTag === tag.id ? null : tag.id)}>
            {workingTag === tag.id ? 'Close' : 'Edit'} native {tag.class === 'ctrl' ? 'terminal' : 'machine'} behavior
          </button>
          {workingTag === tag.id && <NativeTagOperations inline key={tag.id} label="Native behavior" project={project} tagId={tag.id} dirty={dirty} />}
        </>}
        <SmartEditPanel project={project} onSave={onSave} onSelectMap={onSelectMap} notify={notify}/>
      </section>
    </div>
  );
}
