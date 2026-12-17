import type { Job } from "./queries";
import { categoryOfMajor } from "./majors";

export type Degree = "本科" | "硕士" | "博士";

export type Profile = {
  graduationYear: number;
  graduationMonth?: number;
  degree: Degree;
  school: string;
  majorCategory: string;
  major: string;
  certificates: string[];
  experiences?: string;
  employmentStatus?: "未就业" | "已就业" | "未知";
};

export type CheckStatus = "符合" | "不符合" | "待确认";

export type RequirementCheck = {
  id: string;
  label: string;
  requirement: string;
  status: CheckStatus;
  reason: string;
  evidenceField?: string;
};

export type EligibilityResult = {
  overall: "存在明确不符" | "仍待确认" | "已核对条件均符合";
  checks: RequirementCheck[];
  decidedAt: string;
  ruleSource?: "structured" | "parsed";
};

const DEGREE_RANK: Record<Degree, number> = { 本科: 3, 硕士: 4, 博士: 5 };

// ---------------------------------------------------------------------------
// 学历：集合 / 最低学历分开建模。
// “本科、硕士、博士”是集合，“硕士及以上”是最低学历，不能混成一个 set。
// ---------------------------------------------------------------------------

export type DegreeRule =
  | { kind: "min"; min: Degree }
  | { kind: "set"; allowed: Degree[] }
  | { kind: "unknown"; reason: string };

export function parseDegreeRule(text: string): DegreeRule {
  const t = (text ?? "").replace(/\s+/g, "");
  if (!t) return { kind: "unknown", reason: "公告未写明学历要求" };
  if (/学历不限|不限学历/.test(t)) {
    return { kind: "set", allowed: ["本科", "硕士", "博士"] };
  }

  const found = (["本科", "硕士", "博士"] as Degree[]).filter((d) => t.includes(d));
  if (!found.length) {
    return { kind: "unknown", reason: `公告的学历表述「${text}」无法自动判断，需人工核对` };
  }

  // “本科及以上 / 硕士以上 / 博士研究生及以上” -> 最低学历
  if (/及以上|以上/.test(t)) {
    const min = found.reduce((a, b) => (DEGREE_RANK[a] >= DEGREE_RANK[b] ? a : b));
    return { kind: "min", min };
  }

  if (found.length > 1) return { kind: "set", allowed: found };
  return { kind: "set", allowed: [found[0]] };
}

function checkEducation(job: Job, p: Profile, rule: DegreeRule): RequirementCheck {
  const text = job.education ?? "";
  const base = { id: "education", label: "学历", requirement: text || "公告未明确", evidenceField: "education" };
  if (rule.kind === "unknown") {
    return { ...base, status: "待确认", reason: `${rule.reason}，需人工核对原文。` };
  }
  const mine = DEGREE_RANK[p.degree] ?? 0;
  if (rule.kind === "min") {
    const ok = mine >= DEGREE_RANK[rule.min];
    return {
      ...base,
      status: ok ? "符合" : "不符合",
      reason: ok
        ? `公告要求${rule.min}及以上，你是${p.degree}。`
        : `公告要求${rule.min}及以上，你是${p.degree}，不满足最低学历。`,
    };
  }
  const ok = rule.allowed.includes(p.degree);
  return {
    ...base,
    status: ok ? "符合" : "不符合",
    reason: ok
      ? `公告接受${rule.allowed.join("、")}，你是${p.degree}。`
      : `公告只接受${rule.allowed.join("、")}，你是${p.degree}。`,
  };
}

// ---------------------------------------------------------------------------
// 毕业届别：把“哪些届”和“该届要不要未就业”拆成 anyOf 分支。
// 日期区间与就业条件同时出现时按 allOf 判断，不能解析出区间就直接返回。
// ---------------------------------------------------------------------------

export type DateRange = {
  startYear: number;
  startMonth: number;
  endYear: number;
  endMonth: number;
};

export type GraduationBranch = {
  years: number[];
  needsUnemployed?: boolean;
  needsFirstEmployment?: boolean;
  range?: DateRange;
  note?: string;
};

export type GraduationRule = {
  branches: GraduationBranch[];
  source: "structured" | "parsed";
  raw: string;
  version: string;
  unknownReason?: string;
};

const GRAD_LINE_RE = /届|毕业|未就业|未落实|初次就业|首次就业/;
const UNEMPLOYED_RE = /未就业|未落实工作|未落实就业|未参加工作|尚未就业|未签订就业协议/;
const FIRST_EMPLOYMENT_RE = /初次就业|首次就业|首次参加工作/;

// 支持 “2026 年 9 月至 2027 年 8 月”“2026.9–2027.8”“2026-01-01 至 2027-07-31”
const RANGE_RE =
  /(20\d{2})\s*[年.\-/]\s*(\d{1,2})\s*(?:月)?\s*(?:[.\-/]\s*\d{1,2}\s*)?(?:日)?\s*(?:至|到|—|–|－|~|～|-)\s*(20\d{2})\s*[年.\-/]\s*(\d{1,2})/;

export function parseDateRange(text: string): DateRange | null {
  const m = text.match(RANGE_RE);
  if (!m) return null;
  const range = {
    startYear: Number(m[1]),
    startMonth: Number(m[2]),
    endYear: Number(m[3]),
    endMonth: Number(m[4]),
  };
  if (
    range.startMonth < 1 ||
    range.startMonth > 12 ||
    range.endMonth < 1 ||
    range.endMonth > 12 ||
    range.startYear > range.endYear
  ) {
    return null;
  }
  return range;
}

function uniqueYears(text: string): number[] {
  return Array.from(new Set((text.match(/20\d{2}/g) ?? []).map(Number)));
}

/** 找出被“未就业 / 未落实工作单位”限制的年份（支持年份在前后两种语序）。 */
export function findUnemployedYears(text: string): number[] {
  const set = new Set<number>();
  for (const m of text.matchAll(
    /(20\d{2})\s*届?[^。；;\n]{0,18}?(未就业|未落实工作[^。；;\n]{0,6}|未落实就业|未参加工作)/g,
  )) {
    set.add(Number(m[1]));
  }
  for (const m of text.matchAll(
    /(未就业|未落实工作[^。；;\n]{0,6}|未落实就业)[^。；;\n]{0,12}?(20\d{2})\s*届/g,
  )) {
    set.add(Number(m[2]));
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function parseYearRule(raw: string): GraduationRule {
  const lines = raw
    .split(/[；;\n]/)
    .map((s) => s.trim())
    .filter((s) => s && GRAD_LINE_RE.test(s));
  const text = lines.join("；");

  if (!text) {
    return {
      branches: [],
      source: "parsed",
      raw,
      version: "parsed-v1",
      unknownReason: "公告没有写明届别或毕业时间",
    };
  }

  const rangeLine = lines.find((l) => parseDateRange(l)) ?? "";
  const range = parseDateRange(rangeLine);
  const unemployed = findUnemployedYears(text);
  const needsFirstEmployment = FIRST_EMPLOYMENT_RE.test(text);

  if (range) {
    const needsUnemployed = UNEMPLOYED_RE.test(rangeLine || text);
    return {
      branches: [
        {
          years: [],
          range,
          needsUnemployed,
          needsFirstEmployment: needsFirstEmployment && !needsUnemployed,
          note: "按公告给出的毕业时间区间判断",
        },
      ],
      source: "parsed",
      raw: text,
      version: "parsed-v1",
    };
  }

  const years = uniqueYears(text);
  if (!years.length) {
    return {
      branches: [],
      source: "parsed",
      raw: text,
      version: "parsed-v1",
      unknownReason: "公告提到毕业条件，但没有可识别的届别年份",
    };
  }

  return {
    branches: years.map((y) => ({
      years: [y],
      needsUnemployed: unemployed.includes(y),
      needsFirstEmployment: needsFirstEmployment && !unemployed.includes(y),
    })),
    source: "parsed",
    raw: text,
    version: "parsed-v1",
  };
}

function ymIndex(year: number, month: number) {
  return year * 12 + month;
}

function rangeText(r: DateRange) {
  return `${r.startYear}-${String(r.startMonth).padStart(2, "0")} 至 ${r.endYear}-${String(r.endMonth).padStart(2, "0")}`;
}

type BranchVerdict = { state: "match" | "fail" | "pending"; reason: string };

function evaluateBranch(b: GraduationBranch, p: Profile): BranchVerdict {
  const who = `${p.graduationYear} 届${p.graduationMonth ? ` ${p.graduationMonth} 月毕业` : ""}`;

  if (b.range) {
    if (!p.graduationMonth) {
      return {
        state: "pending",
        reason: `公告要求 ${rangeText(b.range)} 毕业；你只填了年份，请补充毕业月份。`,
      };
    }
    const mine = ymIndex(p.graduationYear, p.graduationMonth);
    if (mine < ymIndex(b.range.startYear, b.range.startMonth) || mine > ymIndex(b.range.endYear, b.range.endMonth)) {
      return {
        state: "fail",
        reason: `公告毕业时间区间是 ${rangeText(b.range)}，你是 ${p.graduationYear} 年 ${p.graduationMonth} 月。`,
      };
    }
  } else if (b.years.length && !b.years.includes(p.graduationYear)) {
    return {
      state: "fail",
      reason: `公告写的是 ${b.years.join("、")} 届，你是 ${p.graduationYear} 届，按原文不属于本次对象。`,
    };
  }

  if (b.needsUnemployed) {
    if (!p.employmentStatus || p.employmentStatus === "未知") {
      return {
        state: "pending",
        reason: `公告对 ${p.graduationYear} 届要求未就业，你还没填写就业状态。`,
      };
    }
    if (p.employmentStatus === "已就业") {
      return {
        state: "fail",
        reason: `公告对 ${p.graduationYear} 届要求未就业，你填写的是已就业。`,
      };
    }
  }

  if (b.needsFirstEmployment) {
    if (!p.employmentStatus || p.employmentStatus === "未知") {
      return {
        state: "pending",
        reason: "公告要求毕业后初次就业，你还没填写就业状态。",
      };
    }
    if (p.employmentStatus === "已就业") {
      return {
        state: "fail",
        reason: "公告要求毕业后初次就业，你填写的是已就业，不符合“初次就业”。",
      };
    }
  }

  const scope = b.range
    ? `你的毕业时间在公告区间 ${rangeText(b.range)} 内`
    : `你是 ${who}`;
  const employ = b.needsUnemployed
    ? "，且填写为未就业"
    : b.needsFirstEmployment
      ? "，且填写为未就业（毕业后初次就业）"
      : "";
  return {
    state: "match",
    reason: `${scope}${employ}，符合公告对象${b.note ? `（${b.note}）` : ""}。`,
  };
}

function checkGraduation(job: Job, p: Profile, rule: GraduationRule): RequirementCheck {
  const base = {
    id: "graduation",
    label: "毕业届别",
    requirement: job.graduation_years ?? "公告未写明年份",
    evidenceField: "graduation_years",
  };

  if (!rule.branches.length) {
    return {
      ...base,
      status: "待确认",
      reason: `${rule.unknownReason ?? "公告的届别/毕业时间无法自动判断"}，需以官网岗位说明为准。`,
    };
  }

  const verdicts = rule.branches.map((b) => ({ branch: b, verdict: evaluateBranch(b, p) }));
  const matched = verdicts.find((v) => v.verdict.state === "match");
  if (matched) {
    return { ...base, status: "符合", reason: matched.verdict.reason };
  }
  const pending = verdicts.find((v) => v.verdict.state === "pending");
  if (pending) {
    const other = verdicts
      .filter((v) => v.verdict.state === "fail")
      .map((v) => v.verdict.reason)
      .slice(0, 1);
    return {
      ...base,
      status: "待确认",
      reason: `${pending.verdict.reason}${other.length ? `（${other[0]}）` : ""}`,
    };
  }
  return {
    ...base,
    status: "不符合",
    reason: verdicts.map((v) => v.verdict.reason).join("；"),
  };
}

// ---------------------------------------------------------------------------
// 人工审核过的结构化条件优先；没有时才用自动提取的候选规则。
// ---------------------------------------------------------------------------

type StructuredRules = {
  version?: string;
  degree?: DegreeRule;
  graduation?: { branches?: GraduationBranch[] };
};

function readStructuredRules(job: Job): StructuredRules | null {
  const raw = job.eligibility_rules;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StructuredRules;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildRules(job: Job): {
  degree: DegreeRule;
  graduation: GraduationRule;
  degreeStructured: boolean;
} {
  const structured = readStructuredRules(job);
  const parsedDegree = parseDegreeRule(job.education ?? "");
  const parsedGrad = parseYearRule(
    [job.graduation_years ?? "", ...job.requirements].filter(Boolean).join("；"),
  );

  let degree = parsedDegree;
  let degreeStructured = false;
  if (structured?.degree) {
    const d = structured.degree;
    if ((d.kind === "min" && DEGREE_RANK[d.min]) || (d.kind === "set" && Array.isArray(d.allowed) && d.allowed.length)) {
      degree = d;
      degreeStructured = true;
    } else if (d.kind === "unknown") {
      degree = d;
      degreeStructured = true;
    }
  }

  let graduation = parsedGrad;
  if (structured?.graduation?.branches?.length) {
    graduation = {
      branches: structured.graduation.branches,
      source: "structured",
      raw: parsedGrad.raw,
      version: typeof structured.version === "string" ? structured.version : "structured",
    };
  }

  return { degree, graduation, degreeStructured };
}

function checkMajor(job: Job, p: Profile): RequirementCheck {
  const base = {
    id: "major",
    label: "专业",
    requirement: job.majors_unrestricted
      ? "公告明确：专业不限"
      : job.majors.length
        ? job.majors.join("、")
        : "公告未逐岗限定专业",
    evidenceField: "majors",
  };

  const mapped = categoryOfMajor(p.major);
  if (mapped && mapped !== p.majorCategory) {
    return {
      ...base,
      status: "待确认",
      reason: `你填的专业「${p.major}」属于「${mapped}」，与所选专业类「${p.majorCategory}」不一致，请先修正画像。`,
    };
  }

  if (job.majors_unrestricted) {
    return { ...base, status: "符合", reason: "公告原文明确写“专业不限”。" };
  }
  if (!job.majors.length) {
    return {
      ...base,
      status: "待确认",
      reason: job.major_note ?? "公告没有把专业写成硬性条件，报名前需在官网确认具体岗位的专业要求。",
    };
  }
  if (job.majors.includes(p.majorCategory)) {
    return {
      ...base,
      status: "符合",
      reason: `公告列出的专业类包含「${p.majorCategory}」，你属于该专业类。`,
    };
  }
  if (job.related_majors.includes(p.majorCategory)) {
    return {
      ...base,
      status: "待确认",
      reason: `「${p.majorCategory}」只出现在参考方向里，不是公告硬性专业要求，需向单位确认。`,
    };
  }
  return {
    ...base,
    status: "不符合",
    reason: `公告列出的专业类为 ${job.majors.join("、")}，不含「${p.majorCategory}」。`,
  };
}

function checkSpecial(job: Job, p: Profile): RequirementCheck | null {
  const text = job.requirements.join(" ");
  if (!/证书|资格|英语|四级|六级|执业/.test(text)) return null;
  const certs = p.certificates.length ? p.certificates.join("、") : "未填写证书";
  return {
    id: "special",
    label: "证书 / 特殊条件",
    requirement: "公告提到证书或执业资格，需逐项核对",
    status: "待确认",
    reason: `你填写的证书：${certs}。公告中的证书要求未结构化，需人工对照原文确认。`,
  };
}

export function evaluate(job: Job, p: Profile): EligibilityResult {
  const rules = buildRules(job);
  const checks = [
    checkGraduation(job, p, rules.graduation),
    checkEducation(job, p, rules.degree),
    checkMajor(job, p),
  ];
  const special = checkSpecial(job, p);
  if (special) checks.push(special);

  const overall = checks.some((c) => c.status === "不符合")
    ? "存在明确不符"
    : checks.some((c) => c.status === "待确认")
      ? "仍待确认"
      : "已核对条件均符合";

  const source =
    rules.graduation.source === "structured" || rules.degreeStructured ? "structured" : "parsed";

  return { overall, checks, decidedAt: new Date().toISOString(), ruleSource: source };
}
