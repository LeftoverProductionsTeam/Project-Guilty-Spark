import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {call,native} from '../api';
import{WorkspacePanel}from'./WorkspacePanels';
import {NumberField,Notice} from './ui';
import {readHistoryLimit} from '../historyPreferences';
import {isEditingText} from '../editorFlight';
import {sameLivePosition,sameLiveSession} from '../liveScene';
import type {Vec3,RuntimeId} from '../types';
import LiveScaleControls,{type ScaleChange,type ScaleObject,type ScaleReceipt} from './LiveScaleControls';
import NativeSprintControls from './NativeSprintControls';
import NativeCameraControls from './NativeCameraControls';
import LiveSessionRecovery from './LiveSessionRecovery';
import { disconnectLiveSession } from '../liveSession';
import type {ThreadReleaseStatus} from '../liveSession';
import {useWorkspaceActivity} from './WorkspaceActivity';
export interface LiveObjectState extends ScaleObject {tagPath:string;position:Vec3;velocity:Vec3;forward:Vec3;up:Vec3;parentDatum:number;player:boolean}
export interface LiveStatus {pid:number;sessionToken:string;cleanupPending?:boolean;threadRelease?:ThreadReleaseStatus;activeVehiclePhysics:boolean;activeSharedScales:boolean;scaleKeeperError:string|null;snapshot:{profile:string;identity:{scenario:string;checksum:number;tagCount:number;scenarioDatum:number};objects:LiveObjectState[]};detail:string}
type Status=LiveStatus;
type Record={datum:number;tagDatum:number;kind?:'move';before:Vec3;after:Vec3}|ScaleChange;
type LiveHistory={past:Record[];future:Record[]};
// Keep confirmed receipts when the user switches editor modes or map tabs.
let retained:{identity:string;history:LiveHistory;selected:string}={identity:'',history:{past:[],future:[]},selected:''};
interface Receipt {datum:number;applied:boolean;observedPosition:Vec3|null;message:string}
export interface LiveViewportControls {status:LiveStatus|null;selected:number|null;select:(datum:number|null)=>void;move:(datum:number,position:Vec3,basis:LiveStatus)=>Promise<void>;scale:(datum:number,size:number)=>Promise<void>;busy:boolean}
export default function LiveObjectInspector({viewport,presentation='sidebar',controlsOpen=false,keyboardEnabled=()=>true,runtimeId='mccSteam',rebuildControls}:{viewport?:(controls:LiveViewportControls)=>ReactNode;presentation?:'sidebar'|'drawer';controlsOpen?:boolean;keyboardEnabled?:(status:Status|null)=>boolean;runtimeId?:RuntimeId;rebuildControls?:ReactNode}={}){
  const {active:workspaceActive}=useWorkspaceActivity();
  const adapterAvailable=runtimeId==='mccSteam';
  const [status,setStatus]=useState<Status|null>(null),[mods,setMods]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(''),[id,setId]=useState(retained.selected),[draft,setDraft]=useState<Vec3>([0,0,0]),[message,setMessage]=useState(''),[history,renderHistory]=useState<LiveHistory>(retained.history);
  const [sampleIssue,setSampleIssue]=useState('');
  const staleSample=useRef(false);
  const statusRef=useRef(status);statusRef.current=status;
  const historyRef=useRef(history);const pendingHistory=useRef<('undo'|'redo')[]>([]);
  function setHistory(update:LiveHistory|((h:LiveHistory)=>LiveHistory)){const next=typeof update==='function'?update(historyRef.current):update;historyRef.current=next;retained.history=next;renderHistory(next);}
  const mounted=useRef(true),active=useRef(false),polling=useRef(false),sampleEpoch=useRef(0);const object=status?.snapshot.objects.find(o=>String(o.datum)===id);
  const [shared,setShared]=useState(false);useEffect(()=>setShared(false),[id]);
  const mapIdentity=status?`${status.sessionToken ?? status.pid}:${status.snapshot.identity.scenario}:${status.snapshot.identity.checksum}`:'';
  const identityRef=useRef(retained.identity);
  useEffect(()=>{if(!status)return;if(identityRef.current!==mapIdentity){identityRef.current=mapIdentity;pendingHistory.current=[];setHistory({past:[],future:[]});setId('');setShared(false);}retained={identity:mapIdentity,history,selected:id};},[mapIdentity,history,id]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;sampleEpoch.current++;};},[]);
  useEffect(()=>{if(native&&workspaceActive&&adapterAvailable)void refresh().catch(()=>{});},[workspaceActive,adapterAvailable]);
  const draftOrigin=useRef<Vec3|null>(null);
  function useObservedPosition(position:Vec3){
    draftOrigin.current=[...position];
    setDraft([...position]);
  }
  useEffect(()=>{
    if(object)useObservedPosition(object.position);
    else draftOrigin.current=null;
  },[id,mapIdentity]);
  function markSampleIssue(issue:string){staleSample.current=!!issue;setSampleIssue(issue);}
  async function refresh(){
    const epoch=++sampleEpoch.current;
    try{
      const next=await call<Status>('live_mcc_sample');
      if(mounted.current&&epoch===sampleEpoch.current){markSampleIssue('');setStatus(next);}
      return next;
    }catch(error){
      if(mounted.current&&epoch===sampleEpoch.current&&statusRef.current){
        pendingHistory.current=[];
        markSampleIssue(String(error));
      }
      throw error;
    }
  }
  useEffect(()=>{if(!native||!workspaceActive||!adapterAvailable)return;const timer=setInterval(()=>{if(active.current||polling.current)return;polling.current=true;void refresh().catch(()=>{}).finally(()=>{polling.current=false;});},status&&!sampleIssue?100:1000);return()=>clearInterval(timer);},[status?.pid,!!sampleIssue,workspaceActive,adapterAvailable]);
  const blocked=!!status?.cleanupPending||!!sampleIssue;
  async function perform(f:()=>Promise<void>){if(active.current)return;active.current=true;sampleEpoch.current++;setBusy(true);setError('');try{await f();}catch(error){if(mounted.current)setError(String(error));}finally{active.current=false;if(mounted.current)setBusy(false);const next=pendingHistory.current.shift();if(next)queueMicrotask(()=>void historyOperation(next));}}
  async function move(record:Record,reverse=false,basis=status){
    if(staleSample.current)throw Error('Refresh the game connection before editing live objects.');
    const sessionToken=basis?.sessionToken;
    if(!basis||!sessionToken)throw new Error('Refresh the live connection before editing.');
    const confirmSession=async()=>{
      // The adapter already verified the applied write. A failed follow-up
      // sample pauses new edits but must leave the receipt available to undo.
      const sample=await refresh().catch(()=>null);
      if(!sample||sameLiveSession(basis,sample))return sample;
      pendingHistory.current=[];setHistory({past:[],future:[]});setMessage('');
      throw new Error('Live connection changed after the edit. Its history was not carried into the new session.');
    };
    if(record.kind==='scale'){
      const result=await call<ScaleReceipt>('live_mcc_scale_object',{expectedSession:sessionToken,operation:{datum:record.datum,tagDatum:record.tagDatum,expectedScale:reverse?record.after:record.before,scale:reverse?record.before:record.after,includeSharedPhysics:record.shared}});
      if(!result.applied)throw new Error(result.message);setMessage(result.message);await confirmSession();return;
    }
    const expectedPosition=reverse?record.after:record.before, position=reverse?record.before:record.after;
    const current=await refresh();
    if(!sameLiveSession(basis,current))throw Error('Live connection changed before the edit. Select the object again.');
    const target=current.snapshot.objects.find(object=>object.datum===record.datum&&object.tagDatum===record.tagDatum);
    if(!target||target.parentDatum!==4294967295)throw Error('Object is gone or attached. Select an independent game object.');
    if(!sameLivePosition(target.position,expectedPosition))throw Error('The game moved this object. Use its observed position before editing again.');
    const [receipt]=await call<Receipt[]>('live_mcc_move_object',{expectedSession:sessionToken,operation:{
      datum:record.datum,tagDatum:record.tagDatum,expectedPosition:target.position,position,
    }});
    if(!receipt?.applied||!receipt.observedPosition)throw Error(receipt?.message??'The game did not confirm the position.');
    const sample=await confirmSession();
    const observed=sample?.snapshot.objects.find(object=>object.datum===record.datum&&object.tagDatum===record.tagDatum);
    if(sample&&(!observed||!sameLivePosition(observed.position,receipt.observedPosition))){
      if(observed&&String(record.datum)===id)useObservedPosition(observed.position);
      setMessage('');
      throw Error('The game changed the object after the write. The viewport shows the latest observed state.');
    }
    const applied=observed?.position??receipt.observedPosition;
    if(String(record.datum)===id)useObservedPosition(applied);
    if(reverse)record.before=applied;
    else record.after=applied;
    setMessage(sample?'Game position confirmed.':'Game write acknowledged. Waiting for the next viewport read.');

  }
  function historyOperation(direction:'undo'|'redo'):Promise<void>{if(staleSample.current)return Promise.resolve();if(active.current){if(pendingHistory.current.length<readHistoryLimit())pendingHistory.current.push(direction);return Promise.resolve();}return perform(async()=>{const entry=direction==='undo'?historyRef.current.past.at(-1):historyRef.current.future[0];if(!entry)return;const op={...entry};await move(op,direction==='undo');setHistory(h=>direction==='undo'?{past:h.past.slice(0,-1),future:[op,...h.future]}:{past:[...h.past,op].slice(-readHistoryLimit()),future:h.future.slice(1)});});}
  const undo=()=>historyOperation('undo'),redo=()=>historyOperation('redo');
  useEffect(()=>{if(!workspaceActive||!adapterAvailable||!status||blocked||!keyboardEnabled(status))return;const key=(e:KeyboardEvent)=>{if(e.target instanceof Element&&e.target.closest('.gs-render-features,.gs-world-environment-panel'))return;if((!e.ctrlKey&&!e.metaKey)||e.altKey)return;const numeric=e.target instanceof HTMLInputElement&&['number','range'].includes(e.target.type);if(isEditingText(e.target)&&!numeric)return;const k=e.key.toLowerCase();if(k==='z'||k==='y'){e.preventDefault();e.stopImmediatePropagation();void(k==='y'||e.shiftKey?redo():undo());}};document.addEventListener('keydown',key,true);return()=>document.removeEventListener('keydown',key,true);},[history,busy,id,status,blocked,keyboardEnabled,workspaceActive,adapterAvailable]);
  const remember=(op:Record)=>setHistory(h=>({past:[...h.past,op].slice(-readHistoryLimit()),future:[]}));
  const externalMove=(datum:number,position:Vec3,basis:LiveStatus)=>perform(async()=>{
    const object=basis.snapshot.objects.find(candidate=>candidate.datum===datum);
    if(!object)throw Error('Refresh the live instance before dragging it.');
    const operation:Record={datum,tagDatum:object.tagDatum,before:[...object.position],after:position};
    await move(operation,false,basis);
    remember(operation);
  });
  const externalScale=(datum:number,size:number)=>perform(async()=>{const current=status?.snapshot.objects.find(o=>o.datum===datum);if(!current)throw new Error('Refresh the live instance before resizing.');const scope=[1,2,3].includes(current.kind);if(scope&&!shared)throw new Error('Confirm the shared vehicle/item scope in the size controls before using the scale gizmo.');const op:ScaleChange={kind:'scale',datum,tagDatum:current.tagDatum,before:current.scale,after:size,shared:scope};await move(op);remember(op);});
  const inspector=<section className="analysis-card live-object-inspector"><h2>{adapterAvailable?'Live Halo 1 objects · MCC':'Game connection'}</h2>{rebuildControls}{adapterAvailable&&<p>Move and resize actual objects in the current game. Vehicle size includes coupled contact geometry, mass and inertia.</p>}
    {!adapterAvailable&&<Notice tone="info">{status?'This connection remains bound to MCC. Changing the selected runtime does not retarget it; Undo and Disconnect remain available.':'This runtime has no validated Spark Live Link write adapter. Source editing, native builds and SparkLink collaboration remain separate. Select MCC for the reviewed game-object adapter.'}</Notice>}
    {!status?adapterAvailable?<><LiveSessionRecovery disabled={busy} onBusyChange={value=>{active.current=value;sampleEpoch.current++;setBusy(value);}} onReleased={report=>{sampleEpoch.current++;markSampleIssue('');setStatus(null);pendingHistory.current=[];setHistory({past:[],future:[]});setError('');setMessage(report.detail);}}/><label><input type="checkbox" checked={mods} disabled={!adapterAvailable} onChange={e=>setMods(e.target.checked)}/> I launched MCC using Anti-Cheat Disabled in Steam</label><button disabled={!native||!mods||busy||!adapterAvailable} onClick={()=>{if(!adapterAvailable)return;void perform(async()=>{const s=await call<Status>('live_mcc_connect',{modsMode:mods});markSampleIssue('');setStatus(s);setHistory({past:[],future:[]});setMessage('Connected to the loaded game map.');});}}>Connect current Halo 1 session</button></>:null:<>
      <p role="status">{status.snapshot.identity.scenario} · {status.snapshot.objects.length} live objects · PID {status.pid}</p>
      {status.cleanupPending&&<Notice tone="warn">{status.threadRelease?.issue ? `${status.threadRelease.issue} New edits are blocked. Disconnect retries recorded thread releases before restoring temporary data. An operation may already have changed data before its release failed.` : 'Live cleanup is pending. New edits are paused. Park and exit affected vehicles, then retry Disconnect; retained changes still need cleanup.'}</Notice>}
      {sampleIssue&&<Notice tone="warn"><span>Game read paused. The last verified connection and its edit history are retained. {sampleIssue}</span> <button disabled={busy} onClick={()=>void perform(async()=>{await refresh();})}>Refresh game connection</button></Notice>}
      <NativeSprintControls blocked={busy||blocked}/>
      <NativeCameraControls blocked={busy||blocked}/>
      {status.activeSharedScales&&<Notice tone="info">Shared sizes are temporary. Keep Spark open while using them. Park and exit affected vehicles before undoing, disconnecting or closing Spark; original item sizes and vehicle physics are restored on disconnect.</Notice>}
      {status.scaleKeeperError&&<Notice tone="error">{status.scaleKeeperError}</Notice>}
      <input type="search" aria-label="Find live Halo object" value={query} onChange={e=>setQuery(e.target.value)} placeholder="warthog, cyborg, scenery…"/>
      <select aria-label="Live Halo object" value={id} onChange={e=>setId(e.target.value)}><option value="">Choose an actual game object…</option>{status.snapshot.objects.filter(o=>o.tagPath.toLowerCase().includes(query.toLowerCase())).map(o=><option key={o.datum} value={o.datum}>{o.tagPath} · #{o.datum.toString(16)}{o.player?' · your player':''}</option>)}</select>
      {object&&<><p>Observed XYZ: {object.position.map(v=>v.toFixed(3)).join(', ')}{object.player?' · Own actor':''}</p><div className="vector-fields">{(['X','Y','Z']as const).map((axis,i)=><NumberField key={axis} label={`Live position ${axis}`} value={draft[i]} onCommit={value=>setDraft(d=>d.map((v,j)=>i===j?value:v)as Vec3)}/>)}</div>
        <button disabled={busy||blocked} onClick={()=>void perform(async()=>{const before=draftOrigin.current;if(!before)throw Error('Choose an object and read its current position.');const op={datum:object.datum,tagDatum:object.tagDatum,before:[...before]as Vec3,after:[...draft]as Vec3};await move(op);remember(op);})}>Apply live object position</button><button onClick={()=>useObservedPosition(object.position)}>Use observed position</button></>}
      {object&&<LiveScaleControls object={object} count={status.snapshot.objects.length} busy={busy||!!status.cleanupPending} blocked={!!status.scaleKeeperError||blocked} perform={perform} apply={op=>move(op)} remember={remember} sharedValue={shared} onSharedChange={setShared}/>}
      <div className="analysis-actions"><button disabled={busy||blocked||!history.past.length} onClick={()=>void undo()}>Undo live edit (Ctrl+Z)</button><button disabled={busy||blocked||!history.future.length} onClick={()=>void redo()}>Redo live edit (Ctrl+Y)</button><button disabled={busy} onClick={()=>void perform(async()=>{const report=await disconnectLiveSession(status.sessionToken);sampleEpoch.current++;markSampleIssue('');setStatus(null);pendingHistory.current=[];setHistory({past:[],future:[]});setMessage(report.detail);})}>{status.threadRelease?.pendingThreads ? 'Retry thread release & disconnect' : 'Disconnect live session'}</button></div>
    </>}{message&&<p role="status">{message}</p>}{error&&<Notice tone="error">{error}</Notice>}<p className="subtle">Moves affect this running session. They do not rewrite a source map. Rotation, spawning, BSP replacement and free-camera hooks are not enabled. Reloading or respawning can invalidate a binding. Undo entries require a confirmed game write.</p>
  </section>;
  return <div className={presentation==='drawer'?'level-connected-view':viewport?'live-editor-layout':'live-inspector-layout'}>
    {presentation==='drawer'?<WorkspacePanel id="connection" label="Game connection"><details className="level-session-controls" open={controlsOpen||!!rebuildControls||undefined}><summary>Connect to your Halo game · {status?'connected':'offline'}</summary>{inspector}</details></WorkspacePanel>:inspector}
    {viewport?.({status,selected:id?Number(id):null,select:datum=>setId(datum===null?'':String(datum)),move:externalMove,scale:externalScale,busy:busy||blocked})}</div>;
}
