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
export type ArtFrame={fit:'cover'|'contain'|'tile';x:number;y:number};
const defaultFrame:ArtFrame={fit:'cover',x:50,y:50};
function readFrame(value:unknown):ArtFrame|null{
  if(!isRecord(value))return null;
  const {fit,x,y}=value;
  if((fit!=='cover'&&fit!=='contain'&&fit!=='tile')||
      typeof x!=='number'||typeof y!=='number'||!Number.isInteger(x)||!Number.isInteger(y)||
      x<0||x>100||y<0||y>100)return null;
  return {fit,x,y};
}
export function artLayers({fit,x,y}:ArtFrame){
  return {
    backgroundSize:'100% 100%, '+(fit==='tile'?'auto':fit),
    backgroundPosition:'center, '+x+'% '+y+'%',
    backgroundRepeat:fit==='tile'?'no-repeat, repeat':'no-repeat',
  };
}
export type BorderLayer={
  image:LocalInterfaceBitmapRef;
  crop:{left:number;right:number;top:number;bottom:number};
  slice:number; width:number; inset:number; opacity:number;
  target:'header'|'workspace'|'both';
};
export const borderDefaults:Omit<BorderLayer,'image'>={
  crop:{left:0,right:0,top:0,bottom:0},slice:25,width:8,inset:0,opacity:70,target:'both'
};
function cleanImage(value:unknown):LocalInterfaceBitmapRef|null{
  if(!validLocalInterfaceBitmapRef(value))return null;
  return {projectId:value.projectId,bitmapTagId:value.bitmapTagId,sourceSha256:value.sourceSha256.toLowerCase(),
    ...(value.resourceSha256?{resourceSha256:value.resourceSha256.toLowerCase()}:{}),
    ...(value.sprite?{sprite:{sequence:value.sprite.sequence,frame:value.sprite.frame}}:{})};
}
function cleanBorder(value:unknown):BorderLayer|null{
  if(!isRecord(value)||!isRecord(value.crop))return null;
  const image=cleanImage(value.image);
  const {slice,width,inset,opacity,target}=value;
  const {left,right,top,bottom}=value.crop;
  const range=(n:unknown,a:number,b:number):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=a&&n<=b;
  if(!image||!range(left,0,99)||!range(right,0,99)||!range(top,0,99)||!range(bottom,0,99)||
     left+right>=100||top+bottom>=100||!range(slice,1,49)||!range(width,1,64)||
     !range(inset,0,64)||!range(opacity,0,100)||(target!=='header'&&target!=='workspace'&&target!=='both'))return null;
  return {image,crop:{left,right,top,bottom},slice,width,inset,opacity,target};
}
export function artCrop(width:number,height:number,crop:BorderLayer['crop']){
  const x=Math.min(width-1,Math.round(width*crop.left/100));
  const y=Math.min(height-1,Math.round(height*crop.top/100));
  return {x,y,width:Math.max(1,Math.round(width*(100-crop.right)/100)-x),
    height:Math.max(1,Math.round(height*(100-crop.bottom)/100)-y)};
}
export interface InterfacePreferences {
  borderLayer:BorderLayer|null;
  headerFrame:ArtFrame;
  workspaceFrame:ArtFrame;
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
  headerFrame:{...defaultFrame},
  workspaceFrame:{...defaultFrame},
  bitmapBackground: false,
  borderLayer:null,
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
    headerFrame:readFrame(v.headerFrame)??{...defaultFrame},
    workspaceFrame:readFrame(v.workspaceFrame)??{...defaultFrame},
    bitmapBackground:v.bitmapBackground===true && validLocalInterfaceBitmapRef(v.bitmap),
    bitmap:cleanImage(v.bitmap),
    borderLayer:cleanBorder(v.borderLayer),
  };
}
// A theme travels between libraries. Local workspace IDs, paths, labels,
// accessibility, playback consent and window layout stay on this device.
const themeFields = ['theme','glassColor','backgroundDim','panelOpacity','panelBlur','frostedPanels',
  'windowTint','windowTintStrength','glowPrimary','glowSecondary','glowIntensity','monitorEyeColor'] as const;
const themeHash=(s:unknown)=>typeof s==='string' && /^[0-9a-f]{64}$/i.test(s);
export function exportThemeProfile(input:InterfacePreferences) {
  const p=sanitizeInterfacePreferences(input);
  const appearance=Object.fromEntries(themeFields.map(k=>[k,p[k]]));
  const cues:Record<string,unknown>={};
  for(const name of cueNames){
    const ref=p.cues[name];
    if(!ref)continue;
    const {sourceHash,sampleSha256,tagId,pitchRange,permutation}=ref;
    if(!themeHash(sourceHash)||!themeHash(sampleSha256)||tagId>0xffffffff)
      throw Error('Choose the '+name+' sound again to verify it before sharing.');
    cues[name]={sourceHash,sampleSha256,tagId,pitchRange,permutation};
  }
  const bitmap=p.bitmap?{...p.bitmap,projectId:undefined}:null;
  return JSON.stringify({format:'spark-theme-v1',appearance,cues,bitmap,bitmapBackground:p.bitmapBackground,
    borderLayer:p.borderLayer?{...p.borderLayer,image:{...p.borderLayer.image,projectId:undefined}}:undefined,
    headerFrame:p.headerFrame,workspaceFrame:p.workspaceFrame},null,2);
}

export function importThemeProfile(text:string,current:InterfacePreferences,
  resolve:(hash:string,id:number,kind:'bitm'|'snd!',bank?:string)=>string|undefined, colorsOnly=false){
  const invalid=()=>new Error('Choose a theme exported from Interface Studio.');
  if(text.length>16384)throw invalid();
  let raw:unknown;
  try{raw=JSON.parse(text);}catch{throw invalid();}
  if(!isRecord(raw)||raw.format!=='spark-theme-v1'||!isRecord(raw.appearance)||!isRecord(raw.cues)
    ||typeof raw.bitmapBackground!=='boolean')throw invalid();
  const appearance=raw.appearance;
  const clean=sanitizeInterfacePreferences({...appearance,schemaVersion:1});
  const next={...current};
  for(const key of themeFields){
    if(appearance[key]!==clean[key])throw invalid();
    Object.assign(next,{[key]:clean[key]});
  }
  if(colorsOnly)return next;
  for(const key of ['headerFrame','workspaceFrame'] as const){
    const frame=raw[key]===undefined?{...defaultFrame}:readFrame(raw[key]);
    if(!frame)throw invalid();
    next[key]=frame;
  }
  const missing=(hash:string)=>new Error('Open the matching map ('+hash.slice(0,10)+') with its resources, then import again. Or choose Colors only to keep your artwork and sounds.');
  next.borderLayer=null;
  if(raw.borderLayer!==undefined){
    if(!isRecord(raw.borderLayer)||!isRecord(raw.borderLayer.image))throw invalid();
    const layer=cleanBorder({...raw.borderLayer,image:{...raw.borderLayer.image,projectId:'pending'}});
    if(!layer)throw invalid();
    const ref=layer.image;
    const projectId=resolve(ref.sourceSha256,ref.bitmapTagId,'bitm',ref.resourceSha256);
    if(!projectId)throw missing(ref.sourceSha256);
    next.borderLayer={...layer,image:{...ref,projectId}};
  }
  if(raw.bitmap!==null){
    if(!isRecord(raw.bitmap))throw invalid();
    const ref={...raw.bitmap,projectId:'pending'};
    if(!validLocalInterfaceBitmapRef(ref))throw invalid();
    const projectId=resolve(ref.sourceSha256,ref.bitmapTagId,'bitm',ref.resourceSha256);
    if(!projectId)throw missing(ref.sourceSha256);
    next.bitmap={...ref,projectId};
  }else{
    if(raw.bitmapBackground)throw invalid();
    next.bitmap=null;
  }
  next.bitmapBackground=raw.bitmapBackground;
  next.cues={};
  for(const name of cueNames){
    const item=raw.cues[name];
    if(item===undefined)continue;
    if(!isRecord(item))throw invalid();
    const ref={...item,projectId:'pending',label:'Imported '+name+' sound'};
    if(!validCueRef(ref)||!themeHash(ref.sourceHash)||!themeHash(ref.sampleSha256)||ref.tagId>0xffffffff)throw invalid();
    const projectId=resolve(ref.sourceHash,ref.tagId,'snd!');
    if(!projectId)throw missing(ref.sourceHash);
    next.cues[name]={...ref,projectId};
  }
  const safe=sanitizeInterfacePreferences(next);
  return {...next,bitmap:safe.bitmap,cues:safe.cues};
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
