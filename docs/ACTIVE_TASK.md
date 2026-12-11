# Active engineering checkpoint

Task: Verify actual traversal of the Workshop doorway, tunnel and cavern.
Status: accepted
Starting revision: 74f6661f.
Latest verified revision: Workshop MCC13 a45ec56f in ordinary Forerunner Slayer.
Next action: Verify completion of the Black Echo rescue after the restored checkpoint on the existing native handoff, then reconcile the corresponding Mission Director acceptance.

## Acceptance

Windows Spark saved, reopened and compiled the combined Workshop fixture using the installed H1A kit. CRC, 12 bidirectional seam rays and 99 floor samples passed. Forerunner loaded the exact cache and the player entered the cavern, traversed the doorway and walked into the tunnel at full health and shields.

## Verified milestones

- The player crossed the cavern entrance at tick 270, the doorway at tick 1620 and the tunnel at tick 2250. Continued to the tunnel interior at tick 2340.
- Closed-donor clipboard reuse and the exact pasted pistol spawn passed in 74f6661f.

## Changed work

- scripts/test-runtime-content-native.mjs can retain the exact validated Workshop cache for gameplay.
- docs/BSP_WORKSHOP.md and docs/MASTER_FEATURE_LEDGER.md record the actual traversal.

## Failures and blockers

This geometry acceptance covers the authored Workshop layout and ordinary infantry. General donor BSP trimming, vehicle and multiplayer cases remain separate. The first native walk target exceeded the authored cavern boundary. The subsequent run used the validated passage and completed all three crossings.

## Operations and safe checkpoint

Owned SDK and runtime scratch was retired. The verified map and receipts are under %TEMP%/Spark-Workshop-Traverse-uIPIpn. Originals, sealed preview.8 and Latest were preserved.

## Deferred requests

Existing owner deferrals remain in the master ledger.
