import { getDb } from "./db";

type Bucket = { count: number; resetAt: number };
type Store = Map<string, Bucket>;

type GlobalRate = typeof globalThis & {
  __rateBuckets?: Store;
};

function store(): Store {
  const g = globalThis as GlobalRate;
  if (!g.__rateBuckets) g.__rateBuckets = new Map();
  return g.__rateBuckets;
}

/** SQLite 持久化：重启不清零、多进程一致；出错时退回进程内计数。 */
function bumpDb(key: string, windowMs: number, limit: number): number | null {
  try {
    const db = getDb();
    const now = Date.now();
    const row = db.prepare("SELECT count, reset_at FROM rate_buckets WHERE key = ?").get(key) as
      | { count: number; reset_at: number }
      | undefined;
    const expired = !row || row.reset_at <= now;
    if (!expired && row.count >= limit) {
      return Math.max(1, Math.ceil((row.reset_at - now) / 1000));
    }
    const nextCount = expired ? 1 : row.count + 1;
    const resetAt = expired ? now + windowMs : row.reset_at;
    db.prepare(
      `INSERT INTO rate_buckets (key, count, reset_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at`,
    ).run(key, nextCount, resetAt);
    if (Math.random() < 0.02) {
      db.prepare("DELETE FROM rate_buckets WHERE reset_at <= ?").run(now);
    }
    return 0;
  } catch {
    return null;
  }
}

function bump(key: string, windowMs: number, limit: number): number {
  const persisted = bumpDb(key, windowMs, limit);
  if (persisted !== null) return persisted;

  const now = Date.now();
  const s = store();
  let b = s.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    s.set(key, b);
  }
  if (b.count >= limit) {
    return Math.max(1, Math.ceil((b.resetAt - now) / 1000));
  }
  b.count += 1;
  if (s.size > 2000) {
    for (const [k, v] of s) if (v.resetAt <= now) s.delete(k);
  }
  return 0;
}

export type RateOptions = {
  perIpPerMin?: number;
  perSidPerMin?: number;
  perSidPerDay?: number;
};

export function checkRate(
  route: string,
  ip: string,
  sid: string,
  opts: RateOptions = {},
): { ok: true } | { ok: false; message: string; retryAfter: number } {
  const perIp = opts.perIpPerMin ?? 30;
  const perSidMin = opts.perSidPerMin ?? 12;
  const perSidDay = opts.perSidPerDay ?? 40;

  let retry = bump(`ip:${route}:${ip}`, 60_000, perIp);
  if (retry) return { ok: false, message: "请求太频繁，请稍后再试。", retryAfter: retry };

  retry = bump(`sid:${route}:${sid}:m`, 60_000, perSidMin);
  if (retry) return { ok: false, message: "操作太频繁，请稍后再试。", retryAfter: retry };

  retry = bump(`sid:${route}:${sid}:d`, 24 * 3600_000, perSidDay);
  if (retry) {
    return {
      ok: false,
      message: "今天这项能力的使用次数已达上限，明天再来。",
      retryAfter: retry,
    };
  }
  return { ok: true };
}
