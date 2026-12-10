# Active engineering checkpoint

Task: Condense the Asset Library and add a persistent Preview size slider.
Status: automated acceptance incomplete
Starting revision: 18cd58be on local master.
Latest verified revision: 18cd58be / Windows 381c4e7d, promoted with the World Outliner, edge drawers and contextual Details.
Next action: Run one scoped Windows desktop build and native CE Asset Library acceptance for toolbar, preview sizing, placement, Undo/Redo, Save and reopen. Promote only on success.

## Acceptance

Expose asset search, filters, sources, imports and preview sizing in a compact toolbar. Remove the redundant control finder from this drawer. Resize cards and images with the keyboard-accessible slider and remember the size for the map. Preserve catalog and placement behavior.

## Verified milestones

- Eight World Outliner and drawered Level Editor browser regressions plus the real CE Blood Gulch desktop check passed. The native test covered 186 placements, 28 vehicles, edge toggle close/reopen, category folders, selection, focus, right Details edit and Undo, shared tags, and saved preferences. Latest was promoted before beginning this follow-up.
- Six focused browser checks passed for compact toolbar, 48-to-160 pixel sizing, remembered slider value, source-map placement/Undo/Redo/Save, QuickForge modes, layout preference, stale import protection, and pointer drag/cancel.
- TypeScript passed.

## Changed work

- src/components/ViewportAssetLibrary.tsx and src/viewportAssets.css: compact toolbar and preview/card size.
- src/components/AssetSourceBrowser.tsx: compact label in the viewport library only.
- src/components/PagedSurface.tsx and src/components/WorkspacePanels.tsx: omit the separate control finder for this drawer.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused browser and native sizing and placement evidence.
- docs/ACTIVE_TASK.md: compact checkpoint.

## Failures and blockers

Native verification of the compact build is pending. Narrow drawers wrap the toolbar controls to keep them reachable.

## Operations and safe checkpoint

The World Outliner and contextual Details acceptance is complete. Native evidence was promoted to Latest with the existing helper preserved. Keep the native test isolated and preserve the original map. No pushes.

## Deferred requests

Whole-map and grouped transforms remain the next independent Level Editor task. Earlier objectives and receipts remain in the committed checkpoint history.
