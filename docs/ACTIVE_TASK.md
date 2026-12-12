# Active engineering checkpoint

Task: Finish the Forerunner VR authoring handoff.
Status: implementation incomplete
Starting revision: Spark 9f48ce63 and Forerunner 89eec8c13f.
Latest verified revision: Spark fe4b1f4e, Windows x64 12c088e3. Owned Be Native solo bce7a0a3 passed native private process launch on Forerunner e2fb909b with physical reload requested.
Next action: Exercise the exact authored M6D fixture with a tracked headset and a desktop peer. In parallel, reuse the existing animated body sockets and native weapon cycle for authored holster reach. The current reach uses fixed controller-space targets.

## Acceptance

Physical VR remains open. Use the right- and left-handed configurations on stock and authored M6D models, verify the relocated point and the normal reload action, and compare magazine and reserve on a desktop peer. The direct Spark action currently stages a self-contained CE609 solo cache.

## Verified milestones

- Spark previewed the authored point on the actual M6D model. Preview, Restore, Save, reopen and CE compilation passed on owned Blood Gulch. Invader recovered one vr_reload marker at (0, 0, 0.04) on frame magazine, node 1. Cache 13cd34f3, stock 81764a45. Original map and tag hashes were preserved.
- Forerunner 70d3b39b rendered and advanced player simulation in private desktop SWAT on both caches. All 21 tracked-input cases passed, including the authored hit, old location miss, stock fallback and invalid marker handling.
- Spark fe4b1f4e passed isolated native Windows startup. Two browser cases covered the working-tag and ordinary build routes and the reload preference. The native launcher started and stopped the owned Be Native process, refused the opt-in on the older runtime and rejected a missing validated build. A longer run submitted OpenXR stereo and menu layers and resolved both Valve Index controller profiles. The clean Forerunner menu stopped at native player profile creation, so no map-entry tick was recorded.

## Changed work

9f48ce63 adds reload editing to the existing native model review and preview. 89eec8c13f consumes the marker through the existing GoatH1-derived gesture in Forerunner. e29a8c30 routes accepted source through Build working tag edits. 30397958 adds Test physical reload to VR setup and scopes the setting to the isolated runtime. f0469b14 admits the reviewed runtime using its published OpenXR reload capability. The authoritative contract is Forerunner SPARK_INTEGRATION_CONTRACT.md.

## Failures and blockers

The current Windows native harness detects OpenXR readiness and stages a process. Physical viewing, controller authoring, mixed tracked/desktop play and live game acceptance remain outstanding. On first launch, create the native player profile in Forerunner and wait for the staged map to enter. Authored support-hand grips, physical holster reach, vehicle controls and wider world interactions still have implementation or acceptance gaps. Existing in-game interactions continue to use native gameplay.

## Operations and safe checkpoint

Private test app and launch receipts are in %TEMP%/Spark-Vr-Playtest-f0469b14 and its -smoke, -handoff and -map-entry receipts. The authored fixture and application receipt are in %TEMP%/Spark-VrAuthoring-Acceptance-55d2903c. Forerunner desktop matches are recorded under build/vr-full-integration. Preserve original assets, Latest and sealed preview.8.

## Deferred requests

Existing owner deferrals remain in the master ledger.
