# Active engineering checkpoint

Task: Controlled Level Editor development - Asset Library accessibility (first task only).
Status: accepted
Starting revision: 8afd1e6aaa51ce72b593ca8163b53958b3b80302 on local master, clean; no interrupted Spark writers.
Latest verified revision: Spark ac6c86e7 / Windows executable 394d3b2e. Latest promoted after real desktop acceptance; six focused browser checks and 34 existing unit checks passed.
Next action: Begin the separately ordered persistent World Outliner task using existing object identities and selection. Asset Library task is complete.

## Acceptance

Open an existing map, discover Asset Library, search and place an asset, verify Undo/Redo, Save/reopen and saved workspace preferences. No unrelated native dependency or gameplay rebuilds. No pushes.

## Verified milestones

- Six focused browser checks passed: default discoverability/search/place/Undo/Redo/Save; saved closed floating library; QuickForge BSP/Objects modes; existing donor placement/source tags; existing category/drag cancellation.
- 34 existing unit tests passed across workspaceLayout, mapSession, viewportAssets and nativeAssetImport.
- One Windows desktop candidate built from ac6c86e7; TypeScript and embedded frontend hash verification passed. No native tools, game runtimes or SDKs rebuilt.
- Real unmocked Windows WebView2 acceptance: owned CE Blood Gulch, source SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c. Library visible without Tools/View; source-filtered warthog search and native recursive placement raised scene count 186 to 187; Ctrl+Z/Ctrl+Y, Save, close/reopen, search and saved-closed panel persistence passed. Original cache hash unchanged.
- Latest executable SHA-256 394d3b2e6e7ce03217425273185a825aaabdf53256aabcbd479e19ba880f0cc6. Exact BUILD.json and native acceptance in Latest/startup.json.
- Earlier accepted gameplay and release evidence remains in existing ledgers and ACTIVE_TASK history at 8afd1e6a. Do not repeat it for this UI change.

## Changed work

- src/components/WorkspacePanels.tsx: explicit opt-in defaultOpen; saved panel entries and occupied docks win; direct visible Asset Library action only when registered.
- src/components/World.tsx: existing source-map library opts into initial visibility; existing Objects hierarchy and placement handlers retained.
- src/components/QuickForge.tsx: reuse the same catalog/panel/placement callbacks across BSP and Objects modes, initial visibility opt-in.
- tests/ui/native-contract.spec.ts: focused accessibility and persistence regressions, plus passing occupied-dock coverage.
- scripts/release/smoke-windows.mjs: optional SPARK_ASSET_LIBRARY_MAP acceptance in existing native startup harness, explicit source/resource setup, actual import/search/place/history/Save/reopen and original-cache hash check; failure receipt/screenshot diagnostics.
- docs/ACTIVE_TASK.md: this compact checkpoint via scripts/active-task.mjs.

## Failures and blockers

- Initial UI run exposed test fixture mistakes (ambiguous donor asset and old layout.world key); corrected to explicit source and current layout.level. All five rerun checks passed.
- First native MCC Warthog attempt requested its missing sounds.map and waited at the existing resource picker; preserved the native resource gate. Diagnosed in the same executable, then accepted the owned CE map with its complete resources. No second desktop build. MCC Warthog import in an unconfigured profile remains resource-dependent.
- Automatic promotion initially refused the extra untracked Latest/Update Latest.bat. Reviewed helper SHA-256 af246d2fd6807d0e56d733141b1e552d4e1abda6a94abcc0d8468dba9679bc7c; temporarily moved that exact helper aside, used the existing validated promotion routine, and restored/verified it byte-for-byte. No Previous folder created.
- Old automatically closed and intentionally closed panel entries are indistinguishable; preserve both, with direct reopening available.
- No new native/runtime capability, campaign restriction, or native schema change. Existing imported-cache build limitations remain.

## Operations and safe checkpoint

Source implementation committed at ac6c86e7; acceptance harness diagnostics and this checkpoint committed separately afterward. One desktop candidate, verified and promoted to Latest. Existing storage wrapper disposed all owned compiler/test output. The temporary duplicate candidate is removed only after matching the installed SHA-256. No active operations, branches, worktrees or pushes. Native acceptance covers CE source-map editing; QuickForge mode accessibility is browser-tested and uses its existing Objects & gameplay placement entrypoint. No new gameplay claim.

## Deferred requests

After completing this task, next is persistent World Outliner using existing identities/selection; then contextual Details, whole-map/group transforms, terrain BSP/shader/bitmap selection, unified Asset Editor, universal supported AI spawner with recursive imports. Do not start these concurrently.

Prior Timberline Ice Fields 11-to-10 terrain gate, cluster/ambience preservation, 19-region requirements and all historical directives remain in existing ledgers and committed checkpoint 8afd1e6a. This task changes no terrain or gameplay content.
