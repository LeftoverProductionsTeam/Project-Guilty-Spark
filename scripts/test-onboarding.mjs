import assert from 'node:assert/strict';
import { STARTER_PATHS, WORKSPACE_TOOLTIPS } from '../src/firstRun.ts';

const destinations = {
  inspect: ['library', 'map-finder'],
  original: ['create-map'],
  restore: ['import', 'classic-guides'],
  multiplayer: ['host-game'],
};
const directActions = new Set(['import', 'create-map', 'classic-guides', 'host-game']);

assert.deepEqual(STARTER_PATHS.map(({ id }) => id), Object.keys(destinations));
for (const { id, title, description, actions } of STARTER_PATHS) {
  assert.ok(title.trim() && description.trim(), `Missing guidance for ${id}`);
  assert.deepEqual(actions.map(({ target }) => target), destinations[id]);
  for (const { label, target } of actions) {
    assert.ok(label.trim(), `Missing action label for ${target}`);
    assert.ok(directActions.has(target) || WORKSPACE_TOOLTIPS[target], `Missing workspace help for ${target}`);
  }
}
console.log(`PASS: ${STARTER_PATHS.length} onboarding goals link to their creator actions`);
