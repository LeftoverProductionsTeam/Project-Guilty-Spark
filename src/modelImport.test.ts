import { describe, expect, it } from 'vitest';
import { isAnimationDrop, isAssetDrop, isModelDrop } from './modelImport';

import { ceTextureOptions, verifyCeBitmapLayout } from './haloObj';
import { crc32 } from 'node:zlib';

it('checks the entire CE bitmap including sequence data and the last mip before handoff',()=>{
  const dds=Buffer.alloc(144);
  dds.write('DDS ');dds.write('DXT1',84);
  dds.writeUInt32LE(4,12);dds.writeUInt32LE(4,16);dds.writeUInt32LE(2,28);
  dds[143]=42;
  const tag=Buffer.alloc(300);
  tag.write('bitm',36);tag[47]=64;tag[57]=7;tag.write('blam',60);tag[69]=1;
  tag[115]=16;tag[151]=1;tag[163]=1;tag.set(dds.subarray(128),172);
  tag[223]=1;tag.write('bitm',252);tag[257]=4;tag[259]=4;tag[261]=1;
  tag[265]=14;tag[267]=3;tag[273]=1;
  const seal=()=>tag.writeUInt32BE((~crc32(tag.subarray(64)))>>>0,40);
  seal();
  expect(verifyCeBitmapLayout(dds,tag)).toEqual({width:4,height:4});
  tag[223]=0;
  expect(()=>verifyCeBitmapLayout(dds,tag)).toThrow(/checksum/);
  tag[223]=1;tag[187]^=1;seal();
  expect(()=>verifyCeBitmapLayout(dds,tag)).toThrow(/different image data/);
});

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
