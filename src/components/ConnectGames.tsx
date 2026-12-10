import ExternalBrowserLink from './ExternalBrowserLink';
import { useEffect, useRef, useState } from 'react';
import { Hammer } from 'lucide-react';
import { call, native } from '../api';
import type { Bootstrap, Settings } from '../types';
import { reconcileSettingsDraft } from '../settings';
interface Kit {
  root: string;
  generation: string;
  editableTags: string;
  sourceData: string;
  tools: {
    name: string;
    purpose: string;
    path: string | null;
    state: string;
    sha256: string | null;
    executed: boolean;
  }[];
  notes: string[];
  sdkArchive?: { path: string | null; state: string; bytes: number } | null;
}
interface SetupReport {
  schemaVersion: number;
  platform?: string;
  kits: Kit[];
}
export default function ConnectGames({
  data,
  onApply,
  detailsOpen,
  setDetailsOpen,
  onDraftChange,
  onBusyChange,
}: {
  data: Bootstrap;
  onApply: (settings: Settings) => Promise<void>;
  detailsOpen: boolean;
  setDetailsOpen: (open: boolean) => void;
  onDraftChange: (settings: Settings) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [report, setReport] = useState<SetupReport | null>(null),
    [draft, setDraft] = useState(data.settings);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [checking, setChecking] = useState(false);
  async function refresh() {
    setChecking(true);
    try {
      setReport(await call<SetupReport>('halo_setup_report'));
      setError('');
    } catch (e) {
      setError(String(e));
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    if (native) void refresh();
  }, []);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const previousSettings = useRef(data.settings);
  useEffect(() => {
    const previous = previousSettings.current;
    setDraft((current) => reconcileSettingsDraft(current, previous, data.settings));
    previousSettings.current = data.settings;
  }, [data.settings]);
  useEffect(() => onDraftChange(draft), [draft, onDraftChange]);
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  async function browse(key: 'hekDirectory' | 'hekTagsDirectory' | 'invaderDirectory') {
    try {
      const chosen = await call<string | null>('choose_setting_path', { key });
      if (chosen) setDraft((d) => ({ ...d, [key]: chosen }));
    } catch (e) {
      setError(String(e));
    }
  }
  async function connect(settings = draft) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await onApply(settings);
      setDraft(settings);
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function prepare(sdkArchive?: string, settings = draft) {
    setBusy(true);
    setError('');
    setMessage('Preparing a working copy of Halo’s game data…');
    setDraft(settings);
    try {
      await onApply(settings);
      const tags = await call<string>('prepare_mcc_conversion_tools', {
        projectId: null,
        ...(sdkArchive ? { sdkArchive } : {}),
      });
      if (!mounted.current) return;
      const connected = await call<Bootstrap>('bootstrap');
      if (!mounted.current) return;
      const current = latestDraft.current;
      if (
        current.hekDirectory !== settings.hekDirectory ||
        current.hekFlavor !== settings.hekFlavor ||
        current.hekTagsDirectory !== settings.hekTagsDirectory
      )
        throw Error(
          'Tool choices changed during preparation. Your newer choices are retained; review the prepared SDK in Settings.',
        );
      const next = {
        ...current,
        hekDirectory: connected.settings.hekDirectory,
        hekFlavor: 'h1aEk' as const,
        hekTagsDirectory: tags,
      };
      await onApply(next);
      setDraft(next);
      setMessage('Map tools and game data saved. Open a map to start editing.');
      await refresh();
    } catch (e) {
      setError(String(e));
      setMessage('');
    } finally {
      setBusy(false);
    }
  }
  async function chooseSdk() {
    try {
      const selected = await call<string | null>('choose_setting_path', { key: 'hekSdkArchive' });
      if (selected) await prepare(selected);
    } catch (problem) {
      setError(String(problem));
    }
  }
  const wantsMcc = draft.preferredHalo ? draft.preferredHalo === 'mccSteam' : draft.hekFlavor === 'h1aEk';
  const canPrepareMcc = native && wantsMcc && report?.platform !== 'linux' && report?.platform !== 'macos';
  const activeKit = report?.kits.find(kit =>
    kit.root === draft.hekDirectory && kit.generation === draft.hekFlavor);
  const foundKit = report?.kits.find(kit => kit.generation.startsWith('h1aEk') &&
    kit.tools.some(tool => tool.name === 'tool.exe' && tool.sha256));
  const detectedTools: Settings | null = foundKit ? {
    ...draft,
    hekDirectory: foundKit.root,
    hekFlavor: 'h1aEk',
    hekTagsDirectory: draft.hekFlavor === 'h1aEk' && draft.hekDirectory === foundKit.root
      ? draft.hekTagsDirectory : null,
  } : null;
  const hasMatchingTools = !!draft.hekDirectory && (wantsMcc
    ? draft.hekFlavor === 'h1aEk'
    : draft.preferredHalo === 'haloCustomEdition' ? draft.hekFlavor === 'legacyHek' : !!draft.hekFlavor);
  const ready = hasMatchingTools && !!draft.hekTagsDirectory &&
    draft.hekTagsDirectory === data.settings.hekTagsDirectory &&
    activeKit?.tools.some(tool => tool.name === 'tool.exe' && tool.sha256) &&
    activeKit.editableTags.startsWith('Editable globals tag header checked');
  const sdkTools = hasMatchingTools ? draft : detectedTools;
  const sdkKit = hasMatchingTools ? activeKit : foundKit;
  const hasInstalledArchive = canPrepareMcc && sdkTools &&
    sdkKit?.sdkArchive?.state.startsWith('7z signature checked');
  const steamTools = "https://store.steampowered.com/app/1532190/";
  const guide = "https://learn.microsoft.com/en-us/halo-master-chief-collection/general/overview-tools";

  async function chooseToolsFolder() {
    const flavor = wantsMcc ? 'h1aEk' : draft.preferredHalo === 'haloCustomEdition' ? 'legacyHek' : draft.hekFlavor;
    if (!flavor) {
      setDetailsOpen(true);
      return;
    }
    try {
      const folder = await call<string | null>('choose_setting_path', { key: 'hekDirectory' });
      if (folder) await connect({
        ...draft,
        hekDirectory: folder,
        hekFlavor: flavor,
        hekTagsDirectory: draft.hekDirectory === folder && draft.hekFlavor === flavor ? draft.hekTagsDirectory : null,
      });
    } catch (problem) {
      setError(String(problem));
    }
  }

  async function chooseGameDataFolder(settings = draft) {
    try {
      const folder = await call<string | null>('choose_setting_path', { key: 'hekTagsDirectory' });
      if (folder) await connect({ ...settings, hekTagsDirectory: folder });
    } catch (problem) {
      setError(String(problem));
    }
  }

  return (
    <>
      <section className="gs-setup-task" aria-labelledby="gs-setup-build-title">
        <Hammer size={17} aria-hidden="true" />
        <div className="gs-setup-task-copy">
          <h3 id="gs-setup-build-title">Build a map</h3>
          <p>{ready ? 'Map tools and game data are connected.'
            : checking && !report ? 'Checking for installed map tools…'
            : hasInstalledArchive ? 'Map tools found. Make a working copy of Halo’s game data (several GB).'
            : hasMatchingTools ? 'Choose the game data folder (called tags) that matches these tools.'
            : detectedTools && wantsMcc ? 'Halo CE Mod Tools were found on this PC.'
            : wantsMcc ? 'Install Halo CE Mod Tools from Steam, or choose your existing tools.'
            : 'Use map tools and game data that match the Halo you plan to build for.'}</p>
        </div>
        <div className="analysis-actions">
          {!ready && (hasInstalledArchive ? (
            <button className="primary" disabled={busy || checking} onClick={() => void prepare(undefined, sdkTools)}>
              Prepare map tools
            </button>
          ) : hasMatchingTools ? (
            <button disabled={!native || busy || checking} onClick={() => void chooseGameDataFolder()}>
              Choose game data folder…
            </button>
          ) : detectedTools && wantsMcc ? (
            <button disabled={busy || checking} onClick={() => void connect(detectedTools)}>Use detected map tools</button>
          ) : (
            <>
              {wantsMcc && report && <ExternalBrowserLink className="button" href={steamTools}>Get Halo CE Mod Tools</ExternalBrowserLink>}
              <button disabled={!native || busy || checking} onClick={() => void chooseToolsFolder()}>
                {wantsMcc || draft.preferredHalo === 'haloCustomEdition' || draft.hekFlavor ? 'Choose map tools folder…' : 'Choose an editing kit'}
              </button>
            </>
          ))}
          {!ready && wantsMcc && hasInstalledArchive && <button disabled={busy} onClick={() => void chooseGameDataFolder(sdkTools)}>
            Use existing game data…
          </button>}
        </div>
        {message && <p className="gs-setup-task-feedback" role="status">{message}</p>}
        {error && <p className="gs-setup-task-feedback" role="alert">{error}</p>}
      </section>
      <div className="analysis-actions">
        <button aria-expanded={detailsOpen} aria-controls="gs-setup-tool-details" disabled={busy}
          onClick={() => setDetailsOpen(!detailsOpen)}>Setup details</button>
      </div>
      {detailsOpen && <section id="gs-setup-tool-details" className="gs-setup-details-panel" aria-labelledby="gs-tool-paths-title">
        <div className="gs-setup-details-heading">
          <h3 id="gs-tool-paths-title">Tool folders</h3>
          <button disabled={!native || checking || busy} onClick={() => void refresh()}>Check installations</button>
        </div>
        <div className="gs-setup-tool-paths">
          <label>
            Map tools folder
            <input aria-label="Setup Map Builder folder" disabled={busy} value={draft.hekDirectory ?? ''}
              onChange={e => setDraft({ ...draft, hekDirectory: e.target.value || null })} />
          </label>
          <button disabled={!native || busy} onClick={() => void browse('hekDirectory')}>Browse…</button>
          <label>
            Editing kit
            <select aria-label="Setup editing kit generation" disabled={busy} value={draft.hekFlavor ?? ''}
              onChange={e => setDraft({ ...draft, hekFlavor: (e.target.value || null) as Settings['hekFlavor'] })}>
              <option value="">Choose an editing kit</option>
              <option value="h1aEk">MCC · Halo CE Mod Tools</option>
              <option value="legacyHek">Custom Edition · Halo Editing Kit</option>
            </select>
          </label>
          <label>
            Game data folder (tags)
            <input aria-label="Setup Editable Halo Tags folder" disabled={busy} value={draft.hekTagsDirectory ?? ''}
              onChange={e => setDraft({ ...draft, hekTagsDirectory: e.target.value || null })} />
          </label>
          <button disabled={!native || busy} onClick={() => void browse('hekTagsDirectory')}>Browse…</button>
          <label>
            Invader tools folder
            <input aria-label="Setup Invader tools folder" disabled={busy} value={draft.invaderDirectory ?? ''}
              onChange={e => setDraft({ ...draft, invaderDirectory: e.target.value || null })} />
          </label>
          <button disabled={!native || busy} onClick={() => void browse('invaderDirectory')}>Browse…</button>
        </div>
        <div className="analysis-actions">
          <button disabled={!native || busy || !draft.hekDirectory || !draft.hekFlavor} onClick={() => void connect()}>Save tool folders</button>
          {canPrepareMcc && <>
            {draft.hekFlavor === 'h1aEk' && !!draft.hekDirectory &&
              <button disabled={busy} onClick={() => void prepare()}>Prepare installed MCC game data</button>}
            <button disabled={busy} onClick={() => void chooseSdk()}>Choose SDK archive &amp; prepare tags</button>
            <ExternalBrowserLink href={guide}>Official tools &amp; SDK install guide</ExternalBrowserLink>
          </>}
          <ExternalBrowserLink href="https://github.com/SnowyMouse/invader/releases">Invader releases</ExternalBrowserLink>
          <ExternalBrowserLink href="https://c20.reclaimers.net/h1/h1-ek/">Editing kit guide</ExternalBrowserLink>
        </div>
        {report?.kits.length === 0 && <p role="status">No editing kit found.</p>}
        {!!report?.kits.length && <details>
          <summary>File checks and diagnostics</summary>
          {report.kits.map(kit => <details key={kit.root}>
            <summary>{kit.generation.startsWith('h1aEk') ? 'MCC tools' : 'Editing kit'} · <span className="path-text">{kit.root}</span></summary>
            <p>{kit.editableTags}</p>
            {kit.sdkArchive && <p><strong>SDK archive</strong> · {kit.sdkArchive.state} <small className="path-text">{kit.sdkArchive.path}</small></p>}
            <p>{kit.sourceData}</p>
            <ul>{kit.tools.map(tool => <li key={tool.name}>
              <strong>{tool.purpose}</strong> · {tool.state}<br />
              <small className="path-text">{tool.path ?? 'File missing'}</small>
            </li>)}</ul>
            <details><summary>File identities</summary><pre>{JSON.stringify(kit, null, 2)}</pre></details>
          </details>)}
        </details>}
      </section>}
    </>
  );
}
