import {PREFERRED_RUNTIME} from '../runtimeWorkbench';
import { modelImportHelp, modelImportScope, workshopModelExport } from '../modelImport';
import HeaderRuntime from './HeaderRuntime';
import ProjectSnapshots from './ProjectSnapshots';
import NativeTagOperations from './NativeTagOperations';
import SourceRecovery from './SourceRecovery';
import {useMapState} from '../mapSession';
import GeometryToolHandoff from './GeometryToolHandoff';
import MeshPartEditor from './MeshPartEditor';
import type { ShapeDraft } from '../plowMesh';
import { renderIndices } from '../haloGeometry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Bounds, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  ArrowRight,
  AudioLines,
  Box,
  Code2,
  Copy,
  FolderOpen,
  Globe2,
  Info,
  Network,
  Plus,
  Search,
  ShieldCheck,
  Upload,
  Users,
  Waypoints,
} from 'lucide-react';
import type { Bootstrap, MapInspection, MeshData, Project, Settings } from '../types';
import { call, native } from '../api';
import { formatNumber } from '../editor';
import { exportMeshObj, linkedCollisionSource } from '../haloObj';
import { workshopTextureExport } from '../ceScenery';
import { CollisionOverlay, type CollisionShape } from './ImportedMesh';
import { assetMeshScope } from '../mapDocuments';
import { exportMeshJms } from '../haloJms';
import { assembleSourceMeshes } from '../meshAssembly';
import type { MeshAssembly, MeshSnapMode, FaceDirection } from '../meshAssembly';
import { downloadLocalText } from '../exportHelpers';
import { reconcileSettingsDraft } from '../settings';
import { Empty, Notice, NumberField, PageTitle, Pill } from './ui';
import {useWorkspaceActivity} from './WorkspaceActivity';
function PreviewMesh({ mesh }: { mesh: MeshData }) {
  const g = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    if (mesh.uvs?.length === (mesh.positions.length / 3) * 2) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs ?? [], 2));
    }
    if (mesh.normals?.length === mesh.positions.length) {
      g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals ?? [], 3));
    } else {
      g.computeVertexNormals();
    }
    g.setIndex(renderIndices(mesh));
    for (const part of mesh.parts ?? []) {
      // Preserve real material-group boundaries for future texture assignment.
      if (part.indexStart >= 0 && part.indexCount > 0 && part.indexStart + part.indexCount <= mesh.indices.length) {
        g.addGroup(part.indexStart, part.indexCount, 0);
      }
    }
    return g;
  }, [mesh]);
  useEffect(() => () => g.dispose(), [g]);
  return (
    <mesh geometry={g}>
      <meshStandardMaterial color="#78b7bc" roughness={0.6} side={THREE.DoubleSide} />
    </mesh>
  );
}
export function Assets({
  project,
  inspection,
  meshes,
  onImport,
  onImportRevised,
  onApplyShapeDraft,
  onPlace,
}: {
  project: Project;
  inspection?: MapInspection | null;
  meshes: Record<string, MeshData>;
  onImport: () => void;
  onImportRevised:(handoffId:string,sha256:string)=>Promise<{count:number;assetId:string}>;
  onApplyShapeDraft: (draft: ShapeDraft) => boolean;
  onPlace: (assetId: string) => void;
}) {
  const activity=useWorkspaceActivity();
  const modelAssets=useMemo(()=>project.assets.filter(asset=>asset.kind==='obj'),[project.assets]);
  const placementCounts=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const object of project.scene)if(object.assetId)counts.set(object.assetId,(counts.get(object.assetId)??0)+1);
    return counts;
  },[project.scene]);
  const [partOpen,setPartOpen]=useState<boolean|null>(project.shapeDraft?true:null);
  const [chosen, setChosen] = useState<string | null>(modelAssets[0]?.id ?? null);
  const [exchangeFeedback, setExchangeFeedback] = useState<React.ReactNode>(null);
  const [exportingObj,setExportingObj]=useState(false);
  const [artworkSelection,setArtworkSelection]=useState<string|null>(null);
  const [movingAssetId,setMovingAssetId] = useState('');
  const [alignMode,setAlignMode] = useState<MeshSnapMode>('face');
  const [alignFace,setAlignFace] = useState<FaceDirection>('x+');
  const [targetVertex,setTargetVertex] = useState(0);
  const [movingVertex,setMovingVertex] = useState(0);
  const [weldSeams,setWeldSeams] = useState(false);
  const [assembly,setAssembly] = useState<{targetId:string;movingId:string;result:MeshAssembly}|null>(null);
  const [assemblyError,setAssemblyError] = useState('');
  const asset = modelAssets.find((a) => a.id === chosen) ?? modelAssets.at(-1);
  const mesh = asset ? meshes[asset.id] : undefined;
  const compatible = project.assets.filter(a=>a.id!==asset?.id && !!meshes[a.id]);
  const movingAsset = compatible.find(a=>a.id===movingAssetId);
  const displayedAssembly = assembly && assembly.targetId === asset?.id && assembly.movingId === movingAssetId
    ? assembly.result : null;
  const collisionKey=JSON.stringify([project.id,project.source?.sha256,asset?.id,asset?.sha256]);
  useEffect(()=>setArtworkSelection(null),[collisionKey]);
  const includeArtwork=!!mesh?.artworkSha256&&native&&artworkSelection===collisionKey;
  const {impact,parts:exportParts}=asset&&mesh?workshopTextureExport(project,asset,mesh):{};
  const assignedCount=Object.keys(exportParts??{}).length;
  const [physics,setPhysics]=useState<{key:string;shape?:CollisionShape&{linked:boolean};error?:string}|null>(null);
  const currentPhysics=physics?.key===collisionKey&&!displayedAssembly?physics:null;
  const collision=currentPhysics?.shape;
  const checking=!!currentPhysics&&!collision&&!currentPhysics.error;
  useEffect(()=>{setPhysics(null);},[collisionKey,displayedAssembly]);
  async function toggleCollision(){
    if(!asset||checking)return;
    if(collision){setPhysics(null);return;}
    const request={key:collisionKey};
    setPhysics(request);
    try{
      const shape=await call<CollisionShape&{linked:boolean}>('preview_imported_collision',{
        projectId:project.id,assetId:asset.id,sourceSha256:asset.sha256,scale:[1,1,1],rotation:[0,0,0],
      });
      setPhysics(value=>value===request?{...request,shape}:value);
    }catch(reason){setPhysics(value=>value===request?{...request,error:String(reason)}:value);}
  }
  function calculateAssembly() {
    try {
      if (!asset || !mesh || !movingAsset) throw new Error('Choose two imported meshes with available geometry');
      const result=assembleSourceMeshes(mesh,meshes[movingAsset.id],{
        mode:alignMode,face:alignFace,targetVertex,movingVertex,
      },weldSeams);
      setAssembly({targetId:asset.id,movingId:movingAsset.id,result});
      setAssemblyError('');
    } catch(error) {
      setAssembly(null);setAssemblyError(String(error));
    }
  }
  function saveJms(source:MeshData,label:string,kind:'model'|'bsp-candidate') {
    try {
      const result=exportMeshJms(source,kind);
      downloadLocalText(`${label.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,48)}.jms`,result.text,'text/plain');
      setExchangeFeedback(<>
        Saved JMS source with {result.triangles} triangles and {result.materials.length} {result.materials.length===1?'material':'materials'}.
        {result.renamedMaterials.length>0 && <details>
          <summary>Changed material names ({result.renamedMaterials.length})</summary>
          Match each shader to its exported name before building.
          {result.renamedMaterials.map(([original,name])=><div key={original} style={{overflowWrap:'anywhere'}}>
            <bdi>{original}</bdi> → <code>{name}</code>
          </div>)}
        </details>}
      </>);
    } catch(error) {setExchangeFeedback(`JMS export rejected: ${String(error)}`);}
  }
  return (
    <div className="workshop-page">
      <PageTitle
        description="Import a model, check its shape and edit its materials."
        actions={
          <>
            <button onClick={()=>setPartOpen(open=>!open)} aria-expanded={partOpen===true}>{partOpen?'Close shape & paint':'Shape & paint'}</button>
            <button disabled={!asset || !mesh || !activity.active}
              title={asset && mesh ? 'Place ' + asset.name + ' at the center of the Level Editor view' : 'Select a model with available geometry'}
              onClick={() => asset && mesh && onPlace(asset.id)}>
              <Box size={15} />
              Place in scene
            </button>
            <button className="primary" title={modelImportHelp} onClick={onImport}>
              <Upload size={15} />
              Import model
            </button>
          </>
        }
      />
      <Notice tone="info">
        {modelImportHelp} {modelImportScope}
        <br/>CE scenery requires closed, outward-facing geometry with complete UVs, up to 4,096 triangles and 65,535 vertices.
        Keep each scaled and rotated model within ±64 Halo units of its origin on each axis.
        Assign a Halo shader per material in {project.quickForge?'Custom model.':'Inspector → Details on a compatible CE source target.'}
      </Notice>
      {partOpen!==null && <MeshPartEditor key={project.shapeDraft?.id ?? "new"} selectedMesh={mesh} visible={partOpen}
        draft={project.shapeDraft} projectId={project.id} inspection={inspection} onApplyDraft={onApplyShapeDraft} /> }
      {modelAssets.length ? (
        <div className="asset-layout">
          <div className="surface asset-list">
            {modelAssets.map((a) => (
              <button
                key={a.id}
                data-asset-id={a.id}
                className={a.id === asset?.id ? 'asset-item selected' : 'asset-item'}
                onClick={() => {setChosen(a.id);setAssembly(null);setAssemblyError('');}}
              >
                <Box size={21} />
                <span>
                  <strong>{a.name}</strong>
                  <small>{formatNumber(a.triangles)} triangles · {placementCounts.get(a.id)?formatNumber(placementCounts.get(a.id)!)+' placed':'In library'}{meshes[a.id]?.artworkDetailRepeat?' · '+meshes[a.id].artworkDetailRepeat+'× detail':''}</small>
                </span>
                <Pill>OBJ</Pill>
              </button>
            ))}
          </div>
          <div className="asset-preview surface">
            {mesh&&activity.graphicsResident ? (
              <Canvas frameloop={activity.active?'demand':'never'} camera={{ position: [8, -8, 8], up: [0, 0, 1], fov: 50 }}>
                <color attach="background" args={['#101820']} />
                <ambientLight intensity={1.6} />
                <directionalLight position={[10, -10, 20]} intensity={2} />
                <Bounds fit clip observe margin={1.5}>
                  <PreviewMesh mesh={displayedAssembly?.mesh ?? mesh} />
                  {collision&&<CollisionOverlay shape={collision}/>}
                </Bounds>
                <OrbitControls makeDefault />
              </Canvas>
            ) : (
              <div className="loading">Loading geometry…</div>
            )}
            <span className="asset-preview-label">{displayedAssembly ? 'Source mesh assembly · not compiled BSP' : 'Imported geometry'} · drag to orbit</span>
          </div>
          <div className="surface asset-details">
            <div className="section-label">Mesh inspection</div>
            <h3>{asset?.name}</h3>
            {mesh?.transferOrigin&&!displayedAssembly&&<details>
              <summary>Halo 2 source · {!mesh.artworkSha256?'No saved texture':
                mesh.transferOrigin.endsWith(' '+mesh.artworkSha256+'\n')?'Original image data':'Replacement image data'}</summary>
              <small>Source details from the OBJ. Image numbers start at 1 here.</small>
              <div style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>
                {mesh.transferOrigin.replace(/^# /gm,'').replace(/ image (\d+) payload /,(_,index:string)=>' image '+(Number(index)+1)+' payload ')}
                {mesh.artworkSha256&&'Saved image SHA-256 '+mesh.artworkSha256}
              </div>
            </details>}
            {native&&mesh&&!displayedAssembly&&<>
              <button type="button" disabled={checking} aria-pressed={!!collision} onClick={toggleCollision}>
                {checking?'Checking collision…':collision?'Hide collision':'Show collision'}
              </button>
              {collision&&<small role="status">Gold outline · {collision.linked?'Linked collision':'From visible geometry'} · {collision.indices.length/3} triangles</small>}
              {currentPhysics?.error&&<small role="alert">{currentPhysics.error}</small>}
            </>}
            <dl>
              <dt>Vertices</dt>
              <dd>{formatNumber(asset?.vertices ?? 0)}</dd>
              <dt>Triangles</dt>
              <dd>{formatNumber(asset?.triangles ?? 0)}</dd>
              <dt>UV data</dt>
              <dd>{asset?.hasUvs ? 'Preserved in preview geometry' : 'Not found'}</dd>
              <dt>Materials</dt>
              <dd>{asset?.materials.length ?? 0} named</dd>
            </dl>
            {asset?.materials.map((m) => (
              <Pill key={m}>{m}</Pill>
            ))}
            <div className="section-label">Geometry exchange</div>
            {asset&&<GeometryToolHandoff key={asset.id} projectId={project.id} assetId={asset.id} onImport={async (handoffId, sha256) => {
              const revised = await onImportRevised(handoffId, sha256);
              setChosen(revised.assetId);
              setAssembly(null);
              setAssemblyError('');
              return revised;
            }}/>}
            {native&&mesh?.artworkSha256&&<label>
              <input type="checkbox" disabled={exportingObj} checked={includeArtwork}
                onChange={event=>setArtworkSelection(event.target.checked?collisionKey:null)}/>
              Include the saved texture{mesh.artworkDetailRepeat?' and '+mesh.artworkDetailRepeat+'× detail':''}{impact?` and ${impact[1]} impact material`:assignedCount?` with ${assignedCount} material assignment${assignedCount===1?'':'s'}`:''} in the Spark OBJ
            </label>}
            <button type="button" className="small-button" disabled={!mesh || !asset || exportingObj} title="Save the mesh with its material names and any linked Spark collision." onClick={async () => {
              try {
                if (!asset || !mesh) throw new Error('Select an imported source asset');
                setExportingObj(true);
                const hull=native?await call<MeshData|null>('asset_linked_collision',{id:project.id,...assetMeshScope(project,asset)}):null;
                const parts=mesh.artworkDetailRepeat&&asset.materials.length===1
                  ? {[asset.materials[0]]:impact?.[0]??'-'}:exportParts;
                const result=exportMeshObj(mesh,asset.name,includeArtwork?impact?.[0]:undefined,
                  includeArtwork?parts:undefined);
                const name='gs_asset_'+asset.id.slice(0,8);
                const obj=result.text+(hull?linkedCollisionSource(hull):"");
                const output=await workshopModelExport({name,obj},mesh.artworkSha256,
                  includeArtwork?()=>call<import('../haloDds').SavedArtworkLayers>('asset_linked_artwork',
                    {id:project.id,...assetMeshScope(project,asset),includeDetail:true}):undefined,mesh.artworkDetailSha256);
                downloadLocalText(output.name+'.obj',output.obj);
                setArtworkSelection(null);
                setExchangeFeedback(`Exported ${result.triangles} triangles in ${result.groups} surface ${result.groups===1?'group':'groups'}. ${hull?'Linked collision included. ':''}${includeArtwork?'Saved texture included. New CE placements restore the saved texture on matching parts. Assign other shaders in Details.':'Assign shaders after import.'}`);
              } catch (error) { setExchangeFeedback(`OBJ export rejected: ${String(error)}`); }
              finally {setExportingObj(false);}
            }}>{exportingObj?'Checking model…':'Export selected mesh OBJ'}</button>
            <button type="button" className="small-button" disabled={!mesh || !asset} title="Save JMS 8200 source geometry. Run the actual target Halo compiler to produce tags and verified collision."
              onClick={() => { if(asset && mesh) saveJms(mesh,`gs_asset_${asset.id.slice(0,8)}`,'model'); }}>
              Export selected mesh JMS source
            </button>
            {exchangeFeedback && <div className="subtle" role="status">{exchangeFeedback}</div>}
            <p className="subtle">Use Import model in another project to open the OBJ. Spark keeps linked collision and group impacts even without the texture. Assign a visible shader after importing an untextured copy.</p>
            <div className="section-label">Mesh-to-mesh snap &amp; seam welding</div>
            <p className="subtle">Select two user-imported source meshes. Face snapping is optional and explicit; welding only accepts matching, opposite-facing <strong>open</strong> edges with compatible UVs/normals.</p>
            <div className="mesh-assembly-controls">
              <label>Moving mesh
                <select aria-label="Moving source mesh" value={movingAssetId} onChange={e=>{setMovingAssetId(e.target.value);setAssembly(null);setAssemblyError('');}}>
                  <option value="">Choose a second asset</option>
                  {compatible.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label>Alignment
                <select aria-label="Mesh snap mode" value={alignMode} onChange={e=>{setAlignMode(e.target.value as MeshSnapMode);setAssembly(null);}}>
                  <option value="face">Snap bounding faces</option>
                  <option value="vertex">Snap exact vertex coordinates</option>
                </select>
              </label>
              {alignMode==='face' ? <label>Target face
                <select aria-label="Target mesh face" value={alignFace} onChange={e=>{setAlignFace(e.target.value as FaceDirection);setAssembly(null);}}>
                  {(['x+','x-','y+','y-','z+','z-'] as FaceDirection[]).map(face=><option key={face} value={face}>{face}</option>)}
                </select>
              </label> : <>
                <label>Target vertex index
                  <input type="number" aria-label="Target vertex index" min={0} step={1} value={targetVertex}
                    onChange={e=>{setTargetVertex(Number(e.target.value));setAssembly(null);}} />
                </label>
                <label>Moving vertex index
                  <input type="number" aria-label="Moving vertex index" min={0} step={1} value={movingVertex}
                    onChange={e=>{setMovingVertex(Number(e.target.value));setAssembly(null);}} />
                </label>
              </>}
              <label className="mesh-assembly-check"><input type="checkbox" aria-label="Weld matching open boundary edges"
                checked={weldSeams} title="Opt-in welding requires matching open boundary edges and compatible normals and UVs; closed BSP solids cannot be unioned safely by this tool." onChange={e=>{setWeldSeams(e.target.checked);setAssembly(null);}} />
                Weld compatible open seams (optional)</label>
              <button type="button" className="small-button" title="Compute an in-memory mesh alignment and optional seam weld, with topology reports before any export. No original file is changed." disabled={!mesh||!movingAsset} onClick={calculateAssembly}>
                Preview aligned source
              </button>
            </div>
            {assemblyError && <p className="mesh-assembly-error" role="alert">{assemblyError}</p>}
            {displayedAssembly && <div className="mesh-assembly-result" role="status">
              <p>{displayedAssembly.alignment.description}. Shift: {displayedAssembly.alignment.translation.map(v=>v.toFixed(3)).join(', ')}.</p>
              <p>{displayedAssembly.topology.triangles} triangles · {displayedAssembly.topology.boundaryEdges} open edges · {displayedAssembly.weldedEdges} seam edges joined</p>
              <div className="mesh-assembly-actions">
                <button className="small-button" onClick={()=>{
                  try {
                    const obj=exportMeshObj(displayedAssembly.mesh,`gs_joined_${asset?.name??'mesh'}`);
                    downloadLocalText('gs_aligned_meshes.obj',obj.text);
                    setExchangeFeedback(`Exported aligned OBJ with ${obj.groups} surface groups. Target and moving mesh names have separate prefixes.`);
                  } catch(error){setExchangeFeedback(`Assembly OBJ export rejected: ${String(error)}`);}
                }}>Export aligned OBJ</button>
                <button className="small-button" onClick={()=>saveJms(displayedAssembly.mesh,'gs_aligned_meshes','model')}>Export aligned JMS source</button>
                <button className="small-button" onClick={()=>saveJms(displayedAssembly.mesh,'gs_bsp_candidate','bsp-candidate')}>Export sealed BSP JMS candidate</button>
              </div>
              {displayedAssembly.warnings.map((w,i)=><p key={i} className="subtle">{w}</p>)}
            </div>}
            <div className="section-label">Integrity</div>
            <code className="checksum">{asset?.sha256}</code>
            <p className="subtle">
              Source geometry is copied into the project. It is not yet compiled into Halo asset tags.
            </p>
          </div>
        </div>
      ) : (
        <Empty icon={<Box size={32} />} title="Your geometry belongs here">
          Import a static model to inspect its mesh and place it in a 3D scene.
          <button className="primary" title={modelImportHelp} onClick={onImport}>
            <Plus size={15} />
            Import your first mesh
          </button>
        </Empty>
      )}
    </div>
  );
}
export function Scenario({ inspection, onWorld, onTag, onFirefight, projectId, project, dirty=false }: { inspection: MapInspection | null; onWorld: () => void; onTag?: (id:number) => void; onFirefight?: () => void; projectId?: string; project?:Project|null;dirty?:boolean }) {
  const tags=useMemo(()=>new Map((inspection?.tags??[]).map(tag=>[tag.id,tag] as const)),[inspection]);
  const stateName=(value:number)=>['None','Sleeping','Alert','Repeat position','Loop positions','Loop back and forth','Random loop','Move randomly','Guard','Guard position','Search','Flee'][value]??'Unknown state '+value;
  const scope=projectId??inspection?.sha256??'scenario-empty';
  const [query,setQuery]=useMapState(scope,'scenario.query','');
  const [chosen,setChosen]=useMapState(scope,'scenario.selection',0);
  const encounters =
    inspection?.encounters.filter((e) => e.name.toLowerCase().includes(query.toLowerCase())) ?? [];
  const active = encounters[chosen] ?? encounters[0];
  const details=active?.details;
  const unreadable=(code:string)=>inspection?.diagnostics.some(problem=>problem.code===code);
  return (
    <div className="scenario-page">
      <PageTitle
        description="Author encounters, placements and mission source. Inspect the compiled map below."
        actions={<>
          <button onClick={onWorld} title="Open this map in the Level Editor to select and move placements."><Waypoints size={15} />Open placements</button>
          {project&&<button type="button" title="Open this map’s source recovery, HaloScript editing and native rebuild controls. Editable source must be recovered first."
            onClick={()=>window.dispatchEvent(new CustomEvent('guilty-spark-runtime-tool',{detail:{projectId:project.id,actionId:'workingScripts'}}))}><Code2 size={15}/>Campaign source &amp; scripts…</button>}
          {onFirefight&&<button onClick={onFirefight} title="Open Firefight authoring for this project. Native builds require a supported editable source level.">Wave rules</button>}
        </>}
      />
      <dl className="scenario-stats" aria-label="Compiled scenario summary">
        {([
          ['Encounters',!inspection?'—':unreadable('AI_ENCOUNTERS_UNREADABLE')?'Unavailable':inspection.encounters.length],
          ['Squads',!inspection?'—':unreadable('AI_ENCOUNTERS_UNREADABLE')||unreadable('AI_SQUADS_UNREADABLE')?'Unavailable':inspection.encounters.reduce((n,e)=>n+e.squads.length,0)],
          ['Scripts',!inspection?'—':unreadable('SCRIPTS_UNREADABLE')?'Unavailable':inspection.scripts.length],
          ['Player starts',!inspection?'—':unreadable('PLAYER_SPAWNS_UNREADABLE')?'Unavailable':inspection.objects.filter(o=>o.kind==='Player spawn').length],
        ] as const).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        <div className="scenario-summary-note">Compiled definitions · not live AI</div>
      </dl>
      {project&&project.builds.some(build=>build.status==='validated')?<section className="scenario-source" aria-label="Native source authoring">
        <div className="scenario-section-heading"><div><h2>Native source editor</h2><p>Choose a task, review its changes, then accept and rebuild.</p></div><Pill>Originals protected</Pill></div>
        <NativeTagOperations project={project} dirty={dirty} onLevelEditor={onWorld} workspace/>
      </section>:<Notice tone="info">Native source editing becomes available after a supported source build. Use Campaign source &amp; scripts to recover source or configure a build.</Notice>}
      <section className="scenario-inspection" aria-label="Compiled map inspection">
      <div className="scenario-section-heading"><div><h2>Compiled map inspection</h2><p>Read the map’s stored definitions. Rebuild accepted source edits to update these values.</p></div><Pill>Read only</Pill></div>
      <details className="forge-details">
        <summary>Native player loadouts · {inspection?.playerStartingProfiles?.length??'Unavailable'}</summary>
        <p className="subtle">Stored scenario equipment, separate from the engine's player profile and saves. Game mode and scripts decide which loadout is used.</p>
        {inspection?.playerStartingProfiles?.map((profile,index)=><details className="forge-details" key={index}>
          <summary>{profile.name||'Profile '+(index+1)} · Health {profile.health} · Shields {profile.shields}</summary>
          {([['Primary',profile.primaryWeaponTagId,profile.primaryLoaded,profile.primaryReserved],['Secondary',profile.secondaryWeaponTagId,profile.secondaryLoaded,profile.secondaryReserved]] as const).map(([label,id,loaded,reserved])=>{
            const weapon=id===null?undefined:tags.get(id);
            return <div key={label}><strong>{label}</strong> · {weapon?.path??(id===null?'None':'Unavailable weapon')} · Loaded {loaded} · Reserve {reserved}
              <button disabled={!weapon||!onTag} onClick={()=>weapon&&onTag?.(weapon.id)}>Inspect {label.toLowerCase()} weapon</button>
            </div>;
          })}
          <p className="subtle">Grenades: fragmentation {profile.fragmentationGrenades} · plasma {profile.plasmaGrenades} · extra native types {profile.grenadeType2}/{profile.grenadeType3}</p>
        </details>)}
        {inspection?.playerStartingProfiles==null&&<p className="subtle">Native loadout details are unavailable. Older inspections need to be refreshed; unreadable native data is reported in map diagnostics.</p>}
        {inspection?.playerStartingProfiles?.length===0&&<p className="subtle">No player starting profiles are stored in this scenario.</p>}
      </details>
      <div className="scenario-columns">
        <section className="surface">
          <div className="section-heading">
            <h3>Encounter hierarchy</h3>
            <Pill>Read only</Pill>
          </div>
          <div className="panel-search">
            <Search size={14} />
            <input
              aria-label="Search encounters"
              placeholder="Find an encounter…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setChosen(0);
              }}
            />
          </div>
          <div className="encounter-list">
            {encounters.map((e, i) => (
              <button
                key={e.name + i}
                className={e === active ? 'selected' : ''}
                onClick={() => setChosen(i)}
              >
                <Users size={14} />
                <span>{e.name}</span>
                <Pill>{e.squads.length}</Pill>
              </button>
            ))}
            {!encounters.length && <p className="subtle">No indexed encounters match this map or search.</p>}
          </div>
        </section>
        <section className="surface">
          <div className="section-label">Selected encounter</div>
          <h2>{active?.name ?? 'No encounter selected'}</h2>
          {active && (
            <>
              <Pill>Team {active.team}</Pill>
              <h3 className="spaced">Squads</h3>
              {details?<>
                <p className="subtle">Scenario flag: {details.flags&1?'not initially created':'initial creation allowed'} · BSP index: {details.manualBspIndex===-1?'automatic':details.manualBspIndex}. Native definitions, not live AI telemetry.</p>
                {details.squads.map((s,i)=>{
                  const actor=s.actorVariantTagId===null?undefined:tags.get(s.actorVariantTagId);
                  return <details className="forge-details" key={i}>
                    <summary>{s.name||'Unnamed squad '+(i+1)} · Normal {s.normalCount} / Legendary {s.insaneCount} · {s.startingLocations.length} starts</summary>
                    <code className="wrap-code">{actor?.path??'No resolved squad actor; inspect per-start overrides.'}</code>
                    <button disabled={!actor||!onTag} onClick={()=>actor&&onTag?.(actor.id)} title="Open this map's native actor variant in Tag editor.">Inspect squad actor</button>
                    <p className="subtle">Initial: {stateName(s.initialState)} · Return: {stateName(s.returnState)}</p>
                    <details><summary>Native tactical groups · {s.firingGroups?'6 contexts':'unavailable'}</summary>{s.firingGroups?Object.entries(s.firingGroups).map(([mode,mask])=><p key={mode} className="subtle">{mode.replace(/[A-Z]/g,c=>' '+c.toLowerCase())}: {Array.from({length:26},(_,i)=>i).filter(i=>mask&(1<<i)).map(i=>String.fromCharCode(65+i)).join(', ')||'none'}</p>):<p className="subtle">Tactical group telemetry is unavailable; reopen the map to read it.</p>}</details>
                    <details><summary>Native movement positions · {s.movePositions?.length??'unavailable'}</summary>{s.movePositions?s.movePositions.map((point,index)=><p className="subtle" key={index}>Point {index}: {point.position.map(v=>v.toFixed(3)).join(', ')} · {(point.facing*180/Math.PI).toFixed(1)}° · weight {point.weight} · wait {point.waitSeconds.join('–')}seconds · sequence {point.sequenceId}</p>):<p className="subtle">Movement position telemetry is unavailable in this inspection; reopen the map to read it.</p>}</details>
                    <details><summary>Starting positions · {s.startingLocations.length}</summary>
                      {s.startingLocations.map((location,index)=>{
                        const target=location.actorVariantTagId===null?undefined:tags.get(location.actorVariantTagId);
                        return <div key={index} className="squad-row"><div>
                          <code>{location.position.map(value=>value.toFixed(3)).join(', ')}</code>
                          <p className="subtle">Facing {(location.facing*180/Math.PI).toFixed(1)}° · {location.flags&1?'Required':'Optional'} · {location.actorPaletteIndex===-1?'Squad actor':target?.path??'Unresolved actor override'} · {location.commandList===-1?'No command list':'Command list '+location.commandList}</p>
                          {location.actorPaletteIndex!==-1&&<button disabled={!target||!onTag} onClick={()=>target&&onTag?.(target.id)}>Inspect starting actor</button>}
                        </div></div>;
                      })}
                    </details>
                  </details>;
                })}
                <details><summary>Firing positions · {details.firingPositions.length}</summary>
                  {details.firingPositions.map((position,index)=><div key={index} className="squad-row"><code>{position.position.map(value=>value.toFixed(3)).join(', ')}</code><span>Group {position.groupIndex} · Cluster {position.clusterIndex===-1?'unassigned':position.clusterIndex} · Surface index {position.surfaceIndex}</span></div>)}
                </details>
                <p className="subtle">Stored positions do not prove valid collision, navigation or actual actor behavior.</p>
              </>:<>
                {active.squads.map((s,i)=><div className="squad-row" key={i}><Users size={14}/><span>{s||'Unnamed squad '+(i+1)}</span><Pill>Source name</Pill></div>)}
                <p className="subtle">Native squad details are unavailable in this inspection. See the map diagnostics; missing data is not reported as zero actors.</p>
              </>}
            </>
          )}
          <Notice tone="info">
            Original Halo PC multiplayer does not automatically synchronize arbitrary AI. Native runtimes need
            separate protocol and multi-client validation.
          </Notice>
        </section>
        <section className="surface">
          <div className="section-heading">
            <h3>Script index</h3>
            <Pill>Compiled metadata</Pill>
          </div>
          <div className="script-list">
            {inspection?.scripts.map((s, i) => (
              <div key={i}>
                <Code2 size={13} />
                <span>{s.name}</span>
                <code>
                  {s.scriptType}:{s.returnType}
                </code>
              </div>
            ))}
          </div>
        </section>
      </div>
      </section>
    </div>
  );
}
export function Preservation({ project, inspection, edit,readOnly,onBeforeSave,onRestore }: { project: Project; inspection: MapInspection|null; edit: (p: Project, d: string) => void;readOnly:boolean;onBeforeSave:()=>Promise<void>;onRestore:(snapshotId:string,sha256:string)=>Promise<void> }) {
  const v = project.provenance;
  return (
    <div className="preservation-page">
      <PageTitle
        description="A record of the creator, community, source, and permission to preserve their work."
      />
      <div className="preservation-columns">
        <SourceRecovery project={project} inspection={inspection}/>
        <ProjectSnapshots project={project} readOnly={readOnly} onBeforeSave={onBeforeSave} onRestore={onRestore}/>
        <section className="surface metadata-form">
          <div className="section-heading">
            <h3>Archive record</h3>
            <Pill>Saved with project</Pill>
          </div>
          <label>
            Original mod title
            <input
              value={project.title}
              maxLength={200}
              onChange={(e) => edit({ ...project, title: e.target.value }, 'Update project title')}
            />
          </label>
          <div className="form-grid">
            <label>
              Creator
              <input
                placeholder="e.g. Fonzie / Fonzeh"
                value={v.creator}
                maxLength={256}
                onChange={(e) =>
                  edit(
                    { ...project, provenance: { ...v, creator: e.target.value } },
                    'Update creator attribution',
                  )
                }
              />
            </label>
            <label>
              Community / source
              <input
                placeholder="e.g. MacGamingMods"
                value={v.community}
                maxLength={256}
                onChange={(e) =>
                  edit(
                    { ...project, provenance: { ...v, community: e.target.value } },
                    'Update source community',
                  )
                }
              />
            </label>
            <label>
              Release year
              <input
                type="number"
                placeholder="Unknown"
                min={1990}
                max={2100}
                value={v.releaseYear ?? ''}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (!e.target.value || (Number.isInteger(n) && n >= 1990 && n <= 2100))
                    edit(
                      { ...project, provenance: { ...v, releaseYear: e.target.value ? n : null } },
                      'Update release year',
                    );
                }}
              />
            </label>
            <label>
              Original runtime
              <input readOnly value={project.source?.engine ?? 'Asset workspace'} />
            </label>
          </div>
          <label>
            Description
            <textarea
              rows={4}
              maxLength={10000}
              value={v.description}
              onChange={(e) =>
                edit(
                  { ...project, provenance: { ...v, description: e.target.value } },
                  'Update archive description',
                )
              }
            />
          </label>
          <label>
            Source URL
            <input
              placeholder="https://…"
              maxLength={2048}
              value={v.sourceUrl}
              onChange={(e) =>
                edit({ ...project, provenance: { ...v, sourceUrl: e.target.value } }, 'Update source URL')
              }
            />
          </label>
          <label>
            Attribution &amp; permissions
            <textarea
              rows={3}
              placeholder="Record the creator’s permissions. Import does not authorize redistribution."
              maxLength={10000}
              value={v.permissions}
              onChange={(e) =>
                edit(
                  { ...project, provenance: { ...v, permissions: e.target.value } },
                  'Update permissions record',
                )
              }
            />
          </label>
        </section>
        <aside>
          <section className="surface">
            <ShieldCheck size={26} className="accent" />
            <h3>Preserved at the source</h3>
            <p className="subtle">
              The original map and its checksum stay attached to this project. Editor changes are stored
              separately.
            </p>
            <div className="section-label">SHA-256</div>
            <code className="checksum">{project.source?.sha256 ?? 'No Halo source cache'}</code>
            <div className="section-label">Original path</div>
            <code className="path-text">{project.source?.originalPath ?? 'Asset workspace'}</code>
            {project.source?.archive && (
              <>
                <div className="section-label">Preserved archive provenance</div>
                <code className="path-text">{project.source.archive.originalPath}</code>
                <code className="path-text">{project.source.archive.entryPath}</code>
                <code className="checksum">{project.source.archive.sha256}</code>
              </>
            )}
            {project.source?.resourceDirectory && (
              <>
                <div className="section-label">Source resource directory</div>
                <code className="path-text">{project.source.resourceDirectory}</code>
              </>
            )}
            {Object.entries(project.source?.resourceSha256 ?? {}).map(([name, hash]) => (
              <div key={name}>
                <div className="section-label">{name} SHA-256</div>
                <code className="checksum">{hash}</code>
              </div>
            ))}
          </section>
          <section className="surface restoration-note">
            <Pill tone="amber">Flagship restoration · pending</Pill>
            <h3>Zombie Apocalypse</h3>
            <p>
              Imported candidates retain their actual cache family and creator attribution. Restoration
              requires a validated build, official package metadata, and an in-game MCC load test.
            </p>
            <small>No acceptance result has been simulated.</small>
          </section>
        </aside>
      </div>
    </div>
  );
}
export function Preferences({
  data,
  onApply,
  onAction,
  onRuntimes,
  embedded=false,
  onSetupFlavor,
  undoLimit=100,onUndoLimit,
}: {
  data: Bootstrap;
  onApply: (s: Settings) => Promise<void>;
  onAction: (f: () => Promise<unknown>, s?: string) => Promise<void>;
  onRuntimes: () => void;
  embedded?: boolean;
  onSetupFlavor?: (flavor: import('../runtimeWorkbench').OpenCeFlavor) => void;
  undoLimit?:number;onUndoLimit?:(limit:number)=>void;
}) {
  const [draft, setDraft] = useState(data.settings);
  type FolderCheck={path:string;message:string;hasGlobals?:boolean};
  const [pathChecks,setPathChecks]=useState<Record<string,FolderCheck>>({});
  const [applying,setApplying]=useState(false);
  const [copying,setCopying]=useState(false);
  const [cachedCopy,setCachedCopy]=useState<{source:string;path:string}|null>(null);
  const showingCopy=cachedCopy && draft.invaderDirectory===cachedCopy.path;
  const [applyError,setApplyError]=useState('');
  const tagInput=useRef<HTMLInputElement>(null);
  const currentDraft=useRef(draft);
  currentDraft.current=draft;
  const partialTags=pathChecks.hekTagsDirectory?.path===draft.hekTagsDirectory&&
    pathChecks.hekTagsDirectory?.hasGlobals===false&&draft.hekTagsDirectory!==data.settings.hekTagsDirectory;
  async function checkPath(key:keyof Settings,value:string){
    const pending={path:value,message:'Checking folder…'};
    setPathChecks(old=>({...old,[key]:pending}));
    let result:FolderCheck;
    try{
      const report=await call<string|{hasGlobals:boolean;message:string}>('validate_setting_path',{key,path:value});
      result={path:value,...(typeof report==='string'?{message:report}:report)};
    }catch(e){result={path:value,message:String(e)};}
    setPathChecks(old=>old[key]===pending?{...old,[key]:result}:old);
    return result;
  }
  async function applyPreferences(allowPartial=false){
    if(applying||copying)return;
    setApplying(true);setApplyError('');
    try{
      const tags=draft.hekTagsDirectory;
      if(native&&tags&&tags!==data.settings.hekTagsDirectory){
        const checked=await checkPath('hekTagsDirectory',tags);
        if(currentDraft.current!==draft){setApplyError('Preferences changed during the check. Review and apply again.');return;}
        if(!checked.hasGlobals&&!(allowPartial&&checked.hasGlobals===false)){
          setApplyError('Preferences not applied. Review Editable Halo Tags.');
          tagInput.current?.focus();
          return;
        }
      }
      await onApply(draft);
    }catch(e){setApplyError(String(e));}
    finally{setApplying(false);}
  }
  const previousSettings = useRef(data.settings);
  useEffect(() => {
    const previous = previousSettings.current;
    setDraft((current) => reconcileSettingsDraft(current, previous, data.settings));
    previousSettings.current = data.settings;
  }, [data.settings]);
  const rows: [keyof Settings, string, string][] = [
    ['hekDirectory', 'Map Builder', 'The Halo editing program that turns your level into a playable map. Select the kit folder containing tool.exe, e.g. SteamLibrary\\steamapps\\common\\HCEEK.'],
    ['hekTagsDirectory', 'Editable Halo Tags', 'Game data describing weapons, vehicles, textures and level settings. Choose a legal editable tags folder, e.g. HaloProjects\\MyTagset\\tags.'],
    [
      'steamDirectory',
      'Steam installation',
      'Optional override. Non-default libraries are read from libraryfolders.vdf.',
    ],
    [
      'mccDirectory',
      'MCC installation',
      'Folder containing halo1. Detection is read-only. An optional MCC Inbox can be created explicitly from the library.',
    ],
    [
      'invaderDirectory',
      'Invader utilities',
      'A separately installed folder containing invader-info, invader-extract and invader-build.',
    ],
    [
      'resourceDirectory',
      'Halo Textures and shared sounds',
      'The source runtime’s bitmaps.map, sounds.map and loc.map. Do not substitute unrelated engine resources.',
    ],
    [
      'metadataTemplateDirectory',
      'Official Excession metadata',
      'An unpublished Halo1 package configured for the exact scenario. Its map metadata is preserved.',
    ],
  ];
  return (
    <div className={`settings-page${embedded ? ' preferences-embedded' : ''}`}>
      <PageTitle
        eyebrow="PREFERENCES & RUNTIMES"
        title={embedded ? 'Folders & preferences' : 'A workbench that knows its limits.'}
        description="Connect installed tools and runtimes. All paths and integrations stay local."
        actions={
          <button className="primary" disabled={applying||copying} onClick={() => void applyPreferences()}>
            Apply preferences
          </button>
        }
      />
      {applyError&&<p role="alert">{applyError}</p>}
      <div className="settings-columns">
        <section className="surface path-settings">
          <h3>Tool &amp; runtime paths</h3>
          <HeaderRuntime label="Preferred Halo runtime" ariaLabel="Preferred Halo runtime" className="field dependency-target"
            includeCompatibility value={draft.preferredHalo ?? PREFERRED_RUNTIME}
            onChange={preferredHalo => setDraft(current => ({ ...current, preferredHalo }))} onSetupFlavor={onSetupFlavor}/>
          {rows.map(([key, title, description]) => (
            <div className="setting-row" key={key}>
              <label>{title}</label>
              <p>{description}</p>
              <div>
                <input
                  aria-label={title}
                  disabled={key==='invaderDirectory'&&copying}
                  ref={key==='hekTagsDirectory'?tagInput:undefined}
                  value={(draft[key] as string | null) ?? ''}
                  placeholder={
                    key === 'steamDirectory'
                      ? (data.installation.steamPath ?? 'Auto-detect')
                      : key === 'mccDirectory'
                        ? (data.installation.mccPath ?? 'Auto-detect')
                        : 'Choose an installed folder or executable'
                  }
                  onChange={(e) => {setApplyError('');setDraft({ ...draft, [key]: e.target.value || null });setPathChecks(old=>{const next={...old};delete next[key];return next;});}}
                />
                <button
                  disabled={key==='invaderDirectory'&&copying}
                  onClick={() =>
                    void onAction(async () => {
                      const chosen = await call<string | null>('choose_setting_path', { key });
                      if (chosen) {setApplyError('');setDraft((d) => ({ ...d, [key]: chosen }));await checkPath(key,chosen);}
                    })
                  }
                >
                  <FolderOpen size={15} />
                  Browse
                </button>
              </div>
              <button className="small-button" disabled={applying||!native||!draft[key]} onClick={()=>void checkPath(key,String(draft[key]))}>Check folder</button>
              <small role="status">{pathChecks[key]?.path===draft[key]&&pathChecks[key]?pathChecks[key].message:'Not checked in this session. Folder selection alone does not prove compatibility.'}</small>
              {key==='hekTagsDirectory'&&partialTags&&<>
                <small>A partial tag folder can supply assets for editing. Native builds require a complete base tagset.</small>
                <button className="small-button" disabled={applying||copying} onClick={()=>void applyPreferences(true)}>Apply preferences with partial tags</button>
              </>}
            </div>
          ))}
          <div className="setting-row">
            <label htmlFor="gs-hek-flavor">Official Halo 1 Editing Kit flavor</label>
            <p>Choose what the configured Halo Editing Kit folder actually contains. Classic HEK is for Halo Custom Edition; H1A is for MCC. Wrong-family tools are never offered for launch.</p>
            <select id="gs-hek-flavor" aria-label="Official Editing Kit family" title="Select the exact installed Halo tool generation to prevent using legacy executables with MCC data." value={draft.hekFlavor ?? ''} onChange={e=>setDraft({...draft,hekFlavor:(e.target.value||null) as Settings['hekFlavor']})}>
              <option value="">Unverified / not selected</option>
              <option value="legacyHek">Classic HEK · Halo Custom Edition</option>
              <option value="h1aEk">H1A Editing Kit · MCC Halo CE</option>
            </select>
          </div>
          <div className="setting-row">
            <strong>Offline Invader copy</strong>
            <p>Choose your Invader utilities folder above. Spark copies and verifies Info, Extract, Build, nearby DLLs and included license notices. Only copy tools licensed for your personal use.</p>
            {showingCopy && cachedCopy ? <>
              <p role="status">{data.settings.invaderDirectory===cachedCopy.path?'Using the verified copy.':'Copy verified. Choose Apply preferences to use it.'}</p>
              <button className="small-button" disabled={applying} onClick={()=>setDraft(current=>({...current,invaderDirectory:cachedCopy.source}))}>Use original folder</button>
            </> : <button
              className="small-button"
              disabled={!native||!draft.invaderDirectory?.trim()||copying||applying}
              onClick={() => void onAction(async () => {
                const source = draft.invaderDirectory;
                if (!source || copying) return;
                setCopying(true);
                try {
                  const path = await call<string>('cache_invader_installation', { sourceDirectory:source });
                  setCachedCopy({source,path});
                  setDraft(current=>current.invaderDirectory===source?{...current,invaderDirectory:path}:current);
                } finally { setCopying(false); }
              })}
            >
              <Copy size={14} />
              {copying?'Verifying copy…':'Make offline copy'}
            </button>}
          </div>
          <label className="toggle-setting">
            <input type="checkbox" checked={draft.watchSharedMccInbox??true} onChange={e=>setDraft({...draft,watchSharedMccInbox:e.target.checked})}/>
            <span><strong>Watch shared MCC Inbox</strong><small>Import files from MCC’s Guilty Spark Inbox. The local Inbox stays separate; original files are unchanged.</small></span>
          </label>
          <label className="toggle-setting">
            <input
              type="checkbox"
              checked={draft.autoBuild}
              onChange={(e) => setDraft({ ...draft, autoBuild: e.target.checked })}
            />
            <span>
              <strong>Attempt conversion after Inbox import</strong>
              <small>Missing tools or source resources produce a clear build blocker.</small>
            </span>
          </label>
          <div className="setting-row"><label>Undo history</label><p>Retain up to this many editor actions per open project. Default: 100. Ctrl+Z undoes; Ctrl+Y or Ctrl+Shift+Z redoes. Saved snapshots are managed separately.</p>
            <NumberField label="Undo history limit" value={undoLimit} min={1} max={1000} step={1} onCommit={value=>{if(Number.isInteger(value))onUndoLimit?.(value);}}/>
          </div>
          <div className="setting-row"><label>Automatic backup timing</label><p>Back up changed project edits at this interval. Each map has its own backup limit in Settings → Storage.</p>
            <label>Interval in minutes<input type="number" min={1} max={1440} value={draft.snapshotIntervalMinutes??10} onChange={e=>setDraft({...draft,snapshotIntervalMinutes:Number(e.target.value)})}/></label>
            <p>Manual backups and build/restore safety checkpoints stay separate. Open Preservation record to preview and restore a backup.</p></div>
        </section>
        {!embedded && <aside>
          <section className="surface">
            <div className="section-heading">
              <h3>
                <Globe2 size={16} />
                Runtime capabilities
              </h3>
            </div>
            <div className="capability-item">
              <strong>Steam MCC · Halo 1</strong>
              <Pill tone="green">Local package adapter</Pill>
              <p>
                Invader conversion, official-template packaging, manifest registration, and normal Steam
                launch. In-game verification is pending.
              </p>
            </div>
            <div className="capability-item">
              <strong>Native and legacy runtimes</strong>
              <Pill>Explicit registrations</Pill>
              <p>
                Use Runtimes &amp; friends to inspect existing installations, read capability evidence and
                compare peer manifests.
              </p>
              <button className="small-button" onClick={onRuntimes}>
                Manage runtime adapters
                <ArrowRight size={13} />
              </button>
            </div>
            <div className="capability-item">
              <strong>VR editing</strong>
              <p>Open a map in Level Editor and choose VR setup to check the headset and controller controls.</p>
            </div>
          </section>
          <section className="surface">
            <h3>
              <Info size={16} />
              Local data
            </h3>
            <code className="path-text">{data.dataDirectory}</code>
            <button
              className="small-button"
              onClick={() => void onAction(() => call('reveal_folder', { kind: 'data' }))}
            >
              <FolderOpen size={14} />
              Open data folder
            </button>
            <p className="subtle">
              SQLite library, immutable imports, project files, build jobs, and structured logs. No telemetry
              or automatic uploads.
            </p>
          </section>
          {[...data.diagnostics, ...data.installation.diagnostics].map((d, i) => (
            <Notice key={i}>{d}</Notice>
          ))}
        </aside>}
      </div>
    </div>
  );
}
