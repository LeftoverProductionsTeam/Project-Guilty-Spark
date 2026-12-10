# Active engineering checkpoint

Task: Give the Map Library a large Monitor preview beside the runtime connection buttons.
Status: accepted
Starting revision: e3851bd9 on local master.
Latest verified revision: 856e86a3 / Windows 7a698909b9810c408ba1c6b2858501c7bfe7028f15713e23c0f99c1724607e5a installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

Top-align the Library title and actions. Arrange the runtime connections in even rows and constrain the native character preview to 320 px on desktop and about 224 px at 800 px. Preserve the visible model size, with browsing controls below the connections. Keep map controls and the first map row visible in the desktop layout. Verify the compact fallback, fullscreen width, model picker, upright Monitor and animated Johnson.

## Capability classification

The native showcase and animations were implemented and verified. The compact library moved the model into a narrow rail. The full-width version verified the larger model and stable animation. User review placed the model beside useful Library controls. This iteration reuses the same renderer and source assets.

## Verified milestones

- TypeScript and three focused browser checks passed. The packaged Windows app passed native preview and layout checks with the runtime buttons on the left, the title above its actions, a 320 px desktop preview and a 224 px preview in the 800 px window. Visually inspected both widths and Johnson. Controlled WebView pointer events verified upright Monitor tracking. Johnson played stand pistol idle. Four source map hashes matched before and after. Exact receipt is in Latest/startup.json.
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

Verified and installed the compact preview from an owned build workspace. Latest executable and update launcher hashes matched after promotion.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
