import { useState } from 'react';
import { Euler, MathUtils, Quaternion } from 'three';
import type { NativeModelMarker, NativeOperation, NativeTagContext } from '../nativeOperations';
import { Notice } from './ui';

const sockets = ['weapon_hip', 'weapon_back', 'weapon_holster'];
const labels: Record<string, string> = {
  weapon_hip: 'Hip socket',
  weapon_back: 'Back socket',
  weapon_holster: 'Weapon mount',
  driver: 'Driver seat',
  passenger: 'Passenger seat',
  gunner: 'Gunner seat',
  'primary trigger': 'Primary muzzle',
  'secondary trigger': 'Secondary muzzle',
  'primary ejection': 'Primary ejection',
  'left hand cyborg': 'Spartan left-hand grip',
  'left hand marine': 'Marine left-hand grip',
};

type Source = NonNullable<NativeTagContext['modelMarkers']>;
type Group = Source['groups'][number];
type Props = {
  context: NativeTagContext;
  blocked: boolean;
  onPreview: (operation: NativeOperation) => void;
  onDraftChange: () => void;
};

function PoseEditor({ group, source, name, blocked, context, onPreview, onDraftChange }: Props & {
  group: Group; source: Source; name: string;
}) {
  const original = group.markers.find(row => row.name === name);
  const [node, setNode] = useState(original ? String(original.node) : '');
  const [position, setPosition] = useState(() => (original?.translation ?? [0, 0, 0]).map(String));
  const [angles, setAngles] = useState(() => {
    const q = new Quaternion(...(original?.rotation ?? [0, 0, 0, 1]));
    const rotation = new Euler().setFromQuaternion(q);
    return [rotation.x, rotation.y, rotation.z].map(value => String(Number(MathUtils.radToDeg(value).toFixed(4))));
  });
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
  const rotation = original && !changedRotation ? original.rotation : proposedRotation;
  const valid = node !== '' && position.every(value => value.trim() !== '') && angles.every(value => value.trim() !== '')
    && translation.every(value => Number.isFinite(value) && Math.abs(value) <= 256)
    && degrees.every(value => Number.isFinite(value) && Math.abs(value) <= 360);
  const changed = !original || Number(node) !== original.node
    || translation.some((value, index) => Math.abs(value - original.translation[index]) > 0.000002)
    || changedRotation;

  return <fieldset disabled={blocked}>
    <legend>{name}</legend>
    <label>Attachment node
      <select value={node} onChange={event => { setNode(event.target.value); onDraftChange(); }}>
        <option value="">Choose a model node</option>
        {source.nodes.map((label, index) => <option key={index} value={index}>{label}</option>)}
      </select>
    </label>
    <div className="studio-fields">
      {(['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>Offset {axis}
        <input type="number" step="any" min={-256} max={256} value={position[index]} onChange={event => {
          setPosition(position.map((value, slot) => slot === index ? event.target.value : value)); onDraftChange();
        }}/>
      </label>)}
      {(['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>Rotation {axis} (°)
        <input type="number" step="any" min={-360} max={360} value={angles[index]} onChange={event => {
          setAngles(angles.map((value, slot) => slot === index ? event.target.value : value)); onDraftChange();
        }}/>
      </label>)}
    </div>
    <button type="button" disabled={!valid || !changed || !context.tagSha256} onClick={() => {
      if (!context.tagSha256) return;
      onPreview({ kind: 'modelMarker', sourceSha256: context.tagSha256, marker: {
        region: group.region, permutation: group.permutation, name, node: Number(node), translation, rotation,
      } });
    }}>Preview marker change</button>
  </fieldset>;
}

export default function NativeModelMarkers(props: Props) {
  const { context, blocked, onDraftChange } = props;
  const [groupIndex, setGroupIndex] = useState(0);
  const [marker, setMarker] = useState('');
  const source = context.modelMarkers;
  const group = source?.groups[groupIndex];
  const names = group ? [...new Set([...sockets, ...group.markers.map(row => row.name)])] : [];
  const disabled = blocked || !!context.modelMarkerIssue;
  return <section className="native-control-settings">
    <h3>Native model markers</h3>
    <p className="subtle">Edit existing seat, grip or muzzle anchors, or add a holster socket. Offsets and rotation are relative to the attachment node.</p>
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
