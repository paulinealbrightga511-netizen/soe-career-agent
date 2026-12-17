import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getJob } from "@/lib/queries";
import { checkMaterials, type FileInfo } from "@/lib/materials";
import { parseInWorker } from "@/lib/parse";
import { BodyTooLargeError, readBodyLimited } from "@/lib/body";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession } from "@/lib/session";
import {
  idempotencyComplete,
  idempotencyLookup,
  pendingResponse,
  replayResponse,
} from "@/lib/idempotency";
import { rejectCrossOrigin } from "@/lib/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILES = 3;
const MAX_SIZE = 5 * 1024 * 1024;
const MAX_TOTAL = 15 * 1024 * 1024;
const MAX_REQUEST = 16 * 1024 * 1024;

function detectKind(buf: Buffer, name: string): string {
  if (buf.length > 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return "PDF";
  }
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return name.toLowerCase().endsWith(".docx") ? "DOCX" : "ZIP";
  }
  if (buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "PNG";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return "JPEG";
  return "OTHER";
}

/** 读取 ZIP 中央目录，估算条目数与解压后总大小（防 zip bomb）。 */
function zipStats(buf: Buffer): { entries: number; total: number } | null {
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (i >= 0 && buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const declared = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (!cdOffset || cdOffset >= buf.length) return null;
  let p = cdOffset;
  let total = 0;
  let entries = 0;
  while (p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50) {
    const uncompressed = buf.readUInt32LE(p + 24);
    if (uncompressed === 0xffffffff) return { entries: declared, total: Number.MAX_SAFE_INTEGER };
    total += uncompressed;
    entries += 1;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    p += 46 + nameLen + extraLen + commentLen;
    if (total > 200 * 1024 * 1024) break;
  }
  return { entries: entries || declared, total };
}

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_UNCOMPRESSED = 60 * 1024 * 1024;

async function extractText(
  buf: Buffer,
  kind: string,
): Promise<{ text?: string; error?: string; truncated?: boolean }> {
  if (kind !== "PDF" && kind !== "DOCX") return { error: "格式不支持" };
  if (kind === "DOCX") {
    const info = zipStats(buf);
    if (info && (info.entries > MAX_ZIP_ENTRIES || info.total > MAX_ZIP_UNCOMPRESSED)) {
      return { error: "文件解压后过大，已拒绝解析（疑似压缩炸弹）" };
    }
  }
  // S05：真正的解析在可终止 worker 中执行，超时/内存超限会被 terminate。
  return parseInWorker(kind, buf);
}

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  // 在读取 multipart 之前先看 Content-Length，避免超大请求先落内存。
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared && declared > MAX_REQUEST) {
    return NextResponse.json({ error: "请求体过大（上限 16MB）" }, { status: 413 });
  }

  const s = getSession(req);
  const rate = checkRate("materials", clientIp(req), s.sid, {
    perIpPerMin: 10,
    perSidPerMin: 4,
    perSidPerDay: 10,
  });
  if (!rate.ok) {
    return NextResponse.json(
      { error: rate.message },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  // S05：先按实际读取的字节数限流，Content-Length 缺失或偏小也挡得住。
  let rawBody: Buffer;
  try {
    rawBody = await readBodyLimited(req, MAX_REQUEST);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return NextResponse.json({ error: "请求体过大（上限 16MB）" }, { status: 413 });
    }
    throw err;
  }

  let form: FormData;
  try {
    const headers = new Headers(req.headers);
    headers.delete("content-length");
    form = await new Request(req.url, { method: "POST", headers, body: rawBody as unknown as BodyInit }).formData();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const jobId = String(form.get("jobId") ?? "");
  const year = Number(form.get("year") ?? 2027);
  const job = getJob(jobId);
  if (!job) return NextResponse.json({ error: "岗位不存在" }, { status: 404 });

  const uploads = form.getAll("files").filter((f): f is File => f instanceof File);
  if (uploads.length > MAX_FILES) {
    return NextResponse.json({ error: `一次最多 ${MAX_FILES} 个文件` }, { status: 400 });
  }
  const total = uploads.reduce((n, f) => n + f.size, 0);
  if (total > MAX_TOTAL) {
    return NextResponse.json({ error: "文件总大小超过 15MB" }, { status: 413 });
  }

  const files: FileInfo[] = [];
  const prepared: Array<{ name: string; size: number; buf: Buffer | null }> = [];
  for (const f of uploads) {
    if (f.size > MAX_SIZE) {
      prepared.push({ name: f.name, size: f.size, buf: null });
      continue;
    }
    prepared.push({ name: f.name, size: f.size, buf: Buffer.from(await f.arrayBuffer()) });
  }

  // 材料预检是 multipart，边界每次都变，所以用「岗位 + 年份 + 文件名/大小/内容摘要」做键；
  // 再叠加服务端会话 sid，避免不同会话之间互相回放。
  const digest = createHash("sha256").update(`materials|${jobId}|${year}`);
  for (const p of prepared) {
    digest.update(p.name);
    digest.update(String(p.size));
    if (p.buf) digest.update(p.buf);
  }
  const contentKey = digest.digest("hex").slice(0, 40);
  const idemKey = s.isNew
    ? ""
    : createHash("sha256").update(`${s.sid}:${contentKey}`).digest("hex").slice(0, 40);
  if (idemKey) {
    const hit = idempotencyLookup(idemKey, "materials", s.sid);
    if (hit.state === "done") return replayResponse(hit.body, req, s);
    if (hit.state === "pending") return pendingResponse();
  }

  for (const p of prepared) {
    if (!p.buf) {
      files.push({ name: p.name, size: p.size, kind: "TOO_LARGE", error: "超过 5MB" });
      continue;
    }
    const kind = detectKind(p.buf, p.name);
    const { text, error, truncated } = await extractText(p.buf, kind);
    files.push({ name: p.name, size: p.size, kind, text, error, truncated });
  }

  const result = checkMaterials(job, files, year);

  const payload = {
    ...result,
    jobTitle: job.title,
    files: files.map((f) => ({
      name: f.name,
      size: f.size,
      kind: f.kind,
      chars: f.text?.length ?? 0,
      truncated: Boolean(f.truncated),
      error: f.error,
    })),
    limits: { maxFiles: MAX_FILES, maxSizeMb: 5 },
  };
  if (idemKey) idempotencyComplete(idemKey, payload);
  const out = NextResponse.json(payload);
  applySession(out, req, s);
  return out;
}
