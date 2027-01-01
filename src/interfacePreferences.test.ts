import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INTERFACE, INTERFACE_STORAGE_KEY, readInterfacePreferences,
  sanitizeInterfacePreferences, saveInterfacePreferences, validCueRef,
  artCrop, borderDefaults, artLayers, applyInterfacePreferences, exportThemeProfile, importThemeProfile,
} from './interfacePreferences';

it('shares references across libraries without exposing media, project names or playback settings',()=>{
  const hash='a'.repeat(64),bank='b'.repeat(64);
  const sender={...DEFAULT_INTERFACE,theme:'covenant' as const,uiAudioEnabled:true,bitmapBackground:true,
    bitmap:{projectId:'private',bitmapTagId:9,sourceSha256:hash,resourceSha256:bank,sprite:{sequence:1,frame:2},bytes:'secret'},
    cues:{select:{projectId:'private',sourceHash:hash,tagId:7,sampleSha256:bank,pitchRange:0,permutation:2,label:'private label'}}};
  const text=exportThemeProfile(sender);
  expect(text).not.toMatch(/private|secret|projectId|uiAudioEnabled/);
  const local={...DEFAULT_INTERFACE,theme:'unsc' as const,uiScale:1.25,reducedMotion:true};
  expect(()=>importThemeProfile(text,local,()=>undefined)).toThrow(/matching map/);
  expect(importThemeProfile(text,local,()=>undefined,true)).toEqual({...local,theme:'covenant'});
  const next=importThemeProfile(text,local,(source,id,type,resource)=>source===hash&&(
    type==='bitm'&&resource===bank&&id===9||type==='snd!'&&id===7)?'recipient':undefined);
  expect(next).toMatchObject({theme:'covenant',uiAudioEnabled:false,reducedMotion:true,uiScale:1.25,
    bitmap:{projectId:'recipient',sprite:{sequence:1,frame:2}},bitmapBackground:true,
    cues:{select:{projectId:'recipient',sampleSha256:bank,permutation:2}}});
  expect(exportThemeProfile(next)).toEqual(text);
  expect(()=>importThemeProfile(text.replace('covenant','unknown'),local,()=>undefined)).toThrow();
  expect(()=>importThemeProfile(text.replaceAll(bank,'bad'),local,()=> 'recipient')).toThrow();
  expect(local.bitmap).toBeNull();
});

it('keeps independent artwork alignment through restart and transfer, including legacy profiles',()=>{
  const frame={fit:'contain' as const,x:0,y:85};
  const prefs={...DEFAULT_INTERFACE,headerFrame:frame,workspaceFrame:{fit:'tile' as const,x:100,y:25}};
  const text=exportThemeProfile(prefs);
  expect(importThemeProfile(text,DEFAULT_INTERFACE,()=>undefined)).toEqual(prefs);
  expect(importThemeProfile(text,DEFAULT_INTERFACE,()=>undefined,true)).toEqual(DEFAULT_INTERFACE);
  expect(sanitizeInterfacePreferences(JSON.parse(JSON.stringify(prefs)))).toEqual(prefs);
  expect(artLayers(frame)).toMatchObject({backgroundPosition:'center, 0% 85%',backgroundSize:'100% 100%, contain'});
  expect(artLayers(prefs.workspaceFrame).backgroundRepeat).toBe('no-repeat, repeat');
  const old=JSON.parse(text);
  delete old.headerFrame;delete old.workspaceFrame;
  expect(importThemeProfile(JSON.stringify(old),prefs,()=>undefined)).toEqual(DEFAULT_INTERFACE);
  for(const corrupt of [{...frame,x:-1},{...frame,y:101},{...frame,fit:'url(bad)'}]){
    expect(()=>importThemeProfile(JSON.stringify({...old,headerFrame:corrupt}),prefs,()=>undefined)).toThrow();
    expect(sanitizeInterfacePreferences({...prefs,headerFrame:corrupt}).headerFrame).toEqual(DEFAULT_INTERFACE.headerFrame);
  }
});

it('relinks a cropped nine-slice border without leaking project data or disturbing colors-only imports',()=>{
  const image={projectId:'private',sourceSha256:'c'.repeat(64),bitmapTagId:44,sprite:{sequence:0,frame:7},pixels:'private'};
  const borderLayer={...borderDefaults,image,crop:{top:25,bottom:25,left:50,right:0}};
  const profile=exportThemeProfile({...DEFAULT_INTERFACE,borderLayer});
  expect(profile).not.toContain('private');
  expect(importThemeProfile(profile,DEFAULT_INTERFACE,()=>undefined,true).borderLayer).toBeNull();
  expect(()=>importThemeProfile(profile,DEFAULT_INTERFACE,()=>undefined)).toThrow(/matching map/);
  const copy=importThemeProfile(profile,DEFAULT_INTERFACE,()=> 'guest');
  expect(copy.borderLayer?.image.projectId).toBe('guest');
  expect(exportThemeProfile(copy)).toBe(profile);
  expect(artCrop(18,12,borderLayer.crop)).toEqual({x:9,y:3,width:9,height:6});
  for(const patch of [{crop:{...borderLayer.crop,right:50}},{slice:50},{inset:-1},{opacity:200},{target:'invalid'}]){
    const raw=JSON.parse(profile);
    Object.assign(raw.borderLayer,patch);
    expect(()=>importThemeProfile(JSON.stringify(raw),DEFAULT_INTERFACE,()=> 'guest')).toThrow();
  }
});

describe('local Halo interface profiles', () => {
  it('defaults to quiet and an original-asset-free Halo CE-inspired theme', () => {
    expect(sanitizeInterfacePreferences(null)).toEqual(DEFAULT_INTERFACE);
    expect(DEFAULT_INTERFACE.uiAudioEnabled).toBe(false);
  });
  it('upgrades older profiles and keeps solid and custom glass choices', () => {
    const profile={schemaVersion:1,panelOpacity:100};
    expect(sanitizeInterfacePreferences(profile)).toMatchObject({panelOpacity:100,frostedPanels:true,panelBlur:20});
    expect(sanitizeInterfacePreferences({...profile,frostedPanels:false,panelBlur:400})).toMatchObject({frostedPanels:false,panelBlur:32});
  });
  it('keeps glass color and background dimming separate from whole-window tint',()=>{
    const profile={schemaVersion:1,glassColor:'#374553',backgroundDim:48,windowTint:'#ffffff'};
    expect(sanitizeInterfacePreferences(profile)).toMatchObject(profile);
    expect(sanitizeInterfacePreferences({...profile,glassColor:'url(bad)',backgroundDim:150}))
      .toMatchObject({glassColor:DEFAULT_INTERFACE.glassColor,backgroundDim:90});
  });
  it('validates and clamps untrusted persisted preferences', () => {
    const prefs = sanitizeInterfacePreferences({ schemaVersion: 1, theme: 'evil', uiAudioEnabled: true, uiVolume: 50, reducedMotion: true, cues: { select: { tagId: -10 } } });
    expect(prefs.theme).toBe('covenant');
    expect(prefs.uiVolume).toBe(1);
    expect(prefs.cues.select).toBeUndefined();
    expect(prefs.reducedMotion).toBe(true);
  });
  it('persists only references to user-supplied local resources', () => {
    const ref = { projectId: 'local-1', tagId: 123, pitchRange: 0, permutation: 0, sourceHash: 'abc123', label: 'UI select' };
    expect(validCueRef(ref)).toBe(true);
    const data = new Map<string, string>();
    const storage = { setItem: (k: string, v: string) => { data.set(k, v); }, getItem: (k: string) => data.get(k) ?? null };
    const injected={...ref,audioBytes:[12,34],extra:'not a source reference'};
    saveInterfacePreferences({ ...DEFAULT_INTERFACE, theme: 'covenant', cues: { select: injected } }, storage);
    expect(data.get(INTERFACE_STORAGE_KEY)).not.toContain('audioBytes');
    const loaded = readInterfacePreferences(storage);
    expect(loaded.cues.select).toEqual(ref);
    expect(loaded.theme).toBe('covenant');
    expect(loaded.uiAudioEnabled).toBe(false);
  });
  it('preserves only valid source fingerprints and rejects broken pins without dropping back to an unpinned choice',()=>{
    const sourceHash='a'.repeat(64);
    const select={projectId:'ui',tagId:1,pitchRange:0,permutation:0,label:'Cursor',sourceHash,sampleSha256:'b'.repeat(64)};
    const bitmap={projectId:'ui',bitmapTagId:2,sourceSha256:sourceHash,resourceSha256:'c'.repeat(64)};
    const profile={schemaVersion:1,cues:{select},bitmap};
    expect(sanitizeInterfacePreferences(profile)).toMatchObject(profile);
    const invalid=sanitizeInterfacePreferences({...profile,cues:{select:{...select,sampleSha256:'broken'}},
      bitmap:{...bitmap,resourceSha256:'broken'}});
    expect(invalid.cues.select).toBeUndefined();
    expect(invalid.bitmap).toBeNull();
  });
  it('does not crash on malformed saved data', () => {
    expect(readInterfacePreferences({ getItem: () => '{broken' })).toEqual(DEFAULT_INTERFACE);
  });
  it('keeps fades and shield feedback optional and preserves them with reduced motion',()=>{
    const prefs=sanitizeInterfacePreferences({schemaVersion:1,workspaceTransitions:false,shieldLoading:false,reducedMotion:true});
    const values=new Map<string,string>();const root={dataset:{},style:{setProperty:(key:string,value:string)=>values.set(key,value)}} as unknown as HTMLElement;
    applyInterfacePreferences(prefs,root);expect(root.dataset.gsWorkspaceTransitions).toBe('false');expect(root.dataset.gsShieldLoading).toBe('false');expect(root.dataset.gsReducedMotion).toBe('true');
  });
  it('keeps legacy profiles and sanitizes editable glow colors and intensity',()=>{
    const legacy=sanitizeInterfacePreferences({schemaVersion:1,theme:'unsc'});
    expect(legacy.theme).toBe('unsc');
    expect(legacy.glowPrimary).toBe(DEFAULT_INTERFACE.glowPrimary);
    const invalid=sanitizeInterfacePreferences({schemaVersion:1,theme:'dark-glow',glowPrimary:'url(javascript:bad)',glowSecondary:'#ABCDEF',glowIntensity:20});
    expect(invalid.theme).toBe('dark-glow');
    expect(invalid.glowPrimary).toBe(DEFAULT_INTERFACE.glowPrimary);
    expect(invalid.glowSecondary).toBe('#abcdef');
    expect(invalid.glowIntensity).toBe(1);
    expect(sanitizeInterfacePreferences({schemaVersion:1,glowIntensity:NaN}).glowIntensity).toBe(DEFAULT_INTERFACE.glowIntensity);
  });
  it('persists custom glow and applies it independently of window glass',()=>{
    const data=new Map<string,string>(),storage={setItem:(k:string,v:string)=>{data.set(k,v);},getItem:(k:string)=>data.get(k)??null};
    saveInterfacePreferences({...DEFAULT_INTERFACE,theme:'dark-glow',glowPrimary:'#ff5d9c',glowSecondary:'#83ffcd',glowIntensity:0.8},storage);
    const loaded=readInterfacePreferences(storage),values=new Map<string,string>();
    const root={dataset:{},style:{setProperty:(k:string,v:string)=>values.set(k,v)}} as unknown as HTMLElement;
    applyInterfacePreferences(loaded,root);
    expect(root.dataset.gsTheme).toBe('dark-glow');
    expect(values.get('--gs-glow-primary')).toBe('#ff5d9c');
    expect(values.get('--gs-glow-secondary')).toBe('#83ffcd');
    expect(values.get('--gs-glow-percent')).toBe('28%');
    expect(values.get('--gs-window-opacity')).toBe('1');
    applyInterfacePreferences({...loaded,glowIntensity:0},root);
    expect(values.get('--gs-glow-percent')).toBe('0%');
    expect(values.get('--gs-glow-blur')).toBe('0px');
  });
});

it('saves the menu eye tint safely without changing native source references',()=>{
 const prefs=sanitizeInterfacePreferences({...DEFAULT_INTERFACE,monitorEyeColor:'#F07ABB'});expect(prefs.monitorEyeColor).toBe('#f07abb');
 expect(sanitizeInterfacePreferences({...prefs,monitorEyeColor:'url(bad)'}).monitorEyeColor).toBe(DEFAULT_INTERFACE.monitorEyeColor);
 const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)};saveInterfacePreferences(prefs,storage);expect(readInterfacePreferences(storage).monitorEyeColor).toBe('#f07abb');
 const root={dataset:{},style:{setProperty:(key:string,value:string)=>values.set(key,value)}} as unknown as HTMLElement;applyInterfacePreferences(prefs,root);expect(values.get('--gs-monitor-eye-color')).toBe('#f07abb');expect(prefs.bitmap).toBeNull();
});

it('stores the workspace art choice only with a verified source reference, without image bytes',()=>{
  const bitmap={projectId:'test',bitmapTagId:3782868998,sourceSha256:'a'.repeat(64)};
  const profile={schemaVersion:1,bitmap};
  expect(sanitizeInterfacePreferences(profile).bitmapBackground).toBe(false);
  expect(sanitizeInterfacePreferences({...profile,bitmapBackground:true,bitmap:{...bitmap,bytes:'local'}})).toMatchObject({bitmapBackground:true,bitmap});
  expect(sanitizeInterfacePreferences({...profile,bitmapBackground:true,bitmap:null}).bitmapBackground).toBe(false);
  expect(sanitizeInterfacePreferences({...profile,bitmapBackground:true,bitmap:{...bitmap,bytes:'local'}}).bitmap).toEqual(bitmap);
});
