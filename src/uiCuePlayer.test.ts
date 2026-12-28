import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DEFAULT_INTERFACE} from './interfacePreferences';
import {UiCuePlayer} from './uiCuePlayer';
import {publishTextureResources} from './textureResourceScope';
import type {Project} from './types';

const {load}=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('./api',()=>({native:true,call:load}));
const ref={projectId:'local',sourceHash:'a'.repeat(64),tagId:25,pitchRange:0,permutation:0,label:'Cursor'};
const source:NonNullable<Project['source']>={originalPath:'ui.map',preservedPath:'copy/ui.map',
  engine:'Custom Edition',scenarioPath:'ui/ui',cacheVersion:609,sha256:ref.sourceHash};
const enabled={...DEFAULT_INTERFACE,uiAudioEnabled:true,cues:{select:ref}};
const muted={...enabled,uiAudioEnabled:false};
const sample={sourceSha256:ref.sourceHash,mime:'audio/wav',bytes:[1,2]};
const playerAudio={volume:0,play:vi.fn(async()=>{}),pause:vi.fn()};
let player:UiCuePlayer;

describe('optional menu sound ownership',()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    vi.stubGlobal('Audio',class {constructor(){return playerAudio;}});
    player=new UiCuePlayer();
    load.mockResolvedValue(sample);
  });
  afterEach(()=>{player.dispose();vi.unstubAllGlobals();});
  it('stops stale playback and rejects a replacement sample even from the same map',async()=>{
    const cue={...ref,projectId:'relinked',sampleSha256:'b'.repeat(64)};
    const prefs={...enabled,cues:{select:cue}};
    const link=(hash:string)=>publishTextureResources({id:cue.projectId,
      source:{...source,resourceSha256:{'sounds.map':hash.repeat(64)}}});
    link('1');
    load.mockResolvedValue({...sample,sourceSampleSha256:cue.sampleSha256});
    await player.play('select',prefs,true);
    link('2');
    player.sync(prefs);
    expect(playerAudio.pause).toHaveBeenCalledTimes(1);
    load.mockResolvedValue({...sample,sourceSampleSha256:'c'.repeat(64)});
    await expect(player.play('select',prefs,true)).rejects.toThrow(/assign the sound again/);
    expect(load).toHaveBeenCalledTimes(2);
    expect(playerAudio.play).toHaveBeenCalledTimes(1);
    link('1');
    load.mockResolvedValue({...sample,sourceSampleSha256:cue.sampleSha256});
    await player.play('select',prefs,true);
    expect(load).toHaveBeenCalledTimes(3);
  });
  it('discards a pending read when the library is relinked',async()=>{
    const id='pending-relink',prefs={...enabled,cues:{select:{...ref,projectId:id}}};
    const loading=player.play('select',prefs,true);
    publishTextureResources({id,source});
    player.sync(prefs);
    await expect(loading).rejects.toThrow(/sound changed/);
    expect(playerAudio.play).not.toHaveBeenCalled();
  });
  it('honors mute during a native read and lets an explicit audition play while muted',async()=>{
    const pending=player.play('select',enabled);
    player.sync(muted);
    await pending;
    await player.play('select',muted);
    expect(playerAudio.play).not.toHaveBeenCalled();
    await player.play('select',muted,true);
    expect(playerAudio.play).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('respects volume both before playback and during it and stops when muted',async()=>{
    const pending=player.play('select',enabled);
    player.sync({...enabled,uiVolume:.67});
    await pending;
    expect(playerAudio.volume).toBe(.67);
    player.sync({...enabled,uiVolume:.25});
    expect(playerAudio.volume).toBe(.25);
    player.sync(muted);
    expect(playerAudio.pause).toHaveBeenCalledTimes(1);
    await expect(player.play('select',{...enabled,uiVolume:0},true)).rejects.toThrow(/volume/);
  });
  it('cancels an old load on reassignment or superseding preview',async()=>{
    const old=player.play('select',enabled,true);
    player.sync({...enabled,cues:{select:{...ref,tagId:52}}});
    await expect(old).rejects.toThrow(/cancelled/);
    const first=player.play('select',enabled,true),last=player.play('select',enabled,true);
    await expect(first).rejects.toThrow(/cancelled/);
    await last;
    expect(playerAudio.play).toHaveBeenCalledTimes(1);
  });
});
