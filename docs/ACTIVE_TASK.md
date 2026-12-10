# Active engineering checkpoint

Task: Make map tiles smaller and open Multi Map Batch Editing from Map Library for shared-tag work.
Status: automated acceptance incomplete
Starting revision: e2f412fd on local master.
Latest verified revision: 8e4fd1cc / Windows f247b675 installed.
Next action: Verify both MCC copies publish in the running native batch and promote only after readback.

## Capability classification

Native batch preview, validation and MCC compilation are implemented and verified for the existing numeric rule route. The Map Library entry and shared-field discovery need creator-facing integration. The existing native field search now supports an intersection and result pages.

## Verified milestones

- TypeScript and four browser checks passed. Native Windows tests passed compact map cards, saved card and source-file drops, shared-field paging and review for Beaver Creek and Blood Gulch. Invader-only compilation rejected the stock Warthog gunner tag.
- The MCC path compiled and independently verified Beaver Creek. Guarded Windows cleanup retained some temporary files and originally failed the batch. c9c4e65e keeps already verified copies eligible for publication and reports the retained files. A cancelled rerun verified that the valid map remained recoverable without publishing a partial batch.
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

The bounded native publication test is running against c9c4e65e, SHA-256 6c73149769cc010026708288c2aa2c972a7d88e2ea63694fbcd8a30c23c5851d. It uses the held compiled executable, installed MCC kit and disposable projects. Original source hashes are verified before and after.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
