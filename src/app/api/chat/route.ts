import { NextRequest } from 'next/server';
import { AGRIVISION_MASTER_SYSTEM_PROMPT } from '@/lib/systemPrompt';
import { searchCropKnowledge } from '@/lib/cropSearch';
import { executeTavilySearch } from '@/lib/tavilySearch';
import { SEGMENT_CROP_LESION_TOOL } from '@/lib/aiTools';
import { segmentAndAnnotateCropLesion, type VisionSegmentationResult } from '@/lib/visionSegmentation';
import { resolveChatGatewayModel } from '@/lib/chatModels';
import { isCandidateVisionSource } from '@/types/chat';
import { JsonBodyLimitError, readBoundedJson } from '@/lib/boundedJson';

export const runtime = 'nodejs';

// Configurable AI Gateway & Web Search endpoints
const rawGatewayUrl =
  process.env.AI_GATEWAY_URL ||
  process.env.NINEROUTER_API_URL ||
  'http://nvnmc.asia:26627/v1/chat/completions';
const AI_GATEWAY_URL = rawGatewayUrl.endsWith('/chat/completions')
  ? rawGatewayUrl
  : `${rawGatewayUrl.replace(/\/+$/, '')}/chat/completions`;

const rawSearchUrl = process.env.SEARCH_API_URL;
const SEARCH_API_URL = rawSearchUrl
  ? rawSearchUrl
  : rawGatewayUrl.includes('/chat/completions')
  ? rawGatewayUrl.replace('/chat/completions', '/search')
  : `${rawGatewayUrl.replace(/\/+$/, '')}/search`;

const AI_GATEWAY_KEY =
  process.env.AI_GATEWAY_KEY ||
  process.env.NINEROUTER_API_KEY ||
  '';

// Definition of In-Context Pathology Database Search Tool
const SEARCH_CROP_DATABASE_TOOL = {
  type: 'function',
  function: {
    name: 'search_crop_database',
    description:
      'Tra cứu hồ sơ bệnh học thực vật chuẩn xác trong kho tri thức nội tại AgriVision (1.534 loài cây & 6.983 phác đồ). Dùng ngay khi người dùng hỏi về bệnh cây trồng, triệu chứng vàng lá, thối rễ, xì mủ, sâu bệnh, hoặc sau khi phân tích hình ảnh cây trồng.',
    parameters: {
      type: 'object',
      properties: {
        crop_name: {
          type: 'string',
          description:
            'Tên cây trồng cần tra cứu (ví dụ: "sầu riêng", "bưởi năm roi", "cà chua", "lúa", "việt quất",...)',
        },
        symptoms: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Danh sách các triệu chứng quan sát được (ví dụ: ["xì mủ thân", "thối rễ", "vàng lá gân xanh", "cháy đọt"])',
        },
      },
      required: ['crop_name'],
    },
  },
};

// Definition of Real-time Web Search Tool
const WEB_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description:
      'Tra cứu thông tin thực tế trên web về thuốc bảo vệ thực vật, danh mục thuốc BVTV được phép lưu hành tại Việt Nam, giá cả vật tư, dịch bệnh cây trồng, khuyến nông Vĩnh Long và Đồng bằng sông Cửu Long.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Từ khóa tra cứu thực tế trên web (ví dụ: "thuốc sinh học trị rầy nâu hại lúa Vĩnh Long")',
        },
      },
      required: ['query'],
    },
  },
};

// Resilient fetch with automatic exponential retry, timeout, and parent signal cancellation
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 2,
  delayMs = 1200,
  timeoutMs = 30000
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combinedSignal = options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;

      const res = await fetch(url, { ...options, signal: combinedSignal });
      if (res.ok || (res.status < 500 && res.status !== 429) || attempt > retries) {
        return res;
      }
      console.warn(`Gateway fetch returned ${res.status}, retrying ${attempt}/${retries}...`);
    } catch (err: unknown) {
      lastError = err;
      if ((err as Error)?.name === 'AbortError') throw err;
      if (attempt > retries) throw err;
    }
    await new Promise((r) => setTimeout(r, delayMs * attempt));
  }
  throw lastError;
}

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await readBoundedJson(req, 40 * 1024 * 1024);
  } catch (error) {
    const tooLarge = error instanceof JsonBodyLimitError;
    return new Response(JSON.stringify({ error: tooLarge ? 'Tin nhắn và ảnh đính kèm vượt giới hạn' : 'Định dạng yêu cầu JSON không hợp lệ' }), {
      status: tooLarge ? 413 : 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { messages, model, webSearchEnabled = true, experimentalYolo } = body || {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return new Response(JSON.stringify({ error: 'Thiếu mảng tin nhắn hợp lệ' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const conversationalMessages = messages.filter(
    (m: { role?: string }) => m.role !== 'system'
  );

  // Extract the latest user image in case tool arguments need it
  let latestUserImage = '';
  for (let i = conversationalMessages.length - 1; i >= 0; i--) {
    const msg = conversationalMessages[i];
    if (msg.role === 'user') {
      if (typeof msg.imageUrl === 'string' && msg.imageUrl) {
        latestUserImage = msg.imageUrl;
        break;
      }
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part?.type === 'image_url' && part?.image_url?.url) {
            latestUserImage = part.image_url.url;
            break;
          }
        }
      }
      if (latestUserImage) break;
    }
  }

  const activeMessages: any[] = [
    {
      role: 'system',
      content: AGRIVISION_MASTER_SYSTEM_PROMPT,
    },
    ...conversationalMessages,
  ];

  const targetModel = resolveChatGatewayModel(model, process.env.DEFAULT_MODEL);

  let isCancelled = false;
  const cancelVision = new AbortController();
  const visionSignal = AbortSignal.any([req.signal, cancelVision.signal]);
  let keepAliveInterval: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    cancel() {
      isCancelled = true;
      cancelVision.abort();
      if (keepAliveInterval) clearInterval(keepAliveInterval);
    },
    async start(controller) {
      const encoder = new TextEncoder();
      const sendEvent = (obj: any) => {
        if (isCancelled || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {}
      };

      // Keep-alive ping
      keepAliveInterval = setInterval(() => {
        if (isCancelled || req.signal.aborted) {
          if (keepAliveInterval) clearInterval(keepAliveInterval);
          return;
        }
        try {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        } catch {
          if (keepAliveInterval) clearInterval(keepAliveInterval);
        }
      }, 2500);

      const maxTurns = 6;
      let turn = 0;

      // Proactively detect if user uploaded an image in current turn
      const lastIncomingMsg = conversationalMessages[conversationalMessages.length - 1];
      let currentTurnImage = '';
      if (lastIncomingMsg && lastIncomingMsg.role === 'user') {
        if (typeof lastIncomingMsg.imageUrl === 'string' && lastIncomingMsg.imageUrl) {
          currentTurnImage = lastIncomingMsg.imageUrl;
        } else if (Array.isArray(lastIncomingMsg.content)) {
          for (const part of lastIncomingMsg.content) {
            if (part?.type === 'image_url' && part?.image_url?.url) {
              currentTurnImage = part.image_url.url;
              break;
            }
          }
        }
      }

      let precomputedVisionResult: VisionSegmentationResult | null = null;
      let overallStreamedContent = '';
      const emitVisionResult = (result: VisionSegmentationResult) => {
        sendEvent({
          type: 'vision_hud',
          source: result.source,
          status: result.status,
          annotated_image_url: result.annotated_image_url || undefined,
          detail_image_url: result.source === 'pixel_fallback' ? result.detail_image_url : undefined,
          summary: result.summary,
          ...(result.source === 'roboflow' && result.status === 'localized' ? {
            total_necrosis_percentage: result.total_necrosis_percentage,
            predictions: result.predictions,
          } : {}),
        });
      };
      const isRoboflowEvidence = (result: VisionSegmentationResult) =>
        result.source === 'roboflow' && result.status === 'localized';
      const evidenceForModel = (result: VisionSegmentationResult) => ({
        source: result.source,
        status: result.status,
        summary: result.summary,
        ...(isRoboflowEvidence(result) ? {
          total_necrosis_percentage: result.total_necrosis_percentage,
          predictions: result.predictions?.map(p => ({
            class: p.class,
            class_vi: p.class_vi,
            confidence: p.confidence,
            necrosis_percentage: p.necrosis_percentage,
          })),
        } : {}),
      });
      const safeVisionReply = (result: VisionSegmentationResult) => {
        if (result.experimental_timing?.attempt === 'capacity' || result.experimental_timing?.attempt === 'queue_timeout' || result.experimental_timing?.attempt === 'deadline') return result.summary;
        if (isCandidateVisionSource(result.source) && result.status === 'localized') {
          return 'Kết quả chỉ gợi ý vùng nghi ngờ, chưa đủ căn cứ để xác định bệnh. Bác có thể mở phần **Xem vùng nghi ngờ** ở trên. Nếu cần kiểm tra kỹ hơn, chụp thêm hai mặt lá dưới ánh sáng đều và một ảnh toàn cây nhé.';
        }
        if (result.status === 'failed') {
          return 'Em chưa phân tích được ảnh này, nên chưa thể xác định bệnh. Bác thử tải ảnh JPG, PNG hoặc WebP rõ nét hơn, lấy nét vào một lá và chụp thêm toàn cây nhé.';
        }
        return 'Em chưa đủ căn cứ để nhận định về bệnh trong ảnh. Bác chụp thêm mặt sau của lá và ảnh toàn cây để kiểm tra kỹ hơn nhé.';
      };

      try {
        if (currentTurnImage && !isCancelled && !req.signal.aborted) {
          sendEvent({ type: 'vision_segmenting' });
          precomputedVisionResult = await segmentAndAnnotateCropLesion(currentTurnImage, { experimentalYolo: experimentalYolo === true, signal: visionSignal });
          emitVisionResult(precomputedVisionResult);
          activeMessages.push({
            role: 'system',
            content: 'Kết quả thị giác có nguồn rõ ràng: ' + JSON.stringify(evidenceForModel(precomputedVisionResult))
              + '\nKhông được tự tạo số đo, độ tin cậy hay tên tác nhân. Chỉ được trích thông tin mà mô hình thực sự trả về; kết quả thị giác không tự nó xác nhận bệnh.',
          });

          // Do not let a text model turn a color-only, inconclusive or failed
          // image check into a diagnosis. The candidate can be viewed on demand.
          if (!isRoboflowEvidence(precomputedVisionResult)) {
            sendEvent({ type: 'content', token: safeVisionReply(precomputedVisionResult) });
            return;
          }
        }

        while (turn < maxTurns) {
          if (isCancelled || req.signal.aborted) break;
          turn++;

          const toolsList: any[] = [SEARCH_CROP_DATABASE_TOOL];
          if (!precomputedVisionResult) {
            toolsList.push(SEGMENT_CROP_LESION_TOOL);
          }
          if (webSearchEnabled !== false) {
            toolsList.push(WEB_SEARCH_TOOL);
          }

          const requestPayload: any = {
            model: targetModel,
            messages: activeMessages,
            stream: true,
            tools: toolsList,
            tool_choice: turn === 1 ? 'auto' : 'none',
          };

          const gatewayRes = await fetchWithRetry(
            AI_GATEWAY_URL,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${AI_GATEWAY_KEY}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(requestPayload),
              signal: req.signal,
            },
            2,
            1200,
            35000
          );

          if (!gatewayRes.ok) {
            const errText = await gatewayRes.text();
            sendEvent({
              type: 'content',
              token: `\n\n⚠️ **Lỗi AI Gateway (${gatewayRes.status})**: ${errText || gatewayRes.statusText}`,
            });
            break;
          }

          const reader = gatewayRes.body?.getReader();
          if (!reader) break;
          const decoder = new TextDecoder();

          let accumulatedContent = '';
          const toolCallsMap: Record<number, { id: string; name: string; arguments: string }> = {};
          let buffer = '';

          try {
            while (true) {
              if (isCancelled || req.signal.aborted) {
                try { await reader.cancel(); } catch {}
                break;
              }

              const { value, done } = await reader.read();
              if (done) break;

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith(':')) continue;
                if (trimmed === 'data: [DONE]') continue;
                if (trimmed.startsWith('data: ')) {
                  try {
                    const parsed = JSON.parse(trimmed.slice(6));
                    const choice = parsed.choices?.[0];
                    if (!choice) continue;

                    const reasoning = choice.delta?.reasoning_content || choice.delta?.thought;
                    if (reasoning) {
                      sendEvent({ type: 'thought', token: reasoning });
                    }

                    const content = choice.delta?.content;
                    if (content) {
                      accumulatedContent += content;
                      overallStreamedContent += content;
                      sendEvent({ type: 'content', token: content });
                    }

                    const deltaToolCalls = choice.delta?.tool_calls;
                    if (Array.isArray(deltaToolCalls)) {
                      for (const tc of deltaToolCalls) {
                        const idx = tc.index ?? 0;
                        if (!toolCallsMap[idx]) {
                          toolCallsMap[idx] = {
                            id: tc.id || `call_${Date.now()}_${idx}`,
                            name: tc.function?.name || '',
                            arguments: '',
                          };
                        }
                        if (tc.id) toolCallsMap[idx].id = tc.id;
                        if (tc.function?.name) toolCallsMap[idx].name = tc.function.name;
                        if (tc.function?.arguments)
                          toolCallsMap[idx].arguments += tc.function.arguments;
                      }
                    }
                  } catch {
                    // Ignore split chunks
                  }
                }
              }
            }
          } finally {
            try {
              reader.releaseLock();
            } catch {}
          }

          const toolCallsList = Object.values(toolCallsMap);

          if (toolCallsList.length > 0) {
            if (isCancelled || req.signal.aborted) break;

            activeMessages.push({
              role: 'assistant',
              content: accumulatedContent || null,
              tool_calls: toolCallsList.map((tc) => ({
                id: tc.id,
                type: 'function',
                function: {
                  name: tc.name,
                  arguments: tc.arguments,
                },
              })),
            });

            for (const tc of toolCallsList) {
              if (isCancelled || req.signal.aborted) break;

              if (tc.name === 'segment_crop_lesion') {
                let visionResult = precomputedVisionResult;
                if (!visionResult) {
                  let imageToSegment = latestUserImage;
                  // Prefer the actual user-uploaded image over gateway arguments.
                  if (!imageToSegment) {
                    try {
                      const parsedArgs = JSON.parse(tc.arguments);
                      if (typeof parsedArgs.imageBase64 === 'string') imageToSegment = parsedArgs.imageBase64;
                    } catch {}
                  }
                  if (imageToSegment) {
                    sendEvent({ type: 'vision_segmenting' });
                    visionResult = await segmentAndAnnotateCropLesion(imageToSegment, { signal: visionSignal });
                    precomputedVisionResult = visionResult;
                    emitVisionResult(visionResult);
                  }
                }
                activeMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify(visionResult
                    ? evidenceForModel(visionResult)
                    : { source: 'none', status: 'abstained', summary: 'Không có ảnh đính kèm.' }),
                });
                if (visionResult && !isRoboflowEvidence(visionResult)) {
                  sendEvent({ type: 'content', token: safeVisionReply(visionResult) });
                  return;
                }
              } else if (tc.name === 'search_crop_database') {
                let cropName = '';
                let symptoms: string[] = [];
                try {
                  const parsedArgs = JSON.parse(tc.arguments);
                  cropName = parsedArgs.crop_name || '';
                  symptoms = Array.isArray(parsedArgs.symptoms) ? parsedArgs.symptoms : [];
                } catch {
                  cropName = tc.arguments;
                }

                sendEvent({
                  type: 'database_search',
                  crop: cropName,
                  symptoms,
                });

                const searchResult = searchCropKnowledge(cropName, symptoms);

                activeMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify({
                    status: 'success',
                    crop_queried: cropName,
                    found: searchResult.success,
                    total_in_database: searchResult.total_crops_in_db,
                    best_match_profile: searchResult.best_match,
                    other_related_crops: searchResult.results.slice(1).map((r) => ({
                      crop_name: r.crop_name,
                      scientific_name: r.scientific_name,
                      matched_disease: r.matched_disease?.ten_benh,
                    })),
                  }),
                });
              } else if (tc.name === 'web_search') {
                let query = '';
                try {
                  const parsedArgs = JSON.parse(tc.arguments);
                  query = parsedArgs.query || '';
                } catch {
                  query = tc.arguments;
                }

                sendEvent({ type: 'searching', query });

                const searchData = await executeTavilySearch(query);

                const formattedSources = searchData.results.map((r: any) => {
                  let favicon = r.favicon || r.favicon_url;
                  if (!favicon && r.url) {
                    try {
                      favicon = `https://www.google.com/s2/favicons?domain=${new URL(r.url).hostname}&sz=32`;
                    } catch {
                      favicon = undefined;
                    }
                  }
                  return {
                    title: r.title || 'Nguồn kiểm chứng',
                    url: r.url || '',
                    snippet: r.content || r.snippet || '',
                    favicon,
                  };
                });

                sendEvent({
                  type: 'sources',
                  sources: formattedSources,
                });

                activeMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify({
                    query,
                    results: searchData.results,
                    summary: searchData.answer || '',
                    images: searchData.images || [],
                  }),
                });
              } else {
                activeMessages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  content: JSON.stringify({ status: 'tool_not_supported', tool: tc.name }),
                });
              }
            }

            continue;
          }

          break;
        }
      } catch (streamErr: unknown) {
        if ((streamErr as Error)?.name === 'AbortError') {
          console.log('API stream aborted by client');
        } else {
          console.error('Agent Loop Streaming Error:', streamErr);
          if (!isCancelled && !req.signal.aborted) {
            sendEvent({
              type: 'content',
              token: `\n\n⚠️ **Mất kết nối tạm thời với máy chủ AI**: ${(streamErr as Error)?.message || 'fetch failed'}. Nhờ bà con bấm nút tạo lại để em trả lời liền nghen! 🌿`,
            });
          }
        }
      } finally {
        if (keepAliveInterval) clearInterval(keepAliveInterval);
        try {
          if (!isCancelled && !req.signal.aborted) {
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          }
        } catch {}
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
