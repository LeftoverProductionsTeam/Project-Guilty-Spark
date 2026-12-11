
# Active engineering checkpoint

Task: Connect the existing first-person weapon marker editor to Forerunner VR reload.
Status: automated acceptance incomplete
Starting revision: 9ee424c3.
Latest verified revision: Forerunner Windows64 advertises VR reload marker v1, with 21 tracked-input harness cases passing. Spark static weapon HUD removal passed native Windows Save, reopen and CE compilation.
Next action: Author and compile the M6D reload point through Spark’s ordinary native review, then load the exact cache in both standard and tracked-input acceptance.

## Acceptance

Edit the reload point from the weapon’s first-person model, use Preview, Accept and Restore, Save and reopen, then build for CE and independently read back the authored native marker. Verify stock fallback, exact marker consumption by the existing Forerunner gesture and ordinary desktop play. Report headset tests separately.

## Verified milestones

- The default reload stays on the existing GoatH1-derived magazine-node path. The connected test uses an authored point, requests reload at that point and rejects the old location.
- Windows CE609 stock Blood Gulch static weapon HUD removal produced a81f4f3c. Preview, Restore, Save, reopen, full tag hash and independent zero-CRC/readback passed.
- Ubuntu x64 compiled and started the embedded desktop. Real native IPC validated a byte-identical CE Blood Gulch map. Package installation and clean native Linux remain open.
- Spirit 43877414 already banked once with seat 2 occupied. Later attempts began outside the surveyed doorway jog. Repeat from the actual seat-2 exit. Other aircraft and Black Echo gates remain in the existing handoff.

## Changed work

Spark reuses the native model marker editor, Invader review and existing build pipeline. Forerunner resolves the optional point on the animated first-person model and uses its existing reload gesture. The authoritative runtime capability is in SPARK_INTEGRATION_CONTRACT.md.

## Failures and blockers

Physical OpenXR and multiplayer acceptance require the supported headset and peers. Linux packaging and clean native hosts remain separate. Higher-level VR vehicle and equipment interactions retain their actual implementation and acceptance status.

## Operations and safe checkpoint

Use the owned CE Blood Gulch fixture in the existing native test harness. Preserve the source cache, stock assets, Latest and sealed preview.8. No external publication.

## Deferred requests

Existing owner deferrals remain in the master ledger.
