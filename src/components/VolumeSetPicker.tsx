import {collectDeviceLinks,type NativeLogicDocument,workshopFightItems,type LogicRule} from '../nativeLogic';
import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {workshopSpawnerGroups,type QuickForgeDocument,planTeamCopy,type TeamCopy,remainingSquadPoints,nodeCategory,workshopRoomContents,type ForgeNode} from '../forge';
import {
  transformWorkshopSet, workshopFaceLabel, workshopWalls, worldVertex,
  type BspBrush,type BspWorkshopSource,type WorkshopSetEdit,type WorkshopSetSelection,
} from '../bspWorkshop';
import type {Vec3} from '../types';

import {nativeZoneAssignments,type FirefightConfig,type WorkshopZones} from '../firefight';

interface Props {
  encounters?:QuickForgeDocument['campaignEncounters'];
  paint?:(ids:string[])=>Promise<void>;
  survival?:FirefightConfig;
  source:BspWorkshopSource;
  anchor:BspBrush;
  faceId?:string;
  recent?:WorkshopSetSelection & {itemIds?:string[];zoneIds?:string[]};
  save:(volumes:string[],portals:string[],name:string,items?:string[],wire?:boolean,zones?:string[])=>boolean;
  nodes:ForgeNode[];
  rules?:LogicRule[];
  logic?:NativeLogicDocument;
  apply:(plan:ReturnType<typeof transformWorkshopSet>,ids:string[],label:string,copy:boolean,fight?:string,wire?:boolean,teams?:TeamCopy,zones?:WorkshopZones)=>Promise<boolean>;
  disabled:boolean;
}

const defaults=['0','0','0','0','100'];
const fields=['Move X','Move Y','Lift Z','Turn °','Size %'];
const toggle=(values:string[],id:string)=>values.includes(id)?values.filter(v=>v!==id):[...values,id];

const SetPlan=memo(function SetPlan({before,after,target,points}:{before:BspWorkshopSource;after:BspWorkshopSource;target?:string;points:Vec3[]}) {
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
    if(brush.id===target)draw(before.brushes[index],1);
    if(before.brushes[index]!==brush){
      if(!target)draw(before.brushes[index],0);
      draw(brush,2);
    }
  });
  after.portals.forEach((p,i)=>{if(before.portals[i]!==p)outline(p.points,3);});
  for(const [x,y] of points){
    minX=Math.min(minX,x);minY=Math.min(minY,-y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,-y);
  }
  const pad=Math.max(maxX-minX,maxY-minY,1)*0.06;
  return <svg className="volume-set-plan" role="img" aria-label={target?'Top view of the joined rooms':'Top view before and after moving'}
    viewBox={[minX-pad,minY-pad,maxX-minX+2*pad,maxY-minY+2*pad].join(' ')} fill="none">
    {paths.map((d,i)=>d&&<path key={i} d={d} vectorEffect="non-scaling-stroke" strokeWidth={i===3?2:1.25}
      strokeDasharray={i===0?'3 3':undefined} stroke={['var(--muted)','#f4f6ff','var(--accent)','#f1c479'][i]}/>)}
    {!!points.length&&<path stroke="#f1c479" strokeWidth={4} strokeLinecap="round" vectorEffect="non-scaling-stroke"
      d={points.map(([x,y])=>'M'+x+','+(-y)+'h0').join('')}/>}
  </svg>;
});

function SetContents({encounters,nodes,source,selection,ids,setIds}:Pick<Props,'encounters'|'nodes'|'source'>&{
  selection:WorkshopSetSelection;ids:string[];setIds:(ids:string[])=>void;
}){
  const [search,setSearch]=useState('');
  const [open,setOpen]=useState(false);
  const [page,setPage]=useState(0);
  const [shared,setShared]=useState<string[]>([]);
  const [onlyPicked,setOnlyPicked]=useState(false);
  const [notice,setNotice]=useState('');
  const selected=useMemo(()=>new Set(ids),[ids]);
  const spawners=useMemo(()=>open?workshopSpawnerGroups(encounters,nodes):[],[encounters,nodes,open]);
  const missing=useMemo(()=>open&&selected.size?remainingSquadPoints(nodes,selected):[],[nodes,selected,open]);
  const rows=useMemo(()=>{
    if(!open)return [];
    const needle=search.toLowerCase().trim();
    const overlaps=new Set(shared);
    return nodes.filter(node=>node.type!=='brush'&&(!onlyPicked||selected.has(node.value.id)))
      .map(node=>({item:node.value,label:nodeCategory(node)+' · '+node.value.name,overlap:overlaps.has(node.value.id)}))
      .filter(row=>row.label.toLowerCase().includes(needle));
  },[nodes,open,onlyPicked,search,selected,shared]);
  const size=24,last=Math.max(0,Math.ceil(rows.length/size)-1),index=Math.min(page,last);
  const inside=()=>{
    const result=workshopRoomContents(source,selection,nodes);
    setIds(result.included);setShared(result.shared);setOnlyPicked(false);setPage(0);setSearch('');
    setNotice(result.included.length+' selected inside. '+(result.shared.length?
      result.shared.length+' also touch a stationary room. Choose them individually.':''));
  };
  const clear=()=>{setIds([]);setShared([]);setNotice('');setPage(0);setOnlyPicked(false);};
  return <details className="volume-contents" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Gameplay items · {ids.length} selected</summary>
    {open&&<>
      <small>Select by center or pick individual items. Locked and hidden items stay in place. Only trigger volumes resize.</small>
      <div className="button-row">
        <button type="button" onClick={inside}>Select inside rooms</button>
        {!!missing.length&&<button type="button" onClick={()=>{
          const blocked=missing.find(p=>p.locked||!p.visible);
          if(blocked){setNotice('Show and unlock '+blocked.name+' to include the whole squad.');return;}
          setIds([...ids,...missing.map(p=>p.id)]);setOnlyPicked(true);setPage(0);setSearch('');
          setNotice('Included all points for selected squads. Check that their rooms are included too.');
        }}>Include whole squads (+{missing.length})</button>}
        <button type="button" onClick={clear}>Clear items</button>
        <label><input type="checkbox" checked={onlyPicked} onChange={e=>{setOnlyPicked(e.target.checked);setPage(0);}}/>Selected only</label>
        <input type="search" placeholder="Find starts, objects, AI…" aria-label="Find gameplay items" value={search}
          onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
      </div>
      {spawners.length>0&&<div className="button-row" role="group" aria-label="Whole AI spawners">
        {spawners.map(({names,ids:points,blocked})=>{
          const count=points.filter(id=>selected.has(id)).length;
          const all=count===points.length;
          return <button type="button" key={names[0]} aria-pressed={all?'true':count?'mixed':'false'}
            title={names.join(', ')} onClick={()=>{
              if(!all&&blocked){setNotice('Show and unlock '+blocked+' to include this spawner.');return;}
              const group=new Set(points);
              setIds(all?ids.filter(id=>!group.has(id)):[...new Set([...ids,...points])]);
              setPage(0);setSearch('');setOnlyPicked(!all);
              setNotice(all?'Spawner deselected.':'All enemy types, starts, patrols and firing positions selected. Include their rooms too.');
            }}>{all?'Remove':'Include'} spawner · {names[0]} · {count}/{points.length} points</button>;
        })}
      </div>}
      {notice&&<small role="status">{notice}</small>}
      <div className="volume-set-items">
        {!rows.length&&<small>No matching items.</small>}
        {rows.slice(index*size,(index+1)*size).map(({item,label,overlap})=><label key={item.id}>
          <input type="checkbox" checked={selected.has(item.id)} disabled={item.locked||!item.visible}
            onChange={()=>{setIds(toggle(ids,item.id));setNotice('');}}/>
          {label}{overlap?' · shared edge':''}{item.locked?' · locked':!item.visible?' · hidden':''}
        </label>)}
      </div>
      {last>0&&<div className="button-row">
        <button type="button" disabled={index===0} onClick={()=>setPage(index-1)}>Previous items</button>
        <small>{index+1} / {last+1}</small>
        <button type="button" disabled={index===last} onClick={()=>setPage(index+1)}>Next items</button>
      </div>}
    </>}
  </details>;
}

export function CopyTeams({plan,options,change}:{
  plan:ReturnType<typeof planTeamCopy>;options:TeamCopy;change:(options:TeamCopy)=>void;
}){
  if(!plan.count&&!plan.issue)return null;
  return <div className="forge-sculpt-panel">
    <label><input type="checkbox" checked={!!options.swap} onChange={e=>change({...options,swap:e.target.checked})}/>
      Swap Red and Blue on the copy</label>
    <small>Applies to team starts, flags, vehicles and pickups. Neutral items stay neutral.</small>
    {!!plan.flags.length&&<label><input type="checkbox" checked={!!options.omitFlags} onChange={e=>change({...options,omitFlags:e.target.checked})}/>
      Leave out {plan.flags.map(t=>t===0?'Red':'Blue').join(' and ')} {plan.flags.length===1?'flag':'flags'}</label>}
    {plan.issue&&<small role="alert">{plan.issue}</small>}
  </div>;
}

function SetControls({encounters,survival,source,anchor,faceId,selection,apply,disabled,nodes,rules,logic,saveItems,recent}:Pick<Props,'encounters'|'survival'|'recent'|'logic'|'rules'|'source'|'anchor'|'faceId'|'apply'|'disabled'|'nodes'>&{
  selection:WorkshopSetSelection;
  saveItems:(name:string,ids:string[],wire:boolean,zones?:string[])=>void;
}) {
  const [name,setName]=useState('');
  const [ids,setIds]=useState<string[]>([]);
  const [error,setError]=useState('');
  const [wire,setWire]=useState(false);
  const [fightId,setFightId]=useState('');
  const [zones,setZones]=useState<string[]>([]);
  const [waveIds,setWaveIds]=useState<string[]>([]);
  const zoneGroups=useMemo(()=>survival?nativeZoneAssignments(survival):[],[survival]);
  const resetZones=(next:string[])=>{setZones(next);setWaveIds([]);setError('');};
  const fights=useMemo(()=>rules?.flatMap(rule=>{
    const option=workshopFightItems(rule,nodes);
    return option?[option]:[];
  })??[],[rules,nodes]);
  const fight=fights.find(f=>f.id===fightId);
  const included=useMemo(()=>fight?[...new Set([...ids,...fight.ids])]:ids,[ids,fight]);
  const [teams,setTeams]=useState<TeamCopy>({});
  const teamPlan=useMemo(()=>{
    const chosen=new Set(included);
    return planTeamCopy(nodes.flatMap(n=>n.type==='objective'?[n.value]:[]),nodes.filter(n=>chosen.has(n.value.id)),teams);
  },[included,nodes,teams]);
  const links=useMemo(()=>{
    if(!logic||!included.length)return;
    const chosen=new Set(included);
    return collectDeviceLinks({logic},nodes.filter(n=>chosen.has(n.value.id)));
  },[logic,included,nodes]);
  const previousRooms=useRef(selection);
  const [roomNotice,setRoomNotice]=useState('');
  useEffect(()=>{
    const before=previousRooms.current;
    previousRooms.current=selection;
    setError('');
    if(selection.volumes===recent?.volumes){
      setIds(recent.itemIds??[]);setRoomNotice('');
    }else if(before.anchorId===selection.anchorId&&before.volumes.every(id=>selection.volumes.includes(id))){
      setRoomNotice(ids.length?'Kept your gameplay items. Use Select inside rooms to replace them with items in all selected rooms.':'');
      return;
    }else{
      setRoomNotice(ids.length||fightId?'Room removed. Select the gameplay items or fight again before moving or copying.':'');
      setIds([]);
    }
    setTeams({});setWire(false);setFightId('');
  },[selection.anchorId,selection.volumes,recent]);
  useEffect(()=>{
    setZones(selection.volumes===recent?.volumes?recent.zoneIds??[]:[]);
    setWaveIds([]);
  },[selection.volumes,recent]);
  useEffect(()=>{
    const available=new Set(survival?.spawnZones.map(z=>z.id));
    setZones(previous=>previous.filter(id=>available.has(id)));
    setWaveIds([]);
  },[survival,selection.volumes,recent]);
  const [join,setJoin]=useState(false);
  const [height,setHeight]=useState('2');
  const [values,setValues]=useState(defaults);
  const [wall,setWall]=useState<string>();
  const [targetId,setTargetId]=useState('');
  const [end,setEnd]=useState('');
  const selectedRoom=(b:BspBrush)=>b.id===anchor.id||selection.volumes.includes(b.id);
  const rooms=source.brushes.filter(b=>b.role==='space');
  const targets=[...rooms.filter(b=>!selectedRoom(b)),...rooms.filter(selectedRoom)];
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
      const edit:WorkshopSetEdit=join?{kind:'join',wallId:chosen,targetId:target!.id,targetWallId:targetWall,headroom:Number(height),copyToOriginal:true}:
        {kind:'move',offset:[numbers[0],numbers[1],numbers[2]],degrees:numbers[3],percent:numbers[4]};
      return {result:transformWorkshopSet(source,selection,edit)};
    }catch(reason){return {error:reason instanceof Error?reason.message:String(reason)};}
  },[source,selection,join,chosen,target,targetWall,height,values]);
  const result=plan?.result;
  const points=useMemo(()=>{
    if(!result)return [];
    const selected=new Set(included);
    return [...nodes.filter(n=>selected.has(n.value.id)).map(n=>result.point(n.value.position)),
      ...(survival?.spawnZones??[]).filter(z=>zones.includes(z.id)).map(z=>result.point(z.position))];
  },[included,result,nodes,zones,survival]);
  const onApply=async(copy=false)=>{
    if(!result||disabled)return;
    try{
      setError('');
      if(await apply(result,included,fight?'Copy volume set and campaign fight':copy?'Copy volume set':join?'Join volume set at walls':'Transform volume set',copy,fight?.id,wire,teams,zones.length?{ids:zones,waves:waveIds}:undefined)){
        setWaveIds([]);
        setFightId('');
        setValues(defaults);setEnd('');
      }
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  return <fieldset className="volume-set-controls" disabled={disabled}>
    <div className="button-row">
      <button type="button" aria-pressed={!join} onClick={()=>setJoin(false)}>Move together</button>
      <button type="button" aria-pressed={join} onClick={()=>setJoin(true)}>Join walls</button>
    </div>
    {join?<>{!walls.length?<small>Start with a room or tunnel that has an upright wall and a flat bottom edge.</small>:
      !targets.length?<small>Add a room or passage to join this set to it.</small>:
      <div className="volume-set-grid">
        <label>Wall on {anchor.name}<select aria-label={'Wall on '+anchor.name} value={chosen} onChange={e=>setWall(e.target.value)}>
          <option value="">Choose a wall</option>
          {walls.map(f=><option key={f.id} value={f.id}>{workshopFaceLabel(anchor,f)}</option>)}
        </select></label>
        <label>Join to<select aria-label="Join to" value={target?.id??''} onChange={e=>{setTargetId(e.target.value);setEnd('');}}>
          <option value="">Choose a room</option>
          {targets.map(b=><option key={b.id} value={b.id}>{b.name}{selectedRoom(b)?' · original (copy only)':''}</option>)}
        </select></label>
        {target&&<label>Wall to meet<select aria-label="Wall to meet" value={targetWall} disabled={!ends.length} onChange={e=>setEnd(e.target.value)}>
          <option value="">{ends.length?'Choose a wall':'No upright walls'}</option>
          {ends.map(f=><option key={f.id} value={f.id}>{workshopFaceLabel(target,f)}</option>)}
        </select></label>}
        {target&&targetWall&&<label>Height to check<input type="number" min="0" step="any" value={height} onChange={e=>setHeight(e.target.value)}/></label>}
      </div>}
      <small>{target&&selectedRoom(target)?'The copy snaps to the original wall. The original rooms stay in place.':'Matches the centers of the two floor edges with a small overlap. No corridor is added.'}</small>
    </>:<>
      <div className="volume-set-grid distances">
        {fields.map((field,i)=><label key={field}>{field}<input type="number" step="any" value={values[i]}
          onChange={event=>setValues(values.map((v,j)=>i===j?event.target.value:v))}/></label>)}
      </div>
      <small>Distances use world units. Turn and size use the base of {anchor.name} as the center.</small>
    </>}
    {!!survival?.spawnZones.length&&<details className="volume-contents">
      <summary>Enemy spawn zones · {zones.length} selected</summary>
      <div className="button-row">
        <button type="button" onClick={()=>{
          const inside=workshopRoomContents(source,selection,survival.spawnZones.map(value=>({type:'zone' as const,value})));
          resetZones(inside.included);
          if(inside.shared.length)setError('Some zones also touch a stationary room. Select those individually.');
        }}>Select zones inside rooms</button>
        <button type="button" onClick={()=>resetZones([])}>Clear zones</button>
      </div>
      {survival.spawnZones.map((z,i)=><label key={z.id}>
        <input type="checkbox" checked={zones.includes(z.id)} onChange={()=>resetZones(toggle(zones,z.id))}/>
        Zone {i+1} · {z.position.map(v=>Number(v.toFixed(1))).join(', ')}{!z.enabled?' · disabled':''}
      </label>)}
      {!!zones.length&&<>
        <small>Move and Join carry selected zones. Copies start disabled unless you send a wave to them.</small>
        {survival.waves.map((w,i)=>zoneGroups[i]?.some(id=>id&&zones.includes(id))&&<label key={w.id}>
          <input type="checkbox" checked={waveIds.includes(w.id)} onChange={()=>setWaveIds(toggle(waveIds,w.id))}/>
          Send wave {i+1} · {w.name} to the copy
        </label>)}
        <small>Only groups using selected zones move to the copy. Other groups keep their original zones. Previously prepared rounds update with the room when their scripts are unchanged.</small>
      </>}
    </details>}
    {roomNotice&&<small role="status">{roomNotice}</small>}
    {!!nodes.length&&<SetContents encounters={encounters} key={JSON.stringify(selection.volumes)} nodes={nodes} source={source} selection={selection} ids={ids} setIds={next=>{setRoomNotice('');setError('');setIds(next);}}/>}
    {!!fights.length&&<label>Campaign fight to copy
      <select value={fight?.id??''} onChange={e=>{setFightId(e.target.value);setError('');}}>
        <option value="">No fight</option>
        {fights.map(f=><option key={f.id} value={f.id}>{f.name} · {f.groups.join(', ')}</option>)}
      </select>
    </label>}
    {fight&&<small>Includes the fight’s areas and squads automatically. Include their rooms. The copy ends at a checkpoint. Only the original can end the mission.</small>}
    {plan?.error&&<small role="alert">{plan.error}</small>}
    {error&&<small role="alert">{error}</small>}
    {result&&<div className="volume-set-result">
      <SetPlan before={source} after={result.source} points={points} target={join?target?.id:undefined}/>
      <div><small>Top view · {join?'white shows the fixed room':'dashes show the old position'} · {result.portalCount} moving portal{result.portalCount===1?'':'s'}</small>
        {join&&<small>Turn {Number(result.turn.toFixed(2))}° · change in height {Number(result.offset[2].toFixed(3))}</small>}
        {result.openingWidth!==undefined&&<small role="status">{result.openingWidth>=.001?
          'Centered opening up to '+Math.floor(result.openingWidth*1000+1e-7)/1000+' units wide. Check obstacles after building.':
          'No level opening at this height. Choose a taller wall or check a lower height.'}</small>}
        <small>{included.length?included.length+' gameplay items selected.':'No other gameplay items selected.'} Check the route in game.</small>
      </div>
    </div>}
    <CopyTeams options={teams} plan={teamPlan} change={setTeams}/>
    {links&&!!(links.devices.length||links.rules.length)&&<>
      <label><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/>Copy connections and independent counters ({links.devices.length} devices · {links.rules.length} sequences)</label>
    </>}
    {!!links?.omitted&&<small role="status">{links.omitted} links or settings left out. Include all switches, machines and areas sharing a counter. Mission scripts stay in the source.</small>}
    <div className="button-row">
      <button type="button" className="primary" disabled={!result||result.copyOnly||!!fight} onClick={()=>void onApply()}>{join?'Join set':'Apply to set'}</button>
      <button type="button" disabled={!result||!!teamPlan.issue} onClick={()=>void onApply(true)}>{fight?'Copy set and fight':'Copy set here'}</button>
      {!join&&<button type="button" onClick={()=>setValues(defaults)}>Reset values</button>}
    </div>
    <small>Copy keeps the originals and adds the previewed set. Include whole squads. Other rules and named vehicle links stay with the originals.</small>
    <div className="button-row">
      <input aria-label="Set name" placeholder="Set name" maxLength={48} value={name} onChange={e=>setName(e.target.value)}/>
      <button type="button" onClick={()=>saveItems(name.trim(),[],false)}>Save shapes only</button>
      {(included.length>0||zones.length>0)&&<button type="button" disabled={!!fight} onClick={()=>saveItems(name.trim(),included,wire,zones)}>
        Save set with {[included.length?included.length+' item'+(included.length===1?'':'s'):'',zones.length?zones.length+' zone'+(zones.length===1?'':'s'):''].filter(Boolean).join(' and ')}
      </button>}
    </div>
    {fight&&<small>Use Copy set and fight for encounters. Saved shapes exclude campaign squads.</small>}
  </fieldset>;
}

export default function VolumeSetPicker({encounters,paint,survival,source,anchor,save,rules,logic,recent,apply,disabled,faceId,nodes}:Props) {
  const [restore,setRestore]=useState(0);
  const initial=recent?.anchorId===anchor.id?recent:undefined;
  const [volumes,setVolumes]=useState<string[]>(initial?.volumes??[]);
  const [portals,setPortals]=useState<string[]>(()=>initial?.portals??source.portals.filter(p=>p.fit?.brushId===anchor.id).map(p=>p.id));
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
    <summary>Move, copy, join or save a set · {volumes.length+1} selected</summary>
    {open&&<>
      <div className="button-row">
        <button type="button" onClick={()=>{setVolumes(rest.map(b=>b.id));setPortals(source.portals.map(p=>p.id));}}>Select all</button>
        <button type="button" onClick={()=>{setVolumes([]);setPortals([]);}}>Clear</button>
        {paint&&source.brushes.some(b=>include(b.id)&&b.role==='space')&&<button type="button" disabled={disabled} onClick={()=>void paint([anchor.id,...volumes])}>Apply passage materials to selected rooms</button>}
        {initial&&<button type="button" onClick={()=>{setVolumes(initial.volumes);setPortals(initial.portals);setRestore(n=>n+1);}}>Select last drop</button>}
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
      <SetControls encounters={encounters} survival={survival} key={restore} recent={initial} logic={logic} rules={rules} source={source} anchor={anchor} selection={selection} nodes={nodes} apply={apply} disabled={disabled} faceId={faceId} saveItems={(name,ids,wire,zones)=>{
        if(save(volumes,portals,name,ids,wire,zones)){
          setVolumes([]);setPortals([]);
          if(panel.current)panel.current.open=false;
        }
      }}/>
    </>}
  </details>;
}
