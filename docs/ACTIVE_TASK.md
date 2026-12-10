# Active engineering checkpoint

Task: Center the Level Editor window title and condense the editor toolbars.
Status: accepted
Starting revision: fa45facb on local master.
Latest verified revision: b288af80 / Windows 93e28d5fef0dcbb09b417399c8c1ba20141602f6d00431b445b279272e2c1b07 installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

The Level Editor title is centered in the 32 px window header. Keep map tabs, overflow, window actions and drag space reachable. Use one populated source viewport toolbar for map and editing controls, with 5 px spacing and responsive wrapping. Preserve native and QuickForge actions.

## Capability classification

The existing window and viewport controls are implemented. Move the Level Editor label and share the workspace context controls with the active editor toolbar.

## Verified milestones

- TypeScript and nine focused browser checks passed. The 32 px header centered the Level Editor title from 800 to 1920 px and retained the active tab, overflow, drag space and window actions. The packaged Xbox Rat Race viewport toolbar measured 35 px at desktop width and 64 px at 800 px with the Inspector closed. With all three drawers open at 800 px, the toolbar wrapped to 139.5 px without horizontal clipping. Editing target, BSP Connections, new map and return passed. Original map SHA-256 matched.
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

Inspected the desktop and 800 px Windows screenshots and verified the installed executable and update launcher. Exact receipt is in Latest/startup.json.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
