import ToolEcosystem from './ToolEcosystem';
import HeaderRuntime from './HeaderRuntime';
import type { OpenCeFlavor } from '../runtimeWorkbench';
import type {Project,Settings,RuntimeId} from '../types';
import { useEffect, useMemo, useId, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import type { WorkspaceFinderItem } from '../workspaceFinder';
import { type FeatureNavigation, featureWorkflowTarget, openFeatureWorkflow, readFeatureGuide } from '../featureWorkflow';
import { workspaceLabel } from '../workspaceCatalog';
import { taskItems, filterWorkspaceFinder } from '../workspaceFinder';

export default function WorkspaceFinder({items,onNavigate,onClose,onNewLevel,project=null,settings,onSettings,onSetupFlavor,launchOnly=false,runtime,onRuntimeChange}: {
  launchOnly?:boolean;runtime:RuntimeId;onRuntimeChange:(runtime:RuntimeId)=>void;
  project?:Project|null;settings?:Settings;onSettings?:()=>void;onSetupFlavor?:(flavor:OpenCeFlavor)=>void;
  items: readonly WorkspaceFinderItem[];
  onNavigate: FeatureNavigation;
  onClose:()=>void;
  onNewLevel?:()=>void;
}){
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState(0);
  const field=useRef<HTMLInputElement>(null);
  const resultList=useRef<HTMLDivElement>(null);
  const dialog=useRef<HTMLDivElement>(null);
  const titleId=useId();
  const [scope,setScope]=useState('all');
  const [limit,setLimit]=useState(24);
  const matches=useMemo(()=>{
    if(launchOnly)return [];
    const candidates=scope==='tasks'?taskItems:scope==='workspaces'?items:[...items,...taskItems];
    return filterWorkspaceFinder(candidates,query,candidates.length);
  },[items,query,scope,launchOnly]);
  const results=matches.slice(0,limit);
  const activeIndex=Math.max(0,Math.min(selected,Math.max(0,results.length-1)));
  const resultStatusId=useId();
  const externalId=useId();
  const external=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement;
    field.current?.focus();
    return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
  },[]);
  useEffect(()=>{resultList.current?.scrollTo(0,0);},[query,scope]);
  const closeRef=useRef(onClose);
  closeRef.current=onClose;
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeRef.current();}
      if(e.key!=='Tab')return;
      const elements=[...dialog.current?.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),select:not(:disabled),a[href]')??[]];
      const first=elements[0],last=elements[elements.length-1];
      if(!first||!last){e.preventDefault();return;}
      if(e.shiftKey&&(document.activeElement===first||!dialog.current?.contains(document.activeElement))){e.preventDefault();last.focus();}
      if(!e.shiftKey&&(document.activeElement===last||!dialog.current?.contains(document.activeElement))){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',onKey,true);
    return()=>{document.removeEventListener('keydown',onKey,true);};
  },[]);
  const navigate:FeatureNavigation=(id,setup)=>{onNavigate(id,setup);onClose();};
  const needsMap=(item:WorkspaceFinderItem)=>!!item.feature && item.feature.workspace!=='library' && featureWorkflowTarget(item.feature,project)==='library';
  // Offer each prerequisite once even when a search finds many guides.
  const firstNewLevel=onNewLevel?results.find(item=>needsMap(item)&&item.feature?.workshopEntry):undefined;
  const firstLibrary=results.find(item=>needsMap(item)&&(!onNewLevel||!item.feature?.workshopEntry));
  const describe=(item:WorkspaceFinderItem)=>{
    if(!item.feature)return item.help;
    if(needsMap(item))return item.feature.workshopEntry?'Guide · Create or open an editable level first':'Guide · Open a map first';
    return 'Open '+workspaceLabel(item.id==='world'?'quickforge':item.id);
  };
  const open=(item:WorkspaceFinderItem)=>{
    if(!item.feature)return navigate(item.id);
    if(needsMap(item))readFeatureGuide(item.feature.id,navigate);
    else openFeatureWorkflow(item.feature,project,navigate);
  };
  const moveResult=(direction:number)=>{
    if(!results.length)return;
    const next=Math.min(Math.max(activeIndex+direction,0),matches.length-1);
    if(next>=limit)setLimit(limit+24);
    setSelected(next);
    requestAnimationFrame(()=>resultList.current?.querySelectorAll('.gs-finder-item')[next]?.scrollIntoView({block:'nearest'}));
  };
  return <div className="gs-finder-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div ref={dialog} className="gs-finder-dialog" data-launch-only={launchOnly||undefined} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="gs-finder-top"><div className="gs-finder-title"><Command size={17}/><strong id={titleId}>{launchOnly?'Launch Halo tools':'Find tools & workspaces'}</strong></div>{settings&&!launchOnly&&scope==='all'&&<button type="button" aria-controls={externalId} onClick={()=>{
        external.current?.scrollIntoView({block:"start"});
        external.current?.focus({preventScroll:true});
      }}>External tools</button>}<button className="icon-button" onClick={onClose} aria-label="Close workspace search"><X size={18}/></button></div>
      <div className="gs-finder-field"><Search size={19}/><input ref={field} aria-label={launchOnly?"Search Halo tools":"Search workspaces"} aria-describedby={launchOnly?undefined:resultStatusId} aria-controls="gs-finder-results" placeholder={launchOnly?"Search installed tools and setup…":"Try “make a tunnel”, “visual scripting” or “change the sky”…"} value={query} onChange={event=>{setSelected(0);setLimit(24);setQuery(event.target.value);}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='ArrowDown'){e.preventDefault();moveResult(1);}
          else if(e.key==='ArrowUp'){e.preventDefault();moveResult(-1);}
          else if(e.key==='Enter'&&results.length){e.preventDefault();open(results[activeIndex]);}
        }}/>{!launchOnly&&<select aria-label="Search in" value={scope} onChange={event=>{
          setScope(event.target.value);setSelected(0);setLimit(24);field.current?.focus();
        }}>
          <option value="all">All tools</option>
          <option value="workspaces">Workspaces</option>
          <option value="tasks">Tasks &amp; guides</option>
        </select>}</div>
      {!launchOnly&&<span id={resultStatusId} className="gs-sr-only" role="status" aria-live="polite">{matches.length} results. {results.length ? `Selected: ${results[activeIndex].label}. ${describe(results[activeIndex])}.` : 'Try a shorter query.'}</span>}
      <div ref={resultList} id="gs-finder-results" className="gs-finder-results" aria-label="Tool results">
        {!launchOnly&&<div className="gs-finder-workspaces" aria-label="Matching workspaces and tasks">
        {results.map((item,index)=><div className="gs-finder-row" key={item.feature?.id??'workspace-'+item.id}><button className={activeIndex===index?'gs-finder-item active':'gs-finder-item'} aria-label={item.label} aria-description={describe(item)} aria-current={activeIndex===index?'true':undefined} onMouseMove={()=>{if(index!==activeIndex)setSelected(index);}} onClick={()=>open(item)}>
          <span><strong>{item.label}</strong><small>{describe(item)}</small></span><ArrowRight size={16}/>
        </button>
          {item===firstNewLevel&&onNewLevel&&<button type="button" onClick={()=>{onClose();onNewLevel();}}>New level</button>}
          {item===firstLibrary&&<button type="button" onClick={()=>navigate('library')}>Map library</button>}
          {item.feature&&!needsMap(item)&&<button type="button" aria-label={'Guide for '+item.label} onClick={()=>readFeatureGuide(item.feature!.id,navigate)}>Guide</button>}
        </div>)}
        {results.length<matches.length&&<button type="button" onClick={()=>setLimit(limit+24)}>Show more · {results.length} of {matches.length}</button>}
        {!results.length&&<div className="gs-finder-empty" role="status">No matching Spark tools. Try “maps”, “tags” or “build”. <button type="button" onClick={()=>navigate('features')}>Browse features</button></div>}
        </div>}
        {settings&&scope==='all'&&<section ref={external} id={externalId} tabIndex={-1} className="gs-finder-installed" aria-label="External tools"><HeaderRuntime label="Halo runtime" ariaLabel="Tool launcher runtime" className="field" includeCompatibility value={runtime} onChange={onRuntimeChange} onSetupFlavor={onSetupFlavor ? flavor => { onClose(); onSetupFlavor(flavor); } : undefined}/><ToolEcosystem compact launchFirst={launchOnly} heading={launchOnly?"Tools for selected Halo":"Installed tools & downloads"} project={project} settings={settings} runtime={runtime} search={query} onSettings={()=>{onClose();onSettings?.();}} onOpenWorkspace={navigate}/></section>}

      </div>
      {!launchOnly&&<div className="gs-finder-footer"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>}
    </div>
  </div>;
}
