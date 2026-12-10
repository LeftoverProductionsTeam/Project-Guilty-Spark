# Active engineering checkpoint

Task: Narrow the workspace Tools menu and align each label to the left.
Status: automated acceptance incomplete
Starting revision: 5f741895 on local master.
Latest verified revision: 27a39cb5 / Windows 0aef6e94 installed.
Next action: Verify focused menu controls and the packaged Windows layout, then promote the verified build.

## Acceptance

The Tools menu fits its command labels up to 200 px, aligns text and command icons to the left, preserves 5 px control spacing and retains the current command and keyboard routes. All items remain reachable at narrow window sizes.

## Capability classification

The Tools menu and its routes already exist. This work adjusts its width and row alignment using the shared menu styles.

## Verified milestones

- At 27a39cb5, Windows Blood Gulch verified the Outliner on the left, snap-back and rail restore, native detach/return, plus the combined viewport status bar, Asset Library access and contextual tag history. The build is installed. Exact evidence is in Latest/startup.json and checkpoint 5f741895.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/mapTabsMenu.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Use the owned Windows build and the existing native smoke runner with a disposable Blood Gulch project. Preserve the installed executable before acceptance.

## Deferred requests

Follow the existing product ledger for remaining integrations.
