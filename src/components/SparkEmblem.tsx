import {lazy,Suspense,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import applicationMonitor from '../../src-tauri/icons/icon.png';

import type {Bootstrap} from '../types';
const HomeModel=lazy(()=>import('./HomeModel'));
export default function SparkEmblem({data,busy,picker,close}:{data?:Bootstrap;busy:boolean;picker:boolean;close:()=>void}){
  const [controls,setControls]=useState<HTMLDivElement|null>(null);
  const [ready,setReady]=useState(false);
  useEffect(()=>{const timer=setTimeout(()=>setReady(true),850);return()=>clearTimeout(timer);},[]);
  useEffect(()=>{
    if(!picker||!controls)return;
    controls.focus({preventScroll:true});
    const outside=(e:PointerEvent)=>{if(!(e.target as Element).closest('.gs-model-options,.gs-spark-navigation'))close();};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();close();anchor.current?.parentElement?.focus();}};
    window.addEventListener('pointerdown',outside,true);
    window.addEventListener('keydown',key,true);
    return()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key,true);};
  },[picker,controls]);

  const anchor=useRef<HTMLSpanElement>(null),[position,setPosition]=useState<{left:number;top:number;width:number;height:number}|null>(null);
  useLayoutEffect(()=>{
    const target=anchor.current;if(!target)return;
    // The portrait is painted above the glass. Keep it in the title bar so
    // that restoring or maximizing the window never covers editor controls.
    const update=()=>{
      const rect=target.getBoundingClientRect();
      const size=Math.min(rect.width,rect.height,Math.max(0,rect.bottom));
      const left=rect.left+(rect.width-size)/2;
      const top=rect.bottom-size;
      setPosition(previous=>previous?.left===left&&previous.top===top&&previous.width===size
        ? previous : {left,top,width:size,height:size});
    };
    const observer=new ResizeObserver(update);observer.observe(target);update();
    const frame=new MutationObserver(update);
    frame.observe(document.documentElement,{attributes:true,attributeFilter:['data-gs-native-frame','data-gs-maximized','data-gs-fullscreen']});
    window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
    return()=>{observer.disconnect();frame.disconnect();window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);};
  },[]);
  return <><span className="gs-spark-anchor" ref={anchor} aria-hidden="true"/>{position&&createPortal(
    <><span className="gs-spark-emblem" data-portrait="true" style={position} aria-hidden="true"><img src={applicationMonitor} alt="" width={256} height={256} decoding="sync" fetchPriority="high" draggable={false} data-spark-emblem="app-monitor"/><span className="gs-spark-eye"/>
      {data && controls && (ready||picker) && <Suspense fallback={null}><HomeModel data={data} busy={busy} picker={picker} controls={controls}/></Suspense>}
    </span>
    <div className="gs-model-options" role={picker?'dialog':undefined} aria-label="Corner model and animation" hidden={!picker} tabIndex={-1}
      style={{top:position.top+position.height+4}} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}>
      <div><strong>Corner model</strong><button type="button" aria-label="Close model options" onClick={close}>×</button></div>
      <div ref={setControls} tabIndex={-1}/>
    </div></>,document.body)}</>;
}
