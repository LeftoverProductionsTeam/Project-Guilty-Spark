# Active engineering checkpoint

Task: Drag a whole native map in Level Editor
Status: automated acceptance incomplete
Starting revision: 77a12ddf on local master
Latest verified revision: The existing reviewed CE Blood Gulch path builds and validates typed whole-map translation and grouped native placements.
Next action: Run the Windows viewport-drag smoke test through Undo/Redo, Save and native CE spatial copy. Then return to editable tunnel recutting and edge handling.

## Acceptance

Select Whole map, move the terrain and existing placements together with the viewport handle, cancel or commit one gesture, save, undo and redo, then build and reopen the native CE copy. Preserve original bytes and reject unsupported maps.

## Verified milestones

- The existing spatial builder independently checks the complete placement inventory, BSP topology, multiplayer flags, decals and native checksum for the reviewed stock CE Blood Gulch source.
- The viewport now reuses the existing axis and plane handles. Drag preview stays in the viewport and commits to the same saved offset used by the existing native builder.
- TypeScript passes. Windows pointer interaction and the exact native result are the active acceptance checks.

## Changed work

- `src/components/World.tsx` previews the geometry, placements and selection bounds together while the whole map is selected, and commits through project history.
- `scripts/release/smoke-windows.mjs` extends the existing CE spatial acceptance with preview, Escape cancellation, committed drag, Save and Undo/Redo before native readback.

## Failures and blockers

Whole-map native translation remains limited to the reviewed CE Blood Gulch source. Arbitrary scenario scripts, navigation, trigger and multiplayer transform coverage retain independent acceptance. Remaining original authoring and runtime integration requirements stay in the master ledger.

## Operations and safe checkpoint

Use one managed Windows build and the existing owned Blood Gulch fixture. Keep Latest and sealed releases unchanged. The preceding flagship checkpoint is in Git history and its exact native receipts remain in the runtime integration record.

## Deferred requests

The owner deferred MegaWorld campaign regions beyond 1.0. Standalone campaigns and Black Echo remain active.
