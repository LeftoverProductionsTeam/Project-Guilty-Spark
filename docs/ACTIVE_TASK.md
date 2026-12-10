# Active engineering checkpoint

Task: Condense the Start here onboarding page.
Status: automated acceptance incomplete
Starting revision: 0fc64c07 on local master.
Latest verified revision: b8eae3c4 / Windows f4bdd5af. Integrated editor and CE relocation acceptance are recorded at 0fc64c07.
Next action: Verify and visually inspect the compact Start here layout in a packaged Windows candidate before updating Latest.

## Acceptance

Fit all six runtime choices into a balanced compact desktop grid with 5 px gutters, readable names, one description and connection status. Keep runtime selection, the OpenCE flavor picker, Open a map, tool setup, legacy targets and the onboarding path available.

## Verified milestones

- TypeScript and focused browser checks cover runtime choice, tool settings and persistence, failure recovery, OpenCE switching, and reachable controls at widths from 800 to 5120 px.

## Changed work

- src/components/GettingStarted.tsx and src/components/StartupSetup.tsx: simplified header, compact runtime card content and action placement.
- src/onboarding.css, src/workbenchCompact.css and src/styles.css: scoped onboarding layout and removal of repeated card styles.
- tests/ui/browser.spec.ts, tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused browser and packaged onboarding acceptance.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

An older browser assertion required the former repeated Best for label. The focused test now checks the visible and accessible summary. Native visual acceptance is pending.

## Operations and safe checkpoint

Use one owned Windows candidate build. Keep the verified previous Latest and update helper until acceptance. Local commits only.

## Deferred requests

Additional native relocation coverage remains a separate task.
