import { call, native } from './api';
import {textureResourceScopeForProject} from './textureResourceScope';
import type { AudioPreview } from './types';
import type { CueName, InterfacePreferences, LocalCueReference } from './interfacePreferences';

/** User-triggered local playback of an already-imported Halo sound tag.
 * Source references are stored in local preferences, never the audio bytes.
 * No cloud services, file mutation, or unsolicited autoplay.
 */
export class UiCuePlayer {
  private cache = new Map<string, string>();
  private inflight = new Map<string, Promise<string>>();
  private active: HTMLAudioElement | null = null;
  private lastPlay = 0;
  private disposed = false;
  private current: {cue:CueName; key:string; audition:boolean; enabled:boolean; volume:number} | null = null;

  // A native sound read may finish after mute, reassignment, or another cue.
  // Only an explicit preview started while muted may play in that state.
  sync(preferences: InterfacePreferences): void {
    const assigned=new Set(Object.values(preferences.cues).flatMap(ref=>ref?[this.key(ref)]:[]));
    for(const [key,url] of this.cache)if(!assigned.has(key)){
      this.cache.delete(key);
      URL.revokeObjectURL(url);
    }
    const current=this.current;
    if(!current)return;
    const ref=preferences.cues[current.cue];
    if(!ref||current.key!==this.key(ref)||preferences.uiVolume<=0||
      (!preferences.uiAudioEnabled&&(!current.audition||current.enabled))){
      this.current=null;
      this.active?.pause();
      this.active=null;
      return;
    }
    current.enabled=preferences.uiAudioEnabled;
    current.volume=preferences.uiVolume;
    if(this.active)this.active.volume=current.volume;
  }

  private key(ref: LocalCueReference): string {
    return JSON.stringify([ref.projectId,ref.tagId,ref.pitchRange,ref.permutation,ref.sourceHash,
      ref.sampleSha256,textureResourceScopeForProject(ref.projectId)]);
  }

  private async url(ref: LocalCueReference): Promise<string> {
    const key = this.key(ref);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const active = this.inflight.get(key);
    if (active) return active;
    const task = (async () => {
      const result = await call<AudioPreview>('preview_sound', {
        projectId: ref.projectId, tagId: ref.tagId,
        pitchRange: ref.pitchRange, permutation: ref.permutation,
      });
      if (key!==this.key(ref) || result.sourceSha256!==ref.sourceHash ||
          (ref.sampleSha256 && result.sourceSampleSha256!==ref.sampleSha256))
        throw Error('The selected sound changed. Reconnect the original resources or assign the sound again.');
      if (!['audio/ogg', 'audio/wav', 'audio/mpeg'].includes(result.mime) || result.bytes.length > 2_000_000)
        throw new Error('Unsupported or oversized UI sound');
      if (this.disposed) throw new Error('Audio preferences closed');
      const url = URL.createObjectURL(new Blob([new Uint8Array(result.bytes)], { type: result.mime }));
      // A small bounded cache; do not fill webview memory with large decoded game samples.
      if (this.cache.size >= 6) {
        const first = this.cache.keys().next().value;
        if (first) { URL.revokeObjectURL(this.cache.get(first)!); this.cache.delete(first); }
      }
      this.cache.set(key, url);
      return url;
    })();
    this.inflight.set(key, task);
    try { return await task; } finally { this.inflight.delete(key); }
  }

  async play(cue: CueName, preferences: InterfacePreferences, audition = false): Promise<void> {
    if (this.disposed || !native || (!audition && !preferences.uiAudioEnabled)) return;
    if (preferences.uiVolume <= 0) {
      if (audition) throw Error('Raise UI sound volume to hear the preview.');
      return;
    }
    const ref = preferences.cues[cue];
    if (!ref) return;
    const now = Date.now();
    if (!audition && now - this.lastPlay < 110) return;
    this.lastPlay = now;
    const request={cue,key:this.key(ref),audition,enabled:preferences.uiAudioEnabled,volume:preferences.uiVolume};
    this.current=request;
    this.active?.pause();
    this.active=null;
    try {
      const source = await this.url(ref);
      if (this.disposed || request!==this.current) {
        if(audition)throw Error('Sound preview cancelled.');
        return;
      }
      const audio = new Audio(source);
      audio.volume = request.volume;
      this.active = audio;
      await audio.play();
    } catch (error) {
      if (audition) throw error;
      // Background cues never block navigation.
    }
  }

  dispose(): void {
    this.disposed = true;
    this.current = null;
    this.active?.pause();
    for (const url of this.cache.values()) URL.revokeObjectURL(url);
    this.cache.clear();
    this.inflight.clear();
  }
}
