"use client";

import { useEffect, useRef, useState } from "react";
import { DEMO_PROFILE } from "./workspace";
import { PROFILE_KEY, type StoredProfile } from "./profile-form";
import { writeTaskState } from "./task-store";
import QuickProfile from "./quick-profile";

type JobOption = { id: string; title: string; company_name: string };

type Msg = { role: "interviewer" | "candidate"; text: string };

type ReportItem = {
  qid: string;
  question: string;
  verdict: "证据充分" | "部分充分" | "需补充";
  quote: string;
  comment: string;
};

type Report = {
  overall: string;
  items: ReportItem[];
  strengths: string[];
  improvements: string[];
  gaps: string[];
  retry: string;
};

type StateData = {
  sessionId: string;
  jobId: string;
  jobTitle?: string | null;
  jobCompany?: string | null;
  status: "active" | "finished";
  total: number;
  index: number;
  revision: number;
  currentQuestionId: string | null;
  answered: number;
  messages: Msg[];
  report: Report | null;
  reportStatus?: "none" | "pending" | "ready" | "failed";
  updatedAt?: string;
};

type Stored = { sessionId?: string; jobId?: string; updatedAt?: string };

const STORE_KEY = "guoqiu.interview.v1";

const DEMO_ANSWERS = [
  "我在校园二手交易小程序项目里负责后端，用 Node.js 和 SQLite，做了商品发布、搜索和站内消息三个模块，上线后累计 1200 多个注册用户。",
  "最难的是消息模块的并发写入。早期用轮询，延迟高、数据库压力大；后来改成 WebSocket，并把未读数放进缓存，消息延迟从 3 秒降到 1 秒以内。",
  "如果需求临时变更，我会先确认变更影响的范围和截止时间，把必须砍的功能列出来，同步给组长和对接人，再按优先级重排。",
];

function verdictClass(v: string) {
  if (v === "证据充分") return "status-pass";
  if (v === "部分充分") return "status-unknown";
  return "status-fail";
}

function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function InterviewRoom({
  jobs,
  demo = false,
  initialJobId,
  onJobChange,
}: {
  jobs: JobOption[];
  demo?: boolean;
  initialJobId?: string;
  onJobChange?: (id: string) => void;
}) {
  const fallback = jobs[0]?.id ?? "";
  const startId = initialJobId && jobs.some((j) => j.id === initialJobId) ? initialJobId : fallback;
  const [profile, setProfile] = useState<StoredProfile | null>(null);
  const [jobId, setJobId] = useState(startId);
  const [stage, setStage] = useState<"idle" | "active" | "done">("idle");
  const [sessionId, setSessionId] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [revision, setRevision] = useState(0);
  const [questionId, setQuestionId] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [reportFailed, setReportFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const [restoring, setRestoring] = useState(!demo);
  const [restored, setRestored] = useState(false);
  const [restoreIssue, setRestoreIssue] = useState("");
  const [restoreNonce, setRestoreNonce] = useState(0);
  const [conflict, setConflict] = useState<{ data: StateData; saved: Stored } | null>(null);
  const autoCount = useRef(0);
  const draftIdRef = useRef("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (demo) {
      setProfile(DEMO_PROFILE);
      return;
    }
    const raw = localStorage.getItem(PROFILE_KEY);
    setProfile(raw ? (JSON.parse(raw) as StoredProfile) : null);
  }, [demo]);

  function applyRestore(data: StateData) {
    setSessionId(data.sessionId);
    setJobId(data.jobId);
    setTotal(data.total);
    setIndex(data.index);
    setAnswered(data.answered ?? 0);
    setRevision(data.revision ?? 0);
    setQuestionId(data.currentQuestionId ?? "");
    setMessages(Array.isArray(data.messages) ? data.messages : []);
    if (data.status === "finished" && data.report) {
      setReport(data.report);
      setStage("done");
    } else {
      setStage("active");
      if (data.reportStatus === "failed") {
        setError("上次评估生成失败，回答都还在；可以点“重试生成评估”重新生成。");
      }
    }
    setRestored(true);
    setConflict(null);
    setRestoreIssue("");
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({ sessionId: data.sessionId, jobId: data.jobId, updatedAt: data.updatedAt }),
      );
    } catch {
      /* 存储不可用不阻塞面试 */
    }
    // C02：恢复旧岗位后，父工作台顶部、URL 与内部工具必须指向同一岗位。
    writeTaskState({ task: "C", jobId: data.jobId });
    onJobChange?.(data.jobId);
  }

  useEffect(() => {
    if (demo) {
      setRestoring(false);
      return;
    }
    let alive = true;
    (async () => {
      let saved: Stored | null = null;
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (!raw) {
          if (alive) setRestoring(false);
          return;
        }
        saved = JSON.parse(raw) as Stored;
      } catch {
        localStorage.removeItem(STORE_KEY);
        if (alive) setRestoring(false);
        return;
      }
      if (!saved?.sessionId) {
        if (alive) setRestoring(false);
        return;
      }

      let res: Response;
      try {
        res = await fetch(`/api/interview/state?id=${encodeURIComponent(saved.sessionId)}`, {
          cache: "no-store",
        });
      } catch {
        if (alive) {
          setRestoreIssue("上次的面试记录暂时读不到（网络问题）。记录还在本机，不会自动删除。");
          setRestoring(false);
        }
        return;
      }
      if (!alive) return;

      // 404 才是“记录确实不存在”，临时网络/服务错误不能当成记录丢失。
      if (res.status === 404) {
        localStorage.removeItem(STORE_KEY);
        setRestoring(false);
        return;
      }
      if (!res.ok) {
        setRestoreIssue("上次的面试记录暂时读不到（服务繁忙），记录还在本机，可以稍后重试。");
        setRestoring(false);
        return;
      }
      const data = (await res.json()) as StateData;
      if (!alive) return;
      setRestoring(false);

      if (data.jobId !== startId) {
        // C02：岗位不同必须让用户显式选择，不能无提示覆盖当前岗位。
        setConflict({ data, saved });
        return;
      }
      applyRestore(data);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, startId, restoreNonce]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  async function start() {
    if (!profile) return;
    setStarting(true);
    setError("");
    try {
      // S03：先拿到服务端签名会话，再做会创建面试记录的 start；
      // 响应丢失后重试会命中同一 sid 的幂等缓存，不会多建一场。
      await fetch("/api/session", { cache: "no-store" }).catch(() => undefined);
      const res = await fetch("/api/interview/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jobId,
          profile,
          sessionId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "开始失败");
        return;
      }
      setSessionId(data.sessionId);
      setTotal(data.total);
      setIndex(data.index);
      setRevision(data.revision ?? 0);
      setQuestionId(data.questionId ?? "");
      setMessages([{ role: "interviewer", text: data.question }]);
      setStage("active");
      setRestored(false);
      draftIdRef.current = "";
      setDraft("");
      try {
        localStorage.setItem(
          STORE_KEY,
          JSON.stringify({ sessionId: data.sessionId, jobId, updatedAt: new Date().toISOString() }),
        );
      } catch {
        /* 存储不可用不阻塞面试 */
      }
    } catch {
      setError("网络异常，请重试。");
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => {
    if (demo && profile && stage === "idle" && !starting && jobs.length) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, profile, stage, starting]);

  async function send(text: string) {
    const answer = text.trim();
    if (!answer || loading || stage !== "active") return;

    // C01：同一段草稿沿用同一个 requestId；成功后才会重置。
    if (!draftIdRef.current) draftIdRef.current = newRequestId();

    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/interview/answer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId,
          answer,
          clientId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
          requestId: draftIdRef.current,
          expectedQuestionId: questionId || undefined,
          expectedRevision: revision,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "stale") {
          setError(`${data.error ?? "这道题已经翻页。"}（可点“刷新进度”重新同步）`);
        } else if (data.code === "pending") {
          setError("这条回答还在处理中。稍等几秒再点一次发送即可，不会重复记录。");
        } else {
          setError(data.error ?? "发送失败，回答还在输入框里，可以重试。");
        }
        return;
      }

      setMessages((m) => [...m, { role: "candidate", text: answer }]);
      setDraft("");
      draftIdRef.current = "";
      setAnswered(data.answered ?? answered + 1);
      if (typeof data.revision === "number") setRevision(data.revision);

      if (data.type === "done") {
        setMessages((m) => [
          ...m,
          { role: "interviewer", text: "本场题目已经问完。点击“结束并生成评估”查看反馈。" },
        ]);
        setIndex(data.total);
        setQuestionId("");
        return;
      }
      setMessages((m) => [...m, { role: "interviewer", text: data.question }]);
      setIndex(data.index);
      setQuestionId(data.questionId ?? "");
    } catch {
      setError("网络异常，回答还在输入框里，可以重试。");
    } finally {
      setLoading(false);
    }
  }

  async function refreshState() {
    if (!sessionId) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/interview/state?id=${encodeURIComponent(sessionId)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setError("进度刷新失败，请稍后再试。");
        return;
      }
      const data = (await res.json()) as StateData;
      applyRestore(data);
      setRestored(false);
    } catch {
      setError("网络异常，进度没有刷新成功。");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!demo || stage !== "active" || loading || starting) return;
    if (autoCount.current >= 1) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "interviewer") return;
    const t = setTimeout(() => {
      const next = DEMO_ANSWERS[autoCount.current];
      autoCount.current += 1;
      void send(next);
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, stage, loading, starting, messages]);

  async function finish() {
    if (answered < 3) {
      setError("至少回答 3 题再结束。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/interview/finish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId,
          clientId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.reportStatus === "failed") setReportFailed(true);
        setError(
          data.reportStatus === "failed"
            ? "报告生成失败，回答和记录都保留着；点“重试生成评估”再试一次。"
            : (data.error ?? "生成评估失败，回答没有丢，可以重试。"),
        );
        return;
      }
      setReportFailed(false);
      setReport(data.report);
      setStage("done");
    } catch {
      setError("网络异常，回答没有丢，可以重试生成评估。");
    } finally {
      setLoading(false);
    }
  }

  async function deleteRecords() {
    if (!window.confirm("确定删除当前会话的所有面试记录吗？删除后无法恢复。")) return;
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/privacy/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "删除失败，请稍后再试。");
        return;
      }
      try {
        localStorage.removeItem(STORE_KEY);
      } catch {
        /* ignore */
      }
      setReport(null);
      setReportFailed(false);
      setStage("idle");
      setMessages([]);
      setSessionId("");
      setAnswered(0);
      setRevision(0);
      setQuestionId("");
      setIndex(0);
      setTotal(0);
      setDraft("");
      setRestored(false);
      setConflict(null);
      setNotice(
        `已删除 ${data.deleted?.sessions ?? 0} 场面试记录、${data.deleted?.caches ?? 0} 条结果缓存。`,
      );
    } catch {
      setError("网络异常，删除没有完成，记录仍在。");
    } finally {
      setDeleting(false);
    }
  }

  function resumeOld() {
    if (!conflict) return;
    applyRestore(conflict.data);
  }

  function startCurrent() {
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
    setConflict(null);
    setRestoreIssue("");
    setStage("idle");
    setMessages([]);
    setReport(null);
    setRestored(false);
  }

  if (restoring) {
    return (
      <div className="side-card" style={{ padding: 20 }}>
        <p className="note" style={{ margin: 0 }}>
          正在恢复上次的面试记录…
        </p>
      </div>
    );
  }

  if (conflict) {
    const currentTitle = jobs.find((j) => j.id === startId)?.title ?? "当前岗位";
    return (
      <div className="side-card" style={{ padding: 26 }}>
        <h3>发现另一个岗位的未完成面试</h3>
        <p className="note">
          旧记录：{conflict.data.jobCompany ? `${conflict.data.jobCompany} · ` : ""}
          {conflict.data.jobTitle ?? conflict.data.jobId} · 已答 {conflict.data.answered} 题
          {conflict.data.updatedAt
            ? ` · 更新于 ${new Date(conflict.data.updatedAt).toLocaleString("zh-CN", { hour12: false })}`
            : ""}
        </p>
        <p className="note">当前岗位：{currentTitle}</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
          <button className="btn btn-primary" onClick={resumeOld}>
            继续旧岗位面试
          </button>
          <button className="btn btn-ghost" onClick={startCurrent}>
            开始当前岗位面试
          </button>
        </div>
        <p className="note" style={{ marginTop: 12 }}>
          不会自动覆盖任何一边：选择“继续”会把顶部岗位、URL 和练习记录一起切到旧岗位。
        </p>
      </div>
    );
  }

  if (!profile && stage === "idle") {
    return (
      <QuickProfile
        hint={`当前岗位「${jobs.find((j) => j.id === jobId)?.title ?? ""}」已保留。补齐画像后即可开始，不会跳走。`}
        onSaved={(p) => setProfile(p)}
      />
    );
  }

  if (stage === "idle") {
    return (
      <div className="side-card" style={{ padding: 26 }}>
        <h3>选择要练的岗位</h3>
        {notice && (
          <div className="toast toast-info" style={{ marginTop: 12 }}>
            {notice}
          </div>
        )}
        {restoreIssue && (
          <div className="toast toast-info" style={{ marginTop: 12 }}>
            <span>{restoreIssue}</span>
            <button
              className="btn btn-ghost btn-sm"
              style={{ marginLeft: 10 }}
              onClick={() => {
                setRestoreIssue("");
                setRestoring(true);
                setRestoreNonce((n) => n + 1);
              }}
            >
              重新读取
            </button>
          </div>
        )}
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="job">目标岗位</label>
          <select
            id="job"
            className="select"
            value={jobId}
            onChange={(e) => {
              setJobId(e.target.value);
              onJobChange?.(e.target.value);
            }}
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.company_name} · {j.title}
              </option>
            ))}
          </select>
        </div>
        <p className="note">
          每次 5–7 题，同一题最多追问两次。题目由 AI 生成，不是企业真题；不会问婚育、健康等隐私问题。
        </p>
        <button className="btn btn-primary" onClick={start} disabled={starting} style={{ marginTop: 12 }}>
          {starting ? "出题中…" : "开始模拟面试"}
        </button>
        {error && <div className="toast toast-err" style={{ marginTop: 12 }}>{error}</div>}
      </div>
    );
  }

  if (stage === "done" && report) {
    return (
      <div>
        {notice && <div className="toast toast-info" style={{ marginBottom: 14 }}>{notice}</div>}
        <div className="result-hero">
          <div style={{ display: "flex", gap: 8 }}>
            <span className="ai-badge">AI 生成评估 · 非企业结论</span>
          </div>
          <h3>本场反馈</h3>
          <p>{report.overall}</p>
        </div>

        <div className="side-card" style={{ marginBottom: 18 }}>
          <h3>逐题表现</h3>
          {report.items.map((it) => (
            <div key={it.qid} style={{ padding: "14px 0", borderBottom: "1px dashed var(--line-soft)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <strong style={{ fontSize: 14 }}>{it.question}</strong>
                <span className={`status-pill ${verdictClass(it.verdict)}`}>{it.verdict}</span>
              </div>
              {it.quote && (
                <blockquote className="note" style={{ margin: "8px 0", borderLeft: "2px solid var(--gold)", paddingLeft: 10 }}>
                  你的原话：{it.quote}
                </blockquote>
              )}
              <div className="note">{it.comment}</div>
            </div>
          ))}
        </div>

        <div className="grid-2">
          <div className="side-card">
            <h3>优先改进</h3>
            <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 2, color: "var(--ink-soft)" }}>
              {report.improvements.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
          <div className="side-card">
            <h3>知识缺口</h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 2, color: "var(--ink-soft)" }}>
              {report.gaps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            {report.retry && <p className="note" style={{ marginTop: 10 }}>复练题：{report.retry}</p>}
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          <a className="btn btn-ghost" href="/agent">
            回到工作台
          </a>
          <button
            className="btn btn-primary"
            onClick={() => {
              try {
                localStorage.removeItem(STORE_KEY);
              } catch {
                /* ignore */
              }
              location.reload();
            }}
          >
            再练一场
          </button>
          <button className="btn btn-ghost" onClick={deleteRecords} disabled={deleting}>
            {deleting ? "删除中…" : "删除我的面试记录"}
          </button>
        </div>
        <p className="note" style={{ marginTop: 12 }}>
          面试记录保存在服务器，绑定当前匿名会话，直到你主动删除。删除会清除面试记录、报告与结果缓存；
          本机画像不会删除。服务器手动备份中的旧副本会按备份周期滞后清理。
        </p>
      </div>
    );
  }

  return (
    <div>
      {notice && <div className="toast toast-info">{notice}</div>}
      {restored && (
        <div className="toast toast-info">
          已恢复上次未完成的面试（已答 {answered} 题），可以继续作答；换浏览器或清除 Cookie 后无法找回。
        </div>
      )}
      <div className="side-card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13 }}>
          <span style={{ color: "var(--ink-soft)" }}>
            第 {Math.min(index + 1, total)} / {total} 题 · 已答 {answered} 题
          </span>
          <span className="ai-badge">AI 生成模拟题</span>
        </div>
        <div style={{ height: 4, background: "var(--line-soft)", borderRadius: 4, marginTop: 10 }}>
          <div
            style={{
              width: `${Math.min(100, ((index + 1) / Math.max(total, 1)) * 100)}%`,
              height: "100%",
              background: "var(--navy)",
              borderRadius: 4,
              transition: "width .3s",
            }}
          />
        </div>
      </div>

      <div
        className="side-card"
        style={{ padding: 20, maxHeight: 460, overflowY: "auto", marginBottom: 14 }}
      >
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              justifyContent: m.role === "candidate" ? "flex-end" : "flex-start",
              marginBottom: 12,
            }}
          >
            <div
              style={{
                maxWidth: "82%",
                padding: "10px 14px",
                borderRadius: 10,
                fontSize: 14,
                lineHeight: 1.8,
                background: m.role === "candidate" ? "var(--navy)" : "var(--paper-deep)",
                color: m.role === "candidate" ? "#fff" : "var(--ink)",
                whiteSpace: "pre-wrap",
              }}
            >
              {m.text}
            </div>
          </div>
        ))}
        {loading && <div className="note">面试官正在看你的回答…</div>}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="toast toast-err" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1 }}>{error}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refreshState} disabled={loading}>
            刷新进度
          </button>
        </div>
      )}

      <textarea
        className="textarea"
        placeholder="输入你的回答，尽量说清：做了什么、怎么做、结果如何。"
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (!v.trim()) draftIdRef.current = "";
          else if (!draftIdRef.current) draftIdRef.current = newRequestId();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(draft);
        }}
        style={{ minHeight: 110 }}
      />
      <div style={{ display: "flex", gap: 10, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={() => send(draft)} disabled={loading || !draft.trim()}>
          {loading ? "发送中…" : "发送回答"}
        </button>
        <button className="btn btn-ghost" onClick={finish} disabled={loading || answered < 3}>
          {reportFailed ? "重试生成评估" : "结束并生成评估"}
        </button>
        <button className="btn btn-ghost" onClick={deleteRecords} disabled={deleting}>
          {deleting ? "删除中…" : "删除我的面试记录"}
        </button>
        <span className="note">Ctrl/⌘ + Enter 发送 · 至少答 3 题可结束</span>
      </div>
    </div>
  );
}
