import { useEffect, useMemo, useRef, useState } from 'react';
import { call, native } from "../api";
import { downloadMedia } from '../machinimaCapture';
import { addHmvObjective, addHmvPlacement, addHmvTeleporterPair, canPlaceHmvSpawn, changeHmvObjectiveSlot, changeHmvTeleporterChannel, exportForerunnerTextHmv, exportForgeSidecar, FORGE_SIDECAR_LIMIT, hmvPlacementTag, importForgeSidecar, inspectForgeSidecar, removeForgeSidecar, showHmvDevices, showHmvMarkers, updateHmvAdvancedPose, updateHmvLayoutDetails, updateHmvPlacementProperties, updateHmvSpawnProperties } from '../forgeSidecar';
import { readHmv, HMV_LIMIT, HMV_NAME, HMV_OBJECTIVES, HMV_SPAWN_MODES, HMV_TELEPORTER_CHANNELS, hmvObjectiveDefinition, isHmvDeviceGroup, supportsChupathingyForge, supportsHmvMap, type ForgeLayoutTarget, type HmvObjectiveType, type HmvPlacementProperties, type HmvSpawnProperties } from '../forgeHmv';
import type { MapInspection, Project, SceneObject, Vec3 } from '../types';
import { isEditingText } from '../editorFlight';
import { readHistoryLimit } from '../historyPreferences';
import { validateSceneTransform } from '../sourcePreflight';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { verifyForerunnerLayout, verifyForerunnerCampaignScenery, verifyForerunnerHostPhysics, verifyForerunnerLivePlacement, verifyForerunnerLocalForge } from '../runtimeWorkbench';
import ForerunnerGuestForge from './ForerunnerGuestForge';
import { Notice, NumberField } from './ui';

export interface ForgeLivePreview {
  objectId: string;
  position: Vec3;
  rotation: Vec3;
  move: (position: Vec3) => void;
}

type LiveMove = { before: Vec3; after: Vec3 };
type LiveHistory = { past: LiveMove[]; future: LiveMove[] };

function isNextLiveRevision(before: string, after: string) {
  const revision = (value: string) => /^Spark Live (\d+)$/.exec(value)?.[1];
  const previous = revision(before);
  const next = revision(after);
  return previous !== undefined && next !== undefined && ((Number(previous) + 1) >>> 0) === Number(next);
}

export function supportsForgeLayout(project: Project, map: MapInspection) {
  return project.source?.sha256 === map.sha256 && !project.quickForge &&
    (map.header.version === 5 && map.header.scenarioType === 1 ||
      map.header.version === 609 && [0, 1].includes(map.header.scenarioType));
}

export default function ForgeSidecarPanel({ project, map, edit, selected, onSelect, onLivePreview, sourceDirty, savedSourceModifiedAt }: {
  project: Project;
  map: MapInspection;
  edit: (next: Project, description: string) => boolean | void;
  selected?: SceneObject;
  onSelect: (id: string | null) => void;
  onLivePreview: (preview: ForgeLivePreview | null) => void;
  sourceDirty: boolean;
  savedSourceModifiedAt?: string;
}) {
  const {active:workspaceActive} = useWorkspaceActivity();
  const current = useRef({project,map,selected});
  current.current = {project,map,selected};
  const ticket = useRef(0);
  useEffect(() => () => { ticket.current++; }, []);
  const [problem,setProblem] = useState('');
  const [checkingForge,setCheckingForge] = useState<ForgeLayoutTarget | null>(null);
  const [objectiveType, setObjectiveType] = useState<HmvObjectiveType>(0);
  const [recordIndex,setRecordIndex] = useState(-1);
  const layout = project.forgeSidecar;
  const summary = useMemo(() => {
    if (!layout) return null;
    try { return inspectForgeSidecar(layout,map); } catch { return null; }
  }, [layout,map]);
  const compatible = supportsForgeLayout(project, map);
  const canAddHmv = compatible && supportsHmvMap(map) && (!layout || layout.bytes);
  const selectedTag = canAddHmv && hmvPlacementTag(project, map, selected);
  const selectedSpawn = canAddHmv && canPlaceHmvSpawn(project, map, selected);
  const metadata = summary?.metadata;
  const records = summary?.advancedPlacements ?? [];
  const record = records.find(item => item.index === recordIndex) ?? records[0];
  const properties = selected && summary?.properties.get(selected.id);
  const selectedDevice = selectedTag && isHmvDeviceGroup(selectedTag.class);
  const spawn = summary?.spawns.find(row => row.id === selected?.id);
  const sceneIds = new Set(project.scene.map(object => object.id));
  const hiddenDevices = summary?.devices.filter(id => !sceneIds.has(id)) ?? [];
  const hiddenSpawns = summary?.spawns.filter(record => !sceneIds.has(record.id)) ?? [];
  const teleporters = summary?.teleporters ?? [];
  const endpoint = teleporters.find(record => record.id === selected?.id);
  const hiddenTeleporters = teleporters.filter(record => !sceneIds.has(record.id));
  const objectives = summary?.objectives ?? [];
  const objective = objectives.find(record => record.id === selected?.id);
  const objectiveDefinition = objective && hmvObjectiveDefinition(objective.properties.type);
  const hiddenObjectives = objectives.filter(record => !sceneIds.has(record.id));
  const visibleMarkers = (summary?.spawns.length ?? 0) - hiddenSpawns.length + teleporters.length - hiddenTeleporters.length
    + objectives.length - hiddenObjectives.length;
  const [live, setLive] = useState<{id: string; mode: 'local' | 'lan' | 'campaign'; group?: string; path?: string} | null>(null);
  const campaign = live?.mode === 'campaign';
  const liveOwned = useRef(false);
  const [positionDraft, setPositionDraft] = useState<Vec3|null>(null);
  const [liveHistory, setLiveHistory] = useState<LiveHistory>({past:[],future:[]});
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onLivePreview(null);
      if (liveOwned.current) {
        liveOwned.current = false;
        void call('exchange_forge_live', {projectId:project.id,stop:true}).catch(() => {});
      }
    };
  }, [project.id,onLivePreview]);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const [readbackPaused, setReadbackPaused] = useState(false);
  const readPaused = useRef(false);
  function setReadPaused(paused: boolean) {
    readPaused.current = paused;
    setReadbackPaused(paused);
  }
  const [observed, setObserved] = useState<number[] | null>(null);
  const nativeState = observed && readHmv(observed, map, campaign);
  const nativeCopy = nativeState && nativeState.objectRecords[0];
  const sceneCopies = project.scene.filter(item => summary?.properties.has(item.id));
  const placementClass = selectedTag && selectedTag.class;
  const mode = placementClass === 'scen' ? 'local'
    : placementClass === 'vehi' || placementClass === 'weap' || placementClass === 'eqip' ? 'lan' : null;
  const canConfigureLive = map.header.version === 5 && mode !== null && !!properties;
  const eligible = canConfigureLive && sceneCopies.length === 1
    && properties?.physics === 'fixed' && properties.placeAtStart && !properties.respawnSeconds;
  const original = selected && map.objects.find(object => object.id === selected.id);
  const campaignName = selected && project.source?.sha256 === map.sha256 && !project.quickForge
    && map.header.version === 5 && map.header.scenarioType === 0
    && selected.kind === 'Scenery' && !selected.sourceModel && selected.sourceOffset != null
    && original?.sourceOffset === selected.sourceOffset && original.tagId === selected.tagId
    ? map.authoredObjectNames?.[selected.id] : undefined;
  const isPose = (a: Vec3, b: Vec3) => a.every((value, axis) => Math.abs(value - b[axis]) < .001);
  const received = useRef(false);
  const liveRevision = useRef<string | null>(null);
  const pending = useRef<{desired: Vec3; revision: string; expires: number; move?: LiveMove; action?: 'move' | 'undo' | 'redo'} | null>(null);
  const gameRequest = (args: {expected?: number[]; layout?: number[]; stop?: boolean} = {}) =>
    call<number[] | null>('exchange_forge_live', {projectId:project.id,...args});

  useEffect(() => {
    if (!live) return;
    let active = true;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading || !active) return;
      reading = true;
      try {
        const bytes = await call<number[] | null>('exchange_forge_live', {projectId:project.id});
        if (!active) return;
        if (bytes) {
          const snapshot = readHmv(bytes, map, campaign);
          const [placement] = snapshot.objectRecords;
          if (snapshot.objectRecords.length !== 1 || !placement) throw Error('Expected one linked placement.');
          if (live.path && (placement.path.toLowerCase() !== live.path || placement.group !== live.group)) {
            throw Error('The game is showing a different Forge placement. Load the linked layout again.');
          }
          if (readPaused.current) {
            setReadPaused(false);
            setLiveStatus('Forerunner readback restored.');
          }
          setObserved(previous => previous?.length === bytes.length && previous.every((byte,index)=>byte===bytes[index]) ? previous : bytes);
          if (!received.current) {
            received.current = true;
            setLiveStatus('Linked to Forerunner. Move the selected placement in the viewport.');
          }
          const wait = pending.current;
          const revision = snapshot.details.description;
          const revisionAdvanced = liveRevision.current !== null && liveRevision.current !== revision;
          liveRevision.current = revision;
          if (wait && wait.revision !== revision) {
            pending.current = null;
            const accepted = isPose(snapshot.objectRecords[0].position, wait.desired)
              && isNextLiveRevision(wait.revision, revision);
            if (wait.move && accepted) {
              const move = wait.move;
              setLiveHistory(history => wait.action === 'undo'
                ? {past:history.past.slice(0,-1),future:[move,...history.future]}
                : wait.action === 'redo'
                  ? {past:[...history.past,move],future:history.future.slice(1)}
                  : {past:[...history.past,move].slice(-readHistoryLimit()),future:[]});
            }
            if (!accepted) {
              setLiveHistory({past:[],future:[]});
              setLiveStatus('The host reported a different revision. Earlier live Undo and Redo were cleared.');
            } else {
              setLiveStatus('Position accepted in Forerunner.');
            }
          } else if (revisionAdvanced) {
            setLiveHistory({past:[],future:[]});
            setLiveStatus('The game updated the placement. Earlier live Undo and Redo were cleared.');
          } else if (wait && Date.now() > wait.expires) {
            pending.current = null;
            setLiveStatus(campaign ? 'The host kept the last position. Check clearance and keep the campaign running.' : 'Forerunner kept the last position. Check clearance and keep the Forge session open.');
          }
        } else if (received.current && !readPaused.current) {
          setReadPaused(true);
          setLiveStatus('Forerunner readback paused. Waiting for the linked placement.');
        }
      } catch (reason) {
        if (active) {
          setReadPaused(true);
          setLiveStatus('Forerunner readback paused. '+String(reason));
        }
      } finally {
        reading = false;
      }
    }, 200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [live, campaign, map, project.id]);

  function sendLivePosition(position: Vec3, action: 'move' | 'undo' | 'redo' = 'move', entry?: LiveMove) {
    if (!live || current.current.selected?.id !== live.id || readPaused.current || !observed || !nativeCopy || !nativeState || pending.current) return;
    if (isPose(position,nativeCopy.position)) return;
    const expected = action === 'undo' ? entry?.after : action === 'redo' ? entry?.before : nativeCopy.position;
    if (!expected || !isPose(expected,nativeCopy.position)) {
      setLiveStatus('The game moved the placement. Check its current position before continuing.');
      return;
    }
    try {
      const requestLayout = readHmv(observed,map,campaign);
      requestLayout.write(nativeCopy.index,position,nativeCopy.rotation);
      const request = {
        desired:position, revision:nativeState.details.description, expires:Date.now()+2500,
        move:entry ?? {before:nativeCopy.position,after:position}, action,
      };
      pending.current = request;
      setLiveStatus('Checking position in Forerunner…');
      void gameRequest({expected:observed,layout:Array.from(requestLayout.finish())}).catch(reason=>{
        if (pending.current === request) {
          pending.current = null;
          setLiveStatus(String(reason));
        }
      });
    } catch (reason) {
      setLiveStatus(String(reason));
    }
  }

  useEffect(() => {
    if (!live || !nativeCopy) return;
    setPositionDraft(nativeCopy.position);
    onLivePreview({objectId:live.id,position:nativeCopy.position,rotation:nativeCopy.rotation,move:sendLivePosition});
  }, [live, campaign, observed, onLivePreview]);

  function liveHistoryAction(action: 'undo' | 'redo') {
    const entry = action === 'undo' ? liveHistory.past.at(-1) : liveHistory.future[0];
    if (entry) sendLivePosition(action === 'undo' ? entry.before : entry.after, action, entry);
  }

  useEffect(() => {
    if (!workspaceActive || !live || selected?.id !== live.id) return;
    function key(event: KeyboardEvent) {
      const direction = event.key.toLowerCase();
      if (!(event.ctrlKey || event.metaKey) || event.altKey || (direction !== 'z' && direction !== 'y')) return;
      const target = event.target;
      const numeric = target instanceof HTMLInputElement && target.type === 'number'
        && !!target.closest('.forge-live-controls');
      if (!numeric && isEditingText(target)) return;
      if (target instanceof Element &&
        target.closest('.gs-render-features,.gs-world-environment-panel,[role="menu"]')) return;
      // With a live placement selected, even an empty or pending history owns
      // the shortcut. Falling through would undo an unrelated source edit.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) liveHistoryAction(direction === 'y' || event.shiftKey ? 'redo' : 'undo');
    }
    document.addEventListener('keydown',key,true);
    return () => document.removeEventListener('keydown',key,true);
  }, [workspaceActive, campaign, live?.id, selected?.id, observed, liveHistory, map, project.id]);

  const liveSource = live && selected?.id === live.id ? project.scene.find(object => object.id === live.id) : undefined;
  const canKeepPosition = liveSource && nativeCopy && !isPose(liveSource.position, nativeCopy.position);

  function keepLivePosition() {
    if (!liveSource || readPaused.current || !nativeCopy || !canKeepPosition || pending.current) return;
    const placement = {...liveSource, position:nativeCopy.position};
    try {
      validateSceneTransform(placement);
      if (edit({...project,scene:project.scene.map(item=>item.id===placement.id ? placement : item)},
        'Keep game position for '+placement.name) !== false) {
        setLiveStatus(campaign ? 'Position copied to the project. Save and rebuild to use it in a new game.'
          : 'Position copied to the layout. Save to keep it in Spark.');
      }
    } catch (reason) {
      setLiveStatus(String(reason));
    }
  }

  async function startCampaign() {
    if (!selected || !campaignName) return;
    setLiveBusy(true);
    try {
      const profile = await verifyForerunnerCampaignScenery();
      if (!mounted.current || current.current.project !== project || current.current.selected?.id !== selected.id) {
        throw Error('The selected scenery changed. Start Live Link again.');
      }
      await call('start_forge_live',{projectId:project.id,registrationId:profile.id,layout:[],campaignObjectId:selected.id});
      if (!mounted.current) {
        await gameRequest({stop:true});
        return;
      }
      liveOwned.current = true;
      onLivePreview({
        objectId:selected.id,position:selected.position,rotation:selected.rotation,
        move:()=>setLiveStatus('Wait for the host to report the scenery position.'),
      });
      received.current = false;
      setReadPaused(false);
      liveRevision.current = null;
      pending.current = null;
      setObserved(null);
      setLiveHistory({past:[],future:[]});
      setLive({id:selected.id,mode:'campaign'});
      setLiveStatus('Host the matching campaign under Create Game → LAN. Join the guest through Join Game → LAN.');
    } catch (reason) {
      setLiveStatus(String(reason));
    } finally {
      setLiveBusy(false);
    }
  }

  async function startLive() {
    if (!selected || !eligible || !mode) return;
    setLiveBusy(true);
    try {
      const target = mode === 'lan' ? 'forerunner-host-physics' : 'forerunner-local';
      const bytes = exportForgeSidecar(project, map, target);
      if (typeof bytes === 'string') throw Error('Choose the binary HMV layout.');
      const layout = readHmv(Array.from(bytes), map);
      const record = layout.objectRecords[0];
      if (layout.recordsCount !== 1 || layout.objectRecords.length !== 1 || record.group !== placementClass
        || record.properties.physics !== 'fixed') throw Error('Live Link needs one fixed placement from this map.');
      const profile = await verifyForerunnerLivePlacement(mode);
      if (!mounted.current || current.current.project !== project || current.current.selected?.id !== selected.id) {
        throw Error('The placement changed. Start Live Link again with the current layout.');
      }
      await call('start_forge_live', {projectId:project.id, registrationId:profile.id, layout:Array.from(bytes)});
      if (!mounted.current) {
        await gameRequest({stop:true});
        return;
      }
      liveOwned.current = true;
      pending.current = null;
      setLiveHistory({past:[],future:[]});
      liveRevision.current = null;
      setPositionDraft(null);
      onLivePreview({objectId:selected.id, position:selected.position, rotation:selected.rotation,
        move:() => setLiveStatus('Wait for the game to report the linked placement.')});
      received.current = false;
      setReadPaused(false);
      setObserved(null);
      setLive({id:selected.id,mode,group:record.group,path:record.path.toLowerCase()});
      setLiveStatus(mode === 'lan'
        ? 'Choose Forge → Create Session on the matching map. Join the guest over LAN, then use Forge Tools → Load Layout (.HMV) on the host.'
        : 'Open the matching map in Local Forge, then choose Forge Tools → Load Layout (.HMV).');
    } catch (reason) {
      setLiveStatus(String(reason));
    } finally {
      setLiveBusy(false);
    }
  }

  async function stopLive() {
    try {
      await gameRequest({stop:true});
      liveOwned.current = false;
      onLivePreview(null);
      pending.current = null;
      setReadPaused(false);
      setObserved(null);
      setLive(null);
      setLiveStatus('Forerunner Live Link ended.');
    } catch (reason) {
      setLiveStatus(String(reason));
    }
  }

  if (campaignName || campaign) {
    const undo = liveHistory.past.at(-1), redo = liveHistory.future[0];
    const build = project.builds.filter(item=>item.status==='validated' && item.output && item.sha256).at(-1);
    const savedDate = savedSourceModifiedAt ? new Date(savedSourceModifiedAt) : null;
    const gameRevision = campaign && nativeState ? nativeState.details.description : null;
    return <section aria-label="Campaign Live Link" className="forge-sidecar-panel campaign-live-controls forge-live-controls">
      <strong>Campaign Live Link</strong>
      <div className="campaign-revisions" aria-label="Campaign revisions" role="group">
        <small>Saved source {savedDate && Number.isFinite(savedDate.getTime())
          ? <time dateTime={savedSourceModifiedAt}>{savedDate.toLocaleString()}</time>
          : 'unavailable'}{sourceDirty && ' · Unsaved changes'}</small>
        <small>Compiled project map {build?.sha256
          ? <span title={build.sha256}>{build.target} · {build.sha256.slice(0,8)}</span>
          : 'None yet'}</small>
        <small>Running game {gameRevision
          ? <span title={map.sha256}>{map.header.name} · stock Xbox · {gameRevision}</span>
          : campaign ? 'Waiting for host readback' : 'Disconnected'}</small>
      </div>
      {campaign ? <>
        <button type="button" onClick={()=>void stopLive()}>Stop Live Link</button>
        <button type="button" disabled={readbackPaused||!!pending.current||!undo} aria-keyshortcuts="Control+Z Meta+Z" onClick={()=>liveHistoryAction('undo')}>Undo campaign move</button>
        <button type="button" disabled={readbackPaused||!!pending.current||!redo} aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" onClick={()=>liveHistoryAction('redo')}>Redo campaign move</button>
        {nativeCopy && <small>Game position {nativeCopy.position.map(value=>value.toFixed(3)).join(', ')}</small>}
        {nativeCopy && positionDraft && liveSource && <>
          <small>Project position {liveSource.position.map(value=>value.toFixed(3)).join(', ')}</small>
          <button type="button" disabled={readbackPaused||!!pending.current||!canKeepPosition} onClick={keepLivePosition}>
            Keep game position in project
          </button>
          <div className="vector-fields">{(['X','Y','Z'] as const).map((axis,index)=>
            <NumberField key={axis} label={'Campaign position '+axis} value={positionDraft[index]}
              onCommit={value=>setPositionDraft(previous=>previous ? previous.map((coordinate,i)=>i===index?value:coordinate) as Vec3 : null)}/>
          )}</div>
          <button type="button" disabled={readbackPaused||!!pending.current} onClick={()=>sendLivePosition(positionDraft)}>
            Apply campaign position
          </button>
        </>}
      </> : <button type="button" disabled={liveBusy} onClick={()=>void startCampaign()}>Start private campaign Live Link</button>}
      {liveStatus && <p role="status">{liveStatus}</p>}
    </section>;
  }

  if (!compatible && !layout && !live) return <p className="subtle">Select named scenery to use Campaign Live Link.</p>;

  async function open(file: File, replaceCurrent: boolean) {
    const request = ++ticket.current;
    const snapshot = current.current;
    setProblem('');
    try {
      const hmv = HMV_NAME.test(file.name);
      if (!(hmv ? file.size <= HMV_LIMIT : /\.txt$/i.test(file.name) && file.size <= FORGE_SIDECAR_LIMIT)) {
        throw Error('Choose an OpenCE Forge .txt (up to 1 MiB) or a Forge .hmv (up to 64 KiB).');
      }
      const bytes = await file.arrayBuffer();
      const input = hmv ? new Uint8Array(bytes) : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      if (request !== ticket.current) return;
      const latest = current.current;
      if (latest.map.sha256 !== snapshot.map.sha256) throw Error('The base map changed. Choose the layout again.');
      if (replaceCurrent && latest.project !== snapshot.project) {
        throw Error('The project changed while reading this file. Choose the replacement again.');
      }
      const result = importForgeSidecar(latest.project, latest.map, file.name, input, replaceCurrent);
      const priorSelection = latest.project.scene.find(row => row.id === latest.selected?.id);
      edit(result.project, replaceCurrent ? 'Replace Forge layout' : 'Import Forge layout');
      if (replaceCurrent && priorSelection && !result.project.scene.includes(priorSelection)) onSelect(null);
    } catch (error) {
      if (request === ticket.current) setProblem(String(error));
    }
  }

  function addPlacement() {
    if (!selected) return;
    try {
      ticket.current++;
      const result = addHmvPlacement(project, map, selected);
      edit(result.project, layout ? 'Add Forge placement' : 'Create Forge layout');
      onSelect(result.selectedId);
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  const [sentProfile,setSentProfile] = useState('');
  const [transferBusy,setTransferBusy] = useState(false);
  const [transferStatus,setTransferStatus] = useState('');
  const [transfer,setTransfer] = useState<{
    project:Project; registrationId:string; layout:number[]; review?:string; exists?:boolean; hosted?:boolean;
  }|null>(null);
  const [hosted,setHosted] = useState(false);
  useEffect(()=>{setTransfer(null);setTransferStatus('');setSentProfile('');},[project,map,hosted,live]);

  async function checkTransfer(receive:boolean){
    const request=++ticket.current;
    setTransferBusy(true);setProblem('');setTransfer(null);setTransferStatus('');setSentProfile('');
    try {
      if(!receive && hosted && summary?.forerunner?.hasScenery)throw Error('Hosted Forge cannot load scenery. Choose Local Forge.');
      const target=hosted && summary?.forerunnerHostPhysicsIssue===null ? 'forerunner-host-physics'
        : hosted ? 'forerunner' : 'forerunner-local';
      const profile=receive || target==='forerunner' ? await verifyForerunnerLayout()
        : hosted ? await verifyForerunnerHostPhysics() : await verifyForerunnerLocalForge(summary?.forerunnerLocalNeedsPhysics);
      if(ticket.current!==request || current.current.project!==project) return;
      const args={projectId:project.id,registrationId:profile.id,expectedSha256:map.sha256};
      if(receive){
        const {layout:bytes}=await call<{layout:number[]}>('exchange_forge_layout',{...args,action:'receive'});
        if(ticket.current!==request || current.current.project!==project)return;
        importForgeSidecar(project,map,'forerunner.hmv',Uint8Array.from(bytes),!!layout);
        setTransfer({project,registrationId:profile.id,layout:bytes});
      }else{
        const output=exportForgeSidecar(project,map,target);
        if(typeof output==='string')throw Error('Create or import a binary Forge layout first.');
        const bytes=Array.from(output);
        const result=await call<{review:string;exists:boolean}>('exchange_forge_layout',{...args,action:'review',layout:bytes});
        if(ticket.current!==request || current.current.project!==project)return;
        setTransfer({project,registrationId:profile.id,layout:bytes,hosted,...result});
      }
    }catch(e){if(ticket.current===request)setProblem(String(e));}
    finally{setTransferBusy(false);}
  }

  async function applyTransfer(){
    if(!transfer || transfer.project!==current.current.project || live || transferBusy)return;
    setTransferBusy(true);setProblem('');
    try{
      if(transfer.review){
        const result=await call<{backup?:string}>('exchange_forge_layout',{projectId:project.id,
          registrationId:transfer.registrationId,expectedSha256:map.sha256,action:'send',
          layout:transfer.layout,review:transfer.review});
        setSentProfile(transfer.registrationId);
        setTransferStatus('Sent. Launch Forerunner from Spark. Open '+map.header.name+' in '+
          (transfer.hosted?'hosted Forge':'Local Forge')+' and choose Forge Tools → Load Layout (.HMV).'+
          (result.backup?' Previous import backed up at '+result.backup:''));
      }else{
        const result=importForgeSidecar(project,map,'forerunner.hmv',Uint8Array.from(transfer.layout),!!layout);
        if(edit(result.project,'Recover Forerunner Forge layout')===false)throw Error('Use the editing window to import this layout.');
        if(selected && !result.project.scene.includes(selected))onSelect(null);
      }
    }catch(e){setProblem(String(e));}
    finally{setTransfer(null);setTransferBusy(false);}
  }

  async function exportForerunner(target: ForgeLayoutTarget) {
    const snapshot = current.current;
    const request = ticket.current;
    setProblem('');
    try {
      if (target !== 'forerunner') {
        setCheckingForge(target);
        if (target === 'forerunner-host-physics') await verifyForerunnerHostPhysics();
        else await verifyForerunnerLocalForge(summary?.forerunnerLocalNeedsPhysics);
      }
      if (request !== ticket.current) return;
      if (snapshot.project !== current.current.project || snapshot.map !== current.current.map) {
        throw Error('The Forge layout changed during the runtime check. Export the current layout again.');
      }
      const output = exportForgeSidecar(snapshot.project, snapshot.map, target);
      if (typeof output !== 'string') downloadMedia('import.hmv', new Blob([Uint8Array.from(output).buffer]));
    } catch (error) {
      if (request === ticket.current) setProblem(String(error));
    } finally {
      if (target !== 'forerunner') setCheckingForge(null);
    }
  }

  function changeProperties(patch: Partial<HmvPlacementProperties>) {
    if (!selected || !properties) return;
    try {
      const next = updateHmvPlacementProperties(project, map, selected, { ...properties, ...patch });
      if (next !== project) edit(next, 'Change Forge placement properties');
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function changeSpawn(patch: Partial<HmvSpawnProperties>) {
    if (!selected || !spawn) return;
    try {
      const next = updateHmvSpawnProperties(project, map, selected, { ...spawn.properties, ...patch });
      if (next !== project) edit(next, 'Change Forge player spawn');
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function addTeleporters() {
    if (!selected) return;
    try {
      ticket.current++;
      const result = addHmvTeleporterPair(project, map, selected);
      edit(result.project, 'Add Forge teleporter pair');
      onSelect(result.selectedId);
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function changeTeleportChannel(channel: number) {
    if (!selected || !endpoint) return;
    try {
      const next = changeHmvTeleporterChannel(project, map, selected, channel);
      if (next !== project) edit(next, 'Move linked teleporters to another channel');
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function addObjective() {
    if (!selected) return;
    try {
      ticket.current++;
      const result = addHmvObjective(project, map, selected, objectiveType);
      edit(result.project, 'Add Forge objective');
      onSelect(result.selectedId);
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function changeObjectiveSlot(slot: number) {
    if (!selected || !objective) return;
    try {
      const next = changeHmvObjectiveSlot(project, map, selected, slot);
      if (next !== project) edit(next, 'Change Forge objective index');
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  function showMarkers(kind: 'spawns' | 'teleporters' | 'objectives') {
    const missing = { spawns: hiddenSpawns, teleporters: hiddenTeleporters, objectives: hiddenObjectives }[kind];
    try {
      const next = showHmvMarkers(project, map, kind);
      if (next !== project && missing.length) {
        edit(next, 'Show Forge ' + kind);
        onSelect(missing[0].id);
      }
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  }

  return <section className="forge-sidecar-panel" aria-label="Forge layouts">
    {(canConfigureLive || live) && <section aria-label="Forerunner Live Link" className="forge-live-controls">
      <strong>Forerunner Live Link</strong>
      <p>{(live?.mode ?? mode) === 'lan'
        ? 'Move one fixed vehicle, weapon or equipment copy in a private LAN Forge session.'
        : 'Move one fixed scenery copy in Local Forge.'} Move the selected placement in the viewport or set its position here. Keep an accepted position to save it in the layout.</p>
      {!live ? <>
        {!eligible && (sceneCopies.length!==1
          ? <small>Live Link works with one layout object. Use a separate single-object layout to keep this one intact.</small>
          : <button type="button" disabled={liveBusy} onClick={()=>changeProperties({physics:'fixed',placeAtStart:true,respawnSeconds:0})}>
              Use fixed physics, place at start and disable respawn
            </button>)}
        <button type="button" disabled={!eligible || liveBusy} onClick={()=>void startLive()}>
        {mode === 'lan' ? 'Start private LAN Live Link' : 'Start private Live Link'}
      </button></>
        : <>
          <button type="button" onClick={()=>void stopLive()}>Stop Live Link</button>
          <div className="button-row">
            <button type="button" disabled={!liveSource || readbackPaused || !!pending.current || !liveHistory.past.length}
              onClick={()=>liveHistoryAction('undo')}>Undo live move</button>
            <button type="button" disabled={!liveSource || readbackPaused || !!pending.current || !liveHistory.future.length}
              onClick={()=>liveHistoryAction('redo')}>Redo live move</button>
          </div>
          {nativeCopy && liveSource && positionDraft && <>
            <small>Layout position {liveSource.position.map(value=>value.toFixed(2)).join(', ')}</small>
            <div className="vector-fields">{(['X','Y','Z'] as const).map((axis,index)=>
              <NumberField key={axis} label={'Live position '+axis} value={positionDraft[index]}
                onCommit={value=>setPositionDraft(previous=>previous ? previous.map((coordinate,i)=>i===index?value:coordinate) as Vec3 : null)}/>
            )}</div>
            <div className="button-row">
              <button type="button" disabled={readbackPaused || !!pending.current || isPose(positionDraft, nativeCopy.position)}
                onClick={()=>sendLivePosition(positionDraft)}>Apply live position</button>
              <button type="button" disabled={readbackPaused || !!pending.current || !canKeepPosition}
                onClick={keepLivePosition}>Keep game position in layout</button>
            </div>
          </>}
        </>}
      {nativeCopy && <small>Game position {nativeCopy.position.map(value=>value.toFixed(2)).join(', ')}</small>}
      {liveStatus && <p role="status">{liveStatus}</p>}
      <small>Tag edits, geometry and collision changes use the native build workflow.</small>
    </section>}
    {canAddHmv && <>
      <button type="button" disabled={!selectedTag && !selectedSpawn} onClick={addPlacement}>
        {selectedSpawn ? (layout ? 'Add selected spawn to HMV' : 'Create HMV from selected spawn')
          : (layout ? 'Add selected object to HMV' : 'Create HMV from selected object')}
      </button>
      {!selectedTag && !selectedSpawn && <p className="subtle">Select a player spawn or unscaled object from this map.</p>}
      {selectedDevice && <p className="subtle">Forge places this device with its tag defaults. For linked switches, power groups or scripts, edit the scenario’s native device placements.</p>}
    </>}

    {canAddHmv && map.header.scenarioType === 1 && <>
      <button type="button" disabled={!selected} onClick={addTeleporters}>
        Add teleporter pair near selection
      </button>
      <div className="button-row">
        <select aria-label="Forge objective type" value={objectiveType} onChange={event => {
          const definition = hmvObjectiveDefinition(Number(event.target.value));
          if (definition) setObjectiveType(definition.type);
        }}>
          {HMV_OBJECTIVES.map(definition => <option key={definition.type} value={definition.type}>{definition.name}</option>)}
        </select>
        <button type="button" disabled={!selected} onClick={addObjective}>Add objective near selection</button>
      </div>
    </>}
    {compatible && selected && properties && <fieldset key={selected.id} disabled={live?.id===selected.id}>
      <legend>Placement properties</legend>
      <label className="field-label">Team
        <select value={properties.team} onChange={event => changeProperties({ team: Number(event.target.value) })}>
          <option value={-1}>Unassigned</option>
          <option value={0}>Red</option>
          <option value={1}>Blue</option>
          {[2, 3, 4, 5, 6, 7].map(team => <option key={team} value={team}>Team {team}</option>)}
        </select>
      </label>
      <label className="field-label">Respawn delay (seconds)
        <NumberField label="Respawn delay (seconds)" value={properties.respawnSeconds} min={0} max={600} step={1}
          onCommit={respawnSeconds => changeProperties({ respawnSeconds })} />
      </label>
      <label><input type="checkbox" checked={properties.placeAtStart}
        onChange={event => changeProperties({ placeAtStart: event.target.checked })} /> Place at start</label>
      <label className="field-label">Physics
        <select value={properties.physics} onChange={event => changeProperties({ physics: event.target.value as HmvPlacementProperties['physics'] })}>
          <option value="normal">Normal</option>
          <option value="fixed">Fixed</option>
          <option value="phased">Phased</option>
        </select>
      </label>
    </fieldset>}
    {compatible && spawn && <fieldset key={spawn.id}>
      <legend>Player spawn properties</legend>
      <label className="field-label">Spawn team
        <select value={spawn.properties.team} onChange={event => changeSpawn({ team: Number(event.target.value) })}>
          <option value={-1}>Any team</option>
          <option value={0}>Red</option>
          <option value={1}>Blue</option>
        </select>
      </label>
      <label><input type="checkbox" checked={spawn.properties.initial}
        onChange={event => changeSpawn({ initial: event.target.checked })} /> Initial spawn</label>
      <p className="subtle">Select the game types that use this spawn. Clear all to include every game type.</p>
      <div aria-label="Spawn game types" role="group">
        {HMV_SPAWN_MODES.map((mode, index) => <label key={mode}>
          <input type="checkbox" checked={!!(spawn.properties.modes & (1 << index))} onChange={() => changeSpawn({
            modes: spawn.properties.modes ^ (1 << index),
          })} /> {mode}
        </label>)}
      </div>
    </fieldset>}
    {compatible && endpoint && <fieldset key={endpoint.id}>
      <legend>Teleporter properties</legend>
      <p>{endpoint.role === 'sender' ? 'Sender' : 'Receiver'}</p>
      <label className="field-label">Channel for linked endpoints
        <select value={endpoint.channel} onChange={event => changeTeleportChannel(Number(event.target.value))}>
          {Array.from({ length: HMV_TELEPORTER_CHANNELS }, (_, channel) => (
            <option key={channel} value={channel}
              disabled={channel !== endpoint.channel && teleporters.some(record => record.channel === channel)}>
              Channel {channel + 1}
            </option>
          ))}
        </select>
      </label>
      <p className="subtle">Move the sender and receiver into place separately. Changing the channel moves their entire linked group.</p>
    </fieldset>}
    {compatible && objective && objectiveDefinition && <fieldset key={objective.id}>
      <legend>{objectiveDefinition.name}</legend>
      <label className="field-label">{objectiveDefinition.slotLabel}
        <select value={objective.properties.slot} onChange={event => changeObjectiveSlot(Number(event.target.value))}>
          {Array.from({ length: objectiveDefinition.slots }, (_, slot) => (
            <option key={slot} value={slot}>{objectiveDefinition.type === 0 ? (slot === 0 ? 'Red' : 'Blue') : slot + 1}</option>
          ))}
        </select>
      </label>
      {objectiveDefinition.type === 8 && <p className="subtle">Give the points around one hill the same hill number.</p>}
    </fieldset>}
    {layout ? <>
      <p>{metadata && <><strong>{metadata.details.title}</strong> · </>}{layout.name}</p>
      {compatible && metadata && <details>
        <summary>Layout details</summary>
        <form key={JSON.stringify(metadata)} onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          try {
            const next = updateHmvLayoutDetails(project, map, {
              title: String(values.get('title') ?? ''),
              author: String(values.get('author') ?? ''),
              description: String(values.get('description') ?? ''),
            });
            if (next !== project) edit(next, 'Edit Forge layout details');
            setProblem('');
          } catch (error) { setProblem(String(error)); }
        }}>
          <label className="field-label">Layout title
            <input name="title" defaultValue={metadata.details.title} required maxLength={31} />
          </label>
          <label className="field-label">Layout author
            <input name="author" defaultValue={metadata.details.author} maxLength={31} />
          </label>
          <label className="field-label">Layout description
            <input name="description" defaultValue={metadata.details.description} maxLength={127} />
          </label>
          {metadata.date && <p className="subtle">Saved in Forge on {metadata.date}</p>}
          <p className="subtle">The title and author each allow 31 UTF-8 bytes. The description allows 127.</p>
          <button type="submit">Apply layout details</button>
        </form>
      </details>}
      {summary&&<p role="status">{summary.editable + visibleMarkers - hiddenDevices.length} editable placements · {summary.retained - visibleMarkers + hiddenDevices.length} other records preserved.</p>}
      {summary?.hmvCompatibility && summary.hmvCompatibility.version > 7 && (
        <p className="subtle">
          Chupathingy HMV {summary.hmvCompatibility.version}.
          {summary.hmvCompatibility.preservedFeatures.length > 0 &&
            <> Preserved in the full layout copy: {summary.hmvCompatibility.preservedFeatures.map(feature => `${feature.count} ${feature.label}`).join(', ')}.</>}
          {' '}Choose Export Forge layout copy to keep the full layout.
        </p>
      )}
      {record && <details>
        <summary>Edit advanced Forge placements</summary>
        <label className="field-label">Advanced record
          <select value={record.index} onChange={event=>setRecordIndex(Number(event.target.value))}>
            {records.map(item=><option key={item.index} value={item.index}>#{item.index + 1} · {item.label}{item.path ? ' · '+item.path : ''}</option>)}
          </select>
        </label>
        <form key={JSON.stringify(record)} onSubmit={event=>{
          event.preventDefault();
          const fields=new FormData(event.currentTarget);
          try {
            const read=(name:string)=>Number(fields.get(name));
            const next=updateHmvAdvancedPose(project,map,record.index,{
              position:[read('X'),read('Y'),read('Z')], yaw:read('Yaw')*Math.PI/180,
            });
            if(next!==project)edit(next,'Move '+record.label+' · #'+(record.index+1));
            setProblem('');
          } catch (error) {setProblem(String(error));}
        }}>
          {(['X','Y','Z','Yaw'] as const).map((name,index)=><label className="field-label" key={name}>
            {name === 'Yaw' ? 'Yaw (degrees)' : name}
            <input type="number" name={name} required step="any"
              defaultValue={index<3 ? record.position[index] : record.yaw*180/Math.PI}/>
          </label>)}
          <button type="submit">Apply advanced placement</button>
        </form>
      </details>}
      {!!hiddenDevices.length && <button type="button" onClick={() => {
        try {
          const next = showHmvDevices(project, map);
          if (next !== project) {
            edit(next, 'Show Forge devices');
            onSelect(hiddenDevices[0]);
          }
          setProblem('');
        } catch (error) { setProblem(String(error)); }
      }}>Show layout devices</button>}
      {!!hiddenSpawns.length && <button type="button" onClick={() => showMarkers('spawns')}>Show layout spawns</button>}
      {!!hiddenTeleporters.length && <button type="button" onClick={() => showMarkers('teleporters')}>Show layout teleporters</button>}
      {!!hiddenObjectives.length && <button type="button" onClick={() => showMarkers('objectives')}>Show layout objectives</button>}
      <p className="subtle">Move or rotate placements, then export a separate layout copy for the matching base map. {layout.bytes && 'Use Duplicate or Remove in Transform. Position markers and adjust yaw.'}</p>
      {summary?.forerunner && supportsChupathingyForge(map) && <p className="subtle">In Chupathingy’s local Forge, put the HMV in <code>forge/{summary.forerunner.mapName}/</code> under the game’s save folder, then select it in Multiplayer → Forge. Use the matching Xbox map.</p>}
      <button type="button" disabled={!compatible || !summary} onClick={()=>{
        try {
          const output = exportForgeSidecar(project,map);
          if (typeof output === 'string') {
            downloadMedia(layout.name.slice(0,-4)+'-spark.txt',new Blob([output],{type:'text/plain;charset=utf-8'}));
          } else {
            downloadMedia(layout.name.slice(0,-4).slice(0,22)+'-spark.hmv',new Blob([Uint8Array.from(output).buffer]));
          }
          setProblem('');
        } catch (error) { setProblem(String(error)); }
      }}>Export Forge layout copy</button>
      {summary?.hmvConversionIssue !== undefined && <div>
        <button type="button" disabled={!compatible || summary.hmvConversionIssue !== null} onClick={() => {
          try {
            const { bytes, name } = exportForerunnerTextHmv(project, map);
            downloadMedia(name, new Blob([Uint8Array.from(bytes).buffer]));
            setProblem('');
          } catch (error) { setProblem(String(error)); }
        }}>Export text layout as HMV</button>
        <p className="subtle">{summary.hmvConversionIssue ?? (supportsChupathingyForge(map)
          ? 'Use the HMV in Chupathingy’s local Forge on the exact Xbox map. Put it in the map’s folder under forge in the game’s save directory.'
          : 'Use this HMV with the exact base map in an HMV-capable runtime. Forerunner’s Forge Tools expects the file as import.hmv.')}</p>
      </div>}
      {summary?.forerunner && <div>
        <button type="button" disabled={!compatible || !!checkingForge || !!summary.forerunner.issue}
          onClick={() => void exportForerunner('forerunner')}>Export for Forerunner</button>
        {(summary.devices.length > 0 || summary.forerunnerLocalNeedsPhysics) && summary.forerunnerLocalIssue === null && <>
          <button type="button" disabled={!compatible || !!checkingForge}
            onClick={() => void exportForerunner('forerunner-local')}>{checkingForge === 'forerunner-local' ? 'Checking Local Forge…' : 'Export for Forerunner Local Forge'}</button>
          <p className="subtle">Put <code>import.hmv</code> in <code>forge/{summary.forerunner.mapName}/</code> under the reviewed runtime’s save folder. Open <strong>Forge → Local Forge</strong> on the exact map, then choose <strong>Forge Tools → Load Layout (.HMV)</strong>.{summary.forerunnerLocalNeedsPhysics && ' Fixed and Phased physics require a reviewed runtime with local physics support.'}</p>
        </>}
        {summary.forerunnerHostPhysicsIssue === null && <>
          <button type="button" disabled={!compatible || !!checkingForge} onClick={() => void exportForerunner('forerunner-host-physics')}>
            {checkingForge === 'forerunner-host-physics' ? 'Checking hosted Forge…' : 'Export for Forerunner hosted physics'}
          </button>
          <p className="subtle">Put <code>import.hmv</code> in <code>forge/{summary.forerunner.mapName}/</code> under the host’s save folder. Load it from <strong>Forge Tools → Load Layout (.HMV)</strong> on the matching map. Each guest needs a build that supports hosted Forge physics.</p>
        </>}
        {compatible && map.header.scenarioType === 1 && !summary.forerunner.hasScenery
          && (!summary.forerunner.issue || summary.forerunnerHostPhysicsIssue === null) &&
          <ForerunnerGuestForge key={`${map.sha256}:${summary.forerunnerLocalNeedsPhysics}`}
            requiresPhysics={summary.forerunnerLocalNeedsPhysics} />}
        <p className="subtle">{summary.forerunner.issue ?? <>Copy <code>import.hmv</code> to <code>forge/{summary.forerunner.mapName}/</code> in the save folder of a Forerunner build with HMV support. In an empty Forge session on this map, choose <strong>Forge Tools → Load Layout (.HMV)</strong>.{summary.forerunner.hasScenery && ' A network host cannot load layouts with scenery.'}</>}</p>
      </div>}
      <button type="button" onClick={()=>{
        ticket.current++;
        edit(removeForgeSidecar(project),'Remove imported Forge layout');
        setProblem('');
      }}>Remove layout from project</button>
    </> : null}
    {native && compatible && map.header.version===5 && !live && <fieldset disabled={transferBusy}>
      <legend>Forerunner · {map.header.name}</legend>
      <small>Uses the profile launched from Spark. In Forge Tools, choose Save Layout (.HMV) to bring game edits back.</small>
      <div className="button-row">
        <button type="button" onClick={()=>void checkTransfer(true)}>Read game save</button>
        {summary?.forerunner && <>
          <select aria-label="Forge destination" value={hosted?'host':'local'} onChange={e=>setHosted(e.target.value==='host')}>
            <option value="local">Local Forge</option><option value="host">Hosted Forge</option>
          </select>
          <button type="button" onClick={()=>void checkTransfer(false)}>Send to Forge…</button>
        </>}
      </div>
      {transferBusy && <small role="status">Checking the map and layout…</small>}
      {transfer && transfer.project===project && <div>
        <p>{transfer.layout[52]+256*transfer.layout[53]} placements · {transfer.review ?
          transfer.exists?'Back up and replace the current import? Your game save stays intact.':'Prepare this layout for the game?':
          layout?'Replace the editor layout? Undo restores your edits.':'Add this saved layout to the editor?'}</p>
        <div className="button-row">
          <button type="button" onClick={()=>void applyTransfer()}>{transfer.review?'Confirm send':'Apply game save'}</button>
          <button type="button" onClick={()=>setTransfer(null)}>Cancel</button>
        </div>
      </div>}
      {sentProfile && <button type="button" onClick={async()=>{
        setTransferBusy(true);setProblem('');
        try{
          const warnings=await call<string>('launch_registered_runtime',{runtimeId:'openCe',expectedRegistrationId:sentProfile});
          setSentProfile('');if(warnings)setTransferStatus(previous=>previous+' '+warnings);
        }catch(e){setProblem(String(e));}finally{setTransferBusy(false);}
      }}>Launch Forerunner</button>}
      {transferStatus && <p role="status" style={{overflowWrap:'anywhere'}}>{transferStatus}</p>}
    </fieldset>}
    {compatible && <label key={layout ? 'replace-layout' : 'import-layout'}>
      {layout ? 'Replace current Forge layout' : 'Import Forge layout'}
      <input type="file" accept={map.header.scenarioType === 1 ? '.txt,.hmv' : '.hmv'} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void open(file, !!layout);
      }}/>
    </label>}
    {compatible && layout && <p className="subtle">Choose an updated layout for this base map. Undo restores the previous layout and its edits.</p>}
    {layout && !summary && <Notice tone="error">Open the matching preserved map and check the layout before exporting.</Notice>}
    {problem&&<Notice tone="error">{problem}</Notice>}
  </section>;
}
