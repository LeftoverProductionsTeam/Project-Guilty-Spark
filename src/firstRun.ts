import type { Workspace } from './types';

export type StarterDestination = Workspace | 'host-game' | 'classic-guides';
type StarterAction = { label: string; target: StarterDestination | 'import' };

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
    description: 'Make a multiplayer arena in the Level Editor or plan a campaign mission in Creator Studio.',
    actions: [
      { label: 'Level Editor', target: 'quickforge' },
      { label: 'Creator Studio', target: 'creator' },
    ],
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
  learning:'Task guides, searchable Halo vocabulary and project-aware Academy lessons in one workspace. Your place is remembered.',
  features:'Browse Spark capabilities, short how-to guides and tool requirements. Open maps and their undo histories stay in place.',
  'how-to':'Follow task guides and search the Halo glossary. Your saved Halo and tools remain connected between launches.',
  'get-started':'Choose your Halo and find a starting point.',
  library:'Import owned maps and open saved projects. Preserves originals and source hashes.',
  'map-finder':'Find original HaloMods, HaloMaps, CE3 and HaloMD community map downloads. Browser downloads are opt-in; import local files separately.',
  quickforge:'One Level Editor automatically follows the source document or its matching live MCC map. Source geometry still needs compilation.',
  machinima:'Direct cameras, actor rehearsals and frame/video captures; compile native cameras with HUD controls for in-engine OBS recording.',
  academy:'Guided, evidence-aware Halo lessons, with clear labels for work requiring real engine tests.',
  community:'Historical references and the living community Thanks page. Local nominations are not published.',
  firefight:'Compose AI-wave rules; requires a real Halo scenario and script compilation for gameplay.',
  world:'Inspect BSP and object geometry; imported BSP edits require source reconstruction.',
  tags:'Browse tag dependencies; extract/stage real tags with installed compatible tools and permission.',
  assets:'Import and export OBJ/JMS geometry, align meshes and check source seams.',
  scenario:'Inspect actual scenario objects and encounters; scenario compilation needs engine tools.',
  build:'Build and QA through configured Halo tools, with receipts. No automatic game-playable guarantee.',
  compare:'Compare map variants and differences against preserved sources.',
  runtimes:'Select a runtime, inspect compatible tool identities, launch GUI editors beside Spark or use managed CLI workflows.',
  live:'Connect MCC Halo 1, load its matching source map and move or resize real existing objects with shared undo.',
  interface:'Configure local themes, UI sounds and accessibility preferences.',
  creator:'Author missions, cinematics, private multiplayer sessions, custom game type designs and playtest records.',
  preservation:'Track sources and creator attribution to preserve Halo community history.',
  settings:'Set supported external tool paths and compatibility profile. Does not install or run tools.',
};
const ONBOARDING_SEEN='guilty-spark-first-run-seen-v1';
export function firstVisitWorkspace():Workspace{
  try{return window.localStorage.getItem(ONBOARDING_SEEN)==='yes'?'library':'get-started';}
  catch{return 'library';}
}
export function markFirstVisitSeen(){try{window.localStorage.setItem(ONBOARDING_SEEN,'yes');}catch{/* optional */}}
