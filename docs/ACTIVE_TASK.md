# Active engineering checkpoint

Task: Open the Map Library before Halo installation discovery finishes.
Status: accepted
Starting revision: fb7a679f on local master.
Latest verified revision: 7a3f6b74 / Windows 40a2cfcdf3d099ba078edc2eabd7300480e13504ce83044e339941f673280e3d installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

The library and saved map controls render while installation discovery is pending. Runtime connection status refreshes after discovery. A slow scan cannot hold the full-window startup screen.

## Verified milestones

- TypeScript and three focused browser checks passed. The delayed-discovery case opened a saved map before the mock scan completed and refreshed runtime status afterward. The packaged Windows first-run workspace became visible in 947 ms with normal local discovery. The delay scenario was exercised in the browser test.
- Existing library startup and runtime discovery are implemented. The startup bootstrap waited up to 120 seconds for optional Halo installation discovery.
- The shared-tag batch release was accepted at fb7a679f.

## Changed work

- src-tauri/src/app.rs
- src/App.tsx
- src/types.ts
- src/useRuntimeConnections.ts
- tests/ui/native-contract.spec.ts
- scripts/release/smoke-windows.mjs
- docs/ACTIVE_TASK.md

## Failures and blockers

No open blockers for the startup repair. Native operations that require discovered roots still use their existing readiness gates.

## Operations and safe checkpoint

Latest/startup.json records packaged Windows timing and the installed build identity. Bounded QA output was retired.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
