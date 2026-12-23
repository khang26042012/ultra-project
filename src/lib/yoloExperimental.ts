import { X509Certificate } from 'node:crypto';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import { renderPixelRegionOverlay } from './pixelLeafRegions';
import { VisionFifo } from './visionFifo';

// All authorization and the dedicated CA stay in this Node-only module.
// Do not accept a URL from an HTTP request or follow upstream redirects.
const YOLO_ENDPOINT = 'https://nvnmc.asia:26825/v1/segment';
const YOLO_HOST = 'nvnmc.asia';
const MAX_IMAGE_PIXELS = 24_000_000;
const MAX_EDGE = 1400;
const MAX_JPEG_BYTES = 6 * 1024 * 1024;
const MAX_MASK_BYTES = 2 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 5500;
const QUEUE_TIMEOUT_MS = 25000;
const PIPELINE_TIMEOUT_MS = 34000;
const MAX_ADMITTED = 10;
const MAX_ADMITTED_ENCODED_BYTES = 32 * 1024 * 1024;
const MAX_ENCODED_IMAGE = 4 * Math.ceil(MAX_JPEG_BYTES / 3);
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
// Default to one. Raise this only when the private node has been sized and
// independently tested for the same number of parallel requests.
const configuredConcurrency = process.env.YOLO_API_CONCURRENCY?.trim() ?? '';
const remoteSlots = new VisionFifo(/^[1-5]$/.test(configuredConcurrency) ? Number(configuredConcurrency) : 1);
// All Sharp normalization, mask processing and optical fallback share one CPU
// lane. They can overlap remote I/O, but never stampede local raster work.
const imageSlots = new VisionFifo(1);
let admitted = 0;
let admittedEncodedBytes = 0;

type Attempt = 'completed' | 'not_configured' | 'capacity' | 'queue_timeout' | 'deadline' | 'timeout' | 'cancelled' | 'unavailable' | 'invalid_png' | 'invalid_input';
export interface YoloTiming {
  attempt: Attempt;
  queue_ms?: number;
  render_queue_ms?: number;
  prepare_queue_ms?: number;
  prepare_ms?: number;
  remote_ms?: number;
  upstream_inference_ms?: number;
  upstream_total_ms?: number;
  overlay_ms?: number;
}
type Result<T> =
  | { kind: 'localized'; timing: YoloTiming; width: number; height: number; annotated: string }
  | { kind: 'abstained'; timing: YoloTiming; width: number; height: number }
  | { kind: 'optical'; timing: YoloTiming; optical: T }
  | { kind: 'capacity' | 'queue_timeout' | 'deadline' | 'invalid_input' | 'cancelled'; timing: YoloTiming };

function configuration() {
  if (process.env.YOLO_API_ENABLED !== 'true' || process.env.YOLO_API_URL !== YOLO_ENDPOINT) return;
  const token = process.env.YOLO_API_TOKEN?.trim();
  if (!token || !/^[!-~]{16,256}$/.test(token)) return;
  const pem = process.env.YOLO_API_CA_PEM?.trim();
  const b64 = process.env.YOLO_API_CA_B64?.trim();
  if ((!pem && (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64))) || (pem?.length ?? b64?.length ?? 0) > 64_000) return;
  try {
    const ca = pem ? Buffer.from(pem, 'utf8') : Buffer.from(b64!, 'base64');
    // Restrict trust to a single dedicated public CA, not a bundle or system CA list.
    const text = ca.toString('utf8').trim();
    if (!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(text) || !new X509Certificate(ca).ca) return;
    return { token, ca };
  } catch {
    return;
  }
}

function elapsed(t: number) {
  return Math.round((performance.now() - t) * 10) / 10;
}

function upstreamTiming(header: string | string[] | undefined) {
  const timing: Pick<YoloTiming, 'upstream_inference_ms' | 'upstream_total_ms'> = {};
  if (typeof header !== 'string' || header.length > 1024) return timing;
  for (const value of header.split(',')) {
    const match = /^(inference|total);dur=(\d{1,5}(?:\.\d{1,3})?)$/.exec(value.trim());
    if (match) {
      const ms = Number(match[2]);
      if (match[1] === 'inference') timing.upstream_inference_ms = ms;
      else timing.upstream_total_ms = ms;
    }
  }
  return timing;
}

async function requestMask(image: Buffer, config: NonNullable<ReturnType<typeof configuration>>, signal?: AbortSignal) {
  const started = performance.now();
  const timeout = AbortSignal.timeout(REMOTE_TIMEOUT_MS);
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const timing: YoloTiming = { attempt: 'unavailable' };
  let png: Buffer | undefined;
  try {
    png = await new Promise<Buffer>((resolve, reject) => {
      const request = https.request(YOLO_ENDPOINT, {
        method: 'POST', ca: config.ca, servername: YOLO_HOST, rejectUnauthorized: true, minVersion: 'TLSv1.2',
        agent: false, signal: combinedSignal, maxHeaderSize: 8 * 1024,
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'image/jpeg', 'Content-Length': image.length,
          Accept: 'image/png', 'Accept-Encoding': 'identity',
        },
      }, response => {
        if (response.statusCode !== 200 || response.headers['content-type']?.split(';', 1)[0].trim() !== 'image/png'
          || response.headers['x-agrivision-scope'] !== 'experimental-symptom-localization'
          || response.headers['x-agrivision-decision'] !== 'abstain-from-diagnosis'
          || (response.headers['content-encoding'] !== undefined && response.headers['content-encoding'] !== 'identity')) {
          response.destroy();
          reject(new Error('Unexpected upstream response'));
          return;
        }
        const size = response.headers['content-length'];
        if (size !== undefined && (!/^\d{1,8}$/.test(size) || Number(size) > MAX_MASK_BYTES)) {
          timing.attempt = 'invalid_png';
          response.destroy();
          reject(new Error('Upstream body limit'));
          return;
        }
        const chunks: Buffer[] = [];
        let actual = 0;
        response.on('data', (chunk: Buffer) => {
          actual += chunk.length;
          if (actual > MAX_MASK_BYTES) {
            timing.attempt = 'invalid_png';
            response.destroy(new Error('Upstream body limit'));
          } else chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('aborted', () => reject(new Error('Upstream response interrupted')));
        response.on('end', () => {
          Object.assign(timing, upstreamTiming(response.headers['server-timing']));
          timing.attempt = 'completed';
          resolve(Buffer.concat(chunks, actual));
        });
      });
      request.on('error', reject);
      request.end(image);
    });
  } catch {
    if (signal?.aborted) timing.attempt = 'cancelled';
    else if (timeout.aborted) timing.attempt = 'timeout';
    // Deliberately do not expose exception messages, response bodies or credentials.
  }
  timing.remote_ms = elapsed(started);
  return { png, timing };
}

export async function localizeWithExperimentalYolo<T>(
  cleanBase64: string, signal: AbortSignal | undefined, opticalFallback: () => Promise<T>,
): Promise<Result<T>> {
  if (signal?.aborted) return { kind: 'cancelled', timing: { attempt: 'cancelled' } };
  if (cleanBase64.length > MAX_ENCODED_IMAGE) return { kind: 'invalid_input', timing: { attempt: 'invalid_input' } };
  if (admitted >= MAX_ADMITTED || admittedEncodedBytes + cleanBase64.length > MAX_ADMITTED_ENCODED_BYTES) {
    return { kind: 'capacity', timing: { attempt: 'capacity' } };
  }
  admitted++;
  admittedEncodedBytes += cleanBase64.length;
  const started = performance.now();
  const budget = AbortSignal.timeout(PIPELINE_TIMEOUT_MS);
  const jobSignal = signal ? AbortSignal.any([signal, budget]) : budget;
  const stopped = (timing: YoloTiming): Result<T> => {
    const result = signal?.aborted ? 'cancelled' : 'deadline';
    return { kind: result, timing: { ...timing, attempt: result } };
  };
  const runOptical = async (timing: YoloTiming): Promise<Result<T>> => {
    const wait = performance.now();
    const release = await imageSlots.acquire(jobSignal);
    timing.render_queue_ms = Math.round(((timing.render_queue_ms ?? 0) + elapsed(wait)) * 10) / 10;
    if (!release) return stopped(timing);
    try {
      if (jobSignal.aborted) return stopped(timing);
      const optical = await opticalFallback();
      return jobSignal.aborted ? stopped(timing) : { kind: 'optical', timing, optical };
    } finally { release(); }
  };
  let releaseUpstream: (() => void) | undefined;
  try {
    const config = configuration();
    if (!config) return await runOptical({ attempt: 'not_configured' });
    const queueBudget = AbortSignal.timeout(QUEUE_TIMEOUT_MS);
    releaseUpstream = await remoteSlots.acquire(AbortSignal.any([jobSignal, queueBudget]));
    const queue_ms = elapsed(started);
    if (!releaseUpstream) {
      if (jobSignal.aborted) return stopped({ attempt: 'cancelled', queue_ms });
      return { kind: 'queue_timeout', timing: { attempt: 'queue_timeout', queue_ms } };
    }
    if (jobSignal.aborted) return stopped({ attempt: 'cancelled', queue_ms });

    const waitingForPrepare = performance.now();
    const releasePrepare = await imageSlots.acquire(AbortSignal.any([jobSignal, queueBudget]));
    const prepare_queue_ms = elapsed(waitingForPrepare);
    if (!releasePrepare) {
      if (jobSignal.aborted) return stopped({ attempt: 'cancelled', queue_ms, prepare_queue_ms });
      return { kind: 'queue_timeout', timing: { attempt: 'queue_timeout', queue_ms, prepare_queue_ms } };
    }
    const prepare = performance.now();
    let normalized: { data: Buffer; info: { width: number; height: number } };
    try {
      if (jobSignal.aborted) return stopped({ attempt: 'cancelled', queue_ms, prepare_queue_ms });
      // A queued request holds encoded input only. Decode/raster allocations happen only at a slot.
      const photo = sharp(Buffer.from(cleanBase64, 'base64'), { failOn: 'error', limitInputPixels: MAX_IMAGE_PIXELS });
      const meta = await photo.metadata();
      if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) > 1) throw new Error('Unsupported input');
      normalized = await photo.rotate().resize(MAX_EDGE, MAX_EDGE, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#f4f4f4' }).toColourspace('srgb').removeAlpha().jpeg({ quality: 89 }).toBuffer({ resolveWithObject: true });
      if (normalized.data.length > MAX_JPEG_BYTES) throw new Error('Image body limit');
    } catch {
      return { kind: 'invalid_input', timing: { attempt: 'invalid_input', queue_ms, prepare_queue_ms, prepare_ms: elapsed(prepare) } };
    } finally {
      releasePrepare();
    }
    const prepare_ms = elapsed(prepare);
    if (jobSignal.aborted) return stopped({ attempt: 'cancelled', queue_ms, prepare_queue_ms, prepare_ms });
    // An HTTP disconnect cannot stop a native inference already executing on
    // the node. Keep its slot until that request concludes or reaches its hard
    // deadline, then discard the result for a client that already cancelled.
    const { png, timing } = await requestMask(normalized.data, config, budget);
    timing.queue_ms = queue_ms;
    timing.prepare_queue_ms = prepare_queue_ms;
    timing.prepare_ms = prepare_ms;
    // The remote request has finished. Let the oldest waiting request advance
    // before decoding the mask and rendering the overlay on the local CPU.
    releaseUpstream();
    releaseUpstream = undefined;
    if (jobSignal.aborted) return stopped(timing);
    if (!png) return await runOptical(timing);

    const { width, height } = normalized.info;
    const wait = performance.now();
    const releaseRender = await imageSlots.acquire(jobSignal);
    timing.render_queue_ms = Math.round(((timing.render_queue_ms ?? 0) + elapsed(wait)) * 10) / 10;
    if (!releaseRender) return stopped(timing);
    const overlay = performance.now();
    try {
      if (jobSignal.aborted) return stopped(timing);
      // The private API returns an 8-bit grayscale PNG. Check the actual header,
      // exact upload dimensions and every decoded value before using any pixels.
      if (png.length < 33 || !png.subarray(0, 8).equals(PNG_MAGIC) || png.readUInt32BE(8) !== 13
        || png.toString('ascii', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height
        || png[24] !== 8 || png[25] !== 0) throw new Error('Invalid mask header');
      const mask = await sharp(png, { failOn: 'error', limitInputPixels: MAX_EDGE * MAX_EDGE }).toColourspace('b-w').raw().toBuffer();
      if (jobSignal.aborted) return stopped(timing);
      if (mask.length !== width * height) throw new Error('Misaligned mask');
      let foreground = 0;
      for (const value of mask) {
        if (value === 255) foreground++;
        else if (value !== 0) throw new Error('Nonbinary mask');
      }
      if (foreground === 0 || foreground === mask.length) {
        return { kind: 'abstained', width, height, timing: { ...timing, overlay_ms: elapsed(overlay) } };
      }
      const marked = await sharp(normalized.data)
        .composite([{ input: renderPixelRegionOverlay(mask, width, height), raw: { width, height, channels: 4 } }])
        .webp({ quality: 88 }).toBuffer();
      timing.overlay_ms = elapsed(overlay);
      if (jobSignal.aborted) return stopped(timing);
      return { kind: 'localized', width, height, annotated: 'data:image/webp;base64,' + marked.toString('base64'), timing };
    } catch {
      // Release the render stage before attempting the bounded optical fallback.
    } finally {
      releaseRender();
    }
    return await runOptical({ ...timing, attempt: 'invalid_png', overlay_ms: elapsed(overlay) });
  } finally {
    releaseUpstream?.();
    admitted--;
    admittedEncodedBytes -= cleanBase64.length;
  }
}
