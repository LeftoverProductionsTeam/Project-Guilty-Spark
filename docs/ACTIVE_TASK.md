# Active engineering checkpoint

Task: Complete native CE digit, counter, font and crosshair authoring acceptance.
Status: accepted
Starting revision: 2300a97ea1.
Latest verified revision: Windows 42eaa866, CE609 cache de3f9b8b, rendered on Forerunner 999178dd.
Next action: Verify gameplay-triggered warning timing and review broader HUD structure and edition support in the existing native authoring paths.

## Acceptance

Use the source map’s digit atlas and font glyphs in the existing HUD canvas. Verify edited digit spacing, ammunition digits and resident font line spacing through native CE compile and independent readback. Preserve reviewed crosshair source revisions and render the edited M6D reticle in Forerunner.

## Verified milestones

- Windows 795ad888 rendered Master Rounds numbers under its bitmap layers, including Normal, Warning flash and Disabled previews. The CE digit atlas spacing survived Undo, Redo, Save and reopening. Stock Small UI glyphs rendered from the pinned loc.map. Receipt: %TEMP%/Spark-HudCounters-Acceptance-bec9b22a/acceptance.json.
- Crosshair removal passed Preview, Accept, Restore, Save, reopen and native compile on the two-layer fixture. Invader recovered the original one-layer pistol tag 90d46344 exactly, with zero CRC mismatch. Native adjacent swap exchanged offsets (0,0) and (12,3) and kept two layers. Receipt: %TEMP%/Spark-HudRemove-Acceptance-5a27f609/acceptance.json.
- Windows 42eaa866 compiled digit spacing 9→11, counter digits 3→4 and the resident font’s line spacing 3→5 from the ordinary CE HUD editing controls. Spark matched 213 exposed fields and Invader independently read all three edits. Exact output de3f9b8b has CRC 0x4059826F and no external tags.
- Forerunner 999178dd rendered the exact M6D reticle on both fa834ca0 and de3f9b8b. The latter shows reserve ammo 0048. Receipts, binaries and frames are identified in the existing runtime integration record. Ten HUD unit tests, a focused browser history/duplicate test, Rust structure review and TypeScript passed.

## Changed work

- `src/nativeHudSchema.json`, `src/nativeHud.ts`, `src/components/HudEditor.tsx`, `src/components/useHudArtworks.ts` and `src/nativePreviewResources.ts` expose and compose the native atlas, counters, warning samples and glyphs.
- `crates/spark-core/src/maps.rs`, `crates/spark-core/src/ui_tags.rs`, `crates/spark-core/src/resource_map.rs`, `crates/spark-core/src/build.rs` and `src-tauri/src/app.rs` resolve native bindings, verify resources and compile admitted CE scalars.
- `crates/spark-core/src/native_operations.rs`, `src-tauri/src/native_operations_native.rs`, `src/nativeOperations.ts` and `src/components/NativeTagOperations.tsx` reuse the reviewed structural edit workflow for crosshair moves and removal.
- `scripts/test-workspace-lifecycle-native.mjs` and `src/nativeHud.test.ts` cover the increment. The master ledger, creator guide and existing runtime handoff record the checked scope.

## Failures and blockers

- A stock glyph probe found signed blank bitmap extents. The corrected reader keeps the space advance and the exact pinned font now renders. Gameplay-triggered warning timing, additional cache editions, and wider structural operations remain open.
- Previous MegaWorld, boarding, platform and independent-player gates remain recorded at 2300a97e and fee004c549.

## Operations and safe checkpoint

- %TEMP%/Spark-HudScalars-Acceptance-5fa5e030 contains the CE output, acceptance receipt and Forerunner frame. The source fixture fa834ca0 is unchanged.
- Sealed preview.8 remains under %TEMP%/GuiltySpark-OwnerReview-917c548f-3YkO1m/windows-x64. Its payload hashes match and Latest retains d2397b8e.

## Deferred requests

Existing owner deferrals and historical acceptance classifications are retained.
