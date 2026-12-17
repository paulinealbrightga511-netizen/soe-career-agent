import crypto from "node:crypto";
import type { NextResponse } from "next/server";

const COOKIE = "gq_sid";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET 未配置，拒绝启动会话模块");
  }
  return "dev-only-secret-change-me";
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const raw = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(raw);
    } catch {
      out[k] = raw;
    }
  }
  return out;
}

export type Session = { sid: string; isNew: boolean; value: string };

export function getSession(req: Request): Session {
  const raw = parseCookies(req.headers.get("cookie"))[COOKIE];
  if (raw) {
    const parts = raw.split(".");
    if (parts.length === 3) {
      const [sid, ts, sig] = parts;
      const age = Date.now() - Number(ts);
      if (sid && ts && sig && Number.isFinite(age) && age >= 0 && age <= MAX_AGE * 1000) {
        const expected = sign(`${sid}.${ts}`);
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return { sid, isNew: false, value: raw };
        }
      }
    }
  }
  const sid = crypto.randomUUID();
  const ts = String(Date.now());
  return { sid, isNew: true, value: `${sid}.${ts}.${sign(`${sid}.${ts}`)}` };
}

export function applySession(res: NextResponse, req: Request, s: Session) {
  if (!s.isNew) return;
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  res.cookies.set(COOKIE, s.value, {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}
