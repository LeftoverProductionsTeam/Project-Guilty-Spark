import { useEffect, useRef, useState } from 'react';
import { call } from '../api';
import type { RuntimeId, OpenProject, ImportReport } from '../types';
import type { CommunityJoinAssessment, CommunityServer } from '../runtimeWorkbench';
import { MAP_CATALOG } from '../mapCatalog';
import MapDownload from './MapDownload';
import { Notice } from './ui';
/** Set up the map and resources for the selected game. */
export default function CommunityMapSetup({
  server,
  runtime,
  assessment,
  onReady,
}: {
  server: CommunityServer;
  runtime: RuntimeId;
  assessment: CommunityJoinAssessment;
  onReady: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [downloading, setDownloading] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const missingMap = assessment.issues.some((issue) => issue.code === 'missingMap');
  const missingBanks = assessment.issues.some((issue) => issue.code === 'missingMapResources');
  const ce = server.map.family === 'customEdition';
  const version = ce ? 609 : server.map.family === 'xbox' ? 5 : null;
  const canInstall = !!assessment.dataRoot && !!assessment.executableSha256;
  const match = MAP_CATALOG.find(
    (item) =>
      item.edition === 'halo-ce' &&
      item.title.toLowerCase().replaceAll(' ', '_') === server.map.name.toLowerCase(),
  );
  async function resources() {
    if (!assessment.dataRoot) return;
    setBusy(true);
    setError('');
    try {
      await call('prepare_runtime_ce_resources', {
        registrationId: assessment.registrationId,
        expectedDataRoot: assessment.dataRoot,
      });
      if (mounted.current) {
        setMessage('CE resources verified. Rechecking this game…');
        onReady();
      }
    } catch (e) {
      if (mounted.current) setError(String(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function setupImportedMap(opened: OpenProject[]) {
    if (!mounted.current) return;
    const matches = opened.filter(({ inspection }) =>
      inspection
      && inspection.header.version === version
      && inspection.header.scenarioType === 1
      && inspection.header.name.toLowerCase() === server.map.name.toLowerCase(),
    );
    const candidates = [...new Map(matches.map(({ project }) => [project.id, project])).values()];
    if (candidates.length !== 1) {
      throw Error(candidates.length
        ? 'Several matching maps were imported. Choose just the intended map for this game.'
        : 'No multiplayer map matched the advertised name and edition. Imported files are in your library.');
    }
    await call('install_downloaded_community_map', {
      serverId: server.id,
      runtimeId: runtime,
      projectId: candidates[0].id,
      expectedRegistrationId: assessment.registrationId,
      expectedDataRoot: assessment.dataRoot,
      expectedExecutableSha256: assessment.executableSha256,
    });
    if (mounted.current) {
      setMessage('Matching native map set up. The game still checks the server’s map version.');
      onReady();
    }
  }
  async function useLocalFile() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const report = await call<ImportReport>('import_dialog', { includeReport: true });
      if (!mounted.current) return;
      if (!report.projects.length) {
        if (report.libraryProjectIds?.length) throw Error('These maps are in your library. Choose one map or ZIP to set up this game.');
        if (report.failures.length) throw Error(report.failures[0].message);
        return;
      }
      await setupImportedMap(report.projects);
    } catch (reason) {
      if (mounted.current) setError(String(reason));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (!missingMap && !missingBanks) return null;
  return (
    <section className="community-map-setup" aria-label="Set up selected game content">
      {missingBanks && ce && (
        <button disabled={busy || downloading || !assessment.dataRoot} onClick={() => void resources()}>
          Find and set up CE resource banks
        </button>
      )}
      {missingMap && !server.map.pack && version !== null && (
        <details>
          <summary>Set up {server.map.displayName}</summary>
          <p className="subtle">
            Choose a local map or ZIP, or use the author’s direct link. Spark checks the advertised name and edition.
            The game confirms the exact server version when you join.
          </p>
          <button disabled={busy || downloading || !canInstall} onClick={() => void useLocalFile()}>Choose local file &amp; set up</button>
          <MapDownload
            key={JSON.stringify([runtime, server.id, assessment.registrationId, assessment.dataRoot, assessment.executableSha256])}
            contextKey={'community.' + server.id}
            compact
            downloadLabel="Download, verify & set up"
            busy={busy || !canInstall}
            onActiveChange={setDownloading}
            onDownloaded={setupImportedMap}
            selection={match?.directDownload ? { url: match.directDownload, label: match.title } : null}
          />
        </details>
      )}
      {message && <Notice tone="info">{message}</Notice>}
      {error && <Notice>{error}</Notice>}
    </section>
  );
}
