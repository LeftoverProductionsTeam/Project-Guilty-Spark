import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {call,native} from '../api';
import type {RuntimeId} from '../types';
import {runtimeNames} from '../runtimeWorkbench';
import {Notice} from './ui';
interface Exported {forerunnerCheck?:{Ok:null}|{Err:string};output:string;sha256:string;bytes:number;cacheVersion:number;runtimeId:RuntimeId;reused:boolean;credits?:string;modeMetadata?:string;gameplayMode?:string;shareZip?:string}
interface Options {forerunnerSha256?:string|null;cacheVersion:number;runtimes:RuntimeId[]}
/** Explicit export uses the configured folder. It never installs or converts. */
export default function MapExport({projectId,buildId,runtimeId='mccSteam',onSave,onReview,inline=false}:{projectId:string;buildId:string;runtimeId?:RuntimeId;onSave?:()=>Promise<void>;onReview?:()=>void;inline?:boolean}){
  const [runtime,setRuntime]=useState<RuntimeId|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Exported|null>(null);
  const [open,setOpen]=useState(false),[options,setOptions]=useState<Options|null>(null),[optionsError,setOptionsError]=useState('');
  const [checkProfile,setCheckProfile]=useState('');
  const [retry,setRetry]=useState(0);
  const generation=useRef(0);
  useLayoutEffect(()=>{generation.current++;setCheckProfile('');setResult(null);setError('');setBusy(false);setRuntime(null);setOptions(null);setOptionsError('');return()=>{generation.current++;};},[projectId,buildId,runtimeId]);
  useEffect(()=>{
    if(!native||(!open&&!inline))return;
    let active=true;
    setOptionsError('');
    void call<Options>('storage_map_export_options',{projectId,buildId}).then(value=>{
      if(!active)return;
      setOptions(value);
      setRuntime(current=>current&&value.runtimes.includes(current)?current:
        value.runtimes.includes(runtimeId)?runtimeId:value.runtimes[0]??null);
    }).catch(reason=>{if(active){setOptions(null);setRuntime(null);setOptionsError(String(reason));}});
    return()=>{active=false;};
  },[open,inline,projectId,buildId,runtimeId,retry]);
  async function exportMap(share=false){
    if(!runtime||!options?.runtimes.includes(runtime)||busy)return;
    const current=generation.current;setBusy(true);setError('');setResult(null);
    try{await onSave?.();if(current!==generation.current)return;const value=await call<Exported>('storage_export_map',{projectId,buildId,runtimeId:runtime,...(share?{share:true}:{}),...(checkProfile&&checkProfile===options.forerunnerSha256?{checkForerunnerSha256:checkProfile}:{})});if(current===generation.current)setResult(value);}
    catch(reason){if(current===generation.current)setError(String(reason));}
    finally{if(current===generation.current)setBusy(false);}
  }
  const Container = inline ? "section" : "details", Heading = inline ? "h3" : "summary";
  return <Container className="map-export" onToggle={event=>{if (event.currentTarget instanceof HTMLDetailsElement) setOpen(event.currentTarget.open);}}><Heading>Export map or share…</Heading>
    <div className="button-row"><select aria-label="Map export runtime" disabled={busy||!runtime} value={runtime??''} onChange={e=>{setRuntime(e.target.value as RuntimeId);setResult(null);setError('');}}>
      {!runtime&&<option value="">{!native?'Desktop export only':options||optionsError?'No export destination':'Checking map format…'}</option>}
      {options?.runtimes.map(id=><option key={id} value={id}>{runtimeNames[id]}</option>)}
    </select><button disabled={!native||busy||!runtime} onClick={()=>void exportMap()}>{busy?'Verifying export…':'Export to mods folder'}</button><button disabled={!native||busy||!runtime} onClick={()=>void exportMap(true)}>Create mod ZIP</button></div>
    {options?.forerunnerSha256&&runtime&&<label title="Runs the reviewed Forerunner map checker on the exported map and matching mode file. Does not launch a game.">
      <input type="checkbox" disabled={busy} checked={checkProfile===options.forerunnerSha256}
        onChange={e=>setCheckProfile(e.target.checked?options.forerunnerSha256??'':'')}/>
      Check with Forerunner on export · {options.forerunnerSha256.slice(0,8)}
    </label>}
    {options&&(options.runtimes.length
      ?<small>Native cache {options.cacheVersion} · destinations match the cache format. {options.forerunnerSha256?'':'Review a Forerunner build with map checking to verify the exported pair.'}</small>
      :<Notice tone="info">Native cache {options.cacheVersion} has no compatible mod-folder destination. Build a compatible conversion to export.</Notice>)}
    {options?.cacheVersion===609&&<small>Custom Edition play requires the matching bitmaps.map, sounds.map, and loc.map banks.</small>}
    {onReview&&<button type="button" className="small-button" onClick={onReview}>Review conversion changes</button>}
    {optionsError&&<Notice tone="error">Couldn’t check export destinations. {optionsError} <button type="button" onClick={()=>setRetry(value=>value+1)}>Retry export check</button></Notice>}
    <small>Uses Settings → Storage. Keeps the native filename and original files. Credits travel with the export. Record creator and permission details in Preservation record before sharing.</small>
    {result&&<div role="status">{result.shareZip&&<><small>Your friend can open this ZIP in Online → Browse games → Shared map.</small><code>{result.shareZip}</code></>}<small>{result.reused?'Existing identical export verified.':'Native map exported and hash-verified.'}</small><code>{result.output}</code>{result.modeMetadata && <><small>Game mode · {({zombieSurvival:'Zombie survival',extraction:'Extraction',firefight:'Firefight',campaign:'Campaign',multiplayer:'Multiplayer'} as Record<string,string>)[result.gameplayMode??'']??'Unclassified'}</small><code>{result.modeMetadata}</code></>}{result.credits && <><small>Map attribution and permissions</small><code>{result.credits}</code></>}</div>}
    {result?.forerunnerCheck&&('Ok' in result.forerunnerCheck
      ? <small role="status">Forerunner accepted the exported map and mode. Gameplay still needs testing.</small>
      : <Notice tone="warning">Export saved. Forerunner check failed. {result.forerunnerCheck.Err}</Notice>)}
    {error&&<Notice tone="error">{error}</Notice>}
  </Container>;
}
