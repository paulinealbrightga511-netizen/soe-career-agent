"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Job = { id: string; title: string; company_name: string; job_family: string | null };

type Task = { id: string; name: string; minutes: number; serves: string[]; day: number; prereq: string[] };
type Day = { day: number; date: string; tasks: Task[]; total: number };
export type Plan = {
  days: Day[];
  unscheduled: Array<{ name: string; minutes: number; reason: string }>;
  capacity: number;
  dailyMinutes: number;
  bufferMinutes: number;
  merged: Array<{ name: string; serves: string[] }>;
  totalMinutes: number;
  summary: string;
  aiGenerated: boolean;
  warning?: string;
};

function flatten(plan: Plan): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of plan.days) for (const t of d.tasks) m.set(t.id, d.day);
  return m;
}

const PLAN_KEY = "guoqiu.plan.v1";

function when(iso: string) {
  try {
    return new Date(iso).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
  } catch {
    return "";
  }
}

export default function PlanBoard({
  jobs,
  demo = false,
  initialPlan = null,
  initialJobId,
  activeJobId,
  selectedJobIds = [],
  onSelectedChange,
  contextVersion = 0,
}: {
  jobs: Job[];
  demo?: boolean;
  initialPlan?: Plan | null;
  initialJobId?: string;
  activeJobId?: string;
  selectedJobIds?: string[];
  onSelectedChange?: (ids: string[]) => void;
  contextVersion?: number;
}) {
  const preset =
    selectedJobIds.length
      ? selectedJobIds.filter((id) => jobs.some((j) => j.id === id)).slice(0, 3)
      : initialJobId && jobs.some((j) => j.id === initialJobId)
        ? [initialJobId]
        : activeJobId && jobs.some((j) => j.id === activeJobId)
          ? [activeJobId]
          : jobs.slice(0, 2).map((j) => j.id);
  const [selected, setSelected] = useState<string[]>(preset);
  const [minutes, setMinutes] = useState(initialPlan?.dailyMinutes ?? 120);
  const [plan, setPlan] = useState<Plan | null>(initialPlan);
  const [planJobIds, setPlanJobIds] = useState<string[]>(initialPlan ? preset : []);
  const [planContextVersion, setPlanContextVersion] = useState(initialPlan ? contextVersion : -1);
  const [prev, setPrev] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [restoredAt, setRestoredAt] = useState("");

  // F01：计划选中的岗位集合由任务上下文驱动，组件不再各自静默覆盖。
  useEffect(() => {
    const ids = (selectedJobIds.length ? selectedJobIds : activeJobId ? [activeJobId] : []).filter((id) =>
      jobs.some((j) => j.id === id),
    );
    if (ids.length) setSelected(ids.slice(0, 3));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJobIds, activeJobId, jobs]);

  useEffect(() => {
    if (initialPlan || demo) return;
    try {
      const raw = localStorage.getItem(PLAN_KEY);
      if (!raw) return;
      const stored = JSON.parse(raw) as {
        plan?: Plan;
        at?: string;
        jobIds?: string[];
        minutes?: number;
        contextVersion?: number;
      };
      if (!stored.plan || !Array.isArray(stored.plan.days)) return;
      setPlan(stored.plan);
      setPlanJobIds((stored.jobIds ?? []).filter((id) => jobs.some((j) => j.id === id)).slice(0, 3));
      setPlanContextVersion(typeof stored.contextVersion === "number" ? stored.contextVersion : -1);
      if (typeof stored.minutes === "number") setMinutes(stored.minutes);
      setRestoredAt(stored.at ?? "");
      setSaved(`已恢复本机保存的计划${stored.at ? `（${when(stored.at)}）` : ""}`);
    } catch {
      /* 存储不可用或内容损坏时忽略 */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const diff = useMemo(() => {
    if (!plan || !prev) return null;
    const a = flatten(prev);
    const b = flatten(plan);
    const added = [...b.keys()].filter((k) => !a.has(k));
    const removed = [...a.keys()].filter((k) => !b.has(k));
    const moved = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k));
    if (!added.length && !removed.length && !moved.length) return null;
    return { added, removed, moved };
  }, [plan, prev]);

  function toggle(id: string) {
    const next = selected.includes(id)
      ? selected.filter((x) => x !== id)
      : selected.length >= 3
        ? selected
        : [...selected, id];
    setSelected(next);
    onSelectedChange?.(next);
  }

  async function generate() {
    if (!selected.length) {
      setError("至少选择一个岗位。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jobIds: selected,
          dailyMinutes: minutes,
          sessionId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "生成失败");
        return;
      }
      setPrev(plan);
      setPlan(data as Plan);
      setPlanJobIds(selected);
      setPlanContextVersion(contextVersion);
      setSaved("");
    } catch {
      setError("网络异常，请重试。");
    } finally {
      setLoading(false);
    }
  }

  function save() {
    if (!plan) return;
    const at = new Date().toISOString();
    try {
      localStorage.setItem(
        PLAN_KEY,
        JSON.stringify({ plan, at, jobIds: selected, minutes, contextVersion: planContextVersion }),
      );
      setRestoredAt(at);
      setSaved("已保存到本机浏览器，刷新或下次打开会自动恢复。");
    } catch {
      setSaved("");
      setError("浏览器存储不可用，本次计划未能保存；请先导出或关闭无痕模式。");
    }
  }

  function clearSaved() {
    try {
      localStorage.removeItem(PLAN_KEY);
    } catch {
      /* ignore */
    }
    setPlan(null);
    setPrev(null);
    setPlanJobIds([]);
    setPlanContextVersion(-1);
    setRestoredAt("");
    setSaved("已删除本机保存的计划。");
  }

  const autoRef = useRef(Boolean(initialPlan));
  useEffect(() => {
    if (demo && !autoRef.current) {
      autoRef.current = true;
      void generate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  const planStale = Boolean(
    plan &&
      planJobIds.length > 0 &&
      [...planJobIds].sort().join("|") !== [...selected].sort().join("|"),
  );

  return (
    <div>
      {planStale && (
        <div className="toast toast-err" style={{ marginBottom: 14 }}>
          这份计划是基于旧岗位集合生成的，已过期。请重新生成，不要直接按它执行。
        </div>
      )}
      {activeJobId && !selected.includes(activeJobId) && (
        <div className="toast toast-info" style={{ marginBottom: 14 }}>
          当前岗位不在备考计划里。
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: 10 }} onClick={() => toggle(activeJobId)}>
            加入计划
          </button>
        </div>
      )}
      <div className="side-card" style={{ padding: 22, marginBottom: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>选择目标岗位（最多 3 个）</h3>
          <span className="note">已选 {selected.length} / 3</span>
        </div>
        <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
          {jobs.map((j) => (
            <label key={j.id} className="checkline" style={{ alignItems: "flex-start" }}>
              <input
                type="checkbox"
                checked={selected.includes(j.id)}
                onChange={() => toggle(j.id)}
                style={{ marginTop: 5 }}
              />
              <span>
                {j.company_name} · {j.title}
                <span className="badge" style={{ marginLeft: 8 }}>
                  {j.job_family ?? "未分类"}
                </span>
              </span>
            </label>
          ))}
        </div>

        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", marginTop: 18, flexWrap: "wrap" }}>
          <div className="field" style={{ margin: 0, width: 170 }}>
            <label htmlFor="minutes">每天可用时间（分钟）</label>
            <input
              id="minutes"
              className="input"
              type="number"
              min={30}
              max={600}
              step={10}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
          </div>
          {[60, 90, 120, 180].map((m) => (
            <button
              key={m}
              className="btn btn-ghost btn-sm"
              onClick={() => setMinutes(m)}
              type="button"
            >
              {m} 分钟
            </button>
          ))}
          <button className="btn btn-primary" onClick={generate} disabled={loading}>
            {loading ? "排程中…" : plan ? "按新时间重排" : "生成 7 天计划"}
          </button>
        </div>
        <p className="note" style={{ marginTop: 10 }}>
          程序按每日容量排程并预留 20% 机动时间；模型只解释取舍，不改任务。知识点来自岗位类别整理，不是企业官方考试大纲。
        </p>
      </div>

      {error && <div className="toast toast-err">{error}</div>}

      {diff && (
        <div className="toast toast-info">
          计划已变化：
          {diff.moved.length ? ` 移动 ${diff.moved.length} 项` : ""}
          {diff.added.length ? ` · 新增 ${diff.added.length} 项` : ""}
          {diff.removed.length ? ` · 移出 ${diff.removed.length} 项` : ""}
          。确认后再保存。
        </div>
      )}

      {plan && (
        <div>
          <div className="result-hero">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {plan.aiGenerated ? (
                <span className="ai-badge">AI 生成解释 · 排程由程序计算</span>
              ) : (
                <span className="badge badge-amber">AI 解释暂不可用</span>
              )}
              <span className="badge">
                每日 {plan.dailyMinutes} 分钟 · 有效 {plan.capacity} 分钟
              </span>
            </div>
            <h3>7 天联合备考计划</h3>
            <p>{plan.summary}</p>
          </div>

          {plan.unscheduled.length > 0 && (
            <div className="toast toast-err">
              有 {plan.unscheduled.length} 项没排进去：
              {plan.unscheduled.map((u) => `${u.name}（${u.minutes} 分钟）`).join("、")}。
              原因：{plan.unscheduled[0].reason}
            </div>
          )}

          <div style={{ display: "grid", gap: 14 }}>
            {plan.days.map((d) => (
              <div className="side-card" key={d.day} style={{ padding: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <strong style={{ fontFamily: "var(--serif)" }}>
                    第 {d.day} 天 · {d.date}
                  </strong>
                  <span className="note">
                    {d.total} 分钟
                    {d.total > plan.capacity ? "（超出容量）" : ""}
                  </span>
                </div>
                {d.tasks.length ? (
                  <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                    {d.tasks.map((t) => (
                      <div
                        key={t.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 10,
                          alignItems: "baseline",
                          padding: "8px 0",
                          borderBottom: "1px dashed var(--line-soft)",
                        }}
                      >
                        <div>
                          <span style={{ fontSize: 14 }}>{t.name}</span>
                          <div className="note">
                            服务：{t.serves.join("、")}
                            {t.prereq.length ? ` · 前置：${t.prereq.join("、")}` : ""}
                          </div>
                        </div>
                        <span className="badge">{t.minutes} 分钟</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="note" style={{ marginTop: 8 }}>
                    机动 / 休息
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="side-card">
              <h3>合并了什么</h3>
              {plan.merged.filter((m) => m.serves.length > 1).length ? (
                plan.merged
                  .filter((m) => m.serves.length > 1)
                  .map((m) => (
                    <div key={m.name} className="note" style={{ marginBottom: 6 }}>
                      {m.name}：{m.serves.join("、")} 共用
                    </div>
                  ))
              ) : (
                <p className="note">本次没有跨岗位重复内容，未做合并。</p>
              )}
            </div>
            <div className="side-card">
              <h3>保存</h3>
              <p className="note">
                保存后可在本机浏览器找回；修改每日时间会重新排程并提示差异。
                {restoredAt ? ` 上次保存：${when(restoredAt)}。` : ""}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button className="btn btn-primary" onClick={save}>
                  确认并保存计划
                </button>
                <button className="btn btn-ghost btn-sm" onClick={clearSaved}>
                  删除本机计划
                </button>
              </div>
              {saved && <p className="note" style={{ marginTop: 8 }}>{saved}</p>}
            </div>
          </div>

          <p className="note" style={{ marginTop: 14 }}>
            总计 {plan.totalMinutes} 分钟，预留机动 {plan.bufferMinutes} 分钟/天。预计时长为可编辑估计，不代表学习效果。
          </p>
        </div>
      )}
    </div>
  );
}
