import { useEffect, useState } from 'react';
import { Euler, MathUtils, Quaternion } from 'three';
import type { NativeModelMarker, NativeOperation, NativeTagContext } from '../nativeOperations';
import { Notice } from './ui';

const sockets = ['weapon_hip', 'weapon_back', 'weapon_holster'];
const vrPoints = ['vr_reload', 'vr_support'] as const;
type VrPointName = typeof vrPoints[number];
const isVrPoint = (name: string): name is VrPointName => vrPoints.some(point => point === name);
const labels: Record<string, string> = {
  weapon_hip: 'Hip socket',
  weapon_back: 'Back socket',
  weapon_holster: 'Weapon mount',
  vr_reload: 'VR reload point',
  vr_support: 'VR support-hand grip',
  driver: 'Driver seat',
  passenger: 'Passenger seat',
  gunner: 'Gunner seat',
  'primary trigger': 'Primary muzzle',
  'secondary trigger': 'Secondary muzzle',
  'primary ejection': 'Primary ejection',
  'left hand cyborg': 'Spartan left-hand grip',
  'left hand marine': 'Marine left-hand grip',
};

export type VrPointPreview = {
  name: VrPointName;
  node: number;
  nodeName: string;
  translation: NativeModelMarker['translation'];
  move?: (translation: NativeModelMarker['translation']) => void;
};

type Source = NonNullable<NativeTagContext['modelMarkers']>;
type Group = Source['groups'][number];
type Props = {
  context: NativeTagContext;
  blocked: boolean;
  firstPersonWeaponModel?: boolean;
  onVrPointPreview?: (point: VrPointPreview | null) => void;
  onPreview: (operation: NativeOperation) => void;
  onDraftChange: () => void;
};

function PoseEditor({ group, source, name, blocked, context, onPreview, onDraftChange, onVrPointPreview }: Props & {
  group: Group; source: Source; name: string;
}) {
  const original = group.markers.find(row => row.name === name);
  const positional = isVrPoint(name);
  const offsetLimit = positional ? 1 : 256;
  const preferredNode = name === 'vr_reload' ? /magazine|tubes|clip/i : /foregrip|support|front.?grip|left.?hand/i;
  const suggestedNode = positional ? source.nodes.findIndex(label => preferredNode.test(label)) : -1;
  const startingNode = original ? String(original.node) : suggestedNode >= 0 ? String(suggestedNode) : '';
  const startingPosition = () => (original?.translation ?? [0, 0, 0]).map(String);
  const startingAngles = () => {
    const q = new Quaternion(...(original?.rotation ?? [0, 0, 0, 1]));
    const rotation = new Euler().setFromQuaternion(q);
    return [rotation.x, rotation.y, rotation.z].map(value => String(Number(MathUtils.radToDeg(value).toFixed(4))));
  };
  const [node, setNode] = useState(startingNode);
  const [position, setPosition] = useState(startingPosition);
  const [angles, setAngles] = useState(startingAngles);
  const [moving, setMoving] = useState(false);
  const [moveHistory, setMoveHistory] = useState<{ undo: string[][]; redo: string[][] }>({ undo: [], redo: [] });
  const translation = position.map(Number) as NativeModelMarker['translation'];
  const degrees = angles.map(Number);
  const orientation = new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(degrees[0]), MathUtils.degToRad(degrees[1]), MathUtils.degToRad(degrees[2]),
  ));
  if (original && orientation.dot(new Quaternion(...original.rotation)) < 0) {
    orientation.set(-orientation.x, -orientation.y, -orientation.z, -orientation.w);
  }
  const proposedRotation = orientation.toArray();
  const changedRotation = !original || proposedRotation.some((value, index) => Math.abs(value - original.rotation[index]) > 0.000002);
  const rotation = original && (positional || !changedRotation) ? original.rotation : proposedRotation;
  const valid = node !== '' && position.every(value => value.trim() !== '') && angles.every(value => value.trim() !== '')
    && translation.every(value => Number.isFinite(value) && Math.abs(value) <= offsetLimit)
    && degrees.every(value => Number.isFinite(value) && Math.abs(value) <= 360);
  const changed = !original || Number(node) !== original.node
    || translation.some((value, index) => Math.abs(value - original.translation[index]) > 0.000002)
    || (!positional && changedRotation);

  useEffect(() => {
    if (!positional || !onVrPointPreview) return;
    const index = Number(node);
    const nodeName = source.nodes[index];
    const values = position.map(Number) as NativeModelMarker['translation'];
    const point = node !== '' && nodeName && position.every(value => value.trim() !== '') &&
      values.every(value => Number.isFinite(value) && Math.abs(value) <= offsetLimit)
      ? { name, node: index, nodeName, translation: values,
        move: moving && !blocked ? (next: NativeModelMarker['translation']) => {
          if (next.some(value => !Number.isFinite(value) || Math.abs(value) > offsetLimit)) return;
          if (next.every((value, index) => Math.abs(value - values[index]) <= 0.000001)) return;
          setMoveHistory(history => ({ undo: [...history.undo, position], redo: [] }));
          setPosition(next.map(value => String(Number(value.toFixed(6)))));
          onDraftChange();
        } : undefined,
      } : null;
    onVrPointPreview(point);
    return () => onVrPointPreview(null);
  }, [positional, name, onVrPointPreview, node, source.nodes, position, offsetLimit, moving, blocked, onDraftChange]);

  function stepMove(direction: 'undo' | 'redo') {
    const stack = moveHistory[direction];
    const previous = stack.at(-1);
    if (!previous) return;
    const opposite = direction === 'undo' ? 'redo' : 'undo';
    setMoveHistory({ ...moveHistory, [direction]: stack.slice(0, -1), [opposite]: [...moveHistory[opposite], position] });
    setPosition(previous);
    onDraftChange();
  }

  return <fieldset disabled={blocked}>
    <legend>{labels[name] ?? name}</legend>
    <label>Attachment node
      <select value={node} onChange={event => {
        setNode(event.target.value); setMoveHistory({ undo: [], redo: [] }); onDraftChange();
      }}>
        <option value="">Choose a model node</option>
        {source.nodes.map((label, index) => <option key={index} value={index}>{label}</option>)}
      </select>
    </label>
    <div className="studio-fields">
      {(['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>Offset {axis}
        <input type="number" step="any" min={-offsetLimit} max={offsetLimit} value={position[index]} onChange={event => {
          setPosition(position.map((value, slot) => slot === index ? event.target.value : value));
          setMoveHistory({ undo: [], redo: [] }); onDraftChange();
        }}/>
      </label>)}
      {!positional && (['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>Rotation {axis} (°)
        <input type="number" step="any" min={-360} max={360} value={angles[index]} onChange={event => {
          setAngles(angles.map((value, slot) => slot === index ? event.target.value : value)); onDraftChange();
        }}/>
      </label>)}
    </div>
    {positional && onVrPointPreview && <div className="button-row">
      <button type="button" disabled={!valid} aria-pressed={moving} onClick={() => setMoving(value => !value)}>Move in preview</button>
      <button type="button" disabled={!moveHistory.undo.length} onClick={() => stepMove('undo')}>Undo move</button>
      <button type="button" disabled={!moveHistory.redo.length} onClick={() => stepMove('redo')}>Redo move</button>
    </div>}
    <button type="button" disabled={!valid || !changed || !context.tagSha256} onClick={() => {
      if (!context.tagSha256) return;
      onPreview({ kind: 'modelMarker', sourceSha256: context.tagSha256, marker: {
        region: group.region, permutation: group.permutation, name, node: Number(node), translation, rotation,
      } });
    }}>Preview marker change</button>
    <button type="button" onClick={() => {
      setNode(startingNode); setPosition(startingPosition()); setAngles(startingAngles());
      setMoveHistory({ undo: [], redo: [] }); setMoving(false); onDraftChange();
    }}>Reset draft</button>
  </fieldset>;
}

export default function NativeModelMarkers(props: Props) {
  const { context, blocked, onDraftChange } = props;
  const [groupIndex, setGroupIndex] = useState(0);
  const [marker, setMarker] = useState('');
  const source = context.modelMarkers;
  const group = source?.groups[groupIndex];
  const pointLocations = (name: VrPointName) => source?.groups.filter(entry => entry.markers.some(row => row.name === name)) ?? [];
  const allowedPoints = props.firstPersonWeaponModel && group ? vrPoints.filter(name => {
    const locations = pointLocations(name);
    return locations.length === 0 || locations.includes(group);
  }) : [];
  const names = group ? [...new Set([...sockets, ...allowedPoints,
    ...group.markers.filter(row => !isVrPoint(row.name)).map(row => row.name)])] : [];
  const disabled = blocked || !!context.modelMarkerIssue;
  return <section className="native-control-settings">
    <h3>Native model markers</h3>
    <p className="subtle">Edit existing seat, grip or muzzle anchors, or add a holster socket. Offsets and rotation are relative to the attachment node.</p>
    {props.firstPersonWeaponModel && pointLocations('vr_reload').length === 0 && group &&
      <p className="subtle">VR reload uses the stock magazine location. Add a reload point to move it on supported Forerunner builds.</p>}
    {marker === 'vr_support' && <p className="subtle">Forerunner uses its default support-hand grip when there’s no override. Turn on Two Hands in Forerunner to test the grip.</p>}
    {context.modelMarkerIssue && <Notice>{context.modelMarkerIssue}</Notice>}
    {group && source && <>
      <label>Model permutation
        <select value={groupIndex} disabled={disabled} onChange={event => {
          setGroupIndex(Number(event.target.value)); setMarker(''); onDraftChange();
        }}>
          {source.groups.map(({ label }, index) => <option key={index} value={index}>{label}</option>)}
        </select>
      </label>
      <label>Model marker
        <select value={marker} disabled={disabled} onChange={event => { setMarker(event.target.value); onDraftChange(); }}>
          <option value="">Choose a marker</option>
          {names.map(name => {
            const count = group.markers.filter(row => row.name === name).length;
            return <option key={name} value={name} disabled={count > 1}>{labels[name] ?? name}{count === 0 ? ' · Add' : count > 1 ? ' · Ambiguous' : ''}</option>;
          })}
        </select>
      </label>
      {marker && <PoseEditor key={groupIndex + ':' + marker} {...props} blocked={disabled} group={group} source={source} name={marker}/>}
    </>}
  </section>;
}
