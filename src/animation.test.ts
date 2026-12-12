import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { animationDeformer, animationMapping, modelBindTransform } from './animation';
import type { AnimationClip } from './animation';
import type { MeshData } from './types';
const mesh = (): MeshData => ({
  positions: [1, 0, 0, 2, 0, 0],
  normals: [0, 0, 1, 0, 0, 1],
  uvs: [],
  indices: [],
  label: 'Original weighted test rig',
  source: 'test',
  rig: {
    checksum: 42,
    nodes: [
      { name: 'root', parent: -1, position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      { name: 'arm', parent: 0, position: [1, 0, 0], rotation: [0, 0, 0, 1] },
    ],
    indices: [0, 0, 1, 0],
    weights: [1, 0, 1, 0],
  },
});
const clip = (): AnimationClip => ({
  name: 'turn',
  fps: 1,
  frameCount: 2,
  checksum: 42,
  nodes: [
    { name: 'root', parent: -1 },
    { name: 'arm', parent: 0 },
  ],
  transforms: [
    0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1,
  ],
});
it('round-trips marker offsets through the native node hierarchy and rejects an unrelated or cyclic rig', () => {
  const rig = mesh().rig!;
  rig.nodes[0].position = [0, 2, 0];
  rig.nodes[0].rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  const binding = modelBindTransform(rig, 1, 'arm')!;
  const point = new Vector3(0.25, 0, 0.5).applyQuaternion(binding.rotation).add(binding.position);
  expect(point.x).toBeCloseTo(0);
  expect(point.y).toBeCloseTo(3.25);
  expect(point.z).toBeCloseTo(0.5);
  const restored = point.sub(binding.position).applyQuaternion(binding.rotation.clone().invert());
  expect(restored.x).toBeCloseTo(0.25);
  expect(restored.y).toBeCloseTo(0);
  expect(restored.z).toBeCloseTo(0.5);
  expect(modelBindTransform(rig, 1, 'wrong node')).toBeNull();
  rig.nodes[0].parent = 1;
  expect(modelBindTransform(rig, 1, 'arm')).toBeNull();
});

describe('Actual skeletal animation deformation', () => {
  it('preserves bind pose and rotates only vertices weighted to the animated joint', () => {
    const m = mesh(),
      p = animationDeformer(m, clip());
    expect([...p.sample(0, false).positions]).toEqual(m.positions);
    const out = p.sample(1, false).positions;
    expect([...out.slice(0, 3)]).toEqual([1, 0, 0]);
    expect(out[3]).toBeCloseTo(0);
    expect(out[4]).toBeCloseTo(0);
    expect([...p.normals]).toEqual([0, 0, 1, 0, 0, 1]);
    expect(m.positions).toEqual([1, 0, 0, 2, 0, 0]);
  });
  it('interpolates joint rotation and respects both skin weights', () => {
    const m = mesh();
    m.rig!.indices = [0, 0, 1, 0];
    m.rig!.weights = [1, 0, 0.5, 0.5];
    const p = animationDeformer(m, clip()).sample(0.5, false);
    expect(p.positions[3]).toBeCloseTo(1.5);
    expect(Math.abs(p.positions[4])).toBeCloseTo(0.5);
  });
  it('plays the last native frame and blends into the first at the loop seam', () => {
    const player = animationDeformer(mesh(), clip());
    expect(player.sample(1).positions[3]).toBeCloseTo(0);
    expect(player.sample(1.5).positions[3]).toBeCloseTo(1);
    expect(player.sample(2).positions[3]).toBeCloseTo(2);
  });
  it('rejects an incompatible rig, nonfinite frames, bad hierarchy and invalid weights', () => {
    const m = mesh(),
      c = clip();
    c.nodes[1].parent = -1;
    expect(() => animationMapping(c, m.rig!)).toThrow(/hierarchy/);
    c.nodes[1].parent = 0;
    c.transforms[0] = NaN;
    expect(() => animationDeformer(m, c)).toThrow(/frame data/);
    const valid = clip();
    m.rig!.weights[2] = 3;
    expect(() => animationDeformer(m, valid).sample(0)).toThrow(/influence/);
  });
  it('refuses a matching checksum with different bone identities',()=>{
    const c=clip();c.nodes[1].name='different bone';expect(()=>animationMapping(c,mesh().rig!)).toThrow(/names\/order/);
  });
});
