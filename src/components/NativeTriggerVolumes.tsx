import {useEffect,useRef,useState} from 'react';
import {useMapState,writeMapSession} from '../mapSession';
import {NATIVE_VOLUME_VIEW,nativeVolumeMatches,volumeDraft,volumeGeometry,volumeClose} from '../nativeTriggerVolume';
import type {NativeVolumeView} from '../nativeTriggerVolume';
import type {NativeOperation,NativeTagContext} from '../nativeOperations';
import {Notice} from './ui';
const regionalAreas = [
 ['extraction_unsc_arrival','UNSC HQ · airlift staging'],
 ['extraction_cov_arrival','Covenant HQ · airlift staging'],
 ['extraction_pelican_zone','Pelican · field pickup'],
 ['extraction_spirit_zone','Spirit · field pickup'],
 ['pelican_return','Pelican · home hover or landing'],
 ['spirit_return','Spirit · home hover or landing'],
 ['extraction_unsc_ground_zone','UNSC · ground evacuation'],
 ['extraction_cov_ground_zone','Covenant · ground evacuation'],
] as const;
function validNativeTriggerName(name: string) {
  const transition = /^bsp ?([0-9]|1[0-5]),([0-9]|1[0-5])$/.exec(name);
  return transition ? transition[1] !== transition[2] : /^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(name);
}
export default function NativeTriggerVolumes({context,busy,dirty,onPreview,onDraftChange,onLevelEditor}:{context:NativeTagContext;busy:boolean;dirty:boolean;onPreview:(op:NativeOperation)=>void;onDraftChange:()=>void;onLevelEditor?:()=>void}){
 const [view,setView]=useMapState<NativeVolumeView|null>(context.projectId,NATIVE_VOLUME_VIEW,()=>null),[selected,setSelected]=useState(0);const details=useRef<HTMLDetailsElement>(null),review=useRef(0);
 const owns=!!view&&nativeVolumeMatches(view,context),index=owns?view.index:context.scenarioVolumes?.[selected]?selected:0,original=owns&&view.append?view.original:context.scenarioVolumes?.[index]??context.scenarioVolumes?.[0];
 const draft=original?.geometry?(owns?view:volumeDraft(original.geometry)):null,geometry=original&&draft?volumeGeometry({...draft,original}):null,changed=!!geometry&&!!original?.geometry&&(!!(owns&&view.append)||!volumeClose(geometry,original.geometry)),blocked=busy||dirty||!!context.triggerEditIssue||!/^[a-f0-9]{64}$/i.test(context.tagSha256??'');
 useEffect(()=>{if(view&&!nativeVolumeMatches(view,context))setView(null);},[context]);useEffect(()=>{onDraftChange();},[JSON.stringify(view)]);
 useEffect(()=>{if(owns&&view.reviewRequest&&review.current!==view.reviewRequest){review.current=view.reviewRequest;if(details.current){details.current.open=true;details.current.querySelector<HTMLInputElement>('[aria-label="Trigger center X"]')?.focus();}}},[context,view?.reviewRequest]);
 function update(patch:Partial<NativeVolumeView>){if(!original||!draft||!context.tagSha256)return;setView({projectId:context.projectId,buildId:context.buildId,tag:context.tag,sourceSha256:context.tagSha256,index,original,active:false,focus:0,...(owns?view:{}),...draft,...patch});onDraftChange();}
 const invalidName=!!(owns&&view.append)&&(!validNativeTriggerName(view.original.name)||(context.scenarioVolumes??[]).some(row=>row.name.toLowerCase()===view.original.name.toLowerCase()));
 return <details className="native-trigger-volumes" ref={details}><summary>Existing trigger areas · {context.scenarioVolumes?.length??0}</summary><p className="subtle">Create or edit a native trigger box. For existing BSPs, name a new box bsp0,1 to switch the whole scenario from BSP 0 to 1. Use separate volumes for each direction. BSP indices start at 0. Center, rotation and size use the exact displayed box; the native corner is derived from that transform. This invisible gameplay trigger is not collision geometry. Preview is temporary; Accept selects new source, then Save/rebuild. Native Restore is separate from project Undo.</p>
 {context.triggerEditIssue&&<Notice tone="info">{context.triggerEditIssue}</Notice>}
 <button type="button" disabled={blocked||(context.scenarioVolumes?.length??1024)>=1024} onClick={()=>{const index=context.scenarioVolumes!.length;let suffix=index+1,name='gs_area_'+suffix;while(context.scenarioVolumes!.some(row=>row.name.toLowerCase()===name.toLowerCase()))name='gs_area_'+(++suffix);const original={name,kind:1,geometry:{forward:[1,0,0] as [number,number,number],up:[0,0,1] as [number,number,number],corner:[-2,-2,0] as [number,number,number],dimensions:[4,4,4] as [number,number,number]}};setSelected(index);setView({projectId:context.projectId,buildId:context.buildId,tag:context.tag,sourceSha256:context.tagSha256!,index,original,...volumeDraft(original.geometry),append:true,active:false,focus:0});onDraftChange();}}>Add native trigger area</button>
 {original&&<label>Native area<select aria-label="Native trigger area" value={index} disabled={busy||dirty} onChange={e=>{setSelected(Number(e.target.value));setView(null);onDraftChange();}}>{owns&&view.append&&<option value={view.index}>New · {view.original.name}</option>}{context.scenarioVolumes?.map((v,i)=><option key={i} value={i}>{i} · {v.name||'Unnamed area'}{v.kind!==1?' · geometry unavailable':''}</option>)}</select></label>}
 {original&&!original.geometry&&<Notice tone="info">This volume uses an axis-aligned or unsupported native representation. Its geometry stays read-only here; use the matching native editor and refresh source. It is never reinterpreted as an oriented box.</Notice>}
 {owns&&view.append&&context.regionalFactionSource&&<label>Extraction area
   <select disabled={blocked} value={regionalAreas.find(([name])=>name===view.original.name)?.[0]??''}
     onChange={event=>{
       const name=event.target.value;
       setView({...view,original:{...view.original,name}});
       onDraftChange();
     }}>
     <option value="">Custom name</option>
     {regionalAreas.map(([name,label])=><option key={name} value={name}
       disabled={context.scenarioVolumes?.some(row=>row.name.toLowerCase()===name)}>{label}</option>)}
   </select>
 </label>}
 {owns&&view.append&&<label>New native area name<input aria-label="New native area name" maxLength={31} disabled={blocked} value={view.original.name} onChange={e=>{setView({...view,original:{...view.original,name:e.target.value}});onDraftChange();}}/></label>}
 {context.regionalFactionSource&&['extraction_unsc_arrival','extraction_cov_arrival'].includes(original?.name??'')&&
   <Notice tone="info">Keep the staging box inside your HQ around the faction starts. Leave the console and exit outside the box. The arrival needs a separate scripted aircraft and a Forerunner build with HQ airlift support.</Notice>}
 {invalidName&&<Notice>Use a unique script identifier or a native name such as bsp0,1 with two distinct BSP indices from 0 to 15.</Notice>}
 {draft&&original?.geometry&&<><div className="studio-fields">{(['center','rotation','dimensions'] as const).map(field=><fieldset key={field}><legend>{field==='center'?'Center':field==='rotation'?'Rotation · degrees':'Size'}</legend>{['X','Y','Z'].map((axis,i)=><label key={axis}>{axis}<input type="number" step={field==='rotation'?1:.1} aria-label={'Trigger '+(field==='dimensions'?'size':field)+' '+axis} value={draft[field][i]} disabled={blocked} onChange={e=>update({[field]:draft[field].map((v,j)=>j===i?e.target.value:v) as [string,string,string]})}/></label>)}</fieldset>)}</div>
 <div className="button-row"><button disabled={blocked||!geometry||!onLevelEditor} onClick={()=>{writeMapSession(context.projectId,'world.ai-start',null);writeMapSession(context.projectId,'world.cutscene-camera',null);update({active:true,focus:Date.now()});onLevelEditor?.();}}>Show trigger area in Level Editor</button><button disabled={blocked||!geometry||!changed||invalidName} onClick={()=>geometry&&onPreview({kind:'triggerVolume',index,name:original.name,geometry,sourceSha256:context.tagSha256!,...(owns&&view.append?{append:true}:{})})}>Preview trigger geometry</button><button disabled={busy||!changed} onClick={()=>{setView(null);onDraftChange();}}>Reset trigger draft</button></div>
 {!geometry&&<Notice>Enter finite center/rotation and positive sizes within the supported coordinate range.</Notice>}</>}
 </details>;
}
