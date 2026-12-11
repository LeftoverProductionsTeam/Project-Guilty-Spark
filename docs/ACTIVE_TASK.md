# Active engineering checkpoint

Task: Exercise the existing creator and platform acceptance gates on the sealed release candidate.
Status: active
Starting revision: c6d23081. Windows x64 v1.0.0-preview.6 is sealed at a92931b1.
Latest verified revision: Sealed portable 7fa9cf16 and installed executable e4b1d31f start in isolated profiles. Sealed native authoring compiled checked MCC cache b3c9c1f6.
Next action: Run the guided creator, Share ZIP and private Forerunner match on the repaired desktop before preparing a new seal.

## Acceptance

Verify project creation, native asset placement and logic, history and persistence, actual compilation, recipient installation and gameplay. Keep exact candidate and platform evidence separate.

## Verified milestones

- Sealed portable and installed WebView2 startup reached Start here in about 0.85 seconds on the development host. Exact NSIS install, payload verification and uninstall passed.
- On sealed preview.6, the creator used the New Map dialog, edited rooms and spawns, placed a real Halo door and authored its trigger. Undo, Redo, Save and reopen passed. MCC Tool built b3c9c1f6 with the linked machine and two compiled scripts. The original b40 cache stayed unchanged.

## Changed work

- Asset Library now puts placement recovery guidance above the grid. The real desktop harness exercises both the old disclosure and visible guidance.
- QuickForge uses the native build review for the saved revision when opening Share. The receipt's generated source hash can differ after binding native dependencies.

## Failures and blockers

- Sealed preview.6 reported Rebuild required after a verified current compile when the editor compared its editable document hash to the prepared build source hash. The sealed candidate also hid placement recovery guidance.
- Ubuntu WSL2 has GTK, WebKitGTK and pinned pnpm and Tauri driver preflight. The local exact-source bundle attempt stopped at dependency-store symlinks under owned storage. Its scratch was recovered. No Linux package was produced. Official Ubuntu 22.04, clean Windows upgrades and Apple Silicon remain external.

## Operations and safe checkpoint

- The private sealed bundle is GuiltySpark-OwnerReview-a92931b1. Fresh Windows receipts are in Spark-Sealed-Windows-Z1W5VB. Sealed creator and share failure are in Spark-Sealed-Creator-cp0JXq in Windows temporary storage.
- Local master and protected Latest remain separate. Keep the sealed package intact.

## Deferred requests

Carry forward owner deferrals and separate hardware and external acceptance gates.
