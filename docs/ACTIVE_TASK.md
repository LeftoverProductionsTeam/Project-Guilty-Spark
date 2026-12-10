# Active engineering checkpoint

Task: Apply five pixel spacing to the Level Editor Details inspector and related drawer controls.
Status: automated acceptance incomplete
Starting revision: cc293b03 on local master.
Latest verified revision: cc293b03 / Windows 2a3e9b09. Native Blood Gulch confirmed name-only Asset Library captions, the compact Outliner, and a 29 px Runtime & Tools shelf with 26 px controls across four workspaces.
Next action: Verify the selected vehicle Details pane in a Windows candidate on CE Blood Gulch, inspect the capture and promote Latest.

## Acceptance

Use five pixels between the visible sections, transform rows and controls, warnings and actions. Keep the object name, placement identity, transform fields and shared tag controls in reach. Apply the same gutters to QuickForge Details and related Tag Editor controls.

## Verified milestones

- Name-only captions, Outliner and shared runtime sizing passed Windows and were promoted before this iteration.
- TypeScript passed. The revised compiled-map Details regression measured five pixel rows, checked a field edit and Undo, and confirmed access from the Outliner.

## Changed work

- src/workbenchCompact.css: applies the Level Editor gutter to Details rows, transform controls, notices, actions and QuickForge and Tag Editor controls.
- tests/ui/native-contract.spec.ts: extends Details checks for compiled-map and QuickForge selections.
- scripts/release/smoke-windows.mjs: records Details geometry and captures the selected-object drawer.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

Native verification of the new Details spacing is pending.

## Operations and safe checkpoint

Use an owned desktop candidate and preserve the original map and Latest helper. Local commits only.

## Deferred requests

Whole-map and grouped transformations remain a separate task.
