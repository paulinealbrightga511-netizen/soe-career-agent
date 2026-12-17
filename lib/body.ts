export class BodyTooLargeError extends Error {
  constructor() {
    super("请求体超过上限");
    this.name = "BodyTooLargeError";
  }
}

/**
 * S05：不依赖 Content-Length 的实际字节上限。
 * 边读边计数，超限立即 cancel；这样没有 Content-Length 的 chunked 请求也挡得住。
 */
export async function readBodyLimited(req: Request, limitBytes: number): Promise<Buffer> {
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
  return Buffer.concat(
    chunks.map((c) => Buffer.from(c)),
    total,
  );
}
