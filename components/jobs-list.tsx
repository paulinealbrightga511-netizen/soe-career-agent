"use client";

import { useEffect, useState } from "react";

export type JobRow = {
  id: string;
  title: string;
  company_name?: string | null;
  job_family: string | null;
  locations: string | null;
  education: string | null;
  majors: string[];
  majors_unrestricted: boolean;
  job_level: "position" | "direction";
  deadline: string | null;
};

const LIMIT_KEY = "guoqiu.jobs.limit";
const SCROLL_KEY = "guoqiu.jobs.scroll";

function todayCst() {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
}

export default function JobsList({ jobs, pageSize = 8 }: { jobs: JobRow[]; pageSize?: number }) {
  const [limit, setLimit] = useState(pageSize);
  const [today, setToday] = useState("");

  // 返回列表时恢复展开条数与滚动位置（同一组筛选条件下）。
  useEffect(() => {
    setToday(todayCst());
    try {
      const raw = sessionStorage.getItem(LIMIT_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { q?: string; n?: number };
        if (saved.q === location.search && typeof saved.n === "number") {
          setLimit(Math.min(Math.max(saved.n, pageSize), jobs.length));
        }
      }
      const scroll = sessionStorage.getItem(SCROLL_KEY);
      if (scroll) {
        const saved = JSON.parse(scroll) as { q?: string; y?: number };
        if (saved.q === location.search && typeof saved.y === "number") {
          requestAnimationFrame(() => window.scrollTo(0, saved.y as number));
        }
        sessionStorage.removeItem(SCROLL_KEY);
      }
    } catch {
      /* 存储不可用时退回默认条数 */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function more() {
    const next = Math.min(limit + pageSize, jobs.length);
    setLimit(next);
    try {
      sessionStorage.setItem(LIMIT_KEY, JSON.stringify({ q: location.search, n: next }));
    } catch {
      /* ignore */
    }
  }

  function rememberPosition() {
    try {
      sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ q: location.search, y: window.scrollY }));
    } catch {
      /* ignore */
    }
  }

  const shown = jobs.slice(0, limit);
  const rest = jobs.length - shown.length;

  return (
    <>
      <div className="job-list">
        {shown.map((j) => (
          <a className="job-row" key={j.id} href={`/jobs/${j.id}`} onClick={rememberPosition}>
            <div className="job-row-main">
              <div className="job-row-title">{j.title}</div>
              <div className="job-row-meta">
                {j.company_name ?? "—"} · {j.job_family ?? "—"} · {j.locations ?? "—"} ·{" "}
                {j.education ?? "学历以公告为准"}
              </div>
              <div className="job-row-tags">
                {j.majors_unrestricted ? (
                  <span className="badge badge-green">公告明确：专业不限</span>
                ) : j.majors.length ? (
                  j.majors.slice(0, 4).map((m) => (
                    <span className="badge" key={m}>
                      {m}
                    </span>
                  ))
                ) : (
                  <span className="badge badge-amber">专业条件待确认</span>
                )}
              </div>
            </div>
            <div className="job-row-side">
              <span className={`badge ${j.job_level === "position" ? "badge-green" : "badge-amber"}`}>
                {j.job_level === "position" ? "具体岗位" : "招聘方向"}
              </span>
              <span className="job-row-deadline">
                {j.deadline
                  ? today && j.deadline < today
                    ? `已截止 ${j.deadline}`
                    : `截止 ${j.deadline}`
                  : "截止未公布"}
              </span>
            </div>
          </a>
        ))}
      </div>

      {rest > 0 ? (
        <div className="jobs-more-wrap">
          <button className="btn btn-ghost jobs-more" type="button" onClick={more}>
            显示更多（还有 {rest} 条）
          </button>
          <span className="jobs-more-note">
            已显示 {shown.length} / {jobs.length} 条
          </span>
        </div>
      ) : (
        <p className="jobs-more-note jobs-more-end">
          已显示全部 {jobs.length} 条
        </p>
      )}
    </>
  );
}
