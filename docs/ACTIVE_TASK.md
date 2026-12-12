# Active engineering checkpoint

Task: Finish the Forerunner VR authoring handoff.
Status: implementation incomplete
Starting revision: Spark 9f48ce63 and Forerunner 89eec8c13f.
Latest verified revision: Forerunner dcc4c61e / Windows x64 b7628331, reviewed by Spark fe4b1f4e / 12c088e3. Be Native bce7a0a3 passed private process launch on the new runtime.
Next action: Verify authored M6D reload and animated body socket fit with a tracked headset and a desktop peer. Continue the independent support-hand authoring gap through Forerunner’s existing long-gun brace gesture and native first-person model markers.

## Acceptance

Physical VR remains open. Use the right- and left-handed configurations on stock and authored M6D models, verify the relocated point and the normal reload action, and compare magazine and reserve on a desktop peer. The direct Spark action currently stages a self-contained CE609 solo cache.

## Verified milestones

- Spark previewed the authored point on the actual M6D model. Preview, Restore, Save, reopen and CE compilation passed on owned Blood Gulch. Invader recovered one vr_reload marker at (0, 0, 0.04) on frame magazine, node 1. Cache 13cd34f3, stock 81764a45. Original map and tag hashes were preserved.
- Forerunner 70d3b39b rendered and advanced player simulation in private desktop SWAT on both caches. All 21 tracked-input cases passed, including the authored hit, old location miss, stock fallback and invalid marker handling.
- Spark fe4b1f4e passed isolated native Windows startup. Two browser cases covered the working-tag and ordinary build routes and the reload preference. The native launcher started and stopped the owned Be Native process, refused the opt-in on the older runtime and rejected a missing validated build. A longer run submitted OpenXR stereo and menu layers and resolved both Valve Index controller profiles. The clean Forerunner menu stopped at native player profile creation, so no map-entry tick was recorded.

- Forerunner dcc4c61e consumes the Spark-authored animated weapon_hip and weapon_back sockets. Missing, ambiguous and invalid sockets keep the stock reach. The native menu exposes Holster Draw and discovery advertises vr.holster_socket.v1. All 123 OpenXR input cases passed, including six authored reach cases, and the updated Windows binary passed Spark private launch.

## Changed work

9f48ce63 adds reload editing to the existing native model review and preview. 89eec8c13f consumes the marker through the existing GoatH1-derived gesture in Forerunner. e29a8c30 routes accepted source through Build working tag edits. 30397958 adds Test physical reload to VR setup and scopes the setting to the isolated runtime. f0469b14 admits the reviewed runtime using its published OpenXR reload capability. The authoritative contract is Forerunner SPARK_INTEGRATION_CONTRACT.md.

## Failures and blockers

The current Windows native harness detects OpenXR readiness and stages a process. Physical viewing, controller authoring, mixed tracked/desktop play and live game acceptance remain outstanding. On first launch, create the native player profile in Forerunner and wait for the staged map to enter. Authored support-hand grips, vehicle controls and wider world interactions still have implementation or acceptance gaps. The new holster reach needs its own compiled authored gameplay fixture and physical fit check. Existing in-game interactions continue to use native gameplay.

## Operations and safe checkpoint

Private test app and launch receipts are in %TEMP%/Spark-Vr-Playtest-f0469b14 and its -smoke, -handoff and -map-entry receipts. The authored fixture and application receipt are in %TEMP%/Spark-VrAuthoring-Acceptance-55d2903c. The latest private handoff receipt is %TEMP%/Spark-Vr-Holsters-dcc4c61e-handoff/acceptance.json. Forerunner desktop matches are recorded under build/vr-full-integration. Preserve original assets, Latest and sealed preview.8.

## Deferred requests

Existing owner deferrals remain in the master ledger.
