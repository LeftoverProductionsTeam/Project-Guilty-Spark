# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: Installed f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 79 verified, 391 incomplete, 5 blocked, 0 deferred.
Next action: Completion-first mode. Single agent only, freeze new development and upstream integrations, reuse verified results. f05b517a guarded passes: 23 viewportAssets, tsc (439/1222 MiB), 7 native CE/MCC core tests (85.05 s, 5668 MiB, unrelated angled join ignored), 5 desktop stock_match_ tests (162.55 s, 2974 MiB, sampled link 917 MiB). All temporary outputs disposed. Latest updater passed f8367908. C38-invader, C38-native-ui and C38-revisions verified from C38 and C40 desktop receipts. C38-watching automatic reconnect unproven because test called watch_start. NAR-preservation verified from two native asset and C55 import integrity records. C39-shared-build verified from C39 and C42 frozen native snapshots. C37-revisions verified from native integrity, restoration and compiler readback. C50-workspace-polish verified from C50 and C54 native layout acceptance. C50 custom tag rename three source checks passed, original private native receipts unavailable. CE vehicles paused at admission (8077 MiB commit headroom). C36-roundtrip verified from exact C36 and C37 native receipts. C50 bounded preview acceptance corroborated with native C51, C71 and resource recovery receipts and 32 focused tests at 10fd28a4. P5-06 recorded 67 focused tests and types. Installed ce-objective-groups passed including edited start and weapon, King scoring and teleportation. See COMPATIBILITY_MATRIX.md for evidence, four-game tool comparison and open gameplay limits. Do not repeat this batch. Race and Oddball scoring still separate. 5 floorSnap tests passed (221 MiB peak commit, 61857 logical QA bytes peak, disposed). Race (3 tests, 386 MiB peak commit, 1050919 logical QA bytes peak) and multiplayer setup (25 tests, 324 MiB peak commit, 813583 logical QA bytes peak) passed and disposed. At c6a9b0f5 nine powerups tests passed (266 MiB peak commit, temporary peak 179420 bytes disposed), prior type check unchanged. Reuse installed 7deb8d8a 27-second batch test. Vehicle batch complete. See COMPATIBILITY_MATRIX.md for timings and hashes. CE arena powerups passed 32 edited timers and both live windows. ce-source-pickup and mcc-spawn-copy passed, including preserved hashes. Type check passed. Reuse P03-009 receipts. No MCC gameplay claim. Installed mcc-h2-crate and mcc-crates passed six-axis copy and readback on Zanzibar, Salvation and SC100. MCC Halo 2 mcc-h2-loadout passed installed Old Mombasa override editing, full placement and palette comparison and original hash. Guard cleaned up. Installed mcc-paired-edits passed on Zanzibar, Salvation and SC100 across 1,091 placements. QA disposed. No gameplay proof for these three copies. mcc-h2-revision passed a second copy with plasma pistol Ready time and Forerunner offline inspection of all four BSPs (278e65da802f). Reuse C34-all-runtimes evidence. No new release. 15 forgePlacement tests passed under single-file guard 3ddee6c8 (369 MiB of 512, temporary peak 1069862 bytes disposed); installed acceptance still pending. No repeat of accepted placement checks. Paired CE copy launch passed on f8367908 with manual Blue selection. Reuse ce-copy-pair f4266709. See COMPATIBILITY_MATRIX.md for the failed adjacent layout. The opposite-team repair preference passed 26 focused frontend tests including type checking (QA 4.728 seconds, peak job commit 1197 MiB, peak temporary bytes 1984280 disposed). Confirm the second Edit player start opens Blue automatically at the next grouped release. Installed firefight-zones verified two-wave group reassignment, Undo/Redo, Save, restart and zone readback. QA disposed. Keep gameplay open. Installed f8367908 Relay Sweep c3294d20 passed H1A build and reversed two-zone routing readback. Prior 3ec4a5b0 co-op victory is distinct. Installed firefight-room passed one prepared room transform, joint Undo/Redo, Save, restart and revised source export. Set a valid sky first. Reuse 57145f5d. Installed firefight-room-play passed H1A compile, export and private D3D11 two-wave combat for the moved room (f18f80aa). Installed firefight-supplies 702cbe5d and survival-supplies 3d4367f3 passed solo wave-clear drops in private D3D11, no pickup use or physical door passage inferred. See CREATOR_HANDOFF.md. QA disposed. Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Immediate Save after Workshop example remained dirty once. Keep that reproduction separate. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Group remaining checks for tracked VR placement (desktop CTF and paired scoring passed), saved populated sets with unavailable shader recovery and cancellation, Select last drop and repeated prepared round revision and mid-round preset placement, return door passage, player-death actions and Firefight room transfer to Zombie Survival, garage boarding, passenger and last exit, two independent counter puzzles with both branches and campaign waits, independent Workshop and pasted switch/door sets, grouped vehicle, switch and pickup replacement, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and passage patrol, sloped bend and return, passage materials, edited squad transfer and co-op checks, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Check Latest identity before resuming. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. No pushes authorized. No active Spark jobs.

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
