# Active engineering checkpoint

Task: Move the Level Editor selected-object controls into the viewport status bar.
Status: automated acceptance incomplete
Starting revision: 25f7d9e0 on local master.
Latest verified revision: bfd66ce9 / Windows 9c8b8a96 installed.
Next action: Run the focused UI checks and the Windows Inspector gate on Blood Gulch, then promote the verified build.

## Acceptance

The selected object name, Object tags, Transform and Deselect object appear below the viewport with the status controls. Keep the Asset Library shortcut reachable at narrow widths and while editing fullscreen. Retain 5 px spacing, native selection identities and the existing Inspector and BSP actions.

## Capability classification

The ordinary object actions already work. This change puts those existing actions and the existing Asset Library shortcut in the same viewport status bar.

## Verified milestones

- Prior first-run guides passed Windows and narrow-to-ultrawide browser checks at bfd66ce9. The combined Inspector passed its native Blood Gulch edit, Undo/Redo and Save/reopen at 1926e97b. Previous native evidence is retained in Latest/startup.json and checkpoint 25f7d9e0.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/QuickForge.tsx
- src/components/WorkspacePanels.tsx
- src/components/World.tsx
- src/viewport.css
- src/viewportAssets.css
- src/workbenchCompact.css
- src/workspacePanels.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Use a single owned Windows build and the focused Inspector acceptance on an isolated project. Preserve the original map hash and the installed executable until acceptance passes.

## Deferred requests

Follow the existing product ledger for remaining material and Asset Editor entrypoints and runtime capabilities.
