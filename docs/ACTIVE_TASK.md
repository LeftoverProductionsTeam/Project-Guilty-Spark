
# Active engineering checkpoint

Task: Preserve accepted native source when launching a Forerunner VR playtest.
Status: implementation incomplete
Starting revision: 9f48ce63 in Spark and 89eec8c13f in Forerunner.
Latest verified revision: Spark 17ad278f compiled and independently read back the M6D VR reload point. Forerunner 70d3b39b ran the stock and authored CE caches on desktop. The 21 tracked-input harness cases passed.
Next action: Route the existing VR action through Build working tag edits when accepted native source is selected. Verify the dispatch and current build check.

## Acceptance

Use the saved working tag selection discovered by the existing native source manager. Use the current validated output and the reviewed Forerunner profile for staging. Keep native build, exact runtime, desktop rendering and physical headset results separate.

## Verified milestones

- Owned CE Blood Gulch 81764a45. Spark showed the point in the real first-person model preview. Preview, native Restore, Save, reopen, compilation and independent Invader readback passed on 13cd34f3. Node 1 is frame magazine and the fixture moves its reload point +0.04 Halo units in local Z. Original map and tag files retained their hashes.
- The Forerunner runtime discovery advertises vr.weapon_reload_marker.v1. Tracked-input tests accept an authored point, reject the old location for that fixture and retain the stock route for miss, duplicate and invalid data. Normal desktop play loaded both caches and rendered active player ticks.
- Windows native static HUD removal a81f4f3c, Ubuntu embedded native desktop and Spirit doorway survey remain recorded in the existing ledger and Forerunner handoff.

## Changed work

9f48ce63 integrates the existing Invader review, native model preview and CE dependency inspection. 89eec8c13f adds native reload-pose consumption through Forerunner's current GoatH1-derived gesture. Its discovery feature is in SPARK_INTEGRATION_CONTRACT.md.

## Failures and blockers

Physical OpenXR tracking, left-handed fit, VR/desktop peers and wider grip, holster, vehicle and world interactions remain open. Forerunner's existing direct start capability admits CE solo only. The authored Blood Gulch fixture was a private desktop multiplayer match, with separately tested simulated tracked input.

## Operations and safe checkpoint

Candidate and fixture evidence are in %TEMP%/Spark-VrAuthoring-Desktop-b74320b1 and %TEMP%/Spark-VrAuthoring-Acceptance-55d2903c. Forerunner desktop comparison receipts are in build/vr-full-integration. Preserve original assets, Latest and sealed preview.8. No external publication.

## Deferred requests

Existing owner deferrals remain in the master ledger.
