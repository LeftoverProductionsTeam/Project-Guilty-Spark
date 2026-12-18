import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { readMapSession, writeMapSession } from '../mapSession';
import {useWorkspaceActivity} from './WorkspaceActivity';
/** Remember each tool's scroll position without retaining hidden WebGL canvases. */
export default function WorkspaceSession({
  id,
  workspace,
  children,
}: {
  id: string;
  workspace: string;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const {active}=useWorkspaceActivity();
  useEffect(() => {
    const host = root.current;
    if (!host || !active) return;
    const key = `scroll.${workspace}`,
      positions = {...readMapSession<Record<string, [number, number]>>(id, key, {})};
    let frame=0,timer:ReturnType<typeof setTimeout>|undefined;
    const touched=new Map<HTMLElement,{key:string;index:number}>();
    const observed=new WeakSet<Element>();
    const scrollable = (e:Element|null): e is HTMLElement => {
        if(!(e instanceof HTMLElement)||!e.clientHeight)return false;
        if(e.dataset.scrollId)return true;
        const style=getComputedStyle(e);
        return (/auto|scroll/.test(style.overflowY)&&e.scrollHeight>e.clientHeight+4) ||
          (/auto|scroll/.test(style.overflowX)&&e.scrollWidth>e.clientWidth+4);
    };
    const targets = () => [host.closest('main'), ...host.querySelectorAll('*')].filter(scrollable);
    const name = (e: HTMLElement, index: number) =>
      e.tagName === 'MAIN' ? 'main' : e.dataset.scrollId||e.id||`${e.tagName}:${e.className}:${index}`;
    // Only user-touched scrollers can change saved positions. A viewport
    // flush must not force layout on every asset card and outliner row.
    const snapshot=()=>{
      for(const [e,record] of touched){
        if(!e.isConnected||(!host.contains(e)&&e!==host.closest('main'))){
          touched.delete(e);
          continue;
        }
        if(e.clientHeight&&name(e,record.index)===record.key)
          positions[record.key]=[e.scrollTop,e.scrollLeft];
      }
    };
    const flush=()=>{
      if(timer!==undefined)clearTimeout(timer);
      timer=undefined;
      // Retained views can already be parked outside main during effect cleanup.
      // Keep the last live scroll event instead of replacing it with an empty set.
      snapshot();
      writeMapSession(id,key,positions);
    };
    // Anonymous scrollers in older sessions use their index in the full
    // ordered list. Stable panel IDs never require measuring every row.
    const savedKeys=new Set(Object.keys(positions));
    const orderedRestore=[...savedKeys].some(key=>/^[A-Z][A-Z0-9-]*:.*:\d+$/.test(key));
    const namedTargets=()=>{
      const result:HTMLElement[]=[];
      const main=host.closest('main');
      if(main&&savedKeys.has('main'))result.push(main);
      for(const element of host.querySelectorAll<HTMLElement>('[data-scroll-id],[id]')){
        if(element instanceof HTMLElement&&(element.dataset.scrollId||savedKeys.has(element.id))&&element.clientHeight)
          result.push(element);
      }
      return result;
    };
    const restore=()=>{
      frame=0;
      for(const e of touched.keys())if(!e.isConnected||(!host.contains(e)&&e!==host.closest('main')))touched.delete(e);
      const elements=orderedRestore?targets():namedTargets();
      elements.forEach((e,index)=>{
        if(!observed.has(e)){observed.add(e);resize.observe(e);if(e.firstElementChild)resize.observe(e.firstElementChild);}
        const id=name(e,index),p=positions[id]??(e.dataset.scrollId?[0,0]:undefined);
        if(touched.get(e)?.key!==id&&Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)){
          e.scrollTop=p[0];e.scrollLeft=p[1];
        }
      });
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(restore);};
    const resize=new ResizeObserver(schedule);
    const mutation=new MutationObserver(records=>{
      // Text-only updates (progress, counters) cannot introduce a scroller.
      // ResizeObserver still handles changes in the text's layout.
      if(frame)return;
      for(const record of records){
        if(record.type==='attributes'){schedule();return;}
        for(const nodes of [record.addedNodes,record.removedNodes]){
          for(const node of nodes)if(node.nodeType===1){schedule();return;}
        }
      }
    });
    mutation.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','data-scroll-id','id']});
    const interact=(event:Event)=>{
      const target=event.target;if(!(target instanceof Element))return;
      // Named scrollers use stable keys. Only anonymous scrollers need
      // the original document-order lookup, and only on first interaction.
      let ordered:HTMLElement[]|undefined;
      const touch=(e:Element|null)=>{
        if(!scrollable(e))return;
        const previous=touched.get(e);
        if(previous&&previous.key===name(e,previous.index))return;
        const index=e.dataset.scrollId||e.id||e.tagName==='MAIN'?0:(ordered??=targets()).indexOf(e);
        if(index>=0)touched.set(e,{key:name(e,index),index});
      };
      for(let e:Element|null=target;e&&e!==host;e=e.parentElement)touch(e);
      touch(host.closest('main'));
      for(const e of host.querySelectorAll('[data-scroll-id]'))if(e.parentElement?.contains(target))touch(e);
    };
    const scroll=()=>{
      snapshot();if(timer!==undefined)clearTimeout(timer);timer=setTimeout(flush,150);
    };
    for(const event of ['wheel','pointerdown','keydown','focusin','guilty-spark-focus-control'])host.addEventListener(event,interact,true);
    host.addEventListener('scroll',scroll,true);
    window.addEventListener('gs:save-viewport-context',flush);
    window.addEventListener('pagehide',flush);
    schedule();
    return()=>{
      cancelAnimationFrame(frame);resize.disconnect();mutation.disconnect();
      for(const event of ['wheel','pointerdown','keydown','focusin','guilty-spark-focus-control'])host.removeEventListener(event,interact,true);
      host.removeEventListener('scroll',scroll,true);
      window.removeEventListener('gs:save-viewport-context',flush);window.removeEventListener('pagehide',flush);
      flush();
    };
  }, [id, workspace,active]);

  return (
    <div ref={root} style={{ display: 'contents' }}>
      {children}
    </div>
  );
}
