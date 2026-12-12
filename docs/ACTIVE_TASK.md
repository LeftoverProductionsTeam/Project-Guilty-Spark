# Active engineering checkpoint

Task: Finish the Forerunner VR authoring handoff.
Status: implementation incomplete
Starting revision: Spark 9f48ce63 and Forerunner 89eec8c13f.
Latest verified revision: Spark b8b07c72 / Windows f92bac72 and Forerunner a834071c / Windows x64 c0060344. Authored Blood Gulch 13cd34f3 passed mixed OpenXR and desktop play.
Next action: Perform physical M6D reload with both dominant hands while a desktop peer observes magazine and reserve. Exercise the authored support grip and World Grip on an offered seat and device.

## Acceptance

Physical VR remains open. Use the right- and left-handed configurations on stock and authored M6D models, verify the relocated point and the normal reload action, and compare magazine and reserve on a desktop peer. The direct Spark action currently stages a self-contained CE609 solo cache.

## Verified milestones

- Spark previewed the authored point on the actual M6D model. Preview, Restore, Save, reopen and CE compilation passed on owned Blood Gulch. Invader recovered one vr_reload marker at (0, 0, 0.04) on frame magazine, node 1. Cache 13cd34f3, stock 81764a45. Original map and tag hashes were preserved.
- Forerunner 70d3b39b rendered and advanced player simulation in private desktop SWAT on both caches. All 21 tracked-input cases passed, including the authored hit, old location miss, stock fallback and invalid marker handling.
- Spark fe4b1f4e passed isolated native Windows startup. Two browser cases covered the working-tag and ordinary build routes and the reload preference. The native launcher started and stopped the owned Be Native process, refused the opt-in on the older runtime and rejected a missing validated build. A longer run submitted OpenXR stereo and menu layers and resolved both Valve Index controller profiles. The clean Forerunner menu stopped at native player profile creation, so no map-entry tick was recorded.

- Forerunner dcc4c61e consumes the Spark-authored animated weapon_hip and weapon_back sockets. Missing, ambiguous and invalid sockets keep the stock reach. The native menu exposes Holster Draw and discovery advertises vr.holster_socket.v1. All 123 OpenXR input cases passed, including six authored reach cases, and the updated Windows binary passed Spark private launch.

- Spark c097fcb2 adds a visible BSP Workshop route from the preserved Level Editor and a separate editable project wizard. Four focused browser checks passed. Native Invader round trip verified vr_support on the owned CE assault-rifle first-person model without changing stock files. Windows 078581f5 passed standalone startup.
- Forerunner a834071c adds the authored support-hand contact to the existing Two Hands latch and optional World Grip to native offered seats and controllable devices. All 142 C OpenXR input cases passed. Physical contact and seated control acceptance remain open.

- The exact authored Blood Gulch cache 13cd34f3 ran in a private mixed-peer SWAT game on Windows Forerunner 782fcd3f and the updated c0060344 build. The updated runtime advertised all four VR authoring capabilities. With Two Hands, World Grip and manual reload enabled, the OpenXR host submitted stereo frames and detected both Index controller profiles. The desktop peer agreed over 24 compared seconds with no mismatched seconds or divergences. Both clients used deterministic input. Physical reload input remains open.

- Spark b8b07c72 passes the three opt-in test controls through the existing reviewed runtime launch. The ordinary and working-tag browser routes and private child environment test passed. The Windows app started and stopped the exact Be Native CE solo cache bce7a0a3 on c0060344 with all three controls requested and preserved original data. The native launch test established process staging and startup only.

## Changed work

9f48ce63 adds reload editing to the existing native model review and preview. 89eec8c13f consumes the marker through the existing GoatH1-derived gesture in Forerunner. e29a8c30 routes accepted source through Build working tag edits. 30397958 adds Test physical reload to VR setup and scopes the setting to the isolated runtime. f0469b14 admits the reviewed runtime using its published OpenXR reload capability. The authoritative contract is Forerunner SPARK_INTEGRATION_CONTRACT.md.

## Failures and blockers

The current Windows native harness detects OpenXR readiness and stages a process. Physical viewing, actual tracked controller actions, in-headset authoring and live gameplay acceptance of the new controls remain outstanding. On first launch, create the native player profile in Forerunner and wait for the staged map to enter. Authored support-hand grips and offered world grips passed focused automated checks. Live tracked support grip and seat/device interactions still need acceptance. Dedicated tracked steering and turret controls are open implementation requirements. Other world interactions still use the current native actions. The new holster reach needs its own compiled authored gameplay fixture and physical fit check. Existing in-game interactions continue to use native gameplay.

## Operations and safe checkpoint

The current Spark private build is %TEMP%/Spark-VR-Controls-b8b07c72. Native launch evidence is %TEMP%/Spark-VR-Controls-b8b07c72-native/acceptance.json. Earlier private test app and launch receipts are in %TEMP%/Spark-Vr-Playtest-f0469b14 and its -smoke, -handoff and -map-entry receipts. The authored fixture and application receipt are in %TEMP%/Spark-VrAuthoring-Acceptance-55d2903c. The latest private handoff receipt is %TEMP%/Spark-Vr-Holsters-dcc4c61e-handoff/acceptance.json. The updated mixed-peer receipt is %TEMP%/Spark-AuthoredReload-MixedPeer-c0060344.json. Forerunner desktop matches are recorded under build/vr-full-integration. Preserve original assets, Latest and sealed preview.8.

## Deferred requests

Existing owner deferrals remain in the master ledger.
