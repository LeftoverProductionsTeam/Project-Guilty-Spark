import {describe,expect,it} from 'vitest';
import {decodeHaloDds} from './haloDds';
import {summarizeTextureFailures} from './textureDiagnostics';
import {frameModelCamera,playerStartCamera} from './sourceCamera';
import {Euler,OrthographicCamera,PerspectiveCamera,Vector3} from 'three';
import type {SceneObject} from './types';
function rgb565(){const b=new ArrayBuffer(136),v=new DataView(b);new Uint8Array(b).set([68,68,83,32]);
  for(const [at,n] of [[4,124],[12,1],[16,3],[20,8],[76,32],[80,0x40],[88,16],[92,0xf800],[96,0x7e0],[100,0x1f]])v.setUint32(at,n,true);
  v.setUint16(128,0xf800,true);v.setUint16(130,0x07e0,true);v.setUint16(132,0x001f,true);return b;}
describe('classic RGB565 lightmaps',()=>{
  it('decodes RGB endpoints with opaque alpha and skips row padding',()=>{const image=decodeHaloDds(rgb565());expect(image.format).toBe('R5G6B5');expect([...image.pixels]).toEqual([255,0,0,255,0,255,0,255,0,0,255,255]);});
  it('rejects incorrect masks and truncated pitches',()=>{const b=rgb565();new DataView(b).setUint32(92,0x7c00,true);expect(()=>decodeHaloDds(b)).toThrow('masks');expect(()=>decodeHaloDds(rgb565().slice(0,133))).toThrow('truncated');});
  it('refuses volumetric resources through the flat decoder',()=>{const b=rgb565();new DataView(b).setUint32(24,4,true);expect(()=>decodeHaloDds(b)).toThrow('Volume');});
});
describe('measured texture diagnostics',()=>{
  it('keeps missing, format and verification counts separate',()=>{const entry={bitmapTagId:1,imageIndex:0,reason:'test'};
    expect(summarizeTextureFailures([{...entry,code:'missing-resource'},{...entry,bitmapTagId:2,code:'missing-resource'},
      {...entry,code:'unsupported-format'},{...entry,code:'verification-failed'}])).toBe('2 need Halo Textures, 1 use unsupported pixel formats, 1 failed verification');});
  it('does not invent a refusal when every request succeeded',()=>expect(summarizeTextureFailures([])).toBe(''));
});

describe('luminance and alpha source images',()=>{
  function image(flags:number,bits:number,red:number,alpha:number,raw:number[]){
    const b=new ArrayBuffer(128+raw.length),v=new DataView(b);new Uint8Array(b).set([68,68,83,32]);
    for(const [at,n] of [[4,124],[12,1],[16,2],[20,raw.length],[76,32],[80,flags],[88,bits],[92,red],[104,alpha]])v.setUint32(at,n,true);
    new Uint8Array(b,128).set(raw);return b;
  }
  it('preserves A8 opacity without darkening its colour',()=>expect([...decodeHaloDds(image(2,8,0,255,[0,192])).pixels]).toEqual([255,255,255,0,255,255,255,192]));
  it('expands luminance and independent opacity',()=>{
    expect([...decodeHaloDds(image(0x20000,8,255,0,[32,240])).pixels]).toEqual([32,32,32,255,240,240,240,255]);
    expect([...decodeHaloDds(image(0x20001,16,255,0xff00,[32,64,240,128])).pixels]).toEqual([32,32,32,64,240,240,240,128]);
  });
  it('refuses wrong channel masks and truncated alpha rows',()=>{
    expect(()=>decodeHaloDds(image(2,8,255,255,[0,192]))).toThrow('masks');
    expect(()=>decodeHaloDds(image(0x20001,16,255,0xff00,[32,64,240]))).toThrow('truncated');
  });
});

describe('framing native placements',()=>{
  const tree={positions:[-.3,0,-.53, .3,0,0, 0,0,8.96, 1.8,2.1,6, -1.8,-1.7,6, 999,999,999],
    indices:[0,1,2,2,3,4]};
  const object={position:[-143,214,.3],rotation:[.72,-.05,.17],scale:[2,.9,1.5]} as SceneObject;
  it.each([new PerspectiveCamera(48,1.6,.01,500), new PerspectiveCamera(46,.41,.01,500),
    new OrthographicCamera(-150,150,340,-340,.01,500)])('keeps the whole rotated, scaled model in view ($type)',camera=>{
    camera.zoom=1.7;
    camera.updateProjectionMatrix();
    const target=frameModelCamera(camera,object,tree);
    expect(target).not.toBeNull();
    camera.updateMatrixWorld();
    const [z,y,x]=object.rotation;
    const ndc=tree.indices.map(i=>new Vector3().fromArray(tree.positions,3*i)
      .multiply(new Vector3(...object.scale)).applyEuler(new Euler(x,y,z,'ZYX'))
      .add(new Vector3(...object.position)).project(camera));
    for(const point of ndc){
      expect(Math.max(Math.abs(point.x),Math.abs(point.y))).toBeLessThan(.88);
      expect(Math.abs(point.z)).toBeLessThan(1);
    }
    // An unused point in the vertex buffer must not shrink the object.
    expect(Math.max(...ndc.map(p=>Math.max(Math.abs(p.x),Math.abs(p.y))))).toBeGreaterThan(.45);
    expect(Math.abs(target!.clone().project(camera).y)).toBeLessThan(1e-6);
  });
  it('leaves the marker fallback intact for missing or invalid geometry',()=>{
    const camera=new PerspectiveCamera();
    for(const indices of [[], [0,0,0], [0,1,555]]){
      expect(frameModelCamera(camera,object,{...tree,indices})).toBeNull();
      expect(camera.position.toArray()).toEqual([0,0,0]);
    }
  });
});

describe('viewing a source map from a player start',()=>{
  const start={position:[12,-8,3],rotation:[Math.PI/2,0,0]} as SceneObject;
  it('uses the authored position and world Z yaw rather than the map overview camera',()=>{
    const pose=playerStartCamera(start);expect(pose.position).toEqual([12,-8,3.62]);
    expect(pose.target[0]).toBeCloseTo(12);expect(pose.target[1]).toBeCloseTo(4);expect(pose.target[2]).toBeCloseTo(3.62);
  });
  it('retains source transforms when calculating a pitched view',()=>{
    const original=structuredClone(start);const pose=playerStartCamera({...start,rotation:[0,Math.PI/4,0]});
    expect(pose.target[2]).toBeGreaterThan(pose.position[2]);expect(start).toEqual(original);
  });
});
