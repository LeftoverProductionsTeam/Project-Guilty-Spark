import type { CameraShot } from './creatorStudio';
import type { Vec3 } from './types';

export const CAMERA_NOTE_BYTES = 400;
export function validCameraNote(value: unknown): value is string {
  return typeof value === 'string' && value.length <= CAMERA_NOTE_BYTES
    && !/[\x00-\x1f\x7f-\x9f]/.test(value)
    && new TextEncoder().encode(value).length <= CAMERA_NOTE_BYTES;
}

export interface CameraTimelineMarker {
  id: string;
  label: string;
  atMs: number;
}
export const CAMERA_MARKER_LIMIT = 128;
export const CAMERA_MARKER_LABEL_BYTES = 120;
export function validCameraMarker(value: unknown, maxMs = 256 * 600_000): value is CameraTimelineMarker {
  if (!value || typeof value !== 'object') return false;
  const marker = value as CameraTimelineMarker;
  return typeof marker.id === 'string' && /^[A-Za-z0-9_-]{1,72}$/.test(marker.id)
    && typeof marker.label === 'string' && !!marker.label.trim()
    && !/[\x00-\x1f\x7f-\x9f]/.test(marker.label)
    && new TextEncoder().encode(marker.label).length <= CAMERA_MARKER_LABEL_BYTES
    && Number.isInteger(marker.atMs) && marker.atMs >= 0 && marker.atMs <= maxMs;
}
export function cameraMarkersInRange(markers: readonly CameraTimelineMarker[], start: number, duration: number) {
  return markers.filter(({ atMs }) => atMs >= start && atMs <= start + duration)
    .map(marker => ({ ...marker, atMs: marker.atMs - start }));
}

export interface ActorRehearsalPose {
  position: Vec3;
  yaw: number;
}
export interface ActorPoseCue extends ActorRehearsalPose {
  atMs: number;
}
export const ACTOR_POSE_CUE_LIMIT = 256;

/** Keep existing blocking intact, including keys outside the selected take. */
export function mergePerformance(existing:readonly ActorPoseCue[],samples:readonly ActorPoseCue[]) {
  if(!samples.length || !validActorPoseCues(samples))throw Error('Record at least one valid actor pose.');
  if(existing.some(cue=>cue.atMs>=samples[0].atMs && cue.atMs<=samples[samples.length-1].atMs))
    throw Error('The performance overlaps an existing actor cue. Record in an empty interval.');
  const merged=[...existing,...samples].sort((a,b)=>a.atMs-b.atMs);
  if(!validActorPoseCues(merged))throw Error('The actor track holds 256 poses. Shorten the performance or remove unused cues.');
  return merged;
}

export function validActorPoseCues(rows: unknown): rows is ActorPoseCue[] {
  return Array.isArray(rows) && rows.length <= ACTOR_POSE_CUE_LIMIT && rows.every((cue, index) =>
    cue && Number.isInteger(cue.atMs) && finite(cue.atMs, 0, 256 * 600_000)
    && (index === 0 || rows[index - 1].atMs < cue.atMs)
    && vec(cue.position) && finite(cue.yaw, -Math.fround(Math.PI), Math.fround(Math.PI)),
  );
}

/** Before the first cue, hold its pose so replay has a deterministic starting pose. */
export function actorPoseAt(cues: readonly ActorPoseCue[], atMs: number): ActorPoseCue | null {
  for (let index = cues.length - 1; index > 0; index--) {
    if (cues[index].atMs <= atMs) return cues[index];
  }
  return cues[0] ?? null;
}

export interface ActorAnimationCue {
  atMs: number;
  assetId: string;
}
export const ACTOR_ANIMATION_CUE_LIMIT = 128;
export const ACTOR_ANIMATION_CLIP_LIMIT = 4;
export const ACTOR_ANIMATION_TRANSFORM_LIMIT = 2_000_000;
export function validActorAnimationCues(rows: unknown): rows is ActorAnimationCue[] {
  return Array.isArray(rows) && rows.length <= ACTOR_ANIMATION_CUE_LIMIT
    && rows.every((cue, index) => cue && Number.isInteger(cue.atMs) && finite(cue.atMs, 0, 256 * 600_000)
      && (index === 0 || rows[index - 1].atMs < cue.atMs)
      && typeof cue.assetId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(cue.assetId))
    && new Set(rows.map(cue => cue.assetId)).size <= ACTOR_ANIMATION_CLIP_LIMIT;
}

export function actorAnimationAt(cues: readonly ActorAnimationCue[], atMs: number) {
  for (let index = cues.length - 1; index >= 0; index--) {
    const cue = cues[index];
    if (cue.atMs <= atMs) return { assetId: cue.assetId, time: (atMs - cue.atMs) / 1000 };
  }
  return null;
}

export interface DialogueCue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  soundEmitterId?: string;
}
export const DIALOGUE_CUE_LIMIT = 128;
export const DIALOGUE_TEXT_BYTES = 256;
export function validDialogueCues(value: unknown): value is DialogueCue[] {
  if (!Array.isArray(value) || value.length > DIALOGUE_CUE_LIMIT) return false;
  const ids = new Set<string>();
  let previousEnd = 0;
  for (const cue of value) {
    if (!cue || typeof cue.id !== 'string' || !/^[a-z0-9_-]{1,72}$/i.test(cue.id) || ids.has(cue.id)
        || !Number.isInteger(cue.startMs) || !Number.isInteger(cue.endMs)
        || cue.startMs < previousEnd || cue.endMs > 256 * 600_000
        || cue.endMs - cue.startMs < 100 || cue.endMs - cue.startMs > 60_000
        || typeof cue.text !== 'string' || !cue.text.trim() || /[\x00-\x1f\x7f-\x9f]/.test(cue.text)
        || new TextEncoder().encode(cue.text).length > DIALOGUE_TEXT_BYTES
        || (cue.soundEmitterId !== undefined && !(typeof cue.soundEmitterId === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(cue.soundEmitterId)))) return false;
    ids.add(cue.id);
    previousEnd = cue.endMs;
  }
  return true;
}

export function dialogueAt(cues: readonly DialogueCue[], atMs: number) {
  return cues.find(cue => cue.startMs <= atMs && atMs < cue.endMs);
}

export const EFFECT_CUE_LIMIT = 128;
export interface EffectCue {
  id: string;
  atMs: number;
  durationMs: number;
  kind: 'flash' | 'fadeIn' | 'fadeOut';
  soundEmitterId?: string;
}

export function validEffectCues(value: unknown): value is EffectCue[] {
  if (!Array.isArray(value) || value.length > EFFECT_CUE_LIMIT) return false;
  const ids = new Set<string>();
  let previousEnd = 0;
  for (const cue of value) {
    if (!cue || typeof cue.id !== 'string' || !/^[a-z0-9_-]{1,72}$/i.test(cue.id) || ids.has(cue.id)
        || !Number.isInteger(cue.atMs) || !Number.isInteger(cue.durationMs) || cue.atMs < previousEnd
        || !finite(cue.durationMs, 100, 60_000) || cue.atMs + cue.durationMs > 256 * 600_000
        || !['flash', 'fadeIn', 'fadeOut'].includes(cue.kind)
        || (cue.soundEmitterId !== undefined && !(typeof cue.soundEmitterId === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(cue.soundEmitterId)))) return false;
    ids.add(cue.id);
    previousEnd = cue.atMs + cue.durationMs;
  }
  return true;
}

export function effectAt(cues: readonly EffectCue[], atMs: number) {
  const next = cues.findIndex(cue => cue.atMs > atMs);
  const cue = cues[next < 0 ? cues.length - 1 : next - 1];
  if (!cue) return undefined;
  const progress = Math.min(1, (atMs - cue.atMs) / cue.durationMs);
  if (progress === 1 && cue.kind !== 'fadeOut') return undefined;
  return { color: cue.kind === 'flash' ? '#fff' : '#000', opacity: cue.kind === 'fadeOut' ? progress : 1 - progress };
}

export function takeSounds(dialogue: readonly DialogueCue[], effects: readonly EffectCue[], start: number, end: number) {
  return [
    ...dialogue.map(cue => ({atMs: cue.startMs, emitterId: cue.soundEmitterId})),
    ...effects.map(cue => ({atMs: cue.atMs, emitterId: cue.soundEmitterId})),
  ].flatMap(cue => cue.emitterId && cue.atMs >= start && cue.atMs < end ? [{...cue, emitterId: cue.emitterId}] : [])
    .sort((a,b) => a.atMs - b.atMs);
}

export function playTakeSounds(
  cues: ReturnType<typeof takeSounds>, start: number, play: (id: string, lateMs:number) => void,
) {
  // The first pass may start mid-take. Later laps begin at the take boundary.
  const first = cues.findIndex(cue => cue.atMs >= start);
  let next = first === -1 ? cues.length : first;
  let previousLoop = 0;
  return (time: number, loop: number) => {
    if (loop !== previousLoop) next = 0;
    while (next < cues.length && cues[next].atMs <= time) {
      play(cues[next].emitterId, time - cues[next].atMs);
      next++;
    }
    previousLoop = loop;
  };
}

export interface MachinimaSettings {
  fps: 24 | 30 | 60;
  aspect: '16:9' | '2.39:1' | '1:1' | '9:16';
  thirds: boolean;
  safeFrame: boolean;
  center: boolean;
  showPath: boolean;
  loopPlayback: boolean;
  speed: number;
  depthOfField: boolean;
  greenScreen?: boolean;
  focusDistance: number;
  blur: number;
}
export const DEFAULT_MACHINIMA: MachinimaSettings = {
  fps: 30,
  aspect: '16:9',
  thirds: true,
  safeFrame: true,
  center: false,
  showPath: true,
  loopPlayback: false,
  speed: 1,
  depthOfField: false,
  greenScreen: false,
  focusDistance: 20,
  blur: 0.35,
};
export interface CameraPose {
  position: Vec3;
  lookAt: Vec3;
  fov: number;
  roll: number;
}
const finite = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const vec = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => finite(n, -4096, 4096));
export function validMachinimaSettings(value: unknown): value is MachinimaSettings {
  if (!value || typeof value !== 'object') return false;
  const m = value as MachinimaSettings;
  return (
    [24, 30, 60].includes(m.fps) &&
    ['16:9', '2.39:1', '1:1', '9:16'].includes(m.aspect) &&
    ['thirds', 'safeFrame', 'center', 'showPath', 'loopPlayback', 'depthOfField'].every(
      (k) => typeof m[k as keyof MachinimaSettings] === 'boolean',
    ) &&
    (m.greenScreen === undefined || typeof m.greenScreen === 'boolean') &&
    finite(m.speed, 0.25, 2) &&
    finite(m.focusDistance, 0.1, 4096) &&
    finite(m.blur, 0, 1)
  );
}
export function aspectRatio(aspect: MachinimaSettings['aspect']): number {
  return { '16:9': 16 / 9, '2.39:1': 2.39, '1:1': 1, '9:16': 9 / 16 }[aspect];
}
/** One duration per key: transition to the next key, then hold the final key. */
export function takeDuration(shots: readonly CameraShot[]): number {
  return shots.reduce((n, s) => n + s.durationMs, 0);
}
export function shotStart(shots: readonly CameraShot[], index: number): number {
  return takeDuration(shots.slice(0, index));
}
export function sampleCamera(
  shots: readonly CameraShot[],
  timeMs: number,
): { pose: CameraPose; index: number } | null {
  if (!shots.length) return null;
  let index = 0,
    t = Math.max(0, Number.isFinite(timeMs) ? timeMs : 0);
  while (index < shots.length - 1 && t >= shots[index].durationMs) {
    t -= shots[index].durationMs;
    index++;
  }
  const a = shots[index],
    b = shots[Math.min(index + 1, shots.length - 1)],
    raw = Math.min(1, t / a.durationMs);
  const u = a.easing === 'cut' ? 0 : a.easing === 'linear' ? raw : raw * raw * (3 - 2 * raw);
  const mix = (x: number, y: number) => x + (y - x) * u;
  const blend = (x: Vec3, y: Vec3) => x.map((n, i) => mix(n, y[i])) as Vec3;
  // Choose the shortest roll arc across the -180/180 seam.
  const roll = a.roll ?? 0,
    delta = (((b.roll ?? 0) - roll + 540) % 360) - 180;
  return {
    index,
    pose: {
      position: blend(a.cameraPosition, b.cameraPosition),
      lookAt: blend(a.lookAt, b.lookAt),
      fov: mix(a.fov, b.fov),
      roll: roll + delta * u,
    },
  };
}
export function poseShot(pose: CameraPose, name: string): CameraShot {
  if (!vec(pose.position) || !vec(pose.lookAt) || !finite(pose.fov, 10, 140) || !finite(pose.roll, -180, 180))
    throw new Error('Camera is outside the supported 4096-unit scene bounds.');
  return {
    id: crypto.randomUUID(),
    name: name.slice(0, 120),
    durationMs: 3000,
    cameraPosition: [...pose.position],
    lookAt: [...pose.lookAt],
    fov: pose.fov,
    roll: pose.roll,
    easing: 'smooth',
    subtitle: '',
  };
}
/** Import only bounded camera data. Never accepts scripts, paths or engine commands. */
export function parseCameraTake(text: string): { shots: CameraShot[]; settings: MachinimaSettings; notes: Map<string, string>; markers: CameraTimelineMarker[] } {
  if (text.length > 512 * 1024) throw new Error('Camera take exceeds 512 KiB.');
  const data = JSON.parse(text);
  if (
    !data ||
    data.schemaVersion !== 1 ||
    data.kind !== 'sparkCameraTake' ||
    !Array.isArray(data.shots) ||
    data.shots.length > 256 ||
    !validMachinimaSettings(data.settings)
  )
    throw new Error('Unsupported camera take or lens settings.');
  const notes = new Map<string, string>();
  const shots: CameraShot[] = data.shots.map((s: CameraShot & { note?: string }) => {
    if (
      !s ||
      typeof s.name !== 'string' ||
      s.name.length > 120 ||
      /[\x00-\x1f\x7f]/.test(s.name) ||
      typeof s.subtitle !== 'string' ||
      s.subtitle.length > 2048 ||
      (s.note !== undefined && !validCameraNote(s.note)) ||
      /[\x00-\x1f\x7f]/.test(s.subtitle) ||
      !Number.isInteger(s.durationMs) ||
      !finite(s.durationMs, 100, 600000) ||
      !vec(s.cameraPosition) ||
      !vec(s.lookAt) ||
      !finite(s.fov, 10, 140) ||
      (s.roll !== undefined && !finite(s.roll, -180, 180)) ||
      (s.easing !== undefined && !['linear', 'smooth', 'cut'].includes(s.easing))
    )
      throw new Error('Invalid shot in camera take.');
    const key = poseShot({ position: s.cameraPosition, lookAt: s.lookAt, fov: s.fov, roll: s.roll ?? 0 }, s.name);
    if (s.note) notes.set(key.id, s.note);
    return {
      ...key,
      durationMs: s.durationMs,
      easing: s.easing ?? 'smooth',
      subtitle: s.subtitle,
    };
  });
  const importedMarkers: unknown = data.markers === undefined ? [] : data.markers;
  const length = takeDuration(shots);
  if (!Array.isArray(importedMarkers) || importedMarkers.length > CAMERA_MARKER_LIMIT
      || !importedMarkers.every(marker => validCameraMarker(marker, length))) {
    throw new Error('Invalid timeline markers in camera take.');
  }
  const markers = importedMarkers.map(({ label, atMs }) => ({ id: crypto.randomUUID(), label, atMs }));
  return { shots, settings: data.settings, notes, markers };
}
export function encodeCameraTake(shots: CameraShot[], settings: MachinimaSettings, notes?: ReadonlyMap<string, string>, markers: readonly CameraTimelineMarker[] = []): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'sparkCameraTake',
      viewportPlayback: true,
      gamePlaybackVerified: false,
      shots: shots.map(shot => ({ ...shot, note: notes?.get(shot.id) })),
      settings,
      markers: markers.length ? markers : undefined,
    },
    null,
    2,
  );
}
export function shotListCsv(shots: CameraShot[], notes?: ReadonlyMap<string, string>): string {
  const quote = (s: string) => {
    const text = /^ *[=+@-]/.test(s) ? "'" + s : s;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [
    'Shot,Start seconds,Duration seconds,Camera X,Camera Y,Camera Z,FOV,Roll,Transition,Subtitle,Shot note',
    ...shots.map((s, i) =>
      [
        quote(s.name),
        (shotStart(shots, i) / 1000).toFixed(3),
        (s.durationMs / 1000).toFixed(3),
        ...s.cameraPosition,
        s.fov,
        s.roll ?? 0,
        s.easing ?? 'smooth',
        quote(s.subtitle),
        quote(notes?.get(s.id) ?? ''),
      ].join(','),
    ),
  ].join('\r\n');
}
