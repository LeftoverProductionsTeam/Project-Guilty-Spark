# Active engineering checkpoint

Task: Simplify Connect tools for new Halo modders.
Status: automated acceptance incomplete
Starting revision: 6f32d3ef on local master.
Latest verified revision: 856e86a3 / Windows 7a698909b9810c408ba1c6b2858501c7bfe7028f15713e23c0f99c1724607e5a installed.
Next action: Verify the default newcomer flow, detected tool action and manual setup in the packaged Windows app.

## Acceptance

Show Open a map, Playtest in Halo and Build a map as short actionable rows. Open or skip setup without choosing tool folders. Offer preparation for an installed MCC kit. Keep manual paths, export folder choices, legitimate install guides and file checks available in Setup details.

## Capability classification

Existing runtime discovery, editing kit reports, folder pickers and MCC archive preparation are implemented. Start here exposed implementation details ahead of the user actions. Reuse the same operations with a simpler default presentation.

## Verified milestones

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

Use focused browser tests and one packaged Windows setup smoke. Verify the detected-kit route without extracting an additional full SDK in Windows smoke.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
