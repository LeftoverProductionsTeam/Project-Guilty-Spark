# Active engineering checkpoint

Task: Connect Online sharing directly to the current validated map export.
Status: accepted
Starting revision: Spark e77d3dd9 and Forerunner 54ca58ecde.
Latest verified revision: Six focused browser workflows, TypeScript, the production frontend build and the Windows native readiness test passed.
Next action: Complete a real three-map asset reuse and native compile/readback using the existing CE-to-MCC inputs. Carry the exact validated result through the private Forerunner and ZIP handoff.

## Acceptance

Use Share this project’s build after opening an existing map or a saved QuickForge project. The current verified build opens in the existing ZIP controls. Stale and unsaved revisions require a build. The same export action preserves the native receipt checks.

## Verified milestones

- The failing imported-map repro now opens the ZIP export directly. Browser checks also cover the QuickForge export and stale receipt rejection. In the native readiness test all four CE/MCC build and launch-target combinations preserve the current verified export ID while the launch format requirement stays enforced.
- Existing scoped native CE/MCC cross-map asset, Relay Foundry build and private ZIP acceptance are preserved in the master ledger. A browser repro showed the share action could return to Portability Lab with no ZIP controls.

## Changed work

- src/App.tsx, src/components/Runtimes.tsx, src/components/Build.tsx and src/components/QuickForge.tsx connect Online sharing to MapExport. src/types.ts and src-tauri/src/app.rs expose the existing verified build before applying launch-format restrictions. tests/ui/native-contract.spec.ts covers three sharing cases.

## Failures and blockers

- This acceptance covers the sharing handoff and real Windows receipt selection using fixtures. A freshly compiled playable project, invitation match, and Linux AppImage/DEB and Apple Silicon package checks were not part of this pass.

## Operations and safe checkpoint

The existing disposable storage wrapper owns the verification outputs. Latest remains on SHA-256 d2397b8ee182a7b660f254ec4d63d8b809cd3307207ecee8cc6c4826cafe7def. No original assets or previous receipts were modified.

## Deferred requests

Keep authored boarding, Spirit contact, full-width vehicle crossings, native cinematic, collaborative editing, cross-version and platform gates open in the existing master ledger.
