import {useEffect,useRef,useState} from 'react';
import {call,native} from '../api';
import {movementActions,patrolGroundRepairs} from '../nativeOperations';
import type {NativeCommandGeometryReview,NativeCommandList,NativeTagContext} from '../nativeOperations';
import {Notice,NumberField} from './ui';
export interface LandingFootprint {
 halfLength:number;
 halfWidth:number;
 poses:{heading:number;position:[number,number,number]}[];
}

export function landingFootprintPoints(footprint:LandingFootprint):[number,number,number][] {
 const fractions=[-1,-0.5,0,0.5,1];
 return footprint.poses.flatMap(({heading,position})=>{
  const radians=heading*Math.PI/180;
  const cos=Math.cos(radians),sin=Math.sin(radians);
  return fractions.flatMap(along=>fractions.map(across=>{
   const u=along*footprint.halfLength,v=across*footprint.halfWidth;
   return [position[0]+u*cos-v*sin,position[1]+u*sin+v*cos,position[2]+1] as [number,number,number];
  }));
 });
}

/** Compiled reference and explicit coordinate-draft corrections; native writes stay in source review. */
export default function NativeBspPointCheck({context,points,manualBsp,disabled,label,subject,onSelect,onGround,onPatrolGround,selectionKey,commandRoute,mountOffset,controlMountTag,onMountOffset,landingFootprint,wallYaw,onWall,allowGroundHeadroom=false}:{context:NativeTagContext;points:[number,number,number][];manualBsp?:number;disabled:boolean;label:string;subject?:string;onSelect?:(index:number)=>void;onGround?:(index:number,point:[number,number,number])=>void;onPatrolGround?:(points:NativeCommandList['points'],first:number)=>void;selectionKey?:string;commandRoute?:NativeCommandList;mountOffset?:number;controlMountTag?:string;onMountOffset?:(offset:number)=>void;landingFootprint?:LandingFootprint;wallYaw?:number;onWall?:(point:[number,number,number])=>void;allowGroundHeadroom?:boolean}){
 const [findGround,setFindGround]=useState(mountOffset!==undefined),[drop,setDrop]=useState(16);
 const groundDrop=landingFootprint?16:findGround&&onGround?drop:undefined;
 const offset=mountOffset??0;
 const [raisedSelection,setRaisedSelection]=useState<string|null>(null);
 const lookAbove=raisedSelection!==null&&raisedSelection===selectionKey;
 const headroom=allowGroundHeadroom&&lookAbove&&groundDrop!==undefined ? 0.5 : 0;
 const probePoints=headroom ? points.map(([x,y,z]):[number,number,number]=>[x,y,Math.fround(z+headroom)]) : points;
 const [start,setStart]=useState<{key:string|undefined;mode:string;xyz:string[]}|null>(null);
 const originMode=start&&start.key===selectionKey?start.mode:'';
 const xyz=start&&start.key===selectionKey?start.xyz:['','',''];
 const vehicles=context.scenarioDevices?.filter(row=>row.class==='vehi')??[];
 const [sweep,setSweep]=useState(false);
 const [horizontal,setHorizontal]=useState(4);
 const [vertical,setVertical]=useState(2);
 const flightRadii=commandRoute&&sweep?[horizontal,vertical]:undefined;
 const routeOrigin=originMode==='custom'
  ?xyz.map(value=>value.trim()?Number(value):NaN) as [number,number,number]
  :vehicles.find(vehicle=>String(vehicle.index)===originMode)?.position;
 const key=JSON.stringify([context.projectId,context.buildId,context.tagSha256,selectionKey,manualBsp,points,groundDrop,headroom,landingFootprint,mountOffset,controlMountTag,wallYaw,commandRoute,originMode,routeOrigin,flightRadii]);const latest=useRef(key);latest.current=key;
 const generation=useRef(0);const [checking,setChecking]=useState(false),[error,setError]=useState('');const [review,setReview]=useState<{key:string;value:NativeCommandGeometryReview}|null>(null);
 useEffect(()=>{generation.current++;setChecking(false);setError('');return()=>{generation.current++;};},[key]);
 const finitePoint=(point:number[])=>point.length===3&&point.every(value=>Number.isFinite(value)&&Math.abs(value)<=1e6);
 const valid=points.length>0&&points.length<=64&&points.every(finitePoint)&&probePoints.every(finitePoint)&&
  (!originMode||!!routeOrigin&&finitePoint(routeOrigin))&&(groundDrop===undefined||Number.isFinite(groundDrop)&&groundDrop>=.5&&groundDrop<=64);
 const validWall=(wall:NonNullable<NonNullable<NativeCommandGeometryReview['controlMount']>['wall']>)=>
  Number.isInteger(wall.bsp)&&wall.bsp>=0&&wall.bsp<16&&Array.isArray(wall.position)&&finitePoint(wall.position)&&Array.isArray(wall.approach)&&finitePoint(wall.approach);
 async function check(){
  if(!native||disabled||checking||!valid||!context.tagSha256)return;const request=++generation.current,selection=key;setChecking(true);setError('');setReview(null);
  try{const value=await call<NativeCommandGeometryReview>('native_scenario_geometry',{projectId:context.projectId,expectedBuildId:context.buildId,expectedTagSha256:context.tagSha256,points:probePoints,...(groundDrop!==undefined?{groundDrop}:{}),...(controlMountTag?{controlMountTag}:{}),...(wallYaw!==undefined?{controlWallYaw:wallYaw}:{}),...(commandRoute?{commandRoute,routeOrigin,flightRadii}:{} )});
   if(request!==generation.current||latest.current!==selection)return;
   if(value.buildId!==context.buildId||value.tagSha256!==context.tagSha256||!/^[a-f0-9]{64}$/i.test(value.outputSha256)||!Array.isArray(value.points)||value.points.length!==points.length||value.points.some((row,i)=>!Array.isArray(row.point)||row.point.length!==3||row.point.some((n,k)=>Math.fround(n)!==Math.fround(probePoints[i][k]))||!Array.isArray(row.bsps)||row.bsps.some(n=>!Number.isInteger(n)||n<0||n>=16)||!Array.isArray(row.supports)||row.supports.some(s=>!Number.isInteger(s.bsp)||s.bsp<0||s.bsp>=16||!Number.isFinite(s.z))))throw Error('BSP review belongs to a different native source or coordinate revision; review again.');
   if(groundDrop!==undefined&&(Math.fround(value.groundDrop??NaN)!==Math.fround(groundDrop)||value.points.some(row=>
    !Array.isArray(row.ground)||new Set(row.ground.map(s=>s.bsp)).size!==row.ground.length||row.ground.some(s=>
      !Number.isInteger(s.bsp)||s.bsp<0||s.bsp>=16||!Number.isFinite(s.z)||Math.fround(s.z)>Math.fround(row.point[2])||row.point[2]-s.z>groundDrop+1e-4))))
    throw Error('Ground review belongs to a different search range or contains an invalid downward surface; review again.');
   if(controlMountTag){
    const mount=value.controlMount;
    if(!mount||mount.tagPath!==controlMountTag||
      (wallYaw!==undefined?mount.offset!==null||(mount.wall?mount.issue!==null||!validWall(mount.wall):typeof mount.issue!=='string'):(mount.offset===null?typeof mount.issue!=='string':!Number.isFinite(mount.offset)||Math.abs(mount.offset)>64||mount.issue!==null)))
      throw Error('Terminal model review belongs to a different control. Check again.');
   }
   if(commandRoute){
    const route=value.route;
    const movement=movementActions(commandRoute);
    const expected=routeOrigin?movement:movement.slice(1);
    if(!route||!Array.isArray(route.legs)||route.legs.length>64||
      (route.issue===null&&route.legs.length!==expected.length)||
      (routeOrigin?(!Array.isArray(route.origin)||!finitePoint(route.origin)||route.origin.some((n,k)=>Math.fround(n)!==Math.fround(routeOrigin[k]))):route.origin!==null)||
      (route.issue!==null&&(typeof route.issue!=='string'||route.legs.length>0))||
      route.legs.some((leg,index)=>{
       const to=points[leg.to],from=leg.from===null?routeOrigin:points[leg.from],prior=route.legs[index-1],hit=leg.crossing;
       const validBsp=(bsp:number)=>Number.isInteger(bsp)&&bsp>=0&&bsp<16&&(manualBsp===undefined||bsp===manualBsp);
       if(!to||!from||leg.action!==expected[index]||commandRoute.commands[leg.action]?.point1!==leg.to||
         (prior?(leg.from!==prior.to||leg.action<=prior.action):((leg.from===null)!==!!routeOrigin))||
         !Array.isArray(leg.sharedBsps)||leg.sharedBsps.some(bsp=>!validBsp(bsp)))return true;
       if(flightRadii&&(!Array.isArray(leg.obstructedBsps)||leg.obstructedBsps.some(bsp=>!validBsp(bsp))))return true;
       return hit!==null&&(!hit||!validBsp(hit.bsp)||!(hit.fraction>0&&hit.fraction<1)||
        !Array.isArray(hit.point)||!finitePoint(hit.point)||hit.point.some((n,k)=>Math.abs(n-(Math.fround(from[k])+hit.fraction*(Math.fround(to[k])-Math.fround(from[k]))))>1e-5));
      }))throw Error('Flight review belongs to a different command or start revision. Check the route again.');
   }
   setReview({key:selection,value});
  }catch(problem){if(request===generation.current)setError(String(problem));}finally{if(request===generation.current)setChecking(false);}
 }
 const current=review?.key===key?review.value:null;
 const modelBaseOffset=current?.controlMount?.offset;
 const survey=current&&landingFootprint?landingFootprint.poses.map(({heading,position},index)=>{
  const samples=current.points.slice(index*25,(index+1)*25);
  const surfaces=(samples[12]?.ground??[]).flatMap(({bsp})=>{
   if(manualBsp!==undefined&&bsp!==manualBsp)return [];
   const heights=samples.map(sample=>sample.ground?.find(surface=>surface.bsp===bsp)?.z);
   if(heights.length!==25||!heights.every((value):value is number=>value!==undefined))return [];
   const along=(heights[22]-heights[2])/(2*landingFootprint.halfLength);
   const across=(heights[14]-heights[10])/(2*landingFootprint.halfWidth);
   let steepest=1;
   // Estimate a grade on both halves of each sampled grid cell.
   for(let row=0;row<4;row++)for(let col=0;col<4;col++){
    const i=row*5+col,dx=landingFootprint.halfLength/2,dy=landingFootprint.halfWidth/2;
    const low=1/Math.hypot(1,(heights[i+5]-heights[i])/dx,(heights[i+1]-heights[i])/dy);
    const high=1/Math.hypot(1,(heights[i+6]-heights[i+1])/dx,(heights[i+6]-heights[i+5])/dy);
    steepest=Math.min(steepest,low,high);
   }
   return [{bsp,relief:Math.max(...heights)-Math.min(...heights),up:1/Math.hypot(1,along,across),steepest}];
  });
  return {heading,position,surfaces};
 }):null;
 const common=current?.points.reduce<number[]>((ids,row)=>ids.filter(id=>row.supports.some(s=>s.bsp===id)),manualBsp===undefined?Array.from({length:16},(_,i)=>i):[manualBsp])??[];
 return <div className="native-bsp-point-check">
 {commandRoute&&<details><summary>First flight leg start</summary>
  <label>Flight start<select value={originMode} disabled={disabled||checking} onChange={event=>setStart({key:selectionKey,mode:event.target.value,xyz})}>
   <option value="">Start at first go-to point</option><option value="custom">Enter world coordinates</option>
   {vehicles.map(vehicle=><option key={vehicle.index} value={vehicle.index}>{vehicle.name||vehicle.tagPath.split(/[\\/]/).at(-1)} · vehicle {vehicle.index}</option>)}
  </select></label>
  {originMode==='custom'&&<div className="native-encounter-position">{['X','Y','Z'].map((axis,i)=><label key={axis}>Flight start {axis}<input type="number" step="any" min={-1e6} max={1e6} disabled={disabled||checking} value={xyz[i]} onChange={event=>setStart({key:selectionKey,mode:originMode,xyz:xyz.map((n,k)=>k===i?event.target.value:n)})}/></label>)}</div>}
  {originMode&&routeOrigin&&finitePoint(routeOrigin)&&<small>Start XYZ {routeOrigin.join(', ')}. This position is used for the check only.</small>}
 </details>}
 {commandRoute&&<>
  <label><input type="checkbox" checked={sweep} onChange={e=>setSweep(e.target.checked)}/>Check aircraft clearance</label>
  {sweep&&<div className="native-ground-search">
   <label>Horizontal radius<NumberField label="Horizontal radius" min={.01} max={64} step={.1} value={horizontal} onCommit={setHorizontal}/></label>
   <label>Vertical radius<NumberField label="Vertical radius" min={.01} max={64} step={.1} value={vertical} onCommit={setVertical}/></label>
   <small>Size an oval around the flight point in world units. Allow room for wing tips, nose and belly. These are example distances. Choose a start above to include the approach.</small>
  </div>}
 </>}
 <button type="button" disabled={!native||disabled||checking||!valid} onClick={()=>void check()}>{checking?'Checking compiled BSP…':label}</button>
 {onGround&&<div className="native-ground-search"><label><input type="checkbox" disabled={disabled||checking} checked={findGround} onChange={event=>setFindGround(event.target.checked)}/>Find ground below points</label>{findGround&&<NumberField label="Maximum ground search drop" value={drop} min={.5} max={64} step={.5} onCommit={setDrop}/>}
 {findGround&&allowGroundHeadroom&&<label><input type="checkbox" disabled={disabled||checking} checked={lookAbove} onChange={event=>setRaisedSelection(event.target.checked?selectionKey??null:null)}/>Start ground search 0.5 units above origin</label>}
 <small>Finds the closest upward-facing ground below the search start within the chosen distance. Choose a surface candidate by BSP. {mountOffset===undefined?'Only its Z is copied.':'The mounting offset is added to the surface Z.'} Existing BSP assignment stays unchanged. Use ground changes only the coordinate draft; Preview → Accept → Save → rebuild is still required. It does not move actors, certify landing clearance or fix a missing map surface.</small></div>}
 {landingFootprint?<small>Samples a 5 × 5 grid per heading. Heading 0° points along +X and 90° along +Y. Relief measures the highest and lowest samples. Center slope and steepest patch are estimates between samples. Verify aircraft attitude, approach and passenger exit in-game.</small>:wallYaw!==undefined?<small>Uses compiled BSP collision. Check the mounted model and player approach in the Level Editor, then test Use in Forerunner.</small>:subject?<small>Checks collision at the ground search start. Review the model base and approach in the Level Editor, then verify the Use prompt in-game.</small>:<small>Checks the compiled reference. Native ground-bound command points need a collision surface within ±0.5 world units, including facing points. BSP empty-space membership is separate. Rebuild after structural BSP edits; neither result proves hull clearance, ground contact, pathfinding or flight.</small>}
 {error&&<Notice>{error}</Notice>}
 {current?.route&&<>
  <h4>Flight leg results</h4>
  {current.route.issue?<Notice tone="info">{current.route.issue}</Notice>:current.route.legs.length>0
   ?<ul aria-label="Compiled BSP flight legs">{current.route.legs.map(leg=><li key={leg.action}>
    <strong>{leg.from===null?'Start':'Point '+leg.from} → Point {leg.to} · action {leg.action}</strong>
    {flightRadii&&leg.obstructedBsps&&<strong>{leg.obstructedBsps.length
     ?' — Clearance blocked in BSP '+leg.obstructedBsps.join(', ')+'. Move the route or raise the flight points.'
     :' — No surface touches the clearance volume.'}</strong>}
    {leg.crossing
     ?<span> — Surface crossing in BSP {leg.crossing.bsp} at {leg.crossing.point.map(n=>Number(n.toFixed(3))).join(', ')} ({Math.round(leg.crossing.fraction*100)}% along leg).</span>
     :<span> — {leg.sharedBsps.length?'No interior centerline crossing detected.':'No shared collision BSP for these endpoints.'}</span>}
    {onSelect&&<button type="button" onClick={()=>onSelect(leg.to)}>Edit destination point {leg.to}</button>}
   </li>)}</ul>
   :<p>Add a second go-to or choose a flight start to check the first leg.</p>}
  <small>Checks straight segments in native go-to action order. Clearance sweeps an upright ellipsoid along each leg. Check turns, scenery and recorded flight in game.</small>
 </>}
 {current&&survey&&<div aria-label="Landing footprint results">{survey.map(({heading,position,surfaces},index)=><div key={index}>
   <strong>Heading {heading}°</strong> <small>Center {position.map(value=>Number(value.toFixed(4))).join(" / ")}</small>
   {surfaces.length?<ul>{surfaces.map(row=><li key={row.bsp}>BSP {row.bsp} · Height range {row.relief.toFixed(3)} units · Estimated surface up.k {row.up.toFixed(4)} at center · Steepest sampled patch up.k {row.steepest.toFixed(4)}</li>)}</ul>:<p>No single BSP has ground below all 25 samples within 16 units.</p>}
  </div>)}<small>Compiled reference {current.outputSha256.slice(0,12)}.</small></div>}
 {wallYaw!==undefined&&current?.controlMount&&<div className="button-row">
   {current.controlMount.wall?<><small>Wall in BSP {current.controlMount.wall.bsp} · standing approach {current.controlMount.wall.approach.map(n=>Number(n.toFixed(3))).join(', ')}.</small>
    <button type="button" disabled={disabled||checking||!onWall} onClick={()=>{
      if(!disabled&&latest.current===review?.key&&current.controlMount?.wall)onWall?.(current.controlMount.wall.position);
    }}>Use wall position</button></>:<Notice>{current.controlMount.issue}</Notice>}
 </div>}
 {current&&onPatrolGround&&commandRoute&&findGround&&patrolGroundRepairs(points,current,manualBsp).map(repair=>
   <details key={repair.bsp}><summary>Ground patrol · adjust {repair.changed.length} {repair.changed.length===1?'point':'points'} in BSP {repair.bsp}</summary>
    <p>For walking routes only. This moves unsupported points just above the ground. Keep intentional flight heights unchanged by skipping this step.</p>
    <ul>{repair.changed.map(i=><li key={i}>Point {i} · Z {points[i][2].toFixed(3)} → {repair.points[i][2].toFixed(3)}</li>)}</ul>
    <button type="button" disabled={disabled||checking} onClick={()=>{
      if(disabled||checking||latest.current!==review?.key)return;
      generation.current++;setReview(null);onPatrolGround(repair.points,repair.changed[0]);
    }}>Apply to draft</button> Check the route again before accepting.
   </details>)}
 {wallYaw===undefined&&current&&!survey&&<>{headroom>0&&<small>Nearby surface and collision results describe the raised probe. Applying ground changes only the control's Z.</small>}<p>{common.length?'Common nearby-surface BSP: '+common.join(', '):'No single BSP has a nearby surface for every selected point.'}</p><ul aria-label="Native BSP point results">{current.points.map((row,index)=>{const surfaces=row.supports.filter(s=>manualBsp===undefined||s.bsp===manualBsp),inside=manualBsp===undefined?row.bsps.length>0:row.bsps.includes(manualBsp);return <li key={index}>{onSelect?<button type="button" onClick={()=>onSelect(index)}>Point {index}</button>:<strong>{headroom>0?"Raised ground probe":subject??("Point "+index)}</strong>} — {surfaces.length?surfaces.map(s=>'surface BSP '+s.bsp+' at Z '+Number(s.z.toFixed(5))).join('; '):'No collision surface within ±0.5'}; {inside?'inside collision space':'outside collision space'}{row.nearPartition?' · near partition plane':''}
 {current?.controlMount&&<div className="button-row">
  {current.controlMount.offset===null
   ?<small>{current.controlMount.issue}</small>
   :<><small>Upright model base offset {current.controlMount.offset.toFixed(4)} units.</small>
    <button type="button" disabled={disabled||checking||!onMountOffset} onClick={()=>{
     const measured=current.controlMount?.offset;
     if(measured!=null&&onMountOffset&&latest.current===review?.key)onMountOffset(measured);
    }}>Use model base offset</button></>}
 </div>}
 {groundDrop!==undefined&&modelBaseOffset!=null&&
  (row.ground??[]).filter(surface=>manualBsp===undefined||surface.bsp===manualBsp).map(surface=>{
   const seatedZ=surface.z+modelBaseOffset;
   const clearance=points[index][2]-seatedZ;
   return <div className="button-row" key={surface.bsp}>
    <small>BSP {surface.bsp} · {Math.abs(clearance)<.001?'Model base meets the surface':
      'Model base is '+Math.abs(clearance).toFixed(3)+' units '+(clearance>0?'above':'below')+' the surface'}.</small>
    <button type="button" disabled={disabled||checking||!onGround||Math.abs(seatedZ)>1e6} onClick={()=>{
     if(disabled||!onGround||latest.current!==review?.key)return;
     generation.current++;setReview(null);
     onGround(index,[points[index][0],points[index][1],seatedZ]);
    }}>Seat model on ground · BSP {surface.bsp} · origin Z {Number(seatedZ.toFixed(5))}</button>
   </div>;
  })}
 {groundDrop!==undefined&&<div className="button-row">{(row.ground??[]).filter(s=>manualBsp===undefined||s.bsp===manualBsp).map(surface=><button type="button" key={surface.bsp} disabled={disabled||checking||!onGround||Math.abs(surface.z+offset)>1e6} onClick={()=>{
   if(disabled||!onGround||latest.current!==review?.key)return;
   generation.current++;setReview(null);onGround(index,[points[index][0],points[index][1],surface.z+offset]);
  }}>Use ground for {subject?.toLowerCase()??("point "+index)} · BSP {surface.bsp} · Z {Number(surface.z.toFixed(5))}{offset!==0&&' → origin Z '+Number((surface.z+offset).toFixed(5))}</button>)}
  {!(row.ground??[]).some(s=>manualBsp===undefined||s.bsp===manualBsp)&&<small>No upward-facing ground below within {groundDrop} units{headroom?' of the raised probe':''}{manualBsp===undefined?'':' in selected BSP '+manualBsp}.</small>}</div>}
 </li>;})}</ul><small>Compiled reference {current.outputSha256.slice(0,12)}. Source changes require another review. Native compile/readback remains authoritative.</small></>}
 </div>;
}
