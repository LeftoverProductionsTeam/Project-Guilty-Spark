import { native } from '../api';
import { readKits, type KitListing } from '../kitAssets';
import { sameKitFolder } from '../viewportAssets';
import { CLASSIC_GAME_MODES, spawnModeFilters, validSpawnForMode } from '../haloGametypeScenario';
import { forgeModes } from '../forge';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MapInspection, Project, Vec3 } from '../types';
import { timedPowerup, applyPickupSettings, type PickupSetting, pickupStartPlan, createPowerup, duplicatePowerup, pickupFileMatches, PICKUP_PAGE_SIZE, POWERUP_EFFECTS, validatePowerups } from '../powerups';
import type { CustomPowerup } from '../powerups';
import { useMapState } from '../mapSession';
import { Notice, NumberField } from './ui';
function TextField({
  label,
  value,
  onCommit,
  list,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => boolean;
  list?: string;
}) {
  const [draft, setDraft] = useState(value);
  const cancel = useRef(false);
  useEffect(() => setDraft(value), [value]);
  return (
    <label>
      {label}
      <input
        aria-label={label}
        list={list}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const next = draft.trim();
          setDraft(!cancel.current && next !== value && onCommit(next) ? next : value);
          cancel.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            cancel.current = true;
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
export function PickupModeChoices({gameModes,onChange}:{gameModes:string[];onChange:(modes:string[])=>void}){
  return <>{CLASSIC_GAME_MODES.map(mode=>{
    const checked=validSpawnForMode({gameModes},mode);
    return <label key={mode}><input type="checkbox" checked={checked}
      disabled={checked&&gameModes.length===1&&!gameModes.includes('allGames')}
      onChange={e=>{
        const next=spawnModeFilters({gameModes},mode,e.target.checked);
        if(next.length)onChange(next);
      }}/>{mode==='slayer'?'Slayer / Team Slayer':forgeModes[mode]}</label>;
  })}</>;
}

function PickupFiles({projectId,root,onPick}:{projectId:string;root:string;onPick:(key:'modelTag'|'pickupSound',file:string)=>void}){
  const [kind,setKind]=useState<'model'|'sound'>('model');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const [listing,setListing]=useState<KitListing[1]>();
  const [error,setError]=useState('');
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    let current=true;
    setListing(undefined);setError('');setPage(0);
    readKits(projectId,root).then(rows=>{
      if(!current)return;
      const found=rows.find(([path])=>sameKitFolder(root,path));
      if(found)setListing(found[1]);
      else setError('Save your build target and check its tags folder in Build & playtest.');
    },err=>{if(current)setError(String(err))});
    return ()=>{current=false};
  },[projectId,root,revision]);
  const results=useMemo(()=>pickupFileMatches(listing?.tags??[],kind,query,page),[listing,kind,query,page]);
  return <div className="pickup-files">
    <div className="analysis-actions">
      <select aria-label="Pickup file type" value={kind} onChange={e=>{setKind(e.target.value==='model'?'model':'sound');setQuery('');setPage(0)}}>
        <option value="model">Models</option><option value="sound">Sounds</option>
      </select>
      <button type="button" disabled={!listing&&!error} onClick={()=>refresh(n=>n+1)}>Rescan</button>
    </div>
    <input type="search" aria-label="Search pickup files" placeholder="Search name or folder…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
    {error?<Notice tone="error">{error}</Notice>:!listing?<small role="status">Reading build folder…</small>:<>
      <div key={kind+':'+page+':'+query} className="pickup-file-list">{results.files.map(path=>
        <button type="button" key={path} title={path} onClick={()=>onPick(kind==='model'?'modelTag':'pickupSound',path)}>{path}</button>)}</div>
      {!results.files.length&&<small>No matching {kind} files in the scanned tags.</small>}
      {(page>0||results.more)&&<div className="analysis-actions">
        <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <small role="status">Matches {page*PICKUP_PAGE_SIZE+1}–{page*PICKUP_PAGE_SIZE+results.files.length}</small>
        <button type="button" disabled={!results.more} onClick={()=>setPage(page+1)}>Next</button>
      </div>}
      {(listing.truncated||listing.skipped>0)&&<small role="status">The folder scan was incomplete.
        {listing.skipped>0&&` Skipped entries: ${listing.skipped}.`} Check the build folder and rescan or enter a known relative path below.</small>}
    </>}
  </div>;
}

const pickupFields: [PickupSetting,string][]=[
  ['durationSeconds','Duration'],['respawnSeconds','Respawn'],['modelTag','Model'],['pickupSound','Sound']
];
function CopyPickupSettings({current,items,save}:{current:CustomPowerup;items:CustomPowerup[];
  save:(items:CustomPowerup[],label:string)=>boolean|undefined}){
  const [fields,setFields]=useState<PickupSetting[]>(['respawnSeconds']);
  const [targets,setTargets]=useState<Set<string>>(()=>new Set());
  const peers=items.filter(p=>p.id!==current.id&&p.effect===current.effect);
  if(!peers.length)return null;
  const next=applyPickupSettings(items,current.id,fields,targets);
  const count=next.filter((p,i)=>p!==items[i]).length;
  return <details>
    <summary>Copy settings to similar pickups</summary>
    <small>Only pickups with this effect are listed. Locations and game modes stay the same.</small>
    <div className="button-row">
      {pickupFields.map(([key,label])=>key==='durationSeconds'&&!timedPowerup(current.effect)?null:
        <label key={key}><input type="checkbox" checked={fields.includes(key)}
          onChange={e=>setFields(e.target.checked?[...fields,key]:fields.filter(k=>k!==key))}/>
          {label} · {key==='respawnSeconds'||key==='durationSeconds'?current[key]+'s':current[key]?.split(/[\\/]/).pop()||'Default'}
        </label>)}
    </div>
    <div className="button-row">
      <button type="button" onClick={()=>setTargets(new Set(peers.map(p=>p.id)))}>Select all {peers.length}</button>
      <button type="button" onClick={()=>setTargets(new Set())}>Clear selection</button>
    </div>
    <div className="volume-set-items">
      {items.map((p,i)=>p===current||p.effect!==current.effect?null:
        <label key={p.id}><input type="checkbox" checked={targets.has(p.id)}
          onChange={e=>{const selected=new Set(targets);if(e.target.checked)selected.add(p.id);else selected.delete(p.id);setTargets(selected);}}/>
          {i+1} · {p.name} ({p.position.map(v=>+v.toFixed(2)).join(', ')})
        </label>)}
    </div>
    <button type="button" disabled={!count} onClick={()=>{
      if(save(next,'Copy power-up settings'))setTargets(new Set());
    }}>{count?'Apply to '+count+(count===1?' pickup':' pickups'):'No changes selected'}</button>
  </details>;
}
function PickupStarts({project,current,onCopy}:{project:Project;current:CustomPowerup;onCopy:(copies:CustomPowerup[])=>void}){
  const [team,setTeam]=useState<number|null>(null);
  const doc=project.quickForge;
  const items=project.powerups??[];
  const plan=useMemo(()=>pickupStartPlan(current,items,doc?.spawns??[],team),[current,items,doc?.spawns,team]);
  if(!doc||doc.native||['campaign','firefight','zombie'].includes(doc.gameMode))return null;
  const remaining=64-items.length;
  return <details>
    <summary>Copy to player starts</summary>
    <label>Starts <select value={team??'all'} onChange={e=>setTeam(e.target.value==='all'?null:Number(e.target.value))}>
      <option value="all">All teams</option>
      {[...new Set(doc.spawns.map(s=>s.team))].sort((a,b)=>a-b).map(id=>
        <option key={id} value={id}>{id===0?'Red':id===1?'Blue':'Team '+id}</option>)}
    </select></label>
    <small>Copies appear only in matching game modes. Occupied starts are skipped. Players from either team can collect them.</small>
    {!plan.length?<p>No free starts match these teams and game modes.</p>:plan.length>remaining?
      <p role="alert">{plan.length} copies need more than the {remaining} remaining slots. Choose fewer starts or remove pickups.</p>:
      <button type="button" onClick={()=>onCopy(plan.map(row=>({...duplicatePowerup(current),...row})))}>
        Copy to {plan.length} {plan.length===1?'start':'starts'}
      </button>}
  </details>;
}
export default function PowerupStudio({
  kitTarget, pendingKit,
  project,
  inspection,
  edit,
  onBuild, inlineId, onSelect, onDuplicate,
}: {
  kitTarget?:string|null; pendingKit?:boolean;
  project: Project;
  inspection: MapInspection | null;
  edit: (next: Project, description: string) => boolean|void;
  onBuild: () => void; inlineId?:string; onDuplicate?:()=>void; onSelect?:(id:string)=>void;
}) {
  const [browse,setBrowse]=useState(false);
  const items = project.powerups ?? [],
    [selected, select] = useMapState(project.id, 'custom-powerup-selection', ''),
    [error, setError] = useState('');
  const current = items.find((p) => p.id === (inlineId??selected)) ?? items[0];
  function save(next: CustomPowerup[], description: string) {
    const problems = validatePowerups(next);
    if (problems.length) {
      setError(problems.join(' '));
      return;
    }
    setError('');
    return edit({ ...project, powerups: next }, description)!==false;
  }
  function update(patch: Partial<CustomPowerup>) {
    return !!current && save(
        items.map((p) => (p.id === current.id ? { ...p, ...patch } : p)),
        'Edit custom power-up',
      ) === true;
  }
  const origin: Vec3 = project.quickForge?.spawns[0]?.position ??
    project.scene.find((o) => o.kind.toLowerCase().includes('player'))?.position ?? [0, 0, 0];
  const modelList = `powerup-models-${project.id}`,
    soundList = `powerup-sounds-${project.id}`;
  return (
    <section className="analysis-card powerup-studio" aria-label="Custom power-ups">
      {!inlineId&&<>
      <h2>Custom power-ups</h2>
      <p>
        Create a real Halo 1 equipment pickup with its own effect, duration, respawn, model and sound. Each
        recipe belongs to this map and uses its undo history.
      </p>
      <div className="analysis-actions">
        <button
          disabled={items.length >= 64}
          onClick={() => {
            const next = createPowerup(origin);
            save([...items, next], 'Create custom power-up');
            select(next.id);
          }}
        >
          Add custom power-up
        </button>
        <button disabled={!items.length} onClick={onBuild}>
          Build map with power-ups
        </button>
      </div>
      {!!items.length && (
        <label>
          Power-up
          <select
            aria-label="Custom power-up"
            value={current?.id ?? ''}
            onChange={(e) => select(e.target.value)}
          >
            {items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      </>}
      {current && (
        <div key={current.id} className="powerup-fields">
          <TextField label="Power-up name" value={current.name} onCommit={(name) => update({ name })} />
          <label>
            Native effect
            <select
              aria-label="Power-up effect"
              value={current.effect}
              onChange={(e) => update({ effect: e.target.value as CustomPowerup['effect'] })}
            >
              {POWERUP_EFFECTS.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </select>
          </label>
          {current.effect==='overshield'&&<small>Overshields add shield charge. The game controls how fast it drains.</small>}
          {current.effect==='doubleSpeed'&&<small>Experimental in Halo CE. Speed can affect the whole match.</small>}
          {timedPowerup(current.effect)&&<NumberField
            label="Power-up duration (seconds)"
            value={current.durationSeconds}
            min={1}
            max={600}
            step={1}
            onCommit={(durationSeconds) => update({ durationSeconds })}
          />}
          <NumberField
            label="Power-up respawn (seconds)"
            value={current.respawnSeconds}
            min={1}
            max={3600}
            step={1}
            onCommit={(respawnSeconds) => {
              if (Number.isInteger(respawnSeconds)) update({ respawnSeconds });
              else setError('Respawn uses whole seconds.');
            }}
          />
          <fieldset className="forge-pickup-modes">
            <legend>Pickup game modes</legend>
            <PickupModeChoices gameModes={current.pickupModes??['allGames']} onChange={pickupModes=>update({pickupModes})}/>
          </fieldset>
          <div className="vector-fields">
            {(['X', 'Y', 'Z'] as const).map((axis, i) => (
              <NumberField
                key={axis}
                label={`Power-up position ${axis}`}
                value={current.position[i]}
                min={-4096}
                max={4096}
                onCommit={(n) =>
                  update({ position: current.position.map((v, j) => (i === j ? n : v)) as Vec3 })
                }
              />
            ))}
          </div>
          <NumberField
            label="Power-up facing (degrees)"
            value={current.facingDegrees}
            min={-360}
            max={360}
            onCommit={(facingDegrees) => update({ facingDegrees })}
          />
          <label>
            <input
              type="checkbox"
              checked={current.levitate}
              onChange={(e) => update({ levitate: e.target.checked })}
            />
            Levitate at this position
          </label>
          <button onClick={() => update({ position: [...origin] })}>Use first player spawn position</button>
          <CopyPickupSettings key={current.effect} current={current} items={items} save={save}/>
          <PickupStarts project={project} current={current} onCopy={copies=>save([...items,...copies],'Copy power-up to player starts')}/>
          {native&&(pendingKit?<small>Save your build target to browse its tags.</small>:kitTarget?<button type="button"
            aria-expanded={browse} onClick={()=>setBrowse(!browse)}>{browse?'Close file browser':'Browse models and sounds'}</button>
            :<button type="button" onClick={onBuild}>Set up build tags</button>)}
          {native&&browse&&kitTarget&&!pendingKit&&<PickupFiles key={project.id+':'+kitTarget} projectId={project.id} root={kitTarget}
            onPick={(key,file)=>{if(update({[key]:file}))setBrowse(false)}}/>}
          <TextField
            label="Power-up model tag"
            list={modelList}
            value={current.modelTag ?? ''}
            onCommit={(value) => update({ modelTag: value || null })}
          />
          <TextField
            label="Power-up pickup sound"
            list={soundList}
            value={current.pickupSound ?? ''}
            onCommit={(value) => update({ pickupSound: value || null })}
          />
          <datalist id={modelList}>
            {inspection?.tags
              .filter((t) => t.class === 'mod2' || t.class === 'mode')
              .map((t) => (
                <option key={t.id} value={`${t.path}.${t.class === 'mod2' ? 'gbxmodel' : 'model'}`} />
              ))}
          </datalist>
          <datalist id={soundList}>
            {inspection?.tags
              .filter((t) => t.class === 'snd!')
              .map((t) => (
                <option key={t.id} value={`${t.path}.sound`} />
              ))}
          </datalist>
          <p className="subtle">
            Leave model and sound blank to use the native effect’s pickup. Custom paths must name editable
            tags in this map’s build tagset, including .gbxmodel/.model or .sound.
          </p>
          <div className="analysis-actions">
            <button
              disabled={items.length >= 64}
              onClick={() => {
                if(onDuplicate){onDuplicate();return;}
                const copy=duplicatePowerup(current);
                if(save([...items,copy],'Duplicate custom power-up')){select(copy.id);onSelect?.(copy.id);}
              }}
            >
              Duplicate power-up
            </button>
            <button
              onClick={() => {
                if(!save(
                  items.filter((p) => p.id !== current.id),
                  'Remove custom power-up',
                ))return;
                select('');onSelect?.('');
              }}
            >
              Remove power-up
            </button>
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {!inlineId&&<Notice>
        Rebuild the map to play your changes. Respawn controls when the item returns to the map.
        Game rules can override the interval.
      </Notice>}
    </section>
  );
}
