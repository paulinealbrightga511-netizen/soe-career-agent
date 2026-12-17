import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH =
  process.env.DATABASE_PATH ??
  (process.env.VERCEL ? "/tmp/guoqiu-app.db" : path.join(process.cwd(), "data", "app.db"));

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  region TEXT,
  ownership_source TEXT,
  ownership_verification TEXT,
  official_url TEXT,
  recruitment_url TEXT,
  recruitment_status TEXT NOT NULL DEFAULT '未核验',
  priority TEXT,
  checked_date TEXT,
  intro TEXT,
  status_evidence TEXT,
  status_source TEXT
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  note TEXT,
  access_mode TEXT,
  automatic_collection_enabled INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  title TEXT NOT NULL,
  graduation_year INTEGER,
  source_id TEXT,
  status TEXT NOT NULL DEFAULT '待核实',
  published_at TEXT,
  checked_at TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  title TEXT NOT NULL,
  employer_name TEXT NOT NULL,
  job_family TEXT,
  locations TEXT,
  graduation_years TEXT,
  education TEXT,
  majors TEXT,
  headcount TEXT,
  requirements_json TEXT,
  materials_json TEXT,
  process_json TEXT,
  application_url TEXT,
  deadline TEXT,
  deadline_precision TEXT CHECK(deadline_precision IN ('date','datetime','unknown')),
  status TEXT NOT NULL DEFAULT '待核实',
  review_status TEXT NOT NULL DEFAULT 'pending',
  summary TEXT,
  checked_at TEXT,
  eligibility_rules TEXT
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  job_id TEXT,
  company_id TEXT,
  field_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcement_versions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  version_label TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  extracted_json TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  note TEXT,
  UNIQUE(campaign_id, fingerprint)
);

CREATE TABLE IF NOT EXISTS change_events (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  old_version TEXT REFERENCES announcement_versions(id),
  new_version TEXT NOT NULL REFERENCES announcement_versions(id),
  field_diff_json TEXT NOT NULL,
  is_simulated INTEGER NOT NULL DEFAULT 0,
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  graduation_year INTEGER,
  degree TEXT,
  major TEXT,
  major_category TEXT,
  school TEXT,
  certificates_json TEXT,
  experiences_json TEXT,
  source TEXT,
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(session_id, job_id)
);

CREATE TABLE IF NOT EXISTS interview_sessions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  plan_json TEXT NOT NULL,
  transcript_json TEXT NOT NULL DEFAULT '[]',
  report_json TEXT,
  report_status TEXT NOT NULL DEFAULT 'none',
  report_error TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_spend (
  day TEXT PRIMARY KEY,
  cny REAL NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_jobs_campaign ON jobs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_evidence_job ON evidence(job_id);
CREATE INDEX IF NOT EXISTS idx_companies_category ON companies(category);
CREATE INDEX IF NOT EXISTS idx_campaigns_company ON campaigns(company_id);
`;

/** Columns added after the first schema draft: add them in place for existing DBs. */
const MIGRATIONS: Array<[table: string, column: string, ddl: string]> = [
  ["campaigns", "official_url", "TEXT"],
  ["campaigns", "source_url", "TEXT"],
  ["campaigns", "note", "TEXT"],
  ["jobs", "related_majors", "TEXT"],
  ["jobs", "major_note", "TEXT"],
  ["jobs", "job_level", "TEXT DEFAULT 'direction'"],
  ["jobs", "majors_unrestricted", "INTEGER NOT NULL DEFAULT 0"],
  ["jobs", "eligibility_rules", "TEXT"],
  ["evidence", "campaign_id", "TEXT"],
  ["profiles", "major_category", "TEXT"],
  ["companies", "status_evidence", "TEXT"],
  ["companies", "status_source", "TEXT"],
  ["interview_sessions", "revision", "INTEGER NOT NULL DEFAULT 0"],
  ["interview_sessions", "report_status", "TEXT NOT NULL DEFAULT 'none'"],
  ["interview_sessions", "report_error", "TEXT"],
  ["interview_requests", "status", "TEXT NOT NULL DEFAULT 'done'"],
  ["interview_requests", "response_json", "TEXT"],
  ["interview_requests", "request_hash", "TEXT"],
  ["interview_requests", "updated_at", "TEXT"],
  ["api_requests", "sid", "TEXT"],
];

type DbGlobal = typeof globalThis & { __guoqiuDb?: DatabaseSync };

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_spend (
      day TEXT PRIMARY KEY,
      cny REAL NOT NULL DEFAULT 0,
      calls INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS interview_requests (
      request_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'done',
      response_json TEXT,
      request_hash TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS rate_buckets (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      reset_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rate_reset ON rate_buckets(reset_at);
    CREATE TABLE IF NOT EXISTS api_requests (
      key TEXT PRIMARY KEY,
      route TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      body TEXT,
      sid TEXT,
      created_at INTEGER NOT NULL
    );
  `);
  for (const [table, column, ddl] of MIGRATIONS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
      name: string;
    }>;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_api_requests_sid ON api_requests(sid)");
}

function readJson<T>(name: string): T {
  return JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "data", name), "utf8"),
  ) as T;
}

function seedCompanies(db: DatabaseSync) {
  const companies = readJson<Array<Record<string, unknown>>>(
    "companies.seed.json",
  );
  const sources = readJson<Array<Record<string, unknown>>>("sources.seed.json");

  const insertCompany = db.prepare(`
    INSERT INTO companies (id, name, category, region, ownership_source, ownership_verification,
      official_url, recruitment_url, recruitment_status, priority, checked_date, intro,
      status_evidence, status_source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `);
  // 只回填尚未核验过的企业，避免启动时覆盖人工更正
  const updateVerified = db.prepare(`
    UPDATE companies
       SET recruitment_status = ?, recruitment_url = COALESCE(?, recruitment_url),
           checked_date = ?, status_evidence = ?, status_source = ?
     WHERE id = ? AND (status_evidence IS NULL OR status_evidence = '')
  `);
  const insertSource = db.prepare(`
    INSERT INTO sources (id, name, url, note, access_mode, automatic_collection_enabled, last_checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `);

  db.exec("BEGIN");
  try {
    for (const c of companies) {
      insertCompany.run(
        String(c.id),
        String(c.name),
        String(c.category),
        (c.region as string) ?? null,
        (c.ownership_source as string) ?? null,
        (c.ownership_verification as string) ?? null,
        (c.official_url as string) ?? null,
        (c.recruitment_url as string) ?? null,
        (c.recruitment_status as string) ?? "未核验",
        (c.priority as string) ?? null,
        (c.checked_date as string) ?? null,
        (c.intro as string) ?? null,
        (c.status_evidence as string) ?? null,
        (c.status_source as string) ?? null,
      );
      if (typeof c.status_evidence === "string" && c.status_evidence) {
        updateVerified.run(
          (c.recruitment_status as string) ?? "未核验",
          (c.recruitment_url as string) ?? null,
          (c.checked_date as string) ?? null,
          c.status_evidence,
          (c.status_source as string) ?? null,
          String(c.id),
        );
      }
    }
    for (const s of sources) {
      insertSource.run(
        String(s.id),
        String(s.name),
        String(s.url),
        (s.note as string) ?? null,
        (s.access_mode as string) ?? null,
        s.automatic_collection_enabled ? 1 : 0,
        (s.last_checked_at as string) ?? null,
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function seedJobs(db: DatabaseSync) {
  const data = readJson<{
    campaigns: Array<Record<string, any>>;
    jobs: Array<Record<string, any>>;
    evidence: Array<Record<string, any>>;
  }>("jobs.seed.json");

  const insertCampaign = db.prepare(`
    INSERT INTO campaigns (id, company_id, title, graduation_year, source_id, status,
      published_at, checked_at, official_url, source_url, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `);
  const insertJob = db.prepare(`
    INSERT INTO jobs (id, campaign_id, title, employer_name, job_family, locations,
      graduation_years, education, majors, related_majors, major_note, headcount,
      requirements_json, materials_json, process_json, application_url,
      deadline, deadline_precision, status, review_status, summary, checked_at, job_level,
      majors_unrestricted, eligibility_rules)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING
  `);
  const updateRules = db.prepare(`
    UPDATE jobs SET eligibility_rules = ?
     WHERE id = ? AND (eligibility_rules IS NULL OR eligibility_rules = '')
  `);
  const insertEvidence = db.prepare(`
    INSERT OR IGNORE INTO evidence (id, job_id, campaign_id, field_name, source_url, excerpt, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec("BEGIN");
  try {
    for (const c of data.campaigns) {
      insertCampaign.run(
        c.id,
        c.company_id,
        c.title,
        c.graduation_year ?? null,
        c.source_id ?? null,
        c.status ?? "待核实",
        c.published_at ?? null,
        c.checked_at ?? null,
        c.official_url ?? null,
        c.source_url ?? null,
        c.note ?? null,
      );
    }
    for (const j of data.jobs) {
      insertJob.run(
        j.id,
        j.campaign_id,
        j.title,
        j.employer_name,
        j.job_family ?? null,
        j.locations ?? null,
        j.graduation_years ?? null,
        j.education ?? null,
        JSON.stringify(j.majors ?? []),
        JSON.stringify(j.related_majors ?? []),
        j.major_note ?? null,
        j.headcount ?? null,
        JSON.stringify(j.requirements ?? []),
        JSON.stringify(j.materials ?? []),
        JSON.stringify(j.process ?? []),
        j.application_url ?? null,
        j.deadline ?? null,
        j.deadline_precision ?? "unknown",
        j.status ?? "待核实",
        j.review_status ?? "direction_only",
        j.summary ?? null,
        "2026-10-29",
        j.job_level ?? "direction",
        j.majors_unrestricted ? 1 : 0,
        j.eligibility_rules ? JSON.stringify(j.eligibility_rules) : null,
      );
      if (j.eligibility_rules) {
        updateRules.run(JSON.stringify(j.eligibility_rules), j.id);
      }
    }
    for (const e of data.evidence) {
      insertEvidence.run(
        e.id,
        e.job_id ?? null,
        e.campaign_id ?? null,
        e.field_name,
        e.source_url,
        e.excerpt,
        e.checked_at ?? "2026-10-29",
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function seedChanges(db: DatabaseSync) {
  const row = db.prepare("SELECT COUNT(*) AS n FROM change_events").get() as {
    n: number;
  };
  if (row.n > 0) return;

  const data = readJson<{
    versions: Array<Record<string, any>>;
    events: Array<Record<string, any>>;
  }>("changes.seed.json");

  const insertVersion = db.prepare(`
    INSERT INTO announcement_versions (id, campaign_id, version_label, fingerprint, extracted_json, captured_at, note)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertEvent = db.prepare(`
    INSERT INTO change_events (id, campaign_id, old_version, new_version, field_diff_json, is_simulated, reviewed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec("BEGIN");
  try {
    for (const v of data.versions) {
      insertVersion.run(
        v.id,
        v.campaign_id,
        v.version_label,
        v.fingerprint,
        JSON.stringify(v.extracted ?? {}),
        v.captured_at,
        v.note ?? null,
      );
    }
    for (const e of data.events) {
      insertEvent.run(
        e.id,
        e.campaign_id,
        e.old_version,
        e.new_version,
        JSON.stringify(e.diffs ?? []),
        e.is_simulated ? 1 : 0,
        e.reviewed ? 1 : 0,
        e.created_at,
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getDb(): DatabaseSync {
  const g = globalThis as DbGlobal & { __guoqiuSeeded?: boolean };
  if (!g.__guoqiuDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    db.exec(SCHEMA);
    g.__guoqiuDb = db;
  }
  if (!g.__guoqiuSeeded) {
    migrate(g.__guoqiuDb);
    seedCompanies(g.__guoqiuDb);
    seedJobs(g.__guoqiuDb);
    seedChanges(g.__guoqiuDb);
    g.__guoqiuSeeded = true;
  }
  return g.__guoqiuDb;
}
