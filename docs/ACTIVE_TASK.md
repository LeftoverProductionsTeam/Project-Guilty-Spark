# Active engineering checkpoint

Task: Condense the Start here onboarding page.
Status: accepted
Starting revision: 0fc64c07 on local master.
Latest verified revision: 3db75cfe / Windows SHA-256 723077f65127b31d437508b4174d0a642997dbf87954bd436c213c1313e80049. Prior integrated editor and CE relocation acceptance is recorded at 0fc64c07.
Next action: Resume deferred native relocation coverage when requested.

## Acceptance

Fit all six runtime choices into a balanced compact desktop grid with 5 px gutters, readable names, one description and connection status. Keep runtime selection, the OpenCE flavor picker, Open a map, tool setup, legacy targets and the onboarding path available.

## Verified milestones

- TypeScript and seven focused browser checks passed. The tests cover runtime choice, tool settings and persistence, failure recovery, OpenCE switching, and reachable controls at widths from 800 to 5120 px.
- Visually inspected the packaged Windows layout. The six choices occupied three columns with 5 px gutters and 176.5 px total grid height. Keyboard selection, legacy target disclosure, the inline OpenCE selector and native completion persistence passed. The installed proof is in Latest/startup.json.

## Changed work

- src/components/GettingStarted.tsx and src/components/StartupSetup.tsx: simplified header, compact runtime card content and action placement.
- src/onboarding.css, src/workbenchCompact.css and src/styles.css: scoped onboarding layout and removal of repeated card styles.
- tests/ui/browser.spec.ts, tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused browser and packaged onboarding acceptance.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

An older browser assertion required the former repeated Best for label. The focused test now checks the visible and accessible summary. The first Windows preview exposed a shared label style that stacked the OpenCE selector. The scoped fix passed desktop verification. An expired scratch run required a fresh candidate before promotion.

## Operations and safe checkpoint

Promoted the exact verified Windows executable to Latest. The update helper checksum matched after promotion. Local commits only.

## Deferred requests

Additional native relocation coverage remains a separate task.
