import { reviseBuildTarget } from './dependencyGuide';
import type { Project, Settings } from './types';
export interface BitmapDependencyAudit {
  required: number;
  available: number;
  missing: { path: string; reason: string }[];
  invalid: { path: string; reason: string }[];
  listTruncated: boolean;
}
export interface BitmapRepairPreview {
  planId: string;
  projectId: string;
  expiresAtUnix: number;
  sourceSha256: string;
  sdkTags: string;
  sourceTags: string;
  files: { path: string; source: string; bytes: number; sha256: string }[];
}
export interface BitmapRepairReceipt {
  schemaVersion: number;
  status: string;
  sourceSha256: string;
  originalSdk: string;
  tagsDirectory: string;
  files: BitmapRepairPreview['files'];
  sdkFiles: number;
  sourcePreserved: boolean;
  playableOutput: boolean;
}
export interface BitmapRepairStatus {
  jobId: string;
  projectId: string;
  status: 'copying' | 'ready' | 'failed';
  message: string;
  receipt: BitmapRepairReceipt | null;
}
export function repairedTagsetChoice(project: Project, receipt: BitmapRepairReceipt) {
  const targets = project.buildTargets ?? [];
  const active = targets.find(t => t.id === project.activeBuildTarget);
  const blocked = project.activeBuildTarget && !active
    ? 'The selected target is missing. Select an MCC H1A target in Build targets.'
    : active && (active.runtimeId !== 'mccSteam' || active.builder !== 'h1a-tool' || active.hekFlavor !== 'h1aEk')
      ? 'Choose an MCC H1A build target before selecting this repaired tagset.'
      : !active && targets.length >= 16
        ? 'Select an existing MCC target before adding another tagset.'
        : null;
  return { active, blocked, selected: !blocked && active?.tagsDirectory === receipt.tagsDirectory };
}

export function selectRepairedTagset(
  project: Project,
  defaults: Settings,
  receipt: BitmapRepairReceipt,
  newId: () => string = () => crypto.randomUUID(),
): Project {
  if (
    !project.source ||
    project.source.sha256 !== receipt.sourceSha256 ||
    receipt.schemaVersion !== 1 ||
    receipt.status !== 'ready-source-tagset' ||
    !receipt.sourcePreserved ||
    receipt.playableOutput ||
    !receipt.tagsDirectory
  )
    throw Error('The repaired source tagset does not match this map.');
  const targets = project.buildTargets ?? [];
  const { active, blocked, selected } = repairedTagsetChoice(project, receipt);
  if (blocked) throw Error(blocked);
  if (selected) return project;
  if (active) {
    return {
      ...project,
      buildTargets: targets.map((t) =>
        t.id === active.id ? reviseBuildTarget(t, { tagsDirectory: receipt.tagsDirectory }) : t,
      ),
    };
  }
  const id = newId();
  return {
    ...project,
    activeBuildTarget: id,
    buildTargets: [
      ...targets,
      {
        id,
        name: 'MCC Halo CE · repaired tags',
        runtimeId: 'mccSteam',
        builder: 'h1a-tool',
        hekFlavor: 'h1aEk',
        hekDirectory: defaults.hekFlavor === 'h1aEk' ? (defaults.hekDirectory ?? null) : null,
        tagsDirectory: receipt.tagsDirectory,
        invaderDirectory: defaults.invaderDirectory ?? null,
        ceCompatibleTagset: false,
        openSauce: false,
      },
    ],
  };
}
