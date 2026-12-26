import { describe, expect, it } from 'vitest';
import { isAnimationDrop, isAssetDrop, isModelDrop } from './modelImport';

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
