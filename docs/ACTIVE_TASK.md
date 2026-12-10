# Active engineering checkpoint

Task: Give the Map Library a large Monitor preview beside the runtime connection buttons.
Status: automated acceptance incomplete
Starting revision: e3851bd9 on local master.
Latest verified revision: 869a7cbb / Windows 924166ec installed.
Next action: Verify the narrower showcase, top-aligned actions and native animation in desktop and 800 px Windows screenshots.

## Acceptance

Top-align the Library title and actions. Arrange the runtime connections in even rows and constrain the native character preview to 320 px on desktop and about 224 px at 800 px. Preserve the visible model size, with browsing controls below the connections. Keep map controls and the first map row visible in the desktop layout. Verify the compact fallback, fullscreen width, model picker, upright Monitor and animated Johnson.

## Capability classification

The native showcase and animations were implemented and verified. The compact library moved the model into a narrow rail. The full-width version verified the larger model and stable animation. User review placed the model beside useful Library controls. This iteration reuses the same renderer and source assets.

## Verified milestones

- Prior compact command changes and acceptance are recorded in e3851bd9. Earlier native Home acceptance is in NATIVE_ASSETS_AND_SHOWCASE.md. Latest 869a7cbb passed upright tracking, Johnson standing idle, 800 px layout and original-map hash checks.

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
