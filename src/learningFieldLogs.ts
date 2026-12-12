export interface FieldLog {
  title: string;
  topic: 'Level design' | 'Tags & assets' | 'Scripting' | 'Tools' | 'Playtesting';
  type: 'Tutorial' | 'Tool guide' | 'Engine note' | 'Technique';
  takeaway: string;
  source: string;
  url: string;
  guide: string;
}

export const fieldLogs: readonly FieldLog[] = [
  {
    title: 'Build your first room',
    topic: 'Level design', type: 'Tutorial',
    takeaway: 'Start with one enclosed room and a player start. Compile and walk it before adding a second room.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/levels/box-level/', guide: 'bsp-workshop',
  },
  {
    title: 'Find a hole in your BSP',
    topic: 'Level design', type: 'Technique',
    takeaway: 'When Tool reports open edges, import its error geometry alongside your source mesh to see which seam needs repair.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/levels/bsp-troubleshooting/', guide: 'geometry',
  },
  {
    title: 'How portals affect what Halo draws',
    topic: 'Level design', type: 'Engine note',
    takeaway: 'Use portals to divide a level into visibility clusters. Check a doorway from both sides when geometry disappears as you move.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/levels/portals-and-clusters/', guide: 'visibility-zones',
  },
  {
    title: 'Read a lightmap separately from its texture',
    topic: 'Level design', type: 'Engine note',
    takeaway: 'Inspect baked lighting before replacing a bitmap. Darkness from a lightmap needs a lighting fix, while a material issue needs a shader or texture fix.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/tags/scenario_structure_bsp/lightmaps/', guide: 'appearance',
  },
  {
    title: 'Follow an asset back to its source',
    topic: 'Tags & assets', type: 'Engine note',
    takeaway: 'A bitmap tag and its editable source image are different files. Keep source art with the project so you can change and reimport it later.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/source-data/', guide: 'native-asset-import',
  },
  {
    title: 'Understand scenario tags',
    topic: 'Tags & assets', type: 'Engine note',
    takeaway: 'Look in the scenario for placements, encounters, and BSP references. Edit the referenced tag when the same change should affect every instance.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/tags/scenario/', guide: 'tags',
  },
  {
    title: 'Trigger one event with HaloScript',
    topic: 'Scripting', type: 'Tutorial',
    takeaway: 'Start with one trigger and one repeatable action. Test both entering and leaving the volume before attaching mission progression.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/scripting/', guide: 'native-door-logic',
  },
  {
    title: 'Plan an AI encounter that can be tested',
    topic: 'Scripting', type: 'Tutorial',
    takeaway: 'Test one squad with a clear starting location and a short route. Add scripted reinforcements after the first group behaves as intended.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/singleplayer/', guide: 'native-ai-research',
  },
  {
    title: 'Know when to use Tool, Sapien, or Guerilla',
    topic: 'Tools', type: 'Tool guide',
    takeaway: 'Use Tool to compile, Sapien to edit scenario placements, and Guerilla to inspect individual tags. Keep a working tag copy for external edits.',
    source: 'Microsoft Learn', url: 'https://learn.microsoft.com/en-us/halo-master-chief-collection/general/overview-tools', guide: 'working-tag-build',
  },
  {
    title: 'Use Invader to inspect a map',
    topic: 'Tools', type: 'Tool guide',
    takeaway: 'Check the cache family before choosing a target. List the source requirements before trying to build the map for another edition.',
    source: 'Invader documentation', url: 'https://github.com/SnowyMouse/invader', guide: 'portability-lab',
  },
  {
    title: 'Build an arena around a game mode',
    topic: 'Playtesting', type: 'Tutorial',
    takeaway: 'Start by playing one mode. Check spawn safety, sightlines, and the routes players take to flags and power weapons before adding more modes.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/multiplayer/', guide: 'sessions',
  },
  {
    title: 'Share a build with credits and requirements',
    topic: 'Playtesting', type: 'Tool guide',
    takeaway: 'Include the target edition, dependencies, credits, and installation steps. Open the shared copy in the intended game before sending it on.',
    source: 'Reclaimers Library', url: 'https://c20.reclaimers.net/h1/guides/sharing/', guide: 'build',
  },
];

