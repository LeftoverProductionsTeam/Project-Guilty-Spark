# Active engineering checkpoint

Task: Visual BSP construction from an empty project
Status: automated acceptance incomplete
Starting revision: 63eb52dd on local master
Latest verified revision: CE609 069cd7aa from Windows desktop 3b2f8b5e and Forerunner 999178dd
Next action: Exercise a creator-built two-BSP route through Construction with native switch readback, movement in both directions and an occupied clearance check.

## Acceptance
Create geometry and connections with normal desktop controls, compile native collision and lightmaps, then play the exact map. Use the same history for supported VR edits.

## Verified milestones
- Workshop fits a portal from a selected passage face, paints individual faces from a sampled material and shows slope bands. New blank projects can enter the existing QuickForge terrain workflow.
- The native validator checks the entire portal boundary and its interior. Desktop UI verified fitted portal history and Save/reopen. Simulated controller rays verified the same edit through shared project history. Forty-seven focused frontend unit tests, five focused browser tests and thirteen native Workshop integration tests passed. The Windows desktop build passed.
- On the real Windows blank-project fixture, Halo Tool accepted the source structure and baked lightmaps. Uncorrected extracted Blood Gulch source then hit the known stock Warthog gunner actor variant error in Invader. The existing reviewed seven-field correction was applied to a separate short-path copy; the same saved source then compiled and passed native cache and collision readback. Connect this build opened the Construction drawer. The exact cache entered private Forerunner Slayer, spawned a player at (32, 4, 0) and rendered frames.

## Changed work
- crates/spark-core/src/bsp_workshop.rs, crates/spark-core/src/forge_build.rs, src/bspWorkshop.ts, src/components/BspSurfaces.tsx, src/components/BspWorkshop.tsx, src/components/QuickForge.tsx, src/components/ImmersiveMapEditor.tsx, src/components/World.tsx, src/App.tsx
- src/bspWorkshop.test.ts, tests/ui/native-contract.spec.ts, scripts/test-bsp-workshop-native.mjs, docs/BSP_WORKSHOP.md, docs/MASTER_FEATURE_LEDGER.md, docs/ACTIVE_TASK.md

## Failures and blockers
General sculpting of imported BSP terrain, unified outdoor sculpt and enclosed Workshop solids in one editable source, continuous swept vehicle clearance and headset-only Construction remain open. Two-way traversal, occupied clearance, physical headset editing and multiplayer remain open. Read-only Invader verification passed through the extended-length path with the same dependency bytes. The playable fixture used a shorter path to the reviewed CE tags.

## Operations and safe checkpoint
Use the existing QA storage, reviewed source recovery, native build and offline Forerunner launch. Originals, Latest and sealed candidates remain preserved.

## Deferred requests
No new owner deferrals. The prior MegaWorld checkpoint retains 26/26 native switch-floor checks on compact b704296e and Extraction 48a18aee. Regional traversal, short cliff lightmap repair and exact Extraction replays remain in MEGAWORLD_SEAM_ROUTES_20261108.md.
