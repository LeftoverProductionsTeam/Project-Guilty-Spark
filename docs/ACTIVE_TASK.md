# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: 84d702c3 installed. Matching private NSIS packaged and checked. See COMPATIBILITY_MATRIX.md for private NSIS, immediate save, restarts and release metrics. bf24fa46 installed, same-path room recovery through solo gameplay passed. 886073d1 installed, with native solo Survival gate timeout return and death unlock verified. 8cb72407 installed and verified through direct CE to MCC Slayer play and stop. QA disposed. Installed 8183be77 passed the external Survival edit through gameplay. Earlier f8367908 passed CE objective groups, vehicles, source pickup rebuild and MCC13 direct vehicle/pickup copy readback. CE arena powerups passed 32 edited timers and both live windows. C32 remains incomplete. Classic CE 1.10 engine and two hosting rows verified from existing Windows receipts. Zero players joined. Keep matching client and startup open. 158 verified, 312 incomplete, 5 blocked, 0 deferred.
Next action: Streaming ended. Single agent. 0266e0b5 passed frontend types, studio_workshop 8/8 (111.37s, 2959 MiB peak commit, 651256333 temporary bytes), browser halo-materials and render-alpha (15.69s, 24455368 temporary bytes), core ce_rotation_checks, bsp_workshop::tests and native_operations::tests 32 passed and 1 ignored (57.44s, 3739 MiB, 519651453 temporary bytes). All disposed. b48d7c45 guarded private NSIS and playtest --verify-only passed, 336s release compilation, 367.68s total, peak job commit 3960 MiB, peak temporary 2220087816 logical bytes, monitored source 339667786 bytes unchanged. QA disposed and slot handed to Forerunner. Ledger checks 2 passed, 158 verified / 312 incomplete / 5 blocked. No promotion. 6652f6bb shape paint passed but Blender path missing before handoff, Latest stayed 84d702c3. QA disposed (423.2s, 2216952332 temporary bytes). Retry --verify-creator with SPARK_GEOMETRY_BLENDER pointing at installed Blender 5.2, then installed ce-interface, ce-server, ce-surface-view and ce-surface-groups. Living-08 corners, tiling and BSPW-interoperability portal and rotated shelf checks in COMPATIBILITY_MATRIX.md. Living-15/17/21 and P4-08 source passed. Living-21 HUD ZIP passed source. Guard stopped at 5046 MiB commit. Queue --native-tags, radio, actors, escort, Black Echo, cameras and Relay Sweep per matrix. HREC persistence passed. Installed a3a4f1b0 passed ce-drop with the meter, automatic demo-bind-pose and demo-scenery, and invader-copy through two restarts. Living-13 verified for Invader. NEW-013 broader management remains open. QA disposed. No active Spark jobs. Completion-first mode. Installed ae01d4e3 replaced two linked shotguns together with one B40 Needler import. Undo/Redo, Save, restart, native compilation and both drops on two local peers passed. C41 CE609 c680d61e passed grouped vehicle replacement, two masks and one active vehicle over 40 samples. Both return trips passed. CE609 90a62e8f grouped switch activation and return passed recorded sample replay. Original timing check failed. QA disposed. C33R transfer verified. C41 early cancel and retry passed CE609 6c778c8e. QA disposed. C41 cross-map paste, restart and both peers passed MCC13 5529778c / 64d3241d. QA disposed. P8-02 safe CE import passed. ce-delivery verified both versions, conflict safety and return through saved folders. QA disposed. NEW-003 and Living-02 passed. QA disposed. Lockout e7e875a1 swap and pickup passed private Preview 65 after 64 failed. Latest 6b5b71f5 now matches the tested files. QA disposed. See COMPATIBILITY_MATRIX.md. ODST SC100 c6f8e53d passed two saves and visual review on Preview 55. QA disposed. Both original and unavailable B40 material room transfers passed. Two local peers passed both waves and a reward in the B40 material room. Keep legacy Zombie and combat joins separate. Retain the existing kit and cache boundaries for later games.

## Acceptance

Keep game-specific native source builds, saved cache edits, gameplay, peer and physical acceptance distinct.

## Verified milestones

Halo 3 and ODST two-save output matched the previously played maps. QA disposed. Lockout revision d0353e1e inspected offline. See COMPATIBILITY_MATRIX.md for played swap.  CE Blood Gulch 81764a45 converted to MCC 66098915. Forerunner f7dfe566 reported the new launcher at ticks 30 and 450. C58 retail remains open. QA disposed.

## Changed work

Installed 8cb72407 routes current CE multiplayer conversions to Play MCC build. See 09c4fb33 for earlier QA. 886073d1 fixes return passage after timeout. Native group flags and compiled linkage checked. Prior 46dc2308 stalled at X 0.225 on return despite nonautomatic activation. Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139.

## Failures and blockers

43940cc4 saved and rotated the wired room twice. Joining the second at X −31.75 produced a degenerate triangle. Native cardinal fix aligns with editor, no mesh checks relaxed. Test sessions disposed.

Installed survival-timeout a70c6e23 passed a one-way timeout door crossing with the enemy alive and no wave-clear reward. Earlier immediate Save stayed dirty once. Candidate ae01d4e3 passed immediate Save, two clean restarts and Undo/Redo. Installed survival-sets 856f7c2e passed four one-wave rounds, third-round drop and victory reward. Seven native logic and Firefight tests passed. Remaining checks include tracked VR placement, cross-project switch paste, unplaced import recovery, mixed object substitutions and terrain paste, saved materials, populated set and fight copies, squad approach and non-flat passage patrol, sloped bend and return, passage materials, remaining patrol transfers, then the changed private host and traversal. 9558eab0, cc6c0305 and b553a06e add CE609/MCC13 original player start team/mode group edits, team coverage warnings, CE source staging and validated lookup reuse. f05b517a adds direct CE play preflight and Edit player start. Verify Latest first. Git reflog showed update by push at 15:17:17 during build to f8367908, origin not attributed. Remote tracking reflog also showed update by push to 7f57bdf0, actor unknown. Remote-tracking push records at b17ae514 and 547359c4 (Dec 28 21:02 local), actor unknown. No pushes authorized.

## Operations and safe checkpoint

Historical details, outstanding checks and local storage records remain in 09c4fb33:docs/ACTIVE_TASK.md. Keep the existing master ledger, compatibility matrix and creator guide authoritative. Use the owned disposable QA workspace and existing shared guard. No changes to Previous, original content, projects, saves or settings. No pushes.

## Grouped Windows check

Build Latest, installer, both garage tests and storage receipts retained in 48724f42:docs/ACTIVE_TASK.md. ae01d4e3 corrected native geometry, QA disposed.

Wired door sequence passed solo on aae1b4d6. See 0d308261:docs/ACTIVE_TASK.md for trace, hashes and storage.

Installed Spark 43940cc4 copied stages 2–3 of a three-stage CE fight, changed both groups to Grunt Majors with forerunner/be_native/technology_grunt, retained the separate ammo reward and linked the destination area. Undo, Redo, Save, reopen and a timer revision to 0.75 s passed. Source campaign unchanged. CE cc7cd098 contained both new actor weapon references. Forerunner 00f628d7 host and guest each showed a living enemy holding the selected weapon in its current slot at ticks 30 and 390. First enemy death at 72. Guest inside at 360, host outside, reinforcement visible on both at 387. Both reached 630. Same-PC co-op only.

Campaign transfer run seconds / peak temporary logical bytes. e0f0c20c 133.334 / 2369878032, 4118c8cd 131.960 / 2370186861, 45f60f59 131.967 / 2345775823. See matrix for missed samples and host respawn. cc7cd098 137.604 / 2351508305, peak editor job commit 3313 MiB, VRAM delta 427 MiB. All disposed. No new release, no retained QA target.

Installed 43940cc4 passed overhead placement with scenery edits in MCC Zanzibar, Salvation and SC100. All 1091 placements read back. See COMPATIBILITY_MATRIX.md for separate hashes. No play claim on these copies. QA disposed.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
