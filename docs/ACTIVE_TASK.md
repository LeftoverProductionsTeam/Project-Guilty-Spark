# Active engineering checkpoint

Task: Detach a workspace drawer while dragging it across the window edge.
Status: accepted
Starting revision: 06bc423e on local master.
Latest verified revision: c280a309 / Windows d2397b8ee182a7b660f254ec4d63d8b809cd3307207ecee8cc6c4826cafe7def installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

Dragging within the workspace preserves floating and docking. Crossing the tear-off edge begins the existing native handoff while the pointer is held. The new window follows through a monitor boundary, and returning it retains the drawer layout and query.

## Verified milestones

- TypeScript and two focused browser checks passed. In the packaged Windows test, the Outliner detached with the mouse button held and moved from monitor (0, 0) to monitor (1317, -1084) during the same gesture. Sidewinder’s Vehicles filter and left docking were verified after Return. Original map SHA-256 matched.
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

Windows held-drag and return acceptance passed. Other desktop platforms were outside this verification.

## Operations and safe checkpoint

Latest/startup.json records the native held-drag, second-monitor position and verified build. The local update launcher hash matched.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
