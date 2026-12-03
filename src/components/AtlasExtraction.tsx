import {useEffect,useRef,useState} from 'react';
import {call,native} from '../api';
import type {Project} from '../types';
import {authoredExtractionFields,defaultExtractionQuantities,extractionCategories,previewExtractionRoll,selectedExtractionPoints,stockExtractionDraft} from '../megaworldLayout';
import type {ExtractionPoints,ExtractionPool,LayoutRegion,MegaworldLayout} from '../megaworldLayout';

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
