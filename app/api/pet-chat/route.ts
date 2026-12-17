import { NextResponse } from "next/server";
import { aiBudget, BudgetExceededError, chatJson } from "@/lib/llm";
import { checkRate } from "@/lib/rate-limit";
import { applySession, clientIp, getSession, type Session } from "@/lib/session";
import { rejectCrossOrigin } from "@/lib/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Msg = { role: "user" | "assistant"; content: string };
type LlmOut = { reply?: string };

const FALLBACK = [
  "我在呢。你可以先去「岗位库」挑一个岗位，再到工作台核对资格。",
  "想练面试的话，点「模拟面试」，我会按岗位出题。",
  "如果公告有变化，去「变化追踪」看它对你有没有影响。",
  "时间紧的话，用「备考合并」把三个岗位的内容排进七天。",
];

function reply(payload: Record<string, unknown>, req: Request, s: Session, status = 200) {
  const res = NextResponse.json(payload, { status });
  applySession(res, req, s);
  return res;
}

export async function POST(req: Request) {
  const blocked = rejectCrossOrigin(req);
  if (blocked) return blocked;
  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  if (!Array.isArray(body.messages)) {
    return NextResponse.json({ error: "messages 必须是数组" }, { status: 400 });
  }
  const messages: Msg[] = body.messages
    .filter(
      (m): m is Msg =>
        Boolean(m) &&
        typeof m === "object" &&
        (m as Msg).role !== undefined &&
        ((m as Msg).role === "user" || (m as Msg).role === "assistant") &&
        typeof (m as Msg).content === "string",
    )
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 500) }));
  if (!messages.length) return NextResponse.json({ error: "没有内容" }, { status: 400 });

  const s = getSession(req);
  const rate = checkRate("pet-chat", clientIp(req), s.sid, { perSidPerDay: 30 });
  if (!rate.ok) {
    return reply(
      { error: rate.message },
      req,
      s,
      429,
    );
  }

  try {
    const { data, usage } = await chatJson<LlmOut>({
      system:
        "你是网站吉祥物「柔柔」，性格温和、话少。用简体中文回答，80 字以内，最多两句。你只介绍本站的五项能力（资格查证、变化追踪、模拟面试、备考合并、材料预检）并引导用户点击对应页面；不编造招聘事实、不给截止日期、不承诺录用结果、不评价用户。遇到具体招聘问题，让对方去「岗位库」或「工作台」查看原文。不要使用 Markdown。只输出 JSON：{\"reply\":\"...\"}。",
      user: JSON.stringify(messages),
      maxTokens: 220,
      temperature: 0.5,
    });
    const text = (data.reply ?? "").trim().slice(0, 200);
    if (text) {
      return reply({ reply: text, aiGenerated: true, usage, budget: aiBudget() }, req, s);
    }
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      return reply(
        {
          reply: "今天我的 AI 额度用完啦，明天再聊。五项能力仍然可以正常用。",
          aiGenerated: false,
          budget: aiBudget(),
        },
        req,
        s,
      );
    }
  }

  return reply(
    { reply: FALLBACK[Math.floor(Math.random() * FALLBACK.length)], aiGenerated: false },
    req,
    s,
  );
}
