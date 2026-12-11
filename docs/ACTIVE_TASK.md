# Active engineering checkpoint

Task: Verify the Ice Fields–Carousel vehicle crossing and repair the full-width Death Island approach.
Status: automated acceptance incomplete
Starting revision: Spark 06d5baac and Forerunner 11b009d40b.
Latest verified revision: Ice Fields 36d29660 / 6325113e retains 26 native switch-floor checks and the local 11↔10 infantry pass. Death Island abc29c35 retains its separate center-lane Warthog round trip.
Next action: Prove normal boarding and 11↔10↔3 driving with an independent LAN peer using a valid native start. For Death Island, measure the steep face that joins the two sampled aprons and grade only that transition before a candidate build.

## Acceptance

Use ordinary infantry and vehicle controls on the intended usable width. Compare native cache, route widths, BSP identity and vehicle seats on both clients. Keep original geometry, lighting, materials and cluster behavior wherever possible.

## Verified milestones

- Exact Ice Fields stock Warthog row 164 resolves to BSP 11. A placement-only Team Slayer diagnostic kept the route bytes intact and spawned the staged stock Warthog. The guest received no playable spawn in BSP 11 on this path. The native Extraction draw remains gated on Deploy.
- On the existing 6-unit Death Island cache, switch 3→0 loses shared floor near (−204.226, 493.204) and switch 3→4 rises by up to 0.211 across the island approach.
- The existing full-width road profile now runs for straight bridges authored outside Atlas. A westward base alignment and two grounded scenery moves clear the initial overlap blockers. The resulting full-width triangle still exceeds the 25% vehicle grade near (−209.759, 488.636, −23.882). Alternate island offsets hit pickup 16. These were disposable source trials.

## Changed work

- Reuse the existing terrain-matched landings and compiled readback for straight intact bridges. Try both diagonals on twisted apron faces while retaining sampled vertices and the existing 25% grade bound. All 63 focused BSP assembly tests passed. Refresh seven native map test fixtures for the existing trigger-volume field.

## Failures and blockers

- A placement-only LAN test is not enough to prove the Ice Fields run. Resolve the valid start or Extraction Deploy prerequisite before judging physical clearance.
- The merged Sidewinder–Timberland road remains open. Preserve the accepted standalone CE road and inspect only the shared native terrain around its connection.

## Operations and safe checkpoint

Keep the pinned bff59561 bridge, abc29c35 center-lane result and exact Ice Fields pair. Native evidence is in MEGAWORLD_SEAM_ROUTES_20261108.md and Forerunner’s SPARK_INTEGRATION_CONTRACT.md. No replacement cache reached native compilation.

## Deferred requests

Return to authored aircraft routes and faction terminals after regional traversal acceptance.
