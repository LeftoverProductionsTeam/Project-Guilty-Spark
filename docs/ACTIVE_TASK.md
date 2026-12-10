# Active engineering checkpoint

Task: Make map tiles smaller and open Multi Map Batch Editing from Map Library for shared-tag work.
Status: accepted
Starting revision: e2f412fd on local master.
Latest verified revision: c9c4e65e / Windows 6c73149769cc010026708288c2aa2c972a7d88e2ea63694fbcd8a30c23c5851d installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Capability classification

Native batch preview, validation and MCC compilation are implemented and verified for the existing numeric rule route. The Map Library entry and shared-field discovery need creator-facing integration. The existing native field search now supports an intersection and result pages.

## Verified milestones

- The packaged Map Library built and published both maps as one MCC batch. Native readback verified the shared pistol ready-time field at 1.5 seconds on both outputs. The original map SHA-256 values matched. Published output SHA-256 values: beavercreek.map f31ce88fc447212e1092886349cf8666e3ce5a952a1fa9c5d9b65fdc7f678bab, bloodgulch.map ad14ec29b54536334bf1806b0a330d14d727926147ea3db34d63ca9525fbe8f9.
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

The batch applies one supported numeric field at a time to up to 32 saved Custom Edition or MCC maps. Native publication here used H1A and prepared tags. Invader-only compilation failed on the stock Warthog gunner tag. Guarded cleanup may retain compiler scratch for Storage & Cache review.

## Operations and safe checkpoint

Latest/startup.json records the native review, both outputs and the installed executable identity. Build and native QA output used bounded disposable workspaces.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
