import type { SparkFeature } from './featureCatalog';
import type { Project, Workspace } from './types';
import { inspectorPanelId } from './workspaceLayout';
import { writeMapSession } from './mapSession';

export type FeatureNavigation = (workspace:Workspace, setup?:'dependencies'|'forerunner')=>void;

export function featureWorkflowTarget(feature: SparkFeature, project: Project | null): Workspace {
  return (feature.needsProject && !project) || (feature.workshopEntry && !project?.quickForge)
    ? 'library'
    : feature.workspace;
}
/** Navigation only: never insert demo geometry, launch Halo or mark a test passed. */
export function openFeatureWorkflow(
  feature: SparkFeature,
  project: Project | null,
  navigate: FeatureNavigation,
) {
  const target = featureWorkflowTarget(feature, project);
  // Explicit guide links select their section. Normal workspace switches still resume the previous tab.
  if (target === 'settings') {
    if (feature.id === 'forerunner-connection') return navigate(target,'forerunner');
    if (feature.id === 'dependency-guide' || feature.id === 'ce-setup') return navigate(target,'dependencies');
  }
  if (target === 'world' && project) {
    if (feature.id === 'environment' || feature.id === 'gpu-lighting') {
      writeMapSession(project.id, 'level.target', 'source');
      writeMapSession(project.id, 'viewport.tags.inspector-view', 'scene');
      writeMapSession(project.id, 'level.requestedDrawer', inspectorPanelId);
    }
    if (feature.id === 'viewport-assets' || feature.id === 'native-asset-import') {
      writeMapSession(project.id, 'level.target', 'source');
      writeMapSession(project.id, 'level.requestedDrawer', 'asset-library');
    }
    if (feature.id === 'bsp-connections' && project.source) writeMapSession(project.id, 'bsp.open', true);
  }
  if (target === 'build' && project) {
    writeMapSession(project.id, 'build.view', feature.id === 'portability-lab' ? 'portability' : 'build');
  }
  if (target === 'creator' && project) {
    const modeSections: Record<string, string> = { 'game-modes': 'rules', 'visual-logic': 'events', extraction: 'extraction' };
    if (modeSections[feature.id]) {
      writeMapSession(project.id, 'creator-studio-pane', 'modes');
      writeMapSession(project.id, 'creator.modeSection', modeSections[feature.id]);
    }
    const panes: Record<string, string> = { 'cinematic-timeline': 'cinematic', 'custom-powerups': 'powerups', missions: 'mission', sessions: 'server' };
    if (panes[feature.id]) writeMapSession(project.id, 'creator-studio-pane', panes[feature.id]);
  }
  if (target === 'map-finder') {
    writeMapSession('global', 'community.section', feature.id === 'direct-download' ? 'import' : 'maps');
  }
  if (target !== 'library' && project?.quickForge && feature.workshopEntry) {
    writeMapSession(project.id, 'level.target', 'source');
    writeMapSession(project.id, 'forge.bspWorkshop', feature.workshopEntry !== 'objects');
    if (feature.workshopEntry !== 'objects') writeMapSession(project.id, 'bsp.tool', feature.workshopEntry);
  }
  navigate(target);
}

export function readFeatureGuide(id: string, navigate: (workspace: Workspace) => void) {
  writeMapSession('global', 'learning.guideSearch', '');
  writeMapSession('global', 'learning.guideCategory', 'All');
  writeMapSession('global', 'learning.guide', id);
  navigate('how-to');
}
