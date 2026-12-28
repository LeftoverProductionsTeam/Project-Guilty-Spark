# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: bf24fa46 installed, same-path room recovery through solo gameplay passed. 886073d1 installed, with native solo Survival gate timeout return and death unlock verified. 8cb72407 installed and verified through direct CE to MCC Slayer play and stop. QA disposed. Installed 8183be77 passed the external Survival edit through gameplay. Earlier f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 148 verified, 322 incomplete, 5 blocked, 0 deferred.
Next action: Completion-first mode. Both original and unavailable B40 material room transfers passed. Two local peers passed both waves and a reward in the B40 material room. Keep legacy Zombie and combat joins separate. Retain the existing kit and cache boundaries for later games.

## Acceptance

Keep game-specific native source builds, saved cache edits, gameplay, peer and physical acceptance distinct.

## Verified milestones

Halo 3 and ODST two-save output matched the previously played maps. QA disposed. Installed Lockout pickup edit and revision d0353e1e passed offline inspection. Gameplay open. QA disposed.  CE Blood Gulch 81764a45 converted to MCC 66098915. Forerunner f7dfe566 reported the new launcher at ticks 30 and 450. C58 retail remains open. QA disposed.

## Changed work

Installed 8cb72407 routes current CE multiplayer conversions to Play MCC build. QA and evidence only through 09c4fb33. 886073d1 fixes return passage after timeout. Native group flags and compiled linkage checked. Prior 46dc2308 stalled at X 0.225 on return despite nonautomatic activation. Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139.

## Failures and blockers

Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Immediate Save after Workshop example remained dirty once. Keep that reproduction separate. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Group remaining checks for tracked VR placement (desktop CTF and paired scoring passed), garage boarding, passenger and last exit, two independent counter puzzles with both branches and campaign waits, independent Workshop and pasted switch/door sets, grouped vehicle, switch and pickup replacement, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and non-flat passage patrol, sloped bend and return, passage materials, edited squad transfer and co-op checks, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Check Latest identity before resuming. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. No pushes authorized. No active Spark jobs.

## Operations and safe checkpoint

Historical details, outstanding checks and local storage records remain in 09c4fb33:docs/ACTIVE_TASK.md. Keep the existing master ledger, compatibility matrix and creator guide authoritative. Use the owned disposable QA workspace and existing shared guard. No changes to Previous, original content, projects, saves or settings. No pushes.

## Grouped Windows check

Prior timer, door, room transfer, unavailable shader and storage receipts retained in ee8ef311:docs/ACTIVE_TASK.md.

Installed bf24fa46 required the destination shotgun even at an identical loose tag path. Missing shader recovery named the B40 source. Cancel, Retry, replacement, Undo/Redo, Save, restart and native BSP readback passed. Solo Forerunner released one shotgun at tick 90 and both wave 2 enemies spawned at the edited positions at tick 168. MCC13 ed9ae656 / 2f3ffcbf.

Build Latest.bat passed on bf24fa46, SHA-256 0b1e743c98cc389d20c0fea678f4fd44d449d611236a052790950d741cf7a0e0. Latest 4 files 73,283,197 bytes (−3). Previous absent. Release compile 419 s, updater 445.594 s, 3816 MiB peak job commit, 2,107,307,619 peak temporary bytes. No retained build target. Installed survival-materials 198.256 s, 4374 MiB editor job peak commit, 575 MiB desktop VRAM delta, 1,508,125,551 peak temporary bytes. Source monitoring scope 338,947,278 bytes. Both disposed. No separate installer.

Installed bf24fa46 transferred a saved room with the original B40 shader and four dependencies. Independent destination import, Undo/Redo and reopen passed. H1A and Invader confirmed two different floors in the compiled BSP. Solo Forerunner ran both waves and the reward on 19ccecf4 / 0979b26f. 193.595 s, 5690 MiB peak editor job commit, 498 MiB desktop VRAM delta, 1,478,804,508 peak logical temporary bytes. Source monitoring scope 338,951,184 bytes. Disposed. No rebuild.

Preview 35 on installed bf24fa46 passed private campaign checks for revised MCC Outskirts 278e65da, Sierra 117 23b1eab6 and ODST SC100 191c0de8. See COMPATIBILITY_MATRIX.md#installed-campaign-checks-on-preview-35 for exact hashes, scope, resource peaks and cleanup. Retain the earlier prop observations separately. No additional release build.

Installed bf24fa46 transferred a B40-shaded room to Survival. H1A and Invader verified both shaders and both starts. On MCC13 b896e446 / 86ea3a0d, two private Forerunner c7af86f6 processes agreed on three Grunt identities, wave starts at ticks 66 and 159, deaths at 69, 165 and 174, and the single reward at 90. Both players lived through tick 870. Same PC, one-life script, stock enemies. The corrected private Direct Link run took 217.407 s, editor job peak commit 4410 MiB, desktop VRAM delta 501 MiB, temporary logical peak 2,336,419,018 bytes and source scope 338,965,372 bytes. All disposed. No build or new compiler cache.

Installed bf24fa46 inserted and replaced a saved preset in prepared Survival. Undo/Redo and reopen kept both links on wave four. H1A and Invader confirmed 1/2/1/2/2. On f9b024a8 / e3501f36 both local Forerunner c7af86f6 clients agreed on all eight stock Grunt identities and deaths, wave four clear at 366, one shotgun at 390 and wave five at 456. Door motion not measured. Guarded 183.372 s, 3295 MiB editor job peak commit, desktop VRAM delta 620 MiB, temporary logical peak 2,327,915,101 bytes, source scope 338,976,224 bytes. Disposed. No new release build or compiler cache.

Spark bf24fa46 and Forerunner c7af86f6 passed a same-PC late join on MCC13 112e6940 / 5a66c74c. One shotgun matched on all 14 shared ticks from 1770 to 2160. Both clients identified both wave-five Grunts and recorded their deaths at 1839 and 1848. First check compared different ticks (229.923 s, 2,328,007,783 bytes peak). Aligned check 224.119 s, editor job 3104 MiB commit, VRAM delta 633 MiB, peak 2,327,951,346 logical bytes. Both disposed.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
