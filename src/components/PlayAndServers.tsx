import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, RefreshCw, Play, Search, ShieldCheck } from 'lucide-react';
import { call, native } from '../api';
import type { ImportReport, Project, RuntimeId } from '../types';
import type { CommunityJoinAssessment, CommunityListingView, CommunityServer } from '../runtimeWorkbench';
import { canHandoff, listingExpired, runtimeNames } from '../runtimeWorkbench';
import { useMapState } from '../mapSession';
import { Notice, Pill } from './ui';
import OwnedContentProbe from './OwnedContentProbe';
import InvitationJoin from './InvitationJoin';
import ExternalBrowserLink from './ExternalBrowserLink';
import CommunityMapSetup from './CommunityMapSetup';
import { matchesLobbyFilter, type LobbyFilter } from '../lobbyFilters';
import {campaignLinks, installSharedSet, sharedInstallOrder, type SharedMapChoice} from '../sharedMaps';
import '../runtimeWorkbench.css';

interface SharedMapDestination {
  mccFolder?: string | null;
  registrationId: string;
  executableSha256: string;
  dataRoot: string;
}

export default function PlayAndServers({
  project,
  runtime,
  onRuntime,
  onSetup,
  onSettings,
  onHost,
  onFriends,
  onBrowseMaps,
  onShare,
  onOpenGame,
  opening,
  networkVersion,
}: {
  project: Project | null;
  runtime: RuntimeId;
  onRuntime: (id: RuntimeId) => void;
  onSetup: () => void;
  onSettings: () => void;
  onHost: () => void;
  onFriends: () => void;
  onBrowseMaps: () => void;
  onShare: () => void;
  onOpenGame?: () => void;
  opening: boolean;
  networkVersion?: number;
}) {
  const [choices, setChoices] = useState<SharedMapChoice[]>([]);
  const [firstId, setFirstId] = useState('');
  const [additional, setAdditional] = useState<string[]>([]);
  const [progress, setProgress] = useState('');
  const [rejected, setRejected] = useState<string[]>([]);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const sharedMap = choices.find(map => map.id === firstId);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState<{ runtime: RuntimeId; message: string; path?:string } | null>(null);
  const [shareError, setShareError] = useState('');
  const [destinationCheck, setDestinationCheck] = useState<{
    key: string; destination: SharedMapDestination | null; reason?: string;
  } | null>(null);
  const [checkRevision, setCheckRevision] = useState(0);
  const nativeMultiplayer = runtime === 'openCe' || runtime === 'chupathingyCe';
  const campaign = sharedMap?.campaign;
  const mccCampaign = campaign && sharedMap?.version === 13;
  const chapters = campaign ? choices.filter(map => map.campaign && map.version === sharedMap.version && map.id !== firstId) : [];
  const [orderedMode,setOrdered] = useState(false);
  const [campaignTitle,setCampaignTitle] = useState('');
  const ordered = Boolean(orderedMode && mccCampaign && additional.length);
  const orderedChapters = ordered && sharedMap ? [sharedMap,...additional.flatMap(id=>chapters.filter(m=>m.id===id))] : [];
  const links = campaignLinks(sharedMap ? [sharedMap,...chapters.filter(m=>additional.includes(m.id))] : [],choices);
  const incomplete = links.additions.length>0 || links.issues.length>0;
  function moveChapter(index:number, delta:number) {
    const ids=orderedChapters.map(m=>m.id);
    const next=index+delta;
    if(next<0||next>=ids.length)return;
    [ids[index],ids[next]]=[ids[next],ids[index]];
    setFirstId(ids[0]);setAdditional(ids.slice(1));
    setShareStatus(null);setShareError('');
  }
  const shareRuntime = campaign ? 'openCe' : runtime;
  const canInstall = campaign || nativeMultiplayer;
  const sharedId = sharedMap?.id;
  const sharedSha256 = sharedMap?.sha256;
  const checkKey = JSON.stringify([sharedId, sharedSha256, shareRuntime, checkRevision, ordered]);
  const check = destinationCheck?.key === checkKey ? destinationCheck : null;
  const destination = check?.destination;

  useEffect(() => {
    const refresh = () => setCheckRevision(revision => revision + 1);
    window.addEventListener('guilty-spark-runtime-connections-changed', refresh);
    return () => window.removeEventListener('guilty-spark-runtime-connections-changed', refresh);
  }, []);

  useEffect(() => {
    if (!native || !canInstall || !sharedId || !sharedSha256) return;
    let current = true;
    void call<SharedMapDestination>('check_shared_multiplayer_map', {
      projectId: sharedId, expectedSha256: sharedSha256, runtimeId: shareRuntime, ordered,
    }).then(destination => {
      if (current) setDestinationCheck({key: checkKey, destination});
    }).catch(reason => {
      if (current) setDestinationCheck({key: checkKey, destination: null, reason: String(reason)});
    });
    return () => { current = false; };
  }, [checkKey, canInstall, shareRuntime, sharedId, sharedSha256, ordered]);

  function chooseStart(id: string, maps: SharedMapChoice[], includeAll?:boolean) {
    const start = maps.find(m => m.id === id);
    setFirstId(id);
    setAdditional(maps.filter(m => m.id !== id && start?.campaign && m.campaign && m.version === start.version &&
      (includeAll || (includeAll === undefined && additional.length && (additional.includes(m.id) || m.id === firstId)))).map(m => m.id));
    setShareError('');
    setShareStatus(null);
    setCheckRevision(r => r + 1);
  }

  async function openSharedMap(source: 'files' | 'open' | 'library' | 'builds') {
    setShareBusy(true);
    setShareError('');
    setShareStatus(null);
    try {
      const failures: string[] = [];
      let ids: string[] | undefined;
      let title: string | undefined;
      if (source === 'files') {
        const report = await call<ImportReport>('import_dialog', { includeReport: true, libraryOnly: true });
        failures.push(...report.failures.map(f => f.message));
        ids = report.libraryProjectIds ?? [];
        title = report.campaignTitle;
        if (!ids.length && !failures.length) return;
      } else if (source === 'open') {
        if (!project) return;
        ids = [project.id];
      }
      const {maps, errors, title:storedTitle} = await call<{maps: SharedMapChoice[]; errors: string[]; title?:string}>('shared_map_choices',{ids,builds:source==='builds'});
      setRejected([...failures, ...errors]);
      if(title && (errors.length || maps.length!==ids?.length)) throw Error('Some campaign chapters are unavailable. Reopen the original ZIP.');
      title ??= storedTitle;
      setOrdered(!!title);setCampaignTitle(title??'');
      setChoices(maps);
      const first = title ? maps[0] : maps.find(m => m.id === project?.id) ?? maps[0];
      chooseStart(first?.id ?? '', maps, (!!title || source === 'files') && maps.every(m => m.campaign && m.version === first.version));
      if (!maps.length) setShareError('No compatible maps found. Choose a compiled map or mod ZIP.');
    } catch (reason) {
      setChoices([]);
      setRejected([]);
      setShareError(String(reason));
    } finally {
      setShareBusy(false);
    }
  }

  async function shareCampaign(){
    if (!ordered || shareBusy || incomplete) return;
    setShareBusy(true);setShareError('');setShareStatus(null);
    setProgress('Packing and verifying '+orderedChapters.length+' chapters…');
    try {
      const path=await call<string>('storage_share_campaign',{
        title:campaignTitle, chapters:orderedChapters.map(m=>[m.id,m.sha256]),
      });
      setShareStatus({runtime:shareRuntime,message:'Campaign ZIP ready',path});
    } catch (reason) {
      setShareError(String(reason));
    } finally {
      setShareBusy(false);setProgress('');
    }
  }

  async function prepareSharedMap(launch: boolean) {
    if (shareBusy || (ordered && incomplete) || !canInstall || !sharedMap || !destination) return;
    setShareBusy(true);
    setShareError('');
    setShareStatus(null);
    stop.current = false;
    try {
      const maps = sharedInstallOrder(sharedMap, chapters.filter(m => additional.includes(m.id)));
      if (ordered) {
        setProgress('Checking and installing '+orderedChapters.length+' missions…');
        const folder=await call<string>('install_ordered_campaign',{
          title:campaignTitle, chapters:orderedChapters.map(m=>[m.id,m.sha256]), expectedDestination:destination,
        });
        setShareStatus({runtime:shareRuntime,message:'Campaign installed in '+folder+'. Choose MCC Singleplayer → '+campaignTitle.trim()+' → '+sharedMap.name+' in Forerunner.'});
        return;
      }
      const request = (m:SharedMapChoice) => ({projectId:m.id,expectedSha256:m.sha256,runtimeId:shareRuntime});
      await installSharedSet(maps, launch, async map => {
        if (maps.length === 1) return; // Already reviewed in the destination panel.
        const other = await call<SharedMapDestination>('check_shared_multiplayer_map',request(map));
        if (other.registrationId !== destination.registrationId || other.dataRoot !== destination.dataRoot ||
            other.executableSha256 !== destination.executableSha256 || other.mccFolder !== destination.mccFolder) {
          throw Error('The game or install folder changed. Check the selection again.');
        }
      }, async (map, start) => {
        await call('install_shared_multiplayer_map', {...request(map),launch:start,expectedDestination:destination});
      }, setProgress, () => stop.current);
      const ready = maps.length > 1 ? maps.length+' chapters ready. ' : '';
      setShareStatus({
        runtime: shareRuntime,
        message: ready + (mccCampaign
          ? (launch ? 'Forerunner opened. ' : 'Campaign installed. ')+'Choose MCC Singleplayer → '+sharedMap.name+' in Forerunner.'
          : campaign
          ? launch ? 'Forerunner opened. Select a player if prompted to start '+sharedMap.name+'.'
                   : 'Installed '+sharedMap.name+'. Choose Install & play to start it in Forerunner.'
          : launch
          ? 'Opened the game. Choose '+sharedMap.name+' in Multiplayer.'
          : sharedMap.name+' is ready. Use your friend’s game invitation below.'),
      });
    } catch (reason) {
      setShareError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setProgress('');
      setShareBusy(false);
    }
  }
  const defaultProvider = nativeMultiplayer ? 'community' : runtime === 'mccSteam' ? 'mcc' : 'private';
  const [savedProvider, setProvider] = useMapState<'community' | 'mcc' | 'private'>(
    project?.id ?? 'global',
    'servers.provider',
    defaultProvider,
  );
  const previousRuntime = useRef(runtime);
  const provider = previousRuntime.current === runtime && savedProvider === 'private' ? savedProvider : defaultProvider;
  const [filter, setFilter] = useMapState(project?.id ?? 'global', 'servers.filter', '');
  const [players,setPlayers]=useMapState(project?.id??'global','servers.players','space');
  const [sort,setSort]=useMapState(project?.id??'global','servers.sort','players');
  useEffect(() => {
    if (previousRuntime.current === runtime) return;
    previousRuntime.current = runtime;
    setProvider(defaultProvider);
    setSelected(null);
  }, [runtime, defaultProvider, setProvider]);
  const [matchRuntime, setMatchRuntime] = useMapState(project?.id ?? 'global', 'servers.matchRuntime', true);
  const [lobbyFilter, setLobbyFilter] = useMapState<LobbyFilter>(
    project?.id ?? 'global',
    'servers.lobbyFilter',
    'all',
  );
  const [view, setView] = useState<CommunityListingView | null>(null),
    [selected, setSelected] = useState<CommunityServer | null>(null);
  const [assessment, setAssessment] = useState<CommunityJoinAssessment | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [listingBusy, setListingBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false),
    [time, setTime] = useState(Date.now());
  const generation = useRef(0);
  const listingGeneration = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++listingGeneration.current;
    generation.current++;
    setListingBusy(true);
    setError('');
    setAssessment(null);
    setConfirmed(false);
    try {
      const next = await call<CommunityListingView>('community_listing', { refresh: true });
      if (listingGeneration.current === request) {
        setView(next);
        setSelected((previous) =>
          previous ? (next.listing?.servers.find((server) => server.id === previous.id) ?? null) : null,
        );
      }
    } catch (e) {
      if (listingGeneration.current === request) setError(String(e));
    } finally {
      if (listingGeneration.current === request) setListingBusy(false);
    }
  }, []);
  useEffect(() => {
    if (native && provider === 'community' && !view) void refresh();
  }, [runtime, provider, refresh]);
  useEffect(()=>{
    if(!native||provider!=='community'||!view?.fetching||listingBusy)return;
    let stopped=false;const request=listingGeneration.current;
    // Another map window can own the bounded HTTPS refresh. Read its shared
    // result without starting a second provider request or waiting for the TTL.
    const timer=setTimeout(()=>void call<CommunityListingView>('community_listing',{refresh:false}).then(next=>{
      if(stopped||request!==listingGeneration.current)return;
      setView(next);setSelected(previous=>previous?(next.listing?.servers.find(server=>server.id===previous.id)??null):null);
    }).catch(e=>{if(!stopped&&request===listingGeneration.current)setError(String(e));}),500);
    return()=>{stopped=true;clearTimeout(timer);};
  },[runtime,provider,view,listingBusy]);
  useEffect(() => {
    setAssessment(null);
    setConfirmed(false);
    setMessage('');
    setError('');
    generation.current++;
    setBusy(false);
  }, [runtime, selected?.id]);
  useEffect(
    () => () => {
      generation.current++;
      listingGeneration.current++;
    },
    [],
  );
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const rows = useMemo(
    () =>
      (view?.listing?.servers ?? [])
        .filter((server) => matchesLobbyFilter(server, lobbyFilter))
        .filter(server => !matchRuntime || networkVersion === undefined || server.legacyNetworkVersion === networkVersion)
        .filter(server=>players==='all'||players==='playing'&&server.players>0||players==='space'&&server.open&&!server.locked&&server.players<server.advertisedCapacity||players==='empty'&&server.players===0)
        .filter((server) =>
          `${server.name} ${server.map.displayName} ${server.provider} ${server.protocol} ${server.gameType}`
            .toLowerCase()
            .includes(filter.toLowerCase()),
        )
        .sort((a,b)=>sort==='map'?a.map.displayName.localeCompare(b.map.displayName):sort==='name'?a.name.localeCompare(b.name):b.players-a.players)
        .slice(0, 512),
    [view, filter, lobbyFilter, players, sort, matchRuntime, networkVersion],
  );
  const stale = listingExpired(view, time),
    retry = Math.max(0, Math.ceil((view?.refreshAfterUnix ?? 0) - time / 1000));
  async function preflight() {
    if (!selected || stale) return;
    const request = ++generation.current;
    setBusy(true);
    setError('');
    setAssessment(null);
    setConfirmed(false);
    try {
      const next = await call<CommunityJoinAssessment>('community_join_preflight', {
        serverId: selected.id,
        runtimeId: runtime,
      });
      if (request === generation.current) setAssessment(next);
    } catch (e) {
      if (request === generation.current) setError(String(e));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  async function join() {
    if (!selected || !confirmed || !canHandoff(assessment, view, time)) return;
    const request = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const result = await call<{ processId: number; status: string; detail: string }>('community_join', {
        serverId: selected.id,
        runtimeId: runtime,
        preflightId: assessment!.preflightId,
        confirmed,
      });
      if (request === generation.current) {
        setMessage(`PID ${result.processId} · ${result.status}. ${result.detail}`);
        setConfirmed(false);
      }
    } catch (e) {
      if (request === generation.current) setError(String(e));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  if(runtime==='arenaEvolved')return <section className="analysis-card" aria-label="Arena Evolved online">
    <div className="section-heading"><h2>Arena Evolved</h2><button onClick={onSetup}>Connect runtime</button></div>
    <p>Use Arena Evolved’s own server browser or LAN menu to join. Its master list is separate from the Chupathingy Delta List.</p>
    <div className="button-row"><button onClick={onHost}>Host &amp; map setup</button><ExternalBrowserLink href="https://github.com/PeterRichardsonGolf/Halo-CE-Arena-Evolved/releases/tag/v0.7.7-beta">Release &amp; compatibility guide</ExternalBrowserLink></div>
    <p className="subtle">0.7.7-beta declares network 41; compatible maps, modes and packs still matter. MCC map support is not crossplay with the MCC executable. Joining during map downloads has a documented intermittent failure.</p>
    <p className="subtle">Spark has not verified an installed Arena executable or gameplay. Automatic launch, server control, bot commands and stats integration remain unavailable.</p>
  </section>;
  return (
    <div className="play-servers-workspace">
      <div className="online-session-main">
        <div className="tabs workspace-tabs" aria-label="Game session providers">
          {nativeMultiplayer&&<button
            aria-pressed={provider === 'community'} className={provider === 'community' ? 'selected' : ''}
            onClick={() => setProvider('community')}
          >
            <Globe2 size={14} />
            Community servers
          </button>}
          {runtime==='mccSteam'&&<button aria-pressed={provider === 'mcc'} className={provider === 'mcc' ? 'selected' : ''} onClick={() => setProvider('mcc')}>
            MCC sessions
          </button>}
          <button aria-pressed={provider === 'private'} className={provider === 'private' ? 'selected' : ''} onClick={() => setProvider('private')}>
            Private / LAN
          </button>
        </div>
        {error && (
          <Notice>
            {error} <button onClick={onSetup}>Open runtime setup</button>
          </Notice>
        )}
        {message && <Notice tone="info">{message}</Notice>}
        {provider === 'community' && (
          <>
            <section className="analysis-card community-server-browser" aria-label="Community server browser">
              <div className="section-heading">
                <div>
                  <h2>Open games</h2>
                  <div className="halo-network-status" role="status" data-ready={!stale&&!listingBusy&&!view?.fetching}>
                    {listingBusy || view?.fetching ? 'Connecting to Delta List…' : stale ? 'Delta List unavailable or expired' : 'Live advertisements · Delta List'}
                  </div>
                </div>
                <div className="online-list-actions">
                  <button disabled={!native || busy || listingBusy || retry > 0} onClick={() => void refresh()}>
                    <RefreshCw size={14} />
                    {listingBusy ? 'Reading provider…' : retry > 0 ? `Refresh in ${retry}s` : 'Refresh games'}
                  </button>
                  {onOpenGame && <button disabled={opening} onClick={onOpenGame}><Play size={14}/> Open game</button>}
                </div>
              </div>
              {view?.error && <Notice>{view.error}</Notice>}
              <div className="online-game-filters">
                <label className="server-filter">
                  <Search size={14} />
                  <input
                    aria-label="Filter live games"
                    type="search"
                    value={filter}
                    maxLength={120}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Search server, map or protocol"
                  />
                </label>
                <div className="compact-server-filters">
                  <label>Players<select aria-label="Filter games by players" value={players} onChange={event=>setPlayers(event.target.value)}><option value="all">All players</option><option value="playing">Has players</option><option value="space">Open slots</option><option value="empty">Empty</option></select></label>
                  <label>Sort<select aria-label="Sort games" value={sort} onChange={event=>setSort(event.target.value)}><option value="players">Most players</option><option value="map">Map</option><option value="name">Name</option></select></label>
                </div>
                {networkVersion !== undefined && (
                  <label className="online-runtime-filter">
                    <input type="checkbox" checked={matchRuntime} onChange={event=>setMatchRuntime(event.target.checked)}/>
                    Match runtime version
                  </label>
                )}
                <label className="online-protocol-filter">
                  Protocol
                  <select
                    aria-label="Lobby provider filter"
                    value={lobbyFilter}
                    onChange={(e) => setLobbyFilter(e.target.value as LobbyFilter)}
                  >
                    <option value="all">All protocols</option>
                    <option value="opence">OpenCE / legacy protocol</option>
                    <option value="chupathingy">Chupathingy / Delta protocol</option>
                    <option value="web">Advertised web/browser hosts</option>
                    <option value="unknown">Unknown platform / protocol</option>
                  </select>
                </label>
              </div>
              {view?.listing && <p className="subtle">{rows.length} {rows.length === 1 ? 'game' : 'games'} shown · {runtimeNames[runtime]}{matchRuntime && networkVersion !== undefined ? ' · Network ' + networkVersion : ''}</p>}
              <div className="server-browser-layout">
                <div className="community-server-rows" role="list" aria-label="Advertised games">
                  {rows.map((server) => (
                    <button
                      key={server.id}
                      role="listitem"
                      aria-pressed={selected?.id === server.id}
                      className={selected?.id === server.id ? 'selected' : ''}
                      onClick={() => setSelected(server)}
                    >
                      <strong>{server.name || 'Unnamed game'}</strong>
                      <span>
                        {server.map.displayName} · {server.gameType || 'Unknown game type'}
                      </span>
                      <span>
                        {server.players}/{server.advertisedCapacity} advertised · {server.protocol} / legacy{' '}
                        {server.legacyNetworkVersion}
                      </span>
                      <small>
                        {server.locked ? 'Password required in game' : server.players >= server.advertisedCapacity ? 'Full' : server.open ? 'Open' : 'Closed'} ·{' '}
                        {server.inProgress ? 'In progress' : 'Lobby'} · {server.region ?? 'Region unknown'}
                      </small>
                    </button>
                  ))}
                  {!listingBusy && !view?.fetching && rows.length === 0 && (
                    <p>{stale ? 'Refresh to check for games.' : 'No games match these filters. Try showing more games or refresh.'}</p>
                  )}
                </div>
                <section className="community-join-details" aria-label="Selected game requirements">
                  {selected ? (
                    <>
                      <h3>{selected.name || 'Unnamed game'}</h3>
                      <p>
                        {selected.provider} · {selected.protocol} · {selected.hosting}
                      </p>
                      <dl>
                        <dt>Required content family</dt>
                        <dd>
                          {selected.map.family} / {selected.map.pack ?? 'No map pack advertised'} /{' '}
                          {selected.map.name}
                        </dd>
                        <dt>Build / platform</dt>
                        <dd>
                          {selected.build ?? 'Not advertised'} / {selected.platform ?? 'Unknown'}
                        </dd>
                        <dt>Map/mod hash</dt>
                        <dd>Not supplied by this provider; the game must verify content before connection.</dd>
                        <dt>Capacity</dt>
                        <dd>
                          {selected.advertisedCapacity} advertised slots; performance not measured by Spark.
                        </dd>
                      </dl>
                      <p className="subtle">
                        {selected.providerVerified
                          ? 'Provider reports verification. This is separate from Spark game acceptance.'
                          : 'Provider does not claim this listing is verified.'}
                      </p>
                      <div className="button-row">
                        <button
                          disabled={!native || busy || listingBusy || stale}
                          onClick={() => void preflight()}
                        >
                          <ShieldCheck size={14} />
                          Check installed runtime &amp; map
                        </button>
                        <button onClick={onSetup}>Set up {runtimeNames[runtime]}</button>
                      </div>
                      {assessment && (
                        <div aria-live="polite">
                          <h4>
                            {assessment.readiness === 'blocked'
                              ? 'Requirements need attention'
                              : 'Ready for the game’s compatibility check'}
                          </h4>
                          {assessment.issues.map((issue) => (
                            <p key={issue.code}>
                              <strong>{issue.summary}</strong>
                              <br />
                              <small>{issue.setupRoute}</small>
                            </p>
                          ))}
                          <CommunityMapSetup key={runtime+selected.id} server={selected} runtime={runtime} assessment={assessment} onReady={()=>void preflight()}/>
                          {assessment.limitations.map((limit) => (
                            <p className="subtle" key={limit}>
                              {limit}
                            </p>
                          ))}
                          <p>
                            Inspected executable SHA-256: <code>{assessment.executableSha256}</code>
                            {assessment.dataRoot&&<><br/>Content folder: <code>{assessment.dataRoot}</code></>}
                          </p>
                          <p>Connection: {assessment.connectionOutcome}</p>
                        </div>
                      )}
                      {canHandoff(assessment, view, time) && (
                        <>
                          <label className="toggle-setting">
                            <input
                              type="checkbox"
                              checked={confirmed}
                              onChange={(e) => setConfirmed(e.target.checked)}
                            />
                            Open this invitation using the inspected {runtimeNames[runtime]} installation.
                          </label>
                          <button disabled={busy || !confirmed} onClick={() => void join()}>
                            <Play size={14} />
                            Hand invitation to game
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <p>Select a game to inspect its runtime, content and privacy requirements.</p>
                  )}
                </section>
              </div>
              {(view?.listing?.rejectedRows ?? 0) > 0 && (
                <Notice>
                  {view!.listing!.rejectedRows} malformed or unsupported advertisements were rejected.
                </Notice>
              )}
              <p className="subtle">The game checks map and network compatibility when you join.</p>
            </section>
          </>
        )}
        {provider === 'mcc' && (
          <section className="analysis-card">
            <h2>MCC sessions</h2>
            <p>Find open games, join friends or host in MCC’s own menus. For custom maps, use the Mods and Limited Services launch option.</p>
            <div className="button-row">
              {onOpenGame ? <button disabled={opening} onClick={onOpenGame}><Play size={14}/> Open MCC launch workflow</button>
                : <button onClick={onSetup}>Connect MCC</button>}
              <button onClick={onHost}>Hosting &amp; mod package checks</button>
              <button onClick={onFriends}>Compare game content with a friend</button>
            </div>
          </section>
        )}
        {provider === 'private' && (
          <section className="analysis-card">
            <h2>Private games and LAN / VPN</h2>
            <p>Join through the game’s LAN or System Link menu. Everyone needs the same map and mod files.</p>
            <div className="button-row">
              {onOpenGame ? <button disabled={opening} onClick={onOpenGame}><Play size={14}/> Open game</button>
                : <button onClick={onSetup}>Connect runtime</button>}
              <button onClick={onHost}>Private hosting workflow</button>
              <button onClick={onFriends}>Peer content preflight</button>
            </div>
          </section>
        )}
      </div>
      <aside className="online-session-tools" aria-label="Invitations and map tools">
        <div className="button-row"><button onClick={onBrowseMaps}>Browse community maps</button>{project && <button onClick={onShare}>Share this project’s build</button>}</div>
        <details className="compact-invitation">
          <summary>Shared map</summary>
          <p>Choose Campaign builds for saved, compiled missions and their linked maps. Library campaigns uses imported originals.</p>
          <div className="button-row">
            <button disabled={!native || shareBusy} onClick={() => void openSharedMap('files')}>Open shared mod</button>
            {project?.source && <button disabled={!native || shareBusy} onClick={() => void openSharedMap('open')}>Use open map</button>}
            <button disabled={!native || shareBusy} onClick={() => void openSharedMap('library')}>Library campaigns</button>
            <button disabled={!native || shareBusy} onClick={()=>void openSharedMap('builds')}>Campaign builds</button>
            <button onClick={onSetup}>Connect a runtime</button>
          </div>
          {rejected.length > 0 && <Notice>{rejected.length} skipped. {rejected.join(' ')}</Notice>}
          {choices.length > 1 && <label>Start with
            <select disabled={shareBusy} value={firstId} onChange={e => chooseStart(e.target.value, choices)}>
              {choices.map(m => <option key={m.id} value={m.id}>{m.name}{m.destinations?' · Build':''} · {m.version===13?'MCC':m.version===609?'CE':'Xbox'} · {m.sha256.slice(0,8)}</option>)}
            </select>
          </label>}
          {chapters.length > 0 && <fieldset className="shared-chapters" disabled={shareBusy}>
            <legend>Also install</legend>
            {chapters.map(m => <label key={m.id}>
              <input type="checkbox" checked={additional.includes(m.id)} onChange={e => {
                setAdditional(e.target.checked ? [...additional,m.id] : additional.filter(id => id !== m.id));
                setShareError(''); setShareStatus(null);
              }}/>
              {m.name} <small>{m.destinations?'Build · ':''}{m.sha256.slice(0,8)}</small>
            </label>)}
          </fieldset>}
          {links.additions.length>0 && <button disabled={shareBusy} onClick={()=>{
            setAdditional([...additional,...links.additions.map(m=>m.id)]);
            setShareStatus(null);setShareError('');
          }}>Include linked maps · {links.additions.map(m=>m.name).join(', ')}</button>}
          {links.issues.map(issue=><Notice key={issue}>{issue}</Notice>)}
          {mccCampaign && additional.length>0 && <>
            <label><span><input type="checkbox" disabled={shareBusy} checked={ordered} onChange={e=>{
              setOrdered(e.target.checked);setShareError('');setShareStatus(null);
            }}/> Install as one ordered campaign</span></label>
            {ordered && <fieldset className="shared-chapters" disabled={shareBusy}>
              <legend>Mission order</legend>
              <label>Campaign name<input value={campaignTitle} maxLength={22} placeholder="Night shift"
                onChange={e=>{setCampaignTitle(e.target.value);setShareError('');setShareStatus(null);}}/></label>
              {orderedChapters.map((chapter,i)=><div key={chapter.id} className="button-row">
                <span style={{flex:1,overflowWrap:'anywhere'}}>{i+1}. {chapter.name}</span>
                <button disabled={i===0} aria-label={'Move '+chapter.name+' earlier'} onClick={()=>moveChapter(i,-1)}>↑</button>
                <button disabled={i===orderedChapters.length-1} aria-label={'Move '+chapter.name+' later'} onClick={()=>moveChapter(i,1)}>↓</button>
              </div>)}
              <small>Leave Next map blank in Finish mission to follow this order. Scripted destinations take priority. Use the same name and order on each PC.</small>
            </fieldset>}
          </>}
          {ordered && <button disabled={shareBusy || incomplete || !campaignTitle.trim()} onClick={()=>void shareCampaign()}>Create campaign ZIP</button>}
          {progress && <div className="button-row"><span role="status">{progress}</span>
            {!ordered && additional.length > 0 && <button onClick={() => {stop.current=true;setProgress('Stopping after the current map…');}}>Stop after current map</button>}
          </div>}
          {sharedMap && <div className="button-row">
            {choices.length===1 && <strong>{sharedMap.name}</strong>}
            {campaign ? <span>{mccCampaign?'MCC campaign':'CE campaign'} · Forerunner</span> : <label>Play with <select aria-label="Shared map runtime" value={runtime} disabled={shareBusy}
              onChange={event => {
                setShareError('');
                setShareStatus(null);
                onRuntime(event.target.value as RuntimeId);
              }}>
              {!nativeMultiplayer && <option value={runtime}>Select a native client</option>}
              <option value="openCe">OpenCE / Forerunner</option>
              <option value="chupathingyCe">ChupathingyCE</option>
            </select></label>}
            <button disabled={!destination || shareBusy || (ordered && (incomplete || !campaignTitle.trim()))} onClick={() => void prepareSharedMap(false)}>{ordered ? "Install ordered campaign" : campaign ? additional.length ? 'Install '+(additional.length+1)+' chapters' : 'Install campaign' : 'Set up for invitation'}</button>
            {!ordered && <button disabled={!destination || shareBusy} onClick={() => void prepareSharedMap(true)}>{mccCampaign ? 'Install & open Forerunner' : campaign ? 'Install & play' : 'Set up & open game'}</button>}
          </div>}
          {campaign && destination && <small>Install in <code style={{overflowWrap:'anywhere'}}>{destination.dataRoot}/{destination.mccFolder??'maps_ce'}</code>. Existing maps are preserved.</small>}
          {native && sharedMap && canInstall && (
            check?.reason ? <Notice>{check.reason} <button disabled={shareBusy} onClick={() => setCheckRevision(revision => revision + 1)}>Check again</button></Notice>
              : !check && <p role="status">Checking the selected game…</p>
          )}
          {sharedMap?.archived && (
            <SharedMapCredits key={sharedMap.id + sharedMap.sha256}
              projectId={sharedMap.id} sha256={sharedMap.sha256} />
          )}
          {shareStatus?.runtime === shareRuntime && <Notice tone="info">{shareStatus.message}
            {shareStatus.path && <><code style={{overflowWrap:'anywhere'}}>{shareStatus.path}</code>
              <button onClick={()=>void call('storage_open_mod_location',{runtimeId:'openCe'}).catch(e=>setShareError(String(e)))}>Open export folder</button>
              <small>Send this ZIP to your group. In Shared map, choose Open shared mod to restore the order.</small></>}
          </Notice>}
          {shareError && <Notice>{shareError}</Notice>}
        </details>
        <details className="compact-invitation"><summary>Join by invitation</summary><InvitationJoin
          mapId={project?.id ?? 'global'}
          runtime={runtime}
          onRuntime={onRuntime}
          onSetup={onSetup}
        /></details>
        {(provider === 'mcc' || provider === 'community') && (
          <details className="compact-invitation">
            <summary>Check installed game files</summary>
            <OwnedContentProbe onSettings={onSettings}/>
          </details>
        )}
      </aside>
    </div>
  );
}

function SharedMapCredits({ projectId, sha256 }: { projectId: string; sha256: string }) {
  const [open, setOpen] = useState(false);
  const [credits, setCredits] = useState<string | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open || credits !== undefined || error) return;
    let active = true;
    void call<string | null>('storage_read_package_credits', { projectId, expectedSha256: sha256 })
      .then((text) => { if (active) setCredits(text); })
      .catch((reason) => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [open, credits, error, projectId, sha256]);
  return (
    <div className="shared-map-credits">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide package credits' : 'View package credits'}
      </button>
      {open && (error ? <Notice tone="error">{error}</Notice> : credits ? (
        <div>
          <small>Credits from the preserved ZIP. Permissions are reported by the sender.</small>
          <pre>{credits}</pre>
        </div>
      ) : (
        <p role="status">{credits === null ? 'No matching Spark credits in the preserved ZIP.' : 'Reading package credits…'}</p>
      ))}
    </div>
  );
}
