# Active engineering checkpoint

Task: Optimize responsive layouts across Guilty Spark.
Status: automated acceptance incomplete
Starting revision: Spark 9a5275f4.
Latest verified revision: Spark b8b07c72 native baseline covered 19 workspaces at 800 and 3440 logical pixels.
Next action: Run the shared UI regressions and the revised native layout matrix on one private Windows build.

## Acceptance

Measure the actual Windows client at 800, 1280, 1920, 2560 and 3440 logical pixels at 100% UI scale. Verify useful controls share rows, native editor content remains reachable, and open drawers leave room for source viewport editing.

## Verified milestones

- A temporary native baseline on owned Blood Gulch identified lateral toolbar overflow in the narrow Level Editor and oversized controls in Creator Studio and Preservation. Workbench baseline evidence is in %TEMP%/Spark-Workbench-Widths-Baseline-b8b07c72-check.
- TypeScript passed after the source layout changes.

## Changed work

Keep extra width useful in the shared workbench, level and Machinima drawer geometry, tag properties, asset and preservation editors, Library, Creator Studio, Firefight, features, community credits, invitations, Build and Settings. Reuse the existing native window harness and responsive probe.

## Failures and blockers

Final native matrix and visual inspection pending. Physical VR acceptance remains open at 9a5275f4 and in the master ledger.

## Operations and safe checkpoint

Use owned disposable storage for the private build and test receipts. Preserve original maps, Latest and sealed preview.8.

## Deferred requests

Existing owner deferrals remain in the master ledger.
