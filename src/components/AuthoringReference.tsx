import {useEffect,useMemo,useRef,useState} from 'react';
import {call} from '../api';
import type {CompanionRuntimeDiscovery} from '../runtimeWorkbench';
import type {RuntimeRegistration} from '../types';

type Catalog=NonNullable<CompanionRuntimeDiscovery['authoring']>;
type Item={name:string;description:string;detail?:string;insert?:string};

function referenceRows(data:Catalog) {
  const functions:Item[]=data.map_functions.map(f=>({
    name:f.name,insert:f.name,
    description:[f.usage??f.parameters?.join(' · '), 'Returns '+f.returns,
      f.min_args===f.max_args?f.min_args+' arguments':f.min_args+'–'+(f.max_args??'many')+' arguments',
      f.download_allowed?'':'Unavailable in downloaded maps'].filter(Boolean).join(' · '),
    detail:f.help,
  }));
  const settings:Item[]=data.runtime_settings.map(s=>({name:s.name,
    description:s.type+' · Default '+(s.default_text||'(empty)')+
      (s.choices?.length?' · Choices '+s.choices.map(v=>v||'(empty)').join(', '):''),detail:s.help}));
  const requirements:Item[]=data.map_requirements.map(r=>({name:r.name,description:'Map scope · '+r.scope}));
  const tools:Item[]=[];
  function visit(name:string,value:unknown) {
    if(value==null)return;
    if(typeof value==='object'){
      for(const [key,child] of Object.entries(value))visit(name?name+' › '+key.replaceAll('_',' '):key.replaceAll('_',' '),child);
    }else tools.push({name,description:String(value)});
  }
  for(const [name,value] of Object.entries(data)){
    if(!['schema','contract_version','commit','map_functions','map_requirements','runtime_settings'].includes(name))
      visit(name.replaceAll('_',' '),value);
  }
  return {'Script functions':functions,'Map requirements':requirements,'Runtime settings':settings,'Tool support':tools};
}

export function AuthoringReference({discovery,insert}:{discovery:CompanionRuntimeDiscovery;insert?:(name:string)=>void}){
  const [query,setQuery]=useState(''),[section,setSection]=useState<keyof ReturnType<typeof referenceRows>>('Script functions');
  const [index,setIndex]=useState(0);
  const groups=useMemo(()=>discovery.authoring?referenceRows(discovery.authoring):null,[discovery]);
  if(discovery.authoringIssue)return <p role="alert">{discovery.authoringIssue}</p>;
  if(!groups)return <p>This build did not supply an authoring catalog.</p>;
  const words=query.trim().toLowerCase().split(/\s+/);
  const matches=groups[section].filter(row=>words.every(word=>
    [row.name,row.description,row.detail].some(value=>value?.toLowerCase().includes(word))));
  const item=matches[index];
  return <section aria-label="Forerunner authoring reference" className="analysis-card">
    <strong>Forerunner authoring · {discovery.capabilities.build.commit}</strong>
    <label className="field-label">Browse
      <select value={section} onChange={e=>{setSection(e.target.value as typeof section);setIndex(0);setQuery('');}}>
        {Object.entries(groups).map(([name,rows])=><option key={name} value={name}>{name} ({rows.length})</option>)}
      </select>
    </label>
    <label className="field-label">Search {section.toLowerCase()}
      <input type="search" value={query} onChange={e=>{setQuery(e.target.value);setIndex(0);}}/>
    </label>
    {section==='Runtime settings'&&<small>These defaults belong to the player or server. Change them in Forerunner. They do not override the map.</small>}
    {section==='Map requirements'&&<small>Only require features used by this map. Check the map type and target build before launching.</small>}
    {item?<div style={{overflowWrap:'anywhere'}}>
      <select aria-label="Matching entries" style={{width:'100%'}} size={Math.min(5,Math.max(2,matches.length))}
        value={index} onChange={e=>setIndex(Number(e.target.value))}>
        {matches.map((row,i)=><option key={i} value={i}>{row.name}</option>)}
      </select>
      <small>{matches.length} matches</small>
      <p><strong>{item.name}</strong> · {item.description}</p>
      {item.detail&&<p>{item.detail}</p>}
      {insert&&item.insert&&<button type="button" onClick={()=>insert(item.insert!)}>Insert function name</button>}
    </div>:<p>No matches. Try a shorter name or another category.</p>}
  </section>;
}

export function ScriptReference({insert}:{insert?:(name:string)=>void}){
  const [profiles,setProfiles]=useState<RuntimeRegistration[]>([]);
  const [selected,setSelected]=useState('');
  const [result,setResult]=useState<CompanionRuntimeDiscovery>();
  const [message,setMessage]=useState('');
  const [open,setOpen]=useState(false);
  const serial=useRef(0);
  useEffect(()=>{
    if(!open)return;
    function refresh(){
      const token=++serial.current;
      setProfiles([]);setResult(undefined);setMessage('Checking reviewed profiles…');
      void call<RuntimeRegistration[]>('list_runtime_registrations').then(rows=>{
        if(token!==serial.current)return;
        const reviewed=rows.filter(p=>p.runtimeId==='openCe'&&p.reviewedCompanion?.capabilities.process_entrypoints.includes('--spark-authoring'));
        setProfiles(reviewed);
        setMessage(reviewed.length?'':'Save and inspect a Forerunner profile, then read its capabilities and review the build.');
      }).catch(e=>{if(token===serial.current)setMessage(String(e));});
    }
    refresh();
    window.addEventListener('guilty-spark-runtime-connections-changed',refresh);
    return ()=>{serial.current++;window.removeEventListener('guilty-spark-runtime-connections-changed',refresh);};
  },[open]);
  const profile=profiles.find(p=>p.id===selected)??profiles[0];
  useEffect(()=>{
    const pin=profile?.reviewedCompanion;
    if(!open||!pin)return;
    const token=++serial.current;
    setMessage('Reading this build’s authoring tools…');
    void call<CompanionRuntimeDiscovery>('inspect_companion_runtime',{requireReviewed:true,registrationId:profile.id,expectedExecutableSha256:pin.executableSha256}).then(data=>{
      if(token!==serial.current)return;
      if(data.registrationId!==profile.id||data.executableSha256!==pin.executableSha256||
        data.dependencySha256!==pin.dependencySha256||data.capabilities.build.commit!==pin.capabilities.build.commit)
        throw Error('The installed runtime changed. Review this profile again.');
      setResult(data);setMessage('');
    }).catch(e=>{if(token===serial.current)setMessage(String(e));});
    return ()=>{serial.current++;};
  },[open,profile]);
  return <details open={open} onToggle={event=>{setOpen(event.currentTarget.open);if(!event.currentTarget.open){setResult(undefined);setProfiles([]);}}}>
    <summary>Forerunner script reference</summary>
    {profiles.length>1&&<label>Reviewed runtime<select value={profile.id} onChange={event=>{setResult(undefined);setSelected(event.target.value);}}>
      {profiles.map(p=><option key={p.id} value={p.id}>{p.executable}</option>)}
    </select></label>}
    {message&&<p role="status">{message}</p>}
    {result&&<AuthoringReference key={result.executableSha256} discovery={result} insert={insert}/>}
  </details>;
}
