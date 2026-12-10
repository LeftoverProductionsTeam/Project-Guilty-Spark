# Active engineering checkpoint

Task: Polish the Outliner tree and match Runtime & Tools sizing across workspaces.
Status: automated acceptance incomplete
Starting revision: 57575dd6 on local master.
Latest verified revision: 57575dd6 / Windows 5a4428c9. Native CE Blood Gulch acceptance confirmed 186 placements, persisted drawer layout and a single 45 px Runtime & Tools row.
Next action: Verify the shared shelf sizing in a packaged Windows candidate, then promote Latest.

## Acceptance

Use a compact caret tree with consistent indentation and a slim selected BSP row. Match Runtime & Tools control height across workspaces and fullscreen, with one row at desktop width and wrapping for smaller windows.

## Verified milestones

- The 4365a736 preflight passed unmocked Blood Gulch with 186 placements and 28 vehicles. The selected terrain row was 24 px high and indented 15 px. The Runtime & Tools shelf was 29 px high with 3 px beyond the controls. Visual inspection confirmed the tree refinements.
- The new browser sizing check confirmed 26 px controls and a 29 px shelf in Level Editor, Tag Editor, Map Library, Settings & Tools and fullscreen. TypeScript passed.

## Changed work

- src/components/OutlinerGroup.tsx and src/workspacePanels.css: group child rows for consistent indentation and remove fullscreen-specific footer sizing.
- src/workbenchCompact.css: compact caret tree and shared selection styling.
- src/runtimeWorkbench.css: shared footer and inline button sizing across workspaces.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused Outliner and shelf measurements.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

The first geometry check revealed a globally sized Details button. Unified the control height. The Level Editor-only build passed but was superseded before promotion when the user requested matching sizes across workspaces. Its owned build output was disposed.

## Operations and safe checkpoint

Use one owned candidate build for the shared change and preserve the source map and Latest helper. Local commits only.

## Deferred requests

Whole-map and grouped transformations remain a separate task.
