import {PREFERRED_RUNTIME,runtimeProfileLabel,runtimeProfileName,type OpenCeFlavor} from '../runtimeWorkbench';
import { useEffect,useRef,useState,type ReactNode } from 'react';
import { Check, FolderOpen, Gamepad2, Layers3, Hammer, Users, type LucideIcon } from 'lucide-react';
import type { Bootstrap, RuntimeId, Settings, Workspace } from '../types';
import { call, native } from '../api';
import ConnectGames from './ConnectGames';
import CustomEditionSetup from './CustomEditionSetup';
import { primaryRuntimes, useRuntimeConnections } from '../useRuntimeConnections';
interface SetupLocations {
  modDirectory: string;
  defaultDirectory: string;
  exists: boolean;
  projectsDirectory: string;
  projectsFreeBytes: number | null;
  modsFreeBytes: number | null;
}
function availableSpace(bytes: number | null | undefined) {
  if (bytes == null) return 'Free space unavailable';
  return bytes < 1024 ** 3
    ? `${Math.floor(bytes / 1024 ** 2)} MiB free`
    : `${(bytes / 1024 ** 3).toFixed(1)} GiB free`;
}

const forerunnerCapabilities=['Zombie Survival','Extraction','Machinima Tools','Firefight'];
const halos: { id: RuntimeId; name: string; icon: LucideIcon; description: string }[] = [
  {
    id: 'mccSteam',
    name: 'Halo CE in MCC',
    icon: Gamepad2,
    description: 'Classic and remastered Halo with Steam Workshop and official mod tools.',
  },
  {
    id: 'haloCustomEdition',
    name: 'Halo Custom Edition',
    icon: Hammer,
    description: 'Classic PC custom maps and the original Halo Editing Kit.',
  },
  {
    id: 'chupathingyCe',
    name: 'ChupathingyCE',
    icon: Users,
    description: 'Xbox-based Halo with online co-op, split-screen, and community servers.',
  },
  {
    id: 'arenaEvolved', name: 'Arena Evolved', icon: Users,
    description: 'Multiplayer with bots, custom modes, and supported MCC maps.',
  },
  {
    id: 'openCe',
    name: 'OpenCE Flavors',
    icon: Layers3,
    description: 'OpenCE, Faber, and OpenH1 for co-op and custom maps.',
  },
];
halos.sort((a,b)=>Number(b.id===PREFERRED_RUNTIME)-Number(a.id===PREFERRED_RUNTIME));
export default function StartupSetup({
  data,
  onApply,
  navigate,
  onSetupFlavor,
  onImport,
  importing,
  children,
}: {
  data: Bootstrap;
  onApply: (settings: Settings) => Promise<void>;
  navigate: (w: Workspace) => void;
  onSetupFlavor: (flavor: OpenCeFlavor) => void;
  onImport: () => void;
  importing: boolean;
  children: ReactNode;
}) {
  const connections = useRuntimeConnections(data);
  const [choice, setChoice] = useState<RuntimeId>(data.settings.preferredHalo ?? PREFERRED_RUNTIME),
    [forerunnerChoice, setForerunnerChoice] = useState<boolean|null>(null),
    [step, setStep] = useState(data.settings.onboardingCompleted ? 2 : data.settings.preferredHalo ? 1 : 0),
    [draft, setDraft] = useState(data.settings),
    [detailsOpen, setDetailsOpen] = useState(false),
    [gameDetailsOpen, setGameDetailsOpen] = useState(false),
    [toolBusy, setToolBusy] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const selectedRuntime = connections.reports.find(item => item.id === choice);
  const [locations, setLocations] = useState<SetupLocations | null>(null);
  const [choosingMods, setChoosingMods] = useState(false);
  const [modError, setModError] = useState('');
  const flavorIntent=useRef(0);
  const flavorProfiles=connections.profiles.filter(profile=>profile.runtimeId==='openCe');
  const flavorProfile=flavorProfiles.find(profile=>profile.id===connections.reports.find(report=>report.id==='openCe')?.installation?.registrationId)??flavorProfiles[0];
  const forerunnerProfile=flavorProfiles.find(profile=>runtimeProfileName(profile)==='Forerunner');
  const forerunnerCandidate=connections.detected.find(candidate=>candidate.runtimeId==='openCe'&&candidate.version==='Forerunner');
  const forerunnerInstallation=connections.reports.find(report=>report.id==='openCe')?.installation;
  const isForerunnerActive=forerunnerInstallation?.validation==='pass'&&!!forerunnerProfile&&forerunnerInstallation.registrationId===forerunnerProfile.id;
  const selectingForerunner=choice==='openCe'&&(forerunnerChoice??isForerunnerActive);
  const forerunnerStatus=isForerunnerActive?'Connected':forerunnerProfile?'Available':forerunnerCandidate?(forerunnerCandidate.contentReady?'Detected':'Needs content'):connections.checking?'Checking…':'Not connected';
  const selectedCandidate=selectingForerunner?forerunnerCandidate:connections.detected.find(item=>item.runtimeId===choice&&item.version!=='Forerunner');
  const selectedHaloName=selectingForerunner?'Forerunner':choice==='openCe'&&flavorProfile?runtimeProfileName(flavorProfile):halos.find(halo=>halo.id===choice)?.name;
  const gameConnected = selectingForerunner ? isForerunnerActive : selectedRuntime?.installation?.validation === 'pass';
  const toolsSaved = !!(data.settings.hekDirectory && data.settings.hekTagsDirectory);
  const toolDraftChanged = (['hekDirectory', 'hekFlavor', 'hekTagsDirectory', 'invaderDirectory'] as const)
    .some(key => draft[key] !== data.settings[key]);
  async function selectFlavor(key:string) {
    const intent=++flavorIntent.current;
    if(key.startsWith('setup:')){setChoice('openCe');setForerunnerChoice(key==='setup:forerunner');onSetupFlavor(key.slice(6) as OpenCeFlavor);return;}
    const profile=flavorProfiles.find(profile=>'profile:'+profile.id===key);if(!profile)return;
    setBusy(true);setError('');
    try{
      await call('activate_runtime_registration',{registrationId:profile.id});
      window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
      if(mounted.current&&intent===flavorIntent.current){setChoice('openCe');setForerunnerChoice(runtimeProfileName(profile)==='Forerunner');}
    }catch(problem){if(mounted.current&&intent===flavorIntent.current)setError(String(problem));}
    finally{if(mounted.current)setBusy(false);}
  }
  const mounted=useRef(true);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(() => {
    if (step !== 1 || !native) return;
    let current = true;
    setLocations(null);
    setModError('');
    void call<SetupLocations>('storage_mod_locations').then(result => {
      if (current) setLocations(result);
    }).catch(problem => { if (current) setModError(String(problem)); });
    return () => { current = false; };
  }, [step]);
  async function chooseModFolder() {
    if (!native || choosingMods) return;
    setChoosingMods(true);
    setModError('');
    try {
      const result = await call<SetupLocations>('storage_choose_mod_location', { runtimeId: null, reset: false });
      if (mounted.current) setLocations(result);
    } catch (problem) {
      if (mounted.current) setModError(String(problem));
    } finally {
      if (mounted.current) setChoosingMods(false);
    }
  }
  async function save(settings: Settings, next: number) {
    setBusy(true);
    setError('');
    try {
      await onApply(settings);
      if(!mounted.current)return;
      setDraft(settings);
      setStep(next);
      if (settings.onboardingCompleted) navigate('how-to');
    } catch (error) {
      if(mounted.current)setError(String(error));
    } finally {
      if(mounted.current)setBusy(false);
    }
  }
  if (step === 2)
    return <>
      <section className="analysis-card gs-setup-saved">
        <h2>Your workbench is ready</h2>
        <div className="analysis-actions">
          <button className="primary" onClick={onImport} disabled={importing}>Open a map…</button>
          <button onClick={() => navigate('how-to')}>
            Open Learning center
          </button>
          <button onClick={() => setStep(0)}>Change Halo or tools</button>
        </div>
      </section>
      {children}
    </>;
  return <>
    <section className="gs-first-setup" aria-label="First launch Halo setup">
      <ol className="gs-setup-progress" aria-label="Setup progress">
        <li aria-current={step === 0 ? 'step' : undefined}>1 · Choose your Halo</li>
        <li aria-current={step === 1 ? 'step' : undefined}>2 · Connect tools</li>
        <li>3 · Learning center</li>
      </ol>
      {step === 0 ? (
        <section className="analysis-card gs-setup-editions">
          <h2>Which Halo are you working with?</h2>
          <div className="gs-halo-choices" role="group" aria-label="Your Halo edition">
            <button type="button" className={selectingForerunner?"selected":""} aria-label="Forerunner"
              aria-describedby="gs-forerunner-capabilities gs-forerunner-status" aria-pressed={selectingForerunner}
              disabled={busy} data-connected={isForerunnerActive} title={forerunnerCandidate?.root}
              onClick={()=>{
                if(forerunnerProfile&&!isForerunnerActive){void selectFlavor("profile:"+forerunnerProfile.id);return;}
                flavorIntent.current++;setChoice("openCe");setForerunnerChoice(true);
              }}>
              <span className="gs-halo-card-heading">
                <span className="gs-halo-emblem" aria-hidden="true"><Layers3 size={17}/></span>
                <strong>Forerunner</strong>
                {selectingForerunner&&<Check className="gs-halo-selected" size={13} aria-hidden="true"/>}
                <span id="gs-forerunner-status" className="gs-halo-status" data-ready={isForerunnerActive||!!forerunnerCandidate?.contentReady}><i aria-hidden="true"/>{forerunnerStatus}</span>
              </span>
              <span id="gs-forerunner-capabilities" className="gs-halo-description">{forerunnerCapabilities.join(" · ")}</span>
            </button>
            {primaryRuntimes.map(id => halos.find(h => h.id === id)!).map((h) => {
              const installed = connections.reports.find(item => item.id === h.id)?.installation;
              const candidate = connections.detected.find(item => item.runtimeId === h.id && item.version!=='Forerunner');
              const connected = installed?.validation === 'pass' && !(h.id==='openCe'&&isForerunnerActive);
              const picked=choice===h.id&&!selectingForerunner;
              const status = connected ? 'Connected' : candidate ? (candidate.contentReady ? 'Detected' : 'Needs content') : connections.checking ? 'Checking…' : 'Not connected';
              const RuntimeIcon = h.icon;
              const card = (
              <button
                key={h.id}
                type="button"
                className={picked ? 'selected' : ''}
                aria-label={h.name}
                aria-describedby={'gs-setup-description-'+h.id+' gs-setup-status-'+h.id}
                aria-pressed={picked}
                data-connected={connected}
                title={installed?.root ?? candidate?.root ?? h.description}
                onClick={() => {flavorIntent.current++;setChoice(h.id);setForerunnerChoice(false);}}
              >
                <span className="gs-halo-card-heading">
                  <span className="gs-halo-emblem" aria-hidden="true"><RuntimeIcon size={17} /></span>
                  <strong>{h.name}</strong>
                  {picked && <Check className="gs-halo-selected" size={13} aria-hidden="true" />}
                  <span id={'gs-setup-status-'+h.id} className="gs-halo-status" data-ready={connected || !!candidate?.contentReady}><i aria-hidden="true" />{status}</span>
                </span>
                <small id={'gs-setup-description-'+h.id} className="gs-halo-description">{h.description}</small>
              </button>
              );
              return h.id==='openCe'?<div key={h.id} className={'gs-halo-flavors-card'+(picked?' selected':'')} data-connected={connected}>
                {card}
                <label className="gs-setup-flavor"><span>OpenCE flavor</span>
                  <select aria-label="Setup OpenCE flavor" disabled={busy} value={flavorProfile?'profile:'+flavorProfile.id:''} onChange={event=>void selectFlavor(event.target.value)}>
                    <option value="" disabled>Choose a flavor…</option>
                    {flavorProfiles.length>0&&<optgroup label="Connected engines">{flavorProfiles.map(profile=><option key={profile.id} value={'profile:'+profile.id}>{runtimeProfileLabel(profile)}</option>)}</optgroup>}
                    <optgroup label="Connect or install">{([['opence','OpenCE'],['faber','Faber'],['openh1','OpenH1'],['forerunner','Forerunner']] as const).filter(([,name])=>!flavorProfiles.some(profile=>runtimeProfileName(profile)===name)).map(([id,name])=><option key={id} value={'setup:'+id}>{name} · setup</option>)}</optgroup>
                  </select>
                </label>
              </div>:card;
            })}
          </div>
          <section className="gs-setup-note" aria-labelledby="gs-legacy-targets-title">
            <h3 id="gs-legacy-targets-title">Legacy import and export targets</h3>
            <p>Import and export Halo PC, Xbox, Demo, Mac and HaloMD maps through the advanced tools. Connect a game installation separately for playtesting.</p>
          </section>
          <div className="analysis-actions">
            <button className="primary" disabled={busy}
              onClick={() => void save({ ...data.settings, preferredHalo: choice, onboardingCompleted: false }, 1)}>
              {busy?'Saving Halo choice…':'Continue to tools'}
            </button>
            <button onClick={onImport} disabled={importing || busy}>
              <FolderOpen size={14} /> Open a map…
            </button>
          </div>
        </section>
      ) : (
        <div className="gs-setup-tasks">
          <section className="gs-setup-task" aria-labelledby="gs-setup-open-title">
            <FolderOpen size={17} aria-hidden="true" />
            <div className="gs-setup-task-copy">
              <h3 id="gs-setup-open-title">Open a map</h3>
              <p>Open an existing map without setting up tools.</p>
            </div>
            <div className="analysis-actions">
              <button className="primary" onClick={onImport} disabled={importing || busy || toolBusy}>Choose map file…</button>
              <button onClick={() => navigate('library')} disabled={toolBusy}>Map Library</button>
            </div>
          </section>
          <section className="gs-setup-task" aria-labelledby="gs-setup-play-title">
            <Gamepad2 size={17} aria-hidden="true" />
            <div className="gs-setup-task-copy">
              <h3 id="gs-setup-play-title">Playtest in Halo</h3>
              <p><strong>{selectedHaloName}</strong> · {gameConnected ? 'Connected'
                : selectedCandidate ? (selectedCandidate.contentReady ? 'Found on this PC' : 'Game files needed')
                : connections.checking ? 'Looking for your game…' : 'Game not connected'}</p>
            </div>
            <div className="analysis-actions">
              {!gameConnected && selectedCandidate && <button disabled={toolBusy || !!connections.connecting}
                onClick={() => void connections.connect(selectedCandidate)}>
                {connections.connecting ? 'Connecting…' : 'Connect game'}
              </button>}
              <button disabled={toolBusy} onClick={() => {
                if (choice === 'haloCustomEdition') setGameDetailsOpen(open => !open);
                else if (selectingForerunner) onSetupFlavor('forerunner');
                else navigate('runtimes');
              }} aria-expanded={choice === 'haloCustomEdition' ? gameDetailsOpen : undefined}>Game setup</button>
            </div>
          </section>
          {choice === 'haloCustomEdition' && gameDetailsOpen && <CustomEditionSetup onConnected={connections.refresh}/>}
          <ConnectGames data={data} onApply={onApply} detailsOpen={detailsOpen} setDetailsOpen={setDetailsOpen}
            onDraftChange={setDraft} onBusyChange={setToolBusy} />
          {detailsOpen && (
            <section className="gs-setup-details-panel gs-setup-mod-folder" aria-labelledby="gs-setup-storage-title">
              <h3 id="gs-setup-storage-title">Project and export folders</h3>
              {locations?.projectsDirectory && (
                <div className="gs-setup-storage-row">
                  <strong>Project library</strong>
                  <code title={locations.projectsDirectory}>{locations.projectsDirectory}</code>
                  <span>{availableSpace(locations.projectsFreeBytes)}</span>
                </div>
              )}
              <div className="gs-setup-storage-row">
                <strong>Mod exports</strong>
                <code title={locations?.modDirectory}>{locations?.modDirectory ?? data.settings.modDirectory ?? 'Spark’s Mods folder'}</code>
                {locations && <span>{!locations.exists && locations.modDirectory !== locations.defaultDirectory
                  ? 'Folder unavailable'
                  : availableSpace(locations.modsFreeBytes)}</span>}
                <button disabled={!native || busy || toolBusy || choosingMods || (!locations && !modError)} onClick={() => void chooseModFolder()}>
                  <FolderOpen size={14} />{choosingMods ? 'Choosing…' : 'Choose mod folder'}
                </button>
              </div>
              {modError && <p role="status">{modError} You can continue setup and choose a folder later.</p>}
            </section>
          )}
          <div className="analysis-actions gs-setup-footer">
            <button disabled={busy || toolBusy} onClick={() => {
              setDetailsOpen(false);
              setGameDetailsOpen(false);
              setStep(0);
            }}>Back to Halo choice</button>
            {toolDraftChanged && <button className="primary" disabled={busy || toolBusy}
              onClick={() => void save({ ...draft, preferredHalo: choice, onboardingCompleted: true }, 2)}>
              Save and continue
            </button>}
            <button disabled={busy || toolBusy}
              onClick={() => void save({ ...data.settings, preferredHalo: choice, onboardingCompleted: true }, 2)}>
              {toolsSaved ? 'Finish setup' : 'Skip tool setup'}
            </button>
          </div>
        </div>
      )}
      {busy&&<p role="status">Saving setup…</p>}
      {error && <p role="alert">{error}</p>}
      {connections.error && <p role="status">{connections.error}</p>}
    </section>
    {step === 0 && children}
  </>;
}
