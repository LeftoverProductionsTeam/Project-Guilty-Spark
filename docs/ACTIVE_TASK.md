# Active engineering checkpoint

Task: Preserve timed dialogue and effect audio when a Machinima preview loops.
Status: accepted
Starting revision: Spark 38f4dfc8 and Forerunner fe1a3dfd61.
Latest verified revision: Five focused browser workflows, 26 unit tests, TypeScript and the production frontend build passed.
Next action: Connect and verify one owned native dialogue cue against a compiled campaign camera sequence in Forerunner, using the existing native mission sound import and HaloScript path.

## Acceptance

Enable Loop playback for an existing named camera take. After Undo/Redo and Save/reopen, start midway. Earlier dialogue and effects play at their own times after the first wrap. Cues outside the take stay unloaded. A camera recording retains its single pass from the first key.

## Verified milestones

- The regression reproduced repeated later effects and missing opening dialogue. The fixed browser test decodes two WAVs through the project sound path and verifies actual Web Audio starts in order after the saved take is reopened. Two clips inside the take are read. The earlier cue outside the selected range is never requested.
- The existing marker, dialogue, single-pass capture and Forerunner HREC import browser workflows passed. The retained native camera/flash and first-person restoration proof is MCC13 480df45e on Forerunner eb0f19f8. It remains separate from the editor’s timed voice and animation recording evidence.

## Changed work

- MachinimaRig.tsx passes the loop count from the existing viewport clock. MachinimaWorkspace.tsx preloads the selected take’s cues when looping. machinima.ts skips elapsed cues on the first pass and restores the full cue list when the next loop starts.
- machinima.test.ts and native-contract.spec.ts cover cue boundaries, Save/reopen, Undo/Redo and Web Audio playback. ACTIVE_TASK.md and MASTER_FEATURE_LEDGER.md record acceptance.

## Failures and blockers

- This fix applies to editor preview. Native timing for voice and biped animation cues, broader scripted character and vehicle performances, and live game capture remain open. No new native cache or Forerunner playback was needed to verify this editor clock.

## Operations and safe checkpoint

Output was disposable. Original audio, animations, maps, runtime code and releases were preserved.

## Deferred requests

Keep the prior native lighting tab-switch retest, Forge HMV handoff, three-map asset compile, full campaign opening and exact MegaWorld crossing gates in the existing ledger.
