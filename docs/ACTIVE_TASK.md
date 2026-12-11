# Active engineering checkpoint

Task: Complete representative creator, installer and startup acceptance for private Windows owner review.
Status: awaiting human verification
Starting revision: c6d23081. The prior sealed Windows candidate is preview.6 at a92931b1.
Latest verified revision: Windows x64 v1.0.0-preview.8 at 917c548f. Portable 16ca38b6, installed 43833b66, native arena 08bf37bf and Share ZIP a9e43610.
Next action: Review the sealed Windows candidate with the owner. Continue the exact clean Windows upgrade, native Linux package, Apple Silicon and remaining runtime interaction gates as their test environments become available.

## Acceptance

The private optimized candidate supports the representative creator path from an owned Halo map and new project through visual editing, asset reuse, native logic, Save and reopen, compilation, Share ZIP and a real local Forerunner match.

## Verified milestones

- All nine Windows release gates passed, including 489 browser checks and 1,261 Rust tests. Cargo reported 73 ignored or opt-in tests. Package verification passed for installer, portable and source archives.
- Local Windows NSIS installation, exact three-byte Tauri marker comparison, portable and installed WebView2 startup and uninstall passed. Both isolated apps reached Start here in under one second. The deliberately mismatched payload still failed verification and the tester removed only its owned payload, shortcuts and registration.
- On the packaged preview.8 executable, the New Map dialog created Owner Review Arena. The creator edited rooms and starts, searched for and placed a native door from owned MCC b40, and added an Enter → Open trigger. Thirty-five native dependencies were copied and read back. Undo, Redo, Save and reopen passed.
- MCC Tool built cache 08bf37bf. Independent Invader readback found CRC mismatch zero, the authored 6 × 3 × 3 trigger, the manual device flag and both compiled scripts. Share ZIP a9e43610 reopened in a fresh library with the same cache hash.
- Forerunner 999178dd loaded the exact cache produced by the preview.8 executable in a private rendered Slayer match on protocol 44 and recorded four distinct player positions. The original b40 cache is unchanged.

## Changed work

- `QuickForge.tsx` keeps Share available for the saved revision that passed native review. Compiler preparation can change the generated source hash.
- `ViewportAssetLibrary.tsx` and `viewportAssets.css` keep placement recovery instructions visible above the grid. Existing browser and native authoring tests cover the controls.
- `install-windows.ps1` verifies quoted registration paths and removes the test installation after a payload rejection. Both rejection and normal cleanup were exercised. Source commits are d7fdd38b and ee451b03.
- The waypoint browser check now frames the selected point and waits for its live X handle. Test-only commit 917c548f reused the byte-identical optimized application and installer.

## Failures and blockers

- Preview.6 falsely required rebuilding after a current verified native compile. The repaired candidate passed the same Share workflow. Preview.7 remained unsealed after the waypoint drag check failed in two full browser runs. Preview.8 retained the same application bytes and passed after fixing the test's wait for the active viewport handle.
- Clean-machine installation and upgrades still need a clean Windows image. WSL2 verified pinned pnpm and Tauri driver availability, but Windows-backed dependency staging stopped at pnpm links and a directory rename denial. The native Linux runner still needs exact AppImage and Debian startup. Apple Silicon and hardware acceptance remain open.
- The door trigger compiled and passed readback. The gameplay probes established map loading and movement but did not demonstrate the full enter-and-open interaction. The exact-candidate two-peer and human-play gates remain open.

## Operations and safe checkpoint

- The private bundle is in Windows temp `GuiltySpark-OwnerReview-917c548f-3YkO1m/windows-x64`. Its parent contains the release gate, startup and installer receipts. The preview.6 bundle remains preserved.
- `Spark-Optimized-Creator-9JN7AO/receipt.json` binds the creator and Share ZIP result to the identical preview.7 and preview.8 executable. `Spark-Optimized-Local-Match-bcqYqP/receipt.json` binds the private native match. `Spark-Installer-Cleanup-Acceptance-CuVLTX/receipt.json` records both installer cleanup outcomes.
- Original assets and Latest retain their identities. The review bundle is local and contains no Halo assets. The privately verified map and ZIP are outside the release bundle.

## Deferred requests

Carry forward existing owner deferrals and the current classifications for historical and hardware-dependent requirements.
