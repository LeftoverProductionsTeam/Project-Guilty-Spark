import { useBitmapChanges } from '../useBitmapChanges';
import NativeModelPreview from './NativeModelPreview';
import type { VrPointPreview } from './NativeModelMarkers';
import BitmapPreview from './BitmapPreview';
import MaterialBitmapSwap, { ModelTextureCopy, materialBitmapField, materialBitmapFields, materialBitmapRole } from './MaterialBitmapSwap';
import { catalogAssets } from '../forge';
import TagFields from './TagFields';
import {isReflectionField} from '../nativeShaderTextures';
import HudEditor from './HudEditor';
import {isNativeHud,type HudDuplicateSource} from '../nativeHud';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, ChevronRight, FileCode2, GitBranch, RotateCcw, Search, Sparkles } from 'lucide-react';
import type { LibraryEntry, MapInspection, Project, Tag, TagField } from '../types';
import {
  classNames,
  effectiveReferenceId,
  fieldValue,
  formatNumber,
  setTagValue,
  shortPath,
  lookupTag, tagIndex, firstPersonClipSource,
} from '../editor';
import { Empty, Notice, Pill } from './ui';
import Sound from './Sound';
import SoundAudition from './SoundAudition';
import TagLineageInspector from './TagLineageInspector';
import TagMigrationReviewPanel from './TagMigrationReviewPanel';
import TagDuplicatePanel from './TagDuplicatePanel';
import type { CueName, LocalCueReference } from '../interfacePreferences';
import { createTagExchangeBundle } from '../haloExchange';
import { downloadLocalText } from '../exportHelpers';
import { call, native } from '../api';
import {useMapState,writeMapSession} from '../mapSession';
import BaboonTools from './BaboonTools';
import {applyComparedField, tagIdentity} from '../compare';
import type {BaboonProjectFieldReview} from '../baboon';
import NativeTagOperations from './NativeTagOperations';
import SmartEditPanel from './SmartEditPanel';
import TagRenamePanel from './TagRenamePanel';
import { renamedTagPath, normalizeTagPath as assetSearchText, searchMapTags } from '../tagRenames';
import { WorkspacePanel, useWorkspaceFileActions } from './WorkspacePanels';
import { collisionMaterialOwner, defaultTagContext, inspectTagContexts, isTagContext, TAG_CONTEXTS } from '../tagContexts';
import type { TagContext } from '../tagContexts';
import LogicEvents from './LogicEvents';
import '../tagWorkspace.css';
export default function Tags({
  project,
  inspection,
  entries,
  onSelectMap,
  edit,
  notify,
  focusTagId,
  onFocusHandled,
  onAssignSound,
  onImportSound,
  onResources,
  onNativeEditor,
  onLevelEditor,
  onBipedAnimations,
  onBuild,
  hasUnsavedChanges = false,
  onSave,
}: {
  project: Project;
  inspection: MapInspection | null;
  entries: LibraryEntry[];
  onSelectMap: (id: string) => void;
  edit: (p: Project, d: string) => void | boolean;
  notify: (m: string) => void;
  focusTagId?: number | null;
  onFocusHandled?: () => void;
  onImportSound?: () => Promise<void>;
  onAssignSound?: (cue: CueName, ref: LocalCueReference) => void;
  onResources?: () => void;
  onNativeEditor?: () => void;
  onLevelEditor?: () => void;
  onBipedAnimations?: (tagId: number) => void;
  onBuild?: () => void;
  hasUnsavedChanges?: boolean;
  onSave?: () => Promise<void>;
}) {
  const [query, setQuery] = useMapState(project.id,'tags.query','');
  const [filter, setFilter] = useMapState(project.id,'tags.filter','all');
  const [selected, setSelected] = useMapState<number | null>(project.id,'tags.selection',
    inspection?.tags.find((t) => t.class === 'weap')?.id ?? inspection?.tags[0]?.id ?? null,
  );
  const [pages,setPages]=useMapState<Record<string,number>>(project.id,'tags.pages',{});
  const [expanded, setExpanded] = useMapState<Record<string,boolean>>(project.id,'tags.classes',{});
  const [advanced, setAdvanced] = useMapState(project.id,'tags.advanced',false);
  const [firstPersonView, setFirstPersonView] = useMapState(project.id, 'tags.preview.firstPerson', false);
  const [animatePreview,setAnimatePreview] = useMapState(project.id,'tags.preview.animation',false);
  const [contexts,setContexts] = useMapState<Record<string,TagContext>>(project.id,'tags.contexts',{});
  const [relatedSelection,setRelatedSelection] = useMapState<Record<string,number|string>>(project.id,'tags.context-selection',{});
  const [openedContexts,setOpenedContexts] = useState<Record<string,true>>({});
  const [hudReview,setHudReview]=useState<{key:string;source:HudDuplicateSource}|null>(null);
  const [vrPointPreview, setVrPointPreview] = useState<{ tagId: number; point: VrPointPreview } | null>(null);
  const [previewMaterials,setPreviewMaterials] = useState<{key:string;ids:number[]}|null>(null);
  const [exchangeOpen,setExchangeOpen]=useState(false);
  const listRequest=useRef(0);
  const [extractingTag,setExtractingTag] = useState<number|null>(null);
  const [exchangeJobs,setExchangeJobs] = useState<{
    jobId:string;sourceProjectId:string;sourceEngine:string;sourceVersion:number;
    sourceSha256:string;requestedTag:string;fileCount:number;totalBytes:number;
  }[]>([]);
  const compatibleJobs=exchangeJobs.filter(job=>job.sourceProjectId!==project.id &&
    job.sourceEngine===project.source?.engine && job.sourceVersion===project.source?.cacheVersion);
  const [selectedExchange,setSelectedExchange]=useState('');
  const [stagingTag,setStagingTag]=useState(false);
  const [stagedReceipt,setStagedReceipt]=useState<{
    jobId:string;tagRoot:string;fileCount:number;totalBytes:number;notice:string;status:string;
  }|null>(null);
  const [extractionReceipt,setExtractionReceipt] = useState<{
    sourceKey:string;jobId:string;tagRoot:string;files:{path:string;bytes:number;sha256:string}[];
    totalBytes:number;status:string;requestedTag:string;notice:string;
  }|null>(null);
  function applyNativeFields(review: BaboonProjectFieldReview) {
    const tag = inspection?.tags.find(item => item.id === review.tagId);
    if (!tag || !inspection || selected !== review.tagId)
      throw Error('Select the reviewed tag in the original map before applying its values.');
    const revised = review.fields.reduce((current, field) => applyComparedField(current, inspection, {
      projectId: review.projectId, sourceSha256: review.sourceSha256, tagId: tag.id,
      tagKey: tagIdentity(tag), fieldKey: field.key, kind: 'f32', before: field.before, after: field.after,
    }), project);
    return edit(revised, 'Apply reviewed native tag values') !== false;
  }
  const sourceKey=JSON.stringify([project.id,inspection?.sha256,selected]);
  async function refreshTagExchanges() {
    if (!native) return;
    const request=++listRequest.current;
    try {
      const result=await call<typeof exchangeJobs>('list_tag_exchanges');
      if(request!==listRequest.current)return;
      setExchangeJobs(result);
      setSelectedExchange(id=>result.some(row=>row.jobId===id)?id:'');
    } catch(error) {notify(`Could not list extracted tag sources: ${String(error)}`);}
  }
  useEffect(() => {
    if(exchangeOpen&&native) void refreshTagExchanges();
    return ()=>{listRequest.current++;};
  }, [exchangeOpen,project.id,inspection?.sha256]);
  useEffect(() => {
    setSelectedExchange('');
    setStagedReceipt(null);
  }, [project.id,inspection?.sha256]);
  useEffect(() => {
    if (focusTagId !== null && focusTagId !== undefined && inspection?.tags.some((tag) => tag.id === focusTagId)) {
      navigateToTag(focusTagId);
      onFocusHandled?.();
    }
  // Navigation is keyed to the explicitly requested tag or imported source, not every list render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTagId, inspection?.sha256]);
  const tags = inspection?.tags ?? [];
  const changeBitmap=useBitmapChanges({project,tags,edit,notify});
  const selectedTag = lookupTag(tags,selected);
  const hasHudEdits=project.tagEdits.some(change=>change.fieldKey.startsWith('hud:'));
  const objects: Record<string,string> = {
    weap:'Weapon', proj:'Projectile', bipd:'Biped', scen:'Scenery', vehi:'Vehicle', eqip:'Equipment',
    garb:'Garbage', mach:'Machine', ctrl:'Control', lifi:'Light fixture', plac:'Placeholder', ssce:'Sound scenery',
  };
  const fromClass = selectedTag?.class ?? '';
  const destinations = Object.entries(objects[fromClass] ? objects : fromClass==='mode' ? {mod2:'PC model'} :
    fromClass==='mod2' ? {mode:'Xbox model'} : fromClass==='scex' ? {schi:'Chicago shader'} : {}).filter(([id])=>id!==fromClass);
  async function extractSelectedTag(targetClass?: string) {
    if (!selectedTag) return;
    setExchangeOpen(true);
    setExtractingTag(selectedTag.id);
    setExtractionReceipt(null);
    try {
      const receipt = await call<NonNullable<typeof extractionReceipt>>(
        'extract_selected_tag_tree',
        {
          targetClass,
          projectId: project.id,
          tagId: selectedTag.id,
        },
      );
      setExtractionReceipt({...receipt,sourceKey});
      await refreshTagExchanges();
      notify(
        `Extracted ${receipt.requestedTag} and its related files (${receipt.files.length} total) to a separate folder.`,
      );
    } catch (error) {
      notify(`Could not extract this tag: ${String(error)}`);
    } finally {
      setExtractingTag(null);
    }
  }
  useWorkspaceFileActions('tags:'+project.id,selectedTag ? [
    {id:'export-tag',label:'Export tag + dependencies…',hint:'Extract original source tags through Invader. Staged edits require their native build first.',disabled:!native||!project.source||extractingTag!==null,run:()=>{chooseContext('Native Output');void extractSelectedTag();}},
    {id:'tag-native-output',label:'Tag native output…',run:()=>chooseContext('Native Output')},
  ]:[]);
  const contextKey = `${inspection?.sha256}:${selectedTag?.id}`;
  const context = isTagContext(contexts[contextKey]) ? contexts[contextKey] : selectedTag ? defaultTagContext(selectedTag) : 'Properties';
  const hudReviewKey = project.id+":"+contextKey;
  const chooseContext = (value: TagContext) => setContexts(previous => ({...previous,[contextKey]:value}));
  useEffect(()=>{setOpenedContexts(previous=>({...previous,[`${contextKey}:${context}`]:true}));},[contextKey,context]);
  const openedContext = (value:TagContext) => context===value||!!openedContexts[`${contextKey}:${value}`];
  const related = useMemo(() => selectedTag && inspection ? inspectTagContexts(project,inspection,selectedTag) : null,
    [inspection,selectedTag,project.source?.sha256,project.tagEdits]);
  const appearanceOwner = useMemo(() => selectedTag && inspection ? collisionMaterialOwner(project,inspection,selectedTag) : undefined,
    [inspection,selectedTag,project.source?.sha256,project.tagEdits]);
  const appearanceTag = appearanceOwner ?? selectedTag;
  const materialRelated = useMemo(() => appearanceOwner && inspection ? inspectTagContexts(project,inspection,appearanceOwner) : related,
    [appearanceOwner,inspection,related,project.source?.sha256,project.tagEdits]);
  const relatedTag = (kind:string, options:Tag[]) => options.find(tag=>tag.id===relatedSelection[`${contextKey}:${kind}`])??options[0];
  const firstPersonReference = selectedTag?.class === 'weap'
    ? selectedTag.references.find(reference => reference.label === 'First-person model') : undefined;
  const fpTarget = selectedTag && firstPersonReference ? lookupTag(tags,effectiveReferenceId(project,selectedTag,firstPersonReference)) : undefined;
  const firstPersonModel = fpTarget && ['mod2','mode'].includes(fpTarget.class) && !fpTarget.external ? fpTarget : undefined;
  const firstPerson = (context==='Animation'||context==='Materials') && firstPersonView && !!firstPersonModel;
  const viewKey = firstPerson ? contextKey+':fp:'+firstPersonModel.id : contextKey;
  const captureMaterials=useCallback((ids:number[])=>setPreviewMaterials({key:viewKey,ids}),[viewKey]);
  const previewShaderIds=previewMaterials?.key===viewKey?previewMaterials.ids:[];
  const modelRanges = !firstPerson && appearanceTag ? inspection?.modelMeshes?.[appearanceTag.id]?.materialRanges : undefined;
  const materials = useMemo(() => {
    const used = new Set([...previewShaderIds, ...(modelRanges ?? []).map(range => range.shaderTagId)]);
    const choices = new Map<number, Tag>();
    for (const tag of tags) if (used.has(tag.id) && (tag.shaderPreview || materialBitmapField(tag))) choices.set(tag.id,tag);
    if (firstPerson) return [...choices.values()];
    if (selectedTag && (selectedTag.shaderPreview || materialBitmapField(selectedTag))) choices.set(selectedTag.id,selectedTag);
    for (const tag of materialRelated?.materials ?? []) choices.set(tag.id,tag);
    return [...choices.values()];
  }, [materialRelated, previewMaterials, viewKey, firstPerson, modelRanges, selectedTag, tags]);
  const materialKey=firstPerson?'material:'+firstPersonModel.id:'material';
  const material = relatedTag(materialKey,materials);
  const materialField = materialBitmapField(material);
  const ownBitmapField = materialBitmapField(selectedTag);
  const bitmaps=useMemo(()=>material?material.references.flatMap(reference=>{
    const target=reference.class==='bitm'?lookupTag(tags,effectiveReferenceId(project,material,reference)):undefined;
    return target?.class==='bitm'?[target]:[];
  }).filter((tag,index,values)=>values.findIndex(value=>value.id===tag.id)===index):firstPerson?[]:materialRelated?.bitmaps??[],[firstPerson,material,materialRelated,inspection,project.tagEdits]);
  const [bitmapQuery,setBitmapQuery]=useState('');
  const [liveBitmap,setLiveBitmap]=useState<{context:string;shader:number;bitmap:number}|null>(null);
  const replacementBitmaps=useMemo(()=>tags.filter(t=>t.class==='bitm'&&t.path.toLowerCase().includes(bitmapQuery.trim().toLowerCase())).slice(0,100),[tags,bitmapQuery]);
  const bitmap = relatedTag(`bitmap:${material?.id??'asset'}`,bitmaps);
  const [inspectPixels,setInspectPixels] = useState(false);
  const sound = relatedTag('sound',related?.sounds??[]);
  const logicPlacements = project.quickForge?.placements.filter(placement=>placement.tagId===selectedTag?.id&&placement.sourceProjectId===project.id&&placement.sourceSha256===project.source?.sha256)??[];
  const logicPlacement = logicPlacements.find(placement=>placement.id===String(relatedSelection[`${contextKey}:logic`]))??logicPlacements[0];
  useEffect(()=>{
    if(focusTagId!=null&&selectedTag?.id!==focusTagId)return;
    if(new URLSearchParams(location.search).get('panel')==='object-tags'&&selectedTag)
      writeMapSession(project.id,'viewport.tags.selected',selectedTag.id);
  },[project.id,selectedTag?.id,focusTagId]);
  const markerModelId = selectedTag?.references.find(reference => reference.label === 'Model')?.targetId;
  const modelTag = lookupTag(tags,markerModelId);
  const markerModel = modelTag?.class==='mod2'&&!modelTag.external?modelTag:undefined;
  const clipModel=firstPerson ? firstPersonModel : context==='Animation' ? selectedTag : undefined;
  const clips=useMemo(()=>firstPersonClipSource(tags,clipModel,selectedTag),[tags,clipModel,selectedTag]);
  const vrPointPreviewTag = selectedTag?.id;
  const updateVrPointPreview = useCallback((point: VrPointPreview | null) => {
    setVrPointPreview(point && vrPointPreviewTag != null ? { tagId: vrPointPreviewTag, point } : null);
  }, [vrPointPreviewTag]);
  const canAnimate = !!clips || (!firstPerson && selectedTag?.references.some(reference => reference.label === 'Animation graph'));
  const previewTag = firstPerson ? firstPersonModel : context === 'Materials' ? appearanceTag : selectedTag;
  const selectedModel = useMemo(
    () =>
      previewTag && ['mod2','mode'].includes(previewTag.class) && project.source
        ? { tagId: previewTag.id, sourceProjectId: project.id, sourceSha256: project.source.sha256 }
        : catalogAssets({ project, inspection }).find((asset) => asset.tagId === previewTag?.id),
    [project.id, project.source?.sha256, inspection, previewTag?.id],
  );
  const bitmapSource = useMemo(() => ({id:project.id,source:project.source}), [project.id,project.source]);
  const temporaryShader = material && !materialField && liveBitmap?.context === contextKey && liveBitmap.shader === material.id ? liveBitmap.shader : undefined;
  const temporaryBitmap = temporaryShader !== undefined ? liveBitmap?.bitmap : undefined;
  const bitmapPreview = useMemo(() => {
    if (!selectedModel) return undefined;
    const swaps = project.tagEdits.flatMap(edit => {
      const role = materialBitmapRole(edit.fieldKey);
      return role ? [{shader:edit.tagId, bitmap:edit.value, role, name:shortPath(lookupTag(tags,edit.tagId)?.path??"")}] : [];
    });
    if (temporaryShader !== undefined && temporaryBitmap !== undefined) {
      const current=swaps.find(slot=>slot.shader===temporaryShader&&slot.role==='base');
      if(current)current.bitmap=temporaryBitmap;
      else swaps.push({shader:temporaryShader, bitmap:temporaryBitmap, role:'base',name:shortPath(lookupTag(tags,temporaryShader)?.path??"")});
    }
    return swaps.length ? {project:bitmapSource,swaps} : undefined;
  }, [selectedModel,project.tagEdits,temporaryShader,temporaryBitmap,bitmapSource,tags]);
  const particlePaths=useMemo(()=>{
    const cls=selectedTag?.class;
    if(cls!=='effe'&&cls!=='part'&&cls!=='pctl')return;
    const paths:Record<string,string[]>={};
    const kinds:Record<string,string>=cls==='effe'?{
      part:'particle',pctl:'particle_system',deca:'decal',ligh:'light','jpt!':'damage_effect','snd!':'sound',
      obje:'object',scen:'scenery',garb:'garbage',eqip:'equipment',weap:'weapon',vehi:'vehicle',
      bipd:'biped',proj:'projectile',mach:'device_machine',ctrl:'device_control',lifi:'device_light_fixture',
      ssce:'sound_scenery',plac:'placeholder',
    }:{pphy:'point_physics'};
    for(const [kind,extension] of Object.entries(kinds)){
      const unique=new Map<string,boolean>();
      for(const tag of tagIndex(tags).byClass.get(kind)??[]){
        const path=tag.path.replaceAll('\\','/').toLowerCase()+'.'+extension;
        unique.set(path,!unique.has(path));
      }
      paths[extension]=[...unique.keys()].filter(path=>unique.get(path)).sort();
    }
    return paths;
  },[tags,selectedTag?.class]);
  const impactEffects=useMemo(()=>{
    if(selectedTag?.class!=='proj')return;
    const paths=new Map<string,number|null>();
    for(const tag of tagIndex(tags).byClass.get('effe')??[]){
      const path=tag.path.replaceAll('\\','/').toLowerCase()+'.effect';
      paths.set(path,paths.has(path)?null:tag.id);
    }
    return {paths:[...paths.keys()].filter(path=>paths.get(path)!=null).sort(),ids:paths};
  },[tags,selectedTag?.class]);
  const classes = useMemo(() => [...tagIndex(tags).byClass.keys()].sort(), [tags]);
  const edited=useMemo(()=>new Set(project.tagEdits.map(e=>e.tagId)),[project.tagEdits]);
  const term=assetSearchText(query.trim());
  const {matches:shown,paths}=useMemo(()=>searchMapTags(
    filter==='all'?tags:tagIndex(tags).byClass.get(filter)??[],term,project.tagRenames
  ),[tags,term,filter,project.tagRenames]);
  const grouped=useMemo(()=>{const groups=new Map<string,Tag[]>();for(const tag of shown){const group=groups.get(tag.class)??[];group.push(tag);groups.set(tag.class,group);}return [...groups].sort(([a],[b])=>a.localeCompare(b));},[shown]);
  // Referenced tags are often outside the active class/search filters.
  // Make the destination visible in the left browser, not just the inspector.
  function navigateToTag(id: number, nextContext?: TagContext) {
    const tag = lookupTag(tags,id);
    if (!tag) return;
    setPages({});
    setQuery('');
    setFilter('all');
    // A large class might contain hundreds of entries. Do not hide a linked
    // target behind the default pagination limit.
    setExpanded(old=>({...old,[tag.class]:true}));
    setSelected(id);
    if (nextContext) setContexts(old => ({ ...old, [`${inspection?.sha256}:${id}`]: nextContext }));
    setExtractionReceipt(null);
  }
  function change(tag: Tag, field: TagField, value: number) {
    try {
      if (field.kind === 'reference' && !tags.some((t) => t.id === value && t.class === field.targetClass))
        throw new Error('Choose a tag of the required class from this map');
      edit(setTagValue(project, tag, field, value), `${shortPath(tag.path)}: ${field.label}`);
    } catch (e) {
      notify(String(e));
    }
  }
  const projectile = selectedTag?.fields.find((f) => f.kind === 'reference' && f.targetClass === 'proj');
  const rocket = tags.find((t) => t.class === 'proj' && /rocket/i.test(t.path));
  function renderAssetContexts() {
    if (!selectedTag || !related) return null;
    const pick = (kind:string, options:Tag[], selected:Tag|undefined) => {const family=kind.split(':')[0];return options.length>0&&<label className="tag-context-pick">
      {family === 'material' ? 'Shader' : family === 'bitmap' ? 'Bitmap' : 'Sound tag'}
      <select aria-label={`Asset ${family}`} value={selected?.id??''} onChange={event=>setRelatedSelection(previous=>({...previous,[`${contextKey}:${kind}`]:Number(event.target.value)}))}>
        {options.map(tag=><option key={tag.id} value={tag.id}>{shortPath(renamedTagPath(project,tag))} · {tag.class}</option>)}
      </select>
    </label>;};
    const modelView=(panel:'Materials'|'Animation')=>firstPersonModel && <label className="tag-context-pick">Model view
      <select aria-label={panel+' model view'} value={firstPersonView?'first-person':'world'}
        onChange={event=>setFirstPersonView(event.target.value==='first-person')}>
        <option value="world">World model</option>
        <option value="first-person">First-person weapon</option>
      </select>
    </label>;
    const pixels = bitmap && openedContext('Materials') && (!materialField || inspectPixels) && <>
      {pick(`bitmap:${material?.id??'asset'}`,bitmaps,bitmap)}
      <BitmapPreview key={`${project.id}:${inspection?.sha256}:${bitmap.id}`} project={project} tagId={bitmap.id} cube={tags.some(tag=>tag.shaderPreview?.reflection?.bitmapTagId===bitmap.id)}/>
      {materialField && <button type="button" onClick={()=>navigateToTag(bitmap.id)}>View bitmap</button>}
    </>;
    return <>
      <div className="tag-context-panel" role="tabpanel" id="tag-panel-Materials" aria-labelledby="tag-context-Materials" hidden={context!=='Materials'}>
        {related.error&&<Notice>{related.error}</Notice>}
        {modelView('Materials')}
        {firstPerson && firstPersonModel.id!==firstPersonReference?.targetId && <small>{clips
          ? 'Previewing '+shortPath(clips.weapon.path)+' animations. The weapon’s saved animation stays unchanged.'
          : 'Static preview. No single matching animation set was found.'}</small>}
        {pick(materialKey,materials,material)}
        {material&&<>
          {context==='Materials' && selectedModel && <ModelTextureCopy key={viewKey+':'+material.id}
            project={project} tags={tags} shader={material} surfaces={previewShaderIds} edit={edit} notify={notify}/>}
          {context==='Materials' && materialBitmapFields(material).map(field => <MaterialBitmapSwap nativeEdit={inspection?{version:inspection.header.version,dirty:hasUnsavedChanges}:undefined} key={material.id + ':' + field.key} project={project} shader={material} field={field} tags={tags} change={changeBitmap} />)}
          {context==='Materials' && material.fields.some(field=>isReflectionField(field.key)) && <details open>
            <summary>Reflection</summary>
            <TagFields project={project} tag={{...material,fields:material.fields.filter(field=>isReflectionField(field.key))}}
              tags={tags} change={(field,value)=>change(material,field,value)} compact />
          </details>}
          <details className="tag-material-diagnostics"><summary>Shader details</summary>
          <code>{renamedTagPath(project,material)}</code>
          <dl className="tag-material-summary">
            <dt>Shader</dt><dd>{material.shaderPreview?.kind??material.class}</dd>
            <dt>UV scale</dt><dd>{material.shaderPreview?.uvScale.join(' × ')}</dd>
            <dt>Surfaces</dt><dd>{material.shaderPreview?.twoSided?'Both sides':'Front faces'}</dd>
            <dt>Alpha</dt><dd>{material.shaderPreview?.alphaTest?'Cutout':material.shaderPreview?.alphaBlended?'Blended':'Opaque'}</dd>
            <dt>Reflection</dt><dd>{material.shaderPreview?.reflection?'Source cubemap':'None indexed'}</dd>
            {selectedModel&&<><dt>Preview</dt><dd>{previewShaderIds.includes(material.id)?'Used by this model':'Other referenced shader'}</dd></>}
          </dl>
          {material.id!==selectedTag.id && <button className="small-button" onClick={()=>navigateToTag(material.id)}>Open shader tag</button>}
          </details>
        </>}
        {material && !materialField && previewShaderIds.includes(material.id) && <fieldset className="tag-bitmap-swap">
          <legend>Preview a bitmap swap</legend>
          <input type="search" aria-label="Find replacement bitmap" placeholder="Find a bitmap in this map…" value={bitmapQuery} onChange={e=>setBitmapQuery(e.target.value)}/>
          <select aria-label="Preview replacement bitmap" value={liveBitmap?.context===contextKey&&liveBitmap.shader===material.id?liveBitmap.bitmap:''} onChange={e=>setLiveBitmap(e.target.value?{context:contextKey,shader:material.id,bitmap:Number(e.target.value)}:null)}>
            <option value="">Original texture</option>
            {replacementBitmaps.map(t=><option key={t.id} value={t.id}>{t.path}</option>)}
            {liveBitmap?.context===contextKey&&liveBitmap.shader===material.id&&!replacementBitmaps.some(t=>t.id===liveBitmap.bitmap)&&<option value={liveBitmap.bitmap}>Current preview</option>}
          </select>
          <small>Preview only. Use Native Output to save a shader change.</small>
        </fieldset>}
        {materialField ? bitmap && <details open={inspectPixels} onToggle={event=>setInspectPixels(event.currentTarget.open)}>
          <summary>Inspect bitmap pixels &amp; reflections</summary>
          {pixels}
        </details> : pixels}
        {!material&&!bitmap&&!related.error&&(!firstPerson||previewMaterials?.key===viewKey)&&<p className="subtle">{selectedTag.class==='coll' && !appearanceOwner ? 'No renderable object in this map references this collision model.' : 'No render material found for this tag.'}</p>}
        {related.warning&&<p className="subtle">{related.warning}</p>}
      </div>
      <div className="tag-context-panel" role="tabpanel" id="tag-panel-Animation" aria-labelledby="tag-context-Animation" hidden={context!=='Animation'}>
        <h3>Native animation</h3>
        {selectedTag.class === 'bipd' && onBipedAnimations && <button type="button"
          onClick={() => onBipedAnimations(selectedTag.id)}>Edit biped animations</button>}
        {!clips && !firstPerson && related.animations.map(tag=><button className="tag-related-link" key={tag.id} onClick={()=>navigateToTag(tag.id)}>{shortPath(tag.path)} <Pill>{tag.class}</Pill></button>)}
        {modelView('Animation')}
        {clips && <button className="tag-related-link" onClick={()=>navigateToTag(clips.graph.id)}>Open {shortPath(clips.weapon.path)} animations</button>}
        {firstPerson && clips && clips.weapon.id!==selectedTag.id && <small>Preview only. This leaves the weapon’s saved animation unchanged.</small>}
        {!canAnimate && <p className="subtle">{firstPerson?'Static preview. No single matching animation set was found.':'No native animation graph is available for this model.'}</p>}
      </div>
      <div className="tag-context-panel" role="tabpanel" id="tag-panel-Collision" aria-labelledby="tag-context-Collision" hidden={context!=='Collision'}>
        <h3>Native collision</h3>
        <p className="subtle">{selectedModel&&related.collision?'The preview shows the object’s actual first-permutation collision in its default pose. Render triangles are never used as a collision substitute. Use Native Output to rebuild structural changes.':'Collision preview requires a supported object with an attached collision model and matching bone hierarchy. Open its scenery, weapon, vehicle, biped or device tag.'}</p>
      </div>
      <div className="tag-context-panel" role="tabpanel" id="tag-panel-Sound" aria-labelledby="tag-context-Sound" hidden={context!=='Sound'}>
        {pick('sound',related.sounds,sound)}
        {sound?.class==='snd!'&&openedContext('Sound')&&<Sound key={`${sound.id}:${JSON.stringify(project.source?.audioResources??project.source?.resourceSha256)}`} projectId={project.id} tagId={sound.id} sourceHash={project.source?.sha256??''} active={context==='Sound'} onAssign={onAssignSound} onResources={onResources}
          assets={project.assets.filter(asset=>asset.kind==='custom-sound'&&/\.wav$/i.test(asset.path))}
          replacement={project.soundReplacements?.find(item=>item.tagId===sound.id)?.assetIds}
          onImport={project.source && !sound.external ? onImportSound : undefined}
          onReplace={assetIds=>{
            const remaining=(project.soundReplacements??[]).filter(item=>item.tagId!==sound.id);
            const replacements=assetIds.length?[...remaining,{tagId:sound.id,assetIds}]:remaining;
            edit({...project,soundReplacements:replacements},assetIds.length?'Replace sound permutations':'Restore original sound');
          }}/>}
        {sound&&openedContext('Sound')&&<>
          {sound.class==='lsnd'&&project.source&&<SoundAudition
            key={JSON.stringify([sound.id, project.source.audioResources, project.source.resourceSha256,
              project.tagEdits.filter(item=>item.tagId===sound.id)])}
            enabled={context==='Sound'} label="Preview all main tracks" finishLoop tracks={async()=>[{
              looping:{projectId:project.id,sha256:project.source!.sha256,tagId:sound.id,name:shortPath(sound.path)},
              tracks:report=>({...report,tracks:report.tracks.map(track=>{
                const number=track.index+1;
                const value=(label:string, fallback:number|null)=>{
                  const field=sound.fields.find(item=>item.label===label);
                  return field ? fieldValue(project,sound,field) : fallback;
                };
                return {...track,
                  gain:value('Track '+number+' · Gain',track.gain) ?? track.gain,
                  fadeInSeconds:value('Track '+number+' · Fade in duration',track.fadeInSeconds) ?? track.fadeInSeconds,
                  fadeOutSeconds:value('Track '+number+' · Fade out duration',track.fadeOutSeconds) ?? track.fadeOutSeconds,
                  startTagId:value('Track '+number+' · Start',track.startTagId),
                  loopTagId:value('Track '+number+' · Loop',track.loopTagId),
                  endTagId:value('Track '+number+' · End',track.endTagId),
                };
              })}),
            }]}/>}
          <TagFields project={project} tag={sound.class==='lsnd' ? sound : {...sound, fields:sound.fields.filter(field=>
            ['sound-min-distance','sound-max-distance','sound-skip-fraction','sound-outer-gain','sound-random-gain'].includes(field.key)
          )}} tags={tags} advanced={advanced}
            change={(field,value)=>change(sound,field,value)}
            onNavigate={id=>setRelatedSelection(previous=>({...previous,[contextKey+':sound']:id}))}/>
        </>}
        {!sound&&<p className="subtle">This asset has no indexed sound or looping sound.</p>}
      </div>
      <div className="tag-context-panel" role="tabpanel" id="tag-panel-Logic" aria-labelledby="tag-context-Logic" hidden={context!=='Logic'}>
        <h3>Logic / Events</h3>
        {logicPlacement&&project.quickForge&&<>
          <label>Scenario instance<select aria-label="Logic asset instance" value={logicPlacement.id} onChange={event=>setRelatedSelection(previous=>({...previous,[`${contextKey}:logic`]:event.target.value}))}>{logicPlacements.map(placement=><option key={placement.id} value={placement.id}>{placement.name}</option>)}</select></label>
          {openedContext('Logic')&&<LogicEvents campaignEdit={{project,edit}} missions={project.studio?.missions} projectId={project.id} waves={project.firefight?.waves} key={logicPlacement.id} document={project.quickForge} node={{type:'placement',value:logicPlacement}} commit={(document,description)=>edit({...project,quickForge:document},description)} onSelect={id=>{writeMapSession(project.id,'forge.selection',[id]);onLevelEditor?.();}}/>}
        </>}
        {!logicPlacement&&<p className="subtle">Behavior belongs to a placed scenario instance. Drag this asset into an editable map, select the instance, then open Logic / Events to connect a trigger or edit native HaloScript. Asset tags have no added script fields.</p>}
        {onLevelEditor&&<button className="small-button" onClick={onLevelEditor}>Open Level Editor</button>}
      </div>
    </>;
  }
  if (!inspection)
    return (
      project.builds.some(build=>build.status==='validated')?<section className="analysis-card"><h2>Native working tags</h2><p>Choose a tag from this map’s validated build. Native tools edit a separate source revision; Build working tag edits compiles the result.</p><NativeTagOperations project={project} dirty={hasUnsavedChanges} onLevelEditor={onLevelEditor}/></section>:
      <Empty icon={<FileCode2 size={30} />} title="Open a Halo map to browse its tags">
        The tag browser reads the source cache’s real tag index. An asset-only project does not contain Halo
        tags.
      </Empty>
    );
  return (
    <div className="tag-layout">
      <aside className="panel tag-browser">
        <div className="panel-heading">
          <Pill>{formatNumber(tags.length)} tags</Pill>
        </div>
        <label className="section-label" htmlFor="tag-map-select">
          Map source
        </label>
        <select
          id="tag-map-select"
          className="class-filter"
          aria-label="Select Halo map"
          value={project.id}
          onChange={(e) => {
            if (e.target.value !== project.id) onSelectMap(e.target.value);
          }}
        >
          {entries
            .filter((entry) => entry.tagCount > 0 || entry.id === project.id)
            .map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title} · {entry.engine}
              </option>
            ))}
        </select>
        <div className="panel-search">
          <Search size={14} />
          <input
            aria-label="Search tags"
            placeholder="Search paths or classes…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPages({});
              if(e.target.value.trim())setExpanded({});
            }}
          />
        </div>
        <select
          className="class-filter"
          aria-label="Filter tag class"
          value={filter}
          onChange={(e) => {
            setPages({});
            setFilter(e.target.value);
            if(e.target.value!=='all')setExpanded(old=>({...old,[e.target.value]:true}));
          }}
        >
          <option value="all">All tag classes</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {classNames[c] ?? c} ({c})
            </option>
          ))}
        </select>
        <div className="tag-tree-actions">
          <button
            className="small-button"
            onClick={() => setExpanded(Object.fromEntries(classes.map((c) => [c, false])))}
          >
            Collapse all classes
          </button>
        </div>
        <div className="tag-list" aria-label="Tags by class">
          {grouped.map(([c, members]) => {
            const open=expanded[c]??(!!query.trim()||filter===c||selectedTag?.class===c);
            const size=100;
            const last=Math.ceil(members.length/size)-1;
            const current=Math.min(last,pages[c]??(selectedTag?.class===c&&!term?Math.max(0,Math.floor(members.indexOf(selectedTag)/size)):0));
            const movePage=(index:number)=>setPages(old=>({...old,[c]:index}));
            const label=classNames[c]??c;
            return <div className="tag-class-group" key={c}>
            <button className="tag-class-toggle" aria-label={`Toggle ${classNames[c]??c} class (${c})`} aria-expanded={open} aria-controls={`tag-class-${c}`} onClick={()=>setExpanded(old=>({...old,[c]:!open}))}>
              <ChevronRight size={14} className={open?'expanded':''}/><strong>{classNames[c]??c}</strong><code>{c}</code><span>{formatNumber(members.length)}</span>
            </button>
            {open&&<div id={`tag-class-${c}`} role="group" aria-label={`${classNames[c]??c} tags`}>
              {last>0&&<div className="tag-page-controls">
                <button className="small-button" aria-label={'Previous '+label+' tags'} disabled={!current} onClick={()=>movePage(current-1)}>‹</button>
                <select aria-label={label+' tag range'} value={current} onChange={e=>movePage(Number(e.target.value))}>
                  {Array.from({length:last+1},(_,i)=><option key={i} value={i}>{i*size+1}–{Math.min((i+1)*size,members.length)} of {members.length}</option>)}
                </select>
                <button className="small-button" aria-label={'Next '+label+' tags'} disabled={current===last} onClick={()=>movePage(current+1)}>›</button>
              </div>}
              {members.slice(current*size,(current+1)*size).map((t) => (
            <button
              className={`tag-row ${selected === t.id ? 'selected' : ''}`}
              key={t.id}
              title={paths.get(t.id)??t.path} aria-pressed={selected===t.id}
              onClick={() => {setSelected(t.id);setExtractionReceipt(null);}}
            >
              <FileCode2 size={14}/>
              <span>
                <strong>{shortPath(paths.get(t.id)??t.path)}</strong>
                <small>{(paths.get(t.id)??t.path).split(/[\\/]/).slice(0, -1).join(' / ')}</small>
              </span>
              {(edited.has(t.id)||paths.has(t.id)) && <span className="edit-dot" />}
            </button>
          ))}</div>}
          </div>;
          })}
          {shown.length === 0 && <div className="list-empty">No tags match. <button onClick={()=>{setQuery('');setFilter('all');setPages({});}}>Clear search and class filter</button></div>}
        </div>
        <div className="panel-foot">{shown.length} matching · indexed from cache</div>
      </aside>
      <section className="tag-detail">
        {inspection.header.scenarioType === 2 && (
          <Notice>
            Interface map · browse its actual widgets, HUD definitions, fonts, strings and bitmap dependencies
            here. Widget links are followed one at a time, including cyclic collections. Game event handlers
            remain engine-controlled.
          </Notice>
        )}
        {selectedTag ? (
          <div className={`tag-selection-layout${selectedModel?' has-model':''}${selectedTag.class==='snd!'?' is-sound':''}`}>
            <div className="tag-properties-pane">
            <div className="tag-detail-heading">
              <div className="eyebrow">
                {classNames[selectedTag.class] ?? 'Tag'} · {selectedTag.class}
              </div>
              <h2>{shortPath(renamedTagPath(project,selectedTag))}</h2>
              <code>{renamedTagPath(project,selectedTag)}</code>
              <TagRenamePanel project={project} inspection={inspection} tag={selectedTag} edit={edit}/>
              <div className="tag-badges">
                <Pill tone="blue">ID {selectedTag.id.toString(16).toUpperCase()}</Pill>
                <Pill>{selectedTag.external ? 'External resource' : 'Embedded tag'}</Pill>
                <Pill tone={selectedTag.fields.length ? 'green' : 'muted'}>
                  {selectedTag.fields.length ? 'Typed fields available' : 'Inspection only'}
                </Pill>
              </div>
            </div>
            <div className="tag-context-tabs" role="tablist" aria-label="Asset contexts">
              {TAG_CONTEXTS.map(label=><button key={label} type="button" role="tab"
                id={`tag-context-${label.replaceAll(' ','-')}`} aria-controls={`tag-panel-${label.replaceAll(' ','-')}`}
                aria-selected={context===label} tabIndex={context===label?0:-1}
                onClick={()=>chooseContext(label)} onKeyDown={event=>{
                  const index=TAG_CONTEXTS.indexOf(label);
                  const next=event.key==='Home'?0:event.key==='End'?TAG_CONTEXTS.length-1:event.key==='ArrowRight'?(index+1)%TAG_CONTEXTS.length:event.key==='ArrowLeft'?(index+TAG_CONTEXTS.length-1)%TAG_CONTEXTS.length:null;
                  if(next===null)return;event.preventDefault();chooseContext(TAG_CONTEXTS[next]);
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
                }}>{label}</button>)}
            </div>
            <div className="tag-context-panel" role="tabpanel" id="tag-panel-Properties" aria-labelledby="tag-context-Properties" hidden={context!=='Properties'}>
            <div className="field-table">
              <div className="field-table-title">
                <h3>Editable fields · {selectedTag.fields.length}</h3>
                <label className="checkbox-label">
                  <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} />
                  Show offsets
                </label>
              </div>
              {native && markerModel && ['vehi', 'bipd', 'weap'].includes(selectedTag.class) && <button type="button"
                onClick={() => navigateToTag(markerModel.id, 'Native Output')}>
                {selectedTag.class === 'vehi' ? 'Edit seat anchors' : selectedTag.class === 'bipd' ? 'Edit body holster sockets' : 'Edit world weapon markers'}
              </button>}
              {firstPersonReference && <TagFields project={project} tag={selectedTag} tags={tags} advanced={advanced}
                firstPersonField="only" change={(field,value)=>change(selectedTag,field,value)} onNavigate={navigateToTag}/>}
              {firstPersonModel && <button type="button" onClick={()=>{setFirstPersonView(true);chooseContext('Materials');}}>Preview first-person model</button>}
              {native && firstPersonModel?.class==='mod2' && <button type="button" onClick={() => navigateToTag(firstPersonModel.id, 'Native Output')}>Edit first-person weapon markers</button>}
              {native && ['wind','fog ','rain','pphy'].includes(selectedTag.class) && <button type="button" onClick={() => chooseContext('Native Output')}>Edit {classNames[selectedTag.class].toLowerCase()}</button>}
              {native && ['effe','part','pctl'].includes(selectedTag.class) && <button type="button" onClick={() => chooseContext('Native Output')}>{selectedTag.class==='effe'?'Edit effect':'Edit particles'}</button>}
              {native && selectedTag.class === 'proj' && <button type="button" onClick={() => chooseContext('Native Output')}>Edit flight and impacts</button>}
              {native && selectedTag.class === 'senv' && <button type="button" onClick={() => chooseContext('Native Output')}>Edit material light emission</button>}
              {ownBitmapField && context==='Properties' && <MaterialBitmapSwap nativeEdit={inspection?{version:inspection.header.version,dirty:hasUnsavedChanges}:undefined} key={selectedTag.id} project={project} shader={selectedTag} field={ownBitmapField} tags={tags} change={changeBitmap} />}
              {isNativeHud(selectedTag)?<HudEditor key={project.id+':'+inspection.sha256+':'+selectedTag.id}
                project={project} tag={selectedTag} tags={tags} advanced={advanced} edit={edit} notify={notify} onNavigate={navigateToTag}
                onDuplicate={native?source=>{setHudReview({key:hudReviewKey,source});chooseContext('Native Output');}:undefined}/>:<TagFields
                project={project} tag={selectedTag} tags={tags} advanced={advanced} hideMaterialBitmap firstPersonField={firstPersonReference?'omit':undefined}
                change={(field, value) => change(selectedTag, field, value)} onNavigate={navigateToTag}/>}
              <SmartEditPanel project={project} onSave={onSave} onSelectMap={onSelectMap} notify={notify}/>
            </div>
            {projectile && rocket && (
              <div className="preset-bar">
                <div>
                  <Sparkles size={18} />
                  <span>
                    <strong>A little 2007 energy</strong>
                    <small>Swap this weapon’s first trigger to an existing rocket projectile.</small>
                  </span>
                </div>
                <button onClick={() => change(selectedTag, projectile, rocket.id)}>
                  Use rocket projectile
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
            </div>
            <div className="tag-context-panel" role="tabpanel" id="tag-panel-Native-Output" aria-labelledby="tag-context-Native-Output" hidden={context!=='Native Output'}>
              {hasHudEdits?<><button type="button" className="small-button" disabled={!project.source||!onBuild}
                title="Open Build & playtest to rebuild the edited HUD into a separate map using compatible source and tools." onClick={onBuild}>Build edited HUD…</button>
                <p className="subtle">Save the project draft, then rebuild through Build &amp; playtest. HUD layout changes require the native build route; direct map-copy edits are unavailable. Target and tool requirements are checked there. Your original map stays unchanged.</p></>:<button type="button" className="small-button" disabled={!project.source || !onSave}
                title="Review supported edits and save a validated native map copy. Your original map stays unchanged."
                onClick={() => {writeMapSession(project.id,'smart-edit.open',true);chooseContext('Properties');}}>
                Save edited map copy…
              </button>}
              <details className="tag-secondary-actions" open={exchangeOpen} onToggle={event=>setExchangeOpen(event.currentTarget.open)}>
                <summary>Extract, export or transfer tags</summary>
                <div className="tag-exchange-actions">
                  <button
                    type="button"
                    className="small-button"
                    title="Exports tag identities and dependency references in JSON, not actual Halo tag or texture bytes. Importers must verify source hash and cache version."
                    onClick={() => {
                      try {
                        const bundle = createTagExchangeBundle({ project, inspection }, [selectedTag.id]);
                        downloadLocalText(
                          `gs_tag_${selectedTag.class.replace(/[^A-Za-z0-9]/g, '_')}_${selectedTag.id.toString(16)}.json`,
                          JSON.stringify(bundle, null, 2),
                          'application/json',
                        );
                        notify(
                          'Tag identity and dependency references exported. This is not an extracted .tag file.',
                        );
                      } catch (error) {
                        notify(`Reference export failed: ${String(error)}`);
                      }
                    }}
                  >
                    Export tag reference + dependencies
                  </button>
                  <button
                    type="button"
                    className="small-button"
                    title="Opt-in Invader process extracts actual compatible tag files to a separate managed directory; this never edits the original .map or target scenario."
                    disabled={!native || !project.source || extractingTag !== null}
                    onClick={() => void extractSelectedTag()}
                  >
                    {extractingTag === selectedTag.id
                      ? 'Extracting…'
                      : 'Extract real .tag + dependencies (Invader)'}
                  </button>
                  {destinations.length>0 && <details>
                    <summary>Convert a copy with Invader</summary>
                    <p>Keep the original tag and its dependencies. Check the converted copy before building. Settings unique to the original type may be lost.</p>
                    {destinations.map(([id,label])=><button key={id} type="button" className="small-button"
                      disabled={!native || !project.source || extractingTag!==null}
                      onClick={()=>void extractSelectedTag(id)}>Export as {label}</button>)}
                  </details>}
                  <span className="subtle">
                    Select Invader in Settings and connect the original map resources. Extraction reads the original map. Build your edits first to extract a revised version.
                  </span>
                  {extractionReceipt?.sourceKey===sourceKey && (
                    <div className="tag-extraction-receipt" role="status">
                      <strong>
                        {extractionReceipt.files.length} files / {formatNumber(extractionReceipt.totalBytes)}{' '}
                        bytes · {extractionReceipt.status}
                      </strong>
                      <strong>{extractionReceipt.requestedTag}</strong>
                      <code>{extractionReceipt.tagRoot}</code>
                      <button
                        type="button"
                        className="small-button"
                        onClick={async () => {
                          try {
                            await call('reveal_folder', { kind: 'tagExchange', id: extractionReceipt.jobId });
                          } catch (error) {
                            notify(`Cannot open extracted folder: ${String(error)}`);
                          }
                        }}
                      >
                        Open isolated extracted tags
                      </button>
                      <button type="button" className="small-button" disabled={extractingTag!==null}
                        title="Package this tag and its dependencies as editable files. Share only assets you have permission to distribute."
                        onClick={async()=>{
                          setExtractingTag(selectedTag.id);
                          try{
                            const path=await call<string>('archive_selected_tag_tree',{projectId:project.id,sourceJobId:extractionReceipt.jobId});
                            notify('Verified tag ZIP saved to '+path);
                            await call('reveal_folder',{kind:'tagArchive'}).catch(()=>notify('Open the tag ZIP at '+path));
                          }catch(error){notify('Could not export tag ZIP: '+String(error));}
                          finally{setExtractingTag(null);}
                        }}>Export editable tag ZIP</button>
                      <span>{extractionReceipt.notice}</span>
                    </div>
                  )}
                  {native && project.source && (
                    <div className="tag-staging-panel">
                      <strong>Bring tags from another map</strong>
                      <button
                        type="button"
                        className="small-button"
                        title="Re-check extraction job receipts stored in Guilty Spark managed storage. No files are copied."
                        disabled={stagingTag}
                        onClick={() => void refreshTagExchanges()}
                      >
                        Refresh available tags
                      </button>
                      <select
                        aria-label="Select extracted tag tree from another compatible map"
                        disabled={stagingTag}
                        value={selectedExchange}
                        onChange={(e) => {
                          setSelectedExchange(e.target.value);
                          setStagedReceipt(null);
                        }}
                      >
                        <option value="">{compatibleJobs.length?'Choose extracted tags from another map':'No compatible tag sets found'}</option>
                        {compatibleJobs.map((j) => (
                            <option key={j.jobId} value={j.jobId}>
                              {j.requestedTag} · {j.fileCount} files · {j.sourceSha256.slice(0, 12)}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="small-button"
                        title="Verify original tag and dependency hashes, then copy the tag tree into a new isolated destination folder. Never merges into a scenario or stock installation."
                        disabled={stagingTag || !compatibleJobs.some(job=>job.jobId===selectedExchange)}
                        onClick={async () => {
                          setStagingTag(true);
                          setStagedReceipt(null);
                          try {
                            const result = await call<NonNullable<typeof stagedReceipt>>(
                              'stage_tag_exchange_into_project',
                              { projectId: project.id, sourceJobId: selectedExchange },
                            );
                            setStagedReceipt(result);
                            notify(
                              `Copied ${result.fileCount} verified .tag files into an isolated local staging area. Scenario unchanged.`,
                            );
                          } catch (error) {
                            notify(`Cross-map tag staging refused: ${String(error)}`);
                          } finally {
                            setStagingTag(false);
                          }
                        }}
                      >
                        {stagingTag ? 'Verifying and staging…' : 'Stage verified tags in this project'}
                      </button>
                      {stagedReceipt && (
                        <div className="tag-extraction-receipt" role="status">
                          <strong>
                            {stagedReceipt.status} · {stagedReceipt.fileCount} verified tag files
                          </strong>
                          <code>{stagedReceipt.tagRoot}</code>
                          <button
                            type="button"
                            className="small-button"
                            onClick={async () => {
                              try {
                                await call('reveal_folder', {
                                  kind: 'tagImport',
                                  id: `${project.id}:${stagedReceipt.jobId}`,
                                });
                              } catch (error) {
                                notify(`Could not open staging directory: ${String(error)}`);
                              }
                            }}
                          >
                            Open isolated imported tags
                          </button>
                          <span>{stagedReceipt.notice}</span>
                        </div>
                      )}
                      <span className="subtle">
                        {compatibleJobs.length===0&&'Open another map of this Halo version, select a tag and choose File → Export tag + dependencies. Return here and refresh. '}
                        Spark checks the files and copies them to a separate project folder. To place a supported object, drag it from the Asset Library and rebuild the map.
                      </span>
                    </div>
                  )}
                </div>
              </details>
              <details className="tag-native-editing">
                <summary>Complete native tag editing</summary>
                <p>
                  Spark edits the typed fields indexed above. Extract this tag and its dependencies for a full
                  source tagset, then open the matching native tag editor. Unknown cache fields remain
                  preserved. Build the working tags to apply full-schema changes.
                </p>
                {onNativeEditor && (
                  <button disabled={!native} onClick={onNativeEditor}>
                    Open native tag editor
                  </button>
                )}
              </details>
            <div className="tag-native-tools">
            <BaboonTools project={project} tagId={selectedTag.id} dirty={hasUnsavedChanges} onApplyProjectFields={applyNativeFields} />
            <NativeTagOperations project={project} tagId={selectedTag.id} dirty={hasUnsavedChanges} onLevelEditor={onLevelEditor}
              particlePaths={particlePaths}
              effectPaths={impactEffects?.paths}
              effectLink={path=>{
                const id=impactEffects?.ids.get(path.toLowerCase());
                return id==null?undefined:()=>navigateToTag(id,'Native Output');
              }}
              particleLink={['effe','part','pctl'].includes(selectedTag.class)?(path,kind)=>{
                const normalize=(value:string)=>value.replaceAll('\\','/').toLowerCase();
                const target=normalize(path);
                const matches=(tagIndex(tags).byClass.get(kind)??[]).filter(t=>normalize(t.path)===target);
                return matches.length===1?()=>navigateToTag(matches[0].id,'Native Output'):undefined;
              }:undefined}
              openReview={context === 'Native Output' && ['mod2', 'senv', 'proj', 'effe', 'part', 'pctl', 'pphy', 'wind', 'fog ', 'rain'].includes(selectedTag.class)}
              firstPersonWeaponModel={selectedTag.class === 'mod2' && tags.some(weapon => weapon.class === 'weap' &&
                weapon.references.some(reference => reference.label === 'First-person model' && reference.targetId === selectedTag.id))}
              onVrPointPreview={context === 'Native Output' ? updateVrPointPreview : undefined}
              hudReview={hudReview?.key===hudReviewKey?hudReview.source:undefined} />
            <TagDuplicatePanel
              key={`duplicate:${project.id}:${selectedTag.id}`}
              project={project}
              inspection={inspection}
              source={selectedTag}
              edit={edit}
            />
            </div>

            <Notice tone="info">
              Edits stay in this project until you publish a map copy. Review the save plan above for a
              direct cache edit or the matching native build route. Your original map stays unchanged.
            </Notice>
            </div>
            <div className="tag-context-panel" role="tabpanel" id="tag-panel-Dependencies" aria-labelledby="tag-context-Dependencies" hidden={context!=='Dependencies'}>
            {selectedTag.references.length > 0 && (
              <div className="reference-list">
                <h3>Referenced tags</h3>
                {selectedTag.references.map((ref) => {
                  const target = lookupTag(tags,effectiveReferenceId(project, selectedTag, ref));
                  return (
                    <button
                      key={`${ref.offset}-${ref.targetId}`}
                      disabled={!target}
                      onClick={() => target && navigateToTag(target.id)}
                    >
                      <GitBranch size={14} />
                      <span>
                        <small>{ref.label}</small>
                        <strong>{target?.path ?? 'Unresolved reference'}</strong>
                      </span>
                      <Pill>{ref.class}</Pill>
                      <ArrowRight size={14} />
                    </button>
                  );
                })}
              </div>
            )}
            <TagLineageInspector
              key={`lineage:${project.id}:${selectedTag.id}`}
              project={project}
              inspection={inspection}
              tag={selectedTag}
              onNavigate={navigateToTag}
              notify={notify}
            />
            <TagMigrationReviewPanel
              onNavigate={id=>navigateToTag(id,'Properties')}
              key={`migration:${project.id}:${inspection.sha256}`}
              project={project}
              inspection={inspection}
              notify={notify}
            />
            </div>
            {renderAssetContexts()}
            </div>
            {selectedModel&&<section className="tag-model-preview" aria-label="Actual model preview">
              {canAnimate&&!clips&&<label className="tag-preview-animation-toggle checkbox-label"><input type="checkbox" checked={animatePreview} onChange={event=>setAnimatePreview(event.target.checked)}/> Native animation</label>}
              <NativeModelPreview key={`${project.id}:${selectedModel.tagId}:${firstPerson ? selectedTag.id : 'world'}`} asset={selectedModel} environment={project.worldEnvironment} animate={!!canAnimate&&(!!clips||animatePreview)} firstPersonWeaponId={clips?.weapon.id} vrPoint={context === 'Native Output' && vrPointPreview?.tagId === selectedModel.tagId ? vrPointPreview.point : undefined} surface={context==='Collision'&&related?.collision?'collision':'render'} onMaterials={captureMaterials} bitmapPreview={bitmapPreview} reflectionEdits={project.tagEdits}/>
            </section>}
          </div>
        ) : (
          <Empty icon={<FileCode2 />} title="Select a tag">
            Inspect properties and relationships, then make changes in your project.
          </Empty>
        )}
      </section>
      <WorkspacePanel id="tag-relationships" label="Tag relationships" defaultDock="right"><aside className="panel relationships">
        <div className="panel-heading">
          <strong>Relationships</strong>
          <GitBranch size={15} />
        </div>
        {selectedTag && (
          <>
            <div className="dependency-graph">
              <div className="graph-origin">
                <FileCode2 size={18} />
                <strong>{shortPath(renamedTagPath(project,selectedTag))}</strong>
                <small>{selectedTag.class}</small>
              </div>
              {selectedTag.references.length > 0 && <div className="graph-trunk" />}
              {selectedTag.references.slice(0, 6).map((ref) => {
                const targetId = effectiveReferenceId(project, selectedTag, ref);
                const target = lookupTag(tags,targetId);
                return (
                  <button
                    key={ref.offset}
                    className="graph-target"
                    disabled={!target}
                    onClick={() => navigateToTag(targetId)}
                  >
                    <span className="graph-branch" />
                    <Pill>{ref.class}</Pill>
                    <span>{target?shortPath(renamedTagPath(project,target)):'unresolved'}</span>
                    <ArrowRight size={12} />
                  </button>
                );
              })}
              {selectedTag.references.length === 0 && (
                <p className="subtle">No relationships are indexed for this schema.</p>
              )}
            </div>
            <div className="inspector-section">
              <div className="section-label">Project changes</div>
              <div className="change-count">
                {project.tagEdits.length}
                <span>edited fields</span>
              </div>
              <p className="subtle">A typed overlay preserves the original data, including unknown fields.</p>
              {project.tagEdits.length > 0 && (
                <button
                  className="small-button"
                  onClick={() => edit({ ...project, tagEdits: [] }, 'Reset all tag edits')}
                >
                  <RotateCcw size={13} />
                  Reset all tag edits
                </button>
              )}
            </div>
            <div className="inspector-section">
              <div className="section-label">Recent history</div>
              {project.history
                .slice(-6)
                .reverse()
                .map((h) => (
                  <div className="history-row" key={h.id}>
                    <ArrowDownToLine size={12} />
                    <span>
                      {h.description}
                      <small>
                        {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </small>
                    </span>
                  </div>
                ))}
            </div>
          </>
        )}
      </aside></WorkspacePanel>
    </div>
  );
}
