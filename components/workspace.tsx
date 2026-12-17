"use client";

import { useEffect, useMemo, useState } from "react";
import { PROFILE_KEY, type StoredProfile } from "./profile-form";
import { rememberJob } from "./job-context";
import QuickProfile from "./quick-profile";

export type JobOption = {
  id: string;
  title: string;
  company_name: string;
  campaign_id?: string;
  locations: string | null;
  education: string | null;
  status: string;
  majors: string[];
  related_majors: string[];
  deadline: string | null;
  job_family?: string | null;
};

type Check = {
  id: string;
  label: string;
  requirement: string;
  status: "符合" | "不符合" | "待确认";
  reason: string;
};

type Result = {
  overall: "存在明确不符" | "仍待确认" | "已核对条件均符合";
  checks: Check[];
  summary: string;
  next_steps: string[];
  evidence: Array<{ id: string; field_name: string; excerpt: string; source_url: string }>;
  aiGenerated: boolean;
  warning?: string;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens?: number } | null;
  budget?: { spentCny: number; capCny: number };
};

const OVERALL_STYLE: Record<Result["overall"], { cls: string; hint: string }> = {
  "存在明确不符": { cls: "status-fail", hint: "不要在这条上继续投入时间" },
  "仍待确认": { cls: "status-unknown", hint: "需要补材料或查官网岗位页" },
  "已核对条件均符合": { cls: "status-pass", hint: "不等于企业资格审核通过" },
};

export const DEMO_PROFILE: StoredProfile = {
  graduationYear: 2027,
  degree: "本科",
  school: "示例大学",
  majorCategory: "计算机类",
  major: "软件工程",
  certificates: ["CET-6"],
  experiences: "示例：做过一个校园二手交易小程序，负责后端与数据库。",
};

function newSessionId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  // crypto.randomUUID 只在安全上下文（HTTPS / localhost）可用；
  // 部署在 http://IP 时必须回退，否则会直接抛异常。
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sessionId(): string {
  const key = "guoqiu.session.v1";
  let v = localStorage.getItem(key);
  if (!v) {
    v = newSessionId();
    localStorage.setItem(key, v);
  }
  return v;
}

export default function Workspace({
  jobs,
  demo = false,
  activeJobId,
  profileVersion = 0,
  contextVersion = 0,
  onJobChange,
}: {
  jobs: JobOption[];
  demo?: boolean;
  activeJobId?: string;
  profileVersion?: number;
  contextVersion?: number;
  onJobChange?: (id: string) => void;
}) {
  const fallback = jobs[0]?.id ?? "";
  const startId = activeJobId && jobs.some((j) => j.id === activeJobId) ? activeJobId : fallback;
  const [profile, setProfile] = useState<StoredProfile | null>(null);
  const [jobId, setJobId] = useState(startId);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [meta, setMeta] = useState<{ jobId: string; contextVersion: number; profileVersion: number } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [autoRan, setAutoRan] = useState(false);

  // F01：岗位由工作任务上下文驱动；切换后旧结果保留，但会被标为过期。
  useEffect(() => {
    if (activeJobId && jobs.some((j) => j.id === activeJobId)) setJobId(activeJobId);
  }, [activeJobId, jobs]);

  useEffect(() => {
    if (demo) {
      setProfile(DEMO_PROFILE);
      return;
    }
    const load = () => {
      try {
        const raw = localStorage.getItem(PROFILE_KEY);
        setProfile(raw ? (JSON.parse(raw) as StoredProfile) : null);
      } catch {
        setProfile(null);
      }
    };
    load();
    window.addEventListener("storage", load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener("storage", load);
      window.removeEventListener("focus", load);
    };
  }, [demo]);

  const grouped = useMemo(() => {
    const map = new Map<string, JobOption[]>();
    for (const j of jobs) {
      const arr = map.get(j.company_name) ?? [];
      arr.push(j);
      map.set(j.company_name, arr);
    }
    return Array.from(map.entries());
  }, [jobs]);

  const job = jobs.find((j) => j.id === jobId);
  const stale = Boolean(
    result && meta && (meta.jobId !== jobId || meta.contextVersion !== contextVersion),
  );

  async function run(who?: StoredProfile) {
    const p = who ?? profile;
    if (!p || !jobId) return;
    setLoading(true);
    setError("");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 50_000);
    try {
      const res = await fetch("/api/eligibility", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId, profile: p, sessionId: sessionId() }),
        signal: ctrl.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "核对失败，请稍后再试。");
        return;
      }
      setResult(data as Result);
      setMeta({ jobId, contextVersion, profileVersion });
    } catch (e) {
      setError(
        e instanceof DOMException && e.name === "AbortError"
          ? "请求超时了。模型响应较慢时会出现，点“重试”即可。"
          : "网络没有连上服务器，请检查网络后重试。",
      );
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  useEffect(() => {
    if (demo && profile && !autoRan) {
      setAutoRan(true);
      void run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, profile, autoRan]);

  if (!profile) {
    return (
      <div className="ws-grid">
        <div className="ws-main" style={{ gridColumn: "1 / -1" }}>
          <QuickProfile
            hint={`当前岗位「${job?.title ?? ""}」已保留。补齐画像后会自动核对，不需要重新选岗位。`}
            onSaved={(p) => {
              setProfile(p);
              void run(p);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="ws-grid">
      <aside className="ws-side">
        <div className="side-card">
          <div className="ws-label">第 1 步 · 选择岗位</div>
          <select
            className="select"
            value={jobId}
            onChange={(e) => {
              setJobId(e.target.value);
              rememberJob(e.target.value);
              onJobChange?.(e.target.value);
              setError("");
            }}
            aria-label="选择要核对的岗位"
          >
            {grouped.map(([company, list]) => (
              <optgroup key={company} label={company}>
                {list.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          {job && (
            <div className="ws-job-meta">
              <div>{job.company_name}</div>
              <div>
                {job.locations ?? "—"} · {job.education ?? "学历以公告为准"}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {(job.majors.length ? job.majors : job.related_majors).slice(0, 3).map((m) => (
                  <span className="badge" key={m}>
                    {m}
                  </span>
                ))}
              </div>
              <a className="section-link" href={`/jobs/${job.id}`} style={{ display: "inline-block", marginTop: 8 }}>
                查看岗位原文
              </a>
            </div>
          )}
        </div>

        <div className="side-card">
          <div className="ws-label">第 2 步 · 确认画像</div>
          <div className="ws-profile">
            <strong>{profile.graduationYear} 届</strong> · {profile.degree}
            {profile.graduationMonth ? ` · ${profile.graduationMonth} 月毕业` : ""}
            <br />
            {profile.majorCategory} / {profile.major}
            <br />
            证书：{profile.certificates.length ? profile.certificates.join("、") : "未填写"}
            {profile.employmentStatus && profile.employmentStatus !== "未知" ? (
              <>
                <br />
                就业状态：{profile.employmentStatus}
              </>
            ) : null}
          </div>
          <a className="section-link" href="/profile">
            修改画像
          </a>
        </div>

        <button className="btn btn-primary ws-run" onClick={() => run()} disabled={loading}>
          {loading ? <span className="spinner" /> : null}
          {loading ? " 正在核对" : "开始核对资格"}
        </button>
        <p className="note" style={{ margin: 0 }}>
          规则由程序计算，模型只负责解释。每条结论都能打开原文依据。
        </p>
      </aside>

      <section className="ws-main">
        {error && (
          <div className="toast toast-err" style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={{ flex: 1 }}>{error}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => run()} disabled={loading}>
              重试
            </button>
          </div>
        )}

        {!result && !error && (
          <div className="empty" style={{ padding: "56px 32px" }}>
            <p className="empty-title">左侧选岗位，点“开始核对资格”</p>
            <p className="empty-desc">
              系统会逐条检查届别、学历、专业与证书，输出「符合 / 不符合 / 待确认」，并附公告原文。
            </p>
          </div>
        )}

        {result && (
          <div>
            {stale && (
              <div className="toast toast-err" style={{ marginBottom: 14 }}>
                这份结果对应的是旧岗位或旧画像，已过期。请对当前岗位重新核对，不要把它当成当前结论。
              </div>
            )}
            <div className="result-hero">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <span className={`status-pill ${OVERALL_STYLE[result.overall].cls}`}>{result.overall}</span>
                <span style={{ display: "flex", gap: 8 }}>
                  {result.aiGenerated ? (
                    <span className="ai-badge">AI 生成 · 仅解释，不改判定</span>
                  ) : (
                    <span className="badge badge-amber">AI 解释暂不可用</span>
                  )}
                  {demo && <span className="badge badge-amber">示例画像 · 虚构</span>}
                </span>
              </div>
              <h3>{job?.title}</h3>
              <p>{result.summary}</p>
              <p className="note" style={{ marginTop: 8 }}>
                {OVERALL_STYLE[result.overall].hint} · 核对时间{" "}
                {new Date().toLocaleString("zh-CN", { hour12: false })}
              </p>
            </div>

            {result.warning && <div className="toast toast-info">{result.warning}</div>}

            <div className="side-card" style={{ marginBottom: 18 }}>
              <h3>逐条核对</h3>
              {result.checks.map((c) => (
                <div className="check-row" key={c.id}>
                  <div>
                    <div className="check-label">{c.label}</div>
                    <span
                      className={`status-pill ${
                        c.status === "符合"
                          ? "status-pass"
                          : c.status === "不符合"
                            ? "status-fail"
                            : "status-unknown"
                      }`}
                      style={{ marginTop: 8 }}
                    >
                      {c.status}
                    </span>
                  </div>
                  <div>
                    <div style={{ fontSize: 14, color: "var(--ink)" }}>{c.reason}</div>
                    <div className="check-req">公告要求：{c.requirement}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid-2">
              <div className="side-card">
                <h3>下一步</h3>
                <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 2, color: "var(--ink-soft)" }}>
                  {result.next_steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </div>
              <div className="side-card">
                <h3>原文依据</h3>
                {result.evidence.slice(0, 2).map((e) => (
                  <div key={e.id} style={{ marginBottom: 12 }}>
                    <div className="note">{e.field_name}</div>
                    <div style={{ fontSize: 12.5, color: "var(--ink-soft)", lineHeight: 1.8 }}>
                      {e.excerpt.slice(0, 140)}…
                    </div>
                    <a href={e.source_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "var(--navy)" }}>
                      来源 ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>

            <p className="note" style={{ marginTop: 14 }}>
              本次调用 {result.usage?.total_tokens ?? result.usage?.prompt_tokens ?? 0} tokens
              {result.budget ? ` · 今日 AI 预算已用 ¥${result.budget.spentCny} / ¥${result.budget.capCny}` : ""}
              。规则结论由程序计算，AI 只负责解释；最终资格以企业审核为准。
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
