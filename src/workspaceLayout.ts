export type PanelDock = 'left' | 'right' | 'top' | 'bottom' | 'float';
export interface PanelPlacement {
  open: boolean;
  dock: PanelDock;
  width: number;
  height: number;
  x: number;
  y: number;
  pinned: boolean;
  collapseEmpty?: boolean;
}
export interface WorkspaceLayout {
  version: 1;
  focus: boolean;
  panels: Record<string, PanelPlacement>;
}
export const defaultPanel = (): PanelPlacement => ({
  open: false,
  dock: 'right',
  width: 360,
  height: 420,
  x: 60,
  y: 40,
  pinned: false,
});
const bounded = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
export const inspectorPanelId = 'inspector';
export const worldOutliner = {
  ids: ['objects', 'forge-palette'] as readonly string[],
  dock: 'left',
  size: 300,
} as const;
const oldInspectorPanels = ['forge-inspector', 'workshop-object', 'object-tags'];
export function levelPanelId(id: string): string {
  return oldInspectorPanels.includes(id) ? inspectorPanelId : id;
}

export function cleanLayout(input: unknown, levelWorkspace = false): WorkspaceLayout {
  const value = input && typeof input === 'object' ? (input as Partial<WorkspaceLayout>) : {};
  const panels: Record<string, PanelPlacement> = {};
  for (const [id, raw] of Object.entries(value.panels ?? {}).slice(0, 40)) {
    if (!/^[a-z][\w-]{0,55}$/.test(id) || !raw || typeof raw !== 'object') continue;
    const outliner = levelWorkspace && worldOutliner.ids.includes(id);
    panels[id] = {
      open: raw.open === true,
      dock: ['left', 'right', 'top', 'bottom', 'float'].includes(raw.dock) ? raw.dock : outliner ? worldOutliner.dock : 'right',
      width: bounded(raw.width, 240, 720, outliner ? worldOutliner.size : 360),
      height: bounded(raw.height, 160, 900, 420),
      x: bounded(raw.x, 0, 4096, 60),
      y: bounded(raw.y, 0, 2160, 40),
      pinned: raw.pinned === true,
      ...(id===inspectorPanelId && raw.collapseEmpty===true ? {collapseEmpty:true} : {}),
    };
  }
  if (levelWorkspace) {
    const current = panels[inspectorPanelId];
    const old = oldInspectorPanels.flatMap(id => panels[id] ? [panels[id]] : []);
    const placement = current?.open ? current : old.find(panel => panel.open) ?? current ?? old[0];
    if (placement) panels[inspectorPanelId] = placement;
    for (const id of oldInspectorPanels) delete panels[id];
  }
  return { version: 1, focus: value.focus === true, panels };
}
export function changePanel(
  layout: WorkspaceLayout,
  id: string,
  patch: Partial<PanelPlacement>,
  levelWorkspace = false,
): WorkspaceLayout {
  const initial = defaultPanel();
  if (levelWorkspace && worldOutliner.ids.includes(id)) {
    initial.dock = worldOutliner.dock;
    initial.width = worldOutliner.size;
  }
  const next = cleanLayout({
    ...layout,
    panels: { ...layout.panels, [id]: { ...initial, ...layout.panels[id], ...patch } },
  }, levelWorkspace);
  const panel = next.panels[id];
  if (panel?.open && panel.dock !== 'float')
    for (const [other, value] of Object.entries(next.panels))
      if (other !== id && value.dock === panel.dock) value.open = false;
  return next;
}

/** Every docked drawer reserves space. Old pinned metadata stays compatible,
 * but no longer permits a docked panel to obscure the editor. */
export function drawerInsets(panels:Record<string,PanelPlacement>,width:number,height:number,prioritizeViewport=false){
 const out={left:0,right:0,top:0,bottom:0};
 for(const panel of Object.values(panels))if(panel.open&&panel.dock!=='float')out[panel.dock]=Math.max(out[panel.dock],panel.dock==='left'||panel.dock==='right'?panel.width:panel.height);
 const fit=(a:number,b:number,available:number,minimum:number)=>{
  if(a+b<=available)return[a,b];
  const count=Number(a>0)+Number(b>0),base=Math.min(minimum,available/(count||1));
  const extra=Math.max(0,available-base*count),wanted=Math.max(0,a-base)+Math.max(0,b-base);
  return [a?Math.floor(base+extra*Math.max(0,a-base)/(wanted||1)):0,b?Math.floor(base+extra*Math.max(0,b-base)/(wanted||1)):0];
 };
 // Protect the editing surface when both side drawers or a tall shelf
 // are open in a small window. Saved sizes are unchanged.
 const viewportWidth=prioritizeViewport?Math.max(300,width*.48):240;
 const viewportHeight=prioritizeViewport?Math.max(220,height*(height<600?.63:.55)):160;
 const [left,right]=fit(out.left,out.right,Math.max(0,width-viewportWidth),240);
 const [top,bottom]=fit(out.top,out.bottom,Math.max(0,height-viewportHeight),160);
 return {left,right,top,bottom};
}
