import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Group, Mesh as ThreeMesh, BufferAttribute } from 'three';
import { animationDeformer } from '../animation';
import type { AnimationClip, AnimationPreview } from '../animation';
import type { OwnedModelView } from '../useOwnedForgeModels';
import Mesh from './HaloMesh';
import { actorAnimationAt } from '../machinima';
import type { ActorAnimationCue } from '../machinima';

export interface RehearsalAnimationTrack {
  time: MutableRefObject<number | null>;
  cues: readonly ActorAnimationCue[];
  clips: ReadonlyMap<string, AnimationClip>;
}
export default function AnimatedBiped({
  model,
  animation,
  onError,
  timeline,
}: {
  model: OwnedModelView;
  animation?: AnimationPreview | null;
  onError: (message: string) => void;
  timeline?: RehearsalAnimationTrack;
}) {
  const group = useRef<Group>(null),
    elapsed = useRef(0),
    seek = useRef(-1),
    sampledClip = useRef<AnimationPreview['clip'] | undefined>(undefined),
    lastSample = useRef<{time:number;loop:boolean;rootMotion:boolean;position:number[]} | null>(null),
    lastPlaying = useRef<boolean | undefined>(undefined),
    failed = useRef(false);
  const { gl, invalidate } = useThree();
  useEffect(() => {
    if (animation) invalidate();
  }, [animation, invalidate]);
  const prepared = useMemo(() => {
    if (!animation) return null;
    try {
      return { player: animationDeformer(model.mesh, animation.clip), error: '' };
    } catch (e) {
      return { player: null, error: String(e) };
    }
  }, [model.mesh, animation?.clip]);
  const timelinePlayers = useMemo(() => {
    try {
      const players = new Map<string, ReturnType<typeof animationDeformer>>();
      for (const [id, clip] of timeline?.clips ?? []) players.set(id, animationDeformer(model.mesh, clip));
      return { players, error: '' };
    } catch (error) {
      return { players: new Map<string, ReturnType<typeof animationDeformer>>(), error: String(error) };
    }
  }, [model.mesh, timeline?.clips]);
  function restoreMesh() {
    group.current?.traverse(object => {
      if (!(object instanceof ThreeMesh)) return;
      const positions = object.geometry.getAttribute('position') as BufferAttribute;
      const normals = object.geometry.getAttribute('normal') as BufferAttribute;
      if (positions.array.length === model.mesh.positions.length) {
        positions.array.set(model.mesh.positions);
        positions.needsUpdate = true;
        if (normals && model.mesh.normals && normals.array.length === model.mesh.normals.length) {
          normals.array.set(model.mesh.normals);
          normals.needsUpdate = true;
        }
      }
    });
  }
  useEffect(() => {
    failed.current = false;
    seek.current = -1;
    lastSample.current = null;
    restoreMesh();
    if (prepared?.error) onError(prepared.error);
    if (timelinePlayers.error) onError(timelinePlayers.error);
  }, [prepared, timelinePlayers]);
  useFrame((_, delta) => {
    const timelineTime = timeline?.time.current ?? null;
    const clocked = timelineTime !== null;
    const scheduled = clocked && timeline ? actorAnimationAt(timeline.cues, timelineTime) : null;
    const activeClip = clocked ? (scheduled && timeline?.clips.get(scheduled.assetId)) : animation?.clip;
    const player = clocked ? (scheduled && timelinePlayers.players.get(scheduled.assetId)) : prepared?.player;
    if (!activeClip || !player || !group.current || failed.current) {
      if (lastSample.current && !failed.current) {
        restoreMesh();
        lastSample.current = null;
        sampledClip.current = undefined;
        delete gl.domElement.dataset.gsAnimation;
      }
      return;
    }
    try {
      const changedClip = sampledClip.current !== activeClip;
      const playing = clocked ? false : !!animation?.playing;
      const loop = !clocked && !!animation?.loop;
      const rootMotion = !clocked && !!animation?.rootMotion;
      if (scheduled) {
        elapsed.current = Math.min(scheduled.time, (activeClip.frameCount - 1) / activeClip.fps);
        seek.current = -1;
      } else if (animation && (changedClip || seek.current !== animation.seek)) {
        elapsed.current = animation.time;
        seek.current = animation.seek;
      } else if (animation && playing) elapsed.current += Math.min(delta, 0.1) * animation.speed;
      sampledClip.current = activeClip;
      const before = lastSample.current;
      const needsPose = changedClip || !before || before.time !== elapsed.current || before.loop !== loop || before.rootMotion !== rootMotion;
      if (!needsPose && lastPlaying.current === playing) return;
      const frame = needsPose ? player.sample(elapsed.current, loop, rootMotion) : null;
      if (frame) group.current.traverse((o) => {
        if (o instanceof ThreeMesh) {
          const p = o.geometry.getAttribute('position') as BufferAttribute,
            n = o.geometry.getAttribute('normal') as BufferAttribute;
          if (p.array.length === frame.positions.length) {
            p.array.set(frame.positions);
            p.needsUpdate = true;
            if (n?.array.length === frame.normals.length) {
              n.array.set(frame.normals);
              n.needsUpdate = true;
            }
            o.frustumCulled = false;
          }
        }
      });
      if (frame) lastSample.current = {time:elapsed.current,loop,rootMotion,position:Array.from(frame.positions.subarray(0, 3))};
      lastPlaying.current = playing;
      gl.domElement.dataset.gsAnimation = JSON.stringify({
        name: activeClip.name,
        time: elapsed.current,
        frames: activeClip.frameCount,
        bones: activeClip.nodes.length,
        playing,
        scheduledAsset: scheduled?.assetId,
        source: 'verified-skeletal-animation',
        samplePosition: lastSample.current?.position,
      });
    } catch (e) {
      failed.current = true;
      onError(String(e));
    }
  });
  useEffect(
    () => () => {
      delete gl.domElement.dataset.gsAnimation;
    },
    [gl],
  );
  return (
    <group ref={group}>
      <Mesh
        data={model.mesh}
        shaderTextures={model.shaderTextures}
        shaderMetadata={model.shaderMetadata}
        extraTextures={model.extraTextures}
      />
    </group>
  );
}
