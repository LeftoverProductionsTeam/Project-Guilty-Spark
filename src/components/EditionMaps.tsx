import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, Move, Undo2, Redo2, Save, X } from 'lucide-react';
import { call } from '../api';
import type { RuntimeRegistration } from '../types';
import { decodeBoundedBase64 } from '../boundedBase64';
import { encodeHaloSourceTiff, haloTiffSize } from '../haloTiff';
import { SOURCE_FILE_LIMIT } from '../sourceZip';
import { copyTexture, currentTexture, subscribeTexture, decodeMaterialPreview, decodeHaloDds } from '../haloDds';
import { downloadLocalBlob, downloadLocalText } from '../exportHelpers';
import { fillCollisionImpacts, mccCollisionMesh, mccCollisionSource, exportMeshObj, mccRigidMesh, mccTexturedObj, ceTextureOptions, ceImpactMaterials, verifyCeBitmapLayout, type MccCollision, type MccRigidSection } from '../haloObj';
import { sparkObjFile, copiedModelName, copiedPlacement, withModelArtwork, currentModelCopy, setModelCopy, subscribeModelCopy } from '../modelImport';
import './editionMaps.css';

type Source = { path: string; member: string | null };
type Item = {
  label: string; kind: string; pose: number[];
  ai?: { squad?: number; frame: number; owners: number; axes: number; choices: { label: string; palette: string; default: number | null }[] };
};
type PlacementField = {
  title:string; min:number; max:number; decimal:boolean; options:string[]; bits:string[];
};
type Layout = {
  multiplayer?:PlacementField[];
  source: Source;
  game: string;
  scenario: string;
  sha: string;
  objects: Item[];
  palettes: Record<string, [number, string][]>;
  tags: string[];
  native_slots?:number[];
  definitions: Record<number, { label: string; value: number; limit: number; minimum_rounds?: number; reference: string | null }[]>;
  external: number[];
  rigid_models?: number[];
  scenery_tags?: Record<number,number>;
  links?: Record<number, { role: string; target: number | null }[]>;
};
const RigidPreview=lazy(()=>import('./ImportedMesh').then(module=>({default:module.RigidPreview})));
type BitmapReply = { datum:number; images:number; levels:number; payload_sha:string; dds:string };
type RigidAsset = { mesh:ReturnType<typeof mccRigidMesh>; datum:number; shader:number };

  async function bitmapTag(snapshot:{bytes:Uint8Array<ArrayBuffer>;hash:string}){
    const data=await call<ArrayBuffer>('edition_ce_bitmap',snapshot.bytes,{'x-spark-payload':snapshot.hash});
    if(!(data instanceof ArrayBuffer)||data.byteLength!==snapshot.bytes.length+156)
      throw Error('The bitmap tag is incomplete. Reload the image before exporting.');
    const tag=new Uint8Array(data);
    verifyCeBitmapLayout(snapshot.bytes,tag);
    const digest=await crypto.subtle.digest('SHA-256',tag.subarray(172,tag.length-112));
    if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==snapshot.hash)
      throw Error('The bitmap differs from the preview. Reload the image or export the original DDS.');
    return tag;
  }
function linkedTag(map:Layout,slot:number,role:string){
  const matches=map.links?.[slot]?.filter(link=>link.role===role);
  return matches?.length===1?matches[0].target:null;
}
function ModelImage({map,index,owner,pose}:{map:Layout;index:number;owner?:number;pose?:number[]}) {
  const linked=(slot:number,role:string)=>linkedTag(map,slot,role);
  const shader=linked(index,'Shader');
  const bitmap=shader===null?null:linked(shader,'Bitmap');
  if(bitmap===null||map.external.includes(bitmap))return <small>No single local base bitmap is linked to this model.</small>;
  const owners=owner===undefined?Object.keys(map.links??{}).map(Number).filter(slot=>linked(slot,'Render model')===index):[owner];
  const collision=owners.length===1?linked(owners[0],'Collision'):null;
  return <EditionImage map={map} index={bitmap} model={index} pose={pose}
    collision={collision!==null&&!map.external.includes(collision)?collision:undefined}/>;
}

function EditionImage({map,index,model,collision,pose}:{map:Layout;index:number;model?:number;collision?:number;pose?:number[]}) {
  const [placementMode,setPlacementMode]=useState<'local'|'rotation'|'exact'>('local');
  const [image,setImage]=useState(0);
  const [impact,setImpact]=useState('');
  const [collisionOverrides,setCollisionOverrides]=useState<Record<number,string>>({});
  const [result,setResult]=useState<{
    encoded:string;bytes:Uint8Array<ArrayBuffer>;levels:number;images:number;hash:string;datum:number;
    decoded:ReturnType<typeof decodeHaloDds>;asset?:RigidAsset;
  }|null>(null);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState('');
  const canvas=useRef<HTMLCanvasElement>(null);
  const label=(map.tags[index].split(/[\\/]/).pop()??'image').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,60);
  async function read(page:number){
    if(busy)return;
    setBusy(true);
    setProblem('');
    try{
      let asset=result?.asset;
      if(model!==undefined&&!asset){
        const section=await call<MccRigidSection>('edition_map_model',{source:map.source,sha:map.sha,index:model});
        if(!canvas.current)return;
        asset={mesh:mccRigidMesh(section,map.tags[model]),datum:section.datum,shader:section.shader};
      }
      const reply=await call<BitmapReply>('edition_map_bitmap',{source:map.source,sha:map.sha,index,image:page});
      const target=canvas.current;
      if(!target)return;
      const bytes=decodeBoundedBase64(reply.dds,32*1024*1024,128);
      const digest=await crypto.subtle.digest('SHA-256',bytes.subarray(128));
      if(!canvas.current)return;
      if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==reply.payload_sha)
        throw Error('The image bytes changed during loading. Read the bitmap again.');
      const decoded=decodeHaloDds(bytes.buffer);
      if(!asset){
        const {width,height,pixels}=decoded;
        const context=target.getContext('2d');
        if(!context)throw Error('Image preview unavailable. Reopen the bitmap.');
        target.width=width;
        target.height=height;
        const preview=context.createImageData(width,height);
        preview.data.set(pixels);
        context.putImageData(preview,0,0);
      }
      setImage(page);
      setResult({encoded:asset&&bytes.length<=16*1024*1024?reply.dds:'',bytes,decoded,asset,datum:reply.datum,images:reply.images,levels:reply.levels,hash:reply.payload_sha});
    }catch(error){setProblem(String(error));}
    finally{setBusy(false);}
  }
  const [overlay,setOverlay]=useState<ReturnType<typeof mccCollisionMesh>>();
  const [highlight,setHighlight]=useState('');
  const shownCollision=useMemo(()=>{
    if(!overlay||!highlight)return overlay;
    const indices=overlay.parts?.filter(part=>part.name===highlight).flatMap(part=>
      overlay.indices.slice(part.indexStart,part.indexStart+part.indexCount));
    return indices?.length?{...overlay,indices,parts:[{name:highlight,indexStart:0,indexCount:indices.length}]}:overlay;
  },[overlay,highlight]);
  // EditionImage is keyed by the source digest and selected tag. Keep only
  // this preview's checked geometry for overlay, placement and source export.
  const hullRef=useRef<MccCollision|null>(null);
  async function readHull(){
    if(collision===undefined)throw Error('Choose a model with linked collision.');
    if(hullRef.current)return hullRef.current;
    const hull=await call<MccCollision>('edition_map_collision',{source:map.source,sha:map.sha,index:collision});
    if(canvas.current)hullRef.current=hull;
    return hull;
  }
  async function toggleCollision(){
    if(overlay){setHighlight('');setOverlay(undefined);return;}
    if(busy||collision===undefined)return;
    setBusy(true);setProblem('');
    try{
      const shape=await readHull();
      if(canvas.current)setOverlay(mccCollisionMesh(shape));
    }catch(error){setProblem(String(error));}
    finally{setBusy(false);}
  }
  const options=result&&ceTextureOptions(result.bytes.length,result.decoded.width,result.decoded.height);
  const includeTag=options?.includeTag;
  async function exportBundle(includeCollision=false,ceSource=false){
    if(!result?.asset)return;
    try{
      setBusy(true);
      const hull=includeCollision&&collision!==undefined?
        await readHull():undefined;
      const {mesh,datum,shader}=result.asset;
      const tag=ceSource&&includeTag?await bitmapTag(result):undefined;
      if(!canvas.current)return;
      const zip=mccTexturedObj(mesh,result.bytes,{mapSha:map.sha,model:datum,shader,
        bitmap:result.datum,image,payloadSha:result.hash,cePlacement:ceSource?undefined:copiedPlacement(pose,placementMode)},hull,ceSource?result.decoded:undefined,tag,(!ceSource||tag)?impact:'',hull?collisionOverrides:{});
      downloadLocalBlob('h2_'+label+'_'+(image+1)+(ceSource?'_ce_source':hull?'_collision':'')+'.zip',new Blob([new Uint8Array(zip)],{type:'application/zip'}));
      setProblem('');
    }catch(error){setProblem(String(error));}
    finally{setBusy(false);}
  }
  async function exportCeBitmap(){
    if(!result||busy)return;
    setBusy(true);setProblem('');
    try{
      const tag=await bitmapTag(result);
      if(!canvas.current)return;
      const stem=result.asset?'shader_'+result.asset.shader.toString(16):'h2_'+label;
      downloadLocalBlob(stem+'_'+(image+1)+'.bitmap',new Blob([tag],{type:'application/octet-stream'}));
    }catch(error){setProblem(String(error));}
    finally{setBusy(false);}
  }
  function exportTexture(){
    if(!result)return;
    try{
      const stem=result.asset?'shader_'+result.asset.shader.toString(16):'h2_'+label+'_'+(image+1);
      const bytes=encodeHaloSourceTiff(result.decoded);
      downloadLocalBlob(stem+'.tif',new Blob([new Uint8Array(bytes)],{type:'image/tiff'}));
      setProblem('');
    }catch(error){setProblem(String(error));}
  }
  const modelCopy=useSyncExternalStore(subscribeModelCopy,currentModelCopy);
  function artwork(bytes:Uint8Array<ArrayBuffer>){
    return new File([bytes],'h2_'+label+'_'+(image+1)+'.dds',{type:'image/vnd-ms.dds'});
  }
  async function copyModel(withCollision:boolean,withTexture=false,saveFile=false){
    if(!result?.asset)return;
    try{
      const {mesh,datum,shader}=result.asset;
      setBusy(true);
      const physics=withCollision&&collision!==undefined?mccCollisionSource(
        await readHull(),collisionOverrides):'';
      if(!canvas.current)return;
      const name=copiedModelName(mesh.label,datum);
      const obj=exportMeshObj(mesh,name);
      const selected=withTexture&&options?.direct?impact:'';
      const model={name,placement:copiedPlacement(pose,placementMode),obj:[
        '# Halo 2 MCC map SHA-256 '+map.sha,
        '# Render model '+datum.toString(16)+' shader '+shader.toString(16),
        '# Bitmap '+result.datum.toString(16)+' image '+image+' payload SHA-256 '+result.hash,
        ...(selected?['# CE impact '+selected]:[]),
        obj.text+physics,
      ].join('\n')};
      const output=withTexture?{...withModelArtwork(model,result.encoded,result.hash),impact:selected}:model;
      if(saveFile){
        const file=await sparkObjFile(output);
        if(canvas.current)downloadLocalBlob(output.name+'.obj',file);
      }else setModelCopy(output,withTexture?artwork(result.bytes):undefined);
      setProblem('');
    }catch(error){setProblem(String(error));}
    finally{setBusy(false);}
  }
  const copied=useSyncExternalStore(subscribeTexture,currentTexture);
  const tiffSupported=result&&result.decoded.width<=4096&&result.decoded.height<=4096;
  return <section className="edition-image" aria-label={model===undefined?'Bitmap preview':'Model preview'}>
    {!result&&<button type="button" disabled={busy} onClick={()=>read(0)}>
      {model===undefined?'Preview from textures.dat':'Preview textured model'}
    </button>}
    {result&&<>
      {result.images>1&&<div>
        <button type="button" disabled={busy||image===0} onClick={()=>read(image-1)}>Previous image</button>
        <button type="button" disabled={busy||image+1>=result.images} onClick={()=>read(image+1)}>Next image</button>
      </div>}
      <small title={'Source pixels SHA-256 '+result.hash}>Image {image+1} of {result.images} · {result.decoded.format} · {result.levels} mip levels</small>
    </>}
    {busy&&<small role="status">Reading map…</small>}
    {problem&&<small role="alert">{problem}</small>}
    <canvas ref={canvas} hidden={!result||!!result.asset} aria-label={'Image '+(image+1)+' of '+label}/>
    {result?.asset&&<>
      <Suspense fallback={<small>Loading model…</small>}>
        <RigidPreview data={result.asset.mesh} image={result.decoded} collision={shownCollision}/>
      </Suspense>
      {collision!==undefined&&<button type="button" aria-pressed={!!overlay} disabled={busy} onClick={toggleCollision}>
        {overlay?'Hide collision':'Show collision'}</button>}
      {shownCollision&&<small>Gold outline · {highlight?'Group '+(Number(highlight.slice('collision_material_'.length))+1):'Halo 2 collision'} · {shownCollision.indices.length/3} triangles
        {highlight&&<button type="button" onClick={()=>setHighlight('')}>Show all groups</button>}</small>}
      {options?.direct&&<label>CE impact material
        <select value={impact} disabled={busy} onChange={e=>setImpact(e.target.value)}>
          <option value="">Assign later</option>
          {ceImpactMaterials.map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
        {collision!==undefined&&<details>
          <summary>Collision group materials</summary>
          <small>Select a group to see its surfaces in gold. Group overrides stay with collision even without the texture. For CE source ZIPs, use a CE bitmap and fill all groups or choose a default impact.</small>
          {overlay?.parts?.some(part=>!collisionOverrides[Number(part.name.slice('collision_material_'.length))])&&
            <label>Fill unassigned groups
              <select value="" disabled={busy} onChange={event=>{
                const chosen=event.target.value;
                if(chosen)setCollisionOverrides(current=>fillCollisionImpacts(overlay,current,chosen));
              }}>
                <option value="">Choose an impact…</option>
                {ceImpactMaterials.map(([id,label])=><option key={id} value={id}>{label}</option>)}
              </select>
              <small>Assign every group to keep collision when you split the visible mesh into several materials. Existing choices stay in place.</small>
            </label>}
          {!overlay?<button type="button" disabled={busy} onClick={toggleCollision}>Show collision groups</button>:
            [...new Set(overlay.parts?.map(part=>part.name))].map(name=>{
              const slot=Number(name.slice('collision_material_'.length));
              return <div key={name} style={{display:'flex',gap:4}}>
                <button type="button" aria-pressed={highlight===name} title="Show this group in gold" onClick={()=>setHighlight(highlight===name?'':name)}>Group {slot+1}</button>
                <select aria-label={'Impact for group '+(slot+1)} disabled={busy} value={collisionOverrides[slot]??''} onChange={event=>{
                  const next={...collisionOverrides};
                  if(event.target.value)next[slot]=event.target.value;else delete next[slot];
                  setCollisionOverrides(next);
                }}>
                  <option value="">Use default</option>
                  {ceImpactMaterials.map(([id,label])=><option key={id} value={id}>{label}</option>)}
                </select>
              </div>;
            })}
          {Object.keys(collisionOverrides).length>0&&<button type="button" disabled={busy} onClick={()=>setCollisionOverrides({})}>Reset groups</button>}
        </details>}
      {!options?.direct&&<small>For textured CE placement, use a DDS up to 16 MiB with power-of-two dimensions up to 4096. You can still copy geometry and assign a map shader.</small>}
      {pose&&<label>Placement for copy and export
        <select aria-label="Placement for copy and export" disabled={busy} value={placementMode} onChange={e=>setPlacementMode(e.target.value as typeof placementMode)}>
          <option value="local">Place at view center</option>
          <option value="rotation">View center with source rotation</option>
          <option value="exact">Keep source position and rotation</option>
        </select>
        {placementMode==='exact'&&<small>Use on aligned maps. The original coordinates may be outside your level.</small>}
      </label>}
      {options?.direct&&<button type="button" disabled={busy}
        title="Place from the Asset Library. New single-material CE models use the saved texture automatically."
        onClick={()=>copyModel(collision!==undefined,true)}>
        {collision!==undefined?'Copy model, collision & texture for CE':'Copy visible model & texture for CE'}
      </button>}
      {collision!==undefined&&<button type="button" disabled={busy} onClick={()=>copyModel(true)}>Copy model with collision for CE</button>}
      <button type="button" disabled={busy} onClick={()=>copyModel(false)}>Copy visible model only</button>
      {modelCopy&&<small role="status">Copied {modelCopy.name}. In the Level Editor, choose Asset Library → Place copied model. {modelCopy.obj.startsWith('# spark-dds-v1 ')?'New single-material CE models use the included texture. Existing copies keep their assignments. Sharing the model includes the original DDS. ':'Assign a CE material in Details. '}{modelCopy.obj.includes('# spark-collision-v1\n')?'Includes collision geometry. Keeps selected group materials.':'Collision must be generated from closed geometry.'}
        <button type="button" onClick={()=>setModelCopy(null)}>Clear model</button></small>}
      <small>Drag to rotate · Scroll to zoom. Base color only.</small>
      {options?.direct&&<button type="button" disabled={busy} onClick={()=>copyModel(collision!==undefined,true,true)}
        title="Use Asset Library → Import Spark model to restore the texture, impact settings and selected placement.">
        Save textured Spark OBJ{collision!==undefined?' with collision':''}</button>}
      {options?.direct&&!options.zip&&<small>Too large for ZIP. Open the saved OBJ with Asset Library → Import Spark model.</small>}
      {options?.zip?<><small>The ZIP includes the model, material and selected DDS. Game effects are excluded.</small>
      <button type="button" disabled={busy} onClick={()=>exportBundle()}>Export textured OBJ ZIP</button>
      {collision!==undefined&&<button type="button" disabled={busy} onClick={()=>exportBundle(true)}
        title="Open the main OBJ in Spark to keep supported collision and group impacts. Other tools can use collision.obj.">Export ZIP with collision</button>}
      {collision!==undefined&&<small>In Spark, import the main OBJ and assign a visible shader. It carries collision up to 4,096 triangles. Other editors can use collision.obj.</small>}
      {collision!==undefined&&<>

        <button type="button" disabled={busy} onClick={()=>exportBundle(true,true)}>Export Halo CE source ZIP</button>
        <small>Model, collision and selected texture only. Halo 2 shader effects and map placement are excluded. {tiffSupported&&haloTiffSize(result.decoded)<=SOURCE_FILE_LIMIT?'The bitmaps folder includes the selected image as a TIFF.':tiffSupported?'Use Export TIFF separately for this large image.':'This image exceeds the TIFF size limit.'} {includeTag?Object.keys(collisionOverrides).length?'Group choices and original mip levels are preserved.':impact?'The default impact applies to all surfaces. Original mip levels are preserved.':'Original mip levels are preserved. Choose a collision material before compiling.':Object.keys(collisionOverrides).length?'Use Export ZIP with collision to keep your choices, or reset groups for unassigned CE source.':'Create a CE bitmap and assign materials before compiling.'}</small>
      </>}
      </>:!options?.direct&&<small>This texture exceeds the 2 MiB ZIP entry limit. Export the DDS separately.</small>}
    </>}
    {result&&result.bytes.byteLength<=16*1024*1024&&<button type="button" disabled={busy} onClick={()=>{
      copyTexture(artwork(result.bytes));
    }}>Copy texture for CE</button>}
    {copied&&<small role="status">Copied {copied.name}. Open a CE material in Shared tag and choose Preview copied texture.
      <button type="button" onClick={()=>copyTexture(null)}>Clear copy</button></small>}
    {result&&options?.direct&&<button type="button" disabled={busy} onClick={exportCeBitmap}
      title="Save the selected image as a Custom Edition bitmap tag with its original mip levels.">Export CE bitmap tag</button>}
    {tiffSupported&&<button type="button" disabled={busy} onClick={exportTexture}>Export TIFF</button>}
    {result&&<button type="button" disabled={busy} onClick={()=>downloadLocalBlob(
      'h2_'+label+'_'+(image+1)+'.dds',new Blob([result.bytes],{type:'image/vnd-ms.dds'}))}>Export DDS with original mip levels</button>}
  </section>;
}

type Catalog = { game: string; build: string; scenario: string; tags: [number, string, string][] };

const textureRoles:Readonly<Record<string,string>>={
  base_map:'Base color',detail_map:'Detail',detail_map2:'Second detail',bump_map:'Bump map',
  self_illum_map:'Self-illumination',alpha_test_map:'Cutout mask',specular_mask_texture:'Specular mask',
  environment_map:'Environment',height_map:'Height map',bump_detail_map:'Bump detail',
};
type MaterialImage={count:number;width:number;height:number;format:number;curve:number;mipmaps:number};
const imageFormats:Record<number,string>={10:'X8R8G8B8',11:'A8R8G8B8',14:'DXT1',15:'DXT3',16:'DXT5',33:'DXN'};
const imageCurves=['Unknown color space','xRGB','Gamma 2','Linear','Offset log','sRGB'];
function describeImage(image:MaterialImage|null){
  if(!image)return 'Image details unavailable';
  const {count,width,height,format,curve,mipmaps}=image;
  return (count>1?'Image 1 of '+count+' · ':'')+
    [width+' × '+height,imageFormats[format]??'Format '+format,imageCurves[curve]??'Color space '+curve,
      mipmaps===0?'No mipmaps':mipmaps+' mipmap'+(mipmaps===1?'':'s')].join(' · ');
}
function MaterialThumbnail({dds}:{dds:string}) {
  const draw=useMemo(()=> (target:HTMLCanvasElement|null)=>{
    if(!target)return;
    try {
      const {width,height,pixels}=decodeMaterialPreview(decodeBoundedBase64(dds,16*1024*1024+128,128).buffer);
      const context=target.getContext('2d');
      if(!context)throw Error();
      target.width=width;
      target.height=height;
      const frame=context.createImageData(width,height);
      frame.data.set(pixels);
      context.putImageData(frame,0,0);
      target.hidden=false;
    }catch{target.hidden=true;}
  },[dds]);
  return <canvas ref={draw} aria-label="Texture preview" style={{float:'left',width:64,height:64,objectFit:'contain',marginRight:8}}/>;
}
type ShaderTexture = {dds:string|null;image:MaterialImage|null;slot:number; usage:string | null; datum:number; path:string; transform:number[] | null};

function ceMaterialFits({width,height,format,mipmaps}:MaterialImage){
  let bytes=128;
  for(let i=0;i<=mipmaps;i++){
    bytes+=format===11?width*height*4:Math.ceil(width/4)*Math.ceil(height/4)*(format===14?8:16);
    if(!i&&!ceTextureOptions(bytes,width,height).direct)return false;
    width=Math.max(1,width>>1);
    height=Math.max(1,height>>1);
  }
  return bytes<=16*1024*1024;
}

function sharedDetailRepeat(slots:ShaderTexture[],base:ShaderTexture){
  const uv=base.transform;
  if(base.usage!=='base_map'||!uv||!uv[0]||!uv[1])return;
  const layers=slots.filter(s=>s.usage==='detail_map');
  if(layers.length!==1)return;
  if(layers[0].datum!==base.datum&&(!layers[0].dds||!layers[0].image||layers[0].image.format===33||!ceMaterialFits(layers[0].image)))return;
  const d=layers[0].transform;
  if(!d)return;
  const ratio=Math.fround(d[0]/uv[0]);
  if(ratio>0&&ratio<=1024&&uv.every((n,i)=>Math.fround(n*ratio)===d[i]))return ratio;
}

function MaterialTextures({source,index,name}:{source:Source;index:number;name:string}) {
  const [status,setStatus]=useState('');
  const [slots,setSlots]=useState<ShaderTexture[]>();
  const panel=useRef<HTMLDivElement>(null);
  const [transfer,setTransfer]=useState(false);
  const [mapping,setMapping]=useState(false);
  const copied=useSyncExternalStore(subscribeTexture,currentTexture,currentTexture);
  async function send(row:ShaderTexture,exportTag:boolean,transform?:number[]|null){
    if(transfer||!row.dds||!row.image)return;
    const target=panel.current;
    const previous=currentTexture();
    setTransfer(true);
    setStatus('Checking all texture levels…');
    async function checked(row:ShaderTexture){
      if(!row.image||!row.dds)throw Error('Reopen this texture first.');
      const full=await call<ShaderTexture>('edition_map_open',{source,material:[index,name],textureDatum:row.datum});
      const changed='Texture changed. Reopen the map before copying.';
      if(!full.dds||full.datum!==row.datum||full.path!==row.path||full.slot!==row.slot||
         JSON.stringify(full.image)!==JSON.stringify(row.image)||JSON.stringify(full.transform)!==JSON.stringify(row.transform))throw Error(changed);
      const bytes=decodeBoundedBase64(full.dds,16*1024*1024,128);
      const top=decodeBoundedBase64(row.dds,16*1024*1024,128);
      if(Math.max(1,new DataView(bytes.buffer).getUint32(28,true))!==row.image.mipmaps+1 ||
         top.subarray(128).some((v,i)=>bytes[i+128]!==v))throw Error(changed);
      const digest=await crypto.subtle.digest('SHA-256',bytes.subarray(128));
      const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      const tag=await bitmapTag({bytes,hash});
      return {bytes,tag,encoded:full.dds};
    }
    try{
      const {bytes,tag}=await checked(row);
      const layer=transform?.length===5?slots?.find(s=>s.usage==='detail_map'&&s.datum!==row.datum):undefined;
      const detail=layer?(await checked(layer)).encoded:undefined;
      if(!target?.isConnected)return;
      const stem='h3_'+row.path.split(/[\\/]/).pop()!.replace(/[^a-z0-9_-]/gi,'_').slice(0,64)+'_'+row.datum.toString(16);
      if(exportTag){
        downloadLocalBlob(stem+'.bitmap',new Blob([tag],{type:'application/octet-stream'}));
        setStatus('CE bitmap prepared with all original levels.');
      }else{
        if(previous!==currentTexture())throw Error('Another texture was copied. Choose Copy again to replace it.');
        copyTexture(new File([bytes],stem+'.dds',{type:'image/vnd-ms.dds'}),transform??undefined,detail);
        setStatus('Copied '+(row.image.mipmaps+1)+' levels'+(detail?' and the detail image':'')+'. Select imported scenery in Details and choose Use copied texture.');
      }
    }catch(error){setStatus(String(error));}
    finally{setTransfer(false);}
  }
  const previews=useMemo(()=>new Map(slots?.filter(row=>row.dds).map(row=>[row.datum,row])),[slots]);
  const [loading,setLoading]=useState(false);
  const [expanded,setExpanded]=useState(false);
  async function toggle(){
    setExpanded(!expanded);
    if(expanded || slots || loading)return;
    setLoading(true);
    setStatus('');
    try {
      const result=await call<{slots:ShaderTexture[]}>('edition_map_open',{source,material:[index,name]});
      setSlots(result.slots);
    }catch(error){setStatus(String(error));}
    finally{setLoading(false);}
  }
  return <div ref={panel}>
    <button type="button" disabled={transfer} aria-expanded={expanded} onClick={()=>void toggle()}>{expanded?'Hide textures':'Show textures'}</button>
    {expanded && <div role="status">
      {loading?'Reading textures…':status || (slots?.length===0?'No bitmap references.':null)}
      {slots?.some(row=>row.dds)&&<small style={{display:'block'}}>CE copies the image and mipmaps. Shader effects and color settings stay in Halo 3. Bitmap tags contain no scale or offset.</small>}
      {slots?.some(row=>row.transform)&&<label><input type="checkbox" checked={mapping} disabled={transfer}
        onChange={e=>setMapping(e.target.checked)}/> Copy scale and offset for CE scenery</label>}
      {copied&&slots?.some(row=>copied.name.endsWith('_'+row.datum.toString(16)+'.dds'))&&
        <button type="button" onClick={()=>{copyTexture(null);setStatus('');}}>Clear copy</button>}
      {slots?.map(row=>{
        const imageSlot=previews.get(row.datum);
        const repeat=mapping?sharedDetailRepeat(slots,row):undefined;
        return <p key={row.slot} style={{display:'flow-root'}}>
        {row.dds && <MaterialThumbnail dds={row.dds}/>}
        {!row.dds && <small>{previews.has(row.datum)?'Same image as above':'Preview unavailable'} · </small>}
        <strong title={row.usage??undefined}>Slot {row.slot+1}{row.usage && <> · {Object.hasOwn(textureRoles,row.usage)?textureRoles[row.usage]:row.usage.replaceAll('_',' ')}</>}</strong> · {row.path}<br/>
        <small>{describeImage(row.image)}</small><br/>
        {row.transform ? <>Scale {row.transform[0]} × {row.transform[1]} · Offset {row.transform[2]}, {row.transform[3]}</> : 'No texture transform'}
        {imageSlot&&(row.dds||mapping&&row.transform)&&row.image&&<><br/>{row.image.format===33?<small>Two-channel normal map · CE cannot use this format directly</small>:
          ceMaterialFits(row.image)?<><button type="button" disabled={transfer} onClick={()=>void send(imageSlot,false,mapping?row.transform:null)}>Copy texture for CE</button>
          {repeat&&row.transform&&<button type="button" disabled={transfer}
            title="Copy the base and detail layers together. CE blending may look different."
            onClick={()=>void send(imageSlot,false,[...row.transform!,repeat])}>Copy with {repeat}× detail for CE</button>}
          {row.dds&&<button type="button" disabled={transfer} onClick={()=>void send(row,true)}>Export CE bitmap tag</button>}</>:<small>CE needs power-of-two dimensions up to 4096 and a DDS up to 16 MiB.</small>}</>}
      </p>})}
    </div>}
  </div>;
}

type ReferenceField={name:string;offset:number;stride:number;children:ReferenceField[]};
type ReferenceHit={owner:number;issue?:string;path:[number,number][];datum:number;target:number|null};
type TagRow=Catalog['tags'][number];

// Directory rows carry physical tag indices. Names can repeat and editor
// choices omit shared tags, so neither the row number nor path identifies one.
export function paletteTarget(map:Pick<Layout,'tags'|'native_slots'>,row:TagRow,kind:string|null){
  const i=map.native_slots?.indexOf(row[0])??-1;
  return i>=0&&kind===row[1]&&map.tags[i+1]===row[1]+' · '+row[2]?i+1:null;
}

// Assembly plugins are data only. Never mount the XML or execute plugin content.
export function assemblyReferenceLayout(xml:string,halo2=false,allowLeaf=false){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Use a plain Assembly plugin without external definitions.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const root=doc.documentElement;
  if(root.localName!=='plugin'||doc.querySelector('parsererror'))throw Error('Choose a valid Assembly XML plugin.');
  function number(node:Element,key:string){
    const raw=node.getAttribute(key)?.trim()??'';
    if(!/^(?:0x[\da-f]+|\d+)$/i.test(raw)||!Number.isSafeInteger(Number(raw)))throw Error('Invalid plugin '+key);
    return Number(raw);
  }
  function read(parent:Element,depth:number):ReferenceField[]{
    if(depth>24)throw Error('Plugin blocks are nested too deeply.');
    const fields:ReferenceField[]=[];
    for(const node of Array.from(parent.children)){
      const kind=node.localName.toLowerCase();
      if(kind!=='tagblock'&&kind!=='tagref')continue;
      const name=node.getAttribute('name')||kind;
      const offset=number(node,'offset');
      if(kind==='tagblock'){
        const children=read(node,depth+1);
        if(children.length)fields.push({name,offset,stride:number(node,'elementSize'),children});
      }else{
        const group=node.getAttribute('withGroup')?.toLowerCase()??'true';
        if(!['true','false','0','1'].includes(group))throw Error('Unknown tag reference layout.');
        fields.push({name,offset:offset+(['false','0'].includes(group)?0:halo2?4:12),stride:0,children:[]});
      }
    }
    return fields;
  }
  const fields=read(root,0);
  if(!fields.length&&!allowLeaf)throw Error('This plugin defines no direct tag references.');
  return {size:number(root,'baseSize'),fields};
}

// Assembly's Engines.xml maps each supported edition to one fallback folder.
// Resolve names before reading any XML. Ignore sibling games and nested builds.
export function assemblyFolders(game:string){
  switch(game){
    case 'Halo 2 · Xbox':return ['Halo2Xbox','Halo2'] as const;
    case 'Halo 2 · MCC':return ['Halo2MCC','Halo2'] as const;
    case 'Halo 3':return ['Halo3MCC','Halo3'] as const;
    case 'Halo 3: ODST':return ['ODSTMCC','ODST'] as const;
    default:throw Error('No Assembly folder mapping for this game.');
  }
}
export function assemblyFilename(code:string){
  return code.trimEnd().replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').toLowerCase()+'.xml';
}
export function assemblyFiles<T extends Pick<File,'name'|'webkitRelativePath'>>(game:string,files:T[],tree:boolean){
  const [primary,fallback]=assemblyFolders(game);
  const direct=new Map<string,T>(), shared=new Map<string,T>();
  for(const file of files){
    const key=file.name.toLowerCase();
    if(!key.endsWith('.xml'))continue;
    let target=direct;
    if(tree){
      const path=file.webkitRelativePath.replaceAll('\\','/').toLowerCase().split('/');
      if(path.length!==3||path[2]!==key)continue;
      if(path[1]===fallback.toLowerCase())target=shared;
      else if(path[1]!==primary.toLowerCase())continue;
    }
    if(target.has(key))throw Error('Multiple copies of '+file.name+'. Select a single Assembly installation.');
    target.set(key,file);
  }
  if(tree&&!direct.size)throw Error('Choose the Assembly Plugins folder containing '+primary+' and '+fallback+'.');
  return new Map([...shared,...direct]);
}

type ReferenceSchema=ReturnType<typeof assemblyReferenceLayout>;
const referenceSchemas=[new WeakMap<File,ReferenceSchema>(),new WeakMap<File,ReferenceSchema>()];
async function readAssemblySchema(file:File,halo2:boolean){
  const cache=referenceSchemas[halo2?0:1];
  const cached=cache.get(file);
  if(cached)return cached;
  if(file.size>8*1024*1024)throw Error('Assembly file exceeds 8 MiB.');
  const schema=assemblyReferenceLayout(await file.text(),halo2,true);
  cache.set(file,schema);
  return schema;
}

const sourceResults={
  unset:'Unassigned',matched:'Header matches',missing:'Missing file',unknown:'No source class mapping',
  unsafe:'Unsafe path skipped',unreadable:'Cannot read tag header',mismatch:'Wrong tag class or file format',
};
type SourceMatch={index:number;relative:string;status:keyof typeof sourceResults};
type SourceLink={field:string;reference:string;class:string;path:string;status:keyof typeof sourceResults};
export function looseTargets(tags:TagRow[],links:SourceLink[]){
  const key=(group:string,path:string)=>group+'\0'+path.replaceAll('/','\\').toLowerCase();
  const byName=new Map<string,TagRow|null>();
  for(const row of tags){
    const k=key(row[1],row[2]);
    byName.set(k,byName.has(k)?null:row);
  }
  return links.map(link=>({link,target:byName.get(key(link.class,link.path))}));
}

type LooseField={name:string;type:string;value?:unknown;count?:number;fields?:LooseField[];elements?:LooseField[][];resource_kind?:string;payload_bytes?:number};
type LooseView={path:string;fields:LooseField[]};
const kitSessions=new WeakMap<Map<string,File>,string>();

export function sourceFieldRows(fields:LooseField[],base=''){
  const rows:{field:LooseField;path:string}[]=[];
  function visit(items:LooseField[],prefix:string){
    // Shell inspect --all includes hidden layout entries in each struct's ordinal space.
    const names=items.map(field=>/^(pad|useless[ _]pad|skip|explanation|unknown)$/i.test(field.type)
      ?null:field.name.split(/[&#:\[{*!^|]/,1)[0].trimEnd().replaceAll('/','\\'));
    const seen=new Set<string>(),repeated=new Set<string>();
    for(const name of names)if(name){
      if(seen.has(name))repeated.add(name);
      seen.add(name);
    }
    for(const [index,field] of items.entries()){
      const name=names[index];
      if(name===null)continue;
      const segment=!name||repeated.has(name)?name+'#'+index:name;
      const path=prefix?prefix+'/'+segment:segment;
      rows.push({field,path});
      if(field.fields)visit(field.fields,path);
      field.elements?.forEach((element,i)=>visit(element,path+'['+i+']'));
    }
  }
  visit(fields,base);
  return rows;
}

type BlockSelection={field:string;count:number};
type BlockAction='add'|'insert'|'duplicate'|'delete'|'clear'|'move'|'swap';
type BlockEdit={action:BlockAction;indices:number[]};
const blockActions:Record<BlockAction,string>={
  add:'Add to end',insert:'Insert before',duplicate:'Duplicate',delete:'Delete',clear:'Clear block',move:'Move',swap:'Swap'
};
export function blockSize(count:number,changes:BlockEdit[]){
  for(const {action} of changes){
    if(action==='clear')count=0;
    else if(action==='delete')count--;
    else if(action!=='move'&&action!=='swap')count++;
  }
  return count;
}

type ReferenceChange={field:string;class:string;path:string;sha:string};
function EditSourceReferences({session,links,save,close}:{session:string;links:SourceLink[];save:(edits:ReferenceChange[])=>Promise<boolean>;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [history,record]=useState<ReferenceChange[]>([]);
  const [step,go]=useState(0);
  const [query,search]=useState('');
  const [page,turn]=useState(0);
  const [busy,wait]=useState(false);
  const [error,report]=useState('');
  const edits=new Map(history.slice(0,step).map(change=>[change.field,change] as const));
  const matches=links.filter(link=>[link.field,link.reference,edits.get(link.field)?.path].join(' ').toLowerCase().includes(query.toLowerCase()));
  useEffect(()=>{dialog.current?.showModal();},[]);
  function dismiss(){if(!busy&&(!step||window.confirm('Discard these replacement choices?')))close();}
  async function apply(link?:SourceLink){
    wait(true);report('');
    try{
      if(!link){if(await save([...edits.values()]))close();return;}
      const change=await call<ReferenceChange|null>('edition_pick_reference',{session,field:link.field,group:link.class});
      if(!change)return;
      record([...history.slice(0,step),change]);go(step+1);
    }catch(problem){report(String(problem));}
    finally{wait(false);}
  }
  return <dialog ref={dialog} className="edition-map" style={{width:'min(48rem,90vw)'}}
    aria-label="Assign or replace linked tags" onCancel={e=>{e.preventDefault();e.stopPropagation();dismiss();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(busy||!(e.ctrlKey||e.metaKey)||e.target instanceof HTMLInputElement)return;
      const key=e.key.toLowerCase();
      if(key==='z'||key==='y'){e.preventDefault();go(Math.max(0,Math.min(history.length,step+(key==='y'||e.shiftKey?1:-1))));}
    }}>
    <strong>Assign or replace linked tags</strong>
    <p>Choose matching tags from this kit. Empty fields are shown for the current entry. Save a new copy to preserve the original.</p>
    <input type="search" placeholder="Find a field or tag" aria-label="Find a linked tag" value={query} onChange={e=>{search(e.target.value);turn(0);}}/>
    {matches.length>40&&<>
      <button type="button" disabled={!page} onClick={()=>turn(page-40)}>Previous</button>
      <button type="button" disabled={page+40>=matches.length} onClick={()=>turn(page+40)}>Next</button>
    </>}
    <div key={page+query} style={{overflow:'auto',maxHeight:'42dvh',overflowWrap:'anywhere'}}>
      {!matches.length&&<p>No matching links.</p>}
      {matches.slice(page,page+40).map((link,i)=><div key={i}>
        <strong>{link.field}</strong> · {link.reference}
        {link.status!=='matched'&&<span> · {sourceResults[link.status]}</span>}
        {edits.get(link.field)?.class===link.class&&<p>→ {edits.get(link.field)?.path}</p>}
        {link.class&&<button type="button" disabled={busy} onClick={()=>void apply(link)}>{link.status==='unset'?'Assign '+link.reference:'Choose replacement'}</button>}
      </div>)}
    </div>
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy||!step} onClick={()=>go(step-1)}>Undo</button>
    <button type="button" disabled={busy||step===history.length} onClick={()=>go(step+1)}>Redo</button>
    <button type="button" disabled={busy||!step} onClick={()=>void apply()}>Save new copy · {edits.size} links</button>
    <button type="button" disabled={busy} onClick={dismiss}>Cancel</button>
  </dialog>;
}

function EditSourceBlock({block,save,close}:{block:BlockSelection;save:(changes:BlockEdit[])=>Promise<boolean>;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [action,choose]=useState<BlockAction>('add');
  const [history,record]=useState<BlockEdit[]>([]);
  const [step,go]=useState(0);
  const [busy,wait]=useState(false);
  const [error,report]=useState('');
  const changes=history.slice(0,step);
  const count=blockSize(block.count,changes);
  const pair=action==='move'||action==='swap';
  useEffect(()=>{dialog.current?.showModal();},[]);
  function dismiss(){
    if(!busy&&(!step||window.confirm('Discard these block changes?')))close();
  }
  function undo(next:number){go(next);choose('add');report('');}
  async function publish(){
    wait(true);report('');
    try{if(await save(changes))close();}
    catch(problem){report(String(problem));}
    finally{wait(false);}
  }
  return <dialog ref={dialog} className="edition-map" style={{width:'min(32rem,90vw)'}}
    aria-label="Edit source block" onCancel={e=>{e.preventDefault();e.stopPropagation();dismiss();}}
    onKeyDown={e=>{
      e.stopPropagation();
      if(busy||!(e.ctrlKey||e.metaKey))return;
      const key=e.key.toLowerCase();
      if(key==='z'||key==='y'){
        e.preventDefault();
        undo(Math.max(0,Math.min(history.length,step+(key==='y'||e.shiftKey?1:-1))));
      }
    }}>
    <strong>{block.field} · {block.count} → {count} entries</strong>
    <p>Entry numbers follow the order after each change. Saving creates a separate tag. Existing maps still use the original.</p>
    <form key={step+'-'+action} onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      const indices=form.getAll('entry').map(v=>Number(v)-1);
      if(pair&&indices[0]===indices[1]){report('Choose two different entries.');return;}
      record([...changes,{action,indices}]);undo(step+1);
    }}>
      <select aria-label="Block action" disabled={busy} value={action} onChange={e=>choose(e.target.value as BlockAction)}>
        {(Object.keys(blockActions) as BlockAction[]).map(a=><option key={a} value={a}
          disabled={a==='move'||a==='swap'?count<2:a!=='add'&&!count}>{blockActions[a]}</option>)}
      </select>
      {action!=='add'&&action!=='clear'&&<label>Entry<input name="entry" required type="number" min={1} max={count} defaultValue={1}/></label>}
      {pair&&<label>{action==='move'?'To':'With'}<input name="entry" required type="number" min={1} max={count} defaultValue={2}/></label>}
      <button disabled={busy}>Queue change</button>
    </form>
    <ol>{changes.map(({action,indices},i)=><li key={i}>{blockActions[action]} {indices.map(n=>n+1).join(action==='swap'?' ↔ ':' → ')}</li>)}</ol>
    {error&&<p role="alert">{error}</p>}
    <header>
      <button disabled={busy||!step} onClick={()=>undo(step-1)}>Undo</button>
      <button disabled={busy||step===history.length} onClick={()=>undo(step+1)}>Redo</button>
      <button disabled={busy} onClick={dismiss}>Cancel</button>
      <button className="primary" disabled={busy||!step} onClick={()=>void publish()}>{busy?'Checking copy…':'Save tag copy'}</button>
    </header>
  </dialog>;
}

type KitOptions={path:string}&({kind:'enum';current:number|null;options:string[]}|{kind:'flags';options:{name:string;bit:number;set:boolean}[]});
type ChoiceEdit={field:string;index:number;enabled?:boolean};
export function pendingChoices(history:ChoiceEdit[],loaded:Map<string,KitOptions>){
  const pending=new Map<string,ChoiceEdit>();
  for(const change of history){
    const info=loaded.get(change.field);
    if(!info)continue;
    const key=JSON.stringify([change.field,info.kind==='flags'?change.index:null]);
    const unchanged=info.kind==='enum'?info.current===change.index:
      info.options.find(b=>b.bit===change.index)?.set===change.enabled;
    if(unchanged)pending.delete(key);
    else pending.set(key,change);
  }
  return [...pending.values()];
}

function EditKitChoices({view,session,initial,close,save}:{
  view:LooseView&SourceIdentity&{sha:string};session:string;initial:string;close:()=>void;save:(items:ChoiceEdit[])=>Promise<boolean>
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [field,select]=useState(initial);
  const [loaded,cache]=useState(new Map<string,KitOptions>());
  const [history,record]=useState<ChoiceEdit[]>([]);
  const [step,go]=useState(0);
  const [busy,wait]=useState(false);
  const [error,report]=useState('');
  const choices=loaded.get(field);
  const pending=pendingChoices(history.slice(0,step),loaded);
  const changed=pending.filter(row=>row.field===field);
  const paths=useMemo(()=>sourceFieldRows(view.fields,view.path).filter(row=>isChoice(row.field)),[view]);
  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    if(choices)return;
    let live=true;
    wait(true);report('');
    void call<KitOptions>('edition_source_options',{session,name:view.name,group:view.group,sha:view.sha,field})
      .then(result=>{if(live){wait(false);cache(previous=>new Map(previous).set(field,result));}})
      .catch(problem=>{if(live){wait(false);report(String(problem));}});
    return ()=>{live=false;};
  },[choices,field,session,view]);
  function choose(index:number,enabled?:boolean){
    record([...history.slice(0,step),{field,index,enabled}]);go(step+1);report('');
  }
  function dismiss(){if(!busy&&(!pending.length||window.confirm('Discard the unsaved choices?')))close();}
  async function publish(){
    wait(true);report('');
    try{if(await save(pending))close();}catch(problem){report(String(problem));}finally{wait(false);}
  }
  return <dialog className="edition-map" ref={dialog} style={{width:'min(38rem,90vw)'}} aria-label="Edit tag settings"
    onCancel={e=>{e.preventDefault();e.stopPropagation();dismiss();}} onKeyDown={e=>{
      e.stopPropagation();
      if(busy||!(e.ctrlKey||e.metaKey))return;
      const key=e.key.toLowerCase();
      if(key==='z'||key==='y'){e.preventDefault();go(Math.max(0,Math.min(history.length,step+(key==='y'||e.shiftKey?1:-1))));}
    }}>
    <strong>Edit tag settings</strong>
    <select aria-label="Setting" disabled={busy} value={field} onChange={e=>{select(e.target.value);report('');}}>
      {paths.map(({path},i)=><option key={i} value={path}>{pending.some(p=>p.field===path)?'• ':''}{path}</option>)}
    </select>
    {choices?.kind==='enum'&&<select disabled={busy} aria-label={field} value={changed[0]?.index??choices.current??''}
      onChange={e=>choose(Number(e.target.value))}>
      <option value="" disabled>Choose a value</option>
      {choices.options.map((label,i)=><option key={i} value={i}>{label||'Option '+i}</option>)}
    </select>}
    {choices?.kind==='flags'&&<div style={{overflow:'auto',maxHeight:'38dvh'}}>
      {choices.options.map(bit=><label key={bit.bit} style={{display:'block'}}>
        <input type="checkbox" disabled={busy||!bit.name} checked={changed.find(row=>row.index===bit.bit)?.enabled??bit.set}
          onChange={e=>choose(bit.bit,e.target.checked)}/> {bit.name||'Unnamed option'}
      </label>)}
    </div>}
    {busy&&<p role="status">Checking source settings…</p>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy||!step} onClick={()=>go(step-1)}>Undo</button>
    <button type="button" disabled={busy||step===history.length} onClick={()=>go(step+1)}>Redo</button>
    <button type="button" disabled={busy||!pending.length} onClick={()=>void publish()}>Save new copy · {pending.length} changes</button>
    <button type="button" disabled={busy} onClick={dismiss}>Cancel</button>
  </dialog>;
}
function isChoice(field:LooseField){
  return /^(?:(?:char|short|long)?enum|(?:byte|word|long)?flags)$/i.test(field.type.replace(/[ _-]/g,''));
}

function SourceFields({view,busy,read,back,edit,settings,extract}:{extract?:(path:string)=>Promise<string|null>;settings?:(path:string)=>void;view:LooseView;busy:boolean;read:(path:string)=>void;back?:()=>void;edit?:(block:BlockSelection)=>void}){
  const [filter,search]=useState('');
  const [page,turn]=useState(0);
  const [extracted,setExtracted]=useState('');
  const rows=useMemo(()=>sourceFieldRows(view.fields,view.path),[view]);
  const matches=useMemo(()=>rows.filter(({path,field})=>
    (path+' '+field.type).toLowerCase().includes(filter.trim().toLowerCase())),[filter,rows]);
  return <fieldset>
    <legend>{view.path||'Source tag'}{!edit&&' · Read only'}</legend>
    {back&&<button type="button" disabled={busy} onClick={back}>Back</button>}
    <input type="search" aria-label="Find a source field" placeholder="Field name or type" value={filter}
      onChange={event=>{search(event.target.value);turn(0);}}/>
    <span>{matches.length} fields</span>
    {extracted&&<p role="status" style={{overflowWrap:'anywhere'}}>Saved raw data to {extracted}</p>}
    {matches.length>40&&<>
      <button type="button" disabled={!page} onClick={()=>turn(page-40)}>Previous fields</button>
      <button type="button" disabled={page+40>=matches.length} onClick={()=>turn(page+40)}>Next fields</button>
    </>}
    <div key={page+filter} style={{maxHeight:'32dvh',overflow:'auto',overflowWrap:'anywhere'}}>
      {matches.slice(page,page+40).map(({path,field},i)=><div key={page+i}>
        <strong>{path}</strong> · {field.type}
        {field.resource_kind&&<span> · {field.resource_kind} {field.payload_bytes!==undefined&&field.payload_bytes+' bytes'}</span>}
        {field.value!==undefined&&<div>{typeof field.value==='string'?field.value:JSON.stringify(field.value)}</div>}
        {field.count!==undefined&&<span> · {field.count} entries</span>}
        {extract&&field.type==='data'&&<button type="button" disabled={busy} onClick={async()=>{
          setExtracted('');
          const file=await extract(path);
          if(file)setExtracted(file);
        }}>Save raw data (.bin)</button>}
        {settings&&isChoice(field)&&<button type="button" disabled={busy} onClick={()=>settings(path)}>Edit settings</button>}
        {edit&&field.count!==undefined&&!field.elements&&<button type="button" disabled={busy}
          onClick={()=>edit({field:path,count:field.count!})}>Edit block</button>}
        {!!field.count&&!field.elements&&<form onSubmit={e=>{
          e.preventDefault();
          const entry=Number(new FormData(e.currentTarget).get('entry'));
          if(Number.isInteger(entry)&&entry>=1&&entry<=field.count!)read(path+'['+(entry-1)+']');
        }}>
          <input type="number" name="entry" aria-label={'Entry in '+path} min={1} max={field.count} defaultValue={1} required/>
          <button disabled={busy}>Open entry</button>
        </form>}
      </div>)}
    </div>
  </fieldset>;
}

type SourceIdentity={group:string;name:string};
type LooseRead={session:string;failure?:string;slots?:SourceLink[];slotError?:string;sha?:string;links?:SourceLink[];fields?:LooseField[];group?:string;name?:string};
export function layoutChanges(report:string){
  const lines=report.split(/\r?\n/).filter(line=>line.trim());
  if(!lines.shift()?.startsWith('Layout diff: ')||!lines.length)throw new Error('The editing kit returned an incomplete layout comparison.');
  if(lines.length===1&&lines[0].trim()==='(same layout)')return [];
  const rows:{path:string;kind:'layout';detail:string}[]=[];
  const labels:Record<string,string>={'+':'Added','-':'Removed','~':'Type changed','>':'Moved','#':'Limit changed'};
  let path='Tag';
  for(const line of lines){
    const text=line.trim();
    if(line.startsWith('  struct ')&&text.endsWith(':')){
      path=text.slice(7,-1);
      rows.push({path,kind:'layout',detail:'Structure changed'});
      continue;
    }
    const label=labels[text[0]];
    const detail=label&&text[1]===' '?label+' · '+text.slice(2):text;
    rows.push({path,kind:'layout',detail});
  }
  return rows;
}

type TagReview={layout?:boolean;baseline:string|null;rows:({path:string}&(
  {kind:'enum'|'real'|'flag'|'layout';detail:string}|{kind:'changed';a:string;b:string}|
  {kind:'only_in_a';a:string}|{kind:'only_in_b';b:string}
))[]};
type GraphCatalog={
  parent:string|null;unresolved:number;
  animations:{index:number;name:string|null;type:string|null;frame_count:number|null;node_count:number|null;blob_size:number}[];
};
const geometrySources:Record<string,string>={
  scnr:'Extract each linked BSP as an ASS scene with available lighting information.',
  sbsp:'Extract this BSP as an ASS scene. Open the scenario to include linked lights.',
  hlmt:'Extract linked render, collision and physics geometry together. Instanced render geometry uses ASS.',
  mode:'Extract a render JMS. Open the model tag to preserve instances.',
  coll:'Extract local collision geometry as JMS. Open the model tag to include the skeleton.',
  phmo:'Extract local physics shapes as JMS. Open the model tag to include the skeleton.',
};
function GeometrySources({session,group,name,sha,disabled,setBusy,report}:{
  session:string;group:string;name:string;sha:string;disabled:boolean;setBusy:(busy:boolean)=>void;report:(message:string)=>void;
}){
  const [receipt,saved]=useState<{count:number;path:string;warnings:string}>();
  async function extract(){
    if(disabled)return;
    setBusy(true);report('');saved(undefined);
    try{
      const result=await call<{count:number;path:string;warnings:string}|null>(
        'edition_source_geometry',{session,group,name,sha});
      if(result)saved(result);
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  return <fieldset disabled={disabled}>
    <legend>Geometry sources</legend>
    <small>{geometrySources[group]}</small>
    <button type="button" onClick={()=>void extract()}>Save geometry (ZIP)</button>
    {receipt&&<div style={{overflowWrap:'anywhere'}}>
      <p role="status">{receipt.count} geometry {receipt.count===1?'file':'files'} saved to {receipt.path}</p>
      {receipt.warnings.trim()&&<details open><summary>Review extraction notes</summary>
        <div style={{whiteSpace:'pre-wrap',maxHeight:'20dvh',overflow:'auto'}}>{receipt.warnings}</div></details>}
    </div>}
  </fieldset>;
}
function GraphAnimations({session,name,sha,disabled,setBusy,report}:{
  session:string;name:string;sha:string;disabled:boolean;setBusy:(busy:boolean)=>void;report:(message:string)=>void;
}){
  const [catalog,show]=useState<GraphCatalog>();
  const [search,filter]=useState('');
  const [selected,choose]=useState<number>();
  const [receipt,saved]=useState('');
  const available=catalog?.animations.filter(a=>a.blob_size>0).length??0;
  const matches=catalog?.animations.filter(a=>(a.name??String(a.index)).toLowerCase().includes(search.trim().toLowerCase()))??[];
  const clip=matches.find(a=>a.index===selected)??matches[0];
  async function run(save:boolean,index?:number){
    if(disabled)return;
    setBusy(true);report('');saved('');
    try{
      const result=await call<{catalog:GraphCatalog}|{path:string;count:number}|null>(
        'edition_source_animations',{session,name,sha,export:save,index});
      if(result&&'catalog' in result)show(result.catalog);
      else if(result)saved(result.count+' clips saved to '+result.path);
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  return <fieldset disabled={disabled}>
    <legend>Animations</legend>
    {!catalog?<button type="button" onClick={()=>void run(false)}>Browse animations</button>:<>
      <p>{available} of {catalog.animations.length} local clips have stored data.</p>
      {catalog.parent&&<p>Inherited clips are in {catalog.parent}. Open the parent from Read tag dependencies.</p>}
      {catalog.unresolved>0&&<p>{catalog.unresolved} unresolved resources. Check that the graph has its animation data.</p>}
      {catalog.animations.length>0&&<>
        <input aria-label="Find animation" placeholder="Find animation" value={search} onChange={e=>filter(e.target.value)}/>
        {clip?<>
          <select aria-label="Animation clip" value={clip.index} onChange={e=>choose(Number(e.target.value))}>
            {matches.map(a=><option key={a.index} value={a.index}>{a.index} · {a.name||'Unnamed'}</option>)}
          </select>
          <p>{clip.type} · {clip.frame_count??'Unknown'} frames · {clip.node_count??'Unknown'} bones
            {!clip.blob_size&&' · No stored frames'}</p>
          <button type="button" disabled={!clip.blob_size} onClick={()=>void run(true,clip.index)}>Save selected clip (ZIP)</button>
        </>:<p>No matching clips.</p>}
        <button type="button" disabled={!available} onClick={()=>void run(true)}>Save all stored clips (ZIP)</button>
        <small>Exports JMA animation files using the graph skeleton. Missing rest poses fall back to neutral transforms. Check the pose before importing.</small>
      </>}
      {receipt&&<p role="status" style={{overflowWrap:'anywhere'}}>{receipt}</p>}
    </>}
  </fieldset>;
}

class UnreadableKitTag extends Error {}
type SourceNode=SourceIdentity&{parent?:SourceNode};
type LinkProblem={owner:SourceNode;field:string;reference:string;reason:string};
export async function traceKitLinks(root:SourceIdentity,load:(node:SourceIdentity)=>Promise<SourceLink[]>,
  cancelled:()=>boolean,progress:(done:number,total:number)=>void){
  const key=(tag:SourceIdentity)=>JSON.stringify([tag.group,tag.name.replaceAll('/','\\').toLowerCase()]);
  const queue:SourceNode[]=[root];
  const seen=new Set([key(root)]);
  const problems:LinkProblem[]=[];
  let done=0,edges=0;
  while(done<queue.length&&!cancelled()){
    const owner=queue[done];
    let rows:SourceLink[];
    try{rows=await load(owner);}
    catch(problem){
      if(!done||cancelled()||!(problem instanceof UnreadableKitTag))throw problem;
      problems.push({owner:owner.parent??owner,field:'Could not inspect',reference:owner.name,reason:String(problem)});
      done++;progress(done,queue.length);continue;
    }
    if(cancelled())break;
    for(const link of rows){
      edges++;
      if(link.status!=='matched'){
        problems.push({owner,field:link.field,reference:link.reference,reason:sourceResults[link.status]});
        continue;
      }
      const next={group:link.class,name:link.path,parent:owner};
      const id=key(next);
      if(!seen.has(id)){seen.add(id);queue.push(next);}
    }
    done++;progress(done,queue.length);
  }
  return {done,edges,problems,stopped:cancelled()};
}

type EmbeddedFiles={sources:{files:Record<string,number>;omitted:number;bytes:number};path?:string};
function EmbeddedSources({session,root,disabled,setBusy}:{session:string;root:SourceIdentity&{sha:string};disabled:boolean;setBusy:(busy:boolean)=>void}){
  const [result,show]=useState<EmbeddedFiles>();
  const [error,report]=useState('');
  const [page,turn]=useState(0);
  const files=Object.entries(result?.sources.files??{});
  async function recover(save:boolean){
    if(disabled)return;
    setBusy(true);report('');
    try{
      const data=await call<EmbeddedFiles|null>('edition_embedded_sources',{
        session,group:root.group,name:root.name,sha:root.sha,save
      });
      if(data){show(data);turn(0);}
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  return <details>
    <summary>Recover original source files</summary>
    <small>Check what the editing kit stored inside this tag. Original paths are preserved inside the ZIP without drive letters.</small>
    {!result?<button type="button" disabled={disabled} onClick={()=>void recover(false)}>Find embedded files</button>:<>
      <p>{files.length} files · {result.sources.bytes.toLocaleString()} bytes</p>
      {!!result.sources.omitted&&<p>{result.sources.omitted} additional entries contain names only and will be skipped.</p>}
      {files.length>40&&<>
        <button type="button" disabled={!page} onClick={()=>turn(page-40)}>Previous files</button>
        <button type="button" disabled={page+40>=files.length} onClick={()=>turn(page+40)}>Next files</button>
      </>}
      <div key={page} style={{overflow:'auto',maxHeight:'22dvh',overflowWrap:'anywhere'}}>
        {files.slice(page,page+40).map(([name,size])=><div key={name}>{name} · {size.toLocaleString()} bytes</div>)}
      </div>
      <button type="button" disabled={disabled} onClick={()=>void recover(true)}>Save originals (ZIP)</button>
      {result.path&&<p role="status">Saved to {result.path}</p>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </details>;
}

function SourceTrace({root,game,session,disabled,setBusy,open}:{
  root:SourceIdentity&{sha:string};game:string;session:string;disabled:boolean;setBusy:(value:boolean)=>void;open:(tag:SourceIdentity)=>void;
}){
  const [result,show]=useState<Awaited<ReturnType<typeof traceKitLinks>>>();
  const [status,describe]=useState('');
  const [running,run]=useState(false);
  const [page,turn]=useState(0);
  const stop=useRef(false);
  useEffect(()=>()=>{stop.current=true;},[]);
  async function start(){
    if(disabled||running)return;
    stop.current=false;run(true);setBusy(true);show(undefined);turn(0);describe('Reading linked tags…');
    try{
      const report=await traceKitLinks(root,async node=>{
        const result=await call<LooseRead|null>('edition_loose_dependencies',{
          game,session,trace:true,group:node.group,name:node.name,expected:node===root?root.sha:undefined
        });
        if(result?.failure)throw new UnreadableKitTag(result.failure);
        if(!result?.links||result.session!==session)throw Error('Reopen the selected editing kit.');
        return result.links;
      },()=>stop.current,(done,total)=>describe(done+' of '+total+' discovered tags processed'));
      show(report);
      describe((report.stopped?'Stopped · ':'')+report.done+' tags processed · '+report.edges+' links · '+report.problems.length+' issues');
    }catch(problem){describe(String(problem));}
    finally{run(false);setBusy(false);}
  }
  return <fieldset>
    <legend>Linked source files</legend>
    {running?<button type="button" onClick={()=>{stop.current=true;describe('Stopping after this tag…');}}>Stop</button>:
      <button type="button" disabled={disabled} onClick={()=>void start()}>Trace all dependencies</button>}
    <small role="status">{status}</small>
    {!!result?.problems.length&&<>
      <p>Open the tag that contains a broken link, then choose Read tag dependencies to repair it.</p>
      {result.problems.length>40&&<>
        <button type="button" disabled={!page} onClick={()=>turn(page-40)}>Previous issues</button>
        <button type="button" disabled={page+40>=result.problems.length} onClick={()=>turn(page+40)}>Next issues</button>
      </>}
      <div key={page} style={{maxHeight:'26dvh',overflow:'auto',overflowWrap:'anywhere'}}>
        {result.problems.slice(page,page+40).map(({owner,field,reference,reason},i)=>{
          const trail:SourceNode[]=[];
          for(let node:SourceNode|undefined=owner;node;node=node.parent)trail.push(node);
          return <div key={i}>
            {trail.reverse().map((node,j)=><button type="button" key={j} disabled={disabled}
              onClick={()=>open(node)}>{node.name} · {node.group}</button>)}
            <p>{field} · {reference} · {reason}</p>
          </div>;
        })}
      </div>
    </>}
  </fieldset>;
}

function LooseKitBrowser({pending}:{pending:boolean}){
  const [game,choose]=useState('Halo 3');
  const [session,connect]=useState<string>();
  const [views,show]=useState<(LooseView&SourceIdentity&{sha:string})[]>([]);
  const [block,editBlock]=useState<BlockSelection>();
  const [saved,setSaved]=useState('');
  const [origin,remember]=useState<[string,string]>();
  const [editingLinks,editLinks]=useState(false);
  const [choiceField,editChoices]=useState<string>();
  const [slots,setSlots]=useState<SourceLink[]>([]);
  const [review,display]=useState<TagReview>();
  const [offset,move]=useState(0);
  const [artwork,savedArtwork]=useState('');
  const [archiveImages,setArchiveImages]=useState(false);
  async function exportBitmap(dds:boolean){
    if(!active||active.group!=='bitm'||!session||disabled)return;
    setBusy(true);report('');savedArtwork('');
    try{
      const path=await call<string|null>('edition_export_source_bitmap',{
        session,name:active.name,sha:active.sha,dds,archive:archiveImages,
      });
      if(path)savedArtwork(path);
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  async function inspectTag(compare:boolean,original?:[string,string],layout=false){
    if(!active||disabled||!session)return;
    setBusy(true);report('');display(undefined);move(0);
    try{
      const result=await call<TagReview|{layout:string;baseline:string}|null>('edition_source_review',{
        session,group:active.group,name:active.name,sha:active.sha,compare,original,layout,
      });
      if(result){
        if(typeof result.layout==='string')display({layout:true,baseline:result.baseline,rows:layoutChanges(result.layout)});
        else if('rows' in result)display(result);
      }
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  const [links,setLinks]=useState<SourceLink[]>();
  const [page,turn]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,report]=useState('');
  const active=views.at(-1);
  const disabled=busy||pending;
  const [kind,selectKind]=useState('mode');
  const [importNotes,showNotes]=useState('');
  const [schemas,setSchemas]=useState<Record<string,string>>();
  const [filter,search]=useState('');
  const [instances,keepInstances]=useState(true);
  const [selectedSchema,selectSchema]=useState('');
  const choices=Object.keys(schemas??{}).filter(s=>(s.replaceAll('_',' ')+' '+s+' '+schemas?.[s]).toLowerCase().includes(filter.trim().toLowerCase()));
  const current=choices.includes(selectedSchema)?selectedSchema:choices[0];
  async function loadSchemas(){
    if(disabled||block)return;
    setBusy(true);report('');
    try{
      const result=await call<{session:string;schemas:Record<string,string>}|null>('edition_source_schemas',{game,session});
      if(result){connect(result.session);setSchemas(result.schemas);}
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  async function createSource(schema?:string){
    if(disabled||block)return;
    setBusy(true);report('');showNotes('');
    try{
      const result=await call<{session:string;group:string;name:string;sha:string;fields:LooseField[];notes:string}|null>(
        'edition_import_jms',{game,session,group:schema?schemas?.[schema]:kind,schema,instances});
      if(!result)return;
      connect(result.session);savedArtwork('');showNotes('');remember(undefined);display(undefined);setLinks(undefined);
      setSaved(result.name);showNotes(result.notes);
      show([{group:result.group,name:result.name,sha:result.sha,fields:result.fields,path:''}]);
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  function reset(){
    setSchemas(undefined);selectSchema('');search('');selectKind('mode');keepInstances(true);
    showNotes('');savedArtwork('');display(undefined);remember(undefined);connect(undefined);setSaved('');show([]);setLinks(undefined);report('');
  }
  async function read(tag:SourceIdentity|undefined,field?:string){
    if(disabled)return;
    setBusy(true);report('');
    try{
      const result=await call<LooseRead|null>('edition_loose_dependencies',{
        game,session,group:tag?.group??'',name:tag?.name??'',field,scope:field===undefined?active?.path:undefined,expected:field===undefined?active?.sha:undefined,
      });
      if(!result)return;
      connect(result.session);savedArtwork('');
      if(!tag){setSaved('');remember(undefined);}
      display(undefined);
      if(result.fields&&result.group&&result.name&&result.sha&&field!==undefined){
        const view={sha:result.sha,group:result.group,name:result.name,path:field,fields:result.fields};
        const found=views.findIndex(v=>v.group===view.group&&v.name===view.name&&v.path===field);
        show(!tag?[view]:found>=0?[...views.slice(0,found),view]:[...views,view]);
        setLinks(undefined);
      }else if(result.links){setLinks(result.links);setSlots(result.slots??[]);turn(0);if(result.slotError)report(result.slotError);}
    }catch(problem){report(String(problem));}
    finally{setBusy(false);}
  }
  return <fieldset>
    <legend>Editing kit source tags</legend>
    <select aria-label="Source game" value={game} disabled={disabled} onChange={e=>{reset();choose(e.target.value);}}>
      {['Halo 2 · MCC','Halo 3','Halo 3: ODST'].map(g=><option key={g}>{g}</option>)}
    </select>
    <button type="button" disabled={disabled} onClick={()=>void read(undefined,'')}>Open loose tag</button>
    {session?<button type="button" disabled={disabled} onClick={reset}>Close source kit</button>:
      <small>Choose a tag in the kit's tags folder, then Blam Tag Shell dc74b7d.</small>}
    <details>
      <summary>Create a source tag</summary>
      <small>Start from a definition in the selected editing kit. Fill in its blocks and links before compiling.</small>
      {!schemas?<button type="button" disabled={disabled||!!block} onClick={()=>void loadSchemas()}>Browse tag types</button>:<>
        <input type="search" aria-label="Find tag type" placeholder="Model, scenario, weapon…" value={filter} onChange={e=>search(e.target.value)}/>
        {current?<>
          <select aria-label="Tag type" value={current} onChange={e=>selectSchema(e.target.value)}>
            {choices.map(ext=><option key={ext} value={ext}>{ext.replaceAll('_',' ')} · {schemas[ext]}</option>)}
          </select>
          <button type="button" disabled={disabled||!!block} onClick={()=>void createSource(current)}>Save new tag</button>
        </>:<small>No matching tag types.</small>}
      </>}
    </details>
    <details>
      <summary>Import geometry</summary>
      <label>New tag <select disabled={disabled||!!block} value={kind} onChange={e=>selectKind(e.target.value)}>
        <option value="mode">Render model</option>
        <option value="coll">Collision model</option>
        <option value="phmo">Physics model</option>
        {game!=='Halo 2 · MCC'&&<option value="sbsp">BSP draft from ASS</option>}
      </select></label>
      {kind==='sbsp'?<>
        <label><input type="checkbox" checked={instances} onChange={e=>keepInstances(e.target.checked)}/> Keep repeated meshes as instances</label>
        <p>Structure geometry, collision and portals only. Navigation, lightmaps, weather and effects still need work before play.</p>
      </>:kind==='mode'?<small>Choose JMS, GLB or glTF with triangle meshes. For separate glTF exports, keep the matching .bin beside the model. Spark reads glTF in metres and splits large sections. Assign materials and link the render model before building.</small>:<small>Choose a matching JMS. Check materials and link the new part to a model before building your map.</small>}
      <button type="button" disabled={disabled||!!block} onClick={()=>void createSource()}>{kind==='sbsp'?'Choose ASS and save BSP draft':kind==='mode'?'Import JMS, GLB or glTF':'Choose JMS and save new tag'}</button>
      {kind==='coll'&&<small>The surface test checks the collision tree. Review any dropped surfaces in the import notes.</small>}
    </details>
    {importNotes&&<div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'22dvh',overflow:'auto'}}>{importNotes}</div>}
    {busy&&<span role="status">Working on source tags…</span>}
    {error&&<p role="alert">{error}</p>}
    {active&&<>
      <p>{active.name} · {active.group}</p>
      {session&&<EmbeddedSources key={JSON.stringify([session,active.group,active.name,active.sha])}
        root={active} session={session} disabled={disabled} setBusy={setBusy}/>}
      {session&&<SourceTrace key={JSON.stringify([session,active.group,active.name,active.sha])} root={active}
        game={game} session={session} disabled={disabled} setBusy={setBusy} open={tag=>void read(tag,'')}/>}
      {session&&Object.prototype.hasOwnProperty.call(geometrySources,active.group)&&<GeometrySources
        key={JSON.stringify([session,active.group,active.name,active.sha])} session={session} group={active.group}
        name={active.name} sha={active.sha} disabled={disabled} setBusy={setBusy} report={report}/>}
      {active.group==='jmad'&&session&&<GraphAnimations key={JSON.stringify([session,active.name,active.sha])}
        session={session} name={active.name} sha={active.sha} disabled={disabled} setBusy={setBusy} report={report}/>}
      {active.group==='bitm'&&<fieldset>
        <legend>Extract artwork</legend>
        <label><input type="checkbox" checked={archiveImages} disabled={disabled}
          onChange={e=>setArchiveImages(e.currentTarget.checked)}/> All images (ZIP)</label>
        <button type="button" disabled={disabled} onClick={()=>void exportBitmap(false)}>{archiveImages?'Save TIFF archive':'Save TIFF'}</button>
        <button type="button" disabled={disabled} onClick={()=>void exportBitmap(true)}>{archiveImages?'Save DDS archive':'Save DDS'}</button>
        <small>An original color plate takes priority over separate images. Use TIFF for the editing kit.</small>
        {artwork&&<p role="status" style={{overflowWrap:'anywhere'}}>Saved {artwork}</p>}
      </fieldset>}
      {saved&&<p role="status">Saved a new source tag · {saved}</p>}
      {block&&session&&<EditSourceBlock block={block} close={()=>editBlock(undefined)} save={async changes=>{
        const copy=await call<string|null>('edition_save_block',{
          session,group:active.group,name:active.name,sha:active.sha,field:block.field,count:block.count,changes
        });
        if(!copy)return false;
        remember([active.name,active.sha]);
        setSaved(copy);
        await read({group:active.group,name:copy},'');
        return true;
      }}/>}
      {choiceField&&session&&<EditKitChoices initial={choiceField} session={session} view={active}
        close={()=>editChoices(undefined)} save={async choices=>{
          const copy=await call<string|null>('edition_save_block',{session,group:active.group,name:active.name,sha:active.sha,choices});
          if(!copy)return false;
          remember([active.name,active.sha]);setSaved(copy);editChoices(undefined);
          await read({group:active.group,name:copy},active.path);
          return true;
        }}/>}
      <SourceFields key={JSON.stringify([active.group,active.name,active.path])} view={active} busy={disabled} edit={editBlock} settings={editChoices}
        extract={session?async field=>{
          if(disabled)return null;
          setBusy(true);report('');
          try{return await call<string|null>('edition_export_source_data',{session,group:active.group,name:active.name,sha:active.sha,field});}
          catch(problem){report(String(problem));return null;}
          finally{setBusy(false);}
        }:undefined}
        read={path=>void read(active,path)} back={views.length>1?()=>{show(v=>v.slice(0,-1));savedArtwork('');display(undefined);setLinks(undefined);report('');}:undefined}/>
      <button type="button" disabled={disabled} onClick={()=>void read(active)}>Read tag dependencies</button>
      <button type="button" disabled={disabled} onClick={()=>void inspectTag(false)}>Check tag</button>
      {saved===active.name&&origin&&<button type="button" disabled={disabled} onClick={()=>void inspectTag(true,origin)}>Compare with original</button>}
      <button type="button" disabled={disabled} onClick={()=>void inspectTag(true)}>Compare with another tag</button>
      {(game==='Halo 3'||game==='Halo 3: ODST')&&<button type="button" disabled={disabled}
        onClick={()=>void inspectTag(true,undefined,true)}>Compare Halo 3 / ODST tag layouts</button>}
      {review&&<section>
        {review.layout?<p role="status">{review.baseline} → {active.name} · {review.rows.length?'Layout differences below':'Same embedded layout'}. Values and runtime compatibility are unchecked.</p>:
        <p role="status">{review.baseline!==null?
          review.rows.length+' field differences from '+review.baseline:
          review.rows.length+' issues in choices, flags and numbers. Check dependencies separately. Block references are not checked.'}</p>}
        {review.rows.length>40&&<>
          <button type="button" disabled={!offset} onClick={()=>move(offset-40)}>Previous results</button>
          <button type="button" disabled={offset+40>=review.rows.length} onClick={()=>move(offset+40)}>Next results</button>
        </>}
        <div key={offset} style={{maxHeight:'23dvh',overflow:'auto',overflowWrap:'anywhere'}}>
          {review.rows.slice(offset,offset+40).map((row,i)=><div key={i}>
            <strong>{row.path}</strong> · {'detail' in row?row.detail:row.kind==='changed'?
              row.a+' → '+row.b:row.kind==='only_in_a'?'Removed · '+row.a:'Added · '+row.b}
          </div>)}
        </div>
      </section>}
      {links&&<>
        {session&&editingLinks&&<EditSourceReferences session={session} links={[...slots,...links]} close={()=>editLinks(false)} save={async replacements=>{
          const copy=await call<string|null>('edition_save_block',{session,group:active.group,name:active.name,sha:active.sha,field:active.path,replacements});
          if(!copy)return false;
          remember([active.name,active.sha]);setSaved(copy);editLinks(false);
          await read({group:active.group,name:copy},'');
          return true;
        }}/>}
        {session&&(slots.length>0||links.some(link=>link.class))&&<button type="button" disabled={disabled} onClick={()=>editLinks(true)}>{slots.length?'Assign or replace linked tags':'Replace linked tags'}</button>}
        <span>{links.length} links · {links.filter(l=>l.status!=='matched').length} need review</span>
        {links.length>40&&<>
          <button type="button" disabled={page===0} onClick={()=>turn(page-40)}>Previous links</button>
          <button type="button" disabled={page+40>=links.length} onClick={()=>turn(page+40)}>Next links</button>
        </>}
        <div key={page} style={{maxHeight:'23dvh',overflow:'auto',overflowWrap:'anywhere'}}>
          {links.slice(page,page+40).map((link,i)=><div key={i}>
            {link.field} · {link.status==='matched'?
              <button type="button" disabled={disabled} onClick={()=>void read({group:link.class,name:link.path},'')}>{link.reference}</button>:
              <span>{link.reference} · {sourceResults[link.status]}</span>}
          </div>)}
        </div>
      </>}
    </>}
  </fieldset>;
}

function TagReferences({catalog,source,selected,select,plugins}:{plugins:Map<string,File>;catalog:Catalog;source:Source;selected:TagRow;select:(row:TagRow|null)=>void}){
  const [hits,setHits]=useState<ReferenceHit[]>([]);
  const [layouts,setLayouts]=useState(new Map<string,ReferenceSchema>());
  const [busy,setBusy]=useState(false);
  const [issuesOnly,filterIssues]=useState(false);
  const [sources,setSources]=useState(new Map<number,SourceMatch>());
  const [loose,setLoose]=useState<SourceLink[]>();
  const [sourcePage,setSourcePage]=useState(0);
  const sourceRows=useMemo(()=>loose&&looseTargets(catalog.tags,loose),[catalog,loose]);
  const [views,setViews]=useState<LooseView[]>([]);
  const [sourceError,setSourceError]=useState('');
  async function inspectSource(field?:string){
    if(busy)return;
    const id=++request.current;
    setBusy(true);setSourceError('');
    try{
      const result=await call<LooseRead|null>('edition_loose_dependencies',{
        game:catalog.game,group:code,name,field,session:kitSessions.get(plugins)
      });
      if(id!==request.current||!result)return;
      kitSessions.set(plugins,result.session);
      if(result.links){setLoose(result.links);setSourcePage(0);}
      if(result.fields&&field!==undefined)setViews([...(field?views:[]),{path:field,fields:result.fields}]);
    }catch(error){if(id===request.current)setSourceError(String(error));}
    finally{if(id===request.current)setBusy(false);}
  }
  const visible=useMemo(()=>issuesOnly?hits.filter(h=>h.issue||h.target===null||
    (sources.has(h.target)&&sources.get(h.target)?.status!=='matched')):hits,[hits,issuesOnly,sources]);
  const [status,describe]=useState('');
  const [offset,page]=useState(0);
  const request=useRef(0);
  const directory=useMemo(()=>new Map(catalog.tags.map(row=>[row[0],row] as const)),[catalog]);
  const [index,code,name]=selected;
  const halo2=catalog.game==='Halo 2 · MCC'||catalog.game==='Halo 2 · Xbox';
  const [folder,fallback]=assemblyFolders(catalog.game);
  const filename=assemblyFilename(code);
  function loadFiles(files:File[],tree=false){
    if(busy)return;
    request.current++;
    setHits([]);setSources(new Map());page(0);
    try{
      const batch=assemblyFiles(catalog.game,files,tree);
      const match=batch.get(filename);
      if(tree)plugins.clear();
      for(const [key,file] of batch)plugins.set(key,file);
      if(match)void inspect(match);
      else describe('Loaded '+batch.size+' definitions. Missing '+filename+' in '+folder+' or '+fallback+'.');
    }catch(error){describe(String(error));}
  }
  useEffect(()=>{
    const file=plugins.get(filename);
    if(file)void inspect(file);
    return ()=>{request.current++;};
  },[index,plugins,code]);
  async function inspect(file:File,recursive=false){
    const id=++request.current;
    setBusy(true);filterIssues(false);setSources(new Map());
    setHits([]);page(0);describe(recursive?'Tracing dependencies…':'Reading tag references…');
    try{
      if(file.name.toLowerCase()!==filename||file.size>8*1024*1024)
        throw Error('Choose '+filename+' from '+folder+' or '+fallback+' (up to 8 MiB).');
      const schema=await readAssemblySchema(file,halo2);
      if(id!==request.current)return;
      if(!schema.fields.length){describe('This definition lists no tag references.');return;}
      const related=new Map<string,ReferenceSchema>();
      if(recursive){
        for(const kind of new Set(catalog.tags.map(t=>t[1]))){
          if(kind===code)continue;
          const plugin=plugins.get(assemblyFilename(kind));
          if(!plugin)continue;
          try{related.set(kind,await readAssemblySchema(plugin,halo2));}
          catch{ /* Omit invalid plugins so reachable branches report missing definitions. */ }
          if(id!==request.current)return;
        }
      }
      const rows=await call<ReferenceHit[]>('edition_map_open',{source,references:{
        game:catalog.game,build:catalog.build,index,class:code,name,...schema,
        schemas:recursive?Object.fromEntries(related):undefined
      }});
      if(id!==request.current)return;
      related.set(code,schema);
      setLayouts(related);setHits(rows);
      const problems=rows.filter(row=>row.issue||row.target===null).length;
      describe(rows.length+(recursive?' dependency links':' direct references')+' · '+problems+' unresolved or unreadable');
    }catch(error){if(id===request.current)describe(String(error));}
    finally{if(id===request.current)setBusy(false);}
  }
  async function checkSources(){
    const id=++request.current;
    const rows=new Map<number,TagRow>([[index,selected]]);
    for(const hit of hits){
      const target=hit.target===null?undefined:directory.get(hit.target);
      if(target)rows.set(target[0],target);
    }
    setBusy(true);
    try{
      const result=await call<SourceMatch[]|null>('edition_check_sources',{game:catalog.game,rows:Array.from(rows.values())});
      if(id!==request.current||!result)return;
      setSources(new Map(result.map(r=>[r.index,r] as const)));
      page(0);filterIssues(false);
      const unresolved=hits.filter(h=>h.issue||h.target===null).length;
      describe(result.filter(r=>r.status==='matched').length+' of '+result.length+
        ' source headers match · '+unresolved+' unresolved links. Only listed tags checked. Build compatibility still needs verification.');
    }catch(error){if(id===request.current)describe(String(error));}
    finally{if(id===request.current)setBusy(false);}
  }
  function sourceLabel(i:number){
    const row=sources.get(i);
    return row&&<small> · {sourceResults[row.status]}{row.relative?' · '+row.relative:''}</small>;
  }
  function label(hit:ReferenceHit){
    const parent=directory.get(hit.owner);
    const schema=parent&&layouts.get(parent[1]);
    if(!parent||!schema)return 'Unknown source';
    let fields=schema.fields;
    return (hit.owner===index?'':parent[2]+' › ')+hit.path.map(([i,row],level)=>{
      const field=fields[i];
      fields=field.children;
      return (level?'['+(row+1)+'] ':'')+field.name;
    }).join(' › ');
  }
  return <section aria-label="Tag references">
    <strong>{name||'Tag '+index} · {code}</strong>{sourceLabel(index)}
    {catalog.game!=='Halo 2 · Xbox'&&<button type="button" disabled={busy} onClick={()=>void checkSources()}
      title="Use verified Baboon definitions to check the selected tag and listed dependencies in an editing kit's tags folder.">
      Check editing kit sources</button>}
    {catalog.game!=='Halo 2 · Xbox'&&<button type="button" disabled={busy||!name} onClick={()=>void inspectSource()}
      title="Choose Blam Tag Shell dc74b7d and your editing kit tags folder. Read direct dependencies from the source file.">
      Read loose tag dependencies</button>}
    {catalog.game!=='Halo 2 · Xbox'&&<button type="button" disabled={busy||!name}
      onClick={()=>void inspectSource('')}>Inspect loose tag</button>}
    {kitSessions.has(plugins)&&<button type="button" disabled={busy} onClick={()=>{
      kitSessions.delete(plugins);setViews([]);setLoose(undefined);setSourceError('');setSources(new Map());
    }}>Disconnect source kit</button>}
    <button onClick={()=>select(null)}>Close references</button>
    {sourceError&&<p role="alert">{sourceError}</p>}
    {views.length>0&&<SourceFields key={views.length} view={views[views.length-1]} busy={busy}
      read={path=>void inspectSource(path)} back={views.length>1?()=>setViews(v=>v.slice(0,-1)):undefined}/>}
    {sourceRows&&<fieldset>
      <legend>Loose tag · {sourceRows.length} references · {sourceRows.filter(r=>r.link.status!=='matched').length} need review</legend>
      {sourceRows.length>40&&<>
        <button type="button" disabled={!sourcePage} onClick={()=>setSourcePage(sourcePage-40)}>Previous</button>
        <button type="button" disabled={sourcePage+40>=sourceRows.length} onClick={()=>setSourcePage(sourcePage+40)}>Next</button>
      </>}
      <div style={{maxHeight:'27dvh',overflow:'auto'}}>
        {sourceRows.slice(sourcePage,sourcePage+40).map(({link,target},i)=><div key={sourcePage+i}>
          {link.field} · {target?<button type="button" onClick={()=>select(target)}>{link.reference}</button>:link.reference}
          {' · '}{sourceResults[link.status]}
          {!target&&link.class&&(target===null?' · Multiple map matches':' · No matching map tag')}
        </div>)}
      </div>
    </fieldset>}
    <label>Assembly Plugins folder · {folder} first, then {fallback}
      <input type="file" multiple disabled={busy} ref={node=>{node?.setAttribute('webkitdirectory','');}} onChange={e=>{
        const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)loadFiles(files,true);
      }}/></label>
    <label>Or choose {filename} and related XML files
      <input type="file" multiple disabled={busy} accept=".xml" onChange={e=>{
        const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)loadFiles(files);
      }}/></label>
    <span role="status">{status}</span>
    {plugins.has(filename)&&<>
      <button type="button" disabled={busy} onClick={()=>void inspect(plugins.get(filename)!,true)}>Trace dependencies</button>
      <button type="button" disabled={busy} onClick={()=>void inspect(plugins.get(filename)!)}>Direct references</button>
      {!!hits.length&&<label><input type="checkbox" checked={issuesOnly} onChange={e=>{filterIssues(e.target.checked);page(0);}}/>Show problems only</label>}
    </>}
    {visible.length>40&&<><button disabled={!offset} onClick={()=>page(offset-40)}>Previous references</button>
      <button disabled={offset+40>=visible.length} onClick={()=>page(offset+40)}>Next references</button></>}
    <div style={{maxHeight:'27dvh',overflow:'auto'}}>
      {visible.slice(offset,offset+40).map((hit,i)=>{
        const target=hit.target===null?undefined:directory.get(hit.target);
        return <div key={offset+i}>{label(hit)} · {target?
          <button onClick={()=>select(target)}>{target[2]||'Tag '+target[0]} · {target[1]}</button>:
          'Unresolved 0x'+hit.datum.toString(16)}{hit.issue&&<small> · {hit.issue}</small>}{target&&sourceLabel(target[0])}</div>;
      })}
    </div>
  </section>;
}

function Halo2References({map,index,follow}:{map:Layout;index:number;follow:(index:number)=>void}){
  const [open,setOpen]=useState(false);
  const plugins=useMemo(()=>new Map<string,File>(),[map.sha]);
  const catalog=useMemo<Catalog|null>(()=>open?{
    game:map.game,scenario:map.scenario,build:map.sha,
    tags:map.tags.map((label,i):TagRow=>{
      const at=label.indexOf(' · ');
      return [i,label.slice(0,at),label.slice(at+3)];
    })
  }:null,[map,open]);
  if(!catalog)return <button type="button" onClick={()=>setOpen(true)}>Explore references</button>;
  return <TagReferences key={index} catalog={catalog} source={map.source}
    selected={catalog.tags[index]} plugins={plugins}
    select={row=>{if(row)follow(row[0]);else setOpen(false);}}/>;
}

function CatalogView({ catalog, source, pending, edit, session, plugins }: {
  catalog: Catalog; source: Source; pending: boolean; edit: () => void;
  session?:{start?:TagRow;replacement?:(row:TagRow)=>void;map:Layout};
  plugins:Map<string,File>;
}) {
  const [query, search] = useState('');
  const [group, filter] = useState('');
  const [page, turn] = useState(0);
  const [trail,setTrail]=useState<TagRow[]>(()=>session?.start?[session.start]:[]);
  const selected=trail.at(-1);
  function select(row:TagRow|null){
    setTrail(current=>{
      if(!row)return [];
      const previous=current.findIndex(t=>t[0]===row[0]);
      return previous<0?[...current,row]:current.slice(0,previous+1);
    });
  }
  const classes = useMemo(() => Array.from(new Set(catalog.tags.map(t => t[1]))).sort(), [catalog]);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return catalog.tags.filter(([, code, path]) => (!group || code === group) &&
      (!term || path.toLowerCase().includes(term) || code.toLowerCase().includes(term)));
  }, [catalog, query, group]);
  return <section aria-label="MCC tag directory">
    <header className="edition-catalog-heading">
      <p><strong>{catalog.scenario}</strong> · MCC {catalog.build} · Read-only tags</p>
      <button className="primary" disabled={pending} onClick={edit}><Move size={15} /> {session?'Back to editing':'Edit placements'}</button>
    </header>
    {session&&<small>Browsing the saved map. Your pending edits and Undo history are preserved.</small>}
    {trail.length>1&&<button type="button" onClick={()=>setTrail(t=>t.slice(0,-1))}>
      Back to {trail[trail.length-2][2]||trail[trail.length-2][1]}</button>}
    {selected&&session?.replacement&&session.start&&selected[0]!==session.start[0]&&
      paletteTarget(session.map,selected,session.start[1])!==null&&
      <button type="button" disabled={pending} onClick={()=>session.replacement?.(selected)}>Use this tag in the selected palette slot</button>}
    <header>
      <input type="search" aria-label="Search map tags" placeholder="Search tag paths or classes" value={query}
        onChange={e => { search(e.target.value); turn(0); }} />
      <select aria-label="Map tag class" value={group} onChange={e => { filter(e.target.value); turn(0); }}>
        <option value="">All classes</option>
        {classes.map(code => <option key={code} value={code}>{code}</option>)}
      </select>
      <span>{matches.length} of {catalog.tags.length} tags</span>
      <button disabled={!page} onClick={() => turn(page - 1)}>Previous</button>
      <span>{page+1} / {Math.max(1, Math.ceil(matches.length / 80))}</span>
      <button disabled={(page+1)*80 >= matches.length} onClick={() => turn(page + 1)}>Next</button>
    </header>
    {selected&&<TagReferences key={selected[0]} plugins={plugins} catalog={catalog} source={source} selected={selected} select={select}/>}
    <div key={JSON.stringify([page, query, group])} style={{ overflow:'auto', maxHeight:selected?'32dvh':'62dvh', userSelect:'text' }}>
      {!matches.length ? <p>No matching tags. Try another name or class.</p> :
        <table style={{width:'100%',textAlign:'left'}}><thead><tr><th>Index</th><th>Class</th><th>Tag path</th></tr></thead>
          <tbody>{matches.slice(page*80, page*80+80).map(([i, code, path]) =>
            <tr key={i}><td>{i}</td><td><code>{code}</code></td><td style={{overflowWrap:'anywhere'}}>{path || 'Unnamed'}
              {(catalog.game==='Halo 3'||catalog.game==='Halo 3: ODST')&&
                <button disabled={pending} onClick={()=>select([i,code,path])}>References</button>}
              {catalog.game==='Halo 3' && code==='rmsh' && <MaterialTextures source={source} index={i} name={path}/>}
            </td></tr>)}</tbody>
        </table>}
    </div>
  </section>;
}

type Directory = { catalog: Catalog; source: Source };
type OpenResult = Directory | { map: Layout } | { source: Source; members: string[] };
const gen3Games = new Set(['Halo 3 · MCC', 'Halo 3: ODST · MCC', 'Halo: Reach · MCC']);
type Edit = { index: number; after: number[] };
export function canGroupPlacement(item:Pick<Item,'pose'|'ai'>){
  // A start stores yaw at 3 and optional pitch at 4, followed by palette indices.
  return item.ai ? item.ai.owners===1 && [4,5].includes(item.ai.axes) &&
    item.pose.length>=item.ai.axes : item.pose.length>=5;
}
function sameFrame(a:Pick<Item,'ai'>,b:Pick<Item,'ai'>){
  return (a.ai?.frame??-1)===(b.ai?.frame??-1);
}
export function squadSelection(objects:readonly Pick<Item,'pose'|'ai'>[],index:number):number[]{
  const pivot=objects[index], squad=pivot?.ai?.squad;
  if(squad==null||!canGroupPlacement(pivot))return [];
  const ids=[index];
  for(let i=0;i<objects.length;i++){
    const start=objects[i];
    if(i===index||start.ai?.squad!==squad)continue;
    if(!canGroupPlacement(start)||!sameFrame(start,pivot))return [];
    ids.push(i);
  }
  return ids.length>1?ids:[];
}
export function copyStartLoadout(objects:readonly Pick<Item,'pose'|'ai'>[],edits:Map<number,number[]>,indices:number[]):Edit[]{
  const pivot=objects[indices[0]],source=pivot?.ai;
  if(!source?.choices.length||indices.length<2)throw Error('Select two or more AI starts with editable equipment.');
  const current=(i:number)=>edits.get(i)??objects[i].pose;
  const values=current(indices[0]).slice(source.axes);
  let changed=false;
  const batch=indices.map(index=>{
    const item=objects[index],ai=item.ai;
    if(!ai||!canGroupPlacement(item)||!sameFrame(pivot,item))
      throw Error('Choose only individual AI starts in the same coordinate system.');
    const after=current(index).slice();
    source.choices.forEach(({label,palette},i)=>{
      const slot=ai.choices.findIndex(c=>c.label===label&&c.palette===palette);
      if(slot<0)throw Error('One start cannot use '+label+'. Remove it from the group and try again.');
      if(after[ai.axes+slot]!==values[i])changed=true;
      after[ai.axes+slot]=values[i];
    });
    return {index,after};
  });
  return changed?batch:[];
}
export function transformPlacements(objects:readonly Pick<Item,'pose'|'ai'>[],edits:Map<number,number[]>,indices:number[],next:number[]):Edit[]{
  if(indices.some(i=>!canGroupPlacement(objects[i])))
    throw Error('Move shared squad starts separately. They affect more than one squad.');
  if(indices.some(i=>!sameFrame(objects[indices[0]],objects[i])))
    throw Error('These placements use different coordinate systems. Move each group separately.');
  const current=(i:number)=>edits.get(i)??objects[i].pose;
  const [x,y,z,yaw]=current(indices[0]);
  const turn=next[3]-yaw,c=Math.cos(turn),s=Math.sin(turn);
  return indices.map((index,n)=>{
    const pose=current(index);
    const after=n===0?next:pose.slice();
    if(n){
      const dx=pose[0]-x,dy=pose[1]-y;
      if(turn||next[0]!==x)after[0]=Math.fround(next[0]+dx*c-dy*s);
      if(turn||next[1]!==y)after[1]=Math.fround(next[1]+dx*s+dy*c);
      if(next[2]!==z)after[2]=Math.fround(pose[2]+(next[2]-z));
      if(turn)after[3]=Math.fround((pose[3]+turn)%(Math.PI*2));
    }
    if(after.slice(0,4).some((v,k)=>!Number.isFinite(v)||Math.abs(v)>(k===3?Math.fround(Math.PI*4):32768)))
      throw Error('This move puts a selected object outside the map limits. Choose a smaller move.');
    return {index,after};
  });
}
// Copy only records with the same set of editable slots. Names, folder links
// and fields the reader could not resolve stay attached to their own record.
export function loadoutRows(fields: readonly {label:string}[]) {
  const rows = new Map<string,Map<string,number>>();
  fields.forEach(({label},i)=>{
    const split=label.lastIndexOf(' · ');
    if(split<0 || !/^Profile \d+ · /.test(label))return;
    const name=label.slice(0,split);
    const row=rows.get(name)??new Map<string,number>();
    row.set(label.slice(split+3),i);
    rows.set(name,row);
  });
  return rows;
}
function matchingLoadouts(rows:ReturnType<typeof loadoutRows>,from:string,to:string) {
  const a=rows.get(from),b=rows.get(to);
  return a&&b&&a.size===b.size&&[...a.keys()].every(key=>b.has(key));
}
export function copyLoadout(rows:ReturnType<typeof loadoutRows>, values:number[], from:string, to:string) {
  if(!matchingLoadouts(rows,from,to))return;
  return applyProfileFields(rows,values,from,[to],[...rows.get(from)!.keys()]);
}

const profileParts={
  'Primary weapon and ammo':['Primary weapon','Primary loaded','Primary total'],
  'Secondary weapon and ammo':['Secondary weapon','Secondary loaded','Secondary total'],
  'Health and shields':['Health damage','Shield damage'],
  'Grenades':['Frag grenades','Plasma grenades','Spike grenades','Firebomb grenades'],
};
type ProfileRows=ReturnType<typeof loadoutRows>;
export function applyProfileFields(rows:ProfileRows, values:number[], from:string, targets:string[], fields:string[]){
  const source=rows.get(from);
  if(!source||!targets.length||!fields.length)return;
  const next=values.slice();
  for(const name of targets){
    const target=rows.get(name);
    if(!target||name===from)return;
    for(const field of fields){
      const i=source.get(field),j=target.get(field);
      if(i===undefined||j===undefined||!Number.isFinite(values[i])||j>=values.length)return;
      next[j]=values[i];
    }
  }
  return next;
}
function ProfileBatch({rows,values,from,apply,pending}:{
  rows:ProfileRows;values:number[];from:string;apply:(next:number[])=>void;pending:boolean;
}){
  const [parts,setParts]=useState<string[]>([]);
  const [targets,setTargets]=useState<string[]>([]);
  const source=rows.get(from)!;
  const groups=Object.entries(profileParts).map(([name,keys])=>({
    name,keys:name==='Grenades'?keys.filter(k=>source.has(k)):keys,
  })).filter(g=>g.keys.length&&g.keys.every(k=>source.has(k)));
  const fields=groups.filter(g=>parts.includes(g.name)).flatMap(g=>g.keys);
  const others=[...rows.keys()].filter(name=>name!==from);
  const eligible=others.filter(name=>fields.length&&fields.every(k=>rows.get(name)!.has(k)));
  const next=applyProfileFields(rows,values,from,targets,fields);
  const toggle=(list:string[],name:string)=>list.includes(name)?list.filter(x=>x!==name):[...list,name];
  if(!groups.length)return null;
  return <details>
    <summary>Apply settings to other profiles</summary>
    <fieldset disabled={pending} style={{minWidth:0,display:'grid',gap:4}}>
      <legend>What to copy</legend>
      {groups.map(({name})=><label key={name}>
        <input type="checkbox" checked={parts.includes(name)} onChange={()=>{
          setParts(toggle(parts,name));setTargets([]);
        }}/>{name}
      </label>)}
      {fields.length>0&&<>
        <button type="button" disabled={!eligible.length} onClick={()=>setTargets(targets.length===eligible.length?[]:eligible)}>
          {targets.length&&targets.length===eligible.length?'Clear selection':'Select all matching profiles'}
        </button>
        <div style={{display:'grid',maxHeight:'12rem',overflowY:'auto'}}>
          {others.map(name=><label key={name}>
            <input type="checkbox" aria-label={'Apply to '+name} checked={targets.includes(name)}
              disabled={!eligible.includes(name)} onChange={()=>setTargets(toggle(targets,name))}/>
            {name}{!eligible.includes(name)&&' (missing fields)'}
          </label>)}
        </div>
        <button type="button" disabled={!next?.some((v,i)=>v!==values[i])} onClick={()=>{if(next)apply(next)}}>
          Apply to {targets.length} {targets.length===1?'profile':'profiles'}
        </button>
      </>}
    </fieldset>
  </details>;
}

export function resizeGroup(objects:readonly Pick<Item,'pose'|'ai'>[],edits:Map<number,number[]>,indices:number[],factor:number,ark:boolean):Edit[]{
  if(!Number.isFinite(factor)||factor<=0)throw Error('Enter a positive multiplier, such as 0.5 or 2.');
  const current=(i:number)=>edits.get(i)??objects[i].pose;
  const pivot=current(indices[0]);
  if(factor===1)return [];
  return indices.map(index=>{
    const after=current(index).slice();
    if(objects[index].ai||after.length<8)throw Error('Select only objects with a Size control.');
    for(let axis=0;axis<3;axis++){
      // Save replies serialize f32s as short decimals. Recover the native
      // endpoints before interpolation, especially at a half-way tie.
      const origin=Math.fround(pivot[axis]);
      const value=Math.fround(origin+(Math.fround(after[axis])-origin)*factor);
      if(!Number.isFinite(value)||Math.abs(value)>32768)
        throw Error('An object would leave the map. Choose a closer pivot or a smaller multiplier.');
      after[axis]=value;
    }
    const size=Math.fround(Math.fround(after[7]||1)*factor);
    if(!Number.isFinite(size)||size<2**-126)throw Error('This would create an invalid object size. Try a multiplier closer to 1.');
    if(ark&&(size<=Math.fround(0.01)||size>=100))
      throw Error('Ark needs every resulting size above 0.01 and below 100. Adjust the multiplier or resize individual objects.');
    after[7]=size;
    return {index,after};
  });
}
// Tag edits and placements share one chronological undo stack.
const tagKey = (i: number) => -1 - i;
const tagKinds: Record<string, string> = {
  scen: 'Scenery',
  hlmt: 'Model definitions',
  mode: 'Render models',
  coll: 'Collision models',
  shad: 'Shaders',
  stem: 'Shader templates',
  bitm: 'Bitmaps',
  ligh: 'Lights',
  proj: 'Projectiles',
  weap: 'Weapons',
  bipd: 'Characters',
  vehi: 'Vehicles',
  itmc: 'Pickup collections',
  vehc: 'Vehicle collections',
  'sky ': 'Skies',
  'fog ': 'Fog',
};
export function markerGroup(label:string) {
  const path=label.toLowerCase().replaceAll('/','\\');
  if(!path.includes('\\multi\\'))return '';
  if(/\\spawning\\respawn_point|_initial_spawn_point/.test(path))return 'Player spawns';
  if(path.includes('teleporter'))return 'Teleporters';
  if(path.includes('respawn_zone'))return 'Respawn zones';
  return /\\multi\\(ctf|assault|oddball|koth|territories|vip|juggernaut|infection)\\/.test(path)
    ? 'Multiplayer objectives' : '';
}
const axes = ['X', 'Y', 'Z', 'Yaw', 'Pitch', 'Roll'];

export default function EditionMaps() {
  const [installed, setInstalled] = useState<[string, string[]][]>([]);
  const [discoveryError, setDiscoveryError] = useState(false);
  const request = useRef(0);
  const [profiles,setProfiles]=useState<RuntimeRegistration[]>([]);
  const [selectedRuntime,setSelectedRuntime]=useState('');
  const [sourceOpen,setSourceOpen]=useState(false);
  function showMaps() {
    setSourceOpen(true);
    dialog.current?.showModal();
    const id = ++request.current;
    setProfiles([]);
    setSelectedRuntime('');
    void call<RuntimeRegistration[]>('list_runtime_registrations').then(rows=>{
      if(id===request.current)setProfiles(rows.filter(r=>r.runtimeId==='openCe'&&r.reviewedCompanion));
    }).catch(()=>{ /* The native action reports missing registrations. */ });
    setDiscoveryError(false);
    setInstalled([]);
    void call<[string, string[]][]>('edition_installed_maps').then(
      rows => { if (id === request.current) setInstalled(rows); },
      () => { if (id === request.current) setDiscoveryError(true); }
    );
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [map, setMap] = useState<Layout>();
  const [directory, setDirectory] = useState<Directory>();
  const [inspectSlot,setInspectSlot]=useState<TagRow>();
  const assemblyPlugins=useRef(new Map<string,File>());
  const gen3 = !!map && gen3Games.has(map.game);
  const halo2=map?.game.startsWith('Halo 2 ·');
  const slayer=(map?.game==='Halo 2 · MCC' && /^scenarios\\multi\\([a-z0-9_]+)\\\1$/i.test(map.scenario)) ||
    map?.game==='Halo 3 · MCC' && /^levels\\multi\\([a-z0-9_]+)\\\1$/i.test(map.scenario);
  const [localVariant,setLocalVariant]=useState('slayer');
  const teamModes=slayer && map?.game==='Halo 3 · MCC';
  const localMode=teamModes ? localVariant : 'slayer';
  const modeTitle=localMode==='ctf'?'Capture the Flag':localMode==='team_slayer'?'Team Slayer':'Slayer';
  const campaign=(map?.game === 'Halo 2 · MCC' && /^scenarios\\solo\\/i.test(map.scenario)) ||
    (map?.game === 'Halo 3 · MCC' && /^levels\\solo\\/i.test(map.scenario)) ||
    (map?.game === 'Halo 3: ODST · MCC' && /^levels\\atlas\\/i.test(map.scenario));
  const choices=halo2?profiles.filter(r=>{
    const caps=r.reviewedCompanion?.capabilities;
    return caps?.process_entrypoints.includes('--halo2-check-map') &&
      caps.game_runtimes?.some(g=>g.id==='halo2'&&g.support==='inspection_only'&&g.check_map==='--halo2-check-map');
  }):profiles;
  const selected=choices.find(r=>r.id===selectedRuntime)??choices[0];
  const profile=selected?.reviewedCompanion && {
    id:selected.id, executable:selected.executable,
    executableSha256:selected.reviewedCompanion.executableSha256,
    dependencySha256:selected.reviewedCompanion.dependencySha256,
  };
  const [disc, setDisc] = useState<Extract<OpenResult, { members: string[] }>>();
  const [pending, setPending] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [input, setInput] = useState(''),
    [query, setQuery] = useState(''),
    [tags, setTags] = useState(false);
  const [index, select] = useState(0),
    [history, setHistory] = useState<Edit[][]>([]),
    [step, setStep] = useState(0);
  const [libraryCopy, setLibraryCopy] = useState(false);
  const [group,setGroup]=useState<number[]>([]);
  const members=useMemo(()=>new Set(group),[group]);
  const [armed, setArmed] = useState(false);
  const [page, setPage] = useState(0);
  const [tagIndex, setTagIndex] = useState(-1);
  const [trail, setTrail] = useState<{ index: number; filter: string; search: string; page: number }[]>([]);
  function selectTag(i: number) {
    setTrail([]);
    setTagIndex(i);
  }
  function followTag(i: number) {
    setTrail([...trail, { index: tagIndex, filter: tagClass, search: query, page }]);
    setTagIndex(i);
    setQuery('');
    setTagClass('');
    setPage(Math.floor(i / 60));
    setError('');
  }
  const [tagClass, setTagClass] = useState('');
  const rigidModels = useMemo(() => new Set(map?.rigid_models), [map]);
  const external = useMemo(() => new Set(map?.external), [map]);
  const types = useMemo(
    () => [...new Set(map?.tags.map(label=>label.slice(0,4)))].sort(),
    [map],
  );
  const edits = useMemo(() => {
    const changed = new Map<number, number[]>();
    for (const batch of history.slice(0, step)) for (const { index, after } of batch) changed.set(index, after);
    for (const [i, pose] of changed)
      if (
        pose.every(
          (v, j) => v === (i < 0 ? map?.definitions[tagKey(i)]?.[j]?.value : map?.objects[i].pose[j]),
        )
      )
        changed.delete(i);
    return changed;
  }, [map, history, step]);
  const item = map?.objects[index],
    pose = edits.get(index) ?? item?.pose;
  const scenery=item?.kind==='Scenery'&&pose?.length===7?map?.scenery_tags?.[pose[6]]:undefined;
  const owner=map&&scenery!==undefined?linkedTag(map,scenery,'Model'):null;
  const renderModel=map&&owner!==null?linkedTag(map,owner,'Render model'):null;
  const fields = map?.definitions[tagIndex];
  const [profileChoice, setProfileChoice] = useState('');
  const loadouts = useMemo(()=>loadoutRows(fields??[]),[fields]);
  const loadoutNames = [...loadouts.keys()];
  const shownProfile = loadoutNames.includes(profileChoice) ? profileChoice : loadoutNames[0];
  const profileIndex = useMemo(()=>map && (map.game==='Halo 2 · MCC'||gen3Games.has(map.game))
    ?map.tags.findIndex((name,i)=>name.startsWith('scnr · ')&&
        map.definitions[i]?.some(f=>f.label.startsWith('Profile '))): -1,[map]);
  const paletteIndex=useMemo(()=>map?.tags.findIndex((name,i)=>name.startsWith('scnr · ')&&
    map.definitions[i]?.some(f=>f.label.startsWith('Palette · ')))??-1,[map]);
  const [paletteChoice,choosePalette]=useState('');
  const paletteRows=useMemo(()=>fields?.flatMap((field,i)=>field.label.startsWith('Palette · ')?[i]:[])??[],[fields]);
  const activePalette=paletteRows.find(i=>fields?.[i].label===paletteChoice)??paletteRows[0];
  const values = edits.get(tagKey(tagIndex)) ?? fields?.map((f) => f.value);
  const [category, setCategory] = useState('');
  const [zoom, setZoom] = useState(1);
  const squad = useMemo(()=>map?squadSelection(map.objects,index):[],[map,index]);
  const categories = useMemo(() => [...new Set(map?.objects.map((o) => o.kind))], [map]);
  const labels = useMemo(
    () =>
      map?.objects.map((obj, i) => {
        if (obj.ai) return obj.label;
        const slot = edits.get(i)?.[6];
        if (slot === undefined || slot === obj.pose[6]) return obj.label;
        const name = map.palettes[obj.kind]?.find(([id]) => id === slot)?.[1];
        if(name&&gen3Games.has(map.game))return name+' · '+obj.label.split(' · ').at(-1);
        return name ? obj.label.split(' · ')[0] + ' · ' + name.split(/[\\/]/).pop() : obj.label;
      }) ?? [],
    [map, edits],
  );
  const markerGroups=useMemo(()=>map?.multiplayer?labels.map(markerGroup):[],[map,labels]);
  const matchingStarts=useMemo(()=>{
    if(!map || !item || tags || (item.kind!=='Player starts'&&markerGroups[index]!=='Player spawns'))return [];
    const stem=(s:string)=>s.slice(0,s.lastIndexOf(' · '));
    const role=stem(labels[index]);
    const team=pose?.[9];
    return [index,...map.objects.flatMap((o,i)=>i!==index&&o.kind===item.kind&&stem(labels[i])===role&&
      (edits.get(i)??o.pose)[9]===team?[i]:[])];
  },[map,item,tags,markerGroups,index,labels,pose,edits]);
  const matches = useMemo(() => {
    const names = tags ? map?.tags : labels;
    return (
      names
        ?.map((label, i) => ({ label, i }))
        .filter(
          (o) =>
            (tags
              ? !tagClass ||
                (tagClass === 'rigid-models' ? rigidModels.has(o.i) : tagClass === 'editable' ? !!map?.definitions[o.i] : o.label.slice(0, 4) === tagClass)
              : !category || map?.objects[o.i].kind === category || markerGroups[o.i]===category) &&
            o.label.toLowerCase().includes(query.toLowerCase()),
        ) ?? []
    );
  }, [map, query, tags, category, labels, tagClass, rigidModels,markerGroups]);
  const visible = useMemo(() => (tags ? null : new Set(matches.map((o) => o.i))), [tags, matches]);
  const overview = useMemo(() => {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    map?.objects.forEach(({ pose }, i) => {
      const [x, y] = edits.get(i) ?? pose;
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minY = Math.min(y, minY);
      maxY = Math.max(y, maxY);
    });
    const span = Math.max(maxX - minX, maxY - minY, 1);
    return { x: (maxX + minX) / 2, y: (maxY + minY) / 2, scale: 940 / span };
  }, [map, edits]);
  const frame = zoom > 1 && pose ? { x: pose[0], y: pose[1], scale: overview.scale * zoom } : overview;
  function apply(next: number[]) {
    const current = tags ? values : pose;
    if (!current || pending || next.every((v, i) => v === current[i])) return;
    let batch=[{index:tags?tagKey(tagIndex):index,after:next}];
    if(!tags&&map&&group.length>1&&group[0]===index&&next.slice(0,4).some((v,i)=>v!==current[i])){
      try{batch=transformPlacements(map.objects,edits,group,next)}
      catch(problem){setError(String(problem));return false}
    }
    recordBatch(batch);
  }
  function recordBatch(batch:Edit[]){
    setError('');
    setHistory([...history.slice(0, step),batch]);
    setStep(step + 1);
    setNotice('');
    setArmed(false);
  }
  function returnToEditor(){
    setDirectory(undefined);
    setInspectSlot(undefined);
  }
  async function browseSavedMap(choice?:number){
    if(!map||pending)return;
    setPending(true);
    setError('');
    try {
      const result=await call<OpenResult|null>('edition_map_open',{source:map.source});
      if(!result||!('catalog' in result)||result.catalog.game+' · MCC'!==map.game||
        result.catalog.scenario!==map.scenario||result.source.path!==map.source.path)
        throw Error('The saved map has changed. Your edits remain open.');
      let start:TagRow|undefined;
      if(choice!==undefined){
        const slot=map.native_slots?.[choice-1];
        start=result.catalog.tags.find(row=>row[0]===slot);
        if(!start||start[1]+' · '+start[2]!==map.tags[choice])
          throw Error('This tag no longer matches the saved map. Your edits remain open.');
      }
      setInspectSlot(start);
      setDirectory(result);
    } catch(e){setError(String(e));}
    finally{setPending(false);}
  }
  function usePaletteTag(row:TagRow){
    if(!map||!values||!fields||!inspectSlot||pending)return;
    const choice=paletteTarget(map,row,fields[activePalette]?.reference??null);
    if(choice===null){
      setError('Choose a local tag of the same type that is available in the palette.');
      return;
    }
    const next=values.slice();
    next[activePalette]=choice;
    if(next[activePalette]!==values[activePalette])apply(next);
    setError('');
    returnToEditor();
  }
  function replace(next?: Layout) {
    if(!next||!directory||directory.source.path!==next.source.path){assemblyPlugins.current.clear();kitSessions.delete(assemblyPlugins.current);}
    setInspectSlot(undefined);
    setDirectory(undefined);
    setMap(next);
    setProfileChoice('');
    setGroup([]);
    selectTag(-1);
    setTagClass('');
    setNotice('');
    setError('');
    setZoom(1);
    setCategory('');
    setDisc(undefined);
    select(0);
    setHistory([]);
    setStep(0);
    setQuery('');
    setPage(0);
    setTags(false);
    setArmed(false);
    setInput('');
  }
  async function open(source?: Source, editPlacements = false) {
    const prompt = 'Discard your unsaved edits and open another map?';
    if (pending || (edits.size && !window.confirm(prompt)))
      return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await call<OpenResult | null>('edition_map_open', editPlacements ? { source, editPlacements: true } : { source });
      if (!result) return;
      if (editPlacements && 'map' in result && !result.map.objects.length) {
        setNotice('No editable placements in this map. You can still browse its tags.');
        return;
      }
      if ('catalog' in result) { replace(); setDirectory(result); }
      else if ('map' in result) replace(result.map);
      else {
        replace();
        setDisc(result);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function exportRigidModel() {
    if(!map||pending||tagIndex<0)return;
    const label=map.tags[tagIndex];
    const name='h2_'+(label.split(/[\\/]/).pop()??'model').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,60);
    setPending(true);
    setError('');
    setNotice('Reading the original model…');
    try {
      const section=await call<MccRigidSection>('edition_map_model',{source:map.source,sha:map.sha,index:tagIndex});
      const mesh=mccRigidMesh(section,label);
      const result=exportMeshObj(mesh,name);
      const origin=['# Halo 2 MCC source SHA-256 '+map.sha,
        '# Render model '+section.datum.toString(16)+' · shader '+section.shader.toString(16),
        '# Local coordinates only. Textures, collision and placement are not included.'].join('\n');
      downloadLocalText(name+'.obj',origin+'\n'+result.text);
      setNotice(name+'.obj · '+result.vertices+' vertices · '+result.triangles+' triangles · normals and UVs included.');
    } catch(e) {
      setNotice('');
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function checkMap() {
    if(!map || edits.size || pending || map.source.member)return;
    setPending(true);
    setError('');
    setNotice('Checking the saved scenario and BSPs…');
    try {
      setNotice(await call<string>('edition_map_check',{source:map.source,sha:map.sha,profile}));
    } catch(e) {
      setNotice('');
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function playCampaign(saved: Layout, justSaved = false) {
    const receipt = justSaved ? 'Saved and reopened ' + saved.source.path : '';
    setPending(true);
    setError('');
    setNotice(halo2&&!slayer?'Preparing a temporary Halo 2 player with mission selection unlocked. Close Ark to finish. Your saves are separate.':'Preparing an offline preview. Close Ark to finish. Preview saves are temporary.');
    try {
      const closed = await call<string>('edition_map_play', { halo2:saved.game==='Halo 2 · MCC', source: saved.source, sha: saved.sha, profile, localVariant:localMode });
      setNotice(receipt ? closed + ' ' + receipt : closed);
    } catch (e) {
      setNotice(receipt);
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function save(play = false) {
    if (!map || !edits.size || pending) return;
    setPending(true);
    setError('');
    try {
      const saved = await call<Layout | null>('edition_map_save', {
        source: map.source,
        ...(gen3 ? { gen3: true } : {}),
        libraryCopy,
        sha: map.sha,
        changes: Array.from(edits, ([index, pose]) => ({
          tag: index < 0,
          index: index < 0 ? tagKey(index) : index,
          pose,
        })),
      });
      if (saved) {
        replace(saved);
        if(shownProfile)setProfileChoice(shownProfile);
        if(group.length&&saved.game===map.game&&saved.scenario===map.scenario&&
          saved.objects.length===map.objects.length&&group.every(i=>{
            const actual=saved.objects[i],prior=map.objects[i],expected=edits.get(i)??prior.pose;
            return actual?.kind===prior.kind&&sameFrame(actual,prior)&&actual.pose.length===expected.length&&
              actual.pose.every((v,k)=>Math.fround(v)===Math.fround(expected[k]));
          }))setGroup(group);
        select(index);
        setTags(tags);
        selectTag(tagIndex);
        setNotice('Saved and reopened ' + saved.source.path);
        if (play) await playCampaign(saved, true);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  const choose = (i: number,extend=false) => {
    if(extend&&map&&!canGroupPlacement(map.objects[i])){
      setError(map.objects[i].ai?'This start belongs to multiple squads. End the group to move it separately.':'End group before editing this placement separately.');return;
    }
    setError('');
    if(extend&&map){
      const prior=group.length?group:item&&canGroupPlacement(item)?[index]:[];
      if(prior.length&&!sameFrame(map.objects[prior[0]],map.objects[i])){
        setError('These placements use different coordinate systems. End the group to move this one separately.');
        return;
      }
      const updated=prior.includes(i)?prior.filter(id=>id!==i):[...prior,i];
      setGroup(updated);
      select(updated[0]??i);
    }else{
      setGroup([]);
      select(i);
    }
    setArmed(false);
  };
  const undo = (delta: number) => {
    const batch=history[step + (delta < 0 ? -1 : 0)];
    const edit=batch?.[0];
    if (edit && !pending) {
      if (edit.index < 0) selectTag(tagKey(edit.index));
      else choose(edit.index);
      setGroup(batch.length>1?batch.map(row=>row.index):[]);
      setTags(edit.index < 0);
      setCategory('');
      setQuery('');
      setTagClass('');
      setPage(0);
      setNotice('');
      setError('');
      setStep(step + delta);
    }
  };
  return (
    <>
      <button
        onClick={showMaps}
        title="Inspect loose MCC tags or edit map copies for Halo 2, Stubbs, Halo 3, ODST and Reach"
      >
        <Move size={15} />
        Other Halo games &amp; Stubbs{edits.size ? ' •' : ''}
      </button>
      {createPortal(
        <dialog
          className="edition-map"
          ref={dialog}
          aria-label="Other game maps"
          onClose={()=>setSourceOpen(false)}
          onCancel={(e) => {
            if(directory&&map){e.preventDefault();if(!pending)returnToEditor();return;}
            if (pending || (edits.size && !window.confirm('Close without saving these map changes?')))
              e.preventDefault();
            else replace();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if(directory)return;
            if ((e.ctrlKey || e.metaKey) && e.target instanceof Element && !e.target.closest('input')) {
              if (e.key.toLowerCase() === 'z') {
                e.preventDefault();
                undo(e.shiftKey ? 1 : -1);
              }
              if (e.key.toLowerCase() === 'y') {
                e.preventDefault();
                undo(1);
              }
              if (e.key.toLowerCase() === 's') {
                e.preventDefault();
                void save();
              }
            }
          }}
        >
          <header>
            <strong>{map?.game ?? directory?.catalog.game ?? 'Other game maps'}</strong>
            <button disabled={pending} onClick={() => void open()}>
              <FolderOpen size={15} />
              Open map or Xbox ISO
            </button>
            {installed.length > 0 && (
              <select aria-label="Installed MCC maps" disabled={pending} value="" style={{maxWidth:'100%'}}
                onChange={e => { if (e.target.value) void open({ path:e.target.value, member:null }); }}>
                <option value="">Installed MCC maps…</option>
                {installed.map(([game, paths]) => <optgroup key={game} label={game}>
                  {paths.map(path => <option key={path} value={path}>{path.split(/[\\/]/).pop()}</option>)}
                </optgroup>)}
              </select>
            )}
            {discoveryError && <span role="status">MCC list unavailable. Open a map directly.</span>}
            {map?.source.member && (
              <button disabled={pending} onClick={() => void open({ path: map.source.path, member: null })}>
                Back to disc maps
              </button>
            )}
            {map && !directory && (
              <>
                <button disabled={!step || pending} onClick={() => undo(-1)}>
                  <Undo2 size={14} />
                  Undo
                </button>
                <button disabled={step === history.length || pending} onClick={() => undo(1)}>
                  <Redo2 size={14} />
                  Redo
                </button>
                <select
                  aria-label="Save destination"
                  value={libraryCopy ? 'exports' : 'choose'}
                  onChange={(e) => setLibraryCopy(e.target.value === 'exports')}
                  disabled={pending}
                >
                  <option value="choose">Choose location…</option>
                  <option value="exports">Spark exports folder</option>
                </select>
                <button className="primary" disabled={!edits.size || pending} onClick={() => void save()}>
                  <Save size={14} />
                  Save a copy{edits.size ? ' · ' + edits.size : ''}
                </button>
                {(campaign||slayer||halo2)&&choices.length>1&&
                  <select aria-label="Forerunner installation" value={selected?.id} disabled={pending}
                    style={{maxWidth:'min(22rem,100%)'}} onChange={e=>setSelectedRuntime(e.target.value)}>
                    {choices.map(r=><option key={r.id} value={r.id}>{r.executable}</option>)}
                  </select>}
                {teamModes && <>
                  <select aria-label="Local multiplayer mode" disabled={pending} value={localMode} onChange={e=>setLocalVariant(e.target.value)}>
                    <option value="slayer">Slayer · solo</option>
                    <option value="team_slayer">Team Slayer · split screen</option>
                    <option value="ctf">Capture the Flag · split screen</option>
                  </select>
                  {localMode==='ctf' && <small>Use a map with two flag bases to test team starts.</small>}
                  {localMode==='team_slayer' && <small>Slayer can ignore team start assignments. Use Capture the Flag to test sides.</small>}
                </>}
                {(campaign||slayer) &&
                  <button disabled={pending || !!map.source.member}
                    title="Open an offline copy in Forerunner Ark. Preview saves are discarded when you exit."
                    onClick={() => void (edits.size ? save(true) : playCampaign(map))}>
                    {edits.size ? (slayer ? 'Save a copy & play '+modeTitle : 'Save a copy & play') : slayer ? 'Play local '+modeTitle : 'Play campaign'}
                  </button>}
                {map.game.startsWith('Halo 2 ·')&&<button disabled={pending||!!edits.size||!!map.source.member}
                  title={edits.size||map.source.member?'Save a standalone copy first.':'Inspect the saved scenario and BSPs without starting a game.'}
                  onClick={()=>void checkMap()}>Check with Forerunner</button>}
              </>
            )}
            <button
              style={{ marginLeft: 'auto' }}
              disabled={pending}
              aria-label="Close map editor"
              onClick={() => {
                if (!edits.size || window.confirm('Close without saving these map changes?')) {
                  replace();
                  dialog.current?.close();
                }
              }}
            >
              <X size={15} />
            </button>
          </header>
          {pending && <p role="status">Checking map data…</p>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {directory && <CatalogView key={directory.source.path} source={directory.source} catalog={directory.catalog}
            pending={pending} plugins={assemblyPlugins.current}
            session={map?{map,start:inspectSlot,replacement:inspectSlot?usePaletteTag:undefined}:undefined}
            edit={map?returnToEditor:() => void open(directory.source, true)} />}
          {!map && !disc && !directory && (
            <section>
              {sourceOpen&&<LooseKitBrowser pending={pending}/>}
              <h2>Open an existing map</h2>
              <p>
                Browse tags in MCC Halo 3, ODST and Reach maps. Edit scenery and crates in a copy. Halo 3 and ODST also support vehicles, weapons and equipment.
                Play supported campaigns or test Halo 2 and Halo 3 multiplayer maps offline in Ark.
                Edit placements and shared properties in Halo 2 (Xbox or MCC) and Stubbs (PC) copies.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void open({ path: input.trim().replace(/^"|"$/g, ''), member: null });
                }}
              >
                <input
                  aria-label="Map or Xbox ISO path"
                  placeholder="Or paste the path to a .map or .iso file"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button disabled={!input.trim() || pending}>Open file</button>
              </form>
            </section>
          )}
          {disc && (
            <section className="edition-disc">
              <h2>Choose a map from the disc</h2>
              {disc.members
                .filter((member) => !/^(mainmenu|shared|single_player_shared)\.map$/i.test(member))
                .map((member) => (
                  <button
                    disabled={pending}
                    key={member}
                    onClick={() => void open({ ...disc.source, member })}
                  >
                    {member}
                  </button>
                ))}
            </section>
          )}
          {map && !directory && (
            <>
              <p title={map.source.path}>{map.scenario}</p>
              <div className="edition-columns">
                <section>
                  <header>
                    {gen3 ? (
                      <>
                        {profileIndex>=0 || paletteIndex>=0 ? <button type="button" disabled={pending} onClick={() => {
                          setTags(!tags);
                          setGroup([]);
                          setArmed(false);
                          setPage(0);
                          setQuery('');
                          setTagClass('');
                          selectTag(profileIndex>=0?profileIndex:paletteIndex);
                        }}>{tags ? 'Back to placements' : paletteIndex<0?'Player starting weapons':profileIndex<0?'Scenario palette':'Scenario palette & starting weapons'}</button>
                          : <strong>Placements {map.objects.length}</strong>}
                        <button disabled={pending} onClick={() => void browseSavedMap()}>Browse tags</button>
                      </>
                    ) : ['Placements', 'Tags'].map((title, i) => (
                      <button
                        key={title}
                        aria-pressed={tags === !!i}
                        onClick={() => {
                          setError('');
                          setArmed(false);
                          setGroup([]);
                          setTags(!!i);
                          setPage(0);
                          setQuery('');
                        }}
                      >
                        {title} {i ? map.tags.length : map.objects.length}
                      </button>
                    ))}
                  </header>
                  {tags && (
                    <select
                      aria-label="Tag type"
                      value={tagClass}
                      onChange={(e) => {
                        setTagClass(e.target.value);
                        setQuery('');
                        setPage(0);
                        selectTag(-1);
                      }}
                    >
                      <option value="">All tags</option>
                      <option value="editable">Editable tags ({Object.keys(map.definitions).length})</option>
                      {rigidModels.size>0&&<option value="rigid-models">Rigid models for OBJ export ({rigidModels.size})</option>}
                      {types.map((t) => (
                        <option key={t} value={t}>
                          {tagKinds[t] ?? t}
                        </option>
                      ))}
                    </select>
                  )}
                  {!tags && (
                    <select
                      aria-label="Placement type"
                      value={category}
                      onChange={(e) => {
                        const kind = e.target.value;
                        setCategory(kind);
                        setQuery('');
                        setPage(0);
                        const first = map.objects.findIndex((o,i) => o.kind === kind || markerGroups[i]===kind);
                        if (first >= 0&&!group.length) choose(first);
                      }}
                    >
                      <option value="">All placements</option>
                      {[...categories,...new Set(markerGroups.filter(Boolean))].map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  )}
                  <input
                    placeholder={tags ? 'Search tag paths…' : 'Find a placement…'}
                    aria-label="Search this map"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                    }}
                  />
                  <header>
                    <button disabled={!page} onClick={() => setPage(page - 1)}>
                      Previous
                    </button>
                    {page + 1} / {Math.max(1, Math.ceil(matches.length / 60))}
                    <button disabled={(page + 1) * 60 >= matches.length} onClick={() => setPage(page + 1)}>
                      Next
                    </button>
                  </header>
                  <div key={JSON.stringify([page, query, tags, tagClass, category])} className="edition-list">
                    {!matches.length && <p>No matches</p>}
                    {matches.slice(page * 60, page * 60 + 60).map(({ label, i }) =>
                      tags ? (
                        <button
                          key={i}
                          title={label}
                          aria-pressed={i === tagIndex}
                          onClick={() => {
                            selectTag(i);
                            setError('');
                          }}
                        >
                          <span>
                            {label}
                            {edits.has(tagKey(i)) ? ' •' : ''}
                          </span>
                          <small>{rigidModels.has(i) ? 'OBJ' : map.definitions[i] ? 'Edit' : external.has(i) ? 'External' : 'View'}</small>
                        </button>
                      ) : (
                        <button key={i} aria-pressed={i === index||members.has(i)} onClick={e => choose(i,e.shiftKey||group.length>0)}>
                          {label}
                          {edits.has(i) ? ' •' : ''}
                        </button>
                      ),
                    )}
                  </div>
                </section>
                {tags ? (
                  <section className="edition-fields">
                    {tagIndex < 0 ? (
                      <>
                        <h3>Choose a tag to inspect</h3>
                        {paletteIndex>=0&&<button type="button" onClick={()=>followTag(paletteIndex)}>Scenario palette</button>}
                        {profileIndex>=0&&<button type="button" onClick={()=>followTag(profileIndex)}>Player starting weapons</button>}
                        <p>
                          Filter by Editable tags to change a definition used throughout this map. Choose
                          Placements to change one object.
                        </p>
                      </>
                    ) : (
                      <>
                        {trail.length > 0 && (
                          <button onClick={() => {
                            const last = trail[trail.length - 1];
                            setTrail(trail.slice(0, -1));
                            setTagIndex(last.index);
                            setQuery(last.search);
                            setTagClass(last.filter);
                            setPage(last.page);
                            setError('');
                          }}>← Back to previous tag</button>
                        )}
                        <strong>{map.tags[tagIndex]}</strong>
                        {(map.game==='Halo 2 · MCC'||map.game==='Halo 2 · Xbox')&&!external.has(tagIndex)&&
                          <Halo2References key={map.sha} map={map} index={tagIndex} follow={followTag}/>}
                        {gen3&&tags&&tagIndex===profileIndex&&<small>{slayer?'Local multiplayer uses the first profile. Game rules can override weapons and ammo and cap grenade counts. An empty primary can trigger the default loadout.':'Missions can override starting gear. Ark applies health, shields, frag and plasma counts. Spike and firebomb counts are saved in the map only.'}
                            {map.game==='Halo 3: ODST · MCC'&&' Tayari Plaza can start with the secondary weapon equipped.'}</small>}
                        {!gen3&&profileIndex>=0&&tagIndex===profileIndex&&
                          <small>The first profile sets your starting gear. Missions can apply other profiles later. Total rounds include loaded rounds. The game may cap grenade counts.</small>}
                        {profileIndex>=0&&map.tags[tagIndex]?.startsWith('weap · ')&&<>
                          <button type="button" disabled={pending} onClick={()=>followTag(profileIndex)}>Player starting weapons</button>
                          {!gen3&&<small>The campaign sets starting ammunition separately from magazine size.</small>}
                        </>}
                        {map.game==='Halo 2 · MCC'&&map.tags[tagIndex]?.startsWith('bitm · ')&&!external.has(tagIndex)&&
                          <EditionImage key={map.sha+':'+tagIndex} map={map} index={tagIndex}/>}
                        {rigidModels.has(tagIndex)&&<>
                          <ModelImage key={map.sha+':'+tagIndex} map={map} index={tagIndex}/>
                          <button type="button" disabled={pending} onClick={exportRigidModel}>Export rigid model as OBJ</button>
                          <small>Single-section scenery only. Includes the original shape, normals and UVs. Textures, collision and placement stay in the map.</small>
                        </>}
                        {map.links?.[tagIndex]?.map(({ role, target }, n) =>
                          target === null ? (
                            <small key={n}>{role} · Reference missing or ambiguous</small>
                          ) : (
                            <button key={n} className="edition-link" onClick={() => followTag(target)}>
                              {role}{external.has(target) ? ' · External' : ''} → {map.tags[target]}
                            </button>
                          ),
                        )}
                        {fields?.some(f=>f.label==='Barrel 1 · Initial shots per second')&&
                          <small>Set firing speed under Barrel 1. A single shot can use burst recovery when its initial rate is zero. Ready time is separate.</small>}
                        {fields && values ? (
                          <>
                            {paletteRows.length>0&&<fieldset>
                              <legend>Scenario palette</legend>
                              <small>Replacing a slot changes every placement or encounter using that slot. Save a copy to see the updated references.</small>
                              <label>Slot
                                <select disabled={pending} value={fields[activePalette].label} onChange={e=>choosePalette(e.target.value)}>
                                  {paletteRows.map(i=><option key={i} value={fields[i].label}>
                                    {fields[i].label.slice(10)} · {map.tags[values[i]]?.slice(7)}
                                  </option>)}
                                </select>
                              </label>
                              <label>Use tag{fields[activePalette].label.startsWith('Palette · Variant ') &&
                                ' · '+(tagKinds[fields[activePalette].reference??'']??fields[activePalette].reference)}
                                <select disabled={pending} value={values[activePalette]} onChange={e=>{
                                  const next=values.slice();
                                  next[activePalette]=Number(e.target.value);
                                  apply(next);
                                }}>
                                  {map.tags.map((name,i)=>name.slice(0,4)===fields[activePalette].reference?
                                    <option key={i} value={i}>{name.slice(7)}{external.has(i)?' (shared)':''}</option>:null)}
                                </select>
                              </label>
                              <button type="button" disabled={pending} onClick={()=>gen3?void browseSavedMap(values[activePalette]):followTag(values[activePalette])}>Inspect selected tag</button>
                              <button type="button" disabled={pending||values[activePalette]===fields[activePalette].value}
                                onClick={()=>apply(values.map((v,i)=>i===activePalette?fields[i].value:v))}>Restore slot</button>
                            </fieldset>}
                            {loadoutNames.length ? <>
                              <label>Starting profile
                                <select aria-label="Starting profile" value={shownProfile} disabled={pending} onChange={e=>setProfileChoice(e.target.value)}>
                                  {loadoutNames.map(name=><option key={name}>{name}</option>)}
                                </select>
                              </label>
                              {loadoutNames.length>1&&<label>Copy settings from
                                <select aria-label="Copy settings from" value="" disabled={pending} onChange={e=>{
                                  const next=copyLoadout(loadouts,values,e.target.value,shownProfile);
                                  if(next)apply(next);
                                }}>
                                  <option value="" disabled>Choose a matching profile</option>
                                  {loadoutNames.filter(name=>name!==shownProfile).map(name=>
                                    <option key={name} disabled={!matchingLoadouts(loadouts,name,shownProfile)}>{name}</option>)}
                                </select>
                              </label>}
                              {loadoutNames.length>1&&<ProfileBatch key={map.sha+':'+tagIndex+':'+shownProfile}
                                rows={loadouts} values={values} from={shownProfile} pending={!!pending} apply={apply}/>}
                              {gen3&&<small>Total rounds include loaded rounds. Use −1 for the weapon default.</small>}
                            </> : <p>Changes apply to every use of this tag in the saved copy.</p>}
                            {fields.map((field, j) => {
                              if(field.label.startsWith('Palette · '))return null;
                              if(shownProfile && field.label.slice(0,field.label.lastIndexOf(' · '))!==shownProfile)return null;
                              const vitality=(!!shownProfile||profileIndex===tagIndex)&&/ · (Health|Shield) damage$/.test(field.label);
                              const caption=gen3&&shownProfile?field.label.slice(shownProfile.length+3):field.label;
                              const label=vitality?caption.replace(/ damage$/, ' (%)'):caption;
                              const display=Number((vitality?(1-values[j])*100:values[j]).toPrecision(7));
                              const maximum=vitality?100:field.limit;
                              const update = (n: number) => {
                                setError('');
                                apply(values.map((v, k) => (j === k ? Math.fround(n) : v)));
                              };
                              return (
                                <label key={map.sha + '-' + tagIndex + '-' + j + '-' + step}>
                                  {label}
                                  {shownProfile && label==='Primary weapon' && map.game==='Halo 3: ODST · MCC' &&
                                    /(?:^|\\)sc100$/i.test(map.scenario) && /\\automag$/i.test(map.tags[values[j]]??'') &&
                                    <small role="status">In Tayari Plaza, Ark can skip the Automag and leave you unarmed. Choose the assault rifle as your primary for a tested start.</small>}
                                  {field.reference && tagClass==='itmc' && <small>Ark can use the collection name instead of this weapon. To change one spawn, choose Placements → Pickup.</small>}
                                  {field.reference ? (
                                    <select
                                      aria-label={label}
                                      disabled={pending}
                                      value={values[j]}
                                      onChange={(e) => update(Number(e.target.value))}
                                    >
                                      {gen3&&shownProfile&&<option value={0}>No weapon</option>}
                                      {map.tags.map((name, k) =>
                                        name.slice(0, 4) === field.reference ? (
                                          <option key={k} value={k}>
                                            {name.slice(7)}
                                          </option>
                                        ) : null,
                                      )}
                                    </select>
                                  ) : (
                                    <input
                                      type="number"
                                      disabled={pending}
                                      min={field.minimum_rounds??0}
                                      max={maximum}
                                      step={field.minimum_rounds!==undefined?1:'any'}
                                      defaultValue={display}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') e.currentTarget.blur();
                                      }}
                                      onBlur={(e) => {
                                        const n = e.target.valueAsNumber;
                                        if (!e.target.validity.valid || !Number.isFinite(n)) {
                                          e.target.value = String(display);
                                          setError(
                                            label + (field.minimum_rounds!==undefined?' must be a whole number between ':' must be between ') + e.target.min + ' and ' + maximum + '.',
                                          );
                                          return;
                                        }
                                        if (n !== display) update(vitality?1-n/100:n);
                                      }}
                                    />
                                  )}
                                </label>
                              );
                            })}
                          </>
                        ) : (
                          <p>
                            {external.has(tagIndex)
                              ? 'This map references a definition stored elsewhere. Saving this copy cannot change it.'
                              : 'Spark can show this tag path but has no editable fields for this definition.'}
                          </p>
                        )}
                      </>
                    )}
                  </section>
                ) : (
                  <>
                    <section>
                      <header>
                        <strong>
                          {armed
                            ? 'Click the new position · height stays fixed'
                            : 'Top view · select a point'}
                        </strong>
                        <select
                          aria-label="Top view zoom"
                          value={zoom}
                          onChange={(e) => setZoom(Number(e.target.value))}
                        >
                          <option value={1}>Fit map</option>
                          {[2, 4, 8, 16, 32].map((n) => (
                            <option value={n} key={n}>
                              {n}× selection
                            </option>
                          ))}
                        </select>
                      </header>
                      {item ? (
                        <svg
                          aria-label="Placement map"
                          viewBox="0 0 1000 1000"
                          onClick={(e) => {
                            const inv = e.currentTarget.getScreenCTM()?.inverse();
                            if (!inv || !armed || !pose) return;
                            const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv);
                            if (pt.x < 0 || pt.x > 1000 || pt.y < 0 || pt.y > 1000) return;
                            apply([
                              Math.fround(frame.x + (pt.x - 500) / frame.scale),
                              Math.fround(frame.y + (500 - pt.y) / frame.scale),
                              ...pose.slice(2),
                            ]);
                          }}
                        >
                          {map.objects.map((obj, i) => {
                            if (visible && !visible.has(i)&&!members.has(i)) return null;
                            const [x, y] = edits.get(i) ?? obj.pose;
                            return (
                              <circle
                                key={i}
                                cx={500 + (x - frame.x) * frame.scale}
                                cy={500 - (y - frame.y) * frame.scale}
                                r={i === index ? 16 : 8}
                                fill={i === index ? '#ffd476' : members.has(i)?'#ffac52':edits.has(i) ? '#9dffb8' : '#69cdda'}
                                onClick={e => {
                                  if (!armed) choose(i,e.shiftKey||group.length>0);
                                }}
                              >
                                <title>{labels[i]}</title>
                              </circle>
                            );
                          })}
                          {pose && (
                            <circle
                              pointerEvents="none"
                              cx={500 + (pose[0] - frame.x) * frame.scale}
                              cy={500 - (pose[1] - frame.y) * frame.scale}
                              r="24"
                              stroke="#ffd476"
                              strokeWidth={5}
                              fill="none"
                            />
                          )}
                        </svg>
                      ) : (
                        <p>No supported placements in this map.</p>
                      )}
                    </section>
                    <section>
                      <strong>{labels[index]}</strong>
                      {pose && (
                        <>
                          {item&&canGroupPlacement(item)&&<>
                            <button disabled={pending} aria-pressed={!!group.length}
                              onClick={()=>{setGroup(group.length?[]:[index]);setArmed(false)}}>
                              {group.length?'End group · '+group.length:'Move as group'}
                            </button>
                            {!group.length&&matchingStarts.length>1&&<button disabled={pending}
                              onClick={()=>{setGroup(matchingStarts);setArmed(false);setError('')}}>
                              {item.kind==='Player starts'?'Select matching starts':'Select matching team spawns'} · {matchingStarts.length}
                            </button>}
                            {!group.length&&squad.length>1&&<button disabled={pending}
                              onClick={()=>{setGroup(squad);setArmed(false);setError('')}}>
                              Select squad · {squad.length}
                            </button>}
                            {!!group.length&&<small>Select objects or AI starts to add or remove them. Position and yaw move the group. Equipment changes affect the first start until you copy its loadout.</small>}
                            {group.length>1&&<label>Pivot
                              <select aria-label="Group pivot" value={index} disabled={pending}
                                onChange={event=>{
                                  const pivot=Number(event.target.value);
                                  setGroup([pivot,...group.filter(id=>id!==pivot)]);
                                  select(pivot);setArmed(false);setError('');
                                }}>
                                {group.map(id=><option key={id} value={id}>{id+1} · {labels[id]}</option>)}
                              </select>
                            </label>}
                          </>}
                          {item?.kind==='Player starts'&&<small>Keep the start on solid ground in the same area. Moving it keeps the original player and insertion assignment.</small>}
                          <button disabled={pending} aria-pressed={armed} onClick={() => setArmed(!armed)}>
                            {armed ? 'Cancel move' : 'Move on map'}
                          </button>
                          {item?.ai?.choices.map((choice, k) => {
                            const axis = item.ai!.axes + k;
                            const options = map.palettes[choice.palette];
                            const inherited = choice.default === null ? '' : options[choice.default]?.[1];
                            return (
                              <label key={choice.label} className="edition-ai-choice">
                                {choice.label}
                                <select
                                  disabled={pending}
                                  aria-label={choice.label}
                                  value={pose[axis]}
                                  onChange={(e) =>
                                    apply(pose.map((v, j) => j === axis ? Number(e.target.value) : v))
                                  }
                                >
                                  <option value={-1}>Squad default{inherited ? ' · ' + inherited.split(/[\\/]/).pop() : ''}</option>
                                  {options.map(([id, path]) => (
                                    <option key={id} value={id} title={path}>{path.split(/[\\/]/).pop()} · {path}</option>
                                  ))}
                                </select>
                              </label>
                            );
                          })}
                          {item?.ai && group.length>1 && group[0]===index && item.ai.choices.length>0 &&
                            <button disabled={pending} title="Copy character and weapon choices. Each start keeps its own squad defaults. Undo restores the whole group."
                              onClick={()=>{
                                try{
                                  const batch=copyStartLoadout(map.objects,edits,group);
                                  if(batch.length)recordBatch(batch);
                                  else{setError('');setNotice('These starts already have the same loadout choices.');}
                                }catch(e){setNotice('');setError(String(e));}
                              }}>Copy loadout to {group.length-1} other {group.length===2?'start':'starts'}</button>}
                          {item?.ai && <small>{item.ai.owners > 1 ? 'Shared start. Changes affect all ' + item.ai.owners + ' squads.' : 'Changes apply to this start only. The squad still controls when it appears.'}</small>}
                          {map.multiplayer && pose.length===9+map.multiplayer.length && (
                            <details>
                              <summary>{markerGroups[index]||'Multiplayer'} · team and rules</summary>
                              <small>These settings affect this placement. Game rules and Ark support vary by mode.</small>
                              {map.multiplayer.map((field,j)=>{
                                const value=pose[9+j];
                                const set=(n:number)=>apply(pose.map((v,k)=>k===9+j?Math.fround(n):v));
                                if(field.bits.length)return <details key={field.title}>
                                  <summary>{field.title}</summary>
                                  {field.bits.map((name,bit)=><label key={name}>
                                    <input type="checkbox" disabled={pending} checked={!!(value & (1<<bit))}
                                      onChange={()=>set(value^(1<<bit))}/>{name}
                                  </label>)}
                                </details>;
                                return <label key={index+'-'+step+'-'+field.title}>{field.title}
                                  {field.options.length ? <select disabled={pending} aria-label={field.title}
                                    value={value} onChange={e=>set(Number(e.target.value))}>
                                    {field.options[value]===undefined&&<option value={value} disabled>Original ({value})</option>}
                                    {field.options.map((name,i)=><option key={name} value={i}>{name}</option>)}
                                  </select>:<input type="number" disabled={pending} min={field.min} max={field.max}
                                    step={field.decimal?'any':1} defaultValue={value}
                                    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
                                    onBlur={e=>{
                                      const input=e.currentTarget,n=input.valueAsNumber;
                                      if(n===value)return;
                                      if(!input.validity.valid||!Number.isFinite(n)){
                                        input.value=String(value);
                                        setError(field.title+' must be '+(field.decimal?'a number':'a whole number')+' between '+field.min+' and '+field.max+'.');
                                      }else set(n);
                                    }}/>}
                                </label>;
                              })}
                            </details>
                          )}
                          {gen3 && pose.length >= 9 && item && (
                            <label key={map.sha + '-' + index + '-' + step + '-respawn'}>
                              Multiplayer respawn (seconds)
                              <input type="number" min={0} max={3600} step={1} disabled={pending}
                                defaultValue={Math.max(0,pose[8])}
                                onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
                                onBlur={e=>{
                                  const input=e.currentTarget;
                                  const seconds=input.valueAsNumber;
                                  if(!Number.isInteger(seconds)||seconds<0||seconds>3600){
                                    input.value=String(Math.max(0,pose[8]));
                                    setError('Use whole seconds from 0 to 3600.');
                                    return;
                                  }
                                  setError('');
                                  if(seconds!==Math.max(0,pose[8]))apply([...pose.slice(0,8),seconds,...pose.slice(9)]);
                                }}/>
                              <small>0 uses the game default. Ark applies this timer to power-ups only.</small>
                            </label>
                          )}
                          {gen3 && group.length>1 && group[0]===index && group.every(id=>!map.objects[id].ai&&map.objects[id].pose.length>=8) && (
                            <form key={group.join(',')} onSubmit={e=>{
                                e.preventDefault();
                                if(pending)return;
                                const field=e.currentTarget.elements.namedItem('multiplier') as HTMLInputElement;
                                try{
                                  const batch=resizeGroup(map.objects,edits,group,field.valueAsNumber,map.game!=='Halo: Reach · MCC');
                                  if(batch.length)recordBatch(batch);
                                  else setError('');
                                  field.value='1';
                                }catch(problem){setNotice('');setError(String(problem));}
                              }}>
                              <label>Group multiplier
                                <input name="multiplier" type="number" step="any" defaultValue="1" required disabled={pending}/>
                              </label>
                              <button type="submit" disabled={pending}>Resize group</button>
                              <small>Scale sizes and spacing around the pivot. Use 2 to double or 0.5 to halve.</small>
                            </form>
                          )}
                          {gen3 && pose.length >= 8 && !item?.ai && (
                            <label key={map.sha + '-' + index + '-' + step + '-scale'}>
                              {group.length > 1 ? 'Pivot size ×' : 'Size ×'}
                              <input type="number" step="any" disabled={pending}
                                defaultValue={pose[7] || 1}
                                onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
                                onBlur={e=>{
                                  const input=e.currentTarget;
                                  const size=Math.fround(input.valueAsNumber);
                                  if(!Number.isFinite(size)||size<2**-126){
                                    input.value=String(pose[7] || 1);
                                    setError('Enter a positive size. Use 1 for normal size or 2 for double.');
                                    return;
                                  }
                                  setError('');
                                  if(size!==Math.fround(pose[7] || 1))apply([...pose.slice(0,7),size,...pose.slice(8)]);
                                }}/>
                            </label>
                          )}
                          {gen3 && map.game !== 'Halo: Reach · MCC' && pose.length >= 8 && pose[7] !== 0 &&
                            (pose[7] <= Math.fround(0.01) || pose[7] >= 100) &&
                            <small role="status">Ark uses normal size here. Choose a size above 0.01 and below 100 for preview.</small>}
                          {pose.length >= 7 && item && !item.ai && (
                            <label>
                              {item.kind==='Pickup'?'Collection at this pickup':item.kind==='Vehicle spawn'?'Vehicle at this spawn':'Asset'}
                              <select
                                disabled={pending}
                                aria-label="Asset from this map"
                                value={pose[6]}
                                onChange={(e) => apply([...pose.slice(0, 6), Number(e.target.value), ...pose.slice(7)])}
                              >
                                {map.palettes[item.kind].map(([id, path]) => (
                                  <option key={id} value={id}>
                                    {path}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {owner!==null&&renderModel!==null&&rigidModels.has(renderModel)&&
                            <ModelImage key={map.sha+':'+owner+':'+renderModel} map={map} index={renderModel} owner={owner} pose={pose}/>}
                          {pose.slice(0, item?.ai?.axes ?? 6).map((value, i) => {
                            // Save replies use the shortest round-trip decimal for native floats.
                            // Restore that same precision before formatting, as on a fresh open.
                            const nativeValue = Math.fround(value);
                            const shown = i >= 3 ? (nativeValue * 180) / Math.PI : nativeValue;
                            return (
                              <label key={map.sha + '-' + index + '-' + step + '-' + i}>
                                {axes[i]}
                                {i >= 3 ? ' °' : ''}
                                <input
                                  type="number"
                                  disabled={pending}
                                  step="any"
                                  defaultValue={Number(shown.toFixed(6))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                  }}
                                  onBlur={(e) => {
                                    const n = e.target.valueAsNumber;
                                    if (!Number.isFinite(n) || Math.abs(n) > (i < 3 ? 32768 : 720)) {
                                      setError(
                                        i < 3
                                          ? 'Enter a coordinate between −32768 and 32768.'
                                          : 'Enter an angle between −720° and 720°.',
                                      );
                                      e.target.value = String(Number(shown.toFixed(6)));
                                      return;
                                    }
                                    setError('');
                                    if (n === Number(shown.toFixed(6))) {
                                      e.target.value = String(Number(shown.toFixed(6)));
                                      return;
                                    }
                                    if(apply(
                                      pose.map((v, j) =>
                                        i === j ? Math.fround(i >= 3 ? (n * Math.PI) / 180 : n) : v,
                                      ),
                                    )===false)e.currentTarget.value=String(Number(shown.toFixed(6)));
                                  }}
                                />
                              </label>
                            );
                          })}
                        </>
                      )}
                    </section>
                  </>
                )}
              </div>
              <small>
                {gen3
                  ? 'Move, resize or replace objects from this map. Playtest to check collisions and scripted spawns.'
                  : 'Existing placements and supported local tags only. Save validates the copy’s data. Game loading and collision are unverified.'}
              </small>
            </>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
