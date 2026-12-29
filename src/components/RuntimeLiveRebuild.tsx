import {useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Copy,Play,RefreshCw,Square} from 'lucide-react';
import {call,native} from '../api';
import {getForerunnerPreview,setForerunnerPreview,subscribeForerunnerPreview} from '../forerunnerPreview';
import type {Project,RuntimeId,RuntimeRegistration} from '../types';
import {DesktopPlaytest,hasImportedPickup,hasPickupRules,hasVehicleRules,useWorkspaceActivity} from './WorkspaceActivity';
import {classicModeChecklist} from '../haloGametypeScenario';
import {privateMatchModes,localCeCampaign,localCeMultiplayer,localGameTypeIssue} from '../multiplayerSetup';
import {Notice} from './ui';
import {crossingStartChoices,type CrossingStart} from '../bspAssembly';
function PreviewSelector({disabled,preview}:{disabled:boolean;preview:ReturnType<typeof getForerunnerPreview>}) {
  return <select aria-label="Forerunner preview renderer" disabled={disabled}
    style={{width:'auto',maxWidth:'100%'}}
    title="Request a renderer for the next desktop playtest in this window. Ray tracing and path tracing require Windows x64, NVIDIA Vulkan and OpenRemix."
    value={preview} onChange={event=>setForerunnerPreview(event.target.value)}>
    <option value="default">Default renderer</option>
    <option value="ray">Ray tracing</option>
    <option value="path">Path tracing</option>
  </select>;
}
interface BodySample {tick:number;health:number;dead:boolean}
function describeBody(sample?:BodySample|null){
  if(!sample)return 'Waiting';
  return (sample.dead?'Down':Math.round(sample.health*100)+'% health')+' at '+(sample.tick/30).toFixed(1)+' s';
}
interface PairChoice { localPair?:boolean;campaignPair?:boolean }
// Map defaults and campaign co-op both omit a rules file. A running pair keeps
// its original kind until stopped, even when editing a different map mode.
export function localPairMode(running:boolean,source:PairChoice|null|undefined,campaign:boolean,canPairMatch:boolean){
  if(!source?.localPair)return 'solo';
  if(source.campaignPair)return running||campaign?'campaign':'solo';
  return running||canPairMatch?'match':'solo';
}
interface Session extends PairChoice {
  crossing?:{choice:CrossingStart;label:string;mapSha256:string;starts:number;warthog?:number|null;
    progress:{started:boolean;parked:boolean;reachedOtherSide:boolean;returned:boolean}}|null;
  stockMode?:string|null;gameTypeId?:string|null;gameTypeName?:string|null;
  tracingStatus?:string|null;localMatch?:boolean;
  checkpointReload?:{atTick:number;rewoundTicks:number;count:number}|null;
  combatGroups?:{name:string;lastActiveTick:number|null;firstActiveTick:number|null;firstActorDeathTick:number|null;hostSample?:BodySample|null;guestSample?:BodySample|null}[];
  vehicleTypes?:{nativePath:string;firstTick:number|null;count:number|null}[];
  pickupRules?:{index:number;name:string;seconds:number;confirmed:boolean}[];
  pickupTypes?:{name:string;nativePath:string;supplyPosition?:number[];guestFirstTick?:number|null;firstTick:number|null}[];
  id:string;runtimeId?:RuntimeId;stagedMap?:string;startupMap?:string|null;vehicleTest?:boolean;engineSha256?:Record<string,string>;projectId:string;phase:string;sourceFingerprint:string;
  compiledBuildId:string;compiledSha256:string;gameBuildId:string|null;gameSha256:string|null;
  processId:number|null;pendingJobId:string|null;detail:string;error:string|null;consoleTail:string;ceResourceSha256?:Record<string,string>;requiredNativeFeatures?:string[];
}
export default function RuntimeLiveRebuild({project,onSave,runtimeId='chupathingyCe',vehicleBuildId,compact=false,toolbar}:{toolbar?:{missionIntro?:boolean;convertedPlay?:boolean;convertedBuildId?:string;sourceScenario?:number|null;playStarts?:ReadonlyMap<string,{count:number;firstExcluded?:string}>;editStart?:(id:string)=>void;allowCombat?:boolean;blocked:string;connect:()=>void};project:Project|null;onSave?:()=>Promise<void>;runtimeId?:'chupathingyCe'|'openCe';vehicleBuildId?:string|null;compact?:boolean}) {
  const compile=useContext(DesktopPlaytest),pending=useRef<AbortController|null>(null);
  const [progress,setProgress]=useState('');
  const preview=useSyncExternalStore(subscribeForerunnerPreview,getForerunnerPreview);
  const [choice,setChoice]=useState<PairChoice&{projectId:string;sessionId?:string;id:string;stockMode?:string}|null>(null);
  const [landing,setLanding]=useState<{projectId:string;sessionId?:string;start:CrossingStart}|null>(null);
  const [pickupProject,setPickupProject]=useState<string|null>(null);
  const {active}=useWorkspaceActivity(),[session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [profileEpoch,setProfileEpoch]=useState(0),[profile,setProfile]=useState<{registration:RuntimeRegistration;sha256:string}|null>(null),[profileIssue,setProfileIssue]=useState('');
  const forerunner=runtimeId==='openCe',vehicleTest=vehicleBuildId!==undefined;
  const canStart= !vehicleTest || !!vehicleBuildId;
  useEffect(()=>{const changed=()=>setProfileEpoch(value=>value+1);window.addEventListener('guilty-spark-runtime-connections-changed',changed);return()=>window.removeEventListener('guilty-spark-runtime-connections-changed',changed);},[]);
  useEffect(()=>{
    let current=true;setProfile(null);setProfileIssue('');
    if(!native||!active||!forerunner||!canStart)return;
    setProfileIssue('Checking the selected Forerunner profile…');
    void (async()=>{
      const profiles=await call<RuntimeRegistration[]>('list_runtime_registrations');
      const selected=profiles.find(item=>item.runtimeId==='openCe');
      if(!selected)throw Error('Connect and review a Forerunner build in Settings & tools → Halo versions → OpenCE → Runtime folders.');
      const plan=await call<{profileInterface?:string|null;executableSha256:string}>('inspect_runtime_launch',{registration:selected});
      if(plan.profileInterface!=='forerunner')throw Error('This OpenCE profile has no reviewed Forerunner playtest path. Review its installed build in Settings & tools → Halo versions → OpenCE → Runtime folders.');
      if(current){setProfile({registration:selected,sha256:plan.executableSha256});setProfileIssue('');}
    })().catch(problem=>{if(current)setProfileIssue(String(problem));});
    return()=>{current=false;};
  },[active,forerunner,canStart,profileEpoch]);
  const generation=useRef(0),requesting=useRef(false),acting=useRef(false),version=useRef(0);
  useEffect(()=>{
    const epoch=++generation.current;
    setBusy(false);setProgress('');setError('');
    if(!native||!active)return;
    async function poll(){if(requesting.current||acting.current)return;const request=version.current;requesting.current=true;try{const next=await call<Session|null>('runtime_rebuild_status');if(epoch===generation.current&&request===version.current)setSession(next);}catch(problem){if(epoch===generation.current&&request===version.current)setError(String(problem));}finally{requesting.current=false;}}
    void poll();const timer=setInterval(()=>void poll(),2000);
    return()=>{generation.current++;pending.current?.abort();clearInterval(timer);};
  },[active,project?.id,runtimeId,profileEpoch]);
  const running=!!session&&!['stopped','failed'].includes(session.phase),matching=session?.projectId===project?.id;
  const target=project?.buildTargets?.find(item=>item.id===project.activeBuildTarget);
  const canChoose=!!toolbar&&!toolbar.convertedPlay&&!!project&&forerunner&&!vehicleTest&&
    localCeMultiplayer(target,project.quickForge,project.source?.cacheVersion,toolbar.sourceScenario);
  const campaign=!!toolbar&&!!project&&forerunner&&!vehicleTest&&!toolbar.allowCombat&&localCeCampaign(target,project.quickForge);
  const canFight=toolbar?.allowCombat||(campaign&&!!project?.quickForge?.campaignEncounters?.length);
  const sessionId=matching?session?.id:undefined;
  const activeChoice=choice&&choice.projectId===project?.id&&choice.sessionId===sessionId?choice:null;
  const gameTypeId=canChoose?(activeChoice?.id??(matching?session?.gameTypeId??'':'')):'';
  const stockMode=canChoose?(activeChoice?activeChoice.stockMode:matching?session?.stockMode??undefined:undefined):undefined;
  const stockLabel=privateMatchModes.find(([mode])=>mode===stockMode)?.[1];
  const server=project?.studio?.server;
  const games=server?.gameTypes??[];
  const selected=games.find(game=>game.id===gameTypeId);
  const canPairMatch=canChoose&&!toolbar?.allowCombat;
  const pairMode=localPairMode(running,running?(matching?session:null):activeChoice,campaign,canPairMatch);
  const localPair=pairMode!=='solo',campaignPair=pairMode==='campaign';
  const importedPickups=useMemo(()=>canChoose&&!!project&&hasImportedPickup(project),[canChoose,project]);
  const editedPickups=canChoose&&!!project&&hasPickupRules(project);
  const hasPickups=importedPickups||editedPickups;
  const hasVehicles=canChoose&&!!project&&hasVehicleRules(project);
  const canCheck=(hasPickups||hasVehicles)&&!localPair&&!toolbar?.allowCombat;
  const checkPickups=canCheck&&(running?!!(matching&&(session?.pickupTypes?.length||session?.pickupRules?.length||session?.vehicleTypes?.length)):pickupProject===project?.id);
  useEffect(()=>{
    if(!canCheck||running||pickupProject!==project?.id)setPickupProject(null);
  },[canCheck,running,pickupProject,project?.id]);
  const crossings=useMemo(()=>canChoose&&!project?.quickForge?crossingStartChoices(project?.bspAssembly):[],
    [canChoose,project?.quickForge,project?.bspAssembly]);
  const test=matching?session?.crossing:null;
  const candidate=running?test?.choice:
    landing?.projectId===project?.id&&landing?.sessionId===sessionId?landing?.start:undefined;
  const landingIndex=crossings.findIndex(({start})=>start.route===candidate?.route&&start.fromDonor===candidate.fromDonor);
  const regularMatch=!stockMode&&!gameTypeId&&!localPair&&!checkPickups&&!toolbar?.allowCombat;
  const landingOption=regularMatch?crossings[landingIndex]:undefined;
  const crossingStart=landingOption&&(!candidate?.drive||landingOption.canDrive)?candidate:undefined;
  const drivingHint='A Warthog needs a road 6 units wide, 4 high and straight for the first 6 units.';
  const crossingIssue=running&&test&&!crossingStart?'The crossing changed. Stop the playtest and choose a start again.':
    !running&&landingOption&&candidate?.drive&&!landingOption.canDrive
      ? drivingHint+' Choose the other end or clear Bring a Warthog to walk.':'';
  const pairIssue=campaignPair&&!campaign?'Stop co-op before changing the campaign or build target.':
    localPair&&!campaignPair&&!canPairMatch
    ? 'Stop the two-player match before changing the map mode or build target.'
    :localPair&&preview!=='default'?'Choose Default renderer for two players on this PC.':'';
  const copyMode=stockMode==='team_slayer'?'slayer':stockMode??'slayer';
  const copyStarts=canChoose&&!gameTypeId&&!crossingStart&&!project?.quickForge
    ?toolbar?.playStarts?.get(copyMode):undefined;
  const missingStart=copyStarts&&copyStarts.count<(localPair?2:1)?copyStarts.firstExcluded:undefined;
  const startIssue=missingStart
    ?'Enable '+(stockLabel??'Slayer')+' on '+(localPair?'two player starts or turn off two players.':'a player start before playing.'):'';
  const stockIssue=useMemo(()=>{
    if(!stockMode||!project?.quickForge)return '';
    const mode=stockMode==='team_slayer'?'slayer':stockMode;
    const check=classicModeChecklist(project.quickForge).find(row=>row.mode===mode);
    if(!check)return 'Choose a supported game type.';
    if(!check.count)return 'Enable '+stockLabel+' on a player start in Properties, or use Starts: all five modes in Palette.';
    if(localPair&&check.count<2)return 'Enable two player starts for '+stockLabel+' or turn off two players.';
    const missing=check.notes.find(note=>note.startsWith('Place '));
    return missing?missing+' in Palette before testing '+stockLabel+'.':'';
  },[stockMode,stockLabel,project?.quickForge,localPair]);
  const gameIssue=crossingIssue||pairIssue||startIssue||stockIssue||localGameTypeIssue(server,gameTypeId);
  if(vehicleTest&&!canStart&&!(running&&session?.vehicleTest))return null;
  async function perform(action:'compile'|'replace'|'start'|'rebuild'|'stop',combatTest=false) {
    if(acting.current||(action==='start'&&!canStart))return;
    const epoch=generation.current;version.current++;acting.current=true;setBusy(true);setError('');
    try {
      if((action==='compile'||action==='replace')&&compile&&project&&profile&&forerunner&&!vehicleTest){
        if(gameIssue)throw Error(gameIssue);
        if(action==='replace'&&(session?.gameTypeId||session?.stockMode)&&!canChoose)throw Error('Stop the custom match before changing the map or build target.');
        const controller=new AbortController();
        pending.current=controller;
        await compile(project.id,{...profile,missionIntro:toolbar?.missionIntro,convertedBuildId:toolbar?.convertedBuildId,...(crossingStart?{crossingStart}:{}),...(gameTypeId?{gameTypeId}:{}),...(stockMode?{stockMode}:{}),...(localPair?{localPair:true}:{}),...(checkPickups&&!combatTest?{checkPickups:true}:{}),combatTest,replaceSessionId:action==='replace'?session!.id:undefined},text=>{if(epoch===generation.current)setProgress(text);},controller.signal);
        const next=await call<Session|null>('runtime_rebuild_status');
        if(epoch===generation.current)setSession(next);
        return;
      }
      if(action==='compile'||action==='replace')throw Error('Select a reviewed Forerunner profile and a solo map.');
      if(action==='start'&&forerunner&&!profile)throw Error(profileIssue||'Inspect the selected Forerunner profile first.');
      if(action!=='stop'){if(!project||!onSave)throw Error('Open and save this project before starting its native playtest.');await onSave();if(epoch!==generation.current)throw Error('The workspace changed while saving. Start the playtest from its map.');}
      if(action==='stop'){await call('runtime_rebuild_stop',{sessionId:session!.id});}
      else {const next=await call<Session>(action==='start'?'runtime_rebuild_start':'runtime_rebuild_begin',action==='start'?{projectId:project!.id,confirmedRestart:true,vehicleBuildId:vehicleBuildId??undefined,...(forerunner?{runtimeId,worldTracing:vehicleTest||getForerunnerPreview()==='default'?undefined:getForerunnerPreview(),expectedRegistration:profile!.registration,expectedExecutableSha256:profile!.sha256}:{})}:{sessionId:session!.id});if(epoch===generation.current)setSession(next);}
    } catch(problem){if(epoch===generation.current)setError(String(problem));}
    finally{pending.current=null;acting.current=false;if(epoch===generation.current){setBusy(false);setProgress('');}}
  }
  if(toolbar){
    if(!native||!compile||!project||!forerunner||vehicleTest)return null;
    const checking=profileIssue.startsWith('Checking')||(!profile&&!profileIssue);
    const title=running&&session?.gameTypeName&&!session.detail.includes(session.gameTypeName)?session.gameTypeName:'';
    const status=error||progress||gameIssue||(matching&&session?(session.error||[title,session.detail,session.tracingStatus].filter(Boolean).join(' · ')):'');
    const groups=matching&&session?.gameSha256&&session.gameSha256===session.compiledSha256?session.combatGroups:undefined;
    const verified=matching&&session?.gameSha256&&session.gameSha256===session.compiledSha256?session:null;
    const pickups=verified?.pickupTypes;
    const pickupRules=verified?.pickupRules;
    const supplies=!!pickups?.[0]?.supplyPosition;
    const pairedSupplies=supplies&&verified?.localPair;
    const sighting=(tick?:number|null)=>tick==null?'Not seen':(tick/30).toFixed(1)+' s';
    const vehicles=verified?.vehicleTypes;
    const vehicleCount=vehicles?.every(row=>row.count!=null)?vehicles.reduce((sum,row)=>sum+(row.count??0),0):null;
    const reload=groups?.length?session?.checkpointReload:null;
    const observed=groups?.filter(g=>g.firstActiveTick!=null).length??0;
    const connect=!running&&!profile&&!checking;
    return <>
      {profile&&!running&&<PreviewSelector disabled={busy} preview={preview}/>}
      {profile&&!running&&crossings.length>0&&regularMatch&&<select aria-label="Playtest start" disabled={busy}
        style={{width:'auto',maxWidth:'min(100%, 15rem)'}} value={landingIndex}
        title="Choose either end of a crossing for a solo test. Spark changes only the private copy and reuses the last verified build when the map is unchanged."
        onChange={event=>{
          const start=crossings[Number(event.target.value)]?.start;
          setLanding(start?{projectId:project.id,sessionId,start}:null);setError('');
        }}>
        <option value={-1}>Map spawns</option>
        <optgroup label="Test a crossing · temporary start">
          {crossings.map(({start,label},index)=><option key={start.route+':'+start.fromDonor} value={index}>{label}</option>)}
        </optgroup>
      </select>}
      {profile&&!running&&landingOption&&candidate&&
        <label style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11}}
          title={landingOption.canDrive?'Move an existing Slayer Warthog next to you in the test copy only. Get into the driver’s seat to check the road.':drivingHint}>
          <input type="checkbox" checked={!!candidate.drive} disabled={busy||(!landingOption.canDrive&&!candidate.drive)}
            onChange={event=>{setLanding({projectId:project.id,sessionId,start:{...candidate,drive:event.target.checked}});setError('');}}/>
          Bring a Warthog{!landingOption.canDrive&&!candidate.drive?' · needs more room':''}
        </label>}
      {profile&&canChoose&&!campaignPair&&!(running&&test)&&(!running||matching&&session?.localMatch)&&
        <select aria-label="Private match game type" disabled={busy} value={stockMode?'builtin:'+stockMode:gameTypeId}
          style={{width:'auto',maxWidth:'100%'}}
          title={gameIssue||'Test built-in rules or a saved game type without changing the map default.'}
          onChange={event=>{
            const stockMode=event.currentTarget.selectedOptions[0]?.dataset.mode;
            setChoice({projectId:project.id,sessionId,id:stockMode?'':event.target.value,stockMode,localPair});
            setLanding(null);setError('');
          }}>
          <option value="">Map default</option>
          <optgroup label="Built-in rules">
            {privateMatchModes.map(([mode,label])=><option key={mode} value={'builtin:'+mode} data-mode={mode}>{label}</option>)}
          </optgroup>
          {!!gameTypeId&&!selected&&<option value={gameTypeId} disabled>Missing game type</option>}
          {games.map(game=><option key={game.id} value={game.id}>{game.name} · {game.baseVariant} · {game.scoreLimit}</option>)}
        </select>}
      {profile&&missingStart&&toolbar.editStart&&<button type="button" disabled={busy}
        title={startIssue} onClick={()=>toolbar.editStart?.(missingStart)}>Edit player start</button>}
      {profile&&(campaign||canPairMatch)&&(!running||localPair&&campaignPair===campaign)&&
        <label style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11}}
          title={running?'Stop the match to change the player count.':'Private host and guest in two 640 × 480 windows at 30 FPS each. Requires the default renderer.'}>
          <input type="checkbox" checked={localPair} disabled={busy||running}
            onChange={event=>{setChoice({projectId:project.id,sessionId,id:gameTypeId,stockMode,localPair:event.target.checked,campaignPair:campaign});setLanding(null);setError('');}}/>
          {campaign?'Two-player co-op on this PC':'Two players on this PC'}
        </label>}
      {profile&&canCheck&&!running&&<label style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:11}}
        title={'In a solo match, '+[
          hasVehicles&&'count edited vehicle types',importedPickups&&'look for imported items',
          editedPickups&&'compare pickup settings with Forerunner',
        ].filter(Boolean).join(' and ')+'.'}>
        <input type="checkbox" checked={checkPickups} disabled={busy}
          onChange={event=>{setLanding(null);setPickupProject(event.target.checked?project.id:null);}}/>
        {hasVehicles?(hasPickups?'Check spawns':'Check vehicles'):'Check pickups'}
      </label>}
      <button type="button" className="primary"
        disabled={busy||(running?!matching:checking||!!profile&&!!(toolbar.blocked||gameIssue))}
        title={running?(matching?'End this private playtest':'Stop the other map’s playtest first'):profileIssue||toolbar.blocked||gameIssue||(toolbar.missionIntro!==undefined?'Prepare the current mission, save, build and play in Forerunner':toolbar.convertedPlay?'Play the checked MCC build in a private Forerunner match':crossingStart?'Test this connection in a temporary copy. Save and use the verified build, or compile if the project changed.':campaignPair?'Start the campaign in two private Forerunner windows on this computer.':stockLabel?`Play ${stockLabel} in a private match`:selected?`Play ${selected.name} in a private match`:localPair?'Play this map’s default mode in two private Forerunner windows.':'Save, build and start this map in Forerunner')}
        onClick={()=>{if(connect)toolbar.connect();else void perform(running?'stop':'compile');}}>
        {running?<Square size={14}/>:<Play size={14}/>}
        {running?'Stop playtest':connect?'Connect Forerunner':busy?'Preparing…':toolbar.missionIntro!==undefined?'Play mission':toolbar.convertedPlay?'Play MCC build':crossingStart?'Play crossing':'Play'}
      </button>
      {!toolbar.convertedPlay&&matching&&session?.localMatch&&session.phase==='running'&&<button type="button"
        disabled={busy||!profile||!!toolbar.blocked||!!gameIssue}
        title={profileIssue||toolbar.blocked||gameIssue||(campaignPair?'Save and verify the updated campaign before restarting both players from the beginning.':stockLabel?`Restart with ${stockLabel} after the new map passes checks.`:selected?`Restart with ${selected.name} after the new map passes checks.`:'Save and build while you play. Restart this match from the beginning once the new map passes checks.')}
        onClick={()=>void perform('replace',!!groups?.length&&!!canFight)}>
        <RefreshCw size={14}/>Play changes
      </button>}
      {canFight&&!running&&profile&&<button type="button" disabled={busy||!!toolbar.blocked||!!gameIssue}
        title={toolbar.blocked||gameIssue||(campaignPair?'Both players aim and fire automatically. Compare the first actor in each group on both screens.':'Forerunner aims and fires at enemies with your starting weapon. Move to reach the next fight. Use Play for manual control.')}
        onClick={()=>void perform('compile',true)}>Test AI combat</button>}
      {test&&!busy&&(running||!crossingStart)&&<details className="forge-combat-report">
        <summary>{running?'Crossing':'Last crossing'} · {test.choice.drive
          ? test.progress.returned?'Drove both ways':test.progress.reachedOtherSide?'Drive back':(test.progress.parked||test.progress.started)?'Drive to the far end':'Take the driver’s seat'
          : test.progress.returned?'Walked both ways':test.progress.reachedOtherSide?'Walk back':test.progress.started?'Walk to the far end':'Waiting for start'}</summary>
        <small>{test.label} · {test.choice.fromDonor?'From the imported map':'Toward the imported map'}.
          {' '}{test.choice.drive?'Drive the same Warthog along the middle and back. Stay in the driver’s seat.':'Follow the middle on foot, then return.'} Stay near each end for a second.
          {running?' Leaving the route or respawning restarts the check.':''}</small>
        <div>Build {session!.compiledSha256.slice(0,8)} · Temporary copy {test.mapSha256.slice(0,8)}</div>
        <small>Only the private copy moves {test.starts} player starts{test.warthog!=null?' and Warthog '+(test.warthog+1):''}.</small>
      </details>}
      {!!pickups?.length&&!busy&&<details className="forge-combat-report">
        <summary>{supplies?'Fight supplies':running?'Pickups':'Last pickup check'} · {pickups.filter(item=>item.firstTick!=null&&(!pairedSupplies||item.guestFirstTick!=null)).length}/{pickups.length} {pairedSupplies?'seen by both':supplies?'locations seen':'types seen'}</summary>
        <small>{supplies?'First sighting across all attempts. A matching loose item within 0.25 world units counts. Separate identical drops to tell them apart. A sighting does not confirm collection.':'First sighting of each imported weapon or equipment type in Forerunner. Individual placements and collection are unverified.'}</small>
        {pickups.map((item,index)=><div key={index} title={item.nativePath}>{item.name}{item.supplyPosition&&' ('+item.supplyPosition.map(n=>Number(n.toFixed(2))).join(', ')+')'} · {pairedSupplies?<small>Host · {sighting(item.firstTick)}<br/>Guest · {sighting(item.guestFirstTick)}</small>:sighting(item.firstTick)}</div>)}
      </details>}
      {!!pickupRules?.length&&!busy&&<details className="forge-combat-report">
        <summary>{running?'Pickup settings':'Last pickup settings check'} · {pickupRules.filter(row=>row.confirmed).length}/{pickupRules.length} matched</summary>
        <small>Checks the item collection, position, floating, respawn delay and game modes reported by Forerunner. Picking up the item and seeing it respawn still need a playtest.</small>
        {pickupRules.map(row=><div key={row.index}>
          {row.name||'Pickup '+(row.index+1)} · {row.seconds===0?'Default delay':row.seconds<0?'Original delay':row.seconds+' s'} · {row.confirmed?'Matched':'Unconfirmed'}
        </div>)}
      </details>}
      {!!vehicles?.length&&!busy&&<details className="forge-combat-report">
        <summary>{running?'Vehicles':'Last vehicle check'} · {vehicleCount??(running?'Waiting for game':'No reading')}</summary>
        <small>First complete count across the map for each edited vehicle type. Individual placements can share a type.</small>
        {vehicles.map(row=><div key={row.nativePath} title={row.nativePath}>
          {row.nativePath.split('/').at(-1)} · {row.count==null||row.firstTick==null?'No reading':row.count+' at '+(row.firstTick/30).toFixed(1)+' s'}
        </div>)}
      </details>}
      {!!groups?.length&&!busy&&<details className="forge-combat-report">
        <summary>{running?'AI test':'Last AI test'} · {observed}/{groups.length} groups seen{reload?' · Checkpoint restored ×'+reload.count:''}</summary>
        <small>{running?'Automatic aim and fire. Move to reach enemies. ':''}{reload?'Group times start at mission launch. Health and deaths show only the current attempt.':'Times show the first actor seen in each group and its death if observed.'} Other actors may still be alive.</small>
        {reload&&<div>Last restore at {(reload.atTick/30).toFixed(1)} s · Rewound {(reload.rewoundTicks/30).toFixed(1)} s</div>}
        {session?.localPair&&<small>Host and guest report the same actor at separate times. A missing reading does not confirm a death.</small>}
        {groups.map((group,index)=><div key={index}>{group.name} · {group.firstActiveTick==null?'Not seen':(group.firstActiveTick/30).toFixed(1)+' s'}{group.firstActorDeathTick!=null&&' · Down at '+(group.firstActorDeathTick/30).toFixed(1)+' s'}{reload&&group.lastActiveTick!=null&&group.lastActiveTick>reload.atTick&&' · Active after restore'}
          {group.firstActiveTick!=null&&<small>{session?.localPair?'Host · ':''}{describeBody(group.hostSample)}
            {session?.localPair&&<><br/>Guest · {describeBody(group.guestSample)}</>}</small>}
        </div>)}
      </details>}
      {status&&<span className="forge-play-status" role={error||session?.phase==='failed'?'alert':'status'} title={status}>{status}</span>}
    </>;
  }
  const instructions = <p className="subtle">{vehicleTest?"Starts Forerunner with a private copy of this map. Choose Zombies → Play Solo → Spark Vehicle Playtest.":forerunner?'Play opens a private copy of your saved CE solo map. Spark remembers your test player or uses the player you chose in Play Halo for this installation. If prompted, choose or create a player in Forerunner. Campaign saves stay separate. On older builds, select the map in Custom Campaign. Stop the test to edit and play again.':'Build saved changes, then restart the private playtest. The round resets; failed builds keep the running map.'}</p>;
  return <section className="runtime-rebuild-controls" aria-label={vehicleTest?'Forerunner vehicle playtest':forerunner?'Forerunner solo playtest':'Chupathingy Live Rebuild'}>
    <strong>{vehicleTest?'Test the rebuilt vehicle in Forerunner':forerunner?'Forerunner · staged solo playtest':'Chupathingy · Live Rebuild'}</strong>
    {forerunner&&profileIssue&&<p role="status">{profileIssue}</p>}
    <div className="analysis-actions">
      {forerunner&&!vehicleTest&&profile&&project&&<PreviewSelector disabled={busy||running} preview={preview}/>}
      {forerunner&&!vehicleTest&&compile&&<button disabled={!native||busy||running||!profile||!project||!onSave} title="Save this map, compile its current source and launch the verified copy" onClick={()=>void perform('compile')}><Play size={13}/>Build &amp; play in Forerunner</button>}
      {progress&&<span role="status">{progress}</span>}
      <button disabled={!native||busy||running||!canStart||!project||!onSave||(forerunner&&!profile)} onClick={()=>void perform('start')}><Play size={13}/>{vehicleTest?'Open private vehicle test':forerunner?'Start staged solo test':'Start compiled playtest'}</button>
      {!vehicleTest&&!forerunner&&<button disabled={!native||busy||!running||!matching||(session?.runtimeId??'chupathingyCe')!=='chupathingyCe'||!!session?.pendingJobId} onClick={()=>void perform('rebuild')}><RefreshCw size={13}/>{session?.pendingJobId?'Building…':'Live Rebuild'}</button>}
      <button disabled={!native||busy||!running} onClick={()=>void perform('stop')}><Square size={13}/>Stop playtest</button>
      {session?.consoleTail.trim() && <button onClick={()=>void navigator.clipboard.writeText(session.consoleTail).catch(problem=>setError(String(problem)))}>
        <Copy size={13}/>Copy diagnostic tail
      </button>}
    </div>
    {compact ? <details className="build-playtest-help"><summary>Playtest instructions</summary>{instructions}</details> : instructions}
    {session&&<><p role="status">{session.detail}{session.tracingStatus&&' · '+session.tracingStatus}</p><small>Saved source {session.sourceFingerprint.slice(0,8)} · Compiled {session.compiledSha256.slice(0,8)} · Game {session.gameSha256?.slice(0,8)??'not confirmed'}</small>
      {running&&session.runtimeId&&session.runtimeId!==runtimeId&&<p>The active test remains bound to {session.runtimeId==='openCe'?'Forerunner':'Chupathingy'}. Selecting another runtime does not retarget it; Stop closes only this owned test.</p>}
      {running&&!matching&&<p>This window is testing another map. Return to that map for its available actions, or stop its playtest.</p>}
      {session.error&&<Notice tone="error">{session.error}</Notice>}
      <details><summary>Native playtest details</summary>{!!session.requiredNativeFeatures?.length&&<p>Required native features: {session.requiredNativeFeatures.join(', ')}. Confirmed by discovery before staging; gameplay is not confirmed.</p>}{session.crossing?<p>Temporary crossing playtest · saved build {session.compiledSha256.slice(0,8)} · test copy {session.crossing.mapSha256.slice(0,8)}.</p>:session.runtimeId==='openCe'&&!session.vehicleTest&&<p>Forerunner solo test · staged map {session.stagedMap}.{session.startupMap?' Startup requested: '+session.startupMap+'.':' Select it in the native campaign chooser.'}{session.gameSha256 ? ' Map revision confirmed at startup.' : ' Map revision unconfirmed.'}</p>}{Object.entries(session.engineSha256??{}).map(([name,sha])=><p key={name}><code>{name}</code> · {sha.slice(0,12)}</p>)}{Object.keys(session.ceResourceSha256??{}).length===3&&<p>Custom Edition textures, sounds and messages verified and prepared automatically.</p>}<p>Build {session.compiledBuildId} · {session.phase}{session.processId?` · PID ${session.processId}`:''}</p><p className="subtle">Final console messages and a bounded private debug-log tail remain here after scratch cleanup. Copy them before closing Spark; missing logs do not confirm healthy gameplay.</p><pre className="log-tail" aria-label="Latest six engine messages">{session.consoleTail.split('\n').slice(-6).join('\n')||'No engine output yet.'}</pre></details></>}
    {error&&<Notice tone="error">{error}</Notice>}
  </section>;
}
