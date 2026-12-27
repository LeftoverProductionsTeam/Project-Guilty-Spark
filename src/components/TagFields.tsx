import { materialBitmapRole } from './MaterialBitmapSwap';
import { useId, useState } from 'react';
import { ArrowRight, ChevronDown, FileCode2, RotateCcw } from 'lucide-react';
import { tagIndex, classNames, effectiveReferenceId, fieldValue, formatNumber, shortPath } from '../editor';
import type { Project, Tag, TagField } from '../types';
import { NumberField } from './ui';
import { renamedTagPath } from '../tagRenames';

const objectHelp: Record<string,string> = {
  'bounding-radius': 'Size of the object’s outer bounds. This does not resize the model or its collision mesh.',
  'render-bounding-radius': 'Keeps the object visible near the edge of the view. This must cover the bounding radius.',
  'acceleration-scale': 'Scales the effect of forces on the object.',
  'ready-time': 'Seconds it takes to ready this weapon.',
  'autoaim-range': 'Maximum distance for aim assistance, in world units.',
};
const isVehicleRule = (field: TagField) => field.key.startsWith('vehicle-spawn-flags-');
const unitTeams = ['None', 'Player', 'Human', 'Covenant', 'Flood', 'Sentinel', 'Unused 6', 'Unused 7', 'Unused 8', 'Unused 9'];
const vehicleModes = ['Slayer', 'Capture the Flag', 'King of the Hill', 'Oddball'];

export function VehicleModeTable({value, change}: {value:number; change:(next:number)=>void}) {
  return <table>
      <thead><tr><th scope="col">Mode</th><th scope="col">Default</th><th scope="col">Allowed</th></tr></thead>
      <tbody>{vehicleModes.map((mode, bit) => <tr key={mode}>
        <th scope="row">{mode}</th>
        {['Default', 'Allowed'].map((rule, column) => {
          const mask = 1 << (bit + column * 8);
          return <td key={rule}><input type="checkbox" aria-label={mode + ' ' + rule.toLowerCase()}
            checked={!!(value & mask)}
            onChange={event => change(event.currentTarget.checked ? value | mask : value & ~mask)} /></td>;
        })}
      </tr>)}</tbody>
    </table>;
}

function VehicleRules({ project, tag, rules, compact, change }: {
  project: Project;
  tag: Tag;
  rules: TagField[];
  compact: boolean;
  change: (field: TagField, value: number) => void;
}) {
  const [selected, select] = useState('');
  const field = rules.find(rule => rule.key === selected) ?? rules[0];
  const value = fieldValue(project, tag, field);
  return <fieldset className="vehicle-placement-rules">
    <legend>Multiplayer vehicle placement</legend>
    {!compact && <p className="subtle">Standard variants use Default. Forerunner’s MCC Survival menu includes Allowed placements from the map’s authored roster.</p>}
    <label>Vehicle placement <select value={field.key} onChange={event => select(event.target.value)}>
      {rules.map(rule => <option key={rule.key} value={rule.key}>{rule.label}</option>)}
    </select></label>
    <VehicleModeTable value={value} change={next=>change(field,next)} />
    <button type="button" disabled={value === field.value} onClick={() => change(field, field.value)}>Reset this placement’s rules</button>
  </fieldset>;
}

// Many first-person models share the filename fp. Show the owning weapon first.
export function firstPersonModelName(path: string) {
  const parts = path.split(/[\\/]/);
  const name = parts.at(-1) ?? path;
  if (!/^fp$/i.test(name)) return path;
  const owner = parts.slice(0, -1).reverse().find(part => part && !/^fp$/i.test(part));
  return owner ? owner + ' · ' + path : path;
}

/** The same audited field controls serve the full Tag editor and the viewport drawer. */
export default function TagFields({
  project,
  tag,
  tags,
  advanced = false,
  compact = false,
  hideMaterialBitmap = false,
  firstPersonField,
  change,
  onNavigate,
}: {
  project: Project;
  tag: Tag;
  tags: Tag[];
  advanced?: boolean;
  compact?: boolean;
  hideMaterialBitmap?: boolean;
  firstPersonField?: 'only' | 'omit';
  change: (field: TagField, value: number) => void;
  onNavigate?: (id: number) => void;
}) {
  const prefix = useId();
  const index=tagIndex(tags);
  const referencePath = (id:number) => {
    const target=index.byId.get(id);
    return target ? renamedTagPath(project,target) : 'Unresolved reference · '+id;
  };
  const modelField = firstPersonField && tag.class === 'weap'
    ? tag.fields.find(field => field.kind === 'reference' && field.label === 'First-person model') : undefined;
  const modelOnly = firstPersonField === 'only';
  if (modelOnly && !modelField) return null;
  const vehicleRules = modelOnly ? [] : tag.fields.filter(isVehicleRule);
  const usesCarrierReference = !modelOnly && ['vehi', 'weap'].includes(tag.class) && tag.fields.some(field => field.targetClass === 'actv' || field.targetClass === 'vehi');
  const carrierVehicle = tag.class === 'vehi' && usesCarrierReference;
  const carrierLinks = carrierVehicle ? tag.references.filter(ref =>
    ref.label === 'Collision model' || ref.label === 'Physics') : [];
  const carrierCollision = carrierLinks.some(ref => ref.label === 'Collision model' && ref.class === 'coll');
  const fields = tag.fields.filter(field => (modelOnly ? field === modelField : field !== modelField) && !isVehicleRule(field) && !/^(?:pickup|start)-\d+-/.test(field.key) && (!hideMaterialBitmap || !materialBitmapRole(field.key)));
  const radiusField = fields.find(f => f.key === 'bounding-radius');
  const radius = radiusField && fieldValue(project, tag, radiusField);
  if (compact) fields.sort((a,b) => Number(b.kind === 'reference') - Number(a.kind === 'reference'));
  return tag.fields.length ? (
    <>
      {!compact && usesCarrierReference && <p className="subtle">Choose a replacement from this map. Save an edited map copy and test it in the target game.</p>}
      {carrierVehicle && <div className="button-row">
        {carrierLinks.map(ref => {
          const id = effectiveReferenceId(project, tag, ref);
          return onNavigate && <button key={ref.label} type="button" className="small-button"
            title={referencePath(id)} onClick={() => onNavigate(id)}>
            {ref.label === 'Physics' ? 'Open carrier physics' : 'Open carrier collision'}
          </button>;
        })}
        {!carrierCollision && <span className="subtle" title="A compatible native collision model is needed for a physical carrier.">Missing carrier collision</span>}
      </div>}
      {!compact && tag.class === 'phys' && <p className="subtle">These coefficients apply to every object that uses this physics tag.</p>}
      {!modelOnly&&tag.class==='scnr'&&tag.fields.some(field=>/^(?:pickup|start)-\d+-/.test(field.key))&&
        <p className="subtle">Select player or item spawns in the Level editor to change their rules.</p>}
      {!!vehicleRules.length && <VehicleRules project={project} tag={tag} rules={vehicleRules} compact={compact} change={change} />}
      {fields.map((field) => {
        const value = fieldValue(project, tag, field),
          changed = value !== field.value;
        const unitTeam = field.key === 'unit-default-team';
        const detailedReference = field.kind === 'reference' && ['proj', 'actv', 'vehi'].includes(field.targetClass ?? '');
        const references=field.kind==='reference' ? index.byClass.get(field.targetClass??'')?.slice()??[] : [];
        const linked = field.kind==='reference' && !!field.targetClass && index.byId.get(value)?.class===field.targetClass;
        if (compact && field.targetClass === 'bitm') references.sort((a,b)=>a.path.localeCompare(b.path));
        if(detailedReference)references.sort((a,b)=>shortPath(renamedTagPath(project,a)).localeCompare(shortPath(renamedTagPath(project,b)))||renamedTagPath(project,a).localeCompare(renamedTagPath(project,b)));
        const picker = field.kind === 'reference' && (
          <select
            id={`${prefix}-${field.key}`}
            aria-label={field.label}
            value={value}
            title={referencePath(value)}
            onChange={(event) => change(field, Number(event.target.value))}
          >
            {!linked && (
              <option value={value} disabled>Unresolved reference · {value}</option>
            )}
            {references.map((candidate) => {
              const path = renamedTagPath(project, candidate);
              const label = field === modelField ? firstPersonModelName(path) : detailedReference
                ? shortPath(path) + ' · ' + (path.split(/[\\/]/).slice(0, -1).join('/') || 'map root')
                : field.targetClass === 'bitm' ? path : shortPath(path);
              return (
                <option key={candidate.id} value={candidate.id}>
                  {detailedReference && !compact ? <span>{label}</span> : label}
                </option>
              );
            })}
          </select>
        );
        return (
          <div className={['property-row', changed && 'changed', detailedReference && 'property-row--projectile'].filter(Boolean).join(' ')} key={field.key}>
            <div>
              <label htmlFor={`${prefix}-${field.key}`} title={objectHelp[field.key] ?? (compact ? [field.label, field.unit].filter(Boolean).join(" · ") : undefined)}>{field.label}</label>
              {(!compact || advanced) && <small>
                {field.unit ||
                  (field.kind === 'reference'
                    ? `Reference · ${classNames[field.targetClass ?? ''] ?? field.targetClass}`
                    : field.kind === 'f32' ? 'Float32' : field.kind.toUpperCase())}
                {advanced && ` · 0x${field.offset.toString(16).toUpperCase()}`}
              </small>}
            </div>
            <div className="property-value">
              {field.kind === 'reference' ? (
                detailedReference && !compact ? (
                  <div className="property-projectile-picker">
                    {picker}
                    <span className="property-projectile-path" aria-hidden="true">{referencePath(value)}</span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </div>
                ) : picker
              ) : unitTeam ? (
                <select id={prefix+'-'+field.key} aria-label={field.label} value={value}
                  title="Scenario encounters and scripts can assign a different team."
                  onChange={event => change(field, Number(event.target.value))}>
                  {unitTeams.map((team, index) => <option key={team} value={index}>{team}</option>)}
                </select>
              ) : (
                <NumberField
                  label={field.label}
                  value={value}
                  min={field.min}
                  max={field.max}
                  step={field.kind === 'f32' ? undefined : 1}
                  onCommit={(next) => change(field, next)}
                />
              )}
              {linked && onNavigate && <button type="button" className="field-reset"
                aria-label={`Open ${field.label} tag`} title={referencePath(value)} onClick={()=>onNavigate(value)}>
                <ArrowRight size={13} />
              </button>}
              <button
                className="field-reset"
                aria-label={`Reset ${field.label}`}
                disabled={!changed}
                onClick={() => change(field, field.value)}
              >
                <RotateCcw size={13} />
              </button>
            </div>
            {field.key === 'render-bounding-radius' && radiusField && radius !== undefined &&
              (changed || radius !== radiusField.value) && Math.fround(value) < Math.fround(radius) &&
              <small className="property-diff" role="status">{changed
                ? 'Set Render radius to at least ' + formatNumber(radius) + ' or reset it to match automatically.'
                : 'The map copy will raise Render radius to ' + formatNumber(radius) + '.'}</small>}
            {changed && !compact && (
              <div className="property-diff">
                <span>
                  {field.kind === 'reference'
                    ? detailedReference ? referencePath(field.value) : shortPath(referencePath(field.value))
                    : formatNumber(field.value)}
                </span>
                <ArrowRight size={11} />
                <strong>
                  {field.kind === 'reference'
                    ? detailedReference ? referencePath(value) : shortPath(referencePath(value))
                    : formatNumber(value)}
                </strong>
              </div>
            )}
          </div>
        );
      })}
    </>
  ) : compact ? null : tag.class==='bitm' ? (
    <p className="subtle">Original pixels are read-only. Full field editing requires compatible source tags and tools; unknown bytes stay preserved.</p>
  ) : (
    <div className="read-only-tag">
      <FileCode2 size={24} />
      <h3>This tag is indexed for inspection</h3>
      <p>
        Its full field schema is not implemented. Unknown bytes are preserved in the original cache and
        handled by the extraction tool.
      </p>
    </div>
  );
}
