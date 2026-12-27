import {memo,useMemo,useRef,useState} from 'react';
import {
  transformWorkshopSet, workshopFaceLabel, workshopWalls, worldVertex,
  type BspBrush,type BspWorkshopSource,type WorkshopSetEdit,type WorkshopSetSelection,
} from '../bspWorkshop';
import type {Vec3} from '../types';

interface Props {
  source:BspWorkshopSource;
  anchor:BspBrush;
  faceId?:string;
  recent?:WorkshopSetSelection;
  save:(volumes:string[],portals:string[],name:string)=>boolean;
  apply:(next:BspWorkshopSource,label:string)=>Promise<boolean>;
  disabled:boolean;
}

const defaults=['0','0','0','0','100'];
const fields=['Move X','Move Y','Lift Z','Turn °','Size %'];
const toggle=(values:string[],id:string)=>values.includes(id)?values.filter(v=>v!==id):[...values,id];

const SetPlan=memo(function SetPlan({before,after,target}:{before:BspWorkshopSource;after:BspWorkshopSource;target?:string}) {
  const paths:string[]=['','','',''];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  function outline(points:Vec3[],group:number) {
    for(const [x,y] of points){
      minX=Math.min(minX,x);minY=Math.min(minY,-y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,-y);
    }
    paths[group]+='M'+points.map(([x,y])=>x+','+(-y)).join('L')+'Z';
  }
  function draw(b:BspBrush,group:number) {
    const vertices=b.vertices.map(v=>worldVertex(b,v));
    for(const face of b.faces)outline(face.vertices.map(i=>vertices[i]),group);
  }
  after.brushes.forEach((brush,index)=>{
    if(brush.id===target)draw(brush,1);
    else if(before.brushes[index]!==brush){
      if(!target)draw(before.brushes[index],0);
      draw(brush,2);
    }
  });
  after.portals.forEach((p,i)=>{if(before.portals[i]!==p)outline(p.points,3);});
  const pad=Math.max(maxX-minX,maxY-minY,1)*0.06;
  return <svg className="volume-set-plan" role="img" aria-label={target?'Top view of the joined rooms':'Top view before and after moving'}
    viewBox={[minX-pad,minY-pad,maxX-minX+2*pad,maxY-minY+2*pad].join(' ')} fill="none">
    {paths.map((d,i)=>d&&<path key={i} d={d} vectorEffect="non-scaling-stroke" strokeWidth={i===3?2:1.25}
      strokeDasharray={i===0?'3 3':undefined} stroke={['var(--muted)','#f4f6ff','var(--accent)','#f1c479'][i]}/>)}
  </svg>;
});

function SetControls({source,anchor,faceId,selection,apply,disabled}:Pick<Props,'source'|'anchor'|'faceId'|'apply'|'disabled'>&{
  selection:WorkshopSetSelection;
}) {
  const [join,setJoin]=useState(false);
  const [height,setHeight]=useState('2');
  const [values,setValues]=useState(defaults);
  const [wall,setWall]=useState<string>();
  const [targetId,setTargetId]=useState('');
  const [end,setEnd]=useState('');
  const targets=source.brushes.filter(b=>b.role==='space'&&b.id!==anchor.id&&!selection.volumes.includes(b.id));
  const target=targets.find(b=>b.id===targetId);
  const walls=useMemo(()=>workshopWalls(anchor),[anchor]);
  const ends=useMemo(()=>target?workshopWalls(target):[],[target]);
  const chosen=walls.find(f=>f.id===(wall??faceId))?.id??'';
  const targetWall=ends.find(f=>f.id===end)?.id??'';
  const plan=useMemo(()=>{
    if(join&&(!chosen||!target||!targetWall))return;
    if(!join&&values.every((v,i)=>v.trim()!==''&&Number(v)===Number(defaults[i])))return;
    try{
      const numbers=values.map(v=>v.trim()?Number(v):NaN);
      const edit:WorkshopSetEdit=join?{kind:'join',wallId:chosen,targetId:target!.id,targetWallId:targetWall,headroom:Number(height)}:
        {kind:'move',offset:[numbers[0],numbers[1],numbers[2]],degrees:numbers[3],percent:numbers[4]};
      return {result:transformWorkshopSet(source,selection,edit)};
    }catch(reason){return {error:reason instanceof Error?reason.message:String(reason)};}
  },[source,selection,join,chosen,target,targetWall,height,values]);
  const result=plan?.result;
  const onApply=async()=>{
    if(!result||disabled)return;
    if(await apply(result.source,join?'Join volume set at walls':'Transform volume set')){
      setValues(defaults);setEnd('');
    }
  };
  return <fieldset className="volume-set-controls" disabled={disabled}>
    <div className="button-row">
      <button type="button" aria-pressed={!join} onClick={()=>setJoin(false)}>Move together</button>
      <button type="button" aria-pressed={join} onClick={()=>setJoin(true)}>Join walls</button>
    </div>
    {join?<>{!walls.length?<small>Start with a room or tunnel that has an upright wall and a flat bottom edge.</small>:
      !targets.length?<small>Leave one room or passage unchecked to join this set to it.</small>:
      <div className="volume-set-grid">
        <label>Wall on {anchor.name}<select aria-label={'Wall on '+anchor.name} value={chosen} onChange={e=>setWall(e.target.value)}>
          <option value="">Choose a wall</option>
          {walls.map(f=><option key={f.id} value={f.id}>{workshopFaceLabel(anchor,f)}</option>)}
        </select></label>
        <label>Join to<select aria-label="Join to" value={target?.id??''} onChange={e=>{setTargetId(e.target.value);setEnd('');}}>
          <option value="">Choose a room</option>
          {targets.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
        {target&&<label>Wall to meet<select aria-label="Wall to meet" value={targetWall} disabled={!ends.length} onChange={e=>setEnd(e.target.value)}>
          <option value="">{ends.length?'Choose a wall':'No upright walls'}</option>
          {ends.map(f=><option key={f.id} value={f.id}>{workshopFaceLabel(target,f)}</option>)}
        </select></label>}
        {target&&targetWall&&<label>Height to check<input type="number" min="0" step="any" value={height} onChange={e=>setHeight(e.target.value)}/></label>}
      </div>}
      <small>Matches the centers of the two floor edges with a small overlap. No corridor is added.</small>
    </>:<>
      <div className="volume-set-grid distances">
        {fields.map((field,i)=><label key={field}>{field}<input type="number" step="any" value={values[i]}
          onChange={event=>setValues(values.map((v,j)=>i===j?event.target.value:v))}/></label>)}
      </div>
      <small>Distances use world units. Turn and size use the base of {anchor.name} as the center.</small>
    </>}
    {plan?.error&&<small role="alert">{plan.error}</small>}
    {result&&<div className="volume-set-result">
      <SetPlan before={source} after={result.source} target={join?target?.id:undefined}/>
      <div><small>Top view · {join?'white shows the fixed room':'dashes show the old position'} · {result.portalCount} moving portal{result.portalCount===1?'':'s'}</small>
        {join&&<small>Turn {Number(result.turn.toFixed(2))}° · change in height {Number(result.offset[2].toFixed(3))}</small>}
        {result.openingWidth!==undefined&&<small role="status">{result.openingWidth>=.001?
          'Centered opening up to '+Math.floor(result.openingWidth*1000+1e-7)/1000+' units wide. Check obstacles after building.':
          'No level opening at this height. Choose a taller wall or check a lower height.'}</small>}
        <small>Starts, objects and AI stay in place. Check the route in game.</small>
      </div>
    </div>}
    <div className="button-row">
      <button type="button" className="primary" disabled={!result} onClick={()=>void onApply()}>{join?'Join set':'Apply to set'}</button>
      {!join&&<button type="button" onClick={()=>setValues(defaults)}>Reset values</button>}
    </div>
  </fieldset>;
}

export default function VolumeSetPicker({source,anchor,save,recent,apply,disabled,faceId}:Props) {
  const initial=recent?.anchorId===anchor.id?recent:undefined;
  const [volumes,setVolumes]=useState<string[]>(initial?.volumes??[]);
  const [portals,setPortals]=useState<string[]>(()=>initial?.portals??source.portals.filter(p=>p.fit?.brushId===anchor.id).map(p=>p.id));
  const [name,setName]=useState('');
  const [open,setOpen]=useState(false);
  const panel=useRef<HTMLDetailsElement>(null);
  const rest=source.brushes.filter(b=>b.id!==anchor.id);
  const selection=useMemo(()=>({anchorId:anchor.id,volumes,portals}),[anchor.id,volumes,portals]);
  const include=(id:string)=>id===anchor.id||volumes.includes(id);
  function choose(id:string) {
    const next=toggle(volumes,id);
    setVolumes(next);
    const linked=source.portals.filter(p=>p.fit?.brushId===id).map(p=>p.id);
    setPortals(next.includes(id)?[...new Set([...portals,...linked])]:portals.filter(p=>!linked.includes(p)));
  }
  return <details className="volume-set-picker" ref={panel} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Move, join or save a set · {volumes.length+1} selected</summary>
    {open&&<>
      <div className="button-row">
        <button type="button" onClick={()=>{setVolumes(rest.map(b=>b.id));setPortals(source.portals.map(p=>p.id));}}>Select all</button>
        <button type="button" onClick={()=>{setVolumes([]);setPortals([]);}}>Clear</button>
        {initial&&<button type="button" onClick={()=>{setVolumes(initial.volumes);setPortals(initial.portals);}}>Select last drop</button>}
      </div>
      <div className="volume-set-items">
        <label><input type="checkbox" checked disabled/>{anchor.name} · anchor</label>
        {rest.map(b=><label key={b.id}><input type="checkbox" checked={volumes.includes(b.id)}
          onChange={()=>choose(b.id)}/>{b.name}</label>)}
        {source.portals.map((p,i)=><label key={p.id}><input type="checkbox" checked={portals.includes(p.id)}
          onChange={()=>setPortals(toggle(portals,p.id))}/>Portal {i+1} · {source.brushes.find(b=>b.id===p.fit?.brushId)?.name??'Fixed'}</label>)}
      </div>
      {source.portals.some(p=>p.fit&&include(p.fit.brushId))&&<small>Fitted portals move with their room. Check them to save them with the set.</small>}
      {disabled&&<small>Finish the current operation or leave shared editing to move this set.</small>}
      <SetControls source={source} anchor={anchor} selection={selection} apply={apply} disabled={disabled} faceId={faceId}/>
      <div className="button-row">
        <input aria-label="Set name" placeholder="Set name" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/>
        <button type="button" disabled={!volumes.length&&!portals.length} onClick={()=>{
          if(save(volumes,portals,name.trim())){
            setVolumes([]);setPortals([]);setName('');
            if(panel.current)panel.current.open=false;
          }
        }}>Save set · {volumes.length+1} volume{volumes.length?'s':''} · {portals.length} portal{portals.length===1?'':'s'}</button>
      </div>
    </>}
  </details>;
}
