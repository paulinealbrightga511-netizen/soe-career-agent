import { getStats, listJobs, listMajorCategories } from "@/lib/queries";
import JobsList from "@/components/jobs-list";

export const dynamic = "force-dynamic";

type Params = { major?: string; q?: string; region?: string; type?: string; edu?: string };

const REGION_OPTIONS = ["福建", "全国"];
const TYPE_OPTIONS: Array<[string, string]> = [
  ["position", "具体岗位"],
  ["direction", "招聘方向"],
];
const EDU_OPTIONS = ["本科", "硕士", "博士"];

function href(base: Params, patch: Params) {
  const p = new URLSearchParams();
  const merged = { ...base, ...patch };
  for (const [k, v] of Object.entries(merged)) {
    if (v) p.set(k, v);
  }
  const s = p.toString();
  return s ? `/jobs?${s}` : "/jobs";
}

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const { major, q, region, type, edu } = await searchParams;
  const activeMajor = major && major !== "全部" ? major : undefined;
  const keyword = (q ?? "").trim();
  const area = region && region !== "全部" ? region : undefined;
  const kind = type === "position" || type === "direction" ? type : undefined;
  const level = edu && edu !== "全部" ? edu : undefined;

  let jobs = listJobs({ majorCategory: activeMajor });
  if (keyword) {
    const k = keyword.toLowerCase();
    jobs = jobs.filter(
      (j) =>
        j.title.toLowerCase().includes(k) ||
        (j.company_name ?? "").toLowerCase().includes(k) ||
        (j.employer_name ?? "").toLowerCase().includes(k),
    );
  }
  if (area) {
    const fujian = ["福建", "厦门", "福州", "泉州", "漳州", "宁德", "莆田", "龙岩", "三明", "南平"];
    jobs = jobs.filter((j) => {
      const loc = j.locations ?? "";
      if (area === "福建") return fujian.some((x) => loc.includes(x));
      return loc.includes(area);
    });
  }
  if (kind) {
    jobs = jobs.filter((j) => (kind === "position" ? j.job_level === "position" : j.job_level !== "position"));
  }
  if (level) {
    jobs = jobs.filter((j) => {
      const e = j.education ?? "";
      if (e.includes(level)) return true;
      if (level === "硕士" && e.includes("本科及以上")) return true;
      if (level === "博士" && (e.includes("硕士及以上") || e.includes("本科及以上"))) return true;
      return false;
    });
  }

  jobs = [...jobs].sort(
    (a, b) => (a.job_level === "position" ? 0 : 1) - (b.job_level === "position" ? 0 : 1),
  );

  const categories = listMajorCategories();
  const stats = getStats();
  const total = stats.jobs + stats.directions;
  const positions = stats.jobs;
  const directions = stats.directions;

  const activeCount = [keyword, area, kind, level, activeMajor].filter(Boolean).length;
  const baseParams: Params = { q, region, type, edu, major };
  const hasFilters = activeCount > 0;

  return (
    <>
      <section className="page-head page-head-compact">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 岗位库
          </div>
          <h1>岗位库</h1>
          <p className="page-head-sub">
            {positions} 条具体岗位 · {directions} 条招聘方向 · 每条都能打开原文
          </p>
        </div>
      </section>

      <section className="container jobs-wrap">
        <form className="jobs-toolbar" action="/jobs" method="get">
          {activeMajor && <input type="hidden" name="major" value={activeMajor} />}
          <input
            className="input jobs-search"
            name="q"
            defaultValue={keyword}
            placeholder="搜企业或岗位，如 福建、移动"
            aria-label="搜索岗位"
          />
          <button className="btn btn-primary jobs-submit" type="submit">
            搜索
          </button>
          <details className="filter-drawer">
            <summary className="filter-toggle" aria-label="打开筛选">
              筛选
              {activeCount > 0 && <span className="filter-count">{activeCount}</span>}
            </summary>
            <div className="filter-panel">
              <div className="filter-panel-head">筛选条件</div>
              <label className="field">
                <span>工作地区</span>
                <select className="select" name="region" defaultValue={area ?? "全部"}>
                  <option value="全部">全部地区</option>
                  {REGION_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r === "福建" ? "在福建工作" : "不限地区"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>岗位类型</span>
                <select className="select" name="type" defaultValue={kind ?? "all"}>
                  <option value="all">全部类型</option>
                  {TYPE_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>学历要求</span>
                <select className="select" name="edu" defaultValue={level ?? "全部"}>
                  <option value="全部">全部学历</option>
                  {EDU_OPTIONS.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </label>
              <div className="filter-panel-actions">
                <button className="btn btn-primary" type="submit">
                  应用筛选
                </button>
                <a className="btn btn-ghost" href="/jobs">
                  重置
                </a>
              </div>
              <p className="note">
                地区按“在福建工作”判断；公告只写“全国”的，不强行算作福建。具体岗位与招聘方向分开显示。
              </p>
            </div>
          </details>
        </form>

        {hasFilters && (
          <div className="active-filters">
            <span className="active-filters-label">已选</span>
            {keyword && (
              <a className="filter-chip active" href={href(baseParams, { q: undefined })}>
                关键词：{keyword} ×
              </a>
            )}
            {area && (
              <a className="filter-chip active" href={href(baseParams, { region: undefined })}>
                {area === "福建" ? "在福建工作" : "不限地区"} ×
              </a>
            )}
            {kind && (
              <a className="filter-chip active" href={href(baseParams, { type: undefined })}>
                {kind === "position" ? "具体岗位" : "招聘方向"} ×
              </a>
            )}
            {level && (
              <a className="filter-chip active" href={href(baseParams, { edu: undefined })}>
                {level}及以上 ×
              </a>
            )}
            {activeMajor && (
              <a className="filter-chip active" href={href(baseParams, { major: undefined })}>
                {activeMajor} ×
              </a>
            )}
            <a className="active-filters-clear" href="/jobs">
              清除全部
            </a>
          </div>
        )}

        <div className="major-scroll" aria-label="按专业筛选">
          <a
            className={`filter-chip${!activeMajor ? " active" : ""}`}
            href={href(baseParams, { major: undefined })}
          >
            全部专业 <span className="chip-count">{total}</span>
          </a>
          {categories.map((c) => (
            <a
              key={c.name}
              className={`filter-chip${activeMajor === c.name ? " active" : ""}`}
              href={href(baseParams, { major: c.name })}
            >
              {c.name}
              <span className="chip-count">{c.count}</span>
            </a>
          ))}
        </div>

        {jobs.length === 0 ? (
          <div className="empty" style={{ marginTop: 18 }}>
            <p className="empty-title">没有匹配的岗位</p>
            <p className="empty-desc">
              换个关键词，或清除筛选看全部 {total} 条。当前库以计算机相关方向为主，覆盖有限。
            </p>
            <a className="btn btn-ghost" href="/jobs" style={{ marginTop: 14 }}>
              清除筛选
            </a>
          </div>
        ) : (
          <>
            <p className="jobs-count">
              {jobs.length} 条结果{hasFilters ? "（已筛选）" : ""} · 具体岗位优先
            </p>
            <JobsList jobs={jobs} pageSize={8} />
          </>
        )}
      </section>
    </>
  );
}
