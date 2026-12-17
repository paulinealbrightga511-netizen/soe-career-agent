import { NextResponse } from "next/server";
import { listJobs } from "@/lib/queries";
import { buildPlan, type StudyJob } from "@/lib/plan";
import { aiBudget, BudgetExceededError, chatJson } from "@/lib/llm";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession } from "@/lib/session";
import { rejectCrossOrigin } from "@/lib/origin";
import { withIdempotency } from "@/lib/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LlmOut = { summary?: string; note?: string };

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  return withIdempotency(req, "plan", handlePost);
}

async function handlePost(req: Request) {
  let body: { jobIds?: string[]; dailyMinutes?: number; sessionId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const ids = Array.isArray(body.jobIds)
    ? Array.from(new Set(body.jobIds.filter((x): x is string => typeof x === "string"))).slice(0, 3)
    : [];
  const minutes = Number(body.dailyMinutes ?? 120);
  if (!ids.length) return NextResponse.json({ error: "至少选择一个目标岗位" }, { status: 400 });
  if (!Number.isInteger(minutes) || minutes < 30 || minutes > 600) {
    return NextResponse.json({ error: "每日可用时间需在 30–600 分钟之间" }, { status: 400 });
  }

  const all = listJobs();
  const jobs = ids
    .map((id) => all.find((j) => j.id === id))
    .filter((j): j is NonNullable<typeof j> => Boolean(j));
  if (!jobs.length) return NextResponse.json({ error: "岗位不存在" }, { status: 404 });

  const s = getSession(req);
  const rate = checkRate("plan", clientIp(req), s.sid);
  if (!rate.ok) {
    return NextResponse.json(
      { error: rate.message },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const plan = buildPlan(
    jobs.map((j) => ({
      id: j.id,
      title: j.title,
      company_name: j.company_name ?? "",
      job_family: j.job_family,
    })) as StudyJob[],
    minutes,
  );

  const mergedCount = plan.merged.filter((m) => m.serves.length > 1).length;
  let summary = `按每天 ${minutes} 分钟（留 ${plan.bufferMinutes} 分钟机动），把 ${
    jobs.length
  } 个岗位的 ${plan.merged.length} 个知识点合并成 ${plan.totalMinutes} 分钟任务。${
    mergedCount ? `其中 ${mergedCount} 项内容跨岗位重复，已合并。` : ""
  }${plan.unscheduled.length ? `有 ${plan.unscheduled.length} 项超出 7 天容量，已单列。` : "7 天内可以排完。"}`;
  let aiUsed = false;
  let usage = null as null | { prompt_tokens: number; completion_tokens: number };

  try {
    const { data, usage: u } = await chatJson<LlmOut>({
      system:
        "你是备考计划解释助手。排程已由程序完成，你只解释取舍：为什么合并、为什么某天多、哪些没排进去。不得改变任务与日期，不得编造考试大纲。100 字以内，输出 JSON：{\"summary\":\"...\",\"note\":\"一句提醒\"}。",
      user: JSON.stringify({
        岗位: jobs.map((j) => ({ 名称: j.title, 单位: j.company_name, 类别: j.job_family })),
        每日可用分钟: minutes,
        有效容量: plan.capacity,
        任务: plan.days.map((d) => ({
          日: d.date,
          任务: d.tasks.map((t) => ({ 名称: t.name, 分钟: t.minutes, 服务岗位: t.serves })),
        })),
        未排入: plan.unscheduled,
        合并项: plan.merged.filter((m) => m.serves.length > 1),
      }),
      maxTokens: 320,
    });
    if (data?.summary?.trim()) {
      summary = data.summary.trim().slice(0, 220);
      aiUsed = true;
    }
    usage = u;
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      return NextResponse.json({
        ...plan,
        summary,
        aiGenerated: false,
        warning: "今日 AI 额度已用完，以下为程序排程结果。",
        budget: aiBudget(),
      });
    }
  }

  const out = NextResponse.json({
    ...plan,
    summary,
    aiGenerated: aiUsed,
    usage,
    budget: aiBudget(),
  });
  applySession(out, req, s);
  return out;
}
