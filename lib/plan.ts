import fs from "node:fs";
import path from "node:path";

export type Topic = {
  id: string;
  name: string;
  minutes: number;
  merge: string;
  prereq: string[];
};

export type StudyJob = {
  id: string;
  title: string;
  company_name: string;
  job_family: string | null;
};

export type PlanTask = {
  id: string;
  name: string;
  minutes: number;
  serves: string[];
  day: number;
  prereq: string[];
};

export type DayPlan = { day: number; date: string; tasks: PlanTask[]; total: number };

export type PlanResult = {
  days: DayPlan[];
  unscheduled: Array<{ name: string; minutes: number; reason: string }>;
  capacity: number;
  dailyMinutes: number;
  bufferMinutes: number;
  merged: Array<{ name: string; serves: string[] }>;
  totalMinutes: number;
};

type StudyData = {
  families: Record<string, Topic[]>;
  common: Topic[];
};

let cache: StudyData | null = null;

function data(): StudyData {
  if (!cache) {
    cache = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data", "study.seed.json"), "utf8"),
    ) as StudyData;
  }
  return cache;
}

function nextDates(count: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setDate(d.getDate() + 1);
  for (let i = 0; i < count; i++) {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    out.push(`${x.getMonth() + 1}月${x.getDate()}日`);
  }
  return out;
}

export function buildPlan(jobs: StudyJob[], dailyMinutes: number): PlanResult {
  const d = data();
  const merged = new Map<string, { topic: Topic; serves: Set<string> }>();

  const add = (t: Topic, jobTitle: string) => {
    const cur = merged.get(t.merge);
    if (cur) {
      cur.serves.add(jobTitle);
      return;
    }
    merged.set(t.merge, { topic: t, serves: new Set([jobTitle]) });
  };

  for (const j of jobs) {
    const fam = j.job_family ?? "";
    const label = `${j.company_name}｜${j.title}`;
    for (const t of d.families[fam] ?? []) add(t, label);
  }
  for (const t of d.common) add(t, "通用");

  const capacity = Math.floor(dailyMinutes * 0.8);
  const buffer = dailyMinutes - capacity;
  const DAYS = 7;
  const days: DayPlan[] = Array.from({ length: DAYS }, (_, i) => ({
    day: i + 1,
    date: nextDates(DAYS)[i],
    tasks: [],
    total: 0,
  }));

  const topics = Array.from(merged.values()).map((m) => ({
    ...m.topic,
    serves: Array.from(m.serves),
  }));

  // 先做拓扑排序：前置任务必须排在前面；有环则整组不排。
  const byMerge = new Map(topics.map((t) => [t.merge, t]));
  const indeg = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const t of topics) indeg.set(t.merge, 0);
  for (const t of topics) {
    for (const p of t.prereq) {
      if (!byMerge.has(p)) continue;
      indeg.set(t.merge, (indeg.get(t.merge) ?? 0) + 1);
      const arr = children.get(p) ?? [];
      arr.push(t.merge);
      children.set(p, arr);
    }
  }

  const queue = topics
    .filter((t) => (indeg.get(t.merge) ?? 0) === 0)
    .sort((a, b) => b.minutes - a.minutes);
  const ordered: typeof topics = [];
  while (queue.length) {
    const t = queue.shift()!;
    ordered.push(t);
    for (const c of children.get(t.merge) ?? []) {
      const left = (indeg.get(c) ?? 1) - 1;
      indeg.set(c, left);
      if (left === 0) {
        const node = byMerge.get(c);
        if (node) {
          queue.push(node);
          queue.sort((a, b) => b.minutes - a.minutes);
        }
      }
    }
  }

  const placed = new Map<string, number>();
  const unscheduled: PlanResult["unscheduled"] = [];

  const cyclic = topics.filter((t) => !ordered.includes(t));
  for (const t of cyclic) {
    unscheduled.push({
      name: t.name,
      minutes: t.minutes,
      reason: "前置关系存在环，无法确定先后顺序，已跳过",
    });
  }

  for (const t of ordered) {
    const missingPrereq = t.prereq.find((p) => byMerge.has(p) && !placed.has(p));
    if (missingPrereq) {
      unscheduled.push({
        name: t.name,
        minutes: t.minutes,
        reason: "前置任务未能排入 7 天计划，本任务顺延",
      });
      continue;
    }

    const prereqDays = t.prereq
      .map((p) => placed.get(p))
      .filter((x): x is number => typeof x === "number");
    const earliest = prereqDays.length ? Math.max(...prereqDays) + 1 : 1;

    if (earliest > DAYS) {
      unscheduled.push({
        name: t.name,
        minutes: t.minutes,
        reason: "前置任务占用到第 7 天，本任务没有可用的后续日期",
      });
      continue;
    }

    let remaining = t.minutes;
    let part = 0;
    let lastDay = earliest;

    while (remaining > 0) {
      const chunk = Math.min(remaining, capacity);
      let assigned = -1;
      for (let i = earliest - 1; i < DAYS; i++) {
        if (i + 1 < lastDay) continue;
        if (days[i].total + chunk <= capacity) {
          assigned = i;
          break;
        }
      }
      if (assigned === -1) break;

      days[assigned].tasks.push({
        id: part === 0 ? t.id : `${t.id}-p${part + 1}`,
        name: part === 0 ? t.name : `${t.name}（续）`,
        minutes: chunk,
        serves: t.serves,
        day: assigned + 1,
        prereq: t.prereq,
      });
      days[assigned].total += chunk;
      placed.set(t.merge, assigned + 1);
      lastDay = assigned + 1;
      remaining -= chunk;
      part += 1;
    }

    if (remaining > 0) {
      unscheduled.push({
        name: part > 0 ? `${t.name}（剩余部分）` : t.name,
        minutes: remaining,
        reason: `7 天每天有效 ${capacity} 分钟仍放不下，建议延长时间或减少目标岗位`,
      });
    }
  }

  return {
    days,
    unscheduled,
    capacity,
    dailyMinutes,
    bufferMinutes: buffer,
    merged: topics.map((t) => ({ name: t.name, serves: t.serves })),
    totalMinutes: days.reduce((s, x) => s + x.total, 0),
  };
}
