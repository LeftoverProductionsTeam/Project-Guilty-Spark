# Active engineering checkpoint

Task: Preserve Forge layout placements through viewport copy and paste.
Status: accepted
Starting revision: Spark ceb9bf0d and Forerunner 6ac44367fd.
Latest verified revision: Four focused browser workflows, 28 unit tests, TypeScript and the production frontend build passed.
Next action: Load a two-placement HMV authored through viewport paste on an owned exact base map. Use one approved Forerunner desktop session with a LAN guest to connect the separate launch, game readback, Undo/Redo and saved-layout return receipts.

## Acceptance

Copy an existing Forge HMV placement in the viewport and paste in the same project. The new placement keeps its native settings, receives a new record identity, supports Undo/Redo, and survives Save/reopen and HMV export.

## Verified milestones

- The regression reproduced a visible clone missing from HMV before the fix. The browser test reopens the saved project and reads back two exported records with distinct positions and matching native tag, rotation, team and Fixed physics. Pasting after layout removal reports the missing layout and creates no orphan scene object.
- Existing HMV authoring, imported-model clipboard transfer into a third map and Campaign Live Link passed their focused browser regressions. Forerunner TEST_EVIDENCE retains real private LAN movement/Undo/Redo and byte-identical saved HMV handoff separately from reviewed desktop launch and stop.

## Changed work

- World.tsx and sceneClipboard.ts use the existing HMV duplicate writer for same-project paste. The clipboard retains its version and records whether its source was an HMV placement.
- native-contract.spec.ts, ACTIVE_TASK.md and MASTER_FEATURE_LEDGER.md record the regression and exact evidence.

## Failures and blockers

- The exported two-placement browser fixture was decoded in Spark. Loading an actual newly authored copy in Forerunner remains open. Gameplay tag/material edits and physical two-computer SparkLink collaboration remain separate requirements.

## Operations and safe checkpoint

Focused browser, unit and frontend build output was disposable. Original maps, Forge format, native pipeline and releases were preserved.

## Deferred requests

The campaign opening and first objective still need a playable Forerunner cache. The third-map clipboard transfer still needs native compilation and game load. Existing MegaWorld crossing gates remain in the seam report.
