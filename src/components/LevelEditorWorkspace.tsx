import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CornerUpLeft, Link2, Plus } from 'lucide-react';
import { createPortal } from 'react-dom';
import { IconButton } from './ui';
import LiveEditor from './LiveEditor';
import BspAssembly from './BspAssembly';
import { useRevealWorkspacePanel, WorkspacePanel, LevelPanelShortcuts, LevelToolbarContext } from './WorkspacePanels';
import {useMapState, writeMapSession} from '../mapSession';
import type { Project, MapInspection, MeshData, OpenProject } from '../types';
import {useEditorAudio} from './EditorAudio';

/** One map viewer; document type selects its source tools and an exact live
 * identity selects runtime poses. A different running map never replaces an
 * open source document without the user's explicit Open action. */
export default function LevelEditorWorkspace({
  project,
  inspection,
  assetMeshes,
  source,
  newMap,
  intent,
  notify,
  onOpenMap,
  onBeforeResources,
  onResourcesConnected,
  onSourceEdit,
  entries,
  onBuild,
  onImportMap,onContinue,onOpenWorkshop,
  defaultRuntime,
}: {
  project: Project | null;
  inspection: MapInspection | null;
  assetMeshes: Record<string, MeshData>;
  source: ReactNode;
  newMap: ReactNode;
  intent: 'world' | 'quickforge' | 'live';
  notify: (message: string) => void;
  onOpenMap: () => Promise<void>;
  onBeforeResources: (persist?:boolean) => Promise<void>;
  onResourcesConnected: (open: OpenProject) => Promise<void>;
  onSourceEdit: (project: Project, description: string) => void;
  entries:import('../types').LibraryEntry[];
  onBuild:()=>void;
  onImportMap:()=>void;onContinue:(id:string)=>void;
  onOpenWorkshop:()=>void;
  defaultRuntime?:import('../types').RuntimeId;
}) {
  const [target, setTarget] = useMapState<'auto' | 'source' | 'live'>(project?.id??'new-map','level.target',intent === 'live' ? 'live' : 'auto');
  const [creating,setCreating]=useMapState(project?.id??'new-map','level.creating',false);
  const [live, setLive] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const audio=useEditorAudio();
  const revealPanel=useRevealWorkspacePanel();
  useEffect(()=>{audio?.setLive(live);return()=>audio?.setLive(false);},[audio,live]);
  useEffect(() => {
    if (intent === 'live') {
      setTarget('live');
      setCreating(false);
    }
  }, [intent]);
  const mode = creating ? 'source' : target;
  const valid=!!project?.quickForge||!!project?.assets.length||!!project?.source&&inspection?.sha256===project.source.sha256;
  if(!valid&&!creating&&target!=='live')return <section className="gs-editing-choice"><h1>What would you like to work on?</h1><p>Open a map, build a new level, or connect to your game. Each keeps its own files and camera.</p><div><button onClick={onImportMap}>Open a Halo map</button><button onClick={()=>{setCreating(true);setTarget('source');}}>Create a new Halo level</button><button onClick={onOpenWorkshop}>BSP Workshop</button><button onClick={()=>setTarget('live')}>Connect to a running Halo game</button>{entries[0]&&<button onClick={()=>onContinue(entries[0].id)}>Continue {entries[0].title}</button>}</div></section>;
  const context = live ? 'Live Halo session' : creating || project?.quickForge
    ? 'QuickForge source' : project?.source ? `Source map · ${inspection?.header.engine ?? 'Halo'}` : 'New map';
  const mapTools = (
    <div className="level-map-tools" role="group" aria-label="Map editing controls">
      <select
        aria-label="Editing target"
        title={`Editing target · ${context}`}
        value={target}
        onChange={event => {
          setCreating(false);
          setTarget(event.target.value as typeof target);
        }}
      >
        <option value="auto">Automatic</option>
        <option value="source">Source</option>
        <option value="live">Live Halo</option>
      </select>
      {project?.source && !project.quickForge && !live && !creating &&
        <IconButton label="BSP Connections" onClick={() => {
          writeMapSession(project.id, 'bsp.open', true);
          revealPanel('construction');
        }}><Link2 size={15} /></IconButton>}
      {!project?.quickForge && !live && !creating &&
        <button type="button" onClick={onOpenWorkshop}>BSP Workshop</button>}
      <IconButton label="New QuickForge map" onClick={() => {
        setCreating(true);
        setTarget('source');
      }}><Plus size={15} /></IconButton>
      {creating && project &&
        <IconButton label="Return to open map" onClick={() => {
          setCreating(false);
          setTarget('auto');
        }}><CornerUpLeft size={15} /></IconButton>}
    </div>
  );
  return (
    <div className="level-editor-workspace">
      {toolbar ? createPortal(mapTools, toolbar) : <header className="level-editor-context">{mapTools}</header>}
      {project?.source&&!project.quickForge&&<WorkspacePanel id="construction" label="Construction"><BspAssembly key={project.id} project={project} inspection={inspection} entries={entries} onEdit={onSourceEdit} onSave={onBeforeResources} onBuild={onBuild}/></WorkspacePanel>}
      <section className="level-editor-body" aria-label="Map viewer">
        <LevelPanelShortcuts />
        <LevelToolbarContext.Provider value={setToolbar}>
          <LiveEditor
            defaultRuntime={defaultRuntime}
            onSourceEdit={onSourceEdit}
            project={project}
            inspection={inspection}
            assetMeshes={assetMeshes}
            notify={notify}
            mode={mode}
            sourceViewport={creating ? newMap : source}
            onLiveState={setLive}
            onOpenMap={onOpenMap}
            onBeforeResources={onBeforeResources}
            onResourcesConnected={onResourcesConnected}
          />
        </LevelToolbarContext.Provider>
      </section>
    </div>
  );
}
