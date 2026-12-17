"use client";

import { useEffect, useMemo, useState } from "react";
import { DEMO_PROFILE } from "./workspace";
import { PROFILE_KEY, type StoredProfile } from "./profile-form";
import QuickProfile from "./quick-profile";

export type EventOption = {
  id: string;
  campaignId: string;
  title: string;
  company: string;
  createdAt: string;
  simulated: boolean;
  diffs: Array<{ field: string; before: string; after: string }>;
  oldLabel: string;
  newLabel: string;
};

type ImpactRow = {
  label: string;
  before: string;
  after: string;
  changed: boolean;
  afterReason: string;
};

type ImpactResult = {
  summary: string;
  action: string;
  rows: ImpactRow[];
  changed: ImpactRow[];
  aiGenerated: boolean;
  simulated: boolean;
  warning?: string;
  budget?: { spentCny: number; capCny: number };
};

export default function ChangePanel({
  events,
  demo = false,
  job = null,
}: {
  events: EventOption[];
  demo?: boolean;
  job?: { id: string; title: string; company_name: string; campaign_id: string } | null;
}) {
  // F01/B01：只看当前岗位所属批次的变化，找不到就如实说“暂无”，不借用其他岗位。
  const related = useMemo(
    () => (job && job.campaign_id ? events.filter((e) => e.campaignId === job.campaign_id) : events),
    [events, job],
  );
  const [profile, setProfile] = useState<StoredProfile | null>(null);
  const [eventId, setEventId] = useState(related[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImpactResult | null>(null);
  const [error, setError] = useState("");
  const [autoRan, setAutoRan] = useState(false);

  useEffect(() => {
    if (demo) {
      setProfile(DEMO_PROFILE);
      return;
    }
    const raw = localStorage.getItem(PROFILE_KEY);
    setProfile(raw ? (JSON.parse(raw) as StoredProfile) : null);
  }, [demo]);

  useEffect(() => {
    if (!related.some((e) => e.id === eventId)) {
      setEventId(related[0]?.id ?? "");
      setResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [related]);

  const event = related.find((e) => e.id === eventId);

  async function run(who?: StoredProfile) {
    const p = who ?? profile;
    if (!p || !eventId) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/change-impact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          eventId,
          profile: p,
          sessionId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "计算失败，请稍后重试。");
        return;
      }
      setResult(data as ImpactResult);
    } catch {
      setError("网络异常，请重试。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (demo && profile && !autoRan && related.length) {
      setAutoRan(true);
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, profile, autoRan]);

  if (!profile) {
    return (
      <QuickProfile
        hint="同一条公告变化，对不同届别、不同专业的人影响完全不同。补齐画像后会自动计算，不需要离开当前变更。"
        onSaved={(p) => {
          setProfile(p);
          void run(p);
        }}
      />
    );
  }

  return (
    <div>
      <div className="side-card" style={{ padding: 22, marginBottom: 20 }}>
        {job && (
          <div className="note" style={{ marginBottom: 12 }}>
            当前岗位：{job.company_name} · {job.title}
          </div>
        )}
        {job && related.length === 0 ? (
          <div className="empty" style={{ padding: "20px 8px" }}>
            <p className="empty-title">当前岗位所属批次暂无变化记录</p>
            <p className="empty-desc">
              不会用其他岗位的公告变化代替。可以去岗位详情核对原文，或换一个有变化记录的岗位。
            </p>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "1 1 420px", margin: 0 }}>
              <label htmlFor="event">选择一条变更</label>
              <select
                id="event"
                className="select"
                value={eventId}
                onChange={(e) => {
                  setEventId(e.target.value);
                  setResult(null);
                }}
              >
                {related.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.company} · {e.title} · {e.createdAt}
                    {e.simulated ? "（模拟）" : ""}
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" onClick={() => run()} disabled={loading} style={{ minWidth: 160 }}>
              {loading ? <span className="spinner" /> : null}
              {loading ? " 计算中" : "计算对我的影响"}
            </button>
          </div>
        )}
        <div className="note" style={{ marginTop: 12 }}>
          当前画像：{profile.graduationYear} 届 · {profile.degree} · {profile.majorCategory} / {profile.major}
          {" · "}
          <a href="/profile" style={{ color: "var(--navy)" }}>
            修改
          </a>
        </div>
      </div>

      {event && !result && (
        <div className="side-card" style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <h3 style={{ margin: 0 }}>{event.title}</h3>
            {event.simulated && <span className="badge badge-red">模拟数据</span>}
          </div>
          <div className="note" style={{ marginTop: 8 }}>
            {event.company} · {event.oldLabel} → {event.newLabel}
          </div>
          <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
            {event.diffs.map((d) => (
              <div key={d.field} style={{ fontSize: 13.5, color: "var(--ink-soft)" }}>
                <strong style={{ color: "var(--ink)" }}>{d.field}</strong>：{d.before}{" "}
                <span style={{ color: "var(--gold)" }}>→</span> {d.after}
              </div>
            ))}
          </div>
        </div>
      )}

      {error && <div className="toast toast-err">{error}</div>}

      {result && (
        <div>
          <div className="result-hero">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {result.simulated && <span className="badge badge-red">模拟数据 · 非真实公告</span>}
              {result.aiGenerated ? (
                <span className="ai-badge">AI 生成 · 仅解释</span>
              ) : (
                <span className="badge badge-amber">AI 解释暂不可用</span>
              )}
            </div>
            <h3>对你意味着什么</h3>
            <p>{result.summary}</p>
            <p className="note" style={{ marginTop: 10 }}>
              下一步：{result.action}
            </p>
            {result.warning && <p className="note">{result.warning}</p>}
          </div>

          <div className="side-card">
            <h3>判定变化</h3>
            <div style={{ display: "grid", gap: 10 }}>
              {result.rows.map((r) => (
                <div
                  key={r.label}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "110px 1fr",
                    gap: 12,
                    padding: "12px 0",
                    borderBottom: "1px dashed var(--line-soft)",
                    alignItems: "start",
                  }}
                >
                  <div className="check-label">{r.label}</div>
                  <div>
                    <span
                      className={`status-pill ${
                        r.before === "符合"
                          ? "status-pass"
                          : r.before === "不符合"
                            ? "status-fail"
                            : "status-unknown"
                      }`}
                    >
                      {r.before}
                    </span>
                    <span style={{ margin: "0 8px", color: "var(--gold)" }}>→</span>
                    <span
                      className={`status-pill ${
                        r.after === "符合"
                          ? "status-pass"
                          : r.after === "不符合"
                            ? "status-fail"
                            : "status-unknown"
                      }`}
                    >
                      {r.after}
                    </span>
                    {r.changed && (
                      <span className="badge badge-red" style={{ marginLeft: 8 }}>
                        已改变
                      </span>
                    )}
                    <div className="check-req" style={{ marginTop: 6 }}>
                      {r.afterReason}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="note" style={{ marginTop: 14 }}>
            {result.budget
              ? `今日 AI 预算已用 ¥${result.budget.spentCny} / ¥${result.budget.capCny}。`
              : ""}
            模拟变更只用于演示系统如何处理公告变化，不代表任何企业的真实招聘动态。
          </p>
        </div>
      )}
    </div>
  );
}
