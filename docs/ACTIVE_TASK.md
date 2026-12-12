# Active engineering checkpoint

Task: Verify optional visual VR weapon markers and continue Forerunner integration.
Status: awaiting human verification
Starting revision: Spark 6cd69125.
Latest verified revision: Browser-tested marker editing and a successful disposable Windows desktop compilation.
Next action: With a tracked headset and desktop peer, exercise reload, support grip, holster, native seat and device interactions on stock and authored fixtures. Verify host-acknowledged Live Link against a native Forge LAN independently.

## Acceptance

The Tag Editor can move reload and support-hand contact points in the existing first-person model preview, undo and redo each drag, and submit attachment-local offsets through the existing native review. Unmarked compatible weapons get Forerunner defaults.

## Verified milestones

- The focused browser test dragged both markers, verified undo and redo, rejected an out-of-range numeric offset, and checked the exact native review operations. Six animation tests and TypeScript checks passed.
- Forerunner v1 contract and existing compiled receipts remain applicable. Exact authored CE 13cd34f3 ran on c0060344 in mixed OpenXR and desktop SWAT for 24 compared seconds with no divergence. Forerunner also reports stock mixed LAN stereo on A30 4875fa10 with automated inputs. Neither receipt covers physical reload.
- The previous Windows Live Link test and direct biped entry remain recorded under Forge Live Link in RUNTIME_INTEGRATION_20261107.md.

## Changed work

- src/animation.ts and src/animation.test.ts
- src/components/NativeModelMarkers.tsx
- src/components/NativeModelPreview.tsx
- src/components/NativeTagOperations.tsx
- tests/ui/native-contract.spec.ts
- docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md and docs/SMART_EDIT_WORKFLOWS.md

## Failures and blockers

Physical reload, hand fit, holster, vehicle and device gestures with a desktop peer still need an operator. Full in-headset editing is incomplete. The existing Spark launcher stages standard CE solo builds for the reviewed Windows OpenXR runtime. The first Windows build request exceeded the aggregate QA reservation. The scoped 6 GiB run compiled GuiltySpark.exe successfully and disposed of its output. The diagnostic hash lookup used the wrong executable filename, so this run has no executable digest.

## Operations and safe checkpoint

Forerunner received the Spark authoring scope through the existing integration chat. Marker schema, native compiler and launch logic were reused. Original maps, Latest and sealed candidates were preserved.

## Deferred requests

The master ledger carries prior deferrals and independent original requirements.
