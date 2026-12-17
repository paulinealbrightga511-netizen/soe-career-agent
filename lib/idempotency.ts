import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "./db";
import { applySession, getSession, type Session } from "./session";

const TTL_MS = 2 * 60 * 1000;

type Row = { status: string; body: string; created_at: number };
export type IdemState = { state: "new" | "done" | "pending"; body?: unknown };

/**
 * 原子占位：只有取得执行权的请求返回 true。
 * 已过期的 done/pending 记录允许被新请求替换；处理中的记录不允许抢占。
 */
function claim(key: string, route: string, now: number, sid: string): boolean {
  try {
    const db = getDb();
    const upd = db
      .prepare(
        "UPDATE api_requests SET status = 'pending', body = '', sid = ?, created_at = ? WHERE key = ? AND (status != 'pending' OR created_at < ?)",
      )
      .run(sid, now, key, now - TTL_MS);
    if (upd.changes === 1) return true;
    const ins = db
      .prepare(
        "INSERT OR IGNORE INTO api_requests (key, route, status, body, sid, created_at) VALUES (?, ?, 'pending', '', ?, ?)",
      )
      .run(key, route, sid, now);
    return ins.changes === 1;
  } catch {
    return true;
  }
}

function readDone(key: string, now: number): IdemState | null {
  const db = getDb();
  const row = db
    .prepare("SELECT status, body, created_at FROM api_requests WHERE key = ?")
    .get(key) as Row | undefined;
  if (!row || now - row.created_at >= TTL_MS) return null;
  if (row.status !== "done") return { state: "pending" };
  try {
    return { state: "done", body: JSON.parse(row.body) };
  } catch {
    return null;
  }
}

/** 查这个键最近是否执行过：done 返回结果，pending 表示同一请求正在处理；否则原子占位并返回 new。 */
export function idempotencyLookup(key: string, route: string, sid: string): IdemState {
  try {
    const now = Date.now();
    const hit = readDone(key, now);
    if (hit) return hit;
    if (claim(key, route, now, sid)) {
      if (Math.random() < 0.02) {
        getDb().prepare("DELETE FROM api_requests WHERE created_at < ?").run(now - 3600_000);
      }
      return { state: "new" };
    }
    return readDone(key, now) ?? { state: "pending" };
  } catch {
    return { state: "new" };
  }
}

export function idempotencyComplete(key: string, body: unknown) {
  try {
    getDb()
      .prepare("UPDATE api_requests SET status = 'done', body = ? WHERE key = ?")
      .run(JSON.stringify(body), key);
  } catch {
    /* 幂等层自身故障不影响主流程 */
  }
}

export function idempotencyAbort(key: string) {
  try {
    getDb().prepare("DELETE FROM api_requests WHERE key = ?").run(key);
  } catch {
    /* ignore */
  }
}

/**
 * 回放时也走统一的会话响应头处理：同一 sid 的 Cookie 已存在时不会重复下发；
 * 不会缓存或转发另一个用户的 Set-Cookie。
 */
export function replayResponse(body: unknown, req?: Request, session?: Session) {
  const res = NextResponse.json(body, {
    headers: { "x-idempotent-replay": "1", "Cache-Control": "no-store" },
  });
  if (req && session) applySession(res, req, session);
  return res;
}

export function pendingResponse() {
  return NextResponse.json(
    { error: "相同请求正在处理中，请稍候，不要重复点击。" },
    { status: 409, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * 幂等键 = 服务端会话 sid + 路由 + 请求体摘要。
 * - 没有已签名 Cookie 的首次请求不做幂等（没有可靠身份，宁可不缓存）；
 * - 不同会话的同内容请求必然落到不同键，不会互相回放。
 */
export async function withIdempotency(
  req: Request,
  route: string,
  handler: (req: Request) => Promise<NextResponse>,
): Promise<NextResponse> {
  const session = getSession(req);
  if (session.isNew) return handler(req);

  let raw = "";
  try {
    raw = await req.clone().text();
  } catch {
    return handler(req);
  }
  if (!raw) return handler(req);

  const key = createHash("sha256").update(`${session.sid}\n${route}\n${raw}`).digest("hex").slice(0, 40);
  const hit = idempotencyLookup(key, route, session.sid);
  if (hit.state === "done") return replayResponse(hit.body, req, session);
  if (hit.state === "pending") return pendingResponse();

  let res: NextResponse;
  try {
    res = await handler(req);
  } catch (err) {
    idempotencyAbort(key);
    throw err;
  }

  if (res.status >= 200 && res.status < 300) {
    const body = await res.clone().json().catch(() => null);
    if (body) idempotencyComplete(key, body);
    else idempotencyAbort(key);
  } else {
    idempotencyAbort(key);
  }
  return res;
}
