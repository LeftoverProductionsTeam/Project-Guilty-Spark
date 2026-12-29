import NativeTagOperations from './NativeTagOperations';
import { copyTexture, currentTexture, subscribeTexture } from '../haloDds';
import { useEffect, memo, useRef, useState, useSyncExternalStore } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { call, native } from '../api';
import { fieldValue, lookupTag, setTagValue } from '../editor';
import { bitmapChoices } from '../tagRenames';
import type { Project, Tag, TagField } from '../types';
import BitmapPreview from './BitmapPreview';
import '../materialBitmapSwap.css';

import {materialBitmapRole} from '../nativeShaderTextures';
export {materialBitmapRole};
export function materialBitmapFields(tag: Tag | undefined) {
  return tag?.fields.filter(field => field.kind === 'reference' && materialBitmapRole(field.key)) ?? [];
}

export function materialBitmapField(tag: Tag | undefined) {
  return materialBitmapFields(tag)[0];
}

export interface LocalBitmapPreview {
  file?: File;
  load: (file:File, valid:()=>boolean)=>Promise<void>;
  clear: ()=>void;
}

const imageTypes: Readonly<Record<string,string|undefined>>={dds:'image/vnd-ms.dds',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};

const BitmapOptions=memo(function BitmapOptions({choices}:{choices:ReturnType<typeof bitmapChoices>}) {
  return <>{choices.items.map(tag=><option key={tag.id} value={tag.id}>{tag.label}</option>)}</>;
});

export default function MaterialBitmapSwap({
  project, shader, field, tags, change, localPreview, nativeEdit,
}: {
  project: Project;
  shader: Tag;
  field: TagField;
  localPreview?: LocalBitmapPreview;
  nativeEdit?: {version:number;dirty:boolean;scope?:string};
  tags: Tag[];
  change: (shader: Tag, field: TagField, value: number|null) => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0), imageDrop=useRef<HTMLDivElement>(null);
  const copied=useSyncExternalStore(subscribeTexture,currentTexture);
  const preview=useRef(localPreview);
  preview.current=localPreview;
  const value = fieldValue(project, shader, field);
  const bitmaps = bitmapChoices(tags,project.tagRenames);
  const label = field.key === 'shader-base-bitmap' ? 'Bitmap' : field.label;
  const current = bitmaps.byId.get(value);
  useEffect(() => {
    setLoading(false);
    setError('');
    return () => { latest.current++; };
  }, [project.id, project.source, shader.id, field.key, value]);

  async function loadImage(file:()=>Promise<File>) {
    const apply=preview.current?.load;
    if(!apply)return;
    void change(shader,field,null);
    const revision=++latest.current, valid=()=>revision===latest.current;
    setLoading(true);setError('');
    try {
      const image=await file();
      if(valid())await apply(image,valid);
    } catch (reason) {
      if(valid())setError(reason instanceof Error?reason.message:String(reason));
    } finally {
      if(valid())setLoading(false);
    }
  }
  useEffect(()=>{
    if(!native||!localPreview)return;
    function drop(event:Event) {
      const detail=(event as CustomEvent<{paths:string[];x:number;y:number}>).detail;
      const path=detail?.paths.length===1?detail.paths[0]:undefined;
      if(event.defaultPrevented||!path||!imageDrop.current?.contains(document.elementFromPoint(detail.x,detail.y)))return;
      const name=path.split(/[\\/]/).at(-1)??'';
      const mime=imageTypes[name.split('.').at(-1)?.toLowerCase()??''];
      if(!mime)return;
      event.preventDefault();
      void loadImage(async()=>new File([await call<ArrayBuffer>('read_local_texture_preview',{path})],name,{type:mime}));
    }
    window.addEventListener('guilty-spark-texture-file-drop',drop);
    return()=>window.removeEventListener('guilty-spark-texture-file-drop',drop);
  },[!!localPreview,project.id,shader.id,field.key,change]);

  async function swap(replacement: number) {
    const revision = ++latest.current;
    setLoading(true);
    setError('');
    try {
      await change(shader,field,replacement);
    } finally {
      if (revision === latest.current) setLoading(false);
    }
  }

  return <section className="material-bitmap-swap" aria-label={label}>
    <div className="material-bitmap-current">
      {current && <BitmapPreview key={current.id} project={project} tagId={current.id} compact />}
      <div className="material-bitmap-controls">
        <label>{label}
          <select value={value} title={field.key === 'shader-multipurpose-bitmap'
            ? [current?.path, 'Material mask for effects such as reflection and color.'].filter(Boolean).join(' · ')
            : field.key === 'shader-bump-bitmap'
              ? [current?.path, 'Surface relief. Its alpha channel can control cutouts or reflections.'].filter(Boolean).join(' · ')
              : current?.path} onChange={event => void swap(Number(event.currentTarget.value))}>
            {!current && <option value={value} disabled>Unavailable</option>}
            <BitmapOptions choices={bitmaps}/>
          </select>
        </label>
        <button type="button" className="field-reset" title={`Reset ${label}`} aria-label={`Reset ${label}`}
          disabled={value === field.value} onClick={() => void swap(field.value)}>
          <RotateCcw size={13} />
        </button>
      </div>
    </div>
    {localPreview && <div className="material-image-drop" ref={imageDrop}
      onDragOver={event=>{if(event.dataTransfer.types.includes('Files'))event.preventDefault();}}
      onDrop={event=>{
        if(!event.dataTransfer.files.length)return;
        event.preventDefault();event.stopPropagation();
        if(event.dataTransfer.files.length!==1){setError('Drop one image onto this material.');return;}
        const file=event.dataTransfer.files[0];void loadImage(async()=>file);
      }}>
      <label title="Drop a PNG, JPEG, WebP or DDS to preview it on this material in the viewport.">
        <Upload size={12} aria-hidden="true"/> {localPreview.file?.name??'Choose or drop image'}
        <input type="file" aria-label="Preview a local bitmap" accept=".dds,.png,.jpg,.jpeg,.webp"
          onChange={event=>{
            const file=event.currentTarget.files?.[0];event.currentTarget.value='';
            if(file)void loadImage(async()=>file);
          }}/>
      </label>
      {copied&&<><button type="button" disabled={loading||value!==field.value}
        title={value===field.value?copied.name:'Reset the bitmap selection first to preserve your current reference.'}
        onClick={()=>void loadImage(async()=>copied)}>Preview copied texture</button>
        <button type="button" onClick={()=>copyTexture(null)}>Clear copy</button></>}
      {localPreview.file?.name&&<button type="button" onClick={()=>{
        latest.current++;setLoading(false);setError('');localPreview.clear();
      }}>Clear preview</button>}
      <small>Viewport preview only</small>
    </div>}
    {native&&current&&nativeEdit&&[13,609].includes(nativeEdit.version)&&
      <ArtworkReview key={JSON.stringify([project.id,shader.id,field.key,current.id,nativeEdit.scope])}
        project={project} bitmap={current} dirty={nativeEdit.dirty} file={localPreview?.file}/>}
    {(loading || error) && <small role="status">{loading ? 'Loading bitmap…' : error}</small>}
  </section>;
}

export function sceneryArtworkTarget(project:Project,tags:Tag[],shader:Tag){
  if(shader.external||lookupTag(tags,shader.id)!==shader)return;
  const fields=materialBitmapFields(shader).filter(f=>f.key==='shader-base-bitmap'&&f.targetClass==='bitm');
  if(fields.length!==1)return;
  const bitmap=lookupTag(tags,fieldValue(project,shader,fields[0]));
  return bitmap?.class==='bitm'&&!bitmap.external?bitmap:undefined;
}

export function ArtworkReview({project,bitmap,dirty,file}:{
  project:Project; bitmap:{id:number;path:string}; dirty:boolean; file?:File;
}) {
  const [review,setReview]=useState<{file?:File}|null>(null);
  const open=review!==null&&review.file===file;
  useEffect(()=>setReview(null),[file]);
  return <>
    <button type="button" aria-expanded={open} onClick={()=>setReview(open?null:{file})}>
      {open?'Close artwork review':'Replace artwork in native build'}
    </button>
    {open&&<>
      <small>Replacing {bitmap.path} affects every material that uses this bitmap.</small>
      <NativeTagOperations inline label="Native bitmap artwork" project={project}
        tagId={bitmap.id} dirty={dirty} previewArtwork={file}/>
    </>}
  </>;
}

export function modelTextureChanges(project:Project, tags:Tag[], shader:Tag, surfaces:number[], copyLayers:boolean) {
  const materials = [...new Set(surfaces)].flatMap(id=>lookupTag(tags,id)??[]);
  const bitmapFields = materialBitmapFields(shader);
  const baseField=bitmapFields.find(f=>f.key==='shader-base-bitmap'&&f.targetClass==='bitm');
  const base=baseField?fieldValue(project,shader,baseField):undefined;
  // Copy only slots that exist on both shaders. Mask channels differ between
  // shader classes, so only the colour texture may cross shader types.
  const otherSurfaces=!surfaces.includes(shader.id)||base===undefined||lookupTag(tags,base)?.class!=='bitm'?[]:materials.flatMap(material=>{
    if(material.external||material.id===shader.id)return [];
    const changes=materialBitmapFields(material).flatMap(field=>{
      if(field.targetClass!=='bitm'||(field.key!=='shader-base-bitmap'&&
        (!copyLayers||material.class!==shader.class)))return [];
      const source=bitmapFields.find(f=>f.key===field.key&&f.targetClass==='bitm');
      if(!source)return [];
      const value=fieldValue(project,shader,source);
      return lookupTag(tags,value)?.class==='bitm'&&fieldValue(project,material,field)!==value
        ?[{field,value}]:[];
    });
    return changes.length?[{material,changes}]:[];
  });
  return {base,otherSurfaces,materials,bitmapFields};
}

export function ModelTextureCopy({project,tags,shader,surfaces,localPreview,edit,notify,onBitmapChange}:{
  project:Project; tags:Tag[]; shader:Tag; surfaces:number[];
  localPreview?:(shader:Tag)=>LocalBitmapPreview|undefined;
  edit:(next:Project,label:string)=>void|boolean;
  notify:(message:string)=>void;
  onBitmapChange?:()=>void;
}) {
  const [copyLayers,setCopyLayers] = useState(false);
  if (!surfaces.includes(shader.id) || surfaces.length<2) return null;
  const {base,otherSurfaces,materials,bitmapFields} = modelTextureChanges(project,tags,shader,surfaces,copyLayers);
  if(base===undefined || localPreview?.(shader)?.file || lookupTag(tags,base)?.class!=='bitm')return null;
  return <>
      {materials.length>1&&bitmapFields.length>1&&materials.some(m=>!m.external&&m.id!==shader.id&&m.class===shader.class)&&
        <label><input type="checkbox" checked={copyLayers} onChange={e=>setCopyLayers(e.target.checked)}/> Include matching detail and mask layers</label>}
      {otherSurfaces.length>0&&
        <button type="button" className="small-button" title={'Also changes every object using '+otherSurfaces.map(s=>s.material.path).join(', ')}
          onClick={()=>{
            try {
              let next=project;
              for(const {material,changes} of otherSurfaces)
                for(const {field,value} of changes)next=setTagValue(next,material,field,value);
              if(edit(next,'Match textures across shared materials')===false)return;
              for(const {material} of otherSurfaces)localPreview?.(material)?.clear();
              onBitmapChange?.();
            }catch(reason){notify(String(reason));}
          }}>{copyLayers?'Copy matching textures':'Copy base texture'} to {otherSurfaces.length} other shared {otherSurfaces.length===1?'material':'materials'}</button>}
  </>;
}
