# Active engineering checkpoint

Task: Repair the Map Library layout, Spark pointer tracking and Sgt. Johnson's home animation.
Status: technically blocked
Starting revision: 02530d2c on local master.
Latest verified revision: 60d018d5 / Windows 3fb772a8. The Level Editor BSP footer and 5 px workspace spacing passed on Blood Gulch.
Next action: When the running Latest window is closed, package the verified source revision again if its owned artifact has expired, rerun the focused Windows gate and promote.

## Acceptance

Map Library uses the full workspace when it has no visible docked drawer. Keep saved placements available to their registered panels. The library has a full-width command row and a native showcase beside the filters and runtime controls. Spark follows the mouse while staying upright and wholly framed. Johnson uses a verified native standing idle and shows an availability state if no owned candidate can supply one.

## Capability classification

The Map Library, native home showcase, known Johnson variant and animation loader were already implemented and partly verified. The defects are in saved panel inset calculation, Home framing and rotation, and unvalidated animation selection. Existing native model and animation pipelines, source identity, catalog, rendering and workspace panels are reused.

## Verified milestones

- Candidate dad1b3f6 / Windows 56133ed0 passed packaged Windows startup and the native four-map library gate. The final view uses a compact command row and a character preview aligned beside the runtime and filter controls. Ten focused unit and six browser tests passed, along with TypeScript. The final picker and first map card positions passed at 800 px.
- Spark followed the pointer left and right with less than two degrees of projected roll in the native samples. Sgt. Johnson displayed the native MCC sgt_johnson-100 variant with a moving 20-bone stand pistol idle. An unsupported preferred source fell back in the focused source resolver test.
- Baseline Latest on the installed MCC campaign renders the sgt_johnson-100 variant with a 20-bone stand pistol idle. That graph declares other animations that cannot be previewed, including its external stand rifle idle. The exact original MCC graph and variant remain the expected successful source.
- The previous BSP footer, spacing, Blood Gulch CE609 relocation and disposable Wizard CE native material export remain recorded in checkpoint commit 02530d2c.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- scripts/seed-restoration-library.mjs
- scripts/test-home-showcase-native.mjs
- scripts/test-living-workbench-native.mjs
- scripts/test-native-monitor-portrait.mjs
- scripts/test-spark-flow-native.mjs
- scripts/test-tools-defaults-native.mjs
- scripts/test-workshop-objects-native.mjs
- scripts/test-workspace-popouts-native.mjs
- src/components/HomeModel.tsx
- src/components/Library.tsx
- src/components/NativeModelPreview.tsx
- src/components/WorkspacePanels.tsx
- src/flagships.css
- src/homeShowcase.test.ts
- src/homeShowcase.ts
- src/libraryCompact.css
- src/nativeModelPreview.css
- src/styles.css
- src/useNativeModelAnimations.ts
- src/workbenchCompact.css
- tests/ui/browser.spec.ts
- tests/ui/native-contract.spec.ts

## Failures and blockers

Windows refused to replace Latest while the user-owned Guilty Spark window held the directory open. The previous release and updater are intact. The user was asked to save and close the open window.

The real baseline check only reproduced a usable MCC standing idle. Two attempts at importing a separate Xbox copy into the diagnostic WebView were interrupted by navigation. Check fallback from an unusable preferred native graph with the focused source resolver test. Automatic MCC terrain export still needs the missing startup UI dependency recorded in 02530d2c.

## Operations and safe checkpoint

Keep the previous Latest and real source files until packaging and acceptance finish. Use the existing owned QA workspaces and reuse native dependencies.

## Deferred requests

Consult the existing ledger and integration contract for remaining creator entry points. CE whole-map relocation remains limited to the exact reviewed stock Blood Gulch revision.
