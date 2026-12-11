# Active engineering checkpoint

Task: Verify CE weapon meter preview and native crosshair layer duplication.
Status: accepted
Starting revision: fee004c549.
Latest verified revision: Weapon meter source f2f4df6c. Crosshair Windows executable 9742d773 and CE609 cache fa834ca0. Forerunner 999178dd loaded the exact cache.
Next action: Expose the native HUD digit atlas and number placement conventions in the existing canvas, then extend font and structural editing from verified tag descriptors.

## Acceptance

CE weapon meter samples redraw their original bitmap without editing the tag. Duplicating a crosshair layer through ordinary Tag editor controls appends one child to its existing native group. The reviewed tag survives Restore, Save, reopen and native compilation.

## Verified milestones

- Blood Gulch 81764a45 displayed the original Master Plasma Heat meter at reference size. Samples at 0 and 255 had distinct canvas hashes. Save left the tag edit list empty.
- The Windows Pistol HUD preview, Accept, Restore, reapply, Save, reopen and native Build passed. The aim group has two layers. The other crosshair types remain present, and independently extracted tag 75924292 exactly matches the accepted source. Invader reports zero CRC mismatch and external tags.
- Forerunner 999178dd rendered a local Slayer match on exact fa834ca0. Player simulation sampled ticks 330, 360 and 390. The final frame shows the active plasma-pistol HUD. A visual comparison of the changed human pistol reticle remains open.
- Nine focused HUD tests, the Rust nested-layer acceptance test, TypeScript and isolated Windows development builds passed.

## Changed work

- f2f4df6c added CE weapon meter color, fill and flash preview to the existing visual HUD editor.
- `crates/spark-core/src/maps.rs`, `crates/spark-core/src/ui_tags.rs` and `crates/spark-core/src/native_operations.rs` admit the checked crosshair child group and verify it with the existing Invader copy and compiled HUD comparison.
- `src/nativeHud.ts`, `src/components/HudEditor.tsx`, `src/nativeHud.test.ts` and `scripts/test-workspace-lifecycle-native.mjs` address and exercise the exact selected child. The existing master ledger, creator guide and runtime handoff record the verified scope.

## Failures and blockers

- The stock CE fixture requires the three previously reviewed exact corrections in a disposable tree. The native rerun used the installed Invader Bludgeon. The Forerunner test used a 2 GiB workspace because the staged UI payload exceeded the first 1 GiB reservation. Both runs disposed their temporary outputs.
- The Spirit f5dd39a9 seat-2 stall still needs a matched hull-contact and command trace. Extended boarding still needs a compatible OpenSauce cache admission and an exact rig, powered-seat mapping and authored ejection/transfer keyframes. Keep those runtime requirements separate.
- Ice Fields–Carousel Warthog traversal needs a valid regional start or deployment and the independent player. Death Island needs local terrain reconstruction for the 25% full-width grade limit. The Ice Fields floor-lighting and ladder gates remain accepted. Timberline's lower-ramp lighting and general imported BSP topology editing remain open.

## Operations and safe checkpoint

- The verified fixture and receipts are under `%TEMP%/Spark-HudCrosshair-Acceptance-09fdd6dd`. The existing [integration record](RUNTIME_INTEGRATION_20261107.md#ce-crosshair-layer-handoff) gives the exact map path and hashes.
- Sealed preview.8 remains under `%TEMP%/GuiltySpark-OwnerReview-917c548f-3YkO1m/windows-x64`. All four payloads match their recorded digests. Latest remains d2397b8e. Owner review and platform, hardware and runtime gates are recorded at fee004c549.

## Deferred requests

The existing owner deferrals and open historical acceptance gates remain in the master ledger.
