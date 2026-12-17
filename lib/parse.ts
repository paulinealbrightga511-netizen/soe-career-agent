import path from "node:path";
import fs from "node:fs";
import { Worker } from "node:worker_threads";

export type ParseResult = {
  text?: string;
  truncated?: boolean;
  chars?: number;
  error?: string;
  timedOut?: boolean;
};

const MAX_CHARS = 4000;
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_CONCURRENT = 2;

let active = 0;
let peak = 0;
const waiters: Array<() => void> = [];

async function acquire() {
  while (active >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  active += 1;
  if (active > peak) peak = active;
}

function release() {
  active -= 1;
  const next = waiters.shift();
  if (next) next();
}

export function parseStats() {
  return { active, peak, queued: waiters.length, maxConcurrent: MAX_CONCURRENT };
}

/**
 * S05：解析放在独立 worker 里；超时/内存超限时 terminate 真正停止解析。
 * - 同时最多 2 个解析，超出排队；
 * - 单个 worker 老生代上限 128MB；
 * - 输出最多 4000 字，并返回 truncated。
 */
export async function parseInWorker(
  kind: "PDF" | "DOCX",
  buf: Buffer,
  timeoutMs = Number(process.env.PARSE_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
): Promise<ParseResult> {
  const workerFile = path.join(process.cwd(), "scripts", "parse-worker.mjs");
  if (!fs.existsSync(workerFile)) {
    return { error: "解析器未部署（scripts/parse-worker.mjs 缺失）" };
  }

  await acquire();
  try {
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    return await new Promise<ParseResult>((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | null = null;

      const worker = new Worker(workerFile, {
        workerData: { kind, buffer: ab, maxChars: MAX_CHARS },
        transferList: [ab],
        resourceLimits: {
          maxOldGenerationSizeMb: 128,
          maxYoungGenerationSizeMb: 32,
          stackSizeMb: 4,
        },
      });

      const finish = (value: ParseResult) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        worker.terminate().catch(() => undefined);
        resolve(value);
      };

      timer = setTimeout(() => {
        finish({ error: "解析超时，已终止解析进程", timedOut: true });
      }, Math.max(20, timeoutMs));

      worker.once("message", (msg: ParseResult) => finish(msg));
      worker.once("error", (err: Error) => {
        finish({ error: `解析失败：${err.message}` });
      });
      worker.once("exit", (code) => {
        if (!settled) {
          finish({
            error:
              code === 0
                ? "解析进程退出但没有返回结果"
                : `解析进程异常退出（code ${code}），可能是内存或文件问题`,
          });
        }
      });
    });
  } finally {
    release();
  }
}
