# Active engineering checkpoint

Task: Controlled Level Editor development - Asset Library accessibility (first task only).
Status: automated acceptance incomplete
Starting revision: 8afd1e6aaa51ce72b593ca8163b53958b3b80302 on local master, clean; no interrupted Spark writers.
Latest verified revision: Existing Latest 8afd1e6a / executable ddc40233. Current source passes six focused browser checks and 34 existing unit checks.
Next action: Run one Windows desktop build and scoped real-map Asset Library acceptance; promote Latest only on success.

## Acceptance

Open an existing map, discover Asset Library, search and place an asset, verify Undo/Redo, Save/reopen and saved workspace preferences. No unrelated native dependency or gameplay rebuilds. No pushes.

## Verified milestones

- Six focused browser checks passed: default discoverability/search/place/Undo/Redo/Save; saved closed floating library; QuickForge BSP/Objects modes; existing donor placement/source tags; existing category/drag cancellation.
- 34 existing unit tests passed across workspaceLayout, mapSession, viewportAssets and nativeAssetImport.
- Earlier accepted gameplay and release evidence remains in existing ledgers and ACTIVE_TASK history at 8afd1e6a. Do not repeat it for this UI change.

## Changed work

- src/components/WorkspacePanels.tsx: explicit opt-in defaultOpen; saved panel entries and occupied docks win; direct visible Asset Library action only when registered.
- src/components/World.tsx: existing source-map library opts into initial visibility; existing Objects hierarchy and placement handlers retained.
- src/components/QuickForge.tsx: reuse the same catalog/panel/placement callbacks across BSP and Objects modes, initial visibility opt-in.
- tests/ui/native-contract.spec.ts: focused accessibility and persistence regressions, plus passing occupied-dock coverage.
- scripts/release/smoke-windows.mjs: optional SPARK_ASSET_LIBRARY_MAP acceptance in existing native startup harness, with actual import/search/place/history/Save/reopen and original-cache hash check.
- docs/ACTIVE_TASK.md: this compact checkpoint via scripts/active-task.mjs.

## Failures and blockers

- Initial UI run exposed test fixture mistakes (ambiguous donor asset and old layout.world key); corrected to explicit source and current layout.level. All five rerun checks passed.
- Old automatically closed and intentionally closed panel entries are indistinguishable; preserve both, with direct reopening available.
- No new native/runtime capability, campaign restriction, or native schema change. Existing imported-cache build limitations remain.

## Operations and safe checkpoint

No active Spark operations. Source changes ready for local commit before the single desktop build. Existing storage wrapper owns/disposes build/test output. Latest remains prior verified executable until real desktop acceptance succeeds. No branches, worktrees or pushes.

## Deferred requests

After completing this task, next is persistent World Outliner using existing identities/selection; then contextual Details, whole-map/group transforms, terrain BSP/shader/bitmap selection, unified Asset Editor, universal supported AI spawner with recursive imports. Do not start these concurrently.

Prior Timberline Ice Fields 11-to-10 terrain gate, cluster/ambience preservation, 19-region requirements and all historical directives remain in existing ledgers and committed checkpoint 8afd1e6a. This task changes no terrain or gameplay content.
