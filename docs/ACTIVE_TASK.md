# Active engineering checkpoint

Task: Reuse an already imported level object in a third map.
Status: automated acceptance incomplete
Starting revision: Spark 0b021366 and Forerunner 6ac44367fd.
Latest verified revision: Six focused browser tests passed. The three-map test covers donor-closed copy and paste, edited transform, project-local undo and redo, and Save/reopen. TypeScript, 16 focused unit tests, and the production frontend build passed.
Next action: Compile the destination of a real three-map transfer and inspect the compiled placement and recursive dependencies. Record game loading separately.

## Acceptance

Import and place a model, edit its transform, close the original donor tab, and use Ctrl+C/Ctrl+V to place it in another preserved map. Verify the exact donor hash, new instance identity, history, Save/reopen and native map build and load.

## Verified milestones

- The new regression failed at paste before the fix. It now confirms the destination requests the original donor ID, hash and tag, saves a single native import receipt, preserves the edited transform plus the existing paste offset, and leaves the intermediate map intact.
- Prior real CE609-to-MCC13 scenery and Warthog compilation and readback remain documented in [creator workflows](CREATOR_WORKFLOWS_20261107.md).

## Changed work

- World.tsx and sceneClipboard.ts recover the placed model from its original donor reference. forge.ts and viewportAssets.ts use the placement identity without requiring preview metadata.
- nativeAssetImport.ts, nativeSoundPlacement.ts and NativeTagOperations.tsx pass the existing recursive importer only the source identity it consumes. native-contract.spec.ts exercises the three-map regression. This checkpoint and MASTER_FEATURE_LEDGER.md record acceptance.

## Failures and blockers

- The existing real native harness verifies two independent imports. It does not exercise this three-map clipboard path, which still needs its own native compile and game load. Preserved-map native compilation still requires visible, unit-scale additions.
- Four continuity checks passed. The unchanged policy-wording assertion in active-task.test.mjs fails on the starting revision.

## Operations and safe checkpoint

Browser and production web verification used disposable storage. Original maps and releases were untouched. No packaged app or native map was promoted.

## Deferred requests

Preserve existing shared-tag and terrain acceptance gates. Death Island bff59561 needs a new landing or local terrain reconstruction at the measured 27.0% stock edge. Ice Fields 36d29660 needs a playable regional guest for the occupied crossing. The exact-map evidence remains in the existing seam report.
