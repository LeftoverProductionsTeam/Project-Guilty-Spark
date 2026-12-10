# Active engineering checkpoint

Task: Center the Level Editor window title and condense the editor toolbars.
Status: automated acceptance incomplete
Starting revision: fa45facb on local master.
Latest verified revision: 67d3de66 / Windows f6f47e98 installed.
Next action: Verify narrow and wide window geometry, the unified viewport bar and the native map tools.

## Acceptance

The Level Editor title is centered in the 32 px window header. Keep map tabs, overflow, window actions and drag space reachable. Use one populated source viewport toolbar for map and editing controls, with 5 px spacing and responsive wrapping. Preserve native and QuickForge actions.

## Capability classification

The existing window and viewport controls are implemented. Move the Level Editor label and share the workspace context controls with the active editor toolbar.

## Verified milestones

- The viewport material distance fix was verified on stock Rat Race and installed at 67d3de66. See fa45facb.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- scripts/test-runtime-content-native.mjs
- src/App.tsx
- src/components/LevelEditorWorkspace.tsx
- src/components/QuickForge.tsx
- src/components/WorkspacePanels.tsx
- src/components/World.tsx
- src/styles.css
- src/workbenchCompact.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

No blockers identified.

## Operations and safe checkpoint

Use focused header and toolbar browser tests and one packaged Windows smoke on a preserved source map.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
