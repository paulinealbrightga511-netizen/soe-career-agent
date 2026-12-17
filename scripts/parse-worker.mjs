/*
 * 可终止的解析 worker（S05）。
 * 由 lib/parse.ts 启动；只接收 ArrayBuffer，不接触数据库/会话。
 * 超时或内存超限时父进程调用 worker.terminate()，解析线程会被真正终止。
 */
import { parentPort, workerData } from "node:worker_threads";

const { kind, buffer, maxChars } = workerData;

async function run() {
  if (kind === "PDF") {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: Buffer.from(buffer) });
    try {
      const out = await parser.getText();
      return out.text ?? "";
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }
  if (kind === "DOCX") {
    const mammoth = await import("mammoth");
    const out = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
    return out.value ?? "";
  }
  throw new Error("格式不支持");
}

try {
  const full = await run();
  parentPort.postMessage({
    text: full.slice(0, maxChars),
    truncated: full.length > maxChars,
    chars: full.length,
  });
} catch (err) {
  parentPort.postMessage({ error: err instanceof Error ? err.message : "无法解析" });
}
