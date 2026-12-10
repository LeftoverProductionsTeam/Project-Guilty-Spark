# Active engineering checkpoint

Task: Diagnose the sudden material appearance change when approaching textured BSP surfaces.
Status: accepted
Starting revision: e3722e24 on local master.
Latest verified revision: 67d3de66 / Windows f6f47e982f8c0e4058e41bf25273686fabf38223b8e41b54f9f057f42e613888 installed.
Next action: Follow the existing integration ledger for remaining acceptance work.

## Acceptance

Keep the source bitmap and original mip filtering. Preserve expected gradual detail and reflection changes while removing any demonstrated abrupt renderer fallback.

## Capability classification

Native bitmap mips, BSP lightmaps and environment reflection already exist. The viewport bump derivative fallback uses an absolute cutoff and discarded valid surface detail close to the camera. Rescale both derivative axes together before normalizing the basis.

## Verified milestones

- TypeScript and all eight WebGL material tests passed. The stable reflection color was read at four distances. Degenerate UVs still use the flat fallback. Matched stock Rat Race viewport zoom from 12 to 7.185 Halo units passed before and after with 63 original material bindings, 11 native bumped-reflection terrain shaders and unchanged map and bitmap bank hashes.
- Reproduced the shader switching from red to blue on a controlled approach using constant source textures and zero WebGL errors. The installed app loaded 13 native bump maps on stock Rat Race with enhancements off. Rat Race and the original bitmap bank hashes matched.
- Simplified Connect tools is verified and installed. See e3722e24.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/test-runtime-content-native.mjs
- src/haloMaterial.ts
- tests/ui/fixtures/haloMaterials.ts
- tests/ui/halo-materials.spec.ts

## Failures and blockers

The screenshots do not identify the selected surface or source map by name.

## Operations and safe checkpoint

Verified one packaged Windows candidate and inspected matched native before and after captures. Latest binary and update launcher were verified. Exact receipt is in Latest/startup.json.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
