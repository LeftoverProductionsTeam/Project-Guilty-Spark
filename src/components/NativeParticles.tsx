import {useMemo, useState} from 'react';
import type {NativeOperation, NativeTagContext} from '../nativeOperations';

const labels: Record<string,string> = {
  density:'Density (g/mL)',air_friction:'Air drag',water_friction:'Water drag',
  surface_friction:'Surface friction (0–1)',elasticity:'Bounce (0–1)',
  collides_with_structures:'Collide with level geometry',collides_with_water_surface:'Collide with water',
  uses_simple_wind:'Use simple wind',uses_damped_wind:'Dampen wind',no_gravity:'Ignore gravity',
  velocity_bounds:'Launch speed (units/s)', angular_velocity_bounds:'Spin (°/s)',radius_modifier_bounds:'Radius multiplier',
  initial_particle_count:'Initial particles',transition_time_bounds:'Transition (s)',
  scale_multiplier:'Size multiplier',animation_rate_multiplier:'Animation speed multiplier',
  rotation_rate_multiplier:'Spin multiplier',color_multiplier:'Color multiplier',radius_multiplier:'Radius multiplier',
  minimum_particle_count:'Advance below this count',particle_creation_rate:'Particles per second',
  scale:'Size',color_1:'First color (0–1)',color_2:'Second color (0–1)',
  velocity:'Speed (units/s)',variation_area:'Direction variation (°)',local_variation_weight:'Local variation (0–1)',
  local_variation_rate:'Variation rate',damping:'Damping (0–1)',
  maximum_density:'Maximum density (%)',opaque_distance:'Opaque distance',opaque_depth:'Opaque depth',
  distance_to_water_plane:'Water plane offset',color:'Fog color (0–1)',distance_gradient:'Distance gradient',
  density_gradient:'Density gradient',start_distance_from_fog_plane:'Start from fog plane',
  screen_layers_color:'Layer color (0–255)',rotation_multiplier:'Rotation influence',strafing_multiplier:'Strafe influence',
  zoom_multiplier:'Zoom influence',map_scale:'Texture scale',animation_period:'Animation period (s)',
  wind_velocity:'Wind speed',wind_period:'Wind period (s)',wind_acceleration_weight:'Wind acceleration influence',
  wind_perpendicular_weight:'Crosswind influence',
  particle_count:'Particles per cubic unit',particle_radius:'Radius',rotation_rate:'Rotation (°/s)',
  acceleration_magnitude:'Acceleration',acceleration_turning_rate:'Turning (0–1)',acceleration_change_rate:'Acceleration change',
  color_lower_bound:'First color (0–1)',color_upper_bound:'Second color (0–1)',
  fade_in_start_distance:'Fade in starts at distance',fade_in_end_distance:'Fade in ends at distance',
  fade_out_start_distance:'Fade out starts at distance',fade_out_end_distance:'Fade out ends at distance',
  fade_in_start_height:'Fade in starts at height',fade_in_end_height:'Fade in ends at height',
  fade_out_start_height:'Fade out starts at height',fade_out_end_height:'Fade out ends at height',
  skip_fraction:'Skip chance (%)', delay_bounds:'Delay (s)', duration_bounds:'Duration (s)',
  count:'Particle count', distribution_radius:'Spawn radius',
  velocity_cone_angle:'Spread (°)', angular_velocity:'Spin (°/s)', radius:'Particle radius',
  tint_lower_bound:'First tint', tint_upper_bound:'Second tint', relative_offset:'Position offset',
  lifespan:'Lifetime (s)', fade_in_time:'Fade in (s)', fade_out_time:'Fade out (s)',
  minimum_size:'Minimum size (px)', radius_animation:'Radius multiplier', animation_rate:'Animation (fps)',
  fade_start_size:'Fade starts (px)', fade_end_size:'Fade ends (px)',
};
const partLabels:Record<string,string>={
  decal:'Surface decal',light:'Light',damage_effect:'Damage effect',sound:'Sound',garbage:'Debris',
  particle_system:'Particle system source',scenery:'Scenery',equipment:'Equipment',weapon:'Weapon',
  vehicle:'Vehicle',biped:'Character',projectile:'Projectile',device_machine:'Machine',device_control:'Control',
  device_light_fixture:'Light fixture',sound_scenery:'Sound scenery',placeholder:'Placeholder',object:'Object',
};
const fieldName = (path:string) => path.slice(path.lastIndexOf('.')+1);
const factor = (name:string) => ['skip_fraction','maximum_density'].includes(name)?100:1;
const channels = (name:string,size:number) => name==='color'?['Red','Green','Blue']:name==='variation_area'?['Yaw','Pitch']:name==='density_gradient'?['Start','End']:size===4?['Alpha','Red','Green','Blue']:size===3?['X','Y','Z']:
  size===2?(name==='radius_animation'?['Start','End']:['Min','Max']):[''];
const normalized=['surface_friction','elasticity','color_1','color_2','color_multiplier','color','color_lower_bound','color_upper_bound','acceleration_turning_rate','density_gradient',
  'local_variation_weight','damping','rotation_multiplier','strafing_multiplier','zoom_multiplier','wind_acceleration_weight','wind_perpendicular_weight'];
const maximum = (name:string,weather:boolean) => name.startsWith('tint_')||normalized.includes(name)?1:
  ['initial_particle_count','minimum_particle_count','particle_creation_rate'].includes(name)?32767:
  ['count','screen_layers_color'].includes(name)?255:name==='animation_rate'&&!weather?90:name==='variation_area'?360:
  name==='velocity_cone_angle'?180:factor(name)===100?100:undefined;
const signed = (name:string,weather:boolean) => name.endsWith('_height') || (weather&&name==='animation_rate') ||
  ['velocity_bounds','angular_velocity_bounds','animation_rate_multiplier','rotation_rate_multiplier','angular_velocity','relative_offset','velocity','rotation_rate','distance_to_water_plane','wind_velocity','start_distance_from_fog_plane'].includes(name);
const integer=(name:string)=>name==='initial_particle_count'||name==='count'||name==='screen_layers_color';

const normalizePath=(path:string)=>path.replaceAll('\\','/').toLowerCase();
const encoder=new TextEncoder();
// Mirror safe_relative and checked_bindings for map candidates. Preview still verifies working tags.
export function particleCandidates(paths:string[],original:string){
  const source=normalizePath(original);
  return paths.filter(path=>path!==source && fieldName(path)===fieldName(source) &&
    !path.startsWith('-') && !/[\\:<>"|?*\p{Cc}]/u.test(path) && encoder.encode(path).length<=240 &&
    path.split('/').every(part=>part && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)));
}

const pageSize=100;
export function particlePage(paths:string[],current:string,query:string,page:number){
  const filter=normalizePath(query.trim());
  const selected=normalizePath(current);
  const matches=paths.filter(path=>path!==selected && path.includes(filter));
  const lastPage=Math.max(0,Math.ceil(matches.length/pageSize)-1);
  const index=Math.min(page,lastPage);
  const start=index*pageSize;
  return {rows:matches.slice(start,start+pageSize),total:matches.length,index,start,lastPage};
}

export default function NativeParticles({particlePaths,particleLink,context,blocked,onPreview,onDraftChange}:{
  particlePaths?:Record<string,string[]>;
  particleLink?:(path:string,kind:'part'|'pctl'|'pphy')=>(()=>void)|undefined;
  context:Pick<NativeTagContext,'class'|'particleGroups'|'tagSha256'|'editIssue'>; blocked:boolean; onPreview:(operation:NativeOperation)=>void; onDraftChange:()=>void;
}) {
  const groups=context.particleGroups??[];
  const [selected,select]=useState(0);
  const [draft,setDraft]=useState<Record<string,string[]>>({});
  const [references,setReferences]=useState<Record<string,string>>({});
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  function showGroup(index:number){
    select(index);
    setQuery('');
    setPage(0);
  }
  const group=groups[selected];
  const original=group?.binding?.target;
  const choices=useMemo(()=>original?particleCandidates(particlePaths?.[fieldName(original)]??[],original):[],[particlePaths,original]);
  const currentTarget=group?.binding?(references[group.binding.path]??original):undefined;
  const matches=useMemo(()=>particlePage(choices,currentTarget??'',query,page),[choices,currentTarget,query,page]);
  const weather=context.class==='rain';
  const physics=context.class==='pphy';
  const system=context.class==='pctl';
  const atmosphere=weather||context.class==='fog '||context.class==='wind';
  const heading=physics?'Particle physics':system?'Particle system':weather?'Weather particles':context.class==='wind'?'Wind':context.class==='fog '?'Fog':context.class==='part'?'Particle appearance':'Effect timing, parts and particles';
  if(!group && system) return <p>This system has no particle types. Choose another system.</p>;
  if(!group && weather) return <p>This weather tag has no particle types. Choose a populated weather tag.</p>;
  if(!group) return <p>This effect has no events to edit.</p>;
  const openPhysics=group.physics?particleLink?.(group.physics,'pphy'):undefined;
  const openParticle=group.system?particleLink?.(group.system,'pctl'):group.particle?particleLink?.(group.particle,'part'):undefined;
  const changes:Record<string,number[]>={};
  let issue='';
  for(const [path,raw] of Object.entries(draft)){
    const name=fieldName(path);
    const numbers=raw.map(Number);
    if(raw.some((text,i)=>!text.trim() || !Number.isFinite(Math.fround(numbers[i])) ||
      (!signed(name,weather||system)&&numbers[i]<0) || numbers[i]>(maximum(name,weather||system)??Infinity) ||
      (integer(name)&&!Number.isInteger(numbers[i])) ||
      (['fade_start_size','fade_end_size','radius_animation'].includes(name)&&numbers[i]===0))){
      issue=name==='initial_particle_count'?'Use a whole initial count from 0 to 32,767. Active particles also share the game’s particle pool.':name==='count'?'Use whole particle counts from 0 to 255. Larger counts wrap in Forerunner.':'Check '+labels[name]+'. '+(['fade_start_size','fade_end_size','radius_animation'].includes(name)?'Use a positive number.':'Enter a valid number within the field limits.');
    }else if(raw.length===2 && !['radius_animation','variation_area','density_gradient'].includes(name) && numbers[0]>numbers[1]){
      issue=labels[name]+' needs a minimum no greater than the maximum.';
    }
    changes[path]=numbers.map(n=>n/factor(name));
  }
  const {binding}=group;
  const sourceLabel=binding?.path.endsWith('.type')?partLabels[fieldName(binding.target)]??'Effect part':group.particle?'Emitter particle':
    binding?.path==='point_physics'?'Physics for the entire system':system?'Physics for this state':'Particle physics source';
  const count=Object.keys(changes).length+Object.keys(references).length;
  if(Object.keys(references).length>16)issue='Review up to 16 link changes at once.';
  if(count>128) issue='Review up to 128 changes at once. Reset a group to reduce the selection.';
  return <fieldset className="native-control-settings" disabled={blocked || !!context.editIssue}>
    <legend>{heading}</legend>
    {physics&&<p className="subtle">Shared by effects using this physics tag. Density affects buoyancy. Bounce and surface friction apply on collision.</p>}
    {system&&<p className="subtle">Set the initial burst, then choose an emission or appearance state. Changes affect all uses of this system.</p>}
    {atmosphere&&<p className="subtle">{weather?'Changes affect areas using this weather type. Keep fades in order.':context.class==='wind'?'The level sets the base direction and strength. These values control how the wind varies.':'Changes apply to assigned fog volumes. Color channels range from 0 to 1.'}</p>}
    {context.class==='part'?<p className="subtle">Changes affect every effect using this particle.</p>:
      groups.length===1&&!weather?null:<label>{system?"Type and state":weather?"Weather type":atmosphere?"Fog settings":"Event, part or emitter"}<select value={selected} title={group.label} onChange={e=>{showGroup(Number(e.target.value));onDraftChange()}}>
        {groups.map(({label,fields,binding},i)=><option value={i} key={i} title={label}>{(binding&&references[binding.path])||fields.some(f=>draft[f.path])?'• ':''}{label}</option>)}
      </select></label>}
    {binding&&<div className="studio-fields">
      {choices.length>0&&<input type="search" aria-label="Filter compatible tags" placeholder="Filter by name or folder" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>}
      <label>{sourceLabel}<select value={currentTarget} title={currentTarget} onChange={e=>{
        const next={...references};
        if(e.target.value===binding.target)delete next[binding.path];
        else next[binding.path]=e.target.value;
        setReferences(next);onDraftChange();
      }}>
        <option value={binding.target}>{binding.target} (original)</option>
        {currentTarget!==binding.target&&<option value={currentTarget}>{currentTarget}</option>}
        {matches.rows.map(path=><option key={path} value={path}>{path}</option>)}
      </select></label>
      <small role="status">{matches.total
        ? <>Showing {matches.start+1}–{matches.start+matches.rows.length} of {matches.total} alternatives. Preview checks the working tag.</>
        : query.trim()?'No other matches. Clear the filter to see more.':'No other compatible map tags found.'}</small>
      {matches.lastPage>0&&<div className="actions">
        <button type="button" disabled={!matches.index} onClick={()=>setPage(matches.index-1)}>Previous tags</button>
        <button type="button" disabled={matches.index===matches.lastPage} onClick={()=>setPage(matches.index+1)}>Next tags</button>
      </div>}
    </div>}
    {Object.keys(references).length>0&&<details>
      <summary>Review link changes ({Object.keys(references).length})</summary>
      {groups.map(({binding,label},i)=>binding&&references[binding.path]&&<div key={i} style={{overflowWrap:'anywhere'}}>
        <button type="button" onClick={()=>{showGroup(i);onDraftChange()}}>{label}</button>
        <p>{binding.target} → {references[binding.path]}</p>
      </div>)}
    </details>}
    {context.class==='effe'&&binding&&<div className="actions">
      {['Duplicate','Remove'].map((action,i)=><button key={action} type="button"
        disabled={!!count||!context.tagSha256}
        title={count?'Accept or reset value changes first':i?'Preview removal from this event':'Preview a copy at the end of this event'}
        onClick={()=>context.tagSha256&&onPreview({kind:'particleEdit',changes:{},sourceSha256:context.tagSha256,structure:{path:binding.path,remove:i===1}})}>
        {action} {group.particle?'emitter':'part'}
      </button>)}
    </div>}
    {binding?.target.endsWith('.damage_effect')&&<small>Changing this part can alter damage and knockback for every use of the effect.</small>}
    {group.physics && (openPhysics ? <button type="button" disabled={count>0} title={count?'Accept or reset changes before switching tags':group.physics} onClick={openPhysics}>{system&&group.fields.some(f=>fieldName(f.path)==='initial_particle_count')?'Open system physics':'Open particle physics'}</button> :
      <p role="status">No unique match in this map. Search Particle physics tags for {group.physics}.</p>)}
    {group.system&&!openParticle&&<p role="status">No unique match in this map. Search Particle system tags for {group.system}.</p>}
    {openParticle&&<button type="button" disabled={count>0} title={count?'Accept or reset changes before switching tags':group.system??group.particle??''} onClick={openParticle}>{group.system?'Open particle system':'Open shared particle'}</button>}
    <div className="studio-fields">
      {group.fields.map(({path,values})=>{
        const name=fieldName(path);
        const initial=values.map(v=>String(Number((v*factor(name)).toFixed(6))));
        const current=draft[path]??initial;
        if(path.startsWith('flags.')) return <label key={path}>
          <input type="checkbox" checked={current[0]==='1'} onChange={event=>{
            const next={...draft};
            const value=event.target.checked?'1':'0';
            if(initial[0]===value) delete next[path]; else next[path]=[value];
            setDraft(next);onDraftChange();
          }}/>{labels[name]}
        </label>;
        return <div key={path} style={{minWidth:0}}>
          <strong>{system&&name==='radius'?'Starting radius (units)':labels[name]}</strong>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(72px,100%),1fr))',gap:4}}>
            {channels(name,values.length).map((channel,i)=><label key={i}>{channel}
              <input type="number" aria-label={(labels[name]+' '+channel).trim()} step={integer(name)?1:'any'}
                min={signed(name,weather||system)?undefined:0} max={maximum(name,weather||system)} value={current[i]} onChange={event=>{
                  const next={...draft};
                  const parts=[...current];
                  parts[i]=event.target.value;
                  if(parts.every((v,j)=>v.trim()!==''&&Number(v)===Number(initial[j]))) delete next[path];
                  else next[path]=parts;
                  setDraft(next);onDraftChange();
                }}/>
            </label>)}
          </div>
        </div>;
      })}
    </div>
    {group.fields.some(f=>fieldName(f.path)==='tint_lower_bound')&&<p className="subtle">Tint channels range from 0 to 1. Alpha controls opacity.</p>}
    {issue&&<p role="alert">{issue}</p>}
    <button type="button" disabled={!count||!!issue||!context.tagSha256} onClick={()=>{
      if(context.tagSha256) onPreview({kind:'particleEdit',sourceSha256:context.tagSha256,changes,references});
    }}>Preview {physics?'physics':atmosphere?'weather':context.class==='effe'?'effect':'particle'} changes ({count})</button>
    <button type="button" disabled={!(binding&&references[binding.path])&&!group.fields.some(f=>draft[f.path])} onClick={()=>{
      if(binding){const links={...references};delete links[binding.path];setReferences(links)}
      const next={...draft}; for(const f of group.fields) delete next[f.path];setDraft(next);onDraftChange();
    }}>Reset this group</button>
  </fieldset>;
}
