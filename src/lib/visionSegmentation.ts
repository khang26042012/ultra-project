// src/lib/visionSegmentation.ts
// AgriVision Computer Vision HUD & Lesion Segmentation Engine
// Integrates Roboflow Instance Segmentation + Gauss Shoelace Area Calculation + Precision Neon HUD

import sharp from 'sharp';
import { analyzeLeafPixels, renderPixelRegionOverlay } from './pixelLeafRegions';
import type { VisionNotice } from '@/types/chat';
import { localizeWithExperimentalYolo, type YoloTiming } from './yoloExperimental';

export interface PolygonPoint {
  x: number;
  y: number;
}

export interface LesionPrediction {
  class: string;
  class_vi: string;
  confidence: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  points: PolygonPoint[];
  area_pixels: number;
  necrosis_percentage: number;
}

export interface VisionSegmentationResult extends VisionNotice {
  success: boolean;
  image_width: number;
  image_height: number;
  total_necrosis_percentage?: number;
  predictions?: LesionPrediction[];
  regions_count?: number;
  detail_image_url?: string;
  annotated_image_url: string;
  summary: string;
  processing_time_ms: number;
  experimental_timing?: YoloTiming;
}

// Universal UTF-8 to Base64 encoder without deprecated unescape()
function stringToBase64(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf-8').toString('base64');
  }
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Gauss Shoelace Formula for arbitrary polygon area
export function calculateShoelaceArea(points: PolygonPoint[]): number {
  const n = points.length;
  if (n < 3) return 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xi = Number(points[i].x) || 0;
    const yi = Number(points[i].y) || 0;
    const xj = Number(points[j].x) || 0;
    const yj = Number(points[j].y) || 0;
    area += xi * yj;
    area -= xj * yi;
  }
  return Math.abs(area) / 2;
}

// Clean raw base64 string
export function sanitizeBase64(base64: string): string {
  if (!base64) return '';
  if (base64.includes(';base64,')) {
    return base64.split(';base64,')[1].trim();
  }
  return base64.replace(/^data:image\/[a-zA-Z0-9.+_-]+;base64,/i, '').trim();
}

// Translate common English crop lesion classes to Vietnamese agronomy terminology
export function translateLesionClass(className: string): string {
  const mapping: Record<string, string> = {
    'blight': 'Bệnh Đốm cháy / Mốc sương',
    'scab': 'Bệnh Ghẻ sẹo / Vảy',
    'rust': 'Bệnh Rỉ sắt',
    'anthracnose': 'Bệnh Thán thư hoại tử',
    'canker': 'Bệnh Ghẻ loét vi khuẩn',
    'leaf_spot': 'Bệnh Đốm lá nấm',
    'mosaic': 'Bệnh Khảm lá virus',
    'mildew': 'Bệnh Phấn trắng / Sương mai',
    'yellow_leaf': 'Bệnh Vàng lá gân xanh',
    'rot': 'Bệnh Thối nhũn / Thối đen',
    'dieback': 'Bệnh Chết ngọn / Khô cành',
    'healthy': 'Mô lá khỏe mạnh',
    'lesion': 'Vết hoại tử bệnh học',
  };

  const lower = className.toLowerCase().trim();
  for (const [key, val] of Object.entries(mapping)) {
    if (lower.includes(key)) return val;
  }
  return className || 'Ổ hoại tử nấm khuẩn';
}

export const MAX_IMAGE_CHARS = 14_000_000;
const MAX_INPUT_PIXELS = 24_000_000;

function notice(
  source: VisionNotice['source'],
  status: VisionNotice['status'],
  summary: string,
  start: number,
  dimensions = { width: 0, height: 0 },
): VisionSegmentationResult {
  return {
    success: status === 'localized',
    source,
    status,
    image_width: dimensions.width,
    image_height: dimensions.height,
    annotated_image_url: '',
    summary,
    processing_time_ms: Date.now() - start,
  };
}

export async function analyzePixelFallback(cleanBase64: string, start = Date.now()): Promise<VisionSegmentationResult> {
  if (!cleanBase64 || cleanBase64.length > MAX_IMAGE_CHARS || !/^[a-zA-Z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return notice('none', 'failed', 'Ảnh không đúng định dạng hoặc quá lớn để phân tích.', start);
  }
  try {
    const image = sharp(Buffer.from(cleanBase64, 'base64'), {
      failOn: 'error',
      limitInputPixels: MAX_INPUT_PIXELS,
    });
    const meta = await image.metadata();
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1) {
      return notice('none', 'failed', 'Chưa hỗ trợ định dạng ảnh này. Hãy thử JPG, PNG hoặc WebP tĩnh.', start);
    }
    // Orient before analysis and use the same pixel plane for mask and displayed image.
    const { data, info } = await image.rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#f4f4f4' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const result = analyzeLeafPixels(data, width, height);
    if (channels !== 3 || result.status === 'abstained') {
      const summary = result.status === 'abstained' && result.reason === 'no_reliable_region'
        ? 'Không tìm được vùng nghi ngờ đủ rõ. Kết quả này không có nghĩa lá khỏe.'
        : 'Chưa tách được một lá rõ khỏi nền. Hãy chụp gần một lá, dưới ánh sáng đều.';
      return notice('pixel_fallback', 'abstained', summary, start, { width, height });
    }
    const marked = await sharp(data, { raw: { width, height, channels: 3 } })
      .composite([{ input: renderPixelRegionOverlay(result.mask, width, height), raw: { width, height, channels: 4 } }])
      .raw().toBuffer({ resolveWithObject: true });
    const markedInput = () => sharp(marked.data, { raw: { width, height, channels: marked.info.channels } });
    const raster = await markedInput().webp({ quality: 92 }).toBuffer();
    // A crop of the same rendered pixels is a viewing aid, not a new mask,
    // different infection measurement or extrapolation beyond the source.
    const focal = [...result.regions].sort((a, b) => b.pixels - a.pixels).find(region =>
      region.maxX - region.minX < width * .58 && region.maxY - region.minY < height * .58);
    let detail: Buffer | undefined;
    if (focal) {
      const xExtent = focal.maxX - focal.minX + 1, yExtent = focal.maxY - focal.minY + 1;
      const span = Math.max(xExtent, yExtent);
      const cropW = Math.min(width, Math.round(Math.max(width * .25, span * 1.9, xExtent + 20)));
      const cropH = Math.min(height, Math.round(Math.max(height * .25, span * 1.9, yExtent + 20)));
      if (cropW * cropH < width * height * .72) {
        const left = Math.max(0, Math.min(width - cropW, Math.round((focal.minX + focal.maxX - cropW) / 2)));
        const top = Math.max(0, Math.min(height - cropH, Math.round((focal.minY + focal.maxY - cropH) / 2)));
        detail = await markedInput().extract({ left, top, width: cropW, height: cropH })
          .resize(448, 448, { fit: 'inside' }).webp({ quality: 89 }).toBuffer();
      }
    }
    return {
      ...notice('pixel_fallback', 'localized', 'Viền hổ phách đánh dấu các vùng đổi màu quan sát được. Không xác định bệnh, tác nhân hay mức độ.', start, { width, height }),
      annotated_image_url: 'data:image/webp;base64,' + raster.toString('base64'),
      ...(detail ? { detail_image_url: 'data:image/webp;base64,' + detail.toString('base64') } : {}),
      regions_count: result.regionCount,
    };
  } catch {
    return notice('none', 'failed', 'Không đọc được ảnh hoặc kích thước ảnh vượt giới hạn. Hãy thử ảnh nhỏ hơn.', start);
  }
}

// Generate AgriTech Vector HUD SVG (Polygon Contour + Heatmap Mask + Corner Brackets + Glass Badge)
export function renderAgriTechHudSvg(
  rawImage: string,
  width: number,
  height: number,
  predictions: LesionPrediction[],
  totalNecrosis: number
): string {
  const safeW = Math.max(50, Number(width) || 640);
  const safeH = Math.max(50, Number(height) || 480);
  const safeNecrosis = isNaN(totalNecrosis) ? 0 : totalNecrosis;

  let imageHref = '';
  if (rawImage.startsWith('http://') || rawImage.startsWith('https://')) {
    imageHref = rawImage;
  } else if (rawImage.startsWith('data:')) {
    imageHref = rawImage;
  } else {
    const cleanBase64 = sanitizeBase64(rawImage);
    let mimeType = 'image/jpeg';
    if (cleanBase64.startsWith('iVBORw0KGgo')) mimeType = 'image/png';
    else if (cleanBase64.startsWith('UklGR')) mimeType = 'image/webp';
    imageHref = `data:${mimeType};base64,${cleanBase64}`;
  }

  // SVG Header & Defs with Neon Glow Filter
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}">
  <defs>
    <filter id="neon-cyan-glow" x="-25%" y="-25%" width="150%" height="150%">
      <feDropShadow dx="0" dy="0" stdDeviation="1.5" flood-color="#00F2FE" flood-opacity="0.95"/>
    </filter>
    <filter id="neon-emerald-glow" x="-25%" y="-25%" width="150%" height="150%">
      <feDropShadow dx="0" dy="0" stdDeviation="1.5" flood-color="#10B981" flood-opacity="0.95"/>
    </filter>
  </defs>

  <!-- Base Image -->
  <image href="${imageHref}" width="${safeW}" height="${safeH}" preserveAspectRatio="xMidYMid meet" />
`;

  // 1. Badge hiển thị diện tích hoại tử
  svg += `
  <g transform="translate(14, 14)">
    <rect width="86" height="26" rx="6" fill="rgba(0, 0, 0, 0.75)" stroke="#00F2FE" stroke-width="1.2" />
    <circle cx="11" cy="13" r="3" fill="#00F2FE" filter="url(#neon-cyan-glow)"/>
    <text x="20" y="17" font-family="monospace, sans-serif" font-size="11.5" font-weight="bold" fill="#00F2FE">S = ${safeNecrosis}%</text>
  </g>
`;

  // 2. Khoanh vùng tổn thương (Polygon contour viền neon phát sáng)
  (predictions || []).forEach((pred, idx) => {
    const isPrimary = idx === 0;
    const strokeColor = isPrimary ? '#00F2FE' : '#10B981';
    const filterId = isPrimary ? 'url(#neon-cyan-glow)' : 'url(#neon-emerald-glow)';

    const validPoints = (pred.points || []).filter(
      (p) => typeof p.x === 'number' && !isNaN(p.x) && typeof p.y === 'number' && !isNaN(p.y)
    );

    if (validPoints.length >= 3) {
      const polyPointsStr = validPoints.map((p) => `${p.x},${p.y}`).join(' ');

      svg += `
  <!-- Khoanh vùng tổn thương #${idx + 1} -->
  <polygon
    points="${polyPointsStr}"
    fill="rgba(0, 242, 254, 0.12)"
    stroke="${strokeColor}"
    stroke-width="1.8"
    stroke-linejoin="round"
    filter="${filterId}"
  />
`;
    }
  });

  svg += `\n</svg>`;

  const svgBase64 = stringToBase64(svg);
  return `data:image/svg+xml;base64,${svgBase64}`;
}

// Master Execution: Calls Roboflow outline segmentation API with Gauss Shoelace area calculation & HUD generation
export async function segmentAndAnnotateCropLesion(
  rawImageInput: string, options: { experimentalYolo?: boolean; signal?: AbortSignal } = {},
): Promise<VisionSegmentationResult> {
  const startTime = Date.now();

  if (typeof rawImageInput !== 'string' || rawImageInput.length < 20 || rawImageInput.length > MAX_IMAGE_CHARS + 64) {
    return notice('none', 'failed', 'Không có ảnh hợp lệ hoặc ảnh quá lớn để phân tích.', startTime);
  }

  const cleanBase64 = sanitizeBase64(rawImageInput);
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return notice('none', 'failed', 'Cần ảnh JPG, PNG hoặc WebP tải lên trực tiếp để phân tích.', startTime);
  }

  if (options.experimentalYolo === true) {
    const result = await localizeWithExperimentalYolo(cleanBase64, options.signal, () => analyzePixelFallback(cleanBase64, startTime));
    const experimental_timing = result.timing;
    if (result.kind === 'localized') {
      return {
        ...notice('yolo26_experimental', 'localized', 'Viền hổ phách chỉ là vùng nghi ngờ do YOLO26 thử nghiệm gợi ý. Có thể đánh dấu nhầm hoặc bỏ sót; không xác định bệnh, tác nhân hay mức độ.', startTime, result),
        annotated_image_url: result.annotated,
        experimental_timing,
      };
    }
    if (result.kind === 'abstained') {
      return { ...notice('yolo26_experimental', 'abstained', 'YOLO26 không tách được vùng nghi ngờ đủ rõ. Kết quả này không có nghĩa cây khỏe.', startTime, result), experimental_timing };
    }
    if (result.kind === 'invalid_input' || result.kind === 'cancelled') {
      return { ...notice('none', 'failed', result.kind === 'invalid_input' ? 'Không đọc được ảnh hoặc ảnh vượt giới hạn. Hãy thử ảnh JPG, PNG hoặc WebP tĩnh.' : 'Đã dừng kiểm tra ảnh.', startTime), experimental_timing };
    }
    if (result.kind === 'optical') {
      return { ...result.optical, summary: 'Không dùng được YOLO26 thử nghiệm. ' + result.optical.summary, experimental_timing };
    }
    return { ...notice('yolo26_experimental', 'abstained', result.kind === 'capacity'
      ? 'Đang có nhiều ảnh chờ kiểm tra. Chưa phân tích ảnh này; hãy thử lại sau ít giây.'
      : 'Đã hết thời gian chờ kiểm tra ảnh. Chưa thể kết luận; hãy thử lại sau.', startTime), experimental_timing };
  }

  // Preserve only explicitly configured legacy Roboflow inference. No embedded credential.
  const apiKey = process.env.ROBOFLOW_API_KEY?.trim();
  if (!apiKey) return analyzePixelFallback(cleanBase64, startTime);

  let width = 640;
  let height = 480;
  let predictions: LesionPrediction[] = [];
  let apiSuccess = false;

  try {
    const roboflowUrl = new URL(process.env.ROBOFLOW_SEGMENTATION_URL || 'https://outline.roboflow.com/plant-disease-segmentation/1');
    roboflowUrl.searchParams.set('api_key', apiKey);

    const res = await fetch(roboflowUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
      body: encodeURIComponent(cleanBase64),
    });

    if (res.ok) {
      const data = await res.json();
      apiSuccess = Array.isArray(data?.predictions);
      if (data.image) {
        width = Math.max(1, Math.min(20000, Number(data.image.width) || 640));
        height = Math.max(1, Math.min(20000, Number(data.image.height) || 480));
      }

      if (Array.isArray(data.predictions) && data.predictions.length > 0) {
        const totalImageArea = Math.max(width * height, 1);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        predictions = data.predictions.map((p: any) => {
          const rawPoints: PolygonPoint[] = Array.isArray(p.points)
            ? p.points.map((pt: { x: number; y: number }) => {
                let px = Number(pt.x) || 0;
                let py = Number(pt.y) || 0;
                // If coordinates are normalized in [0, 1], scale to pixel dimensions
                if (px <= 1.0 && width > 1) px *= width;
                if (py <= 1.0 && height > 1) py *= height;
                return {
                  x: Math.round(px),
                  y: Math.round(py),
                };
              })
            : [];

          if (
            rawPoints.length < 3 &&
            typeof p.width === 'number' &&
            typeof p.height === 'number' &&
            p.width > 0 &&
            p.height > 0
          ) {
            let halfW = p.width / 2;
            let halfH = p.height / 2;
            let cx = p.x || halfW;
            let cy = p.y || halfH;

            if (cx <= 1.0 && width > 1) {
              cx *= width;
              halfW *= width;
            }
            if (cy <= 1.0 && height > 1) {
              cy *= height;
              halfH *= height;
            }

            rawPoints.push(
              { x: Math.round(cx - halfW), y: Math.round(cy - halfH) },
              { x: Math.round(cx + halfW), y: Math.round(cy - halfH) },
              { x: Math.round(cx + halfW), y: Math.round(cy + halfH) },
              { x: Math.round(cx - halfW), y: Math.round(cy + halfH) }
            );
          }

          let area = calculateShoelaceArea(rawPoints);
          if (area === 0 && p.width && p.height) {
            let pw = p.width;
            let ph = p.height;
            if (pw <= 1.0 && width > 1) pw *= width;
            if (ph <= 1.0 && height > 1) ph *= height;
            area = pw * ph * 0.7;
          }

          const necPercent = parseFloat(
            Math.max(0.1, (area / totalImageArea) * 100).toFixed(1)
          );

          return {
            class: p.class || 'plant_disease',
            class_vi: translateLesionClass(p.class || ''),
            confidence: Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1 ? p.confidence : null,
            x: Math.round(p.x || 0),
            y: Math.round(p.y || 0),
            width: Math.round(p.width || 0),
            height: Math.round(p.height || 0),
            points: rawPoints,
            area_pixels: Math.round(area),
            necrosis_percentage: necPercent,
          };
        });
      }
    }
  } catch {
    // Do not log provider URLs or credentials.
    apiSuccess = false;
  }

  if (!apiSuccess) return analyzePixelFallback(cleanBase64, startTime);
  if (predictions.length === 0) {
    return notice('roboflow', 'abstained', 'Không tìm thấy vùng tổn thương rõ trong ảnh. Điều này không xác nhận cây khỏe.', startTime, { width, height });
  }

  // Calculate total necrosis percentage (sum of detected lesion areas relative to total image area)
  const totalNecrosis = parseFloat(
    predictions
      .reduce((acc, p) => acc + p.necrosis_percentage, 0)
      .toFixed(1)
  );

  // Render High-Precision AgriTech HUD Vector Image
  const annotatedImageUrl = renderAgriTechHudSvg(
    rawImageInput,
    width,
    height,
    predictions,
    totalNecrosis
  );

  const processingTime = Date.now() - startTime;

  return {
    success: true,
    source: 'roboflow',
    status: 'localized',
    image_width: width,
    image_height: height,
    total_necrosis_percentage: totalNecrosis,
    predictions,
    annotated_image_url: annotatedImageUrl,
    summary: `Đã bóc tách thành công ${predictions.length} ổ hoại tử với tỷ lệ tổn thương mô S = ${totalNecrosis}%.`,
    processing_time_ms: processingTime,
  };
}
