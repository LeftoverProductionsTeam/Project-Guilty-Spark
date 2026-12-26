import {useState} from 'react';
import type {NativeOperation, NativeTagContext} from '../nativeOperations';

const labels: Record<string,string> = {
  skip_fraction:'Skip chance (%)', delay_bounds:'Delay (s)', duration_bounds:'Duration (s)',
  count:'Particle count', distribution_radius:'Spawn radius', velocity:'Speed (units/s)',
  velocity_cone_angle:'Spread (°)', angular_velocity:'Spin (°/s)', radius:'Particle radius',
  tint_lower_bound:'First tint', tint_upper_bound:'Second tint', relative_offset:'Position offset',
  lifespan:'Lifetime (s)', fade_in_time:'Fade in (s)', fade_out_time:'Fade out (s)',
  minimum_size:'Minimum size (px)', radius_animation:'Radius multiplier', animation_rate:'Animation (fps)',
  fade_start_size:'Fade starts (px)', fade_end_size:'Fade ends (px)',
};
const fieldName = (path:string) => path.slice(path.lastIndexOf('.')+1);
const factor = (name:string) => name==='skip_fraction'?100:1;
const channels = (name:string,size:number) => size===4?['Alpha','Red','Green','Blue']:size===3?['X','Y','Z']:
  size===2?(name==='radius_animation'?['Start','End']:['Min','Max']):[''];
const maximum = (name:string) => name.startsWith('tint_')?1:name==='count'?255:name==='animation_rate'?90:
  name==='velocity_cone_angle'?180:name==='skip_fraction'?100:undefined;
const signed = (name:string) => ['angular_velocity','relative_offset','velocity'].includes(name);

export default function NativeParticles({particleLink,context,blocked,onPreview,onDraftChange}:{
  particleLink?:(path:string)=>(()=>void)|undefined;
  context:NativeTagContext; blocked:boolean; onPreview:(operation:NativeOperation)=>void; onDraftChange:()=>void;
}) {
  const groups=context.particleGroups??[];
  const [selected,select]=useState(0);
  const [draft,setDraft]=useState<Record<string,string[]>>({});
  const group=groups[selected];
  if(!group) return <p>This effect has no events to edit.</p>;
  const openParticle=group.particle?particleLink?.(group.particle):undefined;
  const changes:Record<string,number[]>={};
  let issue='';
  for(const [path,raw] of Object.entries(draft)){
    const name=fieldName(path);
    const numbers=raw.map(Number);
    if(raw.some((text,i)=>!text.trim() || !Number.isFinite(Math.fround(numbers[i])) ||
      (!signed(name)&&numbers[i]<0) || numbers[i]>(maximum(name)??Infinity) ||
      (name==='count'&&!Number.isInteger(numbers[i])) ||
      (['fade_start_size','fade_end_size','radius_animation'].includes(name)&&numbers[i]===0))){
      issue=name==='count'?'Use whole particle counts from 0 to 255. Larger counts wrap in Forerunner.':'Check '+labels[name]+'. Use the limits on each input. Fade sizes and radius multipliers must be positive.';
    }else if(raw.length===2 && name!=='radius_animation' && numbers[0]>numbers[1]){
      issue=labels[name]+' needs a minimum no greater than the maximum.';
    }
    changes[path]=numbers.map(n=>n/factor(name));
  }
  const count=Object.keys(changes).length;
  if(count>128) issue='Review up to 128 changes at once. Reset a group to reduce the selection.';
  return <fieldset className="native-control-settings" disabled={blocked || !!context.editIssue}>
    <legend>{context.class==='part'?'Particle appearance':'Effect timing and particles'}</legend>
    {context.class==='part'?<p className="subtle">Changes affect every effect using this particle.</p>:
      <label>Event or emitter<select value={selected} title={group.label} onChange={e=>select(Number(e.target.value))}>
        {groups.map(({label,fields},i)=><option value={i} key={i} title={label}>{fields.some(f=>draft[f.path])?'• ':''}{label}</option>)}
      </select></label>}
    {openParticle&&<button type="button" disabled={count>0} title={count?'Accept or reset changes before switching tags':group.particle??''} onClick={openParticle}>Open shared particle</button>}
    <div className="studio-fields">
      {group.fields.map(({path,values})=>{
        const name=fieldName(path);
        const initial=values.map(v=>String(Number((v*factor(name)).toFixed(6))));
        const current=draft[path]??initial;
        return <div key={path} style={{minWidth:0}}>
          <strong>{labels[name]}</strong>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(72px,100%),1fr))',gap:4}}>
            {channels(name,values.length).map((channel,i)=><label key={i}>{channel}
              <input type="number" aria-label={(labels[name]+' '+channel).trim()} step={name==='count'?1:'any'}
                min={signed(name)?undefined:0} max={maximum(name)} value={current[i]} onChange={event=>{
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
      if(context.tagSha256) onPreview({kind:'particleEdit',sourceSha256:context.tagSha256,changes});
    }}>Preview particle changes ({count})</button>
    <button type="button" disabled={!group.fields.some(f=>draft[f.path])} onClick={()=>{
      const next={...draft}; for(const f of group.fields) delete next[f.path];setDraft(next);onDraftChange();
    }}>Reset this group</button>
  </fieldset>;
}
