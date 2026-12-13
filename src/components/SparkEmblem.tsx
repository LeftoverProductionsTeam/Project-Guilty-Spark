import {useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import applicationMonitor from '../../src-tauri/icons/icon.png';

/** Permanent, lossless application artwork. No native source read, 3D renderer
 * or capture is needed for the menu button. Asset/showcase previews stay separate. */
export default function SparkEmblem(){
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
    <span className="gs-spark-emblem" data-portrait="true" style={position} aria-hidden="true"><img src={applicationMonitor} alt="" width={256} height={256} decoding="sync" fetchPriority="high" draggable={false} data-spark-emblem="app-monitor"/><span className="gs-spark-eye"/></span>,document.body)}</>;
}
