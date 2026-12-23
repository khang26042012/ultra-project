import { NextRequest, NextResponse } from 'next/server';
import { MAX_IMAGE_CHARS, segmentAndAnnotateCropLesion } from '@/lib/visionSegmentation';
import { JsonBodyLimitError, readBoundedJson } from '@/lib/boundedJson';

export const runtime = 'nodejs';
const responseHeaders = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => NextResponse.json({ success: false, source: 'none', status: 'failed', error }, { status, headers: responseHeaders });

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await readBoundedJson(req, MAX_IMAGE_CHARS + 512);
  } catch (err) {
    return err instanceof JsonBodyLimitError ? fail('Ảnh tải lên vượt giới hạn.', 413) : fail('Dữ liệu JSON không hợp lệ.', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('Dữ liệu JSON không hợp lệ.', 400);
  const { imageBase64, image, experimentalYolo } = body as Record<string, unknown>;
  const photo = imageBase64 ?? image;
  if (typeof photo !== 'string' || !photo) return fail('Thiếu trường imageBase64 trong dữ liệu gửi lên.', 400);
  if (photo.length > MAX_IMAGE_CHARS + 64) return fail('Ảnh tải lên vượt giới hạn.', 413);

  try {
    const result = await segmentAndAnnotateCropLesion(photo, { experimentalYolo: experimentalYolo === true, signal: req.signal });
    const timing = [`app-vision;dur=${result.processing_time_ms}`];
    const experimental = result.experimental_timing;
    if (experimental) {
      for (const [label, ms] of [
        ['yolo-queue', experimental.queue_ms],
        ['yolo-render-queue', experimental.render_queue_ms],
        ['yolo-prepare-queue', experimental.prepare_queue_ms],
        ['yolo-prepare', experimental.prepare_ms],
        ['yolo-remote', experimental.remote_ms],
        ['yolo-infer', experimental.upstream_inference_ms],
        ['yolo-upstream', experimental.upstream_total_ms],
        ['yolo-overlay', experimental.overlay_ms],
      ] as const) if (ms !== undefined && Number.isFinite(ms) && ms >= 0) timing.push(`${label};dur=${ms}`);
    }
    const congested = experimental?.attempt === 'capacity' || experimental?.attempt === 'queue_timeout' || experimental?.attempt === 'deadline';
    return NextResponse.json(result, {
      status: congested ? 429 : 200,
      headers: { ...responseHeaders, 'Server-Timing': timing.join(', '), ...(congested ? { 'Retry-After': '2' } : {}) },
    });
  } catch {
    return fail('Chưa hoàn tất kiểm tra ảnh. Hãy thử lại.', 500);
  }
}
