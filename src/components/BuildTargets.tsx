import {reviseBuildTarget} from '../dependencyGuide';
import {PREFERRED_RUNTIME} from '../runtimeWorkbench';
import CeSourceRecovery from './CeSourceRecovery';
import { runtimeNames, runtimeProfileLabel, reviewedMcc13Target } from '../runtimeWorkbench';
import { useEffect, useId, useState } from 'react';
import { call, native } from '../api';
import { useMapState } from '../mapSession';
import type { EngineBuildTarget, Project, RuntimeId, RuntimeRegistration, Settings } from '../types';
function CopyToolPaths({target,defaults,update}:{target:EngineBuildTarget;defaults:Settings;
  update:(target:EngineBuildTarget,change:Partial<EngineBuildTarget>)=>void}){
  const change=compatibleToolPaths(target,defaults);
  const names=[change.hekDirectory&&'kit',change.tagsDirectory&&'tags',change.invaderDirectory&&'Invader'].filter(Boolean);
  if(!names.length)return null;
  return <button className="small-button" onClick={()=>update(target,change)}>
    Copy defaults for {names.join(', ')}
  </button>;
}
export function compatibleToolPaths(t:EngineBuildTarget, defaults?:Settings) {
  const change:Partial<EngineBuildTarget>={};
  if(defaults?.invaderDirectory && defaults.invaderDirectory!==t.invaderDirectory)
    change.invaderDirectory=defaults.invaderDirectory;
  if(t.hekFlavor && defaults?.hekFlavor===t.hekFlavor){
    if(defaults.hekDirectory && defaults.hekDirectory!==t.hekDirectory)
      change.hekDirectory=defaults.hekDirectory;
    // A CE campaign can use H1A Tool, but the MCC tag folder is not a CE source.
    const tagsMatch=t.runtimeId==='mccSteam'?t.hekFlavor==='h1aEk':t.hekFlavor==='legacyHek';
    if(tagsMatch && defaults.hekTagsDirectory && defaults.hekTagsDirectory!==t.tagsDirectory)
      change.tagsDirectory=defaults.hekTagsDirectory;
  }
  return change;
}
function isEditableCampaign(project:Project){
  return project.quickForge?.gameMode==='campaign'&&!project.quickForge.native;
}
export function addBuildTarget(project: Project, defaults: Settings | undefined, select: boolean, selection: RuntimeId | 'forerunner'): Project {
    const targets = project.buildTargets ?? [];
    const campaign = isEditableCampaign(project);
    // Campaign playback uses Forerunner's CE609 loader. Only the kit
    // directory can be shared with MCC. Its tag source needs CE review.
    const campaignTarget = selection === 'forerunner' && campaign;
    const runtimeId = selection === 'forerunner' ? (campaignTarget ? 'haloCustomEdition' : 'openCe') : selection;
    const useH1a = runtimeId === 'mccSteam' || (campaignTarget && defaults?.hekFlavor === 'h1aEk');
    const id = crypto.randomUUID();
    const target: EngineBuildTarget = {
      id,
      name: selection === 'forerunner' ? 'Forerunner' : runtimeNames[runtimeId],
      runtimeId,
      builder:
        runtimeId === 'mccSteam'
          ? 'h1a-tool'
          : ['haloCustomEdition','chupathingyCe'].includes(runtimeId)
            ? 'invader-ce'
            : 'unsupported',
      hekDirectory:
        defaults?.hekFlavor === (useH1a ? 'h1aEk' : 'legacyHek')
          ? (defaults.hekDirectory ?? null)
          : null,
      hekFlavor:
        useH1a ? 'h1aEk' : ['haloCustomEdition','chupathingyCe'].includes(runtimeId) ? 'legacyHek' : null,
      tagsDirectory:
        defaults?.hekFlavor === (runtimeId === 'mccSteam' ? 'h1aEk' : 'legacyHek')
          ? (defaults.hekTagsDirectory ?? null)
          : null,
      invaderDirectory: defaults?.invaderDirectory ?? null,
      ceCompatibleTagset: false,
      openSauce: false,
    };
    const next = {...project, buildTargets:[...targets,target]};
    // Auto-selecting the first profile must update the document in the same
    // history snapshot as the selector. Later additions keep the active one.
    return select || !project.activeBuildTarget ? selectBuildTarget(next,target) : next;
}
export function selectBuildTarget(project:Project,t:EngineBuildTarget):Project {
  return {...project,activeBuildTarget:t.id,quickForge:project.quickForge?{...project.quickForge,runtimeId:t.runtimeId}:project.quickForge};
}

export default function BuildTargets({
  project,
  onChange,
  defaults,
  onSave,
}: {
  project: Project;
  onChange: (p: Project) => void;
  defaults?: Settings;
  onSave: () => Promise<void>;
}) {
  const fieldId = useId();
  const [error, setError] = useState('');
  const campaign=isEditableCampaign(project);
  const vrCampaign=campaign&&project.quickForge?.template==='vrCampaign';
  const [newRuntime, setNewRuntime] = useMapState<RuntimeId | 'forerunner'>(
    project.id, 'tools.newRuntime', vrCampaign ? 'forerunner' : defaults?.preferredHalo ?? PREFERRED_RUNTIME,
  );
  const [open, setOpen] = useMapState(project.id, 'tools.targetsOpen', false);
  const [profiles, setProfiles] = useState<RuntimeRegistration[]>([]);
  const selectedProfileId = project.megaworldRuntimeRegistrationId ?? "";
  const connectedWorld = Boolean(project.bspAssembly);
  useEffect(() => {
    if (!native || !connectedWorld || !open) return;
    let active = true;
    void call<RuntimeRegistration[]>("list_runtime_registrations").then(rows => {
      if (active) setProfiles(rows.filter(profile => reviewedMcc13Target(profile)));
    }).catch(() => {});
    return () => { active = false; };
  }, [connectedWorld, open]);
  const targets = project.buildTargets ?? [];
  const active = targets.find((t) => t.id === project.activeBuildTarget);
  const connectedCe = Boolean(project.bspAssembly && project.source?.cacheVersion === 609);
  const canCopyToMcc = connectedCe && active?.builder === 'invader-ce' &&
    active.ceCompatibleTagset && active.hekFlavor === 'h1aEk' && Boolean(active.tagsDirectory) &&
    !targets.some((t) => t.runtimeId === 'mccSteam' && t.tagsDirectory === active.tagsDirectory);
  function addConnectedMccTarget() {
    if (!canCopyToMcc || !active) return;
    onChange({
      ...project,
      buildTargets: [...targets, {
        ...active, id: crypto.randomUUID(), name: 'MegaWorld MCC13', runtimeId: 'mccSteam',
        builder: 'h1a-tool', ceCompatibleTagset: false,
      }],
    });
  }
  function update(target: EngineBuildTarget, change: Partial<EngineBuildTarget>) {
    onChange({
      ...project,
      buildTargets: targets.map((t) => (t.id === target.id ? reviseBuildTarget(t,change) : t)),
    });
  }
  async function browse(t: EngineBuildTarget, key: 'hekDirectory' | 'tagsDirectory' | 'invaderDirectory') {
    try {
      const p = await call<string | null>('choose_setting_path', {
        key: key === 'tagsDirectory' ? 'hekTagsDirectory' : key,
      });
      if (p) update(t, { [key]: p });
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <details className="gs-build-targets" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Engine build targets · {targets.length} configured{active ? ` · ${active.name} selected` : ''}
      </summary>
      <p>
        Each target has its own tags and tools. Projects use the default settings until you select a target.
      </p>
      {connectedCe && (
        <p>Use the same connected world with a Custom Edition or Chupathingy target for 23 MiB CE609,
          or add an MCC Halo 1 target for 64 MiB MCC13. Select the matching editable CE tags and H1A
          kit for either build. The build result reports actual tag usage.</p>
      )}
      {canCopyToMcc && <button type="button" onClick={addConnectedMccTarget}>Add MCC13 target with these tags</button>}
      {connectedWorld && active?.runtimeId === "mccSteam" && <label>
        Tested runtime limits
        <select value={selectedProfileId} onChange={event => onChange({ ...project, megaworldRuntimeRegistrationId: event.target.value || null })}>
          <option value="">Default MCC13 bounds</option>
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{runtimeProfileLabel(profile)}</option>)}
          {selectedProfileId && !profiles.some(profile => profile.id === selectedProfileId) &&
            <option value={selectedProfileId}>Reconnect selected Forerunner profile</option>}
        </select>
        {!profiles.length && <small>Connect and review a Forerunner build in Games &amp; tools to use its advertised limits.</small>}
      </label>}
      {project.bspAssembly && project.source?.cacheVersion === 13 && (
        <p>Keep the matching build tags to extend this MCC13 world. To continue the 23 MiB CE609
          edition, open its saved CE project.</p>
      )}
      <div className="analysis-actions">
        <label>
          Target runtime
          <select
            aria-label="New engine target runtime"
            value={newRuntime}
            onChange={(e) => setNewRuntime(e.target.value as RuntimeId | 'forerunner')}
          >
            <option value="forerunner">{campaign?'Forerunner campaign (CE)':'Forerunner'}</option>
            {Object.entries(runtimeNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button className="small-button" disabled={targets.length >= 16} onClick={() => onChange(addBuildTarget(project,defaults,false,newRuntime))}>
          Add runtime target
        </button>
      </div>
      {campaign && newRuntime==='forerunner' && <p>
        Choose an editing kit and a separate set of Custom Edition campaign tags.
        Invader builds one map for desktop and VR.
      </p>}
      {targets.map((t) => (
        <fieldset className="build-target-profile" key={t.id} data-active={t.id===active?.id}>
          <legend>
            {t.name} {t.id === active?.id ? '· selected' : ''}
          </legend>
          <div className="build-target-basics">
            <label>
              Target name
              <input value={t.name} maxLength={100} onChange={(e) => update(t, { name: e.target.value })} />
            </label>
            <label>
              Authoring kit generation
              <select
                value={t.hekFlavor ?? ''}
                onChange={(e) => update(t, { hekFlavor: (e.target.value || null) as EngineBuildTarget['hekFlavor'] })}
              >
                <option value="">Choose a compatible authoring kit</option>
                <option value="h1aEk">MCC H1A kit</option>
                {t.runtimeId !== 'mccSteam' && <option value="legacyHek">Legacy CE HEK</option>}
              </select>
            </label>
          </div>
          <p>
            {t.builder === 'unsupported'
              ? 'Runtime profile saved independently. Native cache compilation for this runtime still needs a verified adapter; installed tools and inspection remain available.'
              : t.runtimeId === 'mccSteam'
                ? 'MCC H1A Tool compiles the native tags to classic MCC cache version 13.'
                : 'Compatible CE source + Invader gbx-custom output (cache version 609). MCC map binaries cannot be copied directly into CE.'}
          </p>
          {t.builder === 'invader-mcc' && (
            <button onClick={() => update(t, { builder: 'h1a-tool' })}>
              Use native H1A Tool for this MCC target
            </button>
          )}
          <div className="build-target-paths">
            {(['hekDirectory', 'tagsDirectory', 'invaderDirectory'] as const).map((key) => {
              const id = fieldId + t.id + key;
              return <div className="build-target-path" key={key}>
                <label htmlFor={id}>
                  {key === 'hekDirectory' ? 'Map Builder folder' : key === 'tagsDirectory' ? 'Editable Halo Tags folder' : 'Invader folder'}
                </label>
                <div>
                  <input id={id} value={t[key] ?? ''} onChange={(e) => update(t, { [key]: e.target.value || null })} />
                  <button className="small-button" disabled={!native} onClick={() => void browse(t, key)}>
                    Browse {key === 'tagsDirectory' ? 'tags' : key === 'hekDirectory' ? 'kit' : 'Invader'}
                  </button>
                </div>
              </div>;
            })}
          </div>
          {['haloCustomEdition','chupathingyCe'].includes(t.runtimeId) && (
            <label className="build-target-check">
              <input
                type="checkbox"
                checked={t.ceCompatibleTagset}
                onChange={(e) => update(t, { ceCompatibleTagset: e.target.checked })}
              />{' '}
              I selected a CE base tagset and reviewed MCC-only fields, shaders, scripts and limits.
              Compilation and game testing are still required.
            </label>
          )}
          {['haloCustomEdition','chupathingyCe'].includes(t.runtimeId) && (
            <CeSourceRecovery
              project={project}
              target={t}
              onSave={onSave}
              onUse={(tags) => update(t, { tagsDirectory: tags })}
            />
          )}
          <div className="build-target-profile-actions">
            <button
              className="small-button"
              onClick={() =>
                onChange(selectBuildTarget(project,t))
              }
            >
              Use this target
            </button>
            {defaults && <CopyToolPaths target={t} defaults={defaults} update={update}/>}
            <button
              className="small-button"
              onClick={() =>
                onChange({
                  ...project,
                  buildTargets: targets.filter((x) => x.id !== t.id),
                  activeBuildTarget: project.activeBuildTarget === t.id ? null : project.activeBuildTarget,
                })
              }
            >
              Remove this profile
            </button>
          </div>
          <small>
            Spark verifies the selected tools and dependencies before building.
          </small>
        </fieldset>
      ))}
      {active && (
        <button className="small-button" onClick={() => onChange({ ...project, activeBuildTarget: null })}>
          Use default tool settings
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
