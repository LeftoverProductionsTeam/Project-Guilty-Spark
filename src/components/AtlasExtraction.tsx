import {useEffect,useMemo,useRef,useState} from 'react';
import {call,native} from '../api';
import type {MapInspection,Project,Vec3} from '../types';
import {authoredExtractionFields,defaultExtractionQuantities,extractionCategories,previewExtractionRoll,selectedExtractionPoints,stockExtractionDraft} from '../megaworldLayout';
import type {ExtractionPoints,ExtractionPool,ExtractionSupplyStore,LayoutRegion,MegaworldLayout,SupplyClass,SupplyFaction} from '../megaworldLayout';


type SupplyRoute={faction:SupplyFaction;position:Vec3;bsp:number};
const supplyFactions={unsc:'UNSC',cov:'Covenant'};
const supplyClasses={weap:'Weapon',eqip:'Equipment',vehi:'Vehicle'};
const supplyPath=(path:string)=>path.replaceAll('\\','/').toLowerCase();

export function PassengerFares({project,readOnly,edit}:{
  project:Project;readOnly:boolean;edit:(next:Project,description:string)=>boolean|void;
}){
  const fares=project.extractionPassengerFares??[];
  const [checking,setChecking]=useState(false);
  const [checks,setChecks]=useState<(string|null)[]>();
  const [error,setError]=useState('');
  async function checkAircraft(){
    setChecking(true);setChecks(undefined);setError('');
    try{
      setChecks(await call<[string|null,string|null]>('review_passenger_aircraft',{projectId:project.id,expectedSha256:project.source?.sha256}));
    }catch(reason){setError(String(reason));}
    finally{setChecking(false);}
  }
  return <details className="passenger-fares">
    <summary>Passenger flights · {fares.length ? fares.map(f=>supplyFactions[f.faction]+' '+f.price+' cr').join(' · ') : 'Free insertion'}</summary>
    <p>Set the booking shown at each faction terminal. Names describe the existing flight. Move stops with Aircraft waypoints and Pickup &amp; return areas. Supply deliveries and evacuation are separate.</p>
    {native&&<button type="button" disabled={checking} onClick={checkAircraft}>{checking?'Checking…':'Check aircraft in source map'}</button>}
    {error&&<p role="alert">{error}</p>}
    {(['unsc','cov'] as const).map((faction,index)=>{
      const fare=fares.find(row=>row.faction===faction);
      const craft=faction==='unsc'?'Pelican':'Spirit';
      return <form key={[faction,fare?.destination,fare?.price].join(':')} onSubmit={event=>{
        event.preventDefault();
        if(readOnly)return;
        const form=new FormData(event.currentTarget);
        const next=fares.filter(row=>row.faction!==faction);
        next.push({faction,destination:String(form.get('destination')),price:Number(form.get('price'))});
        edit({...project,extractionPassengerFares:next.sort((a,b)=>a.faction.localeCompare(b.faction))},'Set '+craft+' fare');
      }}>
        <fieldset disabled={readOnly}>
          <legend>{supplyFactions[faction]} · {craft} · {fare?fare.destination+' · '+fare.price+' cr':'Free'}</legend>
          {checks&&<p role="status">{checks[index]??craft+" aircraft, zones and boarding signals found."}</p>}
          <div className="analysis-actions">
            <label>Destination<input name="destination" aria-label={craft+' destination'} defaultValue={fare?.destination} placeholder="Field stop name"
              required maxLength={31} pattern="[A-Za-z0-9._'\-][A-Za-z0-9 ._'\-]*" title="Use English letters, numbers, dots, underscores, apostrophes or hyphens. Spaces are allowed after the first character."/></label>
            <label>Credits<input type="number" name="price" aria-label={craft+' price'} required min={1} max={1000000} step={1} defaultValue={fare?.price}/></label>
            <button type="submit">Apply {craft} fare</button>
            {fare&&<button type="button" onClick={()=>edit({...project,extractionPassengerFares:fares.filter(row=>row.faction!==faction)},'Make '+craft+' free')}>Make {craft} free</button>}
          </div>
        </fieldset>
      </form>;
    })}
    <small>Apply each fare, then Save and export for Forerunner. The compiled map needs both bases and a working passenger route for each paid flight.</small>
  </details>;
}

export function ExtractionSupply({projectId,inspection,stores,readOnly,onChange}:{
  projectId:string;inspection:MapInspection;stores:ExtractionSupplyStore[];readOnly:boolean;
  onChange:(stores:ExtractionSupplyStore[])=>boolean|void;
}){
  const [open,setOpen]=useState(false);
  const [routes,setRoutes]=useState<SupplyRoute[]|null>(null);
  const [faction,setFaction]=useState<SupplyFaction>('unsc');
  const [category,setCategory]=useState<SupplyClass>('weap');
  const [choice,setChoice]=useState('');
  const [search,setSearch]=useState('');
  const [work,setWork]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState<string|null>(null);
  const sourceKey=JSON.stringify(stores);
  const [draft,setDraft]=useState<{sourceKey:string;stores:ExtractionSupplyStore[]}|null>(null);
  const all=draft?.sourceKey===sourceKey?draft.stores:stores;
  const route=routes?.find(entry=>entry.faction===faction);
  const store=all.find(entry=>entry.faction===faction)??{faction,offers:[]};
  const point=store.destination??route?.position;
  const choices=useMemo(()=>{
    if(!open)return [];
    // Match the exporter's unique, local tag requirement before offering a purchase.
    const valid=new Map<string,boolean>();
    for(const tag of inspection.tags){
      if(tag.class!==category)continue;
      const path=supplyPath(tag.path);
      valid.set(path,!valid.has(path)&&!tag.external&&tag.dataOffset!=null);
    }
    return [...valid.keys()].filter(path=>valid.get(path)).sort((a,b)=>a.localeCompare(b));
  },[open,inspection.tags,category]);
  const query=supplyPath(search.trim());
  const available=choices.filter(path=>path.includes(query)&&!store.offers.some(offer=>offer.class===category&&offer.tagPath===path));
  const other=all.find(entry=>entry.faction!==faction);
  const additions=other?.offers.filter(item=>!store.offers.some(row=>row.class===item.class&&row.tagPath===item.tagPath))??[];
  const dirty=draft?.sourceKey===sourceKey;
  function moveOffer(index:number,delta:number){
    const offers=store.offers.slice();
    offers.splice(index+delta,0,...offers.splice(index,1));
    update({...store,offers});
  }
  const tagPath=available.includes(choice)?choice:available[0]??'';

  useEffect(()=>{
    if(!open)return;
    let active=true;
    setError('');
    setRoutes(null);
    void call<SupplyRoute[]>('review_extraction_supply',{projectId,expectedSha256:inspection.sha256})
      .then(value=>{if(active){setRoutes(value);if(value.length&&!value.some(row=>row.faction===faction))setFaction(value[0].faction);}})
      .catch(reason=>{if(active){setRoutes([]);setError(String(reason));}});
    return()=>{active=false;};
  },[open,projectId,inspection.sha256]);

  function update(next:ExtractionSupplyStore){
    const stores=[...all.filter(entry=>entry.faction!==faction),next].sort((a,b)=>a.faction.localeCompare(b.faction));
    setDraft({sourceKey,stores});
    setError('');
    setSaved(null);
  }
  useEffect(()=>{setDraft(null);setError('');},[sourceKey]);
  async function apply(){
    const configured=all.filter(entry=>entry.offers.length);
    setWork(true);
    setError('');
    try{
      await call('review_extraction_supply',{projectId,expectedSha256:inspection.sha256,stores:configured});
      if(onChange(configured)===false)return;
      setDraft(null);
      setSaved(JSON.stringify(configured));
    }catch(reason){setError(String(reason));}
    finally{setWork(false);}
  }

  return <details className="atlas-region extraction-supply" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Supply store{stores.length?' · Configured':''}</summary>
    {open&&<>
      {error&&<span role="alert">{error}</span>}
      {!routes&&!error&&<small role="status">Reading the authored delivery routes…</small>}
      {!!routes&&!routes.length&&!error&&<small>This map has no authored supply delivery routes.</small>}
      {!!routes?.length&&<fieldset disabled={readOnly||work}>
        <label>Faction<select value={faction} onChange={event=>{setFaction(event.target.value as SupplyFaction);setChoice('');}}>
          {routes.map(row=><option key={row.faction} value={row.faction}>{supplyFactions[row.faction]}</option>)}
        </select></label>
        {route&&point&&<>
          <div className="extraction-supply-destination" role="group" aria-label="Delivery point">
            <small>Delivery point · BSP {route.bsp+1}</small>
            <div>{(['X','Y','Z'] as const).map((axis,index)=><label key={axis}>{axis}
              <input aria-label={'Delivery '+axis} type="number" step="0.05" value={Number.isFinite(point[index])?Number(point[index].toFixed(4)):''}
                title="Adjust the cargo position within the authored drop zone."
                onChange={event=>{
                  const position=[...point] as Vec3;
                  position[index]=event.currentTarget.valueAsNumber;
                  update({...store,destination:position});
                }} />
            </label>)}</div>
            {store.destination&&<button type="button" onClick={()=>update({...store,destination:undefined})}>Use authored point</button>}
          </div>
          <label>Supply type<select value={category} onChange={event=>{setCategory(event.target.value as SupplyClass);setSearch('');setChoice('');}}>
            {Object.entries(supplyClasses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Find an item<input type="search" value={search} placeholder="Item name or tag path" onChange={event=>setSearch(event.target.value)}/></label>
          <label>Catalog item<select value={tagPath} onChange={event=>setChoice(event.target.value)}>
            {!available.length&&<option value="">No available items</option>}
            {available.map(path=><option key={path} value={path}>{path}</option>)}
          </select></label>
          <button type="button" disabled={!tagPath||store.offers.length>=32}
            onClick={()=>update({...store,offers:[...store.offers,{class:category,tagPath,price:25}]})}>Add to store</button>
          {other&&additions.length>0&&<button type="button" disabled={additions.length+store.offers.length>32}
            onClick={()=>update({...store,offers:[...store.offers,...additions]})}>Add {additions.length} missing items from {supplyFactions[other.faction]}</button>}
          <small>{store.offers.length}/32 items · Prices in credits · The terminal uses this order.</small>
          <ul aria-label="Store offers">{store.offers.map((offer,index)=><li key={offer.class+offer.tagPath}>
            <span title={offer.tagPath}>{offer.tagPath.split('/').at(-1)} <small>{supplyClasses[offer.class]}</small></span>
            <input type="number" min={1} max={1000000} step={1} aria-label={offer.tagPath+' price in credits'}
              value={Number.isFinite(offer.price)?offer.price:''} onChange={event=>{
                const price=event.currentTarget.valueAsNumber;
                update({...store,offers:store.offers.map((row,i)=>i===index?{...row,price}:row)});
              }} />
            <div className="offer-actions">
            <button type="button" aria-label={'Move '+offer.tagPath+' up'} disabled={!index} onClick={()=>moveOffer(index,-1)}>↑</button>
            <button type="button" aria-label={'Move '+offer.tagPath+' down'} disabled={index===store.offers.length-1} onClick={()=>moveOffer(index,1)}>↓</button>
            <button type="button" aria-label={'Remove '+offer.tagPath} onClick={()=>update({...store,offers:store.offers.filter((_,i)=>i!==index)})}>×</button></div>
          </li>)}</ul>
          <small>{all.every(row=>!row.offers.length)?'No custom offers. Both factions use the standard store.':
            'Custom stores at HQ and in the Field Kit · '+(['unsc','cov'] as const).map(side=>supplyFactions[side]+' '+(all.find(row=>row.faction===side)?.offers.length||'closed')).join(' · ')}</small>
          {dirty&&<button type="button" onClick={()=>{setDraft(null);setError('');}}>Discard store changes</button>}
          <button type="button" disabled={!dirty||all.some(row=>row.destination?.some(axis=>!Number.isFinite(axis))
            || row.offers.some(offer=>!Number.isInteger(offer.price)||offer.price<1||offer.price>1000000))}
            onClick={()=>void apply()}>{work?'Checking store…':'Apply supply store'}</button>
          {saved===sourceKey&&!dirty&&<small role="status">Supply store applied. Save the project to keep it.</small>}
        </>}
      </fieldset>}
      <small>Apply changes for both factions, then Save and export the map with its mode. Use matching Forerunner versions that support faction supplies.</small>
    </>}
  </details>;
}

const fields=[
  ['playerStarts','Possible player starts'],
  ['weapons','Weapon points'],
  ['equipment','Equipment points'],
  ['vehicles','Vehicle points'],
  ['encounters','Enemy encounters'],
] as const;
const pointLabel=(point:ExtractionPoints['weapons'][number])=>point.row<0?point.label:String(point.row+1)+'. '+point.label.split('/').at(-1);

export default function AtlasExtraction({region,layout,project,readOnly,onLayout,inline=false}:{
  region:LayoutRegion;
  layout:MegaworldLayout;
  project?:Pick<Project,'scene'|'nativeAssetImports'|'inheritedBspConnections'|'bspAssembly'>;
  readOnly:boolean;
  inline?:boolean;
  onLayout:(layout:MegaworldLayout,description:string)=>void;
}){
  const [category,setCategory]=useState<typeof fields[number][0]>('playerStarts');
  const saved=layout.extraction?.[region.regionId];
  const savedKey=JSON.stringify(saved??null);
  const [review,setReview]=useState<{key:string;points:ExtractionPoints;support:boolean[]}|null>(null);
  const candidates=review?.points??null;
  const [draft,setDraft]=useState<{savedKey:string;pool:ExtractionPool}|null>(null);
  const [preview,setPreview]=useState<{key:string;draw:ExtractionPoints}|null>(null);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const reviewRequest=useRef(0);
  const pool=draft?.savedKey===savedKey?draft.pool:saved??{playerStarts:[],weapons:[],vehicles:[]};
  const quantities=pool.quantities??defaultExtractionQuantities;
  const poolKey=JSON.stringify(pool);
  function configure(next:ExtractionPool){
    setDraft({savedKey,pool:next});
    setPreview(null);
  }
  const assignedElsewhere=new Set(Object.entries(layout.extraction??{}).filter(([id])=>id!==region.regionId)
    .flatMap(([,entry])=>authoredExtractionFields.flatMap(field=>entry[field]??[])));
  const classes=['weap','eqip','vehi'] as const;
  const labels=['Placed weapons','Placed equipment',inline?'Placed vehicles':'Editor-placed vehicle points'];
  const editorPoints=new Map<string,ExtractionPoints['vehicles'][number]&{tagClass:string}>();
  for(const object of project?.scene??[]){
    const source=object.sourceModel;
    if(!object.visible||(!source||!classes.some(tagClass=>tagClass===source.class))||object.sourceOffset!=null||object.rotationOffset!=null
      ||object.assetId!=null||!object.scale.every(n=>n===1)||assignedElsewhere.has(object.id)) continue;
    const binding=project?.nativeAssetImports?.find(item=>item.tagClass===source.class&&item.sourceProjectId===source.projectId
      &&item.sourceSha256===source.sourceSha256&&item.tagId===source.tagId&&item.tagPath===source.path);
    if(binding) editorPoints.set(object.id,{row:-1,label:object.name,position:object.position,tagClass:source.class});
  }
  const origin=[...(project?.inheritedBspConnections??[]),project?.bspAssembly].find(route=>route?.atlasOrigin)?.atlasOrigin;
  const editorRows=[...editorPoints];
  const reviewKey=JSON.stringify([region.translation,region.yawDegrees,origin,editorRows.map(([id,point])=>[id,point.position])]);
  const currentReview=review?.key===reviewKey;
  const placedPoints=new Map(editorRows.filter((_,index)=>currentReview&&review.support[index]));
  let selection:ExtractionPoints|null=null, feedback='';
  if(candidates){
    if(!currentReview&&(inline||authoredExtractionFields.some(field=>pool[field]?.length))) feedback=inline?'Checking updated placements…':'Refresh points to verify the updated placements.';
    else try { selection=selectedExtractionPoints(pool,candidates,placedPoints); }
    catch(problem){ feedback=problem instanceof Error?problem.message:String(problem); }
  }
  async function readPoints(){
    const request=++reviewRequest.current;
    setWorking(true);
    setError('');
    setPreview(null);
    setReview(null);
    try {
      const points=await call<ExtractionPoints&{authoredVehicleSupport?:boolean[]}>('review_atlas_extraction_points',{
        layout,regionId:region.regionId,atlasOrigin:origin,authoredPositions:editorRows.map(([,point])=>point.position),
      });
      if(request===reviewRequest.current)setReview({key:reviewKey,points,support:points.authoredVehicleSupport??[]});
    }catch(problem){if(request===reviewRequest.current)setError(String(problem));}
    finally{if(request===reviewRequest.current)setWorking(false);}
  }
  const readCurrent=useRef(readPoints);
  readCurrent.current=readPoints;
  useEffect(()=>{
    if(!inline||!native)return;
    const pending=window.setTimeout(()=>void readCurrent.current(),250);
    return()=>{window.clearTimeout(pending);reviewRequest.current++;};
  },[inline,region.regionId,reviewKey]);
  function save(){
    onLayout({...layout,extraction:{...layout.extraction,[region.regionId]:pool}},'Set '+region.mapName+' Extraction pool');
    setDraft(null);
  }
  function remove(){
    const extraction={...layout.extraction};
    delete extraction[region.regionId];
    onLayout({...layout,extraction},'Remove '+region.mapName+' Extraction pool');
    setDraft(null);
    setPreview(null);
  }
  const controls=<>
    {inline&&working&&<small role="status">Checking pool points…</small>}
    {(!inline||error)&&<button title="Read current map points and check the ground below your placements." disabled={!native||working} onClick={()=>void readPoints()}>{working?'Checking points…':inline?(review?'Refresh points':'Load pool points'):'Read native points'}</button>}
    {error&&<p role="alert">{error}</p>}
    {candidates&&<>
      {!saved&&pool.playerStarts.length===0&&pool.weapons.length===0&&pool.vehicles.length===0&&!pool.authoredVehicleIds?.length&&
        <button type="button" disabled={readOnly||!currentReview} onClick={()=>{
          setDraft({savedKey,pool:stockExtractionDraft(candidates)});
          setPreview(null);
        }}>{inline?'Use stock points':'Fill from reviewed stock placements'}</button>}
      <label>Configure<select value={category} onChange={event=>setCategory(event.target.value as typeof category)}>
        {fields.map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}
      </select></label>
      {category!=='playerStarts'&&<label>Quantity per run
        <input type="number" min={0} max={8} step={1} value={quantities[category]} disabled={readOnly}
          onChange={event=>configure({...pool,quantities:{...quantities,[category]:event.currentTarget.valueAsNumber}})} />
      </label>}
      <fieldset className="extraction-pool-choices" disabled={readOnly}>
        <legend>{(pool[category]??[]).length} choices selected</legend>
        {category==='encounters'&&<small title="Use dormant encounters assigned to this BSP. Leave independently scripted encounters out of the pool.">Dormant encounters on this BSP</small>}
        {!(candidates[category]?.length)&&<small>No eligible choices in this region.</small>}
        {(candidates[category]??[]).map(point=>{
          const rows=pool[category]??[];
          const checked=rows.includes(point.row);
          return <label key={point.row} title={point.position.map(axis=>axis.toFixed(2)).join(', ')}>
            <input type="checkbox" checked={checked} onChange={()=>configure({...pool,
              [category]:checked?rows.filter(row=>row!==point.row):[...rows,point.row],
              ...(category==='equipment'||category==='encounters'?{quantities}:{})})} />{pointLabel(point)}
          </label>;
        })}
      </fieldset>
      {!!editorPoints.size&&!placedPoints.size&&<p className="atlas-note">{currentReview
        ? 'No placed loot or vehicles are on supported ground in this region.'
        : inline?'Checking placed loot…':'Refresh points after placing or moving loot.'}</p>}
      {authoredExtractionFields.map((field,index)=>{
        if(category!==extractionCategories[index])return null;
        const points=[...placedPoints].filter(([,point])=>point.tagClass===classes[index]);
        const ids=pool[field]??[];
        if(!points.length&&!ids.length)return null;
        return <label key={field} title={field==="authoredEquipmentIds"&&!pool.quantities?"Equipment stays at its placed point until you set a quantity.":"Choose placements to include in the region’s random roll."}>{labels[index]}
        <select multiple size={Math.min(4,Math.max(2,points.length))} aria-label={labels[index]} value={ids} disabled={readOnly}
          onChange={event=>{
            const ids=Array.from(event.currentTarget.selectedOptions,option=>option.value);
            setDraft({savedKey,pool:{...pool,[field]:ids}});
            setPreview(null);
          }}>
          {points.map(([id,point])=><option key={id} value={id}>{point.label} · {point.position.map(n=>n.toFixed(1)).join(', ')}</option>)}
          {ids.filter(id=>!placedPoints.has(id)).map(id=><option key={id} value={id}>{editorPoints.get(id)?.label??'Unavailable placement'} · unsupported or unreviewed</option>)}
        </select>
      </label>;})}
      {feedback&&<p role="status" className="atlas-note">{feedback}</p>}
      <div className="atlas-controls">
        <button disabled={!selection||readOnly||poolKey===savedKey} onClick={save}>Save region pool</button>
        <button disabled={!selection} onClick={()=>{if(selection)setPreview({key:poolKey,draw:previewExtractionRoll(selection,Math.random,quantities)});}}>Preview a roll</button>
        {saved&&<button disabled={readOnly} onClick={remove}>Remove region pool</button>}
      </div>
      {preview?.key===poolKey&&<ul aria-label="Previewed Extraction roll">{fields.map(([kind,label])=>
        <li key={kind}>{label} {(preview.draw[kind]??[]).map(pointLabel).join(', ') || '—'}</li>)}</ul>}
    </>}
  </>;
  return inline?controls:<details className="atlas-region">
    <summary>Extraction spawns and loot{saved?" · Saved":""}</summary>
    {controls}
  </details>;
}
