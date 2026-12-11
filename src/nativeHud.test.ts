import { describe, expect, it } from 'vitest';
import { blendCeMeterTexel, ceHudArtworkScale, ceHudDigitAtlas, ceHudNumberPreview, ceUnitMeterPreview, ceWeaponMeterPreview, nativeHudDuplicateSource, nativeHudLayers } from './nativeHud';
import type { Project, Tag, TagField } from './types';

describe('CE HUD artwork preview scale', () => {
  it('combines scale flags without applying high resolution twice', () => {
    const shield = 'hud:shield_panel_background_';
    expect(ceHudArtworkScale('unhi', shield, 0, 0)).toBe(1);
    expect(ceHudArtworkScale('unhi', shield, 4, 128)).toBe(0.5);
    expect(ceHudArtworkScale('unhi', shield, 4, 16 | 128)).toBe(0.25);
    expect(ceHudArtworkScale('unhi', shield, 3, 16)).toBe(0.5);
  });

  it('uses placement flags only on the corresponding native element types', () => {
    expect(ceHudArtworkScale('wphi', 'hud:static_elements[0].', 4, 0)).toBe(0.5);
    expect(ceHudArtworkScale('wphi', 'hud:crosshairs[0].crosshair_overlays[0].', 4, 0)).toBe(1);
    expect(ceHudArtworkScale('grhi', 'hud:total_grenades_overlays[0].', 4, 128)).toBe(0.5);
    expect(ceHudArtworkScale('grhi', 'hud:total_grenades_background_', 4, 0)).toBe(0.5);
    expect(ceHudArtworkScale('hudg', 'hud:messaging_', 4, 128)).toBe(1);
  });

  it('keeps raw scaling when an older metadata reply omits bitmap flags', () => {
    expect(ceHudArtworkScale('unhi', 'hud:motion_sensor_background_', 4, undefined)).toBe(1);
  });
});

describe('CE unit meter reference shading', () => {
  function fixture(panel = 'shield') {
    const prefix = `hud:${panel}_panel_meter_`;
    const values = {
      'anchor_offset.x': 1, 'anchor_offset.y': 1,
      color_at_meter_minimum: 0x204080, color_at_meter_maximum: 0x4080ff,
      flash_color: 0xf08000, empty_color: 0xff101010,
      flags: 0, minimum_meter_value: 0, alpha_multiplier: 1, alpha_bias: 0,
      value_scale: 0, opacity: 0, translucency: 0,
      medium_health_left_color: 0xe08010, max_color_health_fraction_cutoff: 0.8, min_color_health_fraction_cutoff: 0.2,
    };
    const fields = Object.entries(values).map(([key, value]) => ({ key: prefix + key, value } as TagField));
    const tag = { id: 7, class: 'unhi', fields } as Tag;
    const project = { source: { cacheVersion: 609 }, tagEdits: [] } as unknown as Project;
    return { project, tag, layer: nativeHudLayers(tag)[0], fields, prefix };
  }
  function shade(artwork: number[], meter: NonNullable<ReturnType<typeof ceUnitMeterPreview>>) {
    const pixels = new Uint8ClampedArray([16, 16, 16, 255]);
    blendCeMeterTexel(pixels, 0, new Uint8Array(artwork), 0, meter);
    return [...pixels];
  }

  it('uses PC texel data for fill, shape and the damage flash', () => {
    const { project, tag, layer } = fixture();
    const half = ceUnitMeterPreview(project, tag, layer, 50, false)!;
    const flash = ceUnitMeterPreview(project, tag, layer, 50, true)!;
    expect(half.current).toBe(128 / 255);
    expect(shade([0, 255, 255, 64], half)).toEqual([16, 16, 16, 255]);
    expect(shade([255, 0, 0, 64], half)).toEqual([40, 80, 160, 255]);
    expect(shade([255, 0, 0, 200], half)).toEqual([16, 16, 16, 255]);
    expect(shade([255, 0, 0, 200], flash)).toEqual([255, 242, 228, 255]);
    expect(ceUnitMeterPreview(project, tag, layer, 0, false)?.shown).toBe(false);
  });

  it('reads current tag edits and applies the native health value scale and color bands', () => {
    const { project, tag, layer, prefix } = fixture('health');
    const healthy = ceUnitMeterPreview(project, tag, layer, 90, false)!;
    const injured = ceUnitMeterPreview(project, tag, layer, 45, false)!;
    expect(healthy.current).toBe(7 / 255);
    expect(injured.current).toBe(3 / 255);
    expect(injured.minimum).toEqual([224, 128, 16]);
    project.tagEdits = [{ tagId: tag.id, fieldKey: prefix + 'flags', value: 32 }];
    expect(ceUnitMeterPreview(project, tag, layer, 45, false)?.pcChannels).toBe(false);
    expect(shade([8, 8, 1, 255], ceUnitMeterPreview(project, tag, layer, 45, false)!)).toEqual([224, 128, 16, 255]);
    project.source!.cacheVersion = 13;
    expect(ceUnitMeterPreview(project, tag, layer, 45, false)).toBeUndefined();
  });
});

it('addresses an individual native crosshair layer and retains root HUD groups', () => {
  const tag = { class: 'wphi' } as Tag;
  const source = (id: string) => nativeHudDuplicateSource(tag, { id, label: '', fields: [] });
  expect(source('hud:crosshairs[2].crosshair_overlays[1]')).toEqual({ array: 'crosshairs[2].crosshair_overlays', index: 1 });
  expect(source('hud:crosshairs[2]')).toEqual({ array: 'crosshairs', index: 2 });
  expect(source('hud:static_elements[0]')).toEqual({ array: 'static_elements', index: 0 });
});

it('resolves the native digit binding and composes samples with counter flags and warning colors', () => {
  const project = { source: { cacheVersion: 609 }, tagEdits: [] } as unknown as Project;
  const field = (key: string, value: number) => ({ key, value } as TagField);
  const globals = { id: 1, class: 'matg', path: 'globals\\globals',
    references: [{ class: 'hud#', label: 'HUD digits definition', targetId: 3 }] } as Tag;
  const bitmap = { id: 4, class: 'bitm' } as Tag;
  const atlas = { id: 3, class: 'hud#', fields: [
    field('hud:digits_bitmap', 4), field('hud:screen_digit_width', 8), field('hud:decimal_point_width', 4),
  ] } as Tag;
  const prefix = 'hud:number_elements[0].';
  const values = { 'anchor_offset.x': 0, 'anchor_offset.y': 0, maximum_number_of_digits: 3, number_of_fractional_digits: 0,
    flags: 1, default_color: 0xff112233, flashing_color: 0xff883300, disabled_color: 0x99010203,
    flash_flags: 0, number_of_flashes: 1, flash_period: 1, flash_length: 0.5 };
  const tag = { id: 5, class: 'wphi', fields: [
    field('hud:anchor', 1), ...Object.entries(values).map(([key,value])=>field(prefix+key,value)),
  ] } as Tag;
  expect(ceHudDigitAtlas(project,tag,[atlas,bitmap])).toBeUndefined();
  const digits=ceHudDigitAtlas(project,tag,[globals,atlas,bitmap])!;
  expect(digits.bitmap).toBe(bitmap);
  const layer=nativeHudLayers(tag).find(layer=>layer.id==='hud:number_elements[0]')!;
  const normal=ceHudNumberPreview(project,tag,layer,digits,12,'normal',false,false);
  expect(normal?.glyphs).toEqual([{frameIndex:2,x:0},{frameIndex:1,x:-8},{frameIndex:0,x:-16}]);
  expect(normal?.rgba).toEqual([17,34,51,255]);
  expect(ceHudNumberPreview(project,tag,layer,digits,12,'flash',false,false)?.rgba).toEqual([136,51,0,255]);
  expect(ceHudNumberPreview(project,tag,layer,digits,12,'disabled',false,false)?.rgba).toEqual([1,2,3,153]);
  project.tagEdits=[{tagId:5,fieldKey:prefix+'flags',value:2}];
  expect(ceHudNumberPreview(project,tag,layer,digits,12,'normal',false,false)?.glyphs).toEqual([]);
  expect(ceHudNumberPreview(project,tag,layer,digits,12,'normal',true,false)?.glyphs).toHaveLength(2);
});

describe('CE weapon meter reference shading', () => {
  const prefix = 'hud:meter_elements[0].';
  function fixture(state: number, flags = 0) {
    const values = {
      'anchor_offset.x': 1, 'anchor_offset.y': 1,
      state_attached_to: state, flags, minimum_meter_value: 10,
      alpha_multiplier: 4, alpha_bias: 2, value_scale: 99,
      color_at_meter_minimum: 0x204080, color_at_meter_maximum: 0x4080ff,
      flash_color: 0xf08000, empty_color: 0xff101010, opacity: 0, translucency: 0,
    };
    const fields = Object.entries(values).map(([key, value]) => ({ key: prefix + key, value } as TagField));
    const tag = { id: 7, class: 'wphi', fields } as Tag;
    const project = { source: { cacheVersion: 609 }, tagEdits: [] } as unknown as Project;
    return { project, tag, layer: nativeHudLayers(tag)[0] };
  }

  it('uses raw ammo, multiplier, bias and minimum without the unit value scale', () => {
    const { project, tag, layer } = fixture(1);
    const meterAt = (sample: number) => ceWeaponMeterPreview(project, tag, layer, sample, false);
    expect(meterAt(0)?.current).toBe(10 / 255);
    expect(meterAt(12)).toMatchObject({ input: { label: 'Loaded ammo', max: 255 }, current: 50 / 255, previous: 50 / 255 });
    expect(meterAt(255)?.current).toBe(1);
    project.tagEdits = [{ tagId: tag.id, fieldKey: prefix + 'alpha_multiplier', value: 1 }];
    expect(meterAt(12)?.current).toBe(14 / 255);
    project.source!.cacheVersion = 13;
    expect(meterAt(12)).toBeUndefined();
  });

  it('uses native heat and charge ranges and leaves number-only states out of the preview', () => {
    const { project, tag, layer } = fixture(2);
    const meterAt = (sample: number) => ceWeaponMeterPreview(project, tag, layer, sample, false);
    expect(meterAt(200)).toMatchObject({ input: { label: 'Heat', max: 255 }, sampleValue: 200 });
    const fieldKey = prefix + 'state_attached_to';
    project.tagEdits = [{ tagId: tag.id, fieldKey, value: 3 }];
    expect(meterAt(200)).toMatchObject({ input: { max: 100 }, sampleValue: 100 });
    for (const state of [6, 7]) {
      project.tagEdits = [{ tagId: tag.id, fieldKey, value: state }];
      expect(meterAt(200)).toBeUndefined();
    }
  });

  it('uses the same mask for both flash thresholds and the fixed weapon color reference', () => {
    const { project, tag, layer } = fixture(1);
    const meterAt = (flash: boolean) => ceWeaponMeterPreview(project, tag, layer, 24, flash)!;
    const normal = meterAt(false);
    const flash = meterAt(true);
    expect(flash).toMatchObject({ current: normal.current, previous: normal.current, flash: [240, 128, 0] });
    for (const order of [80, 180]) {
      const pixel = (meter: typeof flash) => {
        const result = new Uint8ClampedArray([16, 16, 16, 255]);
        blendCeMeterTexel(result, 0, new Uint8Array([255, 0, 0, order]), 0, meter);
        return [...result];
      };
      if (order < 100) expect(pixel(flash)).not.toEqual(pixel(normal));
      else expect(pixel(flash)).toEqual(pixel(normal));
    }
    const fieldKey = prefix + 'flags';
    project.tagEdits = [{ tagId: tag.id, fieldKey, value: 1 | 2 }];
    expect(meterAt(true).minimum).toEqual([32, 64, 128]);
    project.tagEdits = [{ tagId: tag.id, fieldKey, value: 1 | 2 | 16 | 32 }];
    expect(meterAt(true)).toMatchObject({ minimum: [64, 128, 255], maximum: [64, 128, 255], pcChannels: false });
    expect(meterAt(false).minimum).toEqual([32, 64, 128]);
  });
});
