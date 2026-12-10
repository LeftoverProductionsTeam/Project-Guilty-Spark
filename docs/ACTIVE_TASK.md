# Active engineering checkpoint

Task: Narrow the workspace Tools menu and align each label to the left.
Status: accepted
Starting revision: 5f741895 on local master.
Latest verified revision: a85934ce / Windows 47d90d59 installed.
Next action: Continue the next approved integration in the existing product ledger.

## Acceptance

The Tools menu fits its command labels up to 200 px, aligns text and command icons to the left, preserves 5 px control spacing and retains the current command and keyboard routes. All items remain reachable at narrow window sizes.

## Capability classification

The Tools menu and its routes already exist. This work adjusts its width and row alignment using the shared menu styles.

## Verified milestones

- Seven focused browser cases passed, including short and narrow windows, keyboard navigation, and opening a separate workspace. The Windows Blood Gulch menu measured 162.47 px with left-aligned labels and the 5 px control gap. The menu reopened the World Outliner and the original map hash matched. WebView alignment spelling accommodations affected the acceptance tests only.

- At 27a39cb5, Windows Blood Gulch verified the Outliner on the left, snap-back and rail restore, native detach/return, plus the combined viewport status bar, Asset Library access and contextual tag history. The build is installed. Exact evidence is in Latest/startup.json and checkpoint 5f741895.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/mapTabsMenu.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Latest contains the verified Windows build and matching startup receipt. Previous status bar and Outliner evidence and the updater helper were preserved.

## Deferred requests

Follow the existing product ledger for remaining integrations.
