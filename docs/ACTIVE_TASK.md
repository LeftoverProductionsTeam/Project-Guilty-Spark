# Active engineering checkpoint

Task: Persistent World Outliner, requested Level Editor drawer layout, and contextual Details.
Status: automated acceptance incomplete
Starting revision: d0fb298f on local master, clean.
Latest verified revision: Outliner b9f1d5c3 / Windows e450a5d7. Latest remains Asset Library ac6c86e7 / 394d3b2e.
Next action: Incrementally build the layout and Details in the existing desktop reservation. Verify real-map left/right/bottom drawer controls, contextual instance edit and Undo, shared Tag Editor, and persistence before promoting.

## Acceptance

On an existing populated Halo map, use the left Outliner and its category folders, centered viewport, bottom Asset Library, and right Tag Editor / Details. Edge buttons show and hide each drawer. Search, group/select, frame, edit selected properties, and reopen with saved layouts. Keep authored scene instances separate from definitions.

## Verified milestones

- World Outliner accepted in real Windows WebView2 on CE Blood Gulch (186 placements, 28 vehicles). Search, group and individual selection, viewport selection, camera focus and default properties worked. Reload/reopen restored hidden and floating preferences. Source SHA-256 stayed 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c. The initial close-map harness route hit an isolated-profile filesystem error after property selection; reloading and reopening via the library passed in the same executable.
- Focused browser tests cover source-map and QuickForge selection, native trigger UI through synthetic IPC, and prior Asset Library and tag workflows. Blood Gulch itself has no decoded trigger volumes.
- Asset Library native install evidence remains at d0fb298f.

## Changed work

- b9f1d5c3: World.tsx, QuickForge.tsx, OutlinerGroup.tsx, BspWorkshop.tsx, ForgeViewport.tsx, WorkspacePanels.tsx, LevelEditorWorkspace.tsx, workspacePanels.css and mapSession.ts implement native instances, categories and camera handoff on existing panels and selections. maps.rs, scenario_logic_readback.rs, types.ts, bitmap_alias.rs, bitmap_preview.rs and bsp_compile.rs expose bounded trigger rows and update inspection fixtures.
- Layout / Details: WorkspacePanels.tsx, LevelEditorWorkspace.tsx, workspacePanels.css, viewportAssets.css, OutlinerGroup.tsx, World.tsx and QuickForge.tsx add edge toggles, saved folder state, a layout action for existing maps and contextual properties on the existing inspector.
- Tests: tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs. This compact checkpoint is maintained atomically.

## Failures and blockers

- Saved custom layouts are honored. Use View > Use Level Editor layout to apply the new defaults to an existing map.
- Import or editing support for native data remains bounded by existing readers and validators. Unsupported trigger shapes have no invented geometry. Whole-map transformations are separate.
- First browser tests exposed a transition timing assertion and incorrect null initialization for the structured QuickForge workshop selection. Both were corrected in the final browser rerun.

## Operations and safe checkpoint

One owned compiler reservation on this machine, with verified b9f1d5c3 already built. Reuse it for the final frontend change. No unrelated SDK, gameplay or tool builds. No pushes.

## Deferred requests

Whole-map and grouped transformations follow contextual Details as a separate task. Later terrain material inspection, shared Asset Editor entrypoints, and AI spawner work remain in prior checkpoints.
