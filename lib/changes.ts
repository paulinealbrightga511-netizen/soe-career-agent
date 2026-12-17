import { getDb } from "./db";
import type { Job } from "./queries";

export type FieldDiff = { field: string; before: string; after: string };

export type ChangeEvent = {
  id: string;
  campaign_id: string;
  old_version: string;
  new_version: string;
  created_at: string;
  is_simulated: number;
  reviewed: number;
  campaign_title?: string;
  company_name?: string;
  old_label?: string;
  new_label?: string;
  old_note?: string | null;
  new_note?: string | null;
  diffs?: FieldDiff[];
};

type VersionRow = {
  id: string;
  campaign_id: string;
  version_label: string;
  extracted_json: string;
  captured_at: string;
  note: string | null;
};

export function listChangeEvents(): ChangeEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT e.*, c.title AS campaign_title, co.name AS company_name,
              v1.version_label AS old_label, v2.version_label AS new_label,
              v1.note AS old_note, v2.note AS new_note
       FROM change_events e
       JOIN campaigns c ON c.id = e.campaign_id
       JOIN companies co ON co.id = c.company_id
       LEFT JOIN announcement_versions v1 ON v1.id = e.old_version
       JOIN announcement_versions v2 ON v2.id = e.new_version
       ORDER BY e.created_at DESC`,
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    let diffs: FieldDiff[] = [];
    try {
      diffs = JSON.parse(String(r.field_diff_json ?? "[]"));
    } catch {
      diffs = [];
    }
    return { ...(r as unknown as ChangeEvent), diffs };
  });
}

export function getChangeEvent(id: string): ChangeEvent | null {
  return listChangeEvents().find((e) => e.id === id) ?? null;
}

export function getVersion(id: string): VersionRow | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM announcement_versions WHERE id = ?")
    .get(id);
  return (row as VersionRow) ?? null;
}

export function snapshotOf(versionId: string): Record<string, unknown> {
  const v = getVersion(versionId);
  if (!v) return {};
  try {
    return JSON.parse(v.extracted_json);
  } catch {
    return {};
  }
}

/** Merge a version snapshot onto the base job so evaluate() can run on either version. */
export function jobFromSnapshot(base: Job, versionId: string): Job {
  const snap = snapshotOf(versionId);
  const merged = { ...base } as Job & Record<string, unknown>;
  for (const [k, v] of Object.entries(snap)) {
    if (k === "job_id") continue;
    if (k === "majors" && Array.isArray(v)) merged.majors = v.map(String);
    else if (k === "requirements" && Array.isArray(v)) merged.requirements = v.map(String);
    else merged[k] = v;
  }
  return merged;
}
