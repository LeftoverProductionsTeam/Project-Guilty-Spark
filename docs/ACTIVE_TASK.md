# Active engineering checkpoint

Task: Correct graded-deck collision winding
Status: implementation incomplete
Starting revision: d95e8e48 on local master
Latest verified revision: Private outward-collision 0f9b339a / 83d8a58c passed native cache readback.
Next action: Repeat the occupied lower side descent, straight toe ascent and return from a real Extraction lobby. Survey any retained BSP 3 bumper contacts before changing stock geometry.

## Acceptance

Export the measured Carousel deck with correctly facing top, bottom, side and end collision. Occupied traversal and integrated 19-region candidate acceptance require exact gameplay evidence.

## Verified milestones

- All 65 focused Rust BSP assembly tests passed, including exact Carousel winding and preserved playable BSP winding.
- Halo Tool compiled the corrected model and model collision. Invader extracted eight outward planes from ten native surfaces. All 14 BSPs and lightmaps retained their original tag hashes. All 26 switches were retained. CRC mismatches, protection, stubs and external tags were zero.
- Forerunner Win64 a27f96ee loaded the corrected exact cache in a private Classic OpenGL Slayer match, with a live player through tick 630. The two-peer menu replay did not start a match.
- The final readback guard rejected Forerunner’s retained inverted original. Exact hashes, replay and acceptance criteria are in RUNTIME_INTEGRATION_20261107.md.

## Changed work

- crates/spark-core/src/bsp_assembly.rs reuses collision cleanup and emits closed deck scenery with outward winding. Playable BSP shell winding is preserved.
- scripts/megaworld-sidewinder-deck.mjs validates each signed native collision plane against the authored deck before retaining a private cache.
- docs/MASTER_FEATURE_LEDGER.md and docs/RUNTIME_INTEGRATION_20261107.md record the export correction and outstanding gameplay gates.
- The preceding private terminal revision 820b3195 / 179537a4 passed native floor probes. Revised terminal Use, southern and field routes, lighting and architecture remain open in RUNTIME_INTEGRATION_20261107.md.

## Failures and blockers

The prior Carousel cache inverted every deck face. The same run saw independent bumper contacts on stock BSP 3 faces 749 and 830.

## Operations and safe checkpoint

Halo Tool and Invader reused existing native toolchains and managed scratch. Native build scratch was retired. Private smoke outputs were retired. Latest, sealed builds and original content are preserved.

## Deferred requests

No new owner deferrals. Visual world construction, desktop and VR workflow and complete MegaWorld acceptance remain in the existing master ledger and BSP_WORKSHOP.md.
