import {useWorkspaceFileActions} from './WorkspacePanels';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { RehearsalActorControl } from './MachinimaActor';
import {WorkspacePanel,useWorkspacePanelOpen} from './WorkspacePanels';
import {useWorkspaceActivity} from './WorkspaceActivity';
import { Camera, Clapperboard, Pause, Play, Plus, Square, Download, Upload, Video, StickyNote, Flag } from 'lucide-react';
import type { Bootstrap, MapInspection, MeshData, OpenProject, Project, Vec3 } from '../types';
import type { CameraShot, CameraTake, CreatorStudioDocument } from '../creatorStudio';
import { emptyCreatorStudio, validateCreatorStudio, missionCameraUsers, cameraTakeShots, engineCameraShots } from '../creatorStudio';
import { call, native } from '../api';
import { catalogAssets, placeAsset } from '../forge';
import type { ForgeMesh, ForgePlacement, QuickForgeDocument } from '../forge';
import { sourceSpartan } from '../sourceSpartan';
import AnimationStudio from './AnimationStudio';
import MachinimaCast from './MachinimaCast';
import {animationMapping} from '../animation';
import type {AnimationClip, AnimationPreview} from '../animation';
import {useMapState,readMapSession,writeMapSession} from '../mapSession';
import {
  DEFAULT_MACHINIMA,
  CAMERA_NOTE_BYTES,
  DIALOGUE_CUE_LIMIT,
  DIALOGUE_TEXT_BYTES,
  dialogueAt,
  validDialogueCues,
  type DialogueCue,
  type EffectCue,
  EFFECT_CUE_LIMIT,
  effectAt,
  validEffectCues,
  takeSounds,
  playTakeSounds,
  ACTOR_POSE_CUE_LIMIT, mergePerformance,
  ACTOR_ANIMATION_CUE_LIMIT,
  ACTOR_ANIMATION_CLIP_LIMIT,
  ACTOR_ANIMATION_TRANSFORM_LIMIT,
  type ActorAnimationCue,
  actorPoseAt,
  type ActorPoseCue,
  CAMERA_MARKER_LIMIT,
  CAMERA_MARKER_LABEL_BYTES,
  cameraMarkersInRange,
  validCameraMarker,
  type CameraTimelineMarker,
  aspectRatio,
  encodeCameraTake,
  parseCameraTake,
  poseShot,
  sampleCamera,
  shotListCsv,
  shotStart,
  takeDuration,
} from '../machinima';
import type { MachinimaSettings } from '../machinima';
import { prepareDirectorAudio } from '../directorAudio';
import type { DirectorAudio } from '../directorAudio';
import { captureFrame, recordViewport, VIEWPORT_RECORDING_LIMIT_MS } from '../machinimaCapture';
import {HREC_INPUT_LIMIT,hrecCameraShots,matchesRecordedMap,readHrecTake,trimHrecCameraTrack,type HrecTakeSource} from '../hrecTake';
import { downloadLocalText } from '../exportHelpers';
import { Notice, NumberField } from './ui';
import MachinimaRig from './MachinimaRig';
import RenderFeatures from './RenderFeatures';
import NativeCameraControls from './NativeCameraControls';
import type { DirectorBridge, DirectorTransport } from './MachinimaRig';
import type { ForgeSnapshot } from './ForgeViewport';
import '../machinima.css';
import '../forge.css';
const World = lazy(() => import('./World')),
  ForgeViewport = lazy(() => import('./ForgeViewport'));
interface Props {
  project: Project;
  inspection: MapInspection | null;
  assetMeshes: Record<string, MeshData>;
  data: Bootstrap;
  edit: (p: Project, description: string) => boolean | void;
  notify: (message: string) => void;
  onLive: () => void;
  onEditor: () => void;
  onDirector: (shots?: readonly CameraShot[]) => void;
  onBuild?:()=>void;
  onSave:()=>Promise<void>;
  onResourcesConnected:(open:OpenProject)=>Promise<void>;
}
export function SourceStage({
  projectId,
  document,
  sourceId,
  cinema,
  onError,
  animation,
  greenScreen=false,
  rehearsalActor,
}: {
  projectId:string;
  document: QuickForgeDocument;
  sourceId: string;
  cinema: { locked: boolean; rig: React.ReactNode;externalAuthority?:boolean };
  onError: (m: string) => void;
  animation:AnimationPreview|null;
  greenScreen?:boolean;
  rehearsalActor?: MutableRefObject<RehearsalActorControl | null>;
}) {
  const [snapshot, setSnapshot] = useState<ForgeSnapshot | null>(null),
    [spawn, setSpawn] = useState<ForgePlacement | undefined>(),
    [error, setError] = useState(''),
    [sourceError,setSourceError] = useState('');
  const drop = useRef<((x: number, y: number) => Vec3 | null) | null>(null);
  useEffect(() => {
    let alive = true;
    setSnapshot(null);
    void call<ForgeMesh>('quickforge_preview', { document })
      .then((mesh) => {
        if (alive) {
          setSnapshot({ mesh, document });
          setError('');
        }
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [document]);
  useEffect(() => {
    let alive = true;
    setSpawn(undefined);
    setSourceError('');
    if (sourceId)
      void call<OpenProject>('open_project', { id: sourceId })
        .then((open) => {
          const biped = sourceSpartan(open.inspection),
            asset = biped && catalogAssets(open).find((a) => a.tagId === biped.id);
          if (alive && asset) setSpawn({ ...placeAsset(asset, [0, 0, 0]), id: 'director-spartan' });
        })
        .catch((e) => {
          if (alive) setSourceError(String(e));
        });
    return () => {
      alive = false;
    };
  }, [sourceId]);
  return (
    <>
      <ForgeViewport
        sessionId={projectId}
        document={document}
        snapshot={snapshot}
        selected={[]}
        onSelect={() => {}}
        onTransform={() => {}}
        mode="translate"
        snap={0}
        grid={false}
        wireframe={false}
        cutaway
        walkCollision
        cameraMode="machinima"
        frame={0}
        errors={new Set()}
        dropPoint={drop}
        ghost={null}
        zones={[]}
        selectedZone={null}
        onZoneSelect={() => {}}
        onZoneMove={() => {}}
        onError={onError}
        spawnModelSource={spawn}
        actorAnimation={animation}
        rehearsalActor={rehearsalActor}
        cameraLocked={cinema.locked}
        externalCameraAuthority={cinema.externalAuthority}
        cinema
        greenScreen={greenScreen}
        viewportChildren={cinema.rig}
      />
      {(error||sourceError)&&<div className="director-stage-error" role="alert">
        {error&&<p>{error}</p>}
        {sourceError&&<><p>Actor preview unavailable. Choose another preserved map or clear the actor source in Camera keys.</p><details><summary>Details</summary>{sourceError}</details></>}
      </div>}
    </>
  );
}
export default function MachinimaWorkspace({
  project,
  inspection,
  assetMeshes,
  data,
  edit,
  notify,
  onLive,
  onEditor,
  onDirector,
  onBuild,
  onSave,
  onResourcesConnected,
}: Props) {
  const {active}=useWorkspaceActivity();
  const cameraKeysOpen = useWorkspacePanelOpen('director-keys');
  const cameraKeys = useRef<HTMLElement>(null);
  const [revealAnimation, setRevealAnimation] = useMapState(project.id, 'animation.reveal', false);
  useEffect(() => {
    if (!active || !revealAnimation) return;
    const frame = requestAnimationFrame(() => {
      if (!cameraKeysOpen) {
        window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer', {detail:{id:'director-keys'}}));
        return;
      }
      const animation = cameraKeys.current?.querySelector<HTMLDetailsElement>('details.animation-studio');
      const heading = animation?.querySelector<HTMLElement>('summary');
      if (!animation || !heading) return;
      animation.open = true;
      heading.scrollIntoView({block:'nearest'});
      heading.focus({preventScroll:true});
      setRevealAnimation(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, cameraKeysOpen, revealAnimation, setRevealAnimation]);
  const studio = project.studio ?? emptyCreatorStudio(),
    shots = studio.shots,
    settings = studio.machinima ?? DEFAULT_MACHINIMA;
  const [selected, setSelected] = useMapState(project.id,'director.selection',shots[0]?.id ?? ''),
    [transport, setTransport] = useState<DirectorTransport>({
      time: readMapSession<number>(project.id,'director.time',0),
      playing: false,
      preview: false,
      seek: 0,
    }),
    [time, setTime] = useState(readMapSession<number>(project.id,'director.time',0)),
    [message, setMessage] = useState(''),
    [recording, setRecording] = useState(false),
    [captureReady, setCaptureReady] = useState(false);
  const [actorReady, setActorReady] = useState(false);
  const [selectedCueTime, setSelectedCueTime] = useState<number | null>(null);
  const rehearsalActor = useRef<RehearsalActorControl | null>(null);
  const [includeMapAudio, setIncludeMapAudio] = useState(false);
  const [preparingTake, setPreparingTake] = useState(false);
  const takePreparation = useRef<AbortController | null>(null);
  const audioRehearsal = useRef<AbortController | null>(null);
  const playCues = useRef<ReturnType<typeof playTakeSounds> | null>(null);
  const [takeCapture, setTakeCapture] = useState<{ shots: CameraShot[]; settings: MachinimaSettings; cues: ActorPoseCue[]; animationCues: ActorAnimationCue[]; dialogue: DialogueCue[]; effects: EffectCue[]; rangeStart: number; audio?: DirectorAudio } | null>(null);
  const waitingForTakeFrame = useRef(false);
  const bridge = useRef<DirectorBridge>({ pose: null, canvas: null }),
    stopRecording = useRef<(() => void) | null>(null),
    takeInput = useRef<HTMLInputElement>(null),
    replayInput=useRef<HTMLInputElement>(null), replayEpoch=useRef(0),
    mounted = useRef(true);
  const [animation,setAnimation]=useState<AnimationPreview|null>(null);
  const [checkingTake,setCheckingTake]=useState(false);
  const [replay,setReplay]=useState<HrecTakeSource|null>(null),[replayTrack,setReplayTrack]=useState(0),[replayName,setReplayName]=useState('');
  const [replayRange,setReplayRange]=useState<[string,string]>(['','']);
  const [nativeResolution,setNativeResolution]=useState('desktop'),[launching,setLaunching]=useState(false);
  const actorSources=data.entries.filter(entry=>typeof entry.version==='number'&&entry.version>0);
  const [sourceId, setSourceId] = useMapState(project.id,'director.source',
    project.quickForge?.placements[0]?.sourceProjectId ??
      actorSources[0]?.id ??
      '',
  );
  const [takeId, setTakeId] = useMapState(project.id, 'director.take', '');
  const [markerId, setMarkerId] = useState('');
  const [dialogueId, setDialogueId] = useState('');
  const [effectId, setEffectId] = useState('');
  const takes = studio.cameraTakes ?? [];
  const take = takes.find(row => row.id === takeId);
  const playShots = takeCapture?.shots ?? (take ? cameraTakeShots(shots, take) : shots);
  const notes = new Map(Object.entries(studio.cameraNotes ?? {}));
  const duration = takeDuration(playShots);
  const fullDuration = takeDuration(shots);
  const rangeStart = take ? shotStart(shots, shots.findIndex(key => key.id === take.firstShotId)) : 0;
  const markers = [...(studio.cameraMarkers ?? [])].sort((first, second) => first.atMs - second.atMs);
  const visibleMarkers = cameraMarkersInRange(markers, rangeStart, duration);
  const currentMarker = markers.find(marker => marker.id === markerId) ?? markers[0];
  const dialogue = takeCapture?.dialogue ?? studio.dialogueCues ?? [];
  const selectedDialogue = dialogue.find(cue => cue.id === dialogueId);
  const projectTime = (takeCapture?.rangeStart ?? rangeStart) + time;
  const currentDialogue = dialogueAt(dialogue, projectTime);
  const effects = takeCapture?.effects ?? studio.effectCues ?? [];
  const currentEffect = effectAt(effects, projectTime);
  const selectedEffect = effects.find(cue => cue.id === effectId);
  const availableSounds = (project.audioPreview?.emitters ?? []).filter(emitter => emitter.enabled);
  const [selectedAnimationAsset, setSelectedAnimationAsset] = useState('');
  const [selectedAnimationTime, setSelectedAnimationTime] = useState<number | null>(null);
  const [loadedAnimations, setLoadedAnimations] = useState<{key:string; clips:Map<string, AnimationClip>; error?:string} | null>(null);
  const sceneFrameTime = useRef<number | null>(null);
  const animationAssets = (project.animations ?? []).filter(asset => asset.kind === 'clip');
  const selectedClip = animationAssets.find(asset => asset.id === selectedAnimationAsset) ?? animationAssets[0];
  const animationCues = takeCapture?.animationCues ?? studio.actorAnimationCues ?? [];
  const animationCue = animationCues.find(cue => cue.atMs === selectedAnimationTime) ?? animationCues[0];
  const cueClipIds = [...new Set(animationCues.map(cue => cue.assetId))].sort().join(',');
  const animationKey = project.id + ':' + cueClipIds + ':' + animationAssets
    .filter(asset => cueClipIds.split(',').includes(asset.id)).map(asset => asset.dataSha256).join(',');
  const matchingAnimations = loadedAnimations?.key === animationKey ? loadedAnimations : null;
  const needsCueClips = !project.quickForge && animationCues.length > 0;
  const animationUnavailable = needsCueClips && (!matchingAnimations || !!matchingAnimations.error);
  const actorCues = takeCapture?.cues ?? studio.actorPoseCues ?? [];
  const actorCue = actorCues.find(cue => cue.atMs === selectedCueTime) ?? actorCues[0];
  const shot = shots.find(s => s.id === selected);
  const playing = transport.playing;
  const engine = studio.engineMachinima;
  const boundary = shot && takes.some(row => row.firstShotId === shot.id || row.lastShotId === shot.id);
  const missionUsers = shot ? missionCameraUsers(studio, shot.id) : [];
  useWorkspaceFileActions('director:'+project.id,[
    {id:'export-take',label:'Export camera take…',run:()=>downloadLocalText('spark-camera-take.json',encodeCameraTake(playShots,settings,notes,visibleMarkers),'application/json')},
    {id:'import-take',label:'Import camera take…',disabled:playing||recording,run:()=>takeInput.current?.click()},
    {id:'import-hrec',label:'Import Forerunner recording…',disabled:playing||recording||!inspection,run:()=>replayInput.current?.click()},
    {id:'export-shots',label:'Export shot list CSV…',run:()=>downloadLocalText('spark-shot-list.csv',shotListCsv(shots, notes),'text/csv')},
  ]);
  useEffect(() => {
    if (!cueClipIds || project.quickForge) return;
    let current = true;
    const loadClips = async () => {
      const ids = cueClipIds.split(',');
      const assets = ids.map(id => project.animations?.find(asset => asset.id === id && asset.kind === 'clip'));
      if (assets.some(asset => !asset)) throw Error('An animation cue references a missing clip.');
      if (assets.reduce((sum, asset) => sum + (asset?.frameCount ?? 0) * (asset?.nodeNames.length ?? 0) * 8, 0) > ACTOR_ANIMATION_TRANSFORM_LIMIT) {
        throw Error('The scheduled clips exceed the rehearsal animation memory limit.');
      }
      const biped = sourceSpartan(inspection);
      if (!biped || !project.source) throw Error('This map has no supported Director biped.');
      const { mesh } = await call<{mesh:MeshData}>('preview_owned_object_model', {
        projectId: project.id, tagId: biped.id, sourceSha256: project.source.sha256,
      });
      if (!mesh.rig) throw Error('The Director biped has no verified rig.');
      const clips = new Map<string, AnimationClip>();
      for (const asset of assets) {
        if (!asset || !current) return;
        const clip = await call<AnimationClip>('preview_animation_clip', {projectId: project.id, asset});
        animationMapping(clip, mesh.rig);
        clips.set(asset.id, clip);
      }
      if (current) setLoadedAnimations({key:animationKey, clips});
    };
    void loadClips().catch(error => {
      if (current) setLoadedAnimations({key:animationKey, clips:new Map(), error:String(error)});
    });
    return () => { current = false; };
  }, [animationKey, cueClipIds, project.id, project.animations, project.source, project.quickForge, inspection]);
  useEffect(()=>{replayEpoch.current++;setReplay(null);setCheckingTake(false);return ()=>{replayEpoch.current++;};},[project.id,inspection?.sha256]);
  const rememberedTime=useRef(time);rememberedTime.current=time;useEffect(()=>()=>writeMapSession(project.id,'director.time',rememberedTime.current),[project.id]);
  useEffect(() => {
    mounted.current = true;
    return()=>{mounted.current=false;waitingForTakeFrame.current=false;stopCueRehearsal();cancelTakePreparation();stopRecording.current?.();};
  },[]);
  useEffect(() => {
    if (!active) {
      waitingForTakeFrame.current = false;
      stopCueRehearsal();
      cancelTakePreparation();
      setTakeCapture(null);
      return;
    }
    const timer = setInterval(() => {
      setCaptureReady(!!bridge.current.canvas);
      setActorReady(!!rehearsalActor.current?.readPose());
    }, 300);
    return () => {
      clearInterval(timer);
      rehearsalActor.current?.applyPose(null);
      stopRecording.current?.();
    };
  }, [active]);
  useEffect(() => {
    if (!shots.some((s) => s.id === selected)) setSelected(shots[0]?.id ?? '');
  }, [shots, selected]);
  useEffect(() => {
    if (!takeId || take) return;
    setTakeId('');
    setTime(0);
    setTransport(t => ({...t, time: 0, playing: false, preview: false, seek: t.seek + 1}));
  }, [takeId, take, setTakeId]);
  function save(
    next: CameraShot[],
    description: string,
    preferences: MachinimaSettings = settings,
    changes: Partial<Pick<CreatorStudioDocument, 'cameraTakes' | 'engineMachinima' | 'cameraNotes' | 'cameraMarkers' | 'actorPoseCues' | 'actorAnimationCues' | 'dialogueCues' | 'effectCues'>> = {},
  ) {
    const entries = Object.entries(changes.cameraNotes ?? studio.cameraNotes ?? {});
    const retainedNotes = entries.filter(([id, note]) => note && next.some(shot => shot.id === id));
    const cameraNotes = retainedNotes.length ? Object.fromEntries(retainedNotes) : undefined;
    const updated={...studio,...changes,shots:next,cameraNotes,machinima:{...preferences}},problems=validateCreatorStudio(updated);
    if(problems.length){setMessage(problems.join('; '));return false;}
    if (edit({ ...project, studio: updated }, description) === false) return false;
    setMessage('');
    return true;
  }
  function preference<K extends keyof MachinimaSettings>(key: K, value: MachinimaSettings[K]) {
    save(shots, 'Change director ' + key, { ...settings, [key]: value });
  }
  function patchShot(patch: Partial<CameraShot>) {
    if (shot)
      save(
        shots.map((s) => (s.id === shot.id ? { ...s, ...patch } : s)),
        'Edit camera keyframe',
      );
  }
  function seek(value: number, preview = true, length = duration) {
    if (takeCapture || preparingTake) return;
    stopCueRehearsal();
    const next = Math.max(0, Math.min(length, value));
    setTime(next);
    setTransport((t) => ({ ...t, time: next, playing: false, preview, seek: t.seek + 1 }));
  }
  function addMarker() {
    const marker = {
      id: crypto.randomUUID(),
      label: 'Marker ' + (markers.length + 1),
      atMs: rangeStart + Math.max(0, Math.min(duration, Math.round(time))),
    };
    if (save(shots, 'Add timeline marker', settings, { cameraMarkers: [...markers, marker] })) {
      setMarkerId(marker.id);
    }
  }
  function editMarker(marker: CameraTimelineMarker, patch: Partial<Pick<CameraTimelineMarker, 'label' | 'atMs'>>) {
    save(shots, 'Edit timeline marker', settings, {
      cameraMarkers: markers.map(row => row.id === marker.id ? { ...row, ...patch } : row),
    });
  }
  function jumpToTime(atMs: number) {
    if (atMs < rangeStart || atMs > rangeStart + duration) {
      chooseTake('');
      seek(atMs, true, fullDuration);
    } else {
      seek(atMs - rangeStart);
    }
  }
  function jumpToMarker(marker: CameraTimelineMarker) {
    setMarkerId(marker.id);
    jumpToTime(marker.atMs);
  }
  const actorCueTime = rangeStart + Math.max(0, Math.min(duration, Math.round(time)));
  const canSaveActorCue = actorReady && duration > 0 && !transport.preview && !playing && !recording && !takeCapture
    && (actorCues.length < ACTOR_POSE_CUE_LIMIT || actorCues.some(cue => cue.atMs === actorCueTime));
  const [performanceDraft,setPerformanceDraft]=useState<{
    projectId:string; start:number; end:number; capacity:number; actor:RehearsalActorControl;
    samples:ActorPoseCue[]; running:boolean;
  }|null>(null);
  const nextPose=actorCues.find(c=>c.atMs>=actorCueTime);
  const endOfPerformance=Math.min(rangeStart+duration,(nextPose?.atMs??Infinity)-1);
  function beginPerformance(){
    const actor=rehearsalActor.current,first=actor?.readPose();
    if(!actor||!first||!canSaveActorCue||actorCueTime>=endOfPerformance)return;
    setPerformanceDraft({projectId:project.id,start:actorCueTime,end:endOfPerformance,
      capacity:ACTOR_POSE_CUE_LIMIT-actorCues.length,actor,samples:[{...first,atMs:actorCueTime}],running:true});
  }
  useEffect(()=>{
    const draft=performanceDraft;
    if(!draft)return;
    if(draft.projectId!==project.id){setPerformanceDraft(null);return;}
    if(!draft.running)return;
    const finish=()=>setPerformanceDraft(current=>current===draft?{...draft,running:false}:current);
    if(!active||playing||recording||transport.preview||takeCapture||draft.capacity<=1){finish();return;}
    const started=performance.now();
    const timer=setInterval(()=>{
      if(draft.actor!==rehearsalActor.current){finish();return;}
      const atMs=Math.min(draft.end,draft.start+Math.round(performance.now()-started));
      const pose=draft.actor.readPose();
      if(pose&&atMs>draft.samples[draft.samples.length-1].atMs)
        draft.samples.push({...pose,atMs});
      if(atMs===draft.end||draft.samples.length>=draft.capacity)finish();
    },100);
    return ()=>clearInterval(timer);
  },[performanceDraft,project.id,active,playing,recording,transport.preview,takeCapture]);
  function keepPerformance(){
    if(!performanceDraft||performanceDraft.running||performanceDraft.projectId!==project.id)return;
    try{
      const samples=performanceDraft.samples;
      if(samples[samples.length-1].atMs>fullDuration)throw Error('Restore the original timeline length before keeping this performance.');
      if(save(shots,'Record actor performance',settings,{actorPoseCues:mergePerformance(actorCues,samples)})){
        setSelectedCueTime(samples[0].atMs);setPerformanceDraft(null);
      }
    }catch(error){setMessage(String(error));}
  }
  function saveActorCue() {
    const pose = rehearsalActor.current?.readPose();
    if (!canSaveActorCue || !pose) return;
    const next = [...actorCues.filter(cue => cue.atMs !== actorCueTime), { atMs: actorCueTime, ...pose }]
      .sort((first, second) => first.atMs - second.atMs);
    if (save(shots, 'Save actor pose cue', settings, { actorPoseCues: next })) {
      setSelectedCueTime(actorCueTime);
    }
  }
  function saveDialogue(form: HTMLFormElement) {
    const fields = new FormData(form);
    const start = String(fields.get('start') ?? '').trim();
    const startMs = start === '' ? rangeStart + Math.round(Math.min(time, duration)) : Math.round(Number(start) * 1000);
    const cue = {
      id: selectedDialogue?.id ?? crypto.randomUUID(),
      startMs,
      endMs: startMs + Math.round(Number(fields.get('duration')) * 1000),
      text: String(fields.get('text') ?? '').trim(),
      soundEmitterId: String(fields.get('cueSound') ?? '') || undefined,
    };
    const next = [...dialogue.filter(row => row.id !== cue.id), cue].sort((a,b) => a.startMs - b.startMs);
    if (!validDialogueCues(next) || cue.startMs >= fullDuration) {
      setMessage('Choose a start inside the timeline and enter a short line that does not overlap another cue.');
      return;
    }
    if (save(shots, 'Save dialogue cue', settings, { dialogueCues: next })) setDialogueId(cue.id);
  }
  function saveEffect(form: HTMLFormElement) {
    const fields = new FormData(form);
    const start = String(fields.get('time') ?? '');
    const cue: EffectCue = {
      id: selectedEffect?.id ?? crypto.randomUUID(),
      atMs: start ? Math.round(Number(start) * 1000) : rangeStart + Math.round(time),
      durationMs: Math.round(Number(fields.get('duration')) * 1000),
      kind: fields.get('kind') as EffectCue['kind'],
      soundEmitterId: String(fields.get('cueSound') ?? '') || undefined,
    };
    const next = [...effects.filter(row => row.id !== cue.id), cue].sort((a,b) => a.atMs - b.atMs);
    if (!validEffectCues(next) || cue.atMs >= fullDuration) {
      setMessage('Choose a time inside the timeline without overlapping another effect.');
      return;
    }
    if (save(shots, 'Save effect cue', settings, {effectCues: next})) setEffectId(cue.id);
  }

  function cueSoundChoices(id?: string) {
    return <>
      <option value="">No sound</option>
      {id && !availableSounds.some(emitter => emitter.id === id) && <option value={id}>Unavailable sound</option>}
      {availableSounds.map(emitter => <option key={emitter.id} value={emitter.id}>{emitter.name}</option>)}
    </>;
  }

  function saveAnimationCue() {
    if (!selectedClip || !duration || playing || recording || takeCapture) return;
    const next = [...animationCues.filter(cue => cue.atMs !== actorCueTime), { atMs: actorCueTime, assetId: selectedClip.id }]
      .sort((a,b) => a.atMs - b.atMs);
    if (new Set(next.map(cue => cue.assetId)).size > ACTOR_ANIMATION_CLIP_LIMIT
        || next.length > ACTOR_ANIMATION_CUE_LIMIT) {
      setMessage('This timeline supports up to four clips and 128 animation cues.');
      return;
    }
    if (save(shots, 'Save biped animation cue', settings, { actorAnimationCues: next })) {
      setSelectedAnimationTime(actorCueTime);
    }
  }
  function selectShot(id: string) {
    if (recording) return;
    setSelected(id);
    const index = playShots.findIndex(s => s.id === id);
    if (index >= 0) {
      seek(shotStart(playShots, index));
    } else {
      chooseTake('');
      seek(shotStart(shots, shots.findIndex(s => s.id === id)), true, takeDuration(shots));
    }
  }
  function chooseTake(id: string) {
    if (takeCapture || preparingTake) return;
    stopCueRehearsal();
    setTakeId(id);
    const start = takes.find(row => row.id === id)?.firstShotId;
    if (start) setSelected(start);
    setTime(0);
    setTransport(t => ({...t, time: 0, playing: false, preview: false, seek: t.seek + 1}));
  }
  function configureEngine(options: NonNullable<CreatorStudioDocument['engineMachinima']>) {
    save(shots, 'Configure game-native camera take', settings, {engineMachinima: options});
  }
  function capture(replace = false) {
    try {
      if (!bridge.current.pose) throw new Error('Wait for the map camera to become available.');
      const next = poseShot(bridge.current.pose, replace && shot ? shot.name : `Shot ${shots.length + 1}`);
      if (replace && shot) {
        save(
          shots.map((s) =>
            s.id === shot.id
              ? {
                  ...s,
                  cameraPosition: next.cameraPosition,
                  lookAt: next.lookAt,
                  fov: next.fov,
                  roll: next.roll,
                }
              : s,
          ),
          'Capture camera into keyframe',
        );
      } else {
        if (shots.length >= 256) throw new Error('A take supports up to 256 camera keys.');
        if (!save([...shots, next], 'Capture new camera keyframe')) return;
        setSelected(next.id);
      }
      setMessage('Camera key saved in this project.');
    } catch (e) {
      notify(String(e));
    }
  }
  function moveShot(direction: number) {
    if (!shot) return;
    const i = shots.indexOf(shot),
      j = i + direction;
    if (j < 0 || j >= shots.length) return;
    const next = [...shots];
    [next[i], next[j]] = [next[j], next[i]];
    save(next, 'Reorder camera keyframes');
  }
  const takeTooLong = duration / settings.speed > VIEWPORT_RECORDING_LIMIT_MS;
  function startViewportRecording(canvas: HTMLCanvasElement, captureSettings: MachinimaSettings, playTake: boolean) {
    const take = playTake ? takeCapture : null;
    stopRecording.current = recordViewport(canvas, captureSettings, (active, detail) => {
      if (!mounted.current) return;
      setRecording(active);
      setMessage(active && playTake ? (take?.audio ? 'Recording camera take · audio included' : 'Recording camera take · silent WebM') : detail);
      if (!active) {
        stopRecording.current = null;
        if (playTake) {
          playCues.current = null;
          cancelTakePreparation();
          setTakeCapture(null);
          setTransport(old => old.playing ? { ...old, time: rememberedTime.current, playing: false } : old);
        }
      }
    }, {
      audio: take?.audio,
      effect: take ? () => effectAt(take.effects, sceneFrameTime.current ?? take.rangeStart) : undefined,
      dialogue: take?.dialogue.length
        ? () => dialogueAt(take.dialogue, sceneFrameTime.current ?? take.rangeStart)?.text
        : undefined,
    });
  }

  function cancelTakePreparation() {
    takePreparation.current?.abort();
    takePreparation.current = null;
  }

  function stopCueRehearsal() {
    audioRehearsal.current?.abort();
    audioRehearsal.current = null;
    playCues.current = null;
  }

  async function prepareTakeMix(cues: ReturnType<typeof takeSounds>, signal: AbortSignal, background: boolean, monitor: boolean) {
    if (!project.audioPreview) throw Error('Add an Ambient or Map start sound in Level editor → Map sounds, or connect a timeline sound there.');
    return prepareDirectorAudio(project.id, project.id, inspection?.sha256 ?? project.source?.sha256 ?? '',
      project.audioPreview, signal, undefined, {cueIds: cues.map(cue => cue.emitterId), background, monitor});
  }

  function useCueClock(cues: ReturnType<typeof takeSounds>, start: number, audio: DirectorAudio) {
    playCues.current = playTakeSounds(cues, start, (id,lateMs) => {
      void audio.playCue(id,lateMs,settings.speed).catch(error => {
        setMessage(String(error));
        stopRecording.current?.();
      });
    });
  }

  async function playTake() {
    stopCueRehearsal();
    const start = time >= duration ? 0 : time;
    const firstPassStart = rangeStart + start;
    const cueRangeStart = settings.loopPlayback ? rangeStart : firstPassStart;
    const cues = takeSounds(dialogue, effects, cueRangeStart, rangeStart + duration);
    if (cues.length) {
      const controller = new AbortController();
      audioRehearsal.current = controller;
      setMessage('Checking timeline sounds…');
      try {
        const audio = await prepareTakeMix(cues, controller.signal, false, true);
        if (controller.signal.aborted) return;
        useCueClock(cues, firstPassStart, audio);
        setMessage('');
      } catch (error) {
        if (controller.signal.aborted) return;
        stopCueRehearsal();
        setMessage(String(error));
        return;
      }
    }
    setTransport(t => ({...t, time: start, playing: true, preview: true, seek: t.seek + 1}));
  }

  async function recordCameraTake() {
    if (!captureReady || !playShots.length || takeTooLong || recording || takeCapture || takePreparation.current || animationUnavailable) return;
    stopCueRehearsal();
    const snapshot = { shots: playShots, settings: { ...settings, loopPlayback: false }, cues: actorCues, animationCues, dialogue, effects, rangeStart };
    const timed = takeSounds(dialogue, effects, rangeStart, rangeStart + duration);
    let audio: DirectorAudio | undefined;
    if (includeMapAudio || timed.length) {
      const controller = new AbortController();
      takePreparation.current = controller;
      setPreparingTake(true);
      setMessage('Checking map sounds…');
      try {
        audio = await prepareTakeMix(timed, controller.signal, includeMapAudio, false);
        if (controller.signal.aborted) return;
      } catch (error) {
        if (!controller.signal.aborted) {
          cancelTakePreparation();
          setMessage(String(error));
        }
        return;
      } finally {
        if (mounted.current && (!takePreparation.current || takePreparation.current === controller)) setPreparingTake(false);
      }
    }
    waitingForTakeFrame.current = true;
    setTakeCapture({ ...snapshot, audio });
    setTime(0);
    setTransport(old => ({ ...old, time: 0, playing: false, preview: true, seek: old.seek + 1 }));
  }

  function startAfterFirstFrame(canvas: HTMLCanvasElement, frameTime: number) {
    if (!takeCapture || !waitingForTakeFrame.current || frameTime !== 0) return;
    waitingForTakeFrame.current = false;
    try {
      startViewportRecording(canvas, takeCapture.settings, true);
      takePreparation.current = null;
      if (takeCapture.audio) {
        const start = takeCapture.rangeStart;
        useCueClock(takeSounds(takeCapture.dialogue, takeCapture.effects, start, start + duration), start, takeCapture.audio);
        playCues.current?.(start, 0);
      }
      setTransport(old => ({ ...old, time: 0, playing: true, preview: true, seek: old.seek + 1 }));
    } catch (problem) {
      cancelTakePreparation();
      setTakeCapture(null);
      setMessage(String(problem));
    }
  }

  const rig = (
    <MachinimaRig
      renderProfile={project.renderFeatures}
      shots={playShots}
      settings={takeCapture?.settings ?? settings}
      onFrameRendered={takeCapture ? startAfterFirstFrame : undefined}
      onAnimationTime={(atMs, loop) => {
        sceneFrameTime.current = atMs === null ? null : (takeCapture?.rangeStart ?? rangeStart) + atMs;
        if (playing && sceneFrameTime.current !== null) playCues.current?.(sceneFrameTime.current, loop);
      }}
      onActorPoseTime={atMs => rehearsalActor.current?.applyPose(atMs === null ? null : actorPoseAt(actorCues, (takeCapture?.rangeStart ?? rangeStart) + atMs))}
      transport={transport}
      bridge={bridge}
      onTick={(t, ended) => {
        rememberedTime.current = t;
        setTime(t);
        if (ended) {
          setTransport((old) => ({ ...old, time: t, playing: false }));
          if (takeCapture) stopRecording.current?.();
          else stopCueRehearsal();
        }
      }}
    />
  );
  const sampled = sampleCamera(playShots, time);
  return (
    <div className="machinima-workspace">
      <header className="director-heading">
        <div>
          <h2>
            <Clapperboard size={22} /> {project.title}
          </h2>
          <p>Source camera rehearsal · hold RMB + WASD, Q/E to descend / ascend · actor arrows and Q/E</p>
        </div>
        <div>
          <button onClick={onEditor}>Level editor</button><button onClick={() => onDirector()}>Recording Director ↗</button>
          <button onClick={onLive}>MCC live mode</button>
        </div>
      </header>
      <WorkspacePanel id="engine-recording" label="In-game recording" defaultDock="right"><div className="engine-machinima-controls">
        <NativeCameraControls/>
        <p>Build a private MCC map variant with these camera points. In Halo, toggle your flashlight to start/stop the take. Movement and actions remain enabled while the game camera is detached. Record the Halo window with OBS Game Capture at the game’s full resolution.</p>
        <label><input type="checkbox" checked={!!engine?.enabled} disabled={!shots.length}
          onChange={e => configureEngine({
            enabled: e.target.checked,
            playback: engine?.playback ?? (take ? 'sequence' : 'fixed'),
            takeId: engine ? engine.takeId : take?.id,
            cameraId: engine?.cameraId ?? null,
            autoStart: engine?.autoStart ?? false,
          })}/>Include native engine camera controls in the next MCC build</label>
        {shots.length > 0 && <>
          <label>Engine playback<select aria-label="Engine playback" value={engine?.playback ?? 'fixed'}
            onChange={e => configureEngine({
              enabled: engine?.enabled ?? false, autoStart: engine?.autoStart ?? false,
              playback: e.target.value === 'sequence' ? 'sequence' : 'fixed',
              takeId: e.target.value === 'sequence' ? take?.id : null,
              cameraId: e.target.value === 'fixed' ? shot?.id : null,
            })}><option value="fixed">Fixed camera · be your own actor</option><option value="sequence">Play camera sequence · actor remains controllable</option></select></label>
          {engine?.playback === 'sequence'
            ? <label>Native sequence take<select value={engine.takeId ?? ''}
                onChange={e => configureEngine({...engine, takeId: e.target.value || null, cameraId: null})}>
                <option value="">Whole timeline</option>
                {takes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select></label>
            : <label>Engine camera<select aria-label="Engine camera" value={engine?.cameraId ?? shots[0]?.id ?? ''}
                onChange={e => configureEngine({enabled: engine?.enabled ?? false, playback: 'fixed',
                  autoStart: engine?.autoStart ?? false, cameraId: e.target.value})}>
                {shots.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>}
        </>}
        {engine?.enabled && <>
          <label><input type="checkbox" checked={engine.autoStart}
            onChange={e => configureEngine({...engine, autoStart: e.target.checked})}/>Start the take when the player spawns</label>
          <button disabled={!engineCameraShots(studio).length} onClick={onBuild}>Open MCC build &amp; conversion</button>
          <label>Native recording resolution<select aria-label="Native recording resolution" value={nativeResolution} onChange={e=>setNativeResolution(e.target.value)}><option value="desktop">Current monitor resolution</option><option value="1080p">1920 × 1080</option><option value="1440p">2560 × 1440</option><option value="4k">3840 × 2160</option></select></label>
          <button disabled={!native||launching||!project.builds.some(b=>b.status==='validated')} onClick={()=>{setLaunching(true);void(async()=>{try{await onSave();const build=project.builds.filter(b=>b.status==='validated').at(-1)!;const result=await call<string>('launch_engine_take',{projectId:project.id,buildId:build.id,resolution:nativeResolution});setMessage(result);}catch(e){notify(String(e));}finally{setLaunching(false);}})();}}>{launching?'Opening native take…':'Launch built take in MCC Standalone'}</button>
          <p className="subtle">Uses the current validated build’s private tags and your installed MCC editing-kit runtime. Rebuild after changing cameras or animation assignments. OBS captures the game at the selected resolution.</p>
        </>}
        <p className="subtle">Supports 1–64 keys per engine take. Build/reload is required. For existing gameplay, the private build attempts to recover the original embedded script modules with Invader-recover and compile them alongside the take. Missing source, name collisions or changed script/global inventories block adoption; Spark does not replace them with an empty script set. Engine effects and actor motion still need actual-game acceptance.</p>
      </div></WorkspacePanel>
      <div className="director-body gs-director-drawers">
        <WorkspacePanel id="director-keys" label="Camera keys" defaultDock="left"><aside className="director-shots" ref={cameraKeys}>
          <h3>
            Camera keys <span>{shots.length}/256</span>
          </h3>
          <button onClick={() => capture()} disabled={!captureReady || playing}
            title="Fly to a view, then capture it. The last key holds at the end of the take.">
            <Plus size={15} /> Capture camera key
          </button>
          <div className="director-shot-list" role="list" aria-label="Camera keyframes">
            {shots.map((s, i) => (
              <button
                key={s.id}
                className={selected === s.id ? 'selected' : ''}
                aria-pressed={selected === s.id}
                disabled={recording}
                onClick={() => selectShot(s.id)}
              >
                <span>
                  {String(i + 1).padStart(2, '0')} · {s.name}
                </span>
                <small>
                  {(shotStart(shots, i) / 1000).toFixed(2)} s · {(s.durationMs / 1000).toFixed(2)} s ·{' '}
                  {s.easing ?? 'smooth'}
                </small>
              </button>
            ))}
          </div>
          {shot && (
            <div className="director-reorder">
              <button onClick={() => moveShot(-1)} disabled={shots[0] === shot || playing}>
                Earlier
              </button>
              <button onClick={() => moveShot(1)} disabled={shots.at(-1) === shot || playing}>
                Later
              </button>
              <button
                disabled={playing || shots.length >= 256}
                onClick={() => {
                  const next = {
                    ...structuredClone(shot),
                    id: crypto.randomUUID(),
                    name: (shot.name + ' copy').slice(0, 120),
                  };
                  save(
                    [
                      ...shots.slice(0, shots.indexOf(shot) + 1),
                      next,
                      ...shots.slice(shots.indexOf(shot) + 1),
                    ],
                    'Duplicate camera key',
                  );
                  setSelected(next.id);
                }}
              >
                Duplicate
              </button>
              <button
                disabled={playing || recording || boundary || missionUsers.length > 0}
                title={boundary ? 'Change the take boundary before deleting this key.' :
                  missionUsers.length ? 'Change the mission scene boundary in Creator Studio before deleting the key.' : undefined}
                onClick={() => {
                  save(
                    shots.filter((s) => s.id !== shot.id),
                    'Delete camera key',
                  );
                  setTransport((t) => ({ ...t, playing: false, preview: false }));
                }}
              >
                Delete key
              </button>
            </div>
          )}
          <details className="director-named-takes">
            <summary>Named camera takes</summary>
            <label>Preview range<select value={take?.id ?? ''} disabled={playing || recording}
              onChange={e => chooseTake(e.target.value)}>
              <option value="">Whole timeline</option>
              {takes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select></label>
            {shots.length > 0 && <form key={take ? JSON.stringify(take) : 'new'} onSubmit={event => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              const row: CameraTake = {
                id: take?.id ?? crypto.randomUUID(),
                name: String(fields.get('name')).trim(),
                firstShotId: String(fields.get('first')),
                lastShotId: String(fields.get('last')),
              };
              const cameraTakes = take ? takes.map(item => item.id === take.id ? row : item) : [...takes, row];
              if (save(shots, take ? 'Edit camera take' : 'Name camera take', settings, {cameraTakes})) {
                chooseTake(row.id);
                setSelected(row.firstShotId);
              }
            }}>
              <fieldset disabled={playing || recording}>
                <label>Camera take name<input name="name" required maxLength={90} defaultValue={take?.name ?? ''}/></label>
                <label>First key<select name="first" defaultValue={take?.firstShotId ?? shots[0].id}>
                  {shots.map((row, index) => <option key={row.id} value={row.id}>{index + 1} · {row.name}</option>)}
                </select></label>
                <label>Last key<select name="last" defaultValue={take?.lastShotId ?? shots.at(-1)?.id}>
                  {shots.map((row, index) => <option key={row.id} value={row.id}>{index + 1} · {row.name}</option>)}
                </select></label>
                <button>{take ? 'Save take range' : 'Save named take'}</button>
              </fieldset>
            </form>}
            {take && <button disabled={playing || recording || engine?.takeId === take.id}
              title={engine?.takeId === take.id ? 'Select a different native sequence before removing this range.' : undefined}
              onClick={() => {
                if (save(shots, 'Remove camera take range', settings, {cameraTakes: takes.filter(row => row.id !== take.id)})) chooseTake('');
              }}>Remove take range</button>}
            <button disabled={!native || !playShots.length || playing || recording}
              onClick={() => onDirector(playShots)}>Queue range in Recording Director ↗</button>
          </details>
          <details className="director-marker-controls">
            <summary>Timeline markers</summary>
            <button type="button" onClick={addMarker} disabled={!duration || playing || recording || markers.length >= CAMERA_MARKER_LIMIT}>
              <Flag size={14}/> Mark playhead
            </button>
            {currentMarker && (
              <>
                <label>Marker<select value={currentMarker.id} onChange={event => setMarkerId(event.target.value)}>
                  {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.label} · {(marker.atMs / 1000).toFixed(3)} s</option>)}
                </select></label>
                <label>Marker name<input key={currentMarker.id + ':' + currentMarker.label} maxLength={CAMERA_MARKER_LABEL_BYTES}
                  defaultValue={currentMarker.label} disabled={playing || recording}
                  onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                  onBlur={event => {
                    const label = event.currentTarget.value.trim();
                    if (label === currentMarker.label) return;
                    if (validCameraMarker({ ...currentMarker, label })) editMarker(currentMarker, { label });
                    else event.currentTarget.value = currentMarker.label;
                  }}/></label>
                <NumberField label="Marker time (seconds)" value={currentMarker.atMs / 1000} min={0}
                  max={Math.max(currentMarker.atMs, fullDuration) / 1000} step={0.001}
                  disabled={playing || recording}
                  onCommit={value => editMarker(currentMarker, { atMs: Math.round(value * 1000) })}/>
                <div className="compact-action-row">
                  <button disabled={playing || recording || !fullDuration || currentMarker.atMs > fullDuration}
                    onClick={() => jumpToMarker(currentMarker)}>Go to marker</button>
                  <button disabled={playing || recording} onClick={() => save(shots, 'Remove timeline marker', settings, {
                    cameraMarkers: markers.filter(marker => marker.id !== currentMarker.id),
                  })}>Delete marker</button>
                </div>
              </>
            )}
          </details>
          <details className="director-actor-controls">
            <summary>Actor blocking</summary>
            <small>Use Free camera. Walk with the arrow keys and turn with Q/E. Recording starts at the playhead and stops at the next pose, take end or 256 poses. Only grounded poses are captured.</small>
            {!performanceDraft?<button disabled={!canSaveActorCue||actorCueTime>=endOfPerformance}
              onClick={beginPerformance}>Record actor performance</button>:<div className="compact-action-row">
              {performanceDraft.running?<button onClick={()=>setPerformanceDraft({...performanceDraft,running:false})}>Stop performance</button>
                :<button disabled={playing||recording||!!takeCapture} onClick={keepPerformance}>Keep performance ({performanceDraft.samples.length} poses)</button>}
              <button onClick={()=>setPerformanceDraft(null)}>Discard performance</button>
            </div>}
            <button disabled={!canSaveActorCue||!!performanceDraft} onClick={saveActorCue}
              title="Use Free camera and move the biped with the arrow keys and Q/E. Saves its current pose for editor playback.">
              Save actor pose at playhead
            </button>
            {actorCue && (
              <>
                <label>Actor cue<select value={actorCue.atMs} onChange={event => setSelectedCueTime(Number(event.target.value))}>
                  {actorCues.map(cue => <option key={cue.atMs} value={cue.atMs}>{(cue.atMs / 1000).toFixed(3)} s</option>)}
                </select></label>
                <div className="compact-action-row">
                  <button disabled={playing || recording || !!takeCapture || !fullDuration || actorCue.atMs > fullDuration}
                    onClick={() => jumpToTime(actorCue.atMs)}>Go to actor cue</button>
                  <button disabled={playing || recording || !!takeCapture} onClick={() => save(shots, 'Remove actor pose cue', settings, {
                    actorPoseCues: actorCues.filter(cue => cue.atMs !== actorCue.atMs),
                  })}>Delete actor cue</button>
                </div>
              </>
            )}
          </details>
          {!project.quickForge && (
            <details className="director-actor-controls">
              <summary>Animation cues</summary>
              <label>Cue clip<select value={selectedClip?.id ?? ''} onChange={event => setSelectedAnimationAsset(event.target.value)}>
                {!animationAssets.length && <option value="">Import a biped clip below</option>}
                {animationAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
              </select></label>
              <button disabled={!selectedClip || !duration || playing || recording || !!takeCapture} onClick={saveAnimationCue}>
                Start clip at playhead
              </button>
              {animationCue && (
                <>
                  <label>Animation cue<select value={animationCue.atMs} onChange={event => setSelectedAnimationTime(Number(event.target.value))}>
                    {animationCues.map(cue => <option key={cue.atMs} value={cue.atMs}>
                      {(cue.atMs / 1000).toFixed(3)} s · {animationAssets.find(asset => asset.id === cue.assetId)?.name ?? 'Missing clip'}
                    </option>)}
                  </select></label>
                  <div className="compact-action-row">
                    <button disabled={playing || recording || !!takeCapture || animationCue.atMs > fullDuration}
                      onClick={() => jumpToTime(animationCue.atMs)}>Go to animation cue</button>
                    <button disabled={playing || recording || !!takeCapture} onClick={() => save(shots, 'Remove biped animation cue', settings, {
                      actorAnimationCues: animationCues.filter(cue => cue.atMs !== animationCue.atMs),
                    })}>Delete animation cue</button>
                  </div>
                </>
              )}
              {animationUnavailable && <p role="status">{matchingAnimations?.error ?? 'Checking biped clips…'}</p>}
            </details>
          )}
          <details className="director-dialogue-controls">
            <summary>Dialogue cues</summary>
            <label>Dialogue cue<select aria-label="Dialogue cue" value={selectedDialogue?.id ?? ''} onChange={event => setDialogueId(event.target.value)}>
              <option value="">New dialogue cue</option>
              {dialogue.map(cue => <option key={cue.id} value={cue.id}>{(cue.startMs / 1000).toFixed(3)} s · {cue.text}</option>)}
            </select></label>
            <form key={selectedDialogue ? JSON.stringify(selectedDialogue) : 'new'} onSubmit={event => { event.preventDefault(); saveDialogue(event.currentTarget); }}>
              <fieldset disabled={!fullDuration || playing || recording || !!takeCapture}>
                <label>Dialogue text<input name="text" required maxLength={DIALOGUE_TEXT_BYTES} defaultValue={selectedDialogue?.text}/></label>
                <label>Voice clip<select name="cueSound" defaultValue={selectedDialogue?.soundEmitterId ?? ''}>{cueSoundChoices(selectedDialogue?.soundEmitterId)}</select></label>
                <div className="compact-action-row">
                  <label>Start time (seconds)<input name="start" type="number" min={0} step={0.001} placeholder="Playhead"
                    defaultValue={selectedDialogue ? selectedDialogue.startMs / 1000 : undefined}/></label>
                  <label>Dialogue duration (seconds)<input name="duration" type="number" min={0.1} max={60}
                    step={0.001} required defaultValue={selectedDialogue ? (selectedDialogue.endMs - selectedDialogue.startMs) / 1000 : 2}/></label>
                </div>
                <div className="compact-action-row">
                  <button type="submit" disabled={!selectedDialogue && dialogue.length >= DIALOGUE_CUE_LIMIT}>Save dialogue cue</button>
                  {selectedDialogue && <>
                    <button type="button" disabled={selectedDialogue.startMs > fullDuration}
                      onClick={() => jumpToTime(selectedDialogue.startMs)}>Go to dialogue cue</button>
                    <button type="button" onClick={() => save(shots, 'Remove dialogue cue', settings, {
                      dialogueCues: dialogue.filter(cue => cue.id !== selectedDialogue.id),
                    })}>Delete dialogue cue</button>
                  </>}
                </div>
              </fieldset>
            </form>
          </details>
          <details className="director-dialogue-controls">
            <summary>Effect cues</summary>
            <label>Effect cue<select aria-label="Effect cue" value={selectedEffect?.id ?? ''} onChange={event => setEffectId(event.target.value)}>
              <option value="">New effect cue</option>
              {effects.map(cue => <option key={cue.id} value={cue.id}>{cue.atMs / 1000} s · {cue.kind === 'flash' ? 'Flash' : cue.kind === 'fadeIn' ? 'Fade in' : 'Fade out'}</option>)}
            </select></label>
            <form key={selectedEffect ? JSON.stringify(selectedEffect) : 'new'} onSubmit={event => {event.preventDefault(); saveEffect(event.currentTarget);}}>
              <fieldset disabled={!fullDuration || playing || recording || !!takeCapture}>
                <label>Effect<select name="kind" defaultValue={selectedEffect?.kind ?? 'flash'}>
                  <option value="flash">White flash</option><option value="fadeIn">Fade in from black</option><option value="fadeOut">Fade to black</option>
                </select></label>
                <label>Effect sound<select name="cueSound" defaultValue={selectedEffect?.soundEmitterId ?? ''}>{cueSoundChoices(selectedEffect?.soundEmitterId)}</select></label>
                <div className="compact-action-row">
                  <label>Effect time (seconds)<input name="time" type="number" min={0} step={0.001} placeholder="Playhead" defaultValue={selectedEffect ? selectedEffect.atMs / 1000 : undefined}/></label>
                  <label>Effect duration (seconds)<input name="duration" type="number" min={0.1} max={60} step={0.001} required defaultValue={selectedEffect ? selectedEffect.durationMs / 1000 : 0.5}/></label>
                </div>
                <div className="compact-action-row">
                  <button type="submit" disabled={!selectedEffect && effects.length >= EFFECT_CUE_LIMIT}>Save effect cue</button>
                  {selectedEffect && <>
                    <button type="button" onClick={() => jumpToTime(selectedEffect.atMs)}>Go to effect cue</button>
                    <button type="button" onClick={() => save(shots, 'Remove effect cue', settings, {
                      effectCues: effects.filter(cue => cue.id !== selectedEffect.id),
                    })}>Delete effect cue</button>
                  </>}
                </div>
              </fieldset>
            </form>
          </details>
          <details className="director-take-files">
            <summary>Take files</summary>
            <div className="director-take-file-controls">
              <button
                onClick={() =>
                  downloadLocalText(
                    'spark-camera-take.json',
                    encodeCameraTake(playShots, settings, notes, visibleMarkers),
                    'application/json',
                  )
                }
              >
                <Download size={15} /> Export camera take
              </button>
              <button disabled={playing || recording} onClick={() => takeInput.current?.click()}>
                <Upload size={15} /> Import camera take
              </button>
              <input
                ref={takeInput}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    if (file.size > 512 * 1024) throw new Error('Take exceeds 512 KiB.');
                    const take = parseCameraTake(await file.text());
                    if (take.shots.length + shots.length > 256)
                      throw new Error('Imported take would exceed 256 camera keys.');
                    if (markers.length + take.markers.length > CAMERA_MARKER_LIMIT) {
                      throw new Error('Imported take would exceed the timeline marker limit.');
                    }
                    if (!save([...shots, ...take.shots], 'Import camera take', take.settings, {
                      cameraNotes: Object.fromEntries([...notes, ...take.notes]),
                      cameraMarkers: [...markers, ...take.markers.map(marker => ({ ...marker, atMs: marker.atMs + fullDuration }))],
                    })) return;
                    chooseTake('');
                    setMessage(`Appended ${take.shots.length} camera keys.`);
                  } catch (error) {
                    notify(String(error));
                  }
                }}
              />
              <details>
                <summary>Forerunner camera takes</summary>
                <button disabled={playing||recording||!inspection||checkingTake} onClick={()=>replayInput.current?.click()}>
                  <Upload size={15}/> {checkingTake?'Checking recording…':'Open HREC recording'}
                </button>
                <input ref={replayInput} type="file" accept=".hrec,application/octet-stream" hidden
                  onChange={async event=>{
                    const file=event.currentTarget.files?.[0];
                    event.currentTarget.value='';
                    if(!file||!inspection)return;
                    const ticket=++replayEpoch.current;
                    setCheckingTake(true);
                    setReplay(null);
                    try{
                      if(file.size>HREC_INPUT_LIMIT)throw Error('The recording exceeds 64 MiB.');
                      const take=await readHrecTake(await file.arrayBuffer());
                      if(ticket!==replayEpoch.current)return;
                      const matches=await matchesRecordedMap(take,{
                        name:inspection.header.name,version:inspection.header.version,sha256:inspection.sha256,
                      },()=>call<string>('hrec_map_identity',{projectId:project.id,expectedSha:inspection.sha256}));
                      if(ticket!==replayEpoch.current)return;
                      if(!matches)
                        throw Error('Open the matching preserved map before importing this recording.');
                      setReplayTrack(0);
                      setReplayRange([String(take.tracks[0].start),String(take.tracks[0].end)]);
                      setReplayName(file.name.replace(/\.hrec$/i,'').slice(0,90));
                      setReplay(take);
                    }catch(error){if(ticket===replayEpoch.current)notify(String(error));}
                    finally{if(ticket===replayEpoch.current)setCheckingTake(false);}
                  }}/>
                {replay&&<>
                  <label className="field-label">Take name<input value={replayName} maxLength={90}
                    onChange={event=>setReplayName(event.target.value)}/></label>
                  <label className="field-label">Recorded view<select value={replayTrack}
                    onChange={event=>{
                      const index=Number(event.target.value),track=replay.tracks[index];
                      setReplayTrack(index);setReplayRange([String(track.start),String(track.end)]);
                    }}>
                    {replay.tracks.map((track,index)=><option key={index} value={index}>
                      {track.player===null ? 'Operator camera' : 'Player '+(track.player+1)} · {((track.end-track.start)/replay.rate).toFixed(1)} s · start tick {track.start}
                    </option>)}
                  </select></label>
                  <div className="compact-action-row">
                    <label className="field-label">Start tick<input type="number" step={1} value={replayRange[0]}
                      min={replay.tracks[replayTrack].start} max={replay.tracks[replayTrack].end}
                      onChange={event=>setReplayRange([event.target.value,replayRange[1]])}/></label>
                    <label className="field-label">End tick<input type="number" step={1} value={replayRange[1]}
                      min={replay.tracks[replayTrack].start} max={replay.tracks[replayTrack].end}
                      onChange={event=>setReplayRange([replayRange[0],event.target.value])}/></label>
                  </div>
                  <small>Trim long views to keep recorded lens cuts within the camera key limit.</small>
                  {!replay.mapHash && <small>This recording identifies the map by name. Review the keys against the open map.</small>}
                  <button type="button" disabled={playing||recording} onClick={()=>{
                    try{
                      const name = replayName.trim();
                      const [start,end] = replayRange.map(tick => tick.trim() ? Number(tick) : Number.NaN);
                      const range = trimHrecCameraTrack(replay,replayTrack,start,end);
                      const imported = hrecCameraShots(range, 0, name, Math.min(256 - shots.length, 64));
                      const row: CameraTake = {id: crypto.randomUUID(), name,
                        firstShotId: imported[0].id, lastShotId: imported[imported.length - 1].id};
                      if (save([...shots, ...imported], 'Import camera take · ' + name, settings, {cameraTakes: [...takes, row]})) {
                        chooseTake(row.id);
                        setSelected(row.firstShotId);
                        setMessage('Saved ' + name + ' with ' + imported.length + ' editable camera keys.');
                      }
                    }catch(error){notify(String(error));}
                  }}>Append camera take</button>
                </>}
              </details>
              <button onClick={() => downloadLocalText('spark-shot-list.csv', shotListCsv(shots, notes), 'text/csv')}>
                Export shot list CSV
              </button>
            </div>
          </details>
          {project.quickForge && (
            <>
              <h3>Actor model source</h3>
              <select
                aria-label="Director actor source"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              >
                <option value="">Choose preserved map…</option>
                {sourceId&&!actorSources.some(entry=>entry.id===sourceId)&&<option value={sourceId}>Unavailable actor source — choose another map</option>}
                {actorSources.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
              </select>
              {sourceId&&<button type="button" onClick={()=>setSourceId('')}>Clear actor source</button>}
            </>
          )}
          <AnimationStudio project={project} inspection={inspection} edit={edit} onPreview={setAnimation} notify={notify}/>
        </aside></WorkspacePanel>
        <section className="director-center">
          <div className="director-stage" data-testid="director-stage">
            <Suspense fallback={<p>Loading director viewport…</p>}>
              {project.quickForge ? (
                <SourceStage
                  projectId={project.id}
                  document={project.quickForge}
                  sourceId={sourceId}
                  rehearsalActor={rehearsalActor}
                  animation={animation}
                  greenScreen={!!settings.greenScreen}
                  cinema={{ locked: transport.preview, rig }}
                  onError={notify}
                />
              ) : (
                <World
                  project={project}
                  inspection={inspection}
                  assetMeshes={assetMeshes}
                  edit={edit}
                  notify={notify}
                  onBeforeResources={onSave}
                  onResourcesConnected={onResourcesConnected}
                  selectedId={null}
                  cinematic
                  greenScreen={!!settings.greenScreen}
                  cameraLocked={transport.preview}
                  viewportChildren={<>{rig}<MachinimaCast project={project} inspection={inspection} animation={animation} rehearsalActor={rehearsalActor}
                    rehearsalAnimation={needsCueClips && matchingAnimations && !matchingAnimations.error ? { time: sceneFrameTime, cues: animationCues, clips: matchingAnimations.clips } : undefined} onError={notify}/></>}
                />
              )}
            </Suspense>
            <div
              className="director-guides"
              style={{ '--director-aspect': aspectRatio(settings.aspect) } as React.CSSProperties}
            >
              <div className="director-composition">
                <div className="director-frame">
                  <span className="director-frame-label">
                    {settings.aspect} · {settings.fps} fps ·{' '}
                    {transport.preview ? 'SHOT PREVIEW' : 'FREE CAMERA'}
                  </span>
                  {settings.thirds && <div className="director-thirds" />}
                  {settings.safeFrame && <div className="director-safe" />}
                  {settings.center && <div className="director-cross" />}
                  {transport.preview && currentEffect && <div className="director-effect" style={{background:currentEffect.color, opacity:currentEffect.opacity}}/>}
                  {sampled && transport.preview && (
                    <span className="director-subtitle">{currentDialogue?.text ?? playShots[sampled.index].subtitle}</span>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="director-transport">
            <button
              disabled={!playShots.length || preparingTake || !!takeCapture || (animationUnavailable && !playing)}
              aria-label={playing ? 'Pause camera take' : 'Play camera take'}
              onClick={() => {
                if (playing) {
                  stopCueRehearsal();
                  setTransport((t) => ({ ...t, time, playing: false }));
                } else void playTake();
              }}
            >
              {playing ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button
              aria-label="Stop camera take"
              onClick={() => {
                if (!takeCapture) stopCueRehearsal();
                cancelTakePreparation();
                setTransport((t) => ({ ...t, time: 0, playing: false, seek: t.seek + 1 }));
                setTime(0);
                if (waitingForTakeFrame.current) {
                  waitingForTakeFrame.current = false;
                  setTakeCapture(null);
                }
                stopRecording.current?.();
              }}
            >
              <Square size={16} />
            </button>
            <button
              aria-pressed={!transport.preview}
              disabled={!!takeCapture}
              onClick={() => { stopCueRehearsal(); setTransport((t) => ({ ...t, time, preview: false, playing: false })); }}
            >
              Free camera
            </button>
            <input
              aria-label="Camera timeline"
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={1000 / settings.fps}
              value={Math.min(time, duration)}
              disabled={!playShots.length || recording || !!takeCapture}
              onChange={(e) => seek(Number(e.target.value))}
            />
            <output>
              {(Math.min(time,duration) / 1000).toFixed(2)} / {(duration / 1000).toFixed(2)} s
            </output>
          </div>
          {duration > 0 && visibleMarkers.length > 0 && (
            <div className="director-marker-lane" role="group" aria-label="Timeline markers">
              {visibleMarkers.map(marker => (
                <button type="button" key={marker.id} style={{ left: (100 * marker.atMs / duration) + '%' }}
                  disabled={playing || recording} title={marker.label + ' · ' + (marker.atMs / 1000).toFixed(3) + ' s'}
                  aria-label={'Go to marker ' + marker.label} aria-pressed={currentMarker?.id === marker.id}
                  onClick={() => jumpToMarker({ ...marker, atMs: marker.atMs + rangeStart })}>
                  <Flag size={13} aria-hidden="true"/>
                </button>
              ))}
            </div>
          )}
          <div className="director-timeline">
            {playShots.map((s, index) => (
              <button
                key={s.id}
                style={{ flexGrow: s.durationMs }}
                disabled={recording}
                className={sampled?.index === index ? 'active' : ''}
                onClick={() => selectShot(s.id)}
                title={notes.get(s.id) || s.name}
                aria-description={notes.get(s.id)}
              >
                {notes.has(s.id) && <StickyNote size={12} aria-hidden="true" />}
                {s.name}
              </button>
            ))}
          </div>
          <p className="director-status" role="status">
            {message ||
              'Capture camera keys, preview the take, then export a frame or a silent video. Keys and lens settings save with the project.'}
          </p>
        </section>
        <WorkspacePanel id="director-lens" label="Lens & composition" defaultDock="right"><aside className="director-inspector">
          <RenderFeatures project={project} edit={edit}/>
          <h3>Lens & composition</h3>
          <label className="director-check" title="Editor captures only. Green scenery and background retain occlusion; weapons, vehicles and bipeds keep their native materials. Capture effects are paused; native map tags stay unchanged."><input type="checkbox" checked={!!settings.greenScreen} onChange={event=>preference('greenScreen',event.target.checked)}/>Greenscreen capture</label>
          <select
            aria-label="Capture aspect ratio"
            value={settings.aspect}
            disabled={recording}
            onChange={(e) => preference('aspect', e.target.value as MachinimaSettings['aspect'])}
          >
            {(['16:9', '2.39:1', '1:1', '9:16'] as const).map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <select
            aria-label="Capture frame rate"
            value={settings.fps}
            disabled={recording}
            onChange={(e) => preference('fps', Number(e.target.value) as 24 | 30 | 60)}
          >
            {[24, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n} fps
              </option>
            ))}
          </select>
          {(['thirds', 'safeFrame', 'center', 'showPath', 'loopPlayback', 'depthOfField'] as const).map(
            (key) => (
              <label className="director-check" key={key}>
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(e) => preference(key, e.target.checked)}
                />
                {
                  {
                    thirds: 'Rule of thirds',
                    safeFrame: '90% safe frame',
                    center: 'Center cross',
                    showPath: 'Camera path & frustums',
                    loopPlayback: 'Loop playback',
                    depthOfField: 'Depth of field',
                  }[key]
                }
              </label>
            ),
          )}
          <NumberField
            label="Playback speed"
            value={settings.speed}
            min={0.25}
            max={2}
            step={0.25}
            onCommit={(v) => preference('speed', v)}
          />
          <small>Timed audio follows playback speed, including pitch. Use 1× for natural voices.</small>
          <NumberField
            label="Focus distance"
            value={settings.focusDistance}
            min={0.1}
            max={4096}
            step={0.5}
            onCommit={(v) => preference('focusDistance', v)}
          />
          <NumberField
            label="Lens blur amount"
            value={settings.blur}
            min={0}
            max={1}
            step={0.05}
            onCommit={(v) => preference('blur', v)}
          />
          <h3>Capture</h3>
          <button
            disabled={!captureReady || recording}
            onClick={() => {
              if (bridge.current.canvas)
                void captureFrame(bridge.current.canvas, settings.aspect)
                  .then((size) => setMessage(`PNG exported · ${size.width} × ${size.height}`))
                  .catch((e) => notify(String(e)));
            }}
          >
            <Camera size={15} /> Capture PNG frame
          </button>
          <label title="Includes enabled Ambient and Map start sounds from this project’s Map sounds mix.">
            <input type="checkbox" checked={includeMapAudio} disabled={preparingTake || recording || !!takeCapture}
              onChange={event => setIncludeMapAudio(event.target.checked)}/> Include map audio
          </label>
          {preparingTake && <button onClick={() => { cancelTakePreparation(); setPreparingTake(false); setMessage('Recording cancelled.'); }}>Cancel preparation</button>}
          <button
            disabled={!captureReady || !playShots.length || takeTooLong || preparingTake || recording || !!takeCapture || animationUnavailable}
            title={takeTooLong ? 'The take exceeds 120 seconds at the selected playback speed.' : 'Record the selected camera take from the start.'}
            onClick={recordCameraTake}
          >
            <Video size={15} /> Record camera take
          </button>
          <button
            disabled={!captureReady || preparingTake || (!!takeCapture && !recording)}
            onClick={() => {
              if (recording) {
                stopRecording.current?.();
                return;
              }
              try {
                if (!bridge.current.canvas) throw new Error('Wait for the camera.');
                startViewportRecording(bridge.current.canvas, settings, false);
              } catch (e) {
                notify(String(e));
              }
            }}
          >
            <Video size={15} /> {recording ? 'Stop & save video' : 'Record silent WebM'}
          </button>
          <small>
            Camera takes include dialogue captions. Clean cropped viewport · up to 1920 × 1080 · 120 s limit. Composition guides and UI are excluded;
            hide path gizmos before recording a free-camera view.
          </small>
          {shot && (
            <fieldset disabled={playing}>
              <legend>Selected camera key</legend>
              <label>
                Name
                <input
                  aria-label="Camera key name"
                  maxLength={120}
                  value={shot.name}
                  onChange={(e) => patchShot({ name: e.target.value })}
                />
              </label>
              <NumberField
                label="Key duration (seconds)"
                value={shot.durationMs / 1000}
                min={0.1}
                max={600}
                step={0.1}
                onCommit={(v) => patchShot({ durationMs: Math.round(v * 1000) })}
              />
              <NumberField
                label="Camera FOV"
                value={shot.fov}
                min={10}
                max={140}
                step={1}
                onCommit={(v) => patchShot({ fov: v })}
              />
              <NumberField
                label="Camera roll (degrees)"
                value={shot.roll ?? 0}
                min={-180}
                max={180}
                step={1}
                onCommit={(v) => patchShot({ roll: v })}
              />
              <select
                aria-label="Key transition"
                value={shot.easing ?? 'smooth'}
                onChange={(e) => patchShot({ easing: e.target.value as CameraShot['easing'] })}
              >
                <option value="smooth">Smooth ease</option>
                <option value="linear">Linear</option>
                <option value="cut">Hold, then cut</option>
              </select>
              {(['cameraPosition', 'lookAt'] as const).map((key) => (
                <div className="director-vector" key={key}>
                  <strong>{key === 'cameraPosition' ? 'Camera position' : 'Look at'}</strong>
                  {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                    <NumberField
                      key={axis}
                      label={(key === 'cameraPosition' ? 'Camera ' : 'Target ') + axis}
                      value={shot[key][i]}
                      min={-4096}
                      max={4096}
                      step={0.1}
                      onCommit={(v) =>
                        patchShot({ [key]: shot[key].map((n, j) => (j === i ? v : n)) as Vec3 })
                      }
                    />
                  ))}
                </div>
              ))}
              <label>
                Subtitle
                <input
                  aria-label="Camera subtitle"
                  maxLength={2048}
                  value={shot.subtitle}
                  onChange={(e) => patchShot({ subtitle: e.target.value })}
                />
              </label>
              <label>
                Shot note
                <input
                  maxLength={CAMERA_NOTE_BYTES}
                  value={notes.get(shot.id) ?? ''}
                  onChange={event => save(shots, 'Edit shot note', settings, {
                    cameraNotes: {...studio.cameraNotes, [shot.id]: event.target.value},
                  })}
                />
              </label>
              <button disabled={!captureReady} onClick={() => capture(true)}>
                Replace with current camera
              </button>
              <button onClick={() => seek(shotStart(shots, shots.indexOf(shot)))}>
                Preview this camera key
              </button>
            </fieldset>
          )}
          {!native && <p>Desktop source loading is unavailable in this browser.</p>}
        </aside></WorkspacePanel>
      </div>
    </div>
  );
}
