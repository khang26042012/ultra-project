export class JsonBodyLimitError extends Error {}

/** Enforce a byte limit before JSON allocation, including chunked uploads. */
export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d{1,12}$/.test(declared) || Number(declared) > maxBytes)) throw new JsonBodyLimitError();
  if (!request.body) throw new SyntaxError('Missing JSON body');
  const reader = request.body.getReader();
  try {
    const parts: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new JsonBodyLimitError();
      }
      parts.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(parts, total).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}
