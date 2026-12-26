type ChooseUv = (line: string, u: string, v: string) => string;

// landing_pad.obj has two outward triangles per side, in -Z,+Z,-Y,+X,+Y,-X order.
// Split normals at the hard edges while sharing the four original UV corners.
function boxes(template: string, halfX: number, halfY: number, heights: [number, number][], chooseUv?: ChooseUv): string {
  const lines = template.trim().split(/\r?\n/);
  const vertices = lines.filter(line => line.startsWith('v '));
  const uvs = lines.filter(line => line.startsWith('vt '));
  const faces = lines.filter(line => line.startsWith('f '));
  const material = lines.find(line => line.startsWith('usemtl '));
  if (vertices.length !== 8 || uvs.length !== 4 || faces.length !== 12 || material !== 'usemtl example_tutorial_metal_floor') {
    throw Error('Expected the closed landing_pad.obj box template');
  }
  const output: string[] = [];
  for (const [bottom, top] of heights) {
    for (const vertex of vertices) {
      const [, x, y, z] = vertex.split(/\s+/).map(Number);
      output.push(`v ${Math.sign(x) * halfX} ${Math.sign(y) * halfY} ${z < 0 ? bottom : top}`);
    }
  }
  for (const line of uvs) {
    const [, u, v] = line.split(/\s+/);
    output.push(chooseUv ? chooseUv(line, u, v) : line);
  }
  output.push('vn 0 0 -1', 'vn 0 0 1', 'vn 0 -1 0', 'vn 1 0 0', 'vn 0 1 0', 'vn -1 0 0', material);
  heights.forEach((_, box) => {
    faces.forEach((face, index) => {
      const normal = 1 + Math.floor(index / 2);
      output.push(face.replace(/(\d+)\/(\d+)/g, (_, vertex, uv) =>
        `${box * vertices.length + Number(vertex)}/${uv}/${normal}`));
    });
  });
  return output.join('\n') + '\n';
}

/** The two near bars leave a visible gap across the solid far sign's -X face. */
export function lodSignObj(template: string, near: boolean, chooseUv: ChooseUv): string {
  return boxes(template, 0.05, 0.46, near ? [[-0.46, -0.22], [0.22, 0.46]] : [[-0.46, 0.46]], chooseUv);
}

/** Place at Z=4 to give the viewer a level surface at that elevation. */
export function lodFloorObj(template: string): string {
  return boxes(template, 1.4, 1.4, [[-0.25, 0]]);
}
