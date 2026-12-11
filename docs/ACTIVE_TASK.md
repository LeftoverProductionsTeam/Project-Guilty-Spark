# Active engineering checkpoint

Task: Preserve source and dependency credits when re-exporting a shared map.
Status: accepted
Starting revision: d7e567d2.
Latest verified revision: Windows Spark 3a73cf07 and re-share ZIP 862799e3 on CE609 8e3c52f6.
Next action: Continue the remaining native authoring and runtime gates in the master ledger. Check which editor animation cues can use the existing native cinematic review.

## Acceptance

The Windows editor imported the exact three-donor recipient ZIP, validated the existing CE cache, then re-exported it through Online. A fresh recipient library verified the original 1,063 attribution bytes, including native donor credits and recorded permissions. The installed map identity remained 8e3c52f6.

## Verified milestones

- Original ZIP 68128e75 and map hashes matched. The new ZIP is 862799e3. Forerunner already ran the same map bytes in the previous closed-donor acceptance.
- LiveLink readback failure recovery, actual runtime process loss, Stop and relaunch passed in d7e567d2.

## Changed work

- src-tauri/src/storage_native.rs reuses the existing hash-bound source ZIP attribution reader when exporting source maps and native dependencies.
- crates/spark-core/src/archive.rs and crates/spark-core/src/build.rs share the same credits bound.
- scripts/test-runtime-content-native.mjs runs the real Windows recipient round trip. The master ledger consolidates the owner checklist.

## Failures and blockers

Integrated LiveLink gameplay, normal Black Echo LAN insertion and rescue after retry, and the other remaining authoring and release gates remain open. Preview.8 is the existing sealed review candidate.

## Operations and safe checkpoint

Owned compiler and native runner output retired. The compact attribution receipt is in %TEMP%/Spark-CreditRoundTrip-W2pOfk/acceptance.json. Original ZIP, assets, Latest and sealed preview.8 were preserved.

## Deferred requests

Existing owner deferrals remain in the master ledger.
