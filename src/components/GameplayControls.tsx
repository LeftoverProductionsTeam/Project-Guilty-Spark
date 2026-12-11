import { useState } from 'react';
import { call, native } from '../api';
import { DEFAULT_GAMEPLAY_CONTROLS, GAMEPLAY_KEYS, type GameplayControls as Controls } from '../gameplay';
import type { Project } from '../types';
import { Notice, NumberField } from './ui';
import NativeSprintControls from './NativeSprintControls';
import NativeCameraControls from './NativeCameraControls';
interface Inventory {
  readOnly: boolean;
  inputHooksReady: boolean;
  weapons: { slot: number; tagPath: string; equipped: boolean }[];
  detail: string;
}
export default function GameplayControls({
  project,
  edit,
  onEditor,
}: {
  project: Project | null;
  edit: (project: Project, description: string) => void;
  onEditor: () => void;
}) {
  const [inventory, setInventory] = useState<Inventory | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const config = project?.gameplayControls ?? DEFAULT_GAMEPLAY_CONTROLS;
  function update<K extends keyof Controls>(key: K, value: Controls[K]) {
    if (project)
      edit(
        { ...project, gameplayControls: { ...config, [key]: value } },
        'Change map gameplay control preset',
      );
  }
  return (
    <section className="analysis-card gameplay-controls" aria-label="Gameplay control presets">
      <h2>Gameplay controls</h2>
      <NativeSprintControls/>
      <NativeCameraControls/>
      <Notice tone="info">
        Sprint presets are saved with each map. The native sprint controller changes the connected player's movement speed. Sprint animation acceptance is still pending.
      </Notice>
      {project ? (
        <>
          <fieldset>
            <legend>Sprint preset</legend>
            <label>
              <input
                type="checkbox"
                checked={config.sprint}
                onChange={(e) => update('sprint', e.target.checked)}
              />
              Request sprint support
            </label>
            <label>
              Sprint hotkey
              <select
                aria-label="Sprint hotkey"
                value={config.sprintKey}
                onChange={(e) => update('sprintKey', e.target.value)}
              >
                {GAMEPLAY_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label="Sprint speed multiplier"
              value={config.sprintMultiplier}
              min={1.05}
              max={2}
              step={0.05}
              onCommit={(value) => update('sprintMultiplier', Math.max(1.05, Math.min(2, value)))}
            />
            <p>Hold to sprint. The control contract stops sprint on firing or reloading.</p>
          </fieldset>
          <p>Forerunner supports native weapon pickup and switching. Free dual wield and player sword lunge await runtime support.</p>
        </>
      ) : (
        <p>Open a map to keep its own gameplay control preset.</p>
      )}
      <div className="analysis-actions">
        <button onClick={onEditor}>Open live connection</button>
        <button
          disabled={!native || busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              setInventory(await call<Inventory>('live_mcc_gameplay_inventory'));
            } catch (e) {
              setInventory(null);
              setError(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Reading player inventory…' : 'Inspect connected inventory'}
        </button>
      </div>
      {inventory && (
        <div role="status">
          <p>{inventory.detail}</p>
          <ul>
            {inventory.weapons.map((weapon) => (
              <li key={weapon.slot}>
                Slot {weapon.slot + 1}: {weapon.tagPath}
                {weapon.equipped ? ' · equipped' : ' · stowed'}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
