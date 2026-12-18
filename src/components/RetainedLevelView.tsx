import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { WorkspaceActivity } from './WorkspaceActivity';
import { EditorAudioScope } from './EditorAudio';

/** Park the editor without losing document/UI state. Only its expensive Canvas
 * subtree may be retired by the bounded warm-view policy. Closing the document
 * still performs ordinary disposal of the complete editor. */
function RetainedLevelView({id,active,graphicsResident=true,renderGraphics=true,children}:{id:string;active:boolean;graphicsResident?:boolean;renderGraphics?:boolean;children:ReactNode; parkedInputs?:readonly unknown[]}) {
  const slot = useRef<HTMLDivElement>(null);
  const [host] = useState(() => document.createElement('div'));
  const [parking] = useState(() => document.createDocumentFragment());
  const resident=renderGraphics&&(active||graphicsResident);
  const activity = useMemo(() => ({active,graphicsResident:resident,scope:`level:${id}`}),[id,active,resident]);
  useLayoutEffect(() => {
    host.className = 'gs-retained-level-content';
    host.dataset.levelProject = id;
    host.dataset.levelActivity = active ? 'active' : 'paused';
    host.dataset.levelGraphics = resident ? 'resident' : 'released';
    host.inert = !active;
    (active && slot.current ? slot.current : parking).appendChild(host);
    return () => { parking.appendChild(host); };
  },[id,active,resident,host,parking]);
  return <div ref={slot} className="gs-retained-level-slot" hidden={!active} data-level-project={id} data-level-active={active}>
    {createPortal(<WorkspaceActivity.Provider value={activity}><EditorAudioScope active={active}>{children}</EditorAudioScope></WorkspaceActivity.Provider>,host)}
  </div>;
}

// Only skip parent churn for a view already parked with the same inputs.
// Activation, graphics retirement and document changes always reach the editor.
export default memo(RetainedLevelView,(before,after)=>{
  const previous=before.parkedInputs, next=after.parkedInputs;
  return !before.active&&!after.active&&before.id===after.id&&
    before.graphicsResident===after.graphicsResident&&before.renderGraphics===after.renderGraphics&&
    !!previous&&!!next&&previous.length===next.length&&previous.every((v,i)=>Object.is(v,next[i]));
});
