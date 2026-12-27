import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ArrowDown, ArrowUp, Download, Plus, RefreshCw, Trash2} from 'lucide-react';
import {call, native} from '../api';
import {COOP_DIFFICULTIES, COOP_LABELS, compareCoopSchedule, coopHostLevels, coopLevelLabel, coopPreset,
  coopRotationIssue, readCoopPreset, supportsCoopRotation, validCoopLevel, type CoopMission} from '../coopRotation';
import {saveGameTypeFile} from '../multiplayerSetup';
import type {RuntimeRegistration} from '../types';
import type {CompanionRuntimeDiscovery} from '../runtimeWorkbench';
import {Notice, Pill} from './ui';

async function readMissions(profile:RuntimeRegistration) {
  const pin=profile.reviewedCompanion;
  if (!pin) throw Error('Review this Forerunner build in Games & tools first.');
  const request={registrationId:profile.id,expectedExecutableSha256:pin.executableSha256};
  const data=await call<CompanionRuntimeDiscovery>('inspect_companion_runtime',{...request,requireReviewed:true,includeCoopMissions:true});
  if (data.registrationId!==profile.id || data.executableSha256!==pin.executableSha256 ||
      data.dependencySha256!==pin.dependencySha256 || data.capabilities.build.commit!==pin.capabilities.build.commit)
    throw Error('Forerunner changed. Review the selected build again.');
  if (!supportsCoopRotation(data.authoring?.dedicated_coop_rotation))
    throw Error(data.authoringIssue || 'This build does not offer a dedicated co-op schedule. Choose a compatible Forerunner build.');
  if (!Array.isArray(data.coopMissions)) throw Error('This editor needs an update to find campaign missions.');
  return {levels:data.coopMissions.filter(validCoopLevel),issue:data.coopMissionIssue};
}

export default function CoopRotationEditor({rows,change,setup}:{
  rows:CoopMission[];
  change:(next:CoopMission[],description:string)=>void;
  setup:()=>void;
}) {
  const [profiles,setProfiles]=useState<RuntimeRegistration[]>([]);
  const [selected,setSelected]=useState('');
  const [local,setLocal]=useState<string[]>();
  const [host,setHost]=useState<string[]>();
  const [mission,setMission]=useState('');
  const [search,setSearch]=useState('');
  const presetPicker=useRef<HTMLInputElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState<{key:string;message:string}>();
  const rowKey=JSON.stringify(rows);
  const current=useRef({rowKey,change});
  useLayoutEffect(()=>{current.current={rowKey,change};},[rowKey,change]);
  const [comparison,setComparison]=useState<{key:string;difficulties:string[]}>();
  const epoch=useRef(0);
  const profile=profiles.find(p=>p.id===selected);
  const levels=host??local??[];
  const available=new Set(levels);
  const query=search.trim().toLowerCase();
  const matches=query?levels.filter(level=>coopLevelLabel(level).toLowerCase().includes(query)):levels;
  const visible=matches.slice(0,200);
  const next=visible.includes(mission)?mission:visible[0]??'';
  const missing=rows.some(row=>!available.has(row.level));
  const issue=coopRotationIssue(rows);
  const reset=()=>{setSaved(undefined);setError('');setComparison(undefined);};
  useLayoutEffect(()=>()=>{epoch.current++;},[]);
  useEffect(()=>{
    if (!native) return;
    let cancelled=false;
    void call<RuntimeRegistration[]>('list_runtime_registrations').then(all=>{
      if (cancelled) return;
      const candidates=all.filter(r=>r.runtimeId==='openCe'&&r.reviewedCompanion?.capabilities.process_entrypoints.includes('--spark-authoring'));
      setProfiles(candidates);
      setSelected(candidates[0]?.id??'');
    }).catch(e=>{if(!cancelled)setError(String(e));});
    return ()=>{cancelled=true;};
  },[]);

  function commit(list:CoopMission[],label:string) {
    reset();
    const reason=coopRotationIssue(list);
    if (reason) { setError(reason); return; }
    // A preset may finish reading after another editor changed the project.
    // Use the latest committed change handler to preserve unrelated edits.
    current.current.change(list,label);
  }
  function move(index:number,offset:number) {
    const list=rows.slice(), dest=index+offset;
    if(dest<0||dest>=list.length)return;
    [list[index],list[dest]]=[list[dest],list[index]];
    commit(list,'Reorder co-op missions');
  }
  function edit(i:number,fields:Partial<CoopMission>) {
    const row={...rows[i],...fields};
    if (row.riding===undefined) delete row.riding;
    if (row.difficulty===undefined) delete row.difficulty;
    commit(rows.map((r,j)=>i===j?row:r),'Change co-op mission');
  }
  async function scan() {
    if (!profile) return;
    const token=++epoch.current;
    reset();setBusy(true);setLocal(undefined);setHost(undefined);setSearch('');
    try {
      const list=await readMissions(profile);
      if(token===epoch.current){setLocal(list.levels);setError(list.issue??'');}
    } catch(e){if(token===epoch.current)setError(String(e));}
    finally{if(token===epoch.current)setBusy(false);}
  }
  async function chooseHost(file:File) {
    const token=++epoch.current;
    reset();setBusy(true);setHost([]);setSearch('');
    try {
      if (file.size>1024*1024) throw Error('Choose a Forerunner map list under 1 MB.');
      const data=await file.text();
      if(token===epoch.current)setHost(coopHostLevels(JSON.parse(data)));
    } catch(e){if(token===epoch.current)setError(e instanceof SyntaxError?'Choose the map list from this host.':String(e));}
    finally{if(token===epoch.current)setBusy(false);}
  }
  async function importPreset(file:File) {
    const token=++epoch.current;
    reset();setBusy(true);
    try {
      if (file.size>8192) throw Error('Choose a small Spark co-op preset, without other server settings.');
      const additions=readCoopPreset(await file.text(),()=>crypto.randomUUID());
      if (token!==epoch.current) return;
      if (rowKey!==current.current.rowKey) throw Error('The order changed. Choose the preset again.');
      commit([...rows,...additions],'Append co-op preset');
    } catch(e){if(token===epoch.current)setError(String(e));}
    finally{if(token===epoch.current)setBusy(false);}
  }
  async function compare(file:File) {
    const token=++epoch.current;
    reset();setBusy(true);
    try {
      if (file.size>1024*1024) throw Error('Choose a rotation report under 1 MB.');
      const data=await file.text();
      if (token===epoch.current)setComparison({key:rowKey,difficulties:compareCoopSchedule(rows,JSON.parse(data))});
    } catch(e){if(token===epoch.current)setError(e instanceof SyntaxError?'Choose the rotation report from this host.':String(e));}
    finally{if(token===epoch.current)setBusy(false);}
  }
  async function save() {
    if (!profile||!local||!rows.length||missing||issue) return;
    const token=++epoch.current;
    reset();setBusy(true);
    try {
      const result=await saveGameTypeFile(coopPreset(rows,levels));
      if (token!==epoch.current||result==='cancelled') return;
      setSaved({key:rowKey,message:result==='saved'?'Saved and read back spark-coop.toml.':'Download requested. Check for spark-coop.toml.'});
    } catch(e){if(token===epoch.current)setError(String(e));}
    finally{if(token===epoch.current)setBusy(false);}
  }

  return <section className="analysis-card gs-coop" aria-label="Dedicated co-op missions">
    <div className="section-heading"><h2>Forerunner co-op</h2><Pill>{rows.length} / 64 missions</Pill></div>
    <p>Choose what a dedicated host plays after each mission. Save keeps this order in your project. Export creates a separate host preset.</p>
    <div className="button-row">
      {profiles.length>1&&<label>Forerunner build
        <select disabled={busy} value={selected} onChange={e=>{reset();setSelected(e.target.value);setLocal(undefined);setHost(undefined);}}>
          {profiles.map(p=><option key={p.id} value={p.id}>{p.root}</option>)}
        </select>
      </label>}
      {profile&&<button disabled={busy} onClick={()=>void scan()}><RefreshCw size={14}/>{local?'Refresh missions':'Find campaign missions'}</button>}
      <button disabled={busy} onClick={setup}>{profile?'Manage runtimes':'Connect & review Forerunner'}</button>
      <button disabled={busy||rows.length>=64} onClick={()=>presetPicker.current?.click()} title="Append missions from a Spark co-op preset">{rows.length?'Append preset':'Open preset'}</button>
      <input type="file" ref={presetPicker} hidden accept=".toml" aria-label="Spark co-op preset" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value='';if (file) void importPreset(file);
      }}/>
      {busy&&<small role="status">Checking campaign files…</small>}
    </div>
    {!native&&<Notice>Open the desktop app to check a Forerunner installation and export a host preset.</Notice>}
    {profile&&<small className="subtle">Reviewed build {profile.reviewedCompanion?.capabilities.build.commit.slice(0,10)} · {profile.root}</small>}
    {local&&<>
      <div className="button-row">
        <Pill>{host?'Host list':'Local campaign files'} · {levels.length}</Pill>
        {host&&<button disabled={busy} onClick={()=>{reset();setHost(undefined);setSearch('');}}>Use local missions</button>}
      </div>
      <details>
        <summary>Hosting on another computer?</summary>
        <label>Choose a saved Forerunner host map list from /api/maps
          <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
            const file=e.currentTarget.files?.[0];e.currentTarget.value='';if (file) void chooseHost(file);
          }}/>
        </label>
        <small>Only campaign names are read. This does not contact the host.</small>
      </details>
      {!levels.length&&!error&&<Notice>No local campaign maps found. Install campaign maps in Forerunner or choose a host list.</Notice>}
      {!!levels.length&&<div className="button-row">
        {levels.length>12&&<label>Search missions<input type="search" value={search} placeholder="Name or edition" onChange={e=>setSearch(e.target.value)}/></label>}
        <label>Campaign mission<select value={next} disabled={busy||!next} onChange={e=>setMission(e.target.value)}>
          {!visible.length&&<option value="">No matches</option>}
          {visible.map(level=><option key={level} value={level}>{coopLevelLabel(level)}</option>)}
        </select></label>
        {matches.length>visible.length&&<small>Showing the first {visible.length} of {matches.length}. Narrow your search to see more.</small>}
        <button disabled={busy||!next||rows.length>=64} onClick={()=>commit([...rows,{id:crypto.randomUUID(),level:next}],'Add co-op mission')}>
          <Plus size={14}/> Add mission
        </button>
      </div>}
    </>}
    {local&&missing&&<Notice>A saved mission is missing from this list. Choose its replacement or remove it before exporting.</Notice>}
    {!!rows.length&&<ol className="gs-coop-order">
      {rows.map((row,i)=><li key={row.id}>
        <div className="button-row">
          <strong>{i+1}. {coopLevelLabel(row.level)}</strong>
          <button disabled={busy||i===0} aria-label={'Move mission '+(i+1)+' earlier'} title="Move earlier" onClick={()=>move(i,-1)}><ArrowUp size={15}/></button>
          <button disabled={busy||i===rows.length-1} aria-label={'Move mission '+(i+1)+' later'} title="Move later" onClick={()=>move(i,1)}><ArrowDown size={15}/></button>
          <button disabled={busy} aria-label={'Remove mission '+(i+1)} title="Remove from schedule" onClick={()=>commit(rows.filter(r=>r.id!==row.id),'Remove co-op mission')}><Trash2 size={15}/></button>
        </div>
        <div className="studio-fields">
          {local&&!available.has(row.level)&&<small role="status">Missing mission</small>}
          {next&&next!==row.level&&<button disabled={busy} title={'Replace mission '+(i+1)+' and keep its rules'}
            onClick={()=>edit(i,{level:next})}>Use {coopLevelLabel(next)}</button>}
          <label>Difficulty<select disabled={busy} value={row.difficulty??''} onChange={e=>edit(i,{difficulty:COOP_DIFFICULTIES.find(d=>d===e.target.value)})}>
            <option value="">Host default</option>
            {COOP_DIFFICULTIES.map((d,k)=><option key={d} value={d}>{COOP_LABELS[k]}</option>)}
          </select></label>
          <label title="Applies to players standing on top of a vehicle. Seats work normally.">Carry standing riders
            <select disabled={busy} value={row.riding===undefined?'':String(row.riding)}
              onChange={e=>edit(i,{riding:e.target.value===''?undefined:e.target.value==='true'})}>
              <option value="">Host default</option><option value="true">Yes</option><option value="false">No</option>
            </select>
          </label>
        </div>
      </li>)}
    </ol>}
    {!!rows.length&&!local&&<small>Check the missions against a reviewed Forerunner build before exporting.</small>}
    {error||issue?<Notice>{error||issue}</Notice>:null}
    <button className="primary" disabled={busy||!local||!rows.length||missing||!!issue} onClick={()=>void save()}>
      <Download size={14}/> Export co-op preset
    </button>
    {saved&&<p role="status">{saved.key===rowKey?saved.message:'The export used an earlier order or rule. Export again to include your changes.'}</p>}
    {!!rows.length&&<details>
      <summary>Check a host’s saved order</summary>
      <label>Choose the rotation report saved from /api/rotation
        <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void compare(file);
        }}/>
      </label>
      <small>Compares the exact preset and shows the difficulty the host resolved for each mission. This does not check gameplay.</small>
      {comparison?.key===rowKey&&<p role="status">Order and overrides match this report. {comparison.difficulties.map((name,i)=>(i+1)+'. '+name).join(' · ')}</p>}
    </details>}
    <p className="subtle">Use spark-coop.toml as a separate configuration for the integrated Forerunner dedicated host. It requests an unlisted game. The host still needs the mission files.</p>
    <small>Exporting does not start a server, change existing settings or affect co-op hosted from the game menu.</small>
  </section>;
}
