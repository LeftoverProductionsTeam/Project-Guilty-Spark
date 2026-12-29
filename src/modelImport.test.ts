import { describe, expect, it } from 'vitest';
import { isAnimationDrop, isAssetDrop, isModelDrop } from './modelImport';

import { ceTextureOptions } from './haloObj';

it('keeps direct CE placement independent of the ZIP and tag entry limits',()=>{
  const limit=2*1024*1024;
  expect(ceTextureOptions(limit-156,1024,1024).includeTag).toBe(true);
  expect(ceTextureOptions(limit,1024,1024)).toEqual({direct:true,zip:true,includeTag:false});
  expect(ceTextureOptions(128+2048*2048,2048,2048)).toEqual({direct:true,zip:false,includeTag:false});
  expect(ceTextureOptions(8*limit,4096,4096).direct).toBe(true);
  expect(ceTextureOptions(8*limit+1,4096,4096).direct).toBe(false);
  for(const width of [0,384,8192])expect(ceTextureOptions(8192,width,128)).toEqual({direct:false,zip:true,includeTag:false});
});

describe('native file drops', () => {
  it.each(['wall.OBJ', 'D:\\Art\\Tower.glB', 'sign.gltf', 'pad.v2.JMS'])('places %s as static geometry', path => {
    expect(isAssetDrop(path)).toBe(true);
    expect(isModelDrop(path)).toBe(true);
    expect(isAnimationDrop(path)).toBe(false);
  });

  it.each(['actor.FBX', 'walk.jma', 'actor.model_animations'])('reserves %s for animation', path => {
    expect(isAnimationDrop(path)).toBe(true);
    expect(isAssetDrop(path)).toBe(false);
    expect(isModelDrop(path)).toBe(false);
  });

  it('keeps sounds distinct and rejects unrelated sidecars and malformed payloads', () => {
    expect(['bell.WAV', 'wind.ogg'].every(isAssetDrop)).toBe(true);
    expect(['bell.WAV', 'wind.ogg'].some(isModelDrop)).toBe(false);
    expect(['asset.gltf.bin', 'file.glb.zip', 'pad.mtl', null, ['part.obj']].some(isAssetDrop)).toBe(false);
  });
});
