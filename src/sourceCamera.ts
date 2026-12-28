import {Box3, Camera, Euler, Matrix4, OrthographicCamera, PerspectiveCamera, Quaternion, Vector3} from 'three';
import type {MeshData, SceneObject, Vec3} from './types';

/** Player starts store feet positions and a Halo yaw around the world Z axis.
 * The eye offset is an editor viewing aid; it does not simulate a biped. */
export function playerStartCamera(start: SceneObject): {position: Vec3; target: Vec3} {
  const yaw = start.rotation[0], pitch = start.rotation[1];
  const position: Vec3 = [start.position[0], start.position[1], start.position[2] + 0.62];
  return {position, target: [position[0] + Math.cos(yaw) * Math.cos(pitch) * 12,
    position[1] + Math.sin(yaw) * Math.cos(pitch) * 12,
    position[2] + Math.sin(pitch) * 12]};
}

/** Fit the actual rendered triangles once when framing a placement. The pivot
 * can be at the foot of a tall tree or far outside an imported mesh. */
export function frameModelCamera(camera: Camera, object: Pick<SceneObject,'position'|'rotation'|'scale'>,
  mesh: Pick<MeshData,'positions'|'indices'>): Vector3 | null {
  if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera)) return null;
  const direction = new Vector3(.7, -.85, .65).normalize();
  const up = new Vector3(0, 0, 1);
  const view = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(direction, new Vector3(), up));
  const [yaw, pitch, roll] = object.rotation;
  const rotation = new Quaternion().setFromEuler(new Euler(roll, pitch, yaw, 'ZYX'));
  const localToView = new Matrix4().compose(new Vector3(), view.clone().invert().multiply(rotation),
    new Vector3(...object.scale));
  const bounds = new Box3(), point = new Vector3();
  for (const index of mesh.indices) {
    bounds.expandByPoint(point.fromArray(mesh.positions, index * 3).applyMatrix4(localToView));
  }
  if (bounds.isEmpty()) return null;
  const half = bounds.getSize(new Vector3()).multiplyScalar(.5);
  const center = bounds.getCenter(new Vector3()).applyQuaternion(view).add(new Vector3(...object.position));
  if (![...center.toArray(), ...half.toArray()].every(Number.isFinite) || half.lengthSq() === 0) return null;

  // Fit the near face of the view-aligned bounds, leaving space for handles.
  const margin = 1.15;
  let distance = half.z + Math.max(.2, camera.near * 2);
  if (camera instanceof PerspectiveCamera) {
    const tangent = Math.tan(camera.getEffectiveFOV() * Math.PI / 360);
    const extent = Math.max(half.y, half.x / camera.aspect);
    distance = Math.max(distance, half.z + margin * extent / tangent);
  } else {
    const ratio = Math.max(half.x / (camera.right - camera.left), half.y / (camera.top - camera.bottom));
    if (!(ratio > 0 && Number.isFinite(ratio))) return null;
    camera.zoom = 1 / (2 * margin * ratio);
    camera.updateProjectionMatrix();
    distance += half.length();
  }
  if (!Number.isFinite(distance)) return null;
  camera.up.copy(up);
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.lookAt(center);
  return center;
}
