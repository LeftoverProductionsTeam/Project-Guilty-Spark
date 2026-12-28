import { validLocalInterfaceBitmapRef } from './ownedInterfaceBitmap.ts';
import type { LocalInterfaceBitmapRef } from './ownedInterfaceBitmap.ts';
/** Local-only Halo CE-inspired appearance and UI-audio preferences.
 *
 * This configuration contains source references only. Never cache or export
 * copyrighted Halo bitmap/audio bytes as part of a theme profile.
 */
export const themeNames = ['halo-ce', 'unsc', 'covenant', 'forerunner', 'dark-glow'] as const;
export type ThemeName = typeof themeNames[number];
export const cueNames = ['select', 'confirm', 'warning'] as const;
export type CueName = typeof cueNames[number];
export interface LocalCueReference {
  projectId: string;
  tagId: number;
  pitchRange: number;
  permutation: number;
  sourceHash: string;
  /** Original sample bytes, independent of the playable WAV encoding. */
  sampleSha256?: string;
  label: string;
}
export interface InterfacePreferences {
  schemaVersion: 1;
  theme: ThemeName;
  uiScale:number|null; // null follows the current window size, including fullscreen.
  uiAudioEnabled: boolean;
  launchVoiceEnabled:boolean;
  launchVoiceVolume:number;
  uiVolume: number;
  reducedMotion: boolean;
  workspaceTransitions:boolean;
  shieldLoading:boolean;
  walkthroughEnabled:boolean;
  restoreWorkspaceLayout:boolean;
  glassColor:string;
  backgroundDim:number;
  panelOpacity:number;
  panelBlur:number;
  frostedPanels:boolean;
  windowOpacity:number;
  windowTint:string;
  windowTintStrength:number;
  glowPrimary:string;
  glowSecondary:string;
  glowIntensity:number;
  monitorEyeColor:string;
  cues: Partial<Record<CueName, LocalCueReference>>;
  /** A user-selected Halo tag ID and exact source hash, NEVER image bytes. */
  bitmapBackground: boolean;
  bitmap: LocalInterfaceBitmapRef | null;
}
export const DEFAULT_INTERFACE: InterfacePreferences = {
  schemaVersion: 1,
  theme: 'covenant',
  uiScale:null,
  uiAudioEnabled: false, // Never autoplay or assume user consent for local game sounds.
  launchVoiceEnabled:true, // Explicit character greeting preference, independent of menu cues.
  launchVoiceVolume:0.35,
  uiVolume: 0.3,
  reducedMotion: false,
  workspaceTransitions:true,
  shieldLoading:true,
  walkthroughEnabled:false,
  restoreWorkspaceLayout:false,
  glassColor:'#324857',
  backgroundDim:38,
  panelOpacity:72,
  panelBlur:20,
  frostedPanels:true,
  windowOpacity:1,
  windowTint:'#65c5ff',
  windowTintStrength:0,
  glowPrimary:'#57dfff',
  glowSecondary:'#bb83ff',
  glowIntensity:0.65,
  monitorEyeColor:'#57dfff',
  cues: {},
  bitmapBackground: false,
  bitmap: null,
};
export const INTERFACE_STORAGE_KEY = 'guilty-spark:interface-v1';
function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function color(v:unknown,fallback:string):string {
  return typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():fallback;
}
export function validCueRef(v: unknown): v is LocalCueReference {
  if (!isRecord(v)) return false;
  return typeof v.projectId === 'string' && v.projectId.length > 0 && v.projectId.length < 160 &&
    Number.isSafeInteger(v.tagId) && (v.tagId as number) >= 0 &&
    Number.isSafeInteger(v.pitchRange) && (v.pitchRange as number) >= 0 && (v.pitchRange as number) < 65536 &&
    Number.isSafeInteger(v.permutation) && (v.permutation as number) >= 0 && (v.permutation as number) < 65536 &&
    typeof v.sourceHash === 'string' && v.sourceHash.length <= 128 &&
    (v.sampleSha256===undefined || (typeof v.sampleSha256==='string' && /^[a-f0-9]{64}$/i.test(v.sampleSha256))) &&
    typeof v.label === 'string' && v.label.length <= 256;
}
export function sanitizeInterfacePreferences(v: unknown): InterfacePreferences {
  if (!isRecord(v) || v.schemaVersion !== 1) return { ...DEFAULT_INTERFACE, cues: {} };
  const rawCues = isRecord(v.cues) ? v.cues : {};
  const cues: InterfacePreferences['cues'] = {};
  for (const cue of cueNames) {
    const ref=rawCues[cue];
    if(!validCueRef(ref))continue;
    const {projectId,tagId,pitchRange,permutation,sourceHash,label}=ref;
    cues[cue]={projectId,tagId,pitchRange,permutation,sourceHash,label,
      ...(ref.sampleSha256?{sampleSha256:ref.sampleSha256.toLowerCase()}:{})};
  }
  return {
    schemaVersion: 1,
    theme: typeof v.theme === 'string' && (themeNames as readonly string[]).includes(v.theme)
      ? v.theme as ThemeName : DEFAULT_INTERFACE.theme,
    uiScale:typeof v.uiScale==='number'&&Number.isFinite(v.uiScale)?Math.max(.75,Math.min(1.5,v.uiScale)):null,
    uiAudioEnabled: v.uiAudioEnabled === true,
    launchVoiceEnabled:typeof v.launchVoiceEnabled==='boolean'?v.launchVoiceEnabled:DEFAULT_INTERFACE.launchVoiceEnabled,
    launchVoiceVolume:typeof v.launchVoiceVolume==='number'&&Number.isFinite(v.launchVoiceVolume)?Math.max(0,Math.min(1,v.launchVoiceVolume)):DEFAULT_INTERFACE.launchVoiceVolume,
    uiVolume: typeof v.uiVolume === 'number' && Number.isFinite(v.uiVolume)
      ? Math.max(0, Math.min(1, v.uiVolume)) : DEFAULT_INTERFACE.uiVolume,
    reducedMotion: v.reducedMotion === true,
    workspaceTransitions:v.workspaceTransitions!==false,
    shieldLoading:v.shieldLoading!==false,
    walkthroughEnabled:v.walkthroughEnabled===true,
    restoreWorkspaceLayout:v.restoreWorkspaceLayout===true,
    panelBlur:typeof v.panelBlur==='number'&&Number.isFinite(v.panelBlur)
      ? Math.max(0,Math.min(32,Math.round(v.panelBlur))) : DEFAULT_INTERFACE.panelBlur,
    glassColor:color(v.glassColor,DEFAULT_INTERFACE.glassColor),
    backgroundDim:typeof v.backgroundDim==='number' && Number.isFinite(v.backgroundDim)
      ? Math.max(0,Math.min(90,Math.round(v.backgroundDim))) : DEFAULT_INTERFACE.backgroundDim,
    frostedPanels:typeof v.frostedPanels==='boolean'?v.frostedPanels:DEFAULT_INTERFACE.frostedPanels,
    panelOpacity:typeof v.panelOpacity==='number' && Number.isFinite(v.panelOpacity)
      ? Math.max(42,Math.min(100,Math.round(v.panelOpacity))) : DEFAULT_INTERFACE.panelOpacity,
    windowOpacity:typeof v.windowOpacity==='number'&&Number.isFinite(v.windowOpacity)?Math.max(.1,Math.min(1,v.windowOpacity)):1,
    windowTint:typeof v.windowTint==='string'&&/^#[0-9a-f]{6}$/i.test(v.windowTint)?v.windowTint.toLowerCase():DEFAULT_INTERFACE.windowTint,
    windowTintStrength:typeof v.windowTintStrength==='number'&&Number.isFinite(v.windowTintStrength)?Math.max(0,Math.min(.5,v.windowTintStrength)):0,
    monitorEyeColor:color(v.monitorEyeColor,DEFAULT_INTERFACE.monitorEyeColor),
    glowPrimary:color(v.glowPrimary,DEFAULT_INTERFACE.glowPrimary),
    glowSecondary:color(v.glowSecondary,DEFAULT_INTERFACE.glowSecondary),
    glowIntensity:typeof v.glowIntensity==='number'&&Number.isFinite(v.glowIntensity)?Math.max(0,Math.min(1,v.glowIntensity)):DEFAULT_INTERFACE.glowIntensity,
    cues,
    bitmapBackground:v.bitmapBackground===true && validLocalInterfaceBitmapRef(v.bitmap),
    bitmap: validLocalInterfaceBitmapRef(v.bitmap) ? {
      projectId:v.bitmap.projectId,bitmapTagId:v.bitmap.bitmapTagId,sourceSha256:v.bitmap.sourceSha256.toLowerCase(),
      ...(v.bitmap.resourceSha256?{resourceSha256:v.bitmap.resourceSha256.toLowerCase()}:{}),
      ...(v.bitmap.sprite?{sprite:{sequence:v.bitmap.sprite.sequence,frame:v.bitmap.sprite.frame}}:{}),
    } : null,
  };
}
export function readInterfacePreferences(storage?: Pick<Storage, 'getItem'>): InterfacePreferences {
  try {
    const raw = (storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage))
      ?.getItem(INTERFACE_STORAGE_KEY);
    return raw ? sanitizeInterfacePreferences(JSON.parse(raw)) : { ...DEFAULT_INTERFACE, cues: {} };
  } catch {
    return { ...DEFAULT_INTERFACE, cues: {} };
  }
}
export function saveInterfacePreferences(preferences: InterfacePreferences, storage?: Pick<Storage,'setItem'>): void {
  try {
    (storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage))
      ?.setItem(INTERFACE_STORAGE_KEY, JSON.stringify(sanitizeInterfacePreferences(preferences)));
  } catch {
    // Storage may be blocked/full. Never crash or mutate a Halo project over UI preferences.
  }
}
export function applyInterfacePreferences(preferences: InterfacePreferences, root: HTMLElement): void {
  // Reassigning a data attribute invalidates selectors across the whole workbench.
  const data=(key:string,value:string)=>{
    if(root.dataset[key]!==value)root.dataset[key]=value;
  };
  data('gsOpaquePanels', String(preferences.panelOpacity===100));
  data('gsPanels', preferences.frostedPanels ? 'glass' : 'solid');
  root.style.setProperty('--gs-glass-color',preferences.glassColor);
  root.style.setProperty('--gs-background-dim',preferences.backgroundDim+'%');
  root.style.setProperty('--gs-panel-opacity', preferences.panelOpacity + '%');
  data('gsFrosted', String(preferences.frostedPanels));
  root.style.setProperty('--gs-panel-blur', preferences.panelBlur+'px');
  data('gsTheme', preferences.theme);
  data('gsReducedMotion', preferences.reducedMotion ? 'true' : 'false');
  data('gsWorkspaceTransitions', String(preferences.workspaceTransitions));
  data('gsShieldLoading', String(preferences.shieldLoading));
  root.style.setProperty('--gs-window-opacity',String(preferences.windowOpacity));
  root.style.setProperty('--gs-window-tint',preferences.windowTint);
  root.style.setProperty('--gs-window-tint-strength',String(preferences.windowTintStrength));
  root.style.setProperty('--gs-monitor-eye-color',preferences.monitorEyeColor);
  root.style.setProperty('--gs-glow-primary',preferences.glowPrimary);
  root.style.setProperty('--gs-glow-secondary',preferences.glowSecondary);
  root.style.setProperty('--gs-glow-percent',`${Math.round(preferences.glowIntensity*35)}%`);
  root.style.setProperty('--gs-glow-blur',`${Math.round(preferences.glowIntensity*22)}px`);
}
