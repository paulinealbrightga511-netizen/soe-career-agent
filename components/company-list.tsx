"use client";

import { useEffect, useState } from "react";

export type CompanyRow = {
  id: string;
  name: string;
  category: string;
  region: string | null;
  recruitment_status: string;
  checked_date: string | null;
  priority: string | null;
};

const LIMIT_KEY = "guoqiu.companies.limit";
const SCROLL_KEY = "guoqiu.companies.scroll";

export default function CompanyList({
  companies,
  category,
  pageSize = 9,
}: {
  companies: CompanyRow[];
  category: string;
  pageSize?: number;
}) {
  const [limit, setLimit] = useState(pageSize);

  useEffect(() => {
    const q = category;
    try {
      const raw = sessionStorage.getItem(LIMIT_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { q?: string; n?: number };
        if (saved.q === q && typeof saved.n === "number") {
          setLimit(Math.min(Math.max(saved.n, pageSize), companies.length));
        }
      }
      const scroll = sessionStorage.getItem(SCROLL_KEY);
      if (scroll) {
        const saved = JSON.parse(scroll) as { q?: string; y?: number };
        if (saved.q === q && typeof saved.y === "number") {
          requestAnimationFrame(() => window.scrollTo(0, saved.y as number));
        }
        sessionStorage.removeItem(SCROLL_KEY);
      }
    } catch {
      /* 存储不可用时用默认条数 */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function more() {
    const next = Math.min(limit + pageSize, companies.length);
    setLimit(next);
    try {
      sessionStorage.setItem(LIMIT_KEY, JSON.stringify({ q: category, n: next }));
    } catch {
      /* ignore */
    }
  }

  function rememberPosition() {
    try {
      sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ q: category, y: window.scrollY }));
    } catch {
      /* ignore */
    }
  }

  const shown = companies.slice(0, limit);
  const rest = companies.length - shown.length;

  return (
    <>
      <div className="company-grid">
        {shown.map((c) => (
          <a className="company-card" key={c.id} href={`/companies/${c.id}`} onClick={rememberPosition}>
            <div className="company-top">
              <span className="company-name">{c.name}</span>
              <span className="badge badge-navy">{c.category}</span>
            </div>
            <div className="company-region">
              {c.region ?? "—"} · 目录优先级 {c.priority ?? "—"}
            </div>
            <div className="company-foot">
              <span
                className={`badge ${
                  c.recruitment_status === "报名中" || c.recruitment_status === "提前批报名中"
                    ? "badge-green"
                    : c.recruitment_status === "已截止" ||
                        c.recruitment_status === "未发现 2027 公告"
                      ? "badge-amber"
                      : "badge-amber"
                }`}
              >
                {c.recruitment_status}
              </span>
              <span className="company-date">核验 {c.checked_date ?? "—"}</span>
            </div>
          </a>
        ))}
      </div>

      {rest > 0 ? (
        <div className="jobs-more-wrap">
          <button className="btn btn-ghost jobs-more" type="button" onClick={more}>
            显示更多企业（还有 {rest} 家）
          </button>
          <span className="jobs-more-note">
            已显示 {shown.length} / {companies.length} 家
          </span>
        </div>
      ) : (
        <p className="jobs-more-note jobs-more-end">已显示全部 {companies.length} 家</p>
      )}
    </>
  );
}
