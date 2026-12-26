// The two signs in ceLodView.ts have identical outer dimensions. Only the
// middle of the far sign should disappear when full model detail is forced.
const width = 640, height = 480, stride = width + 1;

function redMask(bmp, label) {
  if (!Buffer.isBuffer(bmp) || bmp.length < 54 || bmp.toString('ascii', 0, 2) !== 'BM' ||
      bmp.readInt32LE(18) !== width || Math.abs(bmp.readInt32LE(22)) !== height ||
      bmp.readUInt16LE(26) !== 1 || bmp.readUInt16LE(28) !== 32 ||
      ![0, 3].includes(bmp.readUInt32LE(30))) {
    throw Error(label + ' must be a 640×480 32-bit BGRA BMP');
  }
  const offset = bmp.readUInt32LE(10), bottomUp = bmp.readInt32LE(22) > 0;
  if (offset < 54 || bmp.length !== offset + width * height * 4) throw Error(label + ' BMP has invalid pixel bounds');
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    let p = offset + 4 * width * (bottomUp ? height - 1 - y : y);
    for (let x = 0; x < width; x++, p += 4) {
      // Same red dominance threshold as the installed CE flag surface check.
      mask[y * width + x] = Number(bmp[p + 2] > Math.max(bmp[p], bmp[p + 1]) + 24);
    }
  }
  return mask;
}

// Integral image for bounded, constant-time coverage measurements.
function coverage(mask) {
  const sum = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x];
      sum[(y + 1) * stride + x + 1] = row + sum[y * stride + x + 1];
    }
  }
  return ([left, top, right, bottom]) => {
    const count = sum[bottom * stride + right] - sum[top * stride + right]
      - sum[bottom * stride + left] + sum[top * stride + left];
    return count / ((right - left) * (bottom - top));
  };
}

// Project the -X faces of the two 0.10-deep signs from a level camera.
// Leave a 0.04-unit inset at the bar edges for filtering and rasterization.
function regions(focal, eyeOffset, side, near) {
  const scale = focal / (near ? 1.75 : 5.35);
  const x = width / 2 + side * (near ? .68 : -2.04) * scale;
  const y = height / 2 + eyeOffset * scale;
  const rect = (l, t, r, b) => [Math.round(x + scale * l), Math.round(y + scale * t),
    Math.round(x + scale * r), Math.round(y + scale * b)];
  const box = rect(-.46, -.46, .46, .46);
  const bands = [[-.42, -.26], [-.18, .18], [.26, .42]].map(([t, b]) => rect(-.38, t, .38, b));
  // Compare the top bar with sky/terrain directly above and beside it.
  // Avoid the lower outside edge where the first-person weapon may overlap.
  const outside = [rect(-.38, -.62, .38, -.50), rect(-.61, -.42, -.50, -.26), rect(.50, -.42, .61, -.26)];
  return { box, bands, outside: outside.filter(([l,,r]) => l >= 0 && r <= width) };
}

function measure(sample, region) {
  const [upper, gap, lower] = region.bands.map(sample);
  const outside = region.outside.reduce((sum, area) => sum + sample(area), 0) / region.outside.length;
  return { upper, gap, lower, outside };
}

function locate(stock, side) {
  let best;
  // One common focal length and eye height, no independent search for red
  // patches. The stock frame alone determines all forced-detail sample boxes.
  for (let focal = 230; focal <= 490; focal += 2) {
    for (let cm = -12; cm <= 12; cm++) {
      const eyeOffset = cm / 100;
      const near = regions(focal, eyeOffset, side, true), far = regions(focal, eyeOffset, side, false);
      const a = measure(stock, near), b = measure(stock, far);
      const score = Math.min(a.upper, a.lower) - a.gap - a.outside
        + Math.min(b.upper, b.gap, b.lower) - b.outside;
      if (!best || score > best.score) best = { score, focal, eyeOffset, near, far };
    }
  }
  return best;
}

export function compareLodFrames(stock, highest) {
  const a = redMask(stock, 'Stock'), b = redMask(highest, 'Full detail');
  const before = coverage(a), after = coverage(b);
  const common = coverage(a.map((pixel, i) => pixel & b[i]));
  const right = locate(before, 1), left = locate(before, -1);
  const best = right.score >= left.score ? right : left;
  const compare = region => {
    const stock = measure(before, region), highest = measure(after, region);
    const retained = region.bands.map(area => common(area) / (before(area) || 1));
    // A small red HUD symbol or vertical stripe cannot attest a horizontal
    // bar. Require red at both ends of the same upper and lower bands.
    const ends = ([l, t, r, b], sample) => {
      const third = Math.floor((r - l) / 3);
      return Math.min(sample([l, t, l + third, b]), sample([r - third, t, r, b]));
    };
    const barEnds = [ends(region.bands[0], common), ends(region.bands[2], common)];
    return { box: region.box, stock, highest, retained, barEnds };
  };
  const near = compare(best.near), far = compare(best.far);
  const metrics = {
    nearSide: best === right ? 'right' : 'left', focalPixels: best.focal, eyeOffset: best.eyeOffset,
    scoreMargin: Math.abs(right.score - left.score), near, far,
  };
  // Require a distinct red silhouette against its surroundings. Both bars
  // must stay red at the same pixels, ruling out a shifted or vanished sign.
  const visible = m => Math.min(m.upper, m.lower) >= .15 && m.outside < m.upper * .5;
  const split = m => visible(m) && m.gap < .35 * Math.min(m.upper, m.lower);
  const stable = m => m.retained[0] >= .60 && m.retained[2] >= .60 &&
    m.barEnds[0] >= .08 && (m === near || m.barEnds[1] >= .08); // Weapon can hide one end of the lower near bar.
  const failures = [];
  if (metrics.scoreMargin < .12) failures.push('ambiguous stock marker orientation');
  if (!split(near.stock) || !split(near.highest) || !stable(near)) failures.push('near bars not stable');
  if (!visible(far.stock) || far.stock.gap < Math.max(.15, .55 * Math.min(far.stock.upper, far.stock.lower)))
    failures.push('stock far sign not solid');
  if (!split(far.highest) || !stable(far) || far.highest.gap > .25 * far.stock.gap)
    failures.push('far rectangle did not become two bars');
  const report = JSON.stringify(metrics, (_, v) => typeof v === 'number' ? Number(v.toFixed(4)) : v);
  if (failures.length) throw Error('CE LOD pixels: ' + failures.join(', ') + ' ' + report);
  return JSON.parse(report);
}
