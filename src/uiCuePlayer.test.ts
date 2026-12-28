import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DEFAULT_INTERFACE} from './interfacePreferences';
import {UiCuePlayer} from './uiCuePlayer';

const {load}=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('./api',()=>({native:true,call:load}));
const ref={projectId:'local',sourceHash:'a'.repeat(64),tagId:25,pitchRange:0,permutation:0,label:'Cursor'};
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
