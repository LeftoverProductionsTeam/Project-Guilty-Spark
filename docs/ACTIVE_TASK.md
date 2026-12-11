# Active engineering checkpoint

Task: Expose the existing campaign insertion, evacuation and cinematic tools.
Status: accepted
Starting revision: Spark f86b645f and Forerunner 6ac44367fd.
Latest verified revision: Ten focused browser checks, 54 unit checks, TypeScript, production frontend build and existing Invader scenario-script fixtures passed.
Next action: Use one owned campaign to accept the combined opening camera, passenger insertion, player-control return and downstream objective in a playable Forerunner cache.

## Acceptance

From Mission Director open the existing Pelican or Spirit insertion and evacuation setup. From Cinematic timeline open native cameras. Review, Save and request the existing guarded build. When editable source is missing, route to Build & playtest.

## Verified milestones

- The same editor configures each faction’s aircraft, pilot, route, crew and cameras. The existing browser workflows passed with and without crew and disembarking troops, including reviewed build requests. The native-camera browser workflow saved shots, edited them in Machinima and requested the existing source build. The no-source path opens Build & playtest.
- Invader compiled the existing CE recorded transport fixtures and independently read back both faction controllers and recovered mission activation. [Silent Cartographer reference](RUNTIME_INTEGRATION_20261107.md#23-november---recorded-transport-reference-and-batch-resume) uses embedded recordings, hover and native seat checks. No stock recordings were copied.

## Changed work

- CreatorStudio.tsx, RuntimeDock.tsx and runtimeWorkbench.ts route to the existing project-scoped transport and cinematic sections and focus their source-read action. native-contract.spec.ts covers the new paths.
- ACTIVE_TASK.md and MASTER_FEATURE_LEDGER.md record creator access and remaining acceptance.

## Failures and blockers

- The new navigation check reproduced the missing entry point before the fix. Invader evidence is scenario-script compilation and readback. Full map compilation and Forerunner playback of a combined authored opening remain open, along with full objectives, dialogue, native checkpoint/restart, campaign sequencing beyond the retained exact proof, and playable Spartan/Elite campaign configurations.

## Operations and safe checkpoint

All checks used disposable output. Original maps, native writers, validators and previous releases were preserved.

## Deferred requests

The three-map clipboard workflow from f86b645f still needs compilation and game load on a real destination. The exact Death Island full-width and Ice Fields regional guest gates remain in the existing seam report.
