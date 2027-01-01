import {call} from '../api';
import {placeTransferredFight,planSquadTransfer,prepareSquadTransfer} from '../forgeClipboard';
import type {MapDocument} from '../mapDocuments';
import { CampaignDestination } from './CampaignDestination';
import {missionPlacesGroup,missionSpawnGroup,unassignedCampaignSpawns} from '../scenarioBindings';
import {type FightCopyEdits,customizeFightCopy,campaignPickups,fightAreas,combatStages,readCampaignFight,campaignSequenceIssue} from '../nativeLogic';
import {readKits} from '../kitAssets';
import {sameKitFolder} from '../viewportAssets';
import {reviewSquadPatrol,type BspWorkshopSource,type PatrolConflict} from '../bspWorkshop';
import {pointInsideForgeRoom,duplicateForgeNodes,removeForgeNodes} from '../forge';
import {nativeAiFacingDegrees} from '../nativeAiStart';
import { useEffect, useMemo, useId, useRef, useState } from 'react';
import AssetSourceBrowser from './AssetSourceBrowser';
import {attachAssetImport,prepareCampaignActor} from '../nativeAssetImport';
import {beginProjectMutation} from '../projectMutation';
import { useMapState } from '../mapSession';
import {backAndForthOrders,copyCampaignSpawner,plotCampaignPoint,campaignMccSearchReview,campaignCombatPoints,campaignFiringId,campaignTacticalModes,customizeCampaignCombat,campaignAiStates,campaignAiStateReady,campaignPatrolPoints,campaignPatrolId,campaignEncounterStarts,campaignStartId,scaleCampaignDifficulty} from '../nativeOperations';
import type { NativeEncounterAppend } from '../nativeOperations';
import type { OpenProject,Project,Vec3 } from '../types';
import { Notice, NumberField } from './ui';

// Standard actor-variant paths also present in the stock campaign cache.
export const stockEnemies=[
  ['Grunt · plasma pistol','characters/grunt/grunt minor plasma pistol'],
  ['Elite · plasma rifle','characters/elite/elite minor/elite minor plasma rifle'],
  ['Jackal · plasma pistol','characters/jackal/jackal minor plasma pistol'],
] as const;

const safeName = (name:string) => /^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(name);
const safeActor = (path:string) => path.length>0 && path.length<=240 && !path.startsWith('-') &&
  !path.toLowerCase().endsWith('.actor_variant') && !path.split(/[\\/]/).some(part=>!part||part==='.'||part==='..') &&
  /^[A-Za-z0-9_\\/ .-]+$/.test(path);

/** Fresh campaign source; recovered scenario edits keep their existing review UI. */
export function checkedEncounters(values:NativeEncounterAppend[]){
  if(values.length>16||values.reduce((sum,value)=>sum+(value.count??1),0)>128)
    throw Error('Choose up to 16 encounters and 128 starting locations.');
  if(values.some(value=>value.difficulty&&[value.difficulty.normal,value.difficulty.insane].some(count=>!Number.isInteger(count)||count<0||count>(value.count??1))))
    throw Error('Keep native difficulty counts between 0 and the number of authored starting positions. Add starts first, or lower the overrides before removing starts.');
  for(const value of values){
    campaignEncounterStarts(value);
    const s=value.spawner;
    if(s?.minimum&&(value.count??1)<s.minimum)throw Error('Lower the minimum before removing more starts.');
    if((s?.minimum||s?.respawnSeconds)&&(!value.startActive||value.difficulty))throw Error('Turn off random amounts and respawns before changing activation or difficulty.');
  }
  return values;
}

export function newEncounter(values:NativeEncounterAppend[],actor:string,position:Vec3,
  options:{name?:string;direct:boolean;active:boolean}){
  let index=values.length+1;
  const taken=(name:string)=>values.some(value=>value.name.toLowerCase()===name.toLowerCase());
  while(taken('gs_patrol_'+index))index++;
  const name=options.name??'gs_patrol_'+index;
  if(!safeName(name)||taken(name))throw Error('Choose a unique encounter name.');
  if(!safeActor(actor))throw Error('Choose a campaign actor.');
  const point={id:crypto.randomUUID(),position,facingRadians:0};
  const entry={name,actorPath:actor,position,startActive:options.active,count:1,spacing:.75,
    ...(options.direct?{starts:[point]}:{})};
  return {entry,point};
}

export function addEncounterStart(squad:NativeEncounterAppend,position:Vec3){
  const starts=campaignEncounterStarts(squad);
  if(starts.length>=32)throw Error('A squad can have up to 32 starts.');
  if(starts.some(start=>Math.hypot(...start.position.map((axis,i)=>axis-position[i]))<.1))
    throw Error('Choose a different spot for this start.');
  const added={id:crypto.randomUUID(),position,facingRadians:0};
  return {entry:{...squad,grid:undefined,starts:[...starts,added],count:starts.length+1},point:added};
}

function PatrolCheck({source,squad,placing,insert,select,selectStart,focusBrush}:{
  focusBrush?:(id:string)=>void;
  source:BspWorkshopSource;squad:NativeEncounterAppend;placing:boolean;
  insert?:(id:string|{beforeFirst:string})=>void;selectStart:(id:string)=>void;select?:(id:string)=>void;
}){
  const [width,setWidth]=useState('1'),[height,setHeight]=useState('1'),[drop,setDrop]=useState('0.25');
  const [checked,setChecked]=useState<{source:BspWorkshopSource;squad:NativeEncounterAppend;results:PatrolConflict[];error?:string}>();
  const report=checked?.source===source&&checked.squad===squad?checked:undefined;
  const patrol=campaignPatrolPoints(squad);
  const starts=campaignEncounterStarts(squad);
  useEffect(()=>setChecked(undefined),[source,squad,width,height,drop]);
  function check(){
    try{setChecked({source,squad,results:reviewSquadPatrol(source,squad,Number(width),Number(height),Number(drop))});}
    catch(e){setChecked({source,squad,results:[],error:e instanceof Error?e.message:String(e)});}
  }
  return <details className="campaign-path-check">
    <summary>Check route through rooms</summary>
    <div className="studio-fields">
      <label>Width<input type="number" step="any" value={width} onChange={e=>setWidth(e.target.value)}/></label>
      <label>Height<input type="number" step="any" value={height} onChange={e=>setHeight(e.target.value)}/></label>
      <label>Floor depth<input type="number" step="any" value={drop} onChange={e=>setDrop(e.target.value)}/></label>
    </div>
    <small>Checks each start to point 0 and the route in order, including side clearance, level turns and floor gaps. An approach waypoint changes the route for the whole squad. Test actual AI paths and random movement in play.</small>
    <button type="button" disabled={placing} onClick={check}>Check route</button>
    {report&&<div role="status">
      {report.results.some(hit=>hit.reason==='Open space below the route')&&
        <small>Move the route onto solid ground or extend the floor under the whole squad path.</small>}
      {report.error||(!report.results.length?'No conflicts found along the checked route.':report.results.map(hit=>
        <div key={(hit.startIndex===undefined?'point':'start')+hit.from}>
          <strong>{hit.startIndex===undefined?'Point '+hit.from:'Start '+hit.startIndex} → Point {hit.to}</strong> · {hit.reason} · {hit.part}, {Number(hit.distance.toFixed(3))} units from start
          <div className="button-row">
            {focusBrush&&hit.brushId&&<button type="button" disabled={placing}
              onClick={()=>focusBrush(hit.brushId!)}>Show blocker in Workshop</button>}
            {hit.part==='Turning clearance'?<button type="button" disabled={placing||!select||patrol[hit.to].visible===false}
              onClick={()=>select?.(patrol[hit.to].id)}>Select turn at point {hit.to}</button>:
            hit.startIndex!==undefined?<button type="button" disabled={placing||starts[hit.from].visible===false} onClick={()=>selectStart(starts[hit.from].id)}>Select start {hit.from}</button>:
            <button type="button" disabled={placing||patrol[hit.from].visible===false} onClick={()=>{
              select?.(patrol[hit.from].id);
            }}>Select point {hit.from}</button>}
            {insert&&<button type="button" disabled={placing||patrol.length>=32}
              onClick={()=>insert(hit.startIndex===undefined?patrol[hit.from].id:{beforeFirst:patrol[0].id})}>
              {hit.startIndex===undefined?'Insert waypoint on map':'Add approach on map'}</button>}
          </div>
        </div>))}
    </div>}
  </details>;
}

export default function CampaignEncounters({sources=[],documents=[],kitTarget,project,edit,onSelectStart,onPlaceStart,placing=false,onClearObjective,focusBrush}:{
  focusBrush?:(id:string)=>void;
  onClearObjective?:(name:string,escortTo?:string)=>void;
  sources?:readonly {id:string;title:string}[];documents?:readonly MapDocument[];
  kitTarget?:string|null; project:Project; edit:(next:Project,description:string)=>boolean|void;onSelectStart?:(id:string,frame?:boolean)=>void;
  onPlaceStart?:(place:(position:Vec3)=>boolean,repeatHint?:string)=>void; placing?:boolean;
}) {
  const doc=project.quickForge;
  const entries=doc?.campaignEncounters??[];
  const [viewportSelection]=useMapState<string[]>(project.id,'forge.selection',[]);
  const [firingId,setFiringId]=useMapState(project.id,'campaign-firing','');
  const [tacticalMode,setTacticalMode]=useMapState<import('../nativeOperations').CampaignTacticalMode>(project.id,'campaign-tactical-mode','attacking');
  const [patrolId,setPatrolId]=useMapState(project.id,'campaign-patrol','');
  const [startId,setStartId]=useMapState(project.id,'campaign-start','');
  const [selected,setSelected]=useMapState<string>(project.id,'campaign-encounter','');
  const [normalFactor,setNormalFactor]=useState('1'),[insaneFactor,setInsaneFactor]=useState('1'),[scaleScope,setScaleScope]=useState('all');
  const [name,setName]=useState('gs_patrol_1'),[actor,setActor]=useState(''),[error,setError]=useState('');
  const choices=useId();
  const [actorSource,setActorSource]=useState<OpenProject|null>(null),[sourceTag,setSourceTag]=useState(''),[sourceQuery,setSourceQuery]=useState(''),[importing,setImporting]=useState(false);
  const latest=useRef(project);latest.current=project;
  const sourceRef=useRef(actorSource);sourceRef.current=actorSource;
  const scope=useRef({id:project.id,active:true});
  useEffect(()=>{const life={id:project.id,active:true};scope.current=life;setActorSource(null);setSourceTag('');setImporting(false);setNormalFactor('1');setInsaneFactor('1');setScaleScope('all');return()=>{life.active=false;};},[project.id]);
  const candidates=(actorSource?.inspection?.tags??[]).filter(tag=>tag.class==='actv');
  const matches=candidates.filter(tag=>tag.path.toLowerCase().includes(sourceQuery.toLowerCase()));
  async function includeActor(){
    if(importing||!actorSource||!sourceTag)return;
    const input=latest.current,origin=actorSource,life=scope.current,release=beginProjectMutation(input.id);
    let saveFailure:Error|undefined;
    setImporting(true);setError('');
    try{
      const binding=await prepareCampaignActor(input,origin,Number(sourceTag)),current=latest.current;
      if(!life.active||scope.current!==life||current.id!==input.id||current.quickForge!==input.quickForge||sourceRef.current!==origin)
        throw Error('The campaign or actor source changed during inclusion. No old actor was applied; prepared tags remain available for retry.');
      if(edit(attachAssetImport(current,binding),'Include campaign actor source')===false)
        throw Error('Return to the editing window to include this actor.');
      setActor(binding.nativePath);
    }catch(problem){
      saveFailure=Error('Save stopped because the actor could not be included. Check the actor source and try again.');
      if(life.active&&scope.current===life)setError(String(problem));
    }finally{release(saveFailure);if(life.active&&scope.current===life)setImporting(false);}
  }
  const entry=entries.find(value=>value.name===selected)??entries[0];
  let scaling:ReturnType<typeof scaleCampaignDifficulty>|undefined,scalingIssue='';
  if(entries.length)try{scaling=scaleCampaignDifficulty(entries,normalFactor.trim()?Number(normalFactor):NaN,insaneFactor.trim()?Number(insaneFactor):NaN,scaleScope==='selected'?entry?.name:undefined);}catch(problem){scalingIssue=String(problem);}
  useEffect(()=>{const id=viewportSelection[0];if(!id)return;for(const e of entries){for(const p of campaignCombatPoints(e))if(campaignFiringId(e.name,p.id)===id){setSelected(e.name);setFiringId(p.id);return;}for(const p of campaignPatrolPoints(e))if(campaignPatrolId(e.name,p.id)===id){setSelected(e.name);setPatrolId(p.id);return;}for(const p of campaignEncounterStarts(e))if(campaignStartId(e.name,p.id)===id){setSelected(e.name);setStartId(p.id);return;}}},[viewportSelection[0],project.id]);
  const points=entry?campaignEncounterStarts(entry):[],point=points.find(point=>point.id===startId)??points[0];
  const patrol=entry?campaignPatrolPoints(entry):[],waypoint=patrol.find(p=>p.id===patrolId)??patrol[0];
  const firing=entry?campaignCombatPoints(entry):[],firePoint=firing.find(p=>p.id===firingId)??firing[0];
  const mccSearch=entry?.combat?campaignMccSearchReview(entry.combat):undefined;
  const [catalog,setCatalog]=useState<{scope:string;actors:string[];weapons:string[];equipment?:string[];message:string}>();
  const kitScope=JSON.stringify([project.id,kitTarget]);
  const kit=catalog?.scope===kitScope?catalog:undefined;
  async function loadRoster(){
    if(!kitTarget)return;
    setUseKit(false);
    const empty={scope:kitScope,actors:[],weapons:[]};
    setCatalog({...empty,message:'Reading tags…'});
    try{
      const listing=(await readKits(project.id,kitTarget)).find(([root])=>sameKitFolder(kitTarget,root))?.[1];
      if(!listing)throw Error('Save the build tags folder in Build & playtest, then try again.');
      const actors:string[]=[],weapons:string[]=[],equipment:string[]=[];
      for(const [id,file] of listing.tags){
        if(id==='eqip'&&/\.equipment$/i.test(file)){equipment.push(file.slice(0,-10));continue;}
        if(id!=='actv'&&id!=='weap')continue;
        const path=file.replace(/\.(actor_variant|weapon)$/i,'');
        if(file!==path&&safeActor(path))(id==='actv'?actors:weapons).push(path);
      }
      setCatalog({scope:kitScope,actors,weapons,equipment,message:actors.length+' enemies · '+weapons.length+' weapons'+(listing.truncated||listing.skipped?' · Some tags skipped':'')});
    }catch(error){setCatalog({...empty,message:String(error)});}
  }
  const actors=[...new Set([...(kit?.actors??[]),...(project.nativeAssetImports??[]).filter(binding=>binding.tagClass==='actv').map(binding=>binding.nativePath),...entries.map(value=>value.actorPath)])];
  const total=entries.reduce((sum,value)=>sum+(value.count??1),0);
  const commit=(values:NativeEncounterAppend[],label:string,input=project)=>{
    const source=input.quickForge;
    if(!source||source.gameMode!=='campaign')return false;
    const conflict=campaignSequenceIssue(source.logic?.rules??[],values);
    if(conflict){setError(conflict);return false;}
    try{checkedEncounters(values);}catch(problem){setError(String(problem));return false;}
    if(edit({...input,quickForge:{...source,campaignEncounters:values.length?values:undefined}},label)===false){
      setError('The map could not accept this edit. Check editing access and try again.');return false;
    }
    setError('');return true;
  };
  const canAdd=!importing&&safeName(name)&&safeActor(actor)&&entries.length<16&&total<128&&
    !entries.some(value=>value.name.toLowerCase()===name.toLowerCase());
  function addEncounter(position:Vec3, direct:boolean){
    const input=latest.current, values=input.quickForge?.campaignEncounters??[];
    if(!scope.current.active)return false;
    let result;
    try{result=newEncounter(values,actor,position,{name,direct,active:false});}
    catch(problem){setError(String(problem));return false;}
    const {entry,point}=result;
    if(!commit([...values,entry],'Add campaign encounter source',input))return false;
    setSelected(name);
    if(direct){setStartId(point.id);onSelectStart?.(campaignStartId(name,point.id),false);}
    let index=values.length+2;
    while(values.some(value=>value.name==='gs_patrol_'+index)||name==='gs_patrol_'+index)index++;
    setName('gs_patrol_'+index);return true;
  }
  function placeAnotherStart(position:Vec3){
    const input=latest.current, values=input.quickForge?.campaignEncounters??[];
    const squad=values.find(value=>value.name===entry?.name);
    if(!scope.current.active||!squad){setError('Select an encounter to add a start.');return false;}
    let result;
    try{result=addEncounterStart(squad,position);}catch(problem){setError(String(problem));return false;}
    const {entry:next,point:added}=result;
    if(!commit(values.map(value=>value===squad?next:value),'Place campaign AI start',input))return false;
    setStartId(added.id);onSelectStart?.(campaignStartId(squad.name,added.id),false);return true;
  }
  const update=(patch:Partial<NativeEncounterAppend>)=>{
    if(entry)commit(entries.map(value=>value.name===entry.name?{...value,...patch}:value),'Edit campaign encounter source');
  };
  function updatePoint(patch:Partial<import('../nativeOperations').NativeEncounterStart>){if(entry&&point)update({starts:points.map(value=>value.id===point.id?{...value,...patch}:value)});}
  function changeStart(remove=false){
    if(!entry||!point||!doc)return;try{const id=campaignStartId(entry.name,point.id);
      if(remove)commit(removeForgeNodes(doc,[id]).campaignEncounters??[],'Remove campaign starting location');
      else {const next=duplicateForgeNodes(doc,[id]);commit(next.document.campaignEncounters??[],'Duplicate campaign starting location');setStartId(next.ids[0]?.slice(('campaign:'+entry.name+':').length)??'');}
    }catch(problem){setError(String(problem));}
  }
  const activeSquad=useRef(entry?.name);
  activeSquad.current=entry?.name;
  function drawPoints(kind:'patrol'|'firing',after?:string|{beforeFirst:string}){
    if(!entry||!onPlaceStart)return;
    const life=scope.current, squadName=entry.name, group=firePoint?.group??'a';
    let cursor=after;
    const label=after?'waypoints along this section':kind==='patrol'?'patrol points':'firing positions in group '+group.toUpperCase();
    setError('');
    onPlaceStart(position=>{
      const input=latest.current,source=input.quickForge;
      if(!life.active||scope.current!==life||input.id!==life.id||!source||source.native||source.gameMode!=='campaign')return false;
      const values=source.campaignEncounters??[],squad=values.find(e=>e.name===squadName);
      if(!squad||activeSquad.current!==squadName){setError('The squad changed. Finish placement and choose the squad again.');return false;}
      try{
        if(!pointInsideForgeRoom(source,[position[0],position[1],position[2]+.05]))
          throw Error('Pick a floor with open space above it.');
        const id=crypto.randomUUID();
        const changed=plotCampaignPoint(squad,kind,position,group,id,cursor);
        if(!commit(values.map(e=>e===squad?changed:e),'Place campaign '+(kind==='patrol'?'patrol point':'firing position'),input))return false;
        if(cursor!==undefined)cursor=id;
        if(kind==='patrol')setPatrolId(id);else setFiringId(id);
        onSelectStart?.((kind==='patrol'?campaignPatrolId:campaignFiringId)(squadName,id),false);
        return true;
      }catch(e){setError(e instanceof Error?e.message:String(e));return false;}
    },squadName+' · Click the floor to add '+label+'. Esc finishes.');
  }
  function updatePatrol(patch:Partial<import('../nativeOperations').NativePatrolPoint>){if(waypoint)update({patrol:{points:patrol.map(p=>p.id===waypoint.id?{...p,...patch}:p)}});}
  function mutatePatrol(remove=false){if(!entry||!waypoint||!doc)return;try{const id=campaignPatrolId(entry.name,waypoint.id);if(remove)commit(removeForgeNodes(doc,[id]).campaignEncounters??[],'Remove native patrol point');else{const result=duplicateForgeNodes(doc,[id]);commit(result.document.campaignEncounters??[],'Duplicate native patrol point');setPatrolId(result.ids[0]?.slice(('campaignPatrol:'+entry.name+':').length)??'');}}catch(problem){setError(String(problem));}}
  function updateFiring(patch:Partial<import('../nativeOperations').NativeFiringPoint>){if(entry?.combat&&firePoint)update({combat:{...entry.combat,points:firing.map(p=>p.id===firePoint.id?{...p,...patch}:p)}});}
  function mutateFiring(remove=false){if(!entry||!firePoint||!doc)return;try{const id=campaignFiringId(entry.name,firePoint.id);if(remove)commit(removeForgeNodes(doc,[id]).campaignEncounters??[],'Remove firing position');else{const next=duplicateForgeNodes(doc,[id]);commit(next.document.campaignEncounters??[],'Duplicate firing position');setFiringId(next.ids[0]?.slice(('campaignFiring:'+entry.name+':').length)??'');}}catch(problem){setError(String(problem));}}
  const tacticalLabel=(mode:string)=>mode.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());
  const routeLabel=(state:string)=>state.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
  function openGroup(row:NativeEncounterAppend){
    const first=campaignEncounterStarts(row)[0];
    setSelected(row.name);setStartId(first.id);
    if(onPlaceStart)onSelectStart?.(campaignStartId(row.name,first.id),false);
  }
  const [copyTurn,setCopyTurn]=useState('0');
  const [origin,setOrigin]=useState<Pick<Project,'id'|'title'|'quickForge'|'nativeAssetImports'>>();
  const [originName,setOriginName]=useState('');
  const [escortArea,setEscortArea]=useState('');
  const [fightId,setFightId]=useState('');
  const [tagLinks,setTagLinks]=useState(new Map<string,string>());
  const [pickupLinks,setPickupLinks]=useState(new Map<string,string>());
  const [areaLinks,setAreaLinks]=useState(new Map<string,string>());
  const fights=useMemo(()=>origin?.quickForge?.logic?.manualSource==null?
    origin?.quickForge?.logic?.rules.filter(rule=>readCampaignFight(rule))??[]:[],[origin]);
  const [stages,setStages]=useState<{from:number;through:number}>();
  const [copyEdits,setCopyEdits]=useState<FightCopyEdits>({});
  const [startOverride,setStartOverride]=useState<string>();
  const sourceStages=useMemo(()=>{
    const rule=fights.find(r=>r.id===fightId);
    const fight=rule&&readCampaignFight(rule);
    return fight?combatStages(fight):[];
  },[fights,fightId]);
  function selectStages(range?:typeof stages){
    setStages(range);setCopyEdits({});setStartOverride(undefined);setAreaLinks(new Map());setPickupLinks(new Map());
    setTagLinks(new Map());setUseKit(false);setError('');
  }
  const [allTypes,setAllTypes]=useState(true);
  const [useKit,setUseKit]=useState(false);
  const [sourceFilter,setSourceFilter]=useState('');
  const [choosing,setChoosing]=useState(false);
  const sourceChoices=useMemo(()=>{
    if(!choosing)return [];
    const rows=new Map(sources.filter(row=>row.id!==project.id).map(row=>[row.id,row.title]));
    for(const d of documents){
      const open=d.history.current;
      if(open&&open.id!==project.id&&open.quickForge?.gameMode==='campaign')rows.set(open.id,open.title);
    }
    return [...rows].filter(([,title])=>title.toLowerCase().includes(sourceFilter.trim().toLowerCase()));
  },[choosing,sources,documents,sourceFilter,project.id]);
  useEffect(()=>{setOrigin(undefined);setOriginName('');setUseKit(false);},[project.id]);
  async function loadSquads(id:string){
    if(importing||placing)return;
    setOrigin(undefined);setOriginName('');setFightId('');selectStages();
    if(!id)return;
    const life=scope.current;
    setImporting(true);
    try{
      const open=documents.find(d=>d.id===id)?.history.current??(await call<OpenProject>('open_project',{id})).project;
      if(!life.active||life!==scope.current)return;
      const first=open.quickForge?.campaignEncounters?.[0];
      if(open.id!==id||open.quickForge?.native||open.quickForge?.gameMode!=='campaign'||!first)
        throw Error('Choose a QuickForge campaign with an authored squad. For compiled maps, use Choose an enemy from a map.');
      setOrigin({id:open.id,title:open.title,quickForge:open.quickForge,nativeAssetImports:open.nativeAssetImports});
      setOriginName(first.name);
    }catch(e){if(life.active)setError(String(e));}
    finally{if(life.active)setImporting(false);}
  }
  const overview=useMemo(()=>{
    if(!origin||!originName)return;
    try{return {plan:planSquadTransfer(origin,originName,allTypes,fightId||undefined,pickupLinks,{links:tagLinks,kit,stages,nativeAssetImports:project.nativeAssetImports})};}
    catch(e){return {issue:String(e)};}
  },[origin,originName,allTypes,fightId,pickupLinks,tagLinks,kit,stages,project.nativeAssetImports]);
  const transferPlan=overview?.plan;
  const selectedFight=transferPlan?.fight;
  const copyIssue=useMemo(()=>{
    if(selectedFight)try{customizeFightCopy(selectedFight,copyEdits);}catch(e){return String(e);}
    return '';
  },[selectedFight,copyEdits]);
  const rewards=selectedFight?.rewards?.flat()??[];
  const pickups=rewards.length&&doc?campaignPickups(doc):[];
  const options=overview?.plan?.rewardOptions;
  const needsPickup=rewards.some(id=>pickupLinks.get(id)?!pickups.some(p=>p.id===pickupLinks.get(id)):!!options?.get(id)?.issue);
  async function transferSquad(){
    if(!origin||!onPlaceStart||importing||placing||needsPickup||copyIssue)return;
    const input=latest.current,life=scope.current,angle=copyTurn.trim()?Number(copyTurn):NaN;
    if(!Number.isFinite(angle)||Math.abs(angle)>360){setError('Choose a turn between −360° and 360°.');return;}
    const release=beginProjectMutation(input.id);
    setImporting(true);setError('');
    try{
      const prepared=await prepareSquadTransfer(input,origin,originName,allTypes,useKit,undefined,fightId||undefined,pickupLinks,{links:tagLinks,kit,stages});
      const {bindings,members}=prepared;
      if(!life.active||scope.current!==life)return;
      const unchanged=()=>latest.current.quickForge===input.quickForge&&latest.current.nativeAssetImports===input.nativeAssetImports;
      if(!unchanged())throw Error('The destination changed. Choose Place squad again.');
      onPlaceStart(position=>{
        if(!life.active||scope.current!==life)return false;
        try{
          if(!unchanged())throw Error('The map changed. Press Esc and choose Place squad again.');
          const target=latest.current,source=target.quickForge!,existing=source.campaignEncounters??[];
          if(prepared.fight){
            const imported=placeTransferredFight(target,origin,prepared,position,angle,areaLinks,pickupLinks,startOverride,copyEdits);
            checkedEncounters(imported.project.quickForge.campaignEncounters??[]);
            if(edit(imported.project,'Import campaign fight')===false)throw Error('Check editing access and try again.');
            setError('');openGroup(imported.first);return true;
          }
          const copies=copyCampaignSpawner(existing,originName,position,angle,allTypes,p=>pointInsideForgeRoom(source,p),members);
          if(!commit([...existing,...copies],'Import squad from campaign',bindings.reduce(attachAssetImport,target)))return false;
          openGroup(copies[members.findIndex(m=>m.name===originName)]);
          return true;
        }catch(e){setError(String(e));return false;}
      });
    }catch(e){if(life.active)setError(String(e));}
    finally{release();if(life.active)setImporting(false);}
  }
  function placeSpawnerCopy(allTypes:boolean){
    if(!onPlaceStart||!entry)return;
    const life=scope.current,selectedName=entry.name,angle=copyTurn.trim()?Number(copyTurn):NaN;
    const selectedIndex=allTypes?members.indexOf(entry):0;
    const snapshot=JSON.stringify(allTypes?members:[entry]);
    setError('');
    onPlaceStart(position=>{
      const input=latest.current,source=input.quickForge;
      if(scope.current!==life||!life.active||input.id!==life.id||!source||source.native||source.gameMode!=='campaign')return false;
      try{
        const current=source.campaignEncounters??[],base=current.find(e=>e.name===selectedName);
        const selected=current.filter(e=>e===base||(allTypes&&base?.spawner&&e.spawner?.group===base.spawner.group));
        if(JSON.stringify(selected)!==snapshot)throw Error('The squad changed. Cancel placement and select it again.');
        const copies=copyCampaignSpawner(current,selectedName,position,angle,allTypes,p=>pointInsideForgeRoom(source,p));
        if(!commit([...current,...copies],'Copy campaign spawner',input))return false;
        openGroup(copies[selectedIndex]);
        return true;
      }catch(e){setError(e instanceof Error?e.message:String(e));return false;}
    });
  }
  function resizeGroup(row:NativeEncounterAppend,size:number,addType=false){
    if(!doc)return;
    try{
      const old=campaignEncounterStarts(row),target=Math.round(size);
      if(!addType&&old.slice(target).some(p=>p.locked))throw Error('Unlock the starts you want to remove first.');
      const occupied=entries.flatMap(campaignEncounterStarts);
      const starts=addType?[]:old.slice(0,target);
      const [x,y,z]=old[0].position;
      for(let ring=1;starts.length<target&&ring<=12;ring++){
        for(let a=-ring;a<=ring&&starts.length<target;a++)for(let b=-ring;b<=ring&&starts.length<target;b++){
          if(Math.max(Math.abs(a),Math.abs(b))!==ring)continue;
          const position:Vec3=[x+a*.75,y+b*.75,z];
          if(!pointInsideForgeRoom(doc,[position[0],position[1],z+.1])||occupied.some(p=>Math.hypot(p.position[0]-position[0],p.position[1]-position[1],p.position[2]-z)<.5))continue;
          const next={id:crypto.randomUUID(),position,facingRadians:old[0].facingRadians};
          starts.push(next);occupied.push(next);
        }
      }
      if(starts.length!==target)throw Error('No room near the first start. Move it into an open area or place starts individually.');
      const group=row.spawner?.group??crypto.randomUUID();
      const base={...row,spawner:{...row.spawner,group}};
      if(addType){
        const enemy=stockEnemies.find(([,path])=>!entries.some(e=>(e===row||e.spawner?.group===group)&&e.actorPath===path))??stockEnemies[0];
        const squad={...newEncounter(entries,enemy[1],starts[0].position,{direct:true,active:row.startActive}).entry,starts,team:row.team,spawner:{group}};
        if(commit([...entries.map(e=>e===row?base:e),squad],'Add enemy type to AI spawner'))openGroup(squad);
      }else{
        const squad={...base,starts,count:target,grid:undefined};
        if(commit(entries.map(e=>e===row?squad:e),'Resize AI squad'))openGroup(squad);
      }
    }catch(e){setError(String(e));}
  }
  const weapons=[...new Set(['weapons/plasma pistol/plasma pistol','weapons/plasma rifle/plasma rifle','weapons/needler/needler','weapons/pistol/pistol','weapons/assault rifle/assault rifle','weapons/shotgun/shotgun',...(project.nativeAssetImports??[]).filter(b=>b.tagClass==='weap').map(b=>b.nativePath),...(kit?.weapons??[]),...(doc?.placements??[]).filter(p=>p.tagClass==='weap').map(p=>p.tagPath)])];
  const spawn=entry?.spawner;
  const members=entry?entries.filter(e=>e===entry||spawn&&e.spawner?.group===spawn.group):[];
  function changeSpawn(patch:Partial<NonNullable<NativeEncounterAppend['spawner']>>){
    update({spawner:{...spawn,group:spawn?.group??crypto.randomUUID(),...patch}});
  }
  const nameOf=(path:string)=>stockEnemies.find(([,p])=>p===path)?.[0]??path.split(/[\\/]/).pop();
  const scripted=!!(spawn?.minimum||spawn?.respawnSeconds);
  const unassigned=onClearObjective?unassignedCampaignSpawns(doc,project.studio?.missions??[]):[];
  const awaiting=!!entry&&unassigned.includes(entry);
  const missionTransfer=entry&&(entry.startActive||scripted)&&missionPlacesGroup(project.studio?.missions??[],entry.name)&&
    <div className="studio-wide">
      <small>The mission already calls for {entry.name}. This turns off map-start spawning{scripted?' and removes random amounts and respawning for this group':''}. Undo restores the previous settings.</small>
      <button type="button" disabled={placing||importing} onClick={()=>{
        if(entries.filter(row=>row.name.toLowerCase()===entry.name.toLowerCase()).length!==1){
          setError('Give this group a unique name before changing who starts it.');return;
        }
        commit(entries.map(row=>row===entry?missionSpawnGroup(row):row),'Let the mission spawn '+entry.name);
      }}>Let the mission spawn this group</button>
    </div>;
  const spawner=entry&&<section className="forge-spawner" aria-label="AI spawner settings" key={entry.name}>
    <strong>AI spawner · {members.reduce((n,e)=>n+(e.count??1),0)} starts</strong>
    {members.length>1&&<label>Squad group<select aria-label="Squad group" value={entry.name} onChange={e=>openGroup(members.find(m=>m.name===e.target.value)!)}>
      {members.map((m,i)=><option key={m.name} value={m.name}>{i+1} · {m.count??1} × {nameOf(m.actorPath)}</option>)}
    </select></label>}
    {kitTarget&&<div><button type="button" onClick={loadRoster} disabled={kit?.message==='Reading tags…'}>{kit?'Refresh kit':'Load kit enemies & weapons'}</button> <small role="status">{kit?.message}</small></div>}
    {onPlaceStart&&<><label><input type="checkbox" disabled={scripted} checked={entry.startActive}
      onChange={event=>update({startActive:event.target.checked})}/>Create actors when the map starts</label>
    {scripted?<small>Turn off random amount and respawn to control the start.</small>
      :!entry.startActive&&<small>Start this group in Properties → Logic / Events or Mission Director.</small>}</>}
    <label>Enemy type<select aria-label="Enemy type" value={entry.actorPath} onChange={e=>update({actorPath:e.target.value})}>
      {[...new Set([...stockEnemies.map(([,path])=>path),...actors])].map(path=><option key={path} value={path} title={path}>{nameOf(path)}</option>)}
    </select></label>
    <div className="studio-fields">
      {(onPlaceStart||entry.starts)&&<label>{spawn?.minimum?'Maximum':'Amount'}<NumberField label="Squad amount" min={Math.max(1,spawn?.minimum??1,entry.difficulty?.normal??1,entry.difficulty?.insane??1)} max={Math.min(32,128-total+points.length)} step={1} value={points.length} onCommit={n=>resizeGroup(entry,n)}/></label>}
      {spawn?.minimum&&<label>Minimum<NumberField label="Minimum enemies" min={1} max={points.length} value={spawn.minimum} step={1} onCommit={n=>changeSpawn({minimum:Math.round(n)})}/></label>}
      <label><input type="checkbox" checked={!!spawn?.minimum} disabled={!entry.startActive||!!entry.difficulty} onChange={e=>changeSpawn({minimum:e.target.checked?1:undefined})}/>Random amount</label>
    </div>
    <label>Faction<select aria-label="Squad faction" value={entry.team??''} onChange={e=>update({team:(e.target.value||undefined) as NativeEncounterAppend['team']})}>
      <option value="">Character default</option>
      <option value="player">Player</option>
      <option value="human">UNSC</option>
      <option value="covenant">Covenant</option>
      <option value="flood">Flood</option>
      <option value="sentinel">Sentinels</option>
    </select></label>
    <label>Spawns with<select aria-label="Spawn weapon" value={spawn?.weapon??''} onChange={e=>changeSpawn({weapon:e.target.value||undefined})}>
      <option value="">Enemy default</option>
      {[...new Set([...weapons,...(spawn?.weapon?[spawn.weapon]:[])])].map(w=><option key={w} value={w} title={w}>{nameOf(w)}</option>)}
    </select></label>
    <div className="studio-fields">
      <label><input type="checkbox" checked={!!spawn?.health} onChange={e=>changeSpawn({health:e.target.checked?100:undefined})}/>Custom health</label>
      {spawn?.health&&<label>Body health<NumberField label="Spawn health" min={1} max={10000} step={1} value={spawn.health} onCommit={health=>changeSpawn({health})}/></label>}
      <label><input type="checkbox" checked={!!spawn?.respawnSeconds} disabled={!entry.startActive||!!entry.difficulty} onChange={e=>changeSpawn({respawnSeconds:e.target.checked?30:undefined})}/>Respawn</label>
      {spawn?.respawnSeconds&&<label>Delay (seconds)<NumberField label="Respawn time" value={spawn.respawnSeconds} min={1} max={3600} step={1} onCommit={n=>changeSpawn({respawnSeconds:Math.round(n)})}/></label>}
    </div>
    {(!entry.startActive||entry.difficulty)&&<p className="studio-hint">Enable map start and clear difficulty overrides to use random amounts or respawning.</p>}
    {spawn?.respawnSeconds&&<small>The timer starts when this group is defeated.</small>}
    <button type="button" disabled={placing||entries.length>=16||total>=128} onClick={()=>resizeGroup(entry,1,true)}>Add enemy type to squad</button>
    {onPlaceStart&&<details>
      <summary>Copy squad to another location</summary>
      <small>Click the floor for the selected type’s first start. Other starts, patrols and firing positions move with it. Mission events stay with the original.</small>
      <label>Turn copy (degrees)<input type="number" min={-360} max={360} value={copyTurn} disabled={placing}
        onChange={e=>setCopyTurn(e.target.value)}/></label>
      <div className="button-row">
        <button type="button" disabled={placing||importing} onClick={()=>placeSpawnerCopy(true)}>Place squad copy</button>
        {members.length>1&&<button type="button" disabled={placing||importing} onClick={()=>placeSpawnerCopy(false)}>Copy selected type only</button>}
      </div>
    </details>}
    <small>Each type has its own starts. Move markers to open floor. Use a weapon the enemy can carry.</small>
    {onPlaceStart&&error&&<Notice>{error}</Notice>}
  </section>;
  const contents=<>
    {onPlaceStart&&<strong>AI encounters · {entries.length} squads · {total} starts</strong>}
    {!doc||doc.gameMode!=='campaign'?<p className="studio-hint">
      In Level Editor → Map properties, choose Campaign / scripted solo. Recovered scenario encounters
      keep their separate AI &amp; scenario native review workflow.
    </p>:<>
      {onPlaceStart&&spawner}
      {onPlaceStart&&missionTransfer}
      {unassigned.length>0&&<div className="analysis-actions">
        <small>No automatic spawn</small>
        {unassigned.map(row=><button type="button" key={row.name} aria-pressed={row===entry}
          onClick={()=>setSelected(row.name)}>{row.name}</button>)}
      </div>}
      {!onPlaceStart&&<p className="studio-hint">Import an actor or enter its tag path without the extension. These groups do not start waves or sync across players.</p>}
      {onPlaceStart&&<details onToggle={e=>setChoosing(e.currentTarget.open)}>
        <summary>Bring a squad or fight from another campaign</summary>
        {importing&&<small role="status">Preparing source…</small>}
        {choosing&&<fieldset disabled={placing||importing} className="studio-fields">
          <label>Find a project<input type="search" value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}/></label>
          <label>Source campaign<select value={origin?.id??''} onChange={e=>void loadSquads(e.target.value)}>
            <option value="">Choose a project</option>
            {origin&&!sourceChoices.some(([id])=>id===origin.id)&&<option value={origin.id}>{origin.title}</option>}
            {sourceChoices.map(([id,title])=><option key={id} value={id}>{title}</option>)}
          </select></label>
          {origin&&<>
            {!!fights.length&&<label>What to bring<select value={fightId} onChange={e=>{setFightId(e.target.value);selectStages();}}>
              <option value="">Squad only</option>
              {fights.map(rule=><option key={rule.id} value={rule.id}>Fight · {rule.name}</option>)}
            </select></label>}
            {sourceStages.length>1&&<div className="studio-fields">
              <label>First stage<select value={stages?.from??0} onChange={e=>{
                const from=Number(e.target.value);selectStages({from,through:Math.max(from,stages?.through??sourceStages.length-1)});
              }}>
                {sourceStages.map((s,i)=><option key={i} value={i}>{i+1} · {s.objective}</option>)}
              </select></label>
              <label>Last stage<select value={stages?.through??sourceStages.length-1} onChange={e=>selectStages({from:stages?.from??0,through:Number(e.target.value)})}>
                {sourceStages.map((s,i)=><option key={i} value={i} disabled={i<(stages?.from??0)}>{i+1} · {s.objective}</option>)}
              </select></label>
            </div>}
            {selectedFight&&<>
              <small>{combatStages(selectedFight).map((s,i)=>copyEdits.objectives?.[i]??s.objective).join(' → ')} · {copyEdits.finish?copyEdits.nextLevel?'Continue to '+copyEdits.nextLevel:'Finish mission':'Save checkpoint'}</small>
              <details>
                <summary>Objectives, time limits &amp; ending</summary>
                <small>These changes apply to the copy. Leave the time blank for no limit. A missed deadline retries the fight.</small>
                {combatStages(selectedFight).map((stage,i)=>{
                  const stop=selectedFight.travel?.[i-1];
                  return <div key={i}>
                    {stop&&<label>Directions before fight {i+1}<input maxLength={254}
                      value={copyEdits.directions?.[i-1]??stop.objective}
                      onChange={e=>setCopyEdits({...copyEdits,directions:{...copyEdits.directions,[i-1]:e.target.value}})}/></label>}
                    <label>Fight {i+1} objective<input maxLength={254} value={copyEdits.objectives?.[i]??stage.objective}
                      onChange={e=>setCopyEdits({...copyEdits,objectives:{...copyEdits.objectives,[i]:e.target.value}})}/></label>
                    <label>Fight {i+1} time limit (seconds)<input type="number" min={1} max={1092} placeholder="No limit"
                      value={copyEdits.deadlines?.[i]??selectedFight.retrySeconds?.[i]??''}
                      onChange={e=>setCopyEdits({...copyEdits,deadlines:{...copyEdits.deadlines,[i]:e.target.value}})}/></label>
                  </div>;
                })}
                {selectedFight.destinationId&&<label>Final directions<input maxLength={254}
                  value={copyEdits.destination??selectedFight.destinationObjective??''}
                  onChange={e=>setCopyEdits({...copyEdits,destination:e.target.value})}/></label>}
                <label>After the fight<select value={copyEdits.finish?'finish':'save'}
                  onChange={e=>setCopyEdits({...copyEdits,finish:e.target.value==='finish',nextLevel:undefined})}>
                  <option value="save">Save a checkpoint and continue</option>
                  <option value="finish">Finish mission</option>
                </select></label>
                {copyEdits.finish&&<CampaignDestination version={doc.runtimeId==='mccSteam'?13:609} mapName={doc.name} optional
                  label="Next campaign map" value={copyEdits.nextLevel??''} choose={name=>setCopyEdits(prev=>({...prev,nextLevel:name||undefined}))}/>}
                <button type="button" onClick={()=>setCopyEdits({})}>Reset objectives, times and ending</button>
              </details>
              {copyIssue&&<Notice>{copyIssue}</Notice>}
              <label>Start fight<select value={startOverride===undefined?'copy':startOverride} onChange={e=>setStartOverride(e.target.value==='copy'?undefined:e.target.value)}>
                {selectedFight.triggerId&&<option value="copy">Copy entrance · {origin.quickForge?.logic?.triggers.find(t=>t.id===selectedFight.triggerId)?.name??'Missing area'}</option>}
                <option value={selectedFight.triggerId?'':'copy'}>One second into the mission</option>
                {doc.logic?.triggers.map(t=><option key={t.id} value={t.id}>Enter {t.name}</option>)}
              </select></label>
              {rewards.map(id=><label key={id}>Reward · {origin.quickForge?.placements.find(p=>p.id===id)?.name??'Missing pickup'}
                <select value={pickupLinks.get(id)??''} onChange={e=>{setPickupLinks(new Map(pickupLinks).set(id,e.target.value));setUseKit(false);setError('');}}>
                  <option value="">{options?.get(id)?.issue?options.get(id)?.issue:options?.get(id)?.kitPath?'Copy with formation · use kit tag':'Copy with formation · import asset'}</option>
                  {pickups.map(p=><option key={p.id} value={p.id} disabled={rewards.some(r=>r!==id&&pickupLinks.get(r)===p.id)}>Use {p.name} · {p.position.map(n=>Number(n.toFixed(1))).join(', ')}</option>)}
                </select>
              </label>)}
              {needsPickup&&<small role="status">Choose an unused weapon or equipment for each unavailable reward. Place one in this map first if needed.</small>}
              {fightAreas({...selectedFight,triggerId:''}).map(id=><label key={id}>
                {id===selectedFight.destinationId?'Destination':'Travel area'} · {origin.quickForge?.logic?.triggers.find(t=>t.id===id)?.name}
                <select value={areaLinks.get(id)??''} onChange={e=>setAreaLinks(new Map(areaLinks).set(id,e.target.value))}>
                  <option value="">Copy with formation</option>
                  {doc.logic?.triggers.map(t=><option key={t.id} value={t.id}>Use {t.name}</option>)}
                </select>
              </label>)}
            </>}
            {!fightId&&<><label>Squad type<select value={originName} onChange={e=>{setOriginName(e.target.value);setTagLinks(new Map());setUseKit(false);}}>
              {origin.quickForge?.campaignEncounters?.map(s=><option key={s.name} value={s.name}>{s.name} · {nameOf(s.actorPath)}</option>)}
            </select></label>
            <label><input type="checkbox" checked={allTypes} onChange={e=>{setAllTypes(e.target.checked);setTagLinks(new Map());setUseKit(false);}}/>Include other types in this squad</label></>}
            <label>Turn (degrees)<input type="number" min={-360} max={360} value={copyTurn} onChange={e=>setCopyTurn(e.target.value)}/></label>
            {overview?.issue&&<Notice>{overview.issue}</Notice>}
            {transferPlan&&<>
              <small>{transferPlan.starts} starts · {transferPlan.dependencies.size} squad tags to check. Click the floor for the first start. Patrols, firing points and copied rewards follow. {fightId?'Other mission events stay in the original.':'Mission events stay in the original.'}</small>
              {!fightId&&transferPlan.members.some(m=>!m.startActive)&&<small>Some groups need a new spawn event or Create actors when the map starts.</small>}
              <strong>Enemies and weapons</strong>
              <small>Changes apply to every use in this formation. Rewards stay separate.</small>
              {kitTarget&&!entry&&!transferPlan.kitFiles&&<button type="button" onClick={loadRoster} disabled={kit?.message==='Reading tags…'}>{kit?'Refresh kit choices':'Load kit enemies & weapons'}</button>}
              {kit&&!entry&&<small role="status">{kit.message}</small>}
              {Array.from(transferPlan.tags,([key,tag])=>{
                const choices=transferPlan.alternatives[tag.kind];
                const value=tagLinks.get(key)??'';
                return <label key={key} style={{overflowWrap:'anywhere'}}>
                  {tag.kind==='actv'?'Enemy':'Weapon'} · {nameOf(tag.path)}
                  <select title={tag.path} value={value} onChange={e=>{
                    setTagLinks(new Map(tagLinks).set(key,e.target.value));setUseKit(false);setError('');
                  }}>
                    <option value="">Keep · {tag.path}</option>
                    {value&&!choices.includes(value)&&<option value={value} disabled>Unavailable · {value}</option>}
                    {choices.map(path=><option key={path} value={path}>{nameOf(path)} · {path}</option>)}
                  </select>
                  {tag.issue&&<small role="alert">{tag.issue}</small>}
                  {!choices.length&&<small>Import a matching {tag.kind==='actv'?'enemy':'weapon'} into this map to replace it.</small>}
                </label>;
              })}
              {!!transferPlan.kitFiles&&kitTarget&&<div>
                <button type="button" disabled={kit?.message==='Reading tags…'} onClick={loadRoster}>Check destination tags</button>
                {kit?.equipment&&<small role="status" style={{overflowWrap:'anywhere'}}>
                  {transferPlan.kitFiles-transferPlan.unmatched.length}/{transferPlan.kitFiles} files found by name.
                  {!!transferPlan.unmatched.length&&<> This scan missed {transferPlan.unmatched.join(' · ')}. Choose replacements above or check the build folder.</>}
                </small>}
              </div>}
              {!!transferPlan.loose.length&&<label><input type="checkbox" checked={useKit} onChange={e=>setUseKit(e.target.checked)}/>My destination kit contains these tags
                <small style={{overflowWrap:'anywhere'}}>{transferPlan.loose.join(' · ')}</small></label>}
              <button type="button" disabled={!!copyIssue||needsPickup||!!transferPlan.issue||!!transferPlan.loose.length&&!useKit} onClick={()=>void transferSquad()}>{fightId?'Place fight':'Place squad'}</button>
            </>}
          </>}
        </fieldset>}
      </details>}
      <details><summary>{onPlaceStart?'Choose an enemy from a map':'Include actors from a map · Xbox and other native sources'}</summary>
        <AssetSourceBrowser actionLabel="Read campaign actor source" onLoaded={source=>{setActorSource(source);setSourceTag('');setSourceQuery('');}}/>
        {actorSource&&<>
          <p className="studio-hint">{actorSource.project.title} · cache {actorSource.inspection?.header.version??'unavailable'} · source {actorSource.inspection?.sha256.slice(0,12)}…</p>
          <label>Find source actor<input type="search" aria-label="Find campaign source actor" value={sourceQuery} onChange={event=>setSourceQuery(event.target.value)}/></label>
          <label>Source actor<select aria-label="Campaign source actor" value={sourceTag} disabled={importing} onChange={event=>setSourceTag(event.target.value)}>
            <option value="">Choose a native actor variant</option>
            {sourceTag&&!matches.slice(0,100).some(tag=>String(tag.id)===sourceTag)&&candidates.filter(tag=>String(tag.id)===sourceTag).map(tag=><option key={tag.id} value={tag.id}>{tag.path}</option>)}
            {matches.slice(0,100).map(tag=><option key={tag.id} value={tag.id}>{tag.path}</option>)}
          </select></label>
          <small>{matches.length} matches · showing up to100; search to narrow the source list.</small>
          <button type="button" disabled={placing||importing||!sourceTag} onClick={()=>void includeActor()}>{importing?'Including actor dependencies…':'Include actor for new encounter'}</button>
        </>}
        <p className="studio-hint">Reads your owned map and preserves its native actor, model, animation, sound and other dependencies in the existing managed import.
          After inclusion, enter the encounter name and {onPlaceStart?'choose Place new encounter':'click Add encounter'}. Xbox model conversion, when required by a PC build, applies only to that build's disposable tags.
          Missing dependencies or unsupported data block the native build; import is not gameplay acceptance.</p>
      </details>
      <datalist id={choices}>{actors.map(path=><option key={path} value={path}/>)}</datalist>
      <div className="studio-fields campaign-new-squad">
      {onPlaceStart&&<label>Stock enemy<select aria-label="Stock enemy" value={stockEnemies.some(([,path])=>path===actor)?actor:''} disabled={placing||importing}
        onChange={event=>setActor(event.target.value)}>
        <option value="">Choose stock enemy</option>
        {stockEnemies.map(([label,path])=><option key={path} value={path}>{label}</option>)}
      </select></label>}
        <label>New encounter name<input aria-label="New campaign encounter name" value={name} disabled={placing} maxLength={31}
          onChange={event=>setName(event.target.value)}/></label>
        <label>{onPlaceStart?'Actor tag path':'Actor variant tag'}<input aria-label="New campaign actor tag" value={actor} disabled={importing||placing} list={choices} maxLength={240}
          onChange={event=>setActor(event.target.value)}/></label>
      <button type="button" title="Choose a unique encounter name and an actor variant." disabled={!canAdd||placing}
        onClick={()=>{
          if(onPlaceStart){setError('');onPlaceStart(position=>addEncounter(position,true));return;}
          const start=doc.spawns[0]?.position??[0,0,0];
          addEncounter(start.map((value,index)=>Math.max(-2000,Math.min(2000,value+(index===0?5:0)))) as Vec3,false);
        }}>{onPlaceStart?'Place new encounter':'Add encounter'}</button>
      </div>
      {!!entries.length&&<details className="campaign-difficulty-batch"><summary>Scale campaign difficulty populations</summary>
        <p className="studio-hint">Review native normal/insane population fields together. Counts are rounded and capped by each group's authored starts. Add starting positions separately to support more actors; this changes neither placement, AI damage/health/behavior nor multiplayer authority.</p>
        <div className="studio-fields">
          <label>Groups<select aria-label="Campaign difficulty scope" value={scaleScope} onChange={event=>setScaleScope(event.target.value)}><option value="all">All campaign groups</option><option value="selected">Selected encounter</option></select></label>
          <label>Normal multiplier<input type="number" aria-label="Campaign normal population factor" min={0} max={4} step={.25} value={normalFactor} onChange={event=>setNormalFactor(event.target.value)}/></label>
          <label>Insane multiplier<input type="number" aria-label="Campaign insane population factor" min={0} max={4} step={.25} value={insaneFactor} onChange={event=>setInsaneFactor(event.target.value)}/></label>
        </div>
        {scalingIssue&&<Notice tone="info">{scalingIssue}</Notice>}
        {scaling&&<table aria-label="Campaign population preview"><thead><tr><th>Group</th><th>Normal</th><th>Insane</th><th>Limit</th></tr></thead><tbody>{scaling.rows.map(row=><tr key={row.name}><th scope="row">{row.name}</th><td>{row.before[0]} → {row.after[0]}</td><td>{row.before[1]} → {row.after[1]}</td><td>{row.clamped?'Capped at authored starts':'Within authored starts'}</td></tr>)}</tbody></table>}
        <p className="studio-hint">Applying commits all displayed changes as one project Undo/Redo step. Save, prepare the mission again when needed, build and independently inspect both native fields. Lower populations can invalidate a mission's minimum-survivor condition; existing mission preparation/build checks still refuse that mismatch.</p>
        <button type="button" disabled={!scaling?.changed} onClick={()=>{if(scaling?.changed)commit(scaling.entries,'Scale campaign native difficulty populations');}}>Apply campaign population scaling</button>
      </details>}
      {entry&&<>
        <label>{onPlaceStart?'Encounter squad':'Encounter'}<select aria-label="Campaign encounter" value={entry.name} disabled={placing} onChange={event=>setSelected(event.target.value)}>
          {entries.map(value=><option key={value.name} value={value.name}>{value.name}</option>)}
        </select></label>
        {onPlaceStart&&<button type="button" disabled={placing||points.length>=32||total>=128}
          onClick={()=>{setError('');onPlaceStart(placeAnotherStart);}}>Place another start</button>}
        {!onPlaceStart&&<>
          {onClearObjective?<div className="analysis-actions">
            <button type="button" disabled={importing||placing} onClick={()=>onClearObjective(entry.name)}>
              {missionPlacesGroup(project.studio?.missions??[],entry.name)?'Open mission objective':'Add clear objective'}
            </button>
            {!missionPlacesGroup(project.studio?.missions??[],entry.name)&&<details>
              <summary>Escort to a mission area</summary>
              {doc.logic?.triggers.some(area=>area.nativeName)?<>
                <label>Escort destination<select aria-label="Escort destination" value={escortArea} onChange={event=>setEscortArea(event.target.value)}>
                  <option value="">Choose an area</option>
                  {doc.logic.triggers.map(area=>area.nativeName&&<option key={area.id} value={area.nativeName}>{area.name||area.nativeName}</option>)}
                </select></label>
                <small>Reach the area together with at least one survivor. Test the route in game before relying on it.</small>
                <button type="button" disabled={importing||placing||!escortArea||!doc.logic.triggers.some(area=>area.nativeName===escortArea)}
                  onClick={()=>onClearObjective(entry.name,escortArea)}>Add escort objective</button>
              </>:<small>Use Place mission area to add a destination first.</small>}
            </details>}
            {awaiting?<><button type="button" disabled={importing||placing}
              onClick={()=>update({startActive:true})}>Spawn at map start</button>
              <small>Choose when this group appears, or leave it inactive for a custom script.</small></>:
              <small>A clear objective starts this group when the player reaches that step.</small>}
          </div>:<small>Use this name in objectives. Removing a group leaves its references for review.</small>}
          <details>
            <summary>Squad &amp; spawning · {nameOf(entry.actorPath)} · {points.length} starts</summary>
            {spawner}
          </details>
        </>}
        <label>Actor tag<input aria-label="Campaign encounter actor tag" key={entry.name+':'+entry.actorPath}
          list={choices} defaultValue={entry.actorPath} maxLength={240} onBlur={event=>{
            if(event.target.value===entry.actorPath)return;
            if(!safeActor(event.target.value)){setError('Actor path was not applied. Choose an exact relative actor-variant path without an extension.');return;}
            update({actorPath:event.target.value});
          }}/></label>
        <div className="studio-fields" hidden={!!onPlaceStart&&!!entry.starts}>
          {!entry.starts&&<>
            {!onPlaceStart&&<label>{spawn?.minimum?'Maximum enemies':'Starting positions'}<NumberField label="Campaign starting position count" value={entry.count??1} min={Math.max(1,spawn?.minimum??1,entry.difficulty?.normal??1,entry.difficulty?.insane??1)} max={Math.min(32,128-total+points.length)} step={1}
              onCommit={value=>update({count:Math.round(value)})}/></label>}
            <label>Spacing<NumberField label="Campaign actor spacing" value={entry.spacing??.75} min={.25} max={16} step={.25}
              onCommit={value=>update({spacing:value})}/></label>
          </>}
          {(['X','Y','Z'] as const).map((axis,index)=><label key={axis}>Center {axis}<NumberField
            label={'Campaign encounter '+axis} disabled={[...points,...patrol,...firing].some(point=>point.locked)} value={entry.position[index]} min={-2000} max={2000} step={.25}
            onCommit={value=>{const position=[...entry.position] as [number,number,number];const delta=value-position[index];position[index]=value;update({position,...(entry.starts?{starts:entry.starts.map(point=>({...point,position:point.position.map((v,i)=>v+(i===index?delta:0)) as [number,number,number]}))}:{}),...(entry.patrol?{patrol:{points:patrol.map(p=>({...p,position:p.position.map((v,i)=>v+(i===index?delta:0)) as [number,number,number]}))}}:{}),...(entry.combat?{combat:{...entry.combat,points:firing.map(p=>({...p,position:p.position.map((v,i)=>v+(i===index?delta:0)) as [number,number,number]}))}}:{})});}}/></label>)}
        </div>
        {point&&<details className="campaign-start-poses"><summary>Individual starting locations · {points.length}</summary>
          <p className="studio-hint">Choose a start to edit XYZ and native Z facing, or select it in Level Editor and use Move(W)/Rotate(E), grid snap and Frame(F). The first pose edit preserves the generated grid as explicit source. Scale, pitch and roll do not apply. These are start markers; native compilation, actor behavior and navigation need separate validation.</p>
          <label>Starting location<select aria-label="Campaign starting location" value={point.id} onChange={event=>setStartId(event.target.value)}>{points.map((value,index)=><option key={value.id} value={value.id}>Start {index} · {value.position.join(', ')}</option>)}</select></label>
          <fieldset disabled={!!point.locked}><div className="studio-fields">{(['X','Y','Z'] as const).map((axis,index)=><label key={axis}>Start {axis}<NumberField label={'Campaign start '+axis} value={point.position[index]} min={-2048} max={2048} step={.25} onCommit={value=>{const position=[...point.position] as [number,number,number];position[index]=value;updatePoint({position});}}/></label>)}
          <label>Facing (degrees)<NumberField label="Campaign start facing degrees" value={Number(nativeAiFacingDegrees(point.facingRadians))} min={-360} max={360} step={5} onCommit={value=>updatePoint({facingRadians:value*Math.PI/180})}/></label></div></fieldset>
          <label><input type="checkbox" checked={point.visible!==false} onChange={event=>updatePoint({visible:event.target.checked})}/>Show start marker (editor only)</label>
          <label><input type="checkbox" checked={!!point.locked} onChange={event=>updatePoint({locked:event.target.checked})}/>Lock start editing</label>
          <p className="studio-hint">Hidden starts still compile and count toward difficulty populations. Locks protect editor changes. Group center moves all starts, patrol and firing points together; count/spacing controls stay unchanged until Reset to grid, so custom poses cannot be silently dropped.</p>
          <div className="button-row"><button disabled={!onSelectStart||point.visible===false} title={point.visible===false?'Show the marker first to select it in Level Editor.':'Select this exact authored start; originals and native tags stay unchanged until building.'} onClick={()=>onSelectStart?.(campaignStartId(entry.name,point.id))}>{onPlaceStart?'Frame selected start':'Select AI start in Level Editor'}</button>
          <button disabled={!!point.locked||points.length>=32||total>=128} onClick={()=>changeStart()}>Duplicate AI start</button>
          <button disabled={!!point.locked||points.length<=1||!!entry.difficulty&&Math.max(entry.difficulty.normal,entry.difficulty.insane)>=points.length} onClick={()=>changeStart(true)}>Remove AI start</button>
          <button disabled={!entry.starts||points.some(point=>point.locked)} title="Replace individual poses with the original group-center grid in one Undo step." onClick={()=>update({starts:undefined})}>Reset AI starts to grid</button></div>
        </details>}
        <details><summary>Difficulty population</summary>
          <p className="studio-hint">The native normal/insane fields use all authored starts by default. Override them to keep fewer actors on a selected engine's difficulty settings. This does not change AI health, damage, behavior or player-count scaling.</p>
          <label><input type="checkbox" disabled={scripted} checked={!!entry.difficulty} onChange={event=>update({
            difficulty:event.target.checked?{normal:entry.count??1,insane:entry.count??1}:undefined
          })}/>Use separate native difficulty counts</label>
          {entry.difficulty&&<div className="studio-fields">
            <label>Normal field<NumberField label="Campaign native normal population" value={entry.difficulty.normal} min={0} max={entry.count??1} step={1}
              onCommit={value=>update({difficulty:{normal:Math.round(value),insane:entry.difficulty!.insane}})}/></label>
            <label>Insane field<NumberField label="Campaign native insane population" value={entry.difficulty.insane} min={0} max={entry.count??1} step={1}
              onCommit={value=>update({difficulty:{normal:entry.difficulty!.normal,insane:Math.round(value)}})}/></label>
          </div>}
          <p className="studio-hint">Authored starts: {entry.count??1} · native normal: {entry.difficulty?.normal??entry.count??1} · native insane: {entry.difficulty?.insane??entry.count??1}.
            Add enough starts first. To remove starts, lower the overrides first. Save, Undo/Redo and source sharing include these values; native and gameplay validation remain required.</p>
        </details>
        <details className="campaign-combat"><summary>Firing positions &amp; tactical groups · {entry.combat?firing.length:'start-derived defaults'}</summary>
          <p className="studio-hint">Firing positions are combat choices, not targets or forced actor teleports. Squad group selections determine which positions are eligible while attacking, searching or guarding. Navigation, cover and scripts still govern actual choices.</p>
          {onPlaceStart&&<button type="button" disabled={placing||importing||firing.length>=512} onClick={()=>drawPoints('firing')}>Place firing positions · Group {(firePoint?.group??'a').toUpperCase()}</button>}
          {!entry.combat?<button onClick={()=>update({combat:customizeCampaignCombat(entry)})}>Customize firing source</button>:<>
            <button disabled={firing.length>=512} onClick={()=>{const id=crypto.randomUUID();update({combat:{...entry.combat!,points:[...firing,{id,position:[...(firePoint?.position??point?.position??entry.position)],group:firePoint?.group??'a'}]}});setFiringId(id);}}>Add firing position</button>
            <label>Firing position<select aria-label="Campaign firing position" value={firePoint?.id??''} onChange={e=>setFiringId(e.target.value)}>{firing.map((p,i)=><option key={p.id} value={p.id}>Point {i} · Group {p.group.toUpperCase()} · {p.position.join(', ')}</option>)}</select></label>
            {firePoint&&<><fieldset disabled={!!firePoint.locked}><div className="studio-fields">{(['X','Y','Z'] as const).map((axis,i)=><label key={axis}>Firing {axis}<NumberField label={'Campaign firing '+axis} value={firePoint.position[i]} min={-2048} max={2048} step={.25} onCommit={v=>{const position=[...firePoint.position] as [number,number,number];position[i]=v;updateFiring({position});}}/></label>)}
              <label>Native group<select aria-label="Campaign firing group" value={firePoint.group} onChange={e=>updateFiring({group:e.target.value})}>{Array.from({length:26},(_,i)=>String.fromCharCode(97+i)).map(g=><option key={g} value={g}>{g.toUpperCase()}</option>)}</select></label></div></fieldset>
              {!campaignTacticalModes.some(mode=>entry.combat!.groups[mode].includes(firePoint.group))&&<Notice tone="info">This point's group is not selected by any tactical context. Include its group below if this squad should use it.</Notice>}
              <label><input type="checkbox" checked={firePoint.visible!==false} onChange={e=>updateFiring({visible:e.target.checked})}/>Show firing marker (editor only)</label><label><input type="checkbox" checked={!!firePoint.locked} onChange={e=>updateFiring({locked:e.target.checked})}/>Lock firing position editing</label>
              <div className="button-row"><button disabled={!onSelectStart||firePoint.visible===false} onClick={()=>onSelectStart?.(campaignFiringId(entry.name,firePoint.id))}>Select firing position in Level Editor</button><button disabled={!!firePoint.locked||firing.length>=512} onClick={()=>mutateFiring()}>Duplicate firing position</button><button disabled={!!firePoint.locked||firing.length<=1} onClick={()=>mutateFiring(true)}>Remove firing position</button></div>
            </>}
            <label>Tactical context<select aria-label="Campaign tactical context" value={tacticalMode} onChange={e=>setTacticalMode(e.target.value as typeof tacticalMode)}>{campaignTacticalModes.map(mode=><option key={mode} value={mode}>{tacticalLabel(mode)}</option>)}</select></label>
            <fieldset><legend>Eligible groups · {tacticalLabel(tacticalMode)}</legend><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(2.3rem,1fr))',gap:4}}>{Array.from({length:26},(_,i)=>String.fromCharCode(97+i)).map(g=><label key={g} style={{display:'flex',alignItems:'center',gap:3}}><input type="checkbox" aria-label={'Include firing group '+g.toUpperCase()+' for '+tacticalLabel(tacticalMode)} checked={entry.combat!.groups[tacticalMode].includes(g)} onChange={e=>{const groups=entry.combat!.groups[tacticalMode];update({combat:{...entry.combat!,groups:{...entry.combat!.groups,[tacticalMode]:e.target.checked?[...groups,g].sort():groups.filter(v=>v!==g)}}});}}/>{g.toUpperCase()}</label>)}</div></fieldset>
            <p className="studio-hint">{entry.combat.groups[tacticalMode].length?entry.combat.groups[tacticalMode].join(', ').toUpperCase():'No groups eligible'} in this context. Selecting an unused group does not create positions. Group choices are native bitfields; this does not force movement or grant line of sight.</p>
            <details><summary>MCC search-group compatibility</summary><p className="studio-hint">The pinned MCC Halo Tool includes attacking groups in both search masks when compiling. Review and apply those groups to source before building; other compilers need their own verification. Source selections and Undo history stay intact.</p><p className="studio-hint">Attacking search → {mccSearch?.groups.attackingSearch.join(', ').toUpperCase()||'none'} · Defending search → {mccSearch?.groups.defendingSearch.join(', ').toUpperCase()||'none'}</p><button disabled={!mccSearch?.changed} onClick={()=>{if(entry.combat&&mccSearch?.changed)update({combat:{...entry.combat,groups:mccSearch.groups}});}}>Include attacking groups in both search contexts</button></details>
            <div className="button-row"><button onClick={()=>{const groups=[...new Set(firing.map(p=>p.group))].sort();update({combat:{...entry.combat!,groups:Object.fromEntries(campaignTacticalModes.map(mode=>[mode,[...groups]])) as typeof entry.combat.groups}});}}>Use point groups in all contexts</button><button disabled={firing.some(p=>p.locked)} onClick={()=>update({combat:undefined})}>Reset firing source to native defaults</button></div>
            <p className="studio-hint">Reset restores start-derived positions and legacy group masks in one Undo step. Hidden/locked points still compile. Firing positions support XYZ only; Move/Frame/Inspector, Duplicate and same-map Copy/Paste use the existing source/history. Reprepare, Save and rebuild; verify actual combat in an owned session.</p>
          </>}
        </details>
        <details className="campaign-patrol"><summary>Native patrol route · {patrol.length} {patrol.length===1?'point':'points'}</summary>
          <p className="studio-hint">Add two or more points to loop a route. The line shows their order. Check in game that the squad can reach each point.</p>
          {onPlaceStart&&<button type="button" disabled={placing||importing||patrol.length>=32} onClick={()=>drawPoints('patrol')}>Draw patrol on map</button>}
          {doc.workshop&&patrol.length>=1&&<PatrolCheck focusBrush={focusBrush} source={doc.workshop} squad={entry} placing={placing||importing}
            selectStart={id=>{setStartId(id);onSelectStart?.(campaignStartId(entry.name,id));}}
            insert={onPlaceStart?id=>drawPoints('patrol',id):undefined}
            select={id=>{setPatrolId(id);onSelectStart?.(campaignPatrolId(entry.name,id));}}/>}
          {patrol.length>=2&&(entry.behavior?.initialState!=='moving_loop_back_and_forth'||entry.behavior?.returnState!=='moving_loop_back_and_forth')&&
            <button type="button" disabled={placing||importing} title="Follow the points in order, turn around at the end and resume the patrol after combat."
              onClick={()=>update({behavior:backAndForthOrders(entry)})}>Start and resume back-and-forth patrol</button>}
          {patrol.length>=2&&entry.behavior?.initialState!=='moving_loop'&&<button type="button" disabled={placing||importing} onClick={()=>update({behavior:{initialState:'moving_loop',returnState:entry.behavior?.returnState??'alert'}})}>Start on patrol loop</button>}
          <button disabled={patrol.length>=32} onClick={()=>{const id=crypto.randomUUID(),position=[...(waypoint?.position??point?.position??entry.position)] as [number,number,number];if(waypoint)position[0]=Math.min(2048,position[0]+2);update({patrol:{points:[...patrol,{id,position,facingRadians:waypoint?.facingRadians??0,weight:1,waitSeconds:[0,0]}]}});setPatrolId(id);}}>Add patrol point</button>
          {waypoint&&<><label>Patrol point<select aria-label="Campaign patrol point" value={waypoint.id} onChange={e=>setPatrolId(e.target.value)}>{patrol.map((p,i)=><option key={p.id} value={p.id}>Point {i} · {p.position.join(', ')}</option>)}</select></label>
            <fieldset disabled={!!waypoint.locked}><div className="studio-fields">{(['X','Y','Z'] as const).map((axis,i)=><label key={axis}>Patrol {axis}<NumberField label={'Campaign patrol '+axis} value={waypoint.position[i]} min={-2048} max={2048} step={.25} onCommit={value=>{const position=[...waypoint.position] as [number,number,number];position[i]=value;updatePatrol({position});}}/></label>)}
            <label>Facing (degrees)<NumberField label="Campaign patrol facing degrees" value={Number(nativeAiFacingDegrees(waypoint.facingRadians))} min={-360} max={360} step={5} onCommit={v=>updatePatrol({facingRadians:v*Math.PI/180})}/></label>
            <label>Weight<NumberField label="Campaign patrol weight" value={waypoint.weight} min={.01} max={100} step={.25} onCommit={weight=>updatePatrol({weight})}/></label>
            {([0,1] as const).map(i=><label key={i}>{i?'Maximum wait':'Minimum wait'} (seconds)<NumberField label={i?'Campaign patrol maximum wait':'Campaign patrol minimum wait'} value={waypoint.waitSeconds[i]} min={i?waypoint.waitSeconds[0]:0} max={i?3600:waypoint.waitSeconds[1]} step={.5} onCommit={v=>{const waitSeconds=[...waypoint.waitSeconds] as [number,number];waitSeconds[i]=v;updatePatrol({waitSeconds});}}/></label>)}</div></fieldset>
            <label><input type="checkbox" checked={waypoint.visible!==false} onChange={e=>updatePatrol({visible:e.target.checked})}/>Show patrol marker (editor only)</label><label><input type="checkbox" checked={!!waypoint.locked} onChange={e=>updatePatrol({locked:e.target.checked})}/>Lock patrol point editing</label>
            <div className="button-row"><button disabled={!onSelectStart||waypoint.visible===false} onClick={()=>onSelectStart?.(campaignPatrolId(entry.name,waypoint.id))}>Select patrol point in Level Editor</button><button disabled={!!waypoint.locked||patrol.length>=32} onClick={()=>mutatePatrol()}>Duplicate patrol point</button><button disabled={!!waypoint.locked||[entry.behavior?.initialState,entry.behavior?.returnState].some(state=>state&&!campaignAiStateReady(state,patrol.length-1))} onClick={()=>mutatePatrol(true)}>Remove patrol point</button>
            {([-1,1] as const).map(direction=>{const index=patrol.indexOf(waypoint),target=index+direction;return <button key={direction} disabled={!!waypoint.locked||target<0||target>=patrol.length||!!patrol[target]?.locked} onClick={()=>{const points=[...patrol];[points[index],points[target]]=[points[target],points[index]];update({patrol:{points}});}}>{direction<0?'Move patrol point earlier':'Move patrol point later'}</button>;})}</div>
          </>}
          <p className="studio-hint">Hidden and locked points still compile. Locks protect editing; paths remain visible. Move/Rotate/Frame, Inspector, Duplicate and same-map Copy/Paste share project Undo/Redo. Select a stationary behavior before deleting points required by a moving state. Save, rebuild and validate navigation in an owned game session.</p>
        </details>
        <div className="studio-fields">{(['initialState','returnState'] as const).map(key=><label key={key}>{key==='initialState'?'Initial behavior':'Return behavior'}<select aria-label={key==='initialState'?'Campaign initial AI state':'Campaign return AI state'} value={entry.behavior?.[key]??'alert'} onChange={event=>update({behavior:{initialState:entry.behavior?.initialState??'alert',returnState:entry.behavior?.returnState??'alert',[key]:event.target.value as import('../nativeOperations').CampaignAiState}})}>{campaignAiStates.map(state=><option key={state} value={state} disabled={!campaignAiStateReady(state,patrol.length)}>{routeLabel(state)}{campaignAiStateReady(state,patrol.length)?'':' · add patrol points'}</option>)}</select></label>)}</div>
        <p className="studio-hint">Native squad and starting-location states share these settings. Initial applies at creation; return is the authored fallback state. Actor abilities, navigation and scripts determine actual behavior. Moving states require the native patrol points above; native navigation still determines reachability. Reprepare the mission after changing source, then Save and build.</p>
        {!onPlaceStart&&missionTransfer}
        {!onPlaceStart&&<label><input type="checkbox" disabled={scripted} checked={entry.startActive}
          onChange={event=>update({startActive:event.target.checked})}/>Create actors when the map starts</label>}
        <p className="studio-hint">Leave initial creation off for mission-controlled encounters.
          Starting grids and firing points use the native source recipe; terrain contact, collision and AI navigation require native/game validation.</p>
        <button type="button" disabled={placing||[...points,...patrol,...firing].some(point=>point.locked)} title="Unlock this group's AI points before removing the encounter." onClick={()=>commit(entries.filter(value=>value.name!==entry.name),'Remove campaign encounter source')}>
          Remove encounter from source
        </button>
      </>}
      <p className="studio-hint">Save preserves source intent. A native build stages dependencies, reviews changes against
        the actual scenario, and checks compiled actors and positions. This is not combat or peer acceptance.</p>
    </>}
    {(!onPlaceStart||!entry)&&error&&<Notice>{error}</Notice>}
  </>;
  return onPlaceStart?<section className="forge-ai-encounters" aria-label="AI encounters">{contents}</section>
    :<details className="studio-handoff"><summary>Campaign AI encounters · {entries.length} groups · {total} starts{unassigned.length>0?' · '+unassigned.length+' without automatic spawns':''}</summary>{contents}</details>;
}
