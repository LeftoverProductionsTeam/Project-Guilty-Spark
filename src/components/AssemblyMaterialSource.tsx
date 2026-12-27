import {useState} from 'react';
import {assemblyMaterialOwner, type AssemblyViewportSource} from '../assemblyViewport';
import type {BspAssembly} from '../bspAssembly';
import {lookupTag, matchesSourceTag, type SourceTagIdentity} from '../editor';
import type {ViewportLibraryControls} from './ViewportAssetLibrary';
import BitmapPreview from './BitmapPreview';

/** The joined level uses a preserved source. Only an explicit action may
 * navigate to the separate editable map, never to its preview document. */
export default function AssemblyMaterialSource({selection,source,plan,library}:{
  selection:SourceTagIdentity;
  source:AssemblyViewportSource|null;
  plan?:BspAssembly|null;
  library?:ViewportLibraryControls;
}){
  const [layer,setLayer]=useState(0);
  const identity=source && plan && assemblyMaterialOwner(source,plan,selection.tagId);
  const map=source?.open.inspection;
  const shader=lookupTag(map?.tags,selection.tagId);
  if(!map || !source || !plan || !shader || !identity || identity.projectId!==selection.projectId ||
     identity.sha256!==selection.sha256 || identity.tagClass!==selection.tagClass || identity.path!==selection.path)
    return <p role="status">Choose a surface in Material Lens to see the current map's material.</p>;

  const document=library?.documents.find(row=>row.id===selection.projectId);
  const current=document?.history.current;
  const changed=current && !matchesSourceTag({project:current,inspection:document.inspection},selection);
  const layers=shader.references.flatMap(ref=>{
    const bitmap=lookupTag(map.tags,ref.targetId);
    return bitmap?.class==='bitm'?[{label:ref.label,bitmap}]:[];
  });
  const selected=layers[layer]??layers[0];
  const open=(tag=shader)=>library?.onOpenSourceTag(selection.projectId,tag.id,
    {...selection,tagId:tag.id,tagClass:tag.class,path:tag.path});

  return <section className="material-lens-assignment assembly-material-source" aria-label="Imported surface"
    data-testid="assembly-material-source" data-source-project={selection.projectId} data-source-sha={selection.sha256}
    data-shader-id={shader.id} data-shader-path={shader.path}>
    <strong>Imported from {plan.donorTitle}</strong>
    <span>{shader.path}</span>
    {selected && <>
      {layers.length>1 ? <select aria-label="Texture layer" value={layer} onChange={e=>setLayer(Number(e.target.value))}>
        {layers.map((image,i)=><option key={i} value={i}>{image.label}</option>)}
      </select> : <strong>{selected.label}</strong>}
      <BitmapPreview key={selected.bitmap.id} project={source.open.project} tagId={selected.bitmap.id}
        cube={/cube|reflection map/i.test(selected.label)}/>
      <small>{selected.bitmap.path}</small>
    </>}
    {changed ? <p role="status">The open map has a different source. Reconnect the original in BSP Connections.</p>
      : library && <>
        <small>The joined level uses a saved copy. Editing {plan.donorTitle} changes that map only.</small>
        {document?.history.dirty && <small>That map has unsaved edits. Opening it keeps your changes.</small>}
        <div className="row">
          <button type="button" disabled={library.busy} onClick={()=>void open()}>Open source material</button>
          {selected && <button type="button" disabled={library.busy} onClick={()=>void open(selected.bitmap)}>Open source bitmap</button>}
        </div>
      </>}
  </section>;
}
