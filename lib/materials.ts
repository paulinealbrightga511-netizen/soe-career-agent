import type { Job } from "./queries";

export type MaterialItem = {
  id: string;
  name: string;
  required: boolean;
  keywords: string[];
  source: "official" | "generic";
  note?: string;
  /** 公告原文过长或无法结构化，需要人工对照原文确认。 */
  needsReview?: boolean;
};

const GENERIC: Array<Omit<MaterialItem, "source">> = [
  { id: "resume", name: "个人简历", required: false, keywords: ["简历", "resume", "cv"] },
  { id: "transcript", name: "成绩单", required: false, keywords: ["成绩", "transcript"] },
  {
    id: "enrollment",
    name: "学籍在线验证报告",
    required: false,
    keywords: ["学籍", "验证报告", "教育部学籍"],
  },
  { id: "idcard", name: "身份证正反面", required: false, keywords: ["身份证", "idcard"] },
  { id: "cert", name: "英语 / 计算机证书（如有）", required: false, keywords: ["证书", "cet", "四级", "六级"] },
];

const IGNORE_RE =
  /以.{0,14}为准|投递页面|报名系统|官网|详见|见公告|不适用|^无$|^暂无$|^不限$|材料要求以.*为准/;
const OPTIONAL_RE = /可选|选填|如有|非必需|非必须|非必填/;

type ParsedMaterial = { name: string; note?: string; needsReview?: boolean };

/** 从公告的一行材料要求里取出材料名；长句不丢弃，转为“需人工确认”。 */
export function parseMaterialName(raw: string): ParsedMaterial | null {
  const original = String(raw ?? "").trim();
  if (!original || IGNORE_RE.test(original)) return null;

  let base = original.replace(/[（(][^）)]*[）)]/g, "").trim();
  if (!base) base = original;
  base = base
    .replace(/^\d+[.、)]\s*/, "")
    .replace(/\s+/g, "")
    .replace(/[；;。，,]+$/, "");
  if (!base) base = original;

  if (base.length > 24) {
    return {
      name: base.slice(0, 24),
      needsReview: true,
      note: `公告原文较长（${original.length} 字），已保留前 24 字作标题；请对照原文确认：${original.slice(0, 80)}`,
    };
  }
  return { name: base };
}

const CORE_TERMS = ["简历", "成绩单", "学籍", "身份证", "证书", "学位证", "毕业证", "推荐表", "照片", "报名表"];

function keywordsOf(name: string): string[] {
  const parts = name
    .split(/[\/、，,·]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  const cores = CORE_TERMS.filter((t) => name.includes(t));
  return Array.from(new Set([name, ...parts, ...cores]));
}

export function requiredFor(job: Job): { items: MaterialItem[]; source: string; officialCount: number } {
  const official: MaterialItem[] = [];
  const seen = new Set<string>();

  for (const raw of job.materials) {
    const parsed = parseMaterialName(raw);
    if (!parsed) continue;

    const optional = OPTIONAL_RE.test(String(raw));
    const key = parsed.name.replace(/[\/、，,（）()·\s]/g, "").toLowerCase();
    const existing = official.find(
      (it) => it.name.replace(/[\/、，,（）()·\s]/g, "").toLowerCase() === key,
    );
    if (existing) {
      existing.required = existing.required || !optional;
      if (parsed.note && !existing.note?.includes(parsed.note)) {
        existing.note = [existing.note, parsed.note].filter(Boolean).join("；");
      }
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);

    official.push({
      id: `official-${official.length + 1}`,
      name: parsed.name,
      required: !optional,
      keywords: keywordsOf(parsed.name),
      source: "official",
      note:
        parsed.note ??
        (optional
          ? "公告列为可选/如有；未上传不进入缺件统计"
          : parsed.needsReview
            ? "公告原文需人工对照"
            : "公告列出的材料"),
      needsReview: parsed.needsReview,
    });
  }

  // 官方材料与通用建议去重，避免同一项出现两次。
  const CORE = ["简历", "成绩", "学籍", "身份证", "证书"];
  const generic: MaterialItem[] = GENERIC.filter((g) => {
    const gkey = g.name.replace(/[（(].*?[）)]/g, "").toLowerCase();
    return !official.some((o) => {
      const oname = o.name.toLowerCase();
      if (oname.includes(gkey) || gkey.includes(oname)) return true;
      if (CORE.some((c) => oname.includes(c) && g.name.includes(c))) return true;
      return o.keywords.some((k) => {
        const kk = k.toLowerCase();
        return kk.length >= 2 && (g.name.toLowerCase().includes(kk) || gkey.includes(kk));
      });
    });
  }).map((g) => ({ ...g, source: "generic" as const }));

  return {
    items: [...official, ...generic],
    source: official.length
      ? "公告列出的材料 + 通用建议"
      : "公告未逐项列明材料，以下全部为通用建议，最终以官网报名页为准",
    officialCount: official.length,
  };
}

export type FileInfo = {
  name: string;
  size: number;
  kind: string;
  text?: string;
  error?: string;
  /** 解析时只读取了前 N 字，未覆盖全文。 */
  truncated?: boolean;
};

export type CheckStatus = "缺失" | "需人工复核" | "可选，未提供";

export type CheckResult = {
  id: string;
  name: string;
  required: boolean;
  source: "official" | "generic";
  status: CheckStatus;
  files: string[];
  issues: string[];
  note?: string;
};

const ID_RE = /\b\d{17}[\dXx]\b/;

export function checkMaterials(
  job: Job,
  files: FileInfo[],
  _profileYear: number,
): { items: CheckResult[]; overall: string; warnings: string[] } {
  const { items } = requiredFor(job);
  const warnings: string[] = [];

  for (const f of files) {
    if (f.size > 5 * 1024 * 1024) warnings.push(`${f.name} 超过 5MB，多数报名系统不接受。`);
    if (!["PDF", "DOCX"].includes(f.kind)) {
      warnings.push(`${f.name} 不是 PDF/DOCX（识别为 ${f.kind}），首版只支持这两种文本格式。`);
    }
    if (f.text && ID_RE.test(f.text)) {
      warnings.push(`${f.name} 里似乎含身份证号，建议删除或遮盖后再上传。`);
    }
    if (f.truncated) {
      warnings.push(`${f.name} 只读取了前 4000 字，未覆盖全文，结论只代表已读取部分。`);
    }
    if (!f.error && ["PDF", "DOCX"].includes(f.kind) && !f.text?.trim()) {
      warnings.push(`${f.name} 没有提取到文字，可能是扫描件或图片，需人工打开核对。`);
    }
  }

  const results: CheckResult[] = items.map((item) => {
    const matched = files.filter((f) => {
      const hay = `${f.name} ${f.text?.slice(0, 400) ?? ""}`.toLowerCase();
      return item.keywords.some((k) => hay.includes(k.toLowerCase()));
    });

    if (item.source === "generic") {
      return {
        id: item.id,
        name: item.name,
        required: false,
        source: "generic",
        status: "需人工复核",
        files: matched.map((f) => f.name),
        issues: [
          matched.length
            ? "找到疑似对应文件；这是通用建议，公告未列明此项，内容是否合格需人工确认"
            : "公告未列明此项，按官网要求决定是否需要",
        ],
      };
    }

    if (!matched.length) {
      if (!item.required) {
        return {
          id: item.id,
          name: item.name,
          required: false,
          source: "official",
          status: "可选，未提供",
          files: [],
          issues: [item.note ?? "公告列为可选/如有；未上传不进入缺件统计"],
          note: item.note,
        };
      }
      return {
        id: item.id,
        name: item.name,
        required: true,
        source: "official",
        status: "缺失",
        files: [],
        issues: ["公告要求此项，但未找到对应文件", ...(item.note ? [item.note] : [])],
        note: item.note,
      };
    }

    // 只要命中文件，就只能是“疑似文件，内容待确认”：文件名匹配不能证明内容合格。
    const issues: string[] = ["找到疑似文件，但只按文件名/前 400 字匹配；内容是否合格需人工确认"];
    let status: CheckStatus = "需人工复核";
    for (const f of matched) {
      if (!["PDF", "DOCX"].includes(f.kind)) issues.push(`${f.name}：格式不支持`);
      if (f.error) {
        status = "需人工复核";
        issues.push(`${f.name}：${f.error}，需人工打开确认`);
      }
      if (!f.error && !f.text?.trim()) {
        issues.push(`${f.name}：未提取到文字，可能是扫描件，需人工核对`);
      }
      if (f.truncated) {
        issues.push(`${f.name}：只读取前 4000 字，未覆盖全文`);
      }
    }
    if (item.note) issues.push(item.note);
    return {
      id: item.id,
      name: item.name,
      required: item.required,
      source: "official",
      status,
      files: matched.map((f) => f.name),
      issues,
      note: item.note,
    };
  });

  const official = results.filter((r) => r.source === "official");
  const hasMissing = official.some((r) => r.status === "缺失");
  const hasMatched = official.some((r) => r.status === "需人工复核" && r.files.length > 0);
  const allOptionalMissing =
    official.length > 0 && official.every((r) => r.status === "可选，未提供" || r.status === "需人工复核");

  const overall = hasMissing
    ? "发现需补正项目"
    : !official.length
      ? "公告未列明材料，以下为通用建议"
      : hasMatched
        ? "找到疑似文件，内容待确认"
        : allOptionalMissing
          ? "未发现必需缺件（可选材料未上传）"
          : "未发现缺件";

  return { items: results, overall, warnings };
}
