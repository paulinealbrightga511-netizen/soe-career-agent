import { reserveAiBudget, settleAiBudget, aiBudget } from "./budget";

const USD_CNY = 7.2;
const PRICE_IN = 0.3 / 1_000_000;
const PRICE_OUT = 1.2 / 1_000_000;

export { aiBudget };

export type LlmUsage = { prompt_tokens: number; completion_tokens: number; total_tokens: number };

export class BudgetExceededError extends Error {
  constructor() {
    super("今日 AI 预算已用完");
  }
}

/** 并发过高时快速失败，让调用方降级到规则结果，避免把上游和内存打满。 */
export class BusyError extends Error {
  constructor() {
    super("当前使用人数较多");
  }
}

const MAX_INFLIGHT = 4;
let inflight = 0;

export async function chatJson<T>(opts: {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ data: T; usage: LlmUsage; costCny: number }> {
  if (inflight >= MAX_INFLIGHT) throw new BusyError();
  inflight += 1;
  try {
    return await callModel<T>(opts);
  } finally {
    inflight -= 1;
  }
}

async function callModel<T>(opts: {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ data: T; usage: LlmUsage; costCny: number }> {
  const maxTokens = opts.maxTokens ?? 700;
  const reservation = reserveAiBudget(maxTokens, opts.system.length + opts.user.length);
  if (!reservation.ok) throw new BudgetExceededError();

  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY 未配置");
  const base = (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").replace(/\/$/, "");
  const model = process.env.DEEPSEEK_MODEL ?? "deepseek-flash";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 40_000);
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
        max_tokens: maxTokens,
        temperature: opts.temperature ?? 0.2,
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
      }),
      signal: controller.signal,
    });
  } catch (e) {
    // 请求可能已送达并计费，保守保留预留额度。
    throw e;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`模型调用失败 HTTP ${res.status}: ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: LlmUsage;
  };
  const content = json.choices?.[0]?.message?.content ?? "";

  const usage = json.usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const costCny =
    Number(((usage.prompt_tokens * PRICE_IN + usage.completion_tokens * PRICE_OUT) * USD_CNY).toFixed(6)) ||
    0;
  // 缺 usage 时保持预留、等待对账，不能按 0 费用释放额度。
  if (usage.prompt_tokens > 0 || usage.completion_tokens > 0) {
    settleAiBudget(reservation.day, reservation.reserved, costCny);
  }

  try {
    return { data: JSON.parse(content) as T, usage, costCny };
  } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("模型未返回 JSON");
    return { data: JSON.parse(m[0]) as T, usage, costCny };
  }
}
