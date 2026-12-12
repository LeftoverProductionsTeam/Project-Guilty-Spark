import { useState } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import { SPARK_FEATURES, searchFeatures } from '../featureCatalog';
import { featureWorkflowTarget, openFeatureWorkflow, readFeatureGuide } from '../featureWorkflow';
import type { Project, Workspace } from '../types';
import { workspaceLabel } from '../workspaceCatalog';
import '../features.css';

const essentials = [
  { id: 'setup', title: 'Connect Halo and editing tools', summary: 'Get the right tools for the version of Halo you want to play.' },
  { id: 'library', title: 'Open a map', summary: 'Import an existing Halo map and keep a preserved copy.' },
  { id: 'bsp-workshop', title: 'Build a level', summary: 'Create an editable map with rooms, ramps, and corridors.' },
  { id: 'viewport-assets', title: 'Place and edit objects', summary: 'Use the Asset Library, Outliner, and inspector to work in the viewport.' },
  { id: 'tags', title: 'Edit weapons, vehicles, and materials', summary: 'Find a tag and see which fields and dependencies you can edit.' },
  { id: 'portability-lab', title: 'Check conversion options', summary: 'See which build targets support your source map.' },
  { id: 'build', title: 'Build and test a map', summary: 'Validate your edits and prepare a separate playable build.' },
  { id: 'visual-catalog', title: 'Find community maps', summary: 'Browse publisher archives and import a map to inspect.' },
].flatMap(task => {
  const feature = SPARK_FEATURES.find(entry => entry.id === task.id);
  return feature ? [{...feature, ...task}] : [];
});

const categories=[...new Set(SPARK_FEATURES.map(feature=>feature.category))].sort();
const resultPageSize = 12;

const toolNames: Partial<Record<Workspace, string>> = {
  world: 'Level Editor',
  runtimes: 'Multiplayer Hub',
  quickforge: 'Level Editor',
  live: 'Level Editor',
  machinima: 'Machinima',
  build: 'Build & playtest',
  'get-started': 'Start here',
  library: 'Map library',
  'how-to': 'Learning center',
  learning: 'Learning center',
  academy: 'Learning center',
  tags: 'Tag editor',
  assets: 'Asset workshop',
  compare: 'Compare variants',
  creator: 'Creator Studio',
  scenario: 'AI & scenario',
  firefight: 'Firefight rules',
  preservation: 'Preservation record',
  interface: 'Interface Studio',
};
export default function Features({project, openMaps, navigate}: {
  project: Project | null;
  openMaps: number;
  navigate: (workspace: Workspace) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [showAll, setShowAll] = useState(false);
  const [showResearch, setShowResearch] = useState(false);
  const [visibleCount, setVisibleCount] = useState(resultPageSize);
  const searching = !!query.trim() || category !== 'All';
  const useDirectory = showAll || searching || showResearch;
  const found = useDirectory
    ? searchFeatures(query, category).filter(item => showResearch ? item.status === 'Research' : item.status !== 'Research')
    : essentials;
  function switchView(all: boolean, research = false) {
    setShowAll(all);
    setShowResearch(research);
    setQuery('');
    setCategory('All');
    setVisibleCount(resultPageSize);
  }

  return (
    <div className="analysis-page gs-features">
      <div className="feature-filters">
        <input type="search" aria-label="Find a Spark feature" value={query} placeholder="Find a task…"
          onChange={event=>{setQuery(event.target.value);setVisibleCount(resultPageSize);}}/>
        <select aria-label="Feature category" value={category}
          onChange={event=>{setCategory(event.target.value);setVisibleCount(resultPageSize);}}>
          <option value="All">All categories</option>
          {categories.map(item=><option key={item}>{item}</option>)}
        </select>
        <div className="feature-scope" role="group" aria-label="Workflow view">
          <button aria-pressed={!useDirectory} onClick={()=>switchView(false)}>Essentials</button>
          <button aria-pressed={showAll&&!showResearch} onClick={()=>switchView(true)}>All workflows</button>
          <button aria-pressed={showResearch} onClick={()=>switchView(false,true)}>Research notes</button>
        </div>
        {project && <small className="feature-map-context">{project.title} · {openMaps} open {openMaps===1?'map':'maps'}</small>}
      </div>
      <div className="feature-catalog" aria-label={showResearch?'Research notes':useDirectory?'Workflows':'Essential tasks'}>
        {found.slice(0,visibleCount).map(feature => {
          const target=featureWorkflowTarget(feature,project);
          const needsMap=target==='library'&&feature.workspace!=='library';
          return <article className="analysis-card feature-card" key={feature.id}>
            <h2>{feature.title}</h2>
            <p>{feature.summary}</p>
            <div className="feature-card-actions">
              {feature.status!=='Research' && <button onClick={()=>openFeatureWorkflow(feature,project,navigate)}>
                {needsMap ? feature.workshopEntry ? 'Create or open source map' : 'Choose a map first'
                  : `Open ${toolNames[feature.workspace]??workspaceLabel(feature.workspace)}`}<ArrowRight size={13}/>
              </button>}
              <button onClick={()=>readFeatureGuide(feature.id,navigate)} title={`Read guide for ${feature.title}`}>
                <BookOpen size={13}/> {showResearch?'Read research notes':'Read guide'}
              </button>
            </div>
            {feature.status==='Halo tools required' && <small>Editing tools required</small>}
            {feature.status==='Version specific' && <small>Check supported Halo versions</small>}
          </article>;
        })}
      </div>
      {!found.length && <p role="status"><span>No features match this search.</span> <button onClick={()=>switchView(true)}>Show all features</button></p>}
      {found.length>visibleCount && <button className="feature-more" onClick={()=>setVisibleCount(count=>count+resultPageSize)}>Show more workflows ({found.length-visibleCount} left)</button>}
    </div>
  );
}
