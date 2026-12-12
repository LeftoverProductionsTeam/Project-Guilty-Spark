# Active engineering checkpoint

Task: Optimize responsive layouts across Guilty Spark.
Status: accepted
Starting revision: Spark 9a5275f4.
Latest verified revision: Spark 0aa7f2b0, private Windows executable 14ad578fead053a1dcbd6ad54be239910918513721eea53c444f88a363ad56c4.
Next action: Return to the remaining ledger requirements. Physical Forerunner VR acceptance remains open at 9a5275f4.

## Acceptance

The 100% scale Windows app rendered 21 views at 800×600, 1280×720, 1920×1080, 2560×1080 and 3440×1440 without measured horizontal overflow. A separate full-width pass verified Build on the final revision after the sole remaining Build-specific CSS override was corrected.

## Verified milestones

- With the World Outliner, Inspector and Asset Library open, the Level Editor has a 376×153 rendered viewport at 800 px and 2780×1031 at 3440 px. The width checks exercised populated Blood Gulch, a source mesh, the pistol Tag Editor and comparison with Rat Race.
- Build status, inputs and playtest sit in one row at the tested 1920, 2560 and 3440 px widths. They reflow at 800 and 1280 px. Browser tests also exercised the narrow fallback.
- TypeScript, seven layout unit tests and seven focused browser cases passed. The suite continued to check BSP Workshop entry, asset placement and preview settings, authoring controls, comparison, and the full setup runtime grid.
- The native probes independently checked original map hashes. Both passes used real Windows WebViews at sizes set through the native window controls.

## Changed work

- scripts/native-responsive-layout.mjs
- scripts/test-workspace-lifecycle-native.mjs
- src/components/CommunityThanks.tsx
- src/components/WorkspacePanels.tsx
- src/components/Workspaces.tsx
- src/components/World.tsx
- src/components/storageSettings.css
- src/features.css
- src/gamesTools.css
- src/libraryCompact.css
- src/mapCatalog.css
- src/runtimeWorkbench.css
- src/sourceRecovery.css
- src/styles.css
- src/tagWorkspace.css
- src/workbenchCompact.css
- src/workspaceLayout.test.ts
- src/workspaceLayout.ts
- src/workspacePanels.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

The broad receipt records the initial wide Build grouping assertion. The final Build-only receipt passes that assertion at all requested widths. The window-size acceptance used 100% UI scale. Physical monitor changes are outside this layout check.

## Operations and safe checkpoint

The private Windows app is %TEMP%/Spark-Responsive-0aa7f2b0/GuiltySpark.exe. The 21-view matrix and images are in %TEMP%/Spark-Workbench-Widths-38d813b3. The final Build acceptance and images are in %TEMP%/Spark-Workbench-Build-0aa7f2b0. Preserve Latest, preview.8 and original maps.

## Deferred requests

Existing owner deferrals remain in the master ledger.
