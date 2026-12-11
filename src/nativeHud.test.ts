import { describe, expect, it } from 'vitest';
import { blendCeMeterTexel, ceHudArtworkScale, ceUnitMeterPreview, nativeHudLayers } from './nativeHud';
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
