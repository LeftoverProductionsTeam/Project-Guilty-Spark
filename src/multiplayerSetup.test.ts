import { describe, expect, it } from 'vitest';
import type { GameTypeDesign } from './creatorStudio';
import { defaultGameTypeDesign, forerunnerGameType, saveGameTypeFile } from './multiplayerSetup';

const oddball = { ...defaultGameTypeDesign('one', 'Private50', 'oddball'), scoreLimit: 50 };

describe('Forerunner CE game type files', () => {
  it('exports host Oddball rules without a CE save declaration or private notes', () => {
    const game = { ...oddball, notes: 'private notes', nativeEvidence: 'local path' };
    expect(forerunnerGameType(game)).toEqual({
      stem: 'gs_private50',
      text: `base = "oddball"
name = "Private50"
score_limit = 50
time_limit = 15
teams = false

[players]
respawn_time = 5

[team_play]
friendly_fire = "off"

[items]
starting_equipment = "map"
loadout = "weapon_set"
`,
    });
    expect(game.nativeStatus).toBe('draft');
  });

  it('uses the matching team base and explicit starting weapon', () => {
    const result = forerunnerGameType({ ...oddball, teamPlay: true, friendlyFire: true,
      startingEquipment: 'rockets', timeLimitMinutes: 0, respawnSeconds: 8 });
    if ('error' in result) throw new Error(result.error);
    expect(result.text).toContain('base = "team_oddball"');
    expect(result.text).toContain('time_limit = 0\nteams = true');
    expect(result.text).toContain('respawn_time = 8');
    expect(result.text).toContain('friendly_fire = "on"');
    expect(result.text).toContain('loadout = "custom"\nprimary_weapon = "rocket_launcher"\nsecondary_weapon = "none"');
  });

  it('keeps CTF and Oddball submodes on their own engines', () => {
    const assault = forerunnerGameType({ ...oddball, baseVariant: 'assault', teamPlay: true });
    const juggernaut = forerunnerGameType({ ...oddball, baseVariant: 'juggernaut' });
    expect(assault).toMatchObject({ text: expect.stringMatching(/^base = "ctf"[\s\S]*\[ctf\]\nassault = true/) });
    expect(juggernaut).toMatchObject({ text: expect.stringMatching(/^base = "oddball"[\s\S]*\[oddball\]\nball_type = "juggernaut"/) });
  });

  it('refuses unsupported or unsafe designs instead of changing the rules', () => {
    const invalid: Partial<GameTypeDesign>[] = [
      { scoreLimit: 0 }, { scoreLimit: 1.5 }, { name: 'Twelve chars' }, { name: '../x' },
      { name: '"\nteams' }, { specialRules: 'infectionConcept' }, { startingEquipment: 'custom' },
      { baseVariant: 'ctf' }, { baseVariant: 'assault' }, { friendlyFire: true },
      { name: 'a"b' }, { name: 'a\\b' }, { name: ' Test' }, { name: 'X\rY' },
    ];
    for (const fields of invalid)
      expect(forerunnerGameType({ ...oddball, ...fields })).toHaveProperty('error');
    expect(forerunnerGameType(oddball, 'mcc')).toHaveProperty('error');
  });

  it('distinguishes names with spaces, underscores and hyphens', () => {
    const stems = ['My Game', 'My_Game', 'My-Game', 'CON'].map(name => {
      const result = forerunnerGameType({ ...oddball, name });
      if ('error' in result) throw new Error(result.error);
      expect(result.stem).toMatch(/^gs_[a-z0-9_-]{1,28}$/);
      return result.stem;
    });
    expect(new Set(stems).size).toBe(stems.length);
  });
});

describe('Forerunner game type Save As', () => {
  const rules = { stem: 'gs_private50', text: 'base = "oddball"\nscore_limit = 50\n' };
  function picker(name = 'gs_private50.toml', contents = '', discard = false) {
    return { showSaveFilePicker: async () => ({
      name,
      getFile: async () => new Blob([contents]),
      createWritable: async () => ({
        write: async (data: unknown) => { if (!discard) contents = String(data); },
        close: async () => {},
        abort: async () => {},
      }),
    }) };
  }

  it('reports success only after reading the selected file back', async () => {
    await expect(saveGameTypeFile(rules, picker())).resolves.toBe('saved');
    await expect(saveGameTypeFile(rules, picker(undefined, '', true))).rejects.toThrow('differ');
  });

  it('preserves existing data and respects cancellation and the exact host filename', async () => {
    await expect(saveGameTypeFile(rules, picker(undefined, 'previous'))).rejects.toThrow('already contains');
    await expect(saveGameTypeFile(rules, picker('elsewhere.toml'))).rejects.toThrow('Keep the filename');
    await expect(saveGameTypeFile(rules, {
      showSaveFilePicker: async () => { throw new DOMException('cancelled', 'AbortError'); },
    })).resolves.toBe('cancelled');
  });
});
