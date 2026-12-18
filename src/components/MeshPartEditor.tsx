import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bounds, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { exportMeshObj } from '../haloObj';
import { exportMeshJms } from '../haloJms';
import { plowMesh, solidPartMesh, partMaterials, type PartMaterial, type PlowProfile, type ShapeDraft } from '../plowMesh';
import { downloadLocalBlob, downloadLocalText } from '../exportHelpers';
import type { MapInspection, MeshData, Vec3 } from '../types';
import { nativePreviewResource } from '../nativePreviewResources';
import { renderIndices } from '../haloGeometry';
import { loadOwnedCollision } from '../useEndToFloor';
import { NumberField } from './ui';
import { useWorkspaceActivity } from './WorkspaceActivity';
import TransformControls from './HaloTransformControls';
import ViewportTelemetry from './ViewportTelemetry';

const atlasSize = 512;
const paintHistoryLimit = 8;
const shapeLabels = { plow: 'Plow blade', box: 'Box', wedge: 'Wedge' } as const;
const defaultSweep: Record<PlowProfile, number> = { moldboard: 0, 'box-plow': 60, rounded: 35, v: 35 };
type Shape = keyof typeof shapeLabels;

function PaintablePart({ mesh, texture, material, painting, revision, onPaint }: {
  mesh: MeshData;
  texture: THREE.CanvasTexture;
  material: PartMaterial;
  painting: boolean;
  revision: number;
  onPaint: (uv: THREE.Vector2, start: boolean) => void;
}) {
  const invalidate = useThree(state => state.invalidate);
  const stroke = useRef<number | null>(null);
  useEffect(() => invalidate(), [invalidate, revision, texture]);
  useEffect(() => {
    const release = () => { stroke.current = null; };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => { window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release); };
  }, []);
  const geometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs!, 2));
    geometry.setIndex(mesh.indices);
    if (mesh.normals?.length === mesh.positions.length) {
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
    } else {
      geometry.computeVertexNormals();
    }
    return geometry;
  }, [mesh]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const paint = (event: ThreeEvent<PointerEvent>, start: boolean) => {
    if (!painting || !event.uv || (start ? event.button !== 0 : (event.buttons & 1) === 0)) return;
    if (start) stroke.current = event.pointerId;
    if (stroke.current !== event.pointerId) return;
    event.stopPropagation();
    onPaint(event.uv, start);
    invalidate();
  };
  return <mesh geometry={geometry} onPointerDown={event => paint(event, true)} onPointerMove={event => paint(event, false)}>
    <meshStandardMaterial map={texture} roughness={material==='metal_thin' ? .46 : .72} metalness={material==='metal_thin' ? .45 : .24} />
  </mesh>;
}

function VehicleReference({mesh, outline}: {mesh: MeshData; outline?: string}) {
  const geometry=useMemo(()=>{
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));
    geometry.setIndex(renderIndices(mesh));
    geometry.computeVertexNormals();
    return geometry;
  },[mesh]);
  useEffect(()=>()=>geometry.dispose(),[geometry]);
  return <mesh geometry={geometry}>
    {outline ? <meshBasicMaterial color={outline} wireframe /> : <meshStandardMaterial color="#586b66" roughness={.88} />}
  </mesh>;
}

export default function MeshPartEditor({ selectedMesh, visible, draft, projectId, inspection, onApplyDraft }: {
  selectedMesh?: MeshData;
  visible: boolean;
  draft?: ShapeDraft | null;
  projectId: string;
  inspection?: MapInspection | null;
  onApplyDraft: (draft: ShapeDraft) => boolean;
}) {
  const activity = useWorkspaceActivity();
  const [shape, setShape] = useState<Shape | 'selected'>(draft?.shape ?? 'plow');
  const [size, setSize] = useState<Vec3>(draft?.dimensions ?? [0.22, 2.5, 0.72]);
  const [scoop, setScoop] = useState(draft?.curl ?? 80);
  const [wrap, setWrap] = useState(draft?.sweep ?? 0);
  const [profile, setProfile] = useState<PlowProfile>(draft?.profile ?? 'moldboard');
  const [material, setMaterial] = useState<PartMaterial>(draft?.material ?? 'metal_thick');
  const [collisionThickness, setCollisionThickness] = useState(draft?.collisionThickness);
  const [editingTool, setEditingTool] = useState<'orbit' | 'paint' | 'mount'>('orbit');
  const painting = editingTool === 'paint';
  const mountGroup = useRef<THREE.Group>(null);
  const [color, setColor] = useState('#701b17');
  const [radius, setRadius] = useState(18);
  const [brush, setBrush] = useState<'circle' | 'block'>('circle');
  const [revision, setRevision] = useState(0);
  const [textureRevision, setTextureRevision] = useState(0);
  const [showCollision, setShowCollision] = useState(false);
  const [collision, setCollision] = useState<{mesh?: MeshData; error?: string} | null>(null);
  const [message, setMessage] = useState('');
  const [vehicleChoice, setVehicleChoice] = useState(draft?.vehicleMount?.vehicleTagId.toString() ?? '');
  const [mountPosition, setMountPosition] = useState<Vec3>(draft?.vehicleMount?.position ?? [1.098,0,.127]);
  const [firstPersonPosition, setFirstPersonPosition] = useState<Vec3 | undefined>(draft?.vehicleMount?.firstPersonPosition);
  const [mountView, setMountView] = useState<'world' | 'firstPerson'>('world');
  const [firstPersonPreview, setFirstPersonPreview] = useState<{tagId:number;sha256:string;mesh?:MeshData;error?:string} | null>(null);
  const [vehiclePreview, setVehiclePreview] = useState<{tagId:number;sha256:string;mesh?:MeshData;error?:string} | null>(null);
  const stockModel=useMemo(()=>inspection?.tags.find(tag=>tag.class==='mod2' && tag.path.toLowerCase()==='vehicles\\warthog\\warthog'),[inspection]);
  const targets=useMemo(()=>{
    if(inspection?.header.version!==13||inspection.header.scenarioType!==1)return [];
    const nativeModels=new Set(inspection.tags.filter(tag=>tag.class==='mod2'&&!tag.external).map(tag=>tag.id));
    return inspection.tags.filter(tag=>{
      if(tag.external||(tag.class!=='weap'&&tag.class!=='vehi'))return false;
      const model=tag.references.find(link=>link.label==='Model')?.targetId;
      return model!==undefined && (tag.class==='weap'?nativeModels.has(model):model===stockModel?.id);
    });
  },[inspection,stockModel]);
  const vehicle=targets.find(tag=>String(tag.id)===vehicleChoice);
  const sourceSha=inspection?.sha256;
  const firstPersonTagId=vehicle?.class==='weap'
    ? vehicle.references.find(link=>link.label==='First-person model')?.targetId : undefined;
  const firstPerson=firstPersonPreview?.tagId===firstPersonTagId&&firstPersonPreview?.sha256===sourceSha
    ? firstPersonPreview : null;
  const showFirstPerson=mountView==='firstPerson'&&firstPersonPosition!==undefined;
  const includeFirstPerson = firstPersonPosition !== undefined;
  useEffect(()=>{
    if(firstPersonTagId===undefined||!sourceSha||!visible||!includeFirstPerson)return;
    let current=true;
    void nativePreviewResource<{modelTagId:number;mesh:MeshData}>('preview_owned_object_model',
      {projectId,tagId:firstPersonTagId,sourceSha256:sourceSha},sourceSha).then(result=>{
      if(result.modelTagId!==firstPersonTagId||!result.mesh.rig?.nodes.length)throw Error('The first-person model has no readable mount.');
      if(current)setFirstPersonPreview({tagId:firstPersonTagId,sha256:sourceSha,mesh:result.mesh});
    }).catch(error=>{if(current)setFirstPersonPreview({tagId:firstPersonTagId,sha256:sourceSha,error:String(error)});});
    return ()=>{current=false;};
  },[projectId,firstPersonTagId,sourceSha,visible,includeFirstPerson]);
  const reference=vehiclePreview?.tagId===vehicle?.id&&vehiclePreview?.sha256===sourceSha ? vehiclePreview : null;
  useEffect(()=>{
    if(!vehicle||!sourceSha||!visible)return;
    let current=true;
    void nativePreviewResource<{objectTagId:number;modelTagId:number;mesh:MeshData}>('preview_owned_object_model',
      {projectId,tagId:vehicle.id,sourceSha256:sourceSha},sourceSha).then(result=>{
      if(vehicle.class==='vehi'&&result.modelTagId!==stockModel?.id)throw Error('Choose a vehicle that uses the classic Warthog model.');
      if(!result.mesh.rig?.nodes.length || (vehicle.class==='vehi'&&!result.mesh.rig.nodes.some(node=>node.name.toLowerCase()==='frame hull')))throw Error('This model has no supported mount.');
      if(current)setVehiclePreview({tagId:vehicle.id,sha256:sourceSha,mesh:result.mesh});
    }).catch(error=>{if(current)setVehiclePreview({tagId:vehicle.id,sha256:sourceSha,error:String(error)});});
    return ()=>{current=false;};
  },[projectId,vehicle,sourceSha,stockModel,visible]);
  useEffect(() => {
    if (!showCollision || vehicle?.class!=='vehi' || !sourceSha || !visible || !reference?.mesh) return;
    let active = true;
    setCollision(null);
    void loadOwnedCollision({ projectId, sourceSha256: sourceSha, tagId: vehicle.id }).then(mesh => {
      if (active) setCollision(mesh ? { mesh } : { error: 'This vehicle has no readable collision geometry.' });
    }).catch(error => { if (active) setCollision({ error: String(error) }); });
    return () => { active = false; };
  }, [showCollision, vehicle, sourceSha, projectId, visible, reference?.mesh]);
  const selectedHasUv = !!selectedMesh?.uvs && selectedMesh.uvs.length * 3 === selectedMesh.positions.length * 2 &&
    selectedMesh.uvs.every(value => Number.isFinite(value) && value >= 0 && value <= 1);
  const form = shape === 'selected' && !selectedHasUv ? 'plow' : shape;
  const mesh = useMemo(() => {
    if (form === 'selected') return selectedMesh!;
    return form === 'plow' ? plowMesh(size, scoop, wrap, profile) : solidPartMesh(form, size);
  }, [form, selectedMesh, size, scoop, wrap, profile]);
  const collisionPart = useMemo(() => showCollision && vehicle?.class !== 'weap' && form === 'plow'
    ? plowMesh([collisionThickness ?? size[0], size[1], size[2]], scoop, wrap, profile, 'collision') : null,
    [showCollision, vehicle?.class, form, size, scoop, wrap, profile, collisionThickness]);
  const canvas = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = atlasSize;
    canvas.height = atlasSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#62666a';
    ctx.fillRect(0, 0, atlasSize, atlasSize);
    return canvas;
  }, [projectId, form, form === 'selected' ? selectedMesh : null]);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const texture = useMemo(() => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [canvas]);
  useEffect(() => () => texture.dispose(), [texture]);
  const history = useRef<ImageData[]>([]);
  const redoPaint = useRef<ImageData[]>([]);
  const textureRequest = useRef(0);
  useEffect(() => () => { textureRequest.current += 1; }, [canvas, visible]);
  const lastStamp = useRef<{ x: number; y: number; chart: number } | null>(null);
  useEffect(() => {
    history.current = [];
    redoPaint.current = [];
    lastStamp.current = null;
    setRevision(0);
    setMessage('');
  }, [canvas]);
  const retainedPaint = draft?.shape === form ? draft.paintPng : null;
  const [paintLoad, setPaintLoad] = useState<{ canvas: HTMLCanvasElement; loaded: boolean } | null>(null);
  const restoringPaint = !!retainedPaint && paintLoad?.canvas !== canvas;
  const paintLoadFailed = !!retainedPaint && paintLoad?.canvas === canvas && !paintLoad.loaded;
  useEffect(() => {
    if (!retainedPaint) return;
    const image = new Image();
    image.onload = () => {
      ctx.drawImage(image, 0, 0);
      texture.needsUpdate = true;
      setPaintLoad({ canvas, loaded: true });
      setTextureRevision(value => value + 1);
    };
    image.onerror = () => setPaintLoad({ canvas, loaded: false });
    image.src = retainedPaint;
    return () => { image.onload = null; image.onerror = null; };
  }, [canvas, ctx, retainedPaint, texture]);

  const mountUnavailable = !!vehicleChoice && (!reference?.mesh || (firstPersonPosition!==undefined&&!firstPerson?.mesh));
  const displayedReference = showFirstPerson ? firstPerson : reference;
  const displayedPosition = showFirstPerson ? firstPersonPosition : mountPosition;
  const canMoveMount = form !== 'selected' && !!displayedReference?.mesh;
  function updateMountPosition(position: Vec3) {
    if (showFirstPerson) setFirstPersonPosition(position);
    else setMountPosition(position);
  }

  function applyDraft() {
    if (form === 'selected' || restoringPaint || paintLoadFailed || mountUnavailable) return;
    const paintPng = canvas.toDataURL('image/png');
    const vehicleMount=vehicle&&sourceSha&&reference?.mesh
      ? {sourceSha256:sourceSha,vehicleTagId:vehicle.id,vehiclePath:vehicle.path,...(vehicle.class==='weap' ? {tagClass:'weap' as const} : {}),position:mountPosition,firstPersonPosition} : undefined;
    const next = { shape: form, dimensions: size, profile, curl: scoop, sweep: wrap, paintPng, vehicleMount, material: material==='metal_thick' ? undefined : material,
      collisionThickness: form==='plow' ? collisionThickness : undefined };
    if (draft && draft.shape === form && draft.profile === profile && draft.curl === scoop && draft.sweep === wrap
      && draft.dimensions.every((value, axis) => value === size[axis]) && draft.paintPng === paintPng
      && draft.material === next.material && draft.collisionThickness === next.collisionThickness
      && JSON.stringify(draft.vehicleMount)===JSON.stringify(vehicleMount)) {
      setMessage('This shape and paint are already in the project.');
      return;
    }
    onApplyDraft({ id: crypto.randomUUID(), ...next });
  }

  function rememberPaint() {
    redoPaint.current = [];
    history.current.push(ctx.getImageData(0, 0, atlasSize, atlasSize));
    if (history.current.length > paintHistoryLimit) history.current.shift();
    setRevision(value => value + 1);
    lastStamp.current = null;
  }

  function stepPaint(redo: boolean) {
    const from = redo ? redoPaint.current : history.current;
    const to = redo ? history.current : redoPaint.current;
    if (!from.length || restoringPaint || paintLoadFailed) return;
    // Transfer one snapshot, keeping the same total history budget.
    textureRequest.current += 1;
    to.push(ctx.getImageData(0, 0, atlasSize, atlasSize));
    ctx.putImageData(from.pop()!, 0, 0);
    texture.needsUpdate = true;
    lastStamp.current = null;
    setRevision(history.current.length);
    setTextureRevision(value => value + 1);
    setMessage(redo ? 'Paint change restored.' : 'Paint change undone.');
  }

  async function replaceTexture(file: File) {
    const request = ++textureRequest.current;
    const url = URL.createObjectURL(file);
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
        throw Error('Choose a PNG, JPEG, or WebP texture up to 8 MiB.');
      }
      const image = new Image();
      image.src = url;
      await image.decode();
      if (image.naturalWidth > 4096 || image.naturalHeight > 4096) throw Error('Texture dimensions must be at most 4096 × 4096.');
      if (textureRequest.current !== request) return;
      rememberPaint();
      ctx.clearRect(0, 0, atlasSize, atlasSize);
      ctx.drawImage(image, 0, 0, atlasSize, atlasSize);
      texture.needsUpdate = true;
      setTextureRevision(value => value + 1);
      setMessage('Texture applied to the preview.');
    } catch (error) {
      if (textureRequest.current === request) setMessage(String(error));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function stamp(uv: THREE.Vector2, start: boolean) {
    if (restoringPaint || paintLoadFailed) return;
    if (start) {
      textureRequest.current += 1;
      setMessage('');
      rememberPaint();
    }
    const x = uv.x * atlasSize;
    const y = (1 - uv.y) * atlasSize;
    // Procedural shapes have six known UV islands. Never draw a connecting
    // line across those islands or across an unknown seam on an imported OBJ.
    const column = Math.min(2, Math.max(0, Math.floor(uv.x * 3)));
    const row = Math.min(1, Math.max(0, Math.floor(uv.y * 2)));
    const chart = form === 'selected' ? -1 : column + 3 * row;
    ctx.save();
    if (chart >= 0) {
      ctx.beginPath();
      const left = Math.round(column * atlasSize / 3);
      const right = Math.round((column + 1) * atlasSize / 3);
      ctx.rect(left, (1 - row) * atlasSize / 2, right - left, atlasSize / 2);
      ctx.clip();
    }
    const previous = start ? null : lastStamp.current;
    const interpolate = previous && chart >= 0 && previous.chart === chart;
    const length = interpolate ? Math.hypot(x - previous.x, y - previous.y) : 0;
    const steps = Math.min(128, Math.max(1, Math.ceil(length / (radius * 0.45))));
    for (let step = 1; step <= steps; step++) {
      const cx = interpolate ? previous.x + (x - previous.x) * step / steps : x;
      const cy = interpolate ? previous.y + (y - previous.y) * step / steps : y;
      if (brush === 'block') {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(cx) - radius, Math.round(cy) - radius, radius * 2, radius * 2);
        continue;
      }
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      gradient.addColorStop(0, color + 'd9');
      gradient.addColorStop(0.5, color + '8c');
      gradient.addColorStop(1, color + '00');
      ctx.fillStyle = gradient;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ctx.restore();
    lastStamp.current = { x, y, chart };
    texture.needsUpdate = true;
  }

  function exportPart(format: 'obj' | 'jms' | 'png') {
    const name = form === 'selected' ? 'painted_part' : form === 'plow' ? 'plow_steel' : 'painted_shape';
    try {
      if (format === 'png') {
        canvas.toBlob(blob => {
          if (!blob) { setMessage('The paint image could not be saved.'); return; }
          downloadLocalBlob(name + '.png', blob);
          setMessage('Paint exported as a 512 × 512 texture.');
        });
      } else {
        const text = format === 'obj' ? exportMeshObj(mesh, name).text : exportMeshJms(mesh, 'model').text;
        downloadLocalText(name + '.' + format, text);
        setMessage('Shape source exported with its paint UVs.');
      }
    } catch (error) { setMessage(String(error)); }
  }

  return <section className="asset-part-editor" aria-label="Shape and paint" hidden={!visible}>
    <div className="asset-part-viewport">
      {visible && activity.active && activity.graphicsResident && !restoringPaint && <Canvas frameloop="demand" camera={{ position: [4, -3.3, 2.5], up: [0, 0, 1], fov: 42 }} dpr={[1, 1.5]}>
        <color attach="background" args={['#101c2a']} />
        <ambientLight intensity={1.35} />
        <directionalLight position={[4, -2, 6]} intensity={2} />
        <Bounds key={form!=='selected'&&displayedReference?.mesh ? displayedReference.tagId+':'+mountView : form==='selected' ? 'imported' : form+':'+size.join(',')} fit clip observe margin={1.35}>
          {form !== 'selected' && displayedReference?.mesh && (showCollision && vehicle?.class==='vehi'
            ? collision?.mesh && <VehicleReference mesh={collision.mesh} outline="#79d6d1" />
            : <VehicleReference mesh={displayedReference.mesh} />)}
          <group ref={mountGroup} position={canMoveMount ? displayedPosition : [0,0,0]}>
            {collisionPart
              ? <VehicleReference mesh={collisionPart} outline="#ffce84" />
              : <PaintablePart mesh={mesh} texture={texture} material={material} painting={painting} revision={textureRevision} onPaint={stamp}/>}
          </group>
        </Bounds>
        <OrbitControls makeDefault enabled={!painting || !!collisionPart} />
        {canMoveMount && editingTool === 'mount' && <ViewportTelemetry />}
        {canMoveMount && editingTool === 'mount' && <TransformControls
          object={mountGroup as RefObject<THREE.Group>} mode="translate" space="world"
          onMouseUp={() => {
            const part = mountGroup.current;
            if (!part) return;
            const next = part.position.toArray().map(axis => Math.min(4, Math.max(-4, axis))) as Vec3;
            if (!next.every(Number.isFinite)) {
              part.position.fromArray(displayedPosition);
              return;
            }
            part.position.fromArray(next);
            updateMountPosition(next);
          }}
        />}
      </Canvas>}
    </div>
    <div className="asset-part-controls">
      <label>Mesh <select value={form} onChange={event => setShape(event.target.value as typeof shape)}>
        {Object.entries(shapeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        {selectedHasUv && <option value="selected">Selected OBJ</option>}
      </select></label>
      {form !== 'selected' && <div className="asset-part-dimensions">
        {[form === 'plow' ? 'Thickness' : 'Depth', 'Width', 'Height'].map((label, axis) => <label key={label}>{label}
          <NumberField label={label} value={size[axis]} min={0.05} max={32} step={0.05}
            onCommit={value => setSize(previous => previous.map((old, index) => index === axis ? value : old) as Vec3)} />
        </label>)}
      </div>}
      {form === 'plow' && <div className="asset-part-dimensions">
        <label>Blade profile <select value={profile} onChange={event => {
          const next = event.target.value as PlowProfile;
          if (wrap === defaultSweep[profile] || wrap === 0) setWrap(defaultSweep[next]);
          setProfile(next);
        }}>
          <option value="moldboard">Road plow</option>
          <option value="box-plow">Box plow · curved with side wings</option>
          <option value="rounded">Rounded wings</option>
          <option value="v">V-plow</option>
        </select></label>
        <label>Blade curl (%)
          <NumberField label="Blade curl (%)" value={scoop} min={0} max={100} step={1} onCommit={setScoop} />
        </label>
        <label>Wing sweep (%)
          <NumberField label="Wing sweep (%)" value={wrap} min={0} max={100} step={1} onCommit={setWrap} />
        </label>
      </div>}
      <div className="button-row">
        <button type="button" aria-pressed={editingTool === 'orbit' || (editingTool === 'mount' && !canMoveMount)}
          onClick={() => setEditingTool('orbit')}>Orbit</button>
        {canMoveMount && <button type="button" aria-pressed={editingTool === 'mount'}
          title="Drag an XYZ handle on the part. The vehicle or weapon stays in place."
          onClick={() => setEditingTool('mount')}>Move mount</button>}
        <button type="button" aria-pressed={painting && !collisionPart} onClick={() => { setShowCollision(false); setEditingTool('paint'); }}>Paint mesh</button>
        {form === 'plow' && vehicle?.class !== 'weap' && <button type="button" aria-pressed={showCollision} onClick={() => {
          if (painting) setEditingTool('orbit');
          setShowCollision(value => !value);
        }}>Collision preview</button>}
        <button type="button" disabled={!revision || restoringPaint || paintLoadFailed} onClick={() => stepPaint(false)}>Undo paint</button>
        <button type="button" disabled={!redoPaint.current.length || restoringPaint || paintLoadFailed} onClick={() => stepPaint(true)}>Redo paint</button>
      </div>
      <label>Surface material <select value={material} onChange={event => setMaterial(event.target.value as PartMaterial)}>
        {Object.entries(partMaterials).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label title="Use a local image as the base for this UV layout. Spark saves the result in the 512 × 512 paint texture.">Base texture
        <input type="file" aria-label="Replace base texture" accept="image/png,image/jpeg,image/webp"
          disabled={restoringPaint || paintLoadFailed} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void replaceTexture(file);
          }} />
      </label>
      {collisionPart && <div className="button-row">
        <label>Collision thickness <NumberField label="Collision thickness" value={collisionThickness ?? size[0]}
          min={0.05} max={1} step={0.01} onCommit={setCollisionThickness} /></label>
        <button type="button" disabled={collisionThickness===undefined} onClick={() => setCollisionThickness(undefined)}>Match blade thickness</button>
      </div>}
      {collisionPart && <small>Blade collision source{reference?.mesh && ' and original vehicle collision'}{reference?.mesh && !collision && ' · loading'}. Build to verify the merged hull.</small>}
      {collisionPart && collision?.error && <small role="alert">{collision.error}</small>}
      {painting && <div className="button-row">
        <label>Color <input aria-label="Paint color" type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
        <label>Brush <select value={brush} onChange={event => setBrush(event.target.value === 'block' ? 'block' : 'circle')}>
          <option value="block">Block</option>
          <option value="circle">Circle gradient</option>
        </select></label>
        <label>Brush size <input aria-label="Brush size" type="range" min="3" max="60" value={radius} onChange={event => setRadius(Number(event.target.value))} /></label>
      </div>}
      <div className="button-row">
        <button type="button" onClick={() => exportPart('obj')}>Export OBJ</button>
        <button type="button" onClick={() => exportPart('jms')}>Export JMS</button>
        <button type="button" disabled={restoringPaint || paintLoadFailed} onClick={() => exportPart('png')}>Export paint PNG</button>
      </div>
      {form!=='selected'&&targets.length>0&&<details open={vehicleChoice?true:undefined}>
        <summary>Mount part</summary>
        <label>Mount to <select value={vehicleChoice} onChange={event=>{
          const next = targets.find(tag=>String(tag.id)===event.target.value);
          setVehicleChoice(event.target.value);
          setShowCollision(false);
          setFirstPersonPosition(undefined);
          setMountView('world');
          setMountPosition(next?.class==='weap' ? [.2,0,0] : [1.098,0,.127]);
        }}>
          <option value="">No attachment</option>
          {(['vehi','weap'] as const).map(group=>{
            const choices=targets.filter(tag=>tag.class===group);
            return choices.length>0&&<optgroup key={group} label={group==='vehi'?'Vehicles':'Weapons'}>
              {choices.map(tag=><option value={tag.id} key={tag.id} title={tag.path}>{tag.path.split('\\').at(-1)}</option>)}
            </optgroup>;
          })}
        </select></label>
        {vehicleChoice&&!reference&&<small role="status">Loading model…</small>}
        {reference?.error&&<small role="alert">{reference.error}</small>}
        {reference?.mesh&&<>
          {firstPersonTagId!==undefined&&<label>
            <input type="checkbox" checked={firstPersonPosition!==undefined} onChange={event=>{
              setFirstPersonPosition(event.target.checked ? mountPosition : undefined);
              setMountView(event.target.checked ? 'firstPerson' : 'world');
            }} /> Include first-person model
          </label>}
          {firstPersonPosition!==undefined&&<label>Weapon preview
            <select value={mountView} onChange={event=>setMountView(event.target.value==='firstPerson'?'firstPerson':'world')}>
              <option value="world">World model</option>
              <option value="firstPerson">First-person model</option>
            </select>
          </label>}
          {firstPersonPosition!==undefined&&!firstPerson&&<small role="status">Loading first-person model…</small>}
          {firstPersonPosition!==undefined&&firstPerson?.error&&<small role="alert">{firstPerson.error}</small>}
          <div className="asset-part-dimensions">
            {['X','Y','Z'].map((axis,index)=><label key={axis}>Mount {axis}
              <NumberField label={'Mount '+axis} value={displayedPosition[index]} min={-4} max={4} step={.01}
                onCommit={value=>{
                  const position=displayedPosition.map((old,i)=>i===index?value:old) as Vec3;
                  updateMountPosition(position);
                }} />
            </label>)}
          </div>
          {form==='plow'&&vehicle?.class==='vehi'&&<button type="button" onClick={()=>{setSize([.22,1.03,.65]);setMountPosition([1.098,0,.127]);}}>Fit to Warthog</button>}
          <small>{vehicle?.class==='weap'?(firstPersonPosition ? 'Native build updates both weapon models.' : 'Native build updates the world model.'):'Native build merges the part with the Warthog collision hull.'}</small>
        </>}
      </details>}
      {form !== 'selected' && <div className="button-row">
        <button type="button" className="primary" disabled={restoringPaint || paintLoadFailed || mountUnavailable} onClick={applyDraft}>Apply shape &amp; paint</button>
        {draft && <small>Save the project to keep the applied draft.</small>}
      </div>}
      {restoringPaint && <small role="status">Loading the saved paint…</small>}
      {paintLoadFailed && <small role="alert">Spark couldn’t open the saved paint.</small>}
      {message && <p role="status">{message}</p>}
    </div>
  </section>;
}
