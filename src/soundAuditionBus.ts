import { call } from './api';
import type { AudioPreview, SoundInspection } from './types';
import { loadMapSoundClip } from './soundClipLoader';
import { createEmitter, checkedSoundChain, decodeSoundChain, emptySoundScene, SpatialSoundMixer } from './spatialAudio';
import type { SoundEmitter } from './spatialAudio';
import { soundBytes, soundPlayback } from './soundPlayback';
import type { SoundPlayback } from './soundPlayback';
import { loopingSoundEmitters } from './loopingEmitters';
import type { LoopingSoundSource } from './loopingEmitters';
import type { LoopingInspection } from './soundClipLoader';

interface NativeTrack { projectId: string; tagId: number; sourceHash: string; pitchRange?: number; permutation?: number; followChain?:boolean; inspection?:SoundInspection }
export type AuditionTrack = NativeTrack | { projectId: string; customSound: {assetId:string;sha256:string} }
  | { looping: LoopingSoundSource; tracks: (report: LoopingInspection) => LoopingInspection };
export interface AuditionState { owner: string | null; phase: 'idle' | 'loading' | 'playing' | 'finishing'; name: string; duration: number; error: string }
const idle: AuditionState = { owner: null, phase: 'idle', name: '', duration: 0, error: '' };

/** One cancellable, identity-checked audition bus per window. Requested samples
 * are independent of the map mix and never change game-authored audio. */
export function createSoundAuditionBus(dependencies: {
  context: () => AudioContext; invoke: typeof call;
  digest: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
}) {
  let context: AudioContext | undefined, source: AudioBufferSourceNode | undefined;
  let gain: GainNode | undefined, generation = 0, state = idle;
  let settings = {volume:.65, repeat:false};
  let mix: { player: SpatialSoundMixer; emitters: SoundEmitter[]; finishing: boolean } | undefined;
  const volume = () => Number.isFinite(settings.volume) ? Math.max(0, Math.min(1, settings.volume)) : .65;
  const listeners = new Set<() => void>();
  const publish = (next: AuditionState) => { state = next; for (const listener of listeners) listener(); };
  function disconnect() {
    if (source) { source.onended = null; try { source.stop(); } catch { /* A failed start has no playing source. */ } source.disconnect(); source = undefined; }
    gain?.disconnect(); gain = undefined;
    const previous = mix;
    mix = undefined;
    previous?.player.dispose();
  }
  function stop(owner?: string) {
    if (owner !== undefined && state.owner !== owner) return;
    generation++; disconnect(); publish(idle);
  }
  async function finish(owner: string) {
    if (state.owner !== owner || !mix) {
      stop(owner);
      return;
    }
    if (mix.finishing) return;
    mix.finishing = true;
    const token = generation;
    publish({...state, phase:'finishing'});
    try {
      await mix.player.finish();
      if (token === generation) stop(owner);
    } catch (error) {
      if (token === generation) {
        stop(owner);
        publish({...idle, owner, error:String(error)});
      }
    }
  }

  async function play(owner: string, tracks: () => Promise<AuditionTrack[]>, options = { volume: .65, repeat: false }) {
    stop();
    settings={...options};
    const token = generation;
    publish({ ...idle, owner, phase: 'loading' });
    const current = () => token === generation;
    try {
      // Resume during the click, before native IPC consumes user activation.
      context ??= dependencies.context(); await context.resume();
      if (!current()) return;
      if (context.state !== 'running') throw Error('Audio device is paused. Focus Spark and click Play again.');
      const choices = await tracks();
      let buffer: AudioBuffer | undefined;
      let name = 'Imported clip';
      let chosen: { track: NativeTrack; pitch: number; permutation: number } | undefined;
      for (const track of choices.slice(0, 8)) {
        if (!current()) return;
        if ('looping' in track) {
          const input = track.looping;
          const report = await dependencies.invoke<LoopingInspection>('inspect_looping_sound', {
            projectId: input.projectId, tagId: input.tagId,
          });
          if (!current()) return;
          const edited = track.tracks(report);
          const emitters = await loopingSoundEmitters(input, [0, 0, 0], undefined, () => !current(), edited);
          const clips = new Map<string, SoundPlayback>();
          let decodedBytes = 0;
          for (const emitter of emitters) {
            emitter.spatial = false;
            const clip = soundPlayback(await loadMapSoundClip(context, emitter, input.projectId, input.sha256, () => !current(), edited));
            decodedBytes += soundBytes(clip);
            if (decodedBytes > 64 * 1024 * 1024) throw Error('The looping preview exceeds the 64 MiB mix limit.');
            clips.set(emitter.id, clip);
          }
          if (!current()) return;
          let playing = false;
          const player = new SpatialSoundMixer(context, async emitter => {
            const clip = clips.get(emitter.id);
            if (!clip) throw Error('The preview track is no longer available.');
            return clip;
          }, () => {
            if (playing && current() && mix && !mix.finishing && !mix.player.stats.voices && !mix.player.stats.loading) stop(owner);
          });
          mix = { player, emitters, finishing:false };
          player.configure({...emptySoundScene(), master:volume(), emitters});
          await Promise.all(emitters.map(emitter => player.play(emitter)));
          if (!current()) return;
          if (!player.stats.voices) throw Error('The looping sound has no playable main tracks.');
          playing = true;
          publish({ owner, phase:'playing', name:input.name, duration:Math.max(...Array.from(clips.values(), clip => clip.buffer.duration)), error:'' });
          return;
        }
        if ('customSound' in track) {
          const emitter = createEmitter(0, name, [0, 0, 0]);
          emitter.customSound = track.customSound;
          buffer = soundPlayback(await loadMapSoundClip(context, emitter, track.projectId, '', () => !current())).buffer;
          break;
        }
        const report = track.inspection ?? await dependencies.invoke<SoundInspection>('inspect_sound', { projectId: track.projectId, tagId: track.tagId });
        if(track.inspection&&report.tagId!==track.tagId)throw Error('The selected sound changed. Choose it again.');
        if (!current()) return;
        if (!/^[a-f0-9]{64}$/i.test(track.sourceHash) || report.sourceSha256 !== track.sourceHash) throw Error('Sound source changed. Refresh the asset library.');
        const explicit = track.pitchRange !== undefined || track.permutation !== undefined;
        const sample = explicit ? report.permutations.find(p => p.pitchRange === track.pitchRange && p.permutation === track.permutation)
          : report.permutations.find(p => p.available && p.chainStart) ?? report.permutations.find(p => p.available);
        if(sample?.available&&track.followChain){
          const emitter=createEmitter(track.tagId,report.tagPath,[0,0,0]);
          emitter.pitchRange=sample.pitchRange;
          emitter.permutation=sample.permutation;
          emitter.followChain=true;
          const expected=checkedSoundChain(report,emitter,track.sourceHash);
          const clips=await dependencies.invoke<Array<Omit<AudioPreview,'bytes'|'name'>&{base64:string}>>('preview_linked_sound',{
            projectId:track.projectId,tagId:track.tagId,pitchRange:sample.pitchRange,permutation:sample.permutation,
          });
          if(!current())return;
          if(clips.length!==expected.length)throw Error('Sound links changed. Reopen this map.');
          let index=0;
          buffer=await decodeSoundChain(context,emitter,report,track.sourceHash,async permutation=>{
            const clip=clips[index];
            if(expected[index++].permutation!==permutation||clip.base64.length>Math.ceil(16*1024*1024/3)*4)
              throw Error('Invalid linked sound segment. Preview individual segments instead.');
            const bytes=Uint8Array.from(atob(clip.base64),c=>c.charCodeAt(0));
            return {...clip,name:sample.name,bytes};
          },()=>!current());
          name=sample.name||report.tagPath;
          break;
        }
        if (sample?.available) { chosen = { track, pitch: sample.pitchRange, permutation: sample.permutation }; break; }
        if (explicit || choices.length === 1) throw Error(sample?.reason ?? report.permutations.find(p => p.reason)?.reason ?? report.warnings[0] ?? 'No playable sample. Connect this map’s original sound resources.');
      }
      if (!current()) return;
      if (chosen) {
        const preview = await dependencies.invoke<AudioPreview>('preview_sound', { projectId: chosen.track.projectId, tagId: chosen.track.tagId, pitchRange: chosen.pitch, permutation: chosen.permutation });
        if (!current()) return;
        if (preview.sourceSha256 !== chosen.track.sourceHash || !['audio/ogg', 'audio/wav'].includes(preview.mime) || !preview.bytes.length || preview.bytes.length > 16 * 1024 * 1024) throw Error('Native sound identity or format failed verification.');
        const pinned=chosen.track.inspection?.permutations.find(p=>p.pitchRange===chosen!.pitch&&p.permutation===chosen!.permutation);
        if(pinned?.sha256&&preview.sourceSampleSha256!==pinned.sha256)throw Error('Sound sample changed. Reopen the map.');
        const bytes = new Uint8Array(preview.bytes);
        if (await dependencies.digest(bytes) !== preview.sha256) throw Error('Sound checksum differs from the native sample.');
        if (!current()) return;
        try { buffer = await context.decodeAudioData(bytes.buffer); }
        catch { throw Error('This audio device cannot decode the verified sample codec.'); }
        name = preview.name;
      }
      if (!current()) return;
      if (!buffer) throw Error('No playable sample in the connected sound resources.');
      if (!Number.isFinite(buffer.duration) || buffer.duration <= 0) throw Error('Decoded sound has no playable frames.');
      source = context.createBufferSource(); source.buffer = buffer; source.loop = settings.repeat;
      gain = context.createGain(); gain.gain.value = volume();
      source.connect(gain); gain.connect(context.destination);
      source.onended = () => {
        if (current()) { source?.disconnect(); source = undefined; gain?.disconnect(); gain = undefined; publish({ ...state, phase: 'idle' }); }
      };
      source.start(); publish({ owner, phase: 'playing', name, duration: buffer.duration, error: '' });
    } catch (error) {
      if (current()) { disconnect(); publish({ ...idle, owner, error: String(error) }); }
    }
  }
  function configure(owner:string,options:{volume:number;repeat:boolean}){
    if(state.owner!==owner)return;
    settings={...options};
    if(gain&&Number.isFinite(options.volume))gain.gain.value=Math.max(0,Math.min(1,options.volume));
    if(source)source.loop=options.repeat;
    if(mix)mix.player.configure({...emptySoundScene(),master:volume(),emitters:mix.emitters});
  }
  return { play, stop, finish, configure, getSnapshot: () => state, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}
export const soundAuditionBus = createSoundAuditionBus({
  context: () => new AudioContext(), invoke: call,
  digest: async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join(''),
});
