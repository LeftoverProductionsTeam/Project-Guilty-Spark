import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { artworkTargets } from '../ceSceneryRevision';
import { ceImpactMaterials } from '../haloObj';
import { impactSuffix, usesSavedTexture, ceShaderChoices, ceShaderPath, savedSceneryPath, type CeMapShaders } from '../ceScenery';
import { decodeBoundedBase64 } from '../boundedBase64';
import { type SavedArtworkLayers, copyTexture, currentTexture, subscribeTexture, textureDetail, textureMapping } from '../haloDds';
import { ArtworkReview, sceneryArtworkTarget, type LocalBitmapPreview } from './MaterialBitmapSwap';
import type { Asset, CeSceneryLod, Project, Tag } from '../types';
import { Notice, NumberField } from './ui';

type ReduceScenery = (targetTriangles: number, maxError: number, signal: AbortSignal) => Promise<void>;

function ReduceCopy({ triangles, onReduce }: { triangles: number; onReduce: ReduceScenery }) {
  const limit = Math.min(4096, triangles - 1);
  const [target, setTarget] = useState(String(triangles > 4096 ? limit : Math.max(4, Math.floor(triangles / 2))));
  const [percent, setPercent] = useState('1');
  const [status, setStatus] = useState<'idle' | 'running' | 'cancelling'>('idle');
  const busy = status !== 'idle';
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);
  const validTarget = Number.isInteger(Number(target)) && Number(target) >= 4 && Number(target) <= limit;
  const validError = Number(percent) > 0 && Number(percent) <= 100;
  async function reduce() {
    if (pending.current || !validTarget || !validError) return;
    const task = new AbortController();
    pending.current = task;
    setStatus('running');
    setError('');
    try {
      await onReduce(Number(target), Number(percent) / 100, task.signal);
    } catch (reason) {
      if (!task.signal.aborted) setError((reason instanceof Error ? reason.message : String(reason ?? '')) ||
        'Check that the OBJ is closed and has complete UVs, then try again.');
    } finally {
      if (pending.current === task) {
        pending.current = null;
        setStatus('idle');
      }
    }
  }
  return <div style={{display:'grid',gap:4,minWidth:0}}>
    <strong>{triangles.toLocaleString()} triangles · Collision limit 4,096</strong>
    <small>Only this placement uses the copy. Undo restores the original and keeps the new OBJ in the Asset Library.</small>
    <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6}}>
      <label>Target triangles
        <input type="number" style={{width:'100%'}} min={4} max={limit} step={1} value={target} disabled={busy}
          aria-invalid={!validTarget} onChange={event => setTarget(event.target.value)}/>
      </label>
      <label>Max error (%)
        <input type="number" style={{width:'100%'}} min={0} max={100} step="any" value={percent} disabled={busy}
          aria-invalid={!validError} onChange={event => setPercent(event.target.value)}/>
      </label>
    </div>
    {!validTarget ? <small role="alert">Enter a whole number from 4 to {limit.toLocaleString()}.</small>
      : !validError ? <small role="alert">Enter a percentage above 0 and up to 100.</small>
      : <small>Lower error preserves more detail and may prevent reaching the target.</small>}
    <button type="button" disabled={busy || !validTarget || !validError} onClick={reduce}>Create simplified copy</button>
    {busy && <div className="button-row">
      <small role="status">{status === 'running' ? 'Simplifying mesh…' : 'Cancelling…'}</small>
      <button type="button" className="small" disabled={status === 'cancelling'} onClick={() => {
        setStatus('cancelling');
        pending.current?.abort();
      }}>Cancel</button>
    </div>}
    {error && <small role="alert" style={{overflowWrap:'anywhere'}}>{error}</small>}
  </div>;
}

function SavedArtwork({read,name}:{read:()=>Promise<SavedArtworkLayers>;name:string}){
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  async function load(){
    const token=++generation.current;
    const previous=currentTexture();
    setBusy(true);setMessage('');
    try{
      const [encoded,detail,mapping]=await read();
      if(token!==generation.current)return;
      if(currentTexture()!==previous)throw Error('A newer texture was copied. Choose the saved texture again to replace it.');
      const bytes=decodeBoundedBase64(encoded,16*1024*1024,129);
      copyTexture(new File([bytes],name.replace(/\.obj$/i,'.dds'),{type:'image/vnd-ms.dds'}),mapping??undefined,detail??undefined);
      setMessage('Saved texture ready. Choose a map shader and select Preview copied texture.');
    }catch(error){if(token===generation.current)setMessage(String(error));}
    finally{if(token===generation.current)setBusy(false);}
  }
  return <>
    <button type="button" disabled={busy} onClick={()=>void load()}>{busy?'Reading texture…':'Copy saved model texture'}</button>
    {message&&<small role="status">{message}</small>}
  </>;
}

type ReplaceTexture=(file:File,selected:string[],ids?:readonly string[])=>Promise<void>;
function PlacementTexture({apply,groups,multiple,ids}:{apply:ReplaceTexture;groups:string[][];multiple:boolean;ids?:readonly string[]}){
  const [all,setAll]=useState(false);
  const [choice,setChoice]=useState('');
  const selected=groups.length===1?groups[0]:groups.find(group=>group[0]===choice);
  const file=useSyncExternalStore(subscribeTexture,currentTexture,currentTexture);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const picker=useRef<HTMLInputElement>(null);
  async function replace(image:File){
    if(saving||!selected)return;
    setSaving(true);setError('');
    try{await apply(image,selected,all?ids:undefined);}catch(reason){setError(String(reason));}finally{setSaving(false);}
  }
  return <>
    {ids&&ids.length>1&&<label>Apply texture to
      <select disabled={saving} value={all?'all':'one'} onChange={e=>setAll(e.target.value==='all')}>
        <option value="one">This placement</option>
        <option value="all">All {ids.length} placements of this model</option>
      </select>
    </label>}
    {groups.length>1?<label>Material to replace
      <select value={choice} disabled={saving} onChange={e=>setChoice(e.target.value)}>
        <option value="">Choose a material…</option>
        {groups.map(([name])=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>:multiple&&<small style={{overflowWrap:'anywhere'}}>Texture for {selected?.join(', ')}. One image is stored per model. To switch parts, assign a map shader to the listed parts first.</small>}
    <input hidden type="file" ref={picker} accept=".dds" disabled={saving||!selected} onChange={event=>{
      const image=event.currentTarget.files?.[0];
      event.currentTarget.value='';
      if(image)void replace(image);
    }}/>
    <button type="button" disabled={saving||!selected} onClick={()=>picker.current?.click()}>
      {saving?'Applying texture…':all?'Choose DDS for all placements':'Choose DDS for this placement'}
    </button>
    {file&&<button type="button" disabled={saving||!selected} title={file.name} onClick={()=>void replace(file)}>
      {all?'Use copied texture on all placements':'Use copied texture on this placement'}
    </button>}
    {file&&textureMapping(file)&&<small>Includes scale and offset · {textureMapping(file)!.slice(0,4).join(', ')}{textureMapping(file)![4]&&(textureDetail(file)?' · Separate detail ×':' · Detail ×')+textureMapping(file)![4]}</small>}
    <small style={{overflowWrap:'anywhere'}}>{file&&file.name+' · '}{all?'One shared copy is saved in the Asset Library. Undo restores all placements together.':'Saves a separate model in the Asset Library. Other placements keep their textures.'}</small>
    {error&&<small role="alert">{error}</small>}
  </>;
}

function SceneryArtwork({preview}:{preview:LocalBitmapPreview}) {
  const file=useSyncExternalStore(subscribeTexture,currentTexture,currentTexture);
  const request=useRef(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    setError('');
    setBusy(false);
    return ()=>{request.current++;};
  },[file]);
  if(!file&&!preview.file)return null;
  async function apply(image:File){
    const token=++request.current;
    const valid=()=>request.current===token&&currentTexture()===image;
    setBusy(true);
    setError('');
    try { await preview.load(image,valid); }
    catch(reason){ if(valid())setError(reason instanceof Error?reason.message:String(reason)); }
    finally { if(valid())setBusy(false); }
  }
  return <div>
    <div className="button-row">
      {file&&file!==preview.file&&<button type="button" disabled={busy} title={file.name}
        onClick={()=>void apply(file)}>{busy?'Loading texture…':'Preview copied texture'}</button>}
      {preview.file&&<button type="button" onClick={()=>{
        request.current++;setBusy(false);setError('');preview.clear();
      }}>Clear preview</button>}
    </div>
    <small style={{overflowWrap:'anywhere'}}>{preview.file?.name??file?.name} · Preview only on all surfaces using this shader.</small>
    {error&&<small role="alert">{error}</small>}
  </div>;
}

function ShaderField({ material, value, choices, assign, shaderId, preview, onOpenShader, artwork, privatePath }: {
  privatePath?:string;
  artwork?:LocalBitmapPreview;
  shaderId?: number; preview: string; onOpenShader?: (id: number) => void;
  material: string; value: string; choices: ReturnType<typeof ceShaderChoices>; assign: (path: string) => void;
}) {
  // Mesh artwork and shader choices can arrive after selection on reopen.
  // Only keep the manual entry box open if the creator explicitly chose it.
  const [manualEntry, setCustom] = useState(false);
  const custom = manualEntry || (!!value && value !== privatePath && !choices.some(([path]) => path === value));
  const [error, setError] = useState('');
  return <div style={{display:'grid',gap:4,minWidth:0}}>
    <label style={{overflowWrap:'anywhere'}}>{material}
      <select aria-label={'Halo shader for ' + material} value={custom ? '__custom__' : value}
        style={{width:'100%',minWidth:0}} title={value || 'Choose a shader from this map or enter its path in the editable tags.'}
        onChange={event => {
          const path = event.target.value;
          setError('');
          setCustom(path === '__custom__');
          if (path !== '__custom__') assign(path);
        }}>
        <option value="">Unassigned</option>
        {privatePath && <option value={privatePath}>Saved model texture · Separate CE material</option>}
        <option value="__custom__">Enter a source tag path…</option>
        {choices.map(([path, kind]) => <option key={path} value={path}>{path} · {kind === 'soso' ? 'Model' : 'Environment'}</option>)}
      </select>
    </label>
    {custom && <input type="text" aria-label={'Shader path for ' + material} defaultValue={value}
      placeholder="levels/example/shaders/stone" aria-invalid={!!error}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') { event.currentTarget.value = value; setError(''); event.currentTarget.blur(); }
      }}
      onBlur={event => {
        if (event.target.value === value) return;
        try {
          const path = ceShaderPath(event.target.value);
          event.target.value = path;
          setError('');
          assign(path);
        } catch (problem) { setError(String(problem)); }
      }}/>}
    {value && <div className="button-row">
      <small>{preview}</small>
      {shaderId != null && onOpenShader && <button type="button" className="small"
        aria-label={'Edit shared shader for ' + material} title="Open this shared material in the Tag editor"
        onClick={() => onOpenShader(shaderId)}>Edit shader</button>}
    </div>}
    {artwork&&<SceneryArtwork preview={artwork}/>}
    {error && <small role="alert">{error} Assignment unchanged.</small>}
  </div>;
}

type DetailOptions = {
  choices: Asset[];
  binding?: CeSceneryLod;
  change: (near?: Asset, pixels?: number) => void;
};

function NearModel({ far, options }: { far: Asset; options: DetailOptions }) {
  const { choices, binding, change } = options;
  const near = binding && binding.farSha256 === far.sha256
    ? choices.find(a => a.id === binding.nearAssetId && a.sha256 === binding.nearSha256) : undefined;
  if (!choices.length && !binding) return null;
  return <div style={{display:'grid',gap:4,minWidth:0}}>
    <label>Near model
      <select aria-label="Near model" style={{minWidth:0,width:'100%'}}
        value={near?.id ?? (binding ? 'unavailable' : '')}
        onChange={e => {
          const id = e.target.value;
          if (!id) return change();
          const selected = choices.find(a => a.id === id);
          if (selected) change(selected, binding?.switchPixels);
        }}>
        <option value="">Single model at all distances</option>
        {binding && !near && <option value="unavailable" disabled>Missing or changed model</option>}
        {choices.map(a => <option key={a.id} value={a.id}>{a.name} · {a.triangles.toLocaleString()} triangles · {a.sha256.slice(0,8)}</option>)}
      </select>
    </label>
    {binding && !near && <small role="alert">Choose a replacement or select Single model to remove the link.</small>}
    {near && binding && <label>Switch size (pixels)
      <NumberField key={near.id} label="Switch size (pixels)" value={binding.switchPixels} min={1} max={4096} step={1}
        validate={n => Number.isInteger(n) ? '' : 'Use whole pixels.'}
        onCommit={pixels => change(near,pixels)}/>
    </label>}
    <small>{near ? 'The game uses the near model at this size and above. Game detail settings can override the switch. The simpler mesh handles distance, collision and the editor preview.' :
      'For more detail up close, choose the original of a simplified copy. Both models must share the same origin, size and alignment.'}</small>
  </div>;
}

export default function CeSceneryMaterials({ placementIds, restore, asset, shaders, paths, assign, disabled, setupRequired, textures, textured, onOpenShader, onReduce, lod, localPreview, nativeReview, readArtwork, artworkDigest, replaceTexture }: {
  placementIds?:readonly string[];
  replaceTexture?:ReplaceTexture;
  restore?:{count:number;apply:()=>void};
  artworkDigest?:string;
  readArtwork?:()=>Promise<SavedArtworkLayers>;
  nativeReview?:{project:Project;tags:Tag[];dirty:boolean;epoch:number};
  localPreview?:(shader:Tag)=>LocalBitmapPreview|undefined;
  asset: Asset; shaders: CeMapShaders; paths?: Record<string,string>;
  lod?: DetailOptions;
  onReduce?: ReduceScenery;
  textures: Readonly<Record<number,unknown>>; textured: boolean; onOpenShader?: (id: number) => void;
  assign: (material: string, path: string, fill?:boolean) => void; disabled: boolean; setupRequired: boolean;
}) {
  const choices = useMemo(() => ceShaderChoices(shaders), [shaders]);
  const binding = (material: string) => paths && Object.hasOwn(paths, material) ? paths[material] : '';
  const savedBase = savedSceneryPath(artworkDigest);
  const assigned=asset.materials.filter(binding);
  const count=assigned.length;
  const fillChoices=count===asset.materials.length?[]:assigned.filter(name=>{
    const path=binding(name);
    return path.startsWith('scenery/spark_art/') ? usesSavedTexture(path,savedBase)&&!shaders.has(path) : shaders.get(path)!==null;
  });
  return <fieldset data-asset-id={asset.id} disabled={disabled} style={{minWidth:0,display:'grid',gap:'var(--gs-ui-gap)'}}>
    <legend>CE scenery materials</legend>
    {replaceTexture&&asset.materials.length>0&&asset.hasUvs&&<PlacementTexture key={JSON.stringify([asset.id,placementIds])} ids={placementIds} apply={replaceTexture} multiple={asset.materials.length>1} groups={artworkTargets(asset,paths)}/>}
    {readArtwork&&<SavedArtwork key={asset.id+asset.sha256} read={readArtwork} name={asset.name}/>}
    <small>{count}/{asset.materials.length} assigned · Shader changes below affect all copies of this model.</small>
    {restore&&restore.count>0&&<button type="button" className="small-button" onClick={restore.apply}
      title="Use the model’s saved texture and impact settings only on unassigned parts.">
      Restore {restore.count} saved material{restore.count===1?'':'s'}
    </button>}
    {fillChoices.length>0 && <label>Fill {asset.materials.length-count} unassigned with
      <select value="" onChange={e=>{
        const from=e.target.value;
        if(from)assign(from,binding(from),true);
      }}>
        <option value="">Choose an assigned material…</option>
        {fillChoices.map(name=>
          <option key={name} value={name}>{name} · {binding(name).split('/').pop()}</option>)}
      </select>
    </label>}
    {setupRequired && <Notice tone="warning">In Build &amp; playtest, set the CE target to MCC H1A kit and connect the kit, Invader and matching editable CE tags.</Notice>}
    {(!asset.hasUvs || asset.triangles > 32768 || asset.vertices > 65535) ?
      <Notice tone="warning">Use complete UVs, up to 32,768 visible triangles and 65,535 vertices.</Notice> :
      asset.triangles > 4096 && <small>Keep this detail with a separate closed collision shape of up to 4,096 triangles. Without one, simplify the model before building.</small>}
    {asset.kind === 'obj' && asset.hasUvs && asset.triangles > 4096 && onReduce && <details key={asset.id}>
      <summary>Simplify visible geometry</summary>
      <ReduceCopy triangles={asset.triangles} onReduce={onReduce}/>
    </details>}
    {asset.kind === 'obj' && asset.hasUvs && asset.triangles > 4 && asset.triangles <= 4096 && onReduce && !lod?.binding &&
      <details key={asset.id}>
        <summary>Make a smaller model for distance</summary>
        <small>After simplifying, select the original under Near model to keep its detail up close.</small>
        <ReduceCopy triangles={asset.triangles} onReduce={onReduce}/>
      </details>}
    {lod && <NearModel far={asset} options={lod}/>}
    {asset.materials.map(name => {
      const path = binding(name);
      const privatePath=usesSavedTexture(path,savedBase)?path:savedBase;
      const tag = shaders.get(path);
      const preview = path === privatePath ? 'Saved texture selected for the next CE build.'
        : tag === null ? 'Multiple shaders share this path. Choose a unique shader.'
        : !tag ? 'Source tags only. No preview in this map.'
        : !asset.hasUvs ? 'Add UVs to preview this material.'
        : !textured ? 'Switch to Textured to preview.'
        : textures[tag.id] ? 'Map texture ready' : 'Map texture unavailable or loading';
      const artwork=tag?localPreview?.(tag):undefined;
      const bitmap=nativeReview&&tag&&artwork?.file?sceneryArtworkTarget(nativeReview.project,nativeReview.tags,tag):undefined;
      return <div key={JSON.stringify([asset.id,name,path])} style={{minWidth:0}}>
        <ShaderField material={name} privatePath={privatePath} value={path} choices={choices} assign={value => assign(name,value)}
          shaderId={tag?.id} preview={preview} onOpenShader={onOpenShader} artwork={artwork}/>
        {savedBase&&path===privatePath&&<label>CE impact material
          <select disabled={disabled} value={impactSuffix(path)} onChange={e=>assign(name,savedBase+e.target.value)}>
            <option value="">Default (dirt)</option>
            {ceImpactMaterials.map(([id,label],i)=><option key={id} value={'_'+i}>{label}</option>)}
          </select>
        </label>}
        {privatePath && <button type="button" disabled={path===privatePath}
          title="Build a separate CE material with the saved texture. Shared artwork stays unchanged."
          onClick={()=>assign(name,privatePath)}>{path===privatePath?'Using saved texture':'Use saved texture in CE build'}</button>}
        {nativeReview&&artwork?.file&&(bitmap?<div style={{display:'grid',minWidth:0}}>
          <small style={{overflowWrap:'anywhere'}}>Shared bitmap · {bitmap.path}</small>
          <ArtworkReview key={JSON.stringify([nativeReview.project.id,nativeReview.project.source?.sha256,
            nativeReview.epoch,tag?.id,bitmap.id])} project={nativeReview.project}
            bitmap={bitmap} dirty={nativeReview.dirty} file={artwork.file}/>
        </div>:<small>To replace artwork, choose a shader with a local base bitmap.</small>)}
      </div>;
    })}
    <small>Use a model or environment shader with a unique filename in your editable tags. The build checks the shader sources, UVs and closed collision mesh.</small>
  </fieldset>;
}
