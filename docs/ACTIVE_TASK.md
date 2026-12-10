# Active engineering checkpoint

Task: Make map tiles smaller and open Multi Map Batch Editing from Map Library for shared-tag work.
Status: automated acceptance incomplete
Starting revision: e2f412fd on local master.
Latest verified revision: 8e4fd1cc / Windows f247b675 installed.
Next action: Check compact map navigation and both drop paths, then exercise native shared-field listing and review on two saved Custom Edition maps.

## Capability classification

Native batch preview, validation and MCC compilation are implemented and verified for the existing numeric rule route. The Map Library entry and shared-field discovery need creator-facing integration. The existing native field search now supports an intersection and result pages.

## Verified milestones

- Existing a10 and b30 native builds and readback are recorded in RUNTIME_INTEGRATION_20261107.md under the November 23 numeric campaign batch milestone.
- The earlier full-width Asset Library is accepted at e2f412fd.

## Changed work

- src/components/Library.tsx
- src/components/MapSourceDrop.tsx
- src/components/MultiMapBatchEditing.tsx
- src/libraryCompact.css
- src-tauri/src/batch_edit_native.rs
- tests/ui/batch-editing.spec.ts
- tests/ui/native-contract.spec.ts
- scripts/release/smoke-windows.mjs
- docs/ACTIVE_TASK.md

## Acceptance

The compact cards retain map search, normal opening and list view. The batch command opens a panel with card and file drop, automatic shared fields, text search and pagination. Selection and input changes retire any stale preview. Batch outputs continue through the existing per-map review and native build verification.

## Failures and blockers

The batch compiler targets MCC and requires the existing matching tools, editable tags and source resources. Other tag field types remain outside the current validated batch route.

## Operations and safe checkpoint

Use focused browser tests and one bounded Windows build. Native acceptance uses preserved Custom Edition source files and disposable projects.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
