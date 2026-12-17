import { NextResponse } from "next/server";
import {
  answeredQids,
  currentQuestion,
  getSession as getInterviewSession,
} from "@/lib/interview";
import { getJob } from "@/lib/queries";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 重建一次面试：只返回当前匿名会话自己的记录，并带上恢复所需的版本与岗位上下文。 */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "缺少会话 ID" }, { status: 400 });

  const auth = getSession(req);
  const rec = getInterviewSession(id);
  if (!rec || rec.session_id !== auth.sid) {
    return NextResponse.json({ error: "面试不存在" }, { status: 404 });
  }

  const { index, question } = currentQuestion(rec);
  const job = getJob(rec.job_id);

  return NextResponse.json(
    {
      sessionId: rec.id,
      jobId: rec.job_id,
      jobTitle: job?.title ?? null,
      jobCompany: job?.company_name ?? null,
      status: rec.status,
      total: rec.plan.length,
      index,
      revision: rec.revision,
      currentQuestionId: question?.id ?? null,
      answered: answeredQids(rec).length,
      answeredTurns: rec.transcript.filter((t) => t.role === "candidate").length,
      messages: rec.transcript.map((t) => ({ role: t.role, text: t.text })),
      report: rec.report,
      reportStatus: rec.report_status,
      reportError: rec.report_error,
      updatedAt: rec.updated_at,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
