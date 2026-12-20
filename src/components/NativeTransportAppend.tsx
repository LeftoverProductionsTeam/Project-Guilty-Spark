import {useEffect,useState} from 'react';
import type {NativeTagContext,NativeOperation,NativeTransportAppend as Transport} from '../nativeOperations';
import {Notice} from './ui';
/** Existing recovered-source review/accept owns the write; this is only its form. */
export default function NativeTransportAppend({context,busy,dirty,onPreview,onDraftChange}:{context:NativeTagContext;busy:boolean;dirty:boolean;onPreview:(operation:NativeOperation)=>void;onDraftChange:()=>void}){
 const [name,setName]=useState<Transport['name']>(context.canAppendAirlift&&!context.canAppendTransport?'ff_pelican':'extraction_pelican'),[tag,setTag]=useState('');
 const [position,setPosition]=useState(['','','']),[rotation,setRotation]=useState(['0','0','0']);
 const [owner,setOwner]=useState('');
 const [arrival,setArrival]=useState(''),[departure,setDeparture]=useState('');
 const airlift=name==='ff_pelican'||name==='ff_spirit';
 const flights=context.airliftRecordings??[];
 const starts=context.vehicleStarts??[];
 function copyStart(id:string){
  const start=starts.find(item=>String(item.index)===id);
  if(!start)return;
  setTag(start.tagPath);
  setPosition(start.position.map(String));
  setRotation(start.rotationDegrees.map(String));
 }
 const flightValid=!airlift||(arrival!==departure&&[arrival,departure].every(selected=>flights.some(clip=>clip.name===selected)));
 const ownerBsp=!airlift&&context.regionalFactionSource&&owner.trim()!==''?Number(owner):undefined;
 const ownerValid=ownerBsp===undefined||(Number.isInteger(ownerBsp)&&ownerBsp>=0&&ownerBsp<16);
 const blocked=busy||dirty||!(airlift?context.canAppendAirlift:context.canAppendTransport);
 const valid=!blocked&&flightValid&&ownerValid&&/^[a-f0-9]{64}$/i.test(context.tagSha256??'')&&tag.trim().length>0&&tag.trim().length<=230&&!tag.startsWith('-')&&[...position,...rotation].every(value=>value.trim()!==''&&Number.isFinite(Number(value)))&&position.every(value=>Math.abs(Number(value))<=2048)&&rotation.every(value=>Math.abs(Number(value))<=360);
 useEffect(()=>onDraftChange(),[name,tag,owner,arrival,departure,...position,...rotation,context.tagSha256]);
 return <details className="native-transport-append"><summary>Add a dropship · Firefight or Extraction</summary>
  {airlift?<p className="subtle">Choose flights recorded for this aircraft and starting pose. Spark copies them for Runtime Waves and keeps the originals. Maps with scripted Firefight waves cannot use this delivery method.</p>:<p className="subtle">Append a native aircraft and its boarding, recall and landing groups. Existing placements, scripts and indices stay in place. Add the pilot and flight recordings in their existing editors.</p>}
  {!context.canAppendTransport&&!context.canAppendAirlift&&<Notice tone="info">Open editable campaign source for Firefight, or a supported Extraction source for transport signals. Finish any shared editing session first.</Notice>}
  <fieldset disabled={blocked}>
   <label>Native transport role<select aria-label="New native transport role" value={name} onChange={e=>{
     setName(e.target.value as Transport['name']);
     setArrival('');setDeparture('');
   }}>{context.canAppendTransport&&<optgroup label="Extraction"><option value="extraction_pelican">UNSC · Pelican</option><option value="extraction_spirit">Covenant · Spirit</option></optgroup>}
     {context.canAppendAirlift&&<optgroup label="Firefight · Runtime Waves"><option value="ff_pelican">Firefight · UNSC Pelican</option><option value="ff_spirit">Firefight · Covenant Spirit</option></optgroup>}
   </select></label>
   {airlift&&(context.airliftIssue||flights.length<2?<Notice tone="info">{context.airliftIssue||'This scenario needs two different native flight recordings. Choose campaign source with an approach and a departure.'}</Notice>:<>
     {context.vehicleStartIssue&&<Notice tone="info">Enter the pose manually. {context.vehicleStartIssue}</Notice>}
     {starts.length>0&&<label>Copy vehicle and starting pose
       <select aria-label="Copy vehicle and starting pose" value="" onChange={event=>copyStart(event.target.value)}>
         <option value="">Choose an existing vehicle or enter the pose below…</option>
         {starts.map(start=><option key={start.index} value={start.index}>{start.name} · {start.tagPath}</option>)}
       </select>
       <small>This fills in the vehicle, position and angles below. Choose the starting pose used by the approach recording.</small>
     </label>}
     {(['Approach','Departure'] as const).map((leg,i)=><label key={leg}>{leg} recording
       <select aria-label={leg+" recording"} value={i?departure:arrival} onChange={e=>(i?setDeparture:setArrival)(e.target.value)}>
         <option value="">Choose a flight…</option>
         {flights.map(clip=><option key={clip.name} value={clip.name} disabled={clip.name===(i?arrival:departure)}>{clip.name} · {(clip.ticks/30).toFixed(1)} s</option>)}
       </select>
     </label>)}
     <small>End the approach level in the air with room for passengers to exit. End departure out of sight. Verify the flight in game.</small>
   </>)}
   {!!context.vehicleSources?.length&&<label>Vehicle from this map<select aria-label="Known native vehicle source" value={context.vehicleSources.includes(tag)?tag:''} onChange={e=>setTag(e.target.value)}><option value="">Choose or enter an existing source path</option>{context.vehicleSources.map(path=><option key={path} value={path}>{path}</option>)}</select></label>}
   <label>Aircraft tag path<input aria-label="Native aircraft tag path" maxLength={230} value={tag} placeholder="vehicles/pelican/pelican" onChange={e=>setTag(e.target.value)}/></label>
   <p className="subtle">Use a relative path without .vehicle. Recover/import the complete aircraft and dependencies into this working tagset first. Preview verifies actual aircraft type, passenger seats and the full dependency closure; a car or missing tag is refused. Originals and unrelated SDK folders are not changed.</p>
   <div className="native-encounter-position">{position.map((value,i)=><label key={i}>World {['X','Y','Z'][i]}<input aria-label={'New aircraft '+['X','Y','Z'][i]} type="number" step="any" value={value} onChange={e=>setPosition(position.map((v,j)=>i===j?e.target.value:v))}/></label>)}</div>
   <div className="native-encounter-position">{rotation.map((value,i)=><label key={i}>{['Yaw','Pitch','Roll'][i]} · degrees<input aria-label={'New aircraft '+['yaw','pitch','roll'][i]} type="number" step="any" value={value} onChange={e=>setRotation(rotation.map((v,j)=>i===j?e.target.value:v))}/></label>)}</div>
   {!airlift&&context.regionalFactionSource&&<label title="Optional. Use an Invader editor and compiler with native vehicle BSP ownership support.">Owning BSP<input aria-label="Aircraft owning BSP" type="number" min={0} max={15} step={1} value={owner} onChange={e=>setOwner(e.target.value)}/></label>}
   <button type="button" disabled={!valid} onClick={()=>onPreview({kind:'appendTransport',...((airlift?context.sourceTarget==='mcc-cea':context.regionalFactionSource)?{regionalMcc:true}:{}),transport:{name,...(airlift?{airliftRecordings:[arrival,departure] as [string,string]}:{}),tagPath:tag.trim(),ownerBsp,position:position.map(Number) as [number,number,number],rotationRadians:rotation.map(value=>Number(value)*Math.PI/180) as [number,number,number]},sourceSha256:context.tagSha256!})}>Preview native aircraft append</button>
  </fieldset>
  {airlift?<p className="subtle">Preview and accept a separate source revision. Save and build working tag edits. In Forerunner, use Runtime Waves and review Firefight → Enemy Settings → Airlift. Required needs routes for every aircraft faction that can spawn, including leaders.</p>:<p className="subtle">Review → Accept selects a separate source revision. Native Restore recovers the exact original scenario; project Undo is separate. Save and Build working tag edits, inspect the compiled aircraft and signals, then prepare the existing Forerunner dropship controller. Use actual ground/clearance and native pilot routes; compile/readback does not prove boarding, landing, flight or settlement.</p>}
 </details>;
}
