# Active engineering checkpoint

Task: Condense the visible Level Editor and Runtime & Tools to five pixel spacing.
Status: automated acceptance incomplete
Starting revision: 17ab1cfe on local master.
Latest verified revision: ca07403f / Windows 2797424e. Latest includes caret groups, Shift-click, Details, edge tabs, compact Asset Library and verified Warthog drag.
Next action: Inspect the compact layout in a real Windows build on CE Blood Gulch, check viewport and drawer access, then promote on success.

## Acceptance

Tighten the editor context row, viewport toolbar and overlays, drawers, Outliner, Asset Library, Tag Editor, QuickForge build tools, and Runtime & Tools shelf. Use a five pixel gutter, keep controls readable and usable, and wrap the toolbars when width is limited.

## Verified milestones

- Six focused browser checks passed. Verified five pixel gutters on six visible surfaces, compact Runtime & Tools, control fit at 1500, 980 and 800 px, working QuickForge BSP selection, Outliner and tag selection, compact asset previews and pointer drag cancellation.
- ca07403f passed matched real desktop checks for the previous UI, including Warthog drag, Undo/Redo, Save/reopen and original cache hash. Previous evidence is retained in the committed checkpoint at 17ab1cfe.

## Changed work

- src/workbenchCompact.css: Level Editor five pixel density, condensed Runtime & Tools and scoped QuickForge overflow handling.
- tests/ui/native-contract.spec.ts: responsive five pixel layout regression.
- scripts/release/smoke-windows.mjs: native compact layout measurement and visual inspection capture.
- docs/ACTIVE_TASK.md: this compact checkpoint.

## Failures and blockers

The first browser run revealed overlap between the QuickForge build panel and the BSP source list at a short viewport. Constrained Workshop scrolling resolved the overlap and all six checks then passed. Native verification is pending.

## Operations and safe checkpoint

Use one owned desktop build and one native UI check. Preserve originals, saved layouts and Latest until verified. Local commits only.

## Deferred requests

Whole-map and grouped transformations are a separate task. Established native import rules and previous gameplay acceptance are unchanged.
