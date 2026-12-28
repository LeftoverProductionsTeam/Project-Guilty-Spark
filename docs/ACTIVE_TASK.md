# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: 886073d1 installed, with native solo Survival gate timeout return and death unlock verified. 8cb72407 installed and verified through direct CE to MCC Slayer play and stop. QA disposed. Installed 8183be77 passed the external Survival edit through gameplay. Earlier f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 148 verified, 322 incomplete, 5 blocked, 0 deferred.
Next action: Completion-first mode. Run one grouped Build Latest and installed survival-materials. Verify explicit same-path local weapon choice and original shader identification through restart, native readback and solo combat. Focused checks passed 73 tests and type validation. Installed acceptance pending.

## Acceptance

Keep game-specific native source builds, saved cache edits, gameplay, peer and physical acceptance distinct.

## Verified milestones

Halo 3 and ODST two-save output matched the previously played maps. QA disposed. Installed Lockout pickup edit and revision d0353e1e passed offline inspection. Gameplay open. QA disposed.  CE Blood Gulch 81764a45 converted to MCC 66098915. Forerunner f7dfe566 reported the new launcher at ticks 30 and 450. C58 retail remains open. QA disposed.

## Changed work

Installed 8cb72407 routes current CE multiplayer conversions to Play MCC build. QA and evidence only through 09c4fb33. 886073d1 fixes return passage after timeout. Native group flags and compiled linkage checked. Prior 46dc2308 stalled at X 0.225 on return despite nonautomatic activation. Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139.

## Failures and blockers

Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Immediate Save after Workshop example remained dirty once. Keep that reproduction separate. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Group remaining checks for tracked VR placement (desktop CTF and paired scoring passed), mid-round preset placement, garage boarding, passenger and last exit, two independent counter puzzles with both branches and campaign waits, independent Workshop and pasted switch/door sets, grouped vehicle, switch and pickup replacement, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and non-flat passage patrol, sloped bend and return, passage materials, edited squad transfer and co-op checks, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Check Latest identity before resuming. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. No pushes authorized. No active Spark jobs.

## Operations and safe checkpoint

Historical details, outstanding checks and local storage records remain in 09c4fb33:docs/ACTIVE_TASK.md. Keep the existing master ledger, compatibility matrix and creator guide authoritative. Use the owned disposable QA workspace and existing shared guard. No changes to Previous, original content, projects, saves or settings. No pushes.

## Grouped Windows check

Latest 886073d1 SHA-256 c3e19c78968430412bc2c8e9bdb60b5c85df6306e4e64ab02833e7f60b1ea021, four files 73,283,200 bytes (+26,608). Previous absent throughout. Focused Rust test passed, 77.353 s, 556,116,239 peak temporary bytes. Build Latest 426.934 s, 408 s release compile, 3806 MiB peak job commit, 2,099,164,621 peak temporary bytes. Installed survival-door 178.225 s, 3043 MiB peak measured editor job commit, 527 MiB desktop VRAM delta, 1,469,859,910 peak temporary bytes. Guard source scope 338,906,983 bytes. All temporary outputs disposed including target cache. No separate installer run.

Installed 886073d1 passed two saved timer revisions, 3000 → 7000 → 5000 ms, with Undo and Redo of the timer and preparation at both edits. Reopening retained one generated round module with both wave limits at 150 ticks. H1A built ee1b6c46 / 32035fb8. In Forerunner f7dfe566 the Grunt appeared at tick 66, the player was held through tick 210 and crossed at tick 240, 60 ticks later than the three-second run. The wave-clear shotgun stayed hidden. The first assertion had counted the spawn timeout as a wave timeout. Corrected the test to check the zero-living condition. 147.057 s, 3078 MiB editor job peak commit, 468 MiB desktop VRAM delta, 1,469,695,044 temporary bytes at peak, disposed. Same installation, no rebuild.

Installed Spark 886073d1 transferred a Firefight room into Zombie Survival. A zone and linked weapon survived a restart, local substitution, wave reassignment, Select last drop, move, Undo, Redo and reopen. H1A MCC13 c4d2e4f5 / c064df36 ran on Forerunner 1c0b1a90 D3D11. The first Grunt died at 78, the replacement shotgun appeared at 90 and both reinforcements arrived at 168 at their compiled XY positions. Solo stock actors only. Installed survival-room used 166.318 s, 2954 MiB peak editor job commit, 468 MiB desktop VRAM delta and 1,469,758,681 peak temporary logical bytes. Source monitoring scope 338,927,483 bytes. Guard disposed temporary output. Latest unchanged at 73,283,200 bytes. No release build or new compiler cache.

Installed 886073d1 saved a Firefight room with B40 floor shader dependencies. In a library without the source, Cancel preserved the project and history. Retry and local replacement retained the wave 2 zone and wave 1 reward through Undo/Redo, restart, H1A and Invader BSP readback. Forerunner 1c0b1a90 ran both waves on 5ffd31ca / fe3221ae. Solo stock actors only. 197.376 s, 4294 MiB peak editor job commit, 543 MiB desktop VRAM delta, 1,512,498,346 peak temporary logical bytes. Source monitoring scope 338,940,507 bytes. Disposed. No new build.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
