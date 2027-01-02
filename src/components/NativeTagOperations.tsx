import { currentTexture, subscribeTexture, decodeHaloDds } from '../haloDds';
import NativeParticles, {particlePage} from './NativeParticles';
import NativeVehicleFlight from './NativeVehicleFlight';
import NativeModelMarkers, { type VrPointPreview } from './NativeModelMarkers';
import NativeTransportAppend from './NativeTransportAppend';
import NativeFactionKits from './NativeFactionKits';
import NativeCommandLists from './NativeCommandLists';
import {gpuPageSizes} from '../gpuLightmap';
import {NATIVE_COMMAND_VIEW} from '../nativeOperations';
import type {NativeCommandDraft} from '../nativeOperations';
import NativeDevicePlacements from './NativeDevicePlacements';
import {NATIVE_DEVICE_VIEW} from '../nativeDevicePlacement';
import type {NativeDeviceView} from '../nativeDevicePlacement';
import NativeTriggerVolumes from './NativeTriggerVolumes';
import {NATIVE_VOLUME_VIEW} from '../nativeTriggerVolume';
import type {NativeVolumeView} from '../nativeTriggerVolume';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { call, native } from '../api';
import type { Project, OpenProject, NativeAssetImport, Vec3 } from '../types';
import type { HudDuplicateSource } from '../nativeHud';
import AssetSourceBrowser from './AssetSourceBrowser';
import {prepareAssetImport} from '../nativeAssetImport';
import {
  notifyNativeSource, campaignTacticalModes,campaignMccSearchReview,campaignEncounterStarts,
  type NativeCombatSource,
  type NativeOperation,
  nativeMajorUpgrades,
  type NativeEncounterAppend,
  type NativeTagContext,
  type NativeMachineSettings,
  type NativePreview,
  type NativeAccepted,
  type NativeDependencies,
} from '../nativeOperations';
import { Notice, Pill } from './ui';
import './nativeTools.css';
import BaboonTools from './BaboonTools';
import NativeSquadScaling from './NativeSquadScaling';
import NativeSquadBehaviorEditor from './NativeSquadBehavior';
import NativeSquadPatrol from './NativeSquadPatrol';
import NativeCutsceneCameras,{NativeObjectiveFlags} from './NativeCutsceneCameras';
import {NATIVE_CAMERA_VIEW} from '../nativeCutsceneCamera';
import type {NativeCameraView} from '../nativeCutsceneCamera';
import NativeStartingPositions from './NativeStartingPositions';
import {useMapState} from '../mapSession';
import {NATIVE_AI_START_VIEW,nativeAiStartMatches} from '../nativeAiStart';
import type {NativeAiStartView} from '../nativeAiStart';

type ImpactLinks = {
  effectPaths?: string[];
  effectLink?: (path:string)=>(()=>void)|undefined;
};
const flightInputs=[
  ['arming_time','Arming delay (s)'],['initial_velocity','Launch speed (units/s)'],
  ['final_velocity','Final speed (units/s)'],['minimum_velocity','Minimum speed (units/s)'],
  ['maximum_range','Maximum range (units)'],['guided_angular_velocity','Guided turn rate (°/s)'],
  ['air_gravity_scale','Air gravity multiplier'],['water_gravity_scale','Water gravity multiplier'],
] as const;

function NativeProjectileSettings(props:Parameters<typeof NativeProjectileImpacts>[0]){
  const {context,blocked,onPreview,onDraftChange}=props;
  const [flightMode,setFlightMode]=useState(false);
  const [edited,setEdited]=useState(false);
  const [draft,setDraft]=useState<Record<string,string>>({});
  const source=context.projectileFlight;
  if(!source)return <>{context.projectileFlightIssue&&<p role="status">Flight settings unavailable. {context.projectileFlightIssue}</p>}<NativeProjectileImpacts {...props}/></>;
  const flight={...source,values:{...source.values},timer:[...source.timer] as [number,number]};
  let valid=true;
  for(const [key,raw] of Object.entries(draft)){
    if(key==='start'){flight.start=raw;continue}
    const n=Number(raw);
    if(!raw.trim()||!Number.isFinite(Math.fround(n))||(n<0&&!key.endsWith('_gravity_scale')))valid=false;
    if(key==='short'||key==='long')flight.timer[key==='short'?0:1]=n;
    else flight.values[key]=n;
  }
  const [lo,hi]=flight.timer;
  const timerInvalid=(lo!==source.timer[0]||hi!==source.timer[1])&&(lo>hi||lo<0||(hi>0&&lo<1/30));
  const changed=JSON.stringify(source)!==JSON.stringify(flight);
  const update=(key:string,value:string)=>{setDraft({...draft,[key]:value});onDraftChange()};
  const input=(key:string,label:string,value:number)=><label key={key}>{label}
    <input type="number" min={key.endsWith('_gravity_scale')?undefined:0} step="any" value={draft[key]??value} onChange={e=>update(key,e.target.value)}/>
  </label>;
  return <>
    <label>Projectile settings<select disabled={blocked} value={flightMode?'flight':'impacts'} onChange={e=>{
      if((flightMode?changed||!valid:edited)&&!window.confirm('Discard pending projectile settings?'))return;
      setFlightMode(e.target.value==='flight');setDraft({});setEdited(false);onDraftChange();
    }}>
      <option value="impacts">Material impacts</option>
      <option value="flight">Flight and fuse</option>
    </select></label>
    {!flightMode?<NativeProjectileImpacts {...props} onDraftChange={()=>{setEdited(true);onDraftChange()}}/>:
      <fieldset className="native-control-settings" disabled={blocked||!!context.editIssue}>
        <legend>Flight and fuse</legend>
        <p className="subtle">Applies to every use of this projectile. Set both fuse times to zero to disable timed detonation.</p>
        <label>Start fuse<select value={flight.start} onChange={e=>update('start',e.target.value)}>
          <option value="immediately">On launch</option><option value="after_first_bounce">After first bounce</option><option value="when_at_rest">When stopped</option>
        </select></label>
        {flight.start==='after_first_bounce'&&<p role="status">In Forerunner the fuse waits for the projectile to stop or attach.</p>}
        <div className="studio-fields">
          {input('short','Shortest fuse (s)',source.timer[0])}{input('long','Longest fuse (s)',source.timer[1])}
          {flightInputs.map(([key,label])=>input(key,label,source.values[key]))}
        </div>
        {timerInvalid&&<p role="alert">Use zero for both times or set the shortest fuse to at least 0.034 seconds and no longer than the longest fuse.</p>}
        {!valid&&<p role="alert">Fill in every value. Only gravity multipliers can be negative.</p>}
        <button type="button" disabled={!changed||!valid||timerInvalid||!context.tagSha256} onClick={()=>{
          if(context.tagSha256)onPreview({kind:'projectileFlight',flight,sourceSha256:context.tagSha256});
        }}>Preview flight changes</button>
        <button type="button" disabled={!Object.keys(draft).length} onClick={()=>{setDraft({});onDraftChange()}}>Reset flight settings</button>
      </fieldset>}
  </>;
}

function InvaderBlocks({context,blocked,preview,invalidate}:{
  context:NativeTagContext;blocked:boolean;preview:(operation:NativeOperation)=>void;invalidate:()=>void;
}){
  const [query,setQuery]=useState('');
  const [block,setBlock]=useState('');
  const [changes,setChanges]=useState<Record<string,string>>({});
  const [arrayPath,setArrayPath]=useState('');
  const [copyRow,setCopyRow]=useState('1');
  const array=context.schemaBlocks?.find(b=>b.path===arrayPath)??context.schemaBlocks?.[0];
  const [editing,setEditing]=useState('');
  const [lookup,setLookup]=useState('');
  const [page,setPage]=useState(0);
  const [inventory,setInventory]=useState<{tags:[string,string][];skipped:number;truncated:boolean}>();
  const [loading,setLoading]=useState(false);
  const [issue,setIssue]=useState('');
  const browse=async(path:string)=>{
    setEditing(path);setLookup('');setPage(0);setIssue('');
    if(inventory||loading)return;
    setLoading(true);
    try{
      setInventory(await call('native_reference_inventory',{projectId:context.projectId,buildId:context.buildId}));
    }catch(error){setIssue(String(error))}finally{setLoading(false)}
  };
  const paths=useMemo(()=>{
    const original=context.schemaFields?.find(f=>f.path===editing)?.value??'';
    const suffix=original.slice(original.lastIndexOf('.')).toLowerCase();
    const self=context.tag.replaceAll('\\','/').toLowerCase();
    return (inventory?.tags??[]).map(([,path])=>path).filter(path=>
      path.toLowerCase()!==self&&(!original||path.toLowerCase().endsWith(suffix)));
  },[inventory,context,editing]);
  const resultPage=useMemo(()=>particlePage(paths,changes[editing]??'',lookup,page),[paths,changes,editing,lookup,page]);
  const groups=useMemo(()=>{
    const result=new Map<string,NonNullable<NativeTagContext['schemaFields']>>();
    const term=query.trim().toLowerCase().replaceAll(' ','_');
    for(const field of context.schemaFields??[]){
      if(!field.path.toLowerCase().includes(term)&&!(field.kind==='dependency'&&field.value.toLowerCase().includes(query.trim().toLowerCase())))continue;
      const name=field.path.slice(0,field.path.lastIndexOf(']')+1)||'General';
      const group=result.get(name)??[];
      group.push(field);result.set(name,group);
    }
    return result;
  },[query,context.schemaFields]);
  const current=groups.has(block)?block:groups.keys().next().value??'';
  const count=Object.keys(changes).length;
  const label=(path:string)=>path.replaceAll('_',' ').replaceAll('.',' › ');
  return <details>
    <summary>Native fields · {context.schemaFields?.length}{count?' · '+count+' changed':''}</summary>
    <p>Invader reads these settings from the working tag. Search all blocks or select one below. Other fields stay in the source.</p>
    {array&&<details>
      <summary>Add or duplicate a block row</summary>
      <fieldset disabled={blocked||!!context.editIssue||!context.tagSha256||!!count}>
        <label>Tag block<select value={array.path} onChange={e=>{setArrayPath(e.target.value);setCopyRow('1')}}>
          {context.schemaBlocks?.map(b=><option key={b.path} value={b.path}>{label(b.path)} ({b.count})</option>)}
        </select></label>
        <button type="button" onClick={()=>preview({kind:'schemaEdit',sourceSha256:context.tagSha256!,changes:{},append:{path:array.path,copyFrom:null}})}>Preview new row</button>
        {array.count>0&&<>
          <label>Row to duplicate (1–{array.count})<input type="number" min={1} max={array.count} step={1} value={copyRow} onChange={e=>setCopyRow(e.target.value)}/></label>
          <button type="button" disabled={!Number.isInteger(Number(copyRow))||Number(copyRow)<1||Number(copyRow)>array.count}
            onClick={()=>preview({kind:'schemaEdit',sourceSha256:context.tagSha256!,changes:{},append:{path:array.path,copyFrom:Number(copyRow)-1}})}>Preview duplicate row</button>
        </>}
      </fieldset>
      <small>{count?'Accept or discard your field edits first.':'New rows go at the end. Accept the preview to edit the new row before rebuilding.'}</small>
    </details>}
    <input aria-label="Search native fields" type="search" placeholder="Search all blocks" value={query} onChange={e=>setQuery(e.target.value)}/>
    {current?<label>Block<select value={current} onChange={e=>setBlock(e.target.value)}>
      {[...groups].map(([name,fields])=><option key={name} value={name}>{label(name)} ({fields.length})</option>)}
    </select></label>:<p>No matching fields.</p>}
    <fieldset disabled={blocked||!!context.editIssue} className="studio-fields">
      {groups.get(current)?.map(({path,kind,value,choices})=>{
        const shown=Object.hasOwn(changes,path)?changes[path]:value;
        const set=(v:string)=>{
          const next={...changes};
          if(v===value)delete next[path];else {setChanges({...next,[path]:v});invalidate();return;}
          setChanges(next);invalidate();
        };
        const title=label(current==='General'?path:path.slice(current.length+1));
        if(kind==='dependency')return <div key={path}>
          <button type="button" aria-label={'Choose reference '+path} onClick={()=>void browse(path)}>{title} · {shown||'Choose tag'}</button>
          {shown!==value&&<button type="button" onClick={()=>set(value)}>Restore {value||'empty reference'}</button>}
          {editing===path&&<>
            {loading&&<small>Reading working tags…</small>}
            {issue&&<small role="alert">{issue}</small>}
            {inventory&&<>
              <input type="search" aria-label="Search working tags" value={lookup} placeholder="Search working tags"
                onChange={e=>{setLookup(e.target.value);setPage(0)}}/>
              <select aria-label="Replacement working tag" value="" onChange={e=>{set(e.target.value);setEditing('')}}>
                <option value="" disabled>Choose from {resultPage.total} matches</option>
                {resultPage.rows.map(file=><option key={file} value={file}>{file}</option>)}
              </select>
              {resultPage.lastPage>0&&<div className="button-row">
                <button type="button" disabled={!resultPage.index} onClick={()=>setPage(resultPage.index-1)}>Previous</button>
                {resultPage.index+1} / {resultPage.lastPage+1}
                <button type="button" disabled={resultPage.index===resultPage.lastPage} onClick={()=>setPage(resultPage.index+1)}>Next</button>
              </div>}
              {(inventory.truncated||inventory.skipped>0)&&<small>Some working tags could not be listed.</small>}
              <small>Preview checks the tag type and linked files before you accept.</small>
            </>}
            <button type="button" onClick={()=>setEditing('')}>Close picker</button>
          </>}
        </div>;
        return <div key={path}><label title={path+' · '+kind}>{title}{/^(angle|euler)/.test(kind)?' (degrees)':''}
          {kind==='bitfield'?<input type="checkbox" checked={shown==='1'} onChange={e=>set(e.target.checked?'1':'0')}/>:
            choices.length?<select value={shown} onChange={e=>set(e.target.value)}>
              {choices.map(option=><option value={option} key={option}>{label(option)}</option>)}
            </select>:<input type="text" value={shown} placeholder={value} onChange={e=>set(e.target.value)}/>}
        </label>{shown!==value&&<button type="button" onClick={()=>set(value)}>Restore {value}</button>}</div>;
      })}
    </fieldset>
    <button type="button" disabled={blocked||!!context.editIssue||!context.tagSha256||!count}
      onClick={()=>preview({kind:'schemaEdit',changes,sourceSha256:context.tagSha256!})}>Preview native changes ({count})</button>
    {count>0&&<button type="button" disabled={blocked} onClick={()=>{setChanges({});invalidate()}}>Discard field edits</button>}
  </details>;
}

function NativeProjectileImpacts({ context, blocked, onPreview, onDraftChange, effectPaths=[], effectLink }: ImpactLinks & {
  context: NativeTagContext;
  blocked: boolean;
  onPreview: (operation: NativeOperation) => void;
  onDraftChange: () => void;
}) {
  const rows = context.projectileImpacts ?? [];
  const [search,setSearch]=useState('');
  const filtered=useMemo(()=>{
    const term=search.trim().toLowerCase().replaceAll('\\','/');
    return effectPaths.filter(p=>p.toLowerCase().includes(term)).slice(0,100);
  },[effectPaths,search]);
  const [draft, setDraft] = useState(rows[0]);
  const [values, setValues] = useState<Record<string,string>>({});
  const [chance, setChance] = useState(String(Number(((draft?.skipFraction ?? 0) * 100).toFixed(4))));
  if (!draft) return <p>No material responses were found in this projectile.</p>;
  const original = rows[draft.material];
  const source = original.tuning;
  const tuning = {...draft.tuning};
  const inputs = [
    ['angleMin','Min angle (°)',source.angle[0],90],
    ['angleMax','Max angle (°)',source.angle[1],90],
    ['speedMin','Min speed (units/s)',source.speed[0],Infinity],
    ['speedMax','Max speed (units/s)',source.speed[1],Infinity],
    ['angularNoise','Angle variation (°)',source.angularNoise,180],
    ['velocityNoise','Speed variation',source.velocityNoise,Infinity],
    ['parallelFriction','Rebound loss (%)',source.parallelFriction*100,100],
    ['perpendicularFriction','Slide loss (%)',source.perpendicularFriction*100,100],
    ['initialFriction','Pass-through loss (%)',source.initialFriction*100,100],
  ] as const;
  let valid = chance.trim() !== '' && Number(chance) >= 0 && Number(chance) <= 100;
  const skipFraction = Number(chance) / 100;
  const field = ([key,label,value,max]:typeof inputs[number]) => <label key={key}>{label}
    <input type="number" min={0} max={Number.isFinite(max)?max:undefined} step="any"
      value={values[key] ?? Number(value.toFixed(6))}
      onChange={event => {setValues({...values,[key]:event.target.value}); onDraftChange();}}/>
  </label>;
  for (const [key,,value,max] of inputs) {
    if (values[key] === undefined) continue;
    const n = Number(values[key]);
    if (!values[key].trim() || n < 0 || n > max || !Number.isFinite(Math.fround(n))) valid = false;
    if (n === value) continue;
    if (key === 'angleMin' || key === 'angleMax') tuning.angle = key === 'angleMin' ? [n,tuning.angle[1]] : [tuning.angle[0],n];
    else if (key === 'speedMin' || key === 'speedMax') tuning.speed = key === 'speedMin' ? [n,tuning.speed[1]] : [tuning.speed[0],n];
    else tuning[key] = max === 100 ? n / 100 : n;
  }
  if (tuning.angle[0] > tuning.angle[1] || tuning.speed[0] > tuning.speed[1]) valid = false;
  const changed = JSON.stringify(draft.effects)!==JSON.stringify(original.effects) || JSON.stringify(tuning) !== JSON.stringify(source) || draft.defaultResponse !== original.defaultResponse || draft.potentialResponse !== original.potentialResponse
    || Math.abs(skipFraction - original.skipFraction) > 0.0000005;
  const choices = {disappear:'Disappear', detonate:'Detonate', reflect:'Bounce', overpenetrate:'Pass through', attach:'Stick'};
  return <fieldset className="native-control-settings" disabled={blocked || !!context.editIssue}>
    <legend>Projectile impacts</legend>
    <label>Impact material<select value={draft.material} onChange={event => {
      if ((changed||!valid) && !window.confirm("Discard unaccepted changes to this material?")) return;
      const row = rows[Number(event.target.value)];
      setDraft(row); setValues({});
      setChance(String(Number((row.skipFraction * 100).toFixed(4))));
      onDraftChange();
    }}>{rows.map(row => <option key={row.material} value={row.material}>{row.name}</option>)}</select></label>
    <div className="studio-fields">
      {(['defaultResponse','potentialResponse'] as const).map(key => <label key={key}>
        {key === 'defaultResponse' ? 'Normal impact' : 'Alternate impact'}
        <select value={draft[key]} onChange={event => {
          setDraft({...draft,[key]:event.target.value});
          onDraftChange();
        }}>{Object.entries(choices).map(([id,label]) => <option key={id} value={id}>{id === 'disappear' && key === 'potentialResponse' ? 'Use normal impact' : label}</option>)}</select>
      </label>)}
      <label>Skip alternate (%)<input type="number" min={0} max={100} step="any" value={chance}
        onChange={event => {setChance(event.target.value); onDraftChange();}}/></label>
    </div>
    {draft.effects && <details>
      <summary>Impact effects</summary>
      <label>Find effects<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Filter by name or folder"/></label>
      {(['Normal effect','Alternate effect','Detonation effect'] as const).map((label,i)=>{
        const path=draft.effects![i];
        const open=path?effectLink?.(path):undefined;
        const choices=filtered.includes(path)||!path?filtered:[path,...filtered];
        return <div key={label}>
          <label>{label}
            <select aria-label={label} title={path||'None'} value={path} onChange={e=>{
              const effects:[string,string,string]=[...draft.effects!];
              effects[i]=e.target.value;
              setDraft({...draft,effects});
              onDraftChange();
            }}>
              <option value="">None</option>
              {choices.map(value=><option key={value} value={value}>{value.slice(0,-7)}</option>)}
            </select>
          </label>
          {open && <button type="button" disabled={changed||!valid} title={changed?'Accept or reset changes before opening a shared effect':path}
            onClick={open}>Edit {label.toLowerCase()}</button>}
        </div>;
      })}
      {filtered.length===100 && <p className="subtle">Showing the first 100 matches. Narrow the search to see more.</p>}
      <p className="subtle">Choose an effect from this map. Preview checks the working tags it needs. Editing an effect changes every use.</p>
    </details>}
    <details>
      <summary>Impact conditions and motion</summary>
      <p className="subtle">Alternate impacts use these limits. Set both ends to zero for no limit. A glancing hit is 0°, a direct hit is 90°.</p>
      <div className="studio-fields">
        {inputs.slice(0,4).map(field)}
        <label><input type="checkbox" checked={tuning.unitsOnly} onChange={event => {
          setDraft({...draft,tuning:{...draft.tuning,unitsOnly:event.target.checked}}); onDraftChange();
        }}/>Alternate only on units</label>
        <label>Scale effects by<select value={tuning.scaleEffectsBy} onChange={event => {
          setDraft({...draft,tuning:{...draft.tuning,scaleEffectsBy:event.target.value}}); onDraftChange();
        }}><option value="damage">Damage</option><option value="angle">Impact angle</option></select></label>
        {inputs.slice(4).map(field)}
      </div>
    </details>
    {(draft.defaultResponse === 'overpenetrate' || draft.potentialResponse === 'overpenetrate') &&
      <p className="subtle">Forerunner allows pass-through on objects and liquids. Solid world surfaces cause attachment or detonation.</p>}
    {!valid && <p role="alert">Enter valid ranges with minimum ≤ maximum, angles up to 90°, variation up to 180° and losses from 0 to 100%.</p>}
    {(changed||!valid)&&<button type="button" onClick={()=>{
      setDraft(original);setValues({});setChance(String(Number((original.skipFraction*100).toFixed(4))));onDraftChange();
    }}>Reset this material</button>}
    <p className="subtle">Accept each material before switching. Skip at 100% always uses normal impact.</p>
    <button type="button" disabled={!valid || !changed || !context.tagSha256} onClick={() => {
      if (context.tagSha256) onPreview({kind:'projectileImpact', sourceSha256:context.tagSha256, response:{...draft,skipFraction,tuning}});
    }}>Preview impact change</button>
  </fieldset>;
}

function NativeLightEmission({ context, blocked, onPreview, onDraftChange }: {
  context: NativeTagContext;
  blocked: boolean;
  onPreview: (operation: NativeOperation) => void;
  onDraftChange: () => void;
}) {
  const source = context.materialEmission;
  const [values, setValues] = useState(() => source ? [source.power, ...source.color].map(String) : []);
  if (!source) return null;
  const [power, red, green, blue] = values.map(Number);
  const valid = values.every(value => value.trim() !== '' && Number.isFinite(Math.fround(Number(value))) && Number(value) >= 0);
  const changed = power !== source.power || [red, green, blue].some((value, index) => value !== source.color[index]);
  return <fieldset disabled={blocked || !!context.editIssue} className="native-control-settings">
    <legend>Material light emission</legend>
    <p className="subtle">Changes the shared environment shader. Use lightmapping to update baked lighting.</p>
    <div className="studio-fields">
      {['Power', 'Red', 'Green', 'Blue'].map((label, index) => <label key={label}>{label}
        <input type="number" min={0} step="any" value={values[index]} onChange={event => {
          setValues(values.map((value, slot) => slot === index ? event.target.value : value)); onDraftChange();
        }}/>
      </label>)}
    </div>
    <button type="button" disabled={!valid || !changed || !context.tagSha256} onClick={() => {
      if (!context.tagSha256) return;
      onPreview({ kind: 'materialEmission', sourceSha256: context.tagSha256, emission: { power, color: [red, green, blue] } });
    }}>Preview emission change</button>
  </fieldset>;
}

const machineTimes = [
  ['powerTransitionTime', 'Power transition'],
  ['powerAccelerationTime', 'Power acceleration'],
  ['positionTransitionTime', 'Powered position transition'],
  ['positionAccelerationTime', 'Powered position acceleration'],
  ['depoweredPositionTransitionTime', 'Unpowered position transition'],
  ['depoweredPositionAccelerationTime', 'Unpowered position acceleration'],
] as const;

function NativeMachineBehavior({ context, busy, dirty, onPreview, onDraftChange }: {
  context: NativeTagContext;
  busy: boolean;
  dirty: boolean;
  onPreview: (operation: NativeOperation) => void;
  onDraftChange: () => void;
}) {
  const source = context.machineSettings;
  const [type, setType] = useState<NativeMachineSettings['machineType']>(source?.machineType ?? 'door');
  const [times, setTimes] = useState(() => machineTimes.map(([key]) => String(source?.[key] ?? '')));
  const parsed = times.map(value => value.trim() === '' ? NaN : Number(value));
  const valid = parsed.every(value => value >= 0 && Number.isFinite(Math.fround(value)));
  const changed = source && (type !== source.machineType || machineTimes.some(([key], index) => {
    const previous = source[key];
    return Math.abs(parsed[index] - previous) > Math.max(0.000001, Math.abs(previous) * 2 ** -22);
  }));
  const blocked = busy || dirty || !source || !!context.machineSettingsIssue || !/^[a-f0-9]{64}$/i.test(context.tagSha256 ?? '');
  return <section className="native-control-settings">
    <h3>Native machine behavior</h3>
    <p className="subtle">These settings affect every placement using this tag. A shared Position switch needs a Door or Platform. Timing values are in seconds.</p>
    {context.machineSettingsIssue && <Notice>{context.machineSettingsIssue}</Notice>}
    {source && <fieldset disabled={blocked}>
      <legend>Machine type and timing</legend>
      <label>Machine type
        <select value={type} onChange={event => {
          setType(event.target.value as NativeMachineSettings['machineType']);
          onDraftChange();
        }}>
          <option value="door">Door</option>
          <option value="platform">Platform</option>
          <option value="gear">Gear</option>
        </select>
      </label>
      <div className="studio-fields">
        {machineTimes.map(([key, label], index) => <label key={key}>{label}
          <input type="number" min={0} step="any" value={times[index]} onChange={event => {
            setTimes(times.map((value, slot) => slot === index ? event.target.value : value));
            onDraftChange();
          }} />
        </label>)}
      </div>
      <button type="button" disabled={!valid || !changed} onClick={() => onPreview({
        kind: 'machineSettings',
        sourceSha256: context.tagSha256!,
        settings: {
          machineType: type,
          powerTransitionTime: parsed[0], powerAccelerationTime: parsed[1],
          positionTransitionTime: parsed[2], positionAccelerationTime: parsed[3],
          depoweredPositionTransitionTime: parsed[4], depoweredPositionAccelerationTime: parsed[5],
        },
      })}>Preview native machine behavior</button>
    </fieldset>}
    <p className="subtle">Review and accept the source revision, then Save and Build working tag edits. Restore recovers the preceding tag.</p>
  </section>;
}

/** Lazy, map-bound native operations. Reading a compiled tag does not grant
 * editing access to its native source; the desktop checks that separately. */
const scenarioTools = {
  areas: '.native-trigger-volumes',
  factions: '.native-faction-kits',
  bodies: '.native-faction-bodies',
  devices: '.native-device-placements',
  squads: '.native-squad-terminals',
  encounters: '.native-encounter-authoring',
  reinforcements: '.native-player-starts',
  flights: '.native-command-lists',
} as const;
export type NativeScenarioTool = keyof typeof scenarioTools;

export default function NativeTagOperations({
  project,
  tagId,
  dirty = false,
  epoch = 0,
  onLevelEditor,
  workspace = false,
  viewportAi = false,
  onPickEncounterCenter,
  onEncounterMarkers,
  label,
  inline = false,
  previewArtwork,
  hudReview,
  openReview = false,
  gpuArtwork,
  particlePaths, particleLink, effectPaths, effectLink,
  firstPersonWeaponModel = false,
  onVrPointPreview,
}: ImpactLinks & {
  project: Project;
  tagId?: number;
  dirty?: boolean;
  epoch?: number;
  onLevelEditor?:()=>void;
  workspace?:boolean;
  viewportAi?:boolean;
  onPickEncounterCenter?:(place:(point:Vec3)=>void)=>void;
  onEncounterMarkers?:(points:Vec3[])=>void;
  label?:string;
  inline?: boolean;
  previewArtwork?: File;
  hudReview?: HudDuplicateSource;
  openReview?: boolean;
  gpuArtwork?: {onApplied?:(restore:boolean)=>void;buildId?:string;size:number;height:number;page:number;indexed:boolean;read:()=>Promise<ArrayBuffer>};
  particlePaths?:Record<string,string[]>;
  particleLink?: (path:string,kind:'part'|'pctl'|'pphy')=>(()=>void)|undefined;
  firstPersonWeaponModel?: boolean;
  onVrPointPreview?: (point: VrPointPreview | null) => void;
}) {
  const [expanded, setExpanded] = useState(viewportAi || inline),
    [busy, setBusy] = useState(false),
    [archivePath,setArchivePath] = useState(''),
    [busyLabel, setBusyLabel] = useState('Checking native source…'),
    [error, setError] = useState('');
  useEffect(() => { if (openReview) setExpanded(true); }, [openReview, tagId]);
  const [context, setContext] = useState<NativeTagContext | null>(null),
    [radius, setRadius] = useState('');
  const [control,setControl]=useState({controlType:'toggle_switch',trigger:'touched_by_player',callValue:'0',automaticActivationRadius:'0',delaySeconds:'0'});
  useEffect(()=>{const v=context?.controlSettings;if(v)setControl({...v,callValue:String(v.callValue),automaticActivationRadius:String(v.automaticActivationRadius),delaySeconds:String(v.delaySeconds)});},[context?.tagSha256,JSON.stringify(context?.controlSettings)]);
  const controlNumbers=([control.callValue,control.automaticActivationRadius,control.delaySeconds] as const).map(Number);
  const controlValid=[control.callValue,control.automaticActivationRadius,control.delaySeconds].every(v=>v.trim()!==''&&Number.isFinite(Number(v)))&&controlNumbers[0]>=0&&controlNumbers[0]<=1&&controlNumbers[1]>=0&&controlNumbers[1]<=10000&&controlNumbers[2]>=0&&controlNumbers[2]<=300;
  const controlChanged=!!context?.controlSettings&&(['controlType','trigger'] as const).some(key=>control[key]!==context.controlSettings![key])||!!context?.controlSettings&&(['callValue','automaticActivationRadius','delaySeconds'] as const).some(key=>Number(control[key])!==context.controlSettings![key]);
  const [preview, setPreview] = useState<NativePreview | null>(null),
    [accepted, setAccepted] = useState<NativeAccepted | null>(null),
    [dependencies, setDependencies] = useState<NativeDependencies | null>(null);
  const [encounterName,setEncounterName]=useState('gs_source_actor'),[actorPath,setActorPath]=useState(''),
    [actorPosition,setActorPosition]=useState<[string,string,string]>(['0','0','0']),[startActive,setStartActive]=useState(false),
    [actorCount,setActorCount]=useState('1'),[actorSpacing,setActorSpacing]=useState('0.75');
  const [actorImport,setActorImport]=useMapState<NativeAssetImport|null>(project.id,'native.encounter.actorImport',()=>null);
  const [actorSource,setActorSource]=useState<OpenProject|null>(null),[sourceActor,setSourceActor]=useState(''),[actorQuery,setActorQuery]=useState('');
  const actorSourceRef=useRef(actorSource);actorSourceRef.current=actorSource;
  const pendingActor=actorImport?.tagClass==='actv'&&typeof actorImport.nativePath==='string'?actorImport:null;
  const nativeActorChoices=[...new Set([...(context?.actorVariants??[]),...(pendingActor?[pendingActor.nativePath]:[])])];
  const sourceActors=(actorSource?.inspection?.tags??[]).filter(tag=>tag.class==='actv');
  const actorMatches=sourceActors.filter(tag=>tag.path.replace(/\\/g,'/').toLowerCase().includes(actorQuery.replace(/\\/g,'/').toLowerCase()));
  useEffect(()=>{setActorSource(null);setSourceActor('');setActorQuery('');},[project.id]);
  const [squadKey,setSquadKey]=useState(''),[normalCount,setNormalCount]=useState(''),[insaneCount,setInsaneCount]=useState('');
  const [normalScale,setNormalScale]=useState(1),[insaneScale,setInsaneScale]=useState(1);
  const [tacticalGroups,setTacticalGroups]=useState<NativeCombatSource['groups']|null>(null),[tacticalMode,setTacticalMode]=useState<typeof campaignTacticalModes[number]>('attacking');
  const squadChoice=context?.scenarioSquads?.find(row=>`${row.encounter}:${row.squad}`===squadKey);
  useEffect(()=>{
    setNormalCount(squadChoice?.normalCount.toString()??'');setInsaneCount(squadChoice?.insaneCount.toString()??'');
    setNormalScale(1);setInsaneScale(1);
  },[squadChoice]);
  const squadEditIssue=context?.squadEditIssue??(squadChoice&&context?.protectedSquadEncounters?.some(name=>name===squadChoice.encounterName.replace(/[A-Z]/g,char=>char.toLowerCase()))
    ?'Direct count edits are unavailable for this recipe-owned group. Change population in its original authoring workflow; manually appended groups require source reconciliation.':null);
  const validCounts=!!squadChoice&&[normalCount,insaneCount].every(value=>value.trim()!==''&&Number.isInteger(Number(value))&&Number(value)>=0&&Number(value)<=32);
  const populationChanged=!!squadChoice&&(Number(normalCount)!==squadChoice.normalCount||Number(insaneCount)!==squadChoice.insaneCount);
  const canScale=!!squadChoice&&squadChoice.normalCount>=0&&squadChoice.insaneCount>=0;
  const scaledNormal=squadChoice&&canScale?Math.min(32,Math.round(squadChoice.normalCount*normalScale)):0;
  const scaledInsane=squadChoice&&canScale?Math.min(32,Math.round(squadChoice.insaneCount*insaneScale)):0;
  const tacticalSource=context?.scenarioCombat?.find(row=>row.encounter===squadChoice?.encounter)?.squads.find(row=>row.index===squadChoice?.squad&&row.name===squadChoice?.name);
  useEffect(()=>{setTacticalGroups(tacticalSource?structuredClone(tacticalSource.groups):null);},[context?.tagSha256,squadKey,JSON.stringify(tacticalSource?.groups)]);
  const tacticalReview=tacticalGroups?campaignMccSearchReview({groups:tacticalGroups}):null;
  const tacticalChanged=!!tacticalGroups&&!!tacticalSource&&JSON.stringify(tacticalGroups)!==JSON.stringify(tacticalSource.groups);
  const tacticalIssue=context?.combatEditIssue??squadEditIssue;
  const tacticalBlocked=busy||dirty||!!tacticalIssue;
  const tacticalLabel=(s:string)=>s.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());
  const [hudDraft,setHudDraft]=useState<{review:HudDuplicateSource|undefined;array:string;index:string}|null>(null);
  const selectedHudDraft=hudDraft?.review===hudReview?hudDraft:null;
  const hudArray=selectedHudDraft?.array??hudReview?.array??
    context?.hudArrays?.find(array=>array.count!=null&&array.count>0&&array.count<array.maximum)?.name??context?.hudArrays?.[0]?.name??'';
  const hudIndex=selectedHudDraft?.index??String(hudReview?.index??0);
  function changeHudDraft(array:string,index:string){
    setHudDraft({review:hudReview,array,index});
    if(!accepted)setPreview(null);
  }
  const hudStructure=useRef<HTMLDetailsElement>(null);
  const openedHudReview=useRef<HudDuplicateSource | undefined>(undefined);
  useEffect(()=>{if(hudReview)setExpanded(true);},[hudReview]);
  useEffect(()=>{
    if(!hudReview||!context||!hudStructure.current||openedHudReview.current===hudReview||busy)return;
    openedHudReview.current=hudReview;
    if(!accepted)setPreview(null);
    hudStructure.current.open=true;
    hudStructure.current.querySelector('summary')?.focus();
  },[hudReview,context,busy,accepted]);
  const hudGroup=context?.hudArrays?.find(array=>array.name===hudArray);
  const hudPosition=Number(hudIndex);
  const validHudDraft=!!context?.canDuplicateHud&&/^[a-f0-9]{64}$/i.test(context.tagSha256??'')&&hudIndex.trim()!==''&&!!hudGroup&&hudGroup.count!=null&&Number.isInteger(hudPosition)&&hudPosition>=0&&hudPosition<hudGroup.count;
  const canDuplicateHudDraft=validHudDraft&&hudGroup.count!<hudGroup.maximum;
  const canOrderHud=validHudDraft&&hudGroup?.canReorder;
  const previewHudLayer=(change?:'remove'|'moveEarlier'|'moveLater')=>makePreview({kind:'hudDuplicate',array:hudArray,index:hudPosition,sourceSha256:context!.tagSha256!,change});
  const [showEncounterMarkers,setShowEncounterMarkers]=useState(false);
  const [majorUpgrade, setMajorUpgrade] = useState<NativeEncounterAppend["majorUpgrade"]>();
  const [encounterQueue,setEncounterQueue]=useState<NativeEncounterAppend[]>([]);
  const queuedActors=encounterQueue.reduce((sum,entry)=>sum+(entry.count??1),0);
  const validEncounterDraft=!!context?.canAppendEncounter&&nativeActorChoices.includes(actorPath)&&/^[A-Za-z0-9_]{1,31}$/.test(encounterName)&&Number.isInteger(Number(actorCount))&&Number(actorCount)>=1&&Number(actorCount)<=32&&actorSpacing.trim()!==''&&Number.isFinite(Number(actorSpacing))&&Number(actorSpacing)>=0.25&&Number(actorSpacing)<=16&&actorPosition.every(v=>v.trim()!==''&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=2048);
  const encounterDraft=():NativeEncounterAppend=>({name:encounterName,actorPath,position:actorPosition.map(Number) as [number,number,number],startActive,count:Number(actorCount),spacing:Number(actorSpacing),...(majorUpgrade ? {majorUpgrade} : {})});
  useEffect(()=>{
    if(!onEncounterMarkers)return;
    const draft=encounterDraft(),count=Number(actorCount),spacing=Number(actorSpacing);
    const validGrid=showEncounterMarkers&&actorPosition.every(value=>value.trim()!=='')&&draft.position.every(value=>Number.isFinite(value)&&Math.abs(value)<=2048)&&
      Number.isInteger(count)&&count>=1&&count<=32&&Number.isFinite(spacing)&&spacing>=0.25&&spacing<=16;
    onEncounterMarkers(validGrid?campaignEncounterStarts(draft).map(start=>start.position):[]);
  },[showEncounterMarkers,actorPosition,actorCount,actorSpacing,onEncounterMarkers]);
  const generation = useRef(0),proposalGeneration=useRef(0);
  const invalidateProposal = useCallback(() => {
    proposalGeneration.current++;
    if (!accepted) setPreview(null);
  }, [accepted]);
  const projectId = project.id;
  const [nativeTag, setNativeTag] = useState<number | null>(null),
    [choices, setChoices] = useState<{ id: number; class: string; path: string }[]>([]);
  const scenarioDetails = useRef<HTMLDetailsElement>(null);
  const [scenarioTool,setScenarioTool]=useMapState<NativeScenarioTool|null>(projectId,'scenario.tool',null);
  useEffect(()=>{
    if(workspace&&scenarioTool){setNativeTag(null);setExpanded(true);}
  },[workspace,scenarioTool]);
  useEffect(()=>{
    if(!workspace||!scenarioTool||context?.class!=='scnr'||context.projectId!==projectId||!expanded)return;
    const selector=Object.hasOwn(scenarioTools,scenarioTool)?scenarioTools[scenarioTool]:undefined;
    const details=selector?scenarioDetails.current?.querySelector<HTMLDetailsElement>(selector):null;
    if(details){
      details.open=true;
      details.querySelector('summary')?.focus();
    }
    setScenarioTool(null);
  },[workspace,scenarioTool,context,expanded,projectId,setScenarioTool]);
  const ceSource=context?.sourceTarget==='gbx-custom'||project.buildTargets?.some(target=>target.id===project.activeBuildTarget&&['haloCustomEdition','chupathingyCe'].includes(target.runtimeId));
  const selectedTagId = tagId ?? nativeTag;
  const [commandView]=useMapState<NativeCommandDraft|null>(project.id,NATIVE_COMMAND_VIEW,()=>null);
  const [deviceView]=useMapState<NativeDeviceView|null>(project.id,NATIVE_DEVICE_VIEW,()=>null);
  const [volumeView]=useMapState<NativeVolumeView|null>(project.id,NATIVE_VOLUME_VIEW,()=>null);
  const [cameraView]=useMapState<NativeCameraView|null>(project.id,NATIVE_CAMERA_VIEW,()=>null);
  const [aiDraft]=useMapState<NativeAiStartView|null>(project.id,NATIVE_AI_START_VIEW,()=>null);
  useEffect(()=>{if(tagId===undefined&&(aiDraft?.reviewRequest||cameraView?.reviewRequest||volumeView?.reviewRequest||deviceView?.reviewRequest||commandView?.reviewRequest)){setNativeTag(null);setExpanded(true);}},[project.id,tagId,aiDraft?.reviewRequest,cameraView?.reviewRequest,volumeView?.reviewRequest,deviceView?.reviewRequest,commandView?.reviewRequest]);
  useEffect(()=>{if(context&&aiDraft&&(aiDraft.kind==='patrol'||viewportAi&&!aiDraft.kind)&&nativeAiStartMatches(aiDraft,context))setSquadKey(`${aiDraft.encounter}:${aiDraft.squad}`);},[context,aiDraft?.key,viewportAi]);
  useEffect(() => {
    setNativeTag(null);
    setChoices([]);
  }, [projectId, tagId]);
  useEffect(() => {
    if (!expanded || viewportAi || tagId !== undefined || !native) return;
    let active = true;
    void call<typeof choices>('native_tag_inventory', { projectId })
      .then((rows) => {
        if (active) setChoices(rows);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [expanded, projectId, tagId, project.builds.length, viewportAi]);
  const refresh = useCallback(async () => {
    if (!native) return;
    const current = generation.current;
    try {
      const result = await call<NativeTagContext>('native_tag_context', { projectId, tagId: selectedTagId });
      if (current !== generation.current) return;
      if(gpuArtwork?.buildId&&result.buildId!==gpuArtwork.buildId)throw Error('The build changed. Reopen GPU lightmaps.');
      setContext(result);
      setSquadKey(key=>result.scenarioSquads?.some(row=>`${row.encounter}:${row.squad}`===key)?key:result.scenarioSquads?.[0]?`${result.scenarioSquads[0].encounter}:${result.scenarioSquads[0].squad}`:'');
      setRadius(result.boundingRadius?.toString() ?? '');
    } catch (e) {
      if (current === generation.current) {
        setContext(null);
        setError(String(e));
      }
    }
  }, [projectId, selectedTagId, gpuArtwork?.buildId]);
  useEffect(() => {
    generation.current++;
    setContext(null);
    setPreview(null);
    setAccepted(null);
    setDependencies(null);
    setArchivePath('');
    setError('');
    setBusy(false);
    setEncounterQueue([]);setHudDraft(null);setSquadKey('');
    setEncounterName('gs_source_actor');setActorPath('');setActorPosition(['0','0','0']);setStartActive(false);setActorCount('1');setActorSpacing('0.75');
    return () => {
      generation.current++;
    };
  }, [projectId, selectedTagId, epoch]);
  useEffect(() => {
    if (expanded) void refresh();
  }, [expanded, refresh, epoch, project.builds.length]);
  async function perform(work: (current: number) => Promise<void>, label = 'Checking native source…') {
    setBusyLabel(label);
    const current = generation.current;
    setBusy(true);
    setError('');
    setArchivePath('');
    try {
      await work(current);
    } catch (e) {
      if (current === generation.current) setError(String(e));
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  function includeActorSource(){
    if(busy||dirty||!actorSource||!sourceActor||!context?.canAppendEncounter)return;
    const origin=actorSource,tag=sourceActors.find(tag=>String(tag.id)===sourceActor);
    if(!tag||!origin.project.source||origin.inspection?.sha256!==origin.project.source.sha256)return;
    if(pendingActor&&encounterQueue.some(entry=>entry.actorPath===pendingActor.nativePath)&&
      (pendingActor.sourceSha256!==origin.inspection.sha256||pendingActor.tagId!==tag.id)){
      setError('Review and accept the queued groups for this imported actor before choosing another actor source.');return;
    }
    void perform(async current=>{
      const queryProject=pendingActor?{...project,nativeAssetImports:[...(project.nativeAssetImports??[]).filter(binding=>binding.id!==pendingActor.id),pendingActor]}:project;
      const binding=await prepareAssetImport(queryProject,{path:tag.path,class:tag.class,tagId:tag.id,sourceProjectId:origin.project.id,sourceSha256:origin.inspection!.sha256});
      if(current!==generation.current||actorSourceRef.current!==origin)return;
      setActorImport(binding);setActorPath(binding.nativePath);setPreview(null);setAccepted(null);
    });
  }
  const gpuPreviewId=useRef<string|null>(null);
  function makePreview(request: NativeOperation | (()=>Promise<{operation:NativeOperation;bitmapPng:number[]}>)) {
    if (dirty) return;
    const proposal=++proposalGeneration.current;
    void perform(async (current) => {
      const {operation,bitmapPng}=typeof request==='function'?await request():{operation:request,bitmapPng:undefined};
      if(current!==generation.current||proposal!==proposalGeneration.current)return;
      const result = await call<NativePreview>('native_operation_preview', {
        projectId,
        tagId: selectedTagId,
        operation,
        ...(gpuArtwork?.buildId?{expectedBuildId:gpuArtwork.buildId}:{}),
        ...(bitmapPng ? {bitmapPng} : {}),
        ...(pendingActor&&!context?.actorVariants?.includes(pendingActor.nativePath)&&(operation.kind==='appendEncounter'?operation.actorPath===pendingActor.nativePath:operation.kind==='appendEncounters'&&operation.encounters.some(entry=>entry.actorPath===pendingActor.nativePath))?{actorImport:pendingActor}:{}),
      });
      if (current !== generation.current||proposal!==proposalGeneration.current) return;
      if(gpuArtwork&&bitmapPng)gpuPreviewId.current=result.id;
      setPreview(result);
      setAccepted(null);
    });
  }
  const artworkDrop=useRef<HTMLDivElement>(null);
  const artworkReader=useRef<(read:()=>Promise<ArrayBuffer>)=>void>(()=>{});
  const indexedPage=gpuArtwork&&(gpuArtwork.indexed||context?.lightmapPages)?gpuArtwork.page:undefined;
  const artworkDimensions=indexedPage===undefined?context?.bitmapArtworkDimensions:context?.lightmapPages?.[indexedPage];
  const copied=useSyncExternalStore(subscribeTexture,currentTexture);
  const canReplaceArtwork=!!artworkDimensions&&!!context?.tagSha256&&!busy&&!dirty;
  artworkReader.current=read=>{
    if(!canReplaceArtwork||!context?.tagSha256||!artworkDimensions)return;
    const [width,height]=artworkDimensions;
    const sourceSha256=context.tagSha256;
    invalidateProposal();
    makePreview(async()=>{
      const source=await read();
      if(source.byteLength>16*1024*1024)throw Error('Choose an image up to 16 MiB.');
      const sourceBytes=new Uint8Array(source);
      const png=source.byteLength>=33&&[137,80,78,71,13,10,26,10]
        .every((byte,index)=>sourceBytes[index]===byte);
      const header=new DataView(source);
      const jpeg=source.byteLength>=3&&sourceBytes[0]===255&&sourceBytes[1]===216&&sourceBytes[2]===255;
      const webp=source.byteLength>=21&&header.getUint32(0)===0x52494646&&header.getUint32(8)===0x57454250;
      const dds=source.byteLength>=4&&header.getUint32(0)===0x44445320?decodeHaloDds(source):null;
      if(!png&&!jpeg&&!webp&&!dds)throw Error('Choose a readable PNG, JPEG, WebP or DDS image.');
      if(webp&&header.getUint32(12)===0x56503858&&(sourceBytes[20]&2)!==0){
        throw Error('Choose a still WebP image.');
      }
      let buffer=source;
      if(!png||header.getUint32(16)!==width||header.getUint32(20)!==height){
        const image=dds?await createImageBitmap(new ImageData(new Uint8ClampedArray(dds.pixels),dds.width,dds.height))
          :await createImageBitmap(new Blob([source])).catch(()=>{
          throw Error('Choose a readable PNG, JPEG, WebP or DDS image.');
        });
        try{
          if(image.width*image.height>16*1024*1024)throw Error('Artwork exceeds the 16 megapixel limit.');
          if(image.width*height!==image.height*width){
            throw Error(`Choose artwork with the same proportions as ${width} × ${height}.`);
          }
          const canvas=document.createElement('canvas');
          canvas.width=width;
          canvas.height=height;
          const drawing=canvas.getContext('2d');
          if(!drawing)throw Error('Image conversion is unavailable.');
          drawing.imageSmoothingQuality='high';
          drawing.drawImage(image,0,0,width,height);
          const converted=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(
            blob=>blob?resolve(blob):reject(Error('Could not prepare PNG artwork.')),'image/png'));
          buffer=await converted.arrayBuffer();
        }finally{
          image.close();
        }
      }
      const artworkSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),
        byte=>byte.toString(16).padStart(2,'0')).join('');
      return {operation:{kind:'bitmapArtwork',width,height,sourceSha256,artworkSha256,...(indexedPage===undefined?{}:{lightmapPage:indexedPage})},bitmapPng:Array.from(new Uint8Array(buffer))};
    });
  };
  useEffect(()=>{
    if(!native||!canReplaceArtwork||gpuArtwork)return;
    function drop(event:Event) {
      const {paths,x,y}=(event as CustomEvent<{paths:string[];x:number;y:number}>).detail;
      if(event.defaultPrevented||paths.length!==1||!artworkDrop.current?.contains(document.elementFromPoint(x,y)))return;
      event.preventDefault();
      artworkReader.current(()=>call<ArrayBuffer>('read_local_texture_preview',{path:paths[0]}));
    }
    window.addEventListener('guilty-spark-texture-file-drop',drop);
    return ()=>window.removeEventListener('guilty-spark-texture-file-drop',drop);
  },[canReplaceArtwork,gpuArtwork]);
  function accept(restore = false) {
    if (!preview || dirty) return;
    void perform(async (current) => {
      const result = await call<NativeAccepted>('native_operation_accept', {
        projectId,
        operationId: preview.id,
        restore,
      });
      if(result.operationId===gpuPreviewId.current)gpuArtwork?.onApplied?.(restore);
      notifyNativeSource(projectId, inline ? selectedTagId : undefined);
      if (current !== generation.current) return;
      setAccepted(result);
      setPreview({ ...preview, currentState: restore ? 'before' : 'after' });
      setShowEncounterMarkers(false);
      await refresh();
    }, restore ? 'Restoring a separate copy of the original tag…' : 'Saving a separate source revision and checking its files…');
  }
  const Container = inline ? "section" : "details", Heading = inline ? "h3" : "summary";
  return (
    <Container ref={inline ? undefined : scenarioDetails} className={'native-tag-operations'+(workspace?' native-source-workspace':'')+(viewportAi?' native-ai-viewport':'')}
      open={inline ? undefined : expanded} onToggle={event => { if (event.currentTarget instanceof HTMLDetailsElement) setExpanded(event.currentTarget.open); }}>
      <Heading>
        {label??(workspace?'Edit native scenario & assets':'Invader · native checks & reviewed edits')} <Pill>Working source</Pill>
      </Heading>
      <p className="subtle">
        {viewportAi?'Select a squad to see its spawns. Preview, accept and save your edits.':workspace?'Preview → review → accept a source revision. Save, then rebuild to update the map.':'Check native dependencies or preview a specific tag edit. Accepted edits become a separate source revision; use Build working tag edits to compile a new map.'}
      </p>
      {!native && <Notice tone="info">Open the desktop app to use installed native tools.</Notice>}
      {context&&<code className="native-tag-path">{context.tag}</code>}
      {tagId === undefined && choices.length > 0 && (
        <label className="native-history">
          Native tag
          <select
            aria-label="Native tag"
            value={nativeTag ?? ''}
            disabled={busy}
            onChange={(e) => setNativeTag(e.target.value === '' ? null : Number(e.target.value))}
          >
            <option value="">Map scenario</option>
            {choices.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.class} · {tag.path}
              </option>
            ))}
          </select>
        </label>
      )}
      {context && (
        <>
          {!!context.history.length && (
            <label className="native-history">
              Retained previews &amp; recovery
              <select
                aria-label="Retained native previews"
                value={preview?.id ?? ''}
                onChange={(e) => {
                  setPreview(context.history.find((item) => item.id === e.target.value) ?? null);
                  setAccepted(null);
                }}
              >
                <option value="">Choose a retained edit…</option>
                {context.history.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.fieldChanges[0]?.after.trim()} ·{' '}
                    {item.currentState === 'after'
                      ? 'current tag matches edit'
                      : item.currentState === 'before'
                        ? 'current tag matches original'
                        : 'later changes need review'}{' '}
                    · {item.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="button-row native-tag-utilities">
            <button
              type="button"
              disabled={busy || !native}
              onClick={() =>
                void perform(async (current) => {
                  const result = await call<NativeDependencies>('native_dependency_check', {
                    projectId,
                    tagId: selectedTagId,
                  });
                  if (current === generation.current) setDependencies(result);
                })
              }
            >
              Check native dependencies
            </button>
            <button type="button" disabled={busy||dirty||!native||!context.tagSha256}
              title="Include the current working tag and its dependencies. Accept preview edits first. Share only files you have permission to distribute."
              onClick={()=>void perform(async current=>{
                const file=await call<string>('archive_selected_tag_tree',{
                  projectId,working:[context.buildId,selectedTagId??null,context.tagSha256]
                });
                if(current!==generation.current)return;
                setArchivePath(file);
                await call('reveal_folder',{kind:'tagArchive'});
              },'Packaging working tag and verifying dependencies…')}>Export working tag ZIP</button>
            <button type="button" disabled={busy} onClick={() => void refresh()}>
              Refresh source
            </button>
          </div>
          <div className="native-source-editors">
          {context.class==='scnr'&&<details className="native-squad-difficulty">
            <summary>Existing squads, difficulty &amp; tactics</summary>
            <p className="subtle">Edit the native normal/insane population fields of an existing squad. The engine controls how those fields affect difficulty. AI damage, health and automatic player-count scaling require their own runtime support.</p>
            {squadEditIssue&&<Notice tone="info">{squadEditIssue}</Notice>}
            {!!context.scenarioSquads?.length?<><label>Encounter / squad<select aria-label="Native source squad" value={squadKey} disabled={busy||dirty}
              onChange={event=>{setSquadKey(event.target.value);if(!accepted)setPreview(null);}}>
              {context.scenarioSquads.map(row=><option key={`${row.encounter}:${row.squad}`} value={`${row.encounter}:${row.squad}`}>
                {row.encounterName||'Unnamed encounter'} / {row.name||'Unnamed squad'} · {row.encounter}:{row.squad}
              </option>)}
            </select></label>
              {squadChoice&&<>
                <div className="native-field-edit">
                  <label>Normal field · currently {squadChoice.normalCount}<input type="number" min={0} max={32} step={1} value={normalCount} disabled={busy||dirty||!!squadEditIssue}
                    onChange={event=>{setNormalCount(event.target.value);if(!accepted)setPreview(null);}}/></label>
                  <label>Insane field · currently {squadChoice.insaneCount}<input type="number" min={0} max={32} step={1} value={insaneCount} disabled={busy||dirty||!!squadEditIssue}
                    onChange={event=>{setInsaneCount(event.target.value);if(!accepted)setPreview(null);}}/></label>
                </div>
                <details><summary>Scale squad population</summary>
                  <p className="subtle">Multipliers start from this source revision's counts, round to whole actors and cap each field at32. Review the resulting counts before accepting; this does not change the number of authored starting positions.</p>
                  <label>Normal population × {normalScale.toFixed(2)}<input aria-label="Normal squad population multiplier" type="range" min={0} max={4} step={0.25} value={normalScale}
                    disabled={busy||dirty||!canScale||!!squadEditIssue} onChange={event=>setNormalScale(Number(event.target.value))}/></label>
                  <label>Insane population × {insaneScale.toFixed(2)}<input aria-label="Insane squad population multiplier" type="range" min={0} max={4} step={0.25} value={insaneScale}
                    disabled={busy||dirty||!canScale||!!squadEditIssue} onChange={event=>setInsaneScale(Number(event.target.value))}/></label>
                  {canScale?<p role="status">Normal: {squadChoice.normalCount} → {scaledNormal} · Insane: {squadChoice.insaneCount} → {scaledInsane}</p>
                    :<p className="subtle">This source uses a negative/unset count. Preview and accept explicit native counts first; then scale that source revision.</p>}
                  <button disabled={busy||dirty||!canScale||!!squadEditIssue} onClick={()=>{setNormalCount(String(scaledNormal));setInsaneCount(String(scaledInsane));if(!accepted)setPreview(null);}}>Use scaled counts</button>
                </details>
                <button disabled={busy||dirty||!!squadEditIssue||!validCounts||!populationChanged||!/^[a-f0-9]{64}$/i.test(context.tagSha256??'')}
                  onClick={()=>makePreview({kind:'encounterSquadCounts',encounter:squadChoice.encounter,squad:squadChoice.squad,
                    encounterName:squadChoice.encounterName,squadName:squadChoice.name,normalCount:Number(normalCount),insaneCount:Number(insaneCount),sourceSha256:context.tagSha256!})}>Preview squad counts</button>
                <NativeSquadPatrol context={context} squadChoice={squadChoice} source={tacticalSource?.patrol} behavior={tacticalSource?.behavior} issue={tacticalSource?.patrolIssue??context.combatEditIssue??squadEditIssue} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={onLevelEditor}/>
                <NativeSquadBehaviorEditor context={context} squadChoice={squadChoice} source={tacticalSource?.behavior} issue={tacticalSource?.behaviorIssue??context.combatEditIssue??squadEditIssue} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>
                <details className="native-tactical-groups"><summary>Native tactical firing groups</summary>
                  <p className="subtle">Choose which existing encounter firing groups this squad may use when attacking/searching/guarding/defending. This does not create positions or force movement, cover or line of sight.</p>
                  {tacticalIssue&&<Notice tone="info">{tacticalIssue}</Notice>}
                  {tacticalGroups&&tacticalSource?<><label>Tactical context<select aria-label="Native tactical context" value={tacticalMode} disabled={tacticalBlocked} onChange={e=>setTacticalMode(e.target.value as typeof tacticalMode)}>{campaignTacticalModes.map(mode=><option key={mode} value={mode}>{tacticalLabel(mode)}</option>)}</select></label>
                    <fieldset disabled={tacticalBlocked}><legend>Eligible native groups</legend><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(2.3rem,1fr))',gap:4}}>{Array.from({length:26},(_,i)=>String.fromCharCode(97+i)).map(g=><label key={g} style={{display:'flex',alignItems:'center',gap:3}}><input type="checkbox" aria-label={'Native firing group '+g.toUpperCase()+' for '+tacticalLabel(tacticalMode)} checked={tacticalGroups[tacticalMode].includes(g)} onChange={e=>{const values=tacticalGroups[tacticalMode];setTacticalGroups({...tacticalGroups,[tacticalMode]:e.target.checked?[...values,g].sort():values.filter(v=>v!==g)});invalidateProposal();}}/>{g.toUpperCase()}</label>)}</div></fieldset>
                    <p className="subtle">{tacticalGroups[tacticalMode].length?tacticalGroups[tacticalMode].join(', ').toUpperCase():'No groups eligible'}. Draft selections are not accepted native source.</p>
                    <details><summary>MCC search-group compatibility</summary><p className="subtle">The pinned MCC compiler includes attacking groups in both search contexts. Proposed attacking search: {tacticalReview?.groups.attackingSearch.join(', ').toUpperCase()||'none'}; defending search: {tacticalReview?.groups.defendingSearch.join(', ').toUpperCase()||'none'}. Apply to this draft explicitly; source changes only after Preview and Accept. Other compilers require separate verification.</p><button disabled={tacticalBlocked||!tacticalReview?.changed} onClick={()=>{if(tacticalReview){setTacticalGroups(tacticalReview.groups);invalidateProposal();}}}>Include attacking groups in both search contexts</button></details>
                    <div className="button-row"><button disabled={tacticalBlocked||!tacticalChanged||context.sourceTarget==='mcc-cea'&&!!tacticalReview?.changed||!/^[a-f0-9]{64}$/i.test(context.tagSha256??'')} onClick={()=>makePreview({kind:'encounterSquadFiringGroups',encounter:squadChoice.encounter,squad:squadChoice.squad,encounterName:squadChoice.encounterName,squadName:squadChoice.name,groups:structuredClone(tacticalGroups),sourceSha256:context.tagSha256!})}>Preview native tactical groups</button><button disabled={busy||!tacticalChanged} onClick={()=>{setTacticalGroups(structuredClone(tacticalSource.groups));invalidateProposal();}}>Reset tactical draft</button></div>
                    {context.sourceTarget==='mcc-cea'&&tacticalReview?.changed&&<p className="subtle">Review MCC search-group compatibility before previewing this target's changes.</p>}
                    <p className="subtle">Preview → inspect exact changed bits → Accept as new source revision. Restore before-edit tag restores that revision's original source. Save/restart and build working tag edits; compiled masks must match. Project Undo does not reverse an accepted native revision.</p>
                  </>:!tacticalIssue&&<p className="subtle">Tactical source telemetry unavailable. Refresh native source controls; no zero masks are assumed.</p>}
                </details>
                <p className="subtle">Review below → Accept as new source revision → Build working tag edits (CE source uses Build CE working tag edits). Restore before-edit tag reverses this source revision. Draft count fields are not project edits or a running-game change.</p>
              </>}
            </>:!context.squadEditIssue&&<p className="subtle">This native scenario has no existing squads. Use encounter authoring to add them.</p>}
            {!!context.scenarioSquads?.length&&<NativeSquadScaling context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          </details>}
          {(!!context.schemaFields?.length||!!context.schemaBlocks?.length)&&<InvaderBlocks key={context.buildId+context.tag+context.tagSha256} context={context} blocked={dirty||busy} preview={makePreview} invalidate={invalidateProposal}/>}
          {context.class==='vehi'&&<NativeVehicleFlight context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='mod2'&&<NativeModelMarkers key={context.tagSha256} context={context} firstPersonWeaponModel={firstPersonWeaponModel} onVrPointPreview={onVrPointPreview} blocked={busy||dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {['effe','part','pctl','pphy','wind','fog ','rain'].includes(context.class)&&<NativeParticles particlePaths={particlePaths} particleLink={particleLink} key={context.tagSha256} context={context} blocked={busy||dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='proj'&&<NativeProjectileSettings effectPaths={effectPaths} effectLink={effectLink} key={context.tagSha256} context={context} blocked={busy||dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.materialEmission&&<NativeLightEmission key={context.tagSha256} context={context} blocked={busy||dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='bitm'&&!artworkDimensions&&<p className="subtle">{gpuArtwork?'This working tag needs a matching 2D page. For multi-page lightmaps use extracted RGB565 pages without mipmaps, or Bake lighting & rebuild.':'Choose a supported single 2D bitmap to replace its artwork.'}</p>}
          {gpuArtwork&&artworkDimensions&&(
            artworkDimensions[0]===gpuArtwork.size&&artworkDimensions[1]===gpuArtwork.height
              ? <button type="button" disabled={!canReplaceArtwork}
                  onClick={()=>artworkReader.current(gpuArtwork.read)}>Review GPU lightmap in working tags{indexedPage!==undefined?' · page '+indexedPage:''}</button>
              : <p role="status">The working page is {artworkDimensions.join(' × ')}. {artworkDimensions[0]===artworkDimensions[1]&&gpuPageSizes.includes(artworkDimensions[0])
                  ?'Choose that resolution and preview again.':'Use Bake lighting & rebuild for this page size.'}</p>
          )}
          {!gpuArtwork&&artworkDimensions&&<div ref={artworkDrop} className="material-image-drop"
            onDragOver={event=>{if(canReplaceArtwork&&event.dataTransfer.types.includes('Files'))event.preventDefault();}}
            onDrop={event=>{
              if(!canReplaceArtwork||!event.dataTransfer.files.length)return;
              event.preventDefault();event.stopPropagation();
              const [file]=event.dataTransfer.files;
              if(event.dataTransfer.files.length===1&&file.size<=16*1024*1024)artworkReader.current(()=>file.arrayBuffer());
              else {invalidateProposal();setError('Choose one image up to 16 MiB.');}
            }}>
            {copied&&copied!==previewArtwork&&indexedPage===undefined&&<button type="button" disabled={!canReplaceArtwork}
              onClick={()=>artworkReader.current(()=>copied.arrayBuffer())}>
              Review copied texture · {copied.name}
            </button>}
            {previewArtwork&&<button type="button" disabled={!canReplaceArtwork}
              onClick={()=>artworkReader.current(()=>previewArtwork.arrayBuffer())}>
              Review viewport image · {previewArtwork.name}
            </button>}
            <label>
              Choose or drop artwork
              <input type="file" aria-label="Compile replacement bitmap artwork" accept=".png,.jpg,.jpeg,.webp,.dds" disabled={!canReplaceArtwork}
                onChange={event=>{
                  const file=event.currentTarget.files?.[0];event.currentTarget.value='';
                  if(file&&file.size<=16*1024*1024)artworkReader.current(()=>file.arrayBuffer());
                  else if(file){invalidateProposal();setError('Choose an image up to 16 MiB.');}
                }}/>
            </label>
            <small>PNG, JPEG, WebP or DDS with matching proportions. Spark fits it to {artworkDimensions.join(' × ')} for the native build.</small>
          </div>}
          {context.class==='vehi'&&<details className="native-vehicle-seats"><summary>Native vehicle seats</summary><p className="subtle">Read-only native seat labels, in source order. In Campaign source, Logic / Events → AI vehicle seating uses a case-sensitive part of a label. Each matching row is one seat; duplicate labels are separate seats. Build verifies capacity. Actual occupancy, AI driving and animations require gameplay testing.</p>{context.vehicleSeatIssue&&<Notice>{context.vehicleSeatIssue}</Notice>}{context.vehicleSeats&&<><ol>{context.vehicleSeats.map((label,index)=><li key={index}><code>{label||'(unnamed seat)'}</code></li>)}</ol>{!context.vehicleSeats.length&&<p>This vehicle has no native seats.</p>}</>}</details>}
          {context.class==='scnr'&&<NativeFactionKits context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='scnr'&&<NativeTransportAppend key={context.tagSha256} context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='scnr'&&<NativeCommandLists context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={project.quickForge?undefined:onLevelEditor}/>}
          {context.class==='mach'&&<NativeMachineBehavior key={context.tagSha256} context={context} busy={busy}
            dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal}/>}
          {context.class==='ctrl'&&<section className="native-control-settings"><h3>Native terminal behavior</h3>
            <p className="subtle">Shared device-control tag: these settings affect every copy. Mission roles and scenario power/position groups are separate. Preview → Accept → Save → Build working tag edits; Restore recovers the preceding tag.</p>
            {context.controlSettingsIssue&&<Notice>{context.controlSettingsIssue}</Notice>}
            {context.controlRequiresPlayerActivation&&<Notice tone="info">This tag supplies a native faction or squad terminal. Player-touch activation is required; its mission binding stays protected.</Notice>}
            {context.controlSettings&&<><div className="studio-fields">
              <label>Control type<select aria-label="Native control type" value={control.controlType} disabled={busy||dirty||!!context.controlSettingsIssue} onChange={e=>{setControl({...control,controlType:e.target.value});invalidateProposal();}}><option value="toggle_switch">Toggle switch</option><option value="on_button">On button</option><option value="off_button">Off button</option><option value="call_button">Call button</option></select></label>
              <label>Trigger<select aria-label="Native control trigger" value={control.trigger} disabled={busy||dirty||!!context.controlSettingsIssue} onChange={e=>{setControl({...control,trigger:e.target.value});invalidateProposal();}}><option value="touched_by_player">Touched by player</option><option value="destroyed" disabled={context.controlRequiresPlayerActivation}>Destroyed</option></select></label>
              {([['callValue','Call value',0,1,.05],['automaticActivationRadius','Automatic activation radius',0,10000,.1],['delaySeconds','Activation delay · seconds',0,300,.1]] as const).map(([key,label,min,max,step])=><label key={key}>{label}<input aria-label={label} type="number" min={min} max={max} step={step} value={control[key]} disabled={busy||dirty||!!context.controlSettingsIssue} onChange={e=>{setControl({...control,[key]:e.target.value});invalidateProposal();}}/></label>)}
            </div><p className="subtle">Call value is used by a Call button. Automatic activation radius is the native proximity behavior; it is not a player interaction-distance setting. Zero retains no automatic proximity activation. Engine behavior requires gameplay testing.</p>
            <button disabled={busy||dirty||!!context.controlSettingsIssue||!controlValid||!!context.controlRequiresPlayerActivation&&control.trigger!=='touched_by_player'||!controlChanged||!/^[a-f0-9]{64}$/i.test(context.tagSha256??'')} onClick={()=>makePreview({kind:'controlSettings',settings:{controlType:control.controlType,trigger:control.trigger,callValue:controlNumbers[0],automaticActivationRadius:controlNumbers[1],delaySeconds:controlNumbers[2]},sourceSha256:context.tagSha256!})}>Preview native terminal behavior</button>
            <button disabled={busy||!controlChanged} onClick={()=>{const v=context.controlSettings!;setControl({...v,callValue:String(v.callValue),automaticActivationRadius:String(v.automaticActivationRadius),delaySeconds:String(v.delaySeconds)});invalidateProposal();}}>Reset terminal draft</button></>}
          </section>}
          {context.class==='scnr'&&<NativeDevicePlacements context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={project.quickForge?undefined:onLevelEditor}/>}
          {context.class==='scnr'&&<NativeTriggerVolumes context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={onLevelEditor}/>}
          {context.class==='scnr'&&<NativeObjectiveFlags context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={project.quickForge?undefined:onLevelEditor}/>}
          {context.class==='scnr'&&<NativeCutsceneCameras context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={project.quickForge?undefined:onLevelEditor}/>}
          {context.class==='scnr'&&<NativeStartingPositions kind="player" context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={project.quickForge?undefined:onLevelEditor}/>}
          {context.class==='scnr'&&<NativeStartingPositions inViewport={viewportAi} context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={onLevelEditor}/>}
          {context.class==='scnr'&&<NativeStartingPositions kind="firing" context={context} busy={busy} dirty={dirty} onPreview={makePreview} onDraftChange={invalidateProposal} onLevelEditor={onLevelEditor}/>}
          {!!context.hudArrays?.length&&<details className="native-hud-structure" ref={hudStructure}>
            <summary>Edit native HUD layers</summary>
            <p className="subtle">Preview a layer change before accepting it. Restore returns to the preceding tag.</p>
            <div className="native-field-edit">
              <label>Element group<select aria-label="Native HUD element group" value={hudArray} disabled={busy||dirty} onChange={event=>changeHudDraft(event.target.value,'0')}>
                {hudArray&&!hudGroup&&<option value={hudArray} disabled>Requested group is missing</option>}
                <option value="">Choose a native group…</option>{context.hudArrays.map(array=><option key={array.name} value={array.name} disabled={array.count==null}>{array.label} · {array.count??'unavailable'} / {array.maximum}</option>)}
              </select></label>
              <label>Layer<select aria-label="Native HUD source element" value={hudIndex} disabled={busy||dirty||!hudGroup?.count} onChange={event=>changeHudDraft(hudArray,event.target.value)}>
                {!!hudGroup?.count&&Number(hudIndex)>=hudGroup.count&&<option value={hudIndex} disabled>Element {Number(hudIndex)+1} is missing</option>}
                {hudGroup?.count?Array.from({length:hudGroup.count},(_,index)=><option key={index} value={index}>Element {index+1}</option>):<option value="0">No source element</option>}
              </select></label>
              <button type="button" disabled={busy||dirty||!canDuplicateHudDraft} onClick={()=>previewHudLayer()}>Preview HUD duplicate</button>
              {hudGroup?.canReorder&&<>
                <button type="button" disabled={busy||dirty||!canOrderHud||hudPosition===0} onClick={()=>previewHudLayer('moveEarlier')}>Move layer earlier…</button>
                <button type="button" disabled={busy||dirty||!canOrderHud||hudPosition>=hudGroup!.count!-1} onClick={()=>previewHudLayer('moveLater')}>Move layer later…</button>
                <button type="button" disabled={busy||dirty||!canOrderHud} onClick={()=>previewHudLayer('remove')}>Remove layer…</button>
              </>}
            </div>
            {hudGroup?.issue&&<p className="subtle">{hudGroup.issue}</p>}
            {hudGroup&&hudGroup.count!=null&&hudGroup.count===hudGroup.maximum&&<p className="subtle">This native group is full.</p>}
            {context.hudStructureIssue&&<Notice tone="info">{context.hudStructureIssue}</Notice>}
          </details>}
          {context.class==='scnr'&&<details className="native-encounter-authoring">
            <summary>Append native AI encounter</summary>
            <p className="subtle">Add one source-backed squad, or queue up to 16 named groups / 128 total starts for one reviewed source revision. Each squad has up to 32 starting and firing positions. Existing encounters stay in place. Accept, then Build working tag edits; collision and navigation still need native review.</p>
            {!context.canAppendEncounter&&<Notice tone="info">Requires reviewed solo CE/H1A working source or a ground-supported MegaWorld multiplayer source.</Notice>}
            <div className="native-encounter-actions">
              <button disabled={busy||dirty||!context.canAppendEncounter||!context.firefightPlan}
                title="Prepares saved source-bound wave groups with their authored zones. Preview only; no controller, loadout or source revision is applied until separately reviewed."
                onClick={()=>context.firefightPlan&&makePreview(context.firefightPlan)}>Preview saved Firefight groups</button>
            </div>
            {context.firefightPlan&&<p className="subtle">{context.firefightPlan.encounters.length} saved groups · {context.firefightPlan.encounters.reduce((sum,entry)=>sum+(entry.count??1),0)} starts. Shared zones use partitioned grids. Existing player equipment is retained; review all source positions and native navigation before gameplay.</p>}
            {context.firefightPlanIssue&&<p className="subtle">Saved-group preparation: {context.firefightPlanIssue}. Manual encounter authoring remains separate.</p>}
            {project.source&&!project.quickForge&&<details className="native-actor-import"><summary>Import actor from another map</summary>
              <AssetSourceBrowser actionLabel="Read native encounter actor source" onLoaded={source=>{setActorSource(source);setSourceActor('');setActorQuery('');}}/>
              {actorSource&&<><p className="subtle">{actorSource.project.title} · cache {actorSource.inspection?.header.version??'unavailable'}</p>
                <label>Find actor<input type="search" aria-label="Find native source actor" value={actorQuery} disabled={busy} onChange={event=>setActorQuery(event.target.value)}/></label>
                <label>Source actor<select aria-label="Imported native encounter actor" value={sourceActor} disabled={busy} onChange={event=>setSourceActor(event.target.value)}><option value="">Choose an actor variant</option>{sourceActors.filter(tag=>String(tag.id)===sourceActor&&!actorMatches.slice(0,100).includes(tag)).map(tag=><option key={tag.id} value={tag.id}>{tag.path}</option>)}{actorMatches.slice(0,100).map(tag=><option key={tag.id} value={tag.id}>{tag.path}</option>)}</select></label>
                <small>{actorMatches.length} matches · search to narrow the first100.</small>
                <button type="button" disabled={busy||dirty||!sourceActor||!context.canAppendEncounter} onClick={includeActorSource}>Prepare actor dependencies</button></>}
              {pendingActor&&<p className="subtle">Prepared actor: <code>{pendingActor.nativePath}</code>. {pendingActor.fileCount} native files. <button disabled={busy} onClick={()=>{setActorImport(null);setPreview(null);setAccepted(null);}}>Clear actor selection</button></p>}
              <p className="subtle">Preparation preserves the original map and does not place an actor. Choose it below, set the encounter and positions, then Preview → review → Accept. Its verified actor/model/animation/sound closure joins the same separate source revision. Native Restore restores the scenario while keeping other source files. Save and rebuild; target compatibility, spawning, flight and gameplay need their own checks.</p>
            </details>}
            <label>Encounter name<input aria-label="Native encounter name" maxLength={31} value={encounterName} disabled={busy||dirty} onChange={e=>{setEncounterName(e.target.value);if(!accepted)setPreview(null);}}/></label>
            <label>Actor variant<select aria-label="Native encounter actor" value={actorPath} disabled={busy||dirty} onChange={e=>{setActorPath(e.target.value);if(!accepted)setPreview(null);}}>
              <option value="">Choose an actor from this source…</option>{nativeActorChoices.map(path=><option key={path} value={path}>{path}</option>)}
            </select></label>
            {!context.actorVariants?.length&&<p className="subtle">No indexed actor variant has an available file in this working tagset. Recover/build compatible actor source with its dependencies first.</p>}
            <div className="native-encounter-squad">
              <label>Actors<input aria-label="Native squad actor count" type="number" min={1} max={32} step={1} value={actorCount} disabled={busy||dirty} onChange={e=>{setActorCount(e.target.value);if(!accepted)setPreview(null);}}/></label>
              <label>Spacing<input aria-label="Native squad spacing" type="number" min={0.25} max={16} step={0.25} value={actorSpacing} disabled={busy||dirty} onChange={e=>{setActorSpacing(e.target.value);if(!accepted)setPreview(null);}}/></label>
            </div>
            <p className="subtle">Starts use an X/Y grid centered below, with spacing in native world units. Review every position in the preview; spacing is not collision or pathfinding validation.</p>
            {onPickEncounterCenter&&<button type="button" disabled={busy||dirty||!context.canAppendEncounter} onClick={()=>onPickEncounterCenter(point=>{
              setActorPosition(point.map(value=>String(Math.fround(value))) as [string,string,string]);setShowEncounterMarkers(true);invalidateProposal();
            })}>Place encounter in viewport</button>}
            <fieldset><legend>Native spawn grid center</legend><div className="native-encounter-position">{(['X','Y','Z'] as const).map((axis,index)=><label key={axis}>{axis}<input aria-label={'Native actor '+axis} type="number" step="0.25" min={-2048} max={2048} disabled={busy||dirty} value={actorPosition[index]} onChange={e=>{setActorPosition(old=>old.map((v,i)=>i===index?e.target.value:v) as [string,string,string]);if(!accepted)setPreview(null);}}/></label>)}</div></fieldset>
            <label>
              Major-variant upgrades
              <select value={majorUpgrade ?? ''} disabled={busy || dirty}
                onChange={event => {
                  setMajorUpgrade(nativeMajorUpgrades.find(choice => choice === event.target.value));
                  if (!accepted) setPreview(null);
                }}>
                <option value="">Native default</option>
                {nativeMajorUpgrades.map(choice => <option key={choice} value={choice}>
                  {choice === 'none' ? 'None · keep the exact actor variant' : choice}
                </option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={startActive} disabled={busy||dirty} onChange={e=>{setStartActive(e.target.checked);if(!accepted)setPreview(null);}}/>Allow initial creation</label>
            <p className="subtle">Unchecked keeps the new encounter not initially created. Activate its name through reviewed scenario HaloScript; this does not attach a Firefight controller or prove spawning.</p>
            <div className="native-encounter-actions">
              <button disabled={busy||dirty||!validEncounterDraft} onClick={()=>makePreview({kind:'appendEncounter',...encounterDraft()})}>Preview encounter append</button>
              <button disabled={busy||dirty||!validEncounterDraft||encounterQueue.length>=16||queuedActors+Number(actorCount)>128||encounterQueue.some(entry=>entry.name.toLowerCase()===encounterName.toLowerCase())}
                onClick={()=>{setEncounterQueue(rows=>[...rows,encounterDraft()]);setEncounterName('');setPreview(null);setAccepted(null);}}>Queue this encounter</button>
            </div>
            {!!encounterQueue.length&&<section aria-label="Reviewed encounter group list">
              <p className="subtle">{encounterQueue.length} groups · {queuedActors} starts. This is a temporary review list; Accept retains the resulting native source. Each name can then be bound to a Firefight wave through source-backed controller export after native build/readback.</p>
              <ol className="native-encounter-queue">{encounterQueue.map((entry,index)=><li key={entry.name}>
                <span><strong>{entry.name}</strong> · {entry.count} × {entry.actorPath}<small>{entry.position.join(' / ')} · spacing {entry.spacing} · {entry.startActive?'initially active':'script activation'}{entry.majorUpgrade && ' · upgrades: ' + entry.majorUpgrade}</small></span>
                <button aria-label={'Remove queued encounter '+entry.name} disabled={busy||dirty} onClick={()=>{setEncounterQueue(rows=>rows.filter((_,i)=>i!==index));setPreview(null);setAccepted(null);}}>Remove</button>
              </li>)}</ol>
              <button disabled={busy||dirty||!context.canAppendEncounter||encounterQueue.some(entry=>!nativeActorChoices.includes(entry.actorPath))} onClick={()=>makePreview({kind:'appendEncounters',encounters:encounterQueue})}>Preview all queued encounters</button>
              <button disabled={busy||dirty} onClick={()=>{setEncounterQueue([]);setPreview(null);setAccepted(null);}}>Clear review list</button>
            </section>}
          </details>}
          </div>
          {context.boundingRadius !== null && (
            <div className="native-field-edit">
              <label>
                Native bounding radius
                <input
                  aria-label="Native bounding radius"
                  type="number"
                  min="0"
                  max="100000"
                  step="0.01"
                  value={radius}
                  disabled={busy || dirty}
                  onChange={(e) => {
                    setRadius(e.target.value);
                    if (!accepted) setPreview(null);
                  }}
                />
              </label>
              <button
                type="button"
                disabled={
                  busy ||
                  dirty ||
                  !context.canEdit ||
                  radius.trim() === '' ||
                  !Number.isFinite(Number(radius)) ||
                  Number(radius) < 0 ||
                  Number(radius) > 100000 ||
                  Number(radius) === context.boundingRadius
                }
                onClick={() => makePreview({ kind: 'boundingRadius', value: Number(radius) })}
              >
                Preview radius edit
              </button>
            </div>
          )}
          {context.lensFlareScale !== null && (
            <div className="button-row">
              <span>Lens-flare rotation scale (Invader degrees): {context.lensFlareScale}</span>
              <button
                type="button"
                disabled={busy || dirty || !context.canRepair}
                onClick={() => makePreview({ kind: 'lensFlareScaleRepair' })}
              >
                Preview legacy 360-radian → 0 repair
              </button>
            </div>
          )}
          {(context.editIssue || context.repairIssue) && (
            <Notice tone="info">{context.editIssue ?? context.repairIssue}</Notice>
          )}
        </>
      )}
      {dirty && (
        <Notice tone="info">Save your Spark draft before previewing or accepting native edits.</Notice>
      )}
      {archivePath&&<p role="status">Saved editable tags to <code>{archivePath}</code></p>}
      {busy && <p role="status">{busyLabel}</p>}
      {error && <Notice>{error}</Notice>}
      {dependencies && (
        <section aria-label="Native dependency result">
          <Pill tone={dependencies.complete ? 'green' : 'amber'}>
            {dependencies.complete ? 'References present' : 'Needs review'}
          </Pill>
          <p>{dependencies.detail}</p>
          <details>
            <summary>
              {dependencies.dependencies.length} native references · {dependencies.tool}
            </summary>
            <ul>
              {dependencies.dependencies.map((row) => (
                <li key={row.path}>
                  <code>{row.path}</code>
                  {row.exportProvider
                    ? <> · ZIP copy uses <code>{row.exportProvider}</code></>
                    : (!row.present || row.reportedBroken) && ' · broken / missing'}
                </li>
              ))}
            </ul>
            <pre>{dependencies.output}</pre>
          </details>
        </section>
      )}
      {preview && (
        <section className="native-source-preview" aria-label="Native edit preview">
          <strong>{preview.tag}</strong>
          <p>{preview.detail}</p>
          <ul>
            {preview.fieldChanges.map((change, i) => (
              <li key={i}>
                <code>{change.before}</code> → <code>{change.after}</code>
              </li>
            ))}
          </ul>
          <p className="subtle">
            {preview.changedBytes} binary bytes differ. Writer: {preview.toolId}; the accepted revision
            retains the complete native file. Unexposed fields still require native review.
          </p>
          {!!preview.actorPositions?.length&&<details><summary>{preview.actorPositions.length} reviewed source positions</summary>
            <p className="subtle">These positions passed the native source scalar comparison. Game collision, navigation and spawning remain unverified.</p>
            <ol className="native-encounter-readback">{preview.actorPositions.map((position,index)=><li key={index}><code>{position.map(value=>value.toFixed(4)).join(' · ')}</code></li>)}</ol>
          </details>}
          <div className="button-row">
            <button
              type="button"
              disabled={busy || dirty || preview.currentState !== 'before'}
              onClick={() => accept()}
            >
              Accept as new source revision
            </button>
            <button
              type="button"
              disabled={busy || dirty || preview.currentState !== 'after'}
              onClick={() => accept(true)}
            >
              Restore before-edit tag
            </button>
          </div>
        </section>
      )}
      {accepted && (
        <Notice tone="info">
          {accepted.detail} {accepted.files.toLocaleString()} native files retained.
        </Notice>
      )}
      {context && !ceSource && tagId === undefined && (
        <BaboonTools project={project} tagId={selectedTagId ?? undefined} dirty={dirty} epoch={epoch} />
      )}
    </Container>
  );
}
