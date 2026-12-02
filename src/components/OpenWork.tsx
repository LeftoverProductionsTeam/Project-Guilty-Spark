import {useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent as ReactKeyboardEvent} from 'react';
import {AppWindow,ChevronDown,ExternalLink,Search,X} from 'lucide-react';
import {mapWorkspaces,workspaceCatalog,workspaceLabel} from '../workspaceCatalog';
import type {MapDocuments} from '../mapDocuments';
import type {Workspace,JobEvent,LibraryEntry} from '../types';
import {call,native} from '../api';
import {baboonSessionEvent,type BaboonDashboard,type BaboonPoll} from '../baboon';
import type {ToolProcessView} from '../runtimeWorkbench';
import type {WorkflowRoute} from '../workflowHistory';
import type {WorkspaceWindow} from '../useWorkspaceWindows';
import {shouldDetachTab} from '../tabDetach';
import './openWork.css';

const workSections = {work:'Open windows', projects:'Saved projects', history:'History'} as const;
type WorkSection = keyof typeof workSections;
const sectionOrder = Object.keys(workSections) as WorkSection[];
const sectionLabels = {tools:'Halo tools',dependencies:'Halo dependencies',interface:'Interface Studio',storage:'Storage',guides:'Guides',glossary:'Glossary',academy:'Academy'};

export default function OpenWork({workspace,documents,entries,windows,recent,error,jobs,disabled,onNavigate,onSelect,onOpenProject,onProjectWindow,onRecent,onFocus,onRefresh,onWindow}:{
  workspace:Workspace;documents:MapDocuments;windows:WorkspaceWindow[];recent:WorkflowRoute[];error:string;
  jobs:JobEvent[];
  entries:LibraryEntry[];disabled:boolean;
  onOpenProject:(id:string)=>void;onProjectWindow:(id:string)=>void;
  onNavigate:(route:Workspace)=>void;onSelect:(id:string)=>void;onRecent:(route:WorkflowRoute)=>void;
  onFocus:(label:string)=>void;onRefresh:()=>void;onWindow:(workspace:Workspace,another?:boolean)=>void;
}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[section,setSection]=useState<WorkSection>('work');
  const [handoff,setHandoff]=useState<{projectId:string;tag:string;status:string}|null>(null),[processes,setProcesses]=useState<ToolProcessView[]>([]);
  const handoffCache=useRef(new Map<string,{at:number;value:typeof handoff}>());
  const root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null),search=useRef<HTMLInputElement>(null);
  const drag=useRef<{pointer:number;x:number;y:number}|null>(null),suppressClick=useRef(false);
  const close=()=>{setOpen(false);button.current?.focus();};
  const toggle=()=>{if(open)close();else setOpen(true);};
  const showSection=(value:WorkSection)=>{setSection(value);setQuery('');};
  // Focus before paint. A deferred animation-frame callback could steal focus
  // after the user had already moved to the last control with the keyboard.
  useLayoutEffect(()=>{
    if(!open)return;
    for(const menu of document.querySelectorAll<HTMLDetailsElement>('#gs-window-header details[open]')) menu.open=false;
    search.current?.focus();
  },[open]);
  useEffect(()=>{if(open)onRefresh();},[open]);
  useEffect(()=>{
    const dismiss=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
    const reveal=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.section==='projects')showSection('projects');if(detail?.open===true){setOpen(true);search.current?.focus();}else toggle();};
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&open){event.preventDefault();event.stopImmediatePropagation();close();}
      if(event.key==='Tab'&&open){
        const controls=[...root.current?.querySelectorAll<HTMLElement>('.gs-open-work-popup button:not(:disabled),.gs-open-work-popup input,.gs-open-work-popup select')??[]].filter(e=>e.tabIndex>=0&&e.getClientRects().length&&!e.closest('[inert]'));
        const target=event.shiftKey&&document.activeElement===controls[0]?controls.at(-1):!event.shiftKey&&document.activeElement===controls.at(-1)?controls[0]:null;
        if(target){event.preventDefault();target.focus();}
      }
      if((event.ctrlKey||event.metaKey)&&event.shiftKey&&!event.altKey&&event.code==='KeyP'){event.preventDefault();event.stopImmediatePropagation();toggle();}
    };
    window.addEventListener('pointerdown',dismiss);window.addEventListener('keydown',key,true);window.addEventListener('gs:open-work',reveal);
    return()=>{window.removeEventListener('pointerdown',dismiss);window.removeEventListener('keydown',key,true);window.removeEventListener('gs:open-work',reveal);};
  },[open]);
  useEffect(()=>{
    if(!native||!open)return;let alive=true;
    // Reuse the native handoff/process records on demand. Opening this menu
    // neither launches a tool nor installs a second background polling loop.
    const refresh=async()=>{
      const id=documents.activeId;setHandoff(null);
      const running=await call<ToolProcessView[]>('runtime_tool_processes').catch(()=>[]);
      if(alive)setProcesses(running.filter(p=>p.status==='running'||p.exitCode!==null&&p.exitCode!==0));
      if(!id||!windows.some(w=>w.current&&w.writable&&w.project===id))return;
      const cached=handoffCache.current.get(id);
      if(cached&&Date.now()-cached.at<30000){if(alive)setHandoff(cached.value);return;}
      const report=await call<BaboonDashboard>('baboon_report',{projectId:id}).catch(()=>null);
      if(!alive)return;
      if(!report?.sessionId){handoffCache.current.set(id,{at:Date.now(),value:null});return;}
      const poll=await call<BaboonPoll>('baboon_poll',{projectId:id,sessionId:report.sessionId}).catch(()=>null);
      if(alive&&poll){const value={projectId:id,tag:poll.tag,status:poll.integrity?.invalidFiles?'Invalid save · review required':poll.running?'Native editor open':poll.changes.changedFiles?'Saved changes · reconcile':'Saved handoff · review or resume'};handoffCache.current.set(id,{at:Date.now(),value});if(handoffCache.current.size>12)handoffCache.current.delete(handoffCache.current.keys().next().value!);setHandoff(value);}
    };
    const changed=()=>{if(documents.activeId)handoffCache.current.delete(documents.activeId);void refresh();};
    void refresh();window.addEventListener(baboonSessionEvent,changed);window.addEventListener('guilty-spark-native-source-changed',changed);
    return()=>{alive=false;window.removeEventListener(baboonSessionEvent,changed);window.removeEventListener('guilty-spark-native-source-changed',changed);};
  },[open,documents.activeId]);
  const title=(id:string|null)=>{
    const document=documents.documents.find(d=>d.id===id);
    return document?.history.current?.title??document?.queuedTitle??entries.find(e=>e.id===id)?.title;
  };
  const words=query.toLowerCase().trim().split(/\s+/);
  const match=(text:string)=>words.every(word=>text.toLowerCase().includes(word));
  const openWindows=windows.filter(w=>match(w.title+' '+(w.workspace?workspaceLabel(w.workspace):'')+' '+(w.panel??'')));
  const openMaps=documents.documents.filter(d=>match((d.history.current?.title??d.queuedTitle??'')+' '+(d.history.current?.source?.engine??'')));
  const savedProjects=entries.filter(e=>match(e.title+' '+(e.engine??'')));
  const routeLabel=(route:WorkflowRoute)=>{
    const section=route.workspace==='settings'?route.settingsTab:route.workspace==='learning'?route.learningSection:undefined;
    return workspaceLabel(route.workspace)+(section?' · '+sectionLabels[section]:'');
  };
  const historyRows=recent.filter(route=>match(routeLabel(route)+' '+(mapWorkspaces.includes(route.workspace)?title(route.projectId)??'':'')));
  const results=useRef<HTMLDivElement>(null);
  const jobMatches=(job:JobEvent)=>match([title(job.projectId),job.phase,job.message].join(' '));
  const latestJobs=useMemo(()=>{const latest=new Map<string,JobEvent>();for(const job of jobs)latest.set(job.jobId,job);return [...latest.values()].reverse();},[jobs]);
  const running=latestJobs.filter(job=>job.progress<100&&!['failed','blocked','cancelled','canceled','completed','validated'].includes(job.phase));
  const visibleRunning=running.filter(jobMatches);
  const failed=latestJobs.filter(job=>(job.severity==='error'||['failed','blocked'].includes(job.phase))&&jobMatches(job)).slice(0,3);
  const visibleHandoff=handoff&&match([title(handoff.projectId),handoff.tag,handoff.status,'External tools'].join(' '))?handoff:null;
  const visibleProcesses=processes.filter(p=>match([title(p.projectId),p.actionId,p.detail,'External tools',p.status].join(' ')));
  const noOpenMatches=!openWindows.length&&!openMaps.length&&!visibleRunning.length&&!failed.length&&!visibleHandoff&&!visibleProcesses.length;
  function navigateResults(event:ReactKeyboardEvent<HTMLElement>){
    if(event.nativeEvent.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    const fromSearch=event.target===search.current;
    if(!fromSearch&&!(event.target instanceof HTMLButtonElement))return;
    const items=Array.from(results.current?.querySelectorAll<HTMLButtonElement>('[data-work-result]:not(:disabled)')??[]);
    const at=items.indexOf(event.target as HTMLButtonElement);
    if(!fromSearch&&at===-1)return;
    if(fromSearch&&event.key==='Enter'&&query.trim()&&items.length===1){event.preventDefault();items[0].click();return;}
    const next=event.key==='ArrowDown'?items[at+1]:event.key==='ArrowUp'?(fromSearch?items.at(-1):items[at-1]??search.current):undefined;
    if(!next)return;
    event.preventDefault();next.focus();
  }
  const choose=(action:()=>void)=>{close();action();};
  return <div className="gs-open-work" ref={root}>
    <button ref={button} aria-label="Open work and workspace windows" aria-expanded={open} title={`${workspaceLabel(workspace)} · open maps, saved projects and workspace windows (Ctrl+Shift+P). Drag out for another workspace view.`}
      onPointerDown={event=>{if(event.button!==0||!native||disabled)return;suppressClick.current=false;drag.current={pointer:event.pointerId,x:event.clientX,y:event.clientY};event.currentTarget.setPointerCapture(event.pointerId);}}
      onPointerMove={event=>{const start=drag.current;if(start?.pointer===event.pointerId)root.current?.toggleAttribute('data-detaching',shouldDetachTab(start,{x:event.clientX,y:event.clientY},event.currentTarget.getBoundingClientRect()));}}
      onPointerUp={event=>{const start=drag.current;drag.current=null;root.current?.removeAttribute('data-detaching');if(start?.pointer===event.pointerId&&shouldDetachTab(start,{x:event.clientX,y:event.clientY},event.currentTarget.getBoundingClientRect())){suppressClick.current=true;setOpen(false);onWindow(workspace,true);}}}
      onPointerCancel={()=>{drag.current=null;root.current?.removeAttribute('data-detaching');}}
      onClick={event=>{if(suppressClick.current&&event.detail){suppressClick.current=false;return;}toggle();}}><AppWindow size={14}/><span>Work</span>{!!running.length&&<small aria-label={`${running.length} running task${running.length===1?'':'s'}`}>●</small>}<ChevronDown size={10}/></button>
    {open&&<section className="gs-open-work-popup" role="dialog" aria-label="Open work" onKeyDown={navigateResults}>
      <header><strong>Open Work</strong><button aria-label="Close open work" onClick={close}><X size={14}/></button></header>
      <div role="tablist" aria-label="Open Work views" className="gs-work-sections" onKeyDown={event=>{
        const at=sectionOrder.indexOf(section);
        const next=event.key==='Home'?sectionOrder[0]:event.key==='End'?sectionOrder.at(-1):
          event.key==='ArrowLeft'?sectionOrder[(at+sectionOrder.length-1)%sectionOrder.length]:
          event.key==='ArrowRight'?sectionOrder[(at+1)%sectionOrder.length]:undefined;
        if(!next)return;
        event.preventDefault();
        showSection(next);
        event.currentTarget.querySelector<HTMLButtonElement>('[data-section="'+next+'"]')?.focus();
      }}>{sectionOrder.map(id=><button key={id} id={'gs-work-tab-'+id} role="tab" data-section={id} aria-selected={section===id} tabIndex={section===id?0:-1} aria-controls="gs-work-selection" onClick={()=>showSection(id)}>{workSections[id]}</button>)}</div>
      <label className="gs-open-work-search"><Search size={14}/><input ref={search} type="search" placeholder={section==='projects'?'Search saved projects…':section==='history'?'Search workspace history…':'Search maps or windows…'} aria-label="Search open work" value={query} maxLength={160} onChange={e=>setQuery(e.target.value)}/></label>
      {section==='work'&&<div className="gs-role-choice"><label>Workspace in this window<select aria-label="Workspace in this window" value={workspace} onChange={e=>choose(()=>onNavigate(e.target.value as Workspace))}>{workspaceCatalog.filter(item=>item.id!=='interface').map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label></div>}
      <div id="gs-work-selection" key={section} ref={results} role="tabpanel" aria-labelledby={'gs-work-tab-'+section} className="gs-open-work-groups">{section==='projects'?<section aria-label="Saved project selection">{savedProjects.map(e=>{const opened=documents.documents.some(d=>d.id===e.id);return <div className="gs-saved-project-row" key={e.id}><button data-work-result className="gs-work-row" aria-label={'Open saved project '+e.title} disabled={disabled} title={opened?'Switch to this open map, keeping its unsaved draft and history':'Open this saved project in this window; keep your other maps open'} onClick={()=>choose(()=>onOpenProject(e.id))}><span><strong>{e.title}</strong><small>{e.engine??'Source project'}</small></span><small>{e.id===documents.activeId?'Active':opened?'Switch':'Open'}</small></button><button aria-label={'Open saved project '+e.title+' in another window'} title={native?'Open another workspace view; keep this window and its drafts in place':'Separate windows require the desktop application'} disabled={!native||disabled} onClick={()=>choose(()=>onProjectWindow(e.id))}><ExternalLink size={14}/></button></div>;})}{!savedProjects.length&&<p role="status">{entries.length?'No saved projects match.':'Your saved projects will appear here.'}</p>}<button className="gs-work-row" onClick={()=>choose(()=>onNavigate('library'))}>Open Map library</button></section>:section==='history'?<section aria-label="Workspace history">
        {historyRows.map((route,i)=>{
          const needsMap=mapWorkspaces.includes(route.workspace)&&!!route.projectId;
          const mapTitle=needsMap?title(route.projectId):undefined;
          const available=!needsMap||!!mapTitle;
          const closed=needsMap&&!documents.documents.some(d=>d.id===route.projectId);
          return <button data-work-result className="gs-work-row" disabled={!available||disabled} key={[route.projectId,route.workspace,i].join(':')} onClick={()=>choose(()=>onRecent(route))}>
            <span><strong title={routeLabel(route)}>{routeLabel(route)}</strong>{needsMap&&<small>{mapTitle??'Map unavailable'}</small>}</span>
            <small>{!available?'Unavailable':closed?'Reopen':'Return'}</small>
          </button>;
        })}
        {!historyRows.length&&<p role="status">{query.trim()?'No history matches.':'Visited workspaces appear here.'}</p>}
      </section>:<>
        {(visibleHandoff||visibleProcesses.length>0)&&<section aria-label="External tool handoffs"><h3>External tools</h3>{visibleHandoff&&<button data-work-result disabled={disabled} className="gs-work-row" onClick={()=>choose(()=>onRecent({workspace:'tags',projectId:visibleHandoff.projectId,settingsTab:'tools'}))}><span><strong>{title(visibleHandoff.projectId)??'Source handoff'} · {visibleHandoff.tag}</strong><small>{visibleHandoff.status}</small></span><small>Review</small></button>}{visibleProcesses.map(p=><button data-work-result disabled={disabled} className="gs-work-row" key={p.id} onClick={()=>choose(()=>onRecent({workspace:'build',projectId:p.projectId,settingsTab:'tools'}))}><span><strong>{title(p.projectId)??'Native tool'} · {p.actionId}</strong><small>{p.status==='running'?'Running':`Exited · ${p.exitCode}`} · {p.detail}</small></span></button>)}</section>}
        {!!visibleRunning.length&&<section aria-label="Running tasks"><h3>Running tasks</h3>{visibleRunning.map(job=><button data-work-result disabled={disabled} className="gs-work-row" key={job.jobId} onClick={()=>choose(()=>onRecent({workspace:'build',projectId:job.projectId,settingsTab:'tools'}))}><span><strong>{documents.documents.find(d=>d.id===job.projectId)?.history.current?.title??'Build snapshot'}</strong><small>{job.phase} · {job.message}</small></span><small>{job.progress>0?`${Math.round(job.progress)}%`:'Running'}</small></button>)}</section>}
        {!!failed.length&&<section aria-label="Tasks needing attention"><h3>Needs attention</h3>{failed.map(job=><button data-work-result disabled={disabled} className="gs-work-row" key={job.jobId} onClick={()=>choose(()=>onRecent({workspace:'build',projectId:job.projectId,settingsTab:'tools'}))}><span><strong>{job.phase}</strong><small>{job.message}</small></span></button>)}</section>}
        {!!openWindows.length&&<section aria-label="Spark windows"><h3>Windows</h3>{openWindows.map(w=><button data-work-result key={w.label} className="gs-work-row" aria-label={`Focus ${w.title} · ${w.workspace?workspaceLabel(w.workspace):'Starting'}`} onClick={()=>choose(()=>onFocus(w.label))}><AppWindow size={14}/><span><strong>{w.title}{w.dirty?' ●':''}</strong><small>{w.workspace?workspaceLabel(w.workspace):'Starting'}{w.panel?` · ${w.panel}`:''}{w.project?` · ${w.writable?'Editing':'Following'}`:''}</small></span><small>{w.current?'Here':'Focus'}</small></button>)}</section>}
        {!!openMaps.length&&<section aria-label="Open maps in this window"><h3>Maps in this window</h3>{openMaps.map(d=><button data-work-result disabled={disabled} key={d.id} className="gs-work-row" onClick={()=>choose(()=>onSelect(d.id))}><span><strong>{d.history.current?.title??d.queuedTitle}{d.history.dirty?' ●':''}</strong><small>{d.history.current?.source?.engine??(d.queuedTitle?'Loads on selection':'QuickForge source')}{d.history.current?.builds?.length?' · build history available':''}</small></span><small>{d.id===documents.activeId?'Active':'Return'}</small></button>)}</section>}
        {noOpenMatches&&<p role="status">{query.trim()?'No open windows or maps match.':'Open a map from Saved projects.'}</p>}
        </>}{error&&<p role="alert">{error}</p>}
      </div>
      {section==='work'&&native&&<footer><button disabled={disabled} title="Keep this window open and create another view" onClick={()=>choose(()=>onWindow(workspace,true))}><ExternalLink size={14}/> Open another view</button></footer>}
    </section>}
  </div>;
}
