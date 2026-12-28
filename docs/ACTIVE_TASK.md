# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: 43940cc4 installed. bf24fa46 installed, same-path room recovery through solo gameplay passed. 886073d1 installed, with native solo Survival gate timeout return and death unlock verified. 8cb72407 installed and verified through direct CE to MCC Slayer play and stop. QA disposed. Installed 8183be77 passed the external Survival edit through gameplay. Earlier f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 148 verified, 322 incomplete, 5 blocked, 0 deferred.
Next action: Completion-first mode. Both original and unavailable B40 material room transfers passed. Two local peers passed both waves and a reward in the B40 material room. Keep legacy Zombie and combat joins separate. Retain the existing kit and cache boundaries for later games.

## Acceptance

Keep game-specific native source builds, saved cache edits, gameplay, peer and physical acceptance distinct.

## Verified milestones

Halo 3 and ODST two-save output matched the previously played maps. QA disposed. Installed Lockout pickup edit and revision d0353e1e passed offline inspection. Gameplay open. QA disposed.  CE Blood Gulch 81764a45 converted to MCC 66098915. Forerunner f7dfe566 reported the new launcher at ticks 30 and 450. C58 retail remains open. QA disposed.

## Changed work

Installed 8cb72407 routes current CE multiplayer conversions to Play MCC build. QA and evidence only through 09c4fb33. 886073d1 fixes return passage after timeout. Native group flags and compiled linkage checked. Prior 46dc2308 stalled at X 0.225 on return despite nonautomatic activation. Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139.

## Failures and blockers

Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Immediate Save after Workshop example remained dirty once. Keep that reproduction separate. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Group remaining checks for tracked VR placement (desktop CTF and paired scoring passed), two independent counter puzzles with both branches and campaign waits, independent Workshop and pasted switch/door sets, grouped vehicle, switch and pickup replacement, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and non-flat passage patrol, sloped bend and return, passage materials, edited squad transfer and co-op checks, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Check Latest identity before resuming. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. No pushes authorized. No active Spark jobs.

## Operations and safe checkpoint

Historical details, outstanding checks and local storage records remain in 09c4fb33:docs/ACTIVE_TASK.md. Keep the existing master ledger, compatibility matrix and creator guide authoritative. Use the owned disposable QA workspace and existing shared guard. No changes to Previous, original content, projects, saves or settings. No pushes.

## Grouped Windows check

Prior builds, storage measurements, room recovery and five-wave Survival receipts remain in 561a1caa:docs/ACTIVE_TASK.md.

Installed Spark 43940cc4 passed garage connection, Undo/Redo, Save, reopen and CE compilation. The original A10 door SHA-256 stayed 7ba01243af80e594f284992b39b4125095e39e7f4c702c8c87674b6c19fabdf8. Forerunner 7a016037 rendered spawner_review@ce 983a0536f81454ed0d451f85fad45ae8b06e6e7010bedfd8095b941367498b7c. Door below 5% at tick 76. Marines boarded the same Pelican in seats 1 and 2 at 126. Four- and eight-second drop-offs cleared seats at 267 and 405. Door above 90% at 196 and 316, below 5% at 451 and 511. A test cue reseated the first passenger at 541 and requested exit at 661. Matching seat and door samples confirmed open at 631 and closed at 781. No cue changed the door. Installed copy test on CE 9e0e2a1809de76d763f53cf5e80223465966c88a9695eb19c6514ddddec08835 and Forerunner c6cbbb83. Outliner Copy and Paste with connections duplicated one door and two events. Moving both copies, Save and reopen preserved the original pair. Both closed at tick 76. Only the original opened with Pelican slot 0 occupied at 196 and 316. Both closed at 451 and 511. A test cue boarded a passenger on the second Pelican in slot 1. Only the copied door opened at 631. Both closed by 781. Door position readings used below 5% and above 90% travel. Solo test only.

Windows Build Latest.bat --no-pause with private NSIS verification. First 561a1caa resolved the missing A10 model. CE 484d1b8d built, both Marines boarded, but no open reading at 196 or 316. Uppercase driver unload failed. Corrected the test and used a rearmed native position group for exclusive garage pairs. Three guarded core tests passed in 68.136 s including build, peak temporary 571415095 bytes.

561a1caa and 43940cc4 release compilation 419 and 402 s. Overall 463.859 and 441.080 s, peak commit 3801 and 3785 MiB, temporary logical peaks 2215845555 and 2214148638 bytes. Latest four files 73283197 → 73406089 → 73378449 bytes. Previous absent. No retained QA target or installer. Latest SHA-256 459f053f5b38ec68dd5ddb30fffaa48fadcf7e63a9a6e2174ec4954b8ed31e7b, matching private NSIS build 17308263 bytes e828e2a89b9f0098030ed0c950e71738f37dd722642f0e71efa9afb8150734cd. No clean-machine install claimed.

Installed QA seconds / peak temporary logical bytes, disposed. First selection attempt 158.789 / 353906731, missing model 243.814 / 492666356, first runtime 275.871 / 1937662886. 43940cc4 pilot 276.750 / 1937822560, held open but pilot stayed aboard. Passenger pair 277.974 / 1937989627, peak editor job commit 3563 MiB, desktop VRAM delta 372 MiB. Runtime 7a016037af73df210e0f930f8586224d3b6194c386f80dea38fa412fcd1905f1. Frame ae50af17c5033beb85ed93a1ef69d8ee6415bbfd5733f8b066b28fc56ae83a62. Both actor IDs still alive outside at tick 855.

Two pairs, separate installed Forerunner c6cbbb83dfd4b12176a9b842e5b1901ef3435f50146cdd26b7e8d49218f50d62, frame 115a0ae9567f64a776bea09b20c7c478ceb062d4f96cb6fffe61677301a4956e. Guarded 270.274 s, 3883 MiB peak editor job commit, desktop VRAM delta 363 MiB, peak temporary logical bytes 1938228677. QA disposed. No new release build.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
