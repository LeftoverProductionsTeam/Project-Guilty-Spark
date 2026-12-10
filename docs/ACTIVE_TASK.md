# Active engineering checkpoint

Task: Open the Map Library before Halo installation discovery finishes.
Status: automated acceptance incomplete
Starting revision: fb7a679f on local master.
Latest verified revision: c9c4e65e / Windows 6c731497 installed.
Next action: Verify ordinary saved-map access during pending discovery, then measure packaged Windows startup and check completion.

## Acceptance

The library and saved map controls render while installation discovery is pending. Runtime connection status refreshes after discovery. A slow scan cannot hold the full-window startup screen.

## Verified milestones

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

Native acceptance pending.

## Operations and safe checkpoint

Use focused browser tests and one bounded packaged Windows build. Preserve existing installation validation and discovery-dependent native tool gates.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
