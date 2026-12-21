export interface SharedMapChoice {
  id: string;
  name: string;
  sha256: string;
  version: number;
  campaign: boolean;
  archived: boolean;
  destinations?: string[];
}

// Preserve manually chosen versions and chapter order. Follow both paths of
// enabled mission rules once, even when two missions link back to each other.
export function campaignLinks(selected: SharedMapChoice[], choices: SharedMapChoice[]) {
  const included = new Map(selected.map(m => [m.name.toLowerCase(), m]));
  const additions: SharedMapChoice[] = [];
  const issues = new Set<string>();
  for (const map of included.values()) {
    for (const level of map.destinations ?? []) {
      const name = level.toLowerCase();
      if (included.has(name)) continue;
      const matches = choices.filter(m => m.campaign && m.version === map.version && m.name.toLowerCase() === name);
      if (matches.length !== 1) {
        issues.add(matches.length ? 'Choose one version of '+name+'.map.' : 'Build or import '+name+'.map for the same edition as '+map.name+'.');
        continue;
      }
      included.set(name, matches[0]);
      additions.push(matches[0]);
    }
  }
  return {additions, issues:[...issues]};
}

export function sharedInstallOrder(first: SharedMapChoice, others: SharedMapChoice[]) {
  const maps = [...others, first];
  if (others.length && maps.some(m => !m.campaign || m.version !== first.version)) {
    throw Error('Install chapters from the same campaign edition together.');
  }
  const names = new Set<string>();
  for (const map of maps) {
    const name = map.name.toLowerCase();
    if (names.has(name)) throw Error('Two versions of '+name+'.map are selected. Choose one.');
    names.add(name);
  }
  // Launch only after all of the other chapters have been installed.
  return maps;
}

export async function installSharedSet(
  maps: SharedMapChoice[], launch: boolean,
  check: (map: SharedMapChoice) => Promise<void>,
  install: (map: SharedMapChoice, launch: boolean) => Promise<void>,
  progress: (message: string) => void,
  cancelled: () => boolean,
) {
  let installed = 0;
  for (const phase of ['Checking', 'Installing']) {
    for (const [index, map] of maps.entries()) {
      const remaining = installed ? ' '+installed+' of '+maps.length+' maps are ready. Retry to reuse identical files.' : '';
      if (cancelled()) throw Error('Stopped before '+map.name+'.map.'+remaining);
      progress(phase+' '+map.name+'.map · '+(index+1)+' of '+maps.length);
      try {
        if (phase === 'Checking') await check(map);
        else {
          await install(map, launch && index === maps.length-1);
          installed++;
        }
      } catch (reason) {
        throw Error(map.name+'.map — '+String(reason)+remaining);
      }
    }
  }
}
