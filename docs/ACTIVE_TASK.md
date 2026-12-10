# Active engineering checkpoint

Task: Refine the compact World Outliner and match the Runtime & Tools shelf to its controls.
Status: automated acceptance incomplete
Starting revision: 57575dd6 on local master.
Latest verified revision: 57575dd6 / Windows 5a4428c9. Native CE Blood Gulch acceptance confirmed 186 placements, persisted drawer layout and a single 45 px Runtime & Tools row.
Next action: Build one Windows candidate, verify Outliner and shelf geometry on CE Blood Gulch, and promote Latest after checking the image.

## Acceptance

Use a consistent caret tree, visibly indent the children, and keep the selected BSP at folder row height. Keep Runtime & Tools on one row at desktop width with at most 3 px of vertical chrome beyond the buttons. Preserve existing editing and drawer interactions.

## Verified milestones

- The previous five pixel density change passed both the responsive browser and native desktop checks. Latest/startup.json records that desktop verification.
- The revised browser checks passed for terrain selection and collapse, placed instance selection, and the button-height shelf at desktop width and control fit from 1500 to 800 px. TypeScript passed.

## Changed work

- src/components/OutlinerGroup.tsx and src/workspacePanels.css: group child rows for shared indentation.
- src/workbenchCompact.css: slim caret tree, selected leaf and Runtime & Tools styling.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused checks for indentation, BSP selection and runtime shelf height.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

The first new browser checks exposed a globally sized Details button and a test that selected a BSP after selecting a vehicle group. Matched the button height and moved the BSP test before group selection. Native candidate verification remains pending.

## Operations and safe checkpoint

Use the existing bounded desktop workflow and preserve the source map and existing Latest helper. Local commits only.

## Deferred requests

Whole-map and grouped transformations remain a separate task.
