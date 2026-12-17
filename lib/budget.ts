import { getDb } from "./db";

const USD_CNY = 7.2;
const PRICE_IN = 0.3 / 1_000_000;
const PRICE_OUT = 1.2 / 1_000_000;

function shanghaiDate(): string {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

function cap(): number {
  return Number(process.env.AI_DAILY_CAP_CNY ?? 20);
}

/** Reserve worst-case cost atomically before calling the model. */
export function reserveAiBudget(
  maxTokens: number,
  promptChars: number,
): { ok: true; reserved: number; day: string } | { ok: false } {
  const db = getDb();
  const estimateIn = Math.ceil(promptChars / 2);
  const reserved = Math.max(
    0.0005,
    Number((estimateIn * PRICE_IN + maxTokens * PRICE_OUT) * USD_CNY),
  );
  const day = shanghaiDate();

  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT cny FROM ai_spend WHERE day = ?").get(day) as { cny: number } | undefined;
    const spent = row?.cny ?? 0;
    if (spent + reserved > cap()) {
      db.exec("ROLLBACK");
      return { ok: false };
    }
    db.prepare(
      `INSERT INTO ai_spend (day, cny, calls) VALUES (?, ?, 1)
       ON CONFLICT(day) DO UPDATE SET cny = cny + excluded.cny, calls = calls + 1`,
    ).run(day, reserved);
    db.exec("COMMIT");
    return { ok: true, reserved, day };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Settle on the original reservation day; day-bound and idempotent per call. */
export function settleAiBudget(day: string, reserved: number, actual: number) {
  const db = getDb();
  db.prepare("UPDATE ai_spend SET cny = MAX(0, cny + ?) WHERE day = ?").run(actual - reserved, day);
}

export function aiBudget() {
  const db = getDb();
  const day = shanghaiDate();
  const row = db.prepare("SELECT cny, calls FROM ai_spend WHERE day = ?").get(day) as
    | { cny: number; calls: number }
    | undefined;
  const spent = row?.cny ?? 0;
  return {
    spentCny: Number(spent.toFixed(4)),
    capCny: cap(),
    calls: row?.calls ?? 0,
    leftCny: Number(Math.max(0, cap() - spent).toFixed(4)),
  };
}
