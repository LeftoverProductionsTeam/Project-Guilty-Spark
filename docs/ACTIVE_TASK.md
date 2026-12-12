# Active engineering checkpoint

Task: Close actionable creator and player workflows for 1.0
Status: automated acceptance incomplete
Starting revision: b4c6270a on local master
Latest verified revision: Windows build 785441a9 verified first-run terrain creation and Save/reopen. Build e8c6ee50 verified Share ZIP recipient setup. Sealed 917c548f preview.8 verified same-version installer repair and saved-project preservation. Cancelled viewport gesture and current sharing guidance passed focused browser checks.
Next action: Continue the 1.0 gates from the existing master ledger. Verify current-master viewport lifecycle on Windows and clean-machine install and cross-version upgrade when the matching environment is available. Proceed independently with ordinary creator workflow defects.

## Acceptance

Before feature freeze, the ordinary creation, Save, native build, playtest and sharing routes must pass on their supported targets. Keep native file validation, runtime gameplay, peer and platform results separate.

## Verified milestones

- Start here opens the existing map creator from the Build a map goal. Windows created new terrain and verified the persisted project. With no editing kit selected, the same isolated profile imported stock CE Blood Gulch and validated a byte-identical copy. Compact onboarding browser checks passed at 800–5120 px.
- A native Windows creator exported stock MCC Blood Gulch as a Share ZIP. A separate guest library checked the real Forerunner profile before it enabled setup. Chupathingy and an altered destination were refused before copy. Installation and exact reuse passed.
- Sealed preview.8 restored a missing bundled notices file through its original NSIS installer, reopened an explicitly saved CE Blood Gulch project and preserved the same descriptor and original cache across uninstall.
- Chromium touch cancellation returned the viewport to idle and WebGL draw calls stopped. The parked Workshop and restored context retained their expected behaviors.

## Changed work

- `src/App.tsx`, `src/components/GettingStarted.tsx`, `src/firstRun.ts` and `scripts/test-onboarding.mjs` connect the first-run goal directly to the existing map creator.
- `src-tauri/src/app.rs`, `src-tauri/src/runtime_workbench.rs`, `src/components/PlayAndServers.tsx`, `src/components/MapExport.tsx` and `src/featureCatalog.ts` connect the native shared-map destination check, exact installation and recipient guidance.
- `src/components/ViewportActivity.tsx` clears cancelled gesture ownership.
- `scripts/release/install-windows.ps1`, `scripts/release/recheck-windows.mjs`, `scripts/test-runtime-content-native.mjs` and `tests/ui/native-contract.spec.ts` extend existing acceptance.
- `docs/MASTER_FEATURE_LEDGER.md` and `docs/RELEASING.md` record exact scope and repair steps.

## Failures and blockers

The recipient trial verified files and setup, with gameplay evidence still covered separately in the Forerunner contract. The repair used the local Windows host and sealed preview.8. Clean Windows, upgrade/rollback and supported Linux/macOS package gates remain open. The prior Ice Fields recut trial still needs an entrance correction near (794.51, −13.29, −15.70). Existing ledger requirements remain active.

## Operations and safe checkpoint

Owned test outputs were disposed after the writers stopped. The isolated test install and registration were removed after rechecking ownership. Latest, sealed preview.8, original maps and user projects were preserved. Unowned historical output was left in place.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.