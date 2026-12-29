import {EncounterLibrary} from './EncounterLibrary';
import {useWorkspaceFileActions} from './WorkspacePanels';
import { useEffect, useMemo, useRef, useState } from 'react';
import NativePlayerProfileEditor from './NativePlayerProfileEditor';
import MapSourceDrop from './MapSourceDrop';
import { ArrowDown, ArrowUp, Copy, Plus, ShieldCheck, Trash2, Play, Flag, Download } from 'lucide-react';
import { useMapSpawnZones, hudDefaults, resizeFirefightWaves, wavePopulation, isSoloSurvivalMode, defaultNativePlayerProfile, nativeFirefightHudSource, reconcileFirefightSource, type NativePlayerProfile } from '../firefight';
import { beginProjectMutation } from '../projectMutation';
import { attachAssetImport, prepareFirefightImports } from '../nativeAssetImport';
import { importSurvivalRules, reviewWaveEvents, exportHaloCeFirefightRound, matchGeneratedFirefightGroups, reviseSurvivalRules, scriptManifest, firefightSourceIssue, attachNativeFirefightRound, nativeSoloFirefightRules } from '../haloScript';
import { sourceZip } from '../sourceZip';
import {useMapState} from '../mapSession';
import { call, native } from '../api';
import type { QuickForgeBuildReceipt } from '../forge';
import type {
  FirefightCatalog,
  FirefightConfig,
  FirefightSimulation,
  FirefightValidation,
  SpawnZone,
} from '../firefight';
import type { LibraryEntry, Project } from '../types';
import { Notice, NumberField, PageTitle, Pill } from './ui';

import {setWaveSupply,waveSupplyOwners} from '../nativeLogic';

function WaveReleases({project,busy,edit,doors=false}:{doors?:boolean;project:Project;busy:boolean;edit:(next:Project,label:string)=>void}){
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState('');
  const [assigned,setAssigned]=useState(false);
  const [page,setPage]=useState(0);
  const [problem,setProblem]=useState('');
  const doc=project.quickForge!,waves=project.firefight!.waves.slice(0,32);
  const owners=useMemo(()=>open?waveSupplyOwners(doc,doors):new Map<string,{wave:number;round:number;custom?:string}>(),[doc.logic,doors,open]);
  const noun=doors?'machine':'pickup',start=doors?'No wave action':'Available from the start';
  const pickups=useMemo(()=>doc.placements.filter(p=>doors?p.tagClass==='mach':p.tagClass==='weap'||p.tagClass==='eqip'),[doc.placements,doors]);
  const query=search.trim().toLowerCase();
  const matches=open?pickups.filter(p=>(!assigned||owners.has(p.id))&&(!query||(p.name+' '+p.tagPath).toLowerCase().includes(query))):[];
  const batch=matches.filter(p=>!p.locked&&!owners.get(p.id)?.custom).map(p=>p.id);
  const [chosenRound,setChosenRound]=useState(1);
  const rounds=Math.min(32,project.firefight!.rounds);
  const batchRound=Math.min(chosenRound,rounds);
  const sets=project.firefight!.setCount??1,perSet=project.firefight!.rounds/sets;
  const roundChoices=Array.from({length:rounds},(_,i)=><option key={i} value={i+1}>
    {sets>1?'Set '+(Math.floor(i/perSet)+1)+' · Round '+(i%perSet+1):'Round '+(i+1)}
  </option>);
  function assign(ids:string|string[],waveId:string,round:number){
    try{
      const next=setWaveSupply(project,ids,waveId,round,doors);
      if(next!==project)edit(next,doors?'Change wave doors':'Change wave supplies');
      setProblem('');
    }catch(error){setProblem(error instanceof Error?error.message:String(error));}
  }
  const last=Math.max(0,Math.ceil(matches.length/8)-1),current=Math.min(last,page);
  return <details className="forge-details" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{doors?'Doors and machines · '+pickups.length:'Map pickups · '+pickups.length+' weapons and equipment'}</summary>
    {open&&<>
      <p className="subtle">{doors?'When the wave clears, a powered door that starts closed stays open if this is its only action and no switch controls it. Other machines move to their end position.':'Hide a pickup until a wave clears in the selected round. It appears once where you placed it.'} Prepare the native solo round and build to play.</p>
      {doc.logic?.manualSource!=null&&<Notice>Return to visual events in Logic / Events to edit wave actions.</Notice>}
      {!pickups.length?<p>Place {doors?'a door or machine':'a weapon or equipment'} from the Asset Library in the Level Editor first.</p>:<>
        <div className="button-row">
          <input type="search" aria-label={doors?"Find doors and machines":"Find map pickups"} placeholder={"Find a "+noun+"…"} value={search}
            onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
          <label><input type="checkbox" checked={assigned} onChange={e=>{setAssigned(e.target.checked);setPage(0);}}/>Assigned only</label>
        </div>
        {batch.length>1&&<label>All {batch.length} editable matches across pages
          {rounds>1&&<select aria-label={"Round for matching "+noun+"s"} disabled={busy||doc.logic?.manualSource!=null} value={batchRound} onChange={e=>setChosenRound(Number(e.target.value))}>{roundChoices}</select>}
          <select disabled={busy||doc.logic?.manualSource!=null} value="choose" onChange={e=>assign(batch,e.target.value,batchRound)}>
            <option disabled value="choose">Change all matching {noun}s…</option>
            <option value="">{start}</option>
            {waves.map((wave,i)=><option key={wave.id} value={wave.id}>After wave {i+1} · {wave.name}</option>)}
          </select>
        </label>}
        {!matches.length&&<small>No matching {noun}s. Try another name or clear the filter.</small>}
        {matches.slice(current*8,current*8+8).map(p=>{
          const owner=owners.get(p.id);
          const unavailable=owner&&!waves[owner.wave-1];
          return <label key={p.id} title={p.tagPath}>{p.name} · {p.position.map(v=>Number(v.toFixed(1))).join(', ')}
            {owner?.custom?<small>Review “{owner.custom}” in Logic / Events</small>:
              <>
              {owner&&!unavailable&&(rounds>1||owner.round>rounds)&&<select aria-label={(doors?'Opening round for ':'Release round for ')+p.name} value={owner.round}
                disabled={busy||p.locked||doc.logic?.manualSource!=null}
                onChange={e=>assign(p.id,waves[owner.wave-1].id,Number(e.target.value))}>
                {owner.round>rounds&&<option value={owner.round} disabled>Choose a new round</option>}
                {roundChoices}
              </select>}
              <select aria-label={(doors?'Opening wave for ':'Release wave for ')+p.name} disabled={busy||p.locked||doc.logic?.manualSource!=null}
                value={unavailable?'missing':owner?waves[owner.wave-1].id:''}
                onChange={e=>assign(p.id,e.target.value,owner?.round??1)}>
                <option value="">{start}</option>
                {unavailable&&<option disabled value="missing">Choose another wave</option>}
                {waves.map((wave,i)=><option key={wave.id} value={wave.id}>After wave {i+1} · {wave.name}</option>)}
              </select></>}
            {p.locked&&<small>Unlock this {noun} in the Level Editor.</small>}
          </label>;
        })}
        {last>0&&<div className="button-row">
          <button type="button" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button>
          <span>{current+1} / {last+1}</span>
          <button type="button" disabled={current===last} onClick={()=>setPage(current+1)}>Next</button>
        </div>}
        {problem&&<p role="alert">{problem}</p>}
      </>}
    </>}
  </details>;
}

export default function Firefight({
  project,
  entries,
  edit,
  onSave,
  compact = false,
  selectedZone,
  onSelectZone,
}: {
  project: Project;
  entries: LibraryEntry[];
  edit: (project: Project, description: string) => boolean | void;
  onSave?: () => Promise<void>;
  compact?: boolean;
  selectedZone?: string | null;
  onSelectZone?: (id: string) => void;
}) {
  const sources = entries.filter((e) => e.version !== null);
  const [sourceId, setSourceId] = useState(
    sources.find((e) => e.sha256 === project.firefight?.sourceSha256)?.id ??
      (project.source ? project.id : sources[0]?.id) ??
      '',
  );
  const [loadedCatalog,setLoadedCatalog]=useState<{id:string;value:FirefightCatalog}|null>(null);
  const catalog=loadedCatalog?.id===sourceId?loadedCatalog.value:null;
  const [actorRemap,setActorRemap]=useState<Record<string,string>>({});
  const [weaponRemap,setWeaponRemap]=useState<Record<string,string>>({});
  const [validation, setValidation] = useState<FirefightValidation | null>(null);
  const [simulation, setSimulation] = useState<FirefightSimulation | null>(null);
  const [previewLimit, setPreviewLimit] = useState(0);
  const [eventOffset, setEventOffset] = useState(0);
  const [timelineError,setTimelineError]=useState('');
  const [waveInputVersion,resetWaveInput]=useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const config = project.firefight;
  const rulesFile=useRef<HTMLInputElement>(null);
  const [review,setReview]=useState<{id:string;before:Project['firefight'];rules:FirefightConfig;events:ReturnType<typeof reviewWaveEvents>;logic:unknown;local:boolean;zones:Map<string,string>}|null>(null);
  useEffect(()=>setReview(null),[project.id,config]);
  async function exportRules(){
    if(!config||busy)return;
    setBusy(true);setError('');
    try{
      const rules=await call<FirefightConfig>('firefight_review_rules',{config});
      if(activeProject.current!==project.id||latestProject.current.firefight!==config)
        throw Error('Rules changed. Export the current rules again.');
      downloadSource(JSON.stringify(rules,null,2),'firefight-authoring.json','application/json');
    }catch(problem){setError(String(problem));}
    finally{setBusy(false);}
  }
  async function reviewRules(file:File){
    setBusy(true);setError('');setReview(null);
    try{
      const input=JSON.parse(await file.text());
      if(input?.schemaVersion!==1||!Array.isArray(input.waves))
        throw Error('Choose firefight-authoring.json from Export rules or the native source folder.');
      const rules=await call<FirefightConfig>('firefight_review_rules',{config:input});
      if(activeProject.current!==project.id||latestProject.current.firefight!==config)
        throw Error('The destination changed. Open the rules file again.');
      const zones=new Map<string,string>();
      for(const wave of rules.waves)for(const group of wave.groups){
        const id=group.spawnZoneId;
        if(id)zones.set(id,config?.spawnZones.some(z=>z.enabled&&z.id===id)?id:'');
      }
      setReview({id:project.id,before:config,rules,zones,local:!!config?.spawnZones.some(z=>z.enabled),events:reviewWaveEvents(project,rules),logic:project.quickForge?.logic});
    }catch(problem){
      setError(problem instanceof SyntaxError?'Choose a valid Firefight rules JSON file.':String(problem));
    }finally{setBusy(false);}
  }
  function applyRules(){
    if(!review||review.id!==project.id||review.before!==config)return;
    try{
      if(review.logic!==project.quickForge?.logic)throw Error('Map events changed. Reopen the rules file to review them again.');
      const incoming=review.local&&config?useMapSpawnZones(review.rules,config.spawnZones,review.zones):review.rules;
      const revision=importSurvivalRules(project,incoming,new Map(review.events.map(row=>[row.key,row.target])));
      if(edit(revision.project,'Import Firefight rules')===false)throw Error('Return to the editing window to import rules.');
      const match=sources.find(row=>row.sha256&&row.sha256===review.rules.sourceSha256);
      if(match)setSourceId(match.id);
      setTimelineError(revision.warning??'');setReview(null);setError('');
    }catch(problem){setError(String(problem));}
  }
  const roundLength = config?.waves.length ?? 0;
  const sets=config?.setCount??1;
  const roundsPerSet=(config?.rounds??1)/sets;
  const population=useMemo(()=>config?.waves.map(wave=>({first:wavePopulation(config,wave,1),last:wavePopulation(config,wave,config.rounds)}))??[],[config]);
  const maxPreview = config?.endless ? 8 : Math.min(8, roundLength * (config?.rounds ?? 1));
  const previewWaves = Math.min(previewLimit || roundLength, maxPreview);
  // Preserve assignments across presentation and pacing edits. Reconfirm ownership on any change.
  const bindingKey=useMemo(()=>JSON.stringify(config && [
    config.sourceSha256,config.enemies.map(e=>[e.id,e.actorVariantPath]),
    config.waves.map(w=>[w.id,w.groups]),config.spawnZones
  ]),[config]);
  const [bindingDraft,setBindingDraft]=useMapState<{configKey:string;names:string[][];activation:'manual'|'startup'}>(project.id,'firefight.nativeEncounterBindings',{configKey:'',names:[],activation:'manual'});
  const nativeBinding=bindingDraft?.configKey===bindingKey&&Array.isArray(bindingDraft.names)&&bindingDraft.names.length===(config?.waves.length??0)&&bindingDraft.names.every((names,w)=>Array.isArray(names)&&names.length===config?.waves[w]?.groups.length&&names.every(name=>typeof name==='string'&&name.length<=31))&&['manual','startup'].includes(bindingDraft.activation)?bindingDraft:{configKey:bindingKey,names:config?.waves.map(wave=>wave.groups.map(()=>''))??[],activation:'manual' as const};
  const [ownershipReviewed,setOwnershipReviewed]=useState(false);
  useEffect(()=>setOwnershipReviewed(false),[config,bindingDraft,sourceId,catalog]);
  const updateBinding=(wave:number,group:number,name:string)=>{setOwnershipReviewed(false);setBindingDraft({...nativeBinding,names:nativeBinding.names.map((names,w)=>w===wave?names.map((value,g)=>g===group?name:value):names)});};
  const tagKey=(path:string)=>path.replaceAll('\\','/').toLowerCase();
  const sourceMatches=!!catalog&&(!config||config.sourceSha256===catalog.defaultConfig.sourceSha256);
  const boundSource=sources.find(entry=>entry.sha256===config?.sourceSha256&&!entry.sessionOnly)
    ??sources.find(entry=>entry.sha256===config?.sourceSha256);
  const {eligibleEnemies,missingActors}=useMemo(()=>{
    const available=new Set(catalog?.enemies.map(enemy=>tagKey(enemy.actorVariantPath)));
    const selected=new Set(config?.enemies.map(enemy=>tagKey(enemy.actorVariantPath)));
    return {
      eligibleEnemies:sourceMatches?(catalog?.enemies??[]).filter(enemy=>!selected.has(tagKey(enemy.actorVariantPath))):[],
      missingActors:catalog?(config?.enemies??[]).filter(enemy=>!available.has(tagKey(enemy.actorVariantPath))):[],
    };
  },[sourceMatches,catalog,config?.enemies]);
  const missingWeapons=[...new Set(config?.nativePlayerProfile?[config.nativePlayerProfile.primaryWeapon,...(config.nativePlayerProfile.secondaryWeapon?[config.nativePlayerProfile.secondaryWeapon]:[])].map(tagKey):[])]
    .filter(path=>catalog&&!(catalog.weapons??[]).some(candidate=>tagKey(candidate)===path));
  const latestProject=useRef(project);latestProject.current=project;
  const activeProject=useRef<string|null>(project.id);
  useEffect(()=>{activeProject.current=project.id;return()=>{activeProject.current=null;};},[project.id]);
  const [sourceExport,setSourceExport]=useState<{receipt:QuickForgeBuildReceipt;input:Project}|null>(null);
  const roundSource=project.quickForge?.logic?.handwrittenSources?.find(source=>source.filename==='gs_firefight.hsc');
  const roundIssue=useMemo(()=>roundSource&&config?firefightSourceIssue(roundSource.content,config):null,[roundSource,config]);
  const editableNativeRound=!!project.quickForge&&!project.quickForge.native&&isSoloSurvivalMode(project.quickForge.gameMode)&&
    ['mccSteam','haloCustomEdition','chupathingyCe'].includes(project.quickForge.runtimeId);
  const prepared=editableNativeRound&&!!config&&!!roundSource&&!roundIssue;
  const canExportSources=native&&!!onSave&&prepared&&!busy;
  const canIncludeAssets=native&&!!onSave&&editableNativeRound&&!!config&&sourceMatches&&!missingActors.length&&!busy;
  const includeAssetsHint=!native?'Recursive source imports require the desktop app.':!onSave?'Use the owning editable window and wait for the current build.':!editableNativeRound?'Open an editable Firefight or Zombie Survival level.':!sourceMatches?'Choose and apply the rules source first.':missingActors.length?'Replace unavailable wave actors before importing.':'Extracts referenced actors, starting weapons and their dependencies from this exact map through installed Invader tools. Originals stay unchanged; native compilation and gameplay remain separate.';
  const retainedRulesImports=(project.nativeAssetImports??[]).filter(binding=>binding.sourceSha256===config?.sourceSha256&&['actv','weap'].includes(binding.tagClass));
  const sourceExportHint=!native?'Native source export is available in the desktop app.':!onSave?'Use the owning editable window and wait for the active build to finish.':roundIssue?roundIssue:!prepared?'Use solo native rules, review the loadout, then Prepare native solo round in this editable level.':'Saves this map and exports geometry, scenario commands, dependencies and HaloScript. Source export does not compile or launch Halo.';
  const staleExport=!!sourceExport&&(sourceExport.receipt.current===false||sourceExport.input.quickForge!==project.quickForge||sourceExport.input.firefight!==config||sourceExport.input.nativeAssetImports!==project.nativeAssetImports);
  useWorkspaceFileActions('firefight:'+project.id,config?[
    {id:'firefight-source-assets',label:'Include Firefight source assets…',hint:includeAssetsHint,disabled:!canIncludeAssets,run:()=>void includeSourceAssets()},
    {id:'firefight-round-source',label:'Export native Firefight round sources…',hint:sourceExportHint,disabled:!canExportSources,run:()=>void exportNativeRound()},
    {id:'firefight-script-plan',label:'Export Firefight script & encounter plan…',hint:'Advanced authoring ZIP only; no generated scenario or playable cache.',disabled:busy,run:()=>exportRound()},
  ]:[]);
  useEffect(()=>{
    let alive=true;setSourceExport(null);
    if(native&&project.quickForge)void call<QuickForgeBuildReceipt|null>('quickforge_build_report',{projectId:project.id})
      .then(receipt=>{if(alive&&receipt?.status==='exported'&&receipt.sources)setSourceExport(previous=>previous??{receipt,input:project});})
      .catch(problem=>{if(alive)setError('Previous source export could not be read: '+String(problem));});
    return()=>{alive=false;};
  },[project.id]);
  useEffect(() => {
    let alive = true;
    setLoadedCatalog(null);
    setError('');
    if (!sourceId) return;
    call<FirefightCatalog>('firefight_catalog', { sourceProjectId: sourceId })
      .then((result) => {
        if (alive) setLoadedCatalog({id:sourceId,value:result});
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [sourceId]);
  useEffect(() => {
    setValidation(null);
    setSimulation(null);
    setEventOffset(0);
  }, [config,sourceId]);
  useEffect(()=>{setActorRemap({});setWeaponRemap({});},[sourceId,config?.sourceSha256]);
  function change(next: FirefightConfig, description: string) {
    try {
      const revision=reviseSurvivalRules(project,next);
      setTimelineError(revision.warning??'');
      edit(revision.project,description);
    }catch(problem){
      resetWaveInput(v=>v+1);setTimelineError(problem instanceof Error?problem.message:String(problem));
    }
  }
  function playerProfile(patch:Partial<NativePlayerProfile>) {
    if(config?.nativePlayerProfile)change({...config,nativePlayerProfile:{...config.nativePlayerProfile,...patch}},'Edit native player loadout');
  }
  function begin(next?: FirefightConfig) {
    if (!catalog || busy) return;
    if (next) {
      change(next, 'Create Firefight authoring rules');
      return;
    }
    const sourceActor = catalog.enemies[0];
    if (!sourceActor) {
      setError('This source contains no audited actor-variant tags. Import a map with actual actv content.');
      return;
    }
    const first = {...sourceActor,id:crypto.randomUUID()};
    const spawn = project.quickForge?.spawns[0]?.position ?? [0, 0, 0.2];
    change(
      {
        ...catalog.defaultConfig,
        title: `${project.title} · ${project.quickForge?.gameMode==='zombie'?'Zombie Apocalypse':'Firefight'}`,
        sourceSha256: catalog.defaultConfig.sourceSha256,
        enemies: [first],
        waves: [
          {
            id: crypto.randomUUID(),
            name: 'Wave 1',
            boss: false,
            scoreMultiplierMilli: 1000,
            groups: [{ enemyId: first.id, count: 6 }],
          },
        ],
        spawnZones: [{ id: crypto.randomUUID(), position: [...spawn], radius: 2, enabled: true }],
      },
      'Create Firefight authoring rules',
    );
  }
  const assignedGroups=new Map<string,number>();
  for(const wave of config?.waves??[])for(const group of wave.groups){
    if(group.spawnZoneId)assignedGroups.set(group.spawnZoneId,(assignedGroups.get(group.spawnZoneId)??0)+1);
  }
  function redirectGroups(from:string,to:string){
    if(!config||!assignedGroups.has(from)||to===from||
       (to&&!config.spawnZones.some(z=>z.enabled&&z.id===to)))return;
    change({...config,waves:config.waves.map(wave=>({...wave,groups:wave.groups.map(group=>
      group.spawnZoneId===from?{...group,spawnZoneId:to||undefined}:group)}))},'Reassign Firefight spawn groups');
  }
  function updateZone(id: string, patch: Partial<SpawnZone>) {
    if (config)
      change(
        {
          ...config,
          spawnZones: config.spawnZones.map((zone) => (zone.id === id ? { ...zone, ...patch } : zone)),
        },
        'Edit AI spawn zone',
      );
  }
  function arrangeWave(index: number, action: -1 | 1 | 'copy') {
    if (!config || busy) return;
    const waves = [...config.waves];
    const wave = waves[index];
    if (!wave) return;
    if (action === 'copy') {
      if (waves.length >= 64) return;
      const copyName = wave.name + ' (copy)';
      waves.splice(index + 1, 0, {
        ...wave, id: crypto.randomUUID(), name: new TextEncoder().encode(copyName).length <= 160 ? copyName : wave.name,
        groups: wave.groups.map(group => ({ ...group })),
      });
    } else {
      if (!waves[index + action]) return;
      waves[index] = waves[index + action];
      waves[index + action] = wave;
    }
    change({ ...config, waves }, action === 'copy' ? 'Duplicate Firefight wave' : 'Move Firefight wave');
  }

  async function run(kind: 'validate' | 'preview') {
    if (!config) return;
    setBusy(true);
    setError('');
    try {
      if (kind === 'validate') {
        const result=await call<FirefightValidation>('firefight_validate',{config,sourceProjectId:sourceId||undefined});
        if(latestProject.current.firefight!==config)throw Error('Rules changed during validation. Validate the current rules again.');
        setValidation(result);
      } else {
        setSimulation(null);
        setEventOffset(0);
        const result=await call<FirefightSimulation>('firefight_preview',{config,completedWaves:previewWaves});
        if(latestProject.current.firefight!==config)throw Error('Rules changed during preview. Preview the current rules again.');
        setSimulation(result);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function adoptSource() {
    if(!config||!catalog||busy)return;
    if(native&&!onSave){setError('Use the owning editable window and wait for the current build before changing the rules source.');return;}
    let candidate:FirefightConfig;
    try{candidate=reconcileFirefightSource(config,catalog,actorRemap,weaponRemap);}
    catch(problem){setError(String(problem));return;}
    const release=beginProjectMutation(project.id);
    let saveFailure:Error|undefined;
    setBusy(true);setError('');
    try {
      const review=await call<FirefightValidation>('firefight_validate',{config:candidate,sourceProjectId:sourceId});
      if(activeProject.current!==project.id||latestProject.current.id!==project.id||latestProject.current.firefight!==config)
        throw Error('The project closed or its rules changed during source review. Review again; no old rules were reapplied.');
      if(!review.valid||!review.sourceMatches||review.missingActorVariants.length||review.missingEquipment.length)
        throw Error(['Source review blocked. Keep the existing rules until the selected assets and rules validate.',...review.diagnostics,...review.missingActorVariants,...review.missingEquipment].join(' '));
      const revision=reviseSurvivalRules(latestProject.current,candidate);
      setTimelineError(revision.warning??'');
      if(edit(revision.project,'Reconcile Firefight actor and loadout source')===false)
        throw Error('Return to the editing window to apply these rules.');
    } catch(problem){
      saveFailure=Error('Save stopped because the new Firefight rules could not be applied. Review the selected source and try again.');
      setError(String(problem));
    }finally{release(saveFailure);setBusy(false);}
  }
  async function includeSourceAssets(scope: 'enemies' | 'weapons' | 'all' = 'all', repairLegacyPistolSound = false) {
    if(!config||!canIncludeAssets)return;
    const stillCurrent=()=>activeProject.current===project.id&&latestProject.current.id===project.id&&
      latestProject.current.firefight===config&&latestProject.current.quickForge?.runtimeId===project.quickForge?.runtimeId&&
      isSoloSurvivalMode(latestProject.current.quickForge?.gameMode)&&!latestProject.current.quickForge?.native;
    const release=beginProjectMutation(project.id);
    let saveFailure:Error|undefined;
    setBusy(true);setError('');
    try {
      const bindings=await prepareFirefightImports(project,sourceId,stillCurrent,scope,repairLegacyPistolSound);
      if(!stillCurrent())throw Error('The project or rules changed during asset preparation. No old plan was reapplied.');
      const next=bindings.reduce((current,binding)=>attachAssetImport(current,binding),latestProject.current);
      if(next!==latestProject.current&&edit(next,scope==='enemies'?'Import wave enemies':scope==='weapons'?'Import starting weapons':'Include Firefight source actors and weapons')===false)
        throw Error('Return to the editing window to include these assets.');
    } catch(problem){
      saveFailure=Error('Save stopped because Firefight assets could not be included. Check the selected enemies and weapons and try again.');
      setError(String(problem));
    }finally{release(saveFailure);setBusy(false);}
  }
  function prepareNativeRound() {
    try {
      edit(attachNativeFirefightRound(project), 'Prepare native solo Firefight encounters and script');
      setError('');
    } catch (error) { setError(String(error)); }
  }
  async function exportNativeRound() {
    if(!canExportSources||!onSave)return;
    const input=project;
    setBusy(true);setError('');
    try {
      await onSave();
      if(activeProject.current!==input.id||latestProject.current.id!==input.id||latestProject.current.quickForge!==input.quickForge||latestProject.current.firefight!==input.firefight||latestProject.current.nativeAssetImports!==input.nativeAssetImports)
        throw Error('The round or geometry changed while saving. Prepare the intended round, then export again.');
      const receipt=await call<QuickForgeBuildReceipt>('quickforge_export',{projectId:input.id,expectedProject:input});
      setSourceExport({receipt,input});
      if(!receipt.blockers.length&&(receipt.status!=='exported'||!receipt.sources))
        setError('Source export did not finish. Inspect its job diagnostics. No compiled map was created.');
    } catch(problem){setError(String(problem));}finally{setBusy(false);}
  }
  function downloadSource(contents:BlobPart,name:string,type:string) {
    const url=URL.createObjectURL(new Blob([contents],{type}));const link=document.createElement('a');link.href=url;link.download=name;
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function exportBoundController() {
    if(!config||!catalog||!sourceMatches||!ownershipReviewed)return;
    try {
      const source=exportHaloCeFirefightRound(config,{sourceSha256:catalog.defaultConfig.sourceSha256??'',sourceScenarioType:catalog.sourceScenarioType??-1,encounters:catalog.encounters??[],encounterNames:nativeBinding.names,activation:nativeBinding.activation,exclusiveOwnershipConfirmed:ownershipReviewed});
      downloadSource(source.content,source.filename,'text/plain;charset=utf-8');setError('');
    }catch(problem){setError(String(problem));}
  }
  function exportRound() {
    if(!config)return;
    try {
      const source=exportHaloCeFirefightRound(config);
      const bytes=sourceZip([{name:source.filename,contents:source.content},
        {name:'native-round.json',contents:scriptManifest(source)},
        ...(source.hudMessages?[{name:'gs_firefight_messages.hmt',contents:nativeFirefightHudSource(source.hudMessages)}]:[]),
        {name:'encounter-plan.json',contents:JSON.stringify({scenarioType:'singleplayer',sourceSha256:config.sourceSha256,enemies:config.enemies,
          spawnZones:config.spawnZones,waves:config.waves,nativePlayerProfile:config.nativePlayerProfile??null,dependencies:source.dependencies,compiled:false,gameplayVerified:false},null,2)}]);
      downloadSource(new Uint8Array(bytes),'spark-firefight-script-plan.zip','application/zip');setError('');
    }catch(error){setError(String(error));}
  }
  return (
    <div className={compact ? 'firefight-compact' : 'analysis-page firefight-page' + (config ? '' : ' firefight-new')}>
      {!compact && (
        <PageTitle
          description="Choose a map with the enemies you want, then build your waves or start from a preset."
        />
      )}
      <div className="firefight-setup">
      <label className="forge-field">
        Get enemies from
        <select
          aria-label="Firefight actor source"
          disabled={busy}
          value={sourceId}
          onChange={(e) => setSourceId(e.target.value)}
        >
          <option value="">Choose an imported map</option>
          {sources.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      </label>
      {native&&<div className="analysis-actions">
        <input type="file" hidden ref={rulesFile} accept=".json" aria-label="Firefight rules file"
          onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void reviewRules(file);}}/>
        <button disabled={busy||!onSave} onClick={()=>rulesFile.current?.click()}>Import rules…</button>
        {config&&<button disabled={busy} onClick={()=>void exportRules()}>Export rules</button>}
      </div>}
      {review&&review.id===project.id&&review.before===config&&<section className="forge-field">
        <strong>{review.rules.title} · {review.rules.waves.length} waves · {review.rules.spawnZones.length} spawn zones</strong>
        <small>Replaces waves and loadout. Map assets stay separate.</small>
        {config?.spawnZones.some(z=>z.enabled)&&<label>Enemy positions
          <select value={review.local?'map':'file'} onChange={e=>setReview({...review,local:e.target.value==='map'})}>
            <option value="map">Keep this map’s zones</option>
            <option value="file">Replace zones with file positions</option>
          </select>
        </label>}
        {review.local&&config?<><small>Automatic groups use this map’s enabled zones.</small>
          {[...review.zones].map(([id,value])=>{
            const index=review.rules.spawnZones.findIndex(z=>z.id===id);
            const source=review.rules.spawnZones[index];
            return <label key={id}>{source?'File zone '+(index+1)+' · '+source.position.join(', '):'Missing zone '+id}
              <select value={value} onChange={e=>setReview({...review,zones:new Map(review.zones).set(id,e.target.value)})}>
                <option value="">Choose a map zone</option>
                {config.spawnZones.map((z,i)=>z.enabled&&<option key={z.id} value={z.id}>Zone {i+1} · {z.position.join(', ')}</option>)}
              </select>
            </label>;
          })}
        </>:<small>Check imported positions in the level editor before playing.</small>}
        {review.events.map(row=>{
          const choose=(patch:Partial<typeof row.target>)=>setReview({...review,events:review.events.map(item=>item===row?{...row,target:{...row.target,...patch}}:item)});
          return <fieldset key={row.key}>
            <legend>{row.names.join(', ')} · Round {row.round}, wave {row.wave} {row.label}</legend>
            <label>New round<select value={row.target.round} onChange={e=>choose({round:Number(e.target.value)})}>
              <option value={0}>Choose round</option>
              {Array.from({length:Math.min(32,review.rules.rounds)},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
            </select></label>
            <label>New wave<select value={row.target.wave} onChange={e=>choose({wave:Number(e.target.value)})}>
              <option value={0}>Choose wave</option>
              {review.rules.waves.slice(0,32).map((wave,i)=><option key={wave.id} value={i+1}>{i+1} · {wave.name}</option>)}
            </select></label>
          </fieldset>;
        })}
        <div className="analysis-actions">
          <button disabled={busy||!onSave} onClick={applyRules}>{config?'Replace rules':'Use rules'}</button>
          <button onClick={()=>setReview(null)}>Cancel</button>
        </div>
      </section>}
      {native&&<MapSourceDrop single actorSource disabled={busy} onImported={rows=>{
        const selected=rows.find(row=>row.sha256===config?.sourceSha256)??rows[0];
        setSourceId(selected.id);
        return selected.title+' added to the library. '+(config&&selected.sha256!==config.sourceSha256?'Review the new source before applying it.':'');
      }}/>}
      {config&&<p className="subtle">Rules source: {boundSource?.title??(config.sourceSha256?config.sourceSha256.slice(0,12)+'…':'not bound')}.{' '}
        {boundSource?.sessionOnly?'This map is open for this session only. Save the source map or add it here to keep it after restart.':
          !boundSource&&config.sourceSha256?'Add the original map here to reconnect your saved waves.':'Browsing another map does not change these rules.'}</p>}
      {config&&catalog&&(!sourceMatches||missingActors.length>0||missingWeapons.length>0)&&<details open className="forge-details">
        <summary>{sourceMatches?(missingActors.length?'Replace unavailable wave actors':'Replace unavailable starting weapons'):'Review a different actor source'}</summary>
        {sourceMatches&&missingActors.length>0&&<p>Choose an actor with a unit and an actor definition. Vehicle seat settings alone cannot spawn an enemy.</p>}
        <p className="subtle">Keep your waves, zones, counts, scores and authored IDs. Choose replacements for missing assets below, then explicitly apply this source. Native dependencies still need their own extraction/build path.</p>
        {!sourceMatches&&boundSource&&<button disabled={busy} onClick={()=>setSourceId(boundSource.id)}>Return to rules source</button>}
        {missingActors.map(enemy=><label className="forge-field" key={enemy.id}>Replace {enemy.name}<code className="wrap-code">{enemy.actorVariantPath}</code>
          <select aria-label={'Source replacement for '+enemy.name} disabled={busy} value={actorRemap[enemy.id]??''} onChange={event=>setActorRemap(old=>({...old,[enemy.id]:event.target.value}))}>
            <option value="" disabled>Choose an actor from this source</option>
            {catalog.enemies.map(candidate=><option key={candidate.id} value={candidate.actorVariantPath}>{candidate.name} · {candidate.actorVariantPath}</option>)}
          </select>
        </label>)}
        {missingWeapons.map(path=><label className="forge-field" key={path}>Replace starting weapon<code className="wrap-code">{path}</code>
          <select aria-label={'Source replacement weapon '+path} disabled={busy} value={weaponRemap[path]??''} onChange={event=>setWeaponRemap(old=>({...old,[path]:event.target.value}))}>
            <option value="" disabled>Choose a weapon from this source</option>
            {(catalog.weapons??[]).map(candidate=><option key={candidate} value={candidate}>{candidate}</option>)}
          </select>
        </label>)}
        <button disabled={busy||native&&!onSave} onClick={()=>void adoptSource()} title="Check enemy and weapon matches and apply the selected map in one edit.">Use this source for existing rules</button>
      </details>}
      {config&&editableNativeRound&&<section className="forge-details" aria-label="Source enemies and weapons">
        <div className="analysis-actions">
          <button disabled={!canIncludeAssets} title={canIncludeAssets?'Import the enemies used in your waves and their dependencies. MCC sounds may require the original classic sound bank.':includeAssetsHint} onClick={()=>void includeSourceAssets('enemies')}>Import enemies</button>
          <button disabled={!canIncludeAssets||!config.nativePlayerProfile||missingWeapons.length>0}
            title={!canIncludeAssets?includeAssetsHint:!config.nativePlayerProfile?'Choose Use solo native rules and review Player loadout first.':missingWeapons.length?'Select weapons available in this actor map.':'Bring in the starting weapons you chose from this map.'} onClick={()=>void includeSourceAssets('weapons')}>Import starting weapons</button>
          {retainedRulesImports.length>0&&<small role="status">{retainedRulesImports.length} imported</small>}
        </div>
        {sourceMatches&&missingWeapons.length>0&&<p className="subtle">Starting weapons outside this map are checked against the editing kit at build time.</p>}
      </section>}
      {error && <Notice>{error}
        {canIncludeAssets&&error.includes('Choose Import with repaired melee sound')&&
          <div className="analysis-actions">
            <button onClick={()=>void includeSourceAssets('weapons',true)}>Import with repaired melee sound</button>
          </div>}
      </Notice>}
      {catalog && (
        <>
          <div className="forge-panel-heading">
            <strong>{catalog.enemies.length} enemy {catalog.enemies.length===1?'type':'types'}</strong>
          </div>
          {!config && (
            <button className="primary full" disabled={!catalog.enemies.length} onClick={() => begin()}>
              <Plus size={14} />
              Create custom waves
            </button>
          )}
          {catalog.presets.length > 0 && (
            <section className="forge-details firefight-presets" aria-label="Firefight presets">
              <h3>Start from a preset</h3>
              <div className="firefight-preset-grid">
              {catalog.presets.map((preset) => (
                <div className="forge-preset" key={preset.id}>
                  <button title={`${config?'Replaces current rules; Undo restores them. ':''}${preset.detail}${preset.missingActorVariants.length ? ` Missing: ${preset.missingActorVariants.join(', ')}` : ''}`} disabled={busy||!preset.config} onClick={() => begin(preset.config!)}>
                    {preset.name}
                  </button>
                  {preset.missingActorVariants.length > 0 && (
                    <small title={preset.missingActorVariants.join('\n')}>Needs {preset.missingActorVariants.length} {preset.missingActorVariants.length===1?'actor tag':'actor tags'} from Zombie Apocalypse</small>
                  )}
                </div>
              ))}
              </div><details className="firefight-preset-notes"><summary>Preset credits &amp; requirements</summary>{catalog.presets.map(preset=><p key={preset.id}><strong>{preset.name}</strong> · {preset.detail}</p>)}</details>
            </section>
          )}
        </>
      )}
      </div>
      {config && (
        <div className="firefight-plan">
          <section className="firefight-rules">
          <div className="forge-panel-heading">
            <h3>Survival rules</h3>
            <Pill>{config.waves.length} waves</Pill>
          </div>
          <label className="forge-field">
            Rules title
            <input
              value={config.title}
              maxLength={160}
              onChange={(e) => change({ ...config, title: e.target.value }, 'Rename Firefight rules')}
            />
          </label>
          <div className="forge-rule-grid">
            {(
              [
                ['playerCount', 'Players', 1, 16],
                ['teamLives', 'Team lives', 0, 1000],
                ['maxAlive', 'Maximum alive', 1, 128],
                ['maxTotalPerWave', 'Wave enemy limit', 1, 2048],
                ['spawnIntervalMs', 'Spawn interval (ms)', 50, 60000],
                ['preparationMs', 'Preparation (ms)', 0, 600000],
                ['countdownMs', 'Countdown (ms)', 0, 600000],
                ['intermissionMs', 'Intermission (ms)', 100, 600000],
                ['spawnTimeoutMs', 'Spawn timeout (ms)', 100, 600000],
                ['stuckTimeoutMs', 'Wave time limit (ms)', 1000, 600000],
                ['difficultyStepPercent', 'Difficulty step (%)', 0, 1000],
                ['extraPlayerCountPercent', 'Extra player scaling (%)', 0, 1000],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key}>
                {label}
                <NumberField
                  label={label}
                  value={config[key]}
                  min={min}
                  max={max}
                  step={1}
                  onCommit={(value) =>
                    change({ ...config, [key]: Math.round(value) }, `Set Firefight ${label}`)
                  }
                />
              </label>
            ))}
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={config.endless}
              onChange={(e) => change({ ...config, endless: e.target.checked }, 'Set endless Firefight')}
            />
            Endless rounds
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={config.replenishAmmoEachWave}
              onChange={(e) =>
                change({ ...config, replenishAmmoEachWave: e.target.checked }, 'Set ammo replenishment')
              }
            />
            Replenish ammo each wave in preview
          </label>
          <p className="subtle">Preview uses spawn intervals, scaling, lives and resupply rules. Native solo spawns groups together with one life. Use solo native rules clears preview supplies, revives and scaling. Undo restores them. Boss marks a wave. Choose its stronger actors and score below.</p>
          <details>
            <summary>Preview rules &amp; supplies</summary>
            <p className="subtle">These settings apply to offline rules previews. Use Player loadout for weapons you carry into a native solo game.</p>
            <div className="forge-rule-grid">
              <label>Spawn attempts
                <NumberField label="Spawn attempts" min={1} max={10} step={1} value={config.maxSpawnAttempts}
                  onCommit={v=>change({...config,maxSpawnAttempts:Math.round(v)},'Set spawn attempts')}/>
              </label>
              <label>Spawn pattern seed
                <NumberField label="Spawn pattern seed" min={0} max={4294967295} step={1} value={config.seed}
                  onCommit={v=>change({...config,seed:Math.round(v)},'Set spawn pattern')}/>
              </label>
            </div>
            <label className="checkbox-label">
              <input type="checkbox" checked={config.allowRevives} onChange={e=>change({...config,allowRevives:e.target.checked},'Set team revives')}/>
              Allow teammates to revive players
            </label>
            {(['startingEquipment','supplyDropTags'] as const).map(key=>{
              const title=key==='startingEquipment'?'Starting equipment':'Preview wave supplies';
              const items=config[key];
              const available=sourceMatches?(catalog?.equipment??catalog?.weapons??[]):[];
              return <div key={key}>
                <label>{title} · {items.length}/16
                  <select aria-label={title} value="" disabled={!available.length||items.length>=16}
                    onChange={event=>change({...config,[key]:[...items,event.target.value]},'Add '+title.toLowerCase())}>
                    <option value="" disabled>{available.length?'Add an item…':'Choose a matching source map'}</option>
                    {available.filter(path=>!items.some(item=>tagKey(item)===tagKey(path))).map(path=><option key={path} value={path}>{path}</option>)}
                  </select>
                </label>
                {items.map((path,i)=><div className="analysis-actions" key={i}>
                  <span title={path}>{path.split(/[\\/]/).at(-1)}</span>
                  <button type="button" aria-label={'Remove '+path+' from '+title} onClick={()=>change({...config,[key]:items.filter((_,index)=>index!==i)},'Remove '+title.toLowerCase())}>Remove</button>
                </div>)}
              </div>;
            })}
          </details>
          <details>
            <summary>Enemy score rewards</summary>
            {config.enemies.map(enemy=><label key={enemy.id}>
              {enemy.name} points
              <NumberField label={enemy.name+' points'} value={enemy.points} min={0} max={100000} step={1}
                onCommit={value=>change({...config,enemies:config.enemies.map(item=>item.id===enemy.id?{...item,points:Math.round(value)}:item)},'Set enemy score reward')}/>
            </label>)}
          </details>
          </section><section className="firefight-waves">
          <div className="forge-panel-heading">
            <h3>Wave timeline</h3>
            <button
              className="small-button"
              disabled={!config.enemies.length || config.waves.length >= 64}
              onClick={()=>change(resizeFirefightWaves(config,roundLength+1),'Add Firefight wave')}
            >
              <Plus size={13} />
              Add wave
            </button>
          </div>
          {editableNativeRound&&<><WaveReleases key={project.id} project={project} busy={busy} edit={edit}/>
            <WaveReleases key={project.id+'-doors'} doors project={project} busy={busy} edit={edit}/></>}
          <EncounterLibrary key={project.id+sourceId} config={config} available={sourceMatches&&catalog?catalog.enemies:config.enemies} busy={busy} change={change}/>
          <div className="wave-plan-counts">
            <label>Waves per round
              <NumberField key={waveInputVersion} label="Waves per round" min={1} max={64} step={1} value={roundLength}
                disabled={busy||!config.enemies.length}
                onCommit={value=>change(resizeFirefightWaves(config,Math.round(value)),'Resize wave timeline')}/>
            </label>
            <label>Rounds per set
              <NumberField label="Rounds" min={1} max={Math.floor(1000/sets)} step={1} value={roundsPerSet}
                onCommit={value=>change({...config,rounds:Math.round(value)*sets},'Set rounds per set')}/>
            </label>
            <label>Sets
              <NumberField label="Sets" min={1} max={Math.floor(1000/roundsPerSet)} step={1} value={sets} disabled={config.endless}
                onCommit={value=>change({...config,setCount:Math.round(value),rounds:Math.round(value)*roundsPerSet},'Set Firefight sets')}/>
            </label>
          </div>
          {project.quickForge?.logic?.rules.some(rule=>rule.event.kind==='waveCleared')&&<p className="subtle">Wave events follow the original wave when you move or duplicate it. Reassign linked events in Logic / Events before removing a wave.</p>}
          {timelineError&&<p role="alert">{timelineError}</p>}
          {!config.nativePlayerProfile&&roundLength>32&&<p className="subtle">Preview supports up to 64 waves. Native solo rounds and wave triggers support 32.</p>}
          <p className="wave-total" role="status">{config.endless?'Endless rounds':config.rounds+' rounds · '+roundLength*config.rounds+' waves total'} · {population.reduce((n,row)=>n+row.first.total,0)} enemies in round 1 · {config.maxAlive} alive at once</p>
          <p className="subtle">New waves copy the last lineup. Reducing the count removes waves from the end. Undo restores them. Sets repeat rounds with continuous difficulty and score.</p>
          {roundIssue&&<Notice>{roundIssue}</Notice>}
          {config.nativePlayerProfile&&(config.rounds>32||config.waves.length>32||config.endless)&&<Notice>Native solo needs a finite plan with at most 32 total rounds and 32 waves per round.</Notice>}
          {config.waves.map((wave, index) => (
            <article className="forge-wave" key={wave.id}>
              <div className="forge-wave-title">
                <span>{index + 1}</span>
                <input
                  aria-label={`Wave ${index + 1} name`}
                  value={wave.name}
                  onChange={(e) =>
                    change(
                      {
                        ...config,
                        waves: config.waves.map((w) =>
                          w.id === wave.id ? { ...w, name: e.target.value } : w,
                        ),
                      },
                      'Rename wave',
                    )
                  }
                />
                <button type="button" disabled={busy || index===0} title="Move wave earlier"
                  aria-label={`Move wave ${index+1} earlier`} onClick={()=>arrangeWave(index,-1)}><ArrowUp size={13}/></button>
                <button type="button" disabled={busy || index===config.waves.length-1} title="Move wave later"
                  aria-label={`Move wave ${index+1} later`} onClick={()=>arrangeWave(index,1)}><ArrowDown size={13}/></button>
                <button type="button" disabled={busy || config.waves.length>=64} title="Duplicate wave and enemy groups"
                  aria-label={`Duplicate wave ${index+1}`} onClick={()=>arrangeWave(index,'copy')}><Copy size={13}/></button>
                <button
                  disabled={roundLength===1} aria-label={`Remove wave ${index + 1}`}
                  onClick={() =>
                    change({ ...config, waves: config.waves.filter((w) => w.id !== wave.id) }, 'Remove wave')
                  }
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="wave-total">
                {population[index].first.base} authored · {population[index].first.total} in round 1
                {!config.endless&&config.rounds>1&&' · '+population[index].last.total+' in final round'}
                {wave.boss?' · Boss':''}
              </div>
              {!wave.groups.length?<Notice>Add an enemy group before validating.</Notice>:
                population[index].first.base>config.maxTotalPerWave?<Notice>Raise Wave enemy limit to {population[index].first.base} or reduce the group counts.</Notice>:
                population[index].last.requested>population[index].last.total&&!config.endless?<Notice>Scaling reaches the wave limit. Later groups receive fewer enemies.</Notice>:null}
              {population[index].first.base>config.maxAlive&&<p className="subtle">Preview queues reinforcements as slots open. Native solo must fit the whole wave within Maximum alive.</p>}
              {wave.groups.map((group, gi) => (
                <div className="forge-wave-group" key={gi}>
                  <label>Enemy type<select
                    aria-label={`Wave ${index + 1} enemy ${gi + 1}`}
                    value={group.enemyId}
                    onChange={(e) => {
                      const key=e.target.value;
                      const candidate=key.startsWith('catalog:')?eligibleEnemies.find(entry=>'catalog:'+entry.id===key):undefined;
                      const enemy=candidate?{...candidate,id:crypto.randomUUID()}:config.enemies.find(entry=>entry.id===key);
                      if (!enemy) return;
                      const enemies = config.enemies.some((entry) => entry.id === enemy.id)
                        ? config.enemies
                        : [...config.enemies, enemy];
                      change(
                        {
                          ...config,
                          enemies,
                          waves: config.waves.map((w) =>
                            w.id === wave.id
                              ? {
                                  ...w,
                                  groups: w.groups.map((g, i) =>
                                    i === gi ? { ...g, enemyId: enemy.id } : g,
                                  ),
                                }
                              : w,
                          ),
                        },
                        'Set wave actor',
                      );
                    }}
                  >
                    {config.enemies.map(enemy=><option key={enemy.id} value={enemy.id}>{enemy.name}</option>)}
                    {eligibleEnemies.length>0&&<optgroup label="Add from rules source">{eligibleEnemies.map(enemy=><option key={'catalog:'+enemy.id} value={'catalog:'+enemy.id}>{enemy.name}</option>)}</optgroup>}
                  </select></label>
                  <label>Quantity<NumberField
                    label={`Wave ${index + 1} enemy ${gi + 1} count`}
                    value={group.count}
                    min={1}
                    max={2048}
                    step={1}
                    onCommit={(value) =>
                      change(
                        {
                          ...config,
                          waves: config.waves.map((w) =>
                            w.id === wave.id
                              ? {
                                  ...w,
                                  groups: w.groups.map((g, i) =>
                                    i === gi ? { ...g, count: Math.round(value) } : g,
                                  ),
                                }
                              : w,
                          ),
                        },
                        'Set wave enemy count',
                      )
                    }
                  /></label>
                  <button
                    aria-label={`Remove enemy group ${gi + 1} from wave ${index + 1}`}
                    onClick={() =>
                      change(
                        {
                          ...config,
                          waves: config.waves.map((w) =>
                            w.id === wave.id ? { ...w, groups: w.groups.filter((_, i) => i !== gi) } : w,
                          ),
                        },
                        'Remove wave enemy group',
                      )
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                  <label className="forge-wave-zone">Faction
                    <select aria-label={`Wave ${index+1} enemy ${gi+1} faction`} value={group.faction??''}
                      onChange={event=>{
                        const faction=(event.target.value||undefined) as typeof group.faction;
                        change({...config,waves:config.waves.map(w=>w.id===wave.id?{...w,groups:w.groups.map((g,i)=>i===gi?{...g,faction}:g)}:w)},'Set wave faction');
                      }}>
                      <option value="">Actor default</option><option value="covenant">Covenant</option>
                      <option value="human">Human / UNSC</option><option value="flood">Flood</option>
                    </select>
                    {group.faction&&<small>Native team only. Friendly survivors can prevent wave completion.</small>}
                  </label>
                  <label className="forge-wave-zone">Spawn zone
                    <select aria-label={`Wave ${index + 1} enemy ${gi + 1} spawn zone`} value={group.spawnZoneId??''}
                      onChange={event=>change({...config,waves:config.waves.map(w=>w.id===wave.id?{...w,groups:w.groups.map((g,i)=>i===gi?{...g,spawnZoneId:event.target.value||undefined}:g)}:w)},'Assign wave enemy spawn zone')}>
                      <option value="">Automatic · enabled zones</option>
                      {group.spawnZoneId&&!config.spawnZones.some(zone=>zone.id===group.spawnZoneId)&&<option value={group.spawnZoneId} disabled>Missing zone · choose another</option>}
                      {config.spawnZones.map((zone,zoneIndex)=><option key={zone.id} value={zone.id} disabled={!zone.enabled}>Zone {zoneIndex+1}{zone.enabled?'':' · disabled'}</option>)}
                    </select>
                    {onSelectZone&&group.spawnZoneId&&config.spawnZones.some(zone=>zone.id===group.spawnZoneId)&&<button className="text-button" onClick={()=>onSelectZone(group.spawnZoneId!)}>Select zone in editor</button>}
                  </label>
                </div>
              ))}
              <details>
                <summary>Wave timing · {(wave.timeLimitMs??config.stuckTimeoutMs)/1000}s limit
                  {(index<roundLength-1||config.rounds>1||config.endless)&&' · '+(wave.breakAfterMs??config.intermissionMs)/1000+'s break'}
                </summary>
                <div className="forge-rule-grid">
                  {(['timeLimitMs','breakAfterMs'] as const).map(key=>{
                    const limit=key==='timeLimitMs';
                    const label=limit?'Time limit':'Break after wave';
                    const inherited=limit?config.stuckTimeoutMs:config.intermissionMs;
                    const update=(ms?:number)=>change({...config,waves:config.waves.map(item=>item.id!==wave.id?item:{...item,[key]:ms})},'Change wave '+(index+1)+' timing');
                    return <div key={key}>
                      <label>{label} (seconds)
                        <NumberField label={'Wave '+(index+1)+' '+label.toLowerCase()+' (seconds)'} min={limit?1:.1} max={600} step={.1}
                          value={(wave[key]??inherited)/1000} onCommit={seconds=>update(Math.round(seconds*1000))}/>
                      </label>
                      {wave[key]==null?<small>Uses survival rules</small>:<button type="button" onClick={()=>update()}>Use default · {inherited/1000}s</button>}
                    </div>;
                  })}
                </div>
                <small>In solo play, the timer starts when all enemies spawn. The break only runs if another wave follows.</small>
              </details>
              {(config.nativePlayerProfile||wave.resetLoadout)&&<label className="checkbox-label">
                <input type="checkbox" aria-label={'Reset starting loadout for wave '+(index+1)}
                  checked={!!wave.resetLoadout} disabled={busy}
                  onChange={e=>change({...config,waves:config.waves.map(item=>item.id===wave.id?
                    {...item,resetLoadout:e.target.checked||undefined}:item)},'Change wave loadout reset')}/>
                Reset starting loadout{index===0?' on later rounds':''}
              </label>}
              {wave.resetLoadout&&<small>{!config.nativePlayerProfile?'Select a Player loadout before preparing this round.':
                index===0&&config.rounds===1?'The opening wave already has this loadout. Add another round to repeat it.':
                'Replaces collected weapons, ammo, grenades, health and shields before enemies arrive. Prepare the native round again after editing.'}</small>}
              <div className="forge-wave-footer">
                <label>Score multiplier (%)
                  <NumberField label={'Wave '+(index+1)+' score multiplier (%)'} value={wave.scoreMultiplierMilli/10} min={0.1} max={1000} step={0.1}
                    onCommit={value=>change({...config,waves:config.waves.map(item=>item.id===wave.id?{...item,scoreMultiplierMilli:Math.round(value*10)}:item)},'Set wave score multiplier')}/>
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={wave.boss}
                    onChange={(e) =>
                      change(
                        {
                          ...config,
                          waves: config.waves.map((w) =>
                            w.id === wave.id ? { ...w, boss: e.target.checked } : w,
                          ),
                        },
                        'Set boss wave',
                      )
                    }
                  />
                  Boss
                </label>
                <button
                  className="small-button"
                  disabled={!config.enemies.length || wave.groups.length >= 16 || population[index].first.base>=config.maxTotalPerWave} title="Add another enemy type. Raise Wave enemy limit if this wave is full."
                  onClick={() =>
                    change(
                      {
                        ...config,
                        waves: config.waves.map((w) =>
                          w.id === wave.id
                            ? { ...w, groups: [...w.groups, { enemyId: config.enemies[0].id, count: Math.min(3,config.maxTotalPerWave-population[index].first.base) }] }
                            : w,
                        ),
                      },
                      'Add wave enemy group',
                    )
                  }
                >
                  Add group
                </button>
              </div>
            </article>
          ))}
          </section><section className="firefight-zones">
          <div className="forge-panel-heading">
            <h3>AI spawn zones</h3>
            <button
              className="small-button"
              onClick={() =>
                change(
                  {
                    ...config,
                    spawnZones: [
                      ...config.spawnZones,
                      { id: crypto.randomUUID(), position: [0, 0, 0.2], radius: 2, enabled: true },
                    ],
                  },
                  'Add AI spawn zone',
                )
              }
            >
              <Plus size={13} />
              Zone
            </button>
          </div>
          <p className="subtle">Assign each enemy group to a zone in its wave row, or keep Automatic. Move assigned groups before removing or disabling a zone. Facing sets the initial direction of native enemies in that zone. Zero faces +X, and 90° faces +Y.</p>
          {config.spawnZones.map((zone, index) => (
            <div className={`forge-zone ${zone.id === selectedZone ? 'selected' : ''}`} key={zone.id}>
              <div className="forge-panel-heading">
                <button className="text-button" onClick={() => onSelectZone?.(zone.id)}>
                  <Flag size={13} />
                  Zone {index + 1}
                </button>
                <button
                  disabled={busy||assignedGroups.has(zone.id)}
                  aria-label={`Remove AI zone ${index + 1}`}
                  onClick={() =>
                    change(
                      { ...config, spawnZones: config.spawnZones.filter((z) => z.id !== zone.id) },
                      'Remove AI spawn zone',
                    )
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
              {assignedGroups.has(zone.id)&&<label className="forge-field">
                Move assigned groups ({assignedGroups.get(zone.id)})
                <select aria-label={`Reassign zone ${index+1} groups`} value="keep" disabled={busy}
                  onChange={event=>redirectGroups(zone.id,event.target.value)}>
                  <option value="keep" disabled>{zone.enabled?'Choose destination':'Zone disabled · move groups or enable'}</option>
                  <option value="">Automatic · enabled zones</option>
                  {config.spawnZones.map((other,i)=>other.id!==zone.id&&other.enabled&&
                    <option key={other.id} value={other.id}>Zone {i+1}</option>)}
                </select>
              </label>}
              <div className="forge-vector">
                {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                  <label key={axis}>
                    {axis}
                    <NumberField
                      label={`AI zone ${index + 1} ${axis}`}
                      value={zone.position[i]}
                      min={-2048}
                      max={2048}
                      onCommit={(value) => {
                        const position = [...zone.position] as SpawnZone['position'];
                        position[i] = value;
                        updateZone(zone.id, { position });
                      }}
                    />
                  </label>
                ))}
              </div>
              <label className="forge-field">
                Radius
                <NumberField
                  label={`AI zone ${index + 1} radius`}
                  value={zone.radius}
                  min={0.1}
                  max={100}
                  onCommit={(radius) => updateZone(zone.id, { radius })}
                />
              </label>
              <label className="forge-field">
                Facing (degrees)
                <NumberField
                  label={'AI zone '+(index + 1)+' facing (degrees)'}
                  value={zone.facingDegrees ?? 0}
                  min={-180}
                  max={180}
                  step={1}
                  onCommit={(facingDegrees) => updateZone(zone.id, { facingDegrees: facingDegrees || undefined })}
                />
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  disabled={busy||(zone.enabled&&assignedGroups.has(zone.id))}
                  checked={zone.enabled}
                  onChange={(e) => updateZone(zone.id, { enabled: e.target.checked })}
                />
                Enabled in rules
              </label>
            </div>
          ))}
          </section><section className="firefight-validation">
          <details>
            <summary>Player loadout</summary>
            <p className="subtle">Starting gear for the native solo round. Choose a weapon from the selected actor source, or enter its exact tag path without an extension. Validate rules &amp; actors checks these paths; the native build also needs their matching source tags. These are normal weapon slots, not dual wielding.</p>
            <button disabled={busy} onClick={()=>config&&change({...config,nativePlayerProfile:defaultNativePlayerProfile()},'Set pistol starting profile')}>Use pistol loadout</button>
            {config.nativePlayerProfile&&sourceMatches&&!!catalog?.weapons?.length&&
              <label className="forge-field">Starting weapon from this map
                <select disabled={busy} value={catalog.weapons.find(path=>tagKey(path)===tagKey(config.nativePlayerProfile?.primaryWeapon??''))??''}
                  onChange={event=>playerProfile({primaryWeapon:event.target.value})}>
                  <option value="" disabled>Choose a weapon</option>
                  {catalog.weapons.map(path=><option value={path} title={path} key={path}>{path.replaceAll('\\','/').split('/').at(-1)}</option>)}
                </select>
              </label>}
            {config.nativePlayerProfile&&<NativePlayerProfileEditor value={config.nativePlayerProfile}
              weaponPaths={sourceMatches?catalog?.weapons??[]:[]} disabled={busy} onChange={playerProfile}/>}
          </details>
          <label><input type="checkbox" aria-label="Native Firefight HUD messages" checked={config.nativeHudMessages===true} disabled={busy||(!editableNativeRound&&catalog?.sourceScenarioType!==0&&config.nativeHudMessages!==true)} onChange={event=>change({...config,nativeHudMessages:event.target.checked?true:undefined},'Change native Firefight HUD feedback')}/>Native HUD: waves, team score and replay instructions</label>
          {config.nativeHudMessages&&<label className="checkbox-label">
            <input type="checkbox" checked={!!config.showVictoryScore} disabled={busy}
              onChange={event=>change({...config,showVictoryScore:event.target.checked||undefined},'Change victory score display')}/>
            Show team score on victory
          </label>}
          {config.nativeHudMessages&&<details>
            <summary>Edit in-game messages</summary>
            <p className="subtle">Leave a field blank for automatic wording. Use up to 100 printable English characters without % or =. Round numbers and team scores update automatically.</p>
            {([['hudReady','Opening'],['hudVictory','Victory'],['hudDefeated','Defeat'],['hudTimedOut','Time expired']] as const).map(([key,label])=>
              <label key={key}>{label}
                <input aria-label={label+' HUD message'} maxLength={100} disabled={busy}
                  placeholder={key==='hudVictory'&&config.showVictoryScore?'Victory!':hudDefaults[key]} value={config[key]??''}
                  onChange={event=>change({...config,[key]:event.target.value||undefined},'Edit '+label+' message')}/>
              </label>)}
            {config.waves.map((wave,i)=><label key={wave.id}>Wave {i+1} · {wave.name}
              <input aria-label={'Wave '+(i+1)+' HUD message'} maxLength={100} disabled={busy}
                placeholder={'Wave '+(i+1)+' of '+config.waves.length+': eliminate '+wave.groups.reduce((total,g)=>total+g.count,0)+' hostiles.'}
                value={wave.hudMessage??''} onChange={event=>change({...config,waves:config.waves.map(w=>w===wave?{...w,hudMessage:event.target.value||undefined}:w)},'Edit wave message')}/>
            </label>)}
          </details>}
          <p className="subtle">Prepared solo rounds update with valid rule changes. The native wave time limit runs from when the full wave is ready. For recovered solo source, Save, then Runtime Dock details → Firefight groups & controller → Prepare groups & controller; review the HUD append before building. The native build uses invader-string to create a separate standard HUD tag. After victory or a stopped round, use Halo’s pause menu to restart this cache or quit. This is team wave-clear scoring, not kill medals or multiplayer results. Original message indices are retained; unsupported lossless merges refuse without replacing source. Verify messages and scoring in the compiled game.</p>
          <div className="analysis-actions">
            <button disabled={busy} onClick={() => change(nativeSoloFirefightRules(config), 'Use solo native Firefight rules')}
              title="One player, one life, finite rounds, one spawn attempt, bounded preparation/timeouts; no revives, scaling, starting-equipment overrides or preview supply drops. Enemy groups, zones and any selected native player loadout are retained. A fresh profile starts with a pistol, ammunition, health and shields. Undo restores the previous rules.">
              Use solo native rules
            </button>
            <button disabled={busy || !project.quickForge} onClick={prepareNativeRound}
              title="Prepare a solo round with native actor encounters and startup HaloScript. Review Player loadout first. One player/life, finite waves, no scaling or preview supply drops. Save, then use Build & playtest; compilation and gameplay remain separate checks.">
              Prepare native solo round
            </button>
            <button disabled={busy} onClick={() => void run('validate')}>
              <ShieldCheck size={14} />
              Validate rules & actors
            </button>
            <label>Preview waves
              <select disabled={busy || !roundLength} value={previewLimit ? previewWaves : 0}
                onChange={event=>{setPreviewLimit(Number(event.target.value));setSimulation(null);setEventOffset(0);}}>
                <option value={0}>{roundLength>8?'First 8 waves':`One round (${roundLength})`}</option>
                {Array.from({length:maxPreview},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
              </select>
            </label>
            <button disabled={busy || !roundLength} onClick={() => void run('preview')}>
              <Play size={14} />
              Preview rule sequence
            </button>
            <button disabled={!canExportSources} onClick={()=>void exportNativeRound()} title={sourceExportHint}>
              <Download size={14} />Export native round sources
            </button>
          </div>
          <details><summary>Advanced script export</summary>
            <p className="subtle">The script and encounter-plan ZIP describes authoring intent. It does not contain a generated native scenario or a playable map.</p>
            <button disabled={busy} onClick={exportRound}><Download size={14} />Export script &amp; encounter plan</button>
            <details><summary>Bind controller to native source encounters</summary>
              <p className="subtle">Choose the exact compiled singleplayer map as the rules source. If you appended encounters, build and open that output first. This reads source inventory; it does not modify encounters or prove navigation. Bound controllers keep the scenario’s existing player equipment.</p>
              {(!sourceMatches||catalog?.sourceScenarioType!==0)&&<Notice>Select the matching singleplayer rules source and use solo native rules before binding a controller.</Notice>}
              {!catalog?.encounters?.length&&<p className="subtle">No decoded native encounters in this source. Create inactive source encounters in AI &amp; scenario or a compatible native editor, then build and reopen the result.</p>}
              <button disabled={busy||!sourceMatches||catalog?.sourceScenarioType!==0}
                title="Replace the temporary binding selection with exact decoded generated encounter names, actors, counts and inactive flags. Script ownership must still be reviewed separately."
                onClick={()=>{if(!catalog)return;try{const names=matchGeneratedFirefightGroups(config,catalog);setBindingDraft({...nativeBinding,names});setOwnershipReviewed(false);setError('');}catch(problem){setError(String(problem));}}}>Match generated group names</button>
              {config.waves.map((wave,w)=>wave.groups.map((group,g)=>{
                const enemy=config.enemies.find(enemy=>enemy.id===group.enemyId),value=nativeBinding.names[w]?.[g]??'';
                return <label key={wave.id+':'+g} className="firefight-native-binding">{wave.name} · {enemy?.name??group.enemyId} · {group.count} actors
                  <select aria-label={'Native encounter for '+wave.name+' group '+(g+1)} value={value} disabled={busy||!sourceMatches||catalog?.sourceScenarioType!==0} onChange={event=>updateBinding(w,g,event.target.value)}>
                    <option value="">Choose an inactive matching encounter…</option>
                    {(catalog?.encounters??[]).map((encounter,index)=>{
                      const mismatch=!/^[A-Za-z_][A-Za-z0-9_/-]{0,30}$/.test(encounter.name)||!!encounter.issue||encounter.normalCount!==group.count||encounter.insaneCount!==group.count||encounter.actorVariantPaths.length!==1||!enemy||tagKey(encounter.actorVariantPaths[0])!==tagKey(enemy.actorVariantPath);
                      const alreadyUsed=nativeBinding.names.flat().includes(encounter.name)&&value!==encounter.name;
                      return <option key={encounter.name+':'+index} value={encounter.name} disabled={mismatch||alreadyUsed}>{encounter.name} · {encounter.normalCount??'?'} actors{encounter.issue?' · '+encounter.issue:mismatch?' · actor/count mismatch':alreadyUsed?' · already assigned':''}</option>;
                    })}
                  </select>
                </label>;
              }))}
              <label>Activation<select aria-label="Bound controller activation" value={nativeBinding.activation} disabled={busy} onChange={event=>{setOwnershipReviewed(false);setBindingDraft({...nativeBinding,activation:event.target.value as 'manual'|'startup'});}}>
                <option value="manual">Manual · set gs_ff_start true in reviewed HaloScript</option><option value="startup">Start automatically · add a startup script</option>
              </select></label>
              <label><input type="checkbox" checked={ownershipReviewed} disabled={busy||!sourceMatches||catalog?.sourceScenarioType!==0} onChange={event=>setOwnershipReviewed(event.target.checked)}/>I reviewed the original scripts; only this controller will manipulate these encounters.</label>
              {config.nativeHudMessages===true&&<p className="subtle">HUD-enabled bound source requires Runtime Dock details → Firefight groups & controller. Prepare and review the native HUD append with the groups and controller, then build the isolated revision. Standalone controller download cannot apply a native HUD merge.</p>}
              <button disabled={busy||config.nativeHudMessages===true||!sourceMatches||catalog?.sourceScenarioType!==0||!ownershipReviewed||config.waves.some((wave,w)=>wave.groups.some((_,g)=>!nativeBinding.names[w]?.[g]))} onClick={exportBoundController}><Download size={14}/>Download bound controller .hsc</button>
              <p className="subtle">Review this module, then Runtime Dock → Attach new controller/script source → Attach source &amp; compile. Existing source modules are retained; matching names may need manual reconciliation. This is solo source authoring, not runtime configuration import, Live Link, multiplayer AI or gameplay acceptance.</p>
            </details>
          </details>
          {sourceExport&&<details open><summary>{staleExport?'Previous source export · changed since export':sourceExport.receipt.status!=='exported'?'Source export · did not finish':sourceExport.receipt.blockers.length?'Source export · resolve blockers':'Source export · not compiled'}</summary>
            {sourceExport.receipt.sources&&<>
              <code className="wrap-code">{sourceExport.receipt.sources.scenarioPlanPath}</code>
              <p className="subtle">{sourceExport.receipt.sources.commands.length} construction commands · {sourceExport.receipt.sources.dependencies.length} dependency entries. Includes source geometry, HaloScript and Firefight authoring metadata. Matching editable tags and native compilation are still required.</p>
              <button onClick={()=>void call('reveal_folder',{kind:'quickforgeSources',id:project.id+':'+sourceExport.receipt.jobId}).catch(problem=>setError(String(problem)))}>Open exported source folder</button>
            </>}
            {sourceExport.receipt.blockers.map((message,index)=><p key={index}>{message}</p>)}
          </details>}
          {roundIssue ? <Notice>{roundIssue}</Notice> : prepared &&
            <p role="status" className="subtle">Native solo source attached. Save and build to validate. Manual source edits are protected.</p>}
          {validation && (
            <div className="forge-rule-result">
              <Pill tone={validation.valid ? 'green' : 'amber'}>
                {validation.valid ? 'Authoring validation passed' : 'Authoring validation blocked'}
              </Pill>
              <p>Runtime integration: not connected.</p>
              {validation.diagnostics.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
              {validation.missingActorVariants.map((path) => (
                <code key={path}>Missing actor: {path}</code>
              ))}
              {validation.missingEquipment.map((path) => (
                <code key={path}>Missing equipment or starting weapon: {path}</code>
              ))}
            </div>
          )}
          {simulation && (
            <section className="forge-rule-result">
              <h3>Offline rules preview</h3>
              <p>Scripted virtual spawn/kill events · no gameplay or network verification.</p>
              <Pill>{simulation.state.phase}</Pill>
              <p>
                Wave {simulation.state.waveNumber} · round {simulation.state.roundNumber} · virtual score{' '}
                {simulation.state.score}
              </p>
              {simulation.events.length > 100 && (
                <div className="analysis-actions">
                  <button type="button" disabled={!eventOffset} onClick={()=>setEventOffset(eventOffset-100)}>Previous events</button>
                  <small role="status">Showing {eventOffset+1}–{Math.min(eventOffset+100,simulation.events.length)} of {simulation.events.length} events</small>
                  <button type="button" disabled={eventOffset+100>=simulation.events.length} onClick={()=>setEventOffset(eventOffset+100)}>Next events</button>
                </div>
              )}
              <ol key={eventOffset} start={eventOffset+1}>
                {simulation.events.slice(eventOffset, eventOffset+100).map((event, i) => (
                  <li key={i}>
                    <time>{(event.atMs / 1000).toFixed(1)}s</time>
                    <strong>{event.kind}</strong>
                    <span>{event.detail}</span>
                  </li>
                ))}
              </ol>
              {simulation.diagnostics.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </section>
          )}
          </section>
        </div>
      )}
    </div>
  );
}
