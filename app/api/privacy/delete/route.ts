import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";
import { rejectCrossOrigin } from "@/lib/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 删除当前匿名会话的所有个人记录（S04）：
 * - 面试会话与回答/报告
 * - 面试 requestId 记录
 * - 含个人结果的幂等缓存（api_requests 按 sid）
 * - 未使用的画像/候选人表（如存在）
 * 不删除限流计数，避免删除后重置配额；也不删除服务器备份中的旧副本。
 */
export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;

  const s = getSession(req);
  const deleted = { sessions: 0, requests: 0, caches: 0, profiles: 0 };
  if (!s.isNew) {
    const db = getDb();
    db.exec("BEGIN IMMEDIATE");
    try {
      deleted.sessions = Number(
        db.prepare("DELETE FROM interview_sessions WHERE session_id = ?").run(s.sid).changes,
      );
      deleted.requests = Number(
        db.prepare("DELETE FROM interview_requests WHERE session_id = ?").run(s.sid).changes,
      );
      deleted.caches = Number(
        db.prepare("DELETE FROM api_requests WHERE sid = ?").run(s.sid).changes,
      );
      deleted.profiles =
        Number(db.prepare("DELETE FROM profiles WHERE session_id = ?").run(s.sid).changes) +
        Number(db.prepare("DELETE FROM candidates WHERE session_id = ?").run(s.sid).changes);
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* ignore */
      }
      throw err;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      deleted,
      note: "当前库中的记录已删除；服务器备份中的旧副本会按备份周期滞后清理。",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
