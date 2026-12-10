# Active engineering checkpoint

Task: Accept the compact World Outliner, Details, and Asset Library as one editor workflow.
Status: automated acceptance incomplete
Starting revision: 40f2a0c8 on local master.
Latest verified revision: 96f28634 / Windows 4be03d33.
Next action: Verify the range-selection correction and contextual tag editing in a Windows build on CE Blood Gulch, then proceed to native whole-map and group relocation.

## Acceptance

Verify Warthog drag and drop, Undo/Redo and Save/reopen, folder expansion, contiguous Shift-click range and category selection, viewport synchronization, contextual tag editing and the existing compact layout.

## Verified milestones

- The installed Windows build passed the combined existing Outliner, Details and Asset Library smoke on CE Blood Gulch. Warthog drag completed in 35.576 seconds, added one placement (186 to 187), survived Undo/Redo and save/reopen, and left the source cache hash unchanged.
- Source and browser checks identified Shift-click toggling only the target row. Reused the existing selection handlers with an inclusive range within visible category rows. Five focused browser checks passed.

## Changed work

- src/components/OutlinerGroup.tsx, src/components/World.tsx and src/components/QuickForge.tsx: range selection with the existing group flows.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: browser and native acceptance for the range and native tag control.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The range had no interaction in the previously installed UI. The corrected packaged candidate remains to be checked.

## Operations and safe checkpoint

Preserve the installed compact UI, source maps, and existing validators. Local commits only.

## Deferred requests

After integrated acceptance, use existing BSP relocation and assembly for native whole-map relocation and verify supported group transforms.
