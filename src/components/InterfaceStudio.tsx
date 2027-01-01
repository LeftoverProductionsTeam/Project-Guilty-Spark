import { AudioLines, ExternalLink, Image as ImageIcon, Palette, RotateCcw, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../types';
import type { InterfaceSprite } from '../ownedInterfaceBitmap';
import { readOwnedBitmapLayout, type OwnedBitmapLayout } from '../ownedBitmapLayout';
import { textureResourceScope } from '../textureResourceScope';
import type {ReactNode} from 'react';
import type { BorderLayer, ArtFrame, InterfacePreferences, CueName, ThemeName } from '../interfacePreferences';
import { downloadLocalText } from '../exportHelpers';
import { cueNames, DEFAULT_INTERFACE, exportThemeProfile, importThemeProfile } from '../interfacePreferences';
import { PageTitle, Pill } from './ui';
import {useMapState} from '../mapSession';
import {native} from '../api';
import './interfaceStudio.css';
import Sound from './Sound';
import type { LocalCueReference } from '../interfacePreferences';

const themes: { id: ThemeName; title: string; description: string }[] = [
  { id: 'halo-ce', title: 'Halo CE Classic', description: 'Original-game-inspired navy, blue and restrained cyan' },
  { id: 'unsc', title: 'UNSC / MJOLNIR', description: 'Muted armor olive, tactical amber and utilitarian steel' },
  { id: 'covenant', title: 'Covenant Plasma', description: 'Deep purple, indigo and controlled plasma highlights' },
  { id: 'forerunner', title: 'Guilty Spark / Forerunner', description: 'Cool teal, blue-black and ancient geometric framing' },
  { id: 'dark-glow', title: 'Dark Glow', description: 'Deep charcoal, white text and your own luminous accent colors' },
];
const eventLabels: Record<CueName, string> = { select: 'Menu navigation', confirm: 'Confirm / save', warning: 'Warning / error' };

function matching<T extends {path:string}>(tags:T[],query:string){
  const needle=query.trim().toLowerCase().replaceAll('\\','/');
  return needle?tags.filter(tag=>tag.path.toLowerCase().replaceAll('\\','/').includes(needle)):tags;
}

type ChooseArt = (id:number,background:boolean,sprite?:InterfaceSprite)=>void;

function ArtActions({project,tagId,saved,busy,choose,chooseBorder,clear}:{
  project?:Project|null; tagId?:number; saved:InterfacePreferences['bitmap'];
  busy:boolean; choose:ChooseArt; chooseBorder:(id:number,sprite?:InterfaceSprite)=>void; clear:()=>void;
}){
  const [layout,setLayout]=useState<OwnedBitmapLayout|null>(null);
  const [sprite,setSprite]=useState<InterfaceSprite|undefined>(()=>
    saved && saved.projectId===project?.id && saved.sourceSha256===project?.source?.sha256 &&
    saved.bitmapTagId===tagId ? saved.sprite : undefined);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    if(!native||!project?.source||tagId===undefined)return;
    let active=true;
    // Typing filters the tag list immediately. Only inspect a settled selection.
    const timer=setTimeout(()=>{
      void readOwnedBitmapLayout(project,tagId).then(result=>{
        if(active)setLayout(result);
      }).catch(()=>{if(active)setUnavailable(true);});
    },180);
    return ()=>{active=false;clearTimeout(timer);};
  },[project,tagId]);
  const frames=sprite && layout?.sequences[sprite.sequence]?.sprites;
  const selected=frames && sprite && frames[sprite.frame] ? sprite : undefined;
  const missingFrame=!!sprite&&!selected;
  const disabled=busy||tagId===undefined||missingFrame;
  return <>
    {layout?.sequences.some(sequence=>sequence.sprites.length>0)&&<>
      <label>Sprite sequence
        <select aria-label="Sprite sequence" value={selected?.sequence??''}
          onChange={e=>setSprite(e.target.value===''?undefined:{sequence:Number(e.target.value),frame:0})}>
          <option value="">Whole image</option>
          {layout.sequences.map((sequence,i)=>sequence.sprites.length>0&&
            <option key={i} value={i}>{sequence.name||'Sequence '+(i+1)} · {sequence.sprites.length} {sequence.sprites.length===1?'frame':'frames'}</option>)}
        </select>
      </label>
      {selected && frames && <label>Sprite frame
        <select aria-label="Sprite frame" value={selected.frame}
          onChange={e=>setSprite({...selected,frame:Number(e.target.value)})}>
          {frames.map((frame,i)=><option key={i} value={i}>Frame {i+1} · Image {frame.imageIndex+1}</option>)}
        </select>
      </label>}
    </>}
    {missingFrame&&(unavailable||layout)?<small role="status">Saved frame unavailable. <button type="button" onClick={()=>setSprite(undefined)}>Use whole image</button></small>:
      unavailable&&<small>Frame information unavailable. You can still try the whole image.</small>}
    <div className="analysis-actions">
      <button type="button" disabled={disabled}
        onClick={()=>tagId!==undefined&&choose(tagId,false,selected)}>Header only</button>
      <button type="button" className="primary" disabled={disabled}
        onClick={()=>tagId!==undefined&&choose(tagId,true,selected)}>Use as background</button>
      <button type="button" disabled={disabled} onClick={()=>tagId!==undefined&&chooseBorder(tagId,selected)}>Use as border</button>
      <button type="button" disabled={!saved} onClick={()=>{setSprite(undefined);clear();}}>Clear local art</button>
    </div>
  </>;
}

export default function InterfaceStudio({
  background, preferences, onChange, onPreview, onOpenTags,
  sourceTags, bitmapProject, bitmapStatus, bitmapLoading, bitmapUrl, borderPreview, borderStatus, onChooseBorder, onChooseBitmap, onClearBitmap,
  soundSource, onAssignSound, onOpenMap, onSoundResources,
  homeModelSettings,scaleStatus,resolveMedia,
}: {
  background: ReturnType<typeof import('../useWorkspaceBackground').useWorkspaceBackground>;
  preferences: InterfacePreferences;
  onChange: (next: InterfacePreferences) => void;
  onPreview: (cue: CueName) => Promise<void>;
  onOpenMap: () => void;
  soundSource?: { id: string; hash: string; title: string };
  onAssignSound: (cue:CueName, ref:LocalCueReference)=>void;
  onSoundResources: ()=>void;
  onOpenTags: () => void;
  sourceTags?: readonly {id:number;path:string;class:string}[];
  bitmapStatus: string;
  bitmapLoading: boolean;
  bitmapUrl?: string;
  bitmapProject?: Project|null;
  borderPreview?:string;
  borderStatus:string;
  onChooseBorder:(id:number,sprite?:InterfaceSprite)=>void;
  onChooseBitmap: ChooseArt;
  onClearBitmap: ()=>void;
  resolveMedia?:Parameters<typeof importThemeProfile>[2];
  homeModelSettings?:ReactNode;
  scaleStatus?:{scale:number;error:string};
}) {
  const [savedSection,setSection]=useMapState('global','interface.section','appearance');
  const [desktopOrb,setDesktopOrb]=useMapState('global','workspace.desktopOrb',false);
  const [launchVoiceStatus]=useMapState('global','home.voice.status','One matching character line per launch; no repeats until all recoverable lines have played.');
  const section=['appearance','window','sounds','art'].includes(savedSection)?savedSection:'appearance';
  const layer=preferences.borderLayer;
  const setBorder=(patch:Partial<BorderLayer>|null)=>onChange({...preferences,borderLayer:layer&&patch?{...layer,...patch}:null});
  const [editWorkspace,setEditWorkspace]=useState(false);
  const artTarget=preferences.bitmapBackground&&editWorkspace?'workspaceFrame':'headerFrame';
  const framing=preferences[artTarget];
  const updateFrame=(patch:Partial<ArtFrame>)=>onChange({...preferences,[artTarget]:{...framing,...patch}});
  const [bitmapQuery,setBitmapQuery]=useState('');
  const [chosenBitmap,setChosenBitmap]=useState<number|null>(preferences.bitmap?.bitmapTagId ?? null);
  const [soundQuery,setSoundQuery]=useState('');
  const [soundTag,setSoundTag]=useState<number|null>(null);
  const [themeFile,setThemeFile]=useState('');
  const [themeMessage,setThemeMessage]=useState('');
  function applyTheme(colorsOnly:boolean){
    try{
      const next=importThemeProfile(themeFile,preferences,resolveMedia??(()=>undefined),colorsOnly);
      onChange(next);
      setChosenBitmap(next.bitmap?.bitmapTagId??null);
      setThemeFile('');
      setThemeMessage(colorsOnly?'Colors applied. Artwork and sounds kept.':next.bitmap?'Theme applied. Open the artwork map to see its image.':'Theme applied.');
    }catch(error){setThemeMessage((error as Error).message);}
  }
  const [audioStatus,setAudioStatus]=useState('');
  // Ignore large tag tables while adjusting glass, theme and scaling.
  const bitmapTags=useMemo(()=>section==='art'?sourceTags?.filter(t=>t.class==='bitm')??[]:[],[sourceTags,section]);
  const soundTags=useMemo(()=>section==='sounds'?sourceTags?.filter(t=>t.class==='snd!')??[]:[],[sourceTags,section]);
  const bitmaps=useMemo(()=>matching(bitmapTags,bitmapQuery),[bitmapTags,bitmapQuery]);
  const eligible=bitmaps.slice(0,100);
  const selectedBitmap=eligible.find(tag=>tag.id===chosenBitmap) ?? (bitmapQuery.trim()?eligible[0]:bitmapTags.find(tag=>tag.id===chosenBitmap));
  const sounds=useMemo(()=>matching(soundTags,soundQuery).slice(0,100),[soundTags,soundQuery]);
  const canBrowseSounds=soundTags.length>0;
  const assignTag=sounds.find(tag=>tag.id===soundTag) ?? (soundQuery.trim()?sounds[0]:undefined);
  return <div className="analysis-page interface-studio interface-compact">
    <PageTitle
      description="Appearance and optional Halo menu sounds. Changes are saved on this device."
      actions={<button disabled={background.busy} onClick={() => {onChange({ ...DEFAULT_INTERFACE, cues: {} });if(background.hasImage)void background.choose(null);}}><RotateCcw size={14}/> Restore defaults</button>}/>
    <nav className="interface-sections" role="tablist" aria-label="Interface categories" onKeyDown={event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const tabs=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')],at=tabs.indexOf(document.activeElement as HTMLButtonElement);
      if(at<0)return;event.preventDefault();
      const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(at+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      tabs[next]?.focus();tabs[next]?.click();
    }}>{([['appearance','Appearance'],['window','Window'],['sounds','Menu sounds'],['art','Header art']] as const).map(([id,label])=>
      <button key={id} role="tab" id={`interface-${id}`} aria-controls="interface-category" aria-selected={section===id} tabIndex={section===id?0:-1} onClick={()=>setSection(id)}>{label}</button>)}</nav>
    <div id="interface-category" role="tabpanel" aria-labelledby={`interface-${section}`} className={`interface-section-grid interface-section-${section}`}>
    {section==='appearance'&&<>
    <section className="analysis-card">
      <div className="interface-visual-heading"><h2><Palette size={19}/> Visual identity</h2><label className="interface-monitor-eye" title="Color of the Monitor menu button's eye and glow">Monitor eye <input type="color" aria-label="Monitor eye color" value={preferences.monitorEyeColor} onChange={event=>onChange({...preferences,monitorEyeColor:event.target.value})}/></label></div>
      <label className="interface-control">UI scale <select aria-label="UI scale" value={preferences.uiScale===null?'auto':String(preferences.uiScale)} disabled={!native} onChange={event=>onChange({...preferences,uiScale:event.target.value==='auto'?null:Number(event.target.value)})}>
        <option value="auto">Auto · fit window / fullscreen</option>{[.75,.85,1,1.1,1.25,1.5].map(scale=><option key={scale} value={scale}>{Math.round(scale*100)}%</option>)}
      </select><button type="button" onClick={()=>onChange({...preferences,uiScale:null})}>Reset UI scale</button><output aria-label="Applied UI scale">{Math.round((scaleStatus?.scale??1)*100)}% in this window</output></label>
      <small>Auto adapts to window size and fullscreen. Larger choices fit down if needed to keep controls reachable. Windows display scaling is unchanged.</small>
      {scaleStatus?.error&&<p role="alert">UI scaling could not be applied: {scaleStatus.error}</p>}
      <details className="forge-details">
        <summary>Share or import a theme</summary>
        <small>Share colors and links to map artwork and sounds. No media files are included. Open the same maps before importing.</small>
        <div className="button-row">
          <button onClick={()=>{
            try{downloadLocalText('Guilty-Spark.theme.json',exportThemeProfile(preferences),'application/json');setThemeMessage('Theme download requested.');}
            catch(error){setThemeMessage((error as Error).message);}
          }}>Export theme</button>
          <label>Import theme <input type="file" accept=".json" onChange={async event=>{
            const input=event.currentTarget,file=input.files?.[0];
            if(!file)return;
            input.value='';setThemeFile('');
            try{
              if(file.size>16384)throw Error();
              const text=await file.text();
              const preview=importThemeProfile(text,preferences,()=>undefined,true);
              setThemeFile(text);
              setThemeMessage('Ready to apply '+themes.find(t=>t.id===preview.theme)?.title+'. Full import replaces artwork and menu sounds.');
            }catch{setThemeMessage('Choose a theme exported from Interface Studio.');}
          }}/></label>
          {themeFile&&<><button onClick={()=>applyTheme(false)}>Apply theme</button>
            <button onClick={()=>applyTheme(true)}>Colors only</button>
            <button onClick={()=>{setThemeFile('');setThemeMessage('');}}>Cancel</button></>}
        </div>
        <output role="status">{themeMessage}</output>
      </details>
      {homeModelSettings}
      <div className="interface-theme-grid">
        {themes.map((theme) => <button
          type="button" key={theme.id} aria-pressed={preferences.theme === theme.id}
          className={`interface-theme-option interface-theme-${theme.id}${preferences.theme === theme.id ? ' active' : ''}`}
          title={theme.description} onClick={() => onChange({ ...preferences, theme: theme.id })}>
          <span className="interface-swatch" aria-hidden="true" />
          <span className="interface-theme-copy"><strong>{theme.title}</strong><small>{theme.description}</small></span>
          {preferences.theme === theme.id && <Pill tone="green">Selected</Pill>}
        </button>)}
      </div>
      <div className="interface-behavior-settings" role="group" aria-label="Workspace behavior">
      <label className="interface-control"><input type="checkbox" checked={preferences.reducedMotion}
        onChange={(event) => onChange({ ...preferences, reducedMotion: event.target.checked })}/>
        Reduced motion and interface transitions</label>
      <label className="interface-control"><input type="checkbox" checked={preferences.workspaceTransitions} onChange={e=>onChange({...preferences,workspaceTransitions:e.target.checked})}/>Subtle workspace fades</label>
      <label className="interface-control"><input type="checkbox" checked={preferences.walkthroughEnabled} onChange={e=>onChange({...preferences,walkthroughEnabled:e.target.checked})}/>Guided workspace walkthrough</label>
      <label className="interface-control"><input type="checkbox" checked={preferences.shieldLoading} onChange={e=>onChange({...preferences,shieldLoading:e.target.checked})}/>Shield loading animation</label>
      <label className="interface-control"><input type="checkbox" checked={preferences.restoreWorkspaceLayout} onChange={e=>onChange({...preferences,restoreWorkspaceLayout:e.target.checked})}/>Restore my saved workspace layout on launch</label>
      </div>
      <small className="interface-palette-note"><button type="button" onClick={()=>setSection("window")}>Glass &amp; background</button> Use Header art for map images.</small>
    </section>
    <section className="analysis-card gs-glow-workshop" aria-label="Dark Glow colors">
      <h2><Palette size={19}/> Dark Glow</h2>
      <p>Choose your glow colors. Surfaces stay dark and text stays white.</p>
      {preferences.theme!=='dark-glow'&&<button type="button" className="primary" onClick={()=>onChange({...preferences,theme:'dark-glow'})}>Use Dark Glow</button>}
      <div className="gs-glow-color-grid">
        <label>Primary glow <input type="color" aria-label="Primary glow color" value={preferences.glowPrimary} onChange={e=>onChange({...preferences,glowPrimary:e.target.value})}/><code>{preferences.glowPrimary.toUpperCase()}</code></label>
        <label>Secondary glow <input type="color" aria-label="Secondary glow color" value={preferences.glowSecondary} onChange={e=>onChange({...preferences,glowSecondary:e.target.value})}/><code>{preferences.glowSecondary.toUpperCase()}</code></label>
      </div>
      <label className="interface-volume">Glow strength · {Math.round(preferences.glowIntensity*100)}%
        <input type="range" aria-label="Glow strength" min="0" max="100" step="1" value={Math.round(preferences.glowIntensity*100)} onChange={e=>onChange({...preferences,glowIntensity:Number(e.target.value)/100})}/>
      </label>
      <div className="gs-glow-preview" aria-label="Glow color preview"><span>PRIMARY</span><span>SECONDARY</span></div>
      <button type="button" onClick={()=>onChange({...preferences,glowPrimary:DEFAULT_INTERFACE.glowPrimary,glowSecondary:DEFAULT_INTERFACE.glowSecondary,glowIntensity:DEFAULT_INTERFACE.glowIntensity})}>Reset glow colors</button>
    </section>
    </>}
    {section==='window'&&<>
    <section className="analysis-card gs-panel-appearance">
      <h2>Menus &amp; panels</h2>
      <label><input type="checkbox" checked={preferences.frostedPanels} onChange={event=>onChange({...preferences,frostedPanels:event.target.checked, panelOpacity:event.target.checked&&preferences.panelOpacity===100?DEFAULT_INTERFACE.panelOpacity:preferences.panelOpacity})}/>Frosted glass</label>
      <div className="gs-panel-sample" aria-hidden="true">
        <div className="gs-panel-sample-menu"><strong>Workspaces</strong><span>Level Editor</span><span>Tag Browser</span></div>
      </div>
      <label>Glass color
        <input aria-label="Glass color" type="color" value={preferences.glassColor} disabled={!preferences.frostedPanels}
          onChange={e=>onChange({...preferences,glassColor:e.target.value})}/>
      </label>
      <label>Panel opacity &middot; {!preferences.frostedPanels ? 'Solid' : preferences.panelOpacity + '%'}
        <input aria-label="Panel opacity" type="range" min="42" max="100" value={preferences.frostedPanels?preferences.panelOpacity:100}
          onChange={event=>onChange({...preferences,panelOpacity:event.target.valueAsNumber,frostedPanels:true})}/>
      </label>
      <label>Background blur &middot; {preferences.panelBlur}px
        <input aria-label="Panel blur" type="range" min="0" max="32" value={preferences.panelBlur} disabled={!preferences.frostedPanels||preferences.panelOpacity===100}
          onChange={event=>onChange({...preferences,panelBlur:event.target.valueAsNumber})}/>
      </label>
      <div className="button-row">
        <button type="button" onClick={()=>onChange({...preferences,glassColor:DEFAULT_INTERFACE.glassColor,panelOpacity:DEFAULT_INTERFACE.panelOpacity,panelBlur:DEFAULT_INTERFACE.panelBlur,frostedPanels:true})}>Reset glass</button>
        <button type="button" onClick={()=>onChange({...preferences,frostedPanels:false})}>Use solid panels</button>
      </div>
      <small>Adjust the glass behind menus, drawers and cards. Text stays sharp. System transparency settings can force solid panels.</small>
    </section>
    <section className="analysis-card gs-panel-appearance gs-wallpaper-settings">
      <h2><ImageIcon size={16}/> Workspace background</h2>
      {preferences.bitmapBackground&&bitmapUrl&&<p>Map art is covering your usual background. <button onClick={()=>onChange({...preferences,bitmapBackground:false})}>Restore workspace background</button></p>}
      {background.hasImage&&<div className="gs-wallpaper-preview" role="img" aria-label="Workspace background preview"/>}
      <div className="button-row">
        <button type="button" disabled={background.busy} onClick={()=>document.getElementById('gs-wallpaper-file')?.click()}>
          {background.busy?'Loading…':background.hasImage?'Change image':'Choose image'}
        </button>
        <input hidden id="gs-wallpaper-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>{
          const file=event.target.files?.[0];event.target.value='';if(file)void background.choose(file);
        }}/>
        {background.hasImage&&<button type="button" disabled={background.busy} onClick={()=>void background.choose(null)}>Remove image</button>}
      </div>
      <small>PNG, JPEG or WebP up to 16 MB. Saved on this device only.</small>
      {background.error&&<small role="alert">{background.error}</small>}
      <label>Background dimming &middot; {preferences.backgroundDim}%
        <input aria-label="Background dimming" type="range" min="0" max="90" value={preferences.backgroundDim}
          onChange={event=>onChange({...preferences,backgroundDim:event.target.valueAsNumber})}/>
      </label>
      <small>Keep Window transparency at 0% to hide apps behind Spark. Use Panel opacity for easier reading.</small>
    </section>
    <section className="analysis-card gs-window-appearance">
      <h2>Window glass</h2>
      <label className="interface-control"><input type="checkbox" disabled={!native} checked={desktopOrb===true} onChange={event=>setDesktopOrb(event.target.checked)}/>Show desktop Spark companion</label>
      <small>Optional shortcut to Open Work. Drag to move; Esc or × hides it. Uses your saved monitor portrait.</small>
      <p>Adjust the window’s controls, panels, text and viewport. The Spark corner emblem stays solid.</p>
      <label>Window transparency · {Math.round((1-preferences.windowOpacity)*100)}%
        <input aria-label="Whole window transparency" type="range" min="0" max="90" step="1" value={Math.round((1-preferences.windowOpacity)*100)} onChange={e=>onChange({...preferences,windowOpacity:1-Number(e.target.value)/100})}/>
      </label>
      <label>Window tint <input aria-label="Whole window tint" type="color" value={preferences.windowTint} onChange={e=>onChange({...preferences,windowTint:e.target.value})}/></label>
      <label>Tint strength · {Math.round(preferences.windowTintStrength*100)}%
        <input aria-label="Window tint strength" type="range" min="0" max="50" step="1" value={Math.round(preferences.windowTintStrength*100)} onChange={e=>onChange({...preferences,windowTintStrength:Number(e.target.value)/100})}/>
      </label>
      <button onClick={()=>onChange({...preferences,windowOpacity:1,windowTintStrength:0})}>Reset window glass</button>
      <small>Ctrl+Alt+O restores full opacity and clears the tint. These settings stay on this device.</small>
    </section></>}
    {section==='art'&&<section className="analysis-card interface-bitmap-workshop">
      <h2><ImageIcon size={19}/> Header & workspace image</h2>
      <p>Search the open map for artwork. Use the same artwork and tint on your top bar and workspace. Your usual background returns when you switch maps.</p>
      {bitmapTags.length ? <>
        <input type="search" value={bitmapQuery} maxLength={160} onChange={e=>setBitmapQuery(e.target.value)} placeholder="Search bitmap names…" aria-label="Search local Halo bitmaps" />
        <select aria-label="Select owned bitmap tag" value={selectedBitmap?.id??''} onChange={e=>setChosenBitmap(e.target.value?Number(e.target.value):null)}>
          <option value="">{eligible.length ? "Choose an image" : "No images match"}</option>
          {eligible.map(tag=><option key={tag.id} value={tag.id}>{tag.path.split(/[\\/]/).at(-1)} · {tag.path}</option>)}
          {selectedBitmap && !eligible.includes(selectedBitmap) &&
            <option value={selectedBitmap.id}>{selectedBitmap.path}</option>}
        </select>
        {bitmaps.length>100 && <small>Showing the first 100 of {bitmaps.length}. Type part of an image name to narrow the list.</small>}
        <ArtActions key={JSON.stringify([bitmapProject?.id,textureResourceScope(bitmapProject?.source),selectedBitmap?.id])}
          project={bitmapProject} tagId={selectedBitmap?.id} saved={preferences.bitmap} busy={bitmapLoading}
          chooseBorder={onChooseBorder} choose={onChooseBitmap} clear={()=>{onClearBitmap();setChosenBitmap(null);}}/>
      </> : <p>Open a Halo map with bitmap tags to choose an image. <button onClick={onOpenMap}>Open a map</button></p>}
      {preferences.bitmapBackground&&<button type="button" onClick={()=>onChange({...preferences,bitmapBackground:false})}>Restore workspace background</button>}
      <p role="status" className="interface-bitmap-status"><ShieldCheck size={14}/>{bitmapStatus}</p>
      {layer&&<fieldset className="art-layout">
        <legend>Border layer</legend>
        <div className="art-layout-tools">
          <select aria-label="Border placement" value={layer.target}
            onChange={e=>setBorder({target:e.target.value as BorderLayer['target']})}>
            <option value="both">Top bar and workspace</option><option value="header">Top bar</option><option value="workspace">Workspace</option>
          </select>
          <button type="button" onClick={()=>setBorder(null)}>Remove border</button>
        </div>
        {borderPreview?<div aria-label="Border preview" role="img" style={{height:72,
          borderImage:'url("'+borderPreview+'") '+layer.slice+'% / '+layer.width+'px stretch',opacity:layer.opacity/100}}/>:<small role="status">{borderStatus}</small>}
        <small>Keep the corners fixed and stretch the edges. The center stays clear.</small>
        {([['slice','Corner slice',1,49,'%'],['width','Thickness',1,64,'px'],['inset','Inset',0,64,'px'],['opacity','Opacity',0,100,'%']] as const).map(([key,name,min,max,unit])=>
          <label key={key}>{name}<input aria-label={name} type="range" min={min} max={max} value={layer[key]}
            onChange={e=>setBorder({[key]:e.target.valueAsNumber})}/><output>{layer[key]}{unit}</output></label>)}
        <details>
          <summary>Crop border image</summary>
          {borderPreview&&<img className="border-source-preview" alt="Cropped border" src={borderPreview}/>}
          {(['left','top','right','bottom'] as const).map((key,i)=>
            <label key={key}>Crop {key}<input aria-label={'Crop '+key} type="range" min={0}
              max={99-layer.crop[(['right','bottom','left','top'] as const)[i]]} value={layer.crop[key]}
              onChange={e=>setBorder({crop:{...layer.crop,[key]:e.target.valueAsNumber}})}/><output>{layer.crop[key]}%</output></label>)}
          <button type="button" onClick={()=>setBorder({crop:{left:0,top:0,right:0,bottom:0}})}>Reset crop</button>
        </details>
      </fieldset>}
      {bitmapUrl && <fieldset className="art-layout">
        <legend>Artwork layout</legend>
        <div className="art-layout-tools">
          {preferences.bitmapBackground&&<select aria-label="Edit artwork on" value={artTarget} onChange={e=>setEditWorkspace(e.target.value==='workspaceFrame')}>
            <option value="headerFrame">Top bar</option><option value="workspaceFrame">Workspace</option>
          </select>}
          <select aria-label="Image fit" value={framing.fit} onChange={e=>updateFrame({fit:e.target.value as ArtFrame['fit']})}>
            <option value="cover">Fill area</option><option value="contain">Show whole image</option><option value="tile">Repeat at original size</option>
          </select>
          <button type="button" onClick={()=>updateFrame(DEFAULT_INTERFACE[artTarget])}>Reset layout</button>
        </div>
        <small>Choose a point on the image or move the sliders to align the artwork.</small>
        <div className="art-anchor" onPointerDown={event=>{
          const box=event.currentTarget.getBoundingClientRect();
          if(event.button!==0||!box.width||!box.height)return;
          updateFrame({x:Math.round(100*(event.clientX-box.left)/box.width),y:Math.round(100*(event.clientY-box.top)/box.height)});
        }}>
          <img className="interface-art-thumbnail" draggable={false} src={bitmapUrl} alt="Applied header artwork preview"/>
          <span style={{left:framing.x+'%',top:framing.y+'%'}}/>
        </div>
        {(['x','y'] as const).map(axis=><label key={axis}>{axis==='x'?'Horizontal':'Vertical'}
          <input type="range" min="0" max="100" value={framing[axis]} onChange={e=>updateFrame({[axis]:e.target.valueAsNumber})}/>
          <output>{framing[axis]}%</output></label>)}
      </fieldset>}
    </section>}
    {section==='sounds'&&<section className="analysis-card interface-sound-workshop">
      <h2><AudioLines size={19}/> Sound workshop · local Halo sources</h2>
      <p>Choose a sound from the open map, play a sample, then assign it to a menu event.</p>
      {soundSource&&soundTags.length ? <div className="interface-audio-picker">
        <label>Find sounds in {soundSource.title}<input type="search" value={soundQuery} onChange={event=>setSoundQuery(event.target.value)} placeholder="Search sound names…" /></label>
        <select aria-label="Map sound" value={assignTag?.id??''} onChange={event=>setSoundTag(event.target.value?Number(event.target.value):null)}>
          <option value="">{sounds.length?'Choose a sound':'No sounds match'}</option>
          {sounds.map(tag=><option key={tag.id} value={tag.id}>{tag.path}</option>)}
        </select>
        {assignTag && <Sound projectId={soundSource.id} tagId={assignTag.id} sourceHash={soundSource.hash} onResources={onSoundResources} onAssign={(cue,ref)=>{onAssignSound(cue,ref);setAudioStatus(eventLabels[cue]+' sound assigned.'+(preferences.uiAudioEnabled?'':' Enable menu sounds to hear it while you work.'));}}/>}
      </div> : <button onClick={onOpenMap}>Open a map with sounds</button>}
      <div className="interface-sound-options">
      <label className="interface-control"><input type="checkbox" aria-label="Character greeting on launch" checked={preferences.launchVoiceEnabled} onChange={e=>onChange({...preferences,launchVoiceEnabled:e.target.checked})}/>Character greeting on launch</label>
      <label className="interface-volume">Launch voice · {Math.round(preferences.launchVoiceVolume*100)}%<input aria-label="Launch voice volume" type="range" min={0} max={100} value={Math.round(preferences.launchVoiceVolume*100)} onChange={e=>onChange({...preferences,launchVoiceVolume:Number(e.target.value)/100})}/></label>
      <label className="interface-control">
        <input type="checkbox" checked={preferences.uiAudioEnabled}
          onChange={(e) => {setAudioStatus(e.target.checked?'Menu sounds enabled.':'Menu sounds muted. You can still preview a sound.');onChange({ ...preferences, uiAudioEnabled: e.target.checked });}}/>
        {preferences.uiAudioEnabled ? <Volume2 size={16}/> : <VolumeX size={16}/>} Enable optional menu sounds
      </label>
      <label className="interface-volume">UI sound volume · {Math.round(preferences.uiVolume * 100)}%
        <input aria-label="UI sound volume" type="range" min={0} max={100} value={Math.round(preferences.uiVolume*100)}
          onChange={(e) => onChange({ ...preferences, uiVolume: Number(e.target.value)/100 })}/>
      </label>
      </div>
      <small className="interface-voice-status" role="status">{launchVoiceStatus} Choose your character under Appearance. Windows uses linked original campaign PCM/ADPCM; unsupported dialogue stays silent.</small>
      <div className="interface-cue-list">
        {cueNames.map((cue) => <div className="interface-cue-row" key={cue}>
          <span><strong>{eventLabels[cue]}</strong><small>{preferences.cues[cue]?.label ?? 'Silent · no sound assigned'}</small></span>
          <button aria-label={eventLabels[cue] + ' sound preview'} disabled={!preferences.cues[cue]} onClick={() => {setAudioStatus('Loading sound…');void onPreview(cue).then(()=>setAudioStatus('Playing '+eventLabels[cue].toLowerCase()+' sound.'),error=>setAudioStatus(String(error)));}} type="button">Preview</button>
          <button disabled={!preferences.cues[cue]} type="button" onClick={() => onChange({ ...preferences, cues: { ...preferences.cues, [cue]: undefined } })}>Clear</button>
        </div>)}
      </div>
      {audioStatus && <p role="status">{audioStatus}</p>}
      <button className="small-button" type="button" disabled={!canBrowseSounds} onClick={onOpenTags}>
        <ExternalLink size={14}/> Browse imported sound tags
      </button>
      {!canBrowseSounds && <p className="subtle">Open a map to assign its sounds. Menu sounds are opt-in.</p>}
    </section>}
    </div>
    <p className="interface-local"><ShieldCheck size={14}/> All preferences stay on this device. Stock Halo source files remain unchanged.</p>
  </div>;
}
