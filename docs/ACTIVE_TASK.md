# Active engineering checkpoint

Task: Bind native lighting bake to the saved revision of the originating map.
Status: accepted
Starting revision: Spark 98394a69 and Forerunner 6ac44367fd.
Latest verified revision: Six lighting workflow browser tests and two WebGL checks passed, plus three unit tests, environment validation, TypeScript and the production frontend build.
Next action: Run the updated tab-switch workflow with an owned native lighting fixture, then compare the resulting verified cache in Forerunner’s existing lighting modes.

## Acceptance

Set lighting and radiosity quality in QuickForge or World. Bake through the existing native build after acknowledged Save. A different active tab must never be built in its place. A failed Save or a newer edit during Save must prevent that bake.

## Verified milestones

- The new browser regression reproduced a QuickForge build targeting the second map after a delayed Save. The fix builds the first saved map with its selected sky and Final radiosity. Undo during Save cancels the build.
- World’s eligible CE route saves the edited ambient strength and Draft recipe before requesting the existing build. Preview-only and Save failure guards pass. WebGL source-sky lighting and authored texture mip levels pass.
- The [retained native lighting acceptance](NATIVE_LIGHTING_20261108.md) records CE Draft and Final cache compilation, standard sky and BSP readback, and scoped Chupathingy load. Forerunner’s integration contract continues to consume native BSP/lightmap data. Its tracing modes are runtime-specific.

## Changed work

- App.tsx, QuickForge.tsx and World.tsx share the project-bound Save and lighting-build handoff. native-contract.spec.ts exercises tab switches, Undo during Save and the World path. ACTIVE_TASK.md and MASTER_FEATURE_LEDGER.md record the exact scope.

## Failures and blockers

- Browser coverage uses mocked build IPC. No new native cache or Forerunner visual comparison was produced. The direct-light GPU draft remains a preview and Aether export. Unsupported tracing controls were not added.
- At the browser fixture size, the QuickForge toolbar can intercept pointer clicks on BSP Workshop. The focused workflow used the existing keyboard activation.

## Operations and safe checkpoint

Build and browser output was disposable. Original assets, native writer and validator paths, and previous releases were preserved.

## Deferred requests

Continue the existing editor-to-Forerunner Forge layout trial, three-map asset native compile, campaign opening and first objective, and exact MegaWorld crossing gates when resuming those objectives.
