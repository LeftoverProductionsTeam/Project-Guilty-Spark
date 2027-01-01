import EnvironmentControls from './EnvironmentControls';
import {environmentValue} from '../environment';
import SceneEnvironment from './SceneEnvironment';
import MegaworldAtlas from './MegaworldAtlas';
import { sourceSurfaceEnvironment } from '../environment';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, MutableRefObject } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import {useViewportAssetDrop} from '../useViewportAssetDrop';
import ViewportActivity from './ViewportActivity';
import { useWorkspaceActivity } from './WorkspaceActivity';
import { Edges, Line, OrbitControls, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import TransformControls from './HaloTransformControls';
import RightMouseFly from './RightMouseFly';
import ViewportSession, {StudioCameraLines,useStudioCameras} from './ViewportSession';
import { WrlErrorOverlay } from './ForgeViewport';
import BspSurfaces from './BspSurfaces';
import {BspSourcePicker, BspPartGizmo} from './BspSourceHandles';
import BspWorkshopGuide from './BspWorkshopGuide';
import {workshopPickGeometry, pickWorkshopOrtho, workshopPartSelection} from '../bspPicking';
import type { WrlDiagnostics } from '../haloWrl';
import { resolveWorkshopShader, useWorkshopTextures } from '../useWorkshopTextures';
import RendererQuality from './RendererQuality';
import { useRendererQuality } from './RendererQuality';
import { NumberField, HelpTip, Notice } from './ui';
import { call } from '../api';
import { downloadLocalText } from '../exportHelpers';
import useEndToFloor from '../useEndToFloor';
import { useMapState } from '../mapSession';
import { beginProjectMutation } from '../projectMutation';
import { mergeForge } from '../forgeSession';
import { cameraOutline, workshopPresence, type WorkshopPresence, type StudioView, type WorkshopPreview } from '../studioClient';
import {
  placeWorkshopPrimitive, placeLibrarySection,
  clipBrush, workshopCutLine, cutWorkshopVolume, type CutResult, type WorkshopCut,
  extrudeFace,
  worldVertex,
  workshopPivot,
  viewAxes,
  snapNumber,
  sub,
  workshopExample,
  workshopFromPrimitives,
  drawWorkshopShape,
  renameWorkshopBrush,
  moveWorkshopVertices, workshopPartFace,
  finishWorkshopSpaces, type PassageMaterials, joinWorkshopFaces, passageEndsAvailable, type PassageEnds, reviewWorkshopPassage, patrolWorkshopPassage, passageClearance, type PassageShape,
  connectWorkshopBend, connectWorkshopRooms, updateWorkshopVolume, duplicateWorkshopVolume, matchPortalFit,
  previewWorkshopPortal, applyWorkshopPortal, type WorkshopPortalDraft,
  nextWorkshopName,
  workshopFaceLabel,
  worldFaceNormal,
  dot,
} from '../bspWorkshop';
import type { BspBrush, BspTool, BspView, WorkshopSelection, WorkshopPrimitive } from '../bspWorkshop';
import { assignForgeSky, setForgeQuality, blocksWorkshopEdit, strandedCampaignStarts, lineUpCampaignStarts, roomPlayerStarts, workshopStartCount } from '../forge';
import type { ForgeMesh, GeometryReport, QuickForgeDocument } from '../forge';
import type { Vec3, OpenProject } from '../types';
import '../bspWorkshop.css';

export const WORKSHOP_SHAPES: readonly [WorkshopPrimitive, string, string, string?][] = [
  ['room','Room','Place BSP room'],
  ['box','Box','Place BSP box'],
  ['wall','Wall','Place BSP wall'],
  ['floor','Flat square','Place BSP flat square','Drop a flat, solid BSP brush. Use Face to extrude, Scale to extend it, or Material to choose a BSP texture.'],
  ['ramp','Ramp','Place BSP ramp'],
  ['stairs','Stairs','Place BSP stairs'],
  ['archedTunnel','Arched tunnel','Place BSP arched tunnel','Place a flat-floored passage. Move or rotate it to overlap an editable room and open the shared wall.'],
  ['cavern','Cavern','Place BSP cavern','Add a rounded cavern with a flat floor. Overlap it with a room or passage to open the shared wall.'],
  ['sphere','Sphere cave','Place BSP sphere','Add a 3-unit-radius spherical room. Move it into an editable room wall to open it. Use Scale to change the size.'],
  ['sphereCut','Sphere cut','Place BSP sphere cut','Carve a round opening through solid brushes inside an editable room. Scale adjusts the radius.'],
  ['boxCut','Box cut','Place BSP box cut','Carve a rectangular opening through solid brushes inside an editable room. Scale adjusts width, depth and height.'],
];
export function PassageFinishes({materials,finish={},change}:{
  materials:QuickForgeDocument['materials'];finish?:PassageMaterials;change:(value:PassageMaterials)=>void;
}){
  const choices=materials.filter(m=>!m.name.startsWith('+'));
  return <details className="forge-details">
    <summary>Passage materials{Object.values(finish).some(Boolean)?' · custom':''}</summary>
    <small>Used for new joins, corridors, tunnels and Forerunner halls. Saved shapes keep their materials.</small>
    {(['floor','walls','ceiling'] as const).map(part=><label key={part}>
      {part==='floor'?'Floor':part==='walls'?'Walls':'Ceiling and arch'}
      <select value={finish[part]??''} onChange={e=>change({...finish,[part]:e.target.value})}>
        <option value="">Keep existing material</option>
        {finish[part]&&!choices.some(m=>m.id===finish[part])&&<option disabled value={finish[part]}>Missing · choose another</option>}
        {choices.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </label>)}
    <button type="button" onClick={()=>change({})}>Reset passage choices</button>
  </details>;
}

interface Props {
  onPassageMaterials?:(value:PassageMaterials)=>void;
  onPlacePrefab:(key:string,point:Vec3,material:string)=>Promise<string|undefined>;
  onPlacedSet?:(next:QuickForgeDocument,anchorId:string)=>void;
  construction?: import('../bspWorkshop').ConstructionOptions;
  libraryShapes?: React.Ref<ReturnType<typeof useViewportAssetDrop>>;
  atlasLayout?: import('../megaworldLayout').MegaworldLayout | null;
  onAtlasLayout: (layout: import('../megaworldLayout').MegaworldLayout, description:string) => void;
  projectId: string;
  frameBrush?: number;
  frameErrors?: boolean;
  document: QuickForgeDocument;
  mesh: ForgeMesh | null;
  report: GeometryReport | null;
  arrivals?:readonly {trigger:string;triggerRef?:string|null;title:string}[];
  onArrival?: (room:BspBrush,moveId?:string)=>Promise<void>;
  onCommit: (d: QuickForgeDocument, label: string) => boolean | void;
  onBack: () => void;
  onOutdoor?:()=>void;
  onAssets: () => void;
  onBuildSettings: () => void;
  onBakeLighting?:(quality:"draft"|"final")=>Promise<void>;
  readOnly?: boolean;
  materialSource?: OpenProject | null;
  onImportShader?: (materialId:string, tagId:number)=>Promise<void>;
  materialBindings?: import('../types').NativeAssetImport[];
  wrlOverlay?: WrlDiagnostics | null;
  textureSources?: { id: string; title: string }[];
  onTextureSource?: (id: string) => void;
  onBusy?: (busy: boolean) => void;
}
type Selection = WorkshopSelection;
function FrameWorkshopBrush({request, brush, errors}: {request?: number; brush?: BspBrush; errors?: WrlDiagnostics | null}) {
  const {camera,controls} = useThree();
  useEffect(() => {
    if (!request) return;
    const bounds = new THREE.Box3();
    if (errors) {
      bounds.min.fromArray(errors.bounds.min);
      bounds.max.fromArray(errors.bounds.max);
    } else if (brush) {
      bounds.setFromPoints(brush.vertices.map(vertex => new THREE.Vector3(...worldVertex(brush,vertex))));
    }
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const size = Math.max(3,bounds.getSize(new THREE.Vector3()).length());
    camera.position.copy(center).add(new THREE.Vector3(size,-size,size*.7));
    camera.lookAt(center);
    const orbit = controls as unknown as {target?: THREE.Vector3; update?: () => void};
    orbit?.target?.copy(center);
    orbit?.update?.();
  }, [request, camera, controls]);
  return null;
}
function WorkshopDropPoint({point}:{point:MutableRefObject<((x:number,y:number)=>Vec3|null)|null>}) {
  const {camera,gl}=useThree();
  useEffect(()=>{
    const ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,0,1),0);
    point.current=(x,y)=>{const rect=gl.domElement.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((x-rect.x)/rect.width*2-1,1-(y-rect.y)/rect.height*2),camera);const hit=ray.ray.intersectPlane(plane,new THREE.Vector3());return hit?[hit.x,hit.y,hit.z]:null;};
    return()=>{point.current=null;};
  },[camera,gl,point]);
  return null;
}
function sendDrag(projectId: string, brush: BspBrush | null) {
  window.dispatchEvent(
    new CustomEvent('guilty-spark-workshop-drag', {
      detail: {
        projectId,
        brush: brush
          ? { brushId: brush.id, position: brush.position, rotation: brush.rotation, scale: brush.scale }
          : null,
      },
    }),
  );
}
const toolList: [BspTool, string, string][] = [
  ['select', 'Select', 'Select a volume. Movement axes are available in all four views.'],
  ['move', 'Move', 'Drag a selected axis in any view. End snaps the selected volume down to supporting geometry.'],
  ['rotate', 'Rotate', 'Use the 3D gizmo or the precise angle fields.'],
  ['scale', 'Scale', 'Scale a brush with the 3D gizmo or exact values.'],
  [
    'drawSpace',
    'Room',
    'Draw a playable room or connecting passage in an orthographic view. Overlap passages into both rooms.',
  ],
  ['drawPassage', 'Corridor', 'Draw playable passage space overlapping both rooms. Name it in Volume name.'],
  ['drawSolid', 'Solid', 'Draw a solid slab/platform. Solid brushes subtract from playable space.'],
  ['drawRamp', 'Ramp', 'Draw a ramp inside a room. In Top view it rises toward +Y; rotate it afterward.'],
  ['vertex', 'Vertex', 'Drag a corner or choose it by position. Bent walls split into flat faces that keep their materials.'],
  ['edge', 'Edge', 'Select an edge and drag both vertices.'],
  ['face', 'Face', 'Select a face to move its vertices or extrude a new brush.'],
  ['clip', 'Clip', 'Drag a cut in Top, Front or Side. Keep either piece or split into two volumes.'],
  ['material', 'Material', 'Select a source face; assign a Halo shader and adjust its UVs.'],
  ['measure', 'Measure', 'Drag between points in an orthographic view to measure Halo world units.'],
];
function sourceGeometry(b: BspBrush) {
  const g = new THREE.BufferGeometry(),
    p: number[] = [];
  for (const f of b.faces)
    for (let j = 1; j < f.vertices.length - 1; j++)
      for (const i of [f.vertices[0], f.vertices[j], f.vertices[j + 1]])
        p.push(...worldVertex(b, b.vertices[i]));
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}
function BrushOutline({
  brush,
  active,
  onSelect,
  peerColor,
  preview = false,
}: {
  brush: BspBrush;
  active: boolean;
  onSelect: () => void;
  peerColor?: string;
  preview?: boolean;
}) {
  const geometry = useMemo(() => sourceGeometry(brush), [brush]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} raycast={() => null}>
      <meshBasicMaterial
        transparent
        opacity={preview ? 0.035 : active ? 0.07 : 0.015}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
      <Edges
        color={preview ? '#ffc96b' : active ? '#a3ffe3' : peerColor ? peerColor : brush.role === 'space' ? '#708db0' : brush.role === 'cut' ? '#b49ce6' : '#daaa78'}
        threshold={15}
      />
    </mesh>
  );
}
function BrushGizmo({
  projectId,
  brush,
  mode,
  snap,
  onChange,
  onDrag,
}: {
  projectId: string;
  brush: BspBrush;
  mode: 'translate' | 'rotate' | 'scale';
  snap: number;
  onChange: (b: BspBrush) => void;
  onDrag: (v: boolean) => void;
}) {
  const target = useRef<THREE.Group>(null),
    moving = useRef(false),
    signature = JSON.stringify(brush);
  // Keep target props stable through presence/ghost rerenders and unrelated
  // source revisions; React must not reset a gizmo during its pointer gesture.
  const { center, pivot, rotation } = useMemo(() => {
    const center = brush.vertices.reduce(
      (p, v) => p.map((x, k) => x + v[k] / brush.vertices.length) as Vec3,
      [0, 0, 0] as Vec3,
    );
    return { center, pivot: workshopPivot(brush), rotation: new THREE.Euler(...brush.rotation, 'ZYX') };
  }, [signature]);
  const transformed = () => {
    const t = target.current;
    if (!t) return null;
    const next = {
      ...brush,
      position: [0, 0, 0] as Vec3,
      rotation: [t.rotation.x, t.rotation.y, t.rotation.z] as Vec3,
      scale: t.scale.toArray() as Vec3,
    };
    const changedCenter = worldVertex(next, center);
    next.position = t.position.toArray().map((x, k) => x - changedCenter[k]) as Vec3;
    return next;
  };
  return (
    <>
      <group ref={target} position={pivot} rotation={rotation} scale={brush.scale} />
      <TransformControls
        object={target as React.RefObject<THREE.Object3D>}
        mode={mode}
        translationSnap={snap || null}
        rotationSnap={snap ? Math.PI / 12 : null}
        onMouseDown={() => {
          moving.current = true;
          onDrag(true);
        }}
        onObjectChange={() => {
          if (moving.current) sendDrag(projectId, transformed());
        }}
        onMouseUp={() => {
          const next = transformed();
          if (next) onChange(next);
          moving.current = false;
          onDrag(false);
        }}
      />
    </>
  );
}
function Ortho({
  projectId,
  view,
  brushes,
  selected,
  tool,
  grid,
  height,
  disabled,
  onSelect,
  onBrush,
  onMove,
  onGesture,
  ghosts, presence, peerCameras, cutParts, keepCut, onCut,
}: {
  projectId: string;
  view: Exclude<BspView, 'perspective'>;
  brushes: BspBrush[];
  selected: Selection | null;
  tool: BspTool;
  grid: number;
  height: number;
  disabled: boolean;
  onSelect: (s: Selection) => void;
  onBrush: (lo: Vec3, hi: Vec3) => void;
  onMove: (b: BspBrush) => void;
  onGesture: (v: boolean) => void;
  ghosts: BspBrush[];
  presence: WorkshopPresence;
  peerCameras: ReturnType<typeof useStudioCameras>;
  cutParts?:BspBrush[];
  keepCut:CutResult;
  onCut:(brush:BspBrush,plane:WorkshopCut)=>void;
}) {
  useEffect(() => () => onGesture(false), []);
  const axes = viewAxes[view],
    svg = useRef<SVGSVGElement>(null);
  const pickSurface = useMemo(() => workshopPickGeometry(brushes), [brushes]);
  useEffect(() => () => pickSurface.geometry.dispose(), [pickSurface]);
  const [storedCamera, setCamera] = useMapState(projectId, `bsp.view.${view}`, {
    x: 12,
    y: view === 'top' ? 0 : 2,
    zoom: 1,
  });
  const camera = {
    x: Number.isFinite(storedCamera?.x) ? storedCamera.x : 12,
    y: Number.isFinite(storedCamera?.y) ? storedCamera.y : 0,
    zoom: Math.max(0.25, Math.min(8, storedCamera?.zoom || 1)),
  };
  const [drag, setDrag] = useState<{
    start: Vec3;
    end: Vec3;
    brush?: BspBrush;
    indices?: number[];
    axis?: number;
    pan?: { x: number; y: number; screenX: number; screenY: number };
  } | null>(null);
  const [viewportSize, setViewportSize] = useState({width: 600, height: 300});
  useEffect(() => {
    const node=svg.current;if(!node)return;
    const resize=()=>{const rect=node.getBoundingClientRect();setViewportSize(previous=>previous.width===rect.width&&previous.height===rect.height?previous:{width:Math.max(1,rect.width),height:Math.max(1,rect.height)});};
    resize();const observer=new ResizeObserver(resize);observer.observe(node);
    return()=>observer.disconnect();
  },[]);
  useEffect(() => {
    const cancel=()=>{setDrag(null);onGesture(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')cancel();};
    window.addEventListener('blur',cancel);window.addEventListener('keydown',escape);
    return()=>{window.removeEventListener('blur',cancel);window.removeEventListener('keydown',escape);};
  },[]);
  const width = 72 / camera.zoom,
    vertical = 36 / camera.zoom;
  const movement=(end:Vec3,source:NonNullable<typeof drag>):Vec3=>{
    const delta=sub(end,source.start);
    return source.axis===undefined?delta:delta.map((value,axis)=>axis===source.axis?value:0) as Vec3;
  };
  const movedBrush=(source:NonNullable<typeof drag>,end:Vec3)=>{
    const delta=movement(end,source);
    return source.indices?moveWorkshopVertices(source.brush!,source.indices,delta):{...source.brush!,position:source.brush!.position.map((value,axis)=>value+delta[axis]) as Vec3};
  };
  const selectedBrush=brushes.find(brush=>brush.id===selected?.brushId);
  const selectedVertices=['face','edge','vertex'].includes(tool)?selected?.vertices:undefined;
  const moveHandles=!!selectedBrush&&['select','move','face','edge','vertex'].includes(tool)&&(!['face','edge','vertex'].includes(tool)||!!selectedVertices?.length);
  const localPreview=drag?.brush&&!drag.pan?movedBrush(drag,drag.end):null;
  const pivot=selectedBrush?workshopPivot(localPreview??selectedBrush,selectedVertices):null;
  function axisStart(event:ReactPointerEvent<SVGGElement>,axis?:number){
    event.stopPropagation();if(disabled||event.button!==0||!selectedBrush)return;
    event.preventDefault();event.currentTarget.focus();svg.current!.setPointerCapture(event.pointerId);
    const start=point(event);setDrag({start,end:start,brush:selectedBrush,indices:selectedVertices,axis});onGesture(true);
  }
  function axisKey(event:React.KeyboardEvent<SVGGElement>,axis?:number){
    if(disabled||!selectedBrush||event.ctrlKey||event.metaKey||event.altKey)return;
    const direction=['ArrowRight','ArrowUp'].includes(event.key)?1:['ArrowLeft','ArrowDown'].includes(event.key)?-1:0;if(!direction)return;
    event.preventDefault();event.stopPropagation();
    const delta:Vec3=[0,0,0],component=axis??(['ArrowLeft','ArrowRight'].includes(event.key)?axes[0]:axes[1]);
    delta[component]=direction*(grid||.1)*(event.shiftKey ? .1 : 1);
    onMove(selectedVertices?moveWorkshopVertices(selectedBrush,selectedVertices,delta):{...selectedBrush,position:selectedBrush.position.map((value,index)=>value+delta[index]) as Vec3});
  }
  const point = (event: { clientX: number; clientY: number }, snapped = true): Vec3 => {
    const r = svg.current!.getBoundingClientRect(),
      p: Vec3 = [0, 0, 0];
    p[axes[0]] = snapNumber(camera.x + ((event.clientX - r.left) / r.width) * width - width / 2, snapped ? grid : 0);
    p[axes[1]] = snapNumber(
      camera.y - (((event.clientY - r.top) / r.height) * vertical - vertical / 2),
      snapped ? grid : 0,
    );
    return p;
  };
  function start(e: ReactPointerEvent<SVGSVGElement>) {
    if (disabled) return;
    const p = point(e);
    if (e.button === 1 || e.altKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({
        start: p,
        end: p,
        pan: { x: camera.x, y: camera.y, screenX: e.clientX, screenY: e.clientY },
      });
      return;
    }
    if (e.button !== 0) return;
    if ((tool==='clip'&&selectedBrush)||['drawSpace', 'drawPassage', 'drawSolid', 'drawRamp', 'measure'].includes(tool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ start: p, end: p });
      onGesture(true);
      return;
    }
    const hit = pickWorkshopOrtho(pickSurface, view, point(e, false));
    if (!hit) return;
    const b = hit.brush, rect = svg.current!.getBoundingClientRect();
    const pick = workshopPartSelection(b, hit.face, tool, {x: e.clientX, y: e.clientY}, v => ({
      x: rect.left + ((v[axes[0]] - camera.x) / width + 0.5) * rect.width,
      y: rect.top + (0.5 - (v[axes[1]] - camera.y) / vertical) * rect.height,
    }));
    const indices = pick.vertices;
    onSelect(pick);
    if (tool === 'move' || indices) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ start: p, end: p, brush: b, indices });
      onGesture(true);
    }
  }
  function finish(e: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const end = point(e),
      d = movement(end, drag);
    setDrag(null);
    if(!drag.pan&&tool==='clip'&&selectedBrush){
      if(Math.hypot(...d)>0.01)onCut(selectedBrush,workshopCutLine(selectedBrush,view,drag.start,end));
      else{
        const hit=pickWorkshopOrtho(pickSurface,view,point(e,false));
        if(hit)onSelect({brushId:hit.brush.id});
      }
    }else if (!drag.pan && tool !== 'measure') {
      if (drag.brush) {
        if (Math.hypot(...d) > 1e-6) onMove(movedBrush(drag,end));
      } else if (Math.hypot(...d) > 0.01) {
        const lo: Vec3 = [0, 0, 0],
          hi: Vec3 = [height, height, height];
        for (const a of axes.slice(0, 2)) {
          lo[a] = Math.min(drag.start[a], end[a]);
          hi[a] = Math.max(drag.start[a], end[a]);
        }
        if (view !== 'top') {
          lo[axes[2]] = -height / 2;
          hi[axes[2]] = height / 2;
        }
        onBrush(lo, hi);
      }
    }
    onGesture(false);
  }
  const preview =
    drag && !drag.pan && !drag.brush
      ? {
          x: Math.min(drag.start[axes[0]], drag.end[axes[0]]),
          y: -Math.max(drag.start[axes[1]], drag.end[axes[1]]),
          w: Math.abs(drag.start[axes[0]] - drag.end[axes[0]]),
          h: Math.abs(drag.start[axes[1]] - drag.end[axes[1]]),
        }
      : null;
  const step = Math.max(grid || 1, 2 ** Math.ceil(Math.log2(width / 100))),
    gridId = `bsp-grid-${view}`;
  return (
    <svg
      ref={svg}
      className="bsp-ortho"
      data-bsp-view={view}
      aria-label={`${view} orthographic editing view`}
      viewBox={`${camera.x - width / 2} ${-camera.y - vertical / 2} ${width} ${vertical}`}
      preserveAspectRatio="none"
      onContextMenu={(e) => e.preventDefault()}
      onWheel={(e) =>
        setCamera((c) => ({ ...c, zoom: Math.min(8, Math.max(0.25, c.zoom * Math.exp(-e.deltaY * 0.001))) }))
      }
      onPointerDown={start}
      onPointerMove={(e) => {
        if (!drag) return;
        if(!drag.pan&&(e.buttons&1)===0){setDrag(null);onGesture(false);return;}
        const p = point(e);
        if (drag.pan) {
          const rect = svg.current!.getBoundingClientRect();
          setCamera((c) => ({
            ...c,
            x: drag.pan!.x - ((e.clientX - drag.pan!.screenX) / rect.width) * width,
            y: drag.pan!.y + ((e.clientY - drag.pan!.screenY) / rect.height) * vertical,
          }));
        } else {
          setDrag({ ...drag, end: p });
          if (drag.brush && !drag.indices)
            sendDrag(projectId, movedBrush(drag,p));
        }
      }}
      onPointerUp={finish}
      onPointerCancel={() => {
        setDrag(null);
        onGesture(false);
      }}
    >
      <defs>
        <pattern id={gridId} width={step} height={step} patternUnits="userSpaceOnUse">
          <path d={`M ${step} 0 L 0 0 0 ${step}`} fill="none" stroke="#334354" strokeWidth={0.025} />
        </pattern>
      </defs>
      <rect
        x={camera.x - width / 2}
        y={-camera.y - vertical / 2}
        width={width}
        height={vertical}
        fill={`url(#${gridId})`}
      />
      {[...ghosts,...(localPreview?[localPreview]:[])].map((b, i) => (
        <g key={`${b.id}-${i}`} pointerEvents="none" data-workshop-preview={b.id}>
          {b.faces.map((f) => (
            <polygon
              key={f.id}
              points={f.vertices
                .map((i) => {
                  const p = worldVertex(b, b.vertices[i]);
                  return `${p[axes[0]]},${-p[axes[1]]}`;
                })
                .join(' ')}
              fill="none"
              stroke="#ffc96b"
              strokeDasharray="0.3 0.2"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
      ))}
      {brushes.map((b) => (
        <g key={b.id} data-peer-selection={presence.get(b.id)?.names}>
          {presence.has(b.id) && <title>{b.name} · Selected by {presence.get(b.id)?.names}</title>}
          {b.faces.map((f) => (
            <polygon
              key={f.id}
              style={selected?.brushId !== b.id && presence.has(b.id) ? {stroke: presence.get(b.id)?.color, strokeWidth: 2, strokeDasharray:'5 3'} : undefined}
              data-brush={b.id}
              data-face={f.id}
              points={f.vertices
                .map((i) => {
                  const p = worldVertex(b, b.vertices[i]);
                  return `${p[axes[0]]},${-p[axes[1]]}`;
                })
                .join(' ')}
              className={`${b.role} ${selected?.brushId === b.id ? 'selected' : ''} ${selected?.brushId === b.id && selected.faceId === f.id ? 'face-selected' : ''}`}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {b.id === selected?.brushId && (tool === 'vertex' || tool === 'edge') && (
            <>
              {tool === 'edge' &&
                b.faces.flatMap((f) =>
                  f.vertices.map((i, j) => {
                    const end = f.vertices[(j + 1) % f.vertices.length],
                      a = worldVertex(b, b.vertices[i]),
                      c = worldVertex(b, b.vertices[end]);
                    return (
                      <line
                        key={`${f.id}-${j}`}
                        data-brush={b.id}
                        data-edge={`${i},${end}`}
                        x1={a[axes[0]]}
                        y1={-a[axes[1]]}
                        x2={c[axes[0]]}
                        y2={-c[axes[1]]}
                        stroke="#eebf82"
                        strokeWidth={0.15 / camera.zoom}
                      />
                    );
                  }),
                )}
              {b.vertices.map((v, i) => {
                const p = worldVertex(b, v);
                return (
                  <circle
                    key={i}
                    data-brush={b.id}
                    data-vertex={i}
                    cx={p[axes[0]]}
                    cy={-p[axes[1]]}
                    r={0.2 / camera.zoom}
                    fill={selected.vertices?.includes(i) ? '#fff' : '#83eee0'}
                  />
                );
              })}
            </>
          )}
        </g>
      ))}
      {moveHandles&&pivot&&<g className="bsp-ortho-gizmo" transform={`translate(${pivot[axes[0]]} ${-pivot[axes[1]]}) scale(${width/viewportSize.width} ${vertical/viewportSize.height})`}>
        {axes.slice(0,2).map((axis,index)=>{
          const horizontal=index===0,color=['#ee5555','#58d86b','#568bff'][axis],name='XYZ'[axis];
          // Keep each handle inside its pane when the four views are tiled.
          // Scale only its length so the pointer target stays 14 pixels wide.
          const room=horizontal
            ? viewportSize.width*(.5-(pivot[axis]-camera.x)/width)
            : viewportSize.height*(.5-(pivot[axis]-camera.y)/vertical);
          const length=Math.max(16,Math.min(50,room-5));
          const arm=length/50;
          return <g key={axis} role="button" tabIndex={disabled?-1:0} aria-disabled={disabled} aria-label={`${view} ${name} movement axis`} data-bsp-axis={name} className="bsp-ortho-axis"
            onPointerDown={event=>axisStart(event,axis)} onKeyDown={event=>axisKey(event,axis)}>
            <title>{name} axis: drag to move only {name}. Arrow keys: nudge; Shift: fine. End: floor snap.</title>
            <g transform={horizontal ? `scale(${arm} 1)` : `scale(1 ${arm})`}>
            <line className="bsp-axis-hit" x1={horizontal?8:0} y1={horizontal?0:-8} x2={horizontal?48:0} y2={horizontal?0:-48} strokeWidth={14}/>
            <line x1={0} y1={0} x2={horizontal?46:0} y2={horizontal?0:-46} stroke={color} strokeWidth={2} pointerEvents="none"/>
            <path d={horizontal?'M 50 0 L 40 -4 L 40 4 Z':'M 0 -50 L -4 -40 L 4 -40 Z'} fill={color}/>
            </g>
            <text x={horizontal?Math.min(length+4,room-10):room<66?7:-4} y={horizontal?4:room<66?-length+10:-55} fill={color} fontSize={11} pointerEvents="none">{name}</text>
          </g>;
        })}
        <g role="button" tabIndex={disabled?-1:0} aria-disabled={disabled} aria-label={`${view} free movement handle`} className="bsp-ortho-axis" onPointerDown={event=>axisStart(event)} onKeyDown={event=>axisKey(event)}>
          <title>Drag in this view's plane. End snaps the selected volume to supporting geometry.</title>
          <rect x={-5} y={-5} width={10} height={10} fill="#c5ede2" stroke="#102a34" strokeWidth={1}/>
        </g>
      </g>}
      {tool==='clip'&&!drag&&cutParts?.map((part,i)=>{
        const color=i?'#ffcb68':'#50e8f4';
        const kept=keepCut==='both'||keepCut===(i?'positive':'negative');
        const vertices=part.vertices.map(v=>worldVertex(part,v));
        return <g key={i} pointerEvents="none" opacity={kept?1:0.45}>
          {part.faces.map((f,index)=><polygon key={index}
            points={f.vertices.map(k=>vertices[k][axes[0]]+','+(-vertices[k][axes[1]])).join(' ')}
            stroke={color} fill={kept?color:'none'} fillOpacity={0.09} strokeWidth={kept?1.8:1}
            strokeDasharray={kept?undefined:'4 3'} vectorEffect="non-scaling-stroke"/>)}
        </g>;
      })}
      {peerCameras.map(peer=>{
        const [x,y]=[peer.camera.origin[axes[0]],-peer.camera.origin[axes[1]]];
        const dx=x-camera.x,dy=y+camera.y;
        const scale=Math.max(1,Math.abs(dx)/(.43*width),Math.abs(dy)/(.36*vertical));
        const labelX=camera.x+dx/scale,labelY=-camera.y+dy/scale;
        return <g key={peer.id} pointerEvents="none" data-peer-camera={peer.name}>
          <path d={cameraOutline(peer.camera).map((p,i)=>
            (i%2?'L':'M')+p[axes[0]]+','+(-p[axes[1]])).join(' ')}
            stroke={peer.color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" fill="none" />
          {scale>1 && <path d="M0 0 L-1 -0.5 L-1 0.5Z" fill={peer.color}
            transform={`translate(${labelX} ${labelY}) rotate(${Math.atan2(dy,dx)*180/Math.PI}) scale(${1.6/camera.zoom})`}/>}
          <text x={labelX} y={labelY+2.1/camera.zoom} textAnchor={dx>0?'end':'start'}
            fill={peer.color} fontSize={1.6/camera.zoom} stroke="#111c25" strokeWidth={.4/camera.zoom}
            paintOrder="stroke">{peer.name}{scale>1?' · off screen':''}</text>
        </g>;
      })}
      {preview && tool!=='clip' && (
        <rect
          x={preview.x}
          y={preview.y}
          width={preview.w}
          height={preview.h}
          fill="#8de4d52b"
          stroke="#96f3e0"
          strokeWidth={0.05}
        />
      )}
      {(tool === 'measure'||tool==='clip') && drag && !drag.pan && (
        <>
          <line
            x1={drag.start[axes[0]]}
            y1={-drag.start[axes[1]]}
            x2={drag.end[axes[0]]}
            y2={-drag.end[axes[1]]}
            stroke="#ffe38d"
            strokeWidth={0.08}
          />
          <text x={drag.end[axes[0]]} y={-drag.end[axes[1]]} fontSize={1 / camera.zoom} fill="#fff">
            {Math.hypot(...sub(drag.end, drag.start)).toFixed(3)} u
          </text>
        </>
      )}
    </svg>
  );
}
export default function BspWorkshop(props: Props) {
  const activity=useWorkspaceActivity();
  const { document: doc, projectId } = props,
    w = doc.workshop,
    q = useRendererQuality(projectId),
    latest = useRef(doc);
  latest.current = doc;
  const caveReview = useMemo(() => {
    if (doc.workshop || !doc.geometry.some(b => b.kind === 'caveTunnel')) return null;
    try {
      return { candidate: workshopFromPrimitives(doc), problem: null };
    } catch (e) {
      return { candidate: null, problem: e instanceof Error ? e.message : String(e) };
    }
  }, [doc]);
  const materialPreview = useWorkshopTextures(doc, props.materialSource, props.materialBindings);
  const [pick, setSelection] = useMapState<Selection | null>(projectId, 'bsp.selection', () => null),
    [tool, setTool] = useMapState<BspTool>(projectId, 'bsp.tool', 'select'),
    [maximized, setMaximized] = useMapState<BspView | null>(projectId, 'bsp.maximized', null),
    [splitX, setSplitX] = useMapState(projectId, 'bsp.splitX', 50),
    [splitY, setSplitY] = useMapState(projectId, 'bsp.splitY', 50),
    [grid, setGrid] = useMapState(projectId, 'bsp.grid', 0.5),
    [wire, setWire] = useMapState(projectId, 'bsp.wireframe', false);
  const [arrivalId,setArrivalId]=useMapState(projectId,'bsp.arrivalId','');
  const arrivals=useMemo(()=>doc.logic?.manualSource!=null?[]:(doc.logic?.triggers??[]).flatMap(area=>{
    if(!area.visible||area.locked||!area.nativeName||area.nativeName.startsWith('extraction_'))return [];
    const steps=props.arrivals?.filter(beat=>(beat.trigger==='triggerVolume'||beat.trigger==='escort')&&
      beat.triggerRef?.toLowerCase()===area.nativeName?.toLowerCase());
    return steps?.length?[{id:area.id,label:steps.map(step=>step.title).join(', ')+' · '+area.nativeName}]:[];
  }),[doc.logic,props.arrivals]);
  const [showSlopes, setShowSlopes] = useMapState(projectId, 'bsp.showSlopes', false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [height, setHeight] = useState(4),
    [depth, setDepth] = useState(2),
    [clipAxis, setClipAxis] = useState(0),
    [clipDistance, setClipDistance] = useState(0),
    [offset, setOffset] = useState<Vec3>([0, 0, 0]),
    [portalX, setPortalX] = useState(8);
  const [portalDraft, setPortalDraft] = useState<WorkshopPortalDraft | null>(null);
  const doorwayPanel = useRef<HTMLDetailsElement>(null);
  const portalSlider = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (portalDraft?.moving) portalSlider.current?.focus();
  }, [portalDraft?.moving]);
  const [materialAction, setMaterialAction] = useState<'select' | 'sample' | 'paint'>('select');
  const shapeViewport=useRef<HTMLDivElement|null>(null),perspectiveDrop=useRef<((x:number,y:number)=>Vec3|null)|null>(null),shapePoint=useRef<((x:number,y:number)=>Vec3|null)|null>(null),shapeMenu=useRef<HTMLDetailsElement|null>(null);
  const [droppedSquare, setDroppedSquare] = useMapState<Vec3|null>(projectId, 'bsp.dropSquare', null);
  const placeShape = (key: string, point: Vec3) => {
    if(!activity.active||props.readOnly||operation.current)return;
    try{
      if(key.startsWith('library:prefab:')){
        if(shapeMenu.current)shapeMenu.current.open=false;
        void props.onPlacePrefab(key.slice(8),point,materialId).then(brushId=>{
          if(brushId&&alive.current){setSelection({brushId});setTool('move');}
        });
        return;
      }
      const placed=key.startsWith('library:')&&props.construction
        ?placeLibrarySection(latest.current,key.slice(8),point,materialId,props.construction)
        :placeWorkshopPrimitive(latest.current,key as WorkshopPrimitive,point,materialId);
      if(shapeMenu.current)shapeMenu.current.open=false;
      void apply(placed.document,'Place Workshop '+key.replace(/^library:/,'')).then(committed=>{
        if(!committed||!alive.current)return;
        props.onPlacedSet?.(placed.document,placed.brushId);
        setSelection({brushId:placed.brushId});
        setTool('move');
      });
    }
    catch(error){setError(String(error));}
  };
  const shapeDrop=useViewportAssetDrop(projectId+'-shapes',shapeViewport,shapePoint,placeShape);
  useImperativeHandle(props.libraryShapes,()=>shapeDrop,[shapeDrop]);
  useEffect(() => {
    if (!droppedSquare || !activity.active || props.readOnly || busy) return;
    setDroppedSquare(null);
    placeShape('floor', droppedSquare);
  }, [droppedSquare, activity.active, props.readOnly, busy]);
  shapePoint.current=(x,y)=>{
    const element=document.elementFromPoint(x,y),svg=element?.closest<SVGSVGElement>('svg.bsp-ortho');
    if(svg){const matrix=svg.getScreenCTM();if(!matrix)return null;const local=new DOMPoint(x,y).matrixTransform(matrix.inverse()),view=svg.dataset.bspView as Exclude<BspView,'perspective'>,axes=viewAxes[view];if(!axes)return null;const point:Vec3=[0,0,0];point[axes[0]]=snapNumber(local.x,grid);point[axes[1]]=snapNumber(-local.y,grid);return point;}
    return element?.closest('canvas')?perspectiveDrop.current?.(x,y)??null:null;
  };
  const [passageShape,setPassageShape]=useState<PassageShape>('rectangle');
  const [diagonalJoin,setDiagonalJoin]=useState(false);
  const [routeSquad,setRouteSquad]=useState('');
  const [reverseRoute,setReverseRoute]=useState(false);
  const [returnDepth,setReturnDepth]=useState(12);
  const [rampJoin,setRampJoin]=useState(false);
  const [pairedPortals,setPairedPortals] = useState(true);
  const [fitOpening,setFitOpening] = useState(false);
  const [opening,setOpening] = useState({width:4,height:3});
  const [headroom,setHeadroom]=useState(2);
  const [clearWidth,setClearWidth]=useState(4);
  const [seamTargetId, setSeamTargetId] = useState(''), [seamFaceId, setSeamFaceId] = useState('');
  const [seedStarts,setSeedStarts]=useState(true);
  const stranded=useMemo(()=>strandedCampaignStarts(doc),[doc]);
  const [rowCount,setRowCount]=useState(2);
  const [rowFacing,setRowFacing]=useState(0);
  const [rowSpacing,setRowSpacing]=useState(2);
  const [paintId, setMaterialId] = useState('');
  // Undo can remove an imported swatch while the draw tool is still active.
  const materialId = doc.materials.find(m => m.id === paintId && !m.name.startsWith('+'))?.id
    ?? doc.materials.find(m => !m.name.startsWith('+'))?.id ?? '';
  const nameInput = useRef<HTMLInputElement>(null);
  const lease = useRef<ReturnType<typeof beginProjectMutation> | null>(null),
    gestureBasis = useRef<QuickForgeDocument | null>(null),
    alive = useRef(true),
    operation = useRef(false);
  const peerCameras=useStudioCameras(projectId);
  const [presence,setPresence] = useState<WorkshopPresence>(() => new Map());
  const [peerPreviews, setPeerPreviews] = useState<(WorkshopPreview & { expiresAt: number })[]>([]);
  const [retainedDraft, setRetainedDraft] = useState<{
    basis: QuickForgeDocument;
    document: QuickForgeDocument;
  } | null>(null);
  useEffect(() => {
    const receive = (event: Event) => {
      const d = (
        event as CustomEvent<{
          projectId: string;
          view?: StudioView | null;
          paused?: boolean;
        }>
      ).detail;
      if (d?.projectId !== projectId) return;
      const view = d.paused ? null : d.view ?? null;
      setPresence(previous => workshopPresence(view,previous));
      const previews = (view?.workshopPreviews ?? []).filter(p => p.author !== view?.authorId);
      setPeerPreviews(current => !previews.length && !current.length ? current :
        previews.map(p => ({ ...p, expiresAt: performance.now() + p.remainingMs })));
    };
    setPresence(new Map());
    setPeerPreviews([]);
    const timer = setInterval(
      () =>
        setPeerPreviews((current) =>
          current.some((p) => p.expiresAt <= performance.now())
            ? current.filter((p) => p.expiresAt > performance.now())
            : current,
        ),
      200,
    );
    window.addEventListener('guilty-spark-studio-status', receive);
    return () => {
      clearInterval(timer);
      sendDrag(projectId, null);
      window.removeEventListener('guilty-spark-studio-status', receive);
    };
  }, [projectId]);
  // Reuse the same snapped hit test and brush outlines as the final drop.
  const [hoverPoint,setHoverPoint]=useState<Vec3|null>(null);
  const hover=shapeDrop.target;
  useEffect(()=>{
    const bounds=shapeViewport.current?.getBoundingClientRect();
    setHoverPoint(hover&&bounds?shapePoint.current?.(bounds.left+hover.x,bounds.top+hover.y)??null:null);
  },[hover,grid]);
  const previewKey=hover?.key;
  const previewVolumes=useMemo(()=>{
    if(!previewKey||!doc.workshop)return [];
    try {
      const placed=previewKey.startsWith('library:')&&props.construction
        ?placeLibrarySection(doc,previewKey.slice(8),[0,0,0],materialId,props.construction)
        :placeWorkshopPrimitive(doc,previewKey as WorkshopPrimitive,[0,0,0],materialId);
      return placed.document.workshop!.brushes.slice(doc.workshop.brushes.length);
    } catch {return [];} // The drop handler displays the specific validation error.
  },[previewKey,doc,materialId,props.construction]);
  const ghosts = peerPreviews.flatMap((p) => {
    const b = w?.brushes.find((b) => b.id === p.brush.brushId);
    return b ? [{ ...b, position: p.brush.position, rotation: p.brush.rotation, scale: p.brush.scale }] : [];
  });
  if(hoverPoint)for(const volume of previewVolumes){
    ghosts.push({...volume,position:volume.position.map((n,i)=>n+hoverPoint[i]) as Vec3});
  }
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      lease.current?.(new Error('Save stopped because Workshop closed during a drag. Reopen Workshop and check the volume before saving.'));
      lease.current = null;
      props.onBusy?.(false);
    };
  }, []);
  function gesture(on: boolean) {
    props.onBusy?.(on || operation.current);
    if (on && !lease.current) {
      lease.current = beginProjectMutation(projectId);
      gestureBasis.current = latest.current;
    }
    if (!on) {
      lease.current?.();
      lease.current = null;
      gestureBasis.current = null;
      sendDrag(projectId, null);
    }
  }
  async function setDestination(room:BspBrush,moveId?:string){
    if(operation.current||disabled||!props.onArrival)return;
    operation.current=true;setBusy(true);props.onBusy?.(true);setError('');
    try{await props.onArrival(room,moveId);}
    catch(problem){if(alive.current)setError(String(problem));}
    finally{operation.current=false;props.onBusy?.(false);if(alive.current)setBusy(false);}
  }
  async function apply(next: QuickForgeDocument, label: string) {
    if (operation.current || props.readOnly) return;
    operation.current = true;
    const expected = latest.current,
      release = beginProjectMutation(projectId);
    let saveFailure: Error | undefined;
    setBusy(true);
    props.onBusy?.(true);
    setError('');
    try {
      let basis = expected,
        candidate = next;
      for (let attempt = 0; attempt < 3; attempt++) {
        const report = await call<GeometryReport>('quickforge_validate', { document: candidate });
        if (!alive.current) {
          saveFailure = new Error('Save stopped because Workshop closed before the geometry check finished. Reopen Workshop and apply the edit again.');
          return false;
        }
        if (latest.current !== basis) {
          candidate = mergeForge(basis, candidate, latest.current);
          basis = latest.current;
          continue;
        }
        const blockers = report.issues.filter(blocksWorkshopEdit);
        if (blockers.length) throw Error(blockers.map((i) => i.message).join('\n'));
        if (props.onCommit(candidate, label) === false)
          throw Error('This window can no longer edit the map. Return to the editing window or export the unapplied geometry.');
        setRetainedDraft(null);
        return true;
      }
      throw Error('Source kept changing during validation. The unapplied BSP source is retained for export');
    } catch (e) {
      saveFailure = new Error('Save stopped because Workshop rejected the pending geometry edit. Review or export the unapplied edit before saving again.');
      if (alive.current) {
        setError(String(e));
        setRetainedDraft({ basis: expected, document: next });
      }
    } finally {
      release(saveFailure);
      operation.current = false;
      props.onBusy?.(false);
      if (alive.current) setBusy(false);
    }
  }
  function updateBrush(brush: BspBrush, label = 'Edit BSP brush') {
    const basis = gestureBasis.current ?? doc;
    if (!basis.workshop) return;
    let draft: QuickForgeDocument;
    try {
      draft = {...basis, workshop:updateWorkshopVolume(basis.workshop, brush)};
    } catch(e) {
      setError(String(e));
      return;
    }
    try {
      return apply(mergeForge(basis, draft, latest.current), label);
    } catch (e) {
      setError(String(e));
      setRetainedDraft({ basis, document: draft });
    }
  }
  const brush = w?.brushes.find((b) => b.id === pick?.brushId);
  // Resolve the same handle against the current topology, including Undo/Redo.
  const partFace = brush && pick?.vertices?.length && (tool === 'vertex' || tool === 'edge')
    ? workshopPartFace(brush, pick.vertices, pick.faceId) : pick?.faceId;
  const face = brush?.faces.find(f => f.id === partFace);
  const selection: Selection | null = pick && pick.vertices?.length && !face ? {brushId: pick.brushId}
    : pick && tool === 'face' && face ? {...pick, vertices: face.vertices}
    : pick && partFace !== pick.faceId ? {...pick, faceId: partFace} : pick;
  const disabled = busy || props.readOnly;
  const linkedCount=w?.portals.filter(p=>p.fit?.brushId===brush?.id&&p.fit).length??0;
  const [keepCut,setKeepCut]=useState<CutResult>('negative');
  const [cutMaterial,setCutMaterial]=useState('');
  const [cutLine,setCutLine]=useState<{brush:BspBrush;plane:WorkshopCut}|null>(null);
  const drawn=cutLine?.brush===brush?cutLine?.plane:null;
  const capMaterial=doc.materials.find(m=>m.id===cutMaterial&&!m.name.startsWith('+'))?.id??
    doc.materials.find(m=>m.id===brush?.faces[0]?.materialId&&!m.name.startsWith('+'))?.id??
    doc.materials.find(m=>!m.name.startsWith('+'))?.id??'';
  const cutPreview=useMemo(()=>{
    if(tool!=='clip'||!brush)return null;
    const plane=drawn??{normal:[0,1,2].map(i=>i===clipAxis?1:0) as Vec3,distance:clipDistance};
    try{
      const parts=[clipBrush(brush,plane.normal,plane.distance,'previewA'),
        clipBrush(brush,plane.normal.map(v=>-v) as Vec3,-plane.distance,'previewB')];
      if(keepCut==='both'&&w&&w.brushes.length>=64)return {parts,issue:'Keep one side or remove a volume. Splitting needs a free slot.'};
      return {parts,plane};
    }catch{return {issue:'Draw a line through the inside of the volume or adjust the plane distance.'};}
  },[brush,drawn,clipAxis,clipDistance,tool,keepCut,w]);
  useEffect(()=>{if(tool!=='clip'||cutLine?.brush!==brush)setCutLine(null);},[brush,tool,cutLine]);
  // The paint swatch belongs to the tool. Inspect the actual faces after selection or Undo.
  const firstMaterial=brush?.faces[0]?.materialId;
  const mixed=!face && brush?.faces.some(f=>f.materialId!==firstMaterial);
  const assignedId=face?.materialId ?? (brush ? (mixed ? undefined : firstMaterial) : materialId);
  const sharedMaterial=doc.materials.find(m=>m.id===assignedId && !m.name.startsWith('+'));
  const sharedShader=resolveWorkshopShader(sharedMaterial?.shaderPath??null,props.materialSource,props.materialBindings);
  const imported=props.materialBindings?.find(b=>b.tagClass==='senv'&&b.nativePath===sharedMaterial?.shaderPath);
  async function importShader(){
    if(disabled||operation.current||!props.onImportShader||!sharedMaterial||!sharedShader)return;
    operation.current=true;
    const release=beginProjectMutation(projectId);
    setBusy(true);props.onBusy?.(true);setError('');
    let failure: Error | undefined;
    try{await props.onImportShader(sharedMaterial.id,sharedShader.id);}
    catch(error){
      failure=new Error('Save stopped because the material could not be imported. Check its source and try again.');
      if(alive.current)setError(String(error));
    }
    finally{release(failure);operation.current=false;props.onBusy?.(false);if(alive.current)setBusy(false);}
  }
  const portalPreview = useMemo(() => {
    if (!w || !portalDraft) return null;
    try { return {points: previewWorkshopPortal(w, portalDraft).points, error: ''}; }
    catch (e) { return {points: null, error: e instanceof Error ? e.message : String(e)}; }
  }, [w, portalDraft]);
  const portalPoints = portalPreview?.points;
  const portalEditor = portalDraft && <div className="bsp-portal-editor" aria-label="Passage portal preview">
    <label>Position along passage · {Number((portalDraft.fraction * 100).toFixed(2))}%
      <input ref={portalSlider} type="range" aria-label="Portal position along passage"
        min={5} max={95} step={1} value={Math.round(portalDraft.fraction*100)} disabled={disabled}
        onChange={event=>setPortalDraft({...portalDraft,fraction:Number(event.target.value)/100})}/>
    </label>
    {portalPreview?.error && <small role="alert">{portalPreview.error}</small>}
    <div className="bsp-actions">
      <button type="button" disabled={disabled || !portalPoints || portalDraft.fraction === portalDraft.moving?.fit?.fraction}
        onClick={async () => {
          try {
            const next = applyWorkshopPortal(doc, portalDraft);
            if (await apply(next, portalDraft.moving ? 'Move fitted passage portal' : 'Place fitted passage portal'))
              setPortalDraft(null);
          } catch (e) { setError(String(e)); }
        }}>
        {portalDraft.moving ? 'Apply portal position' : 'Place fitted portal'}
      </button>
      <button type="button" disabled={disabled} onClick={()=>setPortalDraft(null)}>Cancel portal</button>
    </div>
  </div>;
  function pickMaterialSurface(pick: Selection) {
    setSelection(pick);
    if (disabled) return;
    const sourceBrush = w?.brushes.find(candidate => candidate.id === pick.brushId);
    const sourceFace = sourceBrush?.faces.find(candidate => candidate.id === pick.faceId);
    if (!sourceBrush || !sourceFace) return;
    if (materialAction === 'sample') {
      const material = doc.materials.find(candidate => candidate.id === sourceFace.materialId);
      if (material && !material.name.startsWith('+')) {
        setMaterialId(material.id);
        setMaterialAction('paint');
      }
    }
    if (materialAction === 'paint' && sourceFace.materialId !== materialId) {
      const material = doc.materials.find(candidate => candidate.id === materialId);
      if (!material || material.name.startsWith('+')) return;
      updateBrush({...sourceBrush, faces: sourceBrush.faces.map(candidate =>
        candidate.id === sourceFace.id ? {...candidate, materialId} : candidate)}, 'Paint BSP face material');
    }
  }
  // Use the same evaluated source mesh as the viewport/compiler. Exclude the
  // selected volume and non-collision portals so a brush cannot support itself.
  const snapBrushToFloor = useEndToFloor({
    enabled: !!brush && !disabled && !!props.mesh,
    clearance: 0,
    revision: [doc, props.mesh],
    projectId,
    selectionKey: brush?.id ?? '',
    readGeometry: () => ({
      selected: brush ? [{
        id: brush.id, name: brush.name, matrix: new THREE.Matrix4(),
        collision: {positions: brush.vertices.flatMap(vertex => worldVertex(brush, vertex)), indices: []},
      }] : [],
      others: [],
      terrain: props.mesh ? {
        positions: props.mesh.positions,
        indices: props.mesh.parts
          .filter(part => part.brushId !== brush?.id && !w?.portals.some(portal => portal.id === part.brushId))
          .flatMap(part => props.mesh!.indices.slice(part.indexStart, part.indexStart + part.indexCount)),
      } : null,
    }),
    onDrop: async delta => {
      if (!brush) return false;
      return (await updateBrush(
        {...brush, position: [brush.position[0], brush.position[1], brush.position[2] + delta]},
        'Snap BSP volume to floor',
      )) === true;
    },
    onError: setError,
  });
  const seamTargets = w?.brushes.filter(b => b.role === 'space' && b.id !== brush?.id) ?? [];
  const seamTarget = seamTargets.find(b => b.id === seamTargetId) ?? seamTargets[0];
  const seamEnd = seamTarget?.faces.find(f => f.id === seamFaceId) ?? seamTarget?.faces.find(f =>
    !!brush && !!face && dot(worldFaceNormal(brush, face), worldFaceNormal(seamTarget, f)) < -0.99999);
  const fromNormal=brush&&face&&worldFaceNormal(brush,face);
  const toNormal=seamTarget&&seamEnd&&worldFaceNormal(seamTarget,seamEnd);
  const returning=!!(fromNormal&&toNormal&&Math.abs(fromNormal[2])<=1e-6&&Math.hypot(...sub(fromNormal,toNormal))<=1e-6);
  const bend=returning||!!(fromNormal && toNormal && Math.abs(fromNormal[2])<=1e-6 &&
    Math.abs(toNormal[2])<=1e-6 && Math.abs(dot(fromNormal,toNormal))<0.99999);
  const campaignSquads=doc.gameMode==='campaign'&&!doc.native&&['mccSteam','haloCustomEdition','chupathingyCe'].includes(doc.runtimeId)
    ?doc.campaignEncounters??[]:[];
  type ReturnPassage=PassageEnds & {projectId:string;squad:string;reverse:boolean};
  const [back,setBack]=useState<ReturnPassage>();
  const restoring=useRef<ReturnPassage|undefined>(undefined);
  const joinPanel=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{setBack(undefined);},[projectId]);
  useLayoutEffect(()=>{
    setRouteSquad('');
    setReverseRoute(false);
  },[projectId,brush?.id,face?.id,seamTargetId,seamFaceId]);
  useLayoutEffect(()=>{
    const saved=restoring.current;
    restoring.current=undefined;
    if(saved&&saved.projectId===projectId&&saved.from===brush?.id&&saved.wall===face?.id&&
       saved.to===seamTargetId&&saved.end===seamFaceId&&joinPanel.current){
      setRouteSquad(saved.squad);
      setReverseRoute(saved.reverse);
      joinPanel.current.open=true;
      joinPanel.current.querySelector('summary')?.focus();
      joinPanel.current.scrollIntoView({block:'start'});
    }
  },[back,projectId,brush?.id,face?.id,seamTargetId,seamFaceId]);
  const patrolName=(bend||fitOpening)&&campaignSquads.some(e=>e.name===routeSquad)?routeSquad:'';
  function withPatrol(joined:QuickForgeDocument,segments:BspBrush[]){
    const workshop=finishWorkshopSpaces(joined.workshop!,joined.materials,segments.map(b=>b.id),props.construction?.passageMaterials);
    const finished={...joined,workshop};
    return patrolName?patrolWorkshopPassage(finished,segments,patrolName,reverseRoute,clearWidth,headroom):finished;
  }
  const clearance=passageClearance(passageShape,opening,headroom,clearWidth);
  const widenTo=clearance?.widenTo;
  const {joinInfo,widenIssue}=useMemo(()=>{
    function preview(width:number){
      if((!fitOpening&&!bend)||!brush||!face||!seamTarget||!seamEnd)return null;
      try{
        const section={...opening,width,shape:passageShape};
        if(bend){
          const passage=connectWorkshopBend(doc,brush,face.id,seamTarget,seamEnd.id,
            'preview-bend','Preview',undefined,{...section,ramp:rampJoin,returnDepth:returning?returnDepth:undefined},pairedPortals);
          return {segments:passage.brushes,turn:passage.angleDegrees,length:passage.length,bendGrade:Math.abs(passage.grade)};
        }
        const hall=joinWorkshopFaces(brush,face.id,seamTarget,seamEnd.id,'preview','Preview',undefined,
          {...section,ramp:rampJoin,diagonal:diagonalJoin});
        const [x,y,z]=sub(hall.vertices[hall.vertices.length/2],hall.vertices[0]);
        const wallWidth=Math.hypot(...sub(hall.vertices[1],hall.vertices[0]));
        return {segments:[hall],grade:Math.abs(z)/Math.hypot(x,y),wallWidth};
      }catch(e){return {issue:e instanceof Error?e.message:String(e)};}
    }
    const joinInfo=preview(opening.width);
    const widenIssue=widenTo&&joinInfo&&!joinInfo.issue?preview(widenTo)?.issue:undefined;
    return {joinInfo,widenIssue};
  },[fitOpening,brush,face,seamTarget,seamEnd,opening,rampJoin,diagonalJoin,passageShape,bend,returning,returnDepth,doc,pairedPortals,widenTo]);
  const [pathReport,setPathReport]=useState<{preview:typeof joinInfo;width:number;height:number;message:string;blocker?:string}>();
  function checkPassage(){
    if(!w||!joinInfo?.segments)return;
    let message:string,blocker:string|undefined;
    try{
      const result=reviewWorkshopPassage(w,joinInfo.segments,clearWidth,headroom);
      blocker=result.conflicts.find(hit=>hit.brushId)?.brushId;
      message=result.conflicts.map(hit=>'Section '+(hit.from+1)+' · '+hit.reason+' · '+hit.part+
        ', '+Number(hit.distance.toFixed(2))+' units in.').join(' ')||
        'No obstacles found across the selected width, height and level turns. Test slopes and vehicle steering in play.';
      if(result.conflicts.some(hit=>hit.reason==='Open space below the route'))
        message+=' Extend the floor across the opening or move the passage onto supported ground.';
    }catch(error){message=error instanceof Error?error.message:String(error);}
    setPathReport({preview:joinInfo,width:clearWidth,height:headroom,message,blocker});
  }
  function chooseTool(next: BspTool) {
    setTool(next);
    if (selection && brush) setSelection({...selection,
      vertices: next === 'face' ? face ? [...face.vertices] : undefined
        : next === 'edge' && selection.vertices?.length === 2 || next === 'vertex' && selection.vertices?.length === 1
          ? selection.vertices : undefined});
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if(!activity.active)return;
      if (
        (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable="true"]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('canvas[data-gs-fly-active="true"]')
      )
        return;
      if (e.code === 'KeyW') setTool('move');
      if (e.code === 'KeyE') setTool('rotate');
      if (e.code === 'KeyR') setTool('scale');
      if (e.code === 'Escape') {
        setSelection(null);
        setTool('select');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [activity.active,setTool, setSelection]);
  const fields = (label: string, values: Vec3, change: (v: Vec3) => void, step = 0.5) => (
    <fieldset>
      <legend>{label}</legend>
      <div className="bsp-workshop-vector">
        {values.map((v, k) => (
          <label className="bsp-workshop-axis" key={k}>
            <span className={['gs-axis-x', 'gs-axis-y', 'gs-axis-z'][k]}>{['X', 'Y', 'Z'][k]}</span>
            <NumberField
              label={['X', 'Y', 'Z'][k]}
              value={v}
              step={step}
              onCommit={(value) => change(values.map((x, j) => (j === k ? value : x)) as Vec3)}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
  function newBrush(lo: Vec3, hi: Vec3) {
    if (!w) return;
    try {
      const shape = tool === 'drawSolid' ? 'solid' : tool === 'drawRamp' ? 'ramp' : tool === 'drawPassage' ? 'corridor' : 'room';
      const b = drawWorkshopShape(w, shape, lo, hi, materialId, crypto.randomUUID());
      void apply({ ...doc, workshop: { ...w, brushes: [...w.brushes, b] } }, 'Draw BSP volume');
      setSelection({ brushId: b.id });
    } catch (e) {
      setError(String(e));
    }
  }
  const retainedDraftNotice = retainedDraft && (
    <Notice>
      <span>An unapplied BSP source edit is retained.</span>{' '}
      <button
        type="button"
        onClick={() => {
          try {
            downloadLocalText('Workshop-unapplied-source.json', JSON.stringify({ schemaVersion: 1, projectId, ...retainedDraft }, null, 2), 'application/json');
          } catch (error) {
            setError(String(error));
          }
        }}
      >
        Export unapplied source
      </button>
    </Notice>
  );
  if (!w)
    return (
      <section className="bsp-intro">
        <h2>BSP Workshop</h2>
        {caveReview ? <>
          <h3>Review cave conversion</h3>
          <p>Standalone tunnel shells cannot build directly. Workshop converts each rim segment into a
            solid volume around an open bore. It does not cut through walls or terrain.</p>
          {caveReview.candidate
            ? <p>Conversion replaces all {doc.geometry.length} source brushes
              with {caveReview.candidate.workshop!.brushes.length} editable volumes in one undoable edit.
              Materials, starts, placements and game settings stay in the level. Save a separate copy
              first to keep both versions. Native validation runs before the edit. Build separately to
              verify collision.</p>
            : <Notice tone="warning">{caveReview.problem}</Notice>}
        </> : <p>
          Build rooms, openings and ramps here. The original brush source, materials and UVs stay editable.
          Halo Tool builds the structure and collision in a separate job.
        </p>}
        <div className="bsp-entry-actions">
          {!caveReview && <>
          <button disabled={disabled || !!doc.native} onClick={() => {
            try {
              const source = {schemaVersion: 1 as const, brushes: [], portals: []};
              const room = drawWorkshopShape(source, 'room', [-8, -6, 0], [8, 6, 5], materialId, crypto.randomUUID());
              const next={...doc,geometry:[],workshop:{...source,brushes:[room]}};
              if(seedStarts&&!doc.spawns.length)next.spawns=roomPlayerStarts(next,room);
              void apply(next,'Start Workshop with one room');
              setSelection({brushId: room.id});
            } catch (e) {setError(String(e));}
          }}>Start with one room</button>
          {!doc.native&&!doc.spawns.length&&<label title="Place editable starts in the single room or connected rooms">
            <input type="checkbox" checked={seedStarts} disabled={disabled} onChange={e=>setSeedStarts(e.target.checked)}/>
            {workshopStartCount(doc.gameMode)===1?'Include a player start':'Include 4 player starts'}
          </label>}
          {props.onOutdoor && <button disabled={disabled||!!doc.native} onClick={props.onOutdoor}>Start with terrain</button>}
          </>}
          <button
            disabled={disabled || !!doc.native || !!caveReview?.problem}
            onClick={() => {
              try {
                const source = caveReview ? caveReview.candidate : workshopFromPrimitives(doc);
                if (source) void apply(source, 'Convert simple QuickForge source to BSP Workshop');
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            Use current QuickForge geometry
          </button>
          {!caveReview && <button
            disabled={disabled || !!doc.native}
            onClick={() => {
              try {
                void apply(workshopExample(doc,seedStarts), 'Create two-room Workshop source example');
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            Two rooms + corridor + ramp
          </button>}
          <button disabled={busy} onClick={props.onBack}>Back to QuickForge</button>
        </div>
        {!caveReview && <p>
          Starting the example replaces the geometry as one undoable edit. Existing assets, starts, objectives
          and game mode are kept; validation identifies anything that needs moving. Save a separate project
          copy to keep both versions. Admitted native collaboration source requires a separate Workshop
          project.
        </p>}
        {error && <Notice>{error}</Notice>}
        {retainedDraftNotice}
      </section>
    );
  return (
    <section
      className="bsp-workshop"
      data-history-project={projectId}
      aria-label="Native BSP Workshop"
      data-source-sha={props.report?.sourceSha256 ?? ''}
      data-source-valid={props.report?.valid ?? false}
      data-textures={Object.keys(materialPreview.textures).length}
      data-workshop-preview-count={ghosts.length}
      data-selected-brush={brush?.id ?? ''}
      data-selected-face={face?.id ?? ''}
      data-selected-vertices={selection?.vertices?.join(',') ?? ''}
      data-part-gizmo={!!(selection?.vertices?.length && ['face', 'edge', 'vertex'].includes(tool) && !disabled)}
      data-geometry-tool={tool}
    >
      <div className="bsp-toolbar">
        <strong>BSP Workshop</strong>
        <span className="bsp-tools">
          {toolList.map(([id, label, help]) => (
            <button
              key={id}
              disabled={disabled}
              className={tool === id ? 'selected' : ''}
              aria-pressed={tool === id}
              title={help}
              onClick={() => chooseTool(id)}
            >
              {label}
            </button>
          ))}
        </span>
        <button type="button" disabled={!brush || disabled || !props.mesh}
          title="Place the selected volume on supporting collision (End)" onClick={snapBrushToFloor}>
          Snap to floor
        </button>
        <label>
          Grid
          <select
            aria-label="BSP grid spacing"
            value={grid}
            onChange={(e) => setGrid(Number(e.target.value))}
          >
            {[0, 0.125, 0.25, 0.5, 1, 2, 4].map((v) => (
              <option key={v} value={v}>
                {v || 'Off'}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={wire} onChange={(e) => setWire(e.target.checked)} />
          Wire
        </label>
        <HelpTip help="Rooms represent playable air; solids remove air. Overlap a passage into adjoining rooms to cut real openings. Draw in top/front/side; middle-drag pans, wheel zooms. Select faces/vertices/edges for local edits. Every edit validates before one Undo step. Native builds are in Build tools below." />
      </div>
      {props.readOnly && (
        <Notice>
          This participant has viewing permission. Camera and selection remain available; ask the owner for
          editing permission to change Workshop source.
        </Notice>
      )}
      {retainedDraftNotice}
      <div className="bsp-shape-toolbar">
        <details ref={shapeMenu}>
          <summary>Shapes ▾</summary>
          <div role="group" aria-label="Drop-in BSP shapes">
            {WORKSHOP_SHAPES.map(([kind, label, accessibleLabel, title]) => (
              <button key={kind} disabled={disabled} aria-label={accessibleLabel} title={title ?? 'Click to add at the origin, or drag into a 3D or orthographic view. Use Move and Scale to position and resize.'}
                onPointerDown={event=>{shapeDrop.begin({key:kind},event);}}
                onClick={event=>shapeDrop.activate({key:kind},event,[0,0,0])}>
                {label}
              </button>
            ))}
          </div>
        </details>
        {tool === 'material' && <div role="group" aria-label="Viewport material tools" className="bsp-tools">
          <button type="button" disabled={disabled} aria-pressed={materialAction==='sample'}
            onClick={()=>setMaterialAction(materialAction==='sample'?'select':'sample')}>Sample surface</button>
          <button type="button" disabled={disabled} aria-pressed={materialAction==='paint'}
            onClick={()=>setMaterialAction(materialAction==='paint'?'select':'paint')}>Paint faces</button>
          {materialAction==='paint'&&<label>Paint with <select aria-label="Paint material" value={materialId}
            disabled={disabled} onChange={event=>setMaterialId(event.target.value)}>
            {doc.materials.filter(m=>!m.name.startsWith('+')).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
          </select></label>}
        </div>}
        <button type="button" aria-pressed={showSlopes} onClick={()=>setShowSlopes(!showSlopes)}>Show slopes</button>
        {showSlopes&&<small>Green ≤ 25% · Amber ≤ 35% · Red steeper. Grades from the source mesh. Check clearance in the compiled map.</small>}
        <small>Drop a shape → select its volume or face → drag an axis or edit Properties. Rooms are playable air; walls, ramps and stairs are solid.</small>
      </div>
      {shapeDrop.dragging&&<div className="viewport-asset-drop-hint">Drop shape into a BSP view</div>}
      <div className="bsp-body">
        <div
          ref={shapeViewport}
          className={`bsp-views ${maximized ? 'maximized' : ''}`}
          style={{
            gridTemplateColumns: maximized ? '1fr' : `${splitX}% 1fr`,
            gridTemplateRows: maximized ? '1fr' : `${splitY}% 1fr`,
          }}
        >
          {(['perspective', 'top', 'front', 'side'] as BspView[])
            .filter((view) => !maximized || maximized === view)
            .map((view) => (
              <div className="bsp-view" key={view}>
                <header>
                  <b>
                    {view === 'perspective'
                      ? 'Perspective'
                      : `${view[0].toUpperCase()}${view.slice(1)} · ${view === 'top' ? 'X / Y' : view === 'front' ? 'X / Z' : 'Y / Z'}`}
                  </b>
                  <button
                    aria-label={`${maximized ? 'Restore four views' : 'Maximize'} ${view}`}
                    onClick={() => setMaximized(maximized ? null : view)}
                  >
                    {maximized ? 'Four views' : '⛶'}
                  </button>
                </header>
                {view === 'perspective' ? (
                  activity.graphicsResident&&<Canvas
                    key={String(q.antialias)}
                    dpr={q.dpr}
                    gl={{ antialias: q.antialias, alpha: false }}
                    onPointerMissed={() => setSelection(null)}
                  >
                    <ViewportActivity />
                    <WorkshopDropPoint point={perspectiveDrop}/>
                    <PerspectiveCamera
                      makeDefault
                      position={[36, -36, 28]}
                      up={[0, 0, 1]}
                      fov={60}
                      userData={{ gsEditorCamera: true }}
                    />
                    <OrbitControls makeDefault target={[12, 0, 1]} enableDamping={false} />
                    <ViewportSession id={projectId} channel="bsp" requiresControls />
                    <StudioCameraLines peers={peerCameras}/>
                    <FrameWorkshopBrush request={props.frameBrush} brush={brush} errors={props.frameErrors ? props.wrlOverlay : null} />
                    <RightMouseFly />
                    {props.wrlOverlay && <WrlErrorOverlay diagnostics={props.wrlOverlay} />}
                    <SceneEnvironment value={sourceSurfaceEnvironment(doc.environment)} overrideLighting />
                    {props.mesh && (
                      <BspSurfaces
                        mesh={props.mesh}
                        doc={doc}
                        selection={selection}
                        onSelect={tool === 'material' ? pickMaterialSurface : undefined}
                        wire={wire}
                        showSlopes={showSlopes}
                        textures={materialPreview.textures}
                        views={materialPreview.views}
                      />
                    )}
                    {portalPoints && <Line points={[...portalPoints,portalPoints[0]]} color="#8ef4fc" lineWidth={3} depthTest={false} />}
                    {!['drawSpace', 'drawPassage', 'drawSolid', 'drawRamp', 'measure', 'material'].includes(tool) &&
                      <BspSourcePicker brushes={w.brushes} tool={tool} onSelect={setSelection}/>}
                    {w.brushes.map((b) => (
                      <BrushOutline
                        key={b.id}
                        brush={b}
                        active={brush?.id === b.id}
                        peerColor={presence.get(b.id)?.color}
                        onSelect={() => setSelection({ brushId: b.id })}
                      />
                    ))}
                    {ghosts.map((b, i) => (
                      <BrushOutline
                        key={`preview-${i}-${b.id}`}
                        brush={b}
                        active={false}
                        preview
                        onSelect={() => {}}
                      />
                    ))}
                    {brush && ['move', 'rotate', 'scale'].includes(tool) && !disabled && (
                      <BrushGizmo
                        projectId={projectId}
                        brush={brush}
                        mode={tool === 'move' ? 'translate' : (tool as 'rotate' | 'scale')}
                        snap={grid}
                        onChange={(b) => updateBrush(b, 'Transform BSP volume')}
                        onDrag={gesture}
                      />
                    )}
                    {brush && selection?.vertices?.length && ['face', 'edge', 'vertex'].includes(tool) && !disabled &&
                      <BspPartGizmo key={`${brush.id}:${selection.vertices.join(',')}`} brush={brush}
                        vertices={selection.vertices} snap={grid} onDrag={gesture}
                        onChange={next => updateBrush(next, 'Move BSP face / edge / vertex')}/>}
                  </Canvas>
                ) : (
                  <Ortho
                    projectId={projectId}
                    view={view}
                    brushes={w.brushes}
                    ghosts={ghosts}
                    presence={presence}
                    peerCameras={peerCameras}
                    selected={selection}
                    tool={tool}
                    grid={grid}
                    height={height}
                    disabled={!!disabled}
                    onSelect={setSelection}
                    keepCut={keepCut}
                    cutParts={cutPreview?.parts}
                    onCut={(brush,plane)=>{setCutLine({brush,plane});setError('');}}
                    onBrush={newBrush}
                    onMove={(b) => updateBrush(b, 'Drag BSP geometry')}
                    onGesture={gesture}
                  />
                )}
              </div>
            ))}
          {!maximized && (
            <>
              <div
                className="bsp-split-x"
                aria-label="Resize BSP viewport columns"
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-valuenow={splitX}
                aria-valuemin={25}
                aria-valuemax={75}
                style={{ left: `${splitX}%` }}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                  setSplitX(Math.max(25, Math.min(75, ((e.clientX - rect.left) / rect.width) * 100)));
                }}
                onKeyDown={(e) => {
                  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    e.preventDefault();
                    setSplitX(Math.max(25, Math.min(75, splitX + (e.key === 'ArrowRight' ? 2 : -2))));
                  }
                }}
              />
              <div
                className="bsp-split-y"
                aria-label="Resize BSP viewport rows"
                role="separator"
                tabIndex={0}
                aria-orientation="horizontal"
                aria-valuenow={splitY}
                aria-valuemin={25}
                aria-valuemax={75}
                style={{ top: `${splitY}%` }}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                  setSplitY(Math.max(25, Math.min(75, ((e.clientY - rect.top) / rect.height) * 100)));
                }}
                onKeyDown={(e) => {
                  if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault();
                    setSplitY(Math.max(25, Math.min(75, splitY + (e.key === 'ArrowDown' ? 2 : -2))));
                  }
                }}
              />
            </>
          )}
        </div>
        <aside className="bsp-properties">
          <BspWorkshopGuide draw={chooseTool} rename={() => {
            if (!brush && w.brushes[0]) setSelection({brushId: w.brushes[0].id});
            requestAnimationFrame(() => {nameInput.current?.focus(); nameInput.current?.select();});
          }} objects={props.onAssets} build={props.onBuildSettings}/>
          <MegaworldAtlas projectId={projectId} layout={props.atlasLayout} onLayout={props.onAtlasLayout} readOnly={props.readOnly}/>
          <div className="bsp-source-list">
            <b>Named volumes <small>{w.brushes.length} editable</small></b>
            {w.brushes.map((b) => (
              <button
                key={b.id}
                className={brush?.id === b.id ? 'selected' : ''}
                aria-description={presence.has(b.id) ? 'Selected by ' + presence.get(b.id)?.names : undefined}
                title={`${b.name}${presence.has(b.id) ? ' · Selected by ' + presence.get(b.id)?.names : ''} · ${b.role === 'space' ? 'Playable room / passage' : b.role === 'cut' ? 'Cut through solid brushes' : 'Solid geometry'}. Select to rename or reshape.`}
                onClick={() => setSelection({ brushId: b.id })}
              >
                {b.role === 'space' ? '◇' : b.role === 'cut' ? '◌' : '◆'} {b.name}
                {presence.has(b.id) && <small aria-hidden="true" className="bsp-peer" style={{color:presence.get(b.id)?.color}}>● {presence.get(b.id)?.names}</small>}
              </button>
            ))}
          </div>
          <div className="bsp-source-fields" aria-busy={busy}>
            <fieldset disabled={disabled}>
              <legend>{brush?.name ?? 'Construction'}</legend>
              {back&&back.projectId===projectId&&<>
                {w&&passageEndsAvailable(w.brushes,back)?<button type="button" onClick={()=>{
                  restoring.current=back;
                  setSelection({brushId:back.from,faceId:back.wall});
                  setTool('face');
                  setSeamTargetId(back.to);
                  setSeamFaceId(back.end);
                  setBack(undefined);
                  setPathReport(undefined);
                }}>Return to passage</button>:<small>A passage wall changed. Undo to restore it.</small>}
                <button type="button" onClick={()=>setBack(undefined)}>Dismiss</button>
              </>}
              {['drawSpace', 'drawPassage', 'drawSolid', 'drawRamp'].includes(tool) && (
                <NumberField
                  label="New volume height / depth"
                  value={height}
                  min={0.1}
                  max={512}
                  step={0.5}
                  onCommit={setHeight}
                />
              )}
              {brush && (
                <>
                  <label>
                    Volume name
                    <input
                      ref={nameInput}
                      aria-label="Volume name"
                      key={brush.id + brush.name}
                      defaultValue={brush.name}
                      maxLength={100}
                      onKeyDown={e => {if (e.key === 'Enter') e.currentTarget.blur();}}
                      onBlur={(e) => {
                        if (e.target.value !== brush.name) try {
                          updateBrush(renameWorkshopBrush(brush, e.target.value), 'Rename BSP brush');
                        } catch (error) {setError(String(error));}
                      }}
                    />
                  </label>
                  {props.onArrival&&brush.role==='space'&&tool==='move'&&
                    <button type="button" disabled={disabled} title="Place a trigger on clear floor and add a Reach objective before the mission ending." onClick={()=>setDestination(brush)}>{doc.startingProfile?'Add room objective':'Add room objective + starting pistol'}</button>}
                  {props.onArrival&&brush.role==='space'&&tool==='move'&&arrivals.length>0&&
                    <details><summary>Move a mission destination here</summary>
                      <label>Mission destination<select aria-label="Mission destination" value={arrivals.some(row=>row.id===arrivalId)?arrivalId:''}
                        onChange={e=>setArrivalId(e.target.value)} disabled={disabled}>
                        <option value="">Choose an objective…</option>
                        {arrivals.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}
                      </select></label>
                      <small>Fits the shared trigger to a 2 × 2 × 1 area on this floor. All linked events move with it. Review directions in Mission Director.</small>
                      <button type="button" disabled={disabled||!arrivals.some(row=>row.id===arrivalId)} onClick={()=>setDestination(brush,arrivalId)}>Move and fit destination</button>
                    </details>}
                  {tool === 'vertex' && <label>
                    Corner · world position
                    <select aria-label="BSP corner" value={selection?.vertices?.[0] ?? ''}
                      onChange={event => {
                        const value = event.target.value;
                        setSelection(value ? {brushId: brush.id, vertices: [Number(value)]} : {brushId: brush.id});
                      }}>
                      <option value="">Pick in the view or choose here</option>
                      {brush.vertices.map((v, i) => (
                        <option key={i} value={i}>
                          {i + 1} · {worldVertex(brush, v).map((n, axis) => 'XYZ'[axis] + ' ' + Number(n.toFixed(3))).join('   ')}
                        </option>
                      ))}
                    </select>
                    <small>Bent walls split into flat faces with the same material. Use Undo to reverse the move.</small>
                  </label>}
                  {selection?.vertices?.length ? (
                    <>
                      {fields('Move selected vertices by', offset, setOffset)}
                      <button
                        type="button"
                        onClick={() => {
                          const movement = offset.map(v => snapNumber(v, grid)) as Vec3;
                          if (!movement.some(Boolean)) {
                            setError(grid ? 'Enter a distance of at least one grid step or turn Grid off for a smaller move.' : 'Enter a distance on X, Y or Z.');
                            return;
                          }
                          updateBrush(moveWorkshopVertices(brush, selection.vertices!, movement), 'Move BSP ' + tool);
                        }}
                      >
                        {tool === 'vertex' ? 'Move corner' : tool === 'edge' ? 'Move edge' : 'Move face'}
                      </button>
                    </>
                  ) : null}
                  {fields('Position', brush.position, (v) =>
                    updateBrush({ ...brush, position: v }, 'Move BSP brush'),
                  )}
                  {fields(
                    'Rotation · degrees',
                    brush.rotation.map((v) => (v * 180) / Math.PI) as Vec3,
                    (v) =>
                      updateBrush(
                        { ...brush, rotation: v.map((v) => (v * Math.PI) / 180) as Vec3 },
                        'Rotate BSP brush',
                      ),
                    15,
                  )}
                  {fields(
                    'Scale',
                    brush.scale,
                    (v) => updateBrush({ ...brush, scale: v }, 'Scale BSP brush'),
                    0.1,
                  )}
                  {linkedCount > 0 && <button type="button" disabled={disabled || !!portalDraft && !portalDraft.moving} onClick={() => {
                    const panel = doorwayPanel.current;
                    if (!panel) return;
                    panel.open = true;
                    if (portalDraft?.moving) portalSlider.current?.focus();
                    else panel.querySelector<HTMLElement>('[data-linked="true"] button')?.focus();
                  }}>Edit fitted portals · {linkedCount}</button>}
                  <label className="bsp-texture-density" title="Keep texture repetitions at a fixed world size when extending or resizing geometry. Older volumes retain their saved local UV layout until you enable this.">
                    <input type="checkbox" checked={brush.worldUv ?? false}
                      onChange={event => updateBrush({...brush, worldUv: event.target.checked}, 'Change BSP texture tiling space')}/>
                    World-sized texture tiling
                  </label>
                  <div className="bsp-inline">
                    <button
                      onClick={() => {
                        const b = {
                          ...structuredClone(brush),
                          id: crypto.randomUUID(),
                          name: `${brush.name} copy`,
                          position: brush.position.map((v, k) => v + (k === 0 ? grid || 1 : 0)) as Vec3,
                        };
                        try {
                          void apply({...doc, workshop:duplicateWorkshopVolume(w,brush.id,b)},'Duplicate BSP brush')
                            .then(saved=>{if(saved)setSelection({brushId:b.id});});
                        } catch(e){setError(String(e));}
                      }}
                    >
                      Duplicate
                    </button>
                    <button
                      onClick={() => {
                        void apply(
                          { ...doc, workshop: { ...w, brushes: w.brushes.filter((b) => b.id !== brush.id), portals:w.portals.filter(p=>p.fit?.brushId!==brush.id) } },
                          'Delete BSP brush',
                        );
                      }}
                    >
                      Delete volume{linkedCount>0 && " + "+linkedCount+" portal"+(linkedCount===1?"":"s")}
                    </button>
                  </div>
                  <label>
                    Source face
                    <select
                      aria-label="BSP source face"
                      value={selection?.faceId ?? ''}
                      onChange={(e) =>
                        setSelection({
                          brushId: brush.id,
                          faceId: e.target.value,
                          vertices:
                            tool === 'face'
                              ? brush.faces.find((f) => f.id === e.target.value)?.vertices
                              : undefined,
                        })
                      }
                    >
                      <option value="">Whole brush</option>
                      {brush.faces.map((f) => (
                        <option key={f.id} value={f.id}>
                          {workshopFaceLabel(brush, f)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {face && (
                    <>
                      <NumberField
                        label="Extrude depth"
                        value={depth}
                        min={0.01}
                        max={512}
                        step={0.5}
                        onCommit={setDepth}
                      />
                      <button
                        onClick={async() => {
                          try {
                            const next = extrudeFace(brush, face.id, depth, crypto.randomUUID());
                            if(await apply(
                              { ...doc, workshop: { ...w, brushes: [...w.brushes, next] } },
                              'Extrude BSP face into connected brush',
                            ))setSelection({ brushId: next.id });
                          } catch (e) {
                            setError(String(e));
                          }
                        }}
                      >
                        Extrude face
                      </button>
                      {brush.role === 'space' && <details ref={joinPanel} className="bsp-seam-tools">
                        <summary>Join source faces</summary>
                        <p>Choose facing walls for a straight passage or angled walls for a bend. For a U-turn, choose walls facing the same way.</p>
                        <label>To volume<select aria-label="Join target volume" value={seamTarget?.id ?? ''}
                          onChange={event => {setSeamTargetId(event.target.value); setSeamFaceId('');}}>
                          {!seamTargets.length && <option value="">Add another room first</option>}
                          {seamTargets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                        </select></label>
                        <label>To face<select aria-label="Join target face" value={seamEnd?.id ?? ''} onChange={event => setSeamFaceId(event.target.value)}>
                          <option value="" disabled>Choose a wall or end face</option>
                          {seamTarget?.faces.map(f => <option key={f.id} value={f.id}>{workshopFaceLabel(seamTarget, f)}</option>)}
                        </select></label>
                        {!bend && <label><input type="checkbox" checked={fitOpening} onChange={e=>setFitOpening(e.target.checked)}/>Fit passage to shared wall area</label>}
                        {(bend || fitOpening) && <>
                          <label>Passage shape<select value={passageShape} onChange={e=>setPassageShape(e.target.value as PassageShape)}>
                            <option value="rectangle">Flat ceiling</option>
                            <option value="arch">Arched tunnel</option>
                            <option value="gallery">Forerunner hall</option>
                          </select></label>
                          {!bend && <label><input type="checkbox" checked={diagonalJoin} onChange={e=>setDiagonalJoin(e.target.checked)}/>Diagonal passage between wall centers</label>}
                          {!bend && diagonalJoin&&<small>Width is measured across the path.{joinInfo?.wallWidth!==undefined?' Each wall opening is '+joinInfo.wallWidth.toFixed(2)+' units wide.':''}</small>}
                          <label>Passage width<input type="number" min="0.01" step="any" value={opening.width||''} onChange={e=>setOpening({...opening,width:Number(e.target.value)})}/></label>
                          <label>Passage height<input type="number" min="0.01" step="any" value={opening.height||''} onChange={e=>setOpening({...opening,height:Number(e.target.value)})}/></label>
                          <button onClick={()=>setOpening({width:6,height:4})}>Use Warthog opening · 6 × 4</button>
                          <div className="bsp-workshop-vector" style={{alignItems:'center'}}>
                            {clearance&&<svg role="img" aria-label="Passage cross-section" width="66" height="46"
                              viewBox={[-opening.width/2,0,opening.width,opening.height].join(' ')} style={{overflow:'visible'}}>
                              <polygon points={clearance.outline.map(([x,z])=>[x,opening.height-z].join(',')).join(' ')}
                                fill="currentColor" fillOpacity=".12" stroke="currentColor" vectorEffect="non-scaling-stroke"/>
                              {headroom<=opening.height&&<line x1={-clearance.usable/2} x2={clearance.usable/2}
                                y1={opening.height-headroom} y2={opening.height-headroom}
                                stroke={clearance.usable>=clearWidth?'#75deaf':'#ffbf68'} strokeWidth="3" vectorEffect="non-scaling-stroke"/>}
                            </svg>}
                            <label>Headroom<input type="number" min=".01" step="any" value={headroom||''} onChange={e=>setHeadroom(Number(e.target.value))}/></label>
                            <label>Clear width<input type="number" min=".01" step="any" value={clearWidth||''} onChange={e=>setClearWidth(Number(e.target.value))}/></label>
                          </div>
                          <small>{!clearance?'Enter dimensions of at least 0.01 units.':
                            !clearance.usable?'No width at this height. Raise the ceiling or lower the headroom.':
                            'Usable width '+clearance.usable.toFixed(2)+' at '+headroom+' units. '+
                            (clearance.usable>=clearWidth?'Requested width fits the profile.':
                              !widenTo?'Raise the ceiling for more width.':
                              widenIssue?'Cannot widen. '+widenIssue:'Needs a passage width of '+widenTo+'.')}</small>
                          <button type="button" disabled={!widenTo||!joinInfo||!!joinInfo.issue||!!widenIssue}
                            onClick={()=>{if(widenTo)setOpening({...opening,width:widenTo});}}>Widen to fit</button>
                          {!!campaignSquads.length&&<>
                            <label>Squad patrol<select value={patrolName} onChange={e=>setRouteSquad(e.target.value)}>
                              <option value="">Passage only</option>
                              {campaignSquads.map(e=><option key={e.name} value={e.name}>{e.name}{e.patrol?' · extend route':''}</option>)}
                            </select></label>
                            {patrolName&&<>
                              <label><input type="checkbox" checked={reverseRoute} onChange={e=>setReverseRoute(e.target.checked)}/>Start at the other door</label>
                              <small>Sets initial and return behavior to patrol back and forth. Only back-and-forth routes can be extended. Check the squad’s approach in play.</small>
                            </>}
                          </>}
                          {returning&&<label>Return depth beyond the farther wall<input type="number" min="0.1" max="512" step="any" value={returnDepth||''} onChange={e=>setReturnDepth(Number(e.target.value))}/></label>}
                          <label><input type="checkbox" checked={rampJoin} onChange={e=>setRampJoin(e.target.checked)}/>Slope to the other floor</label>
                          <button type="button" onClick={checkPassage} disabled={!joinInfo?.segments||!clearance}>Check path before joining</button>
                          {pathReport&&pathReport.preview===joinInfo&&pathReport.width===clearWidth&&pathReport.height===headroom&&
                            <><small role="status">{pathReport.message}</small>
                              {pathReport.blocker&&<button type="button" onClick={()=>{
                                if(pathReport.blocker&&seamTarget&&seamEnd){
                                  setBack({projectId,from:brush.id,wall:face.id,to:seamTarget.id,end:seamEnd.id,
                                    squad:patrolName,reverse:reverseRoute});
                                  setSelection({brushId:pathReport.blocker});
                                  setTool('move');
                                  requestAnimationFrame(()=>nameInput.current?.scrollIntoView({block:'center'}));
                                }
                              }}>Select blocking object</button>}</>}
                          <small role="status">{joinInfo?.issue??(joinInfo?.turn!==undefined?
                            Math.round(joinInfo.turn)+'° bend · '+joinInfo.length.toFixed(2)+' units long'+
                            (joinInfo.bendGrade?' · Level turn · '+Math.round(joinInfo.bendGrade*100)+'% ramp grade'+
                            (joinInfo.bendGrade>0.35?' · Steep. Move the rooms farther apart.':''):'')+' · Check turning clearance in playtest.':joinInfo?.grade!==undefined?
                            'Grade '+Math.round(joinInfo.grade*100)+'%'+(joinInfo.grade>0.35?' · Steep. Increase the gap or reduce the height difference.':' · Check vehicle clearance in playtest.'):'Choose facing walls.')}</small>
                        </>}
                        {props.onPassageMaterials&&<PassageFinishes materials={doc.materials} finish={props.construction?.passageMaterials} change={props.onPassageMaterials}/>}
                        <label><input type="checkbox" checked={pairedPortals} onChange={e=>setPairedPortals(e.target.checked)}/>Fit visibility portals at both ends</label>
                        <button disabled={!seamTarget || !seamEnd||!!joinInfo?.issue} onClick={async() => {
                          try {
                            if(bend) {
                              const turn=connectWorkshopBend(doc,brush,face.id,seamTarget!,seamEnd!.id,
                                crypto.randomUUID(),nextWorkshopName(w.brushes,'Bend'),undefined,{...opening,shape:passageShape,ramp:rampJoin,returnDepth:returning?returnDepth:undefined},pairedPortals);
                              if(await apply(withPatrol(turn.document,turn.brushes),patrolName?'Create bend and squad patrol':pairedPortals?'Join rooms with bend and two portals':'Join rooms with bend'))
                                setSelection({brushId:turn.brushes[0].id});
                              return;
                            }
                            const next = joinWorkshopFaces(brush, face.id, seamTarget!, seamEnd!.id,
                              crypto.randomUUID(), nextWorkshopName(w.brushes, 'Corridor'), undefined, fitOpening ? {...opening,shape:passageShape,ramp:rampJoin,diagonal:diagonalJoin} : undefined);
                            if(await apply(withPatrol(connectWorkshopRooms(doc,next,pairedPortals),[next]), patrolName?'Create corridor and squad patrol':pairedPortals ? 'Join rooms with corridor and two portals' : 'Join BSP source faces with corridor'))setSelection({brushId: next.id});
                          } catch (error) {setError(String(error));}
                        }}>{returning?'Create return passage':bend?'Create connecting bend':'Create connecting corridor'}{patrolName?' + patrol':''}</button>
                      </details>}
                    </>
                  )}
                  {tool === 'clip' && (
                    <fieldset>
                      <legend>Cut volume</legend>
                      <small>Drag across the selected volume in Top, Front or Side. The line snaps to the grid.</small>
                      {drawn ? <button type="button" onClick={()=>setCutLine(null)}>Use axis instead</button> :
                        <div className="bsp-inline">
                          <select aria-label="BSP clip normal" value={clipAxis} onChange={e=>setClipAxis(Number(e.target.value))}>
                            {['X','Y','Z'].map((axis,i)=><option key={axis} value={i}>Local {axis}</option>)}
                          </select>
                          <NumberField label="Plane distance" value={clipDistance} step={grid||0.1} onCommit={setClipDistance}/>
                        </div>}
                      <label>Keep<select aria-label="Keep cut pieces" value={keepCut} onChange={e=>setKeepCut(e.target.value as CutResult)}>
                        <option value="negative">A · cyan</option>
                        <option value="positive">B · gold</option>
                        <option value="both">Both as separate volumes</option>
                      </select></label>
                      <label>Cut surface<select value={capMaterial} onChange={e=>setCutMaterial(e.target.value)}>
                        {doc.materials.filter(m=>!m.name.startsWith('+')).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
                      </select></label>
                      {cutPreview?.issue&&<small role="status">{cutPreview.issue}</small>}
                      <button type="button" disabled={!!disabled||!cutPreview?.plane||!capMaterial}
                        onClick={async()=>{
                          if(!cutPreview?.plane||latest.current!==doc)return;
                          try{
                            const workshop=cutWorkshopVolume(w,brush.id,cutPreview.plane,keepCut,capMaterial);
                            if(await apply({...doc,workshop},keepCut==='both'?'Split BSP volume':'Clip BSP brush')){
                              setCutLine(null);
                              setSelection({brushId:brush.id});
                              setTool('select');
                            }
                          }catch(e){setError(String(e));}
                        }}>
                        {keepCut==='both'?'Split volume':'Clip and cap brush'}
                      </button>
                    </fieldset>
                  )}
                </>
              )}
              {brush?.role === 'space' && face && !portalDraft && <button type="button" disabled={disabled}
                title="Select an end face of a corridor or tunnel. Preview a cut across the enclosed passage."
                onClick={()=>setPortalDraft({brushId:brush.id,faceId:face.id,fraction:0.5})}>Fit passage portal</button>}
              {!portalDraft?.moving && portalEditor}
              <label>
                {face ? 'Material assigned to this face' : brush ? 'Material assigned to this brush' : 'Material for new surfaces'}
                <select
                  aria-label="BSP material"
                  disabled={disabled}
                  value={sharedMaterial?.id ?? ''}
                  onChange={(e) => {
                    setMaterialId(e.target.value);
                    if (brush) {
                      updateBrush(
                        {
                          ...brush,
                          faces: brush.faces.map((f) =>
                            !face || f.id === face.id ? { ...f, materialId: e.target.value } : f,
                          ),
                        },
                        'Assign BSP surface material',
                      );
                    }
                  }}
                >
                  {!sharedMaterial && <option value="" disabled>{mixed ? 'Multiple materials' : 'Choose a material'}</option>}
                  {doc.materials
                    .filter((m) => !m.name.startsWith('+'))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              {face && (
                <>
                  <div className="bsp-workshop-vector">
                    {(['uvScale', 'uvOffset'] as const).map((key) => (
                      <fieldset key={key}>
                        <legend>{key === 'uvScale' ? 'UV tiling' : 'UV offset'}</legend>
                        {face[key].map((v, k) => (
                          <NumberField
                            key={k}
                            label={k ? 'V' : 'U'}
                            value={v}
                            step={0.25}
                            onCommit={(value) => {
                              const f = { ...face, [key]: face[key].map((x, j) => (j === k ? value : x)) };
                              updateBrush(
                                { ...brush!, faces: brush!.faces.map((old) => (old.id === f.id ? f : old)) },
                                'Change BSP face UVs',
                              );
                            }}
                          />
                        ))}
                      </fieldset>
                    ))}
                  </div>
                  <NumberField
                    label="UV rotation · degrees"
                    value={face.uvRotation}
                    step={15}
                    onCommit={(value) =>
                      updateBrush(
                        {
                          ...brush!,
                          faces: brush!.faces.map((f) =>
                            f.id === face.id ? { ...f, uvRotation: value } : f,
                          ),
                        },
                        'Rotate BSP UVs',
                      )
                    }
                  />
                </>
              )}
              <details>
                <summary>Halo material paths & player starts</summary>
                <details className="gs-native-bsp-lighting"><summary>Lighting &amp; fog</summary>
                  <EnvironmentControls value={environmentValue(doc.environment)} persisted skyPath={doc.skyPath}
                    onChange={environment=>{void apply({...doc,environment},'Change BSP lighting preview');}}
                    onBake={props.onBakeLighting} bakedQuality={doc.nativeLighting?.quality} bakedEnvironment={doc.nativeLighting?.environment}
                    buildQuality={doc.nativeLighting?.quality??doc.buildQuality}
                    onQuality={quality=>void apply(setForgeQuality(doc,quality),'Change lighting quality')}
                    bakeDisabled={disabled?'Wait for source editing to finish.':!doc.skyPath?'Select an existing Halo sky tag below before baking.':undefined}/>
                </details>
                {props.textureSources && (
                  <label>
                    Texture source map
                    <select
                      aria-label="Workshop texture source"
                      value={props.materialSource?.project.id ?? ''}
                      onChange={(e) => props.onTextureSource?.(e.target.value)}
                    >
                      <option value="">Choose a loaded map</option>
                      {props.textureSources.map((source) => (
                        <option key={source.id} value={source.id}>
                          {source.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {props.materialSource?.inspection && (
                  <label>
                    Shader used by the shared material
                    <select
                      aria-label="Assign source-map shader"
                      disabled={disabled || !sharedMaterial}
                      value={sharedShader?.path??''}
                      onChange={(e) => {
                        const path = e.target.value;
                        if (path)
                          void apply(
                            {
                              ...doc,
                              materials: doc.materials.map((m) =>
                                m.id === sharedMaterial?.id ? { ...m, shaderPath: path } : m,
                              ),
                            },
                            'Assign exact native shader path',
                          );
                      }}
                    >
                      <option value="">{sharedMaterial ? 'Choose a shader from the loaded source map' : 'Select a face or assign one material first'}</option>
                      {props.materialSource.inspection.tags
                        .filter((t) => t.class === 'senv')
                        .map((t) => (
                          <option key={t.id} value={t.path}>
                            {t.path}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {imported?<small role="status">Shader included · {imported.fileCount} native files</small>
                  :sharedShader&&props.onImportShader&&<div>
                    <button type="button" className="small-button" disabled={disabled} onClick={()=>void importShader()}>
                      Include shader &amp; dependencies
                    </button>
                    <small> Use this if your build tags lack the selected shader. All surfaces using this material will share its project copy.</small>
                  </div>}
                {doc.materials
                  .filter((m) => !m.name.startsWith('+'))
                  .map((m) => (
                    <label key={m.id}>
                      {m.name}
                      <input
                        key={m.shaderPath??m.id}
                        disabled={disabled}
                        aria-label={`Shader path ${m.id}`}
                        defaultValue={m.shaderPath ?? ''}
                        placeholder="levels/test/tutorial/shaders/example_tutorial_metal_floor"
                        onBlur={(e) => {
                          if ((m.shaderPath ?? '') !== e.target.value)
                            void apply(
                              {
                                ...doc,
                                materials: doc.materials.map((old) =>
                                  old.id === m.id ? { ...old, shaderPath: e.target.value || null } : old,
                                ),
                              },
                              'Set native BSP shader',
                            );
                        }}
                      />
                    </label>
                  ))}
                <label>
                  Halo sky tag
                  <input
                    key={doc.skyPath??''}
                    disabled={disabled}
                    defaultValue={doc.skyPath ?? ''}
                    onBlur={(e) => {
                      if ((doc.skyPath ?? '') !== e.target.value)
                        void apply(assignForgeSky(doc,e.target.value || null), 'Set Workshop sky tag');
                    }}
                  />
                </label>
                {!doc.native&&doc.gameMode==='campaign'&&(
                  brush?.role==='space'?<fieldset>
                    <legend>Co-op starts · {brush.name}</legend>
                    <label>Starts<select disabled={disabled} value={rowCount} onChange={e=>setRowCount(Number(e.target.value))}>
                      {[2,3,4].map(n=><option key={n} value={n}>{n}</option>)}
                    </select></label>
                    <label>Facing (degrees)<NumberField label="Row facing" value={rowFacing} min={-360} max={360} step={5} disabled={disabled} onCommit={setRowFacing}/></label>
                    <label>Spacing<NumberField label="Start spacing" value={rowSpacing} min={1} step={0.5} disabled={disabled} onCommit={setRowSpacing}/></label>
                    <small>Center this room’s starts side by side and add any missing ones. Face the exit so teammates can walk past each other.</small>
                    <button disabled={disabled} onClick={()=>{
                      try{
                        const spawns=lineUpCampaignStarts(doc,brush,rowCount,rowFacing,rowSpacing);
                        void apply({...doc,spawns},'Line up co-op starts');
                      }catch(problem){setError(String(problem));}
                    }}>Line up co-op starts</button>
                    {stranded.length>0&&<><small>Outside playable space: {stranded.map(start=>start.name).join(', ')}</small>
                      {stranded.length<=4?<button type="button" disabled={disabled} onClick={()=>{
                        try{
                          const spawns=lineUpCampaignStarts(doc,brush,stranded.length,rowFacing,rowSpacing,true);
                          void apply({...doc,spawns},'Move stranded starts into '+brush.name);
                        }catch(problem){setError(String(problem));}
                      }}>Move {stranded.length===1?'stranded start':'stranded starts'} here</button>:<small>Move extra starts in the Level Editor first. A row fits up to four players.</small>}
                    </>}
                  </fieldset>:<small>Select a room to line up co-op starts.</small>
                )}
                {!doc.native&&!doc.spawns.length&&(brush?.role==='space'?
                  <button disabled={disabled} title="Place starts inside this room. Check their positions before building." onClick={()=>{
                    try {
                      const spawns=roomPlayerStarts(doc,brush);
                      void apply({...doc,spawns},'Place player starts in '+brush.name);
                    }catch(problem){setError(String(problem));}
                  }}>{workshopStartCount(doc.gameMode)===1?'Place player start in room':'Place 4 player starts in room'}</button>
                  :<small>Select a room to place player starts.</small>)}
                {doc.spawns.map((s) => (
                  <div key={s.id}>
                    {fields(
                      s.name,
                      s.position,
                      (position) =>
                        void apply(
                          {
                            ...doc,
                            spawns: doc.spawns.map((old) => (old.id === s.id ? { ...old, position } : old)),
                          },
                          'Move Workshop player start',
                        ),
                    )}
                    <label>Facing (degrees)
                      <NumberField label={s.name+' facing'} value={s.facing*180/Math.PI}
                        min={-360} max={360} step={5} disabled={disabled||s.locked}
                        onCommit={degrees=>void apply({...doc,spawns:doc.spawns.map(old=>
                          old.id===s.id?{...old,facing:degrees*Math.PI/180}:old)},'Turn Workshop player start')}/>
                    </label>
                  </div>
                ))}
              </details>
              <details ref={doorwayPanel}>
                <summary>Doorway portal · {w.portals.length}</summary>
                <p>Fit a portal to a passage end to move it with the room. For fixed doors in the two-room example, use X = 8 and 20.</p>
                <NumberField label="Doorway X" value={portalX} step={1} onCommit={setPortalX} />
                <button
                  disabled={disabled || !!portalDraft}
                  onClick={() => {
                    const material = doc.materials.find((m) => m.name === '+exactportal') ?? {
                      id: 'workshop-exactportal',
                      name: '+exactportal',
                      shaderPath: null,
                      color: [0, 1, 1] as Vec3,
                    };
                    void apply(
                      {
                        ...doc,
                        materials: doc.materials.includes(material)
                          ? doc.materials
                          : [...doc.materials, material],
                        workshop: {
                          ...w,
                          portals: [
                            ...w.portals,
                            {
                              id: crypto.randomUUID(),
                              materialId: material.id,
                              points: [
                                [portalX, -2, 0],
                                [portalX, 2, 0],
                                [portalX, 2, 3],
                                [portalX, -2, 3],
                              ],
                            },
                          ],
                        },
                      },
                      'Author exact doorway portal',
                    );
                  }}
                >
                  Add exact doorway portal
                </button>
                {w.portals.map((p,i) => {
                  const owner=w.brushes.find(b=>b.id===p.fit?.brushId);
                  const fit=!p.fit&&brush?.role==='space'?matchPortalFit(brush,p.points):undefined;
                  if (portalDraft?.moving?.id === p.id) return <div key={p.id}>
                    <strong>Portal {i+1} · {owner?.name ?? 'Fixed'}</strong>{portalEditor}
                  </div>;
                  return <div key={p.id} className="bsp-actions" data-linked={!!owner && owner.id===brush?.id}>
                    <span>Portal {i+1} · {owner?.name??'Fixed'}{p.fit && ' · '+Number((p.fit.fraction*100).toFixed(2))+'%'}</span>
                    {owner && p.fit && <button type="button" aria-label={'Move portal '+(i+1)}
                      disabled={disabled || !!portalDraft}
                      onClick={() => {
                        setSelection({brushId:owner.id, faceId:p.fit!.faceId});
                        setPortalDraft({...p.fit!, moving:p});
                      }}>Move</button>}
                    {(owner||fit)&&<button type="button" disabled={disabled || !!portalDraft} onClick={()=>void apply({...doc, workshop:{...w,
                      portals:w.portals.map(old=>old===p?{...p,fit}:old)}},
                      owner?'Detach passage portal':'Attach passage portal')}>
                      {owner?'Detach':'Attach to '+brush?.name}
                    </button>}
                    <button type="button" disabled={disabled || !!portalDraft} onClick={()=>void apply(
                      {...doc,workshop:{...w,portals:w.portals.filter(old=>old.id!==p.id)}},
                      'Remove doorway portal')}>Remove portal {i+1}</button>
                  </div>;
                })}
                {portalDraft?.moving && !w.portals.some(p=>p.id===portalDraft.moving?.id) && portalEditor}
              </details>
            </fieldset>
          </div>
          <details>
            <summary>Renderer quality</summary>
            <RendererQuality projectId={projectId} />
          </details>
          <details
            className="bsp-diagnostics"
            open={!!error || !!props.report?.issues.some(i => i.severity==='error' || i.code==='WORKSHOP_JMS_PRECISION')}
          >
            <summary>
              Diagnostics · {busy ? 'checking' : props.report?.issues.length ? props.report.issues.length+' to review' : props.report?.valid ? 'source valid' : 'pending'}
            </summary>
            {error && <Notice>{error}</Notice>}
            {props.report?.issues.map((issue, k) => {
              const affected = w.brushes.filter(b => issue.brushIds.includes(b.id));
              return <div key={issue.code+'-'+k} title={issue.code}>
                <p>{issue.severity === 'error' ? 'Fix before building' : 'Check before building'} · {issue.message}</p>
                {affected.length>3 ? <select aria-label="Inspect affected volume" value={affected.some(b=>b.id===brush?.id)?brush?.id:''}
                  onChange={event=>setSelection({brushId:event.target.value})}>
                  <option value="" disabled>Inspect a volume…</option>
                  {affected.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}
                </select> : affected.length>0 && <div className="bsp-inline">
                  {affected.map(b => <button key={b.id} type="button" aria-pressed={b.id===brush?.id}
                    onClick={() => {
                      setSelection({ brushId:b.id });
                      requestAnimationFrame(() => nameInput.current?.scrollIntoView({block:'nearest'}));
                    }}>Inspect {b.name}</button>)}
                </div>}
              </div>;
            })}
            <p>
              Build the map to check collision and visibility in Halo. See Build details for the compiler report.
            </p>
          </details>
        </aside>
      </div>
      <footer title={materialPreview.status}>
        {w.brushes.length} editable volumes · {w.portals.length} authored portals ·{' '}
        {props.report?.triangles ?? 0} generated triangles
        <span>
          X <i className="gs-axis-x">■</i> Y <i className="gs-axis-y">■</i> Z <i className="gs-axis-z">■</i> ·
          Z up · native compilation required
        </span>
      </footer>
    </section>
  );
}
