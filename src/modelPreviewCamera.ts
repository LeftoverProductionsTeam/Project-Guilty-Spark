import { Matrix4, Vector3, type PerspectiveCamera } from 'three';
export interface ModelPreviewCamera { sourceHash:string; position:[number,number,number]; target:[number,number,number] }
export type ModelViewPreset='fit'|'front'|'side'|'top';
export function modelFitPosition(radius:number,aspect:number,fov:number,preset:ModelViewPreset):[number,number,number]{
  const half=Math.atan(Math.tan(fov*Math.PI/360)*Math.min(1,Math.max(.05,aspect)));
  const distance=Math.max(.01,radius)*1.12/Math.sin(half);
  const direction=preset==='front'?[1,0,.12]:preset==='side'?[0,-1,.12]:preset==='top'?[.001,0,1]:[2.8,-1.4,.95];
  const length=Math.hypot(...direction);return direction.map(value=>value/length*distance) as [number,number,number];
}
export function validModelPreviewCamera(value:unknown,sourceHash:string,radius:number):value is ModelPreviewCamera{
  if(!value||typeof value!=='object')return false;
  const candidate=value as ModelPreviewCamera;
  const vector=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=radius*30);
  return candidate.sourceHash===sourceHash&&vector(candidate.position)&&vector(candidate.target)
    &&Math.hypot(...candidate.position.map((v,i)=>v-candidate.target[i]))>=radius*.05;
}

// A sphere fit wastes most of a wide card on a long, low object. Measure the
// centered mesh from the actual preview angle, then zoom and shift the lens
// without changing perspective. Return the portion to keep in the cached PNG.
export function frameThumbnail(camera: PerspectiveCamera, positions: ArrayLike<number>, center: Vector3) {
  camera.clearViewOffset();
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const vertex = new Vector3();
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    vertex.fromArray(positions, i).sub(center).applyMatrix4(projection);
    left = Math.min(left, vertex.x);
    right = Math.max(right, vertex.x);
    bottom = Math.min(bottom, vertex.y);
    top = Math.max(top, vertex.y);
  }
  const width = right - left, height = top - bottom;
  const span = Math.max(width, height);
  if (!Number.isFinite(span) || span < 1e-6) return null;
  // NDC spans two units. Leave 5% on each side for silhouettes and antialiasing.
  const zoom = 1.8 / span;
  camera.zoom = zoom;
  const aspect = camera.aspect;
  camera.setViewOffset(aspect, 1, (left + right) * zoom * aspect / 4, -(bottom + top) * zoom / 4, aspect, 1);
  return { width: width / span, height: height / span };
}
