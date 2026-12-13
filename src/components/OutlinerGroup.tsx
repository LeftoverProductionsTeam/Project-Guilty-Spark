import {useEffect,useRef,type ReactNode} from 'react';
import {requestedPanel} from '../detachedPanels';
import { useMapState } from '../mapSession';

export function matchesOutlinerSearch(query: string, ...labels: (string | undefined)[]) {
  const text = labels.filter(Boolean).join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term => text.includes(term));
}

// Return visible siblings in selection order, keeping the anchor first.
export function outlinerRange(ids: string[], anchor: string | null | undefined, target: string) {
  const start = anchor ? ids.indexOf(anchor) : -1, end = ids.indexOf(target);
  if (start < 0 || end < 0) return [target];
  return start <= end ? ids.slice(start,end+1) : ids.slice(end,start+1).reverse();
}

export default function OutlinerGroup({projectId, label, count, searching, select, children}: {
  projectId: string;
  label: string;
  count: number;
  searching?: boolean;
  select?: () => void;
  children: ReactNode;
}) {
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,60);
  const [collapsed, setCollapsed] = useMapState(projectId,`outliner.folder.${key}`,false);
  const open = searching || !collapsed;
  return <section className="outliner-group" aria-label={label}>
    <details open={open}>
      <summary className="outliner-group-header" aria-label={`${label} folder`}
        title={select ? 'Shift-click to select all items in this category' : undefined}
        aria-description={select ? 'Shift-click or Shift+Enter to select all items in this category' : undefined}
        onClick={event => {
          event.preventDefault();
          if (event.shiftKey && select) select();
          else if (!searching) setCollapsed(!collapsed);
        }}
        onKeyDown={event => {
          if (event.shiftKey && select && (event.key==='Enter' || event.key===' ')) {
            event.preventDefault();
            select();
          }
        }}>
        <strong>{label}</strong><small>{count}</small>
      </summary>
      <div className="outliner-children">{children}</div>
    </details>
  </section>;
}

// Camera state remains local. Only a deliberate double-click in a detached
// Outliner sends a one-shot request to the visible editor for this project.
export function useOutlinerFocus(projectId:string, editor:'world'|'forge', active:boolean,
  focus:(kind:string,id:string)=>void) {
  const handle=useRef(focus);
  handle.current=focus;
  const channel=useRef<BroadcastChannel|null>(null);
  const panel=requestedPanel();
  useEffect(()=>{
    if(!active||(panel&&panel!=='objects')||typeof BroadcastChannel==='undefined')return;
    const bus=new BroadcastChannel('spark:frame:'+editor+':'+projectId);
    channel.current=bus;
    if(!panel)bus.onmessage=({data})=>{
      if(typeof data?.kind==='string'&&typeof data.id==='string')handle.current(data.kind,data.id);
    };
    return()=>{channel.current=null;bus.close();};
  },[projectId,editor,active,panel]);
  return (kind:string,id:string)=>{
    if(panel==='objects')channel.current?.postMessage({kind,id});
    else handle.current(kind,id);
  };
}
