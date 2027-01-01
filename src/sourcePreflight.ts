import type { JobEvent } from './types';

// Invader can successfully write a cache even when routes have no supporting surface.
export function routeBuildWarnings(projectLogs: readonly Pick<JobEvent,'jobId'|'message'|'phase'>[]) {
  const job = projectLogs.at(-1)?.jobId;
  const output = projectLogs.filter(row => row.jobId === job && (row.phase === 'compile' || row.phase === 'compile-ce'))
    .map(row => row.message).join(' ').replace(/\s+/g,' ');
  const warnings = new Set<string>();
  for (const block of output.split(/\b(?:warning:|error:)|(?=Command list #\d+)/i)) {
    const match = /^Command list #(\d+) \((.*?)\) (?:was found in 0 BSPs|is (?:partially|completely) outside of BSP #(\d+))/i.exec(block);
    if (!match) continue;
    const points = /\d+ points? fell out: \[([\d .]+)\]/i.exec(block);
    const area = match[3] ? 'BSP #' + match[3] : 'all BSPs';
    warnings.add((match[2] || 'Command list #' + match[1]) + ' · Outside ' + area +
      (points ? ' · Point IDs ' + points[1] : ''));
  }
  return [...warnings];
}

/** Read-only, fail-closed UI preflight for authored source meshes.
 * This prevents exporting stale previews and corrupted in-memory arrays.
 * The Rust exporter is still the authority on compiled Halo geometry, collision,
 * dependencies and whether a source export can proceed. No gameplay guarantee.
 */
import type { ForgeMesh, GeometryReport, QuickForgeDocument } from './forge';
import { auditQuickForgeMesh } from './haloMeshIntegrity.ts';
import type { MeshIntegrityReview } from './haloMeshIntegrity.ts';
import { auditCaveExtensions } from './caveSeamRepair.ts';
export interface SourcePreflight {
  ready: boolean;
  blockers: string[];
  warnings: string[];
  triangles: number;
  /** Evidence is tied to the exact document object that generated the preview. */
  sameDocument: boolean;
  /** Read-only coordinate-edge analysis of the exact preview mesh. */
  meshIntegrity: MeshIntegrityReview | null;
}
export function roomPlacementProblem(doc:QuickForgeDocument,issue:GeometryReport['issues'][number]){
  if(issue.code!=='PLACEMENT_OUTSIDE_ROOM')return;
  const item=doc.placements.find(p=>issue.brushIds.includes(p.id))??doc.objectives.find(o=>issue.brushIds.includes(o.id));
  if(!item)return;
  const instruction='tagClass' in item&&item.tagClass==='ctrl'
    ? 'Move it inside the walls and above the floor where players can aim at the switch.'
    : 'Move it above the floor and inside the walls in Properties.';
  return item.name+' is outside the room. '+(item.locked?'Unlock it first. ':'')+instruction;
}
export function preflightSourceExport(
  doc: QuickForgeDocument,
  snapshot: {mesh: ForgeMesh; document: QuickForgeDocument} | null,
  validation: GeometryReport | null,
  validationDocument: QuickForgeDocument | null,
  busy = false,
): SourcePreflight {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const sameDocument = !!snapshot && snapshot.document === doc && validationDocument === doc;
  let meshIntegrity: MeshIntegrityReview | null = null;
  if (busy || !sameDocument || !validation) {
    return {ready:false,blockers:['Current edit has not finished geometry generation and validation; wait for the updated mesh.'],warnings,triangles:0,sameDocument,meshIntegrity};
  }

  for (const issue of validation.issues ?? []) {
    if (issue.severity === 'error') {
      blockers.push(roomPlacementProblem(doc,issue)??`${issue.code}: ${issue.message}`);
    }
    else warnings.push(`${issue.code}: ${issue.message}`);
  }
  if (!validation.valid&&!blockers.length) blockers.push('Check the geometry errors before building.');
  if (!/^[0-9a-f]{64}$/i.test(validation.sourceSha256)) blockers.push('Invalid source SHA-256 evidence in geometry report.');
  const mesh = snapshot.mesh;
  const brushes=doc.workshop?.brushes??doc.geometry;
  const brushLimit=doc.workshop?64:256;
  if (!brushes.length) blockers.push(doc.native ? 'No source brushes available. Check the native scenario and its BSP sources.'
    : doc.workshop ? 'No geometry yet. Draw a room in Level editor → BSP Workshop.'
    : 'No geometry yet. In Level editor → BSP Workshop, choose Start with one room.');
  else if (brushes.length>brushLimit) blockers.push(`This world has ${brushes.length} brushes. Reduce it to ${brushLimit} before compiling.`);
  const ids = [...brushes, ...(doc.workshop?.portals??[]), ...doc.placements, ...doc.spawns, ...doc.objectives].map(node => node.id);
  if (new Set(ids).size !== ids.length) blockers.push('Duplicate editor object IDs could corrupt placement or geometry references.');
  const materials = new Set(doc.materials.map(material => material.id));
  if (materials.size !== doc.materials.length) blockers.push('Duplicate material IDs.');
  for (const brush of doc.geometry) {
    if (!materials.has(brush.materialId)) blockers.push(`Brush ${brush.name} references a nonexistent source material.`);
    if ([...brush.position,...brush.rotation,...brush.dimensions].some(v => !Number.isFinite(v))) blockers.push(`Invalid transform on brush ${brush.name}.`);
    if (brush.dimensions.some(v => v < .1 || v > 512)) blockers.push(`Unsafe brush dimensions on ${brush.name}.`);
    if (brush.terrainMaterials?.length && (brush.kind!=='terrain'||brush.terrainMaterials.length!==brush.steps**2||
      brush.terrainMaterials.some(id=>id!==''&&!materials.has(id))))
      blockers.push('Check the painted cells and materials on '+brush.name+'.');
    if (brush.kind === 'terrain' && brush.heights?.length && brush.heights.length !== (brush.steps+1)**2)
      blockers.push(`Terrain sample count does not match subdivisions on ${brush.name}.`);
  }
  if (mesh.indices.length % 3 !== 0 || mesh.positions.length % 3 !== 0 ||
      mesh.normals.length !== mesh.positions.length || mesh.uvs.length !== mesh.positions.length / 3 * 2 ||
      mesh.indices.length / 3 > 32000) blockers.push('Generated vertex/index/normal/UV buffer lengths or triangle budget are invalid.');
  if (![...mesh.positions,...mesh.normals,...mesh.uvs].every(v => Number.isFinite(v) && Math.abs(v) <= 2048))
    blockers.push('Non-finite or out-of-range mesh coordinates, normals or UVs.');
  if (mesh.positions.some(v => Math.abs(v) > 1500)) blockers.push('HALO_VERTEX_BOUNDS: source geometry lies beyond ±1500 world units; Halo Tool can report a bad point. Scale/recenter before exporting.');
  if (!mesh.indices.every(i => Number.isSafeInteger(i) && i >= 0 && i < mesh.positions.length / 3))
    blockers.push('Out-of-range mesh triangle indices.');
  if (mesh.positions.length / 3 !== validation.vertices || mesh.indices.length / 3 !== validation.triangles)
    blockers.push('Generated mesh counts disagree with Rust validation counts.');
  // A second, position-based mesh audit catches duplicated collision faces
  // caused by separate source brushes even when each has unique vertex indices.
  if (brushes.length && !blockers.some(item=>/buffer|indices|bounds|array lengths|mesh coordinates/i.test(item))) {
    try {
      const review=auditQuickForgeMesh(doc.workshop?{...mesh,indices:mesh.parts.filter(p=>p.faceId).flatMap(p=>mesh.indices.slice(p.indexStart,p.indexStart+p.indexCount)),parts:[]}:mesh);
      meshIntegrity=review;
      if(review.duplicateFaces) blockers.push(`Duplicate coincident source faces: ${review.duplicateFaces}. Remove overlapping faces before exporting collision BSP source.`);
      if(review.degenerateTriangles) blockers.push(`${review.degenerateTriangles} zero-area or collapsed source triangles. Repair them before exporting the BSP source.`);
      if(review.nonManifoldEdges) blockers.push(`${review.nonManifoldEdges} source edges are shared by more than two faces. Resolve the non-manifold shell before exporting collision BSP source.`);
      if(review.windingConflicts) blockers.push(`${review.windingConflicts} source edges have inconsistent face winding. Repair face orientation before exporting collision BSP source.`);
      if(review.boundaryEdges) warnings.push(`${review.boundaryEdges} geometric boundary edges in ${review.openShellCandidates} source shell candidate(s). Halo collision spaces normally must be sealed; review exceptions and compiler WRL output.`);
      if(review.connectedShellCandidates>1) warnings.push(`${review.connectedShellCandidates} separate source shell candidates. Inspect their clearance, material exceptions, portals and intersections in Halo Tool.`);
      if(review.shortEdges) warnings.push(`${review.shortEdges} very short edges may collapse during Halo Tool JMS import. Inspect the source before building.`);
      if(review.tJunctionEdges) warnings.push(`${review.tJunctionEdges} source edges contain an additional vertex along their interior (possible T-junction). Review the affected brushes and Halo Tool WRL; the read-only audit does not repair geometry.`);
      if(!review.tJunctionScanComplete) warnings.push('Bounded source T-junction scan was incomplete. This is NOT a zero-findings or valid-BSP certificate; inspect Halo Tool WRL diagnostics.');
    } catch(error) {blockers.push(`Independent source mesh audit failed: ${String(error)}`);}
  }

  // Rust keeps one base range per brush, then groups each painted surface
  // into a separate range. One top cell contributes exactly two triangles.
  const expected=new Map<string,Map<string,number>>();
  if(!doc.workshop)for(const brush of doc.geometry){
    const ranges=new Map<string,number>([[brush.materialId,-1]]);
    if(brush.kind==='terrain')for(const id of brush.terrainMaterials??[]){
      if(id&&id!==brush.materialId)ranges.set(id,(ranges.get(id)??0)+6);
    }
    expected.set(brush.id,ranges);
  }
  let end = 0;
  for (const part of mesh.parts) {
    const ranges=expected.get(part.brushId);
    const sourceFace=doc.workshop?.brushes.find(b=>b.id===part.brushId)?.faces.find(f=>f.id===part.faceId);
    const portal=doc.workshop?.portals.find(p=>p.id===part.brushId);
    if(doc.workshop){
      if(!sourceFace&&!portal||part.materialId!==(sourceFace??portal)?.materialId)
        blockers.push('Check the material on the selected face or portal.');
    }else{
      const count=ranges?.get(part.materialId);
      if(count===undefined)blockers.push('A surface is repeated or does not match its brush. Check the material assignment.');
      else if(count>=0&&part.indexCount!==count)blockers.push('The painted area no longer matches the terrain. Refresh the preview before building.');
      ranges?.delete(part.materialId);
    }
    if (!Number.isSafeInteger(part.indexStart) || !Number.isSafeInteger(part.indexCount) ||
        part.indexStart !== end || part.indexCount < 0 || part.indexCount % 3 !== 0 ||
        part.indexStart + part.indexCount > mesh.indices.length)
      blockers.push('Mesh parts have overlapping, missing or invalid triangle ranges.');
    end = part.indexStart + part.indexCount;
  }
  if (end !== mesh.indices.length || [...expected.values()].some(ranges=>ranges.size))
    blockers.push('Mesh part coverage does not match the authored brush inventory.');
  if (doc.geometry.some(brush => brush.kind === 'caveTunnel')) {
    try {
      const joins = auditCaveExtensions(doc);
      for (const issue of joins.issues) (issue.severity === 'error' ? blockers : warnings).push(`${issue.code}: ${issue.message}`);
    } catch (error) {blockers.push(`Cave extension safety audit failed: ${String(error)}`);}
    warnings.push('Cave source geometry still needs verified room topology, portals, PVS and compiled Halo collision.');
  }
  if (doc.geometry.some(brush => brush.kind === 'terrain'))
    warnings.push('Terrain walk collision is an editor simulation. Rebuild the BSP with a matching Halo Tool and inspect WRL errors.');
  return {ready:blockers.length === 0,blockers:[...new Set(blockers)],warnings:[...new Set(warnings)],triangles:mesh.indices.length/3,sameDocument,meshIntegrity};
}

/** Prevent a malformed inspector/gizmo transform from being saved as a staged
 * scene placement. Imported map bytes are never edited by this operation.
 * Large legacy-map coordinates are allowed; non-finite/extreme values are not.
 */
export function isReviewedCeSpatialSource(source: {sha256: string; cacheVersion: number} | null | undefined) {
  return source?.cacheVersion === 609 && source.sha256 === '81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c';
}

export function validateSceneTransform(value: {position: number[]; rotation: number[]; scale: number[]}): void {
  for (const [key, length] of [['position',3],['rotation',3],['scale',3]] as const) {
    const arr = value[key];
    if (!Array.isArray(arr) || arr.length !== length || !arr.every(Number.isFinite))
      throw new Error(`Rejected invalid ${key} transform from 3D gizmo`);
  }
  if (value.position.some(n => Math.abs(n) > 100_000)) throw new Error('Scene position outside safe import/export bounds');
  if (value.rotation.some(n => Math.abs(n) > 1e6)) throw new Error('Scene rotation outside safe bounds');
  if (value.scale.some(n => n <= 0 || n > 1000)) throw new Error('Scene scale must be positive and bounded');
}
