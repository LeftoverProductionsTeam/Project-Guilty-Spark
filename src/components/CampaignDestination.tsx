import {useRef, useState} from 'react';
import type {SharedMapChoice} from '../sharedMaps';
import {call} from '../api';
import {validCampaignLevel} from '../creatorStudio';
import {scenarioSlug} from '../hceekSourcePack';

export const campaignOrderHint='Forerunner co-op repeats a standalone map outside the campaign order. Choose a next map to continue the story.';

export function CampaignDestination({version,mapName,value,label,choose,optional=false}:{
  version:13|609;mapName?:string;value:string;label:string;choose:(name:string)=>void;optional?:boolean;
}){
  const [draft,setDraft]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [levels,setLevels]=useState<string[]>();
  const [local,setLocal]=useState<string[]>();
  const browseLocal=async()=>{
    setBusy(true);setMessage('');setLocal(undefined);
    try{
      const {maps,errors}=await call<{maps:SharedMapChoice[];errors:string[]}>('shared_map_choices',{builds:true});
      const names=maps.filter(m=>m.campaign&&m.version===version).map(m=>m.name.toLowerCase())
        .filter(name=>name!==current&&validCampaignLevel(name,version));
      setLocal([...new Set(names)].sort());
      if(!names.length)setMessage('Build or import another '+(version===13?'MCC':'Custom Edition')+' campaign map. '+(errors[0]??''));
    }catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  };
  const [busy,setBusy]=useState(false);
  const cancel=useRef(false);
  let current='';
  if(mapName){try{current=scenarioSlug(mapName);}catch{/* An unfinished project may not have a usable title yet. */}}
  const scan=async()=>{
    setBusy(true);setMessage('');setLevels(undefined);
    try{
      const matches=(await call<string[]>('installed_campaign_levels',{version})).filter(name=>name!==current);
      setLevels(matches);
      if(!matches.length)setMessage('No other '+(version===13?'MCC':'Custom Edition')+' campaign maps found. Install a campaign or enter its map name.');
    }catch(error){setMessage(String(error));}
    finally{setBusy(false);}
  };
  const apply=(input:string)=>{
    const name=input.trim().toLowerCase().replace(/\.map$/,'');
    setDraft(null);
    if(name===current&&name){setMessage('Choose a different map. This is the current mission.');return;}
    if(!(optional&&!input.trim())&&!validCampaignLevel(name)){
      setMessage('Use 1–31 letters, digits, dashes or underscores. Start with a letter or digit. The destination has not changed.');return;
    }
    if(name&&!validCampaignLevel(name,version)){
      setMessage(name+'.map holds shared game resources. Choose a campaign map instead.');return;
    }
    setMessage('');
    if(name!==value)choose(name);
  };
  return <>
    <label>Next map{optional?' (optional)':''}
      <input aria-label={label} placeholder={optional?'Use campaign order':'Map name'} value={draft??value}
        onChange={event=>{setDraft(event.target.value);setMessage('');}}
        onKeyDown={event=>{
          if(!event.nativeEvent.isComposing&&(event.key==='Enter'||event.key==='Escape')){
            event.preventDefault();event.stopPropagation();cancel.current=event.key==='Escape';event.currentTarget.blur();
          }
        }}
        onBlur={()=>{
          if(!cancel.current&&draft!==null)apply(draft);
          cancel.current=false;setDraft(null);
        }}/>
    </label>
    <button type="button" disabled={busy} onClick={scan}>{busy?'Checking maps…':levels?'Refresh campaigns':'Browse Forerunner campaigns'}</button>
    <button type="button" disabled={busy} onClick={browseLocal}>{local?'Refresh Spark maps':'Browse Spark maps'}</button>
    {!!local?.length&&<label>Built and imported campaigns
      <select aria-label="Spark campaign map" value={local.includes(value)?value:''} onChange={e=>apply(e.target.value)}>
        <option value="" disabled>Choose a map…</option>
        {local.map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>}
    {!!levels?.length&&<label>Installed campaigns
      <select aria-label="Installed campaigns" value={levels.includes(value)?value:''} onChange={e=>apply(e.target.value)}>
        <option value="" disabled>Choose a map…</option>
        {levels.map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>}
    {message&&<small role="status">{message}</small>}
    <small>{value?(version===609?'For a private test, install '+value+'.map in Forerunner’s CE campaigns. Play copies the installed version.':'Install '+value+'.map alongside this mission on each player’s PC. Forerunner needs both maps to continue.'):optional?campaignOrderHint:'Choose the next campaign map before building.'}</small>
  </>;
}
