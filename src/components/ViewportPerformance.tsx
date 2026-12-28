import { type RefObject, useEffect, useRef, useState } from 'react';
import { useMapState } from '../mapSession';
import { viewportDrawLabels, type ViewportDrawCounts } from './ViewportTelemetry';
import './viewportPerformance.css';
type Sample={fps:number;frameMs:number;drawCalls:number;triangles:number;geometries:number;textures:number;sampledAt:number;drawBreakdown?:{counts:ViewportDrawCounts;sampledAt:number}|null};
export default function ViewportPerformance({projectId,viewport,active}:{
  projectId:string;
  viewport:RefObject<HTMLDivElement|null>;
  active:boolean;
}) {
  const [open,setOpen]=useMapState(projectId,'world.performance',false);
  const details = useRef<HTMLDetailsElement>(null);
  const [sample,setSample]=useState<Sample|null>(null);
  useEffect(()=>{
    setSample(null);
    if(!open || !active)return;
    // The footer can live outside the editor. Keep the meter paired with
    // its own map, including when the renderer recreates the canvas.
    let canvas:HTMLCanvasElement|null=null;
    let last:string|undefined;
    const read=()=>{
      const next=details.current?.getClientRects().length ? viewport.current?.querySelector('canvas')??null : null;
      if(next!==canvas){
        if(canvas)delete canvas.dataset.gsDrawProfiling;
        canvas=next;
        setSample(null);
        if(!canvas)return;
        last=canvas.dataset.gsPerformance;
        canvas.dataset.gsDrawProfiling='true';
        canvas.dispatchEvent(new Event('spark-profile-frame'));
      }
      const raw=canvas?.dataset.gsPerformance;
      if(raw===last)return;
      last=raw;
      try {
        const value=JSON.parse(raw??'null') as Sample|null;
        setSample(value&&Number.isFinite(value.fps)&&Number.isFinite(value.frameMs)?value:null);
      } catch {setSample(null);}
    };
    read();
    const interval=window.setInterval(read,500);
    return()=>{
      window.clearInterval(interval);
      if(canvas)delete canvas.dataset.gsDrawProfiling;
    };
  },[open,projectId,viewport,active]);
  const counts = sample?.drawBreakdown?.counts;
  const frameDrawCalls = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : null;
  return <details ref={details} className="viewport-performance" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Viewport performance</summary>
    <div className="viewport-performance-popover" aria-label="Viewport performance metrics" role="group">
      {sample?<>
        <strong>Last sample · {sample.fps.toFixed(0)} FPS · {sample.frameMs.toFixed(1)} ms/frame</strong>
        <span>{frameDrawCalls?.toLocaleString() ?? 'Measuring'} draw calls per sampled frame</span>
        {counts && <dl className="viewport-draw-breakdown">
          {Object.entries(viewportDrawLabels).map(([key, label]) => <div key={key}>
            <dt>{label}</dt><dd>{counts[key as keyof ViewportDrawCounts].toLocaleString()}</dd>
          </div>)}
        </dl>}
        <span>Last GL pass · {sample.drawCalls.toLocaleString()} draws · {sample.triangles.toLocaleString()} triangles</span>
        <span>{sample.geometries.toLocaleString()} geometries · {sample.textures.toLocaleString()} textures</span>
      </>:<span>Waiting for an active viewport sample…</span>}
    </div>
  </details>;
}
