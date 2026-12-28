# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: ebed13e2 installed and matched. See COMPATIBILITY_MATRIX.md for private NSIS, immediate save, restarts and release metrics. bf24fa46 installed, same-path room recovery through solo gameplay passed. 886073d1 installed, with native solo Survival gate timeout return and death unlock verified. 8cb72407 installed and verified through direct CE to MCC Slayer play and stop. QA disposed. Installed 8183be77 passed the external Survival edit through gameplay. Earlier f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 152 verified, 318 incomplete, 5 blocked, 0 deferred.
Next action: Completion-first mode. Use COMPATIBILITY_MATRIX.md for exact hashes and remaining switch, vehicle and co-op boundaries. Installed ae01d4e3 replaced two linked shotguns together with one B40 Needler import. Undo/Redo, Save, restart, native compilation and both drops on two local peers passed. C41 CE609 c680d61e passed grouped vehicle replacement, two masks and one active vehicle over 40 samples. Both return trips passed. CE609 90a62e8f grouped switch activation and return passed recorded sample replay. Original timing check failed. QA disposed. C33R transfer verified. C41 early cancel and retry passed CE609 6c778c8e. QA disposed. C41 cross-map paste, restart and both peers passed MCC13 5529778c / 64d3241d. QA disposed. P8-02 safe CE import passed. ce-delivery verified both versions, conflict safety and return through saved folders. QA disposed. NEW-003 and Living-02 passed. QA disposed. Lockout e7e875a1 swap and pickup passed private Preview 65 after 64 failed. Latest 6b5b71f5 now matches the tested files. QA disposed. See COMPATIBILITY_MATRIX.md. ODST SC100 c6f8e53d passed two saves and visual review on Preview 55. QA disposed. Both original and unavailable B40 material room transfers passed. Two local peers passed both waves and a reward in the B40 material room. Keep legacy Zombie and combat joins separate. Retain the existing kit and cache boundaries for later games.

## Acceptance

Keep game-specific native source builds, saved cache edits, gameplay, peer and physical acceptance distinct.

## Verified milestones

Halo 3 and ODST two-save output matched the previously played maps. QA disposed. Lockout revision d0353e1e inspected offline. See COMPATIBILITY_MATRIX.md for played swap.  CE Blood Gulch 81764a45 converted to MCC 66098915. Forerunner f7dfe566 reported the new launcher at ticks 30 and 450. C58 retail remains open. QA disposed.

## Changed work

Installed 8cb72407 routes current CE multiplayer conversions to Play MCC build. QA and evidence only through 09c4fb33. 886073d1 fixes return passage after timeout. Native group flags and compiled linkage checked. Prior 46dc2308 stalled at X 0.225 on return despite nonautomatic activation. Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139.

## Failures and blockers

43940cc4 saved and rotated the wired room twice. Joining the second at X −31.75 produced a degenerate triangle. Native cardinal fix aligns with editor, no mesh checks relaxed. Test sessions disposed.

Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Earlier immediate Save stayed dirty once. Candidate ae01d4e3 passed immediate Save, two clean restarts and Undo/Redo. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Remaining checks include tracked VR placement, cross-project switch paste, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and non-flat passage patrol, sloped bend and return, passage materials, remaining patrol transfers, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Check Latest identity before resuming. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. Another remote-tracking push update at b17ae514, origin unknown. No pushes authorized.

## Operations and safe checkpoint

Historical details, outstanding checks and local storage records remain in 09c4fb33:docs/ACTIVE_TASK.md. Keep the existing master ledger, compatibility matrix and creator guide authoritative. Use the owned disposable QA workspace and existing shared guard. No changes to Previous, original content, projects, saves or settings. No pushes.

## Grouped Windows check

Build Latest, installer, both garage tests and storage receipts retained in 48724f42:docs/ACTIVE_TASK.md. ae01d4e3 corrected native geometry, QA disposed.

Installed 43940cc4 authored a timer and conditional sequence in Logic / Events. Two Outliner pastes of a door and trigger, Undo, Redo, repositioning, changing the second copy’s starting value, Save, reopen and CE build passed. Forerunner c6cbbb83 rendered aae1b4d6332d76bcf75a5d23ad4427c11ef0af8c2c637e7a44b3401196e53700. Counters started at zero, doors powered, only the first copy contained the player. The original waited at 1, the first copy reached 4 and the second reached 7 through Otherwise. Only the first copy lost power by tick 241. All three counters matched at 301. Read-only observations in solo play. No late entry, co-op or saved Workshop set inferred.

Runtime c6cbbb83dfd4b12176a9b842e5b1901ef3435f50146cdd26b7e8d49218f50d62. Frame 946b489823a3881d43583c9ab67e25f2920039c4ae1d96ab566e75c9e4079835. Guarded 246.082 s, peak editor job commit 3713 MiB, desktop VRAM delta 402 MiB, sampled logical temporary peak 1929426049 bytes. QA disposed.

Installed Spark 43940cc4 copied stages 2–3 of a three-stage CE fight, changed both groups to Grunt Majors with forerunner/be_native/technology_grunt, retained the separate ammo reward and linked the destination area. Undo, Redo, Save, reopen and a timer revision to 0.75 s passed. Source campaign unchanged. CE cc7cd098 contained both new actor weapon references. Forerunner 00f628d7 host and guest each showed a living enemy holding the selected weapon in its current slot at ticks 30 and 390. First enemy death at 72. Guest inside at 360, host outside, reinforcement visible on both at 387. Both reached 630. Same-PC co-op only.

Campaign transfer run seconds / peak temporary logical bytes. e0f0c20c 133.334 / 2369878032, 4118c8cd 131.960 / 2370186861, 45f60f59 131.967 / 2345775823. See matrix for missed samples and host respawn. cc7cd098 137.604 / 2351508305, peak editor job commit 3313 MiB, VRAM delta 427 MiB. All disposed. No new release, no retained QA target.

Installed 43940cc4 passed overhead placement with scenery edits in MCC Zanzibar, Salvation and SC100. All 1091 placements read back. See COMPATIBILITY_MATRIX.md for separate hashes. No play claim on these copies. QA disposed.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
