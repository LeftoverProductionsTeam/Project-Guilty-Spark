# Active engineering checkpoint

Task: Show only the asset name underneath each Asset Library preview.
Status: automated acceptance incomplete
Starting revision: 45dd2b5f on local master.
Latest verified revision: 45dd2b5f / Windows 837865ff. Runtime & Tools measured 29 px with 26 px controls in Level Editor, Tag Editor, Map Library and Settings & Tools. CE Blood Gulch verified the compact Outliner, 186 placements, drawer persistence and contextual Details.
Next action: Check the asset card captions in a packaged Windows build on CE Blood Gulch and promote Latest after verification.

## Acceptance

Only the asset name is visible under its preview. The full path remains searchable and appears on hover. Existing drag/click placement, preview sizing and eligible replacement remain accessible.

## Verified milestones

- The shared shelf and compact Outliner were visually checked in the Windows build and promoted to Latest. The previous density build measured 45 px in the Level Editor.
- TypeScript passed for the name-only card captions. Focused editor UI and native verification are scoped to the updated presentation and existing actions.

## Changed work

- src/components/ViewportAssetLibrary.tsx: render only the asset name under the preview, retain the tooltip, and show a replacement icon on eligible previews.
- src/viewportAssets.css and src/workbenchCompact.css: style the name label and replacement overlay and remove path typography.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: validate name-only captions and preserve placement, sizing and workspace regressions.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

Native verification of this candidate is pending.

## Operations and safe checkpoint

Use an owned desktop candidate and preserve the original map and Latest helper. Local commits only.

## Deferred requests

Whole-map and grouped transformations remain a separate task.
