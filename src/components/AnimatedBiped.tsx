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
type AnimationPlayer = ReturnType<typeof animationDeformer>;
type PoseSample = {
  player: AnimationPlayer;
  time: number;
  loop: boolean;
  rootMotion: boolean;
  frame: ReturnType<AnimationPlayer['sample']>;
};

export default function AnimatedBiped({
  model,
  animation,
  onError,
  timeline,
  onPose,
}: {
  model: OwnedModelView;
  animation?: AnimationPreview | null;
  onError: (message: string) => void;
  timeline?: RehearsalAnimationTrack;
  onPose?: (positions: Float32Array) => void;
}) {
  const group = useRef<Group>(null),
    elapsed = useRef(0),
    seek = useRef(-1),
    sampledClip = useRef<AnimationPreview['clip'] | undefined>(undefined),
    lastSample = useRef<PoseSample | null>(null),
    lastPlaying = useRef<boolean | undefined>(undefined),
    failed = useRef(false);
  const { gl, invalidate } = useThree();
  const posedBuffers = useMemo(() => new WeakMap<BufferAttribute, PoseSample>(), []);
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
      const players = new Map<string, AnimationPlayer>();
      for (const [id, clip] of timeline?.clips ?? []) players.set(id, animationDeformer(model.mesh, clip));
      return { players, error: '' };
    } catch (error) {
      return { players: new Map<string, AnimationPlayer>(), error: String(error) };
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
    invalidate();
    if (prepared?.error) onError(prepared.error);
    if (timelinePlayers.error) onError(timelinePlayers.error);
  }, [prepared, timelinePlayers, invalidate]);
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
      const needsPose = changedClip || !before || before.player !== player ||
        before.time !== elapsed.current || before.loop !== loop || before.rootMotion !== rootMotion;
      const sample = needsPose ? {
        player, time: elapsed.current, loop, rootMotion,
        frame: player.sample(elapsed.current, loop, rootMotion),
      } : before;
      onPose?.(sample.frame.positions);
      // A material update can replace the draw geometry while the clip is paused.
      // Apply the current pose to each new position buffer before it draws.
      group.current.traverse((object) => {
        if (!(object instanceof ThreeMesh)) return;
        const positions = object.geometry.getAttribute('position') as BufferAttribute;
        if (posedBuffers.get(positions) === sample || positions.array.length !== sample.frame.positions.length) return;
        positions.array.set(sample.frame.positions);
        positions.needsUpdate = true;
        const normals = object.geometry.getAttribute('normal') as BufferAttribute;
        if (normals?.array.length === sample.frame.normals.length) {
          normals.array.set(sample.frame.normals);
          normals.needsUpdate = true;
        }
        object.frustumCulled = false;
        posedBuffers.set(positions, sample);
      });
      if (!needsPose && lastPlaying.current === playing) return;
      lastSample.current = sample;
      lastPlaying.current = playing;
      gl.domElement.dataset.gsAnimation = JSON.stringify({
        name: activeClip.name,
        time: elapsed.current,
        frames: activeClip.frameCount,
        bones: activeClip.nodes.length,
        playing,
        scheduledAsset: scheduled?.assetId,
        source: 'verified-skeletal-animation',
        samplePosition: Array.from(sample.frame.positions.subarray(0, 3)),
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
