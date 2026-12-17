import { NextResponse } from "next/server";
import {
  answeredQids,
  claimAnswer,
  completeAnswer,
  type Turn,
} from "@/lib/interview";
import { aiBudget, chatJson } from "@/lib/llm";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession as getAuthSession, type Session } from "@/lib/session";
import { rejectCrossOrigin } from "@/lib/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LlmOut = { action?: "followup" | "next"; followup?: string };

function respond(payload: Record<string, unknown>, req: Request, s: Session) {
  const res = NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  applySession(res, req, s);
  return res;
}

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  let body: {
    sessionId?: string;
    answer?: unknown;
    clientId?: string;
    requestId?: string;
    expectedQuestionId?: string;
    expectedRevision?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }
  const sessionId = body.sessionId;
  const answer = typeof body.answer === "string" ? body.answer.trim().slice(0, 2000) : "";
  if (!sessionId || !answer) return NextResponse.json({ error: "回答为空" }, { status: 400 });

  const auth = getAuthSession(req);
  const rate = checkRate("interview-answer", clientIp(req), auth.sid, {
    perSidPerMin: 20,
    perSidPerDay: 200,
  });
  if (!rate.ok) {
    return NextResponse.json(
      { error: rate.message },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const requestId = typeof body.requestId === "string" ? body.requestId.slice(0, 64) : "";
  const expectedRevision =
    typeof body.expectedRevision === "number" && Number.isInteger(body.expectedRevision) && body.expectedRevision >= 0
      ? body.expectedRevision
      : undefined;

  // C01：回答必须带上题目 ID 与状态版本，否则多标签/弱网重试无法被原子拒绝。
  if (!body.expectedQuestionId || expectedRevision === undefined) {
    return NextResponse.json(
      {
        error: "缺少题目版本信息，请刷新进度后再答。",
        code: "stale",
        retryable: true,
      },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }

  const claimed = claimAnswer({
    sessionId,
    sid: auth.sid,
    answer,
    expectedQuestionId: body.expectedQuestionId,
    expectedRevision,
    requestId: requestId || undefined,
  });

  if (claimed.kind === "replay") {
    const res = NextResponse.json(claimed.body, {
      headers: { "x-idempotent-replay": "1", "Cache-Control": "no-store" },
    });
    applySession(res, req, auth);
    return res;
  }
  if (claimed.kind === "pending") {
    return NextResponse.json(
      {
        error: "这条回答正在处理中，请稍候重试（不会重复记录）。",
        code: "pending",
        retryable: true,
        requestId,
      },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (claimed.kind === "stale") {
    return NextResponse.json(
      {
        error: claimed.reason,
        code: "stale",
        currentQuestionId: claimed.questionId,
        revision: claimed.revision,
        retryable: true,
      },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (claimed.kind === "not_found") {
    return NextResponse.json({ error: "面试不存在" }, { status: 404 });
  }
  if (claimed.kind === "finished") {
    return NextResponse.json({ error: "本场面试已结束" }, { status: 400 });
  }
  if (claimed.kind === "conflict") {
    return NextResponse.json({ error: claimed.reason }, { status: 409 });
  }

  const { session, revision, question, followups, index } = claimed;
  const answeredCount = answeredQids(session).length;
  let action: "followup" | "next" = "next";
  let followupText = "";

  if (answer.length < 12 && followups === 0) {
    action = "followup";
    followupText = "回答有点短。能不能具体说一件事：你做了什么、结果怎样、你个人负责哪一部分？";
  } else if (followups < 2) {
    const lastInterviewer = [...session.transcript].reverse().find((t) => t.role === "interviewer");
    try {
      const { data } = await chatJson<LlmOut>({
        system:
          "你是面试官。判断候选人的回答是否存在信息缺口（含糊、缺少个人贡献、缺少结果、答非所问）。只有在确实缺关键信息时才追问，且追问要具体、只问一个问题，必须接着最近一次提问往下问，不要重复已经问过的内容。输出 JSON：{\"action\":\"followup|next\",\"followup\":\"追问内容\"}。不要评价，不要给建议。",
        user: JSON.stringify({
          最近一次提问: lastInterviewer?.text ?? question.text,
          本题原始题目: question.text,
          考察点: question.focus,
          已追问次数: followups,
          候选人回答: answer,
        }),
        maxTokens: 200,
        temperature: 0.2,
      });
      if (data.action === "followup" && typeof data.followup === "string" && data.followup.trim()) {
        action = "followup";
        followupText = data.followup.trim().slice(0, 120);
      }
    } catch {
      action = "next";
    }
  }

  const now = new Date().toISOString();
  let payload: Record<string, unknown>;
  let turn: Turn | null = null;

  if (action === "followup" && followups < 2) {
    turn = { role: "interviewer", text: followupText, qid: question.id, kind: "followup", at: now };
    payload = {
      type: "followup",
      question: followupText,
      questionId: question.id,
      index,
      total: session.plan.length,
      answered: answeredCount,
      revision,
      budget: aiBudget(),
    };
  } else {
    const nextIndex = index + 1;
    if (nextIndex < session.plan.length) {
      const nextQ = session.plan[nextIndex];
      turn = { role: "interviewer", text: nextQ.text, qid: nextQ.id, kind: "question", at: now };
      payload = {
        type: "next",
        question: nextQ.text,
        questionId: nextQ.id,
        questionType: nextQ.type,
        index: nextIndex,
        total: session.plan.length,
        answered: answeredCount,
        revision,
        budget: aiBudget(),
      };
    } else {
      payload = {
        type: "done",
        questionId: null,
        index,
        total: session.plan.length,
        answered: answeredCount,
        revision,
        budget: aiBudget(),
      };
    }
  }

  const committed = completeAnswer({
    sessionId: session.id,
    revision,
    turn,
    body: payload,
    requestId: requestId || undefined,
  });
  if (!committed) {
    return NextResponse.json(
      {
        error: "面试状态已变化，请刷新进度后重试。",
        code: "stale",
        revision,
        retryable: true,
      },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }

  return respond(payload, req, auth);
}
