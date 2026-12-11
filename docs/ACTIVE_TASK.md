# Active engineering checkpoint

Task: Verify native cross-map asset reuse through the clipboard.
Status: accepted
Starting revision: 1a365481.
Latest verified revision: Blood Gulch CE609 8e3c52f6 and the exact pasted pistol in Forerunner.
Next action: Verify Workshop doorway, tunnel and cavern traversal on the previously validated MCC13 95dff678.

## Acceptance

Windows Spark copied an imported Death Island pistol from Timberland into Blood Gulch with the donor tab closed. Undo, Redo, Save and restart retained the original recursive import and correct transforms.

## Verified milestones

- Invader verified the CE609 native cache, including the pasted pistol’s 251 recursive dependencies, animation and collision. Three-map coexistence, materials and Ghost audio passed readback.
- A fresh recipient library imported the ZIP. The exact compiled cache ran in Forerunner and the native log reported the pasted pistol at rest. Player movement continued through tick 540.

## Changed work

- scripts/native-logic-roundtrip.mjs and scripts/test-workspace-lifecycle-native.mjs extend the existing test through the clipboard and check native item spawning.
- docs/MASTER_FEATURE_LEDGER.md and docs/RUNTIME_INTEGRATION_20261107.md record the acceptance. This checkpoint records the next geometry gate.

## Failures and blockers

Pickup, firing, vehicle operation and wider edition coverage remain separate. The clipboard flow needed no product code changes.

## Operations and safe checkpoint

Owned editor, build and runtime scratch was retired. Retained the validated ZIP and evidence in %TEMP%/Spark-ClosedDonor-8NXRPY/acceptance. Originals, sealed preview.8 and Latest were preserved.

## Deferred requests

Existing owner deferrals remain in the master ledger.
