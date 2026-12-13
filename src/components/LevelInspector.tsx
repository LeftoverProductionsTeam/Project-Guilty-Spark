import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { PanelDragAnchor } from '../detachedPanels';
import { useMapState } from '../mapSession';
import { inspectorPanelId } from '../workspaceLayout';
import { WorkspacePanel, useRevealWorkspacePanel } from './WorkspacePanels';

type InspectorView = 'details' | 'tag' | 'scene' | 'forge';

export function useLevelInspector(projectId: string) {
  const [view, select] = useMapState<InspectorView>(projectId, 'viewport.tags.inspector-view',
    new URLSearchParams(location.search).get('panel') === 'object-tags' ? 'tag' : 'details');
  const reveal = useRevealWorkspacePanel();

  return {
    view, select,
    show(next: InspectorView) {
      select(next);
      reveal(inspectorPanelId);
    },
  };
}

export type InspectedSelection = {key:string;sourceId:string;tagId:number|null};

export function useFollowInspectedSelection(selection:InspectedSelection|null, request:(selection:InspectedSelection|null)=>void) {
  const previous=useRef<string|null>(null);
  const key=selection?JSON.stringify([selection.key,selection.sourceId,selection.tagId]):null;
  useEffect(()=>{
    if(previous.current===key)return;
    previous.current=key;
    request(selection);
  },[key]);
}

export default function LevelInspector({
  state, children, tag, scene, forge, onDetachTag, selectionKey, emptyDetails,
}: {
  state: ReturnType<typeof useLevelInspector>;
  children?: ReactNode;
  selectionKey?: string|null;
  emptyDetails?:boolean;
  tag?: ReactNode;
  scene?: ReactNode;
  forge?: ReactNode;
  onDetachTag?: (anchor?:PanelDragAnchor) => Promise<boolean>;
}) {
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const views = ([
    { id: 'details', label: 'Details', content: children },
    { id: 'tag', label: 'Shared tag', content: tag },
    { id: 'scene', label: 'Scene', content: scene },
    { id: 'forge', label: 'Forge', content: forge },
  ] as const).filter(view => view.content != null);
  const selected = views.find(view => view.id === state.view) ?? views[0];

  useLayoutEffect(() => {
    tabs.current?.closest('.gs-page-viewport')?.scrollTo({ top: 0 });
  }, [selected?.id, selected?.id==='details'||selected?.id==='tag'?selectionKey:null]);

  return (
    <WorkspacePanel id={inspectorPanelId} label="Inspector" title="Inspector"
      emptyDetails={selected?.id==='details'?emptyDetails:undefined}
      defaultDock="right" defaultSize={340} defaultOpen={tag != null}
      onDetach={selected?.id === 'tag' ? onDetachTag : undefined}>
      {views.length > 1 && (
        <div ref={tabs} className="level-inspector-tabs" role="tablist" aria-label="Inspector views">
          {views.map(({ id: view, label }, index) => (
            <button key={view} type="button" role="tab" id={id + '-' + view}
              title={{details:'Edit the selected placement or surface',tag:'Edit the definition used by all matching objects',scene:'Lighting, fog and rendering',forge:'Gameplay and live editing'}[view]}
              aria-selected={selected?.id === view} aria-controls={id + '-pane-' + view}
              tabIndex={selected?.id === view ? 0 : -1} onClick={() => state.select(view)}
              onKeyDown={event => {
                const next = event.key === 'Home' ? 0 :
                  event.key === 'End' ? views.length - 1 :
                  event.key === 'ArrowRight' ? (index + 1) % views.length :
                  event.key === 'ArrowLeft' ? (index + views.length - 1) % views.length : null;
                if (next === null) return;
                event.preventDefault();
                state.select(views[next].id);
                tabs.current?.querySelectorAll('button')[next]?.focus();
              }}>
              {label}
            </button>
          ))}
        </div>
      )}
      {views.map(({ id: view, content }) => (
        <div key={view} id={id + '-pane-' + view} className="level-inspector-view"
          role={views.length > 1 ? 'tabpanel' : undefined}
          aria-labelledby={views.length > 1 ? id + '-' + view : undefined}
          hidden={selected?.id !== view}>
          {content}
        </div>
      ))}
    </WorkspacePanel>
  );
}
