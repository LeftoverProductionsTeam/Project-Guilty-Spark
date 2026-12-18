import { PerspectiveCamera, Vector3 } from 'three';
import { expect,it } from 'vitest';
import { frameThumbnail, modelFitPosition,validModelPreviewCamera } from './modelPreviewCamera';
it('fits the complete bounding sphere inside narrow and wide previews',()=>{
  for(const aspect of [.25,.7,1,3,8])for(const radius of [.01,1,100]){
    const position=modelFitPosition(radius,aspect,42,'fit'),distance=Math.hypot(...position),half=Math.atan(Math.tan(21*Math.PI/180)*Math.min(1,aspect));
    expect(distance*Math.sin(half)).toBeGreaterThan(radius);
  }
});
it('restores only finite camera states bound to the same native source',()=>{
  const good={sourceHash:'source',position:[3,-2,1],target:[0,0,0]};expect(validModelPreviewCamera(good,'source',1)).toBe(true);
  for(const value of [{...good,sourceHash:'stale'},{...good,position:[Infinity,0,0]},{...good,position:[0,0,0]},{...good,target:[100,0,0]},{...good,position:[1,2]}])expect(validModelPreviewCamera(value,'source',1)).toBe(false);
});

it('fits long, upright and asymmetric models with the same margin at any preview size',()=>{
  for (const [x,y,z] of [[8,.25,.15],[.3,.2,12],[3,2,1]]) {
    const points = [new Vector3(-x,-y,-z),new Vector3(x,y,-z),new Vector3(-x,y,z),new Vector3(x,-y,.5*z)];
    const offset = new Vector3(5,10,-2);
    const positions = points.flatMap(p=>p.clone().add(offset).toArray());
    const camera = new PerspectiveCamera(42,1.6,.001,1000);
    camera.up.set(0,0,1);
    camera.position.fromArray(modelFitPosition(Math.hypot(x,y,z),camera.aspect,42,'fit'));
    camera.lookAt(0,0,0);
    const frame = frameThumbnail(camera,positions,offset)!;
    const projected = points.map(p=>p.clone().project(camera));
    for(const axis of ['x','y'] as const) {
      const values = projected.map(p=>p[axis]/(axis==='x'?frame.width:frame.height));
      expect(Math.min(...values)).toBeCloseTo(-.9);
      expect(Math.max(...values)).toBeCloseTo(.9);
    }
    expect(frameThumbnail(camera,positions,offset)).toEqual(frame);
    expect(frameThumbnail(camera,[],offset)).toBeNull();
    expect(camera.zoom).toBe(1);
  }
});
