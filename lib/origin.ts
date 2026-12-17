import type { NextResponse } from "next/server";
import { NextResponse as Res } from "next/server";

/**
 * 写接口的同源校验（CSRF 兜底）：
 * - 浏览器发起的 POST 一定带 Origin（或至少 Referer），来源的 host 必须等于请求的 Host；
 * - 允许通过 ALLOWED_ORIGINS 追加额外来源（逗号分隔，完整 origin）；
 * - 没有 Origin/Referer 的请求（curl、服务器间调用）不因此拒绝，仍受会话与限流约束。
 */
export function checkOrigin(req: Request): { ok: true } | { ok: false } {
  const raw = req.headers.get("origin") || req.headers.get("referer") || "";
  if (!raw) return { ok: true };

  let origin: URL;
  try {
    origin = new URL(raw);
  } catch {
    return { ok: false };
  }

  const host = req.headers.get("host") ?? "";
  if (host && origin.host === host) return { ok: true };

  const extra = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin.origin) ? { ok: true } : { ok: false };
}

export function rejectCrossOrigin(req: Request): NextResponse | null {
  if (checkOrigin(req).ok) return null;
  return Res.json({ error: "请求来源不被允许" }, { status: 403 });
}
