import { NextResponse } from "next/server";
import { getEvidence, getJob } from "@/lib/queries";
import { createSession, type PlanQuestion } from "@/lib/interview";
import { aiBudget, BudgetExceededError, chatJson } from "@/lib/llm";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession } from "@/lib/session";
import type { Profile } from "@/lib/eligibility";
import { rejectCrossOrigin } from "@/lib/origin";
import { withIdempotency } from "@/lib/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LlmOut = { questions?: Array<{ type?: string; text?: string; focus?: string }> };

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  return withIdempotency(req, "interview-start", handlePost);
}

async function handlePost(req: Request) {
  let body: { jobId?: string; profile?: Profile; sessionId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }
  const { jobId, profile } = body;
  if (!jobId || !profile) return NextResponse.json({ error: "缺少岗位或画像" }, { status: 400 });

  const job = getJob(jobId);
  if (!job) return NextResponse.json({ error: "岗位不存在" }, { status: 404 });

  const s = getSession(req);
  const rate = checkRate("interview-start", clientIp(req), s.sid, { perSidPerDay: 12 });
  if (!rate.ok) {
    return NextResponse.json(
      { error: rate.message },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter) } },
    );
  }

  const evidence = getEvidence(job.id, job.campaign_id).slice(0, 2);

  let plan: PlanQuestion[] = [];
  let aiUsed = false;
  let usage = null as null | { prompt_tokens: number; completion_tokens: number };

  try {
    const { data, usage: u } = await chatJson<LlmOut>({
      system:
        "你是国企校招的模拟面试官。根据岗位要求与候选人自述，出 5 到 7 道中文面试题，覆盖：候选人项目经历、岗位技术/业务理解、情境判断。第一题必须围绕候选人填写的项目经历提问（若未填写则围绕岗位职责），让对话自然开始。题目必须具体、可回答，不能问隐私（婚育、健康、政治面貌）、不能问与岗位无关的人格问题。只输出 JSON：{\"questions\":[{\"type\":\"技术|项目|情境\",\"text\":\"题目\",\"focus\":\"考察点\"}]}。不要编造企业真题，也不要声称这是企业官方题目。",
      user: JSON.stringify({
        岗位: {
          名称: job.title,
          单位: job.employer_name,
          职责与要求: job.requirements,
          专业: job.majors,
          学历: job.education,
        },
        公告依据: evidence.map((e) => e.excerpt.slice(0, 180)),
        候选人: {
          届别: profile.graduationYear,
          学历: profile.degree,
          专业类: profile.majorCategory,
          专业: profile.major,
          证书: profile.certificates,
          项目经历: profile.experiences ?? "未填写",
        },
      }),
      maxTokens: 900,
      temperature: 0.4,
    });

    const raw = Array.isArray(data.questions) ? data.questions : [];
    plan = raw
      .filter((q) => typeof q.text === "string" && q.text.trim().length > 4)
      .slice(0, 7)
      .map((q, i) => ({
        id: `q${i + 1}`,
        type: (q.type === "项目" || q.type === "情境" ? q.type : "技术") as PlanQuestion["type"],
        text: String(q.text).trim().slice(0, 160),
        focus: String(q.focus ?? "岗位匹配").slice(0, 60),
      }));
    if (plan.length >= 5) aiUsed = true;
    usage = u;
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      return NextResponse.json({ error: "今日 AI 额度已用完，请明天再试。" }, { status: 429 });
    }
  }

  if (plan.length < 5) {
    plan = [
      { id: "q1", type: "技术", text: `请结合岗位要求，说说你理解这个岗位每天主要做什么。`, focus: "岗位理解" },
      { id: "q2", type: "项目", text: "挑一个你最熟悉的项目，说明你负责的部分和最终结果。", focus: "项目真实性" },
      { id: "q3", type: "技术", text: "这个岗位需要的技能里，你最薄弱的一项是什么？你打算怎么补？", focus: "自我认知" },
      { id: "q4", type: "情境", text: "如果需求临时变更、时间不够，你会怎么处理和汇报？", focus: "协作与沟通" },
      { id: "q5", type: "情境", text: "举例说明一次你发现自己的方案有问题，并如何修正。", focus: "反思能力" },
    ];
  }

  const session = createSession({
    id: crypto.randomUUID(),
    sessionId: s.sid,
    jobId: job.id,
    plan,
  });

  const out = NextResponse.json({
    sessionId: session.id,
    jobId: job.id,
    jobTitle: job.title,
    total: plan.length,
    index: 0,
    question: plan[0].text,
    questionId: plan[0].id,
    revision: 0,
    type: plan[0].type,
    aiGenerated: aiUsed,
    usage,
    budget: aiBudget(),
  });
  applySession(out, req, s);
  return out;
}
