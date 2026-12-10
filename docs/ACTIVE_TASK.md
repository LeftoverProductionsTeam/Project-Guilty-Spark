# Active engineering checkpoint

Task: Diagnose the sudden material appearance change when approaching textured BSP surfaces.
Status: automated acceptance incomplete
Starting revision: e3722e24 on local master.
Latest verified revision: fe33ad03 / Windows acc7efda installed.
Next action: Verify the stable bump basis in WebGL and the packaged stock Rat Race viewport, then promote Latest.

## Acceptance

Keep the source bitmap and original mip filtering. Preserve expected gradual detail and reflection changes while removing any demonstrated abrupt renderer fallback.

## Capability classification

Native bitmap mips, BSP lightmaps and environment reflection already exist. The viewport bump derivative fallback uses an absolute cutoff and discarded valid surface detail close to the camera. Rescale both derivative axes together before normalizing the basis.

## Verified milestones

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

Use the existing WebGL fixture and stock Rat Race native bump-map test with read-only source input.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
