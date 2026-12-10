# Active engineering checkpoint

Task: Restore the Monitor as the focal point of the Map Library.
Status: automated acceptance incomplete
Starting revision: e3851bd9 on local master.
Latest verified revision: 9315b6fc / Windows bb2cffa8 installed.
Next action: Verify and inspect the actual centered animated showcase at desktop and narrow widths before promoting.

## Acceptance

Keep the native character centered and large enough to read at a glance. Keep map controls and the first map row visible in the desktop layout. Verify the compact fallback, fullscreen width, model picker, upright Monitor and animated Johnson.

## Capability classification

The native showcase and animations were implemented and verified. The compact library moved the model into a narrow rail. This change restores prominence through layout and uses the same renderer and source assets.

## Verified milestones

- Prior compact command changes and acceptance are recorded in e3851bd9. Earlier native Home acceptance is in NATIVE_ASSETS_AND_SHOWCASE.md.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/HomeModel.tsx
- src/components/Library.tsx
- src/libraryCompact.css
- src/nativeModelPreview.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

No blockers identified.

## Operations and safe checkpoint

Run the existing focused Library test and packaged Home Library smoke in owned scratch.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
