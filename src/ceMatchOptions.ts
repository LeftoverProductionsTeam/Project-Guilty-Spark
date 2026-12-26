import fields from './ceMatchOptions.json' with { type: 'json' };
import type { GameTypeDesign } from './creatorStudio';

export interface CeMatchOption {
  key: string;
  label: string;
  kind: 'boolean' | 'integer' | 'choice';
  min?: number;
  max?: number;
  choices?: string[];
  modes?: string[];
  teamsOnly?: boolean;
  customOnly?: boolean;
  help?: string;
}

export const CE_MATCH_OPTIONS: readonly CeMatchOption[] = fields as CeMatchOption[];
const byKey = new Map(CE_MATCH_OPTIONS.map(option => [option.key, option]));
const weapons = ['items.primary_weapon', 'items.secondary_weapon'];

/** Forerunner game_engine_remap_weapon, game_engine_give_loadout and postspawn grenade rules. */
export function equipmentAdvice(game: GameTypeDesign) {
  const advice: { loadout?: string; weaponSet?: string; grenades?: string } = {};
  if (game.specialRules !== 'standard') return advice;
  const options = game.matchOptions;
  const set = options?.['items.weapon_set'];
  if (game.startingEquipment !== 'mapDefault') {
    const first = options?.['items.primary_weapon'];
    const second = options?.['items.secondary_weapon'];
    if (game.startingEquipment !== 'custom' || (first && second && (first !== 'none' || second !== 'none'))) {
      const duplicate = first && first === second && first !== 'random';
      advice.loadout = duplicate
        ? 'Both slots use the same weapon. Players get one copy if the map includes it.'
        : 'Forerunner skips starting weapons the map does not include.';
    }
    if (set && set !== 'normal' && set !== 'no_grenades') {
      advice.weaponSet = 'This loadout keeps the map’s original weapon pickups. Choose Map default under Equipment intent to apply weapon replacements.';
    }
  }
  if (set === 'no_grenades' && options?.['items.infinite_grenades'] === true) {
    advice.grenades = 'Unlimited grenades takes priority over No grenades. Turn it off to spawn without grenades.';
  }
  return advice;
}

export function optionEligible(game: GameTypeDesign, option: CeMatchOption): boolean {
  if (game.specialRules !== 'standard') return false;
  if (option.teamsOnly && !game.teamPlay) return false;
  if (option.customOnly && game.startingEquipment !== 'custom') return false;
  if (option.modes && !option.modes.includes(game.baseVariant)) return false;
  return true;
}

/** Only prune during an explicit editor change. Imported and saved designs must pass validation as-is. */
export function eligibleMatchOptions(game: GameTypeDesign): NonNullable<GameTypeDesign['matchOptions']> {
  return Object.fromEntries(Object.entries(game.matchOptions ?? {}).filter(([key]) => {
    const option = byKey.get(key);
    return option && optionEligible(game, option);
  }));
}

export function matchOptionsIssue(game: GameTypeDesign, launch = false): string {
  const options = game.matchOptions === undefined ? {} : game.matchOptions;
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(options))) {
    return 'Choose match options from the Workshop.';
  }
  const entries = Object.entries(options);
  for (const [key, value] of entries) {
    const option = byKey.get(key);
    if (!option) return 'Remove the unrecognized match option from this design.';
    if (!optionEligible(game, option)) return `Remove ${option.label} or choose compatible game rules.`;
    if (option.kind === 'boolean' && typeof value !== 'boolean') return `Turn ${option.label} on or off.`;
    if (option.kind === 'choice' && (typeof value !== 'string' || !option.choices?.includes(value))) {
      return `Choose a supported value for ${option.label}.`;
    }
    if (option.kind === 'integer' && (typeof value !== 'number' || !Number.isInteger(value) ||
        option.min === undefined || option.max === undefined || value < option.min || value > option.max)) {
      return `Set ${option.label} to a whole number from ${option.min} to ${option.max}.`;
    }
  }
  // A legacy custom loadout without a weapon selection is still an editable draft.
  if (game.startingEquipment === 'custom' && (launch || entries.length) &&
      !weapons.every(key => Object.hasOwn(options, key))) {
    return 'Choose both primary and secondary weapons for custom equipment.';
  }
  return '';
}
