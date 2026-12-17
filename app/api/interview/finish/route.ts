import { NextResponse } from "next/server";
import {
  answeredQids,
  claimReport,
  failReport,
  getSession as getInterview,
  saveReport,
} from "@/lib/interview";
import { buildReport, type ModelReport } from "@/lib/report";
import { aiBudget, BudgetExceededError, chatJson } from "@/lib/llm";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession as getAuthSession, type Session } from "@/lib/session";
import { rejectCrossOrigin } from "@/lib/origin";
import { withIdempotency } from "@/lib/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respond(payload: Record<string, unknown>, req: Request, auth: Session, status = 200) {
  const res = NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store" } });
  applySession(res, req, auth);
  return res;
}

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  return withIdempotency(req, "interview-finish", handlePost);
}

async function handlePost(req: Request) {
  let body: { sessionId?: string; clientId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }
  const auth = getAuthSession(req);
  const s = body.sessionId ? getInterview(body.sessionId) : null;
  if (!s || s.session_id !== auth.sid) {
    return NextResponse.json({ error: "面试不存在" }, { status: 404 });
  }
  if (s.report_status === "ready" && s.report) {
    return respond({ report: s.report, reportStatus: "ready", alreadyFinished: true }, req, auth);
  }

  const answered = answeredQids(s);
  if (answered.length < 3) {
    return NextResponse.json(
      { error: "至少完成 3 道不同题目再结束（同一题的多轮追问只算一题）。" },
      { status: 400 },
    );
  }

  const rate = checkRate("interview-finish", clientIp(req), auth.sid, { perSidPerDay: 20 });
  if (!rate.ok) {
    return NextResponse.json(
      { error: rate.message },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const claim = claimReport(s.id, auth.sid);
  if (claim.kind === "ready") {
    const latest = getInterview(s.id);
    return respond(
      { report: latest?.report, reportStatus: "ready", alreadyFinished: true },
      req,
      auth,
    );
  }
  if (claim.kind === "pending") {
    return NextResponse.json(
      {
        error: "评估正在生成中，请稍候刷新，不要重复点击。",
        code: "report_pending",
        reportStatus: "pending",
        retryable: true,
      },
      { status: 409, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (claim.kind === "not_found") {
    return NextResponse.json({ error: "面试不存在" }, { status: 404 });
  }

  const answeredSet = new Set(answered);
  const answersByQid = new Map<string, string[]>();
  for (const t of s.transcript) {
    if (t.role !== "candidate") continue;
    const arr = answersByQid.get(t.qid) ?? [];
    arr.push(t.text);
    answersByQid.set(t.qid, arr);
  }

  const qa = s.plan
    .filter((q) => answeredSet.has(q.id))
    .map((q) => ({
      qid: q.id,
      题目: q.text,
      考察点: q.focus,
      回答: answersByQid.get(q.id) ?? [],
    }));

  try {
    const { data } = await chatJson<ModelReport>({
      system:
        "你是国企校招模拟面试评估员。只依据候选人的实际回答评分，不得编造经历，不得评价外貌、口音、人格。只评价“题目与回答”里给出回答的题目，每题给一个判定：证据充分/部分充分/需补充，并逐字引用回答原话作为依据（quote 必须是回答中的连续原文，不能改写）。总评 150 字以内，指出 3 条优先改进、可验证的知识缺口，以及 1 道复练题。输出 JSON：{\"overall\":\"...\",\"items\":[{\"qid\":\"q1\",\"verdict\":\"证据充分|部分充分|需补充\",\"quote\":\"原话片段\",\"comment\":\"原因\"}],\"strengths\":[],\"improvements\":[],\"gaps\":[],\"retry\":\"\"}。",
      user: JSON.stringify({
        岗位: s.job_id,
        题目与回答: qa,
        追问记录: s.transcript
          .filter((t) => t.kind === "followup")
          .map((t) => t.text)
          .slice(0, 6),
      }),
      maxTokens: 1100,
      temperature: 0.2,
    });

    const report = buildReport({
      plan: s.plan,
      answeredQids: answered,
      answersByQid,
      model: data,
      fallbackOverall: `本场共完成 ${answered.length} 道题。`,
    });

    // 只有拿到模型结果并校验引用后才落“正式报告”，备用说明不会被保存成报告。
    saveReport(s.id, report);
    return respond(
      {
        report,
        reportStatus: "ready",
        aiGenerated: true,
        answered: answered.length,
        revision: s.revision,
        budget: aiBudget(),
      },
      req,
      auth,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "模型调用失败";
    failReport(s.id, message);
    if (err instanceof BudgetExceededError) {
      return NextResponse.json(
        {
          error: "今日 AI 额度已用完，回答已保存；明天可以重试生成评估。",
          code: "report_failed",
          reportStatus: "failed",
          retryable: true,
        },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        error: "报告生成失败，回答已保存，可以重试；重试不会重复记录回答。",
        code: "report_failed",
        reportStatus: "failed",
        retryable: true,
        detail: message.slice(0, 120),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
