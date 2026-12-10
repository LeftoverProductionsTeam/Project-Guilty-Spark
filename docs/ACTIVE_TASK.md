# Active engineering checkpoint

Task: Make the World Outliner snap to its left dock and restore it from the left rail.
Status: automated acceptance incomplete
Starting revision: b18dc3b4 on local master.
Latest verified revision: b18dc3b4 / Windows 68f87268 installed. Native acceptance is in Latest/startup.json.
Next action: Verify first open, drag back, left rail restore, saved placement and native detachment behavior. Promote only the verified Windows build.

## Acceptance

The Level Editor World Outliner starts docked on the left in a fresh layout. Drag its left edge near the workspace edge to snap it back in. Clicking the left-side button puts an off-dock Outliner back on the left. Use the same button to hide and show an already docked Outliner. Preserve explicit saved positions when restoring layouts or opening through the Tools menu.

## Capability classification

Floating, docking, window detachment and persistent layouts already exist. This work completes the World Outliner's home-dock behavior using those controls.

## Verified milestones

- At b18dc3b4, seven focus tests and Windows Blood Gulch verified the new selected-object status bar, narrow and fullscreen control reachability, the Asset Library shortcut, contextual tag Undo/Redo and Save/reopen. Latest contains that verified Windows build. Prior first-run and Inspector evidence remains in the native receipt.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/WorkspacePanels.tsx
- src/workspaceLayout.test.ts
- src/workspaceLayout.ts
- tests/ui/helpers/navigation.ts
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Reuse the bounded incremental Windows output and the existing populated-map acceptance. Preserve the original map and verified Latest.

## Deferred requests

Follow the existing product ledger for remaining material and Asset Editor entrypoints and runtime capabilities.
