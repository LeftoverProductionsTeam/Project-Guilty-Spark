// Pure Workshop geometry used by both editing and shared-project history.
// Keep authoring tools out of the startup path for the history reducer.
import type { BspBrush, BspFace } from './bspWorkshop';
import type { Vec3 } from './types';

export function add(a: Vec3, b: Vec3): Vec3 {
  return a.map((v, k) => v + b[k]) as Vec3;
}
export function sub(a: Vec3, b: Vec3): Vec3 {
  return a.map((v, k) => v - b[k]) as Vec3;
}
export function dot(a: Vec3, b: Vec3) {
  return a.reduce((s, v, k) => s + v * b[k], 0);
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

const quarterSine = [0, 1, 0, -1] as const;
// A stored f32 quarter turn is exact for Workshop geometry, including
// when composing two transforms on a saved room far from the origin.
function quarterTurns(angle: number) {
  const n = Math.round(angle / (Math.PI / 2));
  return Math.abs(n) <= 4 && Math.fround(angle) === Math.fround(n * (Math.PI / 2)) ? n : null;
}

export function composeWorkshopYaw(yaw: number, turn: number) {
  if (turn === 0) return yaw;
  const a = quarterTurns(yaw), b = quarterTurns(turn);
  return (a === null ? yaw : a * (Math.PI / 2)) + (b === null ? turn : b * (Math.PI / 2));
}

export function rotateVertex(p: Vec3, rotation: Vec3, order: readonly number[]): Vec3 {
  for (const axis of order) {
    const angle = rotation[axis];
    if (angle === 0) continue;
    const quadrant = quarterTurns(angle);
    const i = (axis + 1) % 3,
      j = (axis + 2) % 3,
      s = quadrant === null ? Math.sin(angle) : quarterSine[quadrant & 3],
      c = quadrant === null ? Math.cos(angle) : quarterSine[(quadrant + 1) & 3],
      a = p[i],
      z = p[j];
    p[i] = a * c - z * s;
    p[j] = a * s + z * c;
  }
  return p;
}
export function worldVertex(b: BspBrush, v: Vec3): Vec3 {
  const scaled = v.map((x, axis) => x * b.scale[axis]) as Vec3;
  return add(rotateVertex(scaled, b.rotation, [0, 1, 2]), b.position);
}

export function worldFaceNormal(brush: BspBrush, face: BspFace): Vec3 {
  const [a, b, c] = face.vertices.map((i) => worldVertex(brush, brush.vertices[i]));
  const n = cross(sub(b, a), sub(c, a)),
    length = Math.hypot(...n);
  if (length < 1e-6) throw Error('Face is degenerate');
  return n.map((v) => v / length) as Vec3;
}

/** Preserve ring winding but allow the first corner to differ. */
export function sameWorkshopSection(a: Vec3[], b: Vec3[]) {
  return a.length === b.length && b.some((_, i) =>
    a.every((p, j) => Math.hypot(...sub(p, b[(i+j) % b.length])) < 1e-5));
}

/** Slice a convex playable volume parallel to one of its opening faces. */
export function workshopPortalSection(brush: BspBrush, faceId: string, fraction: number): Vec3[] {
  const face = brush.faces.find(candidate => candidate.id === faceId);
  if (brush.role !== 'space' || !face || !Number.isFinite(fraction) || fraction < 0.05 || fraction > 0.95) {
    throw Error('Select a passage end face and place the cut inside the passage.');
  }
  const vertices = brush.vertices.map(vertex => worldVertex(brush, vertex));
  const normal = worldFaceNormal(brush, face);
  const origin = vertices[face.vertices[0]];
  const distances = vertices.map(vertex => dot(sub(vertex, origin), normal));
  const depth = Math.min(...distances) * fraction;
  const edges = new Set<string>();
  const ring: Vec3[] = [];
  const push = (point: Vec3) => {
    if (ring.every(other => Math.hypot(...sub(point, other)) > 1e-5)) ring.push(point);
  };
  for (const side of brush.faces) {
    side.vertices.forEach((first, i) => {
      const second = side.vertices[(i + 1) % side.vertices.length];
      const key = first < second ? first + ':' + second : second + ':' + first;
      if (edges.has(key)) return;
      edges.add(key);
      const a = distances[first] - depth;
      const b = distances[second] - depth;
      if (Math.abs(a) <= 1e-7) push(vertices[first]);
      if (Math.abs(b) <= 1e-7) push(vertices[second]);
      if (a * b < 0 && Math.abs(a) > 1e-7 && Math.abs(b) > 1e-7) {
        const t = a / (a - b);
        push(vertices[first].map((n, axis) => n + (vertices[second][axis] - n) * t) as Vec3);
      }
    });
  }
  if (ring.length < 3) throw Error('Choose a passage with a simple cross-section.');
  const center = ring.reduce((sum, p) => add(sum, p.map(v => v / ring.length) as Vec3), [0,0,0] as Vec3);
  const first = sub(ring[0], center);
  const up = cross(normal, first);
  const bearing = (p: Vec3) => Math.atan2(dot(sub(p, center), up), dot(sub(p, center), first));
  ring.sort((a, b) => bearing(a) - bearing(b));
  // An interior diagonal on coplanar, separately painted faces can cross
  // the section. Do not export that intersection as a zero-turn corner.
  const outline = ring.filter((point, i) => {
    const inbound = sub(point, ring[(i + ring.length - 1) % ring.length]);
    const outbound = sub(ring[(i + 1) % ring.length], point);
    return Math.hypot(...cross(inbound, outbound)) > 1e-10 || dot(inbound, outbound) <= 0;
  });
  if (outline.length < 3 || outline.length > 16) throw Error('Choose a passage with a simple cross-section.');
  return outline;
}
