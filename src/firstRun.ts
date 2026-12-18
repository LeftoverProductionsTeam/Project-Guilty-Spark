import type { Workspace } from './types';

export type StarterDestination = Workspace | 'host-game' | 'classic-guides';
type StarterAction = { label: string; target: StarterDestination | 'import' | 'create-map' };

export const STARTER_PATHS = [
  {
    id: 'inspect',
    title: 'Open a map',
    description: 'Pick up where you left off or find a new Halo map to explore.',
    actions: [
      { label: 'Map Library', target: 'library' },
      { label: 'Find community maps', target: 'map-finder' },
    ],
  },
  {
    id: 'original',
    title: 'Build a map',
    description: 'Start with a blank map, a multiplayer arena or a campaign template.',
    actions: [{ label: 'Create a map', target: 'create-map' }],
  },
  {
    id: 'restore',
    title: 'Restore an old mod',
    description: 'Open a map or mod archive from your files. Spark keeps the original safe.',
    actions: [
      { label: 'Open map or archive…', target: 'import' },
      { label: 'Classic modding guides', target: 'classic-guides' },
    ],
  },
  {
    id: 'multiplayer',
    title: 'Host a game',
    description: 'Pick a map and set up a private Halo game with friends.',
    actions: [{ label: 'Hosting setup', target: 'host-game' }],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  title: string;
  description: string;
  actions: readonly StarterAction[];
}>;

export type StarterId = (typeof STARTER_PATHS)[number]['id'];

export const WORKSPACE_TOOLTIPS:Partial<Record<Workspace,string>>={
  "get-started": "Choose your Halo version and connect your tools.",
  "library": "Open a map, create a level or return to a saved project.",
  "learning": "Follow a guide, look up a term or try a lesson.",
  "features": "Choose a task and see which tools you need.",
  "how-to": "Follow step-by-step guides for your map.",
  "map-finder": "Find community maps and import downloads.",
  "quickforge": "Build rooms and tunnels, place objects and edit lighting.",
  "world": "Explore terrain and select objects in the Level editor.",
  "machinima": "Plan camera moves, rehearse scenes and record takes.",
  "academy": "Learn by building a project.",
  "community": "Meet the people who made Spark possible.",
  "firefight": "Choose enemies and set up waves for a survival mission.",
  "tags": "Find the files behind an object and change how it looks or behaves.",
  "assets": "Bring models into Spark or move assets between maps.",
  "scenario": "Place enemies, set patrol routes and edit encounters.",
  "build": "Check your map for problems, build a playable copy and test it.",
  "compare": "See what changed between two versions of a map.",
  "runtimes": "Find games, host a match or choose a Halo installation.",
  "live": "Move and resize objects while playing a matching MCC map.",
  "interface": "Change colors, glass, background images and menu sounds.",
  "creator": "Set up game modes, events, missions and cinematic scenes.",
  "preservation": "Review original files, credits and recovery copies.",
  "settings": "Connect Halo installations and choose editing tools."
};
const ONBOARDING_SEEN='guilty-spark-first-run-seen-v1';
export function firstVisitWorkspace():Workspace{
  try{return window.localStorage.getItem(ONBOARDING_SEEN)==='yes'?'library':'get-started';}
  catch{return 'library';}
}
export function markFirstVisitSeen(){try{window.localStorage.setItem(ONBOARDING_SEEN,'yes');}catch{/* optional */}}
