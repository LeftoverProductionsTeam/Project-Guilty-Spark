import { describe, expect, it } from 'vitest';
import type { GameTypeDesign, ServerPlan } from './creatorStudio';
import { emptyCreatorStudio, validateCreatorStudio } from './creatorStudio';
import { CE_MATCH_OPTIONS, eligibleMatchOptions, equipmentAdvice, matchOptionsIssue, optionEligible } from './ceMatchOptions';
import { defaultGameTypeDesign, forerunnerGameType, localCeCampaign, localCeMultiplayer, localGameTypeIssue, saveGameTypeFile } from './multiplayerSetup';

import {compareCoopSchedule, coopHostLevels, coopPreset, coopRotationIssue, readCoopPreset, supportsCoopRotation, validCoopLevel} from './coopRotation';

describe('Forerunner dedicated co-op campaigns',()=>{
  const levels=['levels\\b30\\b30','custom_maps\\b30','mcc_maps\\North Coast\\b30'];
  const rows=levels.map((level,i)=>({level,id:'coop_'+i}));
  it('uses the dedicated catalog only and keeps similarly named missions separate',()=>{
    const contract={game:'halo1',setting:'server.rotation',default_setting:'server.coop_difficulty',
      environment:'HALO_SERVER_ROTATION',live_edit:false,difficulty:['easy','normal','hard','impossible']};
    expect(supportsCoopRotation(contract)).toBe(true);
    for(const value of [null,{}, {...contract,setting:'server.map_vote'},{...contract,difficulty:['easy']},{...contract,live_edit:true}])
      expect(supportsCoopRotation(value)).toBe(false);
    const campaigns=levels.map((level,i)=>({level,kind:['xbox','custom','mcc'][i]}));
    const data={ok:true,maps:[{level:'levels\\test\\wizard\\wizard'}],campaigns};
    expect(coopHostLevels(data)).toEqual([...levels].sort());
    expect(()=>coopHostLevels({...data,ok:false})).toThrow();
    expect(coopHostLevels({ok:true,campaigns:[...campaigns,{...campaigns[2],level:levels[2].toLowerCase()}]})).toEqual(levels.slice(0,2).sort());
    expect(()=>coopHostLevels({ok:true,campaigns:[{level:levels[0],kind:'custom'}]})).toThrow();
  });
  it('preserves repeated chapters, inheritance, explicit off and edition across project and preset round trips',()=>{
    const doc=emptyCreatorStudio();
    const before=JSON.stringify(doc.server);
    doc.server.coopRotation=[{...rows[0],difficulty:'easy'},rows[1],{...rows[2],riding:false},
      {id:'final',level:levels[0],difficulty:'impossible',riding:true}];
    const restored=JSON.parse(JSON.stringify(doc));
    expect(validateCreatorStudio(restored)).toEqual([]);
    const preset=coopPreset(restored.server.coopRotation,levels);
    expect(preset.text).toContain("rotation = 'levels\\b30\\b30:coop+difficulty=easy,custom_maps\\b30:coop,mcc_maps\\North Coast\\b30:coop+riding=false,levels\\b30\\b30:coop+difficulty=impossible+riding=true'");
    expect(preset.text).toContain('public = false\nlist_on_brokers = false\nrotation_fallback = false\n');
    let id=0;
    const imported=readCoopPreset(preset.text.replaceAll('\n','\r\n'),()=>String(++id));
    expect(coopPreset(imported,levels)).toEqual(preset);
    expect(imported[1]).toEqual({id:'2',level:levels[1]});
    expect(imported[2].riding).toBe(false);
    expect(()=>coopPreset(imported,levels.slice(1))).toThrow('replacement');
    delete restored.server.coopRotation;
    expect(JSON.stringify(restored.server)).toBe(before);
  });
  it('rejects injected settings, unsupported paths, unsafe merges and duplicate IDs',()=>{
    for(const level of ['b30','levels\\b30\\a30','levels\\test\\abc\\abc','custom_maps\\..','custom_maps\\bitmaps',
      'mcc_maps\\a,b','mcc_maps\\bad;value','mcc_maps\\../bad','mcc_maps\\..\\bad','custom_maps\\a:coop',
      "mcc_maps\\oops'","mcc_maps\\ui.map","mcc_maps\\a\nb",'mcc_maps\\'+'x'.repeat(55)])expect(validCoopLevel(level)).toBe(false);
    const preset=coopPreset(rows,levels).text;
    for(const data of [preset.replace('public = false','public = true'),preset+'password = "x"\n',
      preset.replace(':coop',':coop+riding=2'),preset.replace(':coop',':coop+difficulty=legendary')])
      expect(()=>readCoopPreset(data,()=>crypto.randomUUID())).toThrow();
    const doc=emptyCreatorStudio();
    doc.server.rotation=[{id:'coop_0',map:'bloodgulch',gameVariant:'slayer'}];
    doc.server.coopRotation=rows;
    expect(validateCreatorStudio(doc).length).toBeGreaterThan(0);
  });
  it('compares full host order, resolved difficulty and explicit off separately from defaults',()=>{
    const plan=[{...rows[0],difficulty:'easy' as const,riding:false},rows[1]];
    const one={text:levels[0]+':coop+difficulty=easy+riding=false',gametype:'coop',coop_difficulty:'easy',
      rules:{difficulty:0,vehicle_riding:0},rejected:null};
    const two={text:levels[1]+':coop',gametype:'coop',coop_difficulty:'hard',rules:{},rejected:null};
    expect(()=>compareCoopSchedule(plan,{ok:false,entries:[one,two]})).toThrow();
    expect(compareCoopSchedule(plan,{ok:true,entries:[one,two]})).toEqual(['Easy','Heroic']);
    for(const entries of [[one],[two,one],[one,{...two,rejected:'missing map'}],
      [one,{...two,rules:{difficulty:2}}],[{...one,coop_difficulty:'normal'},two],
      [{...one,rules:{difficulty:0}},two]]) expect(()=>compareCoopSchedule(plan,{ok:true,entries})).toThrow();
  });
  it('keeps the complete schedule within the host parser boundary including commas',()=>{
    const atCap=Array.from({length:64},(_,i)=>({id:String(i),level:'custom_maps\\'+'a'.repeat(i?46:47)}));
    expect(coopRotationIssue(atCap)).toBe('');
    expect(coopRotationIssue([...atCap,{id:'more',level:levels[0]}])).toContain('64');
    atCap[0].level+='b';
    expect(coopRotationIssue(atCap)).toContain('long');
  });
});

const oddball = { ...defaultGameTypeDesign('one', 'Private50', 'oddball'), scoreLimit: 50 };

describe('Private CE match selection', () => {
  const ce = { builder: 'invader-ce', runtimeId: 'haloCustomEdition', openSauce: false } as const;
  const forge = { runtimeId: 'haloCustomEdition', gameMode: 'teamSlayer' } as const;
  const plan: ServerPlan = {
    name: 'Private', runtime: 'haloCustomEdition', maxPlayers: 8, publicListing: false,
    rotation: [], gameTypes: [oddball],
  };
  it('needs the inspected multiplayer scenario for an imported CE map', () => {
    expect(localCeMultiplayer(ce, null, 609, 1)).toBe(true);
    expect(localCeMultiplayer(undefined,null,609,1)).toBe(true);
    expect(localCeMultiplayer(undefined,null,609,0)).toBe(false);
    expect(localCeMultiplayer(undefined,null,13,1)).toBe(false);
    expect(localCeMultiplayer({...ce,runtimeId:'mccSteam',builder:'invader-mcc'},null,609,1)).toBe(false);
    expect(localCeMultiplayer(ce, null, 609, 0)).toBe(false);
    expect(localCeMultiplayer(ce, null, 609)).toBe(false);
    expect(localCeMultiplayer(ce, null, 13, 1)).toBe(false);
    expect(localCeMultiplayer({ ...ce, openSauce: true }, null, 609, 1)).toBe(false);
  });
  it('uses the active build target and excludes solo modes in QuickForge', () => {
    expect(localCeMultiplayer(undefined, forge)).toBe(true);
    expect(localCeMultiplayer({ ...ce, runtimeId: 'mccSteam', builder: 'invader-mcc' }, forge)).toBe(false);
    for (const gameMode of ['campaign', 'firefight', 'zombie'] as const)
      expect(localCeMultiplayer(ce, { ...forge, gameMode }, 609, 1)).toBe(false);
  });
  it('offers co-op only for editable campaigns targeting native CE', () => {
    const campaign={...forge,gameMode:'campaign'} as const;
    expect(localCeCampaign(ce,campaign)).toBe(true);
    expect(localCeCampaign(undefined,campaign)).toBe(true);
    expect(localCeCampaign({...ce,runtimeId:'chupathingyCe'},campaign)).toBe(true);
    expect(localCeCampaign(ce,{...campaign,runtimeId:'mccSteam'})).toBe(true);
    expect(localCeCampaign({...ce,builder:'invader-mcc',runtimeId:'mccSteam'},campaign)).toBe(false);
    expect(localCeCampaign({...ce,openSauce:true},campaign)).toBe(false);
    expect(localCeCampaign(ce,null)).toBe(false);
    expect(localCeCampaign(ce,{...campaign,native:{} as NonNullable<Parameters<typeof localCeCampaign>[1]>['native']})).toBe(false);
    for(const gameMode of ['teamSlayer','firefight','zombie'] as const)
      expect(localCeCampaign(ce,{...campaign,gameMode})).toBe(false);
  });
  it('keeps map defaults independent and blocks deleted, duplicate or unsupported selections', () => {
    expect(localGameTypeIssue(undefined, '')).toBe('');
    expect(localGameTypeIssue(plan, oddball.id)).toBe('');
    expect(localGameTypeIssue(plan, 'deleted')).toMatch(/missing/);
    expect(localGameTypeIssue({ ...plan, gameTypes: [oddball, oddball] }, oddball.id)).toMatch(/duplicated/);
    expect(localGameTypeIssue({ ...plan, runtime: 'mcc' }, oddball.id)).toMatch(/Custom Edition/);
    expect(localGameTypeIssue({ ...plan, gameTypes: [{ ...oddball, scoreLimit: 0 }] }, oddball.id)).toMatch(/score goal/);
  });
});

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

describe('CE Workshop match options', () => {
  const loadout = { 'items.primary_weapon': 'pistol', 'items.secondary_weapon': 'none' };

  it('explains weapon replacement limits without changing valid saved rules', () => {
    for (const startingEquipment of ['snipers', 'rockets', 'custom'] as const) {
      const matchOptions: NonNullable<GameTypeDesign['matchOptions']> = { 'items.weapon_set': 'shotguns' };
      if (startingEquipment === 'custom') Object.assign(matchOptions, loadout);
      const game = { ...oddball, startingEquipment, matchOptions };
      const before = structuredClone(game);
      expect(equipmentAdvice(game).weaponSet).toContain('Map default');
      expect(equipmentAdvice(game).loadout).toContain('skips');
      expect(game).toEqual(before);
      expect(forerunnerGameType(game)).toMatchObject({ text: expect.stringContaining('weapon_set = "shotguns"') });
    }
    expect(equipmentAdvice({ ...oddball, matchOptions: { 'items.weapon_set': 'shotguns' } })).toEqual({});
  });

  it('distinguishes duplicate weapons from random and empty slots', () => {
    const pair = (weapon: string): GameTypeDesign => ({ ...oddball, startingEquipment: 'custom',
      matchOptions: { 'items.primary_weapon': weapon, 'items.secondary_weapon': weapon } });
    expect(equipmentAdvice(pair('pistol')).loadout).toContain('one copy');
    expect(equipmentAdvice(pair('random')).loadout).not.toContain('one copy');
    expect(equipmentAdvice(pair('none')).loadout).toBeUndefined();
    expect(matchOptionsIssue(pair('pistol'), true)).toBe('');
  });

  it('explains grenade precedence only when the two rules conflict', () => {
    const game = { ...oddball, matchOptions: { 'items.weapon_set': 'no_grenades', 'items.infinite_grenades': true } };
    expect(equipmentAdvice(game).grenades).toContain('priority');
    expect(matchOptionsIssue(game, true)).toBe('');
    expect(equipmentAdvice({ ...game, matchOptions: { ...game.matchOptions, 'items.infinite_grenades': false } })).toEqual({});
  });

  it('keeps old custom drafts editable but requires a complete weapon pair to play', () => {
    const draft = { ...oddball, startingEquipment: 'custom' as const };
    const studio = emptyCreatorStudio();
    studio.server.gameTypes = [draft];
    expect(validateCreatorStudio(studio)).toEqual([]);
    expect(forerunnerGameType(draft)).toHaveProperty('error');
    studio.server.gameTypes = [{ ...draft, matchOptions: { 'items.primary_weapon': 'pistol' } }];
    expect(validateCreatorStudio(studio).join(' ')).toContain('secondary');
    expect(forerunnerGameType({ ...oddball, matchOptions: loadout })).toHaveProperty('error');
    expect(forerunnerGameType({ ...draft, matchOptions: loadout })).toMatchObject({
      text: expect.stringContaining('[items]\nloadout = "custom"\nprimary_weapon = "pistol"\nsecondary_weapon = "none"\n'),
    });
  });

  it('uses schema order, retaining explicit false and zero and merging each section once', () => {
    const matchOptions = {
      'oddball.random_start': false, 'vehicles.blue': 'ghost', 'indicators.players_on_radar': 'friends',
      'team_play.auto_balance': false, 'players.health': 150, 'players.lives': 0,
    };
    const game = { ...oddball, baseVariant: 'juggernaut' as const, teamPlay: true, matchOptions };
    const result = forerunnerGameType(game);
    if ('error' in result) throw new Error(result.error);
    expect(result.text.match(/^\[\w+\]$/gm)).toEqual(['[players]', '[team_play]', '[items]', '[indicators]', '[vehicles]', '[oddball]']);
    expect(result.text).toContain('respawn_time = 5\nlives = 0\nhealth = 150');
    expect(result.text).toContain('friendly_fire = "off"\nauto_balance = false');
    expect(result.text).toContain('[oddball]\nball_type = "juggernaut"\nrandom_start = false');
    expect(forerunnerGameType({ ...game, baseVariant: 'assault', matchOptions: { 'ctf.single_flag_time': 60 } }))
      .toMatchObject({ text: expect.stringMatching(/\[ctf\]\nassault = true\nsingle_flag_time = 60\n$/) });
  });

  it('inherits enemy vehicle entry unless explicitly turned on or off in Vehicles', () => {
    const key = 'vehicles.enemy_vehicle_entry';
    expect(forerunnerGameType(oddball)).toMatchObject({ text: expect.not.stringContaining('enemy_vehicle_entry') });
    for (const enabled of [true, false]) {
      const matchOptions = { 'vehicles.respawn_time': 15, [key]: enabled };
      const game = { ...oddball, matchOptions };
      expect(eligibleMatchOptions(game)).toEqual(matchOptions);
      expect(forerunnerGameType(game)).toMatchObject({
        text: expect.stringContaining('[vehicles]\nrespawn_time = 15\nenemy_vehicle_entry = ' + enabled + '\n'),
      });
    }
  });

  it('blocks unsafe keys, incorrect types and stale options on both save and launch', () => {
    const studio = emptyCreatorStudio();
    for (const matchOptions of [
      { 'players.health': 24 }, { 'players.health': 401 }, { 'players.health': 99.5 },
      { 'vehicles.enemy_vehicle_entry': 'false' }, { 'vehicles.enemy_vehicle_entry': 1 }, { 'custom_mode.enemy_vehicle_entry': true },
      { 'players.shields': 'false' }, { 'players.lives': '0' }, { 'items.weapon_set': 'normal"\nteams = true' },
      { 'teams': true }, { 'players.respawn_time': 12 }, { 'vehicles.blue': 'ghost' }, { 'ctf.single_flag_time': 1 },
      { 'constructor': 'x' }, JSON.parse('{"__proto__":true}'), null, [],
    ]) {
      const game = { ...oddball, matchOptions };
      studio.server.gameTypes = [game];
      expect(validateCreatorStudio(studio).length).toBeGreaterThan(0);
      expect(forerunnerGameType(game)).toHaveProperty('error');
    }
  });

  it('prunes only inapplicable overrides on explicit mode and team edits', () => {
    const game = { ...oddball, matchOptions: {
      'players.shields': false, 'vehicles.blue': 'ghost', 'oddball.balls': 3, ...loadout,
    } };
    expect(eligibleMatchOptions(game)).toEqual({ 'players.shields': false, 'oddball.balls': 3 });
    expect(eligibleMatchOptions({ ...game, baseVariant: 'juggernaut' })).toEqual({ 'players.shields': false });
    expect(eligibleMatchOptions({ ...game, specialRules: 'infectionConcept' })).toEqual({});
    expect(game.matchOptions['vehicles.blue']).toBe('ghost');
  });

  it('accepts each eligible override in every classic family within the native file limit', () => {
    const covered = new Set<string>();
    for (const baseVariant of ['slayer', 'ctf', 'assault', 'king', 'oddball', 'juggernaut', 'race'] as const) {
      const game: GameTypeDesign = { ...oddball, baseVariant, startingEquipment: 'custom', teamPlay: true };
      const matchOptions: NonNullable<GameTypeDesign['matchOptions']> = {};
      for (const option of CE_MATCH_OPTIONS.filter(item => optionEligible(game, item))) {
        covered.add(option.key);
        matchOptions[option.key] = option.kind === 'integer' ? option.max! :
          option.kind === 'choice' ? option.choices![0] : true;
      }
      expect(matchOptionsIssue({ ...game, matchOptions }, true)).toBe('');
      const result = forerunnerGameType({ ...game, matchOptions });
      if ('error' in result) throw new Error(result.error);
      expect(new TextEncoder().encode(result.text).length).toBeLessThan(4096);
    }
    expect(covered.size).toBe(CE_MATCH_OPTIONS.length);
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
