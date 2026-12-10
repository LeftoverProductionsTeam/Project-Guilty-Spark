# Active engineering checkpoint

Task: Simplify Connect tools for new Halo modders.
Status: accepted
Starting revision: 6f32d3ef on local master.
Latest verified revision: fe33ad03 / Windows acc7efda3a8dec9d3bbd3989a92a00c21cd6f72889e28186bf50a0ef015f99cf installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

Show Open a map, Playtest in Halo and Build a map as short actionable rows. Open or skip setup without choosing tool folders. Offer preparation for an installed MCC kit. Keep manual paths, export folder choices, legitimate install guides and file checks available in Setup details.

## Capability classification

Existing runtime discovery, editing kit reports, folder pickers and MCC archive preparation are implemented. Start here exposed implementation details ahead of the user actions. Reuse the same operations with a simpler default presentation.

## Verified milestones

- TypeScript and eight focused browser checks passed, including a direct map picker, the detected and external SDK routes using synthetic IPC, optional export storage and saved preferences. Packaged Windows checks passed for Custom Edition game setup, skipping setup, manual folders and the 800 px MCC layout. The installed MCC archive was detected and the one-click preparation action was available. The packaged UI check reused existing native validators and did not extract another full SDK.
- Accepted compact Monitor and editor control releases are recorded in 6f32d3ef and e3851bd9.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/ConnectGames.tsx
- src/components/GettingStarted.tsx
- src/components/StartupSetup.tsx
- src/featureCatalog.ts
- src/onboarding.css
- src/styles.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

No blockers identified.

## Operations and safe checkpoint

Inspected desktop and 800 px Windows screenshots and verified the installed Latest executable and preserved update launcher. Exact receipt is in Latest/startup.json.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
