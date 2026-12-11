# Active engineering checkpoint

Task: Verify CE weapon meter preview in the existing visual HUD editor.
Status: accepted
Starting revision: fee004c549.
Latest verified revision: Windows development executable 1bd40ac2, owned Blood Gulch cache 81764a45.
Next action: Extend the existing native HUD structure review to selected child layers where the native tool can copy and independently verify them.

## Acceptance

The Tags property canvas reads existing CE weapon meter fields and original bitmap art. Changing the preview sample updates the canvas and leaves the tag and original cache unchanged.

## Verified milestones

- Eight focused HUD tests and TypeScript passed. The isolated Windows build displayed the native Heat meter from `ui/hud/master plasma` in Blood Gulch. Original artwork drew 1,545 pixels at 640 × 480. Samples at 0 and 255 produced distinct canvas hashes. Save left the tag edit list empty and the original cache hash matched.
- The existing Forerunner weapon-state and meter shading code supplied the byte input, threshold and color semantics. The test exercised the Spark reference canvas. Fonts, on-target playback fidelity and wider HUD structure remain open.

## Changed work

- `src/nativeHud.ts` and `src/components/HudEditor.tsx` share reference shading between unit and weapon meters. The selected CE weapon meter exposes its native ammo, heat or charge sample.
- `src/nativeHud.test.ts` and `scripts/test-workspace-lifecycle-native.mjs` cover the native value semantics and real Windows canvas. Creator instructions and acceptance scope are in the existing workflow guide and master ledger.

## Failures and blockers

- The default desktop build reservation exceeded the current QA budget. The supported 8 GiB development workspace completed the build and disposed its compiler output. The flash unit test now samples the meter edge.
- Forerunner's latest Spirit departure stall on cache f5dd39a9 still needs a matched hull-contact and command trace. Ice Fields–Carousel Warthog traversal needs a valid regional start or ordinary deployment plus the independent player. Death Island needs local shoreline reconstruction for the 25% full-width grade limit. The verified Ice Fields floor-lighting and ladder evidence is retained. Timberline lower-ramp lighting still needs exact-source acceptance.

## Operations and safe checkpoint

- `%TEMP%/Spark-HudWeapon-Acceptance-1fe971b6/acceptance.json` records the Windows check. The development executable is 1bd40ac293ef85eebc52870409353bdf805d70a3005bcd249960e37200b5fae0.
- The sealed preview.8 bundle remains in `%TEMP%/GuiltySpark-OwnerReview-917c548f-3YkO1m/windows-x64`. Its four payloads match their recorded digests. Latest remains d2397b8e. Owner review and external platform, hardware and runtime gates are recorded at fee004c549.
- This increment changes the editor preview. Validated native content handoffs retain their previous revisions.

## Deferred requests

Return to the external and human verification gates when their required evidence or environment is available. Existing owner deferrals remain in the master ledger.
