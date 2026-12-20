import PagedSurface from './PagedSurface';
import WorkspaceSession from './WorkspaceSession';
import {navigateComposite,focusCompositeItem} from '../keyboardNavigation';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWorkspaceActivity } from './WorkspaceActivity';
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {NavigationToggle} from './WorkspaceNavigation';
import { Search, PanelLeftClose, X, RotateCcw, SlidersHorizontal, SquareArrowOutUpRight, Expand, Shrink, CornerUpLeft } from 'lucide-react';
import { useMapState,readMapSession,writeMapSession } from '../mapSession';
import {native} from '../api';
import {getCurrentWindow} from '@tauri-apps/api/window';
import { useWindowFullscreen } from '../useWindowFullscreen';
import { WindowControls } from './WindowFrame';
import { requestedPanel } from '../detachedPanels';
import type { PanelDragAnchor } from '../detachedPanels';
import { changePanel, cleanLayout, defaultPanel, drawerInsets, inspectorPanelId, levelPanelId, worldOutliner } from '../workspaceLayout';
import type { PanelPlacement, WorkspaceLayout } from '../workspaceLayout';
import '../workspacePanels.css';
import './mapTabsMenu.css';
export const LevelToolbarContext = createContext<((host: HTMLDivElement | null) => void) | null>(null);

export function LevelToolbarSlot() {
  const attach = useContext(LevelToolbarContext);
  return attach ? <div className="gs-level-toolbar-slot" ref={attach} /> : null;
}

interface Descriptor {
  id: string;
  label: string;
  defaultDock?: PanelPlacement['dock'];
  defaultOpen?: boolean;
  defaultSize?: number;
}
export const defaultAssetShelfHeight=236;
const levelDrawers = [
  {...worldOutliner, label:'World Outliner'},
  {ids:['asset-library'], label:'Asset Library', dock:'bottom', size:defaultAssetShelfHeight},
  {ids:[inspectorPanelId], label:'Inspector', dock:'right', size:340},
] as const;
export interface WorkspaceFileAction {
  id: string; label: string; run: () => void; disabled?: boolean; hint?: string; shortcut?: string; group?: 'new';
}
interface ContextValue {
  mapFirst:boolean;
  scope:string;
  workspace:string;
  registerFileActions: (scope: string, actions: WorkspaceFileAction[]) => () => void;
  contentHosts: Record<string, HTMLDivElement | null>;
  attachContent: (id: string, element: HTMLDivElement | null) => void;
  host: HTMLDivElement | null;
  panels: Record<string, PanelPlacement>;
  registered: readonly Descriptor[];
  peek: string | null;
  register: (d: Descriptor) => () => void;
  update: (id: string, p: Partial<PanelPlacement>) => void;
  attention: (id: string, count: number) => void;
  reveal: (id: string) => void;
  detach?: (id:string, anchor?:PanelDragAnchor)=>Promise<boolean>;
  canDetach?: (id:string)=>boolean;
  editHere?:()=>void;
  detached: string|null;
  insets:{left:number;right:number;top:number;bottom:number};
}
const Context = createContext<ContextValue | null>(null);
export function closeOtherHeaderMenus(current:HTMLDetailsElement){
  for(const menu of document.querySelectorAll<HTMLDetailsElement>('.gs-file-menu[open],.gs-map-switcher[open],.gs-panel-overflow[open],.gs-layout-menu[open],.gs-studio-menu[open]'))if(menu!==current)menu.open=false;
}
export function headerMenuKeyDown(event:ReactKeyboardEvent<HTMLDetailsElement>){
  if(event.defaultPrevented || event.target instanceof Element&&event.target.closest('input,select,textarea,[role="menu"]')||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();const menu=event.currentTarget;menu.open=true;
  const buttons=[...menu.querySelectorAll<HTMLElement>('[role="menuitem"],button:not(:disabled)')].filter(item=>!item.matches(':disabled')&&item.getClientRects().length>0&&!item.closest('[hidden],[inert]')),at=buttons.indexOf(document.activeElement as HTMLElement);
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:at<0?(event.key==='ArrowUp'?buttons.length-1:0):(at+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
  if(buttons[next])focusCompositeItem(buttons[next]);
}
export function HeaderTools({children,target="gs-header-workspace-tools"}:{children:ReactNode;target?:string}){
  const [host,setHost]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>setHost(target?document.getElementById(target):null),[target]);
  return host?createPortal(children,host):children;
}
export default function WorkspacePanels({
  id,
  workspace,
  children,
  actions,
  viewActions,
  onPopout,
  onNewWindow,
  onLaunchTools,
  fileActions = [],
  onEditHere,
  onDetachPanel,
  canDetachPanel,
  onSaveLayout,
  onRestoreLayout,
  layoutName,
  layoutNames,
  onLayoutName,
  onListLayouts,
}: {
  id: string;
  workspace: string;
  children: ReactNode;
  actions?: ReactNode;
  viewActions?: ReactNode;
  onPopout?:()=>void;
  onNewWindow?:()=>void;
  onLaunchTools?:()=>void;
  fileActions?: WorkspaceFileAction[];
  onEditHere?:()=>void;
  onDetachPanel?:(id:string, anchor?:PanelDragAnchor)=>Promise<boolean>;
  canDetachPanel?:(id:string)=>boolean;
  onSaveLayout?:()=>void;
  onRestoreLayout?:(name:string)=>void;
  layoutName?:string;
  layoutNames?:string[];
  onLayoutName?:(name:string)=>void;
  onListLayouts?:()=>void;
}) {
  const detached=native?requestedPanel(location.search,workspace):null;
  const [restoreChoice,setRestoreChoice]=useState('');
  const savedArrangement=layoutNames?.includes(restoreChoice)?restoreChoice:layoutNames?.includes(layoutName?.trim()??'')?layoutName!.trim():layoutNames?.[0]??'';
  const contentRoot=useRef<HTMLDivElement>(null);
  const [contentSize,setContentSize]=useState({width:innerWidth,height:innerHeight});
  useLayoutEffect(()=>{const node=contentRoot.current;if(!node)return;const observer=new ResizeObserver(()=>{const r=node.getBoundingClientRect();setContentSize(old=>old.width===r.width&&old.height===r.height?old:{width:r.width,height:r.height});});observer.observe(node);return()=>observer.disconnect();},[]);
  useLayoutEffect(()=>{
    const root=contentRoot.current;
    if(!root||document.documentElement.dataset.gsWorkspaceTransitions==='false'||document.documentElement.dataset.gsReducedMotion==='true'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const animation=root.animate?.([{opacity:.82},{opacity:1}],{duration:160,easing:'ease-out'});
    return()=>animation?.cancel();
  },[id,workspace]);
  const windowLayoutId=native?`${id}:window:${getCurrentWindow().label}`:id;
  const [requestedDrawer,setRequestedDrawer] = useMapState(id,'level.requestedDrawer','');
  const [docked, setDocked] = useMapState<WorkspaceLayout>(windowLayoutId, `layout.${workspace}`, () => readMapSession<WorkspaceLayout>(id,`layout.${workspace}`,{
    version: 1,
    focus: false,
    panels: {},
  }));
  const [hideBars,setHideBars]=useMapState(windowLayoutId,'level.hideBars',true);
  const [overlayMode,setOverlayMode]=useMapState(windowLayoutId,'level.mapFirst',false);
  const [overlay,setOverlay]=useMapState<WorkspaceLayout>(windowLayoutId,'level.overlayPanels',{version:1,focus:false,panels:{}});
  const mapFirst=workspace==='level'&&!detached&&overlayMode;
  const raw=mapFirst?overlay:docked, setRaw=mapFirst?setOverlay:setDocked;
  // A new detached view inherits the last layout, then arranges its own panels.
  // Moving a drawer on one monitor must not cover another window's inspector.
  useEffect(()=>{if(!native||detached)return;const persist=()=>writeMapSession(id,`layout.${workspace}`,docked);persist();window.addEventListener('gs:save-viewport-context',persist);return()=>window.removeEventListener('gs:save-viewport-context',persist);},[id,workspace,docked,detached]);
  const normalizeLayout = useCallback((value: unknown) => cleanLayout(value, workspace === 'level'), [workspace]);
  const layout = useMemo(() => normalizeLayout(raw), [normalizeLayout, raw]);
  const { fullscreen, change: changeFullscreen, error: windowError } = useWindowFullscreen();
  const [peek, setPeek] = useState<string | null>(null);
  const [frameError, setFrameError] = useState('');
  const [windowHost,setWindowHost]=useState<HTMLElement|null>(null);
  useEffect(()=>setWindowHost(document.getElementById('gs-window-actions')),[]);
  useEffect(()=>{
    const dismiss=(event:PointerEvent)=>{if(!(event.target instanceof Node))return;
      for(const menu of document.querySelectorAll<HTMLDetailsElement>('.gs-file-menu[open],.gs-panel-overflow[open],.gs-layout-menu[open],.gs-studio-menu[open]'))
        if(!menu.contains(event.target))menu.open=false;
    };
    window.addEventListener('pointerdown',dismiss);return()=>window.removeEventListener('pointerdown',dismiss);
  },[]);
  const [contentHosts, setContentHosts] = useState<Record<string, HTMLDivElement | null>>({});
  const attachContent = useCallback((id:string,element:HTMLDivElement|null)=>setContentHosts(old=>old[id]===element?old:{...old,[id]:element}),[]);
  useEffect(() => setPeek(null), [id, workspace]);
  const [descriptors, setDescriptors] = useState<Descriptor[]>([]),
    [host, setHost] = useState<HTMLDivElement | null>(null),
    [counts, setCounts] = useState<Record<string, number>>({});
  const [fileGroups,setFileGroups] = useState<Record<string,{token:object;actions:WorkspaceFileAction[]}>>({});
  const registerFileActions=useCallback((scope:string,actions:WorkspaceFileAction[])=>{
    const token={};setFileGroups(previous=>({...previous,[scope]:{token,actions}}));
    return()=>setFileGroups(previous=>{if(previous[scope]?.token!==token)return previous;const next={...previous};delete next[scope];return next;});
  },[]);
  const toolGroups=useMemo(()=>{
    const groups=new Map<string,Descriptor[]>();
    for(const panel of descriptors){
      const group=['Inspector','Object tags','Objects','Asset library'].includes(panel.label)?'Edit & inspect'
        :['Camera','Map sounds','Help'].includes(panel.label)?'View & sound'
        :['Game connection','SparkLink','Live Studio','Co-edit setup'].includes(panel.label)?'Live & collaborate':'Project & build';
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group)!.push(panel);
    }
    return [...groups];
  },[descriptors]);
  const registeredPlacements = useMemo(() => Object.fromEntries(
    descriptors.flatMap(({ id }) => layout.panels[id] ? [[id, layout.panels[id]]] : []),
  ), [descriptors, layout.panels]);
  const padding = useMemo(() => drawerInsets(detached ? {} : registeredPlacements, contentSize.width, contentSize.height, workspace==='level'||workspace==='machinima'),
    [detached, registeredPlacements, contentSize, workspace]);
  const context = useMemo<ContextValue>(
    () => ({
      mapFirst,scope:windowLayoutId,
      workspace,
      registerFileActions,
      contentHosts,
      attachContent,
      host,
      panels: layout.panels,
      registered: descriptors,
      peek,
      editHere:onEditHere,
      detach:onDetachPanel,
      canDetach:canDetachPanel,
      detached,insets:padding,
      register: (d) => {
        setDescriptors((previous) => (previous.some((p) => p.id === d.id) ? previous : [...previous, d]));
        if (d.defaultDock) setRaw(old => {
          const current = normalizeLayout(old), dock = d.defaultDock!;
          if (current.panels[d.id]) return old;
          // A saved panel choice or an occupied dock wins over defaults.
          const open = !mapFirst && d.defaultOpen === true && !Object.values(current.panels).some(panel => panel.open && panel.dock === dock);
          return changePanel(current,d.id,{dock,open,[dock==='bottom'||dock==='top' ? 'height' : 'width']:d.defaultSize});
        });
        return () => setDescriptors((previous) => previous.filter((p) => p.id !== d.id));
      },
      update: (panel, patch) => {
        if (patch.open === false) setPeek((old) => (old === panel ? null : old));
        if (patch.open === true) setPeek(panel);
        setRaw((old) => changePanel(normalizeLayout(old), panel, patch, workspace === 'level'));
      },
      attention: (panel, count) =>
        setCounts((old) => (old[panel] === count ? old : { ...old, [panel]: count })),
      reveal: (panel) => {
        setPeek(panel);
        setRaw((old) => changePanel(normalizeLayout(old), panel, { open: true }, workspace === 'level'));
      },
    }),
    [mapFirst, windowLayoutId, workspace, host, layout, peek, setRaw, contentHosts, attachContent,onEditHere,onDetachPanel,canDetachPanel,detached,registerFileActions,padding,descriptors,normalizeLayout],
  );
  // Wait for the level editor to register the drawer, including on a cold workspace switch.
  useEffect(() => {
    if (workspace !== 'level' || detached || !requestedDrawer || !descriptors.some(item=>item.id===requestedDrawer)) return;
    setRequestedDrawer('');
    context.reveal(requestedDrawer);
  }, [context, descriptors, workspace, detached, requestedDrawer, setRequestedDrawer]);
  useEffect(() => {
    const open = (event: Event) => {
      const panel = (event as CustomEvent).detail?.id;
      if (typeof panel !== 'string') return;
      const target = workspace === 'level' ? levelPanelId(panel) : panel;
      if (!descriptors.some(item => item.id === target)) return;
      if (target !== panel) writeMapSession(id, 'viewport.tags.inspector-view', panel === 'object-tags' ? 'tag' : 'details');
      context.reveal(target);
    };
    window.addEventListener('guilty-spark-reveal-drawer', open);
    return () => window.removeEventListener('guilty-spark-reveal-drawer', open);
  }, [context, descriptors, id, workspace]);
  useEffect(() => {
    // Retire old saved Focus layouts; fullscreen keeps tabs and editing tools.
    delete document.documentElement.dataset.gsFocusMode;
    document.documentElement.dataset.gsFullscreen = String(fullscreen);
    return () => {
      delete document.documentElement.dataset.gsFocusMode;
      delete document.documentElement.dataset.gsFullscreen;
    };
  }, [fullscreen]);
  // Keep one listener: another shortcut can synchronously render the editor
  // during this same event. Removing/readding a listener then loses Escape.
  const keyState=useRef({fullscreen,peek,detached,panels:registeredPlacements,changeFullscreen,setRaw,normalizeLayout});
  keyState.current={fullscreen,peek,detached,panels:registeredPlacements,changeFullscreen,setRaw,normalizeLayout};
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      const {fullscreen,peek,detached,panels,changeFullscreen,setRaw,normalizeLayout}=keyState.current;
      if (e.defaultPrevented) return;
      if (e.key === 'F11') {
        e.preventDefault();
        void changeFullscreen();
      }
      if(e.key==='Escape'&&!document.querySelector('[role="dialog"]')){
        const menu=document.querySelector<HTMLDetailsElement>('.gs-panel-options[open],.gs-file-menu[open],.gs-panel-overflow[open],.gs-layout-menu[open],.gs-studio-menu[open]');
        if(menu){e.preventDefault();menu.open=false;menu.querySelector<HTMLElement>('summary')?.focus();return;}
      }
      if(e.key==='Escape'&&detached&&fullscreen&&!document.querySelector('[role="dialog"]')){
        e.preventDefault();void changeFullscreen(false);return;
      }
      if (e.key === 'Escape' && !detached && !document.querySelector('[role="dialog"]')) {
        const panel =
          peek ??
          (Object.entries(panels)
                .filter(([, value]) => value.open)
                .at(-1)?.[0]);
        if (panel) {
          e.preventDefault();
          setPeek(null);
          setRaw((old) => changePanel(normalizeLayout(old), panel, { open: false }));
          document.querySelector<HTMLElement>('.gs-panel-overflow>summary')?.focus();
        } else if (fullscreen) {
          e.preventDefault();
          void changeFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <Context.Provider value={context}>
      <div className="gs-workspace-shell" data-fullscreen={fullscreen} data-slide-bars={fullscreen&&hideBars&&workspace==='level'&&!detached||undefined} data-map-first={mapFirst||undefined} data-workspace={workspace} data-detached-panel={detached??undefined}>
        <HeaderTools target="gs-header-file-tools"><nav className="gs-workspace-menus" aria-label="File and tools">
          <details className="gs-file-menu" onToggle={event=>{if(event.currentTarget.open)closeOtherHeaderMenus(event.currentTarget);}} onKeyDown={headerMenuKeyDown}>
            <summary aria-label="File menu">File <span aria-hidden="true">▾</span></summary>
            <div role="menu" aria-label="File commands" onKeyDown={navigateComposite}><PagedSurface name="file-menu" label="File menu" maxHeight={400}>
              {[fileActions,...Object.values(fileGroups).map(group=>group.actions)].filter(group=>group.length).map((group,index)=><section key={index} role="group" aria-label={index===0?'Project files':'Workspace files'}>
                {group.some(command=>command.group==='new')&&<details className="gs-file-new" onKeyDown={event=>{
                  const details=event.currentTarget,summary=details.querySelector('summary')!;
                  if((event.key==='ArrowRight'||event.key==='ArrowDown')&&event.target===summary){event.preventDefault();event.stopPropagation();details.open=true;details.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();}
                  else if(event.key==='ArrowLeft'||event.key==='Escape'){event.preventDefault();event.stopPropagation();details.open=false;summary.focus();}
                }}>
                  <summary role="menuitem" aria-haspopup="menu" aria-label="New">New <span aria-hidden="true">▸</span></summary>
                  <div role="menu" aria-label="New project commands" onKeyDown={navigateComposite}>{group.filter(command=>command.group==='new').map(command=><button key={command.id} role="menuitem" aria-label={command.label} disabled={command.disabled} title={command.hint} onClick={event=>{const file=event.currentTarget.closest('.gs-file-menu');file?.querySelector('details')?.removeAttribute('open');file?.removeAttribute('open');command.run();}}>{command.label}</button>)}</div>
                </details>}
                {group.filter(command=>command.group!=='new').map(command=><button key={command.id} role="menuitem" aria-label={command.label} disabled={command.disabled} title={command.hint} aria-keyshortcuts={command.shortcut} onClick={event=>{event.currentTarget.closest('.gs-file-menu')?.removeAttribute('open');command.run();}}><span>{command.label}</span>{command.shortcut&&<kbd>{command.shortcut.replace('Control+','Ctrl+')}</kbd>}</button>)}
              </section>)}</PagedSurface>
            </div>
          </details>
          {!detached&&(descriptors.length>0||onNewWindow||onLaunchTools)&&<details className="gs-panel-overflow gs-tools-menu" onToggle={event=>{if(event.currentTarget.open){closeOtherHeaderMenus(event.currentTarget);const popup=event.currentTarget.querySelector<HTMLElement>('[role="menu"]');if(popup){popup.style.setProperty('--gs-tools-nudge','0px');requestAnimationFrame(()=>{const rect=popup.getBoundingClientRect();popup.style.setProperty('--gs-tools-nudge',`${Math.max(0,8-rect.left)-Math.max(0,rect.right-innerWidth+8)}px`);});}}}} onKeyDown={headerMenuKeyDown}>
            <summary aria-label="More workspace drawers" title="Launch tools for the selected Halo and open workspace panels">Tools <span aria-hidden="true">▾</span>{Object.values(counts).some(count=>count>0)&&<span className="gs-panel-count" aria-label="Tools need review">•</span>}</summary>
            <div role="menu" aria-label="Workspace drawers" onKeyDown={navigateComposite}><PagedSurface name="tools-menu" label="Tools menu" maxHeight={Infinity} reserveBottom={24}>
              {onLaunchTools&&<section className="gs-tools-launch-command" role="group" aria-label="Halo tool launcher"><button role="menuitem" onClick={event=>{const menu=event.currentTarget.closest("details");if(menu){menu.open=false;menu.querySelector<HTMLElement>("summary")?.focus();}onLaunchTools();}}><Search size={13}/><span>Launch Halo tools…</span></button></section>}
              {onNewWindow&&<section className="gs-tools-window-command" role="group" aria-label="Windows"><button role="menuitem" onClick={event=>{event.currentTarget.closest('details')!.open=false;onNewWindow();}}><SquareArrowOutUpRight size={13}/><span>New workspace window</span></button></section>}{toolGroups.map(([group,panels])=><section key={group} role="group" aria-label={group}><strong data-gs-menu-heading>{group}</strong>{panels.map(panel=><button key={panel.id} data-panel-shortcut={panel.id} role="menuitemcheckbox" aria-label={panel.label} aria-checked={!!layout.panels[panel.id]?.open} onClick={event=>{context.reveal(panel.id);event.currentTarget.closest('details')?.removeAttribute('open');}}>{panel.label}{counts[panel.id]>0&&<span className="gs-panel-count" aria-hidden="true">{counts[panel.id]}</span>}</button>)}</section>)}</PagedSurface></div>
          </details>}
        </nav></HeaderTools>
        <HeaderTools><nav className="gs-workspace-tools" aria-label="Workspace panels">
          {!windowHost&&<NavigationToggle/>}
          {detached&&<button className="gs-return-panel" aria-label="Return panel to workspace" title="Save and return this panel to its original workspace" onClick={()=>window.dispatchEvent(new Event('gs:return-panel-to-origin'))}><CornerUpLeft size={14}/>Return</button>}
          {(windowError || frameError) && <span role="alert">{windowError || frameError}</span>}
          <div className="gs-layout-actions">
            {actions}
            <details className="gs-layout-menu gs-view-menu" onToggle={event=>{if(event.currentTarget.open){if(!detached)onListLayouts?.();closeOtherHeaderMenus(event.currentTarget);}}} onKeyDown={headerMenuKeyDown}>
              <summary aria-label="View and window options">View <span aria-hidden="true">▾</span></summary>
              <div><PagedSurface name="view-menu" label="View menu" maxHeight={420}>
                <section className="gs-view-commands" aria-label="Window view">
                  <button aria-label={fullscreen?'Exit fullscreen editing':'Fullscreen editing'} aria-pressed={fullscreen} onClick={event=>{event.currentTarget.closest('details')!.open=false;void changeFullscreen();}}>{fullscreen?<Shrink size={15}/>:<Expand size={15}/>}<span>{fullscreen?'Exit fullscreen':'Fullscreen'}</span><kbd>F11</kbd></button>
                  {workspace==='level'&&!detached&&<button aria-pressed={hideBars} aria-label="Auto-hide fullscreen bars"
                    onClick={()=>setHideBars(!hideBars)} title="Move to the top or bottom edge to reveal controls. Spark stays in the corner.">
                    <Shrink size={15}/><span>Auto-hide fullscreen bars</span><small>{hideBars?'On · use screen edges':'Off · bars pinned'}</small>
                  </button>}
                  {workspace==='level'&&!detached&&<button aria-label="Map first" aria-pressed={mapFirst}
                    title="Use the whole workspace for your map. Pull tools over it from the edges and press Esc to put them away. Turn off to restore your docks."
                    onClick={event=>{
                      event.currentTarget.closest('details')!.open=false;
                      setPeek(null);
                      if(!mapFirst){
                        const panels={...layout.panels,...normalizeLayout(overlay).panels};
                        for(const id of Object.keys(panels))panels[id]={...panels[id],open:false};
                        setOverlay({version:1,focus:false,panels});
                      }
                      setOverlayMode(!mapFirst);
                    }}>
                    <PanelLeftClose size={15}/><span>Map first</span><small>{mapFirst?'On · restore docks':'Slide panels over map'}</small>
                  </button>}
                  {onPopout&&!detached&&<button aria-label="Pop out workspace" title="Open this workspace in a resizable window for another monitor. Map editors move their current draft and Undo history to that window." onClick={event=>{event.currentTarget.closest('details')!.open=false;onPopout();}}><SquareArrowOutUpRight size={15}/><span>Move workspace to a new window</span></button>}
                </section>
                {viewActions&&<section className="gs-view-audio" aria-label="Map preview sound"><strong>Map preview sound</strong>{viewActions}</section>}
                {!detached&&<>
                {onLayoutName&&<section className="gs-layout-profile" aria-label="Window arrangements">
                  <label>Save window arrangement<input title="Names the arrangement of windows and maps" aria-label="Window layout name" maxLength={80} value={layoutName??'Studio'} onChange={event=>onLayoutName(event.target.value)}/></label>
                  {onSaveLayout&&<button disabled={!layoutName?.trim()} onClick={onSaveLayout}>Save arrangement</button>}
                  {onRestoreLayout&&<><label>Saved arrangements<select aria-label="Saved window arrangements" value={savedArrangement} disabled={!layoutNames?.length} onChange={event=>setRestoreChoice(event.target.value)}>
                    {!layoutNames?.length&&<option value="">No saved arrangements</option>}
                    {layoutNames?.map(name=><option key={name} value={name}>{name}</option>)}
                  </select></label><button disabled={!savedArrangement} onClick={()=>onRestoreLayout(savedArrangement)}>Restore arrangement</button></>}
                </section>}
                {descriptors.map((panel) => (
                  <label key={panel.id}>
                    <input
                      type="checkbox"
                      checked={!!layout.panels[panel.id]?.open}
                      onChange={(e) => {
                        context.update(panel.id, { open: e.target.checked });
                      }}
                    />
                    {panel.label}
                  </label>
                ))}
                {workspace==='level' && descriptors.some(panel => panel.id==='asset-library') && <button
                  onClick={event => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    setPeek(null);
                    setOverlayMode(false);
                    setDocked(old => levelDrawers.slice(0,3).reduce((current,drawer) => {
                      const id = drawer.ids.find(id => descriptors.some(panel => panel.id===id));
                      return id ? changePanel(current,id,{open:true,dock:drawer.dock,
                        [drawer.dock==='bottom' ? 'height' : 'width']:drawer.size}) : current;
                    },normalizeLayout(old)));
                  }}>Use Level Editor layout</button>}
                <button
                  onClick={() => {
                    setPeek(null);
                    if(workspace==='level'){setOverlayMode(false);setOverlay({version:1,focus:false,panels:{}});}
                    setDocked({ version: 1, focus: false, panels: {} });
                  }}
                >
                  <RotateCcw size={13} />
                  Reset layout
                </button>
                </>}
              </PagedSurface></div>
            </details>
          </div>
          {windowHost&&createPortal(<WindowControls
            notify={setFrameError}
            fullscreen={fullscreen}
            onExitFullscreen={() => changeFullscreen(false)}
          />,windowHost)}
        </nav></HeaderTools>
        <div
          className="gs-workspace-content"
          ref={contentRoot}
          style={mapFirst?{padding:0}:{ paddingLeft: padding.left, paddingRight: padding.right, paddingTop:padding.top, paddingBottom: padding.bottom }}
        >
          {children}
        </div>
        <div className="gs-panel-layer" ref={setHost} />
      </div>
    </Context.Provider>
  );
}
/** Register expensive drawers without loading their contents while closed. */
export function useMapFirst(){return useContext(Context)?.mapFirst===true;}
export function useWorkspacePanelOpen(id:string){
  const context=useContext(Context),{active}=useWorkspaceActivity();
  return active && (context?.detached ? context.detached === id : context?.panels[id]?.open === true);
}
export function LevelPanelShortcuts({placement='workspace'}:{placement?:'workspace'|'viewport'|'status'}) {
  const context = useContext(Context);
  const {active} = useWorkspaceActivity();
  if (!context || context.detached || context.workspace !== 'level' || !active) return null;
  const edges = placement === 'status' ? ['bottom'] as const :
    placement === 'viewport' ? ['left','right'] as const : ['left','right','bottom'] as const;
  return <>{edges.map(edge => {
    const buttons = levelDrawers.filter(drawer => drawer.dock===edge).flatMap(drawer => {
      const id = drawer.ids.find(id => context.registered.some(panel => panel.id===id));
      if (!id) return [];
      const panel = context.panels[id];
      const open = !!panel?.open;
      const restoreOutliner = worldOutliner.ids.includes(id) && panel?.dock !== worldOutliner.dock;
      return <button key={id} type="button" className="small-button" aria-expanded={open}
        title={restoreOutliner ? 'Dock World Outliner on the left' : undefined}
        onClick={() => {
          if (restoreOutliner) context.update(id, { open: true, dock: worldOutliner.dock });
          else if (open) context.update(id, { open: false });
          else context.reveal(id);
        }}>{drawer.label}</button>;
    });
    return buttons.length > 0 && <div key={edge} className={`level-drawer-rail level-drawer-rail-${edge}`}
      data-viewport-overlay={placement === 'viewport' || undefined}
      data-viewport-status={placement === 'status' || undefined} role="group" aria-label={`${edge[0].toUpperCase()+edge.slice(1)} drawers`}>{buttons}</div>;
  })}</>;
}
/** Reveal an existing overlay without changing the map, camera or focus layout. */
export function useRevealWorkspacePanel() {
  const context = useContext(Context);
  const {active}=useWorkspaceActivity();
  return active ? context?.reveal ?? (() => {}) : () => {};
}
export function usePanelAttention(id: string, count: number) {
  const {active}=useWorkspaceActivity();
  const context = useContext(Context);
  const ref = useRef(context);
  ref.current = context;
  useEffect(() => {
    if(!active)return;
    ref.current?.attention(id, count);
    return () => ref.current?.attention(id, 0);
  }, [active,id, count]);
}
/** Add related controls to the existing drawer, with no second registration,
 * button, close control or overlapping panel. The source editor owns its state. */
export function useWorkspaceFileActions(scope:string,actions:WorkspaceFileAction[]) {
  const context=useContext(Context),{active}=useWorkspaceActivity();
  const latest=useRef(actions);latest.current=actions;
  const register=context?.registerFileActions;
  const signature=JSON.stringify(actions.map(({id,label,disabled,hint,shortcut})=>({id,label,disabled,hint,shortcut})));
  useEffect(()=>{
    if(!active||!register)return;
    return register(scope,latest.current.map(command=>({...command,run:()=>latest.current.find(next=>next.id===command.id)?.run()})));
  },[scope,active,register,signature]);
}
export function WorkspacePanelAddon({id,children}:{id:string;children:ReactNode}) {
  const context=useContext(Context);
  const {scope}=useWorkspaceActivity();
  if(!context)return <>{children}</>;
  const host=context.contentHosts[`${scope}:${id}`];
  return host?createPortal(children,host):null;
}
function isPanelTearOff(start: {x:number;y:number}, {clientX:x,clientY:y}: ReactPointerEvent) {
  const edge = 12, travel = 18;
  return (x <= edge && start.x - x >= travel) ||
    (x >= innerWidth - edge && x - start.x >= travel) ||
    (y <= edge && start.y - y >= travel) ||
    (y >= innerHeight - edge && y - start.y >= travel);
}

export function WorkspacePanel({
  id,
  label,
  defaultDock,
  defaultOpen = false,
  defaultSize,
  title = label,
  children,
  emptyDetails,
  onDetach,
}: {
  id: string;
  label: string;
  defaultDock?: PanelPlacement['dock'];
  defaultOpen?: boolean;
  defaultSize?: number;
  title?: string;
  children: ReactNode;
  emptyDetails?:boolean;
  onDetach?:(anchor?:PanelDragAnchor)=>Promise<boolean>;
}) {
  const {active,scope}=useWorkspaceActivity();
  const context = useContext(Context),
    register = useRef(context?.register);
  register.current = context?.register;
  const attach = context?.attachContent;
  const appendHost = useCallback((element:HTMLDivElement|null)=>attach?.(`${scope}:${id}`,element),[attach,id,scope]);
  const section = useRef<HTMLElement>(null);
  useEffect(() => active ? register.current?.({ id, label, defaultDock, defaultOpen, defaultSize }) : undefined, [active,id, label, defaultDock, defaultOpen, defaultSize]);
  const placement = context?.panels[id] ?? {
    ...defaultPanel(),
    ...(defaultDock ? { dock: defaultDock } : {}),
  };
  const detached=context?.detached===id;
  const autoClosed=useRef(false);
  const lastEmpty=useRef<boolean|undefined>(undefined);
  useEffect(()=>{
    if(!context||!active||detached||!placement.collapseEmpty||placement.dock==='float'){
      lastEmpty.current=undefined;
      autoClosed.current=false;
      return;
    }
    if(placement.open)autoClosed.current=false;
    if(lastEmpty.current===emptyDetails)return;
    lastEmpty.current=emptyDetails;
    if(emptyDetails&&placement.open){
      autoClosed.current=true;
      context.update(id,{open:false});
    }else if(emptyDetails===false&&autoClosed.current){
      autoClosed.current=false;
      if(!Object.values(context.panels).some(p=>p.open&&p.dock===placement.dock))context.update(id,{open:true});
    }
  },[active,context,detached,emptyDetails,id,placement]);

  const detachAction=native&&!context?.detached
    ? onDetach??(context?.canDetach?.(id)&&context?.detach?(anchor?:PanelDragAnchor)=>context.detach!(id,anchor):undefined)
    : undefined;
  const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number; moved:boolean; placement:PanelPlacement; anchor:PanelDragAnchor } | null>(null);
  const resize=useRef<{pointer:number;x:number;y:number;width:number;height:number}|null>(null);
  const [detaching,setDetaching]=useState(false),[detachError,setDetachError]=useState('');
  const detach=(anchor?:PanelDragAnchor, original?:PanelPlacement)=>{
    if(!detachAction||detaching)return;
    setDetaching(true);setDetachError('');
    void detachAction(anchor).then(moved=>{
      if(moved)context?.update(id,{...original,open:false});
      else if(original)context?.update(id,original);
    }).catch(error=>{
      if(original)context?.update(id,original);
      setDetachError(String(error));
    }).finally(()=>setDetaching(false));
  };
  if (!context) return <>{children}</>;
  if (!context.host) return null;
  const finishDrag = (event: ReactPointerEvent<HTMLSpanElement>, canceled = false) => {
    const origin = drag.current;
    if (origin?.pointer !== event.pointerId) return;
    drag.current = null;
    if (!origin.moved) return;
    event.stopPropagation();
    if (canceled) {
      context.update(id, origin.placement);
      return;
    }
    const layer = context.host!.getBoundingClientRect();
    const x = event.clientX - layer.left, y = event.clientY - layer.top;
    const edge = 28;
    const dx = event.clientX - origin.x;
    const leftOutliner = context.workspace === 'level' && worldOutliner.ids.includes(id) &&
      dx < 0 && origin.left + dx < edge;
    const dock = leftOutliner || x < edge ? 'left' : x > layer.width - edge ? 'right' :
      y < edge ? 'top' : y > layer.height - edge ? 'bottom' : 'float';
    context.update(id, {dock});
  };
  const styles =
    placement.dock === 'float'
      ? {
          width: placement.width,
          height: placement.height,
          left: `min(${placement.x}px, max(0px, 100% - ${placement.width}px - 8px))`,
          top: `min(${placement.y}px, max(0px, 100% - ${placement.height}px - 8px))`,
        }
      : placement.dock === 'bottom'||placement.dock==='top'
        ? { height: detached?placement.height:context.insets[placement.dock] }
        : { width: detached?placement.width:context.insets[placement.dock],top:context.insets.top,bottom:context.insets.bottom };
  return createPortal(
    <section
      ref={section}
      hidden={!active || (context.detached? !detached : !placement.open)}
      className="gs-workspace-panel"
      data-panel-id={id}
      data-dock={placement.dock}
      data-detached={detached||undefined}
      style={styles}
      aria-label={`${label} panel`}
    >
      <header>
        <span
          className="gs-panel-drag"
          onPointerDown={(e) => {
            if (e.button !== 0 || detaching || !section.current || !context.host) return;
            if (detached) {
              e.preventDefault();
              if (native) void getCurrentWindow().startDragging().catch(error=>setDetachError(String(error)));
              return;
            }
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            const rect=section.current.getBoundingClientRect(),layer=context.host.getBoundingClientRect();
            drag.current = {
              pointer: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              left: rect.left-layer.left,
              top: rect.top-layer.top,
              moved:false,
              placement:{...placement},
              anchor:{offsetX:e.clientX-rect.left,offsetY:e.clientY-rect.top},
            };
          }}
          onPointerMove={(e) => {
            const origin = drag.current;
            if (origin?.pointer !== e.pointerId) return;
            if (!(e.buttons & 1)) { finishDrag(e,true); return; }
            if (!origin.moved && Math.hypot(e.clientX-origin.x,e.clientY-origin.y)<4) return;
            origin.moved = true;
            if (detachAction && !context.editHere && isPanelTearOff(origin, e)) {
              drag.current = null;
              // Hand pointer capture back before the native window starts moving.
              if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
              detach(origin.anchor, origin.placement);
              return;
            }
            context.update(id, {
              dock:'float',
              x: origin.left + e.clientX - origin.x,
              y: origin.top + e.clientY - origin.y,
            });
          }}
          onPointerUp={event=>finishDrag(event)}
          onPointerCancel={event=>finishDrag(event,true)}
          onLostPointerCapture={event=>finishDrag(event,true)}
        >
          <PanelLeftClose size={15} />
          <span className="gs-panel-title" title={title}>{title}</span>
        </span>
        {context.editHere&&(detached||detachAction)&&<button className="gs-edit-here" title="Move editing to this window to change the map or detach another panel" onClick={context.editHere}>Edit here</button>}
        {detachAction&&!context.editHere&&<button aria-label={`Detach ${label}`} title={`Move ${label} to a separate native editing window`} disabled={detaching} onClick={()=>detach()}><SquareArrowOutUpRight size={14}/></button>}
        {!detached&&<details className="gs-panel-options">
          <summary aria-label={`${label} drawer options`} title="Drawer position and size"><SlidersHorizontal size={14}/></summary>
      <div className="gs-panel-placement">
        <select
          aria-label={`${label} position`}
          value={placement.dock}
          onChange={(e) => context.update(id, { dock: e.target.value as PanelPlacement['dock'] })}
        >
          <option value="left">Left edge</option>
          <option value="right">Right edge</option>
          <option value="top">Top edge</option>
          <option value="bottom">Bottom edge</option>
          <option value="float">Floating</option>
        </select>
        {id===inspectorPanelId&&emptyDetails!==undefined&&<label title="Reopens on selection unless another drawer occupies this edge">
          <input type="checkbox" checked={!!placement.collapseEmpty} onChange={event=>context.update(id,{collapseEmpty:event.target.checked})}/>
          Collapse empty Details when docked
        </label>}
        <small>Docked drawers make space for the editor. Choose Floating or detach for a separate view.</small>
        <label>
          {placement.dock === 'bottom'||placement.dock==='top' ? 'Height' : 'Width'}
          <input
            aria-label={`${label} size`}
            type="range"
            min={placement.dock === 'bottom'||placement.dock==='top' ? 160 : 240}
            max={placement.dock === 'bottom'||placement.dock==='top' ? 600 : 720}
            value={placement.dock === 'bottom'||placement.dock==='top' ? placement.height : placement.width}
            onChange={(e) =>
              context.update(id, {
                [placement.dock === 'bottom'||placement.dock==='top' ? 'height' : 'width']: Number(e.target.value),
              })
            }
          />
        </label>
      </div>
        </details>}
        {!detached&&<button aria-label={`Close ${label}`} onClick={() => context.update(id, { open: false })}>
          <X size={15} />
        </button>}
      </header>
      <div className="gs-panel-content"><WorkspaceSession id={context.scope} workspace={'drawer-'+id}><PagedSurface name={id} label={label+' drawer'} fill findControls={id !== 'asset-library' && !(context.workspace === 'level' && id === 'objects')}>{detachError&&<p role="alert">{detachError}</p>}{children}<div ref={appendHost} className="gs-panel-addons"/></PagedSurface></WorkspaceSession></div>
      <div className="gs-panel-resize" role="separator" tabIndex={0} aria-label={`Resize ${label} drawer`}
        aria-orientation={placement.dock==='top'||placement.dock==='bottom'?'horizontal':'vertical'}
        onPointerDown={event=>{
          if(event.button!==0||!section.current||resize.current)return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          const {offsetWidth:width,offsetHeight:height}=section.current;
          resize.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,width,height};
        }}
        onPointerMove={event=>{
          const origin=resize.current;
          if(!origin||origin.pointer!==event.pointerId)return;
          if(!(event.buttons&1)){resize.current=null;return;}
          const dx=event.clientX-origin.x,dy=event.clientY-origin.y;
          if(placement.dock==='float')context.update(id,{width:origin.width+dx,height:origin.height+dy});
          else if(placement.dock==='top'||placement.dock==='bottom')context.update(id,{height:origin.height+dy*(placement.dock==='bottom'?-1:1)});
          else context.update(id,{width:origin.width+dx*(placement.dock==='right'?-1:1)});
        }}
        onLostPointerCapture={event=>{if(resize.current?.pointer===event.pointerId)resize.current=null;}}
        onKeyDown={event=>{
          const panel=section.current;
          const vertical=event.key==='ArrowDown'||event.key==='ArrowUp';
          if(!panel||(!vertical&&event.key!=='ArrowLeft'&&event.key!=='ArrowRight'))return;
          if(placement.dock!=='float'&&vertical!==(placement.dock==='top'||placement.dock==='bottom'))return;
          event.preventDefault();
          event.stopPropagation();
          const sign=placement.dock==='right'||placement.dock==='bottom'?-1:1;
          const delta=(event.key==='ArrowDown'||event.key==='ArrowRight'?10:-10)*sign;
          context.update(id,vertical?{height:panel.offsetHeight+delta}:{width:panel.offsetWidth+delta});
        }}/>
    </section>,
    context.host,
    id,
  );
}
