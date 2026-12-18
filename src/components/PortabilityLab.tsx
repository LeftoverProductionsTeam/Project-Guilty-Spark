import { useEffect, useRef, useState } from 'react';
import { call, native } from '../api';
import { useMapState } from '../mapSession';
import type { Project, RuntimeId } from '../types';
import type {
  NativePreservation,
  PortabilityDiff,
  PortabilityProfile,
  PortabilityReport,
} from '../portability';
import { Notice } from './ui';

const buildRuntime: Partial<Record<string,RuntimeId>> = {
  'halo1-mcc-steam':'mccSteam',
  'halo1-custom-edition':'haloCustomEdition',
  'halo1-chupathingy-ce':'chupathingyCe',
};

export default function PortabilityLab({
  project,
  dirty,
  onSave,
  onBuild,
  onSettings,
}: {
  project: Project;
  dirty: boolean;
  onSave: (persist?: boolean) => Promise<void>;
  onBuild?: (runtime?:RuntimeId) => void;
  onSettings: () => void;
}) {
  const [filter,setFilter]=useState('');
  const [profiles, setProfiles] = useState<PortabilityProfile[]>([]),
    [targets, setTargets] = useMapState<string[]>(project.id, 'portability.targets', ['halo1-mcc-steam']);
  const [report, setReport] = useState<PortabilityReport | null>(null),
    [preservation, setPreservation] = useState<NativePreservation | null>(null),
    [comparison, setComparison] = useState<PortabilityDiff | null>(null);
  const [buildId, setBuildId] = useMapState(project.id, 'portability.compare-build', ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [exported, setExported] = useState<{ json: string; markdown: string } | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const currentProject = useRef(project);
  const currentBuildId = useRef(buildId);
  currentProject.current = project;
  currentBuildId.current = buildId;
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    void call<PortabilityProfile[]>('portability_profiles')
      .then((value) => {
        if (alive) setProfiles(value);
      })
      .catch((reason) => {
        if (alive) setError(String(reason));
      });
    return () => {
      alive = false;
      mounted.current = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    generation.current++;
    setBusy(false);
    setReport(null);
    setPreservation(null);
    setComparison(null);
    setExported(null);
    setError('');
  }, [project]);
  async function run(task: (current: () => boolean) => Promise<void>, persist = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    const request = ++generation.current;
    const current = () => mounted.current && request === generation.current && currentProject.current === project;
    try {
      await onSave(persist);
      if (current()) await task(current);
    } catch (reason) {
      if (current()) setError(String(reason));
    } finally {
      if (current()) setBusy(false);
    }
  }
  const activeTarget = project.buildTargets?.find(target => target.id === project.activeBuildTarget);
  const builds = project.builds.filter((build) => build.status === 'validated' && build.output && build.sha256);
  const selectedBuild = builds.find(build => build.id === buildId);
  return (
    <section className="portability-lab" aria-label="Portability Lab">
      <p>Select Halo versions, then choose <strong>Inspect portability</strong>. This checks compatibility without changing your build or play target.</p>
      <div className="portability-controls">
        <section className="surface portability-inspection" aria-label="Inspect target runtimes">
          <fieldset className="portability-targets" disabled={busy}>
            <legend>Compare Halo versions · {targets.length} of 8 selected</legend>
            <div className="portability-filter">
              <input type="search" aria-label="Find a Halo version" placeholder="Find a version or platform…" value={filter} onChange={e=>setFilter(e.target.value)}/>
              <button type="button" disabled={!targets.length} onClick={()=>{setTargets([]);setReport(null);setExported(null)}}>Clear selection</button>
            </div>
            {profiles.filter(p=>targets.includes(p.profileId)||[p.label,p.target.platform,p.target.architecture].join(' ').toLowerCase().includes(filter.trim().toLowerCase())).map((profile) => (
              <label key={profile.profileId}>
                <input
                  aria-label={profile.label}
                  type="checkbox"
                  checked={targets.includes(profile.profileId)}
                  disabled={!targets.includes(profile.profileId) && targets.length >= 8}
                  onChange={(event) => {
                    setTargets(
                      event.target.checked
                        ? [...targets, profile.profileId]
                        : targets.filter((id) => id !== profile.profileId),
                    );
                    setReport(null);
                    setExported(null);
                  }}
                />
                <span>
                  {profile.label}
                  <small>
                    {[profile.target.platform,profile.target.architecture].filter(x=>x&&x!=='unknown').join(' · ')}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="portability-actions">
            <button
              disabled={!native || busy || !targets.length}
              onClick={() =>
                void run(async (current) => {
                  const result = await call<PortabilityReport>('inspect_portability', {
                    projectId: project.id,
                    targets,
                  });
                  if (current()) setReport(result);
                }, dirty)
              }
            >
              {busy ? 'Checking native source…' : dirty ? 'Save & inspect portability' : 'Inspect portability'}
            </button>
            <button
              disabled={!native || busy}
              onClick={() =>
                void run(async (current) => {
                  const result = await call<NativePreservation>('verify_native_preservation', {
                    projectId: project.id,
                  });
                  if (current()) setPreservation(result);
                })
              }
            >
              Verify untouched native bytes
            </button>
            <button
              disabled={!native || busy || !report}
              onClick={() =>
                void run(async (current) => {
                  const result = await call<{ json: string; markdown: string }>('save_portability_report', {
                    projectId: project.id,
                    targets,
                  });
                  if (current()) setExported(result);
                })
              }
            >
              Save JSON & readable report
            </button>
            <button onClick={onSettings}>Dependencies & tools</button>
            {onBuild&&<button onClick={()=>onBuild()}>{activeTarget?.builder === 'invader-ce' ? 'Custom Edition build workflow' : 'MCC build workflow'}</button>}
          </div>
        </section>
        {!!builds.length&&<section className="surface portability-comparison">
          <h3>Compare a validated derived build</h3>
          <p>
            Compare native class/path identities and inspected fields. Repacked offsets and datum IDs are
            resolved separately from semantic changes.
          </p>
          <label>
            Derived build
            <select
              aria-label="Portability comparison build"
              value={buildId}
              onChange={(event) => {
                setBuildId(event.target.value);
                setComparison(null);
              }}
            >
              <option value="">Choose a validated build</option>
              {builds.map((build) => (
                <option key={build.id} value={build.id}>
                  {build.timestamp} · {build.target}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!native || busy || !selectedBuild}
            onClick={() =>
              void run(async (current) => {
                if (!selectedBuild || currentBuildId.current !== selectedBuild.id) return;
                setComparison(null);
                try {
                  const result = await call<PortabilityDiff>('compare_portability', {
                    projectId: project.id,
                    buildId: selectedBuild.id,
                  });
                  if (!current() || currentBuildId.current !== selectedBuild.id) return;
                  if (result.sourceSha256 !== project.source?.sha256 || result.targetSha256 !== selectedBuild.sha256) {
                    throw Error('Compared cache does not match the selected validated build or its preserved source. Refresh checks and compare again.');
                  }
                  setComparison(result);
                } catch (problem) {
                  if (currentBuildId.current === selectedBuild.id) throw problem;
                }
              })
            }
          >
            Compare semantic changes
          </button>
          {comparison && selectedBuild && (
            <>
              <p className="subtle">
                <span title={comparison.sourceSha256}>Source cache {comparison.sourceCacheVersion} · {comparison.sourceSha256.slice(0, 8)}</span>
                {' → '}
                <span title={comparison.targetSha256}>{selectedBuild.target} · cache {comparison.targetCacheVersion} · {comparison.targetSha256.slice(0, 8)}</span>
              </p>
              <p>
                {comparison.unchangedAuditedFields.toLocaleString()} unchanged inspected fields ·{' '}
                {comparison.fieldChangeCount} changed · {comparison.unpairedAuditedFields} unavailable in target
                · {comparison.missingTagCount} missing tags · {comparison.addedTagCount} added tags
              </p>
              <p className="subtle">{comparison.scope}</p>
              {!!comparison.contentCounts?.length && <details>
                <summary>Geometry, assets and gameplay data</summary>
                <table>
                  <thead><tr><th scope="col">Inspected content</th><th scope="col">Source</th><th scope="col">Target</th></tr></thead>
                  <tbody>{comparison.contentCounts.map(row => <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.source?.toLocaleString() ?? 'Unavailable'}</td>
                    <td>{row.target?.toLocaleString() ?? 'Unavailable'}</td>
                  </tr>)}</tbody>
                </table>
              </details>}
              {!!comparison.missingScriptSignatureCount && <details open>
                <summary>{comparison.missingScriptSignatureCount} source script signatures missing</summary>
                <ul>{comparison.missingScriptSignatures?.map((signature, index) => <li key={index}>{signature}</li>)}</ul>
              </details>}
              {comparison.fieldChanges.map((change, index) => (
                <details key={index}>
                  <summary>
                    {change.tagPath} · {change.field}
                  </summary>
                  <pre>{JSON.stringify({ before: change.before, after: change.after }, null, 2)}</pre>
                </details>
              ))}
              <details>
                <summary>Added and missing native tags</summary>
                <pre>
                  {comparison.missingTags
                    .map((tag) => '- ' + tag)
                    .concat(comparison.addedTags.map((tag) => '+ ' + tag))
                    .join('\n') || 'No native class/path additions or removals.'}
                </pre>
              </details>
            </>
          )}
        </section>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {exported && (
        <p role="status">
          Reports saved in this project’s portability-reports folder.<code>{exported.markdown}</code>
          <code>{exported.json}</code>
        </p>
      )}
      {preservation && (
        <section className="surface">
          <h3>
            {preservation.byteIdentical
              ? 'No-op native bytes are identical'
              : 'Untouched native bytes are preserved'}
          </h3>
          <p>
            {preservation.changedBytes.toLocaleString()} changed bytes across{' '}
            {preservation.permittedRanges.length} permitted field/placement ranges;{' '}
            {preservation.bytes.toLocaleString()} bytes checked.
          </p>
          <p className="subtle">{preservation.scope}</p>
        </section>
      )}
      {report && (
        <>
          <p>
            Source: <strong>{report.sourceEdition}</strong> · cache {report.sourceCacheVersion} ·{' '}
            {report.sourceTags.toLocaleString()} tags · {report.auditedFields.toLocaleString()} inspected
            fields
          </p>
          <div className="portability-results">
          {report.targets.map((target) => {
            const runtime=target.conversionAvailable?buildRuntime[target.profile.profileId]:undefined;
            return <section className="surface" key={target.profile.profileId}>
              <h3>{target.profile.label}</h3>
              <p>
                {target.cacheFamilyMatches
                  ? 'Cache family matches; native compatibility still needs the checks below.'
                  : 'Cache family compatibility is not established; review this target’s native tags and tools.'}
              </p>
              <p>{target.compiler}</p>
              {runtime&&onBuild&&<button type="button" onClick={()=>onBuild(runtime)}>Set up {target.profile.label} build</button>}
              {target.buildPreflight && (
                <p role="status">
                  {target.buildPreflight.ready
                    ? 'Ready for the existing build pipeline; game testing is separate.'
                    : 'Build preparation has unresolved dependencies or edits.'}
                </p>
              )}
              {target.buildPreflight?.warnings.map((warning, index) => (
                <p key={index} className="subtle">{warning}</p>
              ))}
              {target.buildPreflight?.blockers.map((blocker, index) => (
                <Notice key={index}>{blocker}</Notice>
              ))}
              {!target.conversionAvailable && (
                <p className="subtle">
                  Imported-map conversion to this exact runtime is not implemented. The profile preserves the
                  target in the compatibility workflow.
                </p>
              )}
              {target.findings.map((finding) => (
                <details
                  className="portability-finding"
                  key={finding.code}
                  open={finding.severity === 'blocker'}
                >
                  <summary>
                    <span>
                      {finding.severity === 'review'
                        ? 'Review'
                        : finding.severity === 'warning'
                          ? 'Warning'
                          : 'Blocked'}
                    </span>
                    {finding.title}
                    {finding.affectedTags > 0 && ` · ${finding.affectedTags} tags`}
                  </summary>
                  <p>{finding.detail}</p>
                  <p>{finding.nextAction}</p>
                  <a href={finding.source} target="_blank" rel="noreferrer">
                    Technical source
                  </a>
                </details>
              ))}
            </section>;
          })}
          </div>
          <details>
            <summary>Audit scope and remaining checks</summary>
            {report.limitations.map((limit) => (
              <p key={limit}>{limit}</p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
