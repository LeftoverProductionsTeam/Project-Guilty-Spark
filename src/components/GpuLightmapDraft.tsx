import {useEffect,useMemo,useRef,useState} from 'react';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import NativeTagOperations from './NativeTagOperations';
import type {Project,MapInspection,MeshData,ShaderPreview,Vec3} from '../types';
import type {EditorEnvironment} from '../environment';
import {call} from '../api';
import {texturePreviewBudget} from '../resourceBudgets';
import {configureSourceTexture} from '../sourceTexture';
import {bitmapImageKey,decodeOwnedBitmapBatch,uniqueBitmapTargets,MAX_NATIVE_BITMAP_BATCH,type OwnedBitmapBatchResponse} from '../ownedBitmapBatch';
import {environmentValue,skyLightDirection,sunlightPosition,toHex,validateEnvironment} from '../environment';
import {inspectLightmapPages} from '../haloLightmap';
import {viewportCutoutMasks,workshopMaskSlots,gpuPageSizes,bakeGpuLightmapDraft,encodeAetherLightmapPage,nativeLightmapRgba,nativePageTarget,gpuPageHasCompleteUvs,gpuLightmapRendererIssue,gpuPageOptions} from '../gpuLightmap';
import {downloadMedia} from '../machinimaCapture';
import type {GpuLightmapDraft as Draft} from '../gpuLightmap';

/** Capture the existing R3F renderer; never construct a second context. */
export function GpuLightmapRenderer({onRenderer}:{onRenderer:(renderer:THREE.WebGLRenderer|null)=>void}) {
  const renderer=useThree(s=>s.gl);
  useEffect(()=>{onRenderer(renderer);return ()=>onRenderer(null);},[renderer,onRenderer]);
  return null;
}

/** Preview and native review share the same linear PNG, including chart padding. */
async function displayPage(draft:Draft,signal:AbortSignal):Promise<Blob> {
  const canvas=document.createElement('canvas');canvas.width=draft.size;canvas.height=draft.height??draft.size;
  try {
    const context=canvas.getContext('2d');
    if(!context)throw Error('Draft image preview is unavailable.');
    context.putImageData(new ImageData(nativeLightmapRgba(draft),draft.size,draft.height??draft.size),0,0);
    signal.throwIfAborted();
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('Draft image encoding failed.')),'image/png'));
    signal.throwIfAborted();
    return blob;
  } finally {canvas.width=canvas.height=0;}
}

type Slot={bitmapTagId:number;imageIndex:number};
type Inputs={slots:Slot[];textures:Map<string,THREE.Texture>;issue?:string};
function useWorkshopBitmaps(projectId:string,buildId:string|undefined,source:string|undefined,
  slots:Slot[],role:'lightmap'|'shader',reserve:(bytes:number)=>()=>void){
  const [ready,setReady]=useState<Inputs>();
  const reserveRef=useRef(reserve);
  reserveRef.current=reserve;
  useEffect(()=>{
    if(!buildId||!source||!slots.length)return;
    let live=true;
    const releases:Array<()=>void>=[];
    const textures=new Map<string,THREE.Texture>();
    const dispose=()=>{
      for(const texture of textures.values())texture.dispose();
      textures.clear();
      for(const release of releases.splice(0))release();
    };
    async function load(hash:string){
      const unique=[...new Map(slots.map(s=>[bitmapImageKey(s.bitmapTagId,s.imageIndex),s])).values()];
      for(let i=0;i<unique.length;i+=MAX_NATIVE_BITMAP_BATCH){
        const targets=uniqueBitmapTargets(unique.slice(i,i+MAX_NATIVE_BITMAP_BATCH),hash);
        const response=await call<OwnedBitmapBatchResponse>('preview_owned_cache_bitmap_batch',{
          projectId,workshopBuildId:buildId,requests:targets.map(({bitmapTagId,imageIndex})=>({bitmapTagId,imageIndex})),
        });
        if(!live)return;
        for(const [key,item] of decodeOwnedBitmapBatch(response,targets)){
          const image=item.image;
          if(!image)throw Error(item.error||'The compiled map does not contain this image.');
          releases.push(reserveRef.current(image.pixels.byteLength));
          const texture=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
          textures.set(key,texture);
          configureSourceTexture(texture,role,[image]);
          texture.userData.nativeLightmapSource=hash;
        }
      }
      if(live)setReady({slots,textures});
    }
    // Coalesce rapid page changes before reading the compiled cache.
    const timer=setTimeout(()=>void load(source).catch(error=>{
      dispose();
      if(live)setReady({slots,textures,issue:String(error)});
    }),90);
    return ()=>{live=false;clearTimeout(timer);dispose();};
  },[projectId,buildId,source,slots,role]);
  return ready?.slots===slots?ready:undefined;
}

const emptyTextures={};

type PageApplied=(key:string,label:string,restore:boolean)=>void;
export function WorkshopLighting({project,buildId,epoch,active,renderer,environment,previousPage,onPageApplied}:{
  previousPage?:string;onPageApplied:PageApplied;
  project:Project;buildId:string;epoch:number;active:boolean;renderer:THREE.WebGLRenderer|null;
  environment?:EditorEnvironment|null;
}){
  const [inspection,setInspection]=useState<MapInspection>();
  const [issue,setIssue]=useState('');
  const lights=useMemo(()=>environmentValue(environment),[environment]);
  const reserved=useRef(0);
  useEffect(()=>{
    let current=true;
    void call<MapInspection>('workshop_lighting_source',{projectId:project.id,buildId})
      .then(map=>{if(current)setInspection(map);})
      .catch(error=>{if(current)setIssue(String(error));});
    return ()=>{current=false;};
  },[project.id,buildId]);
  function reserve(bytes:number){
    if(!Number.isSafeInteger(bytes)||bytes<=0||reserved.current+bytes>texturePreviewBudget())
      throw Error('Choose a smaller page or reduce shadow quality to fit the preview budget.');
    reserved.current+=bytes;
    let held=true;
    return ()=>{if(held){held=false;reserved.current-=bytes;}};
  }
  if(!inspection)return <small role="status">{issue||'Reading lighting from the saved build…'}</small>;
  return <div style={{flexShrink:0}}>
    <small>Preview the saved sky lights on compiled surfaces. Accept each page, then rebuild working tags in Runtime &amp; tools. A new geometry build replaces these edits.</small>
    <GpuLightmapDraft project={project} dirty={false} epoch={epoch} workshopBuildId={buildId}
      active={active} renderer={renderer} environment={lights} mesh={inspection.renderMesh??null}
      previousPage={previousPage} onPageApplied={onPageApplied}
      inspection={inspection} textures={emptyTextures} extras={emptyTextures}
      reserveBytes={reserve} hasNativeSettings={false}/>
  </div>;
}

export default function GpuLightmapDraft({previousPage,onPageApplied,workshopBuildId,lightmaps,replacements,extraReplacements,textures,extras,project,dirty,epoch,renderer,mesh,inspection,environment,active,reserveBytes,hasNativeSettings}:{
  previousPage?:string;onPageApplied?:PageApplied;
  workshopBuildId?:string;
  extraReplacements?:Record<string,THREE.Texture>;
  replacements?:Record<number,THREE.Texture>;
  lightmaps?:Record<string,THREE.Texture>;
  textures:Record<number,THREE.Texture>;extras:Record<string,THREE.Texture>;
  project:Project;dirty:boolean;epoch:number;
  renderer:THREE.WebGLRenderer|null;mesh:MeshData|null;inspection:MapInspection|null;
  environment:EditorEnvironment;active:boolean;hasNativeSettings:boolean;reserveBytes:(bytes:number)=>()=>void;
}) {
  const pages=useMemo(()=>inspectLightmapPages(mesh),[mesh]);
  const shaders=useMemo(()=>Object.fromEntries((inspection?.tags??[]).filter(t=>t.shaderPreview)
    .map(t=>[t.id,t.shaderPreview!])) as Record<number,ShaderPreview>,[inspection]);
  const [selection,setSelection]=useState<{source?:string;key:string}|undefined>(previousPage?{source:inspection?.sha256,key:previousPage}:undefined),[requestedSize,setSize]=useState<number>();
  const [shadowSize,setShadowSize]=useState<512|1024|2048>(1024);
  const cutoutTags=useMemo(()=>inspection?.tags.filter(tag=>tag.shaderPreview?.alphaTest)??[],[inspection]);
  const viewportMasks=useMemo(()=>workshopBuildId?{}:viewportCutoutMasks(
    cutoutTags,textures,extras,project.tagEdits,replacements??{},extraReplacements
  ),[workshopBuildId,cutoutTags,textures,extras,project.tagEdits,replacements,extraReplacements]);
  const initialOptions=useMemo(()=>gpuPageOptions(mesh,shaders,viewportMasks),[mesh,shaders,viewportMasks]);
  const page=pages.find(p=>selection?.source===inspection?.sha256&&p.key===selection?.key)
    ??pages.find(initialOptions.compatible)??pages.find(p=>p.withRealUvs)??pages[0];
  const maskSlots=useMemo(()=>workshopBuildId&&mesh&&inspection&&page
    ?workshopMaskSlots(mesh,inspection.tags,page.bspIndex):[],[workshopBuildId,mesh,inspection,page?.bspIndex]);
  const maskInputs=useWorkshopBitmaps(project.id,workshopBuildId,inspection?.sha256,maskSlots,'shader',reserveBytes);
  const cutouts=useMemo(()=>{
    if(!maskInputs)return viewportMasks;
    const masks={...viewportMasks};
    for(const slot of maskSlots){
      const texture=maskInputs.textures.get(bitmapImageKey(slot.bitmapTagId,slot.imageIndex));
      if(texture)masks[slot.shaderId]={texture,scale:slot.separate?[1,1]:shaders[slot.shaderId].uvScale??[1,1]};
    }
    return masks;
  },[maskSlots,maskInputs,viewportMasks,shaders]);
  const options=useMemo(()=>gpuPageOptions(mesh,shaders,cutouts),[mesh,shaders,cutouts]);
  const siblings=pages.filter(p=>p.bspIndex===page?.bspIndex);
  const position=page?siblings.indexOf(page):-1;
  const selectPage=(key:string)=>{
    setSize(undefined);
    setSelection({source:inspection?.sha256,key});
  };
  const [bounce,setBounce]=useState(0),[emission,setEmission]=useState(0);
  const [retain,setRetain]=useState(80);
  const sourceMatches=project.source?.sha256===inspection?.sha256 ||
    (!!workshopBuildId&&!!project.quickForge&&!project.source);
  const bitmap=useMemo(()=>mesh&&page&&inspection&&sourceMatches&&
    [609,13].includes(inspection.header.version)?nativePageTarget(inspection.renderMesh??mesh,page.bspIndex,page.page):undefined,
    [mesh,page,inspection,sourceMatches]);
  const slots=useMemo(()=>workshopBuildId&&bitmap?[{bitmapTagId:bitmap.id,imageIndex:bitmap.page}]:[],[workshopBuildId,bitmap]);
  const inputs=useWorkshopBitmaps(project.id,workshopBuildId,inspection?.sha256,slots,'lightmap',reserveBytes);
  const compiled=bitmap&&inputs?.textures.get(bitmapImageKey(bitmap.id,bitmap.page));
  const candidate=page&&lightmaps?.[page.key];
  const original=compiled??(candidate&&inspection&&candidate.userData.nativeLightmapSource===inspection.sha256&&
    candidate.userData.nativeLightmapKey===page?.key?candidate:undefined);
  const image=original?.image as {width?:number;height?:number}|undefined;
  const nativeSize=image?.width&&image.height&&gpuPageSizes.includes(image.width)&&gpuPageSizes.includes(image.height)
    ?[image.width,image.height]:undefined;
  const size=requestedSize??nativeSize?.[0]??512;
  const height=requestedSize??nativeSize?.[1]??size;
  const rectangular=nativeSize&&nativeSize[0]!==nativeSize[1];
  const complete=useMemo(()=>mesh&&page&&gpuPageHasCompleteUvs(mesh,page.bspIndex,page.page),[mesh,page]);

  const blocker=page&&options.blocked.get(page.bspIndex);
  const material=useMemo(()=>blocker===undefined?undefined:inspection?.tags.find(t=>t.id===blocker)?.path,[inspection,blocker]);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),[preview,setPreview]=useState<{url:string;label:string}|null>(null);
  const [progress,setProgress]=useState(0);
  const operation=useRef<AbortController|null>(null),held=useRef<(Draft & {url:string;blob:Blob})|null>(null);
  function discard() {if(held.current){URL.revokeObjectURL(held.current.url);held.current.release();held.current=null;}}
  // Retained editor may pause. Cancel pending work without sharing its GL state.
  // Completed drafts survive workspace pauses; geometry/source/light changes invalidate them.
  useEffect(()=>{
    operation.current?.abort();discard();setPreview(null);setStatus('');
    return ()=>{operation.current?.abort();discard();};
  },[renderer,mesh,inspection?.sha256,shaders,environment,page?.key,size,height,shadowSize,cutouts,original,retain,bounce,emission]);
  useEffect(()=>{if(!active&&operation.current){operation.current.abort();setStatus('GPU draft stopped while this editor is paused.');}},[active]);

  async function bake() {
    if(busy||!renderer||!mesh||!inspection||!page||!active)return;
    const controller=new AbortController();operation.current=controller;
    discard();setPreview(null);setBusy(true);setProgress(0);setStatus('Preparing lightmap preview');
    let output:Draft|undefined,url:string|undefined;
    try {
      validateEnvironment(environment);
      const linear=(color:Vec3,power:number):Vec3=>{
        const c=new THREE.Color(toHex(color));return [c.r*power,c.g*power,c.b*power];
      };
      output=await bakeGpuLightmapDraft(renderer,mesh,shaders,{sourceSha256:inspection.sha256,bspIndex:page.bspIndex,
        page:page.page,size,height,shadowSize,cutouts,bounce:bounce/100,emission:emission/100,ambient:linear(environment.ambientColor,environment.ambientIntensity),
        original:original&&retain?{texture:original,weight:retain/100}:undefined,
        additionalLights:environment.additionalLights?.filter(l=>l.intensity>0).map(l=>({
          direction:skyLightDirection(l.azimuth,l.elevation,1),color:linear(l.color,l.intensity)})),
        sunlight:linear(environment.sunColor,environment.sunIntensity),directionToSun:sunlightPosition(environment,1),
        signal:controller.signal,reserveBytes,progress:(stage,value)=>{
          if(!controller.signal.aborted){setStatus(stage);setProgress(value);}
        }});
      setProgress(90);
      const blob=await displayPage(output,controller.signal);
      controller.signal.throwIfAborted();
      url=URL.createObjectURL(blob);
      held.current={...output,url,blob};
      setPreview({url,label:(emission||bounce?(output.surfaceLights??0)+' surface lights · '+(output.lampSamples?output.lampSamples+' lamp samples · ':''):'')+output.triangles+' triangles · '+output.coveredTexels+' covered texels · '+output.size+' × '+height});
      setProgress(100);
      setStatus('Lighting preview ready.');
      output=undefined;url=undefined;
    } catch(error) {
      if(!controller.signal.aborted)setStatus(error instanceof Error?error.message:String(error));
    } finally {
      output?.release();if(url)URL.revokeObjectURL(url);
      if(operation.current===controller){operation.current=null;setBusy(false);}
    }
  }
  async function nativeArtwork(){
    const draft=held.current;
    if(!draft||!active||draft.sourceSha256!==inspection?.sha256||draft.key!==page?.key||draft.size!==size||draft.height!==height)
      throw Error('The lighting source changed. Bake the page again.');
    const result=await draft.blob.arrayBuffer();
    if(held.current!==draft)throw Error('The lighting source changed. Bake the page again.');
    return result;
  }
  let unavailable:string|undefined;
  if(!page?.withRealUvs)unavailable='Choose a BSP with existing lightmap UVs.';
  else if(!complete)unavailable='Some surfaces on this page lack lightmap UVs. Choose another page or rebuild the BSP lightmaps.';
  else if(maskSlots.length&&!maskInputs)unavailable='Reading cutout textures…';
  else if(maskInputs?.issue)unavailable='Cannot read shadow masks. '+maskInputs.issue+' Use the native baker.';
  else if(blocker!==undefined&&shaders[blocker]?.alphaTest&&!cutouts[blocker])unavailable='Load the cutout texture for '+(material??'this surface')+' or use the native baker.';
  else if(blocker!==undefined)unavailable=(material?'Unsupported material: '+material+'. ':'A material is unsupported or missing. ')+'Choose a compatible BSP or use Bake lighting & rebuild.';
  else if(slots.length&&!inputs)unavailable='Reading the original lightmap…';
  else if(!renderer)unavailable='The viewport must be open.';
  else unavailable=gpuLightmapRendererIssue(renderer,Math.max(size,height),shadowSize);
  return <section className="gs-gpu-lightmap-draft" aria-label="GPU lighting preview">
    <small>Accept the pages you want, then save and build once.</small>
    {unavailable && <small role="status">{unavailable}</small>}
    {hasNativeSettings&&unavailable&&<button type="button" className="small-button" onClick={event=>{
      const quality=event.currentTarget.closest('.gs-world-environment-panel')?.querySelector<HTMLSelectElement>('.gs-native-lighting-bake select');
      quality?.scrollIntoView({block:'nearest'});quality?.focus();
    }}>Back to bake settings</button>}
    {page&&!unavailable&&<small>GPU preview available · {page.triangles.toLocaleString()} triangles · {page.materials} material ranges</small>}
    {!unavailable&&(original?<label title="Blend indoor light and shadows from this map with the new sky lighting. Set to zero to use only the new lighting.">
      Keep original lighting {retain}% <input aria-label="Keep original lighting" type="range" min="0" max="95" step="5"
        disabled={busy} value={retain} onChange={event=>setRetain(Number(event.target.value))}/>
    </label>:<small>{inputs?.issue??'No original page loaded.'} The preview uses only the new lighting.</small>)}
    {!unavailable&&<div className="action-row" style={{display:'flex',flexWrap:'wrap',gap:5}}>
      <label>Emitting surfaces {emission}% <input aria-label="Emitting surfaces" type="range" min="0" max="400" step="5" value={emission} disabled={busy} onChange={e=>setEmission(Number(e.target.value))}/></label>
      <label>Sunlight bounce {bounce}% <input aria-label="Sunlight bounce" type="range" min="0" max="100" step="5" value={bounce} disabled={busy} onChange={e=>setBounce(Number(e.target.value))}/></label>
      <small>Emitting surfaces use the light power and color of walls and additive lamps. Bounce adds sunlight reflected once. Higher shadow quality adds samples.</small>
    </div>}
    {!!pages.length && <div className="action-row" style={{display:'flex',flexWrap:'wrap',gap:5}}>
      <select aria-label="GPU draft native lightmap page" value={page?.key??''} disabled={busy}
        onChange={e=>selectPage(e.target.value)}>
        {pages.map(p=><option key={p.key} value={p.key}>BSP {p.bspIndex+1} · Page {p.page}{options.compatible(p)?'':' (preview unavailable)'}</option>)}
      </select>
      {siblings.length>1&&<span className="action-row" role="group" aria-label="BSP lightmap pages">
        <button type="button" className="small-button" disabled={busy||position<=0}
          onClick={()=>selectPage(siblings[position-1].key)}>Previous page</button>
        <small>{position+1} of {siblings.length}</small>
        <button type="button" className="small-button" disabled={busy||position+1>=siblings.length}
          onClick={()=>selectPage(siblings[position+1].key)}>Next page</button>
      </span>}
      <select aria-label="GPU draft resolution" value={size===height?size:'native'} disabled={busy}
        onChange={e=>setSize(e.target.value==='native'?undefined:Number(e.target.value))}>
        {rectangular&&nativeSize&&<option value="native">{nativeSize.join(' × ')} · native</option>}
        {gpuPageSizes.filter(n=>n>=64||n===size||n===nativeSize?.[0]).map(n=><option key={n} value={n}>{n} × {n}{!rectangular&&n===nativeSize?.[0]?' · native':''}</option>)}
      </select>
      <select aria-label="Shadow quality" title="Higher quality sharpens shadows and uses more GPU memory. Page dimensions stay the same."
        value={shadowSize} disabled={busy} onChange={e=>setShadowSize(Number(e.target.value) as 512|1024|2048)}>
        <option value={512}>Shadows · Fast</option>
        <option value={1024}>Shadows · Standard</option>
        <option value={2048}>Shadows · Fine</option>
      </select>
      <button className="small-button" disabled={busy||!active||!!unavailable}
        title={!renderer?'Open the Level Editor viewport first.':'Preview lighting. Review the selected page separately before changing working tags.'}
        onClick={()=>void bake()}>Preview lightmap</button>
      {busy&&<button className="small-button" onClick={()=>{operation.current?.abort();setStatus('GPU draft cancelled');}}>Cancel</button>}
    </div>}
    {busy&&<progress aria-label="GPU lightmap preview progress" max={100} value={progress}/>}
    {status&&<p className="forge-hint" role="status" aria-live="polite">{status}</p>}
    {preview&&<figure style={{margin:'5px 0'}}>
      <img src={preview.url} alt="GPU preview of the selected BSP lightmap page"
        style={{display:'block',maxWidth:'100%',width:256,height:'auto'}}/>
      <figcaption className="forge-hint">{preview.label} · Native RGB before compression.
        Source {inspection?.sha256.slice(0,12)}.</figcaption>
      <button className="small-button" type="button" onClick={()=>{
        const draft=held.current;
        if(!draft||draft.sourceSha256!==inspection?.sha256||draft.key!==page?.key||draft.size!==size||draft.height!==height)return;
        try {
          const tga=encodeAetherLightmapPage(draft);
          downloadMedia('spark-'+draft.sourceSha256.slice(0,12)+'-bsp-'+page.bspIndex+'-page-'+page.page+'.tga',new Blob([tga],{type:'image/x-tga'}));
          setStatus('Exported Aether source image for BSP '+(page.bspIndex+1)+', page '+page.page+'.');
        } catch(error){setStatus(error instanceof Error?error.message:String(error));}
      }}>Export Aether lightmap page</button>
      {bitmap!==undefined&&inspection?.tags.some(t=>t.id===bitmap.id&&t.class==='bitm')
        ? <><small>{original&&retain?'Includes '+retain+'% original lighting.':'New lighting only.'} Linear RGB is limited to 8 bits. Values above 1 clip. Review before accepting.</small>
          <NativeTagOperations key={preview.url} inline project={project} dirty={dirty} epoch={epoch} tagId={bitmap.id}
            label="Native lightmap" gpuArtwork={{buildId:workshopBuildId,size,height,page:bitmap.page,indexed:bitmap.indexed,read:nativeArtwork,
              onApplied:restore=>{if(page)onPageApplied?.(page.key,'BSP '+(page.bspIndex+1)+' · Page '+page.page,restore);}}}/></>
        : <small>Native review needs a CE or MCC lightmap with complete UVs and a single owning BSP. Otherwise use native radiosity.</small>}
    </figure>}
  </section>;
}
