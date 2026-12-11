import schemaData from './nativeHudSchema.json';
import {fieldValue} from './editor';
import type {Project,Tag,TagField} from './types';

interface HudDefinition {name:string;label:string;type:string;struct?:string;options?:string[];flags?:string[];width?:number;classes?:string[]}
interface HudSchema {roots:Record<string,string>;structs:Record<string,{size:number;fields:HudDefinition[]}>}
const schema=schemaData as HudSchema;
export const isNativeHud=(tag:Tag)=>Object.hasOwn(schema.roots,tag.class);
export function nativeHudDefinition(tag:Tag,field:TagField):HudDefinition|undefined {
  if(!field.key.startsWith('hud:'))return;
  let name=schema.roots[tag.class],definition:HudDefinition|undefined;
  for(const part of field.key.slice(4).split('.')) {
    const row=schema.structs[name];if(!row)return definition;
    const next=row.fields.find(candidate=>candidate.name===part.replace(/\[\d+\]$/,''));
    if(!next)return definition;definition=next;
    if(next.struct)name=next.struct;else break;
  }
  return definition;
}
export interface HudLayer {id:string;label:string;fields:TagField[];x?:TagField;y?:TagField;prefix?:string}
export function nativeHudLayers(tag:Tag):HudLayer[] {
  const fields=tag.fields.filter(field=>field.key.startsWith('hud:'));
  const layers:HudLayer[]=fields.filter(field=>field.key.endsWith('anchor_offset.x')).map(x=>{
    const prefix=x.key.slice(0,-'anchor_offset.x'.length),y=fields.find(field=>field.key===prefix+'anchor_offset.y');
    const id=prefix.replace(/[_.]$/,'');
    return {id,label:(id.slice(4)||'HUD messages').replaceAll('_',' ').replace(/\[(\d+)\]/g,(_,n)=>' '+(Number(n)+1)),fields:[],x,y,prefix};
  }).filter(layer=>!!layer.y);
  for(const field of fields){
    let layer:HudLayer|undefined=layers.filter(candidate=>candidate.prefix!==undefined&&field.key.startsWith(candidate.prefix)).sort((a,b)=>b.prefix!.length-a.prefix!.length)[0];
    if(!layer){
      const path=field.key.slice(4),end=path.lastIndexOf('].'),id=end>=0?'hud:'+path.slice(0,end+1):'hud:settings';
      layer=layers.find(candidate=>candidate.id===id);
      if(!layer){layer={id,label:id==='hud:settings'?'HUD settings':id.slice(4).replaceAll('_',' ').replace(/\[(\d+)\]/g,(_,n)=>' '+(Number(n)+1)),fields:[]};layers.push(layer);}
    }
    layer.fields.push(field);
  }
  return layers;
}
export interface HudDuplicateSource { array: string; index: number; }

export function nativeHudDuplicateSource(tag: Tag, layer: HudLayer | undefined): HudDuplicateSource | undefined {
  const overlay = tag.class === 'wphi' && layer?.id.match(/^hud:(crosshairs\[\d+\]\.crosshair_overlays)\[(\d+)\]$/);
  if (overlay) return { array: overlay[1], index: Number(overlay[2]) };
  const match = layer?.id.match(/^hud:([a-z_]+)\[(\d+)\](?:\.|$)/);
  if (!match) return;
  const [, array, index] = match;
  const root = schema.structs[schema.roots[tag.class]];
  if (root?.fields.some(field => field.name === array && field.type === 'TagReflexive')) {
    return { array, index: Number(index) };
  }
}

export const HUD_ANCHORS=[[0,0],[1,0],[0,1],[1,1],[.5,.5],[.5,0],[.5,1],[0,.5],[1,.5]] as const;

/** Base artwork may belong to the enclosing crosshair/overlay element. */
export function nativeHudArtwork(tag:Tag,layer:HudLayer|undefined):{reference?:TagField;sequence?:TagField}{
  if(!layer)return {};
  const prefixes:string[]=[];if(layer.prefix)prefixes.push(layer.prefix);
  let parent=layer.prefix?.replace(/[_.]$/,'');
  while(parent?.includes('.')){parent=parent.slice(0,parent.lastIndexOf('.'));prefixes.push(parent+'.');}
  const names=['interface_bitmap','meter_bitmap','crosshair_bitmap','overlay_bitmap','icon_bitmap','digits_bitmap'];
  let reference:TagField|undefined;
  for(const prefix of prefixes){
    reference=tag.fields.find(field=>field.kind==='reference'&&field.targetClass==='bitm'&&names.some(name=>field.key===prefix+name));
    if(reference)break;
  }
  if(!reference&&tag.class==='grhi'&&layer.id.startsWith('hud:total_grenades_overlays['))reference=tag.fields.find(field=>field.key==='hud:total_grenades_overlay_bitmap');
  // Non-layout reference groups still expose their own original image, without
  // pretending that a missing sequence selects native frame zero.
  reference??=layer.fields.find(field=>field.kind==='reference'&&field.targetClass==='bitm');
  const sequence=layer.prefix?tag.fields.find(field=>field.key===layer.prefix+'sequence_index'):undefined;
  return {reference,sequence};
}

/** Coordinate conventions only: no engine safe-area, zoom or multiplayer simulation. */
export function nativeHudAnchor(project:Project,tag:Tag,layer:HudLayer):number {
  const value=(field:TagField|undefined)=>field?fieldValue(project,tag,field):-1;
  const resolve=(key:string)=>{
    const field=tag.fields.find(candidate=>candidate.key===key);
    // An absent admitted MCC child-anchor cell is not the legacy "inherit" cell.
    if(!field&&project.source?.cacheVersion===13&&/^hud:(static_elements|meter_elements|number_elements|overlay_elements)\[\d+\]\.anchor$/.test(key))return NaN;
    let n=value(field);
    if(field&&nativeHudDefinition(tag,field)?.type==='HUDInterfaceChildAnchor')n-=1;
    return n;
  };
  if(layer.id.includes('.crosshair_overlays['))return 4;
  if(tag.class==='unhi'&&layer.id.startsWith('hud:overlays['))return resolve('hud:auxiliary_overlay_anchor');
  let n=resolve(layer.prefix+'anchor');
  let parent=layer.prefix?.replace(/[_.]$/,'');
  while(n<0&&parent?.includes('.')){parent=parent.slice(0,parent.lastIndexOf('.'));n=resolve(parent+'.anchor');}
  if(n<0)n=resolve('hud:anchor');
  return Number.isInteger(n)&&n>=0&&n<HUD_ANCHORS.length?n:-1;
}
/** CE bitmap dimensions before game viewport scaling. Overlay and crosshair
 * items use bitmap flags without their own high-resolution placement bit. */
export function ceHudArtworkScale(tagClass:string,prefix:string|undefined,placementFlags:number,groupFlags:number|undefined){
  if(groupFlags===undefined||!['unhi','wphi','grhi'].includes(tagClass))return 1;
  const respectsPlacement=tagClass==='unhi'
    || tagClass==='wphi'&&/^hud:(static_elements|meter_elements)\[\d+\]\.$/.test(prefix??'')
    || tagClass==='grhi'&&(prefix==='hud:background_'||prefix==='hud:total_grenades_background_');
  const highResolution=(respectsPlacement&&(placementFlags&4)!==0)||(groupFlags&128)!==0;
  return (highResolution?0.5:1)*((groupFlags&16)!==0?0.5:1);
}
export function hudAnchorBasis(anchor:number,width:number,height:number){
  const normalized=HUD_ANCHORS[anchor]??HUD_ANCHORS[0];
  // Native right/bottom corner and edge-center offsets increase inward.
  const signX=anchor===1||anchor===3||anchor===8?-1:1;
  const signY=anchor===2||anchor===3||anchor===6?-1:1;
  return {origin:[normalized[0]*width,normalized[1]*height] as [number,number],sign:[signX,signY] as [number,number],normalized};
}

type MeterRgb = [number, number, number];
const unitInterval = (n: number) => Math.min(1, Math.max(0, n));
const byte = (n: number) => n & 255;
const rgb = (n: number): MeterRgb => [byte(n >>> 16), byte(n >>> 8), byte(n)];

function ceMeterValues(project: Project, tag: Tag, layer: HudLayer, required: string[] = []) {
  const values = new Map(layer.fields.map(field => [
    field.key.slice(layer.prefix!.length), fieldValue(project, tag, field),
  ]));
  const keys = ['color_at_meter_minimum', 'color_at_meter_maximum', 'flash_color', 'empty_color',
    'flags', 'minimum_meter_value', 'alpha_multiplier', 'alpha_bias', 'opacity', 'translucency', ...required];
  if (!keys.every(key => Number.isFinite(values.get(key)))) return;

  const value = (key: string) => values.get(key)!;
  const flags = byte(value('flags'));
  const threshold = (nativeValue: number) => {
    const adjusted = unitInterval((nativeValue * byte(value('alpha_multiplier')) + byte(value('alpha_bias'))) / 255);
    return Math.max(byte(value('minimum_meter_value')) / 255, adjusted);
  };
  const artwork = {
    pcChannels: (flags & 32) === 0,
    empty: rgb(value('empty_color')),
    emptyAlpha: byte(value('empty_color') >>> 24) / 255,
    opacity: unitInterval(value('opacity')),
    translucency: unitInterval(value('translucency')),
    minAlpha: unitInterval(values.get('min_alpha') ?? 0),
  };
  return { value, flags, threshold, artwork };
}

/** Reference state for the two primary CE unit meters, using the edited native fields. */
export function ceUnitMeterPreview(project: Project, tag: Tag, layer: HudLayer | undefined, percent: number, flash: boolean) {
  if (project.source?.cacheVersion !== 609 || tag.class !== 'unhi' || !layer?.prefix) return;
  const shield = layer.id === 'hud:shield_panel_meter';
  if (!shield && layer.id !== 'hud:health_panel_meter') return;

  const meter = ceMeterValues(project, tag, layer, ['value_scale']);
  if (!meter) return;
  const { value, flags, artwork } = meter;
  const fill = unitInterval(percent / 100);
  const scale = value('value_scale') || (shield ? 255 : 8);
  const threshold = (level: number) => {
    const nativeValue = (shield ? Math.round : Math.trunc)(scale * level);
    return meter.threshold(Math.min(255, Math.max(0, nativeValue)));
  };

  let minimum = rgb(value('color_at_meter_minimum'));
  let maximum = rgb(value('color_at_meter_maximum'));
  if (!shield) {
    const low = value('min_color_health_fraction_cutoff');
    const high = value('max_color_health_fraction_cutoff');
    const middle = value('medium_health_left_color');
    if (![low, high, middle].every(Number.isFinite)) return;
    minimum = maximum = fill >= high ? maximum : fill <= low ? minimum : rgb(middle);
  }

  const stateColor = (flags & 1) !== 0;
  const damageBand = shield && flash && !stateColor && fill < 1;
  if (stateColor) {
    if (flash && (flags & 2)) {
      const fraction = (flags & 16) ? 1 - fill : fill;
      minimum = minimum.map((channel, index) => Math.round(channel + (maximum[index] - channel) * fraction)) as MeterRgb;
    } else if (flash) minimum = maximum;
    maximum = minimum;
  }
  return {
    shown: !shield || fill > 0 || damageBand,
    flashes: shield || stateColor,
    ...artwork,
    current: threshold(fill),
    previous: threshold(damageBand ? 1 : fill),
    minimum, maximum,
    flash: damageBand ? rgb(value('flash_color')) : undefined,
  };
}

export function ceHudDigitAtlas(project: Project, editedTag: Tag, tags: Tag[]) {
  if (project.source?.cacheVersion !== 609) return;
  const globals = tags.find(tag => tag.class === 'matg' && tag.path.replaceAll('\\', '/').toLowerCase() === 'globals/globals');
  const id = globals?.references.find(reference => reference.label === 'HUD digits definition' && reference.class === 'hud#')?.targetId;
  const definition = editedTag.class === 'hud#' ? editedTag : tags.find(tag => tag.id === id && tag.class === 'hud#');
  if (!definition) return;
  const atlas = definition.fields.find(field => field.key === 'hud:digits_bitmap');
  const spacing = definition.fields.find(field => field.key === 'hud:screen_digit_width');
  const decimal = definition.fields.find(field => field.key === 'hud:decimal_point_width');
  if (!atlas || !spacing || !decimal) return;
  const bitmap = tags.find(tag => tag.id === fieldValue(project, definition, atlas) && tag.class === 'bitm');
  if (!bitmap) return;
  return { definition, bitmap, spacing: fieldValue(project, definition, spacing), decimal: fieldValue(project, definition, decimal) };
}

export type HudWarningPreview = 'normal' | 'flash' | 'disabled';

/** The CE reference canvas uses the authored display value and native digit
 * geometry. Runtime gameplay is responsible for calculating the displayed value. */
export function ceHudNumberPreview(project: Project, tag: Tag, layer: HudLayer, atlas: NonNullable<ReturnType<typeof ceHudDigitAtlas>>,
  sample: number, warning: HudWarningPreview, zoomed: boolean, split: boolean,
) {
  if (project.source?.cacheVersion !== 609 || tag.class !== 'wphi' || !/^hud:number_elements\[\d+\]$/.test(layer.id)) return;
  const values = new Map(layer.fields.map(field => [field.key.slice(layer.prefix!.length), fieldValue(project, tag, field)]));
  const digits = values.get('maximum_number_of_digits');
  const fractionDigits = values.get('number_of_fractional_digits');
  const flags = values.get('flags');
  const anchor = nativeHudAnchor(project, tag, layer);
  if (digits === undefined || digits < 1 || digits > 8 || fractionDigits === undefined || fractionDigits < 0
    || flags === undefined || anchor < 0 || atlas.spacing <= 0 || !Number.isFinite(sample)) return;
  const hidden = (!!(flags & 2) && !zoomed) || (values.get('allowed_view_type') === (split ? 1 : 2));
  const showMeters = (flags & 4) !== 0;
  const kilometers = showMeters && sample > 999;
  const fraction = Math.min(fractionDigits, 4);
  const spacingScale = (values.get('scaling_flags')! & 4) ? 0.5 : 1;
  const advance = atlas.spacing * spacingScale, decimal = atlas.decimal * spacingScale;
  const layoutCount = digits + (fraction ? fraction + 1 : 0) + (showMeters ? 1 : 0);
  const glyphs: {frameIndex:number; x:number}[] = [];
  let cursor = Math.trunc(anchor === 0 || anchor === 2 ? (layoutCount - 2) * advance + (fraction ? decimal : 0)
    : anchor === 4 ? ((layoutCount - 1) * advance + (fraction ? decimal : 0)) / 2 : 0);
  const add = (frameIndex: number) => {
    glyphs.push({ frameIndex, x: cursor });
    cursor = Math.trunc(cursor - advance);
  };
  if (showMeters) add(kilometers ? 14 : 13);
  const magnitude = Math.abs(kilometers ? sample / 1000 : sample);
  if (fraction) {
    let fractional = Math.trunc((magnitude % 1) * 10 ** fraction + 1e-8);
    for (let i = 0; i < fraction; i++) {
      add(fractional % 10);
      fractional = Math.trunc(fractional / 10);
    }
    cursor = Math.trunc(cursor + advance - decimal);
    add(10);
  }
  let integer = Math.trunc(magnitude);
  for (let i = 0; i < digits && (integer > 0 || !!(flags & 1)); i++) {
    add(integer % 10);
    integer = Math.trunc(integer / 10);
  }
  if (sample < 0) add(12);
  if (hidden) glyphs.length = 0;

  const phase = warning === 'flash' && (values.get('number_of_flashes') ?? 0) > 0
    && (values.get('flash_period') ?? 0) > 0 && ((values.get('flash_length') ?? 0) + (values.get('flash_delay') ?? 0)) > 0
    && !(values.get('flash_flags')! & 1);
  const color = values.get(warning === 'disabled' ? 'disabled_color' : phase ? 'flashing_color' : 'default_color');
  if (color === undefined) return;
  const rgba = [...rgb(color), byte(color >>> 24)] as [number, number, number, number];
  return { glyphs, rgba, spacingScale };
}

const weaponMeterInputs = [
  { label: 'Reserve ammo', max: 255 },
  { label: 'Loaded ammo', max: 255 },
  { label: 'Heat', max: 255 },
  { label: 'Weapon charge (%)', max: 100 },
  { label: 'Secondary reserve ammo', max: 255 },
  { label: 'Secondary loaded ammo', max: 255 },
];

/** CE weapon meters pass one native byte for both fill thresholds and use a
 * fixed zero color reference. The two target measurements feed numbers only. */
export function ceWeaponMeterPreview(project: Project, tag: Tag, layer: HudLayer | undefined, sample: number, flash: boolean) {
  if (project.source?.cacheVersion !== 609 || tag.class !== 'wphi' || !layer?.prefix
    || !/^hud:meter_elements\[\d+\]$/.test(layer.id)) return;

  const meter = ceMeterValues(project, tag, layer, ['state_attached_to']);
  if (!meter) return;
  const { value, flags, artwork } = meter;
  const input = weaponMeterInputs[value('state_attached_to')];
  if (!input) return;

  const sampleValue = Math.max(0, Math.min(input.max, Math.trunc(sample)));
  const threshold = meter.threshold(sampleValue);
  const stateColor = (flags & 1) !== 0;
  let minimum = rgb(value('color_at_meter_minimum'));
  let maximum = rgb(value('color_at_meter_maximum'));
  if (stateColor) {
    if (flash && (!(flags & 2) || (flags & 16))) minimum = maximum;
    maximum = minimum;
  }
  return {
    ...artwork,
    input,
    sampleValue,
    shown: true,
    flashes: stateColor || (value('flash_color') & 0xffffff) !== 0,
    current: threshold,
    previous: threshold,
    minimum,
    maximum,
    flash: flash && !stateColor ? rgb(value('flash_color')) : undefined,
  };
}

/** CE stores meter shape in red and fill order in alpha. Xbox shading swaps
 * those roles. The native gradient follows the fill-order texel, not screen X. */
export function blendCeMeterTexel(
  result: Uint8ClampedArray, at: number, artwork: Uint8Array, texel: number,
  meter: NonNullable<ReturnType<typeof ceUnitMeterPreview>>,
) {
  const shape = artwork[texel + (meter.pcChannels ? 0 : 3)] / 255;
  if (shape === 0 || shape < meter.minAlpha) return;
  const order = artwork[texel + (meter.pcChannels ? 3 : 2)] / 255;
  const empty = order >= meter.previous;
  const gradient = unitInterval(order * (8 * 32 / 255));
  const edge = meter.flash ? 1 - unitInterval(8 * (meter.current - order)) : 0;
  const darkening = (empty ? meter.emptyAlpha : 1 - meter.translucency) * unitInterval(4 * shape);
  const intensity = shape * (1 - meter.opacity);
  for (let channel = 0; channel < 3; channel++) {
    const min = meter.minimum[channel];
    const color = empty ? meter.empty[channel] :
      Math.min(255, min + (meter.maximum[channel] - min) * gradient + (meter.flash?.[channel] ?? 0) * edge);
    result[at + channel] = result[at + channel] * (1 - darkening) + intensity * color;
  }
}
