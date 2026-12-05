import ExternalBrowserLink from './ExternalBrowserLink';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Box, FileCode2, Hammer, Layers3, Tags, Wrench } from 'lucide-react';
import { call, native } from '../api';
import type { Project, RuntimeId, Settings } from '../types';
import { HelpTip, Notice, Pill } from './ui';
import BaboonTools from './BaboonTools';
import './nativeTools.css';
interface ToolDefinition {
  id: string;
  label: string;
  purpose: string;
  caveat: string;
  maintainer: string;
  sourceUrl: string;
  license: string;
  inputs: string[];
  runtimes?: string[];
  platforms?: string[];
  integration: string;
  mode?: string;
  handler: string;
  version: string | null;
  releaseUrl?: string | null;
  workflow?: {whenToUse:string;outputs:string[];dependencies:string[];sourceDirectory:string;documentedOperations:string[];manualOperations:string[];limitations:string[];integrationTests:string[];documentation:string};
}
interface ToolRow {
  definition: ToolDefinition;
  assessment: {
    state: string;
    executableFound: boolean;
    compatibleSource: boolean;
    executableVerified: boolean;
    canUseWorkflow: boolean;
    detail: string;
  };
  executable: string | null;
  installationIssue: string | null;
  installedVersion?: string | null;
  externalCompanion?: {
    registration: { path: string; executableSha256: string };
    available: boolean;
    detail: string;
  } | null;
  userLauncher?: { path: string; sha256: string; architecture: string; available: boolean } | null;
}
interface EcosystemReport {
  projectId: string | null;
  context: {
    runtimeId: string;
    sourceKind: string;
    ownedNativeTags: boolean;
    cacheVersion?: number | null;
    host?: string;
  };
  sourceIssue: string | null;
  tools: ToolRow[];
  companionCandidates?: { id: string; label: string; reportedWorkflow: string; missingEvidence: string }[];
}
const stateNames: Record<string, string> = {
  installed: 'Ready for this source',
  availableForSetup: 'Set up tool',
  sourceUnsupported: 'Needs compatible source',
  cacheUnsupported: 'Needs a CE cache (609)',
  unverifiedVersion: 'Version needs review',
  requiresRuntime: 'Different runtime / kit',
  researchOnly: 'Upstream · handoff not verified',
};
function ToolOptions({compact,children}:{compact:boolean;children:ReactNode}) {
  return compact?<details className="gs-tool-options"><summary>Map actions &amp; setup</summary><div>{children}</div></details>:<>{children}</>;
}
export default function ToolEcosystem({
  project,
  runtime,
  settings,
  onSettings,
  onOpenWorkspace,
  search = '',
  compact = false,
  launchFirst = false,
  heading = 'Tools for this map',
}: {
  search?: string;
  compact?: boolean;
  launchFirst?: boolean;
  heading?: string;
  project: Project | null;
  runtime: RuntimeId;
  settings: Settings;
  onSettings: () => void;
  onOpenWorkspace: (target: 'tags' | 'build' | 'quickforge' | 'assets') => void;
}) {
  const [report, setReport] = useState<EcosystemReport | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const projectId = project?.id ?? null;
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setReport(null);
    setError('');
    if (!native) return;
    setBusy(true);
    try {
      const next = await call<EcosystemReport>('tool_ecosystem_report', { runtimeId: runtime, projectId });
      if (current === generation.current) setReport(next);
    } catch (e) {
      if (current === generation.current) setError(String(e));
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }, [
    runtime,
    projectId,
    settings.hekDirectory,
    settings.hekFlavor,
    settings.invaderDirectory,
    project?.activeBuildTarget,
    project?.builds.length,
  ]);
  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
    };
  }, [refresh]);
  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ projectId: string }>).detail?.projectId === projectId) void refresh();
    };
    window.addEventListener('guilty-spark-native-source-changed', changed);
    return () => window.removeEventListener('guilty-spark-native-source-changed', changed);
  }, [projectId, refresh]);
  function open(tool: ToolDefinition) {
    if(tool.handler==='geometryHandoff'){onOpenWorkspace('assets');return;}
    const actionId = tool.id === 'haloTool' && report?.context.ownedNativeTags ? 'workingTags' : tool.handler;
    if (['editLevel', 'editTags', 'testScene', 'workingTags'].includes(actionId) && projectId) {
      onOpenWorkspace('quickforge');
      window.dispatchEvent(
        new CustomEvent('guilty-spark-runtime-tool', { detail: { projectId, actionId, runtimeId: runtime } }),
      );
    } else onOpenWorkspace(tool.handler === 'build' ? 'build' : 'tags');
  }
  async function companion(action: 'select' | 'launch' | 'forget') {
    const current = generation.current;
    if (
      action === 'launch' &&
      !window.confirm(
        'Launch your selected OpenCE Mantle application? Spark will pass no map or source path. Open an isolated copy inside Mantle; its startup and save behavior have not been tested by Spark.',
      )
    )
      return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const context = { runtimeId: runtime, projectId };
      if (action === 'select') {
        const path = await call<string | null>('choose_external_companion_path', context);
        if (!path || current !== generation.current) return;
        await call('register_external_companion', { ...context, path });
      } else if (action === 'forget') await call('forget_external_companion');
      else {
        const detail = await call<string>('launch_external_companion', {
          ...context,
          confirmExternalLaunch: true,
        });
        if (current === generation.current) setMessage(detail);
      }
      if (current === generation.current) await refresh();
    } catch (e) {
      if (current === generation.current) setError(String(e));
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  function locate(tool:ToolDefinition) {
    const current=generation.current;
    setBusy(true);setError('');
    void call('choose_tool_launcher',{runtimeId:runtime,toolId:tool.id})
      .then(()=>{if(current===generation.current)return refresh();},reason=>{if(current===generation.current)setError(String(reason));})
      .finally(()=>{if(current===generation.current)setBusy(false);});
  }
  function card(row: ToolRow) {
    const { definition: tool, assessment } = row;
    const desktop = tool.mode
      ? tool.mode !== 'integratedCli'
      : ['sapien', 'guerilla', 'tagTest', 'invaderEditor', 'baboon'].includes(tool.id);
    const installed=assessment.executableFound||!!row.userLauncher?.available||!!row.externalCompanion?.available;
    const Icon=/blender|foundry|reclaimer/i.test(tool.id)?Box:/sapien|osoyoos/i.test(tool.id)?Layers3:/build|haloTool/i.test(tool.id)?Hammer:/tag|baboon|guerilla|mozzarilla|invaderEditor/i.test(tool.id)?Tags:/extract|assembly|refinery/i.test(tool.id)?FileCode2:Wrench;
    const hasOpenTagSource = !!project?.source && (tool.handler === 'editTags' || tool.id === 'invaderEditor');
    const showStandaloneUnderSetup = compact && !launchFirst && hasOpenTagSource && tool.id === 'invaderEditor';
    const standaloneLaunch = (assessment.executableFound || row.userLauncher?.available) &&
          desktop &&
          tool.integration !== 'externalCompanion' && (
            <button
              aria-label={`Launch ${tool.label}`}
              disabled={
                busy ||
                (!row.userLauncher?.available && assessment.state === 'requiresRuntime') ||
                (tool.id === 'tagTest' && !assessment.canUseWorkflow)
              }
              title="Open the external application in its own workspace"
              onClick={() => {
                if (tool.id === 'tagTest') {
                  open(tool);
                  return;
                }
                setBusy(true);
                setError('');
                void call<string>('launch_discovered_tool', {
                  runtimeId: runtime,
                  projectId,
                  toolId: tool.id,
                })
                  .then(setMessage, (e) => setError(String(e)))
                  .finally(() => setBusy(false));
              }}
            >
              {projectId && tool.id !== 'tagTest' ? 'Launch standalone' : compact ? 'Launch' : `Launch ${tool.label}`}
            </button>
          );
    return (
      <article className="gs-tool-card" key={tool.id} data-tool-id={tool.id}>
        <header className="gs-tool-emblem-heading"><span className="gs-tool-emblem" aria-hidden="true"><Icon size={22}/></span><strong title={tool.label}>{tool.label}</strong><HelpTip label={`When to use ${tool.label}`} help={`${tool.workflow?.whenToUse??tool.purpose} ${tool.workflow?.sourceDirectory??tool.caveat}`}/></header>
        <Pill tone={assessment.canUseWorkflow ? 'green' : 'muted'}>
          {compact && installed && assessment.canUseWorkflow ? 'Installed' : stateNames[assessment.state] ?? assessment.state}
        </Pill>
        <p className="gs-tool-purpose" title={tool.purpose}>
          {tool.purpose}
        </p>
        {!!tool.runtimes?.length&&<small className="gs-tool-editions" title={tool.runtimes.join(', ')}>{tool.runtimes.map(id=>({mccSteam:'MCC H1',haloCustomEdition:'CE',openCe:'OpenCE',chupathingyCe:'Chupa'}[id]??id)).join(' · ')}</small>}
        {hasOpenTagSource && <button className="gs-tool-use" onClick={()=>onOpenWorkspace('tags')}>Edit open map in Spark</button>}
        {projectId&&assessment.canUseWorkflow&&tool.id!=='baboon'&&tool.id!=='invaderEditor'&&tool.integration!=='externalCompanion'&&<button className="gs-tool-use" onClick={()=>open(tool)} disabled={busy}>Use with Current Project</button>}
        {!showStandaloneUnderSetup && standaloneLaunch}
        {compact&&desktop&&!installed&&tool.integration!=='externalCompanion'&&<button disabled={busy} onClick={()=>locate(tool)}>Locate {tool.label}</button>}
        {compact&&tool.integration==='externalCompanion'&&<button disabled={busy} onClick={()=>void companion(installed?'launch':'select')}>{installed?'Launch Mantle':'Select installed application'}</button>}
        {compact&&<ExternalBrowserLink className="small-button gs-tool-get" href={tool.releaseUrl??tool.sourceUrl} target="_blank" rel="noreferrer" title={`Official download or installation instructions for ${tool.label}`}>Get {tool.label}</ExternalBrowserLink>}
        <ToolOptions compact={compact}>
        {showStandaloneUnderSetup && standaloneLaunch}
        {desktop && (!compact||installed) && tool.integration !== 'externalCompanion' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => locate(tool)}
          >
            {row.userLauncher ? 'Change selected app' : `Locate ${tool.label}`}
          </button>
        )}
        {row.userLauncher && (
          <p className="subtle">
            {row.userLauncher.available
              ? 'Selected application · standalone launch'
              : 'Selected application changed or is missing; locate it again'}
            . Map handoff support is checked separately.
          </p>
        )}
        {!compact&&<ExternalBrowserLink className="small-button" href={tool.releaseUrl ?? tool.sourceUrl} target="_blank" rel="noreferrer">
          Get {tool.label}
        </ExternalBrowserLink>}
        {(!compact || !assessment.canUseWorkflow) && <p className="subtle">{assessment.detail}</p>}
        {hasOpenTagSource && <p className="subtle">Standalone tools edit files on disk. For supported external editing, save the project, build working tags, then review saved changes in Spark.</p>}
        {tool.integration === 'externalCompanion' && (
          <>
            <div className="button-row">
              <button type="button" disabled={busy} onClick={() => void companion('select')}>
                {row.externalCompanion ? 'Change installed application' : 'Select installed application'}
              </button>
              <button
                type="button"
                disabled={busy || !assessment.canUseWorkflow}
                onClick={() => void companion('launch')}
              >
                Launch Mantle
              </button>
              {row.externalCompanion && (
                <button type="button" disabled={busy} onClick={() => void companion('forget')}>
                  Forget selection
                </button>
              )}
            </div>
            {row.externalCompanion && <p className="subtle">{row.externalCompanion.detail}</p>}
          </>
        )}
        <details>
          <summary>Formats, source &amp; license</summary>
          {compact && assessment.canUseWorkflow && <p>{assessment.detail}</p>}
          <p>{tool.caveat}</p>
          <p>
            Inputs: {tool.inputs.join(', ')} ·{' '}
            {assessment.executableFound ? 'Executable found' : 'No verified executable found'}
            {tool.version ? ` · Reviewed ${tool.version}` : ''}
          </p>
          {row.installationIssue && <p>{row.installationIssue}</p>}
          <p>{tool.license}</p>
          <p>Installed version: {row.installedVersion??'Not verified'}{row.executable?` · ${row.executable}`:row.userLauncher?` · ${row.userLauncher.path}`:''}</p>
          {tool.workflow&&<dl className="gs-tool-contract">
            <dt>Outputs</dt><dd>{tool.workflow.outputs.join(' · ')}</dd>
            <dt>Needs</dt><dd>{tool.workflow.dependencies.join(' · ')}</dd>
            <dt>Working source</dt><dd>{tool.workflow.sourceDirectory}</dd>
            <dt>Documented operations</dt><dd>{tool.workflow.documentedOperations.map(operation=><div key={operation}>{operation}</div>)}</dd>
            <dt>Manual steps</dt><dd>{tool.workflow.manualOperations.join(' · ')}</dd>
            <dt>Limits</dt><dd>{tool.workflow.limitations.join(' · ')}</dd>
            <dt>Integration evidence</dt><dd>{tool.workflow.integrationTests.join(' · ')}</dd>
            <dt>Reference</dt><dd><ExternalBrowserLink href={tool.workflow.documentation} target="_blank" rel="noreferrer">Reviewed documentation</ExternalBrowserLink></dd>
          </dl>}
          {row.externalCompanion && (
            <p className="subtle">
              {row.externalCompanion.registration.path}
              <br />
              Registered SHA-256: <code>{row.externalCompanion.registration.executableSha256}</code>
            </p>
          )}
          <ExternalBrowserLink href={tool.sourceUrl} target="_blank" rel="noreferrer">
            {tool.maintainer} · official source &amp; setup
          </ExternalBrowserLink>
          {tool.releaseUrl && (
            <>
              {' '}
              ·{' '}
              <ExternalBrowserLink href={tool.releaseUrl} target="_blank" rel="noreferrer">
                Official releases
              </ExternalBrowserLink>
            </>
          )}
        </details>
        {(!assessment.executableFound || assessment.state === 'requiresRuntime') &&
          !['upstreamOnly', 'externalCompanion'].includes(tool.integration) && (
            <button type="button" className="small-button" onClick={onSettings}>
              Set up {tool.label}
            </button>
          )}
        </ToolOptions>
      </article>
    );
  }
  const query = search.trim().toLocaleLowerCase();
  const matchingTools = (report?.tools ?? []).filter(({definition,assessment}) => {
    if (!compact && definition.integration === 'upstreamOnly') return false;
    if (assessment.state === 'requiresRuntime' && !(compact && definition.runtimes?.includes(runtime)
      && definition.platforms?.includes(report?.context.host ?? 'windows'))) return false;
    if (definition.integration === 'externalCompanion' && projectId
      && (report?.context.cacheVersion !== 609 || report.context.sourceKind !== 'classicCache')) return false;
    return !query || (definition.label + ' ' + definition.purpose + (assessment.executableFound ? ' installed' : ' install setup'))
      .toLocaleLowerCase().includes(query);
  });
  const readyTools = launchFirst ? matchingTools.filter(({definition,assessment,userLauncher,externalCompanion}) =>
    assessment.canUseWorkflow || !!externalCompanion?.available || (definition.mode !== 'integratedCli'
      && (definition.id !== 'tagTest' || assessment.canUseWorkflow)
      && (!!userLauncher?.available || (assessment.state !== 'requiresRuntime' && assessment.executableFound)))) : [];
  const setupTools = launchFirst ? matchingTools.filter(tool => !readyTools.includes(tool)) : [];
  return (
    <section
      className={`analysis-card tool-ecosystem${compact ? ' tool-ecosystem-compact' : ''}`}
      aria-label="Source-aware editing tools"
    >
      <div className="section-heading">
        <h2>{heading}</h2>
        <Pill>{report?.context.sourceKind ?? 'Choose a map'}</Pill>
        {compact && (
          <button type="button" disabled={busy || !native} onClick={() => void refresh()}>
            {busy ? 'Checking…' : 'Recheck tools'}
          </button>
        )}
      </div>
      {!compact && (
        <p>
          Tools use the map’s source format, selected Halo and matching editing kit. Installed programs and
          native editing readiness are checked separately.
        </p>
      )}
      {!compact && (
        <div className="button-row">
          <button type="button" onClick={onSettings}>
            Dependencies &amp; setup
          </button>
          <button type="button" disabled={busy || !native} onClick={() => void refresh()}>
            {busy ? 'Checking…' : 'Recheck tools'}
          </button>
        </div>
      )}
      {!native && (
        <Notice tone="info">
          The desktop app checks installed tools and map sources. No external application runs in this browser
          preview.
        </Notice>
      )}
      {error && <Notice>{error}</Notice>}
      {message && <Notice tone="info">{message}</Notice>}
      {report?.sourceIssue && (
        <Notice tone="info">
          {report.sourceIssue}. To edit the open draft now, use Spark’s integrated editors.
        </Notice>
      )}
      {report && (
        <>
          <div className="gs-tool-grid">
            {(launchFirst?readyTools:matchingTools).map(card)}
            {launchFirst&&!readyTools.length&&<p className="subtle">No launch-ready tools match this Halo version and search.</p>}
          </div>
          {launchFirst&&setupTools.length>0&&<details className="gs-tool-launch-setup" open={search.trim()?true:undefined}>
            <summary>More tools &amp; setup ({setupTools.length})</summary>
            <div className="gs-tool-grid">{setupTools.map(card)}</div>
          </details>}
          {report.tools.some((row) => row.definition.id === 'baboon' && row.assessment.canUseWorkflow) && (
            <BaboonTools project={project} />
          )}
          {!compact&&<details
            open={
              search.trim()
                ? report.tools.some(
                    (row) =>
                      row.definition.integration === 'upstreamOnly' &&
                      `${row.definition.label} ${row.definition.purpose}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )
                : undefined
            }
          >
            <summary>Other Halo tools · compatibility &amp; handoff research</summary>
            <p className="subtle">
              These apps can be located and launched independently. Use their official download links; map
              handoff support remains unverified until its source workflow has been tested.
            </p>
            <div className="gs-tool-grid">
              {report.tools
                .filter(
                  (row) =>
                    row.definition.integration === 'upstreamOnly' &&
                    (!search.trim() ||
                      `${row.definition.label} ${row.definition.purpose}`
                        .toLowerCase()
                        .includes(search.toLowerCase())),
                )
                .map(card)}
            </div>
          </details>}
          {!!report.companionCandidates?.length && (
            <details>
              <summary>Companion candidates · evidence needed</summary>
              {report.companionCandidates.map((candidate) => (
                <section key={candidate.id}>
                  <strong>{candidate.label}</strong>
                  <p>{candidate.reportedWorkflow}</p>
                  <p className="subtle">{candidate.missingEvidence}</p>
                </section>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
