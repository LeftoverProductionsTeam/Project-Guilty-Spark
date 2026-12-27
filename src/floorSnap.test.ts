import { describe, expect, it } from 'vitest';
import { Box3, Matrix4, Vector3 } from 'three';
import { collisionBounds, floorSnapDelta } from './floorSnap';
const floor = (z: number) => ({
  mesh: { positions: [-10, -10, z, 10, -10, z, 10, 10, z, -10, 10, z], indices: [0, 1, 2, 0, 2, 3] },
  matrix: new Matrix4(),
});
describe('drop to actual collision', () => {
  it('allows exact structural contact without changing placed-object clearance', () => {
    const box=new Box3(new Vector3(-1,-1,2.5),new Vector3(1,1,4.5));
    expect(floorSnapDelta([box],[floor(0)],0)).toBe(-2.5);
    expect(floorSnapDelta([box],[floor(0)])).toBeCloseTo(-2.4999,8);
    for(const invalid of [-1,Infinity,NaN,.1])expect(()=>floorSnapDelta([box],[floor(0)],invalid)).toThrow(/clearance/);
  });
  it('snaps linked point markers as one selection and checks only referenced bounds',()=>{
    const points=[1,3].map(z=>collisionBounds({positions:[0,0,-.1],indices:[]},new Matrix4().makeTranslation(z,0,z)));
    expect(floorSnapDelta(points,[floor(0)],0)).toBeCloseTo(-.9,8);
    const sparse={positions:[0,0,99,1,2,3],indices:[1]};
    const box=collisionBounds(sparse,new Matrix4());
    expect(box.min.toArray()).toEqual([1,2,3]);
    expect(box.max.toArray()).toEqual([1,2,3]);
    const bad=floor(0);
    bad.mesh.positions[2]=Infinity;
    expect(()=>floorSnapDelta(points,[bad])).toThrow(/non-finite/);
  });
  it('uses the highest support below the feet and ignores a ceiling', () => {
    const box = new Box3(new Vector3(-0.2, -0.2, 5), new Vector3(0.2, 0.2, 6));
    expect(floorSnapDelta([box], [floor(0), floor(2), floor(8)])).toBeCloseTo(-2.9999, 6);
    expect(
      floorSnapDelta([new Box3(new Vector3(-0.2, -0.2, -0.2), new Vector3(0.2, 0.2, 0.3))], [floor(0)]),
    ).toBeCloseTo(0.2001, 6);
  });
  it('ignores the underside of a low ceiling passing through the upper bounds', () => {
    const box = new Box3(new Vector3(-0.2, -0.2, 4), new Vector3(0.2, 0.2, 5));
    const ceiling = floor(5);
    ceiling.mesh.indices = [0, 2, 1, 0, 3, 2];
    expect(floorSnapDelta([box], [floor(0), floor(1), ceiling])).toBeCloseTo(-2.9999, 6);
    expect(floorSnapDelta([box], [ceiling])).toBeNull();
  });
  it('uses transformed collision, keeps group offsets and refuses missing or corrupt surfaces', () => {
    const a = new Box3(new Vector3(-0.2, -0.2, 5), new Vector3(0.2, 0.2, 6));
    const b = new Box3(new Vector3(2, -0.2, 7), new Vector3(2.4, 0.2, 8));
    const support = floor(0);
    support.matrix.makeTranslation(0, 0, 1);
    expect(floorSnapDelta([a, b], [support])).toBeCloseTo(-3.9999, 6);
    expect(floorSnapDelta([a], [])).toBeNull();
    expect(() =>
      floorSnapDelta([a], [{ mesh: { positions: [0, 0, 0], indices: [0, 1, 2] }, matrix: new Matrix4() }]),
    ).toThrow(/index/);
    expect(() => collisionBounds({ positions: [NaN, 0, 0], indices: [] }, new Matrix4())).toThrow(
      /non-finite/,
    );
  });
});
