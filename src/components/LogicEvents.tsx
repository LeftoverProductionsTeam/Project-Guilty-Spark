import {call} from '../api';
import {beginProjectMutation} from '../projectMutation';
import {renameCampaignBinding} from '../haloScript';
import {missionFightConflict} from '../scenarioBindings';
import type {MissionBeat} from '../creatorStudio';
import { CampaignDestination } from './CampaignDestination';
import {conquestSignals,hillAreas} from '../haloGametypeScenario';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ForgeNode, QuickForgeDocument } from '../forge';
import {
  type VariableComparison, addLogicTrigger,
  addLogicSequence, duplicateLogicSequence, campaignPickups, joinCampaignFights, addCampaignFight, readCampaignFight, fightPopulation, changeFightCount, moveCombatStage, campaignFightIssue, combatStages, combatSteps, sequenceStepLimit, type CampaignFight,
  bindLogicDevice,
  addHandwrittenSource,
  centerDoorTrigger,
  connectDoor,
  connectVehicleCrew,
  copyDeviceBehavior,
  isLogicTarget, eligibleCrew, crewSeatReview, passengerSeatIssue, referencesLogicTarget, reservedSequenceTargets, removeSequenceStep, checkpointAfterFight, campaignSequenceIssue, sequenceTextIssue, sequenceVariables, renameSequenceWriter, variableSequenceIssue,
  logicDocument,
  setNativeLogicName, connectGarageDoor,
  setDevicePositionControl,
  setNativeTransportSignals,
  transportSignalNames,
  extractionLayout,
  addExtractionZone,
} from '../nativeLogic';
import type { LogicAction, LogicEvent, LogicRule, NativeLogicSource } from '../nativeLogic';
import { isSoloSurvivalMode } from '../firefight';
import { withoutLinkedScripts, objectiveEvent, haloSourceDeclarations } from '../haloScript';
import { downloadLocalText } from '../exportHelpers';
import { NumberField } from './ui';

function CrewSeats({projectId,vehicle,group,rules,editing,value,change,label,areas,unloadAt,onDropArea,rideSeconds,onRideChange,onBlocked}:{
  onBlocked?:(blocked:boolean)=>void;
  rideSeconds?:number;onRideChange:(seconds:number)=>void;
  areas:NonNullable<QuickForgeDocument['logic']>['triggers'];unloadAt?:string;onDropArea:(id:string)=>void;
  projectId?:string;vehicle?:QuickForgeDocument['placements'][number];
  group?:NonNullable<QuickForgeDocument['campaignEncounters']>[number];rules:LogicRule[];
  editing?:{ruleId:string;step:number};value:string;change:(seat:string)=>void;label:string;
}){
  const [result,setResult]=useState<{scope:string;labels:string[];drivers:string[]|null}>();
  const [busy,setBusy]=useState(false),[issue,setIssue]=useState('');
  const scope=JSON.stringify([projectId,vehicle?.id,vehicle?.tagPath]);
  const seats=result?.scope===scope?result:undefined;
  const read=async()=>{
    if(!vehicle||!projectId||busy)return;
    setBusy(true);setIssue('');setResult(undefined);
    try{
      const [labels,drivers]=await call<[string[],string[]|null]>('campaign_vehicle_seats',{
        projectId,placementId:vehicle.id,expectedTag:vehicle.tagPath
      });
      setResult({scope,labels,drivers});
    }catch(error){setIssue(String(error));}
    finally{setBusy(false);}
  };
  const review=(seat:string)=>{
    const status=crewSeatReview(seats?.labels??[],seat,group,vehicle?.id??'',rules,editing);
    if(!status.issue&&unloadAt&&seats)status.issue=passengerSeatIssue(seats.labels,seats.drivers,seat);
    return status;
  };
  const chosen=seats&&value?review(value):undefined;
  const blocked=busy||!!chosen?.issue;
  useEffect(()=>onBlocked?.(blocked),[blocked,onBlocked]);
  return <div>
    {projectId&&vehicle&&<button type="button" disabled={busy} onClick={read}>{busy?'Reading seats…':seats?'Refresh seats':'Read vehicle seats'}</button>}
    {issue&&<small role="alert">{issue}</small>}
    {seats&&<>
      <div className="button-row">{[...new Set(seats.labels.filter(s=>s.trim()))].map(seat=>{
        const status=review(seat);
        return <button type="button" key={seat} aria-pressed={seat===value} disabled={!!status.issue} onClick={()=>change(seat)}>
          {seats.drivers?.includes(seat)?'Driver · ':''}{seat} × {status.count}{status.issue?' · '+status.issue:''}
        </button>;
      })}</div>
      {!seats.labels.some(s=>s.trim())&&<small>No named seats in this vehicle.</small>}
      {!seats.drivers&&<small>Driver positions could not be identified.</small>}
    </>}
    <label>Seat label<input aria-label={label} maxLength={31} value={value}
      placeholder="Choose above or type part of a label" onChange={e=>change(e.target.value)}/></label>
    <label>Drop-off area<select value={unloadAt??''} onChange={e=>onDropArea(e.target.value)}>
      <option value="">Stay aboard</option>
      {areas.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>
    {!areas.length&&<small>Add a trigger volume at the destination to unload passengers.</small>}
    {unloadAt&&<>
      <label>Minimum ride time (seconds)<NumberField label="Minimum ride time (seconds)"
        min={0} max={3600} value={rideSeconds??0} onCommit={onRideChange}/></label>
      <small>After boarding, passengers wait at least this long and exit only inside the chosen area. Use a full passenger seat label. Set up the driver or route separately.</small>
    </>}
    {chosen&&<small role="status">{chosen.issue||chosen.count+' matching seats · '+chosen.required+' needed'}</small>}
  </div>;
}

/** Instance-bound authoring inside the existing Inspector/history/compiler. */
export function CampaignScriptComparison({review}:{review:ReturnType<typeof import('../hceekSourcePack').reviewCampaignScriptImport>}){
  return <>
    {review.skipped.length>0&&<p>Already present · {review.skipped.join(', ')}</p>}
    {review.replacements.map(row=><details key={row.filename}>
      <summary>Compare changes · {row.filename}</summary>
      <strong>Current script</strong><pre style={{maxHeight:'10rem',overflow:'auto'}}>{row.before}</pre>
      <strong>From ZIP</strong><pre style={{maxHeight:'10rem',overflow:'auto'}}>{row.after}</pre>
    </details>)}
    {review.added.map(name=><details key={name}><summary>{name}</summary>
      <pre style={{maxHeight:'12rem',overflow:'auto'}}>{review.next.logic?.handwrittenSources?.find(row=>row.filename===name)?.content}</pre>
    </details>)}
  </>;
}

export type CampaignAreaEdit={
  project:import('../types').Project;
  edit:(project:import('../types').Project,description:string)=>boolean|void;
};
export default function LogicEvents({
  projectId,document: doc,
  waves,rounds,
  node,
  source,
  missions,missionGatedExtraction=false,campaignEdit,
  initiallyOpen=false,
  commit,
  onSelect,
}: {
  projectId?:string;
  document: QuickForgeDocument;
  rounds?: number;
  waves?: readonly import('../firefight').WaveDefinition[];
  node: ForgeNode | null;
  source?: NativeLogicSource;
  campaignEdit?:CampaignAreaEdit;
  missions?:readonly MissionBeat[];
  missionGatedExtraction?:boolean;
  initiallyOpen?:boolean;
  commit: (doc: QuickForgeDocument, description: string) => void;
  onSelect: (id: string) => void;
}) {
  const [crewEncounter,setCrewEncounter]=useState(''),[crewSeat,setCrewSeat]=useState('');
  const [spawnCrew,setSpawnCrew]=useState(false);
  const [dropArea,setDropArea]=useState('');
  const [rideSeconds,setRideSeconds]=useState(0);
  const [crewBlocked,setCrewBlocked]=useState(false);
  useEffect(()=>{setCrewEncounter('');setCrewSeat('');setSpawnCrew(false);setDropArea('');setRideSeconds(0);},[node?.value.id,projectId]);
  const [open, setOpen] = useState(initiallyOpen),
    [error, setError] = useState('');
  const [triggerId, setTriggerId] = useState(''),
    [targetId, setTargetId] = useState('');
  const [copyFrom, setCopyFrom] = useState(''),
    [moduleName, setModuleName] = useState('');
  const [scriptReview,setScriptReview]=useState<ReturnType<typeof import('../hceekSourcePack').reviewCampaignScriptImport>>();
  useEffect(()=>setScriptReview(undefined),[doc]);
  const latestDocument = useRef(doc);
  latestDocument.current = doc;
  const sourceLimit = doc.runtimeId === 'mccSteam' ? 1024 * 1024 : 256 * 1024;
  useEffect(() => {
    if (isLogicTarget(node)) setOpen(true);
  }, [node?.value.id]);
  const logic = doc.logic ?? (doc.gameMode==='campaign'&&doc.startingProfile?logicDocument(doc):undefined),
    doors = doc.placements.filter((p) => p.tagClass === 'mach');
  const handwritten = logic?.handwrittenSources ?? [];
  const selectedModule = handwritten.find((m) => m.filename === moduleName) ?? handwritten[0];
  const overridden = logic?.manualSource != null;
  const campaign = doc.gameMode === 'campaign' && !doc.native;
  const groups = campaign ? doc.campaignEncounters ?? [] : [];
  const crew=groups.find(g=>g.name===crewEncounter);
  const inactiveGroups = groups.filter(group => !group.startActive);
  const namedVehicles = campaign ? doc.placements.filter(p => p.tagClass === 'vehi' && p.nativeName) : [];
  const scriptModules = useMemo(() => {
    const names = new Map<string,string[]>();
    for (const module of doc.logic?.handwrittenSources ?? []) {
      try {
        for (const declaration of haloSourceDeclarations(module.content)) {
          const name = declaration.name;
          if (declaration.kind === 'script' && declaration.type === 'dormant' &&
            /^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(name) && !/^gs_/i.test(name)) {
            names.set(name,[...names.get(name)??[],module.filename]);
          }
        }
      } catch {
        // The existing compiler reports errors in an unfinished source module.
      }
    }
    return names;
  }, [doc.logic?.handwrittenSources]);
  const dormantScripts=useMemo(()=>Array.from(scriptModules.keys()).sort(),[scriptModules]);
  const moduleUsers=useMemo(()=>{
    if(!selectedModule)return [];
    const owned=new Set(Array.from(scriptModules)
      .filter(([,files])=>files.includes(selectedModule.filename))
      .map(([name])=>name.toLowerCase()));
    return (logic?.rules??[]).filter(rule=>rule.actions.some(action=>
      action.kind==='wakeScript'&&owned.has(action.scriptName.toLowerCase())));
  },[scriptModules,selectedModule,logic?.rules]);
  const objectiveActions=useMemo(()=>{
    const names=new Map<string,string>();
    if(campaign)missions?.forEach((beat,index)=>{
      if(beat.trigger!=='manual'||beat.squadNumber)return;
      const name=objectiveEvent({quickForge:doc},'gs_complete_'+(index+1));
      if(name&&dormantScripts.includes(name))names.set(name,'Complete objective '+(index+1)+' · '+(beat.title.trim()||'Untitled'));
    });
    return names;
  },[campaign,missions,doc,dormantScripts]);
  const extraction=useMemo(()=>extractionLayout(doc,{activationPowered:!missionGatedExtraction}),[doc,missionGatedExtraction]);
  const vehicleSelected=node?.type==='placement'&&node.value.tagClass==='vehi';
  const vehicleNamingUnavailable=vehicleSelected&&(!!doc.native||!['campaign','firefight','zombie'].includes(doc.gameMode));
  const hasTransportSignals=vehicleSelected&&node.value.transportSignals===true;
  const controlSelected=node?.type==='placement'&&node.value.tagClass==='ctrl';
  const machineSelected=node?.type==='placement'&&node.value.tagClass==='mach';
  const ownDevice=logic?.devices.find(device=>device.placementId===node?.value.id);
  const positionControl=logic?.devices.find(device=>device.placementId===ownDevice?.positionControlId);
  const eligibleSwitches=doc.placements.filter(placement=>placement.tagClass==='ctrl'&&
    !(logic?.devices.find(device=>device.placementId===placement.id)?.nativeName??'').startsWith('extraction_'));
  const namingNeedsDoorBinding=node?.type==='placement'&&node.value.tagClass==='mach'&&
    !logic?.devices.some(d=>d.placementId===node.value.id);
  const nativeBindingName=node?.type==='trigger'?node.value.nativeName??'':
    node?.type==='placement'?(vehicleSelected?node.value.nativeName??'':logic?.devices.find(d=>d.placementId===node.value.id)?.nativeName??''):'';
  const trigger =
    node?.type === 'trigger'
      ? node.value.id
      : logic?.triggers.some((t) => t.id === triggerId)
        ? triggerId
        : (logic?.triggers[0]?.id ?? '');
  const target =
    node?.type === 'placement' && node.value.tagClass === 'mach'
      ? node.value.id
      : doors.some((d) => d.id === targetId)
        ? targetId
        : (doors[0]?.id ?? '');
  const garageLinked=campaign&&vehicleSelected&&target&&['vehicleOccupied','vehicleEmpty'].every(kind=>
    logic?.rules.some(r=>r.event.kind===kind&&'targetId' in r.event&&r.event.targetId===node.value.id&&
      r.actions.some(a=>a.kind==='devicePosition'&&a.targetId===target)));
  const [allSequences,setAllSequences]=useState(false);
  const allRules=logic?.rules??[];
  const filterId=node && isLogicTarget(node)?node.value.id:null;
  const rules=filterId&&!allSequences?allRules.filter(rule=>referencesLogicTarget(rule,filterId)):allRules;
  const currentCampaign=useRef(campaignEdit);
  currentCampaign.current=campaignEdit;
  useEffect(()=>{currentCampaign.current=campaignEdit;return()=>{currentCampaign.current=undefined;};},[campaignEdit]);
  const applyNativeBinding=(name:string)=>{
    if(!node)return false;
    try {
      if(campaignEdit&&(node.type==='trigger'||controlSelected||machineSelected)&&doc.gameMode==='campaign'&&!doc.native&&nativeBindingName&&name.trim()!==nativeBindingName){
        const {project,edit}=campaignEdit;
        const release=beginProjectMutation(project.id);
        const kind=node.type==='trigger'?'area':machineSelected?'door':'terminal';
        void renameCampaignBinding(project,node.value.id,name,kind).then(next=>{
          if(currentCampaign.current?.project!==project||edit(next,'Rename campaign '+kind+' and update objectives')===false)
            throw Error('The map changed. Select the '+kind+' and try again.');
          setError('');release();
        }).catch(problem=>{release(problem);setError(String(problem));});
        return false;
      }
      const next=setNativeLogicName(latestDocument.current,node,name);
      if(next!==latestDocument.current)commit(next,'Set native scenario name');
      setError('');return true;
    } catch(error){setError(String(error));return false;}
  };
  const applyDevicePositionControl=(machineId:string,controlId:string)=>{
    try{
      const current=latestDocument.current;
      const next=setDevicePositionControl(current,machineId,controlId);
      if(next!==current)commit(next,controlId?'Link native switch to machine':'Disconnect native switch');
      setError('');
    }catch(problem){setError(String(problem));}
  };
  const changeTransportSignals=(enabled:boolean)=>{
    if(!node)return;
    try{const next=setNativeTransportSignals(latestDocument.current,node,enabled);if(next!==latestDocument.current)commit(next,'Change native transport groups');setError('');}
    catch(problem){setError(String(problem));}
  };
  const createCrewConnection=(atStart:boolean)=>{if(node?.type!=='placement'||node.value.tagClass!=='vehi')return;try{commit(connectVehicleCrew(latestDocument.current,node.value.id,crewEncounter,crewSeat,atStart?{kind:'timer',seconds:.1}:{kind:'enter',triggerId:trigger},spawnCrew&&!!crew&&!crew.startActive,dropArea,rideSeconds),'Seat AI crew');setCrewSeat('');setDropArea('');setRideSeconds(0);setError('');}catch(problem){setError(String(problem));}};
  const createExtractionZone=(role:'activation'|'return')=>{
    try {
      const added=addExtractionZone(latestDocument.current,role);
      if(added.document!==latestDocument.current)commit(added.document,'Add native Extraction '+role+' volume');
      onSelect(added.id);setError('');
    } catch(error){setError(String(error));}
  };
  const changeRule = (id: string, update: (rule: LogicRule) => LogicRule) => {
    const current = latestDocument.current;
    const next = logicDocument(current);
    next.rules = next.rules.map(rule => {
      if (rule.id !== id) return rule;
      const updated = update(rule);
      if(filterId&&!referencesLogicTarget(updated,filterId))setAllSequences(true);
      for (const action of updated.actions) {
        if (action.kind === 'devicePosition' || action.kind === 'devicePower') bindLogicDevice(next, action.targetId);
      }
      if (updated.condition) bindLogicDevice(next, updated.condition.targetId);
      return updated;
    });
    const issue=variableSequenceIssue(next.rules)||campaignSequenceIssue(next.rules,current.campaignEncounters??[]);
    setError(issue);
    if(!issue)commit({ ...current, logic: next }, 'Edit Logic / Events connection');
  };
  const add = () => {
    const position = node
      ? ([node.value.position[0], node.value.position[1], node.value.position[2] + 1.5] as [
          number,
          number,
          number,
        ])
      : ([0, 0, 1.5] as [number, number, number]);
    const added = addLogicTrigger(doc, position);
    commit(added.document, 'Add native trigger volume');
    onSelect(added.id);
    setOpen(true);
  };
  return (
    <details className="forge-logic-events" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Logic / Events <span>{rules.length} connections</span>
      </summary>
      <div className="forge-logic-content">
        {overridden && (
          <p className="forge-hint" role="status">
            Visual connections are paused while the generated file is manually overridden. Handwritten
            companion files remain separate. Return to generated source explicitly to change these
            connections.
          </p>
        )}
        <fieldset className="forge-logic-visual" disabled={overridden}>
          {isLogicTarget(node)&&node&&<label>
            Native scenario name
            <input key={node.value.id+':'+nativeBindingName} aria-label="Native scenario name"
              defaultValue={nativeBindingName} maxLength={31} placeholder={vehicleSelected?'Unnamed until assigned':'Automatic unique name'}
              disabled={node.value.locked||namingNeedsDoorBinding||vehicleNamingUnavailable||hasTransportSignals}
              title={vehicleSelected?'Standard solo vehicle binding. Blank leaves this vehicle unnamed; display names and handwritten scripts remain separate.':namingNeedsDoorBinding?'Connect this door to a trigger below first; naming alone must not change automatic operation.':'Optional exact native script/engine binding. Display name and identity stay separate; blank restores the generated name.'}
              onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}}
              onBlur={e=>{e.currentTarget.value=applyNativeBinding(e.currentTarget.value)?e.currentTarget.value.trim():nativeBindingName;}}/>
            {namingNeedsDoorBinding&&<small className="forge-hint">Connect the door to a trigger below before assigning its native name. Automatic operation is preserved.</small>}
            <small className="forge-hint">{campaignEdit&&controlSelected&&doc.gameMode==='campaign'&&!doc.native
              ? 'Renaming this switch updates linked objectives and keeps door connections. Place it where a nearby player can aim at the control.'
              : campaignEdit&&node.type==='trigger'&&doc.gameMode==='campaign'&&!doc.native
              ? 'Renaming this area updates linked objectives and conditions together. Custom scripts stay unchanged.'
              : 'Handwritten scripts stay unchanged. Extraction needs both controls, both volumes and a compatible runtime.'}</small>
          </label>}
          {vehicleSelected&&<>
            {campaign&&<div className="studio-fields">
              <label>Garage door
                <select value={target} disabled={!doors.length} onChange={e=>setTargetId(e.target.value)}>
                  {!doors.length&&<option value="">Place a door first</option>}
                  {doors.map(d=><option key={d.id} value={d.id}>{d.name} · {d.position.map(n=>Number(n.toFixed(1))).join(', ')}</option>)}
                </select>
              </label>
              {garageLinked?<small role="status">Connected. Edit the boarding and exit events below.</small>:<>
              <button type="button" disabled={!target||node.value.locked} onClick={()=>{
                try{
                  commit(connectGarageDoor(latestDocument.current,node.value.id,target),'Connect vehicle to garage door');
                  setError('');
                }catch(error){setError(String(error));}
              }}>Connect garage door</button>
              <small>Opens when someone boards and closes when the last occupant leaves.</small>
              </>}
            </div>}
            {vehicleNamingUnavailable?<p className="forge-hint">Vehicle script names require editable solo source. Use the matching native source editor for recovered maps; multiplayer collections do not expose these bindings.</p>:<div className="button-row" aria-label="Forerunner transport vehicle roles">
              {['extraction_pelican','extraction_spirit'].map(name=><button key={name} disabled={node?.value.locked||hasTransportSignals||nativeBindingName===name} title={hasTransportSignals?'Disable transport groups before changing the craft role.':undefined} onClick={()=>applyNativeBinding(name)}>{name==='extraction_pelican'?'Bind UNSC Pelican':'Bind Covenant Spirit'}</button>)}
            </div>}
            {nativeBindingName&&<button disabled={node?.value.locked||hasTransportSignals} title={hasTransportSignals?'Disable transport groups first; existing script references are not rewritten.':undefined} onClick={()=>applyNativeBinding('')}>Clear native vehicle name</button>}
            <label className="checkbox-label"><input type="checkbox" checked={hasTransportSignals}
              disabled={node?.value.locked||!hasTransportSignals&&(vehicleNamingUnavailable||!transportSignalNames(nativeBindingName).length)}
              onChange={event=>changeTransportSignals(event.target.checked)}/>Create boarding, recall &amp; landing groups</label>
            <p className="forge-hint">Bind the matching craft first. Disable these generated groups before renaming it. Disabling removes their definitions from the next fresh build; review existing script references first. This edits native map definitions; Forerunner controls actual readiness, recall and landing, with no inventory authority in Spark.</p>
            {hasTransportSignals&&<details><summary>Native transport signal definitions</summary>
              {transportSignalNames(nativeBindingName).map(name=><div key={name}><code>{name}</code> · initial value 0 · repeatable</div>)}
              <p className="forge-hint">The compatible Forerunner host updates these dedicated groups. Native HaloScript can read them with device_group_get; never share them with device power or position. A legacy engine can retain the zero definitions without driving them. Wait for both the correct pad volume and the matching _landed group before opening doors or reporting arrival. A volume, hover command or elapsed time alone is not a landing. Old builds without the landing group must be rebuilt; legacy engines do not drive it. Actual boarding, landing, recall and flight need game verification.</p>
            </details>}
            <details className="native-ai-vehicle-seating"><summary>AI vehicle seating</summary>
              {doc.gameMode!=='campaign'||vehicleNamingUnavailable?<p className="forge-hint">Use editable Campaign source with authored encounters. Recovered maps and survival controllers retain their native script workflow.</p>:<>
              <div className="forge-logic-pair"><label>AI encounter<select aria-label="AI crew encounter" value={crewEncounter} onChange={event=>{setCrewEncounter(event.target.value);setSpawnCrew(false);}}><option value="">Choose an authored campaign group</option>{doc.campaignEncounters?.map(group=><option key={group.name} value={group.name}>{group.name} · {group.count??1} authored starts</option>)}</select></label>
              <CrewSeats key={node?.value.id} projectId={projectId} vehicle={node?.type==='placement'?node.value:undefined}
                areas={logic?.triggers??[]} unloadAt={dropArea} onDropArea={id=>{setDropArea(id);if(!id)setRideSeconds(0);}}
                rideSeconds={rideSeconds} onRideChange={setRideSeconds} onBlocked={setCrewBlocked}
                group={crew} rules={allRules} value={crewSeat} change={setCrewSeat} label="AI crew seat text"/></div>
              {crew&&!crew.startActive&&<label><input type="checkbox" checked={spawnCrew} onChange={e=>setSpawnCrew(e.target.checked)}/>Spawn this crew before boarding</label>}
              {crew&&!crew.startActive&&!spawnCrew&&<small>Another sequence or mission must spawn this crew first.</small>}
              <div className="button-row"><button type="button" disabled={node?.value.locked||!nativeBindingName||!crewEncounter||!crewSeat||crewBlocked} onClick={()=>createCrewConnection(true)}>Seat AI at level start</button><button type="button" disabled={node?.value.locked||!nativeBindingName||!crewEncounter||!crewSeat||!trigger||crewBlocked} onClick={()=>createCrewConnection(false)}>Enter → seat AI crew</button></div>
              <p className="forge-hint">Name and save the vehicle, then read its seats. Each crew needs enough seats for its largest difficulty setting.</p>
              </>}
            </details>
            <p className="forge-hint">A native vehicle name is not a flight controller. In Forerunner Extraction, declaring either transport requires physical boarding: provide the correct craft, usable seats, pilot, approach/landing/return scripts and crew callbacks. Spark does not grant loot, teleport passengers or verify flight here. Copied vehicle events get fresh names. Transport roles stay with the original.</p>
          </>}
          {(node?.type==='trigger'||controlSelected)&&<div className="button-row" aria-label="Forerunner native Extraction marker roles">
            {(node?.type==='trigger'?
              [['extraction_zone','Activation zone'],['extraction_return','Safe return zone']]:
              [['extraction_deploy','Deploy terminal'],['extraction_activate','Activate terminal'],
                ['extraction_loadout','Loadout terminal'],['extraction_debrief','Debrief terminal']]).map(([name,label])=>
              <button key={name} disabled={node?.value.locked||nativeBindingName===name}
                title={'Bind the standard native name '+name+'; this does not enable the runtime mode.'}
                onClick={()=>applyNativeBinding(name)}>{label}</button>)}
          </div>}
          {nativeBindingName.startsWith('extraction_')&&<p className="forge-hint">Place the deploy terminal inside the safe return volume, outside activation.
            Place the activation terminal inside its zone. Place optional loadout and debrief terminals inside the safe hub, on a walkable approach.</p>}
          {extraction.present&&<details className="forge-details">
            <summary>Extraction layout · {extraction.bindings}/4 native bindings</summary>
            <p className="forge-hint">Hub starts: {extraction.playerStarts.safe==null?'Unavailable until both zones are bound':extraction.playerStarts.safe+' / '+extraction.playerStarts.total+' inside the hub and outside activation'}.
              Every authored start is checked, including hidden starts and other game-mode filters. Use Select beside an issue to edit that start; no starts are moved automatically.</p>
            <div className="button-row">
              <button disabled={!extraction.activate||!!extraction.activation}
                title="Create one editable 6 × 6 × 4 activation volume around the named terminal. Existing objects stay in place."
                onClick={()=>createExtractionZone('activation')}>Add activation zone at terminal</button>
              <button disabled={!extraction.deploy||!!extraction.returnZone}
                title="Create one editable 6 × 6 × 4 hub return volume around the deployment terminal. Review the route and floor afterward."
                onClick={()=>createExtractionZone('return')}>Add safe return zone at terminal</button>
            </div>
            <div className="button-row">
              {([['Deploy terminal',extraction.deploy],['Activate terminal',extraction.activate],
                ['Loadout terminal',extraction.loadout],['Debrief terminal',extraction.debrief],
                ['Activation zone',extraction.activation],['Return zone',extraction.returnZone]] as const)
                .map(([label,value])=>value&&<button key={label} aria-label={'Select '+label.toLowerCase()} onClick={()=>onSelect(value.id)}
                  title={'Select the authored '+label.toLowerCase()+' in this project'}>{label}</button>)}
            </div>
            <ul className="forge-hint">{extraction.issues.map((issue,i)=><li key={i}>
              {issue.message}{issue.objectId&&<button className="small-button" onClick={()=>onSelect(issue.objectId!)}>Select</button>}
            </li>)}</ul>
            <p className="forge-hint">Checks use authored terminal origins and yaw-aligned volumes only.
              Native control tags, player clearance, physical routes, runtime configuration and gameplay remain unverified.
              No timer, teleport, inventory award or engine activation is added.</p>
            <p className="forge-hint">Save, then build from Build &amp; playtest. A successful native build independently checks named device bindings and positions,
              plus trigger names, rotational basis, corners and dimensions. Read Native marker readback in the build details.
              This does not enable Forerunner Extraction or prove the physical route; use the supported staged solo test afterward.</p>
          </details>}
          <div className="button-row">
            <button onClick={add}>Add trigger volume</button>
          </div>
          {controlSelected&&!doc.native&&!nativeBindingName.startsWith('extraction_')&&
            (doors.length?<details className="forge-details">
              <summary>Doors &amp; platforms · {logic?.devices.filter(d=>d.positionControlId===node.value.id).length??0} connected</summary>
              <p className="forge-hint">Choose which machines follow this switch. They share its starting position. A momentary switch may close the door again before a player reaches it.</p>
              {doors.map(machine=>{
                const owner=logic?.devices.find(d=>d.placementId===machine.id)?.positionControlId;
                const linked=owner===node.value.id;
                const other=owner&&!linked;
                return <label className="checkbox-label" key={machine.id}>
                  <input type="checkbox" checked={linked} disabled={machine.locked||node.value.locked||!!other}
                    onChange={event=>applyDevicePositionControl(machine.id,event.target.checked?node.value.id:'')}/>
                  {machine.name}{machine.locked||node.value.locked?' · Locked':other?' · Disconnect from '+(eligibleSwitches.find(s=>s.id===owner)?.name??'its current switch')+' first':''}
                </label>;
              })}
            </details>:<p className="forge-hint">Place a door or platform to connect it to this switch.</p>)}
          {machineSelected&&!doc.native&&(eligibleSwitches.length>0||ownDevice?.positionControlId)&&
            <label>Position switch
              <select aria-label="Machine position switch" value={ownDevice?.positionControlId??''} disabled={node.value.locked}
                onChange={e=>applyDevicePositionControl(node.value.id,e.target.value)}>
                <option value="">No shared switch</option>
                {eligibleSwitches.map(control=><option key={control.id} value={control.id}>{control.name}</option>)}
              </select>
              <span className="forge-hint">Use a player-operated control with a native door or platform. The control’s initial position applies to every connected machine.</span>
            </label>}
          {!controlSelected&&!vehicleSelected&&<>
          {!doors.length && (
            <p className="forge-hint">
              In the Asset library, choose Show → Doors & devices and drag in a door. Drop a Trigger volume
              nearby, resize its box, then connect it here.
            </p>
          )}
          {doors.length > 0 && (
            <p className="forge-hint">
              Choose a trigger and a door below, then use a simple setup. Open Native HaloScript to customize
              the generated script.
            </p>
          )}
          <div className="forge-logic-pair">
            <label>
              From trigger
              <select
                aria-label="Logic source trigger"
                value={trigger}
                onChange={(e) => setTriggerId(e.target.value)}
                disabled={node?.type === 'trigger'}
              >
                <option value="" disabled>
                  Choose a trigger…
                </option>
                {logic?.triggers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              To door / device
              <select
                aria-label="Logic target device"
                value={target}
                onChange={(e) => setTargetId(e.target.value)}
                disabled={node?.type === 'placement' && node.value.tagClass === 'mach'}
              >
                <option value="" disabled>
                  Choose a device…
                </option>
                {doors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="button-row">
            <button
              disabled={!trigger || !target || node?.value.locked}
              title="Center a 6 × 3 × 3 trigger around this door so players can approach from either side. You can resize it afterward."
              onClick={() => {
                try {
                  commit(
                    centerDoorTrigger(doc, trigger, target),
                    'Center trigger across both door approaches',
                  );
                  setError('');
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              Cover both sides
            </button>
            <button
              disabled={!trigger || !target || node?.value.locked}
              onClick={() => {
                try {
                  commit(connectDoor(doc, trigger, target), 'Connect trigger → open door');
                  setError('');
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              Enter → Open
            </button>
            <button
              disabled={!trigger || !target || node?.value.locked}
              onClick={() => {
                try {
                  commit(connectDoor(doc, trigger, target, 'exit', 0), 'Connect exit → close door');
                  setError('');
                } catch (e) {
                  setError(String(e));
                }
              }}
            >
              Leave → Close
            </button>
          </div>
          {trigger && target && (
            <p className="forge-hint">
              Simple setups repeat after the player leaves and re-enters. Cover both sides for a return path;
              enable Once for a one-time event.
            </p>
          )}
          {doors.length > 1 && (
            <div className="forge-logic-pair">
              <label>
                Reuse a device setup
                <select
                  aria-label="Copy behavior from device"
                  value={copyFrom}
                  onChange={(e) => setCopyFrom(e.target.value)}
                >
                  <option value="">Choose a configured device…</option>
                  {doors
                    .filter((d) => d.id !== target && logic?.devices.some((b) => b.placementId === d.id))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={!target || !copyFrom || node?.value.locked}
                title="Copy this setup to the selected door with independent triggers and native names. Existing destination behavior is preserved."
                onClick={() => {
                  try {
                    const copied = copyDeviceBehavior(doc, copyFrom, target);
                    commit(copied.document, 'Copy behavior to independent device instance');
                    onSelect(copied.triggerIds[0] ?? target);
                    setError('');
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Copy behavior
              </button>
            </div>
          )}
          </>}
          {filterId&&allRules.length>0&&<label>Show sequences
            <select value={allSequences?'all':'selection'} onChange={e=>setAllSequences(e.target.value==='all')}>
              <option value="selection">Selected object ({allRules.filter(rule=>referencesLogicTarget(rule,filterId)).length})</option>
              <option value="all">Entire level ({allRules.length})</option>
            </select>
          </label>}
          {campaign&&<CampaignFightSetup doc={doc} missions={missions} commit={(plan,original,following,arrival)=>{
            const next=original&&following?joinCampaignFights(latestDocument.current,original,plan,following,arrival??'')
              :addCampaignFight(latestDocument.current,plan,original);
            const changed=original?next.logic!.rules.find(r=>r.id===original.id)!:next.logic!.rules.at(-1)!;
            if(filterId&&!referencesLogicTarget(changed,filterId))setAllSequences(true);
            commit(next,following?'Join combat sequences':original?'Revise combat objective':'Add combat objective');
            setError('');
          }}/>}
          <RuleSequences rounds={rounds} projectId={projectId} mapName={doc.name} mapVersion={doc.runtimeId==='mccSteam'?13:609} waves={waves} hillIds={hillAreas(doc.objectives).map(h=>h.usageId)}
            setStartLock={(hill,initiallyLocked)=>{
              const current=latestDocument.current;
              const next=logicDocument(current);
              next.rules=next.rules.map(rule=>({...rule,actions:rule.actions.map(a=>
                a.kind==='hillLock'&&a.hill===hill?{...a,initiallyLocked}:a)}));
              commit({...current,logic:next},'Change starting hill lock');
            }}
            signals={conquestSignals(doc)} rules={rules} logic={logic} trigger={trigger} selectedVehicle={vehicleSelected ? node.value.id : ''}
            allowCrew={campaign&&['haloCustomEdition','chupathingyCe','mccSteam'].includes(doc.runtimeId)} doors={doors} pickups={doc.placements.filter(p=>p.tagClass==='weap'||p.tagClass==='eqip')} selectedDoor={target} vehicles={namedVehicles} groups={groups} inactiveGroups={inactiveGroups}
            objectiveActions={objectiveActions} dormantScripts={dormantScripts} campaign={campaign} survival={!doc.native && isSoloSurvivalMode(doc.gameMode)} onSelect={onSelect} changeRule={changeRule}
            renameWriter={(id,index,name)=>{
              const current=latestDocument.current,next=logicDocument(current);
              renameSequenceWriter(next.rules,id,index,name);
              const issue=variableSequenceIssue(next.rules);
              setError(issue);
              if(!issue)commit({...current,logic:next},'Rename logic variable');
            }}
            addSequence={event=>{
              try {
                const added=addLogicSequence(latestDocument.current,event,{kind:'delay',seconds:1});
                if(filterId&&!referencesLogicTarget(added.logic!.rules.at(-1)!,filterId))setAllSequences(true);
                commit(added,'Add Logic / Events sequence');
                setError('');
              } catch (problem) { setError(String(problem)); }
            }}
            duplicateRule={id=>{
              try {
                commit(duplicateLogicSequence(latestDocument.current,id),'Duplicate sequence');
                setError('');
              } catch(problem) { setError(String(problem)); }
            }}
            removeRule={id=>{
              const current=latestDocument.current, next=logicDocument(current);
              next.rules=next.rules.filter(rule=>rule.id!==id);
              const issue=variableSequenceIssue(next.rules);
              setError(issue);
              if(!issue)commit({...current,logic:next}, 'Remove logic connection');
            }} />
          {node?.type === 'placement' &&
            ['mach','ctrl'].includes(node.value.tagClass) &&
            logic?.devices
              .filter((d) => d.placementId === node.value.id)
              .map((device) => (
                <div key={device.placementId} className="forge-logic-pair">
                  <label>
                    Initial position
                    <NumberField
                      label="Initial logic device position"
                      value={positionControl?.initialPosition??device.initialPosition}
                      disabled={!!positionControl||node.value.locked}
                      min={0}
                      max={1}
                      step={0.1}
                      onCommit={(initialPosition) => {
                        const next = logicDocument(doc);
                        next.devices = next.devices.map((d) =>
                          d.placementId === device.placementId ? { ...d, initialPosition } : d,
                        );
                        commit({ ...doc, logic: next }, 'Change initial device position');
                      }}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={device.powered}
                      onChange={(e) => {
                        const next = logicDocument(doc);
                        next.devices = next.devices.map((d) =>
                          d.placementId === device.placementId ? { ...d, powered: e.target.checked } : d,
                        );
                        commit({ ...doc, logic: next }, 'Change initial device power');
                      }}
                    />
                    Powered
                  </label>
                </div>
              ))}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <details className="forge-handwritten-sources">
          <summary>Handwritten scripts · {handwritten.length} files</summary>
          <p className="forge-hint">
            Keep original .hsc files alongside generated events. Comments and line endings are preserved. The
            native compiler checks them together; importing does not turn code into a visual graph.
          </p>
          <label className="forge-script-import">
            {campaign?'Import .hsc or Spark Editing Kit ZIP':'Import .hsc'}
            <input
              type="file"
              accept={campaign?".hsc,.zip":".hsc"}
              aria-label="Import handwritten HaloScript"
              onChange={async (e) => {
                const input = e.currentTarget,
                  file = input.files?.[0];
                if (!file) return;
                try {
                  setScriptReview(undefined);
                  if(campaign&&file.name.toLowerCase().endsWith('.zip')){
                    const {SOURCE_TREE_LIMIT}=await import('../sourceZip');
                    if(file.size>SOURCE_TREE_LIMIT)throw Error('Choose a Spark source ZIP up to 16 MiB.');
                    const {reviewCampaignScriptImport}=await import('../hceekSourcePack');
                    const review=reviewCampaignScriptImport(doc,new Uint8Array(await file.arrayBuffer()),true);
                    if(latestDocument.current!==doc)throw Error('The map changed. Select the ZIP again.');
                    setScriptReview(review);
                    setError('');
                    return;
                  }
                  if (file.size > sourceLimit)
                    throw Error(
                      `Choose an ASCII .hsc source within ${sourceLimit / 1024} KiB for this target.`,
                    );
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  if (bytes.some((b) => b === 0 || b > 127))
                    throw Error(
                      'This file is not ASCII HaloScript. No encoding or original bytes were changed.',
                    );
                  if (latestDocument.current !== doc)
                    throw Error(
                      'The source document changed during import. Select the intended document and import again; existing work was preserved.',
                    );
                  const content = new TextDecoder().decode(bytes);
                  commit(
                    addHandwrittenSource(doc, file.name, content),
                    'Import original handwritten HaloScript',
                  );
                  setModuleName(file.name);
                  setError('');
                } catch (error) {
                  setError(String(error));
                } finally {
                  input.value = '';
                }
              }}
            />
          </label>
          {scriptReview?.original===doc&&<section aria-label="Review custom scripts">
            <p>Review the custom scripts before importing. Startup scripts can run when the map loads.</p>
            <CampaignScriptComparison review={scriptReview}/>
            <div className="button-row">
              {(!!scriptReview.added.length||!!scriptReview.replacements.length)&&<button type="button" onClick={()=>{
                if(latestDocument.current!==scriptReview.original){setError('The map changed. Select the ZIP again.');return}
                commit(scriptReview.next,'Import custom campaign scripts');
                setModuleName(scriptReview.added[0]??scriptReview.replacements[0].filename);setScriptReview(undefined);
              }}>{scriptReview.replacements.length?
                'Replace '+scriptReview.replacements.length+' and add '+scriptReview.added.length+' scripts':
                'Import '+scriptReview.added.length+' custom '+(scriptReview.added.length===1?'script':'scripts')}</button>}
              <button type="button" onClick={()=>setScriptReview(undefined)}>{scriptReview.added.length||scriptReview.replacements.length?'Cancel':'Close'}</button>
            </div>
          </section>}
          {selectedModule && (
            <>
              <label>
                Source file
                <select
                  aria-label="Handwritten source file"
                  value={selectedModule.filename}
                  onChange={(e) => setModuleName(e.target.value)}
                >
                  {handwritten.map((m) => (
                    <option key={m.filename} value={m.filename}>
                      {m.filename} · {m.content.length.toLocaleString()} bytes
                    </option>
                  ))}
                </select>
              </label>
              <textarea
                aria-label="Handwritten HaloScript source"
                spellCheck={false}
                maxLength={sourceLimit}
                rows={6}
                value={selectedModule.content}
                onChange={(e) => {
                  const next = logicDocument(doc);
                  next.handwrittenSources = handwritten.map((m) =>
                    m.filename === selectedModule.filename ? { ...m, content: e.target.value } : m,
                  );
                  commit({ ...doc, logic: next }, 'Edit handwritten HaloScript module');
                }}
              />
              <button
                onClick={() =>
                  downloadLocalText(
                    selectedModule.filename,
                    selectedModule.content,
                    'text/plain;charset=utf-8',
                  )
                }
              >
                Export original .hsc
              </button>
              {moduleUsers.length>0&&<p className="forge-hint">Change the linked step before removing this file. Used by {moduleUsers.map(rule=>rule.name||rule.id).join(', ')}.</p>}
              <button type="button" disabled={moduleUsers.length>0} title="Exclude this module from the next build. Undo restores its exact source; the original file is untouched."
                onClick={()=>{
                  const next=logicDocument(doc);
                  try{
                    const names=Array.from(scriptModules).filter(([,files])=>files.includes(selectedModule.filename)).map(([name])=>name);
                    next.handwrittenSources=withoutLinkedScripts(logic!,selectedModule,names);
                  }catch(problem){setError(problem instanceof Error?problem.message:String(problem));return;}
                  setError('');
                  commit({...doc,logic:next},'Remove handwritten module from build');
                  setModuleName('');
                }}>Remove from this build</button>
              <p className="forge-hint">Removal changes this project's source list only. Export the original first
                if needed; Undo restores the module. Files in other projects and prior builds are untouched.</p>
            </>
          )}
        </details>
        {logic && (
          <details>
            <summary>Native HaloScript · {source ? 'source ready' : 'checking…'}</summary>
            <label>
              <input
                type="checkbox"
                checked={logic.manualSource !== undefined && logic.manualSource !== null}
                disabled={(!source && !logic.manualSource)||(doc.gameMode==='campaign'&&!!doc.startingProfile&&!logic.manualSource)}
                title={doc.gameMode==='campaign'&&doc.startingProfile?'Disable Campaign starting loadout in Map properties before taking over generated startup HaloScript.':undefined}
                onChange={(e) =>
                  commit(
                    {
                      ...doc,
                      logic: { ...logic, manualSource: e.target.checked ? source?.content : undefined },
                    },
                    e.target.checked ? 'Edit native logic source' : 'Regenerate native logic source',
                  )
                }
              />
              Edit real HaloScript
            </label>
            <textarea
              aria-label="Native logic HaloScript"
              maxLength={65536}
              spellCheck={false}
              readOnly={logic.manualSource === undefined || logic.manualSource === null}
              value={logic.manualSource ?? source?.content ?? ''}
              rows={9}
              onChange={(e) =>
                commit(
                  { ...doc, logic: { ...logic, manualSource: e.target.value } },
                  'Edit native HaloScript source',
                )
              }
            />
            <p className="forge-hint">
              Exports standard gs_logic.hsc with source-linked rule names. Keep those names when editing.
              Native compilation validates actual functions and target limits; existing handwritten files are
              never overwritten.
            </p>
            <button
              disabled={!source}
              onClick={() =>
                source && downloadLocalText(source.filename, source.content, 'text/plain;charset=utf-8')
              }
            >
              Export .hsc
            </button>
          </details>
        )}
      </div>
    </details>
  );
}

function SequenceText({kind,label,value,commit}:{
  kind:'sequence'|'objective'|'variable';label:string;value:string;commit:(text:string)=>void;
}){
  const [draft,setDraft]=useState<string|null>(null);
  const [error,setError]=useState('');
  const cancel=useRef(false);
  const issue=draft===null?error:sequenceTextIssue(kind,draft.trim());
  return <>
    <input aria-label={label} maxLength={kind==='objective'?254:kind==='sequence'?160:32}
      value={draft??value} aria-invalid={!!issue}
      onChange={e=>{setDraft(e.target.value);setError('');}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Enter'||e.key==='Escape'){
          e.preventDefault();e.stopPropagation();cancel.current=e.key==='Escape';e.currentTarget.blur();
        }
      }}
      onBlur={()=>{
        const next=draft?.trim();
        setDraft(null);
        if(cancel.current){cancel.current=false;setError('');return;}
        if(next==null)return;
        if(issue){setError(issue+' Kept the previous value.');return;}
        if(next!==value)commit(next);
      }}/>
    {issue&&<small role="alert">{issue}</small>}
  </>;
}

type SequenceProps = {
  projectId?:string;
  mapName:string; mapVersion:13|609;
  renameWriter:(id:string,index:number,name:string)=>void;
  allowCrew:boolean;
  rounds?: number;
  waves?: readonly import('../firefight').WaveDefinition[];
  hillIds:number[];
  setStartLock:(hill:number,locked:boolean)=>void;
  signals: ReturnType<typeof conquestSignals>;
  rules: LogicRule[];
  logic?: QuickForgeDocument['logic'];
  trigger: string;
  selectedVehicle: string;
  doors: QuickForgeDocument['placements'];
  pickups: QuickForgeDocument['placements'];
  selectedDoor: string;
  vehicles: QuickForgeDocument['placements'];
  groups: NonNullable<QuickForgeDocument['campaignEncounters']>;
  inactiveGroups: NonNullable<QuickForgeDocument['campaignEncounters']>;
  objectiveActions:Map<string,string>;
  dormantScripts: string[];
  campaign: boolean;
  survival: boolean;
  onSelect: (id:string)=>void;
  changeRule: (id:string, update:(rule:LogicRule)=>LogicRule)=>void;
  addSequence: (event:LogicEvent)=>void;
  duplicateRule: (id:string)=>void;
  removeRule: (id:string)=>void;
};

export function CampaignFightSetup({doc,commit,missions,standalone=false}:{doc:QuickForgeDocument;missions?:readonly MissionBeat[];standalone?:boolean;commit:(plan:CampaignFight,original?:LogicRule,following?:LogicRule,arrival?:string)=>void}){
  const groups=doc.campaignEncounters??[];
  const empty:CampaignFight={first:'',second:'',objective:'',nextObjective:'',triggerId:'',finish:!missions?.length};
  const [plan,setPlan]=useState<CampaignFight>(empty);
  const [original,setOriginal]=useState<LogicRule>();
  const [following,setFollowing]=useState<LogicRule>();
  const [arrival,setArrival]=useState('');
  const resetJoin=()=>{setFollowing(undefined);setArrival('');};
  const [open,setOpen]=useState(false);
  const [failure,setFailure]=useState('');
  const update=(patch:Partial<CampaignFight>)=>{setFailure('');setPlan(p=>({...p,...patch}));};
  const stages=combatStages(plan);
  const used=new Set(stages.flatMap(stage=>stage.groups));
  const unused=groups.find(g=>!used.has(g.name)&&!g.spawner?.minimum&&!g.spawner?.respawnSeconds);
  const steps=combatSteps(plan);
  const tail=useMemo(()=>following&&readCampaignFight(following),[following]);
  const {issue,total}=useMemo(()=>{
    if(!open)return {issue:'',total:steps};
    const conflict=missionFightConflict(missions??[],[...combatStages(plan),...(tail?combatStages(tail):[])].flatMap(stage=>stage.groups));
    if(conflict)return {issue:conflict,total:steps};
    if(!original||!following)return {issue:campaignFightIssue(doc,plan,original),total:steps};
    try{
      const next=joinCampaignFights(doc,original,plan,following,arrival);
      return {issue:'',total:next.logic!.rules.find(r=>r.id===original.id)!.actions.length};
    }catch(error){return {issue:error instanceof Error?error.message:String(error),total:steps};}
  },[open,original,following,steps,doc,plan,arrival,missions,tail]);
  const editable=useMemo(()=>open?(doc.logic?.rules??[]).filter(rule=>readCampaignFight(rule)):[],[open,doc.logic?.rules]);
  const pickups=useMemo(()=>open?campaignPickups(doc,original?.id):[],[open,doc,original?.id]);
  const reserved=new Set(plan.rewards?.flat());
  const priorGroups=useMemo(()=>original?combatStages(readCampaignFight(original)!).flatMap(s=>s.groups):[],[original]);
  const removedNames=priorGroups.filter(n=>!used.has(n));
  const options=open&&groups.map(g=><option key={g.name} value={g.name}>{g.name} · {g.actorPath.split(/[\\/]/).at(-1)}</option>);
  return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Build a combat objective</summary>
    {open&&standalone&&<small>Runs alongside mission steps. Choose a starting area or mission start. Use Include squad mates to bring enemy types in together. Build &amp; playtest includes this sequence. A mission-only script export does not.</small>}
    {open&&(editable.length>0||original)&&<>
      <label>Combat sequence<select value={original?.id??''} onChange={e=>{
        const picked=editable.find(r=>r.id===e.target.value);
        resetJoin();setOriginal(picked?structuredClone(picked):undefined);
        setPlan(picked?readCampaignFight(picked)!:empty);
        setFailure('');
      }}>
        <option value="">New combat objective</option>
        {editable.map((r,i)=><option value={r.id} key={r.id}>{i+1} · {r.name}</option>)}
        {original&&!editable.some(r=>r.id===original.id)&&<option value={original.id}>Sequence changed</option>}
      </select></label>
      <small>Switching sequences discards unapplied edits. Use the step editor for custom sequences.</small>
    </>}
    {open&&original&&issue&&<button type="button" onClick={()=>{
      const current=editable.find(r=>r.id===original.id);
      resetJoin();setOriginal(current?structuredClone(current):undefined);
      setPlan(current?readCampaignFight(current)!:empty);
      setFailure('');
    }}>Discard edits and reload</button>}
    {open&&(!groups.length?<small>Place an AI spawner or add a group in AI encounters first.</small>:<>
      <label>Start<select value={plan.triggerId} onChange={e=>update({triggerId:e.target.value})}>
        <option value="">At mission start</option>
        {doc.logic?.triggers.map(t=><option key={t.id} value={t.id}>Enter {t.name}</option>)}
      </select></label>
      {stages.map((stage,index)=>{
        const label=['First','Second'][index]??'Stage '+(index+1);
        const population=fightPopulation(groups,stage.groups,plan);
        const canMove=stages.every(s=>s.groups[0]);
        const spawners=new Set(groups.filter(g=>stage.groups.includes(g.name)&&g.spawner).map(g=>g.spawner!.group));
        const companions=groups.filter(g=>g.spawner&&spawners.has(g.spawner.group)&&!used.has(g.name));
        const extra=plan.reinforcements??[];
        const seconds=plan.retrySeconds?.[index];
        const setLimit=(value?:number)=>{
          const retrySeconds=[...(plan.retrySeconds??[])];
          retrySeconds[index]=value;
          update({retrySeconds});
        };
        const removed=plan.retrySeconds?.slice(0,index);
        const travel=plan.travel?.slice(0,index-1);
        const rewards=plan.rewards?.slice(0,index);
        const prizes=plan.rewards?.[index]??[];
        const setRewards=(ids:string[])=>update({rewards:stages.map((_,i)=>i===index?ids:plan.rewards?.[i]??[])});
        const stop=plan.travel?.[index-1];
        const changeStop=(id:string,objective=stop?.objective??'')=>{
          const route=[...(plan.travel??[])];
          route[index-1]=id?{id,objective}:undefined;
          update({travel:route});
        };
        const change=(names:string[],objective=stage.objective)=>{
          const [name,...others]=names;
          if(index===0)update({first:name,additionalFirst:others,objective});
          else if(index===1)update({second:name,additionalSecond:others,nextObjective:objective});
          else update({reinforcements:extra.map((v,i)=>i===index-2?{groups:names,objective}:v)});
        };
        return <div key={index}>
          {index>0&&(!!doc.logic?.triggers.length||!!stop)&&<>
            <label>Before fight {index+1}<select value={stop?.id??''} onChange={e=>changeStop(e.target.value)}>
              <option value="">Continue after the previous fight</option>
              {doc.logic?.triggers.map(t=><option key={t.id} value={t.id}>Reach {t.name}</option>)}
            </select></label>
            {stop&&<label>Travel objective<input value={stop.objective} maxLength={254} placeholder="Move to the bridge"
              onChange={e=>changeStop(stop.id,e.target.value)}/></label>}
          </>}
          {stage.groups.map((name,i)=><div className="button-row" key={i}>
            <label>{label} group{i?' '+(i+1):''}<select value={name} onChange={e=>change(stage.groups.map((g,j)=>j===i?e.target.value:g))}>
              <option value="" disabled={index===1&&i===0}>Choose a group</option>{options}
            </select></label>
            {i>0&&<button type="button" onClick={()=>change(stage.groups.filter((_,j)=>i!==j))}>Remove group</button>}
          </div>)}
          {!!population.rows.length&&<details>
            <summary>Enemy counts · Normal {population.normal} · Insane {population.insane}</summary>
            <small>Counts apply to these squads throughout the map. Each start can supply one enemy.</small>
            {population.rows.map(({group,counts,changed})=><div key={group.name}>
              <strong>{group.name} · {group.count??1} starts{changed?' · Edited':''}</strong>
              <div className="studio-fields">
                {(['normal','insane'] as const).map(field=><label key={field}>{field==='normal'?'Normal':'Insane'}
                  <NumberField label={group.name+' '+field+' count'} value={counts[field]} min={0} max={group.count??1} step={1}
                    onCommit={n=>update({populations:changeFightCount(plan,group,field,n)})}/>
                </label>)}
              </div>
            </div>)}
          </details>}
          {population.rows.length>0&&population.missing&&seconds==null&&<small role="status">No enemies on {population.missing}. This fight may advance immediately.</small>}
          <label>{label} objective<input value={stage.objective} maxLength={254} placeholder={index?'Defeat the reinforcements':'Clear the landing zone'} onChange={e=>change(stage.groups,e.target.value)}/></label>
          <details>
            <summary>Supplies after fight {index+1} · {prizes.length}</summary>
            <small>Place weapons or equipment in the level. Selected items stay hidden until this fight is clear.</small>
            {prizes.map(id=><div className="button-row" key={id}>
              {pickups.find(p=>p.id===id)?.name??'Unavailable pickup'}
              <button type="button" onClick={()=>setRewards(prizes.filter(p=>p!==id))}>Remove reward</button>
            </div>)}
            <label>Add pickup<select value="" disabled={steps>=sequenceStepLimit} onChange={e=>{if(e.target.value)setRewards([...prizes,e.target.value]);}}>
              <option value="">{steps>=sequenceStepLimit?'No steps left':pickups.some(p=>!reserved.has(p.id))?'Choose a placed pickup':'Place an unused pickup first'}</option>
              {pickups.map(p=>!reserved.has(p.id)&&<option key={p.id} value={p.id}>{p.name} · {p.position.map(n=>Number(n.toFixed(1))).join(', ')}</option>)}
            </select></label>
          </details>
          <div className="button-row">
            <label><input type="checkbox" checked={seconds!=null} onChange={e=>setLimit(e.target.checked?60:undefined)}/>Retry on timeout</label>
            {seconds!=null&&<label>Seconds<NumberField label={label+' fight seconds'} value={seconds} min={1} max={1092} step={1} onCommit={n=>setLimit(Math.round(n))}/></label>}
            {!!companions.length&&<button type="button" onClick={()=>change([...stage.groups,...companions.map(g=>g.name)])}>Include squad mates ({companions.length})</button>}
            {index>0&&<button type="button" disabled={!canMove} onClick={()=>update(moveCombatStage(plan,index,-1))}>Move fight earlier</button>}
            {index+1<stages.length&&<button type="button" disabled={!canMove} onClick={()=>update(moveCombatStage(plan,index,1))}>Move fight later</button>}
            {unused&&(seconds!=null||steps+2<=sequenceStepLimit)&&<button type="button" onClick={()=>change([...stage.groups,unused.name])}>Add group to this fight</button>}
            {index>0&&index===stages.length-1&&<button type="button" onClick={()=>index===1?update({rewards,travel,retrySeconds:removed,second:'',additionalSecond:[],nextObjective:''}):update({rewards,travel,retrySeconds:removed,reinforcements:extra.slice(0,-1)})}>Remove last fight</button>}
          </div>
        </div>;
      })}
      {plan.second&&<small>{doc.logic?.triggers.length?'Moving fights keeps the travel route in order.':'Add a trigger volume to require travel between fights.'}</small>}
      {!plan.second&&<label>Second group<select value="" onChange={e=>update({second:e.target.value})}>
        <option value="">No second fight</option>{options}
      </select></label>}
      {plan.second&&unused&&steps+4<=sequenceStepLimit&&<button type="button" onClick={()=>update({reinforcements:[...(plan.reinforcements??[]),{groups:[unused.name],objective:''}]})}>Add reinforcement stage</button>}
      {(doc.logic?.triggers.length||plan.destinationId)?<>
        <label>After the last fight<select value={plan.destinationId??''} onChange={e=>update({destinationId:e.target.value})}>
          <option value="">Continue immediately</option>
          {doc.logic?.triggers.map(t=><option key={t.id} value={t.id}>Reach {t.name}</option>)}
        </select></label>
        {plan.destinationId&&<label>Destination objective<input value={plan.destinationObjective??''} maxLength={254}
          placeholder="Reach the landing pad" onChange={e=>update({destinationObjective:e.target.value})}/></label>}
      </>:<small>Add a trigger volume to require a destination after the last fight.</small>}
      <label>Mission outcome<select value={plan.finish?'finish':'save'} onChange={e=>{resetJoin();update({finish:e.target.value==='finish'});}}>
        <option value="finish">Finish mission</option><option value="save">Save a checkpoint and continue</option>
      </select></label>
      {plan.finish&&<CampaignDestination key={(original?.id??'new')+doc.runtimeId} mapName={doc.name}
        version={doc.runtimeId==='mccSteam'?13:609} optional label="Next campaign map"
        value={plan.nextLevel??''} choose={name=>update({nextLevel:name||undefined})}/>}
      {original&&plan.finish&&editable.length>1&&<small>Choose “Save a checkpoint and continue” to join this fight to another sequence.</small>}
      {original&&!plan.finish&&(editable.length>1||following)&&<>
        <label>Continue this mission<select value={following?.id??''} onChange={e=>{
          const selected=editable.find(r=>r.id===e.target.value);
          setFollowing(selected?structuredClone(selected):undefined);setArrival('');setFailure('');
        }}>
          <option value="">Keep sequences separate</option>
          {editable.map((rule,i)=>rule.id!==original.id&&<option key={rule.id} value={rule.id}>Continue with {i+1} · {rule.name}</option>)}
          {following&&!editable.some(r=>r.id===following.id)&&<option value={following.id}>Sequence changed</option>}
        </select></label>
        {tail&&<>
          <small>{combatStages(tail).map(s=>s.objective).join(' → ')} · {tail.finish?tail.nextLevel?'Continue to '+tail.nextLevel:'Finish mission':'Save checkpoint'}</small>
          {tail.triggerId&&!plan.destinationId&&<label>Travel objective for {doc.logic?.triggers.find(t=>t.id===tail.triggerId)?.name}
            <input value={arrival} maxLength={254} placeholder="Reach the next area" onChange={e=>{setArrival(e.target.value);setFailure('');}}/></label>}
          <small>Joining replaces both sequences with one. The second waits until the first is cleared and any travel objective is met. Undo restores both.</small>
        </>}
      </>}
      {!!removedNames.length&&<small>Removed groups stay inactive until assigned elsewhere or enabled at map start in AI encounters. {removedNames.join(', ')}</small>}
      <small>{following&&issue?'First sequence · ':''}{total}/{sequenceStepLimit} steps. Groups in each fight appear together. Defeat all of them to advance. {plan.second?'Halo waits for a safe checkpoint between fights. ':''}{plan.retrySeconds?.some(Boolean)?'Timed fights save before spawning. If no enemies appear within the chosen time, Halo retries. The fight timer starts when enemies appear.':'You can edit each step afterward.'}</small>
      {!!plan.populations?.length&&<button type="button" onClick={()=>update({populations:[]})}>Reset population edits</button>}
      {(failure||issue)&&<small role="status">{failure||issue}</small>}
      <button type="button" disabled={!!issue} onClick={()=>{
        try{commit(plan,original,following,arrival);resetJoin();setOpen(false);setOriginal(undefined);setPlan(empty);setFailure('');}
        catch(error){setFailure(String(error));}
      }}>{following?'Join combat sequences':original?'Apply combat changes':'Add combat sequence'}</button>
    </>)}
  </details>;
}

function RuleSequences({projectId,waves,rounds,allowCrew,hillIds,setStartLock,signals,rules,logic,trigger,selectedVehicle,doors,pickups,selectedDoor,vehicles,groups,inactiveGroups,objectiveActions,dormantScripts,
  campaign,mapName,mapVersion,survival,onSelect,renameWriter,changeRule,addSequence,duplicateRule,removeRule}:SequenceProps) {
  const firstVehicle = vehicles.find(vehicle=>vehicle.id===selectedVehicle) ?? vehicles[0];
  const variables=sequenceVariables(logic?.rules??[]);
  const variableField=(name:string,atLeast:number,comparison:VariableComparison|undefined,
    update:(name:string,atLeast:number,comparison?:VariableComparison)=>void)=><>
    <label>Variable<select aria-label="Sequence variable" value={name} onChange={e=>update(e.target.value,atLeast,comparison)}>
      {!variables.includes(name)&&<option value={name}>{name} (no active sequence updates this)</option>}
      {variables.map(v=><option key={v} value={v}>{v}</option>)}
    </select></label>
    <label>Comparison<select aria-label="Variable comparison" value={comparison??'atLeast'}
      onChange={e=>update(name,atLeast,e.target.value==='atLeast'?undefined:e.target.value as VariableComparison)}>
      <option value="atLeast">At least</option><option value="above">Greater than</option>
      <option value="equal">Equal to</option><option value="notEqual">Different from</option>
      <option value="below">Less than</option><option value="atMost">At most</option>
    </select></label>
    <label>Value<NumberField label="Variable threshold" value={atLeast} min={-32767} max={32767}
      onCommit={n=>update(name,Math.round(n),comparison)}/></label>
    {!variables.includes(name)&&<small role="alert">Add a Set variable or Change variable step with this name in an enabled sequence.</small>}
  </>;
  const eventFor = (kind:LogicEvent['kind']):LogicEvent => {
    if (kind==='variable') return {kind,name:variables[0]??'Stage',atLeast:1};
    if (kind==='conquest') return {kind,signal:signals[0].signal,percent:50};
    if (kind==='timer') return {kind, seconds:1};
    if (kind==='survivalEnded') return {kind,victory:true};
    if (kind==='waveCleared') return {kind, wave:1};
    if (kind==='enter' || kind==='exit') return {kind, triggerId:trigger};
    return {kind, targetId:firstVehicle!.id};
  };
  const actions: {label:string; action:LogicAction}[] = [{label:'Wait',action:{kind:'delay',seconds:1}}];
  actions.push({label:'Set variable',action:{kind:'setVariable',name:variables[0]??'Stage',number:1}},
    {label:'Change variable',action:{kind:'changeVariable',name:variables[0]??'Stage',number:1}},
    {label:'Wait for variable',action:{kind:'waitForVariable',name:variables[0]??'Stage',atLeast:1}});
  const initialState=(hill:number)=>{
    const existing=logic?.rules.flatMap(rule=>rule.actions).find(a=>a.kind==='hillLock'&&a.hill===hill);
    return existing?.kind==='hillLock'?existing.initiallyLocked:true;
  };
  if(signals.length)actions.push({label:'Award a Conquest point',action:{kind:'awardTicket',team:'red'}});
  if(signals.length&&hillIds.length)actions.push({label:'Lock or unlock hill',
    action:{kind:'hillLock',hill:hillIds[0],locked:false,initiallyLocked:initialState(hillIds[0])}});
  if (doors[0]) {
    for (const [label,kind,value] of [
      ['Open door','devicePosition',1], ['Close door','devicePosition',0],
      ['Power on','devicePower',1], ['Power off','devicePower',0],
    ] as const) actions.push({label,action:{kind,value,targetId:doors[0].id}});
  }
  if (inactiveGroups[0]) actions.push({label:'Spawn encounter',action:{kind:'aiPlace',encounterName:inactiveGroups[0].name}});
  if (groups[0]) actions.push({label:'Wait for encounter clear',action:{kind:'waitForEncounterClear',encounterName:groups[0].name}});
  const teams = Object.entries({player:'Player',human:'Marines',covenant:'Covenant',flood:'Flood',sentinel:'Sentinels'});
  if(campaign&&logic?.triggers.length)actions.push({label:'Wait for a player in area',action:{kind:'waitForArea',triggerId:logic.triggers[0].id}});
  if (campaign) actions.push(
    {label:'Request checkpoint',action:{kind:'checkpoint'}},
    {label:'Wait for safe checkpoint',action:{kind:'saveAndWait'}},
    {label:'Timed encounter · retry on timeout',action:{kind:'timedEncounter',encounterName:inactiveGroups[0]?.name??'',seconds:60}},
    {label:'Finish mission',action:{kind:'finishMission'}},
    {label:'Change alliance',action:{kind:'alliance',first:'player',second:'human',allied:true}},
    {label:'Set objective',action:{kind:'objective',text:'Objective updated.'}});
  for(const [scriptName,label] of objectiveActions)actions.push({label,action:{kind:'wakeScript',scriptName}});
  const customScripts=dormantScripts.filter(name=>!objectiveActions.has(name));
  if (customScripts[0]) actions.push({label:'Start dormant script',action:{kind:'wakeScript',scriptName:customScripts[0]}});
  const actionKey = (action:LogicAction) => action.kind==='wakeScript'&&objectiveActions.has(action.scriptName)
    ? 'objective:'+action.scriptName : 'value' in action ? action.kind+':'+action.value : action.kind;
  return <>
    <button type="button" disabled={(logic?.rules.length??0)>=32} onClick={()=>addSequence(eventFor(
      selectedVehicle && firstVehicle?.id===selectedVehicle ? 'vehicleOccupied' : trigger ? 'enter' : 'timer',
    ))}>Add sequence</button>
    {rules.map(rule=>{
      const split=rule.branch?.otherwiseFrom;
      const updateAction=(index:number, action:LogicAction)=>changeRule(rule.id,current=>({
        ...current,once:current.once||action.kind==='releaseSupplies'||action.kind==='timedEncounter'||action.kind==='finishMission',
        actions:current.actions.map((step,i)=>i===index?action:step),
      }));
      const moveAction=(index:number, direction:number)=>changeRule(rule.id,current=>{
        const steps=[...current.actions];
        [steps[index],steps[index+direction]]=[steps[index+direction],steps[index]];
        return {...current,actions:steps};
      });
      return <section className="forge-logic-rule" key={rule.id} aria-label={'Logic connection '+rule.name}>
        <div className="forge-logic-rule-heading">
          <SequenceText kind="sequence" label="Logic connection name" value={rule.name}
            commit={name=>changeRule(rule.id,r=>({...r,name}))}/>
          <button type="button" disabled={(logic?.rules.length??0)>=32}
            title={(logic?.rules.length??0)>=32?'Limit of 32 sequences':'Copy with the same targets and variables. Enable the copy when ready.'}
            onClick={()=>duplicateRule(rule.id)}>Duplicate</button>
          <button aria-label={'Remove logic '+rule.name} title="Remove sequence" onClick={()=>removeRule(rule.id)}>×</button>
        </div>
        {!rule.enabled&&<small>Off · Check Enabled below to run this sequence.</small>}
        <div className="forge-logic-pair">
          <label>When<select aria-label="Logic event" value={rule.event.kind}
            onChange={e=>changeRule(rule.id,r=>{
              const event=eventFor(e.target.value as LogicEvent['kind']);
              return {...r,event,once:event.kind==='waveCleared'||event.kind==='survivalEnded'||r.once};
            })}>
            <option value="enter" disabled={!trigger}>Player enters volume</option>
            <option value="exit" disabled={!trigger}>Player leaves volume</option>
            <option value="timer">Timer</option>
            <option value="variable" disabled={!variables.length}>Variable reaches a value{!variables.length&&" · set a variable first"}</option>
            {(signals.length>0||rule.event.kind==="conquest")&&<option disabled={!signals.length} value="conquest">Conquest signal</option>}
            {(survival||rule.event.kind==='survivalEnded')&&<option value="survivalEnded" disabled={!survival}>Survival match ends</option>}
            {(survival||rule.event.kind==='waveCleared')&&<option value="waveCleared" disabled={!survival}>Survival wave cleared</option>}
            {(firstVehicle || 'targetId' in rule.event) && <>
              <option value="vehicleOccupied" disabled={!firstVehicle}>Vehicle becomes occupied</option>
              <option value="vehicleEmpty" disabled={!firstVehicle}>Vehicle empties after use</option>
            </>}
          </select></label>
          {rule.event.kind==='timer' ? <label>Seconds<NumberField label="Logic timer seconds"
            value={rule.event.seconds} min={0.034} max={3600}
            onCommit={seconds=>changeRule(rule.id,r=>({...r,event:{kind:'timer',seconds}}))}/></label>
            : rule.event.kind==='variable' ? variableField(rule.event.name,rule.event.atLeast,rule.event.comparison,
                (name,atLeast,comparison)=>changeRule(rule.id,r=>({...r,event:{kind:'variable',name,atLeast,comparison}})))
            : rule.event.kind==='conquest' ? <>
              <label>Signal<select aria-label="Conquest signal" value={rule.event.signal}
                onChange={e=>changeRule(rule.id,r=>({...r,event:{kind:'conquest',signal:e.target.value,percent:50}}))}>
                {!signals.some(s=>s.signal===('signal' in rule.event ? rule.event.signal : ''))&&
                  <option disabled value={rule.event.signal}>Check hills in Game modes</option>}
                {signals.map(s=><option key={s.signal} value={s.signal}>{s.label}</option>)}
              </select></label>
              {(rule.event.signal.startsWith('gs_tickets_')||rule.event.signal.endsWith('_progress'))&&
                <label>{rule.event.signal.startsWith('gs_tickets_')?'At or below (%)':'At or above (%)'}
                  <NumberField label="Conquest threshold" min={1} max={99} value={rule.event.percent}
                    onCommit={percent=>changeRule(rule.id,r=>r.event.kind==='conquest'?{...r,event:{...r.event,percent:Math.round(percent)}}:r)}/>
                </label>}
            </>
            : rule.event.kind==='survivalEnded' ? <label>Match result
              <select aria-label="Survival match result" value={rule.event.victory?'victory':'failure'}
                onChange={e=>changeRule(rule.id,r=>({...r,event:{kind:'survivalEnded',victory:e.target.value==='victory'}}))}>
                <option value="victory">Victory after all rounds</option>
                <option value="failure" disabled={rule.actions.some(a=>a.kind==='releaseSupplies')}>Defeat or timeout</option>
              </select>
              <small>Runs once. Prepare the native solo round in Firefight rules before building.
                {rule.actions.some(a=>a.kind==='devicePosition'&&a.value===1)&&' A closed, powered door stays open if this is its only action and no switch controls it.'}
                {rule.actions.some(a=>a.kind==='releaseSupplies')?' Remove pickup rewards before choosing defeat.':''}</small>
            </label>
            : rule.event.kind==='waveCleared' ? <>
              <label>Round
                <select aria-label="Cleared round number" value={rule.event.round??1}
                  onChange={e=>{
                    const round=Number(e.target.value);
                    changeRule(rule.id,r=>r.event.kind==='waveCleared'?{...r,event:{kind:'waveCleared',wave:r.event.wave,...(round>1?{round}:{})}}:r);
                  }}>
                  {(rule.event.round??1)>Math.min(32,rounds??32)&&<option disabled value={rule.event.round}>Round {rule.event.round} missing</option>}
                  {Array.from({length:Math.min(32,rounds??32)},(_,i)=><option key={i} value={i+1}>Round {i+1}</option>)}
                </select>
              </label>
              <label>Wave cleared
              {waves?.length ? <select aria-label="Cleared wave number" value={rule.event.wave}
                onChange={e=>changeRule(rule.id,r=>r.event.kind==='waveCleared'?{...r,event:{...r.event,wave:Number(e.target.value)}}:r)}>
                {(rule.event.wave<1||rule.event.wave>Math.min(32,waves.length))&&<option disabled value={rule.event.wave}>Wave {rule.event.wave} missing – choose another</option>}
                {waves.slice(0,32).map((wave,i)=><option key={wave.id} value={i+1}>{i+1} · {wave.name}{wave.boss?' (boss)':''}</option>)}
              </select> : <>
                <NumberField label="Cleared wave number" value={rule.event.wave} min={1} max={32}
                  onCommit={wave=>changeRule(rule.id,r=>r.event.kind==='waveCleared'?{...r,event:{...r.event,wave:Math.round(wave)}}:r)}/>
                <small>Set up waves in Firefight rules before building this round.</small>
              </>}
              {waves&&waves.length>32&&<small>Native solo rounds support the first 32 waves. Shorten the round before compiling.</small>}
              {waves?.length&&rule.event.wave>waves.length?<small role="alert">This round has {waves.length} waves. Select an existing wave before building.</small>:null}
            </label></>
            : <label>{'triggerId' in rule.event ? 'Volume' : 'Vehicle'}
              <select aria-label={'triggerId' in rule.event ? 'Connection trigger' : 'Connection vehicle'}
                value={'triggerId' in rule.event ? rule.event.triggerId : rule.event.targetId}
                onChange={e=>changeRule(rule.id,r=>({...r,event:'triggerId' in r.event
                  ? {...r.event,triggerId:e.target.value} : {...(r.event as Extract<LogicEvent,{targetId:string}>),targetId:e.target.value}}))}>
                {('triggerId' in rule.event ? logic?.triggers??[] : vehicles).map(item=>
                  <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>}
        </div>
        <label title="Check a variable once when this event happens">
          <input type="checkbox" checked={!!rule.branch} disabled={!rule.branch&&!variables.length}
            onChange={e=>changeRule(rule.id,r=>({...r,branch:e.target.checked
              ?{name:variables[0],comparison:'atLeast',value:1}:undefined}))}/>
          Check a variable{!variables.length&&!rule.branch&&' · set a variable first'}
        </label>
        {rule.branch&&<>
          <div className="forge-logic-pair">
            {variableField(rule.branch.name,rule.branch.value,rule.branch.comparison,
              (name,value,comparison)=>changeRule(rule.id,r=>({...r,branch:{...r.branch!,name,value,comparison:comparison??'atLeast'}})))}
          </div>
          <label>If false<select aria-label="If false" value={split??''} onChange={e=>{
            const value=e.target.value;
            changeRule(rule.id,r=>({...r,branch:{...r.branch!,otherwiseFrom:value?Number(value):undefined}}));
          }}>
            <option value="">Skip these steps</option>
            {rule.actions.slice(1).map((_,i)=><option key={i} value={i+1}>Start at step {i+2}</option>)}
          </select></label>
          {split===undefined&&<button type="button" disabled={rule.actions.length>=sequenceStepLimit}
            onClick={()=>changeRule(rule.id,r=>({...r,branch:{...r.branch!,otherwiseFrom:r.actions.length},
              actions:[...r.actions,{kind:'delay',seconds:1}]}))}>Add otherwise step</button>}
          {split!==undefined&&<small>Turning off this check joins both paths into one sequence.</small>}
        </>}
        <ol className="forge-sequence">
          {rule.actions.map((action,index)=>{
            const {supplies:assignedPickups,crews,timed,spawns,otherTimer,otherSave}=reservedSequenceTargets(logic?.rules??rules,rule,index);
            const checkpoint=campaign&&checkpointAfterFight(rule,index,otherTimer);
            const timedGroups=inactiveGroups.filter(group=>!spawns.has(group.name));
            const spawnGroups=inactiveGroups.filter(group=>!timed.has(group.name));
            const availablePickups=pickups.filter(pickup=>!assignedPickups.has(pickup.id)||
              (action.kind==='releaseSupplies'&&pickup.id===action.targetId));
            const availableActions=actions.map(item=>{
              const step=item.action;
              if(step.kind!=='aiPlace'&&step.kind!=='timedEncounter')return item;
              const chosen=(step.kind==='timedEncounter'?timedGroups:spawnGroups)[0];
              return chosen?{...item,action:{...step,encounterName:chosen.name}}:item;
            });
            if((campaign||rule.event.kind==='waveCleared'||(rule.event.kind==='survivalEnded'&&rule.event.victory))&&availablePickups[0])
              availableActions.push({label:'Release weapon or supplies',action:{kind:'releaseSupplies',targetId:availablePickups[0].id}});
            const crewGroups=allowCrew?groups.filter(group=>eligibleCrew(group)&&!crews.has(group.name)):[];
            const craft=firstVehicle&&!firstVehicle.locked?firstVehicle:vehicles.find(v=>!v.locked);
            if(craft&&crewGroups[0])availableActions.push({label:'Seat AI crew',
              action:{kind:'aiVehicleLoad',targetId:craft.id,encounterName:crewGroups[0].name,seat:''}});
            const key=actionKey(action);
            const choices=action.kind==='aiPlace'?spawnGroups:action.kind==='timedEncounter'?timedGroups:action.kind==='aiVehicleLoad'?crewGroups:groups;
            return <li key={index} className="forge-sequence-step">
              {rule.branch&&index===0&&<strong>If true</strong>}
              {index===split&&<strong>Otherwise</strong>}
              <div className="forge-sequence-controls">
                <select aria-label={'Sequence step '+(index+1)} value={key} onChange={e=>{
                  const selected=availableActions.find(item=>actionKey(item.action)===e.target.value)?.action;
                  if (selected) updateAction(index,'value' in selected && 'value' in action
                    ? {...selected,targetId:action.targetId}
                    : (selected.kind==='setVariable'||selected.kind==='changeVariable') && (action.kind==='setVariable'||action.kind==='changeVariable')
                      ? {...selected,name:action.name} : selected);
                }}>
                  {!availableActions.some(item=>actionKey(item.action)===key) &&
                    <option value={key}>{action.kind==='aiVehicleLoad'?'Seat AI crew':action.kind==='releaseSupplies'?'Release supplies · check mode and pickup':'Existing step'}</option>}
                  {availableActions.map(item=><option key={actionKey(item.action)} value={actionKey(item.action)}
                    disabled={(item.action.kind==='waitForVariable'&&!variables.length)||(item.action.kind==='timedEncounter'&&(!timedGroups.length||otherSave))||
                      (item.action.kind==='aiPlace'&&!spawnGroups.length)||
                      (otherTimer&&(item.action.kind==='checkpoint'||item.action.kind==='saveAndWait'))||(item.action.kind==='finishMission'&&index!==rule.actions.length-1&&index+1!==split)}>{item.label}{item.action.kind==='waitForVariable'&&!variables.length&&' · set a variable first'}</option>)}
                </select>
                <button title="Move step up" aria-label={'Move step '+(index+1)+' up'} disabled={!index||action.kind==='finishMission'} onClick={()=>moveAction(index,-1)}>↑</button>
                <button title="Move step down" aria-label={'Move step '+(index+1)+' down'} disabled={index===rule.actions.length-1||rule.actions[index+1]?.kind==='finishMission'} onClick={()=>moveAction(index,1)}>↓</button>
                <button title="Remove step" aria-label={'Remove step '+(index+1)} disabled={rule.actions.length===1||(split===1&&index===0)}
                  onClick={()=>changeRule(rule.id,r=>removeSequenceStep(r,index))}>×</button>
              </div>
              {checkpoint&&<div className="button-row">
                <button type="button" disabled={!!checkpoint.issue}
                  title="Wait until the group is defeated, then save when safe before continuing."
                  onClick={()=>changeRule(rule.id,current=>{
                    const plan=checkpointAfterFight(current,index,otherTimer);
                    return plan&&!plan.issue?{...current,actions:plan.actions,branch:plan.branch}:current;
                  })}>Checkpoint after fight</button>
                {checkpoint.issue&&<small>{checkpoint.issue}</small>}
              </div>}
              {action.kind==='saveAndWait'&&<small>Pause this sequence until Halo can save safely. Use before spawning enemies.</small>}
              {action.kind==='finishMission'&&<CampaignDestination key={mapVersion} mapName={mapName} version={mapVersion}
                optional label="Next campaign map" value={action.nextLevel??''}
                choose={name=>updateAction(index,name?{kind:'finishMission',nextLevel:name}:{kind:'finishMission'})}/>}
              {action.kind==='timedEncounter'&&<>
                <label>Time limit (seconds)<NumberField label="Encounter time limit" min={1} max={1092} step={1}
                  value={action.seconds} onCommit={seconds=>updateAction(index,{...action,seconds:Math.round(seconds)})}/></label>
                {(action.additionalGroups??[]).map((name,i)=><div key={name} className="button-row">
                  <span>{name}</span><button type="button" onClick={()=>updateAction(index,{...action,additionalGroups:action.additionalGroups?.filter((_,j)=>j!==i)})}>Remove group</button>
                </div>)}
                {choices.some(g=>g.name!==action.encounterName&&!action.additionalGroups?.includes(g.name))&&<label>Add to timed fight<select value="" onChange={e=>{
                  if(e.target.value)updateAction(index,{...action,additionalGroups:[...(action.additionalGroups??[]),e.target.value]});
                }}><option value="">Choose another group</option>
                  {choices.filter(g=>g.name!==action.encounterName&&!action.additionalGroups?.includes(g.name)).map(g=><option key={g.name} value={g.name}>{g.name}</option>)}
                </select></label>}
                <small>Defeat every group before time runs out. A timeout restores the checkpoint. If co-op skips the rewind after repeated losses, the groups respawn with a fresh timer.</small>
              </>}
              {action.kind==='checkpoint'&&<small>Halo saves when the area is safe. Place this after combat ends.</small>}
              {action.kind==='alliance'&&<>
                {(['first','second'] as const).map(side=><label key={side}>{side==='first'?'First team':'Second team'}
                  <select value={action[side]} onChange={e=>updateAction(index,{...action,[side]:e.target.value})}>
                    {teams.map(([id,name])=><option key={id} value={id} disabled={id===action[side==='first'?'second':'first']}>{name}</option>)}
                  </select>
                </label>)}
                <label>Relationship<select value={action.allied?'form':'remove'} onChange={e=>updateAction(index,{...action,allied:e.target.value==='form'})}>
                  <option value="form">Form alliance</option><option value="remove">End alliance</option>
                </select></label>
                <small>Applies to both teams across the mission. Ending an alliance restores their usual relationship.</small>
              </>}
              {(action.kind==='setVariable'||action.kind==='changeVariable')&&<>
                <label>Variable name<SequenceText kind="variable" label={action.kind==='changeVariable'?'Change variable name':'Set variable name'}
                  value={action.name} commit={name=>renameWriter(rule.id,index,name)}/></label>
                <label>{action.kind==='changeVariable'?'Change by':'Set to'}<NumberField label={action.kind==='changeVariable'?'Variable change':'Variable value'} min={-32767} max={32767} value={action.number} step={1}
                  validate={n=>!Number.isInteger(n)?'Use a whole number.':action.kind==='changeVariable'&&n===0?'Choose a positive or negative amount.':''}
                  onCommit={n=>updateAction(index,{...action,number:Math.round(n)})}/></label>
                {action.kind==='changeVariable'&&<small role={action.number===0?'alert':undefined}>{action.number===0?'Choose a nonzero amount. ':''}Positive adds, negative subtracts. Stops at ±32,767.</small>}
                <small>Starts at 0 on each client. A shared name links steps. Renaming the only step that sets or changes it also updates its links.</small>
              </>}
              {action.kind==='waitForVariable'&&variableField(action.name,action.atLeast,action.comparison,
                (name,atLeast,comparison)=>updateAction(index,{kind:'waitForVariable',name,atLeast,comparison}))}
              {action.kind==='awardTicket'&&<>
                <label>Reward team<select aria-label="Conquest reward team" value={action.team}
                  onChange={e=>updateAction(index,{kind:'awardTicket',team:e.target.value==='red'?'red':'blue'})}>
                  <option value="red">Red</option><option value="blue">Blue</option></select></label>
                <small>During active play the host removes one ticket from the other team. Leave Once checked for a single reward.</small>
              </>}
              {action.kind==='hillLock' && <>
                <label>Hill<select aria-label="Conquest target hill" value={action.hill}
                  onChange={e=>{
                    const hill=Number(e.target.value);
                    updateAction(index,{...action,hill,initiallyLocked:initialState(hill)});
                  }}>
                  {!hillIds.includes(action.hill)&&<option disabled value={action.hill}>Check hill {action.hill} in Game modes</option>}
                  {hillIds.map(id=><option key={id} value={id}>Hill {id}</option>)}
                </select></label>
                <label>When triggered<select aria-label="Conquest lock action" value={action.locked?'lock':'unlock'}
                  onChange={e=>updateAction(index,{...action,locked:e.target.value==='lock'})}>
                  <option value="unlock">Unlock hill</option><option value="lock">Lock hill</option>
                </select></label>
                <label><input type="checkbox" checked={action.initiallyLocked}
                  onChange={e=>setStartLock(action.hill,e.target.checked)}/>Hill {action.hill} starts locked (all sequences)</label>
                <small>Locked hills keep their owner. Capture and ticket drain pause until unlocked.</small>
              </>}
              {action.kind==='waitForArea'&&<label>Destination area<select value={action.triggerId}
                onChange={e=>updateAction(index,{kind:'waitForArea',triggerId:e.target.value})}>
                {logic?.triggers.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
              </select><small>Continues when any player is inside, including a player already there.</small></label>}
              {action.kind==='delay' && <label>Seconds<NumberField label="Logic delay seconds"
                value={action.seconds} min={0} max={3600} onCommit={seconds=>updateAction(index,{...action,seconds})}/></label>}
              {'value' in action && <div className="forge-sequence-target">
                <label>Door<select aria-label="Connection target device" value={action.targetId}
                  onChange={e=>updateAction(index,{...action,targetId:e.target.value})}>
                  {doors.map(door=><option key={door.id} value={door.id}>{door.name}</option>)}
                </select></label>
                <button title="Select door in viewport" onClick={()=>onSelect(action.targetId)}>Select</button>
              </div>}
              {action.kind==='releaseSupplies' && <div className="forge-sequence-target">
                <label title="This placed weapon or equipment appears at its placed position when this step runs.">Pickup<select
                  aria-label="Supply pickup" value={action.targetId} onChange={e=>updateAction(index,{...action,targetId:e.target.value})}>
                  {!pickups.some(p=>p.id===action.targetId)&&<option value={action.targetId}>Missing placement</option>}
                  {availablePickups.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                </select></label>
                <button title="Select pickup in viewport" onClick={()=>onSelect(action.targetId)}>Select</button>
              </div>}
              {'encounterName' in action && <label>Encounter<select aria-label={action.kind==='aiVehicleLoad'?'Connection AI crew':'Sequence encounter'}
                value={action.encounterName} onChange={e=>updateAction(index,{...action,encounterName:e.target.value})}>
                  {!choices.some(group=>group.name===action.encounterName)&&<option value={action.encounterName}>{action.encounterName} · unavailable</option>}
                  {choices.map(group=><option key={group.name} disabled={action.kind==='timedEncounter'&&action.additionalGroups?.includes(group.name)} value={group.name}>{group.name}</option>)}
              </select></label>}
              {action.kind==='aiVehicleLoad' && <div className="forge-logic-pair">
                <label>Vehicle<select aria-label="Connection crew vehicle" value={action.targetId} onChange={e=>updateAction(index,{...action,targetId:e.target.value})}>
                  {!vehicles.some(v=>v.id===action.targetId)&&<option disabled value={action.targetId}>Choose a named vehicle</option>}
                  {vehicles.map(vehicle=><option key={vehicle.id} disabled={vehicle.locked} value={vehicle.id}>{vehicle.name}</option>)}
                </select></label>
                <CrewSeats key={action.targetId} projectId={projectId} vehicle={vehicles.find(v=>v.id===action.targetId)}
                  group={groups.find(g=>g.name===action.encounterName)} rules={logic?.rules??[]} editing={{ruleId:rule.id,step:index}}
                  areas={logic?.triggers??[]} unloadAt={action.unloadAt} onDropArea={id=>updateAction(index,{...action,unloadAt:id||undefined,minimumRideSeconds:id?action.minimumRideSeconds:undefined})}
                  rideSeconds={action.minimumRideSeconds} onRideChange={seconds=>updateAction(index,{...action,minimumRideSeconds:seconds||undefined})}
                  value={action.seat} change={seat=>updateAction(index,{...action,seat})} label="Connection crew seat text"/>
              </div>}
              {action.kind==='objective' && <label>Objective text<SequenceText kind="objective" label="Sequence objective text"
                value={action.text} commit={text=>updateAction(index,{...action,text})}/></label>}
              {action.kind==='wakeScript' && !objectiveActions.has(action.scriptName) && <label>Dormant script<select aria-label="Sequence dormant script" value={action.scriptName}
                onChange={e=>updateAction(index,{...action,scriptName:e.target.value})}>
                {!dormantScripts.includes(action.scriptName)&&<option value={action.scriptName}>{action.scriptName} · unavailable</option>}
                {customScripts.map(name=><option key={name} value={name}>{name}</option>)}
              </select></label>}
            </li>;
          })}
        </ol>
        <div className="button-row">
          {campaign&&!inactiveGroups.length&&<small>For timed encounters, open AI encounters and turn off “Create actors when the map starts” for a group.</small>}
          {split!==undefined&&<button type="button" disabled={rule.actions.length>=sequenceStepLimit||rule.actions[split-1]?.kind==='finishMission'}
            onClick={()=>changeRule(rule.id,r=>({...r,branch:{...r.branch!,otherwiseFrom:split+1},
              actions:[...r.actions.slice(0,split),{kind:'delay',seconds:1},...r.actions.slice(split)]}))}>Add true step</button>}
          <button type="button" disabled={rule.actions.length>=sequenceStepLimit||rule.actions.at(-1)?.kind==='finishMission'} onClick={()=>changeRule(rule.id,r=>({
            ...r,actions:[...r.actions,{kind:'delay',seconds:1}],
          }))}>{split===undefined?'Add step':'Add otherwise step'}</button>
          <label><input type="checkbox" checked={rule.enabled} onChange={e=>changeRule(rule.id,r=>({...r,enabled:e.target.checked}))}/>Enabled</label>
          <label><input type="checkbox" checked={rule.once} disabled={rule.event.kind==='waveCleared'||rule.event.kind==='survivalEnded'||rule.actions.some(step=>step.kind==='timedEncounter'||step.kind==='finishMission'||step.kind==='releaseSupplies')} onChange={e=>changeRule(rule.id,r=>({...r,once:e.target.checked}))}/>Once</label>
        </div>
        {(selectedDoor || rule.condition) && <label title="Evaluate this door's position when the event starts">
          <input type="checkbox" checked={!!rule.condition} disabled={!selectedDoor && !rule.condition}
            onChange={e=>changeRule(rule.id,r=>({...r,condition:e.target.checked
              ? {targetId:selectedDoor,atLeast:0.95} : undefined}))}/>
          Check door position when this starts
        </label>}
        {rule.condition&&<div className="forge-logic-pair">
          <label>Door<select aria-label="Condition door" value={rule.condition.targetId}
            onChange={e=>changeRule(rule.id,r=>({...r,condition:{...r.condition!,targetId:e.target.value}}))}>
            {!doors.some(d=>d.id===rule.condition?.targetId)&&<option disabled value={rule.condition.targetId}>Choose a placed door</option>}
            {doors.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
          <label>Open at least (%)<NumberField label="Minimum door opening" min={0} max={100} value={rule.condition.atLeast*100}
            onCommit={percent=>changeRule(rule.id,r=>({...r,condition:{...r.condition!,atLeast:percent/100}}))}/></label>
        </div>}
      </section>;
    })}
  </>;
}
