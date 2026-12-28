/** Source-local object illumination through the existing verified bitmap
 * reader/cache. No new renderer, writable native source, or disk cache. */
import {useEffect,useMemo,useState} from 'react';
import {nativePreviewResource} from './nativePreviewResources';
import {useTextureResourceScope} from './textureResourceScope';
import {bitmapImageKey,decodeOwnedBitmapBatch,MAX_NATIVE_BATCH_RGBA_BYTES} from './ownedBitmapBatch';
import type {OwnedBitmapBatchResponse,VerifiedBatchImage} from './ownedBitmapBatch';
import type {IncidentRadiositySample,SourceObjectLighting} from './haloLightmap';
import type {Vec3} from './types';
import {nativeDiffuseImageIndex,nativeDiffuseLightMip,sampleNativeLightPixel,sourceObjectLighting,averageSceneryLight,sceneryLightPoints} from './haloLightmap';

interface Placement {id:string;point:Vec3;brighten:boolean;radius?:number}
interface Surface {sample:IncidentRadiositySample;bitmapTagId:number}
type ProbeAt=(point:Vec3)=>Surface|null;
interface Probe extends Surface {
  placement:Placement;
  index?:number;
  level?:number;
  diffuse?:Vec3;
  light?:Vec3;
}
type Request={bitmapTagId:number;imageIndex:number;mipLevel?:number};
type ReadImages=(chunk:Request[])=>Promise<ReadonlyMap<string,VerifiedBatchImage>>;
interface Sampled {
  placement:Placement;
  first:IncidentRadiositySample;
  count:number;
  complete:boolean;
  light:SourceObjectLighting;
}

function unchanged(a:Placement,b:Placement){
  return a.radius===b.radius&&a.brighten===b.brighten&&a.point.every((v,i)=>v===b.point[i]);
}

/** Retain only complete placements within the same immutable surface and resource
 * scope. Failed samples can be retried, and removing a placement releases it. */
export function planObjectLighting(points:readonly Placement[],previous?:ReadonlyMap<string,Sampled>){
  const kept=new Map<string,Sampled>(),lights=new Map<string,SourceObjectLighting>();
  const units:Placement[]=[],scenery:Placement[]=[];
  for(const point of points){
    const prior=previous?.get(point.id);
    if(prior?.complete&&unchanged(prior.placement,point)){
      kept.set(point.id,prior);
      lights.set(point.id,prior.light);
    }else (point.radius===undefined?units:scenery).push(point);
  }
  return {kept,lights,units,scenery};
}

function summarize(placements:ReadonlyMap<string,Sampled>){
  let probed=0,sceneryProbes=0;
  const samples=new Map<string,IncidentRadiositySample>();
  for(const [id,value] of placements){
    samples.set(id,value.first);
    probed+=value.count;
    if(value.placement.radius!==undefined)sceneryProbes+=value.count;
  }
  return {samples,probed,sceneryProbes};
}

/** Limit concurrent samples and decoded bytes, not the number of objects in
 * the map. Each stage consumes its pixels immediately so older pages can leave
 * the cache without losing a partially sampled placement. */
export async function resolveObjectLighting(plan:ReturnType<typeof planObjectLighting>,probeAt:ProbeAt,
  read:ReadImages,live:()=>boolean){
  const placements=new Map(plan.kept),lights=new Map(plan.lights);
  const images=new Map<string,VerifiedBatchImage>();
  let decodedBytes=0,missing=false,reason:string|null=null;
  const samples=new Map<string,IncidentRadiositySample>();
  const incomplete=new Set<Placement>();
  let probed=0,sceneryProbes=0;
  type Task={request:Request;apply:(image:VerifiedBatchImage)=>void};
  async function consume(tasks:Task[]){
    const pending=new Map<string,{request:Request;use:Task['apply'][]}>();
    for(const {request,apply} of tasks){
      const key=bitmapImageKey(request.bitmapTagId,request.imageIndex,request.mipLevel);
      const cached=images.get(key);
      if(cached){apply(cached);continue;}
      const group=pending.get(key);
      if(group)group.use.push(apply);
      else pending.set(key,{request,use:[apply]});
    }
    const unique=[...pending.values()];
    for(let at=0;at<unique.length&&live();at+=8){
      const result=await read(unique.slice(at,at+8).map(item=>item.request));
      if(!live())return;
      for(const [key,image] of result){
        const bytes=image.image?.pixels.byteLength??0;
        if(bytes>MAX_NATIVE_BATCH_RGBA_BYTES)throw Error('Native lighting image exceeds the decoded image budget.');
        while(images.size>=256||decodedBytes+bytes>MAX_NATIVE_BATCH_RGBA_BYTES){
          const oldest=images.keys().next().value!;
          decodedBytes-=images.get(oldest)?.image?.pixels.byteLength??0;
          images.delete(oldest);
        }
        images.set(key,image);
        decodedBytes+=bytes;
        for(const apply of pending.get(key)!.use)apply(image);
      }
    }
  }
  function selectMip(p:Probe,image:VerifiedBatchImage){
    const level=nativeDiffuseLightMip(image.nativeMipmaps,image.mipLevels);
    if(!image.image||level===null)return;
    p.level=level;
    if(level===0)p.diffuse=sampleNativeLightPixel(image.image,p.sample.surfaceUv)??undefined;
  }
  async function sampleGroup(batch:Probe[]){
    const tasks:Task[]=[];
    for(const p of batch){
      tasks.push({request:{bitmapTagId:p.bitmapTagId,imageIndex:0},apply:first=>{
        const index=nativeDiffuseImageIndex(p.sample.shaderPermutation,first.imageCount);
        if(!first.image||index===null)return;
        p.index=index;
        if(index===0)selectMip(p,first);
      }});
      tasks.push({request:{bitmapTagId:p.sample.lightmapBitmapTagId,imageIndex:Number(p.sample.lightmapKey.split(':page')[1])},
        apply:page=>{if(page.image)p.light=sampleNativeLightPixel(page.image,p.sample.lightmapUv)??undefined;}});
    }
    await consume(tasks);
    if(!live())return;
    const permutations:Task[]=[],mips:Task[]=[];
    for(const p of batch)if(p.index!==undefined&&p.index!==0&&p.light){
      permutations.push({request:{bitmapTagId:p.bitmapTagId,imageIndex:p.index},apply:image=>selectMip(p,image)});
    }
    await consume(permutations);
    if(!live())return;
    for(const p of batch)if(p.index!==undefined&&p.level&&p.light){
      mips.push({request:{bitmapTagId:p.bitmapTagId,imageIndex:p.index,mipLevel:p.level},
        apply:image=>{if(image.image)p.diffuse=sampleNativeLightPixel(image.image,p.sample.surfaceUv)??undefined;}});
    }
    await consume(mips);
    if(!live())return;
    const groups=new Map<Placement,SourceObjectLighting[]>();
    for(const p of batch){
      const value=p.diffuse&&p.light&&sourceObjectLighting(p.sample,p.diffuse,p.light,p.placement.brighten);
      if(!value){missing=true;incomplete.add(p.placement);continue;}
      const group=groups.get(p.placement);
      if(group)group.push(value);else groups.set(p.placement,[value]);
    }
    for(const [placement,group] of groups){
      const value=averageSceneryLight(group)!;
      const light=placement.radius===undefined?value:{...value,scenerySamples:group.length};
      lights.set(placement.id,light);
      const first=samples.get(placement.id)!;
      placements.set(placement.id,{placement,light,first,count:group.length,complete:!incomplete.has(placement)});
    }
  }
  try{
    for(const points of [plan.units,plan.scenery]){
      let at=0;
      while(at<points.length&&live()){
        const batch:Probe[]=[],start=performance.now();
        let attempted=0;
        const keys=new Set<string>();
        while(at<points.length){
          const placement=points[at],{id,point,radius}=placement;
          const locations=radius===undefined?[point]:sceneryLightPoints(point,radius);
          // Never split the centre and corners of the same scenery instance.
          if(attempted+locations.length>1024)break;
          at++;attempted+=locations.length;
          for(const location of locations){
            const hit=probeAt(location);
            if(!hit)continue;
            if(!samples.has(id))samples.set(id,hit.sample);
            keys.add(bitmapImageKey(hit.bitmapTagId,0));
            keys.add(bitmapImageKey(hit.sample.lightmapBitmapTagId,Number(hit.sample.lightmapKey.split(':page')[1])));
            batch.push({...hit,placement});
            probed++;
            if(radius!==undefined)sceneryProbes++;
          }
          // Allow for two new pages per point on the next five-point placement.
          if(keys.size>256-10||performance.now()-start>=6)break;
        }
        if(batch.length)await sampleGroup(batch);
        if(at<points.length&&live())await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
    }
  }catch(error){reason=String(error).slice(0,240);}
  const prior=summarize(plan.kept);
  for(const [id,sample] of prior.samples)samples.set(id,sample);
  return {lights,placements,samples,probed:prior.probed+probed,sceneryProbes:prior.sceneryProbes+sceneryProbes,
    reason:reason??(missing?'Some original lightmap or diffuse samples are unavailable.':null)};
}

export function useNativeObjectLighting(projectId:string,sourceSha256:string|undefined,resourceSha256:string|null,
  cacheVersion:number|undefined,points:readonly Placement[],probeAt:ProbeAt|null){
  const resources=useTextureResourceScope(projectId);
  const scope=JSON.stringify([projectId,sourceSha256,resourceSha256,cacheVersion,resources]);
  const supported=!!sourceSha256&&[5,6,7,13,609].includes(cacheVersion??-1);
  type Result=Awaited<ReturnType<typeof resolveObjectLighting>>;
  const [state,setState]=useState<(Result&{scope:string;points:readonly Placement[];probeAt:ProbeAt;milliseconds:number})|null>(null);
  const matching=state?.scope===scope&&state.probeAt===probeAt?state:null;
  const current=matching?.points===points?matching:null;
  const plan=useMemo(()=>current?null:planObjectLighting(points,matching?.placements),[points,matching,current]);
  useEffect(()=>{
    if(!supported||!sourceSha256||!probeAt||!points.length){setState(null);return;}
    if(!plan)return;
    let live=true;
    const started=performance.now();
    const read:ReadImages=async requests=>{
      const response=await nativePreviewResource<OwnedBitmapBatchResponse>('preview_owned_cache_bitmap_batch',
        {projectId,requests},sourceSha256,resources);
      if(!live)return new Map();
      return decodeOwnedBitmapBatch(response,requests.map(r=>({...r,sourceSha256,resourceSha256})));
    };
    void resolveObjectLighting(plan,probeAt,read,()=>live).then(result=>{
      if(live)setState({...result,scope,points,probeAt,milliseconds:performance.now()-started});
    });
    return()=>{live=false;};
  },[scope,projectId,sourceSha256,resourceSha256,resources,supported,points,plan,probeAt]);
  const prior=useMemo(()=>plan?summarize(plan.kept):null,[plan]);
  return {
    lights:current?.lights??(plan?.lights.size?plan.lights:null),
    samples:current?.samples??prior?.samples,
    probed:current?.probed??prior?.probed??0,
    sceneryProbes:current?.sceneryProbes??prior?.sceneryProbes??0,
    pending:supported&&!!probeAt&&points.length>0&&!current,
    reason:current?.reason??(!supported?'This source format has no verified local-lighting sampler.':null),
    milliseconds:current?.milliseconds??null
  };
}
