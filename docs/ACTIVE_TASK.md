# Active engineering checkpoint

Task: Relocate supported groups and the reviewed native CE world through the existing Level Editor and build workflow.
Status: automated acceptance incomplete
Starting revision: 78299af0 on local master.
Latest verified revision: 78299af0 / Windows 5df3311b. The integrated native editor workflow is accepted.
Next action: Verify group and whole-map edits through the Windows Level Editor, save/reopen, build and independently validate the derived CE cache.

## Acceptance

Use existing Outliner selection and Details. Group movement must apply one offset to all members and be one undo step. Whole-map relocation must include native render and collision geometry, placed objects, player starts, pickups, flags and spatial decorations. Keep source map and previous output intact. Reopen the verified derived copy through Build.

## Verified milestones

- The Windows integrated workflow on original CE Blood Gulch verified folder expansion, row Shift-click range, category selection, viewport synchronization both directions, and Warthog shared tag edit and Undo. Warthog drag took 35.343 seconds on first import, increased placements from 186 to 187, passed Undo/Redo and Save/reopen. Compact layout and source hash passed. Latest was promoted.
- Reviewed existing BSP Assembly, native extraction relocation, scenario readbacks and CE cache verification before work. The retained BSP extractor is an intermediate artifact, so its output was never presented as a relocated map.
- Native relocation is restricted to the reviewed CE Blood Gulch source revision. Other cache formats, campaigns, and arbitrary assembled maps require their own spatial coverage.

## Changed work

- crates/spark-core/src/bsp_relocation.rs and maps.rs: reuse the BSP mover, checked spatial writes and CRC with native scenario and geometry readback.
- crates/spark-core/src/build.rs, project.rs and library.rs: transactional derived cache, saved offset, revision fingerprint and descriptor import.
- src-tauri/src/app.rs and runtime_rebuild.rs: reuse validation, opening and CE output access with pinned source resources.
- src/components/World.tsx, Build.tsx, src/sourcePreflight.ts and src/types.ts: group and whole-map translation controls and native build entry point.
- scripts/release/smoke-windows.mjs: native group and complete-world acceptance.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

Packaged validation of the spatial copy is pending.

## Operations and safe checkpoint

Keep the verified integrated editor build installed until the spatial candidate passes. Existing maps and runtime banks stay read-only. Local commits only.

## Deferred requests

Native relocation for additional map formats and complex spatial inventories is outside the reviewed CE adapter. Runtime game loading is separate from native cache acceptance.
