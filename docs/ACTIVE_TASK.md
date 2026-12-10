# Active engineering checkpoint

Task: Verify the compact editor and complete the Covenant Spirit handoff in Forerunner’s existing MegaWorld map.
Status: Editor checks passed. Northern Deploy, empty return and recall passed. Occupied departure remains open.
Starting revision: d2cfd24a on local master.

## Editor acceptance

- Focused browser checks covered compact Map Library, Outliner docking, slow onboarding, opening a map directly from onboarding, and existing shared numeric tag batch review, validation and output copies.
- Updated the stale onboarding test to check the current Build a map task. Commit db030c33 changes tests/ui/native-contract.spec.ts. Individual tag edits still use the existing map-level Undo/Redo workflow.
- Windows Latest carries the accepted held-drag drawer handoff from c280a309 and nonblocking startup from 06bc423e.

## Spirit handoff

- The original occupied cache 38674660 stalled on home command 2 near tall pine 709. Airlift Operation c9081b58 used the same low first target. Tall pine 709 and boulder 805 lie near the original line. The exact contact object remains unconfirmed.
- Airlift Operation's northern starts faced a drop across the upper deck. The original Gear control was about 1.20 units below that deck. A LAN guest walked from the relocated northern start 1186 to Deploy at z −14.35 and activated it. The relocated Gear control was visible in-game. Its Use action remains unverified.
- The private south-pad map f5dd39a9 / f10f05bd1 cleared the west turn, landed empty inside the original return volume, started the queued recall, and accepted the guest in native passenger seat 1 after a west-side walk-up. Original BSP, scenery, volume and cache inputs remain intact.
- The occupied Spirit stayed on home command 2. At tick 18060 the center was (1330.580, 558.396, −10.904) with native ground contact, motion 0.0002 and throttle 0.201. The run ended at the configured time limit and did not reach return or banking. The exact contact on this leg is unresolved.

## Changed files and next action

- scripts/megaworld-compact-clearance.mjs adds the three pinned native replays. Invader CRC, protection and stub checks passed with byte differences constrained to scenario fields and checksum.
- docs/MEGAWORLD_PASSENGER_AUTHORING.md records the exact map and receipt pairs, LAN evidence and remaining gate. This file records the current task.
- Start from the recorded seat-1 pickup pose, check the occupied hull against nearby native collision, and retest command 3, touchdown and banking. Use the existing master ledger for Sidewinder–Timberland graded road work after accepting the transport.
- Runtime ad6960b2 was reused. Latest was not promoted. No pushes.
