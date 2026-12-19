import assert from 'node:assert/strict';
import {groupBitmapSlots,bitmapImageKey,uniqueBitmapTargets,decodeOwnedBitmapBatch,MAX_NATIVE_BITMAP_BATCH} from '../src/ownedBitmapBatch.ts';
const sha='a'.repeat(64),resource='b'.repeat(64);
const first={bitmapTagId:42,imageIndex:0},second={bitmapTagId:43,imageIndex:2};
// Two panels of 24 assignments use the same 24 source images.
const slots=Array.from({length:48},(_,i)=>({bitmapTagId:i%24,imageIndex:0,slot:i}));
const grouped=groupBitmapSlots(slots);
const reads=list=>[0,24].reduce((sum,i)=>sum+uniqueBitmapTargets(list.slice(i,i+24),sha,resource).length,0);
assert.equal(reads(slots),48);
assert.equal(reads(grouped),24);
assert.deepEqual(grouped.map(t=>t.slot).sort((a,b)=>a-b),slots.map(t=>t.slot));
const mip={...first,mipLevel:1},face={...first,imageIndex:1};
assert.deepEqual(groupBitmapSlots([first,mip,face,first]),[first,first,mip,face]);
const requests=uniqueBitmapTargets([first,second,first],sha,resource);
assert.equal(requests.length,2);
assert.equal(MAX_NATIVE_BITMAP_BATCH,24);
assert.equal(bitmapImageKey(42,2),'42:2');
assert.throws(()=>bitmapImageKey(2,2048),/key/);
assert.throws(()=>uniqueBitmapTargets(Array.from({length:25},(_,i)=>({bitmapTagId:i,imageIndex:0})),sha),/24/);
const dds=new Uint8Array(128+8),d=new DataView(dds.buffer);
dds.set([68,68,83,32]);d.setUint32(4,124,true);d.setUint32(8,0x81007,true);
d.setUint32(12,4,true);d.setUint32(16,4,true);d.setUint32(20,8,true);
d.setUint32(76,32,true);d.setUint32(80,4,true);dds.set([68,88,84,49],84);
d.setUint32(108,0x1000,true);dds.set([0,0xf8,0,0,0,0,0,0],128);
const image={bitmapTagId:42,imageIndex:0,width:4,height:4,format:'DXT1',sourceSha256:sha,
  ddsBase64:Buffer.from(dds).toString('base64'),sourceKind:'internal-cache'};
const good={sourceSha256:sha,resourceSha256:null,items:[
  {...first,preview:image,error:null},
  {...second,preview:null,error:'Unsupported format'},
]};
let decoded=decodeOwnedBitmapBatch(good,requests);
assert.deepEqual([...decoded.keys()],['42:0','43:2']);
assert.deepEqual([...decoded.get('42:0').image.pixels.slice(0,4)],[255,0,0,255]);
assert.equal(decoded.get('43:2').image,null);
assert.throws(()=>decodeOwnedBitmapBatch({...good,sourceSha256:resource},requests),/SHA-256/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,resourceSha256:resource},uniqueBitmapTargets([first,second],sha)),/resource/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[good.items[1],good.items[0]]},requests),/reordered/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[good.items[0]]},requests),/count/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[{...good.items[0],error:'also failed'},good.items[1]]},requests),/either a preview/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[{...good.items[0],preview:{...image,sourceSha256:resource}},good.items[1]]},requests),/changed/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[{...good.items[0],preview:{...image,width:4096,height:4096}},good.items[1]]},requests),/conflicts/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[{...good.items[0],preview:{...image,ddsBase64:'A'.repeat(23*1024*1024+1)}},good.items[1]]},requests),/Oversized/);
assert.throws(()=>decodeOwnedBitmapBatch(good,[requests[0],requests[0]]),/Duplicate/);
assert.throws(()=>decodeOwnedBitmapBatch({...good,items:[{...good.items[0],preview:{...image,sourceKind:'verified-resource',resourceSha256:resource}},good.items[1]]},uniqueBitmapTargets([first,second],sha)),/resource/);
assert.equal(decodeOwnedBitmapBatch({...good,resourceSha256:resource,items:[{...good.items[0],preview:{...image,sourceKind:'verified-resource',resourceSha256:resource}},good.items[1]]},requests).get('42:0').sourceKind,'verified-resource');
console.log('PASS: pinned native bitmap batch protocol, bounded memory, exact order, per-image refusals, stale/hijacked resource protection');

const levels=uniqueBitmapTargets([first,{...first,mipLevel:1},first],sha);
assert.equal(levels.length,2);assert.equal(bitmapImageKey(42,0,1),'42:0:mip1');
assert.throws(()=>bitmapImageKey(42,0,17),/key/);
const mipBatch={sourceSha256:sha,items:[{...first,preview:image,error:null},
  {...first,mipLevel:1,preview:{...image,mipLevel:1,mipLevels:2},error:null}]};
const mipResult=decodeOwnedBitmapBatch(mipBatch,levels);
assert.deepEqual([...mipResult.keys()],['42:0','42:0:mip1']);
assert.throws(()=>decodeOwnedBitmapBatch({...mipBatch,items:[mipBatch.items[0],{...mipBatch.items[1],mipLevel:0}]},levels),/reordered/);
assert.throws(()=>decodeOwnedBitmapBatch({...mipBatch,items:[mipBatch.items[0],{...mipBatch.items[1],preview:image}]},levels),/authored mip/);
console.log('PASS: bounded authored-mip batch keys, order and provenance');
