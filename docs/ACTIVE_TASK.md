# Active engineering checkpoint

Task: Apply five pixel spacing to the Level Editor Details inspector and related drawer controls.
Status: accepted
Starting revision: cc293b03 on local master.
Latest verified revision: 96f28634 / Windows 4be03d33. Installed in Latest. The startup receipt records the accepted native measurements.
Next action: Continue the separate whole-map and grouped transformations task.

## Acceptance

Use five pixels between the visible sections, transform rows and controls, warnings and actions. Keep the object name, placement identity, transform fields and shared tag controls in reach. Apply the same gutters to QuickForge Details and related Tag Editor controls.

## Verified milestones

- Name-only captions, Outliner and shared runtime sizing passed Windows and were promoted before this iteration.
- TypeScript and seven focused UI tests passed. Checked 5 px Details spacing, compiled-map and QuickForge selection, a field edit and Undo, drawer persistence, asset placement and preview sizing, and runtime tool sizing.
- Windows acceptance on CE Blood Gulch measured five consecutive 5 px gaps in the selected Warthog’s Details, 5 px transform and warning spacing, and a 29 px Runtime & Tools shelf with 26 px controls across four workspaces. Visually inspected the selected-vehicle capture. Native edit/Undo, shared tag access, Outliner selection and persisted layout passed; original cache hash matched.

## Changed work

- src/workbenchCompact.css: applies the Level Editor gutter to Details rows, transform controls, notices, actions and QuickForge and Tag Editor controls.
- tests/ui/native-contract.spec.ts: extends Details checks for compiled-map and QuickForge selections.
- scripts/release/smoke-windows.mjs: records Details geometry and captures the selected-object drawer.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

No remaining blocker for this change. The earlier accepted runtime and asset-card checkpoints are retained in Git.

## Operations and safe checkpoint

Promoted the verified executable to Latest and verified that the original map and Latest helper were preserved. Owned build output was disposed. Local commits only.

## Deferred requests

Whole-map and grouped transformations remain a separate task.
