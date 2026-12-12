import {PREFERRED_RUNTIME, runtimeNames, type OpenCeFlavor} from '../runtimeWorkbench';
import HeaderRuntime from './HeaderRuntime';
import Registration from './RuntimeRegistration';
import BaboonTools from './BaboonTools';
import ToolEcosystem from './ToolEcosystem';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Antenna, FolderOpen, Gamepad2, Play, RefreshCw, Server, ShieldCheck, Upload, Download, Unplug } from 'lucide-react';
import { call, native } from '../api';
import type {
  CapabilityEvidence,
  MultiplayerMode,
  PeerManifest,
  PeerPreflight,
  Project,
  Settings,
  RuntimeId,
  RuntimeInstallation,
  RuntimeInventory,
  RuntimeReport,
} from '../types';
import { Empty, Notice, Pill } from './ui';
import { offeredTools, toolchainHint } from '../toolchainProfiles';
import '../onboarding.css';
import CompatibilityTable from './CompatibilityTable';
import HostingWorkspace from './HostingWorkspace';
import GameplayControls from './GameplayControls';
import PlayAndServers from './PlayAndServers';
import CommunityHostAdapter from './CommunityHostAdapter';
import CustomEditionHost from './CustomEditionHost';
import {useMapState} from '../mapSession';

const editable = new Set<RuntimeId>(['chupathingyCe', 'openCe', 'arenaEvolved', 'haloPc', 'haloCustomEdition']);
const labels: Record<string, string> = {
  importMaps: 'Import maps',
  convertMaps: 'Convert content',
  installMod: 'Create mod package',
  registerMod: 'Register mod root',
  unregisterMod: 'Unregister mod root',
  removeMod: 'Remove owned package',
  readLogs: 'Read runtime logs',
  discoverRunning: 'Find running game',
  inspectMaps: 'Inspect maps',
  editMaps: 'Edit audited fields',
  rebuildMaps: 'Rebuild maps',
  launchRuntime: 'Open runtime',
  launchMap: 'Launch this map',
  hostMultiplayer: 'Multiplayer hosting',
  campaignCoop: 'Campaign co-op',
  networkedAi: 'Networked AI',
  liveEditing: 'Live editing',
  vr: 'VR',
};
const tone = (status: string) =>
  status === 'pass' || status === 'supported'
    ? 'green'
    : status === 'fail' || status === 'unsupported'
      ? 'amber'
      : 'muted';

function Evidence({ item }: { item: CapabilityEvidence }) {
  return (
    <div className="capability-row">
      <div>
        <strong>{labels[item.key] ?? item.key}</strong>
        <Pill tone={tone(item.status)}>{item.status}</Pill>
        <Pill tone={tone(item.testStatus)}>{item.testStatus}</Pill>
      </div>
      <p>{item.detail}</p>
      <small>Evidence: {item.evidence}</small>
      {item.sources.map((source) => (
        <a
          key={source.url}
          href={/^https?:\/\//i.test(source.url) ? source.url : undefined}
          target="_blank"
          rel="noreferrer"
        >
          {source.title}
          {source.revision && ` · ${source.revision}`}
        </a>
      ))}
    </div>
  );
}

export default function Runtimes({
  project,
  dirty,
  onSave,
  settings,
  onSettings,
  onSetupFlavor,
  onOpenWorkspace,
  onCollaborate,
  edit,
}: {
  project: Project | null;
  dirty: boolean;
  onSave: () => Promise<void>;
  settings: Settings;
  onSettings: () => void;
  onSetupFlavor?: (flavor: OpenCeFlavor) => void;
  onOpenWorkspace: (target: 'tags' | 'build' | 'quickforge' | 'creator' | 'assets' | 'map-finder', intent?: 'share') => void;
  onCollaborate:()=>void;
  edit:(project:Project,description:string)=>void;
}) {
  const [reports, setReports] = useState<RuntimeReport[]>([]);
  const [selected, setSelected] = useMapState<RuntimeId>(project?.id??'global','hosting.runtime',project?.quickForge?.runtimeId ?? settings.preferredHalo ?? PREFERRED_RUNTIME);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useMapState<'choose'|'runtime'|'friends'|'hosting'|'gameplay'|'servers'|'collaborate'>(project?.id??'global','hosting.tab','servers');
  const alive = useRef(true);
  const reportGeneration = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++reportGeneration.current;
    setLoading(true);
    setError('');
    try {
      const next = await call<RuntimeReport[]>('runtime_report');
      if (request === reportGeneration.current) setReports(next);
    } catch (e) {
      if (request === reportGeneration.current) {
        setReports([]);
        setError(String(e));
      }
    } finally {
      if (request === reportGeneration.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    const recheck = () => { if (native) void refresh(); };
    recheck();
    window.addEventListener('guilty-spark-runtime-connections-changed', recheck);
    return () => {
      alive.current = false;
      reportGeneration.current++;
      window.removeEventListener('guilty-spark-runtime-connections-changed', recheck);
    };
  }, [refresh]);
  const report = reports.find((item) => item.id === selected);
  const runtimeChecked = report?.installation?.validation === 'pass';
  const declaredVersion = runtimeChecked ? report.installation?.networkVersion : null;
  const networkVersion = declaredVersion && /^\d+$/.test(declaredVersion) ? Number(declaredVersion) : undefined;
  const canLaunch = native && runtimeChecked && report.capabilities.some(item => item.key === 'launchRuntime' && item.status === 'supported');
  const canHostInGame = canLaunch && report.capabilities.some(item => item.key === 'hostMultiplayer' && item.status === 'supported');
  const [opening, setOpening] = useState<RuntimeId | null>(null);
  const [launchResult, setLaunchResult] = useState<{runtime: RuntimeId; error: boolean; text: string} | null>(null);

  async function openGame() {
    if (!canLaunch || opening) return;
    setOpening(selected);
    setLaunchResult(null);
    try {
      const result = await call<string>('launch_registered_runtime', { runtimeId: selected });
      if (alive.current) setLaunchResult({runtime:selected, error:false, text:result});
    } catch (reason) {
      if (alive.current) setLaunchResult({runtime:selected, error:true, text:String(reason)});
    } finally {
      if (alive.current) setOpening(null);
    }
  }
  return (
    <div className="analysis-page online-page">
      <div className="halo-network-strip">
        <div className="halo-network-identity">
          <div className="halo-network-signal" data-checking={loading} aria-hidden="true"><Antenna size={20}/></div>
          <div>
            <h2>Halo Network</h2>
            <div className="halo-network-status" role="status" data-ready={runtimeChecked}>
              {loading ? 'Checking your Halo installation…' : error ? 'Runtime check failed' : runtimeChecked ? 'Local installation verified' : 'No verified installation selected'}
            </div>
          </div>
        </div>
        <HeaderRuntime label="Halo runtime" ariaLabel="Runtime adapter" className="runtime-picker" includeCompatibility
          value={selected} onChange={setSelected} onSetupFlavor={onSetupFlavor}/>
        <button disabled={loading || !native} onClick={() => void refresh()}>
          <RefreshCw size={13}/> Recheck runtimes
        </button>
      </div>
      <div className="online-toolbar">
        <div className="tabs workspace-tabs" aria-label="Online workspaces">
          <button aria-pressed={tab === 'servers' || tab === 'choose'} className={tab === 'servers' || tab === 'choose' ? 'selected' : ''} onClick={() => setTab('servers')}><Gamepad2 size={14}/> Browse games</button>
          <button aria-pressed={tab === 'hosting'} className={tab === 'hosting' ? 'selected' : ''} onClick={() => setTab('hosting')}><Server size={14}/> Host game</button>
          <button aria-pressed={tab === 'collaborate'} className={tab === 'collaborate' ? 'selected' : ''} onClick={() => setTab('collaborate')}>Collaborate</button>
          <button aria-pressed={tab === 'runtime'} className={tab === 'runtime' ? 'selected' : ''} onClick={() => setTab('runtime')}>Runtime adapters</button>
          <button aria-pressed={tab === 'friends'} className={tab === 'friends' ? 'selected' : ''} onClick={() => setTab('friends')}>Friends preflight</button>
          <button aria-pressed={tab === 'gameplay'} className={tab === 'gameplay' ? 'selected' : ''} onClick={() => setTab('gameplay')}>Gameplay controls</button>
        </div>
      </div>
      {error && <Notice>{error}</Notice>}
      {!native && <Notice tone="info">Open the desktop app to check Halo installations, browse live games or host.</Notice>}
      {launchResult?.runtime === selected && <Notice tone={launchResult.error ? 'error' : 'info'}>{launchResult.text}</Notice>}
      {tab === 'runtime' && <Notice tone="info">For Eschaton, HMT, SwordEdit and other historical editors, open <strong>Modding Academy → Legacy Workflow Lab</strong> to register a separate installed copy.</Notice>}
      {tab === 'hosting' && !canLaunch && !loading && !runtimeChecked && (
        <div className="online-host-launch">
          <span>Connect {runtimeNames[selected]} to check which hosting options are available.</span>
          <button onClick={() => setTab('runtime')}>Connect runtime</button>
        </div>
      )}
      {tab === 'hosting' && canHostInGame && selected !== 'haloCustomEdition' && (
        <div className="online-host-launch">
          <button disabled={!!opening} onClick={() => void openGame()}><Play size={14}/> Open game to host</button>
          <span>Choose a game mode in {runtimeNames[selected]}’s multiplayer menu.</span>
        </div>
      )}
      {tab==='gameplay'&&<GameplayControls key={project?.id??'global'} project={project} edit={edit} onEditor={()=>onOpenWorkspace('quickforge')}/>}
      {(tab==='servers'||tab==='choose')&&<PlayAndServers project={project} runtime={selected} onRuntime={setSelected} onSetup={()=>setTab('runtime')} onSettings={onSettings} onHost={()=>setTab('hosting')} onFriends={()=>setTab('friends')} onBrowseMaps={()=>onOpenWorkspace('map-finder')} onShare={()=>onOpenWorkspace('build', 'share')} onOpenGame={canLaunch?openGame:undefined} opening={!!opening} networkVersion={networkVersion}/>}
      {tab==='collaborate'&&<section className="analysis-card online-collaborate" aria-label="Collaborate on source">
        <h2>SparkLink · create together</h2>
        <p>Share editable source, native tags and BSP brushes using a private LAN/VPN invitation. Each creator keeps a separate project copy, camera and recoverable edits.</p>
        <button onClick={onCollaborate}>Set up editor collaboration</button>
        <small>Game co-op uses Host or Join. Steam editor invitations require an authorized application integration; this release uses LAN/VPN.</small>
      </section>}
      {report && tab!=='choose' && tab!=='gameplay' && tab!=='servers' && tab!=='collaborate' &&
        (tab === 'runtime' ? (
          <>
            <CompatibilityTable/>
            <RuntimeDetails key={selected} report={report} onRegistered={setReports} />
            <ToolEcosystem project={project} runtime={selected} settings={settings} onSettings={onSettings} onOpenWorkspace={onOpenWorkspace}/>
            <details><summary>Advanced · installed tool identity &amp; separate launchers</summary><ToolchainShelf project={project} runtime={selected} settings={settings} onSettings={onSettings} onOpenWorkspace={onOpenWorkspace} /></details>
          </>
        ) : tab === 'hosting' ? (
          selected === 'haloCustomEdition' ? <CustomEditionHost onSetup={onSettings} projectId={project?.id} dirty={dirty} savedRevision={dirty ? null : project?.modifiedAt} onBuild={()=>onOpenWorkspace(project?.quickForge ? 'quickforge' : 'build')}/> :
          selected === 'openCe' || selected === 'chupathingyCe' ? <>
            <CommunityHostAdapter key={`${project?.id??'global'}:${selected}`} project={project} runtime={selected} onRuntime={setSelected} onSetup={()=>setTab('runtime')} onSave={onSave}/>
            <details className="hosting-runtime-guide"><summary>Map preparation &amp; other hosting options</summary>
              <HostingWorkspace project={project} dirty={dirty} report={report} onBuild={()=>onOpenWorkspace('build')} onCreator={()=>onOpenWorkspace('creator')} onEditor={()=>onOpenWorkspace('quickforge')} onFriends={()=>setTab('friends')}/>
            </details>
          </> : <HostingWorkspace project={project} dirty={dirty} report={report} onBuild={()=>onOpenWorkspace('build')} onCreator={()=>onOpenWorkspace('creator')} onEditor={()=>onOpenWorkspace('quickforge')} onFriends={()=>setTab('friends')}/>
        ) : (
          <Friends
            key={`${selected}:${project?.id ?? ''}`}
            report={report}
            project={project}
            dirty={dirty}
            onSave={onSave}
          />
        ))}
    </div>
  );
}

function RuntimeDetails({
  report,
  onRegistered,
}: {
  report: RuntimeReport;
  onRegistered: (reports: RuntimeReport[]) => void;
}) {
  const [inventory, setInventory] = useState<RuntimeInventory | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const installation = report.installation;
  const launch = report.capabilities.find((item) => item.key === 'launchRuntime');
  const canLaunch = installation?.validation === 'pass' && launch?.status === 'supported';
  useEffect(() => {
    setInventory(null);
  }, [installation?.root, installation?.dataRoot, installation?.executableSha256]);
  async function scan() {
    setBusy(true);
    setInventory(null);
    setError('');
    try {
      setInventory(await call<RuntimeInventory>('runtime_inventory', { runtimeId: report.id }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function open() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      setMessage(await call<string>('launch_registered_runtime', { runtimeId: report.id }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="analysis-card">
        <div className="section-heading">
          <h2>{report.name}</h2>
          <Pill>Adapter {report.adapterVersion}</Pill>
          <Pill>{report.hostPlatform}</Pill>
        </div>
        {installation ? (
          <>
            <div className="metadata-grid">
              <div>
                <small>Installation identity</small>
                <strong>{installation.identity}</strong>
              </div>
              <div>
                <small>Local validation</small>
                <Pill tone={tone(installation.validation)}>{installation.validation}</Pill>
              </div>
              <div>
                <small>Declared runtime build</small>
                <strong>{installation.version ?? 'Unknown'}</strong>
              </div>
              <div>
                <small>Declared network version</small>
                <strong>{installation.networkVersion ?? 'Unknown'}</strong>
              </div>
            </div>
            <dl className="path-list">
              <dt>Installation root</dt>
              <dd>{installation.root}</dd>
              <dt>Data root</dt>
              <dd>{installation.dataRoot}</dd>
              <dt>Executable</dt>
              <dd>{installation.executable ?? 'Not detected'}</dd>
              <dt>Executable SHA-256</dt>
              <dd>{installation.executableSha256 ?? 'Not hashed'}</dd>
            </dl>
            {installation.diagnostics.map((value, i) => (
              <Notice key={i}>{value}</Notice>
            ))}
          </>
        ) : (
          <p className="subtle">No validated installation is configured for this adapter.</p>
        )}
        {report.diagnostics.map((value, i) => (
          <Notice key={i} tone="info">
            {value}
          </Notice>
        ))}
        <div className="analysis-actions">
          <button disabled={!installation || busy} onClick={() => void scan()}>
            <Server size={15} />
            {busy ? 'Working…' : 'Inspect installed maps'}
          </button>
          <button disabled={!canLaunch || busy} onClick={() => void open()}>
            <FolderOpen size={15} />
            {report.id === 'mccSteam' ? 'Open Steam launch selector' : 'Open runtime'}
          </button>
        </div>
        <p className="subtle">
          {report.id === 'mccSteam'
            ? 'Steam opens its official launch selector. Choose the intended anti-cheat mode manually.'
            : 'Open runtime starts the configured application only.'}{' '}
          Launch test: {launch?.testStatus ?? 'unknown'}. Direct map launch, mod loading and gameplay remain
          unverified.
        </p>
        {error && <Notice>{error}</Notice>}
        {message && <Notice tone="info">{message}</Notice>}
      </section>
      {editable.has(report.id) && (
        <Registration
          report={report}
          onRegistered={(next) => {
            setInventory(null);
            onRegistered(next);
          }}
        />
      )}
      <section className="analysis-card">
        <h2>Capability evidence</h2>
        <p className="subtle">
          A documented or upstream capability marked untested is not a verified operation in this workbench.
        </p>
        <div className="capability-grid">
          {report.capabilities.map((item) => (
            <Evidence key={item.key} item={item} />
          ))}
        </div>
      </section>
      <section className="analysis-card">
        <h2>Map families</h2>
        <div className="capability-grid">
          {report.mapFamilies.map((family) => (
            <Evidence
              key={family.family}
              item={{
                ...family,
                key: `${family.family} · cache ${family.cacheVersions.join(', ') || 'unknown'}`,
              }}
            />
          ))}
        </div>
      </section>
      {inventory && (
        <section className="analysis-card">
          <h2>Installed map & resource inventory</h2>
          <p className="subtle">
            Read-only inspection of the configured data directory. A readable cache is not proof that this
            runtime can play it.
          </p>
          {inventory.diagnostics.map((d, i) => (
            <Notice key={i}>{d}</Notice>
          ))}
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Relative path</th>
                  <th>Family / cache</th>
                  <th>Inspection</th>
                  <th>SHA-256</th>
                </tr>
              </thead>
              <tbody>
                {inventory.maps.map((map) => (
                  <tr key={map.relativePath}>
                    <td>
                      {map.relativePath}
                      <small>{map.detail}</small>
                    </td>
                    <td>
                      {map.family} / {map.cacheVersion ?? 'unknown'}
                    </td>
                    <td>{map.valid ? 'Parsed' : 'Invalid'}</td>
                    <td>
                      <code>{map.sha256 ?? 'Unavailable'}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!inventory.maps.length && <p>No maps were found in this inventory.</p>}
          <h3>Resources</h3>
          {inventory.resources.map((resource) => (
            <div className="resource-row" key={resource.relativePath}>
              <strong>{resource.relativePath}</strong>
              <code>{resource.sha256 ?? 'Unavailable'}</code>
            </div>
          ))}
          {!inventory.resources.length && <p className="subtle">No shared resource files found.</p>}
        </section>
      )}
    </>
  );
}


const modeNames: Record<MultiplayerMode, string> = {
  mccCoopCampaign: 'MCC co-op campaign',
  mccCustomMultiplayer: 'MCC custom multiplayer',
  nativeCoop: 'Native co-op',
  nativeMultiplayer: 'Native multiplayer',
  legacyMultiplayer: 'Legacy multiplayer',
};

function Friends({
  report,
  project,
  dirty,
  onSave,
}: {
  report: RuntimeReport;
  project: Project | null;
  dirty: boolean;
  onSave: () => Promise<void>;
}) {
  const [mode, setMode] = useState<MultiplayerMode>(
    report.id === 'mccSteam'
      ? 'mccCustomMultiplayer'
      : ['haloPc', 'haloCustomEdition'].includes(report.id)
        ? 'legacyMultiplayer'
        : 'nativeMultiplayer',
  );
  const [antiCheat, setAntiCheat] = useState('unknown');
  const [local, setLocal] = useState<PeerManifest | null>(null);
  const [peer, setPeer] = useState<PeerManifest | null>(null);
  const [result, setResult] = useState<PeerPreflight | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [manifestProject, setManifestProject] = useState<Project | null>(null);
  const stale = dirty || (!!local && manifestProject !== project);
  useEffect(() => {
    setLocal(null);
    setResult(null);
  }, [
    mode,
    antiCheat,
    report.installation?.executableSha256,
    report.installation?.version,
    report.installation?.networkVersion,
  ]);
  useEffect(() => {
    if (stale) setResult(null);
  }, [stale]);
  async function perform(f: () => Promise<void>) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await f();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Notice tone="info">
        This compares local, shareable file manifests. Imported declarations are untrusted. “Manifests agree”
        means compared fields align; no connection, hosting, AI synchronization or two-PC gameplay has been
        tested.
      </Notice>
      <section className="analysis-card">
        <h2>1. Create your local manifest</h2>
        <p>{project?.source ? project.title : 'Open a source-map project to create a manifest.'}</p>
        <fieldset disabled={busy}>
          <label>
            Intended session mode
            <select value={mode} onChange={(e) => setMode(e.target.value as MultiplayerMode)}>
              {Object.entries(modeNames).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Anti-cheat state (your declaration, not detected)
            <select value={antiCheat} onChange={(e) => setAntiCheat(e.target.value)}>
              <option value="unknown">Unknown</option>
              <option value="disabled">I have disabled anti-cheat for this session</option>
              <option value="enabled">Anti-cheat is enabled</option>
            </select>
          </label>
          <div className="analysis-actions">
            <button
              className="primary"
              disabled={!project?.source}
              onClick={() =>
                void perform(async () => {
                  setLocal(null);
                  setResult(null);
                  if (dirty) await onSave();
                  const manifest = await call<PeerManifest>('create_peer_manifest', {
                    projectId: project!.id,
                    runtimeId: report.id,
                    mode,
                    antiCheatDisabled: antiCheat === 'unknown' ? null : antiCheat === 'disabled',
                  });
                  setLocal(manifest);
                  setManifestProject(project);
                })
              }
            >
              <ShieldCheck size={15} />
              {dirty ? 'Save & create manifest' : 'Create manifest'}
            </button>
            <button
              disabled={!local || stale}
              onClick={() =>
                void perform(async () => {
                  const path = await call<string | null>('export_peer_manifest', { manifest: local });
                  if (path) setMessage(`Manifest exported to ${path}`);
                })
              }
            >
              <Download size={15} />
              Export my manifest
            </button>
          </div>
        </fieldset>
        {stale && local && (
          <Notice>
            The project changed since this manifest was created. Create a fresh manifest before exporting or
            comparing.
          </Notice>
        )}
        {local && <ManifestSummary title="Your manifest" manifest={local} />}
        <p className="subtle">
          Exports contain version declarations and content hashes. Installation paths, account names and
          network addresses are excluded.
        </p>
      </section>
      <section className="analysis-card">
        <h2>2. Compare a friend’s manifest</h2>
        <div className="analysis-actions">
          <button
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                const incoming = await call<PeerManifest | null>('choose_peer_manifest');
                if (incoming) {
                  setPeer(incoming);
                  setResult(null);
                }
              })
            }
          >
            <Upload size={15} />
            Import peer manifest
          </button>
          <button
            disabled={busy || !local || !peer || stale}
            onClick={() =>
              void perform(async () => {
                setResult(null);
                setResult(await call<PeerPreflight>('compare_peer_manifest', { local, peer }));
              })
            }
          >
            Compare manifests
          </button>
        </div>
        {peer && <ManifestSummary title="Peer declaration (untrusted)" manifest={peer} />}
      </section>
      {error && <Notice>{error}</Notice>}
      {message && <Notice tone="info">{message}</Notice>}
      {result && (
        <section className="analysis-card preflight-result">
          <h2>
            {result.status === 'pass'
              ? 'Manifests agree'
              : result.status === 'fail'
                ? 'Manifest mismatch'
                : 'Preflight blocked'}
          </h2>
          <Pill tone={tone(result.status)}>{result.status}</Pill>
          <p>Scope: manifest comparison only. Gameplay verified: no.</p>
          {result.checks.map((check, index) => (
            <div className="preflight-check" key={`${check.key}-${index}`}>
              <Pill tone={tone(check.status)}>{check.status}</Pill>
              <strong>{check.key}</strong>
              <p>{check.detail}</p>
            </div>
          ))}
          {result.diagnostics.map((d, i) => (
            <Notice key={i}>{d}</Notice>
          ))}
        </section>
      )}
    </>
  );
}
function ManifestSummary({ title, manifest }: { title: string; manifest: PeerManifest }) {
  return (
    <details className="manifest-summary">
      <summary>
        {title} · {manifest.runtimeId} · {manifest.platform}
      </summary>
      <div className="metadata-grid">
        <div>
          <small>Runtime build</small>
          <strong>{manifest.runtimeBuild ?? 'Unknown'}</strong>
        </div>
        <div>
          <small>Network version</small>
          <strong>{manifest.networkVersion ?? 'Unknown'}</strong>
        </div>
        <div>
          <small>Build verification</small>
          <strong>{manifest.buildVerified ? 'Verified output' : 'Missing proof'}</strong>
        </div>
        <div>
          <small>Resource set</small>
          <strong>{manifest.resourceSetVerified ? 'Verified set' : 'Missing proof'}</strong>
        </div>
      </div>
      <pre>{JSON.stringify(manifest, null, 2)}</pre>
    </details>
  );
}

interface ToolchainToolState { id:string; available:boolean; executable:string|null; launchMode:'externalGui'|'integratedCli';detail:string }
interface ToolchainProbe { toolId:string;sha256:string;byteSize:number;mode:string;executed:boolean;exitCode:number|null;output:string;message:string }
/** Each runtime has a separate allowed list; an installed executable is not
 * permission to run it or proof of that tool's target cache compatibility. */
function ToolchainShelf({project,runtime,settings,onSettings,onOpenWorkspace}:{project:Project|null;runtime:RuntimeId;settings:Settings;onSettings:()=>void;onOpenWorkspace:(target:'tags'|'build'|'quickforge')=>void}) {
  const [inventory,setInventory]=useState<ToolchainToolState[]>([]);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [consent,setConsent]=useState(false);
  const [probeResult,setProbeResult]=useState<ToolchainProbe|null>(null);
  const choices=offeredTools(runtime,settings);
  useEffect(()=>{
    let active=true;
    setInventory([]);setStatus('');setError('');setConsent(false);setProbeResult(null);
    if(!native)return;
    void call<ToolchainToolState[]>('toolchain_inventory',{runtimeId:runtime})
      .then(items=>{if(active)setInventory(items);})
      .catch(e=>{if(active)setError(String(e));});
    return ()=>{active=false;};
  },[runtime,settings.hekFlavor,settings.hekDirectory,settings.invaderDirectory]);
  async function inspectTool(id:string, runInfo=false){
    setBusy(true);setError('');setStatus('');setProbeResult(null);
    try{setProbeResult(await call<ToolchainProbe>('probe_toolchain_tool',{runtimeId:runtime,toolId:id,runInfo}));}
    catch(e){setError(String(e));}
    finally{setBusy(false);}
  }
  async function launch(id:string){
    setBusy(true);setError('');setStatus('');
    try {setStatus(await call<string>('launch_toolchain_tool',{runtimeId:runtime,toolId:id,confirmSourceMutation:consent}));}
    catch(e){setError(String(e));}
    finally{setBusy(false);}
  }
  return <section className="analysis-card gs-tool-shelf">
    <div className="section-heading"><h2>Compatible editing tools</h2><Pill>Per-runtime selection</Pill></div>
    <p className="subtle">Choose each tool per Halo runtime. Audited command-line tools run as managed jobs and expose their output <strong>inside Spark</strong>. Native Windows GUI editors can be opened <strong>beside Spark</strong>; reparenting a separate app's window is not a supported editing bridge. No executable is bundled or auto-launched.</p>
    <Notice tone="info">{toolchainHint(runtime,settings.hekFlavor)}</Notice>
    <button className="small-button" type="button" title="Set the exact folder and distinguish classic HEK from MCC H1A Editing Kit before starting native tools." onClick={onSettings}>Configure installed tool paths</button>
    {choices.length===0 ? <p className="subtle">No compatible tool launcher is enabled for the selected profile.</p> : <div className="gs-tool-grid">
      {choices.map(choice=>{
        if(choice.mode==='sourceHandoff')return <BaboonTools key={choice.id} project={project}/>;
        const detection=inventory.find(item=>item.id===choice.id);
        return <div key={choice.id} className="gs-tool-card" title={`${choice.purpose} ${choice.caveat}`}>
          <strong>{choice.label}</strong>
          <p>{choice.purpose}</p><small>{choice.caveat}</small>
          <div><Pill tone={detection?.available?'green':'muted'}>{detection?.available?'Executable found':'Not verified locally'}</Pill><Pill>{choice.mode==='externalGui'?'Separate app':'Managed CLI'}</Pill></div>
          <div className="gs-tool-actions">
            <button className="small-button" disabled={!detection?.available||busy} onClick={()=>void inspectTool(choice.id)} title={`Read the installed ${choice.label} executable identity and SHA-256 without executing any process`}>Inspect in Spark</button>
            {choice.mode==='integratedCli'&&choice.group==='invader'&&
              <button className="small-button" disabled={!detection?.available||busy} onClick={()=>void inspectTool(choice.id,true)} title="Run only Invader's documented -i information operation, with a five-second timeout and bounded output">Run safe info (-i)</button>}
            {choice.mode==='externalGui'&&<button className="small-button" disabled={!detection?.available||!consent||busy} onClick={()=>void launch(choice.id)} title={`Open ${choice.label} as a separately installed native GUI process. It is not embedded or connected to the live source mesh.`}>Open GUI beside Spark</button>}
            {choice.mode==='integratedCli'&&<button className="small-button" onClick={()=>onOpenWorkspace(choice.id==='invaderExtract'?'tags':'quickforge')} title={`Navigate to the managed ${choice.id==='invaderExtract'?'tag extraction':'source build'} workflow; this does not execute it`}>Open managed workflow</button>}
          </div>
        </div>;
      })}
    </div>}
    <label className="toggle-setting" title="Explicit consent for separately installed GUI tools. Some tools may edit tag files in their own working folders.">
      <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      I understand a launched external editor can modify my configured working tag files.
    </label>
    {probeResult&&<section className="gs-tool-inspection" aria-live="polite" aria-label="Integrated tool inspection result">
      <h3>Integrated tool console · {probeResult.toolId}</h3>
      <p>{probeResult.message}</p>
      <p>SHA-256: <code>{probeResult.sha256}</code></p>
      <p>Binary bytes: {probeResult.byteSize.toLocaleString()} · Process invoked: {probeResult.executed?'Yes, -i only':'No'} {probeResult.executed?`· Exit code: ${probeResult.exitCode??'unknown'}`:''}</p>
      {probeResult.executed&&<pre className="gs-tool-output">{probeResult.output||'(No output)'}</pre>}
    </section>}
    {status&&<Notice tone="info">{status}</Notice>}
    {error&&<Notice>{error}</Notice>}
    <p className="subtle">Tool/Invader builds and tag extraction use gated managed workflows. The integrated console is limited to identity inspection and Invader -i, not an unrestricted shell. Native GUI hosting, hot reload into Halo, and Halo-engine collision are not implemented.</p>
  </section>;
}
