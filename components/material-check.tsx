"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PROFILE_KEY, type StoredProfile } from "./profile-form";

type Job = { id: string; title: string; company_name: string };

export type Result = {
  items: Array<{
    id: string;
    name: string;
    required: boolean;
    source: "official" | "generic";
    status: "缺失" | "需人工复核" | "可选，未提供";
    files: string[];
    issues: string[];
    note?: string;
  }>;
  overall: string;
  warnings: string[];
  files: Array<{ name: string; size: number; kind: string; chars: number; truncated?: boolean; error?: string }>;
  jobTitle: string;
};

function statusClass(s: string) {
  if (s === "缺失") return "status-fail";
  if (s === "需人工复核") return "status-unknown";
  return "status-pass";
}

export default function MaterialCheck({
  jobs,
  demo = false,
  initialResult = null,
  initialJobId,
  activeJobId,
  onJobChange,
}: {
  jobs: Job[];
  demo?: boolean;
  initialResult?: Result | null;
  initialJobId?: string;
  activeJobId?: string;
  onJobChange?: (id: string) => void;
}) {
  const wanted = activeJobId ?? initialJobId;
  const startId = wanted && jobs.some((j) => j.id === wanted) ? wanted : jobs[0]?.id ?? "";
  const [jobId, setJobId] = useState(startId);
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(initialResult);
  const [resultJobId, setResultJobId] = useState(initialResult ? startId : "");

  useEffect(() => {
    if (activeJobId && jobs.some((j) => j.id === activeJobId)) setJobId(activeJobId);
  }, [activeJobId, jobs]);

  const year = useMemo(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw ? (JSON.parse(raw) as StoredProfile).graduationYear : 2027;
    } catch {
      return 2027;
    }
  }, []);

  async function submit(list?: File[]) {
    const use = list ?? files;
    if (!use.length) {
      setError("先选择至少一个 PDF 或 DOCX 文件。");
      return;
    }
    setLoading(true);
    setError("");
    const fd = new FormData();
    fd.set("jobId", jobId);
    fd.set("year", String(year));
    for (const f of use) fd.append("files", f);
    try {
      const res = await fetch("/api/materials/check", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "检查失败");
        return;
      }
      setResult(data as Result);
      setResultJobId(jobId);
    } catch {
      setError("网络异常，请重试。");
    } finally {
      setLoading(false);
    }
  }

  const autoRef = useRef(Boolean(initialResult));
  useEffect(() => {
    if (!demo || autoRef.current) return;
    autoRef.current = true;
    (async () => {
      try {
        const names = ["简历-张同学.docx", "成绩单-2026.docx"];
        const list: File[] = [];
        for (const n of names) {
          const r = await fetch(`/samples/${encodeURIComponent(n)}`);
          if (!r.ok) continue;
          const b = await r.blob();
          list.push(
            new File([b], n, {
              type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            }),
          );
        }
        if (list.length) {
          setFiles(list);
          await submit(list);
        }
      } catch {
        /* demo only */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  return (
    <div>
      {demo && (
        <div className="toast toast-info" style={{ marginBottom: 16 }}>
          示例模式：自动载入两份<strong>虚构示例材料</strong>（简历、成绩单），其中成绩单故意写成 2026 年，用来演示“年份冲突”提醒。
        </div>
      )}
      <div className="side-card" style={{ padding: 22, marginBottom: 18 }}>
        <div className="field">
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

        <div className="field">
          <label htmlFor="files">上传材料（PDF / DOCX，最多 3 个，单个 ≤5MB）</label>
          <input
            id="files"
            className="input"
            type="file"
            multiple
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 3))}
            style={{ height: "auto", padding: "9px 10px" }}
          />
          {files.length > 0 && (
            <div className="note">
              已选 {files.length} 个：{files.map((f) => f.name).join("、")}
            </div>
          )}
        </div>

        <button className="btn btn-primary" onClick={() => submit()} disabled={loading}>
          {loading ? "检查中…" : "开始检查"}
        </button>
        <p className="note" style={{ marginTop: 10 }}>
          文件只在内存中解析，不写入磁盘、不入库；解析完成后随请求结束释放。请勿上传身份证、户口本等敏感原件。
        </p>
      </div>

      {error && <div className="toast toast-err">{error}</div>}

      {result && (
        <div>
          {resultJobId && resultJobId !== jobId && (
            <div className="toast toast-err" style={{ marginBottom: 14 }}>
              这份材料检查对应的是旧岗位（{jobs.find((j) => j.id === resultJobId)?.title ?? resultJobId}），
              已过期。请对当前岗位重新检查。
            </div>
          )}
          <div className="result-hero">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span
                className={`status-pill ${
                  result.overall === "发现需补正项目"
                    ? "status-fail"
                    : result.overall === "找到疑似文件，内容待确认"
                      ? "status-unknown"
                      : "status-pass"
                }`}
              >
                {result.overall}
              </span>
              <span className="badge">规则检查 · 不替代企业审核</span>
            </div>
            <h3>{result.jobTitle}</h3>
            <p>
              公告列出的材料逐项核对；未列明的只作为“通用建议”，不会报成缺失。系统只做完整性与格式辅助，不鉴定证书真伪。
            </p>
          </div>

          <div className="side-card" style={{ marginBottom: 16 }}>
            <h3>逐项结果</h3>
            {result.items.map((it) => (
              <div className="check-row" key={it.id}>
                <div>
                  <div className="check-label">
                    {it.name}{" "}
                    <span className="badge" style={{ marginLeft: 4 }}>
                      {it.source === "official" ? "公告要求" : "通用建议"}
                    </span>
                    {it.source === "official" && (
                      <span className="badge" style={{ marginLeft: 4 }}>
                        {it.required ? "必需" : "可选"}
                      </span>
                    )}
                  </div>
                  <span className={`status-pill ${statusClass(it.status)}`} style={{ marginTop: 8 }}>
                    {it.status}
                  </span>
                </div>
                <div>
                  <div style={{ fontSize: 13.5, color: "var(--ink)" }}>
                    {it.issues.join("；")}
                  </div>
                  {it.files.length > 0 && (
                    <div className="check-req">对应文件：{it.files.join("、")}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {result.warnings.length > 0 && (
            <div className="toast toast-err">
              {result.warnings.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
          )}

          <div className="side-card">
            <h3>文件识别</h3>
            {result.files.map((f) => (
              <div key={f.name} className="note" style={{ marginBottom: 4 }}>
                {f.name} · {(f.size / 1024).toFixed(0)}KB · 识别为 {f.kind} · 提取 {f.chars} 字
                {f.truncated ? "（只读取前 4000 字）" : ""}
                {f.error ? ` · ${f.error}` : ""}
              </div>
            ))}
          </div>

          <p className="note" style={{ marginTop: 14 }}>
            最终以企业官方报名系统的材料要求为准。本站不代投、不收费、不保存你的文件。
          </p>
        </div>
      )}
    </div>
  );
}
