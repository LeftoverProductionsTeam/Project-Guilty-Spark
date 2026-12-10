# Active engineering checkpoint

Task: Detach a workspace drawer while dragging it across the window edge.
Status: automated acceptance incomplete
Starting revision: 06bc423e on local master.
Latest verified revision: 7a3f6b74 / Windows 40a2cfc installed.
Next action: Verify the Outliner opens and moves between Windows displays before release, then check return and retained context.

## Acceptance

Dragging within the workspace preserves floating and docking. Crossing the tear-off edge begins the existing native handoff while the pointer is held. The new window follows through a monitor boundary, and returning it retains the drawer layout and query.

## Verified milestones

- Native detachable drawers and their document handoff were already implemented and verified. Continued native dragging after tear-off needs completion.
- The focused browser case passed detachment before mouse-up and retained the interior dock and cancel behavior. The older overlay test still named the previous standalone Tag Editor and now targets Inspector.
- The nonblocking startup release was accepted at 06bc423e.

## Changed work

- src-tauri/src/workspace_windows.rs
- src/App.tsx
- src/components/LevelInspector.tsx
- src/components/WorkspacePanels.tsx
- src/components/World.tsx
- src/detachedPanels.ts
- src/workspacePanels.css
- tests/ui/native-contract.spec.ts
- scripts/release/smoke-windows.mjs
- docs/ACTIVE_TASK.md

## Failures and blockers

Continuous Windows native mouse acceptance pending.

## Operations and safe checkpoint

Use focused browser checks and the native Windows test against Sidewinder. Verify map hash, native mouse drag across configured displays and the ordinary Return control.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
