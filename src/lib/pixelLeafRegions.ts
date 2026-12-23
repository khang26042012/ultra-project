/**
 * Experimental localization, not diagnosis. Deliberately limited to warm,
 * localized color changes enclosed by one dominant green leaf. Reject rather
 * than guess when leaf/background separation or the lesion boundary is unclear.
 */
export type PixelAbstainReason = 'leaf_unclear' | 'no_reliable_region';
export type PixelRegions =
  | { status: 'localized'; mask: Uint8Array; regionCount: number }
  | { status: 'abstained'; reason: PixelAbstainReason };

export function analyzeLeafPixels(rgb: Uint8Array, width: number, height: number): PixelRegions {
  const size = width * height;
  if (width < 64 || height < 64 || width > 512 || height > 512 || rgb.length !== size * 3) {
    return { status: 'abstained', reason: 'leaf_unclear' };
  }

  const green = new Uint8Array(size);
  const warm = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    green[i] = Number(g >= 35 && g - r >= Math.max(6, g * 0.047) && g - b >= Math.max(7, g * 0.064));
    // Shadows preserve dominant hue; exclude dark, grey, white and yellow-green pixels.
    warm[i] = Number(r >= 38 && r <= 246 && ((r - g >= 5 && r - b >= 14 && g - b >= 2) || (r >= g - 2 && g - b >= 26)));
  }

  const tags = new Uint32Array(size);
  const regionQueue = new Uint32Array(size);
  const foreground = new Uint8Array(size);
  let greenArea = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const neighbors = green[i - width - 1] + green[i - width] + green[i - width + 1]
        + green[i - 1] + green[i] + green[i + 1]
        + green[i + width - 1] + green[i + width] + green[i + width + 1];
      foreground[i] = Number(neighbors >= 5);
      greenArea += foreground[i];
    }
  }

  let bestLabel = 0, bestArea = 0, label = 0;
  let bestEdges = 0, bestCenterX = 0, bestCenterY = 0;
  for (let i = 0; i < size; i++) {
    if (!foreground[i] || tags[i]) continue;
    label++;
    let n = 1, sx = 0, sy = 0, edges = 0;
    tags[i] = label;
    regionQueue[0] = i;
    for (let q = 0; q < n; q++) {
      const p = regionQueue[q], x = p % width, y = (p / width) | 0;
      sx += x;
      sy += y;
      if (x <= 2) edges |= 1;
      if (x >= width - 3) edges |= 2;
      if (y <= 2) edges |= 4;
      if (y >= height - 3) edges |= 8;
      // The always-empty outer perimeter prevents horizontal row wrap here.
      for (const j of [p - 1, p + 1, p - width, p + width]) {
        if (foreground[j] && !tags[j]) {
          tags[j] = label;
          regionQueue[n++] = j;
        }
      }
    }
    if (n > bestArea) {
      bestArea = n;
      bestLabel = label;
      bestEdges = edges;
      bestCenterX = sx / n / width;
      bestCenterY = sy / n / height;
    }
  }

  if (bestArea < size * 0.09 || bestArea > size * 0.97 || bestArea < greenArea * 0.49
    || (bestEdges === 15 && bestArea < size * 0.52)
    || bestCenterX < 0.17 || bestCenterX > 0.83 || bestCenterY < 0.17 || bestCenterY > 0.83) {
    return { status: 'abstained', reason: 'leaf_unclear' };
  }

  // Flood only background reachable from the perimeter. Any warm mark attached
  // to this background is not a reliable interior leaf region.
  const seen = new Uint8Array(size);
  let outsideCount = 1;
  seen[0] = 1;
  regionQueue[0] = 0;
  for (let q = 0; q < outsideCount; q++) {
    const p = regionQueue[q], x = p % width;
    for (const j of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
      if (j >= 0 && j < size && tags[j] !== bestLabel && !seen[j]) {
        seen[j] = 1;
        regionQueue[outsideCount++] = j;
      }
    }
  }

  const mask = new Uint8Array(size);
  const minArea = Math.max(9, Math.round(bestArea * 0.00036));
  let regionCount = 0, totalSelected = 0;
  for (let i = 0; i < size; i++) {
    if (seen[i] || tags[i] === bestLabel) continue;
    seen[i] = 1;
    regionQueue[0] = i;
    let n = 1, colored = 0, warmChange = 0, leafChange = 0, leafSides = 0;
    let xMin = width, xMax = 0, yMin = height, yMax = 0;
    for (let q = 0; q < n; q++) {
      const p = regionQueue[q], x = p % width, y = (p / width) | 0;
      xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
      yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
      if (warm[p]) {
        colored++;
        warmChange += rgb[p * 3] - rgb[p * 3 + 1];
      }
      for (const j of [p - 1, p + 1, p - width, p + width]) {
        if (tags[j] === bestLabel) {
          leafSides++;
          leafChange += rgb[j * 3] - rgb[j * 3 + 1];
        } else if (!seen[j]) {
          seen[j] = 1;
          regionQueue[n++] = j;
        }
      }
    }
    const rw = xMax - xMin + 1, rh = yMax - yMin + 1;
    if (n < minArea || n > bestArea * 0.16 || colored < Math.max(minArea, n * 0.47)
      || rw < 3 || rh < 3 || Math.max(rw / rh, rh / rw) > 8 || n < rw * rh * 0.20
      || !leafSides || warmChange / colored - leafChange / leafSides < 21) continue;

    let kept = 0;
    for (let q = 0; q < n; q++) {
      const p = regionQueue[q];
      if (!warm[p]) continue;
      const neighbors = warm[p - width] + warm[p - 1] + warm[p + 1] + warm[p + width];
      if (neighbors >= 2) kept++;
    }
    if (kept < minArea) continue;
    for (let q = 0; q < n; q++) {
      const p = regionQueue[q];
      if (warm[p] && warm[p - width] + warm[p - 1] + warm[p + 1] + warm[p + width] >= 2) mask[p] = 255;
    }
    totalSelected += kept;
    if (++regionCount > 10 || totalSelected > bestArea * 0.13) {
      return { status: 'abstained', reason: 'no_reliable_region' };
    }
  }

  return regionCount > 0
    ? { status: 'localized', mask, regionCount }
    : { status: 'abstained', reason: 'no_reliable_region' };
}

/** Render the actual measured raster boundary: no fitted box, ellipse or free polygon. */
export function renderPixelRegionOverlay(mask: Uint8Array, width: number, height: number): Buffer {
  const rgba = Buffer.alloc(mask.length * 4);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const neighbors = mask[p - 1] + mask[p + 1] + mask[p - width] + mask[p + width];
      if (mask[p]) {
        const boundary = neighbors !== 1020;
        rgba.set([255, boundary ? 201 : 169, boundary ? 92 : 50, boundary ? 244 : 67], p * 4);
      } else if (neighbors > 0) {
        rgba.set([35, 24, 10, 174], p * 4);
      }
    }
  }
  return rgba;
}
