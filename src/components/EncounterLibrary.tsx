import {useState} from 'react';
import {actorKey,applyEncounter,encounterPreset,type EncounterPreset,type EnemyType,type FirefightConfig} from '../firefight';

const key='spark.firefight.encounters.v1';
function read():EncounterPreset[]{
  const items:EncounterPreset[]=JSON.parse(localStorage.getItem(key)??'[]');
  if(!Array.isArray(items)||items.some(p=>!p?.name||!p.waves?.length||!Array.isArray(p.enemies)||!Array.isArray(p.zones)))
    throw Error('Saved waves could not be read. Your presets have been left unchanged.');
  return items;
}

export function EncounterLibrary({config,available,change,busy}:{
  config:FirefightConfig;available:EnemyType[];change:(next:FirefightConfig,description:string)=>void;busy:boolean
}){
  const [items,setItems]=useState<EncounterPreset[]>([]);
  const [selected,select]=useState('');
  const [name,setName]=useState('');
  const [wave,setWave]=useState('');
  const [message,notify]=useState('');
  const [actors,setActors]=useState(new Map<string,string>());
  const [zones,setZones]=useState(new Map<string,string>());
  const [removing,remove]=useState(false);
  const preset=items.find(p=>p.name===selected);
  function choose(value:string){
    select(value);setActors(new Map());setZones(new Map());remove(false);notify('');setName('');
  }
  function attempt(action:()=>void){
    try{action();}catch(error){notify(error instanceof DOMException?'Cannot access local presets. Check storage space and permissions.':String(error instanceof Error?error.message:error));}
  }
  function update(action:'save'|'rename'|'delete'){
    const fresh=read();
    const title=name.trim();
    if(action!=='delete'&&(!title||fresh.some(p=>p.name.toLowerCase()===title.toLowerCase())))throw Error('Enter a new, unique preset name.');
    if(action!=='save'&&(!preset||JSON.stringify(fresh.find(p=>p.name===selected))!==JSON.stringify(preset)))
      throw Error('This preset changed in another window. Close and reopen Saved waves.');
    const next=action==='save'?[...fresh,encounterPreset(config,title,wave)]:
      action==='rename'?fresh.map(p=>p.name===selected?{...p,name:title}:p):fresh.filter(p=>p.name!==selected);
    localStorage.setItem(key,JSON.stringify(next));
    setItems(next);choose(action==='delete'?'':title);notify(action==='delete'?'Preset removed. Placed waves stay in your maps.':'Saved on this device.');
  }
  const choices=new Map(available.map(e=>[actorKey(e.actorVariantPath),e]));
  return <details onToggle={event=>{if(event.currentTarget.open)attempt(()=>{setItems(read());choose('');setWave('');});}}>
    <summary>Saved waves · reuse across maps</summary>
    <label>Save from this round
      <select value={wave} onChange={e=>setWave(e.target.value)}>
        <option value="">All waves</option>
        {config.waves.map((w,i)=><option key={w.id} value={w.id}>{i+1} · {w.name}</option>)}
      </select>
    </label>
    <div className="analysis-actions">
      <input aria-label="Wave preset name" placeholder="Preset name" maxLength={80} value={name} onChange={e=>setName(e.target.value)}/>
      <button disabled={busy||!name.trim()} onClick={()=>attempt(()=>update('save'))}>Save as new preset</button>
    </div>
    {!!items.length&&<label>Saved on this device
      <select value={selected} onChange={e=>choose(e.target.value)}>
        <option value="">Choose a preset…</option>
        {items.map(p=><option key={p.name} value={p.name}>{p.name} · {p.waves.length} waves</option>)}
      </select>
    </label>}
    {preset&&<>
      <p>{preset.waves.map(w=>w.name).join(' → ')}</p>
      <small>Includes enemy groups, points and wave settings. This map keeps its own rules, equipment and spawn locations.</small>
      {preset.enemies.map(e=><label key={e.id}>{e.name} · {e.points} points
        <select value={actors.get(e.id)??(choices.has(actorKey(e.actorVariantPath))?actorKey(e.actorVariantPath):'')}
          onChange={event=>setActors(new Map(actors).set(e.id,event.target.value))}>
          <option disabled value="">Missing here · choose another enemy</option>
          {[...choices].map(([path,item])=><option key={path} value={path}>{item.name} · {item.actorVariantPath}</option>)}
        </select>
      </label>)}
      {preset.zones.map(z=><label key={z.id}>Original zone {z.number}
        <select value={zones.get(z.id)??''} onChange={event=>setZones(new Map(zones).set(z.id,event.target.value))}>
          <option disabled value="">Choose a spawn zone here…</option>
          {config.spawnZones.map((zone,i)=>zone.enabled&&<option key={zone.id} value={zone.id}>Zone {i+1} · {zone.position.join(', ')}</option>)}
        </select>
      </label>)}
      <div className="analysis-actions">
        {[true,false].map(append=><button key={String(append)} disabled={busy} onClick={()=>attempt(()=>{
          const next=applyEncounter(config,preset,available,actors,zones,append);
          notify('');change(next,(append?'Append waves · ':'Replace waves · ')+preset.name);
        })}>{append?'Append waves':'Replace waves'}</button>)}
        <button disabled={!name.trim()} onClick={()=>attempt(()=>update('rename'))}>Rename preset</button>
        <button onClick={()=>removing?attempt(()=>update('delete')):remove(true)}>{removing?'Confirm removal':'Remove preset'}</button>
        {removing&&<button onClick={()=>remove(false)}>Cancel</button>}
      </div>
    </>}
    {message&&<p role="status">{message}</p>}
  </details>;
}
