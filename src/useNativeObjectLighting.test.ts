import {describe,expect,it} from 'vitest';
import {planObjectLighting,resolveObjectLighting} from './useNativeObjectLighting';
import {bitmapImageKey} from './ownedBitmapBatch';
import type {VerifiedBatchImage} from './ownedBitmapBatch';
import type {Vec3} from './types';
import type {IncidentRadiositySample} from './haloLightmap';

function placement(n:number,radius?:number){
  return {id:String(n),point:[n,0,1] as Vec3,brighten:false,radius};
}

function floor(point:Vec3,bitmapTagId=7,shaderPermutation=0){
  const sample:IncidentRadiositySample={triangle:0,bspIndex:0,shaderTagId:9,shaderPermutation,
    lightmapKey:'bsp0:page3',lightmapBitmapTagId:8,point,barycentric:[0,0,1],surfaceNormal:[0,0,1],
    surfaceUv:[.5,.5],lightmapUv:[.5,.5],direction:[.6,0,.8],incident:[.3,0,.4],accuracy:.5};
  return {sample,bitmapTagId};
}

function fixture(refused?:number){
  const requests:string[]=[],sizes:number[]=[];
  const read:Parameters<typeof resolveObjectLighting>[2]=async chunk=>{
    sizes.push(chunk.length);
    const images=new Map<string,VerifiedBatchImage>();
    for(const entry of chunk){
      const {bitmapTagId:id,imageIndex,mipLevel=0}=entry,key=bitmapImageKey(id,imageIndex,mipLevel);
      requests.push(key);
      const value=id===8?96:imageIndex===1&&mipLevel===2?232:155;
      images.set(key,{...entry,sourceKind:'internal-cache',imageCount:2,nativeMipmaps:imageIndex===1?3:0,mipLevels:imageIndex===1?4:1,
        error:id===refused?'Unavailable':null,image:id===refused?null:
          {width:1,height:1,format:'BGRA8',pixels:new Uint8Array([value,value,value,255])}});
    }
    return images;
  };
  return {read,sizes,requests};
}
const live=()=>true;

describe('source object lighting across dense scenes',()=>{
  it('lights units and scenery beyond one batch, keeping all five sample points and a single read per image',async()=>{
    const {read,requests}=fixture();
    const points=Array.from({length:1300},(_,i)=>placement(i,i<1025?undefined:.5));
    const result=await resolveObjectLighting(planObjectLighting(points),floor,read,live);
    expect(result.reason).toBeNull();
    expect(result.lights.size).toBe(1300);
    expect(result.sceneryProbes).toBe(275*5);
    expect(result.probed).toBe(2400);
    expect(result.lights.get('1299')?.scenerySamples).toBe(5);
    expect(requests).toEqual(['7:0','8:3']);
  });
  it('reuses stable placements and recomputes only changes, including removal, radius and brightness',async()=>{
    const {read}=fixture();
    const old=await resolveObjectLighting(planObjectLighting([placement(1),placement(2,1),placement(3),placement(4)]),floor,read,live);
    const plan=planObjectLighting([placement(1),placement(2,2),{...placement(3),brighten:true}],old.placements);
    expect([...plan.lights.keys()]).toEqual(['1']);
    expect(plan.lights.get('1')).toBe(old.lights.get('1'));
    const hits:number[]=[];
    const changed=await resolveObjectLighting(plan,point=>{hits.push(point[0]);return floor(point);},read,live);
    expect(hits).toHaveLength(6);
    expect(changed.lights.size).toBe(3);
    const moved={...placement(2,2),point:[45,2,7] as Vec3};
    expect(planObjectLighting([moved],changed.placements).scenery).toEqual([moved]);
    expect(planObjectLighting([placement(2)],changed.placements).units).toHaveLength(1);
  });
  it('streams a large set of distinct images without changing permutation or mip',async()=>{
    const {read,requests,sizes}=fixture();
    const points=Array.from({length:300},(_,i)=>placement(i));
    const state=await resolveObjectLighting(planObjectLighting(points),p=>floor(p,100+p[0],1),read,live);
    expect(state.lights.size).toBe(300);
    expect(state.reason).toBeNull();
    expect(Math.max(...sizes)).toBeLessThanOrEqual(8);
    expect(requests).toContain('399:1:mip2');
    expect(state.lights.get('0')?.ambient).toEqual(state.lights.get('299')?.ambient);
  });
  it('keeps partial scenery visible and retries a missing image instead of retaining incomplete results',async()=>{
    const partial=fixture(9);
    const points=[placement(0,1)];
    const sample=(p:Vec3)=>floor(p,p[0]>0?9:7);
    const state=await resolveObjectLighting(planObjectLighting(points),sample,partial.read,live);
    expect(state.lights.get('0')?.scenerySamples).toBe(3);
    expect(state.reason).toMatch(/unavailable/);
    const resumed=await resolveObjectLighting(planObjectLighting(points,state.placements),sample,fixture().read,live);
    expect(resumed.lights.get('0')?.scenerySamples).toBe(5);
    expect(resumed.reason).toBeNull();
  });
  it('stops on scope cancellation even with a pending permutation',async()=>{
    const {requests,read}=fixture();
    let active=true;
    const state=await resolveObjectLighting(planObjectLighting([placement(1)]),p=>floor(p,7,1),async chunk=>{
      active=false;
      return read(chunk);
    },()=>active);
    expect(requests).toEqual(['7:0','8:3']);
    expect(state.lights.size).toBe(0);
  });
});
