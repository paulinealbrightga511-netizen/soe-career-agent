import { getDb } from "./db";

export type Company = {
  id: string;
  name: string;
  category: string;
  region: string | null;
  ownership_source: string | null;
  ownership_verification: string | null;
  official_url: string | null;
  recruitment_url: string | null;
  recruitment_status: string;
  priority: string | null;
  checked_date: string | null;
  intro: string | null;
  status_evidence: string | null;
  status_source: string | null;
};

export type Source = {
  id: string;
  name: string;
  url: string;
  note: string | null;
  access_mode: string | null;
  automatic_collection_enabled: number;
  last_checked_at: string | null;
};

export type Campaign = {
  id: string;
  company_id: string;
  title: string;
  graduation_year: number | null;
  status: string;
  published_at: string | null;
  checked_at: string | null;
  official_url: string | null;
  source_url: string | null;
  note: string | null;
  company_name?: string;
};

export type Job = {
  id: string;
  campaign_id: string;
  title: string;
  employer_name: string;
  job_family: string | null;
  locations: string | null;
  graduation_years: string | null;
  education: string | null;
  majors: string[];
  related_majors: string[];
  major_note: string | null;
  headcount: string | null;
  requirements: string[];
  materials: string[];
  process: string[];
  application_url: string | null;
  deadline: string | null;
  deadline_precision: string;
  status: string;
  summary: string | null;
  checked_at: string | null;
  job_level: "direction" | "position";
  review_status: string;
  majors_unrestricted: boolean;
  /** 人工审核过的结构化资格条件（JSON）；为空时退回自动提取的候选规则。 */
  eligibility_rules?: string | null;
  company_id?: string;
  company_name?: string;
  campaign_title?: string;
};

export type Evidence = {
  id: string;
  job_id: string | null;
  campaign_id: string | null;
  field_name: string;
  source_url: string;
  excerpt: string;
  checked_at: string;
};

export type Stats = {
  companies: number;
  jobs: number;
  directions: number;
  pending: number;
  campaigns: number;
  sources: number;
  lastChecked: string | null;
};

/**
 * 公开查询统一口径（Q01）：
 * - 具体岗位：只有 verified / approved 才对外；
 * - 招聘方向：direction_only 表示“只整理到方向”，属于正常公开状态；
 * - pending / 其他未审核状态只留在维护库，列表、详情、统计、智能体接口用同一套过滤。
 */
export const PUBLIC_JOB_SQL = `(
  (j.job_level = 'position' AND j.review_status IN ('verified', 'approved'))
  OR ((j.job_level IS NULL OR j.job_level <> 'position') AND j.review_status IN ('verified', 'approved', 'direction_only'))
)`;

export function isPublicJob(job: { job_level?: string | null; review_status?: string | null }): boolean {
  const level = job.job_level === "position" ? "position" : "direction";
  const status = job.review_status ?? "";
  if (level === "position") return status === "verified" || status === "approved";
  return status === "verified" || status === "approved" || status === "direction_only";
}

function parseJob(row: Record<string, unknown>): Job {
  const parse = (v: unknown): string[] => {
    if (typeof v !== "string" || !v) return [];
    try {
      const arr = JSON.parse(v);
      return Array.isArray(arr) ? arr.map(String) : [];
    } catch {
      return [];
    }
  };
  return {
    ...(row as unknown as Job),
    majors: parse(row.majors),
    related_majors: parse(row.related_majors),
    requirements: parse(row.requirements_json),
    materials: parse(row.materials_json),
    process: parse(row.process_json),
    job_level: row.job_level === "position" ? "position" : "direction",
    majors_unrestricted: Number(row.majors_unrestricted ?? 0) === 1,
  };
}

export function getStats(): Stats {
  const db = getDb();
  const c = db.prepare("SELECT COUNT(*) AS n FROM companies").get() as { n: number };
  const positions = db
    .prepare(
      `SELECT COUNT(*) AS n FROM jobs j
        WHERE j.job_level = 'position' AND j.review_status IN ('verified','approved')`,
    )
    .get() as { n: number };
  const directions = db
    .prepare(
      `SELECT COUNT(*) AS n FROM jobs j
        WHERE (j.job_level IS NULL OR j.job_level <> 'position')
          AND j.review_status IN ('verified','approved','direction_only')`,
    )
    .get() as { n: number };
  const pending = db
    .prepare(
      `SELECT COUNT(*) AS n FROM jobs j
        WHERE j.job_level = 'position' AND j.review_status NOT IN ('verified','approved')`,
    )
    .get() as { n: number };
  const campaigns = db.prepare("SELECT COUNT(*) AS n FROM campaigns").get() as { n: number };
  const s = db.prepare("SELECT COUNT(*) AS n FROM sources").get() as { n: number };
  const last = db
    .prepare("SELECT MAX(checked_date) AS d FROM companies")
    .get() as { d: string | null };
  return {
    companies: c.n,
    jobs: positions.n,
    directions: directions.n,
    pending: pending.n,
    campaigns: campaigns.n,
    sources: s.n,
    lastChecked: last.d,
  };
}

export function listCompanies(category?: string): Company[] {
  const db = getDb();
  if (category) {
    return db
      .prepare("SELECT * FROM companies WHERE category = ? ORDER BY priority, name")
      .all(category) as Company[];
  }
  return db
    .prepare("SELECT * FROM companies ORDER BY category, priority, name")
    .all() as Company[];
}

export function getCompany(id: string): Company | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM companies WHERE id = ?").get(id);
  return (row as Company) ?? null;
}

export function listSources(): Source[] {
  const db = getDb();
  return db.prepare("SELECT * FROM sources ORDER BY id").all() as Source[];
}

export function countByCategory(): Record<string, number> {
  const db = getDb();
  const rows = db
    .prepare("SELECT category, COUNT(*) AS n FROM companies GROUP BY category")
    .all() as Array<{ category: string; n: number }>;
  return Object.fromEntries(rows.map((r) => [r.category, r.n]));
}

export function listCampaigns(companyId?: string): Campaign[] {
  const db = getDb();
  const base = `SELECT c.*, co.name AS company_name FROM campaigns c
    JOIN companies co ON co.id = c.company_id`;
  const rows = companyId
    ? db.prepare(`${base} WHERE c.company_id = ? ORDER BY c.checked_at DESC`).all(companyId)
    : db.prepare(`${base} ORDER BY c.checked_at DESC`).all();
  return rows as Campaign[];
}

export function getCampaign(id: string): Campaign | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.*, co.name AS company_name FROM campaigns c
       JOIN companies co ON co.id = c.company_id WHERE c.id = ?`,
    )
    .get(id);
  return (row as Campaign) ?? null;
}

export function listJobs(filters: {
  majorCategory?: string;
  status?: string;
  companyId?: string;
} = {}): Job[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT j.*, co.id AS company_id, co.name AS company_name, c.title AS campaign_title
       FROM jobs j
       JOIN campaigns c ON c.id = j.campaign_id
       JOIN companies co ON co.id = c.company_id
       WHERE ${PUBLIC_JOB_SQL}
       ORDER BY co.category, co.name, j.job_family, j.title`,
    )
    .all() as Array<Record<string, unknown>>;
  let jobs = rows.map(parseJob);
  if (filters.majorCategory) {
    jobs = jobs.filter(
      (j) =>
        j.majors.includes(filters.majorCategory!) ||
        j.related_majors.includes(filters.majorCategory!),
    );
  }
  if (filters.status) jobs = jobs.filter((j) => j.status === filters.status);
  if (filters.companyId) jobs = jobs.filter((j) => j.company_id === filters.companyId);
  return jobs;
}

export function listRecentJobs(limit = 3): Job[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT j.*, co.id AS company_id, co.name AS company_name, c.title AS campaign_title
       FROM jobs j
       JOIN campaigns c ON c.id = j.campaign_id
       JOIN companies co ON co.id = c.company_id
       WHERE j.job_level = 'position' AND j.review_status IN ('verified','approved')
         AND ${PUBLIC_JOB_SQL}
       ORDER BY j.checked_at DESC, j.id DESC
       LIMIT ?`,
    )
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(parseJob);
}

export function getJob(id: string): Job | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT j.*, co.id AS company_id, co.name AS company_name, c.title AS campaign_title
       FROM jobs j
       JOIN campaigns c ON c.id = j.campaign_id
       JOIN companies co ON co.id = c.company_id
       WHERE j.id = ? AND ${PUBLIC_JOB_SQL}`,
    )
    .get(id);
  return row ? parseJob(row as Record<string, unknown>) : null;
}

export function getEvidence(jobId: string, campaignId: string): Evidence[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM evidence
       WHERE (job_id = ? OR (job_id IS NULL AND campaign_id = ?))
       ORDER BY checked_at DESC`,
    )
    .all(jobId, campaignId) as Evidence[];
}

export function listMajorCategories(): Array<{ name: string; count: number }> {
  const jobs = listJobs();
  const counts = new Map<string, number>();
  for (const j of jobs) {
    for (const m of new Set(j.majors)) counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
}
