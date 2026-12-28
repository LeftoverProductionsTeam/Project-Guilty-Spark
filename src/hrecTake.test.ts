import {expect,it} from 'vitest';
import {DEFAULT_MACHINIMA,encodeCameraTake,parseCameraTake,sampleCamera} from './machinima';
import {gzipSync} from 'node:zlib';
import {hrecCameraShots,matchesRecordedMap,readHrecTake,trimHrecCameraTrack} from './hrecTake';

const u32=(value:number)=>[value&255,value>>>8&255,value>>>16&255,value>>>24];
const record=(kind:number,bytes:number[])=>[kind,...u32(bytes.length),...bytes];

function recording(family=1,hash=0xab,duplicate=false){
  const map=[...'timberland'].map(ch=>ch.charCodeAt(0));
  const header=record(1,[...u32(0),60,0,0,map.length,...map,0]);
  const identity=record(16,[family,0,...Array.from({length:32},()=>hash)]);
  const frame=(tick:number,player:number,x:number,flags:number)=>{
    const bytes=new Uint8Array(26),view=new DataView(bytes.buffer);
    bytes[0]=player;bytes[1]=flags;bytes[20]=255;
    view.setFloat32(2,x,true);view.setInt16(14,1600,true);
    return record(4,[...u32(tick),1,...bytes]);
  };
  const block=[...header,...identity,...(duplicate?identity:[]),...frame(0,0,3,0),...frame(15,0,4,8),...frame(75,0,50,0),...frame(90,0,51,0)];
  return Uint8Array.from([72,82,69,67,...u32(2),82,...u32(block.length),...u32(block.length),...block]).buffer;
}

it('uses exact map identity, ticks and live camera poses without bridging player gaps',async()=>{
  const source=await readHrecTake(recording());
  expect(source.mapFamily).toBe(1);
  expect(source.mapHash).toBe('ab'.repeat(32));
  expect(source.mapName).toBe('timberland');
  expect(source.tracks.map(({player,start,end})=>[player,start,end])).toEqual([[0,0,15],[0,75,90]]);
  const shots=hrecCameraShots(source,0,'Arrival');
  expect(shots[0]).toMatchObject({name:'Arrival · 1',cameraPosition:[3,0,1.6],lookAt:[4,0,1.6],fov:70,durationMs:250,easing:'cut'});
  expect(shots[1]).toMatchObject({fov:30});
});
it('uses map sharing for classic files and SHA-256 for MCC, even when names match',async()=>{
  const map={version:609,name:'Timberland',sha256:'ab'.repeat(32)};
  const unexpected=async():Promise<string>=>{throw Error('unexpected map read');};
  for(const [family,version] of [5,609,7,7,5].entries()){
    const take=await readHrecTake(recording(family));
    expect(await matchesRecordedMap(take,{...map,version},async()=>map.sha256)).toBe(true);
    expect(await matchesRecordedMap(take,{...map,version},async()=>'cd'.repeat(32))).toBe(false);
    expect(await matchesRecordedMap(take,{...map,version:13},unexpected)).toBe(false);
  }
  const mcc=await readHrecTake(recording(5));
  expect(await matchesRecordedMap(mcc,{...map,version:13},unexpected)).toBe(true);
  expect(await matchesRecordedMap(mcc,{...map,version:13,sha256:'cd'.repeat(32)},unexpected)).toBe(false);
  const unnamed=await readHrecTake(recording(1,0));
  expect(await matchesRecordedMap(unnamed,map,unexpected)).toBe(true);
  expect(await matchesRecordedMap(unnamed,{...map,name:'other'},unexpected)).toBe(false);
  await expect(readHrecTake(recording(6))).rejects.toThrow(/family/);
  await expect(readHrecTake(recording(1,0xab,true))).rejects.toThrow(/repeated map/);
});
it('refuses a partial recording block without adopting any camera keys',async()=>{
  await expect(readHrecTake(recording().slice(0,-1))).rejects.toThrow('block size');
});

it('uses the same camera data in gzip blocks and refuses misdeclared expansion',async()=>{
  const original=new Uint8Array(recording());
  const payload=original.subarray(17),compressed=gzipSync(payload);
  const gzip=Uint8Array.from([...original.subarray(0,8),71,...u32(payload.length),...u32(compressed.length),...compressed]);
  expect(await readHrecTake(gzip.buffer)).toEqual(await readHrecTake(original.buffer));
  new DataView(gzip.buffer).setUint32(9,payload.length-1,true);
  await expect(readHrecTake(gzip.buffer)).rejects.toThrow('decompressed recording exceeds the import limit');
});

it('imports the detached operator lens and roll with explicit cuts and gaps',async()=>{
  const map=[..."mcc_maps\\fonzie's zombie apocalypse"].map(ch=>ch.charCodeAt(0));
  const header=record(1,[...u32(0),60,0,0,map.length,...map,0]);
  const frame=(tick:number,x:number,forward:number[]=[1,0,0],up:number[]=[0,0.5,Math.sqrt(3)/2])=>{
    const bytes=new Uint8Array(44), view=new DataView(bytes.buffer);
    view.setUint32(0,tick,true);
    [x,1,2,...forward,...up,Math.PI/3].forEach((value,index)=>view.setFloat32(4+index*4,value,true));
    return record(20,[...bytes]);
  };
  const file=(payload:number[])=>Uint8Array.from([
    72,82,69,67,...u32(2),82,...u32(payload.length),...u32(payload.length),...payload,
  ]).buffer;
  const source=await readHrecTake(file([
    ...header,...frame(10,3),...frame(25,4),...record(20,u32(37)),
    ...frame(43,5,[0,0,1],[0,1,0]),...frame(95,6),
  ]));
  expect(source.mapName).toBe("fonzie's zombie apocalypse");
  expect(source.tracks.map(({player,start,end})=>[player,start,end])).toEqual([
    [null,10,37],[null,43,43],[null,95,95],
  ]);
  const shots=hrecCameraShots(source,0,'Operator');
  expect(shots[0]).toMatchObject({cameraPosition:[3,1,2],lookAt:[4,1,2],durationMs:250,easing:'linear'});
  expect(shots[0].fov).toBeCloseTo(60,4);
  expect(shots[0].roll).toBeCloseTo(30,4);
  expect(shots[1].durationMs).toBe(200);
  const still=hrecCameraShots(source,1,'Hold',1);
  expect(still).toHaveLength(1);
  expect(still[0].lookAt).toEqual([5,1,3]);
  await expect(readHrecTake(file([...header,...frame(10,3),...frame(9,4)]))).rejects.toThrow('out of order');
  await expect(readHrecTake(file([...header,...frame(10,3,[1,0,0],[1,0,0])]))).rejects.toThrow('invalid operator camera pose');
});

it('preserves both sides of native BSP transitions across blocks, trimming and key reduction',async()=>{
  const header=record(1,[...u32(0),30,0,0,1,97,0]);
  const pose=(tick:number,x=tick)=>{
    const view=new DataView(new ArrayBuffer(44));
    view.setUint32(0,tick,true);
    [x,1,2,1,0,0,0,0,1,Math.PI/3].forEach((v,i)=>view.setFloat32(4+i*4,v,true));
    return record(20,[...new Uint8Array(view.buffer)]);
  };
  const region=(tick:number,bsp:number)=>record(21,[...u32(tick),bsp,0]);
  const block=(bytes:number[])=>[82,...u32(bytes.length),...u32(bytes.length),...bytes];
  const file=(tail:number[])=>Uint8Array.from([72,82,69,67,...u32(2),
    ...block([...header,...pose(1),...region(1,0),...pose(2)]),...block(tail)]).buffer;
  const source=await readHrecTake(file([...region(2,0),...pose(3),...region(3,12),
    ...pose(4),...region(4,12),...pose(5),...region(5,12),...pose(6),...region(6,12)]));
  expect(hrecCameraShots(source,0,'Crossing',4).map(key=>[key.cameraPosition[0],key.easing]))
    .toEqual([[1,'linear'],[2,'cut'],[3,'linear'],[6,'linear']]);
  expect(()=>hrecCameraShots(source,0,'Crossing',3)).toThrow('cannot preserve all camera cuts');
  expect(hrecCameraShots(trimHrecCameraTrack(source,0,2,3),0,'Boundary',2)[0].easing).toBe('cut');
  const timed=await readHrecTake(file([...region(2,0),...pose(10,3),...region(10,0),
    ...pose(11,4),...region(11,12),...pose(20,5),...region(20,12)]));
  const keys=hrecCameraShots(timed,0,'Timed crossing',4);
  expect(keys.slice(0,2).map(key=>key.durationMs)).toEqual([233,100]);
  expect(keys[2].durationMs).toBe(300);
  const reopened=parseCameraTake(encodeCameraTake(keys,DEFAULT_MACHINIMA)).shots;
  expect([333,332,333].map(t=>sampleCamera(reopened,t)?.pose.position[0])).toEqual([4,3,4]);
  for(const invalid of [region(3,0),[...region(2,0),...region(2,1)],region(2,16),
    record(21,u32(2)),[...record(20,u32(3)),...region(3,0)]])
    await expect(readHrecTake(file(invalid))).rejects.toThrow('camera BSP');
});

it('reserves a short zoom cut when thinning and can trim into the key budget', () => {
  const track = {player:0,start:0,end:600,samples:Array.from({length:61},(_,index) => ({
    tick:index*10,eye:[index,0,1] as [number,number,number],yaw:0,pitch:0,zoom:index===19,
  }))};
  const source={rate:60,mapName:'timberland',mapHash:'',tracks:[track]};
  expect(() => hrecCameraShots(source,0,'Lens',4)).toThrow('cannot preserve all lens cuts');
  const trimmed=trimHrecCameraTrack(source,0,180,200);
  expect(hrecCameraShots(trimmed,0,'Lens',4).map(row => [row.cameraPosition[0],row.fov,row.easing]))
    .toEqual([[18,70,'cut'],[19,30,'cut'],[20,70,'linear']]);
  expect(() => trimHrecCameraTrack(source,0,181,189)).toThrow('no recorded camera samples');
  expect(source.tracks[0].samples).toHaveLength(61);
});
