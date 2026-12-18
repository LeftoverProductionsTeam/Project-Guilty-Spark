import NativeTagOperations from './NativeTagOperations';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { call, native } from '../api';
import { fieldValue, shortPath } from '../editor';
import { readOwnedBitmapImage } from '../ownedBitmapPreview';
import { renamedTagPath } from '../tagRenames';
import type { Project, Tag, TagField } from '../types';
import BitmapPreview from './BitmapPreview';
import '../materialBitmapSwap.css';

const bitmapRoles: Readonly<Record<string, string | undefined>> = {
  'shader-base-bitmap': 'base',
  'shader-multipurpose-bitmap': 'multipurpose',
  'shader-primary-detail-bitmap': 'primaryDetail',
  'shader-secondary-detail-bitmap': 'secondaryDetail',
  'shader-micro-detail-bitmap': 'microDetail',
  'shader-layer-1-bitmap': 'layer1',
  'shader-layer-2-bitmap': 'layer2',
  'shader-layer-3-bitmap': 'layer3',
};

export function materialBitmapRole(key: string) {
  return bitmapRoles[key];
}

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

export default function MaterialBitmapSwap({
  project, shader, field, tags, change, localPreview, nativeEdit,
}: {
  project: Project;
  shader: Tag;
  field: TagField;
  localPreview?: LocalBitmapPreview;
  nativeEdit?: {version:number;dirty:boolean;scope?:string};
  tags: Tag[];
  change: (field: TagField, value: number) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0), imageDrop=useRef<HTMLDivElement>(null);
  const preview=useRef(localPreview);
  preview.current=localPreview;
  const value = fieldValue(project, shader, field);
  const bitmaps = useMemo(() => tags.filter(tag => tag.class === 'bitm').map(tag => {
    const path = renamedTagPath(project, tag);
    const parts = path.split(/[\\/]/);
    return {id:tag.id, path, label:shortPath(path) + (parts.length > 1 ? ' · ' + parts.slice(0,-1).join('/') : '')};
  }).sort((a,b) => a.label.localeCompare(b.label)), [tags,project.tagRenames]);
  const label = field.key === 'shader-base-bitmap' ? 'Bitmap' : field.label;
  const current = bitmaps.find(tag => tag.id === value);
  useEffect(() => {
    setLoading(false);
    setError('');
    return () => { latest.current++; };
  }, [project.source, project.tagEdits, shader.id, value]);

  async function loadImage(file:()=>Promise<File>) {
    const apply=preview.current?.load;
    if(!apply)return;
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
  },[!!localPreview,project.id,shader.id]);

  async function swap(replacement: number) {
    const revision = ++latest.current;
    setLoading(true);
    setError('');
    try {
      if (replacement !== field.value) await readOwnedBitmapImage(project, replacement, 0);
      if (revision === latest.current) { preview.current?.clear(); change(field, replacement); }
    } catch {
      if (revision === latest.current) setError('This bitmap could not be loaded. Choose another 2D bitmap from this map.');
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
            : current?.path} onChange={event => void swap(Number(event.currentTarget.value))}>
            {!current && <option value={value} disabled>Unavailable</option>}
            {bitmaps.map(tag => <option key={tag.id} value={tag.id}>{tag.label}</option>)}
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

function ArtworkReview({project,bitmap,dirty,file}:{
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
