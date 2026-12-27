# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: Windows Latest 10e54457c20debd7afb712f21affa59a30ab3bc8, CE609 painted join d0d13f10 rendered spawn. Changed source fccc80a8 private crossing starts and optional Warthog, 445d8e2a CPU checks, 15345e4c co-op schedule round trip. 4ed185fd Workshop sets and direct joins passed six in-memory groups. 95f9532b–03646792 campaign and crew source checks passed, native tests pending. 973107d9 slopes, 33f07989 returns, 3c258890 patrols, c8d51b10 approaches, 6302e82f set copies, 65df26ad fights, 3ef581e7 saved materials, d2c2e4be terrain clipboard, 243c2f2d squads, 6ffbe51e staged fights f133a120 intermediate travel 8afe3a2f joins a42da0e3 reward bindings 3bdd8974 pickup placement 5171fb43 grouped tag substitutions 2fe1b187 independent door copies 4b25718b populated saved sets e317b370 multiplayer marker reuse d27ab9b1 CTF bases 1913012f team swaps e84a60e0 saved material recovery f74549c4 unplaced object recovery 23230f63 grouped model replacement 15917c0e campaign roster substitutions 00add8d1 selected stage transfers 3ef703f8 conditional device copies ed4197a7 campaign garage events 8aec9157 supply scheduling 7a6bff58 round-specific wave events (Rust parse only) 0637bfd5 saved survival room transfer 2cb1c8c7 Workshop enemy zones b5a40af6 saved room group assignments 0cb0e2aa automatic round refresh 5554714a saved wave insertion 8aed223b timed door transfer and survival outcomes (Rust parse only) with simulated imports and fitted passage path checks passed in memory. Installed checks pending. See COMPATIBILITY_MATRIX.md. Ledger 58 verified, 412 incomplete, 5 blocked, 0 deferred.
Next action: Streaming Mode remains active until Pat explicitly disables it. Below-normal, two helpers maximum and one compiler worker. No GPU sessions, gameplay, benchmarks or release packaging. Continue lightweight engineering. After streaming group the queued Rust campaign tests, kit seating, selective exit, transferred campaign weapon/equipment rewards, joined transition, intermediate arrival and timed retry, staged fight, selected stage ranges with entrance overrides and timed retry, squad and fight roster substitutions with independent rewards, squad transfer and AI-only weapon verification, desktop and VR CTF bases including team swaps and flag omission, spawns and captures, copied teleporter and hill groups, Race and Oddball ordering, saved populated sets with unavailable shader recovery and cancellation, Workshop zone transform and wave routing, saved enemy zone group assignments, Select last drop and prepared round revision and mid-round preset placement , timed door passage, Rust survival_result test and victory versus failure actions and Firefight room transfer to Zombie Survival, native round event tests, single-wave boundary and round 3 set transition, Firefight and Zombie Survival wave pickups before and after clearance, garage boarding, passenger and last exit, two independent counter puzzles with both branches and campaign waits, independent Workshop and pasted switch/door sets, grouped vehicle, switch and pickup replacement, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and passage patrol, sloped bend and return, Workshop set and co-op checks, crossing tests, guarded Windows installer and Latest, then the changed private host and traversal. No active operations. No push.

## Acceptance

Longest Tag editor DDS replacement, source accept, reopen, CE compilation and native Forerunner capture passed. See CREATOR_HANDOFF.md for exact scope.

Artwork review controls and DDS conversion passed focused checks. See CREATOR_HANDOFF.md for packaged coverage and remaining gameplay checks.

From 54132ec9, isolated the Monitor menu and kept open Outliner content with its warm editor. Nine browser checks passed after aligning two old test expectations with existing layout and opacity. Guarded Windows build and three packaged runs passed and disposed. No active operations. Campaign editor returns took 139–146 ms. One Map Library switch took 228 ms.

Workspace performance from 635bc934. Async thumbnail linking, scroll snapshots and indexed sound tags. 19 unit tests, two browser checks and both guarded desktop runs passed. First campaign library click took 303 ms. All operations finished and QA storage disposed.

Performance pass from 847166f9 restored MCC a10 render geometry, removed temporary lighting buffers and reused map thumbnails. Nine native tests passed, one ignored. Guarded build and desktop checks completed and disposed. No active runs. Workspace timing remains variable. Full prior checkpoint and open acceptance criteria remain in git at 635bc934:docs/ACTIVE_TASK.md. Earlier excerpts below are historical.

8b21e2c9 retains original indoor light. 9772a16d passed GL, D3D11, Vulkan and corridor legibility. New emissive transport remains open.

CE donor recovery and explicit tag precedence passed. Shared guard and cleanup passed. Preserve ThreeMap-Retry. See CREATOR_HANDOFF.md.

Open desktop gates include cross-map placement, bitmap swaps and integrated regional visuals, HUD, guidance and terminal Use.


## Verified milestones

### Windows throughput and verification

Baseline from checkpoint hashes for 81ccc3f5..e8caeb57 was 10 distinct promotions over 19 commits. e8caeb57..f20cf327 had one promotion over 12 commits, 84% fewer per commit for one interval. This proxy excludes failed builds and depends on commit size. Target roughly 65% fewer across successive groups. Record attempts, promotions, build times, guard peaks and outstanding verification with each group. Use focused tests between batches. Rebuild early for architectural, compatibility or significant regression risks.

Build Latest.bat f20cf327 exited 0, release 465 s, web 6.52 s. EXE SHA256 7ca817264cf2775e6c6d30226eaa57fd6fc8646b2136eb989366b1e7507f89bb. Temporary NSIS SHA256 0e84f3282adf7b60b5dab62ec45499a60e38a620acc61e14a5ff596451004f7a. One rustc peak 3531 MiB paged, 2976 MiB resident. Whole compile and link peaks pending next necessary build. Uncapped builds still require 8192 MiB available RAM and commit, stop below 5120. Only capped offline core check uses 4096 admission, 2048 floor and 2048 job cap after 2039–2040 MiB peaks. CPU cap recovery under real sustained contention remains unverified.

Installed projectile group 333 s, peak job commit 4232 MiB, sampled gameplay tree 4230 MiB private and 2819 MiB summed working sets, minimum available RAM/commit 11375/14768 MiB. CE cache 47a89b8619b0604f4cdc1e83e9a460f3408ac6620ad1a7caa46af90a63d540f6 rendered on edd7a52e D3D11. Power-up group 16 s. Both disposed. Draft CSS loaded in isolated WebView at 1480 px header width verified 38 px bar, 78 px monitor and clear actions and drawer in Start here and Map library. Packaged CSS acceptance pending.

Regional HREC import (Forerunner a39aee1b4f). src/hrecTake.ts and focused tests. Private MegaWorld f115c611 imported, encoded, reopened and sought across both cuts. Temporary stage removed. See Forerunner TEST_EVIDENCE.md. Installed editor UI acceptance pending. Next check the desktop timeline on a changed take.

- Creator Studio links scenario tools and solo playtesting. Six browser checks, Invader scripts and four core checks passed including read-only c0837526. No new playable export or headset run.

- Simulated controller rays selected a terrain instance through the World Outliner, cleared desktop library filters, placed a sound emitter, and exercised terrain, encounters, mission edits, Save and Undo/Redo. The grouped workspace picker opened Build & playtest on the same map with the mocked active build still visible. Refused headset entry, BSP portal and desktop build target regressions passed.


## Changed work

- Owner visual acceptance remains failed. Local f4e9b0be pins Latest 0b07627d / 0e360646 with 12 physical controls and private c0837526 / 3ebc17a6 with two physical consoles and ten invisible script anchors. Both have long corridors. The earlier native overhead and layered precompile preview show the issue.

- Atlas supports direct XY/XZ drag and centered turns. Native routes extend in the viewport, including handles for appended points. Travel lines use the clearance checker’s movement order. Production web build, 32 unit tests and five focused browser tests passed. Native map and flight gameplay remain open.


## Failures and blockers

- The immersive session is tied to the active map viewport. Project creation and switching, external asset discovery, advanced tag and material work, animation, Live Link and packaging still use desktop. The revised palette has no physical headset acceptance yet. Native compile and Forerunner gameplay were outside this frontend verification.

The recipient trial verified files and setup, with gameplay evidence still covered separately in the Forerunner contract. The repair used the local Windows host and sealed preview.8. Clean Windows, upgrade/rollback and supported Linux/macOS package gates remain open. The prior Ice Fields recut trial still needs an entrance correction near (794.51, −13.29, −15.70). Existing ledger requirements remain active.


## Operations and safe checkpoint

- 4717ed6f guarded Windows builds and both isolated material tests completed. Scratch disposed. No Spark job pending. No release rotation or publication.

- 2b1e0e93 installed and hash checked. 74d7aab1 adds test coverage and earlier reporting without changing the executable. Edge cross-project saved tunnel and stairs workflows passed. No Spark job remains active. The shared guard retired private runs after contention. No new authored wave-two or MegaWorld viewport acceptance. Ledger references validated for 475 IDs, 25 prompts, 47 lettered tests, 35 supplements and 34 directives.

- Inspector materials and lighting (base 640653ef): Details now uses the same project bitmap edits for picked surfaces and objects. Shared tag follows the current selection and clears for a player spawn. Windows debug 0905382c970d on Xbox Prisoner read and previewed a bounded local PNG, cleared it and verified selection follow. Input SHA-256 50740d89600b7fa53613ced764fa6e688434a8132948224658bf1ed07662aa3d matched. The GPU draft rejected BSP 1 shader 3891594879 and native baking was correctly disabled. The Inspector now checks the existing opaque-material requirement before enabling the preview. Browser checks cover the prerequisite message, existing bitmap swaps with Undo/Redo and Save, and the native bake routing. External files preview the base texture only. Next: return to the existing VR checkpoint.


## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
