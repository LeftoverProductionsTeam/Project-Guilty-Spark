# Active engineering checkpoint

Task: Simplify the World Outliner in both docked and detached views.
Status: automated acceptance incomplete
Starting revision: 59be3222 on local master.
Latest verified revision: 59be3222 / Windows 0bd926cb installed.
Next action: Verify the slim Outliner and the relocated Forge and map tools. Promote after the Windows check.

## Acceptance

The source-map Outliner keeps its hierarchy, dedicated search, object selection and contextual Properties. Group selection help is available on the category headers. Forge layout tools remain accessible from the Level Editor toolbar in the Inspector. Map report and OBJ exports are in the Scene tab. Retain the 5 px layout, native detachment and existing shortcuts.

## Capability classification

The Outliner, Forge layouts, map reports and OBJ exports are implemented. This work gives the existing controls a clearer placement and removes repeated instructions and search.

## Verified milestones

- At 59be3222, three focused browser checks and the native Blood Gulch gate passed. The BSP pivot has move axes without a decorative sphere. Edge movement and Undo, vertex handles, construction route edits and the original map hash passed. The build is installed in Latest. Earlier Outliner docking and Tools menu verification is retained in the receipt.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/ForgeSidecarPanel.tsx
- src/components/LevelInspector.tsx
- src/components/WorkspacePanels.tsx
- src/components/World.tsx
- src/viewport.css
- src/workbenchCompact.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Reuse the bounded Windows build output and the existing Forge and inspector tests. Preserve original maps and the currently verified release.

## Deferred requests

Follow the existing product ledger for remaining integrations.
