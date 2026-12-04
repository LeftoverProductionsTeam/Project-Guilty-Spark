import ToolEcosystem from './ToolEcosystem';
import HeaderRuntime from './HeaderRuntime';
import type { OpenCeFlavor } from '../runtimeWorkbench';
import type {Project,Settings,RuntimeId} from '../types';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import type { Workspace } from '../types';
import type { WorkspaceFinderItem } from '../workspaceFinder';
import { filterWorkspaceFinder } from '../workspaceFinder';

export default function WorkspaceFinder({items,onNavigate,onClose,project=null,settings,onSettings,onSetupFlavor,launchOnly=false,runtime,onRuntimeChange}: {
  launchOnly?:boolean;runtime:RuntimeId;onRuntimeChange:(runtime:RuntimeId)=>void;
  project?:Project|null;settings?:Settings;onSettings?:()=>void;onSetupFlavor?:(flavor:OpenCeFlavor)=>void;
  items: readonly WorkspaceFinderItem[];
  onNavigate: (id:Workspace)=>void;
  onClose:()=>void;
}){
  const [query,setQuery]=useState('');
  const [selected,setSelected]=useState(0);
  const field=useRef<HTMLInputElement>(null);
  const resultList=useRef<HTMLDivElement>(null);
  const dialog=useRef<HTMLDivElement>(null);
  const titleId=useId();
  const results=launchOnly?[]:filterWorkspaceFinder(items,query,24);
  const activeIndex=Math.max(0,Math.min(selected,Math.max(0,results.length-1)));
  const resultStatusId=useId();
  const externalId=useId();
  const external=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement;
    field.current?.focus();
    return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
  },[]);
  useEffect(()=>{setSelected(0);},[query]);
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
  const navigate=(id:Workspace)=>{onNavigate(id);onClose();};
  const moveResult=(direction:number)=>{
    if(!results.length)return;
    const next=Math.min(Math.max(activeIndex+direction,0),results.length-1);
    setSelected(next);
    resultList.current?.querySelectorAll('.gs-finder-item')[next]?.scrollIntoView({block:'nearest'});
  };
  return <div className="gs-finder-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div ref={dialog} className="gs-finder-dialog" data-launch-only={launchOnly||undefined} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="gs-finder-top"><div className="gs-finder-title"><Command size={17}/><strong id={titleId}>{launchOnly?'Launch Halo tools':'Find tools & workspaces'}</strong></div>{settings&&!launchOnly&&<button type="button" aria-controls={externalId} onClick={()=>{
        external.current?.scrollIntoView({block:"start"});
        external.current?.focus({preventScroll:true});
      }}>External tools</button>}<button className="icon-button" onClick={onClose} aria-label="Close workspace search"><X size={18}/></button></div>
      <div className="gs-finder-field"><Search size={19}/><input ref={field} aria-label={launchOnly?"Search Halo tools":"Search workspaces"} aria-describedby={launchOnly?undefined:resultStatusId} aria-controls="gs-finder-results" placeholder={launchOnly?"Search installed tools and setup…":"Search tools, setup, maps, tags…"} value={query} onChange={event=>{setSelected(0);setQuery(event.target.value);}}
        onKeyDown={e=>{
          if(e.key==='ArrowDown'){e.preventDefault();moveResult(1);}
          else if(e.key==='ArrowUp'){e.preventDefault();moveResult(-1);}
          else if(e.key==='Enter'&&results.length){e.preventDefault();navigate(results[activeIndex].id);}
        }}/><kbd>Esc</kbd></div>
      {!launchOnly&&<span id={resultStatusId} className="gs-sr-only" role="status" aria-live="polite">{results.length} matching workspaces. {results.length ? `Selected: ${results[activeIndex].label}.` : 'Try a shorter query.'}</span>}
      <div ref={resultList} id="gs-finder-results" className="gs-finder-results" aria-label="Tool results">
        {!launchOnly&&<div className="gs-finder-workspaces" aria-label="Matching workspaces">
        {results.map((item,index)=><button key={`${item.id}:${item.label}`} className={activeIndex===index?'gs-finder-item active':'gs-finder-item'} aria-label={item.label} aria-description={item.help} title={item.help} aria-current={activeIndex===index?'true':undefined} onMouseEnter={()=>setSelected(index)} onClick={()=>navigate(item.id)}>
          <strong>{item.label}</strong><ArrowRight size={16}/>
        </button>)}
        {!results.length&&<div className="gs-finder-empty" role="status">No workspace matches. Try a simpler term such as “maps”, “tags”, or “build”.</div>}
        </div>}
        {settings&&<section ref={external} id={externalId} tabIndex={-1} className="gs-finder-installed" aria-label="External tools"><HeaderRuntime label="Halo runtime" ariaLabel="Tool launcher runtime" className="field" includeCompatibility value={runtime} onChange={onRuntimeChange} onSetupFlavor={onSetupFlavor ? flavor => { onClose(); onSetupFlavor(flavor); } : undefined}/><ToolEcosystem compact launchFirst={launchOnly} heading={launchOnly?"Tools for selected Halo":"Installed tools & downloads"} project={project} settings={settings} runtime={runtime} search={query} onSettings={()=>{onClose();onSettings?.();}} onOpenWorkspace={navigate}/></section>}

      </div>
      {!launchOnly&&<div className="gs-finder-footer"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>}
    </div>
  </div>;
}
