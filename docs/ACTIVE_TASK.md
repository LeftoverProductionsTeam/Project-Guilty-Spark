# Active engineering checkpoint

Task: Grounded MegaWorld Extraction terminal gameplay and environmental polish
Status: implementation incomplete
Starting revision: e39e85b0 on local master
Latest verified revision: 29de5d41 / 492597e3 for native Covenant Gear and Squad 02 Use. Private hub walk-up 820b3195 / 179537a4 passed native readback.
Next action: Repeat both hubs on 820b3195 with eligible faction players. Reach the two aircraft and two ground calls in their real field phases, then review landing area, field and hub lighting and faction-specific mounts.

## Acceptance
Walk up and use all 12 terminals with ordinary movement and native prompts. Verify recognizable faction stations, readable guidance, access to safe landing and supply areas, visible seams, and local lighting without changing accepted mechanics.

## Verified milestones
- Native floor support and preserved BSPs, switches, flight routes and encounters are documented in the existing runtime handoff.
- Two exact Win64 Forerunner peers entered 29de5d41. The host opened Covenant Gear Bank 379 and claimed Squad 02 through selector 389 after ordinary movement. The UNSC guest recorded no accepted offers. Neither player attempted field calls within range.
- Native survey found a 1.3-unit trench between the Covenant Store and the east shelf. The private edit moves the Store to the same shelf and turns both gear banks toward recorded approaches. The validator confirmed 63 native floor probes on the shelf and all 48 terminal support samples. The 14 changed bytes cover those transforms and the native checksum.
- Another normal run on 7724b65b started at Covenant row 1166. Walking ahead dropped 1.3 units into the trench. Follow-up 820b3195 moves that exact start onto the northern approach and faces it east. Native checks passed 39 lane probes and all 48 footprint probes. The terminal records are byte-identical to 7724b65b. Forerunner admitted 820b3195 through its normal Extraction lobby and spawned at another original start, row 1165. Player movement along the southern deck stayed at floor height. No revised terminal Use was captured.

## Changed work
- crates/spark-core/examples/inspect.rs, scripts/megaworld-compact-clearance.mjs, docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md, docs/RUNTIME_INTEGRATION_20261107.md

## Failures and blockers
All 12 terminals share one stock hologram model. Architectural differentiation, remaining Use, field entry and landing checks, and visual seam/lighting review remain open. The private revision entered normal Forerunner Extraction. The Covenant player crossed the north end of the upper floor from the western start at full vitality. Revised terminal Use and the southern/field routes still need confirmation. Direct cross-thread transfer was declined by automatic approval review; use the existing local handoff record.

## Operations and safe checkpoint
Exact validated private files are in the existing Spark Private Playtests folder. Read both repositories’ existing integration records and keep the original, installed and lower-court maps intact. Dispose independent diagnostic scratch through managed QA storage.

## Deferred requests
No new owner deferrals. The separate visual BSP authoring follow-through remains in BSP_WORKSHOP.md and the previous local checkpoint.
