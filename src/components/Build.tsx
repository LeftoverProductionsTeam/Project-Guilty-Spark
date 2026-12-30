import { mergeDependencyChoice } from '../dependencyGuide';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createLatestRefresh } from '../latestRefresh';
import { assemblySignature } from '../bspAssembly';
import { isReviewedCeSpatialSource, routeBuildWarnings } from '../sourcePreflight';
import { BSP_STRUCTURE_WITNESS, type BspStructureWitness } from '../haloWrl';
import {
  ArrowRight,
  Check,
  Circle,
  FileCheck2,
  FolderOpen,
  ArrowLeftRight,
  Hammer,
  Package,
  Play,
  RefreshCw,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { Bootstrap, CompatibilityReport, JobEvent, Project, Readiness, RuntimeId, TemplateReport } from '../types';
import { call, native } from '../api';
import { CheckRow, Notice, Pill } from './ui';
import { PREFERRED_RUNTIME, runtimeNames } from '../runtimeWorkbench';
import HeaderRuntime from './HeaderRuntime';
import BuildTargets, {addBuildTarget,selectBuildTarget} from './BuildTargets';
import RuntimeLiveRebuild from './RuntimeLiveRebuild';
import SmartEditPanel from './SmartEditPanel';
import MapExport from './MapExport';
import ConversionBitmapRepair from './ConversionBitmapRepair';
import {useHostingRuntime,useMapState,writeMapSession} from '../mapSession';
import './portabilityLab.css';
const PortabilityLab=lazy(()=>import('./PortabilityLab'));
export default function Build({
  project,
  data,
  logs,
  activeJob,
  dirty,
  epoch,
  onStart,
  onValidateExisting,
  onAction,
  onSettings,
  onSetupFlavor,
  onOnline,
  onRefresh,
  onResources,
  onOpenCompiled,
  onReviewGeometry,
  onReviewRoutes,
  onSourceLibrary,
  shareBuild,
  onSave,
  edit,
}: {
  project: Project;
  data: Bootstrap;
  logs: JobEvent[];
  activeJob: string | null;
  dirty: boolean;
  epoch: number;
  onStart: () => void;
  onValidateExisting: (spatialEdit?: boolean) => Promise<string>;
  onAction: (f: () => Promise<unknown>, success?: string) => Promise<void>;
  onSettings: () => void;
  onSetupFlavor?: (flavor:import('../runtimeWorkbench').OpenCeFlavor)=>void;
  onOnline: () => void;
  onRefresh: () => void;
  onResources: () => void;
  onOpenCompiled: (buildId:string) => void;
  onReviewGeometry: () => void;
  onReviewRoutes: () => void;
  onSourceLibrary: () => void;
  shareBuild?: boolean;
  onSave:(persist?:boolean)=>Promise<void>;
  edit:(project:Project,description:string)=>void;
}) {
  const [report, setReport] = useState<CompatibilityReport | null>(null);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [template, setTemplate] = useState<TemplateReport | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [checking, setChecking] = useState(true);
  const [validatingCache, setValidatingCache] = useState(false);
  const [preparing,setPreparing]=useState(false);
  const [view,setView]=useMapState<'build'|'portability'>(project.id,'build.view','build');
  const [historyOpen,setHistoryOpen]=useMapState(project.id,'build.historyOpen',false);
  const inputsPanel=useRef<HTMLDivElement>(null);
  function configureTargets(runtime?: RuntimeId) {
    if (runtime) writeMapSession(project.id,'tools.newRuntime',runtime);
    writeMapSession(project.id,'tools.targetsOpen',true);
    setView('build');
    requestAnimationFrame(()=>inputsPanel.current?.querySelector<HTMLSelectElement>('[aria-label="New engine target runtime"]')?.focus());
  }
  const [reportOpen, setReportOpen] = useState(false);
  const reportPanel=useRef<HTMLDetailsElement>(null);
  function reviewChecks() {
    setReportOpen(true);
    reportPanel.current?.querySelector('summary')?.focus();
  }
  const [outputOpen, setOutputOpen] = useState(false);
  useEffect(() => { if (activeJob) setOutputOpen(true); }, [activeJob]);
  async function validateCache(spatialEdit = false) {
    if (validatingCache) return;
    setValidatingCache(true);
    try {
      await onAction(async () => {
        if (spatialEdit && dirty) await onSave(true);
        const message = await onValidateExisting(spatialEdit);
        if (spatialEdit) onRefresh();
        return message;
      }, spatialEdit ? undefined : 'Existing cache checked and copied unchanged. No compilation or conversion was performed.');
    } finally {
      setValidatingCache(false);
    }
  }
  const setupProject=useRef<typeof project|null>(project);
  useEffect(()=>{setupProject.current=project;return ()=>{setupProject.current=null;};},[project]);
  const target=project.buildTargets?.find(t=>t.id===project.activeBuildTarget);
  const [playRuntime,setPlayRuntime,manualRuntime]=useHostingRuntime(project,data.settings.preferredHalo??PREFERRED_RUNTIME);
  const configured=project.buildTargets??[];
  function chooseBuildVersion(value:string){
    if(value==='default')edit({...project,activeBuildTarget:null},'Use default MCC tools');
    else if(value==='compare')setView('portability');
    else if(value.startsWith('add:')){
      const runtime=value.slice(4) as RuntimeId;
      edit(addBuildTarget(project,data.settings,true,runtime),'Set up '+runtimeNames[runtime]);
      configureTargets(runtime);
    }else{
      const profile=configured.find(t=>t.id===value);
      if(profile)edit(selectBuildTarget(project,profile),'Build for '+profile.name);
    }
  }
  const ceTarget=target?.builder==='invader-ce'&&['haloCustomEdition','chupathingyCe'].includes(target.runtimeId);
  const sourceScenario=data.entries.find(entry=>entry.id===project.id)?.scenarioType;
  const ceCopyPlay=!project.activeBuildTarget&&project.source?.cacheVersion===609&&sourceScenario===1;
  const xboxSource=project.source?.cacheVersion===5;
  const unsupportedTarget=target?.builder==='unsupported';
  type Audit = [PromiseSettledResult<CompatibilityReport>,PromiseSettledResult<Readiness>,PromiseSettledResult<TemplateReport|null>];
  const reportsRefresh=useRef<ReturnType<typeof createLatestRefresh<{id:string;ceTarget:boolean},Audit>>|null>(null);
  useEffect(()=>{
    const queue=createLatestRefresh(async({id,ceTarget}:{id:string;ceTarget:boolean}):Promise<Audit>=>Promise.allSettled([
      call<CompatibilityReport>('compatibility',{id}),
      call<Readiness>('launch_readiness',{id}),
      ceTarget?Promise.resolve(null):call<TemplateReport>('inspect_template',{id}),
    ]),()=>{});
    reportsRefresh.current=queue;
    return()=>{queue.dispose();if(reportsRefresh.current===queue)reportsRefresh.current=null;};
  },[]);
  useEffect(() => {
    let cancelled = false;
    async function fetchReports() {
      if (!native || !project.source) return;
      // Keep the repair workflow mounted while saving and refreshing its audit.
      setChecking(true);
      setIssues([]);
      const queue=reportsRefresh.current;if(!queue)return;
      const results = await queue.request({id:project.id,ceTarget:!!ceTarget});
      if (cancelled) return;
      setReport(results[0].status === 'fulfilled' ? results[0].value : null);
      setReadiness(results[1].status === 'fulfilled' ? results[1].value : null);
      setTemplate(results[2].status === 'fulfilled' ? results[2].value : null);
      setChecking(false);
      const labels = ['Compatibility check', 'Launch readiness', 'Metadata template'];
      setIssues(
        results.flatMap((result, index) =>
          result.status === 'rejected' ? [`${labels[index]}: ${String(result.reason)}`] : [],
        ),
      );
    }
    void fetchReports().catch(error=>{
      if(cancelled)return;
      setReport(null);setReadiness(null);setTemplate(null);setChecking(false);
      setIssues(['Build checks: '+String(error)]);
    });
    return () => {
      cancelled = true;
    };
  }, [project.id, project.modifiedAt, project.builds.length,project.conversionProfile,project.activeBuildTarget,project.buildTargets,project.megaworldRuntimeRegistrationId,dirty, data.settings, epoch]);
  const separateBsps = project.bspAssembly?.separateNativeBsps === true;
  const targetName=unsupportedTarget ? runtimeNames[target!.runtimeId] : ceTarget?(target!.runtimeId==='chupathingyCe'?'Chupathingy':'Custom Edition'):'MCC';
  const projectLogs = logs.filter((l) => l.projectId === project.id);
  const last = projectLogs.at(-1);
  const routeWarnings = activeJob ? [] : routeBuildWarnings(projectLogs);
  const [witness, setWitness] = useMapState<BspStructureWitness | null>(project.id, BSP_STRUCTURE_WITNESS, () => null);
  const canReviewGeometry = last?.phase === 'failed' && witness?.jobId === last.jobId
    && !!project.bspAssembly && witness.sourceSha256 === project.source?.sha256
    && witness.assemblySignature === assemblySignature(project.bspAssembly);
  const validated = dirty || checking
    ? undefined
    : ceTarget ? project.builds.find(b=>b.status==='validated'&&['gbx-custom','ce-existing','ce-spatial'].includes(b.target)&&b.id===readiness?.currentValidatedBuildId) : project.builds.find((b) => b.id === readiness?.currentValidatedBuildId);
  const convertedPlay = !ceTarget && !unsupportedTarget && !project.quickForge && !project.bspAssembly &&
    project.source?.cacheVersion===609 && sourceScenario===1 && project.conversionProfile==='mcc-multiplayer-ui';
  const converted = convertedPlay && validated?.status==='validated' && validated.target==='mcc-cea' && validated.sha256 ? validated : undefined;
  const spatial = dirty || checking ? undefined : project.builds.find(build => build.target === 'ce-spatial' && build.id === readiness?.currentSpatialBuildId);
  const openable = spatial ?? validated;
  const shareable = shareBuild && !dirty && !checking
    ? project.builds.find((build) => build.id === readiness?.currentExportBuildId && build.status === 'validated' && build.output)
    : undefined;
  const removable=readiness?.packageRemovable ?? readiness?.packageValid;
  const packageProblem=readiness?.packageProblem;
  const updatePackage=!!removable && !readiness?.packageValid;
  const canInstallPackage = !checking && !!readiness && !readiness.packageValid && !packageProblem && !readiness?.running && !!validated && validated.target !== 'ce-spatial' && !!template?.valid && !activeJob && !dirty;
  const canLaunch = !!readiness?.launchReady && !dirty && !activeJob;
  const steps = [
    ['validate', 'Inspect source'],
    ['extract', 'Extract tags'],
    ['compile', `Build ${targetName} cache`],
    ['verify', 'Validate output'],
  ];
  return (
    <div className="build-page">
      <div className="build-tools">
        <div className="build-workflow-tabs" role="tablist" aria-label="Build workflows">
          <button role="tab" aria-selected={view==='build'} onClick={()=>setView('build')}>Build</button>
          <button role="tab" aria-selected={view==='portability'} onClick={()=>setView('portability')}>Portability Lab</button>
        </div>
        <fieldset className="build-version-choices" disabled={!!activeJob}>
          {view==='build'&&!xboxSource&&<label>Build for
            <select aria-label="Build for" value={target?.id??'default'} onChange={e=>chooseBuildVersion(e.target.value)}>
              <option value="default">MCC Halo 1 · default</option>
              {configured.length>0&&<optgroup label="Saved targets">{configured.map(t=><option key={t.id} value={t.id}>{t.name}{t.name!==runtimeNames[t.runtimeId]?' · '+runtimeNames[t.runtimeId]:''}{t.builder==='unsupported'?' (no compiler)':''}</option>)}</optgroup>}
              {configured.length<16&&<optgroup label="Set up a build">{(['haloCustomEdition','chupathingyCe','mccSteam'] as const).filter(id=>!configured.some(t=>t.runtimeId===id&&t.builder!=='unsupported')).map(id=><option key={id} value={'add:'+id}>{runtimeNames[id]} · set up</option>)}</optgroup>}
              <option value="compare">Compare other versions…</option>
            </select>
          </label>}
          <HeaderRuntime className="runtime-choice" label="Play with" ariaLabel="Play with" includeCompatibility onSetupFlavor={onSetupFlavor} value={playRuntime} onChange={setPlayRuntime}/>
        </fieldset>
        <SmartEditPanel project={project} onSave={onSave} notify={message=>{void onAction(async()=>{onRefresh();return message;},message);}}/>
        <div className="page-actions">
            {manualRuntime&&<button type="button" onClick={()=>setPlayRuntime(null)} title="Follow this maps Forge runtime, build target or preferred game">Use automatic play selection</button>}
            {openable && <><button onClick={()=>onOpenCompiled(openable.id)}><FolderOpen size={14}/>{['mcc-direct','ce-direct','ce-spatial'].includes(openable.target)?'Open edited map copy':'Open compiled map'}</button><button onClick={()=>{writeMapSession(project.id,'portability.compare-build',openable.id);setView('portability');}}>Review native changes</button></>}
            <button onClick={()=>void onAction(async()=>{if(dirty)await onSave(true);onRefresh();})}>
              <RefreshCw size={14} />
              {dirty?'Save & refresh checks':'Refresh checks'}
            </button>
            {view==='build'&&!xboxSource&&!unsupportedTarget&&<button className="primary" onClick={onStart} disabled={checking || !report?.ready || !!activeJob}>
              <Hammer size={15} />
              {project.shapeDraft?.vehicleMount ? (project.shapeDraft.vehicleMount.tagClass==='weap' ? (dirty ? 'Save & build weapon attachment' : 'Build weapon attachment') : (dirty ? 'Save & build vehicle attachment' : 'Build vehicle attachment')) : separateBsps ? (dirty ? 'Save & build native BSPs' : 'Build native BSPs') : ceTarget?(dirty?`Save & build for ${targetName}`:`Build for ${targetName}`):(dirty ? 'Save & convert to MCC' : 'Convert map to MCC')}
            </button>}
        </div>
      </div>
      {view === 'build' && shareBuild && (shareable ? (
        <MapExport projectId={project.id} buildId={shareable.id} inline
          runtimeId={shareable.target.startsWith('mcc') ? 'mccSteam' : 'haloCustomEdition'} />
      ) : (
        <Notice tone="info">{checking ? 'Checking for a validated build…' : 'Save and build this map to create a mod ZIP.'}</Notice>
      ))}
      {view==='portability'&&<Suspense fallback={<p role="status">Loading Portability Lab…</p>}><PortabilityLab project={project} dirty={dirty} onSave={onSave} onBuild={xboxSource?undefined:configureTargets} onSettings={onSettings}/></Suspense>}
      {view==='build'&&canReviewGeometry&&<section className="build-next-step" aria-label="Native geometry failure">
        <strong>Halo Tool found a geometry problem</strong>
        <button type="button" onClick={() => {
          if (witness) setWitness({ ...witness, frameRequested: true });
          onReviewGeometry();
        }}>Show affected geometry in Level Editor</button>
      </section>}
      <div className="build-columns" hidden={view!=='build'}>
        <div className="build-main">
          <section className="surface build-target">
            <div className="target-heading">
              <div className="target-icon">
                <Hammer size={24} />
              </div>
              <div>
                <h2>{xboxSource?"Halo Xbox · inspect and preserve":ceTarget||unsupportedTarget?`Halo 1 · ${targetName}`:"Halo 1 · The Master Chief Collection"}</h2>
              </div>
              <Pill tone={checking ? '' : report?.ready ? 'green' : 'amber'}>
                {xboxSource?'Xbox source':unsupportedTarget?'Compiler unavailable':checking?'Checking build inputs…':report?.ready?'Ready to build':report?'Build blocked':'Build checks unavailable'}
              </Pill>
            </div>
            {activeJob && <div className="build-steps">
              {steps.map(([id, label], i) => (
                <div key={id} className={last?.phase === id ? 'step current' : 'step'}>
                  <span>{last?.phase === 'validated' ? <Check size={14} /> : i + 1}</span>
                  <strong>{label}</strong>
                  {i < 3 && <ArrowRight size={13} />}
                </div>
              ))}
            </div>}
            {activeJob && (
              <>
                <div className="progress-track">
                  <div style={{ width: `${Math.max(last?.progress ?? 0, 3)}%` }} />
                </div>
                <div className="job-progress">
                  <span>
                    {last?.phase ?? 'Starting'} · {last?.progress ?? 0}%
                  </span>
                  <button
                    className="small-button"
                    onClick={() =>
                      void onAction(
                        () => call('cancel_build', { jobId: activeJob }),
                        'Cancellation requested. Write-sensitive compilation may defer stopping until a safe boundary; watch the job status.',
                      )
                    }
                  >
                    <Square size={11} />
                    Cancel job
                  </button>
                </div>
              </>
            )}
            {routeWarnings.length > 0 && <section className="build-next-step" aria-label="AI route warnings">
              <strong>Check AI routes before playing</strong>
              <span>{routeWarnings[0]}</span>
              {routeWarnings.length > 1 && <details><summary>{routeWarnings.length - 1} more</summary>
                <ul>{routeWarnings.slice(1).map(warning => <li key={warning}>{warning}</li>)}</ul>
              </details>}
              <p>For walking patrols, choose Find ground below points and review the route. For aircraft, check flight clearance instead.</p>
              <button type="button" onClick={onReviewRoutes}>Edit routes</button>
            </section>}
            {xboxSource&&<section className="build-next-step" aria-label="Xbox source options">
              <p>Play with selects the runtime only. Building for MCC or Custom Edition requires a compatible source map.</p>
              <button type="button" onClick={onSourceLibrary}>Open a compatible source map</button>
              {report&&<button type="button" onClick={reviewChecks}>Review checks</button>}
            </section>}
            {!xboxSource&&report&&!report.ready&&report.blockers.length>0&&<section className="build-next-step" aria-label="What to fix before building">
              <p>{report.blockers[0]}</p>
              <button onClick={reviewChecks}>Review checks</button>
              {/resource|sounds\.map|bitmaps\.map/i.test(report.blockers[0])&&<button onClick={onResources}>Locate original resources</button>}
            </section>}
            {(report || issues.length > 0) && (
              <details ref={reportPanel} className="compatibility" open={reportOpen} onToggle={event=>setReportOpen(event.currentTarget.open)}>
                <summary>Compatibility report <Pill tone={report?.ready && !issues.length ? 'green' : 'amber'}>{report?.blockers.length ?? 0} blockers · {report?.warnings.length ?? 0} notes{issues.length > 0 && ' · '+issues.length+' check errors'}</Pill></summary>
                {report && <p className="subtle">Cache {ceTarget?609:13} · {report.pipeline}</p>}
                {issues.map(issue => <Notice key={issue}>{issue}</Notice>)}
                {report?.blockers.map((b, i) => (
                  <div className="report-line blocked" key={i}>
                    <Circle size={10} />
                    <p>{b}</p>
                  </div>
                ))}
                {report?.warnings.map((w, i) => (
                  <div className="report-line" key={i}>
                    <Circle size={9} />
                    <p>{w}</p>
                  </div>
                ))}
                {((report?.blockers.length ?? 0) > 0 || issues.length > 0) && (
                  <button className="small-button" onClick={onSettings}>
                    Configure paths
                    <ArrowRight size={13} />
                  </button>
                )}
              </details>
            )}
          </section>
          <section className="surface build-conversion-setup" aria-label="Conversion and source setup">
            <h2>{xboxSource?"Compare Halo versions":"Conversion & source setup"}</h2>
            <div className="build-setup-actions">
              {!xboxSource&&<button type="button" onClick={()=>configureTargets()}>Configure build tools</button>}
              <button type="button" onClick={()=>setView('portability')}><ArrowLeftRight size={14}/>Check conversion routes</button>
            </div>
            {!xboxSource&&<div ref={inputsPanel} className="build-conversion">
              <p>{unsupportedTarget?"This profile has no native compiler. Choose MCC, Custom Edition or Chupathingy under Build for, or inspect compatibility in Portability Lab.":separateBsps ? (ceTarget
                ? 'Build two native BSPs from the matching editable region tags. CE609 includes donor pickups and retains the base starts and flags.'
                : 'Build two native BSPs from the matching editable region tags. The MCC13 output includes donor starts, pickups and teleporters. Regional gameplay needs a runtime with reviewed support.') : ceTarget?`${project.bspAssembly?"Rebuild the connected CE regions":"Use the matching editable CE tags to compile this scenario"}, producing a standard CE cache for ${targetName}. Select the scenario’s own tagset in Engine build targets. Spark preserves the original files and checks pending edits before building.`:"Extract the original map’s custom tags, layer them over a verified copy of your legal MCC SDK tags, and compile a native MCC cache. Source maps and SDK master tags stay unchanged. The game load is a separate check."}</p>
              <BuildTargets project={project} defaults={data.settings} onSave={onSave} onChange={next=>edit(next,'Configure map conversion target')}/>
              {(project.conversionProfile==='stock-ce-recovery' || (!ceTarget && !unsupportedTarget && !project.bspAssembly &&
                project.source?.cacheVersion===609 && data.entries.find(entry=>entry.id===project.id)?.scenarioType===1 &&
                (!project.conversionProfile || project.conversionProfile==='faithful') &&
                (target ? target.builder==='invader-mcc' : !data.settings.hekDirectory || data.settings.hekFlavor!=='h1aEk'))) &&
                <label className="toggle-setting">
                  <input aria-label="Repair stock CE vehicle tags" type="checkbox" checked={project.conversionProfile==='stock-ce-recovery'}
                    onChange={e=>edit({...project,conversionProfile:e.target.checked?'stock-ce-recovery':'faithful'},'Choose stock CE vehicle repairs')}/>
                  <span>Repair stock CE vehicle tags<small>For Invader MCC builds that fail on the Warthog gunner or Scorpion. Resets three grenade settings, fixes the headlight image and clears three invalid effect links in the build copy. Behavior can change. Modified or missing tags stop the build.</small></span>
                </label>}
              {!ceTarget&&!unsupportedTarget&&<>
              <button disabled={!native||preparing||!!activeJob} onClick={()=>{setPreparing(true);void onAction(async()=>{
                if(project.activeBuildTarget&&!target)throw new Error('Select an MCC target before preparing tools.');
                if(target&&dirty)await onSave(false);
                const paths=await call<string|{hekDirectory:string;tagsDirectory:string}>('prepare_mcc_conversion_tools',{projectId:project.id,profileId:target?.id??null});
                if(target){
                  const current=setupProject.current;
                  if(!current||typeof paths==='string')throw new Error('Reopen the MCC target to connect the prepared tools.');
                  const saved={...project,buildTargets:project.buildTargets?.map(t=>t.id===target.id?{...t,...paths,hekFlavor:'h1aEk' as const}:t)};
                  edit(mergeDependencyChoice(current,project,{project:saved,inspection:null},'h1a.sdk').project,'Connect MCC tools and tags');
                }
                onRefresh();
              },target?'MCC tools and tags connected to this target. Save to keep this change.':'MCC tools and editable tags are prepared. Your choices are saved.').finally(()=>setPreparing(false));}}>{preparing?'Preparing installed MCC tools…':'Prepare installed MCC tools'}</button>
              <small className="subtle">Find Halo: CE Mod Tools in the Tools section of your Steam Library.</small>
              </>}
              {project.source?.sha256==='b38f35508188872b2535888193de80f766d92d3b8d53a8ada7be4fc9808a996d'&&<label>Zombie Apocalypse conversion profile<select aria-label="Zombie Apocalypse conversion profile" value={project.conversionProfile??'faithful'} onChange={e=>edit({...project,conversionProfile:e.target.value as Project['conversionProfile']},'Choose Zombie Apocalypse conversion profile')}><option value="faithful">Faithful · require the two original missing custom audio cues</option><option value="zombie-recovery">Recovery edition · omit two unavailable cues and disable one corrupt placement</option></select></label>}
              {project.conversionProfile==='zombie-recovery'&&<Notice>The recovery edition retains the actual vehicle-based zombie spawners and valid mixed-class placements. Two missing custom sounds and the corrupt first placement are recorded as omissions. Runtime behavior still needs testing.</Notice>}
              {!ceTarget&&!project.bspAssembly&&project.source?.cacheVersion===609&&data.entries.find(entry=>entry.id===project.id)?.scenarioType===1&&<label className="toggle-setting"><input aria-label="Use MCC multiplayer UI dependencies" type="checkbox" checked={project.conversionProfile==='mcc-multiplayer-ui'} onChange={e=>edit({...project,conversionProfile:e.target.checked?'mcc-multiplayer-ui':'faithful'},'Choose MCC multiplayer UI compatibility')}/><span>Use MCC multiplayer UI dependencies<small>Replaces the CE startup multiplayer UI collection with your installed MCC SDK version. Custom entries under that collection are not retained. The change is recorded; custom UI/HUD and game loading still need testing.</small></span></label>}
            </div>}
          {[13,609].includes(project.source?.cacheVersion??0) && !project.ceWorldTranslation && !project.quickForge && !project.firefight && !project.assets.length && !project.nativeAssetImports?.length && !project.nativeLighting && !project.bspAssembly && !project.animationAssignments?.length && !project.powerups?.length && !project.tagDuplicates?.length && !project.tagRenames?.length && !project.studio?.engineMachinima?.enabled && (!project.conversionProfile || project.conversionProfile === 'faithful') && (
            <section className="build-existing-cache">
              <p className="subtle">
                {project.source?.cacheVersion === 609
                  ? 'Spark checks the original CE cache and creates an exact export copy.'
                  : 'Invader checks the original MCC cache before Spark creates an exact export copy.'}
              </p>
              <button
                disabled={dirty || !!activeJob || validatingCache || project.tagEdits.length > 0}
                onClick={() => void validateCache()}
              >
                <FileCheck2 size={14} />
                {validatingCache ? 'Validating cache…' : project.source?.cacheVersion === 609 ? 'Validate existing CE cache' : 'Validate existing MCC cache'}
              </button>
            </section>
          )}
          </section>
        </div>
        <aside className="build-sidebar">
          {native&&view==='build'&&onSetupFlavor&&project.source?.cacheVersion===609&&!project.shapeDraft?.vehicleMount&&
            (sourceScenario===0||sourceScenario===1)&&<section className="surface" aria-label="Forerunner private playtest">
            <h3>Forerunner · {sourceScenario===1?'Local multiplayer':'Solo'}</h3>
            {convertedPlay?<p>{converted?'MCC build · '+converted.sha256?.slice(0,8)+' · Slayer':
              checking?'Checking the converted map…':'Save and convert the map to MCC before playing.'}</p>:ceCopyPlay?<p>Play checks the saved CE copy. To compile changes, choose Custom Edition under Build for.</p>:
              !ceTarget&&<p>Choose Custom Edition under Build for to enable Play.</p>}
            <div className="analysis-actions">
              <RuntimeLiveRebuild project={project} runtimeId="openCe" toolbar={{
                sourceScenario, convertedPlay, convertedBuildId:converted?.id,
                connect:()=>onSetupFlavor('forerunner'),
                blocked:convertedPlay&&!converted?'Save and convert the map to MCC before playing.':
                  !converted&&!ceTarget&&!ceCopyPlay?'Choose Custom Edition under Build for to enable Play.':
                  activeJob||validatingCache||preparing?'Wait for the current job to finish.':
                  checking||(!converted&&!ceCopyPlay&&!report?.ready)?'Save and refresh checks, then resolve build blockers before playing.':''
              }}/>
            </div>
          </section>}
          {xboxSource||unsupportedTarget?<section className="surface"><h3>Play &amp; servers</h3><p>Check available games and compatible maps for this runtime. The original map stays unchanged.</p><button type="button" onClick={onOnline}>Open Online <ArrowRight size={13}/></button></section>:ceTarget?<section className="surface"><h3>{targetName} playtest</h3><p>{readiness?.currentBuildMessage??'Save and build before starting a playtest.'}</p><button type="button" className="small-button" onClick={onOnline}>Open Online <ArrowRight size={13}/></button></section>:<>
          <section className="surface" aria-label="Local MCC package">
            <details className="build-checklist">
              <summary>Local MCC package <Pill tone={readiness?.packageValid && !dirty ? "green" : "muted"}>{readiness?.packageValid && !dirty ? "Installed" : packageProblem ? "Check files" : removable ? "Installed copy" : canInstallPackage ? "Ready to install" : "Setup required"}</Pill></summary>
              <CheckRow
                ok={!!validated}
                label="Validated build for current edits"
                detail={
                  dirty ? 'Unsaved edits require a fresh check after saving.' : readiness?.currentBuildMessage
                }
              />
              <CheckRow
                ok={!!template?.valid}
                label="MCC package description"
                detail={template?.title || 'Choose an Excession package template for this scenario'}
              />
              {template?.blockers.map((b, i) => (
                <div className="compact-warning" key={i}>
                  {b}
                </div>
              ))}
              <CheckRow ok={!!readiness?.registered} label="ModManifest registration" />
            </details>
            {packageProblem ? <p role="alert">{packageProblem}</p> :
              removable && !readiness?.packageValid && <p>Update checks your revised map before replacing the installed copy. Your project and saved builds stay available.</p>}
            {readiness?.running && <p>Close MCC to install or remove a package.</p>}
            <div className="build-package-actions">
              <button
                className="primary"
                disabled={!canInstallPackage}
                onClick={() =>
                  void onAction(
                    () => call('install_package', { id: project.id, buildId: validated?.id, update:updatePackage }),
                    updatePackage?'Local package updated. Open MCC to check the revised map.':'Local package installed. Open MCC to check the map.',
                  )
                }
              >
                <Package size={15} />
                {updatePackage ? "Update local package" : "Install local package"}
              </button>
              <button
                className="small-button"
                disabled={!removable || !!readiness?.running || checking || !!activeJob}
                onClick={() =>
                  void onAction(
                    () => call('remove_package', { id: project.id }),
                    'Guilty Spark-owned package removed. Existing manifest roots and unrelated mods were preserved.',
                  )
                }
              >
                <Trash2 size={13} />
                Remove owned package
              </button>
              {readiness && (readiness.modsEmpty || (readiness.packageValid && !readiness.registered)) && (
                <button className="small-button" disabled={checking || !!activeJob || readiness.running || dirty}
                  onClick={() => void onAction(
                    () => call('set_mcc_mod_registration', { id: project.id, register: !readiness.registered }),
                    readiness.registered
                      ? 'Disconnected the empty folder. Installing a package reconnects it.'
                      : 'MCC can find your local package again.',
                  )}>
                  {readiness.registered ? 'Disconnect empty folder from MCC' : 'Reconnect package to MCC'}
                </button>
              )}
            </div>
          </section>
          <section className="surface launch-panel" aria-label="Playtest readiness">
            <details className="build-checklist">
              <summary>Playtest readiness <Pill tone={canLaunch ? "green" : "muted"}>{canLaunch ? "Ready" : "Setup required"}</Pill></summary>
              <CheckRow ok={!!readiness?.mccFound} label="MCC located" />
              <CheckRow ok={!!readiness?.halo1Installed} label="Halo 1 installed" />
              <CheckRow ok={!!readiness?.steamAvailable} label="Steam available" />
              <CheckRow ok={!dirty && !!readiness?.packageValid} label="Package matches saved edits" />
            </details>
            <p className="mod-mode-note" title="Guilty Spark cannot select or verify the anti-cheat mode.">In Steam, choose <strong>Anti-Cheat Disabled (Mods and Limited Services)</strong>.</p>
            <button
              className="primary launch-button"
              disabled={!canLaunch}
              onClick={() => void onAction(() => call('launch_mcc', { id: project.id }))}
            >
              <Play size={15} />
              Launch in Steam
            </button>
          </section>
        </>}
          <section className="surface build-resources" aria-label="Source resources">
            <code className="path-text" title={project.source?.resourceDirectory ?? data.settings.resourceDirectory ?? undefined}>
              {project.source?.resourceDirectory ?? data.settings.resourceDirectory ?? 'Match bitmaps.map, sounds.map and loc.map'}
            </code>
            <button disabled={!!activeJob} onClick={onResources} title="Choose the original resource folder for this map. Mismatched files can change assets or prevent extraction.">
              <FolderOpen size={14} />
              {dirty ? 'Save & choose source resources…' : 'Choose source resources…'}
            </button>
          </section>
          {!!report?.bitmapDependencies?.required&&<ConversionBitmapRepair project={project} settings={data.settings} audit={report.bitmapDependencies} disabled={!!activeJob} onSave={onSave} onUse={next=>edit(next,'Use repaired bitmap dependency tagset')}/>}
          {isReviewedCeSpatialSource(project.source) && <section className="surface build-existing-cache">
            <h3>CE spatial copy</h3>
            <p className="subtle">Applies position edits and the saved whole-map offset to a separate native cache.</p>
            <button disabled={!native || !!activeJob || validatingCache} onClick={() => void validateCache(true)}>
              <FileCheck2 size={14} />{validatingCache ? 'Validating cache…' : dirty ? 'Save & build CE spatial copy' : 'Build CE spatial copy'}
            </button>
          </section>}
          {(activeJob || projectLogs.length > 0) && <details className="surface log-panel" open={outputOpen} onToggle={event=>setOutputOpen(event.currentTarget.open)}>
            <summary>Build output {last && <Pill>{last.phase}</Pill>}</summary>
            <div className="build-log" role="log" aria-label="Build log">
              {projectLogs.length ? (
                projectLogs.slice(-350).map((l, i) => (
                  <div key={`${l.timestamp}-${i}`} className={`log-line ${l.severity}`}>
                    <time>{new Date(l.timestamp).toLocaleTimeString('en-US', { hour12: false })}</time>
                    <span className="log-phase">{l.phase}</span>
                    <span>{l.message}</span>
                  </div>
                ))
              ) : (
                <div className="log-wait">
                  <Terminal size={20} />
                  <p>Output appears when a build starts.</p>
                </div>
              )}
            </div>
          </details>}
          {project.builds.length > 0 && <details className="surface build-history" open={historyOpen} onToggle={event=>setHistoryOpen(event.currentTarget.open)}>
            <summary>Build history <Pill>{project.builds.length} jobs</Pill></summary>
            {project.builds
                .slice()
                .reverse()
                .map((b) => (
                  <div className="build-history-item" key={b.id}>
                    <FileCheck2 size={18} />
                    <div>
                      <strong>
                        {b.status === 'validated'
                          ? 'Structurally validated'
                          : b.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Build failed'}
                      </strong>
                      <small>
                        {new Date(b.timestamp).toLocaleString()} · {b.target}
                      </small>
                      <p>{b.message}</p>
                      {b.output && <code>{b.output}</code>}
                      {b.status==='validated'&&b.output&&b.id!==shareable?.id&&<MapExport projectId={project.id} buildId={b.id} runtimeId={b.target.startsWith('mcc')?'mccSteam':project.quickForge?.runtimeId??'haloCustomEdition'} onSave={onSave} onReview={()=>{writeMapSession(project.id,'portability.compare-build',b.id);setView('portability');}}/>}
                    </div>
                    <Pill tone={b.status === 'validated' ? 'green' : 'amber'}>{b.status}</Pill>
                  </div>
                ))}
          </details>}
          <button
            className="small-button"
            onClick={() => void onAction(() => call('reveal_folder', { kind: 'project', id: project.id }))}
          >
            <FolderOpen size={14} />
            Open project folder
          </button>
        </aside>
      </div>
      <RuntimeLiveRebuild project={project} runtimeId="openCe" compact
        vehicleBuildId={view==='build'&&validated?.target==='mcc-cea'&&project.shapeDraft?.vehicleMount && !project.shapeDraft.vehicleMount.tagClass ? validated.id : null}
        onSave={()=>onSave(true)}/>
    </div>
  );
}
