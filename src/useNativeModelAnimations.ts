import { useEffect, useState } from 'react';
import { call, native } from './api';
import type { AnimationClip } from './animation';
import type { OwnedModelIdentity } from './useOwnedForgeModels';
interface NativeAnimations {
  objectTagId: number;
  graphTagId: number;
  baseClips?: {name:string;frames:number}[];
  clips: AnimationClip[];
  unavailable: string[];
}
const cache = new Map<string, Promise<NativeAnimations>>();
function nativeAnimationKey(asset: OwnedModelIdentity, firstPersonWeaponId?: number) {
  return [asset.sourceProjectId, asset.sourceSha256, firstPersonWeaponId ?? asset.tagId, firstPersonWeaponId == null ? "world" : asset.tagId].join(":");
}
/** Only immutable, exact map/object identities can share a decoded graph. */
export function loadOwnedModelAnimations(asset: OwnedModelIdentity, firstPersonWeaponId?: number): Promise<NativeAnimations> {
  const objectTagId = firstPersonWeaponId ?? asset.tagId;
  if (!asset.sourceProjectId || !asset.sourceSha256 || objectTagId == null) {
    return Promise.reject(Error("A verified model source is required to preview animation"));
  }
  const key = nativeAnimationKey(asset, firstPersonWeaponId);
  let pending = cache.get(key);
  if (!pending) {
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
    pending = call<{ sourceSha256: string; animations: NativeAnimations }>(
      'preview_owned_object_animations',
      {
        projectId: asset.sourceProjectId,
        sourceSha256: asset.sourceSha256,
        tagId: objectTagId,
        ...(firstPersonWeaponId == null ? {} : {firstPersonModelId: asset.tagId}),
      },
    ).then((result) => {
      if (result.sourceSha256 !== asset.sourceSha256 || result.animations.objectTagId !== objectTagId)
        throw Error('Native animation source identity changed');
      return result.animations;
    });
    cache.set(key, pending);
    void pending.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  }
  return pending;
}

export function useNativeModelAnimations(asset: OwnedModelIdentity, enabled: boolean, firstPersonWeaponId?: number) {
  const [value, setValue] = useState<NativeAnimations | null>(null);
  const [error, setError] = useState('');
  const key = nativeAnimationKey(asset, firstPersonWeaponId);
  useEffect(() => {
    let alive = true;
    setValue(null);
    setError('');
    if (!enabled || !native || !asset.sourceProjectId || !asset.sourceSha256 || asset.tagId == null) return;
    const pending = loadOwnedModelAnimations(asset, firstPersonWeaponId);
    void pending.then(
      (next) => {
        if (alive) {
          setValue(next);
          if (!next.clips.length)
            setError(next.unavailable[0] ?? 'No supported native animation clips in this graph');
        }
      },
      (failure) => {
        if (alive) setError(String(failure));
      },
    );
    return () => {
      alive = false;
    };
  }, [key, enabled]);
  return { value, error };
}
