import { findOpticalAnchors } from './pixelLeafAnchors';

/**
 * Experimental optical cue only. A foreground component provides the reference,
 * nearby pixels provide illumination-normalized color/texture cues, and every
 * accepted mask pixel must have evidence. Rendered halo is not mask area.
 */
export type PixelAbstainReason = 'leaf_unclear' | 'no_reliable_region';
export type PixelRegion = { minX: number; minY: number; maxX: number; maxY: number; pixels: number };
export type PixelRegions =
  | { status: 'localized'; mask: Uint8Array; regionCount: number; regions: PixelRegion[] }
  | { status: 'abstained'; reason: PixelAbstainReason };

export type OpticalProfile = Readonly<{
  seed: number; grow: number; minChroma: number; minArea: number;
  maxRegion: number; minSeedFraction: number; minRef: number;
  edgeAccess: boolean; anchorExpansion?: number;
}>;

export const CALIBRATION_PROFILES = {
  anchorGuarded: { seed: 27, grow: 14, minChroma: 9, minArea: 14, maxRegion: .16, minSeedFraction: .055, minRef: .21, edgeAccess: false, anchorExpansion: 6 },
  anchorBalanced: { seed: 22, grow: 11, minChroma: 8, minArea: 12, maxRegion: .20, minSeedFraction: .04, minRef: .17, edgeAccess: true, anchorExpansion: 10 },
  anchorReach: { seed: 21, grow: 9, minChroma: 7, minArea: 11, maxRegion: .22, minSeedFraction: .035, minRef: .15, edgeAccess: true, anchorExpansion: 16 },
  anchorSustained: { seed: 23, grow: 11, minChroma: 7, minArea: 12, maxRegion: .21, minSeedFraction: .04, minRef: .17, edgeAccess: false, anchorExpansion: 16 },
} as const satisfies Record<string, OpticalProfile>;

const ACTIVE_OPTICAL_PROFILE: keyof typeof CALIBRATION_PROFILES = 'anchorReach';

const LINEAR_SRGB = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
});
const labF = (x: number) => x > .0088564517 ? Math.cbrt(x) : 7.787037 * x + 16 / 116;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Separable square min/max filter used for tiny foreground and candidate gaps. */
function morph(src: Uint8Array, width: number, height: number, radius: number, dilate: boolean): Uint8Array {
  const temp = new Uint8Array(src.length);
  const dst = new Uint8Array(src.length);
  const wanted = dilate ? 1 : 0;
  for (let y = 0; y < height; y++) {
    const base = y * width;
    for (let x = 0; x < width; x++) {
      let v = 1 - wanted;
      for (let xx = x - radius; xx <= x + radius; xx++) {
        if ((xx >= 0 && xx < width ? src[base + xx] : 0) === wanted) { v = wanted; break; }
      }
      temp[base + x] = v;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 1 - wanted;
      for (let yy = y - radius; yy <= y + radius; yy++) {
        if ((yy >= 0 && yy < height ? temp[yy * width + x] : 0) === wanted) { v = wanted; break; }
      }
      dst[y * width + x] = v;
    }
  }
  return dst;
}

function closed(src: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  return morph(morph(src, width, height, radius, true), width, height, radius, false);
}

function wave(start: number, labels: Uint32Array, id: number, bitmap: Uint8Array, queue: Uint32Array, w: number, h: number) {
  labels[start] = id;
  queue[0] = start;
  let n = 1;
  for (let i = 0; i < n; i++) {
    const p = queue[i], x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q >= 0 && q < w * h && bitmap[q] && !labels[q]) {
        labels[q] = id;
        queue[n++] = q;
      }
    }
  }
  return n;
}

function inferMultiscaleRegions(
  rgb: Uint8Array,
  width: number,
  height: number,
  profile: OpticalProfile,
  anchorMask?: Uint8Array,
): PixelRegions {
  const size = width * height;
  if (width < 64 || height < 64 || width > 512 || height > 512 || rgb.length !== size * 3) {
    return { status: 'abstained', reason: 'leaf_unclear' };
  }

  const lum = new Float32Array(size);
  const aa = new Float32Array(size);
  const bb = new Float32Array(size);
  const seedTone = new Uint8Array(size);
  const growTone = new Uint8Array(size);
  const green = new Uint8Array(size);
  const greenCore = new Uint8Array(size);
  const texture = new Float32Array(size);
  for (let i = 0, j = 0; i < size; i++, j += 3) {
    const r8 = rgb[j], g8 = rgb[j + 1], b8 = rgb[j + 2];
    const r = LINEAR_SRGB[r8], g = LINEAR_SRGB[g8], b = LINEAR_SRGB[b8];
    const x = labF((.4124564 * r + .3575761 * g + .1804375 * b) / .95047);
    const y = labF(.2126729 * r + .7151522 * g + .072175 * b);
    const z = labF((.0193339 * r + .119192 * g + .9503041 * b) / 1.08883);
    const l = 116 * y - 16, a = 500 * (x - y), k = 200 * (y - z);
    lum[i] = l; aa[i] = a; bb[i] = k;
    const max = Math.max(r8, g8, b8), min = Math.min(r8, g8, b8);
    const delta = max - min;
    const sat = delta / Math.max(max, 1);
    let hue = 0;
    if (delta > 0) {
      hue = 60 * (max === r8 ? (g8 - b8) / delta : max === g8 ? (b8 - r8) / delta + 2 : (r8 - g8) / delta + 4);
      if (hue < 0) hue += 360;
    }
    green[i] = Number(l >= 15 && l <= 94 && sat >= .12 && hue >= 47 && hue <= 172 && a <= -5 && g8 >= r8 - 5);
    greenCore[i] = Number(green[i] && a <= -9 && g8 >= r8 + 4);
    // Brightness alone is not evidence: a neutral shadow or specular reflection
    // is not a seed, even when the local luminance differs strongly.
    const warmHue = (hue >= 4 && hue <= 76) || hue >= 346;
    seedTone[i] = Number(l >= 20 && l <= 91 && sat >= .16 && warmHue
      && (a >= 0 || (a >= -5 && k >= 15 && r8 >= g8 - 5)));
    growTone[i] = Number(l >= 15 && l <= 94 && sat >= .11
      && ((a >= -8 && b8 <= Math.max(r8, g8) - 7 && hue <= 89) || (a >= 4 && sat >= .16)));
  }

  const soft = closed(green, width, height, Math.max(1, Math.round(Math.min(width, height) / 180)));
  const labels = new Uint32Array(size);
  const queue = new Uint32Array(size);
  let totalLeaf = 0, chosen = 0, selectedArea = 0, component = 0;
  const areas: { id: number; n: number; centerX: number; centerY: number; rank: number }[] = [];
  for (let i = 0; i < size; i++) {
    if (!soft[i] || labels[i]) continue;
    const id = ++component, n = wave(i, labels, id, soft, queue, width, height);
    totalLeaf += n;
    if (n < size * .025) continue;
    let cx = 0, cy = 0;
    for (let j = 0; j < n; j++) { cx += queue[j] % width; cy += (queue[j] / width) | 0; }
    const centerX = cx / n / width, centerY = cy / n / height;
    areas.push({ id, n, centerX, centerY, rank: n * (1 - .45 * Math.hypot(centerX - .5, centerY - .5)) });
  }
  areas.sort((a, b) => b.rank - a.rank);
  const dominant = areas[0];
  if (dominant && dominant.centerX >= .14 && dominant.centerX <= .86 && dominant.centerY >= .14 && dominant.centerY <= .86) {
    chosen = dominant.id;
    selectedArea = dominant.n;
  }
  if (!chosen || selectedArea < size * .08 || selectedArea > size * .985 || selectedArea < totalLeaf * .41) {
    return { status: 'abstained', reason: 'leaf_unclear' };
  }

  // Distinguish enclosed color changes from soil/background connected to the
  // image border. A fringe candidate additionally needs opposing leaf support.
  const exterior = new Uint8Array(size);
  let end = 1;
  exterior[0] = 1; queue[0] = 0;
  for (let q = 0; q < end; q++) {
    const p = queue[q], x = p % width;
    for (const j of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
      if (j >= 0 && j < size && labels[j] !== chosen && !exterior[j]) {
        exterior[j] = 1; queue[end++] = j;
      }
    }
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      texture[i] = Math.min(20, .25 * (Math.abs(lum[i - 1] - lum[i]) + Math.abs(lum[i + 1] - lum[i])
        + Math.abs(lum[i - width] - lum[i]) + Math.abs(lum[i + width] - lum[i])));
    }
  }

  // Integral planes provide statistics over three spatial supports without
  // sampling the scene exterior. Clip reference values to limit outliers.
  const stride = width + 1, length = stride * (height + 1);
  const count = new Float32Array(length);
  const sumL = new Float32Array(length);
  const sumA = new Float32Array(length);
  const sumA2 = new Float32Array(length);
  const sumB = new Float32Array(length);
  const sumT = new Float32Array(length);
  let refPixels = 0;
  for (let y = 0; y < height; y++) {
    let cn = 0, sl = 0, sa = 0, sa2 = 0, sb = 0, st = 0;
    const prev = y * stride, row = prev + stride;
    for (let x = 0; x < width; x++) {
      const i = y * width + x, j = x + 1;
      if (labels[i] === chosen && greenCore[i]) {
        const a = clamp(aa[i], -42, -6);
        cn++; sl += clamp(lum[i], 17, 89); sa += a; sa2 += a * a;
        sb += clamp(bb[i], -15, 57); st += Math.min(11, texture[i]);
      }
      count[row + j] = count[prev + j] + cn;
      sumL[row + j] = sumL[prev + j] + sl;
      sumA[row + j] = sumA[prev + j] + sa;
      sumA2[row + j] = sumA2[prev + j] + sa2;
      sumB[row + j] = sumB[prev + j] + sb;
      sumT[row + j] = sumT[prev + j] + st;
    }
    refPixels += cn;
  }
  if (refPixels < selectedArea * .32) return { status: 'abstained', reason: 'leaf_unclear' };

  const areaSum = (p: Float32Array, a: number, b: number, c: number, d: number) => p[d] - p[b] - p[c] + p[a];
  const scale = Math.min(width, height) / 400;
  const radii = [Math.max(4, Math.round(7 * scale)), Math.max(8, Math.round(17 * scale)), Math.max(14, Math.round(35 * scale))];
  const high = new Uint8Array(size);
  const weak = new Uint8Array(size);
  const near = new Uint8Array(size);
  const rim = radii[0];
  for (let y = rim; y < height - rim; y++) {
    for (let x = rim; x < width - rim; x++) {
      const i = y * width + x;
      if (anchorMask?.[i]) {
        high[i] = 1; weak[i] = 1; near[i] = 1;
        continue;
      }
      // Anchored regions can grow through a darker/less saturated rim, but
      // only where measured chroma still differs from nearby green tissue.
      const mutedRim = Boolean(anchorMask) && lum[i] >= 17 && lum[i] <= 90
        && aa[i] >= -10 && bb[i] >= -3 && rgb[i * 3] >= rgb[i * 3 + 1] - 11;
      if (!seedTone[i] && !growTone[i] && !mutedRim) continue;
      const fringe = Boolean(exterior[i]);
      if (fringe && !profile.edgeAccess) continue;
      let support = 0, seedVotes = 0, growVotes = 0, nearVotes = 0;
      let strongest = -Infinity, bestCoverage = 0;
      for (const r of radii) {
        const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1);
        const y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
        const a = y0 * stride + x0, b = y0 * stride + x1, c = y1 * stride + x0, d = y1 * stride + x1;
        const n = areaSum(count, a, b, c, d);
        const coverage = n / ((x1 - x0) * (y1 - y0));
        if (n < 12 || coverage < profile.minRef) continue;
        if (fringe) {
          const left = areaSum(count, a, y0 * stride + x, c, y1 * stride + x);
          const upper = areaSum(count, a, b, y * stride + x0, y * stride + x1);
          // Soil gaps between unrelated leaves are not permitted just because
          // one nearby pixel happens to match a warm color.
          if (coverage < .41 || Math.min(left, n - left, upper, n - upper) < n * .16) continue;
        }
        support++;
        bestCoverage = Math.max(bestCoverage, coverage);
        const refA = areaSum(sumA, a, b, c, d) / n;
        const refL = areaSum(sumL, a, b, c, d) / n;
        const refB = areaSum(sumB, a, b, c, d) / n;
        const refT = areaSum(sumT, a, b, c, d) / n;
        const chroma = aa[i] - refA;
        if (chroma < profile.minChroma - 2) continue;
        const colorNoise = Math.sqrt(Math.max(0, areaSum(sumA2, a, b, c, d) / n - refA * refA));
        const darkening = clamp(refL - lum[i] - 6, 0, 28);
        const warmShift = clamp(bb[i] - refB + 1, 0, 22);
        const edgeNoise = clamp(texture[i] - refT, 0, 9);
        // Perceptual color is primary; a brightness or texture change can
        // corroborate, but cannot itself make a candidate.
        const score = chroma - .38 * colorNoise + .23 * darkening + .12 * warmShift + .24 * edgeNoise;
        strongest = Math.max(strongest, score);
        if (score >= profile.seed + (fringe ? 4 : 0) && chroma >= profile.minChroma + 2) seedVotes++;
        if (score >= profile.grow + (fringe ? 3 : 0)) growVotes++;
        if (score >= profile.grow - 2) nearVotes++;
      }
      if (seedTone[i] && seedVotes >= 1 && (growVotes >= 2 || (!fringe && strongest >= profile.seed + 5 && bestCoverage >= .35))) high[i] = 1;
      if (high[i] || (growTone[i] && (growVotes >= 2 || (!fringe && growVotes === 1 && strongest >= profile.grow + 5 && bestCoverage >= .32)))
        || (mutedRim && !fringe && growVotes >= 1 && bestCoverage >= .26 && (nearVotes >= 2 || strongest >= profile.grow + 4))) weak[i] = 1;
      if (!fringe && (growTone[i] || mutedRim) && nearVotes >= 1 && support >= 1) near[i] = 1;
    }
  }

  // Multi-source seeded growth; traversing an area is not equivalent to
  // dilating it. Each traversed pixel passed the lower optical threshold.
  const visited = new Uint32Array(size);
  const grown = new Uint8Array(size);
  let seedGroups = 0;
  for (let i = 0; i < size; i++) {
    if (!high[i] || visited[i]) continue;
    const n = wave(i, visited, ++seedGroups, weak, queue, width, height);
    if (n > selectedArea * profile.maxRegion) continue;
    for (let k = 0; k < n; k++) grown[queue[k]] = 1;
  }

  // Close sub-pixel looking gaps after scaling, but keep a new pixel only if
  // it independently met the relaxed evidence threshold. This is not a halo.
  const smallClose = closed(grown, width, height, 1);
  for (let i = 0; i < size; i++) if (smallClose[i] && near[i]) grown[i] = 1;

  visited.fill(0);
  const mask = new Uint8Array(size);
  const regions: PixelRegion[] = [];
  let total = 0, group = 0;
  const minPixels = Math.max(profile.minArea, Math.round(selectedArea * .00035));
  for (let i = 0; i < size; i++) {
    if (!grown[i] || visited[i]) continue;
    const n = wave(i, visited, ++group, grown, queue, width, height);
    if (n < minPixels || n > selectedArea * profile.maxRegion) continue;
    let minX = width, maxX = 0, minY = height, maxY = 0, strong = 0, fringe = 0;
    for (let k = 0; k < n; k++) {
      const p = queue[k], x = p % width, y = (p / width) | 0;
      minX = Math.min(x, minX); maxX = Math.max(x, maxX);
      minY = Math.min(y, minY); maxY = Math.max(y, maxY);
      strong += high[p];
      fringe += exterior[p];
    }
    const w = maxX - minX + 1, h = maxY - minY + 1;
    if (Math.min(w, h) < 3 || Math.max(w / h, h / w) > 12 || n < w * h * .16
      || strong < Math.max(4, n * profile.minSeedFraction) || fringe > n * .33) continue;
    for (let k = 0; k < n; k++) mask[queue[k]] = 255;
    regions.push({ minX, minY, maxX, maxY, pixels: n });
    total += n;
  }

  // Diffuse tint/overcrowded optical candidates are ambiguous, not severe
  // disease. Use no area percentage or damage score.
  if (!regions.length || regions.length > 16 || total > selectedArea * .22) {
    return { status: 'abstained', reason: 'no_reliable_region' };
  }
  return { status: 'localized', mask, regionCount: regions.length, regions };
}

/** Confirm a color anchor before showing any result. The newer local model
 * can add evidenced pixels on anchored components, not new disconnected
 * marks on photos the original tool would have abstained on. */
export function analyzeLeafPixels(
  rgb: Uint8Array,
  width: number,
  height: number,
  profile: OpticalProfile = CALIBRATION_PROFILES[ACTIVE_OPTICAL_PROFILE],
): PixelRegions {
  const anchor = findOpticalAnchors(rgb, width, height);
  if (anchor.status === 'abstained') return anchor;
  const local = inferMultiscaleRegions(rgb, width, height, profile, anchor.mask);
  const combined = anchor.mask.slice();
  const visited = new Uint32Array(combined.length);
  const queue = new Uint32Array(combined.length);
  let id = 0;
  if (local.status === 'localized') {
    const evidence = Uint8Array.from(local.mask, x => Number(x !== 0));
    for (let i = 0; i < evidence.length; i++) {
      if (!evidence[i] || visited[i]) continue;
      const n = wave(i, visited, ++id, evidence, queue, width, height);
      let shared = 0;
      for (let j = 0; j < n; j++) if (anchor.mask[queue[j]]) shared++;
      // Regions are computed from genuine neighboring color/texture evidence,
      // not an ellipse or an arbitrary dilation. The ratio is only a veto
      // on diffuse regions disproportionately larger than their shared seed.
      if (shared < 4 || n > shared * (profile.anchorExpansion ?? 8)) continue;
      for (let j = 0; j < n; j++) combined[queue[j]] = 255;
    }
  }

  const regions: PixelRegion[] = [];
  const finalMask = Uint8Array.from(combined, p => Number(p !== 0));
  visited.fill(0); id = 0;
  for (let i = 0; i < finalMask.length; i++) {
    if (!finalMask[i] || visited[i]) continue;
    const n = wave(i, visited, ++id, finalMask, queue, width, height);
    let minX = width, maxX = 0, minY = height, maxY = 0;
    for (let j = 0; j < n; j++) {
      const p = queue[j], x = p % width, y = (p / width) | 0;
      minX = Math.min(x, minX); maxX = Math.max(x, maxX);
      minY = Math.min(y, minY); maxY = Math.max(y, maxY);
    }
    if (n >= 5) regions.push({ minX, minY, maxX, maxY, pixels: n });
  }
  return { status: 'localized', mask: combined, regions, regionCount: regions.length || anchor.regionCount };
}

/**
 * High-contrast display raster: the darkest outer halo and bright inner rim
 * improve visibility on small screens. Neither is part of the optical mask.
 */
export function renderPixelRegionOverlay(mask: Uint8Array, width: number, height: number): Buffer {
  const plane = Uint8Array.from(mask, p => Number(p > 0));
  const expanded = morph(plane, width, height, 2, true);
  const inner = morph(plane, width, height, 1, false);
  const rgba = Buffer.alloc(mask.length * 4);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) {
      if (!inner[i]) rgba.set([255, 226, 149, 255], i * 4);
      else rgba.set([255, 165, 48, 75], i * 4);
    } else if (expanded[i]) {
      rgba.set([19, 15, 11, 207], i * 4);
    }
  }
  return rgba;
}
