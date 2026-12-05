import {useEffect,useState,useMemo} from 'react';
import {call,native} from './api';
import type {OpenProject,Project} from './types';
import {assemblySignature} from './bspAssembly';
import type {AssemblyReport,BspAssembly} from './bspAssembly';
import {assemblyViewportSource,currentAssemblyPreview,currentAssemblyDraftPreview} from './assemblyViewport';
import {publishTextureResources} from './textureResourceScope';
/** One RAM source admission per reviewed donor identity, independent of motion. */
export function useAssemblyDonor(project:Project, draft:BspAssembly|null, active:boolean){
 const [preview,setPreview]=useState<AssemblyReport['viewport']>(undefined);
 const [previewError,setPreviewError]=useState<{key:string;message:string}|null>(null);
 const baseline=useMemo(()=>assemblySignature(project.bspAssembly??null),[project.bspAssembly]);
 const activeDraft=useMemo(()=>assemblySignature(draft),[draft]);
 const accept=(value:AssemblyReport['viewport'])=>draft
   ? currentAssemblyDraftPreview(project,draft,baseline,value)
   : currentAssemblyPreview(project,value);
 const joined=accept(preview),plan=draft??project.bspAssembly;
 useEffect(()=>{const received=(event:Event)=>{const value=(event as CustomEvent<AssemblyReport['viewport']>).detail;
  if(accept(value)){setPreview(value);setPreviewError(null);}
 };window.addEventListener('gs:bsp-source-preview',received);return()=>window.removeEventListener('gs:bsp-source-preview',received);},[project.id,project.source?.sha256,project.bspAssembly,draft,baseline]);
 const previewKey=JSON.stringify([project.id,project.source?.sha256,baseline]);
 const hasPreview=!!joined;
 const showingApplied=!draft||activeDraft===baseline;
 useEffect(()=>{
  const applied=project.bspAssembly;
  if(!native||!active||!applied||!showingApplied||hasPreview)return;
  // Undo/Redo and reopening a project may have no retained viewport mesh.
  // Rebuild the applied recipe through the same native source-only check.
  let current=true;
  const timer=setTimeout(()=>{
   void call<AssemblyReport>('preview_bsp_assembly',{projectId:project.id,includeGeometry:true,draft:applied})
    .then(report=>{
     if(!current)return;
     const rebuilt=currentAssemblyPreview(project,report.viewport);
     if(rebuilt){setPreview(rebuilt);setPreviewError(null);}
    }).catch(error=>{if(current)setPreviewError({key:previewKey,message:String(error)});});
  },200);
  return()=>{current=false;clearTimeout(timer);};
 },[active,previewKey,showingApplied,hasPreview]);
 const key=plan?JSON.stringify([project.id,plan.donorProjectId,plan.donorSource.sha256,plan.donorSource.preservedPath,plan.donorSource.resourceDirectory,plan.donorSource.resourceSha256]):'';
 const [state,setState]=useState<{key:string;open:OpenProject|null;error:string}>({key:'',open:null,error:''});
 useEffect(()=>{let live=true;if(!key||!native)return;setState({key,open:null,error:''});
 void call<OpenProject>('open_bsp_assembly_donor',{projectId:project.id,donorProjectId:plan?.donorProjectId,donorSourceSha256:plan?.donorSource.sha256}).then(open=>{if(!live)return;if(open.inspection?.sha256!==plan?.donorSource.sha256)throw Error('Selected donor source identity changed');publishTextureResources(open.project);setState({key,open,error:''});}).catch(error=>{if(live)setState({key,open:null,error:String(error)});});
 return()=>{live=false;};},[key]);
 const runtime=project.buildTargets?.find(target=>target.id===project.activeBuildTarget)?.runtimeId;
 const includeGameplay=runtime==='mccSteam' || !!plan?.separateNativeBsps || (!runtime&&project.source?.cacheVersion===13);
 const donor=useMemo(()=>{if(!plan||state.key!==key||!state.open)return {source:null,error:state.key===key?state.error:'',loading:!!plan&&native&&!(state.key===key&&state.error)};try{return {source:assemblyViewportSource(state.open,plan,includeGameplay),error:'',loading:false};}catch(error){return {source:null,error:String(error),loading:false};}},[state,key,plan?.donorBspIndex,plan?.includeDonorScenery,includeGameplay]);
 return {...donor,plan,preview:joined,
   error:donor.error||(showingApplied&&previewError?.key===previewKey?previewError.message:'')};
}
