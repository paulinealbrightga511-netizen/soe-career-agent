import type { InterviewReport, ReportItem } from "./interview";

export type ModelReportItem = {
  qid?: string;
  verdict?: string;
  quote?: string;
  comment?: string;
};

export type ModelReport = {
  overall?: string;
  items?: ModelReportItem[];
  strengths?: unknown;
  improvements?: unknown;
  gaps?: unknown;
  retry?: string;
};

export type BuildReportInput = {
  plan: Array<{ id: string; text: string }>;
  answeredQids: string[];
  answersByQid: Map<string, string[]>;
  model: ModelReport;
  fallbackOverall: string;
};

function cleanList(v: unknown, max = 3): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .slice(0, max)
    .map((x) => x.trim());
}

/** 去掉空白和常见标点后再比对，避免模型引用时多一个引号/省略号就判无效。 */
export function normalizeQuote(s: string): string {
  return s
    .replace(/\s+/g, "")
    .replace(/[“”"'‘’…·.,，。；;：:!！?？、（）()【】\[\]<>《》]/g, "");
}

export function quoteSupported(quote: string, answers: string[]): boolean {
  const q = normalizeQuote(quote);
  if (!q) return false;
  return answers.some((a) => normalizeQuote(a).includes(q));
}

/**
 * C03：只评价真正回答过的题目；引用不到原话的条目降为“需补充”，不再保留“证据充分”。
 * 这个函数不碰数据库，失败的模型输出不会在调用方被当成正式报告。
 */
export function buildReport(input: BuildReportInput): InterviewReport {
  const answered = new Set(input.answeredQids);
  const plan = input.plan.filter((q) => answered.has(q.id));
  const allowed = new Set<ReportItem["verdict"]>(["证据充分", "部分充分", "需补充"]);
  const seen = new Set<string>();
  const items: ReportItem[] = [];

  for (const raw of input.model.items ?? []) {
    const qid = typeof raw.qid === "string" ? raw.qid : "";
    const question = plan.find((q) => q.id === qid);
    if (!question || seen.has(qid)) continue;
    seen.add(qid);

    const quote = String(raw.quote ?? "").slice(0, 120);
    const comment = String(raw.comment ?? "").slice(0, 160);
    const answers = input.answersByQid.get(qid) ?? [];
    const supported = quote.trim().length > 0 && quoteSupported(quote, answers);
    const declared = allowed.has(raw.verdict as ReportItem["verdict"])
      ? (raw.verdict as ReportItem["verdict"])
      : "需补充";

    if (!supported) {
      items.push({
        qid,
        question: question.text,
        verdict: "需补充",
        quote: "",
        comment: `证据不足（未在回答中找到引用原文，需复核）。${comment}`.slice(0, 200),
      });
      continue;
    }

    items.push({
      qid,
      question: question.text,
      verdict: declared,
      quote,
      comment: comment || "引用原文已核对；结论仍需人工复核。",
    });
  }

  for (const q of plan) {
    if (seen.has(q.id)) continue;
    items.push({
      qid: q.id,
      question: q.text,
      verdict: "需补充",
      quote: "",
      comment: "模型没有给出这一题的评估，请人工回看回答。",
    });
  }

  return {
    overall: String(input.model.overall ?? "").slice(0, 300) || input.fallbackOverall,
    items,
    strengths: cleanList(input.model.strengths),
    improvements: cleanList(input.model.improvements),
    gaps: cleanList(input.model.gaps),
    retry: String(input.model.retry ?? "").slice(0, 160),
  };
}
