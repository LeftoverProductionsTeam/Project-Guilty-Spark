# Active engineering checkpoint

Task: Apply the shared 5 px spacing standard throughout Guilty Spark and move compiled BSP actions into the Level Editor viewport footer.
Status: accepted
Starting revision: ea0e0a37 on local master.
Latest verified revision: 60d018d5 / Windows 3fb772a8. The packaged spacing and BSP footer passed on Blood Gulch. Terrain export proof remains recorded below.
Next action: Consult the existing feature ledger and acceptance evidence before exposing any remaining material and Asset Editor entry points.

## Acceptance

Expanded Build inputs, source resources and progress use 5 px between rows. Shared workspaces use the same spacing token for layout. Verify control reachability on small and large windows and preserve the existing drawer positions, independent visibility and Runtime & Tools height. Keep compiled BSP controls accessible in the footer below the canvas, including narrow viewports.

## Capability classification

App-wide spacing was partially implemented and required completion. The compiled BSP surface actions were already implemented and verified. This change relocates their existing UI using the current viewport footer and selection state. The shared workbench stylesheet and token already existed. Build and other workspaces still inherited larger gaps, panel padding and row margins. Retain the existing controls and layouts.

## Verified milestones

- Installed Latest from 60d018d5 after native Blood Gulch verification. The existing BSP toolbar now lives below the visible viewport and wraps at narrow widths. Box BSP parts toggled and deselection removed the row. The native check also confirmed the source map hash and the 29 px dock in Level, Build and Tag workspaces.
- Eight focused browser checks passed across the footer and editor workflows. The resize check uses the visible viewport bounds and exercises a footer control at 800 and 1500 px widths. TypeScript passed.
- Expanded Build, the shared controls and existing editor workflows passed 21 focused browser cases, including a repeat of the sound toggle test with its assertion updated from 6 px to the requested 5 px. Packaged Windows 6fd06135 verified 5 px content gaps in expanded Build and a 29 px Runtime & Tools dock in Level, Build and Tag workspaces on Blood Gulch. TypeScript passed.
- On Blood Gulch and recovered Wizard, terrain selection, the existing Asset Library bitmap picker, the viewport preview, Undo/Redo, Save/reopen and the shared Tag Editor passed in native Windows. The formerly verified stock CE609 Blood Gulch relocation remains limited to the reviewed source revision.
- Disposable CE Wizard export from the saved project's edited staging and the recovered source tags as a dependency fallback passed inspection. Export SHA-256 5073b3415f590ffa66f2d9030e4581fff33e4b6b142b3398879dcd421cdb7998. Native readback resolved panel scuff's base bitmap to steel by tag path, with the same render and collision index counts. Invader verified CRC, no protection and no stubs. The original map hash matched.

## Changed work

- docs/ACTIVE_TASK.md
- docs/MASTER_FEATURE_LEDGER.md
- scripts/release/smoke-windows.mjs
- src/academy.css
- src/bspAssembly.css
- src/bspWorkshop.css
- src/components/CustomEditionHost.css
- src/components/baboonTools.css
- src/components/ceSourceRecovery.css
- src/components/communityFlow.css
- src/components/customEditionSetup.css
- src/components/dependencyPanel.css
- src/components/desktopSpark.css
- src/components/interfaceStudio.css
- src/components/launchProgress.css
- src/components/mapSourceDrop.css
- src/components/mapTabsMenu.css
- src/components/nativeTools.css
- src/components/openWork.css
- src/components/portabilityLab.css
- src/components/shieldLoading.css
- src/components/smartEdit.css
- src/components/storageSettings.css
- src/components/studio.css
- src/conversionResources.css
- src/darkGlow.css
- src/directorWindow.css
- src/externalMapSync.css
- src/features.css
- src/flagships.css
- src/forge.css
- src/gamesTools.css
- src/hosting.css
- src/learningCenter.css
- src/libraryCompact.css
- src/machinima.css
- src/mapCatalog.css
- src/mapDownload.css
- src/mapTools.css
- src/materialBitmapSwap.css
- src/megaworldLayout.css
- src/multiplayer.css
- src/nativeModelPreview.css
- src/onboarding.css
- src/runtimeWorkbench.css
- src/soundInspector.css
- src/soundMixer.css
- src/sourceRecovery.css
- src/styles.css
- src/tagWorkspace.css
- src/components/World.tsx
- src/viewport.css
- src/viewportAssets.css
- src/visibilityZones.css
- src/workbenchCompact.css
- src/workspacePanels.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC conversion of stock Blood Gulch and Wizard is blocked by the known Warthog actor variant recovery issue. With a separately recovered Wizard, the staged conversion still needs the missing MCC startup UI dependency. The CE acceptance uses Invader with the recovered source tags for missing dependencies. No MCC output or in-game playtest was verified. The unrelated orthographic movement assertion failed on both 92dc14c7 and the terrain revision.

## Operations and safe checkpoint

Latest executable SHA-256 3fb772a839d53afb26971d9c7b9341eea088b7e296964917878b0ec306b5e92b. The existing updater hash matched after promotion. The owned Windows build output is disposable.

## Deferred requests

Continue the existing product completion sequence after workspace layout acceptance. Expand CE spatial operations using shared native spatial helpers. AI capability review and reusable creator entry points remain tracked in the master ledger and existing Forerunner matrix and integration contract.
