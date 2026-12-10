# Active engineering checkpoint

Task: Simplify the Start here project guides and expose useful actions in plain language.
Status: accepted
Starting revision: 1926e97b on local master.
Latest verified revision: bfd66ce9 / Windows 9c8b8a96 installed. The native receipt is Latest/startup.json.
Next action: Continue the next approved integration in the existing product ledger.

## Acceptance

Start here directly offers opening a map, building a map, restoring an old mod and hosting a game. Each choice shows a short explanation and links to the relevant existing workspace or action. Keep 5 px spacing and preserve the tag editor's 2007 nod.

## Capability classification

Onboarding and workflow routes already exist. This change simplifies their presentation and opens the existing import, classic guides and hosting entrypoints directly.

## Verified milestones

- TypeScript and four focused browser cases passed. Verified all guide choices fit at widths from 800 to 5120 pixels, the existing file chooser handles restoration, the classic guides open directly, and the hosting action selects the Host game view. The packaged Windows app passed first-run selection and persistence with 5 px spacing and direct guide actions. Readback verified Latest against the native receipt and preserved the update helper.

- At 1926e97b, Windows verified the combined Inspector on Blood Gulch including Undo/Redo, Save/reopen and unchanged source SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c. The same executable passed first-run setup persistence and the Map Library with four existing maps, upright Spark tracking and Johnson's animated standing idle. Installed to Latest, with the updater helper preserved. See the checkpoint at 1926e97b for exact prior source changes.
- Six layout/detach unit tests and focused browser checks passed for the Inspector and direct Start here sections. The compact BSP footer and native Blood Gulch CE609 relocation and Wizard material export evidence remain in checkpoint 02530d2c.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/App.tsx
- src/components/GettingStarted.tsx
- src/firstRun.ts
- src/onboarding.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency. The Start here guide acceptance passed.

## Operations and safe checkpoint

The active Windows build and its receipt are installed. Earlier native Inspector and Map Library checks are retained under previousWindowsVerification in the receipt.

## Deferred requests

Follow the existing ledger for outstanding material and Asset Editor entrypoints and runtime capabilities.
