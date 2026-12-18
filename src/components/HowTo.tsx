import { useMapState } from '../mapSession';
import type { Workspace } from '../types';
import type { Project } from '../types';
import { SPARK_FEATURES, searchFeatures } from '../featureCatalog';
import { featureWorkflowTarget, openFeatureWorkflow } from '../featureWorkflow';
import { Pill } from './ui';
import { academyTerms } from '../learningGlossary';
import { fieldLogs } from '../learningFieldLogs';
import ExternalBrowserLink from './ExternalBrowserLink';
const terms = [
  ...academyTerms,
  [
    'Tag',
    'A Halo data file that describes an object, effect, image, sound or level. Tags often reference other tags.',
  ],
  ['Scenario', 'The level’s placements, player starts, objectives, scripts and BSP references.'],
  [
    'BSP',
    'The compiled level structure: surfaces, collision and visibility data. Changing source geometry requires rebuilding it.',
  ],
  [
    'Map / cache',
    'The compiled file loaded by a specific Halo edition. It is different from the editable tag tree.',
  ],
  [
    'Editing kit',
    'The separate set of tools for authoring Halo content. Installing MCC alone does not install its kit.',
  ],
  [
    'Tool / Map Builder',
    'The command-line compiler that turns source models and editable tags into Halo assets and maps.',
  ],
  ['Guerilla', 'The official editor for individual tag properties and dependencies.'],
  ['Sapien', 'The official scenario editor for placements, encounters, scripts and level testing.'],
  [
    'Standalone / Tag Test',
    'The SDK’s development game executable. It loads loose tags; Halo 1 Standalone has no multiplayer networking.',
  ],
  [
    'tags folder',
    'Editable Halo tag files. Point Spark at the extracted working copy for the selected editing kit.',
  ],
  [
    'data folder',
    'Source images, geometry and scripts used by the compiler. It is different from the tags folder.',
  ],
  [
    'Resource maps',
    'Shared classic bitmaps.map, sounds.map and loc.map files. Use the matching edition and source files.',
  ],
  [
    'Shader / material',
    'How a surface combines textures, transparency and lighting. A texture preview alone is not the full game material.',
  ],
  ['Lightmap', 'Baked lighting compiled for a BSP. Moving an editor sun does not rewrite that lightmap.'],
  ['Fog', 'Distance atmosphere described by the map’s sky/environment data or an editor preview override.'],
  [
    'Collision',
    'The solid surfaces used by physics. Spark’s source walk preview is separate from compiled Halo physics.',
  ],
  [
    'Portals and PVS',
    'Compiled partitions and visibility sets that help the game avoid rendering unseen parts of a level.',
  ],
  [
    'JMS',
    'A source model format accepted by the Halo compiler. Exporting JMS does not itself create a playable map.',
  ],
  [
    'Item collection',
    'A tag that chooses a weapon or equipment item for a map pickup. Its actual world model belongs to that item.',
  ],
  [
    'Spawn point',
    'A player starting position and facing direction. Spartan previews make these starts easier to read in the editor.',
  ],
  [
    'Build target',
    'A saved engine-specific choice of kit, tags and compiler. MCC and Custom Edition need separate compatible outputs.',
  ],
  [
    'Dependency / recursive extraction',
    'A referenced tag, plus any tags it references. Recursive extraction follows that chain into a checked staging folder.',
  ],
  ['Snapshot', 'A saved, hashed project state for recovery. It does not replace the preserved original map.'],
  [
    'Live adapter',
    'The connection to a particular game process and loaded map. Only its enabled operations can be sent to the game.',
  ],
  [
    'Uniform scale',
    'The same size factor on every axis. Live vehicle size also couples shared contact spheres, mass, inertia and suspension depths. Park and exit before changing it.',
  ],
  [
    'Shared editing session',
    'Two Spark editors exchanging source edits. This is separate from Halo’s game networking and replication.',
  ],
  [
    'Readback',
    'Reading a value after writing it to confirm the data changed. Visuals, collision and peer replication still need game testing.',
  ],
  [
    'Machinima',
    'Filmmaking inside a game. Rehearse cameras in Spark, then compile native camera points and HUD controls for a compatible MCC scenario.',
  ],
];
// Guides use the same maintained catalog as Features; new demos cannot silently
// disappear behind a separate short list of outdated instructions.
const savedGuideAliases: Record<string, string> = {
  'Open an existing map': 'library',
  'Build an original level': 'bsp-workshop',
  'Connect a running game': 'viewer',
  'Resize a live vehicle': 'vehicles',
  'Edit together': 'sparklink-native',
  'Style your workbench': 'interface',
  'Convert a classic map to MCC': 'convert',
  'Record a native camera take': 'engine-camera',
  'Adjust the shared renderer': 'appearance',
};
const recommendedGuides = [
  'library', 'setup', 'bsp-workshop', 'viewport-assets', 'tags', 'native-asset-import',
  'appearance', 'geometry', 'convert', 'build', 'missions', 'sessions',
];
const guideReferences: Record<string, readonly string[]> = {
  'native-vehicle-script-names': ['tags', 'native-door-logic', 'native-ai-research'],
  'bsp-connections': ['geometry', 'visibility-zones'],
  'working-tag-build': ['portability-lab', 'build'],
  'convert': ['portability-lab', 'build'],
  'missions': ['tags', 'native-door-logic', 'native-ai-research'],
};
const destinations: Partial<Record<Workspace, string>> = {
  interface: 'Interface Studio',
  library: 'Map library',
  settings: 'Settings & tools',
  live: 'Live Lab',
  world: 'Level editor',
  quickforge: 'Level editor',
  build: 'Build & playtest',
  machinima: 'Machinima',
  runtimes: 'Multiplayer Hub',
  firefight: 'Firefight rules',
  tags: 'Tag Browser',
  creator: 'Creator Studio',
  assets: 'Asset workshop',
  scenario: 'AI & scenario',
  compare: 'Compare variants',
  preservation: 'Preservation record',
  learning: 'Learning center',
  'how-to': 'Learning center',
  academy: 'Learning center',
  'get-started': 'Start here',
  'map-finder': 'Community maps',
  community: 'Community Thanks',
};
export default function HowTo({
  openGlossary,
  navigate,
  section,
  project = null,
}: {
  navigate: (workspace: Workspace) => void;
  section: 'guides' | 'glossary';
  openGlossary: () => void;
  project?: Project | null;
}) {
  const [query, setQuery] = useMapState('global', 'learning.glossarySearch', '');
  const [selected, setSelected] = useMapState('global', 'learning.guide', 'library');
  const [guideQuery, setGuideQuery] = useMapState('global', 'learning.guideSearch', '');
  const [category, setCategory] = useMapState('global', 'learning.guideCategory', 'All');
  const [showAll, setShowAll] = useMapState('global', 'learning.allGuides', false);
  const selectedId = savedGuideAliases[selected] ?? selected;
  const showRecommendations = !showAll && !guideQuery.trim() && category==='All';
  const found = showRecommendations
    ? [...new Set([...recommendedGuides, selectedId])].flatMap(id=>SPARK_FEATURES.filter(item=>item.id===id))
    : searchFeatures(guideQuery, category);
  const guide = found.find(item => item.id === selectedId) ?? found[0];
  const related = guide ? fieldLogs.filter(log=>log.guide===guide.id || guideReferences[guide.id]?.includes(log.guide)) : [];
  const target = guide ? featureWorkflowTarget(guide, project) : null;
  const matches = terms
    .filter(([name, text]) => `${name} ${text}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <div className="gs-how-to">
      {section === 'guides' ? (
        <>
          <div className="learning-search learning-guide-search">
            <input
              type="search"
              aria-label="Find a demo or workflow"
              placeholder="Rooms, doors, sounds, collaboration…"
              value={guideQuery}
              onChange={(event) => {
                setGuideQuery(event.target.value);
              }}
            />
            <select
              aria-label="Workflow category"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
              }}
            >
              <option>All</option>
              {[...new Set(SPARK_FEATURES.map((item) => item.category))].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <button aria-pressed={showAll} onClick={()=>setShowAll(!showAll)}>{showAll?'Suggested guides':'Show all guides'}</button>
            <small role="status">{found.length} guides</small>
          </div>
          <div className="learning-guides" data-related={related.length>0}>
            <div className="learning-guide-picker">
              <nav aria-label="Task guides">
                {found.map((item) => (
                  <button
                    key={item.id}
                    aria-current={guide === item ? 'true' : undefined}
                    onClick={() => setSelected(item.id)}
                    title={item.summary}
                  >
                    {item.title}
                  </button>
                ))}
              </nav>
            </div>
            {guide ? (
              <article
                className="learning-guide"
                aria-labelledby="learning-guide-title"
                data-workflow={guide.id}
              >
                <div className="learning-guide-heading">
                  <h2 id="learning-guide-title">{guide.title}</h2>
                  <Pill>{guide.status}</Pill>
                </div>
                <p>{guide.summary}</p>
                {(guide.needsProject || guide.prerequisites?.length || guide.status==='Halo tools required') && <p className="learning-guide-requirements">
                  <b>You’ll need: </b>
                  {guide.prerequisites?.join(' · ') ??
                    [
                      guide.needsProject
                        ? 'An open compatible map'
                        : 'Your owned Halo installation for native content',
                      ...(guide.status === 'Halo tools required'
                        ? ['Matching native tools and editable source']
                        : []),
                    ].join(' · ')}
                </p>}
                <ol>
                  {guide.steps.map((step) => (
                    <li key={step}><GuideStep text={step}/></li>
                  ))}
                </ol>
                {guide.limit && (
                  <details className="learning-guide-limits">
                    <summary>Supported scope &amp; remaining checks</summary>
                    <p>{guide.limit}</p>
                  </details>
                )}
                <div className="button-row">
                  {guide.id==='learn' ? <button className="primary" onClick={openGlossary}>Open Glossary</button>
                  : guide.status!=='Research' && <button className="primary" onClick={() => openFeatureWorkflow(guide, project, navigate)}>
                    {target === 'library' && guide.workspace !== 'library'
                      ? guide.workshopEntry
                        ? 'Create or open source map'
                        : 'Choose a map first'
                      : `Open ${destinations[guide.workspace] ?? guide.workspace}`}
                  </button>}
                  {guide.status === 'Halo tools required' && (
                    <button onClick={() => navigate('settings')}>Tool setup</button>
                  )}
                </div>
              </article>
            ) : (
              <p role="status">No matching workflows. Try another word or category.</p>
            )}
            {!!related.length && <aside className="learning-guide-references" aria-label="Related field logs">
              <h2>Related field logs</h2>
              {related.map(log=><div key={log.title}>
                <strong>{log.title}</strong>
                <p>{log.takeaway}</p>
                <ExternalBrowserLink href={log.url}>{log.source} ↗</ExternalBrowserLink>
              </div>)}
            </aside>}
          </div>
        </>
      ) : (
        <>
          <div className="learning-search">
            <input
              type="search"
              aria-label="Search glossary"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="BSP, tags, lightmap…"
            />
            <small role="status">{matches.length} terms</small>
            {query && <button onClick={() => setQuery('')}>Clear search</button>}
          </div>
          {matches.length ? (
            <dl className="gs-glossary">
              {matches.map(([name, text]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p role="status">No matching terms. Try a shorter word or clear the search.</p>
          )}
        </>
      )}
    </div>
  );
}

function GuideStep({text}: {text: string}) {
  if (text.length <= 320) return text;
  const sentence = text.indexOf('. ');
  const end = sentence >= 0 && sentence < 190 ? sentence+1 : text.lastIndexOf(' ', 170);
  if (end < 0) return text;
  return <>{text.slice(0,end)}{text[end-1]!=='.'&&'…'}
    <details className="learning-step-details"><summary>Full directions</summary><p>{text.slice(end).trimStart()}</p></details>
  </>;
}
