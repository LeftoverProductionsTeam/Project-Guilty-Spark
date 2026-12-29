import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { call, native } from '../api';
import { useMapState } from '../mapSession';
import { beginProjectMutation } from '../projectMutation';
import {donorPoint, selectedSeamEdge} from '../seamEdges';
import {nativeSurfacePicks,type NativeSurfaceSelection} from '../nativeSurfacePick';
import type { LibraryEntry, MapInspection, OpenProject, Project, RuntimeRegistration, Vec3 } from '../types';
import { reviewedMcc13Target, runtimeProfileLabel } from '../runtimeWorkbench';
import BitmapPreview from './BitmapPreview';
import type { AssemblyRouteKey } from '../bspAssembly';
import { liftCoveredStarts, addRetainedConnectorBend, retainedConnectorAnchor, canAutoRecutAssemblyRoute, closestEditableRoutePoint, assemblyGradeLimit, switchbackRamp, reviewRouteGrade, routeRepairBend, assemblyRouteIssuePoint, addInfantryTunnel, addHighGroundRoute, addCliffPath, addFlatLandBridge, makeThreeRouteSeam, flattenTerrainConnector,fillTerrainToRidge, assemblySignature, nativeSealVertices, rotateAssemblyAtEntrance, moveDonorToLandingDistance, transformAssembly, BSP_REVIEW_POINT, NATIVE_BSP_SWITCH_PREVIEW, type BspReviewPoint } from '../bspAssembly';
import type { BspAssembly as Plan, BspOption, AssemblyReport, SeamEdge, NativeBspSwitchPreview } from '../bspAssembly';
import { NumberField } from './ui';
import {mergeZoneOnlyUpdate} from '../visibilityZones';
import '../bspAssembly.css';
import MegaworldAtlas, {type AtlasPassage} from './MegaworldAtlas';
import { addOpenedAtlasBsp, alignAtlasDonor, atlasAdjacentRegions, type LayoutRegion } from '../megaworldLayout';
import MapSourceDrop from './MapSourceDrop';
import {useRevealWorkspacePanel} from './WorkspacePanels';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { analyzeHaloToolLog } from '../haloToolDiagnostics';
import { BSP_STRUCTURE_WITNESS, parseHaloWrl, type BspStructureWitness } from '../haloWrl';
import { volumeCenter } from '../nativeTriggerVolume';
import type { NativeVolumeGeometry } from '../nativeOperations';
type StructureCheck = {
  passed: boolean;
  issue?: string;
  messages: string[];
  witnesses: {name: string; text: string}[];
};
interface NativeBspTransitions {
  extractionHubStarts?: { name: string; volumeIndex: number; bspIndex: number; startIndices: number[]; terminalIndex?: number; services?: { service: string; controlIndex: number }[]; groundCall?: { name: string; controlIndex: number; volumeIndex: number; bspIndex: number }; returnPad?: { name: string; volumeIndex: number; bspIndex: number; geometry: NativeVolumeGeometry } }[];
  extractionHubIssue?: string;
  cacheSha256: string;
  bspCount: number;
  bspTagPaths?: string[];
  transitions: {triggerIndex: number; triggerName: string; sourceBsp: number; destinationBsp: number; arrivalMarker?: number; geometry?: NativeVolumeGeometry}[];
}

interface RegionalTransferObservation {
  result: string; tick: number; playerSlot: number; switchIndex: number; volumeIndex: number;
  sourceBsp: number; destinationBsp: number; position: Vec3; rootDatum: string; definitionDatum: string; blockerDatum: string|null;
}

interface RegionalTransferReport {
  cacheSha256: string;
  loadedMap: string;
  matchedLoads: number;
  transfers: number;
  rejections: number;
  unresolvedRecords: number;
  recent: RegionalTransferObservation[];
  directions: {switchIndex: number; volumeIndex: number; sourceBsp: number; destinationBsp: number;
    infantry: number; vehicles: number; unclassified: number; rejections: number;
    lastRejected: RegionalTransferObservation|null}[];
}

function NativeBspTransitionReport({projectId, sourceSha256, partCount, mcc, onViewBsp}: {projectId: string; sourceSha256: string; partCount: number; mcc: boolean; onViewBsp: (slot:number) => void}) {
  const [report, setReport] = useState<NativeBspTransitions | null>(null);
  const [transferReport, setTransferReport] = useState<RegionalTransferReport|null>(null);
  const [reviewingTransfers, setReviewingTransfers] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [vehicleGapsOnly, setVehicleGapsOnly] = useState(false);
  async function reviewTransfers() {
    setReviewingTransfers(true);
    setTransferError('');
    try {
      const result = await call<RegionalTransferReport|null>('review_regional_transfer_log', {projectId, sourceSha256});
      if (!result) return;
      if (result.cacheSha256 !== sourceSha256) throw Error('The transfer review belongs to another map.');
      setTransferReport(result);
    } catch (issue) {
      setTransferReport(null);
      setTransferError(String(issue));
    } finally { setReviewingTransfers(false); }
  }
  const [, setPreview] = useMapState<NativeBspSwitchPreview | null>(projectId, NATIVE_BSP_SWITCH_PREVIEW, () => null);
  const [, setReviewPoint] = useMapState<BspReviewPoint | null>(projectId, BSP_REVIEW_POINT, () => null);
  function viewBsp(slot: number) { setReviewPoint(null); setPreview(null); onViewBsp(slot); }
  function frameTransfer(row: RegionalTransferObservation) {
    viewBsp(row.sourceBsp);
    setReviewPoint({sourceSha256, bspIndex:row.sourceBsp, position:row.position});
  }
  const [sourceFilter, setSourceFilter] = useState(-1);
  const transitions = report?.transitions.filter(row => sourceFilter < 0 || row.sourceBsp === sourceFilter) ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function inspectTransitions() {
    setBusy(true);
    setError('');
    try {
      const result = await call<NativeBspTransitions>('inspect_native_bsp_transitions', {projectId, sourceSha256});
      if (result.cacheSha256 !== sourceSha256) throw Error('The native readback belongs to another map.');
      setReport(result);
    } catch (issue) {
      setReport(null);
      setError(String(issue));
    } finally { setBusy(false); }
  }
  return <section aria-label="Native BSP transitions">
    <div className="bsp-actions">
    <button type="button" disabled={!native || busy} onClick={() => void inspectTransitions()}>{busy ? "Reading native scenario…" : "Inspect native BSP transitions"}</button>
      {mcc && <button type="button" disabled={!native || reviewingTransfers} onClick={()=>void reviewTransfers()}
        title="Choose the map you played and its matching Forerunner log. The log alone cannot identify the exact build.">
        {reviewingTransfers ? 'Checking crossings…' : 'Review Forerunner crossings'}
      </button>}
    </div>
    {error && <p role="alert" className="bsp-error">{error}</p>}
    {mcc && <>
      {transferError && <p role="alert" className="bsp-error">{transferError}</p>}
      {transferReport && <>
        <p><strong>{transferReport.loadedMap}</strong> · {transferReport.cacheSha256.slice(0,12)} · {transferReport.matchedLoads} matching loads</p>
        <p>{transferReport.transfers} transfers · {transferReport.rejections} rejected · {transferReport.unresolvedRecords} unresolved</p>
        {!!transferReport.directions.length && <>
          <label title="A direction is observed when its switch accepts a transfer with a known native vehicle. Check road and landing clearance in game.">
            <input type="checkbox" checked={vehicleGapsOnly} onChange={event=>setVehicleGapsOnly(event.target.checked)}/> Without a recorded vehicle crossing
          </label>
          <ul className="bsp-crossings" aria-label="Crossings by direction">{transferReport.directions.filter(row=>!vehicleGapsOnly || row.vehicles===0).map(row=><li key={row.switchIndex}>
            <strong>BSP {row.sourceBsp} → BSP {row.destinationBsp}</strong> · volume {row.volumeIndex}
            <div>{row.infantry} on foot · {row.vehicles} by vehicle{row.unclassified>0&&' · '+row.unclassified+' unknown'} · {row.rejections} rejected</div>
            {row.lastRejected&&<button type="button" disabled={row.sourceBsp>=partCount}
              onClick={()=>frameTransfer(row.lastRejected!)}>Frame last rejection for volume {row.volumeIndex}</button>}
          </li>)}</ul>
        </>}
        <ol className="bsp-crossings" aria-label="Recent regional transfers">{transferReport.recent.map((row,index)=><li key={index}>
          <strong>BSP {row.sourceBsp} → BSP {row.destinationBsp}</strong> · <span title={row.result}>{row.result.replaceAll('_', ' ')}</span> · tick {row.tick} · player {row.playerSlot}<br/>
          Switch {row.switchIndex} · volume {row.volumeIndex} · position {row.position.map(axis=>axis.toFixed(3)).join(' / ')}
          {row.blockerDatum && <> · blocker <code>{row.blockerDatum}</code></>}
          <button type="button" disabled={row.sourceBsp>=partCount} onClick={()=>frameTransfer(row)}>Frame transfer point on BSP {row.sourceBsp}</button>
        </li>)}</ol>
      </>}
    </>}
    {report && <details open>
      <summary>{report.bspCount} BSPs · {report.transitions.length} compiled switches</summary>
      {report.extractionHubIssue && <p role="alert" className="bsp-error">{report.extractionHubIssue}</p>}
      {!!report.extractionHubStarts?.length && <ul aria-label="Extraction faction hub starts">
        {report.extractionHubStarts.map(({returnPad, ...hub}) => <li key={hub.name}>
          <strong>{hub.name}</strong> · volume {hub.volumeIndex} · BSP {hub.bspIndex} · starts {hub.startIndices.join(', ')}{hub.terminalIndex===undefined ? '' : ' · terminal '+hub.terminalIndex}{hub.services?.map(row=>' · '+row.service+' '+row.controlIndex).join('')}
          <button type="button" disabled={hub.bspIndex>=partCount} onClick={()=>viewBsp(hub.bspIndex)}>View hub BSP {hub.bspIndex}</button>
          {hub.groundCall && <div>
            <strong>Ground evacuation</strong> · control {hub.groundCall.controlIndex} · volume {hub.groundCall.volumeIndex} · BSP {hub.groundCall.bspIndex}
            <button type="button" disabled={hub.groundCall.bspIndex>=partCount}
              onClick={()=>viewBsp(hub.groundCall!.bspIndex)}>View ground evacuation BSP</button>
          </div>}
          {returnPad && <div>
            <strong>{returnPad.name}</strong> · volume {returnPad.volumeIndex} · BSP {returnPad.bspIndex} · center {volumeCenter(returnPad.geometry).map(value=>value.toFixed(2)).join(" / ")}
            <button type="button" disabled={returnPad.bspIndex>=partCount} onClick={()=>viewBsp(returnPad.bspIndex)}>View return pad BSP</button>
          </div>}
        </li>)}
      </ul>}
      {!!report.bspTagPaths?.length && <ol start={0} aria-label="Native structure tags">{report.bspTagPaths.map((path, index) => <li key={index}><code className="path-text" title={path}>{path}</code></li>)}</ol>}
      {report.transitions.length > 0 && <label>Filter switches by source BSP
        <select value={sourceFilter} onChange={event => setSourceFilter(Number(event.target.value))}>
          <option value={-1}>All source BSPs</option>
          {Array.from({length:report.bspCount},(_,slot)=><option key={slot} value={slot}>BSP {slot}</option>)}
        </select>
      </label>}
      {transitions.length > 0 ? <ul className="bsp-crossings" aria-label="Compiled BSP switches">{transitions.map((row, index) => <li key={index}>
        <strong>BSP {row.sourceBsp} → BSP {row.destinationBsp} · {row.triggerName || "Unnamed volume"}</strong>
        <div>Volume {row.triggerIndex}{row.arrivalMarker !== undefined && ' · Arrival marker '+row.arrivalMarker}</div>
        {row.geometry ? <p>Center {volumeCenter(row.geometry).map(value=>value.toFixed(2)).join(' / ')} · Size {row.geometry.dimensions.map(value=>value.toFixed(2)).join(' × ')}</p>
          : <p>Oriented volume geometry unavailable.</p>}
        <div className="button-row">
          <button type="button" disabled={row.sourceBsp>=partCount} onClick={()=>viewBsp(row.sourceBsp)}>View source BSP {row.sourceBsp}</button>
          <button type="button" disabled={row.destinationBsp>=partCount} onClick={()=>viewBsp(row.destinationBsp)}>View destination BSP {row.destinationBsp}</button>
          {row.geometry && <button type="button" disabled={row.sourceBsp>=partCount} onClick={()=>{
            if (!row.geometry) return;
            viewBsp(row.sourceBsp);
            setPreview({...row, geometry:row.geometry, cacheSha256:sourceSha256});
          }}>Frame switch volume {row.triggerIndex}</button>}
        </div>
      </li>)}</ul> : <p>{report.transitions.length ? 'No switches from this source BSP.' : 'This scenario has no compiled trigger-volume switches.'}</p>}
    </details>}
  </section>;
}

function NativeGameplayBudget({ budget, cacheTarget, separate, profileId }: {
  budget: NonNullable<AssemblyReport['nativeGameplayBudget']>;
  cacheTarget: 'CE609' | 'MCC13' | undefined;
  separate: boolean;
  profileId?: string | null;
}) {
  const [profiles, setProfiles] = useState<RuntimeRegistration[]>([]);
  useEffect(() => {
    if (!native) return;
    let active = true;
    void call<RuntimeRegistration[]>('list_runtime_registrations')
      .then(rows => { if (active) setProfiles(rows ?? []); })
      .catch(() => {}); // The native schema budget stays visible when profiles are unavailable.
    return () => { active = false; };
  }, [profileId]);
  const regional = budget.mcc13RegionalFlags;
  const mcc = cacheTarget === 'MCC13';
  const selected = mcc ? profiles.find(profile => profile.id === profileId) : undefined;
  const target = selected ? reviewedMcc13Target(selected) : undefined;
  const limitFor = (value: number | undefined, fallback: number, cap: number) => Math.min(value ?? fallback, cap);
  const flags = mcc ? regional ?? budget.netgameFlags : budget.netgameFlags;
  const starts = mcc ? budget.mcc13RegionalStarts ?? budget.playerStarts : budget.playerStarts;
  const items = mcc ? budget.mcc13RegionalEquipment ?? budget.netgameEquipment : budget.netgameEquipment;
  const classic = cacheTarget === 'CE609';
  const vehicles = mcc ? budget.mcc13Vehicles : budget.vehicles;
  const rows = [
    { label: 'Player starts', ...starts, limit: limitFor(target?.max_player_starts, starts.limit, 1536), donor: classic && separate ? 0 : starts.donor },
    { label: 'Multiplayer item placements', ...items, limit: limitFor(target?.max_netgame_equipment, items.limit, 1024) },
    ...(vehicles ? [{ label: 'Native vehicle placements', ...vehicles }] : []),
    ...(separate ? [{ label: 'Multiplayer flags and teleporter endpoints', ...flags, limit: limitFor(target?.max_netgame_flags, flags.limit, flags.limit), donor: classic ? 0 : flags.donor }] : []),
  ];
  return <details open={rows.some(row => row.existing + row.donor > row.limit)}>
    <summary>Native gameplay placement limits{cacheTarget ? ' · ' + cacheTarget : ''}</summary>
    <p>{!separate ? 'Merged builds import donor starts, pickups, vehicles and paired teleporters.' : classic ? 'This CE609 split build keeps the base player starts and flags, and adds donor pickups and vehicles.' : 'Projected placement counts across the compiled scenario.'}</p>
    <ul>
      {rows.map(({ label, existing, donor, limit }) => {
        const total = existing + donor;
        return <li key={label}>
          {label} · {existing} base + {donor} donor = {total} / {limit}
          {total > limit && <strong> · {total - limit} over the native limit</strong>}
        </li>;
      })}
    </ul>
    {selected && target && <p>{runtimeProfileLabel(selected)} · Rechecked before compilation</p>}
    {regional && <>
      {separate && cacheTarget !== 'MCC13' && <p>MCC13 regional flags · {regional.existing + regional.donor} / {regional.limit} · Reviewed native build limit</p>}
      {profiles.filter(profile => profile.id !== selected?.id).map(profile => {
        const target = reviewedMcc13Target(profile);
        if (!target) return null;
        const reviewed = [
          { label: 'Starts', count: budget.mcc13RegionalStarts, limit: target.max_player_starts },
          { label: 'Pickups', count: budget.mcc13RegionalEquipment, limit: target.max_netgame_equipment },
          ...(separate ? [{ label: 'Flags', count: regional, limit: target.max_netgame_flags }] : []),
        ];
        if (reviewed.every(row => row.limit == null)) return null;
        return <div key={profile.id}>
          <p>{runtimeProfileLabel(profile)} · Saved runtime review</p>
          <ul>{reviewed.map(({ label, count, limit }) => {
            if (!count || limit == null) return null;
            const effective = limitFor(limit, count.limit, label === 'Starts' ? 1536 : label === 'Pickups' ? 1024 : count.limit);
            const total = count.existing + count.donor;
            return <li key={label}>{label} · {total} / {effective}
              {total > effective && <strong> · {total - effective} over the build or runtime limit</strong>}
            </li>;
          })}</ul>
        </div>;
      })}
      <p>Regional gameplay needs a compatible multiplayer runtime and multiple native BSPs.</p>
    </>}
  </details>;
}

export default function BspAssembly({
  project,
  inspection,
  entries,
  onEdit,
  onSave,
  onBuild,
}: {
  project: Project;
  inspection?:MapInspection|null;
  entries: LibraryEntry[];
  onEdit: (p: Project, description: string) => void;
  onSave: () => Promise<void>;
  onBuild: () => void;
}) {
  const {active}=useWorkspaceActivity();
  const revealPanel=useRevealWorkspacePanel();
  const [, selectObject] = useMapState<string | null>(project.id, 'world.selection', null);
  const sourceSha256 = project.source?.sha256;
  const nativePartitioned = sourceSha256 && inspection?.sha256 === sourceSha256
    && (inspection.mesh.parts?.length ?? 0) > 1 && [609, 13].includes(inspection.header.version);
  const baseParts = inspection?.mesh.parts ?? [];
  const canExtend = !!nativePartitioned && inspection.header.version === 13
    && inspection.header.scenarioType === 1 && baseParts.length < 16
    && !!project.inheritedBspConnections?.some(plan => plan.separateNativeBsps);
  const routes = project.inheritedBspConnections ?? [];
  const stockAtlasSeed = routes.length === 0 && inspection?.header.version === 609;
  const mergedAtlasSeed = !!routes[0]?.atlasOrigin && routes.every(plan => !plan.separateNativeBsps);
  const canPreserveBsp = canExtend || (sourceSha256 && inspection?.sha256 === sourceSha256
    && !inspection.header.extended && [609,13].includes(inspection.header.version)
    && inspection.header.scenarioType === 1 && baseParts.length === 1
    && (stockAtlasSeed || mergedAtlasSeed));
  const buildRuntime = project.buildTargets?.find(target => target.id === project.activeBuildTarget)?.runtimeId;
  const [baseIndex, setBaseIndex] = useMapState(project.id, 'bsp.baseSection', project.bspAssembly?.baseBspIndex ?? 0);
  const [viewedBsp, setViewedBsp] = useMapState(project.id, 'world.bsp', 0);
  const sourceShaders=inspection&&project.source&&inspection.sha256===project.source.sha256?inspection.tags.filter(tag=>tag.class==='senv'):[];
  const sourceMetal=sourceShaders.find(tag=>/metal.*plate.*floor/i.test(tag.path))??sourceShaders.find(tag=>/metal.*flat/i.test(tag.path));
  const [surfaceSelection,setPickedSurface]=useMapState<NativeSurfaceSelection>(project.id,'world.surface-selection',()=>null);
  const pickedSurface=nativeSurfacePicks(surfaceSelection).at(-1) ?? null;
  const pickedMaterial=pickedSurface&&pickedSurface.sourceHash===project.source?.sha256
    ?sourceShaders.find(tag=>tag.id===pickedSurface.shaderTagId&&!tag.shaderPreview?.alphaTest
      &&!tag.shaderPreview?.alphaBlended&&!/clip/i.test(tag.path)):undefined;
  const [sealText, setSealText] = useMapState(project.id, 'bsp.nativeSealVertices', '');
  const [sealLift, setSealLift] = useMapState(project.id, 'bsp.nativeSealLift', 0);
  const [nativeBspIndex, setNativeBspIndex] = useMapState(project.id, 'bsp.nativePartitionPreview', 0);
  const [edgeTarget,setEdgeTarget]=useMapState<'base'|'donor'|null>(project.id,'bsp.edgeTarget',null);
  const [pickingLanding, setPickingLanding] = useMapState<'connector'|'ridge'|null>(project.id, 'bsp.pickingLanding', null);
  const [edgePicks,setEdgePicks]=useMapState<{base?:SeamEdge;donor?:SeamEdge}>(project.id,'bsp.edgePicks',()=>({}));
  const activeNow=useRef(active);activeNow.current=active;
  const [importedDonors, setImportedDonors] = useState<LibraryEntry[]>([]);
  const admitsDonor = (entry: LibraryEntry) => entry.id !== project.id && entry.sha256 !== sourceSha256
    && !!entry.sha256 && (canExtend ? entry.version === 609 : [6, 7, 13, 609].includes(entry.version ?? 0));
  const libraryIds = new Set(entries.map(entry => entry.id));
  const donors = [...entries, ...importedDonors.filter(entry => !libraryIds.has(entry.id))];
  const candidates = donors.filter(admitsDonor);
  const [open, setOpen] = useMapState(project.id, 'bsp.open', false),
    [donor, setDonor] = useMapState(
      project.id,
      'bsp.donor',
      project.bspAssembly?.donorProjectId ?? candidates[0]?.id ?? '',
    );
  useEffect(() => {
    if (!donor && candidates[0]) setDonor(candidates[0].id);
  }, [donor, candidates[0]?.id]);
  const [sectionList, setSectionList] = useState<{ donor: string; values: BspOption[] } | null>(null),
    [optionsError, setOptionsError] = useState(''),
    [index, setIndex] = useMapState(project.id, 'bsp.section', project.bspAssembly?.donorBspIndex ?? 0),
    [draft, setDraft] = useMapState<Plan | null>(project.id, 'bsp.draft', () => project.bspAssembly ?? null),
    [appliedSource, setAppliedSource] = useMapState(
      project.id,
      'bsp.applied',
      assemblySignature(project.bspAssembly ?? null),
    ),
    [routeView,setRouteView]=useMapState<AssemblyRouteKey>(project.id,'bsp.route','primary'),
    [routeIssue,setRouteIssue] = useMapState<{signature:string;point:Vec3}|null>(project.id, 'bsp.view.routeIssue', () => null),
    [showRouteHandles, setShowRouteHandles] = useMapState(project.id, 'bsp.view.handles', false),
    [moveDonorHandle, setMoveDonorHandle] = useMapState(project.id, 'bsp.view.moveDonor', false),
    [,setRoutePointSelection] = useMapState(project.id, 'bsp.view.routePoint', 0),
    [entrancePivot, setEntrancePivot] = useMapState(project.id, 'bsp.entrancePivot', false),
    [direction, setDirection] = useMapState(project.id, 'bsp.tunnelDirection', 0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [report, setReport] = useState<AssemblyReport | null>(null);
  const [visibleWitness, setVisibleWitness] = useMapState<BspStructureWitness | null>(project.id, BSP_STRUCTURE_WITNESS, () => null);
  const [structureCheck, setStructureCheck] = useState<(StructureCheck & {key: string}) | null>(null);
  const structureKey = JSON.stringify([project.id, project.source?.sha256, buildRuntime, assemblySignature(draft)]);
  const [checkedDraft,setCheckedDraft]=useState<string|null>(null);
  const draftSignature = assemblySignature(draft);
  const [, setReviewPoint] = useMapState<BspReviewPoint|null>(project.id, BSP_REVIEW_POINT, () => null);
  const editingRetained = !!draft?.rebuildNativeConnector;
  const applied = draftSignature === assemblySignature(project.bspAssembly ?? null);
  const lifted = applied && report?.terrainStartIssues?.length
    ? liftCoveredStarts(project, report.terrainStartIssues) : null;
  useEffect(() => { setReport(null); }, [draftSignature]);
  const currentStructureCheck = structureCheck?.key === structureKey && applied ? structureCheck : null;
  const structureActions = currentStructureCheck?.messages.length
    ? [...new Set(analyzeHaloToolLog(currentStructureCheck.messages.join('\n')).diagnostics.map(issue => issue.action))]
    : [];

  const draftNow=useRef(draft);draftNow.current=draft;
  const projectNow = useRef(project);
  projectNow.current = project;
  const reviewedOwner = useRef<Project|null>(null);
  const operation = useRef(0),
    mounted = useRef(false);
  const latest = useRef({ projectId: project.id, signature: assemblySignature(draft), donor, index, baseIndex });
  latest.current = { projectId: project.id, signature: assemblySignature(draft), donor, index, baseIndex };
  const options = sectionList?.donor === donor ? sectionList.values : [];
  const loadingOptions = native && open && !!donor && sectionList?.donor !== donor && !optionsError;
  const selectionMatches = !!draft && draft.donorProjectId === donor && draft.donorBspIndex === index && (draft.baseBspIndex ?? 0) === baseIndex;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current++;
    };
  }, []);
  useEffect(() => {
    if (!active) {
      // Parking the editor preserves its draft and GPU state, but a result
      // requested in a previous active context must still be reviewed again.
      operation.current++;
      setBusy(false);
    }
  }, [active]);
  useEffect(() => {
    const signature = assemblySignature(project.bspAssembly ?? null);
    let previous = appliedSource;
    let previousPlan:Plan|null=null;
    try {
      previousPlan=JSON.parse(appliedSource);
      previous = assemblySignature(previousPlan);
    } catch {
      /* Replace an invalid saved identity. */
    }
    if (signature !== previous) {
      setFitFrame(null);
      setDraft(mergeZoneOnlyUpdate(previousPlan,project.bspAssembly??null,draft));
      setReport(null);
    }
    if (signature !== appliedSource) setAppliedSource(signature);
  }, [project.bspAssembly, appliedSource]);
  useEffect(() => {
    let cancelled = false;
    setSectionList(null);
    setOptionsError('');
    if (native && open && donor && (!nativePartitioned || canExtend))
      void call<BspOption[]>('bsp_assembly_options', { projectId: donor, assemblyProjectId: project.id }).then(
        (value) => {
          if (!cancelled) {
            setSectionList({ donor, values: value });
            if (!value.some((p) => p.index === index)) setIndex(value[0]?.index ?? 0);
          }
        },
        (e) => {
          if (!cancelled) setOptionsError(String(e));
        },
      );
    return () => {
      cancelled = true;
    };
  }, [donor, open, nativePartitioned, canExtend]);
  async function perform(action: (current: () => boolean) => Promise<void>) {
    const request = ++operation.current,
      owner = project.id;
    const signature = latest.current.signature;
    const current = () =>
      mounted.current && activeNow.current && operation.current === request && latest.current.projectId === owner;
    setBusy(true);
    setError('');
    try {
      await action(current);
    } catch (e) {
      if (current() && latest.current.signature === signature) setError(String(e));
    } finally {
      if (current()) setBusy(false);
    }
  }
  const [regionalPreset,setRegionalPreset]=useMapState<''|'surfaceLandBridge'|'undergroundTunnel'|'undergroundInfantryTunnel'>(project.id,'bsp.regionalPreset','');
  async function proposeConnection(terrainSeam:boolean){
    await perform(async(current)=>{
      const request={...latest.current};
      const matches=()=>current()&&latest.current.signature===request.signature&&latest.current.donor===request.donor&&latest.current.index===request.index&&latest.current.baseIndex===request.baseIndex;
      await onSave();if(!matches())return;
      const plan=await call<Plan>('plan_bsp_assembly',{projectId:project.id,donorProjectId:donor,donorBspIndex:index,baseBspIndex:canExtend?baseIndex:undefined,terrainSeam,...(!terrainSeam&&direction!==0?{directionDegrees:direction}:{}),
        ...(!terrainSeam&&canExtend&&baseParts.length<=14&&regionalPreset?{regionalPreset}:{})});
      if(matches()){setFitFrame(null);setDraft(plan);setRouteView('primary');setMoveDonorHandle(false);setShowRouteHandles(true);setReport(null);}
    });
  }
  const projectRef=useRef(project);
  projectRef.current=project;
  const atlasRef=useRef(project.megaworldLayout);
  atlasRef.current=project.megaworldLayout;
  async function addAtlasSources(){
    await perform(async current=>{
      const entry=candidates.find(row=>row.id===donor);
      if(!entry?.sha256||!inspection)throw Error('Choose an open native map and an imported donor.');
      const owner=latest.current,original=atlasRef.current;
      const opened=await call<OpenProject>('open_bsp_assembly_donor',{projectId:project.id,
        donorProjectId:donor,donorSourceSha256:entry.sha256});
      if(!current()||atlasRef.current!==original||latest.current.donor!==owner.donor
        ||latest.current.index!==owner.index||latest.current.baseIndex!==owner.baseIndex)return;
      if(!opened.inspection||opened.inspection.sha256!==entry.sha256)throw Error('Imported donor no longer matches the selection.');
      const withBase=atlasOrigin?original:addOpenedAtlasBsp(original,inspection,owner.baseIndex);
      const layout=addOpenedAtlasBsp(withBase,opened.inspection,owner.index);
      if(layout!==original)onEdit({...projectRef.current,megaworldLayout:layout},atlasOrigin?'Add donor to Atlas':'Add opened BSPs to Atlas');
    });
  }
  const [fitFrame,setFitFrame]=useMapState<string|null>(project.id,'bsp.fitFrame',null);
  async function prepareAtlasConnection(from:LayoutRegion,to:LayoutRegion,terrainSeam:boolean,atlasPassage?:AtlasPassage,fitNeighbor=false) {
    if(busy)return;
    await perform(async current=>{
      const request={...latest.current};
      const identity=()=>JSON.stringify([from.regionId,to.regionId].map(id=>{
        const region=atlasRef.current?.regions.find(row=>row.regionId===id);
        return region?[region.cacheSha256,region.cacheVersion,region.bspIndex,region.translation,
          region.yawDegrees,region.hexSlot,region.underground??false,region.sky??false,region.surfaceAccess??null]:null;
      }));
      const requestedLayout=identity();
      const matches=()=>current()&&identity()===requestedLayout
        &&latest.current.signature===request.signature&&latest.current.donor===request.donor
        &&latest.current.index===request.index&&latest.current.baseIndex===request.baseIndex;
      await onSave();
      if(!matches())return;
      let entry=candidates.find(row=>row.sha256===to.cacheSha256&&row.version===to.cacheVersion);
      if(!entry){
        const imported=await call<OpenProject>('import_megaworld_region',{regionId:to.regionId});
        if(!matches())return;
        const owner=imported.project,inspected=imported.inspection;
        if(!inspected||inspected.sha256!==to.cacheSha256||inspected.header.version!==to.cacheVersion)
          throw Error('Imported donor differs from the saved Atlas region.');
        entry={id:owner.id,title:owner.title,sha256:inspected.sha256,version:inspected.header.version,
          scenarioType:inspected.header.scenarioType,engine:inspected.header.engine,modifiedAt:'',
          creator:'',tagCount:inspected.tags.length,objectCount:inspected.objects.length,status:'',projectPath:''};
        if(!admitsDonor(entry))throw Error('Choose a supported native donor for this map.');
        setImportedDonors(old=>[...old.filter(row=>row.id!==entry!.id),entry!]);
      }
      const plan=await call<Plan>('plan_bsp_assembly',{projectId:project.id,donorProjectId:entry.id,
        donorBspIndex:to.bspIndex,atlasConnection:[from.regionId,to.regionId],terrainSeam,atlasPassage,fitNeighbor});
      if(!matches())return;
      setFitFrame(fitNeighbor?JSON.stringify([from,to]):null);
      setDonor(entry.id);setIndex(to.bspIndex);setBaseIndex(plan.baseBspIndex??0);
      setDraft(plan);setRouteView('primary');setMoveDonorHandle(false);setShowRouteHandles(true);setReport(null);
    });
  }
  const placedLayout=project.megaworldLayout;
  const atlasBase=placedLayout?.regions.find(region=>draft?.atlasFromRegionId
    ? region.regionId===draft.atlasFromRegionId
    : region.cacheSha256===sourceSha256&&region.bspIndex===baseIndex);
  const inherited=project.inheritedBspConnections??[];
  const atlasOrigin=inherited[0]?.atlasOrigin;
  const atlasBuilt=atlasOrigin&&(!nativePartitioned||canExtend)
    ? placedLayout?.regions.filter(region=>region.regionId===atlasOrigin.regionId||inherited.some(plan=>
        plan.atlasOrigin?.regionId===atlasOrigin.regionId&&plan.donorSource.sha256===region.cacheSha256
        &&plan.donorSource.cacheVersion===region.cacheVersion&&plan.donorBspIndex===region.bspIndex))??[]
    : [];
  const atlasDonor=atlasBase&&draft&&placedLayout&&atlasAdjacentRegions(placedLayout.regions,atlasBase)
    .find(region=>region.cacheSha256===draft.donorSource.sha256&&region.bspIndex===draft.donorBspIndex);
  function update(change: Partial<Plan>) {
    if (draft) {
      const next = { ...draft, ...change };
      if (!next.preserveDonorBsp || next.openRoad) {
        next.directionalDonorLanding = undefined;
        next.tunnelBakeFill = undefined;
      }
      if (next.openRoad || (next.separateNativeBsps && !next.preserveDonorBsp)) next.archSegments = undefined;
      if (next.separateNativeBsps || next.openRoad) next.fitPassageFloor = undefined;
      latest.current = { ...latest.current, signature: assemblySignature(next) };
      draftNow.current=next;setDraft(next);
      setReport(null);
      setError('');
    }
  }
  const infantry=routeView==='infantry'&&!!draft?.infantryTunnel;
  const ridge=routeView==='highGround'&&!!draft?.highGround;
  const routeKey=infantry?'infantryTunnel':ridge?'highGround':null;
  const selectedSection=draft?.sections?.find(section=>routeView===`section:${section.id}`);
  const secondary=selectedSection??(routeKey&&draft?.[routeKey]);
  const routeDraft=draft&&secondary?{...draft,tunnelPoints:secondary.points,tunnelWidth:secondary.width,tunnelHeight:secondary.height,tunnelShaderPath:secondary.shaderPath,archSegments:selectedSection?.archSegments,openRoad:selectedSection?.openRoad??false}:draft;
  const nativePrimary = !!draft?.separateNativeBsps && !secondary;
  const lockedRouteShape = editingRetained && !secondary;
  const gradeReview=routeDraft&&reviewRouteGrade(routeDraft.tunnelPoints,assemblyGradeLimit(draft,routeView),lockedRouteShape,routeDraft.tunnelWidth);
  const rampOptions=routeDraft&&draft&&!nativePrimary&&!draft.terrainSeam&&!lockedRouteShape&&
    (routeDraft.tunnelPoints.length===2||routeDraft.tunnelPoints.length===6)?([-1,1] as const).flatMap(side=>{
      const points=routeDraft.tunnelPoints;
      const ramp=switchbackRamp([points[0],points.at(-1)!],routeDraft.tunnelWidth,assemblyGradeLimit(draft,routeView),side);
      return ramp?[{side,ramp}]:[];
    }):[];
  const activeRamp=rampOptions.find(option=>JSON.stringify(option.ramp)===JSON.stringify(routeDraft?.tunnelPoints));
  function previewRamp(tunnelPoints:Vec3[]){
    updateRoute({tunnelPoints});
    setMoveDonorHandle(false);setShowRouteHandles(true);setRoutePointSelection(tunnelPoints.length===2?0:2);
    setNeedsDragReview(true);setAutoApplyRequest(null);
    if(draftNow.current)setPreviewRequest(assemblySignature(draftNow.current));
  }
  const repairPoint=routeDraft&&routeIssue?.signature===draftSignature
    ?closestEditableRoutePoint(routeDraft.tunnelPoints,routeIssue.point,lockedRouteShape):-1;
  const repairBend=draft&&routeDraft&&routeIssue?.signature===draftSignature&&
    (!draft.terrainSeam||secondary)&&(!draft.separateNativeBsps||draft.preserveDonorBsp&&!draft.openRoad)
    ?routeRepairBend(routeDraft.tunnelPoints,routeIssue.point,routeDraft.tunnelWidth,lockedRouteShape):null;
  const minRouteWidth = routeDraft?.openRoad ? (nativePrimary ? 6 : 3) : 0.8;
  const minRouteHeight = routeDraft?.openRoad ? (nativePrimary ? 4 : 3) : 1;
  function updateRoute(change:Partial<Plan>){
    if(selectedSection){update({sections:draft!.sections!.map(section=>section.id===selectedSection.id?{...section,points:change.tunnelPoints??section.points,width:change.tunnelWidth??section.width,height:change.tunnelHeight??section.height,shaderPath:change.tunnelShaderPath??section.shaderPath,...('archSegments' in change?{archSegments:change.archSegments}:{}),...('openRoad' in change?{openRoad:change.openRoad}:{})}:section)});}
    else if(routeKey&&secondary){const route=secondary;update({[routeKey]:{...route,
      points:change.tunnelPoints??route.points,width:change.tunnelWidth??route.width,height:change.tunnelHeight??route.height,shaderPath:change.tunnelShaderPath??route.shaderPath}});}
    else update(change);
  }
  useEffect(()=>{
    if(!edgeTarget||!draft||!pickedSurface)return;
    const base = edgeTarget === 'base';
    const hash = base ? project.source?.sha256 : draft.donorSource.sha256;
    const bsp = base ? draft.baseBspIndex ?? 0 : draft.donorBspIndex;
    if (pickingLanding) {
      if (pickedSurface.sourceHash !== hash || pickedSurface.bspIndex !== bsp) return;
      const point = base ? pickedSurface.point : donorPoint(pickedSurface.point, draft);
      if (pickingLanding==='ridge') {
        if (!draft.highGround) return;
        const points=draft.highGround.points;
        update({highGround:{...draft.highGround,points:points.map((old,index)=>index===(base?0:points.length-1)?point:old)}});
      } else {
        if (!routeDraft) return;
        const points = routeDraft.tunnelPoints;
        updateRoute({ tunnelPoints: points.map((old, index) => index === (base ? 0 : points.length - 1) ? point : old) });
      }
      setEdgeTarget(null);
      setPickingLanding(null);
      setPickedSurface(null);
      return;
    }
    const edge=hash?selectedSeamEdge(pickedSurface,hash,bsp):null;if(!edge)return;
    setEdgePicks(previous=>({...previous,[edgeTarget]:edge}));setEdgeTarget(edgeTarget==='base'?'donor':null);setPickedSurface(null);
  },[pickedSurface,edgeTarget,pickingLanding,project.source?.sha256,draft?.donorSource.sha256,draft?.donorBspIndex,draft?.baseBspIndex]);
  async function previewDraft(value:Plan|null=draftNow.current, intactConnector = false, apply = false){
    if(!value||!selectionMatches||busy)return;
    const release = apply ? beginProjectMutation(project.id) : undefined;
    let committed = false;
    try {
      await perform(async current=>{
        const signature=assemblySignature(value);
        const revision=projectNow.current;
        setRouteIssue(null);
        setReviewPoint(null);
        setReport(null);
        setCheckedDraft(null);
        const checked=await call<AssemblyReport>('preview_bsp_assembly',{projectId:project.id,includeGeometry:true,draft:value,nativeBspIndex:value.separateNativeBsps ? nativeBspIndex : undefined,...(intactConnector || value.preserveDonorBsp ? { intactConnector: true } : {})}).catch(cause=>{
          const point = assemblyRouteIssuePoint(String(cause));
          if (point && current() && latest.current.signature === signature) setRouteIssue({signature,point});
          throw cause;
        });
        if (!current() || latest.current.signature !== signature || latest.current.donor !== value.donorProjectId
          || latest.current.index !== value.donorBspIndex || latest.current.baseIndex !== (value.baseBspIndex ?? 0)) return;
        if (projectNow.current !== revision) throw Error('The map changed during clearance review. Check the connection again.');
        setReport(checked);
        setCheckedDraft(signature);
        reviewedOwner.current = revision;
        if (checked.viewport) window.dispatchEvent(new CustomEvent('gs:bsp-source-preview',{detail:checked.viewport}));
        if (apply) {
          if (checked.otherNativeBspIssue) throw Error(checked.otherNativeBspIssue);
          if (checked.sourcePreflight?.blockedFaces || checked.sourcePreflight?.overlapCheckIncomplete)
            throw Error('Adjust the highlighted BSP geometry before applying the connection.');
          applyCheckedConnection(value);
          committed = true;
        }
      });
    } finally {
      release?.(committed ? undefined : Error('Connection was not applied. Resolve its clearance review before saving.'));
    }
  }
  const [previewRequest, setPreviewRequest] = useMapState<string|null>(project.id, 'bsp.view.previewRequest', null);
  const [autoApplyRequest,setAutoApplyRequest] = useMapState<string|null>(project.id, 'bsp.view.autoApplyRequest', null);
  const [needsDragReview,setNeedsDragReview]=useMapState(project.id,'bsp.view.needsDragReview',false);
  const dragReviewReady = checkedDraft === draftSignature && reviewedOwner.current === project && !!report
    && !report.otherNativeBspIssue && !report.sourcePreflight?.blockedFaces && !report.sourcePreflight?.overlapCheckIncomplete;
  const fitting=!!fitFrame&&!!draft?.atlasFromRegionId&&!draft.rebuildNativeConnector;
  const fitChanged=fitting&&(!atlasBase||!atlasDonor||JSON.stringify([atlasBase,atlasDonor])!==fitFrame
    || atlasBuilt?.some(region=>region.surfaceAccess?.surfaceRegionId===atlasDonor.regionId)
    || Math.abs(((draft.yawDegrees+(draft.atlasOrigin??atlasBase).yawDegrees)-atlasDonor.yawDegrees)%360)>1e-7);
  function applyCheckedConnection(value:Plan){
    setNeedsDragReview(false);
    if(fitting){
      if(fitChanged||!placedLayout||!atlasBase||!atlasDonor){
        setError('Atlas placement changed. Fit the maps again.');
        return;
      }
      const megaworldLayout=alignAtlasDonor(placedLayout,atlasBase,atlasDonor,value.translation,value.yawDegrees,value.atlasOrigin,true);
      setFitFrame(null);
      onEdit({...projectNow.current,megaworldLayout,bspAssembly:value},'Fit neighboring map and connect');
      return;
    }
    onEdit({ ...projectNow.current, bspAssembly: value }, value.rebuildNativeConnector ? 'Edit inherited native connector'
      : value.terrainSeam ? 'Join adjacent native terrain' : value.openRoad ? 'Connect imported BSP with a land bridge' : 'Connect imported BSP with a tunnel');
  }
  function updatePlacement(next: Plan) {
    const signature = assemblySignature(next);
    if (signature === draftSignature) return;
    update(next);
    setNeedsDragReview(true);
    setPreviewRequest(signature);
  }
  function updateRoutePoint(index: number, point: Vec3) {
    if (!routeDraft || point.every((axis, i) => axis === routeDraft.tunnelPoints[index][i])) return;
    const tunnelPoints = routeDraft.tunnelPoints.map((old, i) => i === index ? point : old);
    updateRoute({tunnelPoints});
    if (!lockedRouteShape || !draftNow.current) return;
    const current = projectNow.current;
    const next = draftNow.current;
    const signature = assemblySignature(next);
    setNeedsDragReview(true);
    setAutoApplyRequest(canAutoRecutAssemblyRoute(next, current.bspAssembly, current.inheritedBspConnections)
      ? signature : null);
    setPreviewRequest(signature);
  }
  useLayoutEffect(() => {
    if (!previewRequest || !active || !native || !open || busy || !selectionMatches) return;
    const apply = autoApplyRequest === previewRequest;
    const run = () => {
      setPreviewRequest(null);
      if (latest.current.signature !== previewRequest) return;
      if (apply) setAutoApplyRequest(null);
      if (apply && dragReviewReady && draftNow.current) applyCheckedConnection(draftNow.current);
      else void previewDraft(draftNow.current, false, apply);
    };
    // An accepted gesture starts its Save fence before the next input.
    if (apply) { run(); return; }
    const timer = setTimeout(run, 200);
    return () => clearTimeout(timer);
  }, [previewRequest, autoApplyRequest, draftSignature, active, open, busy, selectionMatches, dragReviewReady]);
  async function checkNativeStructure() {
    if (!draft || !applied || !selectionMatches || busy) return;
    const key = structureKey;
    setStructureCheck(null);
    setVisibleWitness(null);
    await perform(async current => {
      const check = await call<StructureCheck>(
        'check_bsp_assembly_structure', { projectId: project.id, draft });
      if (current()) setStructureCheck({ ...check, key });
    });
  }
  function previewSliderKey(event: KeyboardEvent<HTMLInputElement>) {
    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)) void previewDraft();
  }
  function addRouteBend() {
    if (!routeDraft) return;
    const points = routeDraft.tunnelPoints;
    if (editingRetained && routeView === 'primary') {
      const next = addRetainedConnectorBend(points);
      if (!next) {
        setError('The last editable segment needs at least one unit to add a bend.');
        return;
      }
      updateRoute({tunnelPoints: next});
      setRoutePointSelection(next.length - 3);
      return;
    }
    const last = points.at(-1)!, before = points.at(-2)!;
    const bend = last.map((value, i) => (value + before[i]) / 2) as Vec3;
    updateRoute({tunnelPoints: [...points.slice(0, -1), bend, last]});
  }
  function armEdge(target:'base'|'donor', landing:typeof pickingLanding = null){setPickedSurface(null);setPickingLanding(landing);setEdgeTarget(target);}
  function vector(value: Vec3, onChange: (v: Vec3) => void, label: string, disabled = false) {
    return (
      <div className="bsp-vector">
        <span>{label}</span>
        {(['X', 'Y', 'Z'] as const).map((axis, i) => (
          <label key={axis}>
            {axis}
            <NumberField
              value={value[i]}
              min={-2048}
              max={2048}
              step={0.05}
              disabled={disabled}
              label={`${label} ${axis}`}
              onCommit={(v) => onChange(value.map((old, k) => (k === i ? v : old)) as Vec3)}
            />
          </label>
        ))}
      </div>
    );
  }
  return (
    <details className="bsp-assembly" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {nativePartitioned ? 'Native BSP transitions' : 'Connect another map’s BSP'}{project.bspAssembly ? ` · ${project.bspAssembly.donorTitle}` : ''}
      </summary>
      {(!nativePartitioned || canExtend) && (
        <MapSourceDrop single disabled={busy || !active}
          viewport={active ? {projectId: project.id, sourceSlot: canExtend ? viewedBsp : undefined, reveal: () => {setOpen(true);revealPanel('construction');}} : undefined} onImported={(rows, sourceSlot) => {
          const compatible = rows.filter(admitsDonor);
          const entry = compatible[0];
          if (!entry) return canExtend ? 'Choose a different CE609 donor for this MCC13 world.' : 'Choose a different supported Halo map.';
          setImportedDonors(old => [...new Map([...old, ...compatible].map(donor => [donor.id, donor])).values()]);
          const selectedRegion = canExtend && sourceSlot !== undefined ? baseParts[sourceSlot] : undefined;
          if (selectedRegion && sourceSlot !== undefined) setBaseIndex(sourceSlot);
          setDonor(entry.id);
          setIndex(0);
          setError('');
          return entry.title + (selectedRegion ? ' selected for '+selectedRegion.name+'.' : ' selected.') + (compatible.length > 1 ? ' '+(compatible.length-1)+' more donors are available in the menu.' : '') + ' Choose its BSP section and plan the connection.';
        }} />
      )}
      {open && (
        <div className="bsp-assembly-body">
          {report?.connectorTriangles!==undefined&&<span className="bsp-selection-label" tabIndex={0}
            title={'Connector: '+report.connectorTriangles.toLocaleString()+' triangles · Output: '+report.outputTriangles.toLocaleString()+' triangles'}>Connector preview ready</span>}
          {pickedSurface&&project.source&&pickedSurface.sourceHash===project.source.sha256&&
            <span className="bsp-selection-label" role="status" tabIndex={0} title="You can move connection points here. Move corners in an editable BSP Workshop project.">
              BSP {pickedSurface.bspIndex+1} selected
            </span>}
          <MegaworldAtlas projectId={project.id} project={project} assembly={project.bspAssembly} sourceSha={project.source?.sha256} baseBspIndex={baseIndex} compiledRegions={atlasBuilt} allowTerrainSeam={!nativePartitioned} onPrepareConnection={native && active && (!nativePartitioned || canExtend) ? prepareAtlasConnection : undefined} layout={project.megaworldLayout} onLayout={(layout,description)=>onEdit({...project,megaworldLayout:layout},description)}/>
          {nativePartitioned && <NativeBspTransitionReport key={project.id+':'+sourceSha256} projectId={project.id} sourceSha256={sourceSha256!} partCount={baseParts.length} mcc={inspection?.header.version===13} onViewBsp={setViewedBsp}/>}
          {nativePartitioned && native && inherited.some(plan => plan.preserveDonorBsp) && (
            <details className="bsp-help">
              <summary title="Edit bends while keeping the end landings and switches fixed.">Edit a compiled connector</summary>

              {inherited.map((plan, index) => plan.preserveDonorBsp && (
                <button key={index} type="button" disabled={busy}
                  onClick={() => {
                    setFitFrame(null);setDraft({...plan, rebuildNativeConnector: true});
                    setDonor(plan.donorProjectId); setIndex(plan.donorBspIndex);
                    setBaseIndex(plan.baseBspIndex ?? 0); setViewedBsp(plan.baseBspIndex ?? 0);
                    setRouteView('primary'); setMoveDonorHandle(false); setReport(null); setError('');
                  }}>Edit {plan.donorTitle} connector</button>
              ))}
            </details>
          )}
          {(!nativePartitioned || canExtend || editingRetained) && <>

          {!native && <p>Open the desktop app to inspect and compile owned Halo geometry.</p>}
          {Boolean(project.inheritedBspConnections?.length) && (
            <details className="bsp-help">
              <summary>Inherited connections · {project.inheritedBspConnections?.length}</summary>

              {!nativePartitioned && project.inheritedBspConnections?.map((plan, index) => plan.separateNativeBsps ? null : (
                <div key={plan.donorProjectId + ':' + index}>
                <label title="Restore door portals between the original sky regions when this BSP is rebuilt.">
                  <input type="checkbox" checked={plan.restoreDonorSkyPortals ?? false} disabled={busy}
                    onChange={event => {
                      const enabled = event.target.checked;
                      setReport(null);
                      setError('');
                      onEdit({
                        ...project,
                        inheritedBspConnections: project.inheritedBspConnections?.map(
                          (route, position) => position === index ? { ...route, restoreDonorSkyPortals: enabled } : route,
                        ),
                      }, enabled ? 'Restore ' + plan.donorTitle + ' sky portals' : 'Clear ' + plan.donorTitle + ' sky portal override');
                    }} />
                  Restore {plan.donorTitle} sky portals
                </label>
                {plan.openRoad && plan.terrainSeam && plan.tunnelPoints.length === 2 && <label>
                  <input type="checkbox" checked={plan.outdoorSkySplit !== undefined} disabled={busy}
                    onChange={event => {
                      const outdoorSkySplit = event.target.checked ? 0.5 : undefined;
                      setReport(null);
                      setError('');
                      onEdit({
                        ...project,
                        inheritedBspConnections: project.inheritedBspConnections?.map(
                          (route, position) => position === index ? { ...route, outdoorSkySplit } : route,
                        ),
                      }, 'Set outdoor sky split for ' + plan.donorTitle);
                    }} />
                  Split outdoor sky at {plan.donorTitle} seam
                </label>}
                </div>
              ))}
            </details>
          )}
          <div className="bsp-actions">
            {canExtend && <label>Connect from BSP
              <select value={baseIndex} onChange={event => {
                const slot = Number(event.target.value);
                setBaseIndex(slot);
                setViewedBsp(slot);
              }} disabled={busy}>
                {baseParts.map((part, slot) => <option key={slot} value={slot}>BSP {slot} · {part.name}</option>)}
              </select>
            </label>}
            <label>
              Donor map
              <select
                aria-label="BSP donor map" title={canExtend ? "Choose a map to connect using a walkable entrance. Build for MCC to keep the existing regions and switches." : "Choose the map to connect by a tunnel or terrain seam."}
                value={donor}
                onChange={(e) => {
                  setDonor(e.target.value);
                  setIndex(0);
                  setError('');
                }}
                disabled={busy}
              >
                <option value="">Choose an imported map</option>
                {draft&&!candidates.some(entry=>entry.id===draft.donorProjectId)&&<option value={draft.donorProjectId}>{draft.donorTitle} · saved source</option>}
                {candidates.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Section
              <select
                aria-label="Donor BSP section"
                value={index}
                onChange={(e) => setIndex(Number(e.target.value))}
                disabled={busy || !options.length}
              >
                {!options.length && (
                  <option value={index}>
                    {loadingOptions ? 'Loading BSP sections…' : 'No sections available'}
                  </option>
                )}
                {options.map((p) => (
                  <option key={p.index} value={p.index}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <button disabled={!native||busy||!inspection||!options.some(option=>option.index===index)}
              onClick={()=>void addAtlasSources()}>{atlasOrigin?'Add donor to Atlas':'Add both BSPs to Atlas'}</button>
            {canExtend ? <label>Tunnel direction (degrees)
              <NumberField label="Tunnel direction (degrees)" min={-360} max={360} step={1}
                value={direction} onCommit={setDirection} disabled={busy}/>
            </label> : <label>
              Tunnel direction
              <select value={direction} disabled={busy} onChange={(event) => setDirection(Number(event.target.value))}>
                <option value={0}>East</option>
                <option value={60}>Northeast</option>
                <option value={120}>Northwest</option>
                <option value={180}>West</option>
                <option value={240}>Southwest</option>
                <option value={300}>Southeast</option>
              </select>
            </label>}
            {canExtend&&baseParts.length<=14&&<label>Connection preset
              <select aria-label="Connection preset" value={regionalPreset} disabled={busy}
                onChange={e=>setRegionalPreset(e.target.value as typeof regionalPreset)}>
                <option value="">Connected tunnel</option>
                <option value="surfaceLandBridge">Surface land bridge</option>
                <option value="undergroundTunnel">Underground vehicle tunnel</option>
                <option value="undergroundInfantryTunnel">Underground infantry tunnel</option>
              </select>
            </label>}
            <button
              disabled={!native || busy || !donor || !options.some((option) => option.index === index)}
              onClick={() => void proposeConnection(false)}
            >
              {busy?'Working…':canExtend&&baseParts.length<=14&&regionalPreset
                ?({surfaceLandBridge:'Plan surface land bridge',undergroundTunnel:'Plan underground vehicle tunnel',undergroundInfantryTunnel:'Plan underground infantry tunnel'}[regionalPreset])
                :'Plan connected tunnel'}
            </button>
            {!canExtend && <button disabled={!native||busy||!donor||!options.some(option=>option.index===index)} onClick={()=>void proposeConnection(true)}>Plan adjacent terrain</button>}
            {!fitting&&placedLayout&&atlasBase&&atlasDonor&&draft&&(draft.terrainSeam||draft.atlasFromRegionId)&&selectionMatches&&<button disabled={busy}
              onClick={()=>onEdit({...project,megaworldLayout:alignAtlasDonor(placedLayout,atlasBase,atlasDonor,draft.translation,draft.yawDegrees,draft.atlasOrigin)},'Align Atlas to construction draft')}>
              {draft.terrainSeam?'Use terrain alignment in Atlas':'Use passage alignment in Atlas'}</button>}
          </div>
          {optionsError && (
            <p role="alert" className="bsp-error">
              Could not inspect the selected donor: {optionsError}
            </p>
          )}
          {draft && (
            <>
              <div className="bsp-draft-heading">
                <strong>Connection draft · {draft.donorTitle}</strong>
                {fitting&&<span role="status">{fitChanged?'Atlas or angle changed. Fit the maps again.':'Apply to move the neighbor and save this crossing together.'}</span>}
                {draft.preserveDonorBsp&&<span>{draft.openRoad?'Surface land bridge':draft.archSegments?'Arched cave':'Enclosed native tunnel'} · {draft.tunnelWidth.toFixed(1)} wide</span>}
                <span>
                  {routeDraft!.tunnelPoints
                    .slice(1)
                    .reduce(
                      (total, point, i) =>
                        total + Math.hypot(...point.map((v, k) => v - routeDraft!.tunnelPoints[i][k])),
                      0,
                    )
                    .toFixed(1)}{' '}
                  world units · {routeDraft!.tunnelPoints.length - 2} bends
                </span>
              </div>
              <details>
                <summary>Native boundary seals{draft.nativeSeals?.length ? ' · ' + draft.nativeSeals.length : ''}</summary>
                <p>Enter the ordered vertices of the donor opening in world units. Divide raw WRL coordinates by 100. A nonzero apex offset raises or lowers the center of a triangular seal. Apply the connection and preview the donor BSP before building.</p>
                <label>Boundary vertices
                  <textarea rows={4} maxLength={512} value={sealText} onChange={event => setSealText(event.target.value)} />
                </label>
                <label>Seal apex Z offset <NumberField label="Seal apex Z offset" value={sealLift} min={-0.25} max={0.25} step={0.002} onCommit={setSealLift}/></label>
                <div className="bsp-actions">
                  <button disabled={busy || !sealText.trim() || (draft.nativeSeals?.length ?? 0) >= 8} onClick={() => {
                    try {
                      const vertices = nativeSealVertices(sealText);
                      if (sealLift !== 0 && (vertices.length !== 3 || Math.abs(sealLift) < 0.002)) {
                        throw new Error("Raised seals need three vertices and a Z offset of at least 0.002 world units.");
                      }
                      const seal = sealLift === 0 ? vertices : {vertices: vertices as [Vec3, Vec3, Vec3], lift: sealLift};
                      update({ nativeSeals: [...(draft.nativeSeals ?? []), seal] });
                      setSealText('');
                    } catch (error) {
                      setError(String(error));
                    }
                  }}>Add boundary seal</button>
                  {draft.nativeSeals?.map((seal, index) => <button type="button" key={JSON.stringify(seal)} disabled={busy}
                    onClick={() => update({ nativeSeals: draft.nativeSeals!.filter((_, i) => i !== index) })}>
                    Remove seal {index + 1}
                  </button>)}
                </div>
              </details>
              {!draft.separateNativeBsps && <>
              <div className="bsp-actions" aria-label="Connection routes">
                <label>Route <select aria-label="Connection route" value={selectedSection?`section:${selectedSection.id}`:infantry?'infantry':ridge?'highGround':'primary'} onChange={e=>setRouteView(e.target.value as typeof routeView)} disabled={busy||!!pickingLanding}>
                  <option value="primary">{draft.openRoad?'Primary road':'Primary tunnel'}</option>
                  {draft.infantryTunnel&&<option value="infantry">Infantry tunnel</option>}
                  {draft.highGround&&<option value="highGround">High-ground route</option>}
                {(draft.sections??[]).map(section=><option key={section.id} value={`section:${section.id}`}>{section.name}</option>)}
                </select></label>
                {draft.terrainSeam&&!draft.highGround&&(['left','right'] as const).map(side=>
                  <button type="button" key={side} disabled={busy||!selectionMatches}
                    title="Add a raised walking path with ramps and rock faces along this side of the crossing. Preview checks its floor."
                    onClick={()=>{try{
                      update(addCliffPath(draft,side));setRouteView('highGround');setShowRouteHandles(true);setMoveDonorHandle(false);
                    }catch(error){setError(String(error));}}}>Cliff path · {side}</button>)}
                <button disabled={busy||!!draft.infantryTunnel} onClick={()=>{try{update(addInfantryTunnel(draft));setRouteView('infantry');}catch(error){setError(String(error));}}}>Add infantry tunnel</button>
                <details className="bsp-precision bsp-route-options"><summary>More route options</summary><div className="bsp-actions">
                <button disabled={busy||!!draft.highGround} onClick={()=>{try{update(addHighGroundRoute(draft));setRouteView('highGround');}catch(error){setError(String(error));}}}>Add high-ground route</button>
                <button disabled={busy||!!draft.infantryTunnel&&!!draft.highGround&&draft.tunnelWidth>=6&&draft.tunnelHeight>=4} onClick={()=>{try{update(makeThreeRouteSeam(draft));setRouteView('primary');}catch(error){setError(String(error));}}}>Make three-route seam</button>
                <button disabled={busy} onClick={()=>{try{update(addFlatLandBridge(draft));setRouteView('highGround');}catch(error){setError(String(error));}}}
                  title="Shape a wide, level deck between the landings, with graded ramps and a separate lower tunnel.">
                  {draft.highGround?'Shape ridge as flat land bridge':'Add flat land bridge & cave'}
                </button>
                {routeKey&&<button disabled={busy} onClick={()=>{update({[routeKey]:undefined});setRouteView('primary');}}>Remove {infantry?'infantry tunnel':'high-ground route'}</button>}
                {selectedSection&&<button disabled={busy} onClick={()=>{update({sections:draft.sections!.filter(section=>section.id!==selectedSection.id)});setRouteView('primary');}}>Remove seam section</button>}
                </div></details>
                {!routeKey&&<label><input type="checkbox" aria-label="Open-sky road" checked={routeDraft!.openRoad??false} disabled={busy} onChange={e=>updateRoute({openRoad:e.target.checked,archSegments:undefined,...(e.target.checked?{tunnelWidth:Math.max(4,routeDraft!.tunnelWidth),tunnelHeight:Math.max(4,routeDraft!.tunnelHeight)}:{})})}/> Open sky above road</label>}
              </div>
              <p className="gs-sr-only" aria-label="Seam route requirements">Player cave: {draft.infantryTunnel?'drafted':'missing'} · Warthog route: {draft.tunnelWidth>=6&&draft.tunnelHeight>=4?'design width set':'widen the primary passage'} · Canyon tops: {draft.highGround?'drafted':'missing'}. Drafts are not gameplay acceptance.</p>
              {ridge&&<div className="bsp-actions">
                <button disabled={busy||!selectionMatches} onClick={()=>{setViewedBsp(draft.baseBspIndex??0);armEdge('base','ridge');}}>Pick ridge start on this BSP</button>
                <button disabled={busy||!selectionMatches} onClick={()=>armEdge('donor','ridge')}>Pick ridge end on donor BSP</button>
                <button disabled={busy||routeDraft!.tunnelWidth>=6} onClick={()=>updateRoute({tunnelWidth:6})}>Widen ridge for Warthog</button>
                {draft.terrainSeam&&<button disabled={busy} onClick={()=>{try{
                  const filled=fillTerrainToRidge(draft);
                  if(filled===draft){setError('The terrain shoulders already reach the ridge deck.');return;}
                  update({terrainSeam:filled.terrainSeam});
                }catch(error){setError(String(error));}}}>Fill terrain to ridge</button>}
                <small>A six-unit ridge also checks both sides of the deck for missing collision floor. Drive the compiled route to verify handling.</small>
              </div>}

              </>}
              {!draft.separateNativeBsps && <details className="bsp-edge-controls"><summary>Edge stitching{draft.sections?.length ? ` · ${draft.sections.length}` : ""}</summary>
                <div className="bsp-actions">
                  <button disabled={busy||!applied} aria-pressed={edgeTarget==='base'} onClick={()=>armEdge('base')}>Pick edge in this BSP</button>
                  <button disabled={busy||!applied} aria-pressed={edgeTarget==='donor'} onClick={()=>armEdge('donor')}>Pick edge in donor BSP</button>
                  <button disabled={busy||!native||!applied||!edgePicks.base||!edgePicks.donor||(draft.sections?.length??0)>=8} onClick={()=>void perform(async current=>{
                    const signature=assemblySignature(draft);await onSave();if(!current()||latest.current.signature!==signature)return;
                    const next=await call<Plan>('plan_bsp_assembly',{projectId:project.id,donorProjectId:donor,donorBspIndex:index,edges:[edgePicks.base,edgePicks.donor]});
                    if(current()&&latest.current.signature===signature){update(next);setRouteView(`section:${next.sections!.at(-1)!.id}`);setEdgePicks({});}
                  })}>Add seam section from edges</button>
                  {edgeTarget&&<button onClick={()=>setEdgeTarget(null)}>Cancel edge selection</button>}
                </div>
                <p role="status">{edgeTarget?`Click an edge on ${edgeTarget==='base'?'this region, then an edge on the donor':'the donor region'}.`:`Edges: ${edgePicks.base?'this BSP selected':'pick this BSP'} · ${edgePicks.donor?'donor selected':'pick donor'}.`} Apply the connection before picking edges.</p>
              </details>}
              {pickedSurface&&project.source?.sha256===pickedSurface.sourceHash&&pickedSurface.bspIndex===(draft.baseBspIndex??0)&&<button disabled={busy} onClick={()=>updateRoute({tunnelPoints:routeDraft!.tunnelPoints.map((p,i)=>i===0?[...pickedSurface.point]:p)})}>Use selected landscape for entrance</button>}
              {!selectionMatches && (
                <div className="bsp-selection-warning" role="status">
                  <p>
                    This draft connects {draft.donorTitle}. Plan the selected map and section to replace it,
                    or return to this draft.
                  </p>
                  <button
                    disabled={busy}
                    onClick={() => {
                      setDonor(draft.donorProjectId);
                      setIndex(draft.donorBspIndex);
                      setBaseIndex(draft.baseBspIndex ?? 0);
                      if (canExtend) setViewedBsp(draft.baseBspIndex ?? 0);
                    }}
                  >
                    Return to current draft
                  </button>
                </div>
              )}
              <ol className="bsp-workflow" aria-label="Connection steps" title="Pick both landings, adjust the route, preview clearance, then apply and build.">
                <li data-done={selectionMatches}>1 · Plan</li>
                <li data-done={!!report && selectionMatches}>2 · Preview</li>
                <li data-done={applied && selectionMatches}>3 · Apply</li>
                <li>4 · Build &amp; test in Halo</li>
              </ol>
              <div className="bsp-route-tools">
              {!editingRetained && !ridge && (!draft.separateNativeBsps || canExtend && baseParts.length <= 14) && (
                <div className="bsp-actions" aria-label="Pick connection landings">
                  <button type="button" disabled={busy || !selectionMatches} aria-pressed={pickingLanding === 'connector' && edgeTarget === 'base'}
                    onClick={() => { setViewedBsp(draft.baseBspIndex ?? 0); armEdge('base', 'connector'); }}>Pick current BSP landing</button>
                  <button type="button" disabled={busy || !selectionMatches} aria-pressed={pickingLanding === 'connector' && edgeTarget === 'donor'}
                    onClick={() => armEdge('donor', 'connector')}>Pick donor landing</button>
                </div>
              )}
              <div className="bsp-actions" aria-label="Edit route points">
                <button type="button" aria-pressed={showRouteHandles && !moveDonorHandle} aria-label={showRouteHandles&&!moveDonorHandle?"Hide route handles":undefined} title="Select a point and drag an axis. Snap moves in half units. Red segments are too steep or too short." disabled={busy || !selectionMatches}
                  onClick={() => {setMoveDonorHandle(false);setShowRouteHandles(!showRouteHandles || moveDonorHandle);}}>
                  {showRouteHandles && !moveDonorHandle ? 'Hide points' : 'Drag route points'}
                </button>
                <button type="button" disabled={busy || !selectionMatches || editingRetained} aria-pressed={showRouteHandles && moveDonorHandle} title="Drag the square or an axis to move the donor BSP and its landings together."
                  onClick={() => {setShowRouteHandles(!showRouteHandles || !moveDonorHandle);setMoveDonorHandle(!moveDonorHandle);}}>
                  {showRouteHandles && moveDonorHandle ? 'Hide BSP handle' : 'Move neighboring BSP'}
                </button>
                {!draft.terrainSeam && (!draft.separateNativeBsps || draft.preserveDonorBsp && !draft.openRoad) &&
                  <button type="button" disabled={busy || routeDraft!.tunnelPoints.length >= 16} aria-label="Add bend before imported floor" title="Add a route point before the donor landing" onClick={addRouteBend}>Add bend</button>}
              </div>
              {selectedSection&&<label className="bsp-section-name">Section name<input aria-label="Seam section name" maxLength={60} value={selectedSection.name} onChange={e=>update({sections:draft.sections!.map(section=>section.id===selectedSection.id?{...section,name:e.target.value}:section)})}/></label>}
              {(!draft.terrainSeam || !!selectedSection) && !routeKey && (
                <label>Opening <select aria-label="Seam opening shape"
                  value={routeDraft!.archSegments ? 'arch' : routeDraft!.openRoad ? 'road' : 'tunnel'}
                  disabled={busy || lockedRouteShape} onChange={event => {
                    const opening = event.target.value;
                    updateRoute({ archSegments: opening === 'arch' ? 6 : undefined, openRoad: opening === 'road',
                      ...(opening === 'road' ? {
                        tunnelWidth: Math.max(nativePrimary ? 6 : 4, routeDraft!.tunnelWidth),
                        tunnelHeight: Math.max(4, routeDraft!.tunnelHeight),
                      } : {}) });
                  }}>
                  <option value="tunnel">Rectangular tunnel</option>
                  {(!nativePrimary || draft.preserveDonorBsp) && <option value="arch">Arched cave</option>}
                  <option value="road" disabled={nativePrimary && (!draft.preserveDonorBsp || draft.tunnelPoints.length > 2)}>Open canyon road</option>
                </select></label>
              )}
              </div>
              {lockedRouteShape && <small>The landings stay fixed. Moving a bend checks clearance and applies the new cut when it passes.</small>}
              <div className="bsp-route-review">
              <div className="bsp-seam-sliders">
                <label>Width <output>{routeDraft!.tunnelWidth.toFixed(1)}</output><input type="range" aria-label="Seam preview width" disabled={lockedRouteShape} min={minRouteWidth} max={16} step={.1} value={routeDraft!.tunnelWidth} onChange={e=>updateRoute({tunnelWidth:Number(e.target.value)})} onPointerUp={()=>void previewDraft()} onKeyUp={previewSliderKey}/></label>
                <label>Head clearance <output>{routeDraft!.tunnelHeight.toFixed(1)}</output><input type="range" aria-label="Seam preview height" disabled={lockedRouteShape} min={minRouteHeight} max={16} step={.1} value={routeDraft!.tunnelHeight} onChange={e=>updateRoute({tunnelHeight:Number(e.target.value)})} onPointerUp={()=>void previewDraft()} onKeyUp={previewSliderKey}/></label>
                {routeDraft!.archSegments&&<label>Arch facets <output>{routeDraft!.archSegments}</output><input type="range" aria-label="Seam arch facets" min={2} max={12} step={1} value={routeDraft!.archSegments} onChange={e=>updateRoute({archSegments:Number(e.target.value)})} onPointerUp={()=>void previewDraft()} onKeyUp={previewSliderKey}/></label>}
                <button disabled={busy||!native||!selectionMatches} onClick={()=>void previewDraft()}>{busy?'Rebuilding preview…':'Preview draft & triangles'}</button>

              </div>
              {gradeReview&&<div className="bsp-actions">
                <small>{gradeReview.issue}</small>
                {gradeReview.points&&<button type="button" disabled={busy||!selectionMatches}
                  title="Adjust bend heights only. Both landings stay fixed. Preview clearance before applying."
                  onClick={()=>{if(gradeReview.points)updateRoute({tunnelPoints:gradeReview.points});}}>
                  Smooth slope between landings
                </button>}
              </div>}
              {!!rampOptions.length&&(routeDraft?.tunnelPoints.length===2||activeRamp)&&<div className="bsp-actions">
                <small>Lengthen the climb with two ramps and a level turn. Both entrances stay fixed.</small>
                {rampOptions.map(({side,ramp})=><button key={side} type="button" disabled={busy||!selectionMatches||activeRamp?.side===side}
                  onClick={()=>previewRamp(ramp)}>Preview ramp {side===1?'left':'right'}</button>)}
                {activeRamp&&<button type="button" disabled={busy||!selectionMatches}
                  onClick={()=>previewRamp([activeRamp.ramp[0],activeRamp.ramp[5]])}>Restore straight route</button>}
              </div>}
              {needsDragReview && !dragReviewReady && selectionMatches && !applied &&
                <small role="status">{busy ? 'Checking the moved connection…' : 'Preview the moved connection before applying.'}</small>}
              <div className="bsp-actions bsp-build-actions" aria-label="Connection actions">
                <button
                  disabled={busy || applied || fitChanged || !selectionMatches || needsDragReview&&!dragReviewReady}
                  title={needsDragReview&&!dragReviewReady?"Preview the moved BSP and resolve any clearance failures before applying.":undefined}
                  onClick={() => {
                    if (dragReviewReady) applyCheckedConnection(draft);
                    else void previewDraft(draft, false, true);
                  }}
                >
                  Apply connection
                </button>
                <button
                  disabled={busy || !applied || !project.bspAssembly || !selectionMatches}
                  onClick={() =>
                    void perform(async (current) => {
                      const request = { projectId: project.id, signature: assemblySignature(draft) };
                      await onSave();
                      const matches = () =>
                        current() &&
                        latest.current.projectId === request.projectId &&
                        latest.current.signature === request.signature;
                      if (!matches()) return;
                      setRouteIssue(null);
                      setReport(null);
                      setCheckedDraft(null);
                      const checked = await call<AssemblyReport>('preview_bsp_assembly', {
                        projectId: project.id, includeGeometry:true,
                        nativeBspIndex: draft.separateNativeBsps ? nativeBspIndex : undefined,
                      }).catch(cause=>{
                        const point=assemblyRouteIssuePoint(String(cause));
                        if(point && matches()) setRouteIssue({signature:request.signature,point});
                        throw cause;
                      });
                      if (matches()) {setReport(checked);if(checked.viewport)window.dispatchEvent(new CustomEvent('gs:bsp-source-preview',{detail:checked.viewport}));}
                    })
                  }
                >
                  {draft.separateNativeBsps ? 'Preview native BSP & clearance' : 'Preview joined seam & clearance'}
                </button>
                <button
                  disabled={busy || !applied || !project.bspAssembly || !selectionMatches}
                  onClick={() =>
                    void perform(async (current) => {
                      const signature = assemblySignature(draft);
                      await onSave();
                      if (current() && latest.current.signature === signature) onBuild();
                    })
                  }
                >
                  {draft.separateNativeBsps ? 'Open Build & playtest' : 'Build & playtest connection'}
                </button>
              </div>
              </div>
              <div className="bsp-settings">

                {draft.tunnelPoints.length>=2&&<label title="Move the donor and all its landings together, then check clearance.">Distance between landings
                  <NumberField
                    value={Math.hypot(draft.tunnelPoints.at(-1)![0]-draft.tunnelPoints[0][0], draft.tunnelPoints.at(-1)![1]-draft.tunnelPoints[0][1])}
                    min={0.5} max={6000} step={0.5} label="Distance between BSP landings" disabled={busy || editingRetained}
                    onCommit={distance=>{
                      const next=moveDonorToLandingDistance(draft,distance);
                      updatePlacement(next);
                    }}
                  />
                </label>}
                {vector(
                  draft.translation,
                  (v) => updatePlacement(transformAssembly(draft, v, draft.yawDegrees)),
                  'Section position',
                  editingRetained,
                )}
                <label>
                  Yaw
                  <NumberField
                    value={draft.yawDegrees}
                    min={-360}
                    max={360}
                    step={1}
                    label="BSP section yaw"
                    disabled={editingRetained}
                    onCommit={(v) =>
                      updatePlacement(
                        entrancePivot
                          ? rotateAssemblyAtEntrance(draft, v)
                          : transformAssembly(draft, draft.translation, v),
                      )
                    }
                  />
                </label>
                <label>
                  {routeDraft!.archSegments?'Arch radius':'Tunnel width'}
                  <NumberField
                    value={routeDraft!.archSegments?routeDraft!.tunnelWidth/2:routeDraft!.tunnelWidth}
                    min={routeDraft!.archSegments ? 0.4 : minRouteWidth}
                    max={routeDraft!.archSegments?8:16}
                    step={0.1}
                    label={routeDraft!.archSegments?'Tunnel arch radius':'Tunnel width'}
                    disabled={editingRetained && routeView === 'primary'}
                    onCommit={(v) => updateRoute({ tunnelWidth:routeDraft!.archSegments?v*2:v })}
                  />

                </label>
                <label>
                  Clear height
                  <NumberField
                    value={routeDraft!.tunnelHeight}
                    min={minRouteHeight}
                    max={16}
                    step={0.1}
                    label="Tunnel clear height"
                    disabled={editingRetained && routeView === 'primary'}
                    onCommit={(v) => updateRoute({ tunnelHeight: v })}
                  />
                </label>
              </div>
              {!secondary && !draft.openRoad && !draft.separateNativeBsps && <div className="bsp-toggles"><label>
                <input type="checkbox" checked={draft.fitPassageFloor ?? false} disabled={busy}
                  onChange={event=>update({fitPassageFloor:event.target.checked})}/> Fit floor through entrances
              </label></div>}
              {draft.terrainSeam&&<div className="bsp-settings">
                <label>Shoulders<NumberField value={draft.terrainSeam.shoulderWidth} min={2} max={24} step={0.5} label="Terrain shoulder width" onCommit={value=>update({terrainSeam:{...draft.terrainSeam!,shoulderWidth:value}})}/></label>
                <label>Bank height<NumberField value={draft.terrainSeam.bankHeight} min={0} max={12} step={0.25} label="Terrain bank height" onCommit={value=>update({terrainSeam:{...draft.terrainSeam!,bankHeight:value}})}/></label>
                <label title="Grade the whole driving lane into the existing ground at both ends.">
                  <input type="checkbox" checked={draft.terrainSeam.gradeRoad ?? false} disabled={busy}
                    onChange={event => {
                      const seam = draft.terrainSeam!;
                      updatePlacement({
                        ...draft, terrainSeam: {
                          ...seam, gradeRoad: event.target.checked || undefined,
                          bearingDegrees: event.target.checked ? seam.bearingDegrees ?? 0 : seam.bearingDegrees,
                        },
                      });
                    }}/> Grade full road width
                </label>
                <button disabled={busy||draft.terrainSeam.bankHeight===0} onClick={()=>updatePlacement(flattenTerrainConnector(draft))}>Start with flat connector</button>
                <span>Low-poly strip between the original edges; source texture scale stays intact. Start flat, then shape the shoulders and banks. Apply, check source and compile before playtesting.</span>
              </div>}
              <div className="bsp-toggles">
                <label>
                  <input
                    type="checkbox"
                    checked={entrancePivot}
                    onChange={(e) => setEntrancePivot(e.target.checked)}
                  />{' '}
                  Rotate around tunnel entrance
                </label>
                <label>
                  <input
                    type="checkbox"
                    aria-label="Include donor scenery"
                    checked={draft.includeDonorScenery ?? false}
                    disabled={busy}
                    onChange={(e) => update({ includeDonorScenery: e.target.checked })}
                  />{' '}
                  Include donor source scenery (single-BSP maps)
                </label>
              </div>
              <p>
                Retain the donor’s scenery models and placement settings in the compiled map. Scenery follows
                the section transform; matching editable tags are required. Donor weapons, vehicles,
                objectives, scripts and named-object bindings are separate.
              </p>
              <details className="bsp-precision"><summary>Point coordinates</summary>
              <div className="bsp-waypoints">
                {routeDraft!.tunnelPoints.map((point, i) => {
                  const fixed = editingRetained && routeView === 'primary' && retainedConnectorAnchor(routeDraft!.tunnelPoints.length, i);
                  return <div key={i}>
                    {showRouteHandles && !moveDonorHandle && !fixed && <button type="button" disabled={busy}
                      onClick={() => setRoutePointSelection(i)}>Select {i === 0 ? "destination floor" : i === routeDraft!.tunnelPoints.length - 1 ? "imported floor" : "bend " + i}</button>}
                    {vector(
                      point,
                      (value) => updateRoutePoint(i, value),
                      i === 0
                        ? 'Destination floor'
                        : i === routeDraft!.tunnelPoints.length - 1
                          ? 'Imported floor'
                          : `Bend ${i}`,
                      fixed,
                    )}
                    {!fixed && i > 0 && i < routeDraft!.tunnelPoints.length - 1 && (
                      <button
                        onClick={() => updateRoute({ tunnelPoints: routeDraft!.tunnelPoints.filter((_, k) => k !== i) })}
                      >
                        Remove bend
                      </button>
                    )}
                  </div>;
                })}
              </div>
              </details>
              <div className="bsp-settings">
                {draft.preserveDonorBsp ? <small>The intact region uses the original donor map.</small> :
                <div className="bsp-donor-source">
                  <label>Donor editable tags
                  <input
                    aria-label="Donor editable tags"
                    value={draft.donorTagsDirectory}
                    onChange={(e) => update({ donorTagsDirectory: e.target.value.trim() ? e.target.value : '' })}
                  /></label>
                  <button
                    type="button"
                    disabled={!native || busy}
                    onClick={() =>
                      void perform(async (current) => {
                        const signature = assemblySignature(draft);
                        const folder = await call<string | null>('choose_setting_path', {
                          key: 'hekTagsDirectory',
                        });
                        if (folder && current() && latest.current.signature === signature)
                          update({ donorTagsDirectory: folder });
                      })
                    }
                  >
                    Browse donor tags
                  </button>
                  {draft.donorSource.cacheVersion===609 && (buildRuntime==='haloCustomEdition'||buildRuntime==='chupathingyCe'||buildRuntime==='mccSteam')
                      ? draft.donorTagsDirectory.trim()
                        ? <button type="button" disabled={busy} onClick={()=>update({donorTagsDirectory:''})}>Use original donor map</button>
                        : <small>Invader will recover the region and its dependencies from the original CE map. Keep its resource maps connected.</small>
                      : !draft.donorTagsDirectory.trim() && <small>Connect matching editable tags before building this map.</small>}
                </div>}
                <label>
                  {ridge?'Cliff path material':routeDraft!.openRoad ? 'Road material' : 'Tunnel material'}
                  <input
                    aria-label={routeDraft!.openRoad ? 'Road environment shader' : 'Tunnel environment shader'}
                    list={project.id+"-connection-materials"}
                    value={routeDraft!.tunnelShaderPath}
                    onChange={(e) => updateRoute({ tunnelShaderPath: e.target.value })}
                  />
                  <datalist id={project.id+'-connection-materials'}>{sourceShaders.map(tag=><option key={tag.id} value={tag.path}/>)}</datalist>
                </label>
                <div className="bsp-material-actions">
                  {(!draft.terrainSeam||secondary)&&<button type="button" disabled={busy||!pickedMaterial}
                    title={pickedMaterial?.path??'Select solid rock or ground on the original map in the viewport.'}
                    onClick={()=>pickedMaterial&&updateRoute({tunnelShaderPath:pickedMaterial.path})}>Use selected surface material</button>}
                  {sourceMetal&&<button onClick={()=>updateRoute({tunnelShaderPath:sourceMetal.path})}>Use source metal</button>}
                  {(()=>{const shader=sourceShaders.find(tag=>tag.path===routeDraft!.tunnelShaderPath),bitmap=shader?.references.find(ref=>ref.class==='bitm'&&/base map|diffuse map/i.test(ref.label));return bitmap&&<details><summary>Preview material bitmap</summary><BitmapPreview project={project} tagId={bitmap.targetId}/></details>;})()}
                </div>
              </div>
              <fieldset>
                <legend>Build layout</legend>
                {canPreserveBsp && draft.terrainSeam && draft.atlasFromRegionId && draft.yawDegrees === 0
                  && draft.donorBspIndex === 0 && draft.tunnelPoints.length === 2
                  && !draft.infantryTunnel && !draft.highGround && !draft.archSegments
                  && !draft.sections?.length && !draft.visibilityZones?.length && !draft.nativeSeals?.length && (
                  <button type="button" disabled={busy} onClick={() => update({
                    separateNativeBsps: true, preserveDonorBsp: true, openRoad: true,
                    terrainSeam: undefined, restoreDonorSkyPortals: false, tunnelBakeFill: false,
                    tunnelWidth: Math.max(6, draft.tunnelWidth), tunnelHeight: Math.max(4, draft.tunnelHeight),
                    tunnelShaderPath: draft.terrainSeam!.baseShaderPath,
                  })}>Keep both BSPs and build the crossing</button>
                )}
                <label><input type="checkbox" checked={draft.separateNativeBsps ?? false} disabled={busy || canExtend || !!draft.terrainSeam}
                  onChange={event => update({ separateNativeBsps: event.target.checked, restoreDonorSkyPortals: event.target.checked ? false : draft.restoreDonorSkyPortals, preserveDonorBsp: event.target.checked && draft.preserveDonorBsp, tunnelBakeFill: event.target.checked && draft.tunnelBakeFill })} /> Separate native BSPs</label>
                {!draft.separateNativeBsps && <label title="Restore original donor portal outlines that separate native sky regions. Check portal source and rebuild to confirm that the doorway geometry still seals.">
                  <input type="checkbox" checked={draft.restoreDonorSkyPortals ?? false} disabled={busy}
                    onChange={event => update({ restoreDonorSkyPortals: event.target.checked })} /> Restore donor sky portals
                </label>}
                {draft.separateNativeBsps && <>
                  <p>{draft.preserveDonorBsp ? 'Spark keeps both native BSPs and builds only the connector. Choose MCC13.' : canExtend ? 'Spark keeps the existing BSPs and prepares the donor and its passage for preview. Native build verifies the new switch volumes, clearance, and regional placements.' : 'Use one straight enclosed passage. Spark builds paired switch volumes and bakes each BSP. Choose MCC13 for donor starts and teleporters.'}</p>
                  {canPreserveBsp && (!stockAtlasSeed || !!draft.atlasFromRegionId) && baseParts.length <= 14 && <div>
                    <label title={draft.tunnelPoints.length > 2 ? 'Remove the bends before changing BSP preservation.' : undefined}><input type="checkbox" checked={draft.preserveDonorBsp ?? false} disabled={busy || editingRetained || draft.tunnelPoints.length > 2 || (!draft.preserveDonorBsp && (draft.yawDegrees !== 0 || !!draft.nativeSeals?.length))}
                      onChange={event => update({ preserveDonorBsp: event.target.checked, openRoad: event.target.checked && draft.openRoad, tunnelBakeFill: event.target.checked && !draft.openRoad })} /> Preserve both BSPs in native build</label>
                    {draft.preserveDonorBsp && <label title={draft.tunnelPoints.length > 2 ? 'Remove the bends to use a straight land bridge.' : undefined}>
                      <input type="checkbox" checked={draft.openRoad ?? false} disabled={busy || editingRetained || draft.tunnelPoints.length > 2}
                        onChange={event => update(event.target.checked ? {
                          openRoad: true, tunnelBakeFill: false, tunnelWidth: Math.max(6, draft.tunnelWidth), tunnelHeight: Math.max(4, draft.tunnelHeight),
                        } : { openRoad: false })} /> Open land bridge
                    </label>}
                    {draft.preserveDonorBsp && !draft.openRoad && <label
                      title="Bakes neutral light into the enclosed connector. The selected surface shader stays intact.">
                      <input type="checkbox" checked={draft.tunnelBakeFill ?? false} disabled={busy}
                        onChange={event => update({ tunnelBakeFill: event.target.checked })} /> Bake tunnel lighting
                    </label>}
                    {draft.preserveDonorBsp && !draft.openRoad && <label
                      title="Fit a shallow grade so the receiving floor is lower at each donor switch. The donor stays intact.">
                      <input type="checkbox" checked={draft.directionalDonorLanding ?? false} disabled={busy}
                        onChange={event => update({ directionalDonorLanding: event.target.checked })} /> Fit floor at donor switches
                    </label>}
                    {!draft.preserveDonorBsp && <button type="button" disabled={busy || !native || !selectionMatches || draft.yawDegrees !== 0}
                      onClick={() => void previewDraft(draft, true)}>Preview connector with donor intact</button>}
                    <p className="subtle">With preservation enabled, apply and save the connection, then build for MCC13. The connector gets its own BSP slot. Leave straight space around each landing for the native switches.</p>
                  </div>}
                  <button type="button" disabled={busy || !native || !selectionMatches || !applied}
                    onClick={() => void checkNativeStructure()}>Check structure in Halo Tool</button>
                  <small>Apply and save the connection first. This checks native collision and structure before lighting and map compilation.</small>
                  {visibleWitness?.sourceSha256 === project.source?.sha256 && visibleWitness?.assemblySignature === assemblySignature(draft) &&
                    <button type="button" onClick={() => setVisibleWitness(null)}>Clear native error overlay</button>}
                  {currentStructureCheck && (
                    <div role={currentStructureCheck.passed ? 'status' : 'alert'}>
                      <strong>{currentStructureCheck.passed
                        ? (currentStructureCheck.messages.length ? 'Native structure passed with warnings' : 'Native structure passed')
                        : 'Native structure check failed'}</strong>
                      {currentStructureCheck.issue && <p>{currentStructureCheck.issue}</p>}
                      {structureActions.length > 0 && <ul>{structureActions.map(action => <li key={action}>{action}</li>)}</ul>}
                      {currentStructureCheck.witnesses.map(witness => {
                        try {
                          const geometry = parseHaloWrl(witness.text);
                          const locations = [
                            ...geometry.segments.slice(0, 4).map(edge => ['Edge', edge.start] as const),
                            ...geometry.faces.slice(0, 4).map(face => ['Face', face.a] as const),
                          ];
                          return locations.length > 0 && <details key={witness.name}>
                            <summary>Affected areas in {witness.name}</summary>
                            <button type="button" onClick={() => {
                              if (project.source) setVisibleWitness({ sourceSha256: project.source.sha256,
                                assemblySignature: assemblySignature(draft), diagnostics: geometry, frameRequested: true });
                            }}>Show native errors in viewport</button>
                            <ul>{locations.map(([label, point], index) => (
                              <li key={index}>{label} near {point.map(axis => axis.toFixed(3)).join(', ')} in Halo world units</li>
                            ))}</ul>
                          </details>;
                        } catch {
                          return <p key={witness.name}>Spark couldn’t display the geometry locations from {witness.name}.</p>;
                        }
                      })}
                      {currentStructureCheck.messages.length > 0 && <details>
                        <summary>Halo Tool messages</summary>
                        <ul>{currentStructureCheck.messages.map(message => <li key={message}>{message}</li>)}</ul>
                      </details>}
                    </div>
                  )}
                  {!canExtend && <label>Preview native BSP <select value={nativeBspIndex} disabled={busy}
                    onChange={event => {setNativeBspIndex(Number(event.target.value)); setReport(null);}}>
                    <option value={0}>BSP 0 · Current region</option>
                    <option value={1}>BSP 1 · Donor region</option>
                  </select></label>}
                </>}
              </fieldset>
              <div className="bsp-actions">
                <button
                  disabled={busy || (draft.separateNativeBsps && (!draft.preserveDonorBsp || !!draft.openRoad)) || !!draft.terrainSeam&&!routeKey&&!selectedSection || routeDraft!.tunnelPoints.length >= 16}
                  onClick={addRouteBend}
                >
                  Add tunnel bend
                </button>
                <button
                  disabled={busy || !project.bspAssembly}
                  onClick={() => onEdit({ ...project, bspAssembly: null }, 'Remove BSP connection')}
                >
                  Remove connection
                </button>
                {!applied && project.bspAssembly && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      const saved = project.bspAssembly!;
                      setFitFrame(null);setDraft(saved);
                      setDonor(saved.donorProjectId);
                      setIndex(saved.donorBspIndex);
                      setBaseIndex(saved.baseBspIndex ?? 0);
                      if (canExtend) setViewedBsp(saved.baseBspIndex ?? 0);
                      setReport(null);
                      setError('');
                    }}
                  >
                    Reset draft to applied connection
                  </button>
                )}
              </div>
              {report && selectionMatches && (
                <div role="status">
                  <strong>
                    {draft.openRoad && report.routeClearance?.[0]?.lateralSamples
                      ? <>Road preview checked from side to side · {draft.tunnelWidth.toFixed(1)} units wide</>
                      : <>Source clearance checked at {report.walkSamples} points · {report.outputTriangles.toLocaleString()} triangles.</>}
                  </strong>
                  <details className="bsp-help"><summary>Preview details</summary>
                  {(report.donorScenery ?? 0) > 0 && (
                    <p>{report.donorScenery} donor scenery placements will be retained in the build.</p>
                  )}
                  {!!report.intactSwitches?.length && <p>Planned native switches: {report.intactSwitches.join(' · ')}</p>}
                  {report.nativePartitions && <p>BSP {report.nativePartitions.selected} · {report.nativePartitions.overlapSamples} shared corridor-floor samples · Largest floor difference {report.nativePartitions.maxFloorDelta.toFixed(4)} world units.</p>}
                  {report.nativeGameplayBudget && <NativeGameplayBudget profileId={project.megaworldRuntimeRegistrationId} budget={report.nativeGameplayBudget}
                    separate={!!draft.separateNativeBsps}
                    cacheTarget={(draft.separateNativeBsps && canExtend) || buildRuntime === 'mccSteam' ? 'MCC13'
                      : (buildRuntime === 'haloCustomEdition' || buildRuntime === 'chupathingyCe') ? 'CE609' : undefined} />}
                  {report.nativeGameplayBudgetError && <p>Gameplay placement budget unavailable. {report.nativeGameplayBudgetError}</p>}
                  {report.routeClearance?.map(route=><p key={route.label}>{route.label}: {route.walkSamples} center samples{route.lateralSamples ? " · "+route.lateralSamples+" across the route" : ""} · design width {route.width} · clear height {route.clearHeight}.</p>)}
                  {!!report.sourcePreflight?.lightingRisks && (
                    <div>
                      <p>{report.sourcePreflight.lightingRisks} thin render faces may fail native lighting. The preview outlines the thinnest examples in yellow.</p>
                      <ul>{report.sourcePreflight.lightingExamples.map(issue => (
                        <li key={issue.triangle}>Triangle {issue.triangle} · {issue.material} · {issue.center.map(value => value.toFixed(3)).join(', ')}</li>
                      ))}</ul>
                    </div>
                  )}
                  {!!report.sourcePreflight?.facingRisks && (
                    <p>{report.sourcePreflight.facingRisks} copied stock faces point against their vertex normals. Review the purple faces in the viewport.</p>
                  )}
                  {report.sourcePreflight?.overlapCheckIncomplete && (
                    <p>The overlap check reached its search limit. Check dense regions in smaller joins for a complete preview.</p>
                  )}
                  {report.warnings.map(w=><p key={w}>{w}</p>)}
                  </details>
                  {report.otherNativeBspIssue && <p role="alert">{report.otherNativeBspIssue}</p>}
                  {!!report.terrainStartIssues?.length && <div role="alert">
                    <p>The landing covers {report.terrainStartIssues.length === 1 ? "one spawn" : report.terrainStartIssues.length + " spawns"}.
                      {report.terrainStartIssues.some(issue => issue.imported)
                        ? " Move the landing clear of the imported starts and preview again."
                        : " Raise the covered starts or move the landing before building."}</p>
                    {lifted && <button type="button" disabled={busy}
                      title="Keep each starting point in the same spot and raise it just above the new ground. Preview the crossing again to check clearance."
                      onClick={() => {
                        if (busy || projectNow.current !== project || latest.current.signature !== draftSignature) return;
                        onEdit(lifted, 'Lift player starts onto the landing');
                        setReport(null);
                        setCheckedDraft(null);
                        setError('');
                      }}>{report.terrainStartIssues.length === 1 ? "Lift spawn onto landing" : "Lift spawns onto landing"}</button>}
                    <ul>{report.terrainStartIssues.map(issue => <li key={String(issue.imported) + issue.index}>
                      {issue.imported ? "Imported" : "Destination"} spawn {issue.index + 1} · {issue.position.map(value => value.toFixed(2)).join(", ")} · floor Z {issue.floorHeight.toFixed(2)}
                      {!issue.imported && project.scene.some(object => object.id === "spawn-" + issue.index) && <button onClick={() => { selectObject("spawn-" + issue.index); revealPanel("inspector"); }}>Select spawn</button>}
                    </li>)}</ul>
                  </div>}
                  {!!report.terrainSceneryIssues?.length && <details open>
                    <summary>Scenery to review ({report.terrainSceneryIssues.length})</summary>
                    <p>The terrain join lowered or removed the ground under these props.</p>
                    <ul>{report.terrainSceneryIssues.map(issue => <li key={String(issue.imported) + issue.id}>
                      {issue.name}{issue.imported ? " · Imported" : ""} · {issue.floorHeight === null ? "No floor nearby" : (issue.position[2] - issue.floorHeight).toFixed(2) + " units above the ground"}
                      {!issue.imported && <button onClick={() => { selectObject(issue.id); revealPanel("inspector"); }}>Select scenery</button>}
                    </li>)}</ul>
                  </details>}
                  {report.sourcePreflight && report.sourcePreflight.blockedFaces > 0 ? (
                    <div role="alert">
                      <p>Native build blocked by {report.sourcePreflight.blockedFaces} source faces. The preview outlines examples in red and overlapping faces in orange. Adjust the join and check the preview again.</p>
                      <ul>{report.sourcePreflight.examples.map(issue => (
                        <li key={issue.triangle}>Triangle {issue.triangle} · {issue.material} · {issue.center.map(value => value.toFixed(3)).join(', ')} · {issue.reason}{issue.overlapsTriangle !== undefined ? ` with triangle ${issue.overlapsTriangle}` : ''}</li>
                      ))}</ul>
                    </div>
                  ) : null}
                </div>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="bsp-error">
              {error}
              {sourceSha256 && routeIssue?.signature === draftSignature && <button type="button" onClick={() => {
                const bspIndex = draft?.baseBspIndex ?? 0;
                setViewedBsp(bspIndex);
                setReviewPoint({sourceSha256, bspIndex, draftSignature, position:routeIssue.point});
              }}>Frame clearance issue</button>}
              {repairBend&&draft&&<button type="button" disabled={busy||!selectionMatches}
                title="Insert a point along this route without moving the floor. Drag it around the obstruction and preview clearance again."
                onClick={()=>{
                  updateRoute({tunnelPoints:repairBend.points});
                  setMoveDonorHandle(false);
                  setShowRouteHandles(true);
                  setRoutePointSelection(repairBend.index);
                  const bspIndex=draft.baseBspIndex??0;
                  setViewedBsp(bspIndex);
                  if(sourceSha256)setReviewPoint({sourceSha256,bspIndex,editPoint:true,
                    draftSignature:assemblySignature(draftNow.current),position:repairBend.bend});
                }}>Add bend here on this route</button>}
              {repairPoint>=0&&routeDraft&&<button type="button" disabled={busy||!selectionMatches}
                title="Select the nearest movable point on the current route. Drag its axes and preview clearance again."
                onClick={()=>{
                  setMoveDonorHandle(false);
                  setShowRouteHandles(true);
                  setRoutePointSelection(repairPoint);
                  setViewedBsp(draft?.baseBspIndex??0);
                  if(sourceSha256&&routeIssue)setReviewPoint({sourceSha256,bspIndex:draft?.baseBspIndex??0,draftSignature,position:routeIssue.point});
                }}>Select nearest {repairPoint===0?'destination floor':repairPoint===routeDraft.tunnelPoints.length-1?'imported floor':'bend '+repairPoint} on this route</button>}
            </p>
          )}
          </>}
        </div>
      )}
    </details>
  );
}
