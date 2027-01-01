import { describe, expect, it, vi } from 'vitest';
import type { call } from './api';
import { createSoundAuditionBus } from './soundAuditionBus';
const hash='a'.repeat(64),track={projectId:'source',tagId:42,sourceHash:hash};
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};};
function fixture(){
  const sources:any[]=[],gains:any[]=[],order:string[]=[];
  const context={state:'running',resume:vi.fn(async()=>{order.push('resume');}),decodeAudioData:vi.fn(async()=>({duration:1.25})),destination:{},
    createBufferSource:()=>{const s={buffer:null,loop:false,onended:null,start:vi.fn(),stop:vi.fn(),connect:vi.fn(),disconnect:vi.fn()};sources.push(s);return s;},
    createGain:()=>{const g={gain:{value:1},connect:vi.fn(),disconnect:vi.fn()};gains.push(g);return g;}};
  const report={sourceSha256:hash,warnings:[],permutations:[{available:true,chainStart:true,pitchRange:0,permutation:0},{available:true,pitchRange:2,permutation:3}]};
  const preview={sourceSha256:hash,mime:'audio/wav',bytes:[1,2,3],sha256:hash,name:'Native sample'};
  const invoke=vi.fn(async(command:string)=>command==='inspect_sound'?report:preview);
  const bus=createSoundAuditionBus({context:()=>context as unknown as AudioContext,invoke:invoke as unknown as typeof call,digest:async()=>hash});
  return {bus,context,sources,gains,order,report,preview,invoke};
}
describe('native sample audition ownership',()=>{
  it('resumes during activation, plays the explicitly selected sample and reports decoded duration',async()=>{
    const f=fixture();await f.bus.play('A',async()=>{f.order.push('tracks');return [{...track,pitchRange:2,permutation:3}];});
    expect(f.order).toEqual(['resume','tracks']);expect(f.invoke.mock.calls[1]).toEqual(['preview_sound',{projectId:'source',tagId:42,pitchRange:2,permutation:3}]);
    expect(f.bus.getSnapshot()).toMatchObject({owner:'A',phase:'playing',duration:1.25,name:'Native sample'});
    f.bus.configure('A',{volume:.3,repeat:true});expect(f.gains[0].gain.value).toBe(.3);expect(f.sources[0].loop).toBe(true);
  });
  it('uses the inspected sample identity without inspecting twice and refuses stale bytes',async()=>{
    const f=fixture();
    const inspection={...f.report,tagId:42,permutations:[{...f.report.permutations[0],sha256:hash}]} as unknown as import('./types').SoundInspection;
    await f.bus.play('A',async()=>[{...track,inspection}]);
    expect(f.invoke).toHaveBeenCalledTimes(1);
    expect(f.invoke.mock.calls[0][0]).toBe('preview_sound');
    expect(f.bus.getSnapshot().error).toMatch(/sample changed/i);
    expect(f.sources).toHaveLength(0);
  });
  it('auditions linked segments in native order, skipping unrelated choices',async()=>{
    const f=fixture();
    const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(f.preview.bytes));
    const sha256=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    const inspection={...f.report,tagId:42,tagPath:'test',permutations:[0,1,2].map(permutation=>({
      name:'Voice',permutation,pitchRange:0,available:true,chainStart:permutation!==2,
      nextPermutation:permutation===0?2:null,sha256:hash,durationSeconds:1.25,sampleRate:22050,channels:1,
    }))} as unknown as import('./types').SoundInspection;
    const clip={...f.preview,sha256,sourceSampleSha256:hash,base64:'AQID'};
    f.invoke.mockResolvedValue([clip,clip] as unknown as typeof f.preview);
    const copyToChannel=vi.fn();
    Object.assign(f.context,{sampleRate:22050,createBuffer:()=>({duration:2.5,numberOfChannels:1,copyToChannel})});
    f.context.decodeAudioData.mockResolvedValue({duration:1.25,numberOfChannels:1,length:27562,getChannelData:()=>new Float32Array(27562)} as {duration:number});
    await f.bus.play('A',async()=>[{...track,inspection,followChain:true}]);
    expect(f.bus.getSnapshot()).toMatchObject({phase:'playing',duration:2.5,name:'Voice'});
    expect(f.invoke.mock.calls).toEqual([['preview_linked_sound',{projectId:'source',tagId:42,pitchRange:0,permutation:0}]]);
    expect(copyToChannel.mock.calls.map(a=>a[2])).toEqual([0,27562]);
  });
  it('cancels a slow native preview without starting a late source',async()=>{
    const f=fixture(),waiting=deferred<any>();f.invoke.mockImplementation(async(command:string)=>command==='inspect_sound'?f.report:waiting.promise);
    const play=f.bus.play('A',async()=>[track]);await vi.waitFor(()=>expect(f.invoke).toHaveBeenCalledTimes(2));
    f.bus.stop('A');waiting.resolve(f.preview);await play;expect(f.sources).toHaveLength(0);expect(f.bus.getSnapshot().phase).toBe('idle');
  });
  it('keeps volume and repeat changes made while a verified sample is still loading',async()=>{
    const f=fixture(),waiting=deferred<any>();f.invoke.mockImplementation(async(command:string)=>command==='inspect_sound'?f.report:waiting.promise);
    const play=f.bus.play('A',async()=>[track]);await vi.waitFor(()=>expect(f.invoke).toHaveBeenCalledTimes(2));
    f.bus.configure('A',{volume:.2,repeat:true});f.bus.configure('B',{volume:1,repeat:false});waiting.resolve(f.preview);await play;
    expect(f.sources[0].loop).toBe(true);expect(f.gains[0].gain.value).toBe(.2);
  });
  it('notifies displaced cards and cannot stop a newer owner during stale unmount',async()=>{
    const f=fixture(),notify=vi.fn();const unsubscribe=f.bus.subscribe(notify);
    await f.bus.play('A',async()=>[track]);const ended=f.sources[0].onended;
    await f.bus.play('B',async()=>[track]);f.bus.stop('A');ended();
    expect(f.sources[0].stop).toHaveBeenCalledOnce();expect(f.sources[1].stop).not.toHaveBeenCalled();
    expect(f.bus.getSnapshot().owner).toBe('B');expect(notify).toHaveBeenCalled();unsubscribe();
  });
  it('never decodes stale sources or substituted and corrupted native payloads',async()=>{
    for(const bad of ['source','checksum','mime','missing']){
      const f=fixture();if(bad==='source')f.preview.sourceSha256='b'.repeat(64);if(bad==='checksum')f.preview.sha256='b'.repeat(64);if(bad==='mime')f.preview.mime='text/html';if(bad==='missing')f.preview.bytes=[];
      await f.bus.play('A',async()=>[track]);expect(f.context.decodeAudioData).not.toHaveBeenCalled();expect(f.bus.getSnapshot().error).not.toBe('');
    }
  });
  it('rejects an unavailable explicit permutation instead of playing another sample',async()=>{
    const f=fixture();await f.bus.play('A',async()=>[{...track,pitchRange:99,permutation:3}]);expect(f.invoke).toHaveBeenCalledOnce();expect(f.sources).toHaveLength(0);
  });
  it('reports codec and device failures without claiming playback',async()=>{
    const f=fixture();f.context.decodeAudioData.mockRejectedValue(Error('codec'));await f.bus.play('A',async()=>[track]);expect(f.bus.getSnapshot().error).toContain('codec');
    f.context.state='suspended';await f.bus.play('B',async()=>[track]);expect(f.bus.getSnapshot().error).toContain('device');expect(f.sources).toHaveLength(0);
  });
});
