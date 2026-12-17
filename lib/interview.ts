import { createHash } from "node:crypto";
import { getDb } from "./db";

export type QuestionType = "技术" | "项目" | "情境";

export type PlanQuestion = {
  id: string;
  type: QuestionType;
  text: string;
  focus: string;
};

export type Turn = {
  role: "interviewer" | "candidate";
  text: string;
  qid: string;
  kind: "question" | "followup" | "answer";
  at: string;
};

export type InterviewSession = {
  id: string;
  session_id: string;
  job_id: string;
  status: "active" | "finished";
  plan: PlanQuestion[];
  transcript: Turn[];
  report: InterviewReport | null;
  report_status: "none" | "pending" | "ready" | "failed";
  report_error: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type ReportItem = {
  qid: string;
  question: string;
  verdict: "证据充分" | "部分充分" | "需补充";
  quote: string;
  comment: string;
};

export type InterviewReport = {
  overall: string;
  items: ReportItem[];
  strengths: string[];
  improvements: string[];
  gaps: string[];
  retry: string;
};

type Row = {
  id: string;
  session_id: string;
  job_id: string;
  status: "active" | "finished";
  plan_json: string;
  transcript_json: string;
  report_json: string | null;
  report_status: string | null;
  report_error: string | null;
  revision: number | null;
  created_at: string;
  updated_at: string;
};

function parseRow(row: Row): InterviewSession {
  return {
    id: row.id,
    session_id: row.session_id,
    job_id: row.job_id,
    status: row.status,
    plan: JSON.parse(row.plan_json) as PlanQuestion[],
    transcript: JSON.parse(row.transcript_json) as Turn[],
    report: row.report_json ? (JSON.parse(row.report_json) as InterviewReport) : null,
    report_status:
      row.report_status === "pending" || row.report_status === "ready" || row.report_status === "failed"
        ? row.report_status
        : row.report_json
          ? "ready"
          : "none",
    report_error: row.report_error ?? null,
    revision: Number(row.revision ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createSession(opts: {
  id: string;
  sessionId: string;
  jobId: string;
  plan: PlanQuestion[];
}): InterviewSession {
  const db = getDb();
  const now = new Date().toISOString();
  const firstTurn: Turn = {
    role: "interviewer",
    text: opts.plan[0]?.text ?? "",
    qid: opts.plan[0]?.id ?? "q0",
    kind: "question",
    at: now,
  };
  const transcript = opts.plan.length ? [firstTurn] : [];
  db.prepare(
    `INSERT INTO interview_sessions (id, session_id, job_id, status, plan_json, transcript_json, created_at, updated_at, revision, report_status)
     VALUES (?, ?, ?, 'active', ?, ?, ?, ?, 0, 'none')`,
  ).run(
    opts.id,
    opts.sessionId,
    opts.jobId,
    JSON.stringify(opts.plan),
    JSON.stringify(transcript),
    now,
    now,
  );
  return {
    id: opts.id,
    session_id: opts.sessionId,
    job_id: opts.jobId,
    status: "active",
    plan: opts.plan,
    transcript,
    report: null,
    report_status: "none",
    report_error: null,
    revision: 0,
    created_at: now,
    updated_at: now,
  };
}

export function getSession(id: string): InterviewSession | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM interview_sessions WHERE id = ?").get(id) as Row | undefined;
  return row ? parseRow(row) : null;
}

/** Which plan question the transcript is currently on, and how many follow-ups it already has. */
export function currentQuestion(s: InterviewSession): {
  index: number;
  question: PlanQuestion;
  followups: number;
} {
  const qids = Array.from(
    new Set(s.transcript.filter((t) => t.role === "interviewer").map((t) => t.qid)),
  );
  const lastQid = qids[qids.length - 1];
  const index = Math.max(
    0,
    s.plan.findIndex((q) => q.id === lastQid),
  );
  const followups = s.transcript.filter(
    (t) => t.role === "interviewer" && t.qid === lastQid && t.kind === "followup",
  ).length;
  return { index, question: s.plan[index] ?? s.plan[0], followups };
}

export function countAnswered(s: InterviewSession): number {
  return s.transcript.filter((t) => t.role === "candidate").length;
}

export function answeredQids(s: InterviewSession): string[] {
  return Array.from(
    new Set(s.transcript.filter((t) => t.role === "candidate").map((t) => t.qid)),
  );
}

// ---------------------------------------------------------------------------
// C01：回答提交的原子推进 + 幂等回放。
// revision 是“题目状态版本”：每次占用一次回答就 +1，旧版本的重试/多标签请求会被拒绝。
// ---------------------------------------------------------------------------

export type ClaimAnswerInput = {
  sessionId: string;
  sid: string;
  answer: string;
  expectedQuestionId?: string;
  expectedRevision?: number;
  requestId?: string;
};

export type ClaimAnswerOutcome =
  | {
      kind: "ok";
      session: InterviewSession;
      revision: number;
      question: PlanQuestion;
      followups: number;
      index: number;
    }
  | { kind: "replay"; body: unknown }
  | { kind: "pending" }
  | { kind: "stale"; reason: string; questionId: string; revision: number }
  | { kind: "not_found" }
  | { kind: "finished" }
  | { kind: "conflict"; reason: string };

export function claimAnswer(input: ClaimAnswerInput): ClaimAnswerOutcome {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = getSession(input.sessionId);
    if (!session || session.session_id !== input.sid) {
      db.exec("ROLLBACK");
      return { kind: "not_found" };
    }
    if (session.status === "finished") {
      db.exec("ROLLBACK");
      return { kind: "finished" };
    }

    let requestHash = "";
    if (input.requestId) {
      requestHash = createHash("sha256")
        .update(`${input.answer}\n${input.expectedQuestionId ?? ""}`)
        .digest("hex")
        .slice(0, 32);
      const row = db
        .prepare(
          "SELECT session_id, status, response_json, request_hash FROM interview_requests WHERE request_id = ?",
        )
        .get(input.requestId) as
        | { session_id: string; status: string; response_json: string | null; request_hash: string | null }
        | undefined;
      if (row) {
        if (row.session_id !== input.sessionId) {
          db.exec("ROLLBACK");
          return { kind: "conflict", reason: "这个 requestId 已经被另一场面试使用。" };
        }
        // 同一 requestId 携带不同内容属于客户端错误，不能悄悄回放旧结果。
        if (row.request_hash && row.request_hash !== requestHash) {
          db.exec("ROLLBACK");
          return { kind: "conflict", reason: "同一 requestId 携带了不同的回答内容，已拒绝。" };
        }
        if (row.status === "done" && row.response_json) {
          db.exec("ROLLBACK");
          try {
            return { kind: "replay", body: JSON.parse(row.response_json) };
          } catch {
            return { kind: "pending" };
          }
        }
        db.exec("ROLLBACK");
        return { kind: "pending" };
      }
    }

    const { index, question, followups } = currentQuestion(session);

    if (input.expectedQuestionId && input.expectedQuestionId !== question.id) {
      db.exec("ROLLBACK");
      return {
        kind: "stale",
        reason: "这道题已经翻页，请刷新后再答，避免把答案记到下一题。",
        questionId: question.id,
        revision: session.revision,
      };
    }
    if (input.expectedRevision !== undefined && input.expectedRevision !== session.revision) {
      db.exec("ROLLBACK");
      return {
        kind: "stale",
        reason: "这道题已经在另一个页面提交过，请刷新进度后再答。",
        questionId: question.id,
        revision: session.revision,
      };
    }

    const now = new Date().toISOString();
    if (input.requestId) {
      db.prepare(
        `INSERT INTO interview_requests (request_id, session_id, status, response_json, request_hash, created_at, updated_at)
         VALUES (?, ?, 'pending', NULL, ?, ?, ?)`,
      ).run(input.requestId, session.id, requestHash, now, now);
    }

    const revision = session.revision + 1;
    session.transcript.push({
      role: "candidate",
      text: input.answer,
      qid: question.id,
      kind: "answer",
      at: now,
    });
    const updated = db
      .prepare(
        "UPDATE interview_sessions SET transcript_json = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ?",
      )
      .run(JSON.stringify(session.transcript), revision, now, session.id, session.revision);
    if (updated.changes !== 1) {
      db.exec("ROLLBACK");
      return {
        kind: "stale",
        reason: "这道题已经在另一个页面提交过，请刷新进度后再答。",
        questionId: question.id,
        revision: session.revision,
      };
    }
    db.exec("COMMIT");
    return { kind: "ok", session, revision, question, followups, index };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

/** 写完追问/下一题后，把最终响应挂到 requestId 上；同一请求重试时原样回放。 */
export function completeAnswer(opts: {
  sessionId: string;
  revision: number;
  turn: Turn | null;
  body: unknown;
  requestId?: string;
}): boolean {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = getSession(opts.sessionId);
    if (!session || session.revision !== opts.revision) {
      db.exec("ROLLBACK");
      return false;
    }
    const now = new Date().toISOString();
    if (opts.turn) {
      session.transcript.push(opts.turn);
      db.prepare(
        "UPDATE interview_sessions SET transcript_json = ?, updated_at = ? WHERE id = ? AND revision = ?",
      ).run(JSON.stringify(session.transcript), now, session.id, opts.revision);
    }
    if (opts.requestId) {
      db.prepare(
        "UPDATE interview_requests SET status = 'done', response_json = ?, updated_at = ? WHERE request_id = ? AND session_id = ?",
      ).run(JSON.stringify(opts.body), now, opts.requestId, session.id);
    }
    db.exec("COMMIT");
    return true;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// C03：面试结束状态与报告状态分开。报告失败可以重试，不把“备用说明”当正式报告。
// ---------------------------------------------------------------------------

export type ReportClaimOutcome =
  | { kind: "claimed" }
  | { kind: "ready" }
  | { kind: "pending" }
  | { kind: "not_found" };

function parseTime(value: string): number {
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
}

/** 只有取得执行权的请求才能调用模型；失败后（report_status=failed）允许重试。 */
export function claimReport(sessionId: string, sid: string): ReportClaimOutcome {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = getSession(sessionId);
    if (!session || session.session_id !== sid) {
      db.exec("ROLLBACK");
      return { kind: "not_found" };
    }
    if (session.report_status === "ready" && session.report) {
      db.exec("ROLLBACK");
      return { kind: "ready" };
    }
    const now = Date.now();
    if (session.report_status === "pending" && now - parseTime(session.updated_at) < 120_000) {
      db.exec("ROLLBACK");
      return { kind: "pending" };
    }
    const nowIso = new Date(now).toISOString();
    const updated = db
      .prepare(
        `UPDATE interview_sessions SET report_status = 'pending', report_error = NULL, updated_at = ?
          WHERE id = ? AND (report_status <> 'pending' OR updated_at < ?)`,
      )
      .run(nowIso, sessionId, new Date(now - 120_000).toISOString());
    if (updated.changes !== 1) {
      db.exec("ROLLBACK");
      return { kind: "pending" };
    }
    db.exec("COMMIT");
    return { kind: "claimed" };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export function saveReport(sessionId: string, report: InterviewReport) {
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `UPDATE interview_sessions
          SET status = 'finished', report_json = ?, report_status = 'ready', report_error = NULL, updated_at = ?
        WHERE id = ?`,
    )
    .run(JSON.stringify(report), now, sessionId);
}

export function failReport(sessionId: string, message: string) {
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `UPDATE interview_sessions
          SET report_status = 'failed', report_error = ?, updated_at = ?
        WHERE id = ?`,
    )
    .run(message.slice(0, 300), now, sessionId);
}
