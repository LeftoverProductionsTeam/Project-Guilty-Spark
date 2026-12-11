# Active engineering checkpoint

Task: Verify the native Timberline Ice Fields return in MegaWorld.
Status: automated acceptance incomplete
Starting revision: Spark 416095b4.
Latest verified revision: Private Timberline 36d29660 and mode 6325113e pass native readback and local infantry crossings on Forerunner ad6960b2.
Next action: Stage one mobile vehicle at the original Ice Fields approach in private LAN. Drive both directions with the same occupied root and a stationary peer, then review the combined Sidewinder road.

## Acceptance

The Ice Fields return needs continuous collision and render geometry, compliant native landings, and ordinary two-way travel. The vehicle claim needs the specific occupied root, driver seat, and swept path. A peer must verify independent regional occupancy and environmental continuity.

## Verified milestones

- Installed Timberline 0b07627d passes 25 of 26 landings. BSP 11 to 10 rises 0.029881 units above the 0.001 limit.
- Exact private replay 36d29660 preserves the installed layout and Ice Fields' 112 visibility clusters and lightmaps. It grades connector BSP 10 and slides one native return trigger 0.22 units.
- Invader passed CRC, protection and stub checks. Native readback passes all 26 landings on 14 BSPs and 13 reciprocal links. Both Carousel directions still report zero.
- The same Covenant biped crossed 11→10 and 10→11 using ordinary movement at ticks 1006 and 3149, at full health and shields.

## Changed work

- scripts/megaworld-boarding-structure.mjs and scripts/megaworld-compact-clearance.mjs reproduce the pinned native repair and validate the compiled map.
- docs/MEGAWORLD_SEAM_ROUTES_20261108.md and docs/MASTER_FEATURE_LEDGER.md record the checked layout and acceptance limits. Forerunner's existing SPARK_INTEGRATION_CONTRACT.md carries the matched private map, mode and evidence handoff.

## Failures and blockers

- The old full Ice Fields bake replaced 112 visibility clusters with 22. It stays a historical control.
- The local Extraction run offered no boardable Warthog at its authored shelf. A staged stock Ghost accepted seat 0, but the trial did not take an occupied vehicle to the switch. No vehicle clearance claim or independent occupancy claim.

## Operations and safe checkpoint

Private map, mode, native readback and focused runtime receipt are at D:/Spark Private Playtests/megaworld_ice_fields_corridor_trial*. Only the existing Rust inspection example was built. QA exceeded its initial storage estimate and the recovery tool retired the owned scratch after both runtimes exited. Latest and source resources retain their original hashes.

## Deferred requests

Combined Sidewinder–Timberland vehicle acceptance, remaining regional art and simulation, and occupied Spirit departure and banking stay in the master ledger and MEGAWORLD_PASSENGER_AUTHORING.md.
