# Active engineering checkpoint

Task: Simplify the Start here project guides and expose useful actions in plain language.
Status: automated acceptance incomplete
Starting revision: 1926e97b on local master.
Latest verified revision: 1926e97b / Windows b2873774 installed. The native receipt is Latest/startup.json.
Next action: Check that the four guide choices fit the compact layout and lead to existing workflows. Run the native Start here gate before promotion.

## Acceptance

Start here directly offers opening a map, building a map, restoring an old mod and hosting a game. Each choice shows a short explanation and links to the relevant existing workspace or action. Keep 5 px spacing and preserve the tag editor's 2007 nod.

## Capability classification

Onboarding and workflow routes already exist. This change simplifies their presentation and opens the existing import, classic guides and hosting entrypoints directly.

## Verified milestones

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

Automatic MCC terrain export still requires the previously recorded startup UI dependency. No blocker for the Start here guide changes is known.

## Operations and safe checkpoint

Use the existing bounded QA tooling and exact Windows receipt. Preserve the installed executable until the new build passes.

## Deferred requests

Follow the existing ledger for outstanding material and Asset Editor entrypoints and runtime capabilities.
