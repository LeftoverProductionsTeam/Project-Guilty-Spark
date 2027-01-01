import {missionAreaLabel,missionPickupChoices,missionPickupSpawn,lateMissionPickups} from '../creatorStudio';
import { CampaignDestination, campaignOrderHint } from './CampaignDestination';
import {NATIVE_DEVICE_VIEW,deviceMatches,deviceDraft,deviceObjectId} from '../nativeDevicePlacement';
import type {NativeDeviceView} from '../nativeDevicePlacement';
import {useWorkspaceFileActions} from './WorkspacePanels';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { beginProjectMutation } from '../projectMutation';
import {call,native} from '../api';
import type {NativeTagContext} from '../nativeOperations';
import {NATIVE_VOLUME_VIEW,nativeVolumeMatches,volumeDraft} from '../nativeTriggerVolume';
import type {NativeVolumeView} from '../nativeTriggerVolume';
import { loadOwnedModelAnimations } from '../useNativeModelAnimations';
import { validateSceneActor, type SceneActor } from '../creatorStudio';
import type { NativeEncounterAppend } from '../nativeOperations';
import {CampaignLoadout} from './NativePlayerProfileEditor';
import CampaignEncounters from './CampaignEncounters';
import GameModeAuthoring from './GameModeAuthoring';
import type { NativeScenarioTool } from './NativeTagOperations';
import MissionSourceReview from './MissionSourceReview';
import { ArrowDown, ArrowUp, Camera, ClipboardCheck, Download, Film, Flag, Plus, Server, ShieldCheck, Trash2 } from 'lucide-react';
import type { LibraryEntry, MapInspection, Project, Vec3 } from '../types';
import {
  matchShotToCamera, squadBriefingIssue, emptyCreatorStudio, exportStudioEvidence, validateCreatorStudio, extractionTerminalReview, addBlackEchoDraft, connectBlackEchoObjectives, defaultBlackEchoOptions, missionSoundImport, missionBranchGroups, missionCollectionSources, copySceneEffects, missionCinematicShots, missionCameraUsers, campaignRetryCheckpoints, isCampaignRetryCheckpoint, addMissionStep, missionTriggerChange, moveMissionObjective,
} from '../creatorStudio';
import type { CameraShot, CreatorStudioDocument, MissionBeat, PlaytestRecord, BlackEchoOptions } from '../creatorStudio';
import { Notice, NumberField, PageTitle, Pill } from './ui';
import { disconnectObjectiveEvent, reorderCampaignMission, connectObjectiveEvent, objectiveEvent, detachEmptyCampaignMission, refreshPreparedObjectives, missionCallbackUsers, addCampaignReinforcements, addCampaignClearObjective, assignCampaignGroup, attachNativeCampaignMission, attachedMissionSettings, nativeMissionBinding, exportProjectFirefight, scriptManifest } from '../haloScript';
import type { ScriptExport } from '../haloScript';
import {missionExtractionFields,addCampaignFight,joinCampaignFights} from '../nativeLogic';
import {CampaignFightSetup,CampaignScriptComparison} from './LogicEvents';
import RuntimeLiveRebuild from './RuntimeLiveRebuild';
import {isSoloSurvivalMode} from '../firefight';
import {downloadLocalBlob,downloadLocalText as safeDownload} from '../exportHelpers';
import {SOURCE_TREE_LIMIT} from '../sourceZip';
import { campaignCompletionSequences, prepareEditableCampaign, applyEditableCampaign, editableCampaignSource, reviewEditableCampaign, campaignExtras, hasCampaignStartup, withCampaignScripts, planHceekSourcePack, assembleHceekSourcePack, creatorScriptZip, projectMission, projectCinematic, reviewCreatorScripts } from '../hceekSourcePack';
import type { Activation } from '../hceekSourcePack';
import { releasedCampaignGroup, escortRouteIssue, inspectScenarioBindings } from '../scenarioBindings';
import MultiplayerWorkbench from './MultiplayerWorkbench';
import {makeFiveModeTestPlan, seedFiveModePlaytests, newManualTest, editManualTest} from '../haloModeTestPlan';
import {forgeTargets} from '../forge';
import { runtimeProfileLabel, verifyForerunnerBriefings, OPEN_CAMPAIGN_SOURCE, type CampaignSourceRequest } from '../runtimeWorkbench';
import PowerupStudio from './PowerupStudio';
import {NATIVE_AI_START_VIEW} from '../nativeAiStart';
import type {NativeAiStartView} from '../nativeAiStart';
import {useMapState,readMapSession,writeMapSession} from '../mapSession';
import AssetSourceBrowser from './AssetSourceBrowser';
import {createEmitter, type SoundEmitter} from '../spatialAudio';
import type {OpenProject} from '../types';
import SoundAudition from './SoundAudition';
import {attachAssetImport} from '../nativeAssetImport';
import {prepareMissionSound,missionSoundUnavailable,missionSoundCueForImport} from '../nativeSoundPlacement';
import type {NativeAssetImport} from '../types';
import ExternalBrowserLink from './ExternalBrowserLink';

const bindingLabels = {
  presentInImportedCache:'In source map', absentInImportedCache:'Check source map',
  presentInAuthoringSource:'Authored', absentInAuthoringSource:'Missing in source',
  presentInNativeSource:'In native source', absentInNativeSource:'Check native source',
  notInspectable:'Review required',
};
type Pane = 'modes' | 'mission' | 'cinematic' | 'powerups' | 'server' | 'playtest';
function freshId(): string { return crypto.randomUUID(); }
function VectorEditor({ title, value, onChange }: {
  title: string; value: Vec3; onChange: (next: Vec3) => void;
}) {
  return <div className="studio-vector"><span>{title}</span><div>
    {(['X', 'Y', 'Z'] as const).map((axis, i) =>
      <NumberField key={axis} label={`${title} ${axis}`} value={value[i]} min={-4096} max={4096}
        onCommit={(n) => onChange(value.map((p, index) => index === i ? n : p) as Vec3)} />)}
  </div></div>;
}

function manualCallback(beat: MissionBeat, number: number) {
  const prefix = beat.squadNumber ? 'gs_sq' + String(beat.squadNumber).padStart(2, '0') : 'gs';
  return prefix + '_complete_' + number;
}

function SquadBriefingCheck({beat}:{beat:MissionBeat}) {
  const [status,setStatus]=useState('');
  const [checking,setChecking]=useState(false);
  const issue=squadBriefingIssue(beat);
  return <div className="studio-hint">
    <small>Terminal title {beat.title.length}/24. Field Kit objective {beat.objective.length}/80. Save and prepare the mission again after editing.</small>
    {issue&&<Notice>{issue}</Notice>}
    {native&&<div className="action-row">
      <button type="button" disabled={checking} onClick={async()=>{
        setChecking(true);setStatus('');
        try {
          const profile=await verifyForerunnerBriefings();
          setStatus(runtimeProfileLabel(profile)+' supports briefings. Choose this profile for playtesting.');
        } catch(error) {setStatus(error instanceof Error?error.message:String(error));}
        finally {setChecking(false);}
      }}>{checking?'Checking runtime…':'Check briefing support'}</button>
      {status&&<small role="status">{status}</small>}
    </div>}
  </div>;
}

/** Project-backed design tools; none of these controls execute commands in a game. */
function ScenePerformance({groups,value,change}:{groups:NativeEncounterAppend[];value?:SceneActor;change:(v?:SceneActor)=>void}){
  const [source,setSource]=useState<OpenProject>();
  const [name,setName]=useState(value?.encounter??'');
  const [result,setResult]=useState<{graph:string;clips:{name:string;frames:number}[];problem?:string}>();
  const available=groups.filter(g=>g.startActive&&(g.count??1)===1&&(!g.difficulty||g.difficulty.normal===1&&g.difficulty.insane===1));
  const group=available.find(g=>g.name===name);
  const path=group?.actorPath.replaceAll('\\','/').toLowerCase();
  useEffect(()=>{
    setResult(undefined);
    if(!source?.inspection||!path)return;
    let current=true;
    const {tags,sha256}=source.inspection;
    const variant=tags.find(t=>t.class==='actv'&&t.path.replaceAll('\\','/').toLowerCase()===path);
    const unitId=variant?.references.find(ref=>ref.label==='Actor unit')?.targetId;
    const fail=(problem:string)=>{if(current)setResult({problem,graph:'',clips:[]});};
    if(unitId==null||!tags.some(t=>t.id===unitId&&t.class==='bipd')){
      fail('Choose a map containing this actor variant and its biped.');return;
    }
    void loadOwnedModelAnimations({sourceProjectId:source.project.id,sourceSha256:sha256,tagId:unitId}).then(data=>{
      if(!current)return;
      const graph=tags.find(t=>t.id===data.graphTagId&&t.class==='antr')?.path.replaceAll('\\','/');
      const counts=new Map<string,number>();
      for(const {name:clip} of data.baseClips??[]){
        const key=clip.toLowerCase();
        counts.set(key,(counts.get(key)??0)+1);
      }
      const clips=(data.baseClips??[]).filter(({name:clip})=>{
        try{validateSceneActor({encounter:name,graph:graph??'',clip});}catch{return false;}
        return counts.get(clip.toLowerCase())===1;
      });
      if(!graph||!clips.length){fail('No compatible full-body clips found for this actor.');return;}
      setResult({graph,clips});
    }).catch(e=>fail(String(e)));
    return ()=>{current=false;};
  },[source,path,name]);
  return <>
    {value&&<p>{value.encounter} · {value.clip} <button type="button" onClick={()=>change()}>Remove animation</button></p>}
    {!available.length?<small>Add an encounter with one actor active at startup on every difficulty.</small>:<>
      <label>Scene actor<select value={name} onChange={e=>{setName(e.target.value);setResult(undefined);}}>
        <option value="">Choose an encounter</option>{available.map(g=><option key={g.name} value={g.name}>{g.name}</option>)}
      </select></label>
      {group&&<><small>Choose a map containing {group.actorPath}. The actor must be alive when the scene starts.</small>
        <AssetSourceBrowser initialOpen actionLabel="Browse actor maps" onLoaded={setSource}/>
        {source&&!result&&<small role="status">Reading actor animations…</small>}
        {result?.problem&&<Notice>{result.problem}</Notice>}
        {!!result?.clips.length&&<label>Animation at scene start<select value={value?.encounter===name&&value.graph===result.graph?value.clip:''}
          onChange={e=>change(e.target.value?{encounter:name,graph:result.graph,clip:e.target.value}:undefined)}>
          <option value="">No animation</option>{result.clips.map(({name,frames})=><option key={name} value={name}>{name} · {frames} frames</option>)}
        </select></label>}
      </>}
    </>}
  </>;
}

function MissionSoundSource({busy,include}:{busy:boolean;include:(sound:SoundEmitter)=>void}){
  const [source,setSource]=useState<OpenProject>(),[query,setQuery]=useState(''),[choice,setChoice]=useState('');
  const matches=useMemo(()=>{
    const term=query.trim().toLowerCase().replaceAll('\\','/');
    return source?.inspection?.tags.filter(tag=>tag.class==='snd!'&&tag.path.toLowerCase().replaceAll('\\','/').includes(term))??[];
  },[source,query]);
  const tag=matches.find(item=>String(item.id)===choice);
  const hash=source?.inspection?.sha256;
  return <fieldset disabled={busy}>
    <AssetSourceBrowser initialOpen actionLabel="Browse sounds" onLoaded={item=>{setSource(item);setChoice('');setQuery('');}}/>
    {source&&<><strong>{source.project.title}</strong>
      <label>Find a sound<input type="search" value={query} onChange={event=>{setQuery(event.target.value);setChoice('');}}/></label>
      <label>One-shot sound<select aria-label="One-shot sound" value={choice} onChange={event=>setChoice(event.target.value)}>
        <option value="">Choose a sound</option>
        {matches.slice(0,100).map(item=><option key={item.id} value={item.id}>{item.path}</option>)}
      </select></label>
      {matches.length>100&&<small>Showing 100 of {matches.length}. Narrow your search to see more.</small>}
      {!matches.length&&<small>{query?'No matches. Try a shorter name.':'No one-shot sounds found. Choose another map.'}</small>}
      {tag&&hash&&<><SoundAudition key={hash+choice} label="Preview selected sound" volume={1} enabled
        tracks={async()=>[{projectId:source.project.id,sourceHash:hash,tagId:tag.id}]}/>
        <button type="button" onClick={()=>include({...createEmitter(tag.id,tag.path),sourceProjectId:source.project.id,sourceSha256:hash})}>Use sound for objective</button></>}
    </>}
  </fieldset>;
}

export default function CreatorStudio({ kitTarget, project, inspection, edit, notify, onOpenRuntimes, onBuild, onLevelEditor, onMachinima, entries, onSave, readOnly, onScenario }: {
  kitTarget?: string|null;
  project: Project;
  inspection: MapInspection | null;
  entries: LibraryEntry[];
  onSave?: () => Promise<void>;
  readOnly: boolean;
  edit: (next: Project, description: string) => boolean|void;
  notify: (message: string, tone?: string) => void;
  onOpenRuntimes: () => void;
  onBuild: () => void;
  onLevelEditor?:()=>void;
  onMachinima?:()=>void;
  onScenario:()=>void;
}) {
  const [pane, setPane] = useMapState<Pane>(project.id,'creator-studio-pane','mission');
  const [openBeats,setOpenBeats]=useMapState<Record<string,boolean>>(project.id,'creator-mission-expanded',{});
  const [stepTrigger,setStepTrigger]=useMapState<MissionBeat['trigger']>(project.id,'mission-step-trigger','timer');
  const [missionView,setMissionView]=useMapState<'both'|'setup'|'steps'>(project.id,'mission-view','both');
  const [stepScope,setStepScope]=useMapState<number>(project.id,'mission-step-scope',0);
  const [removal, setRemoval] = useState<{ id: string; missions: MissionBeat[]; replacement?:MissionBeat['trigger']; updateCalls?:boolean }>();
  const [scriptActivation,setScriptActivation]=useState<Activation>('none');
  useEffect(()=>setScriptActivation('none'),[project.id]);
  const completionExport=useMemo(()=>campaignCompletionSequences(project),[project.quickForge,project.studio]);
  const extras=useMemo(()=>campaignExtras(project),[project.quickForge]);
  const [customSelection,setCustomSelection]=useState<{id:string;files:typeof extras}>();
  const selectedScripts=useMemo(()=>customSelection?.id===project.id?
    customSelection.files.filter(file=>extras.includes(file)).map(file=>file.filename):[],
    [project.id,extras,customSelection]);
  const recoveredSource=!project.quickForge||!!project.quickForge.native;
  const [nextActivation,setMissionActivation]=useMapState<'source'|'manual'|'startup'>(project.id,
    recoveredSource?'native-mission-startup':'campaign-next-start',recoveredSource?'manual':'source');
  const attached=useMemo(()=>attachedMissionSettings(project.quickForge),[project.quickForge]);
  const missionActivation=nextActivation==='source'?attached.activation:nextActivation;
  const [nextCinematic,setNextCinematic]=useMapState<'source'|'enabled'|'disabled'>(project.id,'native-mission-intro','source');

  const missionCinematic=project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&
    (nextCinematic==='source'?attached.intro:nextCinematic==='enabled');
  const [preparingMission,setPreparingMission]=useState(false);
  const [nativeAreas,setNativeAreas]=useState<NativeTagContext|null>(null),[readingNativeAreas,setReadingNativeAreas]=useState(false);
  const [reviewTerminals,setReviewTerminals]=useState(false);
  const nativeAreaGeneration=useRef(0),nativeBuildsKey=project.builds.map(build=>build.id+':'+build.status).join('|');
  useEffect(()=>{nativeAreaGeneration.current++;setNativeAreas(null);setReadingNativeAreas(false);const changed=(event:Event)=>{if((event as CustomEvent<{projectId:string}>).detail?.projectId===project.id){nativeAreaGeneration.current++;setNativeAreas(null);setReadingNativeAreas(false);}};window.addEventListener('guilty-spark-native-source-changed',changed);return()=>{nativeAreaGeneration.current++;window.removeEventListener('guilty-spark-native-source-changed',changed);};},[project.id,nativeBuildsKey]);
  const latestProject=useRef(project);latestProject.current=project;
  const activeProject=useRef<string|null>(project.id);
  useEffect(()=>{activeProject.current=project.id;return()=>{activeProject.current=null;};},[project.id]);
  const [error, setError] = useState('');
  const [soundFailure,setSoundFailure]=useState<{beat:string;message:string}>();
  const [includingSound,setIncludingSound]=useState(false);
  const [soundBrowser,setSoundBrowser]=useState<string>();
  const [cueSources,setCueSources]=useMapState<Record<string,string>>(project.id,'mission-cue-sources',{});
  const studio = useMemo(()=>project.studio ?? emptyCreatorStudio(),[project.studio]);
  const pendingGroup=removal?.missions===studio.missions&&removal
    ?releasedCampaignGroup(project.quickForge,studio.missions,removal.id):undefined;
  const linkWarning=useMemo(()=>{
    if(!removal||removal.missions!==studio.missions)return '';
    const from=studio.missions.findIndex(row=>row.id===removal.id);
    if(from<0)return '';
    const linked=(row:MissionBeat,index:number)=>row.trigger==='manual'&&!row.squadNumber&&objectiveEvent(project,manualCallback(row,index+1));
    if(linked(studio.missions[from],from))return 'Disconnect this objective from Logic / Events first.';
    if(!removal.replacement&&!removal.updateCalls&&studio.missions.some((row,index)=>index>from&&linked(row,index)))
      return 'Update the calls below to keep later events connected, or disconnect those objectives first.';
    return '';
  },[removal,studio.missions,project]);
  const savedCalls=useMemo(()=>{
    if(!removal||removal.missions!==studio.missions)return;
    const from=studio.missions.findIndex(row=>row.id===removal.id);
    if(from<0)return;
    const names=studio.missions.flatMap((row,index)=>row.trigger==='manual'&&
      (removal.replacement?index===from:index>=from)?[manualCallback(row,index+1)]:[]);
    const renames=new Map<string,string>();
    if(!removal.replacement)studio.missions.forEach((row,index)=>{
      if(index>from&&row.trigger==='manual')renames.set(manualCallback(row,index+1),manualCallback(row,index));
    });
    const logic=project.quickForge?.logic;
    const sources=[...logic?.handwrittenSources??[]];
    if(logic?.manualSource!=null)sources.push({filename:'gs_logic.hsc',content:logic.manualSource});
    const review=missionCallbackUsers(sources,names,renames);
    if(!logic||!review.revised)return {users:review.users,unchecked:review.unchecked,updated:undefined};
    const handwrittenSources=review.revised.slice(0,logic.handwrittenSources?.length??0);
    const manualSource=logic.manualSource==null?logic.manualSource:review.revised.at(-1)!.content;
    return {...review,updated:{...logic,handwrittenSources,manualSource}};
  },[removal,studio.missions,project.quickForge?.logic]);
  useEffect(() => { setRemoval(undefined); }, [studio.missions, pane]);

  const checkableScenario=recoveredSource||isSoloSurvivalMode(project.quickForge?.gameMode);
  const canReadScenario=project.builds.some(b=>b.status==='validated');
  const escortCommandLists=useMemo(()=>{
    const lists=nativeAreas?.scenarioCommandLists??[];
    const nameCounts=new Map<string,number>();
    for(const list of lists){const name=list.name.toLowerCase();nameCounts.set(name,(nameCounts.get(name)??0)+1);}
    return lists.filter(list=>list.commands>0&&/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(list.name)&&nameCounts.get(list.name.toLowerCase())===1);
  },[nativeAreas]);
  const forerunnerMission=['haloCustomEdition','chupathingyCe'].includes(project.quickForge?.runtimeId??'')||!!(recoveredSource&&nativeAreas?.sourceTarget==='gbx-custom'&&nativeAreas.canAppendEncounter);
  const branchDecisions=useMemo(()=>{try{return [...missionBranchGroups(studio.missions)];}catch{return [];}},[studio.missions]);
  const [blackEchoOptions,setBlackEchoOptions]=useMapState<BlackEchoOptions>(project.id,'creator-black-echo-options',()=>defaultBlackEchoOptions());
  const chooseBlackEchoFaction=(faction:BlackEchoOptions['faction'])=>setBlackEchoOptions(current=>{
    const before=defaultBlackEchoOptions(current.faction),after=defaultBlackEchoOptions(faction);
    return {faction,rescue:current.rescue===before.rescue?after.rescue:current.rescue,
      facility:current.facility===before.facility?after.facility:current.facility,
      defense:current.defense===before.defense?after.defense:current.defense};
  });
  const earlierRescues=(index:number)=>studio.missions.slice(0,index).filter(beat=>beat.trigger==='escort'&&beat.escortFailure==='continue'&&(beat.squadNumber??0)===(studio.missions[index].squadNumber??0));
  const usedForVisit=(id:string)=>studio.missions.some(beat=>beat.conditionVisitDuring===id);
  const usedAsCondition=(id:string)=>usedForVisit(id)||studio.missions.some(beat=>beat.conditionResult?.beatId===id);
  function changeConditionVolume(beat:MissionBeat,volume:string){
    change({...studio,missions:studio.missions.map(row=>row.id===beat.id||beat.conditionGroup!=null&&row.conditionGroup===beat.conditionGroup?{...row,conditionVolume:volume}:row)},'Change mission branch volume');
  }
  const encounterChoices=useId(), volumeChoices=useId(), cameraChoices=useId();
  const scenarioCameras=nativeAreas?.cameraEditIssue?undefined:nativeAreas?.scenarioCameras;
  const sourceInspection=inspection?.sha256&&inspection.sha256===project.source?.sha256?inspection:null;
  const soloProject=recoveredSource?sourceInspection?.header.scenarioType===0:
    project.quickForge?.gameMode==='campaign'||isSoloSurvivalMode(project.quickForge?.gameMode);
  const hasCeBuild=project.builds.some(build=>build.status==='validated'&&build.output&&
    ['gbx-custom','ce-existing','ce-spatial'].includes(build.target));
  const extractionReview=useMemo(()=>nativeAreas?.scenarioDevices ? extractionTerminalReview(nativeAreas.scenarioDevices) : null,[nativeAreas]);
  const sourceIsRegionalExtractionFormat=sourceInspection?.header.version===13&&sourceInspection.header.scenarioType===1&&!sourceInspection.header.extended;
  const sourceIsExtractionFormat=(sourceInspection?.header.version===609&&sourceInspection.header.scenarioType===0&&!sourceInspection.header.extended)
    || (sourceIsRegionalExtractionFormat&&extractionReview?.regional);
  useWorkspaceFileActions('creator:'+project.id,[
    {id:'prepare-native-mission',label:'Prepare campaign mission source…',run:()=>prepareNativeMission()},
    {id:'script-pack',label:'Export CE script sources…',run:()=>exportSourcePack()},
    {id:'creator-evidence',label:'Export creator evidence…',run:()=>report()},
    {id:'native-source-tree',label:'Export HCEEK source tree…',run:()=>exportHceekTree()},
  ]);
  // Opening/collapsing controls must not regenerate every mission script and binding.
  const scriptReview=useMemo(()=>reviewCreatorScripts({studio,firefight:project.firefight,quickForge:project.quickForge},forerunnerMission,missionCinematic),
    [studio,project.firefight,project.quickForge,forerunnerMission,missionCinematic]);
  const [eventReview,setEventReview]=useState<{id:string;doc:Project['quickForge'];script:ScriptExport}|null>(null);
  const reviewedEvents=eventReview?.id===project.id&&eventReview.doc===project.quickForge?eventReview.script:undefined;
  const bindingChecks=useMemo(()=>inspectScenarioBindings(reviewedEvents?[...scriptReview.scripts,reviewedEvents]:scriptReview.scripts,sourceInspection,project.quickForge,
      scriptReview.plannedCameras,
      nativeAreas?.scenarioVolumes,nativeAreas?.scenarioDevices,nativeAreas?.scenarioSquads,nativeAreas?.missionSource?.weapons,scenarioCameras,
      nativeAreas,studio.missions),
    [reviewedEvents,scriptReview,sourceInspection,project.quickForge,nativeAreas,scenarioCameras,studio.missions]);
  const [editableExport,setEditableExport]=useState(false);
  const [incoming,setIncoming]=useState<Awaited<ReturnType<typeof reviewEditableCampaign>>>();
  const missionFile=useRef<HTMLInputElement>(null);
  useEffect(()=>setEditableExport(false),[project.id]);
  useEffect(()=>setIncoming(undefined),[project]);
  const [exportSetupOpen,setExportSetupOpen]=useState(false);
  const campaignStartup=useMemo(()=>hasCampaignStartup(project.quickForge),[project.quickForge]);
  const [eventProject,setEventProject]=useState<string|null>(null);
  const stageEvents=eventProject===project.id&&campaignStartup;
  useEffect(()=>setEventProject(null),[project.id]);
  const staging=useMemo(()=>{
    if(!exportSetupOpen)return null;
    try{
      const plan=planHceekSourcePack({studio,firefight:project.firefight,quickForge:project.quickForge},scriptActivation,missionCinematic,stageEvents?'pending':undefined,selectedScripts);
      return {linked:plan.linked.map(file=>file.filename),intro:plan.scripts.some(script=>script.playsIntro),messages:plan.hudFiles.length>0,error:''};
    }catch(error){
      return {linked:[] as string[],intro:false,messages:false,error:error instanceof Error?error.message:String(error)};
    }
  },[stageEvents,exportSetupOpen,studio,project.firefight,project.quickForge,scriptActivation,missionCinematic,selectedScripts]);
  const pendingChecks=bindingChecks.filter(item=>!item.status.startsWith('present'));
  const needsReview=pendingChecks.length;
  const displayedChecks=needsReview?[...pendingChecks,...bindingChecks.filter(item=>item.status.startsWith('present'))]:bindingChecks;
  const routeHint=(beat:MissionBeat)=>{
    if(!nativeAreas)return 'Read the working scenario to check its routes.';
    if(!beat.escortRoute)return 'Choose a route that ends inside the rescue area, or let survivors follow players.';
    return escortRouteIssue(nativeAreas.escortRoutes,beat.escortRoute,beat.triggerRef)
      ??'The last point is inside '+beat.triggerRef+'.';
  };
  const change = (next: CreatorStudioDocument, label: string) => {
    const problems = validateCreatorStudio(next);
    if (problems.length) { setError(problems.join('; ')); return; }
    setError('');
    edit({ ...project, studio: next }, label);
  };
  const checkpoints=useMemo(()=>campaignRetryCheckpoints(studio.missions),[studio.missions]);
  function retryTarget(index:number){
    const target=checkpoints.fallback.get(index);
    if(target==null)return <small role="alert">Add a shared checkpoint on an earlier, unconditional objective before retrying this rescue.</small>;
    const source=studio.missions[target];
    return <div className="studio-wide">
      <button type="button" onClick={()=>revealObjective(source.id)}>View checkpoint {target+1} · {source.title||'Untitled'}</button>
      <small>Failure returns everyone to the latest safe save. A newer save takes priority over this checkpoint.</small>
    </div>;
  }
  const objectiveList=useRef<HTMLDivElement>(null);
  function revealObjective(id:string){
    if(missionView==='setup')setMissionView('steps');
    setOpenBeats(previous=>({...previous,[id]:true}));
    requestAnimationFrame(()=>{
      const record=Array.from(objectiveList.current?.querySelectorAll<HTMLDetailsElement>('details.studio-mission-record')??[])
        .find(element=>element.dataset.objectiveId===id);
      record?.querySelector('summary')?.focus({preventScroll:true});
      const pane=record?.closest<HTMLElement>('.mission-steps');
      if(record&&pane){
        const top=record.getBoundingClientRect().top-pane.getBoundingClientRect().top;
        pane.scrollTop+=top-pane.clientTop-3;
      }
    });
  }
  async function clearObjective(name:string,escortTo?:string,repeatId?:string){
    const doc=project.quickForge;
    if(!doc)return;
    const existing=studio.missions.find(beat=>['escort','encounterCleared'].includes(beat.trigger)&&beat.encounterName.split('/')[0]===name);
    if(existing&&!repeatId){revealObjective(existing.id);return}
    try{
      const id=freshId();
      const result=await (repeatId?addCampaignReinforcements(project,repeatId,id):addCampaignClearObjective(project,name,id,escortTo));
      if(activeProject.current!==project.id)return;
      if(latestProject.current!==project)throw Error('The mission changed. Choose the group again.');
      if(edit(result.project,(repeatId?'Add reinforcements for ':escortTo?'Add escort objective for ':'Add clear objective for ')+name)===false)return;
      setError(result.warning);
      revealObjective(id);
    }catch(error){setError(error instanceof Error?error.message:String(error))}
  }
  async function replaceGroup(id:string,name:string,squad=false){
    if(!project.quickForge||!name)return;
    try{
      const result=await assignCampaignGroup(project,id,name,squad);
      if(activeProject.current!==project.id)return;
      if(latestProject.current!==project)throw Error('The mission changed. Choose the group again.');
      if(edit(result.project,'Change objective group to '+name)!==false)setError(result.warning);
    }catch(error){setError(error instanceof Error?error.message:String(error))}
  }
  function objectiveTriggerLabel(beat:MissionBeat,trigger=beat.trigger){
    return ({manual:'Manual',triggerVolume:trigger===beat.trigger?missionAreaLabel(beat):'Area arrival',weaponOwned:'Collection',forerunnerExtractionSettled:'Extraction',deviceActivated:'Terminal',encounterCleared:'Combat',escort:'Escort',timer:'Delay'} as const)[trigger];
  }
  function changeTrigger(beat:MissionBeat,trigger:MissionBeat['trigger']){
    if(trigger===beat.trigger)return;
    if(beat.trigger==='manual'||(!['escort','encounterCleared'].includes(trigger)&&releasedCampaignGroup(project.quickForge,studio.missions,beat.id))){
      setRemoval({id:beat.id,missions:studio.missions,replacement:trigger});
      return;
    }
    updateBeat(beat.id,missionTriggerChange(beat,trigger));
  }

  function removeObjective(index: number,spawnAtStart=false) {
    const beat = studio.missions[index];
    if (!beat || usedAsCondition(beat.id)) return;
    const released=releasedCampaignGroup(project.quickForge,studio.missions,beat.id);
    if ((released||studio.missions.slice(index).some(row => row.trigger === 'manual')) &&
        (removal?.id !== beat.id || removal.missions !== studio.missions)) {
      setRemoval({ id: beat.id, missions: studio.missions });
      return;
    }
    if(removal?.id===beat.id&&linkWarning)return;
    setRemoval(undefined);
    const trigger=removal?.id===beat.id&&removal.missions===studio.missions?removal.replacement:undefined;
    if(trigger&&beat.trigger==='manual')return updateBeat(beat.id,missionTriggerChange(beat,trigger));
    const next={ ...studio, missions: trigger
      ? studio.missions.map(row=>row===beat?{...beat,...missionTriggerChange(beat,trigger),encounterName:''}:row)
      : studio.missions.filter(row => row.id !== beat.id) };
    const updateCalls=removal?.updateCalls&&!trigger;
    if(!spawnAtStart&&!updateCalls)return change(next,trigger?'Change objective trigger':'Remove mission beat');
    if(!project.quickForge||(spawnAtStart&&!released))return;
    if(updateCalls&&!savedCalls?.updated){setError('The scripts changed. Review the objective again.');return}
    const issues=validateCreatorStudio(next);
    if(issues.length){setError(issues.join('; '));return}
    const quickForge={...project.quickForge};
    if(updateCalls&&savedCalls?.updated)quickForge.logic=savedCalls.updated;
    if(spawnAtStart)quickForge.campaignEncounters=quickForge.campaignEncounters!.map(row=>row===released?{...row,startActive:true}:row);
    const revision={...project,studio:next,quickForge};
    if(updateCalls)return void applyObjectiveRevision(revision,'Remove objective and update script calls');
    edit(revision,(trigger?'Change trigger and spawn ':'Remove objective and spawn ')+released!.name+' at map start');
  }

  async function linkObjective(id:string){
    try{
      const next=await connectObjectiveEvent(project,id);
      if(activeProject.current!==project.id)return;
      if(latestProject.current!==project)throw Error('The mission changed. Review it before linking.');
      if(next!==project&&edit(next,'Connect objective to Logic / Events')!==false)setError('');
    }catch(problem){
      if(activeProject.current===project.id)setError(problem instanceof Error?problem.message:String(problem));
    }
  }

  async function applyObjectiveRevision(next:Project,label:string){
    try{
      const issues=validateCreatorStudio(next.studio!);
      if(issues.length)throw Error(issues.join(' '));
      const revision=await refreshPreparedObjectives(project,next);
      if(activeProject.current!==project.id)return;
      if(latestProject.current!==project)throw Error('The mission changed. Review the objectives again.');
      if(edit(revision,label)!==false)setError('');
    }catch(problem){
      if(activeProject.current===project.id)setError(problem instanceof Error?problem.message:String(problem));
    }
  }

  async function reorderObjective(index: number, offset: -1 | 1) {
    try {
      if(project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&project.studio){
        const next=await reorderCampaignMission(project,studio.missions[index].id,offset);
        if(activeProject.current!==project.id)return;
        if(latestProject.current!==project)throw Error('The mission changed. Review the objectives again.');
        if(next!==project&&edit(next,'Reorder mission objective')!==false)setError('');
        return;
      }
      const missions = moveMissionObjective(studio.missions, index, offset);
      if (missions !== studio.missions) void applyObjectiveRevision({...project,studio:{...studio,missions}},'Reorder mission objective');
    } catch (problem) {
      if(activeProject.current===project.id)setError(problem instanceof Error ? problem.message : String(problem));
    }
  }
  function report() {
    try {
      safeDownload('guilty-spark-creator-evidence.json', exportStudioEvidence(studio, project), 'application/json');
      notify('Download requested. The report includes your recorded results and notes.', 'success');
    } catch (e) { setError(String(e)); }
  }
  function exportScript(kind: 'mission' | 'cinematic' | 'firefight', manifest = false) {
    try {
      const exported: ScriptExport = kind === 'mission' ? projectMission(project,forerunnerMission,missionCinematic)
        : kind === 'cinematic' ? projectCinematic(project)
        : exportProjectFirefight(project);
      if(manifest) safeDownload(exported.filename + '.manifest.json', scriptManifest(exported), 'application/json');
      else safeDownload(exported.filename, exported.content);
      setError('');
      notify(exported.hudMessages?.length?'Use '+(kind==='mission'?'Export mission ZIP':'Export waves ZIP')+' to include the HUD messages.':'Download requested. Check the scenario references before compiling.', 'success');
    } catch(e) { setError(String(e)); }
  }
  const exporting=useRef(false);
  const [packing,setPacking]=useState(false);
  async function checkedCampaignEvents(){
    if(reviewedEvents)return reviewedEvents;
    setPacking(true);
    const report=await call<import('../forge').GeometryReport>('quickforge_validate',{document:project.quickForge});
    if(!project.quickForge)throw Error('Open a campaign project first.');
    const review=await withCampaignScripts({scripts:[],errors:[],plannedCameras:[]},project.quickForge,report);
    if(activeProject.current!==project.id||latestProject.current!==project)
      throw Error('The project changed during export. Export again to use the latest edits.');
    setEventReview({id:project.id,doc:project.quickForge,script:review.scripts[0]});
    return review.scripts[0];
  }
  async function reviewEvents(){
    if(exporting.current)return;
    exporting.current=true;
    try{await checkedCampaignEvents();setError('');}
    catch(problem){if(activeProject.current===project.id)setError(String(problem));}
    finally{exporting.current=false;setPacking(false);}
  }
  async function exportSourcePack(only?:'mission'|'firefight') {
    if(exporting.current)return;
    exporting.current=true;
    try {
      let review=only?{scripts:[only==='mission'?projectMission(project,forerunnerMission,missionCinematic):exportProjectFirefight(project)],errors:[],plannedCameras:[]}:scriptReview;
      if(!only&&campaignStartup&&!review.errors.length){
        review={...review,scripts:[...review.scripts,await checkedCampaignEvents()]};
      }
      const bytes=creatorScriptZip(review,project);
      downloadLocalBlob(only?'guilty-spark-'+only+'-sources.zip':'guilty-spark-ce-script-sources.zip',new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
      setError('');
      notify('CE script download requested. The scripts still need a matching scenario and compilation.', 'success');
    } catch(e) {setError(String(e));}
    finally{exporting.current=false;setPacking(false);}
  }
  async function exportHceekTree() {
    if(exporting.current)return;
    exporting.current=true;
    try {
      const events=stageEvents?await checkedCampaignEvents():undefined;
      const editable=editableExport&&studio.missions.length&&!recoveredSource&&project.quickForge?.gameMode==='campaign'
        ?await editableCampaignSource(project,scriptActivation,missionCinematic):undefined;
      if(latestProject.current!==project)throw Error('The map changed. Review the objectives and export again.');
      const bundle=assembleHceekSourcePack(project,scriptActivation,missionCinematic,events,selectedScripts,editable);
      downloadLocalBlob('guilty-spark-h1a-hceek-staging.zip',new Blob([new Uint8Array(bundle.bytes)],{type:'application/zip'}));
      setError('');notify('Editing Kit ZIP requested. Review the files before compiling your scenario.', 'success');
    } catch(error) {setError(String(error));}
    finally{exporting.current=false;setPacking(false);}
  }
  async function prepareNativeMission(review?:NonNullable<typeof incoming>) {
    if(preparingMission)return;
    const input=latestProject.current,activation=missionActivation;
    const release=beginProjectMutation(input.id);setPreparingMission(true);setError('');
    let saveFailure:Error|undefined;
    try {
      if(!input.quickForge||input.quickForge.native){
        if(!native)throw Error('Open the desktop app to read recovered native mission source.');
        window.dispatchEvent(new CustomEvent<CampaignSourceRequest>(OPEN_CAMPAIGN_SOURCE, {detail:{projectId:input.id,section:'mission',activation}}));notify('Recovered mission source review opened in Runtime & Tools. Save changes, read source and prepare its reviewed draft there.','info');return;
      }
      const candidate=review?await prepareEditableCampaign(input,review):
        await attachNativeCampaignMission(input,activation,missionCinematic);
      if(activeProject.current!==input.id||latestProject.current.id!==input.id||
        latestProject.current.quickForge!==input.quickForge||latestProject.current.studio!==input.studio)
        throw Error('The map or mission changed during preparation. Review again; no older source was reapplied.');
      if(review&&latestProject.current!==input)throw Error('The map changed. Open the mission ZIP again.');
      if(edit(review?candidate:{...latestProject.current,quickForge:candidate.quickForge},
        review?'Import and prepare campaign mission':'Prepare native campaign mission source')===false)
        throw Error('Return to the editing window to prepare the mission.');
      setMissionActivation('source');
      setNextCinematic('source');
      if(review)setIncoming(undefined);
      notify('Mission prepared. Save to keep the launch settings, then choose Build & playtest.','success');
    } catch(problem) {
      saveFailure=Error('Save stopped because mission preparation failed. Review the mission and try again.');
      if(activeProject.current===input.id)setError(String(problem));
    } finally {release(saveFailure);setPreparingMission(false);}
  }
  function sourceAreas(name:string){return project.quickForge?.native?[]:project.quickForge?.logic?.triggers.filter(trigger=>trigger.nativeName===name)??[];}
  function nativeControl(name:string){if(!name)return null;const rows=nativeAreas?.scenarioDevices?.filter(row=>row.class==='ctrl'&&row.name===name)??[];return rows.length===1?rows[0]:null;}
  const doors=useMemo(()=>{
    if(project.quickForge&&!project.quickForge.native){
      const machines=new Set(project.quickForge.placements.filter(p=>p.tagClass==='mach').map(p=>p.id));
      return (project.quickForge.logic?.devices??[]).flatMap(row=>row.nativeName&&machines.has(row.placementId)?[{name:row.nativeName,powered:row.powered}]:[]);
    }
    return (nativeAreas?.scenarioDevices??[]).flatMap(row=>row.name&&row.class==='mach'?[{name:row.name,powered:true}]:[]);
  },[project.quickForge,nativeAreas]);
  function sourceControls(){return (project.quickForge?.logic?.devices??[]).filter(device=>device.nativeName&&project.quickForge?.placements.some(placement=>placement.id===device.placementId&&placement.tagClass==='ctrl'));}
  function canSelectMissionControl(name:string){return sourceControls().filter(row=>row.nativeName===name).length===1||!readingNativeAreas&&!nativeAreas?.deviceEditIssue&&!!nativeControl(name);}
  function nativeArea(name:string){const rows=nativeAreas?.scenarioVolumes?.map((original,index)=>({original,index})).filter(row=>row.original.name===name)??[];return rows.length===1?rows[0]:null;}
  function canSelectMissionArea(name:string){const authored=sourceAreas(name);if(authored.length)return authored.length===1;const area=nativeArea(name);return !readingNativeAreas&&!nativeAreas?.triggerEditIssue&&!!area?.original.geometry&&area.original.kind===1;}
  async function readNativeAreas(){
    if(readingNativeAreas)return;
    const input=latestProject.current,generation=++nativeAreaGeneration.current;setReadingNativeAreas(true);setError('');
    try{const context=await call<NativeTagContext>('native_tag_context',{projectId:input.id,reviewMission:true});
      if(generation!==nativeAreaGeneration.current||activeProject.current!==input.id)return;
      if(context.projectId!==input.id||context.class!=='scnr'||!/^[a-f0-9]{64}$/i.test(context.tagSha256??'')||!latestProject.current.builds.some(build=>build.id===context.buildId&&build.status==='validated'))throw Error('A current verified native scenario source is required. Build or connect its matching source first.');
      setNativeAreas(context);
    }catch(problem){if(generation===nativeAreaGeneration.current){setNativeAreas(null);setError(String(problem));}}
    finally{if(generation===nativeAreaGeneration.current)setReadingNativeAreas(false);}
  }
  async function selectMissionArea(name:string,device=false,nativeOnly=false){
    const doc=project.quickForge;
    const area=nativeOnly?[]:device?(doc?.logic?.devices??[]).filter(binding=>binding.nativeName===name)
      .flatMap(binding=>doc!.placements.filter(placement=>placement.id===binding.placementId&&placement.tagClass==='ctrl')):sourceAreas(name);
    if(!onLevelEditor){setError('The Level Editor is unavailable in this window.');return;}
    if(area.length===1){selectSourceObject(area[0].id);return;}
    if(device&&nativeAreas&&nativeControl(name)&&!nativeAreas.deviceEditIssue){
      const original=nativeControl(name)!,context=nativeAreas,input=latestProject.current,generation=++nativeAreaGeneration.current;setReadingNativeAreas(true);setError('');
      try{const current=await call<NativeTagContext>('native_tag_context',{projectId:input.id});if(generation!==nativeAreaGeneration.current||activeProject.current!==input.id)return;
        const proposed:NativeDeviceView={projectId:input.id,buildId:context.buildId,tag:context.tag,sourceSha256:context.tagSha256!,original,...deviceDraft(original),active:true,focus:Date.now()};
        if(!deviceMatches(proposed,current)||!latestProject.current.builds.some(build=>build.id===current.buildId&&build.status==='validated')){setNativeAreas(null);throw Error('Native source changed. Read native controls again; no older placement was shown or applied.');}
        const old=readMapSession<NativeDeviceView|null>(input.id,NATIVE_DEVICE_VIEW,null);writeMapSession(input.id,NATIVE_DEVICE_VIEW,old&&old.original.class===original.class&&old.original.index===original.index&&deviceMatches(old,current)?{...old,active:true,focus:Date.now()}:proposed);writeMapSession(input.id,'world.selection',deviceObjectId(original));writeMapSession(input.id,'world.ai-start',null);writeMapSession(input.id,'world.cutscene-camera',null);writeMapSession(input.id,'world.trigger-volume',null);onLevelEditor();
      }catch(problem){if(generation===nativeAreaGeneration.current)setError(String(problem));}finally{if(generation===nativeAreaGeneration.current)setReadingNativeAreas(false);}return;
    }
    const selected=!device&&area.length===0?nativeArea(name):null,context=nativeAreas;
    if(!selected?.original.geometry||!context?.tagSha256||!canSelectMissionArea(name)){setError('Read native scenario areas, then choose one uniquely named editable area; native controls use their own source workflow.');return;}
    const generation=++nativeAreaGeneration.current,input=latestProject.current;setReadingNativeAreas(true);setError('');
    try{
      const current=await call<NativeTagContext>('native_tag_context',{projectId:input.id});
      if(generation!==nativeAreaGeneration.current||activeProject.current!==input.id)return;
      const old=readMapSession<NativeVolumeView|null>(input.id,NATIVE_VOLUME_VIEW,null);
      const proposed:NativeVolumeView={projectId:input.id,buildId:context.buildId,tag:context.tag,sourceSha256:context.tagSha256,index:selected.index,original:selected.original,...volumeDraft(selected.original.geometry),active:true,focus:Date.now(),mode:'translate'};
      if(!nativeVolumeMatches(proposed,current)||!latestProject.current.builds.some(build=>build.id===current.buildId&&build.status==='validated')){setNativeAreas(null);throw Error('Native source changed. Read native scenario areas again; no older area was shown or applied.');}
      writeMapSession(input.id,NATIVE_DEVICE_VIEW,null);writeMapSession(input.id,NATIVE_AI_START_VIEW,null);writeMapSession(input.id,'world.cutscene-camera',null);
      writeMapSession(input.id,NATIVE_VOLUME_VIEW,old&&old.index===selected.index&&nativeVolumeMatches(old,current)?{...old,active:true,focus:Date.now()}:proposed);
      writeMapSession(input.id,'forge.cameraMode','orbit');writeMapSession(input.id,'forge.bspWorkshop',false);onLevelEditor();
    }catch(problem){if(generation===nativeAreaGeneration.current)setError(String(problem));}
    finally{if(generation===nativeAreaGeneration.current)setReadingNativeAreas(false);}
  }
  function openCampaignViewport(view:'areas'|'encounters'){
    if(!onLevelEditor)return;
    writeMapSession(project.id,'level.target','source');
    writeMapSession(project.id,'level.creating',false);
    writeMapSession(project.id,'creator.modeViewport',view);
    onLevelEditor();
  }
  function selectSourceObject(id:string){
    if(!onLevelEditor)return;
    const device=readMapSession<NativeDeviceView|null>(project.id,NATIVE_DEVICE_VIEW,null);if(device?.active)writeMapSession(project.id,NATIVE_DEVICE_VIEW,{...device,active:false});
    const actor=readMapSession<NativeAiStartView|null>(project.id,NATIVE_AI_START_VIEW,null);
    if(actor?.active)writeMapSession(project.id,NATIVE_AI_START_VIEW,{...actor,active:false});
    const volume=readMapSession<NativeVolumeView|null>(project.id,NATIVE_VOLUME_VIEW,null);if(volume?.active)writeMapSession(project.id,NATIVE_VOLUME_VIEW,{...volume,active:false});
    const camera=readMapSession<{active:boolean}|null>(project.id,'world.cutscene-camera',null);if(camera?.active)writeMapSession(project.id,'world.cutscene-camera',{...camera,active:false});
    writeMapSession(project.id,'level.target','source');
    writeMapSession(project.id,'level.creating',false);
    writeMapSession(project.id,'creator.modeViewport','properties');
    writeMapSession(project.id,'forge.selection',[id]);writeMapSession(project.id,'forge.zone',null);
    writeMapSession(project.id,'forge.sourceSurface',null);writeMapSession(project.id,'forge.workshopSelection',null);
    writeMapSession(project.id,'forge.mode','translate');writeMapSession(project.id,'forge.frame',readMapSession<number>(project.id,'forge.frame',0)+1);
    writeMapSession(project.id,'forge.bspWorkshop',false);writeMapSession(project.id,'forge.cameraMode','orbit');onLevelEditor();
  }
  function openCampaignSource(section: 'transport' | 'cinematic') {
    window.dispatchEvent(new CustomEvent<CampaignSourceRequest>(OPEN_CAMPAIGN_SOURCE, {detail:{projectId:project.id,section}}));
  }
  function openCampaignTool(tool:NativeScenarioTool) {
    writeMapSession(project.id,'scenario.tool',tool);
    onScenario();
  }
  function updateBeat(id: string, patch: Partial<MissionBeat>) {
    change({ ...studio, missions: studio.missions.map(m => m.id === id ? { ...m, ...patch } : m) }, 'Update mission beat');
  }
  function selectMissionSound(beat:MissionBeat,binding:NativeAssetImport){
    updateBeat(beat.id,{soundCue:missionSoundCueForImport(binding,beat.soundCue)});
  }
  async function includeMissionSound(beatId:string,reconnect=false,direct?:SoundEmitter,music=false){
    if(includingSound)return;
    const input=latestProject.current,beat=input.studio?.missions.find(beat=>beat.id===beatId);
    const emitter=direct??input.audioPreview?.emitters.find(emitter=>emitter.id===cueSources[beatId]);
    const selection=reconnect?beat?.soundCue:emitter;
    if(!beat||!selection){setError(reconnect?'Choose a recovered objective with a saved radio cue.':'Choose a saved native one-shot sound from Map sounds first.');return;}
    const release=beginProjectMutation(input.id);setIncludingSound(true);setSoundFailure(undefined);setError('');
    let saveFailure:Error|undefined;
    try{
      const binding=await prepareMissionSound(input,selection,sourceInspection),latest=latestProject.current;
      if(activeProject.current!==input.id||latest.id!==input.id||latest.studio!==input.studio||
        latest.source!==input.source||latest.quickForge!==input.quickForge||latest.audioPreview!==input.audioPreview)
        throw Error('The map, mission or sound changed during inclusion. No older cue was applied; prepared tags remain available for retry.');
      if(music&&!beat.cinematicCue)throw Error('Select a camera scene first.');
      const cue=missionSoundCueForImport(binding,music?beat.cinematicCue?.music:beat.soundCue,music?0.4:emitter?.gain??1);
      const patch=music?{cinematicCue:{...beat.cinematicCue!,music:{...cue,phase:'scene' as const,stopWithScene:true}}}:{soundCue:cue};
      const next=attachAssetImport(latest,binding);
      if(edit({...next,studio:{...latest.studio!,missions:latest.studio!.missions.map(row=>row.id===beatId?{...row,...patch}:row)}},music?'Include scene music':reconnect?'Reconnect saved native mission sound':'Include native mission radio sound')===false)
        throw Error('Return to the editing window to include this sound.');
      if(direct)setSoundBrowser(undefined);
      notify('Native sound included and linked to this objective. Preview uses the source; Save and prepare mission again before building.','success');
    }catch(problem){
      saveFailure=Error('Save stopped because the radio sound could not be included. Check its source and try again.');
      if(activeProject.current===input.id){
        if(direct)setSoundFailure({beat:music?'music:'+beatId:beatId,message:problem instanceof Error?problem.message:String(problem)});
        else setError(String(problem));
      }
    }finally{release(saveFailure);setIncludingSound(false);}
  }
  function useScenarioPose(id:string){
    if(readingNativeAreas||!scenarioCameras||nativeAreas?.projectId!==project.id)return;
    try{change(matchShotToCamera(studio,id,scenarioCameras),'Use scenario camera pose');}
    catch(problem){setError(problem instanceof Error?problem.message:String(problem));}
  }
  function updateShot(id: string, patch: Partial<CameraShot>) {
    change({ ...studio, shots: studio.shots.map(s => s.id === id ? { ...s, ...patch } : s) }, 'Update cinematic shot');
  }
  const testRuntime=project.buildTargets?.find(item=>item.id===project.activeBuildTarget)?.runtimeId??project.quickForge?.runtimeId;
  const testTarget=testRuntime?forgeTargets[testRuntime]??testRuntime:'';
  function addManualTest(repeat?:PlaytestRecord){
    const playtests=[...studio.playtests];
    const record=newManualTest(playtests,testTarget,freshId(),repeat);
    playtests.splice(repeat?playtests.indexOf(repeat)+1:playtests.length,0,record);
    change({...studio,playtests},repeat?'Retest on another build':'Add playtest record');
  }
  function seedStockModeTests() {
    try {
      if(!project.quickForge)throw new Error('Open or create a QuickForge source map first');
      const plan=makeFiveModeTestPlan(project.quickForge);
      const next=seedFiveModePlaytests(studio.playtests,plan,testTarget,freshId);
      if(next.length===studio.playtests.length){notify('All twenty stock Halo 1 test cases already exist. Your recorded evidence was preserved.');return;}
      const added=next.length-studio.playtests.length;
      change({...studio,playtests:next},`Prepare ${added} manual Halo 1 mode test cases`);
      notify(`${added} untested game-mode checks prepared. Run the real engine and record evidence before marking any result PASS.`);
    }catch(e){setError(String(e));}
  }
  function updatePlaytest(id: string, patch: Partial<PlaytestRecord>) {
    change({ ...studio, playtests: studio.playtests.map(p => p.id === id ? editManualTest(p,patch) : p) }, 'Update manual playtest record');
  }
  return <div className="analysis-page creator-studio" data-section={pane}>
    <div className="studio-utilities">
    <PageTitle
      description={campaignStartup?'CE pack includes campaign startup settings. Choose whether to include them in the Editing Kit ZIP below.':'Design game modes, objectives and cutscenes, then build and playtest your map.'}
      actions={<div className="analysis-actions"><button type="button" onClick={report}><Download size={15}/> Export evidence JSON</button><button className="primary" type="button" disabled={packing} onClick={()=>exportSourcePack()}><Download size={15}/> {packing?'Checking events…':'Export CE script pack'}</button></div>} />
    <details className="studio-guide" aria-label="Creator Studio quick start"><summary>How to get started</summary>
      <div><strong>Start with one objective</strong><ol><li>Add a mission beat or camera shot.</li><li>Bind existing encounters and areas, or author them below. Prepared intros create their camera points.</li><li>Prepare editable campaign source, Save, then Build & playtest. Use script-pack export for a separate external scenario.</li></ol></div>
      <nav aria-label="HaloScript learning resources"><strong>Learn HaloScript</strong>
        <ExternalBrowserLink href="https://c20.reclaimers.net/general/scripting/">Scripting basics</ExternalBrowserLink>
        <ExternalBrowserLink href="https://c20.reclaimers.net/h1/scripting/">Halo 1 function reference</ExternalBrowserLink>
        <ExternalBrowserLink href="https://c20.reclaimers.net/h1/scripting/limits/">Common mistakes &amp; limits</ExternalBrowserLink>
        <ExternalBrowserLink href="https://c20.reclaimers.net/h1/h1-ek/h1-sapien/">Bind and compile in Sapien</ExternalBrowserLink>
      </nav>
    </details>
    <details className="analysis-card studio-handoff" onToggle={event=>setExportSetupOpen(event.currentTarget.open)}><summary>Export &amp; compile setup</summary><div>
      <h2>Export Halo CE scripts</h2>
      <p>Compile these scripts with matching scenario assets before playtesting.</p>
      <p>Places your generated scripts under the matching <code>data/levels/quickforge/.../scripts/</code> folder inside a review-only ZIP. Requires a QuickForge Campaign / scripted solo, Firefight or Zombie source project and separately owned editing tools. No Halo files are modified.</p>
      <div className="studio-fields"><label>Script startup (optional)
        <select aria-label="HCEEK startup selection" value={scriptActivation} onChange={e=>setScriptActivation(e.target.value as Activation)}>
          <option value="none">{stageEvents?'Events only':'None — manual activation'}</option>
          <option value="mission" disabled={!studio.missions.length}>{stageEvents?'Start mission and events':'Start mission only'}</option>
          <option value="firefight" disabled={!project.firefight||project.quickForge?.gameMode==='campaign'}>Start Firefight only</option>
        </select></label></div>
      {campaignStartup&&<label><input type="checkbox" checked={stageEvents} disabled={packing}
        onChange={e=>setEventProject(e.target.checked?project.id:null)}/> Include loadout, devices and campaign events on map load</label>}
      {!recoveredSource&&project.quickForge?.gameMode==='campaign'&&studio.missions.length>0&&
        <label><input type="checkbox" checked={editableExport} disabled={packing} onChange={event=>setEditableExport(event.target.checked)}/>
          Include editable objectives and linked camera shots for Mission Director</label>}
      {editableExport&&!!completionExport.sequences.length&&<small>{completionExport.sequences.length} one-time objective sequences available for recipients to import. For direct kit compilation, include campaign events.</small>}
      {editableExport&&!!completionExport.excluded.length&&<small role="alert">Recreate these sequences in Logic / Events on the receiving map: {completionExport.excluded.join(', ')}. Editable sequences support one-time timers or areas with delays and objective completions.</small>}
      {!!staging?.linked.length&&<small>Included with campaign events · {staging.linked.join(', ')}</small>}
      {!!extras.length&&<details><summary>Custom scripts · {extras.filter(file=>selectedScripts.includes(file.filename)||staging?.linked.includes(file.filename)).length} of {extras.length} included</summary>
        <small>Only checked custom files go into this ZIP. Spark regenerates mission code from the current objectives. Check custom startup actions before compiling.</small>
        {extras.map((file,index)=><label key={index}><input type="checkbox" disabled={packing||staging?.linked.includes(file.filename)}
          checked={selectedScripts.includes(file.filename)||!!staging?.linked.includes(file.filename)}
          onChange={event=>setCustomSelection({id:project.id,files:extras.filter(row=>
            row.filename===file.filename?event.target.checked:selectedScripts.includes(row.filename))})}/>
          {file.filename}</label>)}
      </details>}
      {staging?.error&&<p role="status" className="studio-hint">{staging.error}
        {forerunnerMission&&!scriptReview.errors.length&&scriptReview.scripts.length>0&&
          ' Use Export CE script pack above to keep the current scripts without the editing-kit folder layout.'}
      </p>}
      <button type="button" disabled={packing||!staging||!!staging.error}
        title={staging?.error||undefined}
        onClick={exportHceekTree}><Download size={15}/> Export HCEEK source tree ZIP</button>
      {staging?.intro&&<small className="studio-hint">The mission file includes the intro. Choose Start mission only to play it when the map opens.</small>}
      {staging?.messages&&<small className="studio-hint">The ZIP includes one file with the on-screen messages for these scripts. Keep existing messages when updating the map’s HUD.</small>}
      <small className="studio-hint">Check Scenario references for the actors and loadout to use. Build in Level Editor to include the scenario tags.</small>
      {scriptActivation==='mission'&&<small className="studio-hint">Automatic startup waits for a player. Choose manual activation to export a draft with unfinished scenario references.</small>}
    </div></details>
    {(campaignStartup||bindingChecks.length>0||scriptReview.errors.length>0) && <details className="analysis-card studio-bindings">
      <summary>Scenario references · {campaignStartup&&!reviewedEvents?'Campaign startup unchecked':scriptReview.errors.length?`${scriptReview.errors.length} script issues`:needsReview?`${needsReview} to review`:`${bindingChecks.length} checked`}</summary>
      {campaignStartup&&!reviewedEvents&&<button type="button" disabled={packing} onClick={reviewEvents}>{packing?'Checking…':'Check loadout, devices and campaign events'}</button>}
      {scriptReview.errors.map(message=><Notice key={message}>{message}</Notice>)}
      {checkableScenario&&native&&<div className="analysis-actions">
        {canReadScenario?<button type="button" disabled={readingNativeAreas}
          onClick={()=>void readNativeAreas()}>{readingNativeAreas?'Reading scenario…':nativeAreas?'Recheck working scenario':'Check working scenario'}</button>:
          <button type="button" onClick={onBuild}>Build &amp; playtest</button>}
        {recoveredSource&&pendingChecks.some(row=>row.dependency.startsWith('ai_encounter:'))&&
          <button type="button" onClick={()=>openCampaignTool('encounters')}>Edit encounters</button>}
        {recoveredSource&&pendingChecks.some(row=>row.dependency.startsWith('command_list:'))&&
          <button type="button" onClick={()=>openCampaignTool('flights')}>Edit routes</button>}
        {!recoveredSource&&pendingChecks.some(row=>/^(ai_encounter|starting_profile):/.test(row.dependency))&&
          <button type="button" onClick={()=>{writeMapSession(project.id,'creator.modeSection','rules');setPane('modes');}}>Edit Firefight rules</button>}
      </div>}
      <p>{nativeAreas?'Checking the last scenario you read. Recheck after a change.':checkableScenario&&native?
        canReadScenario?'Check the working scenario to compare your edits.':'Build a map copy to check editable scenario data.':
        'Build and open a map copy to check the compiled groups and loadout.'}</p>
      {displayedChecks.map(check => <div className="squad-row" key={check.dependency}>
        <span>{check.label??<code>{check.dependency}</code>} — {check.detail}</span>
        <Pill tone={check.status==='presentInImportedCache'||check.status==='presentInAuthoringSource'||check.status==='presentInNativeSource'?'green':'muted'}>{bindingLabels[check.status]}</Pill>
      </div>)}
    </details>}
    </div>
    <div className="studio-tabs" role="tablist" aria-label="Creator Studio sections">
      {([
        ['modes', 'Game modes', ShieldCheck],
        ['mission', 'Mission director', Flag],
        ['cinematic', 'Cinematic timeline', Film],
        ['powerups', 'Custom power-ups', Plus],
        ['server', 'Halo server', Server],
        ['playtest', 'Playtest lab', ClipboardCheck],
      ] as const).map(([id, label, Icon]) =>
        <button key={id} role="tab" aria-selected={pane === id} className={pane === id ? 'active' : ''} type="button" onClick={() => setPane(id)}><Icon size={16}/>{label}</button>)}
    </div>
    {error && <Notice>{error}</Notice>}
    {pane==='modes'&&<GameModeAuthoring project={project} inspection={inspection} entries={entries} edit={edit} onSave={onSave} readOnly={readOnly}
      onSelectObject={onLevelEditor?selectSourceObject:undefined}
      onBuild={onBuild} onLevelEditor={onLevelEditor} onObjectives={()=>{if(missionView==='setup')setMissionView('steps');setPane('mission')}} onScenario={onScenario}
      onTransport={native?()=>openCampaignSource('transport'):undefined}/>}
    {pane==='powerups'&&<PowerupStudio kitTarget={kitTarget} project={project} inspection={inspection} edit={edit} onBuild={onBuild}/>}
    {pane === 'mission' && <section className="analysis-card mission-workspace">
      <div className="mission-tools">
      <div className="studio-heading">
        <select aria-label="Mission view" title="Give setup or objectives the full workspace" value={missionView}
          onChange={event=>setMissionView(event.target.value as typeof missionView)}>
          <option value="both">Setup + objectives</option>
          <option value="setup">Setup &amp; AI only</option>
          <option value="steps">Objectives only</option>
        </select>
        {studio.missions.length>1&&<select aria-label="Jump to objective" className="mission-jump" value=""
          onChange={event=>{if(event.target.value)revealObjective(event.target.value)}}>
          <option value="" disabled>Jump to objective…</option>
          {studio.missions.map((beat,index)=><option key={beat.id} value={beat.id}>
            {index+1} · {beat.title||'Untitled objective'}
          </option>)}
        </select>}
        {forerunnerMission&&recoveredSource&&<select aria-label="New objective route" value={stepScope}
          onChange={event=>setStepScope(Number(event.target.value))}>
          <option value={0}>Shared mission</option>
          {Array.from({length:22},(_,i)=><option key={i} value={i+1}>Squad {i+1}</option>)}
        </select>}
        <select aria-label="New objective completes when" title="Choose how the new objective finishes"
          value={!forerunnerMission&&stepTrigger==='forerunnerExtractionSettled'?'timer':stepTrigger}
          onChange={event=>setStepTrigger(event.target.value as MissionBeat['trigger'])}>
          <option value="timer">Time passes</option>
          <option value="triggerVolume">Player arrives</option>
          <option value="encounterCleared">Enemies defeated</option>
          <option value="escort">Escort arrives</option>
          <option value="weaponOwned">Weapon collected</option>
          <option value="deviceActivated">Terminal activated</option>
          {forerunnerMission&&<option value="forerunnerExtractionSettled">Extraction complete</option>}
          <option value="manual">Script advances</option>
        </select>
        <button className="primary" type="button" disabled={studio.missions.length >= 128} onClick={() => {
          const id=freshId();
          try{
            const missions=addMissionStep(studio.missions,id,
              !forerunnerMission&&stepTrigger==='forerunnerExtractionSettled'?'timer':stepTrigger,
              forerunnerMission&&recoveredSource?stepScope:0);
            change({...studio,missions},'Add mission objective');revealObjective(id);
          }catch(problem){setError(problem instanceof Error?problem.message:String(problem))}
        }}><Plus size={15}/> Add beat</button></div>
      <div className="analysis-actions" aria-label="Campaign authoring tools">
        {!recoveredSource&&project.quickForge?.gameMode==='campaign'&&<>
          <button type="button" onClick={()=>missionFile.current?.click()}>Open mission ZIP…</button>
          <input hidden type="file" ref={missionFile} accept=".zip" aria-label="Open editable mission ZIP" onChange={async event=>{
            const file=event.currentTarget.files?.[0];event.currentTarget.value='';
            if(!file)return;
            setIncoming(undefined);
            try{
              if(file.size>SOURCE_TREE_LIMIT)throw Error('Choose a Spark Editing Kit ZIP up to 16 MiB.');
              const review=await reviewEditableCampaign(project,new Uint8Array(await file.arrayBuffer()),true);
              if(latestProject.current===project){setIncoming(review);setError('')}
            }catch(error){if(latestProject.current===project)setError(String(error))}
          }}/>
        </>}
        {onLevelEditor&&<button type="button" onClick={onLevelEditor}>Level editor</button>}
        {!recoveredSource&&project.quickForge?.gameMode==='campaign'&&onLevelEditor&&<>
          <button type="button" onClick={()=>openCampaignViewport('areas')}>Place mission area</button>
          <button type="button" onClick={()=>openCampaignViewport('encounters')}>Place AI encounters</button>
        </>}
        {recoveredSource&&<><button type="button" onClick={()=>openCampaignTool('areas')}>Mission areas</button>
          <button type="button" onClick={()=>openCampaignTool('encounters')}>AI encounters</button>
          <button type="button" onClick={()=>openCampaignTool('flights')}>Insertion flight paths</button></>}
        {native&&recoveredSource&&<button type="button" onClick={()=>openCampaignSource('transport')}>Set up insertion and evacuation</button>}
        <button type="button" onClick={()=>setPane('cinematic')}>Edit campaign scenes</button>
        <button type="button" onClick={onBuild}>Build &amp; playtest</button>
        {native&&project.quickForge?.gameMode==='campaign'&&!recoveredSource&&studio.missions.length>0&&
          missionActivation==='startup'&&['mccSteam','haloCustomEdition','chupathingyCe'].includes(project.quickForge.runtimeId)&&
          <RuntimeLiveRebuild key={project.id} project={project} runtimeId="openCe" toolbar={{
            missionIntro:missionCinematic,connect:onOpenRuntimes,
            blocked:readOnly||!onSave||preparingMission?'Finish active edits in the editing window before playing.':''
          }}/>}
      </div>
      </div>
      {incoming?.original===project&&<MissionImportReview incoming={incoming} setIncoming={setIncoming}
        busy={preparingMission} prepare={()=>void prepareNativeMission(incoming)} draft={()=>{
          if(latestProject.current!==incoming.original)return;
          try{
            if(edit(applyEditableCampaign(project,incoming),'Import campaign objectives')===false)return;
          }catch(error){setError(String(error));return}
          setMissionActivation(incoming.activation);setNextCinematic(incoming.intro?'enabled':'disabled');
          setIncoming(undefined);setError('');
        }}/>}
      <div className="mission-columns" data-view={missionView}>
      <div className="mission-setup" role="region" aria-label="Mission setup and AI" hidden={missionView==='steps'}>
      {!studio.missions.length&&<details><summary>Black Echo faction &amp; encounters</summary><div className="studio-fields">
        <label>Mission faction<select aria-label="Black Echo faction" value={blackEchoOptions.faction} onChange={event=>chooseBlackEchoFaction(event.target.value as BlackEchoOptions['faction'])}><option value="unsc">UNSC · Pelican</option><option value="covenant">Covenant · Spirit</option></select></label>
        {([['rescue','Rescue allies'],['facility','Facility opponents'],['defense','Extraction opponents']] as const).map(([key,label])=><label key={key}>{label}<input aria-label={'Black Echo '+label} list={encounterChoices} value={blackEchoOptions[key]} maxLength={31} onChange={event=>setBlackEchoOptions({...blackEchoOptions,[key]:event.target.value})}/></label>)}
        <p className="studio-hint">Choose actual native encounters and matching actors. This creates editable objective bindings, not new actors or aircraft. Flood containment keeps be_flood. Team choices affect only each selected encounter at runtime; source teams, actor assets and global alliances stay intact. Configure the matching Pelican/Spirit separately in the existing dropship controller.</p>
      </div></details>}
      <div className="analysis-actions">{recoveredSource&&<button type="button" disabled={!native||readingNativeAreas||!project.builds.some(build=>build.status==='validated')} title="Read native areas, AI command lists, encounters, placed weapons and starting profiles." onClick={()=>void readNativeAreas()}>{readingNativeAreas?'Reading native source…':nativeAreas?'Refresh native Black Echo source':'Read native Black Echo source'}</button>}<button type="button" disabled={studio.missions.length>0||(recoveredSource?!nativeAreas||readingNativeAreas:project.quickForge?.gameMode!=='campaign')}
        title={studio.missions.length?'Use an empty mission in a separate project to preserve this operation.':recoveredSource?'Read native scenario areas first. Uses existing Black Echo areas and script-created encounters; native source is not replaced.':'Use editable Campaign / scripted solo source. Adds objectives and selectable areas; does not deploy gameplay.'}
        onClick={()=>{try{edit(addBlackEchoDraft(project,freshId,nativeAreas,blackEchoOptions),'Create Operation Black Echo blueprint');setError('');notify(recoveredSource?'Black Echo objectives use the inspected existing native areas and encounters. Original tags and scripts are unchanged; review, Save and prepare source before compiling.':'Black Echo objectives and five areas added. Move markers onto playable terrain and bind be_marines, enemies and your audio. Native rescue needs gameplay testing; collection, inventory settlement and squad behavior need actual runtime logic.','info');}catch(error){setError(String(error));}}}>Create Black Echo draft</button>
        <button type="button" disabled={!forerunnerMission||readingNativeAreas} title="Bind Black Echo to its insertion trigger, native weapon ownership and Forerunner's settled-survivor callback. Passenger arrival needs the matching reviewed Pelican or Spirit controller." onClick={()=>{try{const connected=connectBlackEchoObjectives(project,freshId,nativeAreas,blackEchoOptions);edit(connected,'Connect Black Echo native objectives');setError('');const arrival=connected.studio?.missions[0].transportInsertion;notify(arrival?'Native objectives configured. Build the matching transport with Confirm player insertion enabled, then select the technology weapon and prepare recovered mission source.':'Native objectives configured. Select the technology weapon and verify the deployment, activation, hub and field bindings before preparing.','info');}catch(problem){setError(String(problem));}}}>Connect Forerunner Black Echo objectives</button>
        {scriptReview.scripts.some(script=>script.filename==='gs_mission.hsc'&&script.hudMessages?.length)&&
          <button type="button" onClick={()=>exportSourcePack('mission')}><Download size={15}/> Export mission ZIP</button>}
        <button type="button" onClick={()=>exportScript('mission')}><Download size={15}/> Export mission .hsc</button><button type="button" onClick={()=>exportScript('mission',true)}>Export required tags list</button></div>
      <details className="studio-handoff">
        <summary>Native mission build</summary>
        <p className="studio-hint">Attach generated mission source to this editable campaign.
          Existing handmade or edited modules are preserved. Choose startup deliberately; manual activation
          needs another script to call <code>(wake gs_mission)</code>. Activation changes apply when you prepare the source.</p>
        <label>Activation for next preparation<select aria-label="Native mission activation" value={missionActivation}
          disabled={preparingMission} onChange={event=>setMissionActivation(event.target.value as 'manual'|'startup')}>
          <option value="manual">Manual — another script starts the mission</option>
          <option value="startup">{recoveredSource?'Startup — wait for players in recovered source':'Startup — after native logic and loadout initialization'}</option>
        </select></label>
        {project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&<><label className="checkbox-label"><input type="checkbox" checked={missionCinematic} disabled={preparingMission}
          onChange={event=>setNextCinematic(event.target.checked?'enabled':'disabled')}/>Play saved camera shots as the mission intro</label>
        <p className="studio-hint">The intro plays all {studio.shots.length} shots before the first objective. To save the ending for later, leave this off and link shots to individual objectives.</p>
        {missionCinematic&&studio.missions.some(beat=>beat.cinematicCue)&&<Notice tone="warning">
          Linked scenes will also play in the intro, even for objectives the player skips.
          <button type="button" disabled={preparingMission} onClick={()=>setNextCinematic('disabled')}>Play only linked scenes</button>
        </Notice>}</>}
        {(!project.quickForge||project.quickForge.native)&&<p className="studio-hint">Recovered source uses the existing reviewed HaloScript editor. Scene camera points must already exist in native source; author their poses with the native camera editor. Use the existing native cinematic source controls for an intro. Original startup scripts remain active until explicitly revised.</p>}
        <button type="button" disabled={preparingMission||!studio.missions.length}
          onClick={()=>void prepareNativeMission()}> {preparingMission?'Preparing source…':!project.quickForge||project.quickForge.native?'Prepare recovered mission source…':'Prepare mission for native build'} </button>
        <p className="studio-hint">{recoveredSource?'Recovered mission source stays in the saved project draft until reviewed and compiled through Runtime & Tools. Read and prepare again after source changes or restart.':project.quickForge?.logic?.handwrittenSources?.some(source=>
          source.filename.toLowerCase()==='gs_mission.hsc'&&source.content.startsWith(nativeMissionBinding))
          ?'A mission binding is attached. Changed mission or included intro shots require preparation again; edited source is preserved and blocks automatic replacement.'
          :'No generated mission binding is attached. Separate exported script packs are not attached automatically.'}</p>
        <p className="studio-hint">{recoveredSource?'Save the recovered draft, review native references and objective HUD messages, then attach/compile through the source editor. Existing startup code remains active until explicitly revised.':'Save before Build & playtest. The build checks the saved mission binding, module hash, encounter/volume names, HUD messages and compiled script identities.'} Actual HUD display, checkpoint restoration and native level progression require separate game acceptance.</p>
        <MissionSourceReview project={project} edit={edit} onActivation={value=>setMissionActivation(recoveredSource?value:'source')} onCinematic={()=>setNextCinematic('source')} exportLocal={report}/>
      </details>
      <CampaignEncounters onClearObjective={!readOnly&&project.quickForge?.gameMode==='campaign'&&!project.quickForge.native?clearObjective:undefined} kitTarget={project.quickForge?.native?null:kitTarget} project={project} edit={edit} onSelectStart={onLevelEditor?selectSourceObject:undefined}/>
      {!readOnly&&project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&
        <div className="studio-handoff" key={project.id}>
          <CampaignLoadout doc={project.quickForge} disabled={preparingMission}
            weaponPaths={project.nativeAssetImports?.filter(binding=>binding.tagClass==='weap').map(binding=>binding.nativePath)}
            commit={(quickForge,description)=>edit({...project,quickForge},description)}/>
          <CampaignFightSetup standalone doc={project.quickForge} missions={studio.missions} commit={(plan,original,following,arrival)=>{
            const doc=project.quickForge!;
            const quickForge=original&&following?joinCampaignFights(doc,original,plan,following,arrival??'')
              :addCampaignFight(doc,plan,original);
            if(edit({...project,quickForge},following?'Join combat sequences':original?'Revise combat objective':'Add combat objective')===false)
              throw Error('Return to the editing window to save this combat sequence.');
          }}/>
        </div>}
      <datalist id={encounterChoices}>{[...new Set([
        ...(project.quickForge?.gameMode==='campaign'?project.quickForge.campaignEncounters??[]:[]).map(entry=>entry.name),
        ...(nativeAreas?.missionSource?.encounters??sourceInspection?.encounters??[]).map(entry=>entry.name),
      ])].map(name=><option key={name} value={name}/>)}</datalist>
      <details className="studio-handoff studio-native-areas"><summary>Recovered scenario areas &amp; controls</summary>
        <button type="button" disabled={!native||readingNativeAreas||!project.builds.some(build=>build.status==='validated')} onClick={()=>void readNativeAreas()}>{readingNativeAreas?'Reading native areas…':'Read native scenario areas'}</button>
        <button type="button" disabled={!native||readingNativeAreas||!project.builds.some(build=>build.status==='validated')} onClick={()=>{setReviewTerminals(true);void readNativeAreas();}}>Read native controls</button>
        <p className="studio-hint">Read the latest verified native scenario, then use its names in area objectives, optional conditions and terminal objectives. Select objective area in Level Editor opens the real native box. Review trigger source returns to its existing Preview/Accept/Restore workflow; Save and rebuild after accepting. Script-only mission exports do not change native scripts automatically.</p>
        {!project.builds.some(build=>build.status==='validated')&&<p className="studio-hint">Connect matching native source and complete its validated build first. The original map stays unchanged.</p>}
        {nativeAreas&&<p className="studio-hint">{nativeAreas.scenarioVolumes?.length??0} native areas · {nativeAreas.scenarioDevices?.length??0} controls/machines/vehicles · source {nativeAreas.tagSha256?.slice(0,12)}. Native compilation and gameplay remain separate checks.</p>}
        {sourceInspection&&!sourceIsExtractionFormat&&(forerunnerMission||studio.missions.some(beat=>beat.trigger==='forerunnerExtractionSettled')||(sourceInspection.mesh.parts?.length??0)>1)&&<Notice tone="info">{sourceIsRegionalExtractionFormat?'MegaWorld Extraction uses a compatible Forerunner build and a matching mode receipt. Review each faction’s deploy and evacuation controls below.':'Campaign Extraction requires a standard Custom Edition campaign map.'}</Notice>}
        {extractionReview&&(reviewTerminals||forerunnerMission||extractionReview.terminals.length>0)&&<details open={reviewTerminals} onToggle={event=>{if(event.target===event.currentTarget)setReviewTerminals(event.currentTarget.open);}}>
          <summary>Extraction terminals · {extractionReview.terminals.length}</summary>
          {extractionReview.missing.length>0&&<p className="studio-hint">Required controls missing: {extractionReview.missing.join(', ')}.</p>}
          <ul className="studio-extraction-terminal-list">
            {extractionReview.terminals.map(({device,purpose,effect,issue,canLocate})=><li key={device.class+'-'+device.index}>
              <strong>{purpose}</strong> <code>{device.name||'Unnamed control'}</code>
              {canLocate&&onLevelEditor&&<button type="button" disabled={readingNativeAreas||!!nativeAreas?.deviceEditIssue} onClick={()=>void selectMissionArea(device.name,true,true)}>Locate {purpose.toLowerCase()}</button>}
              <small>{issue??effect}</small>
            </li>)}
          </ul>
          {!!nativeAreas?.factionKits?.length&&<><h4>Faction spawn kits</h4><ul className="studio-extraction-terminal-list">
            {nativeAreas.factionKits.map(({kit,body})=><li key={kit.faction}>
              <strong>{kit.faction==='unsc'?'UNSC':'Covenant'}</strong>
              <small>Body · {body?.bipedTagPath??'Campaign default (no faction body bound)'}</small>
              <small>Starter weapons · {[kit.profile.primaryWeapon,kit.profile.secondaryWeapon].filter(Boolean).join(' + ')}</small>
            </li>)}
          </ul><p className="studio-hint">Review these bindings in AI &amp; scenario → Forerunner faction terminals &amp; kits or Forerunner faction player bodies. Saved gear and respawn behavior depend on the runtime.</p></>}
        </details>}
        {nativeAreas?.missionSourceIssue&&<Notice tone="info">{nativeAreas.missionSourceIssue}</Notice>}
        {nativeAreas?.deviceEditIssue&&<Notice tone="info">{nativeAreas.deviceEditIssue}</Notice>}
        {nativeAreas?.triggerEditIssue&&<Notice tone="info">{nativeAreas.triggerEditIssue}</Notice>}
        {nativeAreas?.scenarioVolumes?.some(area=>!area.geometry||area.kind!==1)&&<p className="studio-hint">Fixed or unsupported native boxes retain their names but require the matching native editor for geometry.</p>}
      </details>
      <datalist id={volumeChoices}>{[...new Set([...(project.quickForge?.logic?.triggers??[]).flatMap(trigger=>trigger.nativeName?[trigger.nativeName]:[]),...(nativeAreas?.scenarioVolumes??[]).map(area=>area.name).filter(Boolean)])].map(name=><option key={name} value={name}/>)}</datalist>
      </div>
      <div className="mission-steps" role="region" aria-label="Mission objectives" hidden={missionView==='setup'}>
      {project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&lateMissionPickups(studio.missions).map(({earlier,later})=>{
        const owner=studio.missions[later];
        const spawn=missionPickupSpawn(project.quickForge!,owner.weaponPath!);
        if(spawn.name!==owner.createWeaponObject)return null;
        return <div key={owner.id} role="status" className="studio-hint">
          Objective {earlier+1} needs the {owner.weaponPath!.split('/').at(-1)} before objective {later+1} makes it appear.
          Players need another source to progress. Moving it earlier lets them keep the same weapon for both steps.{' '}
          <button type="button" onClick={()=>change({...studio,missions:studio.missions.map((row,index)=>
            index===earlier?{...row,createWeaponObject:spawn.name}:index===later?{...row,createWeaponObject:undefined}:row
          )},'Move weapon to earlier objective')}>Make weapon appear at objective {earlier+1}</button>
        </div>;
      })}
      <div className="studio-beat-list-tools"><strong>Objectives · {studio.missions.length}</strong>{studio.missions.length>0&&<button type="button" disabled={!studio.missions.some(beat=>openBeats[beat.id]===true)} onClick={()=>setOpenBeats({})}>Collapse all beats</button>}</div>
      {!studio.missions.length&&project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&
        project.quickForge.logic?.handwrittenSources?.some(row=>row.content.startsWith(nativeMissionBinding))?
        <div className="studio-empty">The previous mission is still prepared. Restore it under Native mission build or remove its script to build without objectives.
          <button type="button" disabled={readOnly||preparingMission} onClick={async()=>{
            setPreparingMission(true);
            try{
              const next=await detachEmptyCampaignMission(project);
              if(activeProject.current!==project.id)return;
              if(latestProject.current!==project)throw Error('The campaign changed. Review the mission again.');
              if(edit(next,'Remove prepared mission')!==false)setError('');
            }catch(error){if(activeProject.current===project.id)setError(error instanceof Error?error.message:String(error))}
            finally{setPreparingMission(false)}
          }}>Remove prepared mission</button>
        </div>:!studio.missions.length&&<p className="studio-empty">Add an objective to start your mission.</p>}
      <p className="studio-hint">Select a step to edit it. For a destination, place a trigger volume and choose Add objective in the Inspector.</p>
      <div className="studio-objective-grid" ref={objectiveList}>
      {studio.missions.map((beat, i) => <details className="studio-record studio-mission-record" data-objective-id={beat.id} key={beat.id} open={openBeats[beat.id]===true}
        onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;if(open!==(openBeats[beat.id]===true))setOpenBeats(previous=>previous[beat.id]===open?previous:{...previous,[beat.id]:open});}}>
        <summary className="studio-beat-summary"><strong>{String(i + 1).padStart(2, '0')} · {beat.title || 'Untitled beat'}</strong><span>{objectiveTriggerLabel(beat)}</span>{beat.squadBriefing&&<small>{squadBriefingIssue(beat)?'Check briefing':'Briefing'}</small>}{beat.hudObjective&&<small>HUD</small>}{beat.soundCue&&<small>Radio</small>}{beat.cinematicCue&&<small>Scene</small>}
          {beat.checkpoint&&<small>{beat.waitForCheckpoint||checkpoints.required.has(i)?'Safe checkpoint':'Checkpoint'}</small>}
          {beat.escortFailure==='retryCheckpoint'&&<small>{checkpoints.fallback.has(i)?'Retry':'Needs checkpoint'}</small>}
          {beat.completeMission&&<small>{beat.nextLevel?'Next map':'Mission end'}</small>}</summary>
        {openBeats[beat.id]===true&&<div className="studio-beat-body">
        <div className="studio-beat-list-tools studio-beat-order">
          <button type="button" disabled={i === 0} title="Move objective earlier" aria-label={'Move objective '+(i+1)+' earlier'} onClick={()=>reorderObjective(i,-1)}><ArrowUp size={13}/>Earlier</button>
          <button type="button" disabled={i === studio.missions.length-1} title="Move objective later" aria-label={'Move objective '+(i+1)+' later'} onClick={()=>reorderObjective(i,1)}><ArrowDown size={13}/>Later</button>
        </div>
        <div className="studio-fields studio-beat-fields"><label>Title<input maxLength={120} value={beat.title} onChange={e => updateBeat(beat.id, { title: e.target.value })}/></label>
        <label>Objective scope<select aria-label={'Mission objective scope '+(i+1)} value={beat.squadNumber??0} onChange={event=>updateBeat(beat.id,{squadNumber:Number(event.target.value)||undefined,squadBriefing:Number(event.target.value)?beat.squadBriefing:undefined,resetOnDeployment:Number(event.target.value)?beat.resetOnDeployment:undefined,...(Number(event.target.value)&&beat.trigger==='forerunnerExtractionSettled'?{triggerRef:'extraction_activate'}:{})})}>
          <option value={0}>Shared mission</option>{Array.from({length:22},(_,index)=><option key={index} value={index+1} disabled={!forerunnerMission||!recoveredSource||beat.transportInsertion!=null||beat.earlyExtraction===true}>Forerunner squad {String(index+1).padStart(2,'0')}</option>)}
        </select>{beat.transportInsertion!=null&&<small>First-insertion signals are shared. Choose an area or terminal arrival, or let the mission spawn its escort, before using a numbered squad.</small>}</label>
        {!recoveredSource&&<small>Independent squads use reviewed CE609 working tags: build a base map, open its compiled source, then author numbered terminals and readiness gates in AI & scenario. Shared mission authoring remains available here.</small>}
        {beat.squadNumber!=null&&<div className="studio-wide">
          <label><input type="checkbox" checked={beat.squadBriefing===true}
            aria-label={'Use as squad briefing '+(i+1)}
            disabled={!beat.squadBriefing&&(!forerunnerMission||!recoveredSource||studio.missions.some(other=>other.squadNumber===beat.squadNumber&&other.squadBriefing))}
            onChange={event=>updateBeat(beat.id,{squadBriefing:event.target.checked?true:undefined})}/>
            Use this title and objective for the squad briefing</label>
          {beat.squadBriefing&&<SquadBriefingCheck beat={beat}/>}
          <p className="studio-hint">Choose one briefing per squad. Set up its terminal and readiness gate in AI &amp; scenario. End each squad route with settled extraction.</p>
          <label><input type="checkbox" checked={beat.allowSharedPresentation??false} onChange={event=>updateBeat(beat.id,{allowSharedPresentation:event.target.checked})}/>Allow shared native HUD and radio for this objective</label>
          <p className="studio-hint">All players can see shared HUD messages and hear radio calls. Keep cameras, checkpoints and level endings in the shared campaign. Use allied actors for rescues.</p>
        </div>}
        <details className="studio-wide"><summary>Objective waypoint{beat.guidance?' · '+((beat.guidance.object??beat.guidance.flag)||'choose target'):''}</summary>
          <label><input type="checkbox" aria-label={'Show objective waypoint '+(i+1)} checked={beat.guidance!=null} disabled={(!forerunnerMission||!recoveredSource)&&beat.guidance==null} onChange={event=>updateBeat(beat.id,{guidance:event.target.checked?{flag:nativeAreas?.scenarioFlags?.find(row=>/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(row.name))?.name??'',height:1}:undefined})}/>{beat.squadNumber==null?'Show a waypoint for this objective':'Show a personal waypoint for this squad'}</label>
          {beat.guidance&&<><label>Target type<select aria-label={'Waypoint target type '+(i+1)} value={beat.guidance.object!=null?'object':'flag'} onChange={event=>updateBeat(beat.id,{guidance:event.target.value==='object'?{object:nativeAreas?.guidanceObjects?.find(object=>/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(object.name))?.name??'',height:beat.guidance!.height}:{flag:nativeAreas?.scenarioFlags?.find(flag=>/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(flag.name))?.name??'',height:beat.guidance!.height}})}><option value="flag">Stable location flag</option><option value="object">Native moving object</option></select></label>
          {beat.guidance.object!=null?<label>Named native object<select aria-label={'Mission waypoint object '+(i+1)} value={beat.guidance.object} onChange={event=>updateBeat(beat.id,{guidance:{object:event.target.value,height:beat.guidance!.height}})}><option value="">Read source and choose a named object…</option>{beat.guidance.object&&!nativeAreas?.guidanceObjects?.some(object=>object.name===beat.guidance!.object)&&<option value={beat.guidance.object}>{beat.guidance.object} · missing source; read again</option>}{nativeAreas?.guidanceObjects?.map(object=><option key={object.class+':'+object.index} value={object.name}>{object.name} · {object.class} · {object.tagPath}</option>)}</select>{nativeAreas?.guidanceObjectIssue&&<small>{nativeAreas.guidanceObjectIssue}</small>}</label>:<label>Native location flag<select aria-label={'Mission waypoint flag '+(i+1)} value={beat.guidance.flag??''} onChange={event=>updateBeat(beat.id,{guidance:{...beat.guidance!,flag:event.target.value}})}><option value="">Read source and choose a native flag…</option>{beat.guidance.flag&&!nativeAreas?.scenarioFlags?.some(row=>row.name===beat.guidance!.flag)&&<option value={beat.guidance.flag??''}>{beat.guidance.flag} · missing source; read again</option>}{nativeAreas?.scenarioFlags?.map(row=><option key={row.index} value={row.name}>{row.name||'Unnamed flag'} · {row.position.join(', ')}</option>)}</select></label>}<NumberField label={'Waypoint height '+(i+1)} value={beat.guidance.height} min={-100} max={100} step={0.1} onCommit={height=>updateBeat(beat.id,{guidance:{...beat.guidance!,height}})}/></>}
          <small>Forerunner working source. Shared missions show the waypoint to current players. Numbered operations show it to their squad. Author a stable flag in AI & scenario → Objective location flags, accept/build, then Read native Black Echo source. Waypoints follow current participants and clear on objective transition or settlement; native HUD has four total marker slots per viewer. This does not isolate shared HUD/radio or prove game rendering. A stable location remains when another player takes an item. Moving targets need a unique native placement name; guidance waits for the actual object and clears/rebinds if it is replaced. This does not create or respawn the target. An item marker may vanish when someone picks it up.</small>
        </details>
        <label title={usedAsCondition(beat.id)?'Later objectives use this step. Remove those conditions before changing its trigger.':'Choose what completes this objective after it starts. Use matching native source names for volumes, encounters and controls.'}>Trigger<select aria-label={"Mission trigger "+(i+1)} value={beat.trigger} disabled={usedAsCondition(beat.id)} onChange={e => changeTrigger(beat,e.target.value as MissionBeat['trigger'])}>
          <option value="manual">Manually advanced</option><option value="triggerVolume">Trigger volume (needs scenario binding)</option>
          <option value="weaponOwned">Native weapon collected (actual ownership)</option><option value="forerunnerExtractionSettled" disabled={!forerunnerMission}>Forerunner extraction settled (engine callback)</option><option value="deviceActivated">Terminal activated (native control)</option><option value="encounterCleared">Encounter cleared (needs AI binding)</option><option value="escort">Survivor escort to area (native AI)</option><option value="timer">Timer (automatic delay)</option></select></label>
        {['encounterCleared','escort'].includes(beat.trigger)&&project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&!!project.quickForge.campaignEncounters?.length?
          <div><label>{beat.trigger==='escort'?'Group to escort':'Group to defeat'}
            <select aria-label={'Objective group '+(i+1)} value={beat.encounterName} onChange={event=>replaceGroup(beat.id,event.target.value)}>
              <option value="" disabled>Choose a group…</option>
              {beat.encounterName&&!project.quickForge.campaignEncounters.some(group=>group.name===beat.encounterName)&&
                <option value={beat.encounterName} disabled>{beat.encounterName} · current reference</option>}
              {project.quickForge.campaignEncounters.map(group=>
                <option key={group.name} value={group.name}>{group.name}{group.startActive?' · move from map start':''}</option>)}
            </select>
            </label>
            {project.quickForge.campaignEncounters.some(group=>group.name===beat.encounterName||group.name+'/source_squad'===beat.encounterName)&&
              <label><input type="checkbox" checked={beat.encounterName.endsWith('/source_squad')}
                onChange={event=>replaceGroup(beat.id,beat.encounterName.split('/')[0],event.target.checked)}/>Only the starting squad</label>}
            {beat.trigger==='encounterCleared'&&beat.squadNumber==null&&project.quickForge.campaignEncounters.some(group=>group.name===beat.encounterName&&!group.startActive)&&
              <button type="button" title="Add another fight with this group before the mission ends. Move the new objective to choose when reinforcements arrive." onClick={()=>clearObjective(beat.encounterName,undefined,beat.id)}>Add reinforcement wave</button>}
            {releasedCampaignGroup(project.quickForge,studio.missions,beat.id)&&<small>Switching groups leaves the previous group inactive.</small>}
            {project.quickForge.campaignEncounters.some(group=>group.name===beat.encounterName&&group.startActive)&&
              <button type="button" onClick={()=>replaceGroup(beat.id,beat.encounterName)}>Spawn at this step instead of map start</button>}
          </div>:
        <label title="Use the exact encounter name from the scenario.">{['encounterCleared','escort'].includes(beat.trigger)?'Encounter name':'Encounter name (optional)'}<input list={encounterChoices} maxLength={128} value={beat.encounterName} placeholder="scenario encounter reference" onChange={e => updateBeat(beat.id, { encounterName: e.target.value })}/></label>}<button className="studio-beat-remove" type="button" aria-label={`Remove beat ${i + 1}`} disabled={usedAsCondition(beat.id) || (removal?.id===beat.id && removal.missions===studio.missions)} title={usedAsCondition(beat.id)?'Remove dependent objective conditions first.':'Remove this mission beat'} onClick={() => removeObjective(i)}><Trash2 size={15}/></button></div>
        {removal?.id===beat.id && removal.missions===studio.missions &&
          <div role="group" aria-label={removal.replacement&&pendingGroup?"Choose when the group spawns":"Review mission script changes"} onKeyDown={event=>{
            if(event.key==='Escape'){event.stopPropagation();setRemoval(undefined);}
          }}>
            {removal.replacement&&beat.trigger==='manual'&&<p role="alert">Switch to <strong>{objectiveTriggerLabel(beat,removal.replacement)}</strong>? This removes the manual trigger <code>{manualCallback(beat,i+1)}</code>. Update scripts that call it before rebuilding. Later objectives keep their numbers.</p>}
            {!removal.replacement&&studio.missions.slice(i).some(row=>row.trigger==='manual')&&<>
            <p role="alert">Removing this objective changes the following script calls. Check any scripts outside this project separately.</p>
            <ul>{studio.missions.map((row,index)=>index>=i && row.trigger==='manual' &&
              <li key={row.id}>{row.title || 'Untitled beat'} · <code>{manualCallback(row,index+1)}</code>
                {index===i?' removed':<> → <code>{manualCallback(row,index)}</code></>}</li>)}</ul></>}
            {!!savedCalls?.users.length&&<div role="alert">Saved scripts using these objectives
              <ul>{savedCalls.users.map(row=><li key={row}>{row}</li>)}</ul>
              {savedCalls.updated?<label><input type="checkbox" checked={!!removal.updateCalls}
                onChange={event=>setRemoval({...removal,updateCalls:event.target.checked})}/>Update these calls to follow the same objectives</label>
                :<small>Review these calls in Logic &amp; Events before building. Spark will leave them unchanged.</small>}</div>}
            {!!savedCalls?.unchecked.length&&<p role="alert">Check these files manually. Spark could not read all calls in {savedCalls.unchecked.join(', ')}.</p>}
            {pendingGroup&&<p role="alert">{removal.replacement?'Changing this trigger leaves':'Removing this objective leaves'} {beat.encounterName.split('/')[0]} without an automatic spawn. Keep the group inactive or have it appear when the map starts.</p>}
            <div className="button-row">
              <button type="button" autoFocus onClick={()=>setRemoval(undefined)}>{removal.replacement?'Cancel change':'Cancel removal'}</button>
              {linkWarning&&<small role="alert">{linkWarning}</small>}
              <button type="button" disabled={!!linkWarning} onClick={()=>removeObjective(i)}>
                {removal.replacement?(pendingGroup?'Change and keep inactive':'Switch to '+objectiveTriggerLabel(beat,removal.replacement)):pendingGroup?'Remove and keep inactive':studio.missions.slice(i+1).some(row=>row.trigger==='manual')?'Remove and renumber':'Remove and delete callback'}
              </button>
              {pendingGroup&&<button type="button" disabled={!!linkWarning} onClick={()=>removeObjective(i,true)}>{removal.replacement?'Change and spawn at map start':'Remove and spawn at map start'}</button>}
            </div>
          </div>}
        {beat.trigger==='manual' && !beat.squadNumber && !recoveredSource && project.quickForge?.gameMode==='campaign' && (()=>{
          const event=objectiveEvent(project,manualCallback(beat,i+1));
          return event?<p>In Logic / Events, choose <strong>Complete objective {i+1} · {beat.title.trim()||'Untitled'}</strong> as a sequence step. An early signal counts when this objective starts. <button type="button" onClick={()=>{
              try{
                if(edit(disconnectObjectiveEvent(project,beat.id),'Disconnect objective from Logic / Events')!==false){
                  setRemoval(undefined);setError('');
                }
              }catch(problem){setError(problem instanceof Error?problem.message:String(problem));}
            }}>Disconnect from Logic / Events</button></p>
            :!project.quickForge?.logic?.handwrittenSources?.some(file=>file.content.startsWith(nativeMissionBinding))
              ?<p>Choose Prepare mission for native build to connect this objective to Logic / Events.</p>
              :<button type="button" disabled={preparingMission} onClick={()=>void linkObjective(beat.id)}>Connect to Logic / Events</button>;
        })()}
        {beat.trigger === 'manual' && <details className="subtle"><summary>Script callback</summary>Call <code>{manualCallback(beat,i+1)}</code> to complete this objective.</details>}
        {(beat.trigger==='triggerVolume'||beat.trigger==='escort'||(beat.trigger==='manual'&&beat.triggerRef!=null))&&<div className="studio-arrival-fields">
          <label>{beat.trigger==='manual'?'Reference area · authoring only':beat.trigger==='escort'?'Survivor destination volume':'Scenario trigger-volume identifier'}<input list={volumeChoices} maxLength={31} spellCheck={false} placeholder="gs_entry_volume" value={beat.triggerRef ?? ''} onChange={e => updateBeat(beat.id, {triggerRef:e.target.value})}/></label>
          {beat.trigger==='triggerVolume'&&<label>Arrival source<select aria-label={'Mission arrival source '+(i+1)} value={beat.areaRule??beat.transportInsertion??''} onChange={event=>{
            const choice=event.target.value;
            const hold=choice==='hold'||choice==='holdAll';
            updateBeat(beat.id,{areaRule:choice==='all'||choice==='leave'||hold?choice:undefined,
              timerSeconds:hold?(beat.timerSeconds||10):undefined,
              transportInsertion:choice==='pelican'||choice==='spirit'?choice:undefined});
          }}>
            <option value="">Any player in the area</option>
            <option value="all">All players together in the area</option>
            <option value="hold">Hold with at least one player</option>
            <option value="holdAll">Hold with all players together</option>
            <option value="leave">Someone enters, then everyone leaves</option><option value="pelican" disabled={!forerunnerMission||beat.squadNumber!=null}>First Pelican passenger insertion</option><option value="spirit" disabled={!forerunnerMission||beat.squadNumber!=null}>First Spirit passenger insertion</option>
          </select>{beat.areaRule==='leave'&&<small>Waits for at least one player to enter, then for the area to be empty while players are still present.</small>}{beat.transportInsertion&&<small>Use the transport’s field pad as the scenario volume. Build its passenger tracking first. After disembarkation, this shared objective requires a living former rider inside the grounded craft’s pad.</small>}</label>}
          {(beat.areaRule==='hold'||beat.areaRule==='holdAll')&&<label>Hold time (seconds)
            <NumberField label={'Area hold seconds '+(i+1)} min={1} max={600} value={beat.timerSeconds??10}
              step={1} onCommit={n=>updateBeat(beat.id,{timerSeconds:Math.round(n)})}/>
            <small>{beat.areaRule==='holdAll'?'Everyone must stay together. Leaving resets the timer.':'Players can take turns. An empty area resets the timer.'}</small>
          </label>}
          {onLevelEditor&&<button type="button" disabled={!canSelectMissionArea(beat.triggerRef??'')}
            title="Open this area in the Level Editor to see and adjust its bounds. Read scenario areas first for imported maps."
            onClick={()=>selectMissionArea(beat.triggerRef??'')}>Select objective area in Level Editor</button>}
        </div>}
        {beat.trigger==='weaponOwned'&&<>{project.quickForge?.gameMode==='campaign'&&!project.quickForge.native?(()=>{
          const choices=missionPickupChoices(project.quickForge);
          const missing=beat.weaponPath&&!choices.includes(beat.weaponPath);
          return <label>Weapon to collect<select aria-label={'Mission collection weapon '+(i+1)}
            value={beat.weaponPath??''} onChange={e=>updateBeat(beat.id,{weaponPath:e.target.value,createWeaponObject:undefined})}>
            <option value="">{choices.length?'Choose a placed weapon…':'Place a weapon in Level Editor first'}</option>
            {missing&&<option disabled value={beat.weaponPath!}>Unavailable · {beat.weaponPath}</option>}
            {choices.map(path=><option key={path} value={path}>{path.split('/').at(-1)} · {path}</option>)}
          </select></label>;
        })():<label>Technology weapon tag<input aria-label={'Mission collection weapon '+(i+1)} list={'mission-weapon-tags-'+i} maxLength={240} spellCheck={false} value={beat.weaponPath??''} placeholder="Choose a placed, included native weapon" onChange={e=>updateBeat(beat.id,{weaponPath:e.target.value,createWeaponObject:undefined})}/><datalist id={'mission-weapon-tags-'+i}>{[...new Set([...missionPickupChoices(project.quickForge),...(nativeAreas?.missionSource?.weapons??[]).filter(row=>!row.startingEquipment).map(row=>row.tagPath)])].map(path=><option key={path} value={path}/>)}</datalist></label>}<p className="studio-hint">Choose a weapon outside the starting loadout. The player or assigned squad must carry it to complete this step. Reaching the area alone doesn't count.</p></>}
        {beat.trigger==='weaponOwned'&&nativeAreas?.missionSource&&<label>Choose placed native technology<select aria-label={'Choose native technology weapon '+(i+1)} value={nativeAreas.missionSource.weapons.some(row=>row.tagPath===beat.weaponPath)?(beat.weaponPath??''):''} onChange={event=>updateBeat(beat.id,{weaponPath:event.target.value,createWeaponObject:undefined})}><option value="">Choose a placed weapon absent from all starting profiles…</option>{nativeAreas.missionSource.weapons.map(row=><option key={row.tagPath} value={row.tagPath} disabled={row.startingEquipment}>{row.tagPath} · {row.placements.length} placements{row.startingEquipment?' · granted at start':''}</option>)}</select><small>Read native scenario areas to refresh. These are source placements, not proof of actual spawning; compile/readback and gameplay remain separate.</small></label>}
        {beat.trigger==='weaponOwned'&&project.quickForge?.gameMode==='campaign'&&!project.quickForge.native&&(()=>{
          const spawn=missionPickupSpawn(project.quickForge,beat.weaponPath??'');
          const owner=spawn.name&&studio.missions.find(row=>row.id!==beat.id&&row.createWeaponObject===spawn.name);
          const stale=!!beat.createWeaponObject&&beat.createWeaponObject!==spawn.name;
          return <label>Weapon appears<select aria-label={'Weapon appears '+(i+1)} value={beat.createWeaponObject??''}
            onChange={e=>updateBeat(beat.id,{createWeaponObject:e.target.value||undefined})}>
            <option value="">{spawn.eventControlled?'When supplies are released':owner?'Scheduled by another objective':'At map start'}</option>
            {stale&&<option value={beat.createWeaponObject!} disabled>Placement changed · choose again</option>}
            <option value={spawn.name??'unavailable'} disabled={!spawn.name||!!owner}>When this objective starts</option>
          </select><small>{owner?`“${owner.title}” already creates this weapon. Only one objective can schedule it.`:spawn.issue??'The weapon appears where you placed it in Level Editor.'}</small></label>;
        })()}
        {beat.trigger==='weaponOwned'&&(!project.quickForge||project.quickForge.native)&&<label>Create technology when this objective starts<select aria-label={'Create native technology '+(i+1)} value={beat.createWeaponObject??''} onChange={event=>updateBeat(beat.id,{createWeaponObject:event.target.value||undefined})}>
          <option value="">Keep existing placement / scripts · no creation call</option>
          {beat.createWeaponObject&&!(nativeAreas?.missionSource?.weapons??[]).some(row=>row.tagPath===beat.weaponPath&&(row.objects??[]).some(object=>object.name===beat.createWeaponObject))&&<option value={beat.createWeaponObject}>{beat.createWeaponObject} · missing source binding; read source again</option>}
          {(nativeAreas?.missionSource?.weapons??[]).filter(row=>row.tagPath===beat.weaponPath).flatMap(row=>(row.objects??[]).filter(object=>object.name).map(object=><option key={object.index} value={object.name!} disabled={row.startingEquipment||!!object.createIssue||!object.notPlacedAutomatically}>{object.name} · {row.startingEquipment?'granted at start':object.createIssue??'requires script creation'}</option>))}
        </select><small>Read native scenario areas first. Creation uses the existing named weapon at its authored pose, only when this step runs; it does not destroy/recreate an existing object, bank loot or bypass inventory ownership. Review other source controllers before compiling. Native spawning/pickup needs gameplay verification.</small></label>}
        {beat.trigger==='forerunnerExtractionSettled'&&beat.squadNumber!=null&&<label className="studio-wide"><input type="checkbox" checked={beat.resetOnDeployment===true} onChange={event=>updateBeat(beat.id,{resetOnDeployment:event.target.checked||undefined})}/>Reset this squad’s objectives on confirmed deployment</label>}
        {beat.trigger==='forerunnerExtractionSettled'&&beat.squadNumber==null&&recoveredSource&&<label>Evacuation control<select aria-label={'Mission evacuation control '+(i+1)} value={beat.triggerRef??'extraction_activate'} onChange={event=>updateBeat(beat.id,{triggerRef:event.target.value})}>{missionExtractionFields.map(field=><option key={field.control} value={field.control}>{field.label} · {field.control}</option>)}</select></label>}
        {beat.trigger==='forerunnerExtractionSettled'&&beat.squadNumber==null&&<label className="studio-wide"><input type="checkbox" checked={beat.earlyExtraction===true} disabled={(!forerunnerMission||!recoveredSource)&&!beat.earlyExtraction} onChange={event=>updateBeat(beat.id,{earlyExtraction:event.target.checked||undefined})}/>Allow evacuation after field arrival</label>}
        {beat.trigger==='forerunnerExtractionSettled'&&<p className="studio-hint">{beat.squadNumber?("Forerunner squad "+beat.squadNumber+": the final objective arms only its readiness group and waits for forerunner_squad_"+String(beat.squadNumber).padStart(2,"0")+"_complete after living survivors return and gear settles. The engine owns extraction and inventory; no global control is changed."):"Forerunner only. Use Allow evacuation after field arrival to make later contracts optional. Start with an unconditional arrival volume and keep cinematics and checkpoints out of later beats. The engine wakes forerunner_extraction_complete after survivors return and gear settles."} Author extraction_deploy, extraction_return and valid hub starts. Place the selected evacuation control inside its matching field volume. Start it unpowered. No mandatory raid timer, loot award or automatic teleport is added. Legacy runtime exports are refused.</p>}
        {beat.trigger==='deviceActivated'&&<>
          <label>Native control terminal<select aria-label={'Mission terminal '+(i+1)} value={beat.triggerRef??''} onChange={event=>updateBeat(beat.id,{triggerRef:event.target.value})}>
            <option value="">Choose an authored or recovered native control</option>
            {beat.triggerRef&&!sourceControls().some(device=>device.nativeName===beat.triggerRef)&&!nativeControl(beat.triggerRef)&&<option value={beat.triggerRef}>{beat.triggerRef} · missing or ambiguous source binding</option>}
            {sourceControls().map(device=><option key={device.placementId} value={device.nativeName!}>{device.nativeName}</option>)}
            {[...new Set((nativeAreas?.scenarioDevices??[]).filter(device=>device.class==='ctrl'&&device.name&&!sourceControls().some(row=>row.nativeName===device.name)).map(device=>device.name))].filter(name=>!!nativeControl(name)).map(name=><option key={'native:'+name} value={name}>{name} · native source</option>)}
          </select></label>
          {onLevelEditor&&<button type="button" disabled={!canSelectMissionControl(beat.triggerRef??'')}
            onClick={()=>void selectMissionArea(beat.triggerRef??'',true)}>Select objective terminal in Level Editor</button>}
          <p className="studio-hint">Place and name a native control in Logic / Events, power it and start below half position. This step waits for inactive → activated.
            Already-active devices must return inactive first; Spark does not reset them. Scripts can also activate a control.
            {beat.squadNumber?(beat.triggerRef==="extraction_deploy"?"Scoped deployment waits for the native issued-participant query; the shared deployment switch does not advance this objective.":"Progress stays in this squad, but this control is shared. Author a separate control if activation must be independent."):"This is a shared native objective condition, not technology pickup, loot settlement or per-squad progress."}</p>
        </>}
        {beat.trigger === 'timer' && <label>Delay (seconds)<NumberField label="Mission beat delay seconds" min={1} max={600} value={beat.timerSeconds ?? 5} step={1} onCommit={n => updateBeat(beat.id,{timerSeconds:Math.round(n)})}/></label>}
        {(beat.trigger==='escort'||beat.trigger==='encounterCleared')&&<label>Encounter team<select aria-label={'Mission encounter team '+(i+1)} value={beat.encounterTeam??'legacy'} onChange={event=>updateBeat(beat.id,{encounterTeam:event.target.value==='legacy'?undefined:event.target.value as MissionBeat['encounterTeam']})}><option value="legacy">Existing behavior · {beat.trigger==='escort'&&!beat.squadNumber?'human rescue':'source team'}</option><option value="source">Preserve authored team</option><option value="human">Human / UNSC</option><option value="covenant">Covenant</option><option value="flood">Flood</option></select><small>Changes only this encounter while the script runs. Does not replace actors or alter global alliances. Choose compatible actors and player factions; actual allegiance and combat need gameplay testing.</small></label>}
        {beat.trigger==='escort'&&<>
          <label>Rescue troop source<select aria-label={'Rescue troop source '+(i+1)} value={beat.transportInsertion??'mission'} onChange={event=>updateBeat(beat.id,{transportInsertion:event.target.value==='mission'?undefined:event.target.value as MissionBeat['transportInsertion']})}><option value="mission">Mission spawns this group</option><option value="pelican" disabled={!forerunnerMission||beat.squadNumber!=null}>First Pelican insertion</option><option value="spirit" disabled={!forerunnerMission||beat.squadNumber!=null}>First Spirit insertion</option></select></label>
          {beat.transportInsertion&&<p className="studio-hint">Shared Forerunner campaign only. Build the matching generated transport module first with this exact group marked Disembark at first insertion. The reviewed source/controller retains spawn ownership and the controller manages boarding; this escort waits for first landing and the NPC disembark phase before following/rescue. Dead or missing troops fail the survivor minimum. It does not spawn a duplicate group. The first-delivery latch is shared, not a repeatable per-squad signal. Read mission source again after changing the transport.</p>}
          {!recoveredSource&&<label>Escort movement<select aria-label={'Escort movement '+(i+1)} value={beat.escortRoute?'patrol':'follow'}
            onChange={event=>{
              let route=1;
              while(studio.missions.some(row=>row.escortRoute?.toLowerCase()==='gs_walk_'+route))route++;
              updateBeat(beat.id,{escortRoute:event.target.value==='patrol'?'gs_walk_'+route:undefined});
            }}>
            <option value="follow">Follow players</option>
            <option value="patrol">Walk patrol points</option>
          </select><small>{beat.escortRoute?'Set points in Campaign AI encounters. Spark requests each point once, ignoring patrol waits and weights. End inside the rescue area. Movement on newly built maps is unverified.':
            'Following depends on squad movement settings. For a fixed route, choose patrol points.'}</small></label>}
          {recoveredSource&&<label>Escort command list<select aria-label={'Escort command list '+(i+1)} value={beat.escortRoute??''}
            disabled={!beat.escortRoute&&(readingNativeAreas||!escortCommandLists.length)}
            onChange={event=>updateBeat(beat.id,{escortRoute:event.target.value||undefined})}>
            <option value="">Follow players</option>
            {beat.escortRoute&&!escortCommandLists.some(list=>list.name===beat.escortRoute)&&<option value={beat.escortRoute}>{beat.escortRoute} · {nativeAreas?'unavailable in current source':'saved choice'}</option>}
            {escortCommandLists.map(list=><option key={list.index} value={list.name}>{list.name}</option>)}
          </select><small aria-live="polite">{routeHint(beat)}</small></label>}
          {recoveredSource&&beat.escortRoute&&nativeAreas&&escortRouteIssue(nativeAreas.escortRoutes,beat.escortRoute,beat.triggerRef)&&
            <button type="button" onClick={()=>openCampaignTool('flights')}>Edit escort route</button>}
          <NumberField label={'Minimum survivors '+(i+1)} min={1} max={32} step={1} value={beat.minimumSurvivors??1}
            onCommit={value=>updateBeat(beat.id,{minimumSurvivors:Math.round(value)})}/>
          <label className="checkbox-label"><input type="checkbox" checked={beat.escortRequiresPlayer===true}
            onChange={event=>updateBeat(beat.id,{escortRequiresPlayer:event.target.checked||undefined})}/>A player must reach the rescue area</label>
          <small>{beat.squadNumber?'Wait for a player from this squad to reach the destination with the survivors.':'Wait for a player to reach the destination with the survivors.'}</small>
          <label title="Retry restores the latest safe checkpoint for the whole party. Choose Continue to branch on the rescue result.">On rescue failure<select aria-label={'On rescue failure '+(i+1)} value={beat.escortFailure??'stop'}
            onChange={event=>updateBeat(beat.id,{escortFailure:event.target.value==='stop'?undefined:event.target.value as MissionBeat['escortFailure']})}>
            <option value="stop" disabled={studio.missions.some(row=>row.conditionResult?.beatId===beat.id)}>Stop this mission · world stays active</option><option value="continue">Continue to failure handling</option>
            <option value="retryCheckpoint" disabled={beat.escortFailure!=='retryCheckpoint'&&(beat.squadNumber!=null||studio.missions.some(row=>row.trigger==='forerunnerExtractionSettled'||row.conditionResult?.beatId===beat.id)||!studio.missions.slice(0,i).some(isCampaignRetryCheckpoint))}>Retry from last safe checkpoint</option>
          </select></label>
          {beat.escortFailure==='retryCheckpoint'&&retryTarget(i)}
          <p className="studio-hint">{beat.transportInsertion?'The transport controller releases the group after first insertion.':beat.squadNumber?'The mission creates the group using its selected or authored team.':'The mission creates the group using its selected team. The default assigns the human team and player-human allegiance.'}
            {' '}{beat.escortRoute?'Survivors take the selected route to the rally, then follow players.':beat.squadNumber?'Survivors follow a current squad participant.':'Survivors follow the closest players.'}
            All remaining survivors must reach the selected native volume, with at least this many alive. A player entering alone cannot complete rescue.
            Below the minimum, the mission shows failure. In squad scope, Stop holds the failed operation until no issued participants remain; it does not immediately respawn the same encounter. Use Continue and authored failure routes when survivors should continue toward extraction. By default it stops; Continue to failure handling records the result and advances without success cues/checkpoints. Use earlier rescue result conditions on later objectives. The world keeps running. Own this group's spawn in one beat only.
            Minimum must fit all authored native difficulty populations. Choose matching faction actors and playable AI navigation; pathfinding, co-op and gameplay remain separate tests.</p>
        </>}
        <label className="studio-wide">Objective / direction<textarea value={beat.objective} rows={2} maxLength={2048} onChange={e => updateBeat(beat.id, { objective: e.target.value })}/></label>
        <label className="checkbox-label"><input type="checkbox" checked={beat.conditionVolume!=null||beat.conditionResult!=null} disabled={beat.completeMission===true||usedForVisit(beat.id)}
          title={usedForVisit(beat.id)?'Later objectives remember area visits during this pickup. Remove those conditions before making it optional.':undefined}
          onChange={event=>updateBeat(beat.id,{conditionVolume:event.target.checked?'':undefined,conditionGroup:undefined,conditionVisitDuring:undefined,conditionOutside:undefined,conditionResult:undefined})}/>Optional step / branch · area or rescue result</label>
        {(beat.conditionVolume!=null||beat.conditionResult!=null)&&<label>Condition kind<select aria-label={'Mission condition source '+(i+1)} value={beat.conditionResult?(beat.conditionVolume!=null?'both':'result'):'area'}
          onChange={event=>{const mode=event.target.value;if(mode!=='area'){const source=earlierRescues(i).find(row=>row.id===beat.conditionResult?.beatId)??earlierRescues(i)[0];if(!source){setError('Configure an earlier survivor escort to continue on failure first.');return;}updateBeat(beat.id,{conditionResult:beat.conditionResult??{beatId:source.id,failed:false},conditionVolume:mode==='both'?(beat.conditionVolume??''):undefined,conditionGroup:mode==='both'?beat.conditionGroup:undefined,conditionVisitDuring:mode==='both'?beat.conditionVisitDuring:undefined,conditionOutside:mode==='both'?beat.conditionOutside:undefined});}
            else updateBeat(beat.id,{conditionResult:undefined,conditionVolume:beat.conditionVolume??''});}}>
          <option value="area">Named area decision</option><option value="result" disabled={!earlierRescues(i).length}>Earlier rescue result</option><option value="both" disabled={!earlierRescues(i).length}>Area and earlier rescue result</option>
        </select></label>}
        {beat.conditionResult&&<div>
          <label>Earlier rescue<select aria-label={'Mission rescue result '+(i+1)} value={beat.conditionResult.beatId}
            onChange={event=>updateBeat(beat.id,{conditionResult:{beatId:event.target.value,failed:beat.conditionResult!.failed}})}>
            {earlierRescues(i).map(source=><option key={source.id} value={source.id}>{source.title||'Untitled rescue'}</option>)}
          </select></label>
          <label>Run this step after<select aria-label={'Mission rescue outcome '+(i+1)} value={beat.conditionResult.failed?'failure':'success'}
            onChange={event=>updateBeat(beat.id,{conditionResult:{beatId:beat.conditionResult!.beatId,failed:event.target.value==='failure'}})}>
            <option value="success">Successful rescue</option><option value="failure">Failed rescue</option>
          </select></label>
          <small>The earlier rescue must continue on failure. This condition controls entry; this step’s Trigger still controls completion. When an area is also configured, both conditions must pass; an ineligible rescue route never samples the area decision. A skipped rescue has no result, so both paths skip. Failed rescues run no success cue or checkpoint; these routes do not grant loot or reset the world.</small>
        </div>}
        {beat.conditionVolume!=null&&<div><label>Optional step condition volume<input list={volumeChoices} maxLength={31} spellCheck={false}
          aria-label={'Optional condition '+(i+1)} value={beat.conditionVolume} onChange={event=>changeConditionVolume(beat,event.target.value)}/></label>
          {onLevelEditor&&<button type="button" disabled={!canSelectMissionArea(beat.conditionVolume??'')}
            onClick={()=>selectMissionArea(beat.conditionVolume??'')}>Select optional area in Level Editor</button>}
          <label>Decision<select aria-label={'Mission branch decision '+(i+1)} value={beat.conditionVisitDuring!=null?'pickup:'+beat.conditionVisitDuring:beat.conditionGroup==null?'independent':'group:'+beat.conditionGroup}
            onChange={event=>{const value=event.target.value,group=value==='new'?freshId():value.startsWith('group:')?value.slice(6):undefined;
              const shared=branchDecisions.find(([id])=>id===group)?.[1];updateBeat(beat.id,{conditionGroup:group,conditionVisitDuring:value.startsWith('pickup:')?value.slice(7):undefined,conditionVolume:shared?.volume??beat.conditionVolume});}}>
            <option value="independent">Check when this step begins</option><option value="new">New shared decision for this step</option>
            {missionCollectionSources(studio.missions,i).map(source=><option key={source.id} value={'pickup:'+source.id}>Remember visits during {source.title||'weapon collection'}</option>)}
            {branchDecisions.filter(([,group])=>(group.firstBeat.squadNumber??0)===(beat.squadNumber??0)).map(([id,group])=><option key={id} value={'group:'+id}>{group.firstBeat.title||'Untitled decision'} · {group.volume||'choose area'}</option>)}
          </select></label>
          <label>Run this step when<select aria-label={'Mission branch outcome '+(i+1)} value={beat.conditionOutside===true?'outside':'inside'}
            onChange={event=>updateBeat(beat.id,{conditionOutside:event.target.value==='outside'?true:undefined})}>
            <option value="inside">{beat.conditionVisitDuring!=null?'A player visited the area':'A player is inside the area'}</option><option value="outside">{beat.conditionVisitDuring!=null?'No players visited the area':'No players are inside the area'}</option>
          </select></label>
          <small>{beat.conditionVisitDuring!=null?'A visit counts from the beginning of the selected collection objective through pickup. Players can then leave the area. ':null}Skipped steps run no encounter, HUD, cue or checkpoint. A shared decision waits for a player, samples once at its first eligible member, then keeps that result for every member even after players move. Editing its area updates every member in one Undo action. {beat.squadNumber?"This decision belongs to the selected squad and resets for a new operation; it does not bank inventory.":"This is shared native scenario state; it does not bank loot or provide independent squad/replay state."}</small></div>}
        <details><summary>Radio / sound cue{beat.soundCue?(missionSoundImport(project,beat.soundCue)?' · included':' · source missing'):''}</summary>
          <label>Included native sound<select aria-label={'Mission sound '+(i+1)} value={beat.soundCue?.importId??''}
            onChange={event=>{const binding=project.nativeAssetImports?.find(binding=>binding.id===event.target.value&&binding.tagClass==='snd!');if(binding)selectMissionSound(beat,binding);else updateBeat(beat.id,{soundCue:undefined});}}>
            <option value="">No cue</option>
            {beat.soundCue&&!project.nativeAssetImports?.some(binding=>binding.id===beat.soundCue!.importId&&binding.tagClass==='snd!')&&<option value={beat.soundCue.importId}>Missing included sound · choose again</option>}
            {(project.nativeAssetImports??[]).filter(binding=>binding.tagClass==='snd!').map(binding=><option key={binding.id} value={binding.id}>{binding.tagPath}</option>)}
          </select></label>
          {!missionSoundUnavailable(project,sourceInspection)&&<>
            <button type="button" disabled={includingSound} aria-expanded={soundBrowser===beat.id}
              onClick={()=>{setSoundFailure(undefined);setSoundBrowser(soundBrowser===beat.id?undefined:beat.id);}}>Choose sound from another map</button>
            {soundFailure?.beat===beat.id&&<div role="alert"><Notice>{soundFailure.message}</Notice></div>}
            {soundBrowser===beat.id&&<MissionSoundSource key={project.id} busy={includingSound} include={sound=>void includeMissionSound(beat.id,false,sound)}/>}
          </>}
          <div className="studio-fields"><label>From Map sounds<select disabled={includingSound} aria-label={'Rehearsal sound '+(i+1)} value={cueSources[beat.id]??''}
            onChange={event=>setCueSources({...cueSources,[beat.id]:event.target.value})}>
            <option value="">Choose a saved one-shot</option>
            {(project.audioPreview?.emitters??[]).filter(emitter=>!emitter.loopingSource&&!emitter.customSound).map(emitter=><option key={emitter.id} value={emitter.id}>{emitter.name}</option>)}
          </select></label><button type="button" disabled={includingSound||!cueSources[beat.id]||!!missionSoundUnavailable(project,sourceInspection)}
            onClick={()=>void includeMissionSound(beat.id)}>Include sound for objective {i+1}</button></div>
          {!project.quickForge&&beat.soundCue&&!missionSoundImport(project,beat.soundCue)&&<div className="studio-fields studio-radio-source">
            <span>Saved native path: <code>{beat.soundCue.soundPath}</code></span>
            <button type="button" disabled={includingSound||!!missionSoundUnavailable(project,sourceInspection)}
              title="Find this exact native sound in the current campaign and verify its source before reconnecting. Timing and caption stay unchanged."
              onClick={()=>void includeMissionSound(beat.id,true)}>Reconnect saved native sound for objective {i+1}</button>
          </div>}
          {missionSoundUnavailable(project,sourceInspection)&&<Notice tone="info">{missionSoundUnavailable(project,sourceInspection)}</Notice>}
          <p className="studio-hint">Drag an owned native sound from Asset library into Level Editor → Map sounds first, or choose an already included sound.
            Recovered radio cues can Reconnect saved native sound when their exact path exists in this campaign. Otherwise choose the real source sound above. Inclusion keeps timing/caption and an immutable sound copy; Save, read native mission source, prepare/review and compile to stage it without replacing edited tags. Creator recordings need native sound tags; importing a WAV for rehearsal alone does not compile it.</p>
          {beat.soundCue&&<>
            <div className="studio-fields"><label>Play cue<select aria-label={'Cue timing '+(i+1)} value={beat.soundCue.phase}
              onChange={event=>updateBeat(beat.id,{soundCue:{...beat.soundCue!,stopWithScene:undefined,phase:event.target.value as 'start'|'complete'|'scene'}})}>
              <option value="start">When objective starts</option><option value="complete">After objective completes</option>
              <option value="scene" disabled={!beat.cinematicCue}>With first camera shot</option></select></label>
              {beat.soundCue.phase==='scene'&&(beat.cinematicCue?<><label><input type="checkbox" checked={beat.soundCue.stopWithScene??false}
                onChange={event=>updateBeat(beat.id,{soundCue:{...beat.soundCue!,stopWithScene:event.target.checked||undefined}})}/>Stop sound at scene end</label>
                <small>Delay applies to both. {beat.soundCue.stopWithScene?'Use a dedicated sound. Other copies of this sound may also stop.':'The mission waits for both to finish.'}</small></>:<small>Choose a camera scene or change the cue timing.</small>)}
              <NumberField label={'Radio gain '+(i+1)} value={beat.soundCue.gain} min={0} max={1} step={.05}
                onCommit={gain=>updateBeat(beat.id,{soundCue:{...beat.soundCue!,gain}})}/>
              <NumberField label={'Cue delay milliseconds '+(i+1)} value={beat.soundCue.delayMs} min={0} max={60000} step={100}
                onCommit={delayMs=>updateBeat(beat.id,{soundCue:{...beat.soundCue!,delayMs:Math.round(delayMs)}})}/>
            </div>
            <label>Radio caption · native HUD help text<input aria-label={'Radio caption '+(i+1)} maxLength={254} value={beat.soundCue.caption}
              onChange={event=>updateBeat(beat.id,{soundCue:{...beat.soundCue!,caption:event.target.value}})}/></label>
            <SoundAudition label={'Preview objective '+(i+1)+' sound'} volume={beat.soundCue.gain}
              enabled={!!missionSoundImport(project,beat.soundCue!)}
              tracks={async()=>{const binding=missionSoundImport(project,beat.soundCue!);
                if(!binding)throw Error('The source sound is missing.');return [{projectId:binding.sourceProjectId,sourceHash:binding.sourceSha256,tagId:binding.tagId}];}}/>
            <small>The shared native mission pauses for this unpositioned cue (up to ten minutes). The engine chooses the sound permutation and applies its original sound class.
              Captions use the HUD help channel, with no percent signs or control characters. Other scripts may replace that channel. Preview is a source audition; native playback and multiplayer delivery need game testing.</small>
          </>}
        </details>
        <details><summary>Camera scene</summary>
          <label className="checkbox-label"><input type="checkbox" checked={beat.cinematicCue!=null} disabled={!studio.shots.length&&beat.cinematicCue==null}
            onChange={event=>updateBeat(beat.id,event.target.checked?
              {cinematicCue:{firstShotId:studio.shots[0].id,lastShotId:studio.shots.at(-1)!.id,phase:'start'}}:
              {cinematicCue:undefined,...(beat.soundCue?.phase==='scene'?{soundCue:{...beat.soundCue,stopWithScene:undefined,phase:beat.cinematicCue!.phase}}:{})})}/>Play a camera scene for this objective</label>
          {!studio.shots.length&&<p>Add shots in Cinematic timeline first.</p>}
          <button type="button" onClick={()=>setPane('cinematic')}>Edit scene shots</button>
          {beat.cinematicCue&&<>
            <div className="studio-fields"><label>Scene timing<select aria-label={'Mission scene timing '+(i+1)} value={beat.cinematicCue.phase}
              onChange={event=>updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,phase:event.target.value as 'start'|'complete'}})}>
              <option value="start">Before objective starts</option><option value="complete">After objective succeeds</option></select></label>
              <label>First shot<select aria-label={'Mission first shot '+(i+1)} value={beat.cinematicCue.firstShotId}
                onChange={event=>{const first=studio.shots.findIndex(shot=>shot.id===event.target.value),last=studio.shots.findIndex(shot=>shot.id===beat.cinematicCue!.lastShotId);updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,firstShotId:event.target.value,...(first>last?{lastShotId:event.target.value}:{})}});}}>
                {studio.shots.map((shot,index)=><option key={shot.id} value={shot.id}>{index+1} · {shot.name||'Untitled shot'}</option>)}</select></label>
              <label>Last shot<select aria-label={'Mission last shot '+(i+1)} value={beat.cinematicCue.lastShotId}
                onChange={event=>{const last=studio.shots.findIndex(shot=>shot.id===event.target.value),first=studio.shots.findIndex(shot=>shot.id===beat.cinematicCue!.firstShotId);updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,lastShotId:event.target.value,...(last<first?{firstShotId:event.target.value}:{})}});}}>
                {studio.shots.map((shot,index)=><option key={shot.id} value={shot.id}>{index+1} · {shot.name||'Untitled shot'}</option>)}</select></label></div>
            <details><summary>Scene music · {beat.cinematicCue.music?.soundPath.split('/').at(-1)??'None'}</summary>
              <label>Backing track<select value={beat.cinematicCue.music?.importId??''} onChange={event=>{
                const binding=project.nativeAssetImports?.find(b=>b.tagClass==='snd!'&&b.id===event.target.value);
                const music=binding?{...missionSoundCueForImport(binding,beat.cinematicCue?.music,0.4),phase:'scene' as const,stopWithScene:true}:undefined;
                updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,music}});
              }}>
                <option value="">No music</option>
                {beat.cinematicCue.music&&!missionSoundImport(project,beat.cinematicCue.music)&&<option value={beat.cinematicCue.music.importId}>Missing track · choose again</option>}
                {(project.nativeAssetImports??[]).filter(b=>b.tagClass==='snd!').map(b=><option key={b.id} value={b.id} disabled={b.id===beat.soundCue?.importId}>{b.tagPath}</option>)}
              </select></label>
              {beat.cinematicCue.music&&<NumberField label="Music volume" value={beat.cinematicCue.music.gain} min={0} max={1} step={.05}
                onCommit={gain=>updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,music:{...beat.cinematicCue!.music!,gain}}})}/>}
              <small>Plays once from the first shot and stops at scene end. Use a dedicated sound separate from dialogue.</small>
              {!missionSoundUnavailable(project,sourceInspection)&&<>
                <button type="button" disabled={includingSound} aria-expanded={soundBrowser==='music:'+beat.id}
                  onClick={()=>{setSoundFailure(undefined);setSoundBrowser(soundBrowser==='music:'+beat.id?undefined:'music:'+beat.id);}}>Choose backing track from another map</button>
                {soundFailure?.beat==='music:'+beat.id&&<div role="alert"><Notice>{soundFailure.message}</Notice></div>}
                {soundBrowser==='music:'+beat.id&&<MissionSoundSource key={project.id} busy={includingSound} include={sound=>void includeMissionSound(beat.id,false,sound,true)}/>}
              </>}
            </details>
            {project.quickForge&&!project.quickForge.native&&<details><summary>Actor animation · {beat.cinematicCue.actor?.clip??'None'}</summary>
              <ScenePerformance groups={project.quickForge.campaignEncounters??[]} value={beat.cinematicCue.actor}
                change={actor=>updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,actor}})}/>
            </details>}
            <div className="button-row">
              <button type="button" onClick={()=>{
                try{
                  const effects=copySceneEffects(studio,beat.cinematicCue!);
                  setError('');
                  updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,effects}});
                }catch(problem){setError(problem instanceof Error?problem.message:String(problem));}
              }}>{beat.cinematicCue.effects?'Refresh':'Copy'} fades &amp; flashes from Machinima</button>
              {beat.cinematicCue.effects&&<button type="button" onClick={()=>updateBeat(beat.id,{cinematicCue:{...beat.cinematicCue!,effects:undefined}})}>Remove scene effects ({beat.cinematicCue.effects.length})</button>}
            </div>
            {beat.cinematicCue.effects&&<small>Copied for these shots only. Refresh after timeline edits. Add sound separately with a radio cue.</small>}
            <p className="studio-hint">{(()=>{try{const shots=missionCinematicShots(studio,beat);return shots.length+(shots.length===1?' shot · ':' shots · ')+shots.reduce((total,shot)=>total+shot.durationMs,0)/1000+' seconds.';}catch{return 'Select existing scene boundaries in timeline order.';}})()} A skipped objective plays no scene; a failed escort skips its success scene.
              Completion scenes play before the checkpoint or level ends.</p>
          </>}
          <p className="studio-hint">After editing shots, turn off in-game recording, prepare the mission again, save and rebuild. Subtitles are rehearsal notes. Script-only exports need matching camera points.</p>
        </details>
        <details className="studio-native-objective"><summary>Native objective &amp; completion</summary>
          <div className="studio-native-hud-fields"><label className="checkbox-label"><input type="checkbox" checked={beat.hudObjective===true}
            onChange={event=>updateBeat(beat.id,{hudObjective:event.target.checked?true:undefined,
              ...(event.target.checked&&beat.hudText==null?{hudText:beat.title}:{})})}/>{project.quickForge&&!project.quickForge.native?'Show native HUD objective while this beat is active':'Author native HUD objective text for this beat'}</label>
          {beat.hudObjective&&<label>HUD objective text<input aria-label={'HUD objective '+(i+1)} maxLength={254}
            value={beat.hudText??''} onChange={event=>updateBeat(beat.id,{hudText:event.target.value})}/></label>}</div>
          <details className="studio-native-notes"><summary>HUD setup &amp; native limitations</summary><p className="studio-hint">HUD text is separate from direction notes: 1–254 UTF-16 characters, no percent signs or control characters.
            {project.quickForge&&!project.quickForge.native?'The prepared native build creates a standard message tag; a script-only export does not include that tag.':'For recovered source, Save and use Runtime & Tools → Details → Edit or attach scenario HaloScript → Campaign objective HUD messages. Review HaloScript calls to these message names separately.'}</p><p className="studio-hint">The engine can refuse unsafe checkpoints. Completion follows the selected campaign configuration. Prepare again after changes; HUD display, checkpoint restoration and level progression need game verification.</p></details>
          {(beat.squadNumber==null||beat.doorAction)&&<div className="studio-fields">
            <label>Door or lift on completion<select aria-label={'Objective machine '+(i+1)} value={beat.doorAction?.name??''}
              onChange={event=>updateBeat(beat.id,{doorAction:event.target.value?{name:event.target.value,open:beat.doorAction?.open??true}:undefined})}>
              <option value="">Leave unchanged</option>
              {beat.doorAction&&!doors.some(row=>row.name===beat.doorAction!.name)&&<option value={beat.doorAction.name}>{beat.doorAction.name} · missing</option>}
              {doors.map((row,index)=><option key={index} disabled={!row.powered} value={row.name}>{row.name}{row.powered?'':' · power off'}</option>)}
            </select></label>
            {beat.doorAction&&<label>Move to<select aria-label={'Machine position '+(i+1)} value={beat.doorAction.open?'open':'closed'}
              onChange={event=>updateBeat(beat.id,{doorAction:{...beat.doorAction!,open:event.target.value==='open'}})}>
              <option value="open">Open / end position</option><option value="closed">Close / start position</option>
            </select></label>}
            {beat.doorAction&&<label className="checkbox-label" title="A blocked or unpowered machine can stop mission progress."><input type="checkbox"
              checked={!!beat.doorAction.wait} onChange={event=>updateBeat(beat.id,{doorAction:{...beat.doorAction!,wait:event.target.checked||undefined}})}/>Wait for movement before saving or continuing</label>}
            {!doors.length&&<small>{project.quickForge&&!project.quickForge.native?'Name and power a placed machine in Logic & Events.':'Read the scenario to find named machines.'}</small>}
          </div>}
          <div className="studio-native-completion"><label className="checkbox-label" title="For a later rescue retry, the next objective waits here until the party is safe and the checkpoint is saved."><input type="checkbox" checked={beat.checkpoint===true}
            disabled={beat.completeMission===true&&beat.checkpoint!==true}
            onChange={event=>updateBeat(beat.id,{checkpoint:event.target.checked?true:undefined,waitForCheckpoint:undefined})}/>Save a checkpoint after this objective</label>
          {beat.checkpoint && (checkpoints.required.has(i)
            ? <small>Rescue retries require a safe save before the next objective.</small>
            : <label className="checkbox-label" title="Combat can delay the next objective until the game can save safely."><input type="checkbox" checked={beat.waitForCheckpoint===true}
                onChange={event=>updateBeat(beat.id,{waitForCheckpoint:event.target.checked?true:undefined})}/>Wait for a safe save before continuing</label>)}
          <label className="checkbox-label" title="Only the final unconditional beat can request completion; disable its checkpoint and optional condition first.">
            <input type="checkbox" checked={beat.completeMission===true}
              disabled={beat.completeMission!==true&&(i+1!==studio.missions.length||beat.checkpoint===true||beat.conditionVolume!=null||beat.conditionResult!=null)}
              onChange={event=>updateBeat(beat.id,event.target.checked?{completeMission:true}:{completeMission:undefined,nextLevel:undefined})}/>Finish the mission after this objective
          </label>{beat.completeMission===true&&<><label>Campaign destination<select aria-label={'Campaign destination '+(i+1)} value={beat.nextLevel==null?'order':'named'} onChange={event=>updateBeat(beat.id,{nextLevel:event.target.value==='named'?'':undefined})}>
            <option value="order">Use campaign order</option><option value="named">Choose a Forerunner map</option>
          </select></label>{beat.nextLevel==null?<small>{campaignOrderHint}</small>:<CampaignDestination
            key={project.id} mapName={project.quickForge?.name} version={project.quickForge?.runtimeId==='mccSteam'||(!project.quickForge&&project.source?.cacheVersion===13)?13:609}
            label={'Next map '+(i+1)} value={beat.nextLevel} choose={nextLevel=>updateBeat(beat.id,{nextLevel})}/>}</>}</div>
        </details>
      </div>}
      </details>)}
      </div>
      </div></div>
    </section>}
    {pane === 'cinematic' && <section className="analysis-card">
      <div className="studio-heading"><div><h2><Camera size={18}/> Cinematic director</h2><p>Link shots to an objective in Mission director or play the timeline as your intro. Prepare the mission before building. The camera list includes position, angles and field of view. Subtitles are rehearsal notes.</p></div>
        <button className="primary" type="button" disabled={studio.shots.length >= 256} onClick={() => change({ ...studio,
          shots: [...studio.shots, { id: freshId(), name: `Shot ${studio.shots.length + 1}`, durationMs: 3000,
            cameraPosition: [0, -8, 3], lookAt: [0, 0, 1], fov: 60, subtitle: '' }] }, 'Add cinematic shot')}><Plus size={15}/> Add shot</button></div>
      <div className="analysis-actions">{onMachinima&&<button type="button" onClick={onMachinima} title="Edit the same saved shots in the visual Machinima workspace. Use Mission director to include these shots as a native intro; in-game recording takes remain separate."><Camera size={15}/>Edit cameras visually</button>}{native&&recoveredSource&&<button type="button" onClick={()=>openCampaignSource('cinematic')}>Use native cameras</button>}<button type="button" onClick={()=>exportScript('cinematic')}><Download size={15}/> Export cinematic .hsc</button><button type="button" onClick={()=>exportScript('cinematic',true)}>Export required camera points</button></div>
      {native&&recoveredSource&&studio.shots.length>0&&<div className="analysis-actions">
        <button type="button" disabled={readingNativeAreas||!project.builds.some(build=>build.status==='validated')}
          onClick={()=>void readNativeAreas()}>{readingNativeAreas?'Reading cameras…':'Read camera points'}</button>
        <small>{nativeAreas?.cameraEditIssue||(!project.builds.some(build=>build.status==='validated')?
          'Build or connect source to read its cameras.':scenarioCameras?.length?
          'Choose a point by name, then use its pose. Timing and objective links stay in place.':
          scenarioCameras?'No camera points found. Add one in Native source controls.':'Read your scenario to match these shots to existing cameras.')}</small>
        <datalist id={cameraChoices}>{scenarioCameras?.map(point=><option key={point.index} value={point.name}/>)}</datalist>
      </div>}
      {studio.shots.length === 0 && <p className="studio-empty">No camera shots yet. Create a timeline for your mission's intro or ending.</p>}
      {studio.shots.map((shot, i) => <div className="studio-record" key={shot.id}>
        <div className="studio-record-heading"><strong>{String(i + 1).padStart(2, '0')} · {shot.name || 'Untitled shot'}</strong><Pill>{(shot.durationMs / 1000).toFixed(1)}s</Pill>
          <button type="button" aria-label={`Remove shot ${i + 1}`} disabled={missionCameraUsers(studio,shot.id).length>0} title={missionCameraUsers(studio,shot.id).length?'Change this mission scene boundary in Mission director before deleting the shot.':undefined} onClick={() => change({ ...studio, shots: studio.shots.filter(s => s.id !== shot.id) }, 'Remove cinematic shot')}><Trash2 size={15}/></button></div>
        <div className="studio-fields"><label>Name<input maxLength={120} value={shot.name} onChange={e => updateShot(shot.id, { name: e.target.value })}/></label>
          <label>Duration (ms)<NumberField label="Duration" value={shot.durationMs} min={100} max={600000} step={100} onCommit={n => updateShot(shot.id, { durationMs: Math.round(n) })}/></label>
          <label>FOV (degrees)<NumberField label="FOV" value={shot.fov} min={10} max={140} onCommit={n => updateShot(shot.id, { fov: n })}/></label></div>
        <div className="studio-fields">
          <label>Roll (degrees)<NumberField label="Roll" min={-180} max={180} value={shot.roll??0} onCommit={roll=>updateShot(shot.id,{roll})}/></label>
          <label>Camera movement<select aria-label={'Camera movement '+(i+1)} value={shot.easing??'smooth'}
            onChange={event=>updateShot(shot.id,{easing:event.target.value as CameraShot['easing']})}>
            <option value="smooth">Smooth</option><option value="linear">Linear</option><option value="cut">Cut</option>
          </select></label>
        </div>
        <div className="studio-fields">
          <label>{recoveredSource?'Existing camera point':'Camera point name (optional)'}
            <input maxLength={31} spellCheck={false} list={recoveredSource?cameraChoices:undefined}
              placeholder={recoveredSource?'Choose or type a name':'gs_cs_'+String(i+1).padStart(3,'0')}
              value={shot.cameraMarker??''} onChange={e=>updateShot(shot.id,{cameraMarker:e.target.value})}/>
          </label>
          {native&&recoveredSource&&!!scenarioCameras?.length&&<button type="button" disabled={!shot.cameraMarker||readingNativeAreas}
            aria-label={'Use scenario camera pose for shot '+(i+1)} onClick={()=>useScenarioPose(shot.id)}>Use camera pose</button>}
        </div>
        <div className="studio-fields studio-camera"><VectorEditor title="Camera XYZ" value={shot.cameraPosition} onChange={v => updateShot(shot.id, {cameraPosition: v})}/>
          <VectorEditor title="Look at XYZ" value={shot.lookAt} onChange={v => updateShot(shot.id, {lookAt: v})}/></div>
        <label className="studio-wide">Subtitle / dialogue cue<textarea value={shot.subtitle} rows={2} maxLength={2048} onChange={e => updateShot(shot.id, {subtitle: e.target.value})}/></label>
      </div>)}
      {!!studio.shots.length&&<p className="studio-hint">Prepared scenes start on the first shot. Cut jumps immediately. Smooth and Linear use Halo’s own camera movement in game.</p>}
      <div className="studio-total">Timeline length: {(studio.shots.reduce((n, s) => n + s.durationMs, 0) / 1000).toFixed(1)} seconds · {studio.shots.length} shots</div>
    </section>}
    {pane === 'server' && <MultiplayerWorkbench key={project.id} studio={studio} forge={project.quickForge} onChange={change} notify={notify} onError={setError} onOpenRuntimes={onOpenRuntimes} />}
    {pane === 'mission' && project.firefight && <section className="analysis-card">
      <h2><Flag size={18}/> Firefight encounter script</h2>
      {project.quickForge?.gameMode==='campaign'?<p>Saved waves are separate from this campaign. Use the buttons below to export them on their own.</p>:
      <p>Use Game modes to edit waves and spawn zones. {scriptReview.scripts.some(script=>script.filename==='gs_firefight.hsc'&&script.activation==='(set gs_ff_start true)')?
        'Export uses the solo round controller. Choose Firefight startup in Export & compile setup to start the round automatically.':
        'The wave sequence needs matching encounters. Choose Firefight startup in Export & compile setup to run it when the level loads.'}</p>}
      <div className="analysis-actions"><button type="button" onClick={()=>{writeMapSession(project.id,'creator.modeSection','rules');setPane('modes');}}>Edit Firefight rules</button>
        <button type="button" onClick={()=>exportSourcePack('firefight')}><Download size={15}/> Export waves ZIP</button>
        <button type="button" onClick={()=>exportScript('firefight')}><Download size={15}/> Export waves .hsc</button><button type="button" onClick={()=>exportScript('firefight',true)}>Export encounter binding list</button></div>
    </section>}
    {pane === 'playtest' && <section className="analysis-card">
      <div className="studio-heading"><div><h2><ClipboardCheck size={18}/> Playtest lab</h2><p>Build your latest changes, run the map and record the result.</p></div>
        <div className="analysis-actions">
          <button type="button" onClick={onBuild}>Build &amp; playtest</button>
          <button type="button" onClick={onOpenRuntimes}>Connect a runtime</button>
          <button type="button" disabled={!project.quickForge || studio.playtests.length >= 500}
            title="Add 20 stock Halo 1 source/Tool/game/network test cases without changing any existing manual results or pretending they passed."
            onClick={seedStockModeTests}><ClipboardCheck size={15}/> Add starter checklist</button>
          <button type="button" className="primary" disabled={studio.playtests.length >= 500} onClick={() => addManualTest()}><Plus size={15}/> Add test</button>
        </div></div>
      {native&&soloProject&&(hasCeBuild||project.source?.cacheVersion===609||project.quickForge?.runtimeId==='haloCustomEdition'
        ? <RuntimeLiveRebuild key={project.id} project={project} runtimeId="openCe" compact onSave={onSave}/>
        : <p>Build a Custom Edition solo map to start a private Forerunner test here.</p>)}
      {studio.playtests.map((test, i) => <div className="studio-record" key={test.id}>
        <div className="studio-record-heading"><strong>{test.caseId} · {test.target || 'Unassigned target'}</strong><Pill tone={test.verdict === 'pass' ? 'green' : 'muted'}>{{notRun:'Not run',pass:'Passed',fail:'Failed',blocked:'Blocked'}[test.verdict]}</Pill>
          <button type="button" aria-label={`Remove test ${i + 1}`} onClick={() => change({ ...studio, playtests: studio.playtests.filter(p => p.id !== test.id) }, 'Remove manual playtest')}><Trash2 size={15}/></button></div>
        <div className="studio-fields"><label>Test ID<input maxLength={120} value={test.caseId} onChange={e => updatePlaytest(test.id, {caseId:e.target.value})}/></label>
          <label>Runtime / build<input placeholder="Which build did you test?" maxLength={120} value={test.target} onChange={e => updatePlaytest(test.id, {target:e.target.value})}/></label>
          <label>Manual outcome<select value={test.verdict} onChange={e => updatePlaytest(test.id, {verdict:e.target.value as PlaytestRecord['verdict']})}>
            <option value="notRun">Not run</option><option value="blocked">Blocked</option><option value="fail">Failed</option><option value="pass" disabled={!test.manuallyReported||!test.evidence.trim()||!test.target.trim()}>Passed (add build and evidence first)</option></select></label></div>
        <label className="studio-wide">Evidence / screenshot or log reference (required for PASS)
          <textarea rows={2} maxLength={2048} value={test.evidence} onChange={e => updatePlaytest(test.id, {evidence:e.target.value})}/></label>
        <label className="studio-wide">Reproduction, symptoms, rollback and notes
          <textarea rows={2} maxLength={4096} value={test.notes} onChange={e => updatePlaytest(test.id, {notes:e.target.value})}/></label>
        {test.verdict!=='notRun'&&<div className="analysis-actions">
          <button type="button" onClick={() => updatePlaytest(test.id, {performedAt: new Date().toISOString()})}>Stamp manual test date</button>
          {test.performedAt&&<time dateTime={test.performedAt}>{test.performedAt}</time>}
          <button type="button" disabled={studio.playtests.length>=500} onClick={()=>addManualTest(test)}
            title="Keep this result and start a clean record for the same test.">Test again</button>
        </div>}
        <small className="studio-hint">Changing the test ID or build resets the result. Editing evidence clears a pass.</small>
      </div>)}
    </section>}
    <p className="studio-foot"><ShieldCheck size={15}/> Creator Studio edits only this Guilty Spark project and exports user-reviewed drafts. No stock map, server or runtime modifications.</p>
  </div>;
}

type MissionReview=Awaited<ReturnType<typeof reviewEditableCampaign>>;
export function MissionImportReview({incoming,setIncoming,busy,prepare,draft}:{
  incoming:MissionReview;setIncoming:(next:MissionReview|undefined)=>void;
  busy:boolean;prepare:()=>void;draft:()=>void;
}){
  const project=incoming.original;
  const missing=incoming.matches.filter(row=>!row.target&&!row.choices.includes(row.source)).length+
    incoming.sounds.filter(row=>!row.target&&!row.resolved).length;
  return <section className="mission-import" aria-label="Review imported mission">
    <div className="mission-columns">
      <div className="mission-steps">
        {incoming.revision&&<label><input type="checkbox" disabled={busy} checked={incoming.confirmRevision}
          onChange={event=>setIncoming({...incoming,confirmRevision:event.target.checked})}/>
          Replace the matching objectives with this revision. Check the suggested map matches and launch settings first. Undo restores the previous version.</label>}
        <strong>{incoming.studio.missions.length} objectives · {incoming.shotCount} camera shots</strong>
        <ol>{incoming.studio.missions.map((beat,i)=>
          <li key={i}><strong>{beat.title}</strong>{beat.objective&&<p>{beat.objective}</p>}
            {incoming.revision&&<small>Current · {project.studio!.missions[i].title} · {project.studio!.missions[i].objective}</small>}</li>)}</ol>
      </div>
      <div className="mission-setup">
        <fieldset disabled={busy}>
          <legend>Launch settings</legend>
          <label>Mission start<select autoFocus value={incoming.activation} onChange={event=>setIncoming({...incoming,activation:event.target.value==='startup'?'startup':'manual'})}>
            <option value="startup">When the map loads</option><option value="manual">Wait for a script</option>
          </select></label>
          <small>Prepare to save launch settings with the map. Import a draft to finish matching later.</small>
        {!!incoming.cameraChanges.length&&<fieldset disabled={busy}>
          <legend>Changed camera shots · {incoming.cameraChanges.length}</legend>
          <small>Keep your shots or select replacements from the ZIP. Named takes keep their shot order.</small>
          {incoming.cameraChanges.map(({index,replace})=>{
            const current=project.studio!.shots[index],next=incoming.studio.shots[index];
            return <details key={next.id}>
              <summary>{index+1}. {current.name} · {replace?'Use ZIP':'Keep local'}</summary>
              {[current,next].map((shot,i)=><p key={i}>
                <strong>{i?'ZIP':'Current'} · {shot.name}</strong> · {shot.durationMs/1000}s · {shot.fov}° · {shot.easing??'linear'}<br/>
                Position {shot.cameraPosition.join(', ')} · Look at {shot.lookAt.join(', ')} · Roll {shot.roll??0}°
                {shot.cameraMarker&&<> · Marker {shot.cameraMarker}</>}{shot.subtitle&&<> · {shot.subtitle}</>}
              </p>)}
              <label><input type="checkbox" checked={replace} onChange={event=>setIncoming({...incoming,
                cameraChanges:incoming.cameraChanges.map(row=>row.index===index?{...row,replace:event.target.checked}:row)})}/>
                Replace shot {index+1} with {next.name} from ZIP</label>
            </details>;
          })}
        </fieldset>}
        {!!incoming.matches.length&&<fieldset><legend>Match to this map</legend>
          {incoming.matches.map(({kind,source,target,choices,scope,context},index)=><label key={(scope??'')+kind+source}>{context&&<strong>{context}</strong>}{kind} · {source}
            <select value={target} onChange={event=>setIncoming({...incoming,matches:incoming.matches.map((row,i)=>
              i===index?{...row,target:event.target.value}:row)})}>
              <option value="">{choices.includes(source)?'Keep name and settings':'Missing · match later'}</option>
              {choices.map(name=><option key={name} value={name}>{name}{kind==='Group'?' · spawn at objective':''}</option>)}
            </select>
          </label>)}
          {incoming.matches.some(row=>row.kind==='Weapon')&&<small>Choose a weapon placed in this map. Starting weapons cannot count as pickups. Add missing weapons in the Level Editor.</small>}
          {incoming.matches.some(row=>row.kind==='Group'&&row.target)&&<small>Selected groups will wait for their objective instead of spawning at map start.</small>}
        </fieldset>}
        {!!incoming.localCues.length&&<fieldset><legend>Recordings omitted from this update</legend>
          {incoming.localCues.map(({id,title,path,available,keep},index)=><label key={id}>
            <input type="checkbox" checked={keep} disabled={busy||!available}
              onChange={event=>setIncoming({...incoming,localCues:incoming.localCues.map((row,i)=>
                i===index?{...row,keep:event.target.checked}:row)})}/>
            {available?'Keep':'Unavailable'} · {title} · {path}
          </label>)}
          <small>Unchecked recordings will stop playing at these objectives. The sound files stay in your map.</small>
        </fieldset>}
        {!!incoming.sounds.length&&<fieldset><legend>Dialogue and sound cues</legend>
          {incoming.sounds.map(({id,title,source,target,resolved},index)=><label key={id}>
            {title} · {source}
            <select value={target} onChange={event=>setIncoming({...incoming,sounds:incoming.sounds.map((row,i)=>
              i===index?{...row,target:event.target.value}:row)})}>
              <option value="">{resolved?'Use recording from ZIP settings':'Missing · reconnect later'}</option>
              {project.nativeAssetImports?.filter(row=>row.tagClass==='snd!').map(row=>
                <option key={row.id} value={row.id}>{row.nativePath} · {row.sourceSha256.slice(0,8)}</option>)}
            </select>
          </label>)}
          <small>Choose a recording from this map. Captions, timing and volume come from the ZIP.</small>
        </fieldset>}
        {!!incoming.completionSequences.length&&<fieldset><legend>Objective sequences</legend>
          <small>Select sequences for Import and prepare. Local sequences stay unchanged unless you choose to replace them.</small>
          {incoming.completionSequences.map((row,index)=>{
            const revise=(patch:Partial<typeof row>)=>setIncoming({...incoming,completionSequences:incoming.completionSequences.map((entry,i)=>i===index?{...entry,...patch}:entry)});
            return <div key={index}>
              <label><input type="checkbox" disabled={busy} checked={row.include} onChange={e=>revise({include:e.target.checked})}/>
                {row.name} · {row.start==='timer'?'After '+row.seconds+' s':(row.start==='enter'?'Enter ':'Leave ')+row.area}</label>
              <small>{row.steps.map(step=>'delay' in step?'Wait '+step.delay+' s':'Complete '+incoming.studio.missions.find(beat=>beat.id===step.objective)?.title).join(' → ')}</small>
              {row.existing&&<div>
                <small>Local · {row.existing.sequence.name} · {row.existing.sequence.start==='timer'?'After '+row.existing.sequence.seconds+' s':(row.existing.sequence.start==='enter'?'Enter ':'Leave ')+row.existing.sequence.area} · {row.existing.sequence.steps.map(step=>'delay' in step?'Wait '+step.delay+' s':'Complete '+project.studio?.missions.find(beat=>beat.id===step.objective)?.title).join(' → ')}</small>
                {row.include&&<label><input type="checkbox" checked={row.replace} disabled={busy}
                  onChange={e=>revise({replace:e.target.checked})}/>Replace this local sequence with the ZIP version</label>}
              </div>}
              {row.include&&row.start!=='timer'&&<label>Local area<select value={row.target} disabled={busy} onChange={e=>revise({target:e.target.value})}>
                <option value="">Choose an area</option>
                {project.quickForge?.logic?.triggers.map(area=><option value={area.id} key={area.id}>{area.name} {area.nativeName}</option>)}
              </select></label>}
            </div>;
          })}
        </fieldset>}
        {incoming.scriptIssue&&<p role="alert">Custom files excluded. {incoming.scriptIssue}</p>}
        {incoming.scripts&&<details>
          <summary>Custom scripts · {incoming.scripts.added.length} new · {incoming.scripts.replacements.length} changed · {incoming.scripts.skipped.length} unchanged</summary>
          <CampaignScriptComparison review={incoming.scripts}/>
          {(!!incoming.scripts.added.length||!!incoming.scripts.replacements.length)&&<label><input type="checkbox" checked={incoming.includeScripts}
            onChange={event=>setIncoming({...incoming,includeScripts:event.target.checked})}/>
            {incoming.scripts.replacements.length?'Replace changed scripts and include new ones from the ZIP.':'Include reviewed scripts.'} They can run at startup and keep their original map references.</label>}
        </details>}
        </fieldset>
      </div>
    </div>
    <div className="analysis-actions" aria-label="Mission import actions">
      <span role="status">{busy?'Preparing mission…':missing?missing+' still to match':incoming.scripts?.replacements.length?
        incoming.includeScripts?'Replacing changed scripts':'Keeping local scripts · expand Custom scripts to compare':''}</span>
      <button type="button" className="primary" disabled={busy||(incoming.revision&&!incoming.confirmRevision)||incoming.completionSequences.some(row=>row.include&&row.existing&&!row.replace)} onClick={prepare}>Import and prepare</button>
      <button type="button" disabled={busy||incoming.completionSequences.some(row=>row.include)||(incoming.revision&&!incoming.confirmRevision)} onClick={draft}>Import draft</button>
      <button type="button" disabled={busy} onClick={()=>setIncoming(undefined)}>Cancel</button>
    </div>
  </section>;
}
