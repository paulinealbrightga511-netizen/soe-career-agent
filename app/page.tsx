import { getStats, listCampaigns, listCompanies, listJobs, listRecentJobs } from "@/lib/queries";

export const dynamic = "force-dynamic";

const CAPABILITIES = [
  {
    letter: "A",
    name: "报名资格查证",
    desc: "把“专业相近能不能报”拆成逐条硬条件，输出符合／不符合／待确认。",
    status: "可用（演示）",
  },
  {
    letter: "B",
    name: "招聘变化追踪",
    desc: "公告延期、条件修改、批次取消，逐条对比版本并说明对你的影响。",
    status: "可用（演示）",
  },
  {
    letter: "C",
    name: "岗位模拟面试",
    desc: "基于岗位职责与你的项目事实提问，追问来自你的回答。",
    status: "可用（演示）",
  },
  {
    letter: "D",
    name: "跨企业备考合并",
    desc: "把 3 个目标岗位的考试范围合并成 7 天计划，按时间预算排程。",
    status: "可用（演示）",
  },
  {
    letter: "E",
    name: "投递材料预检",
    desc: "对照官方清单检查缺件、格式与字段冲突，不代替企业审核。",
    status: "可用（演示）",
  },
];

export default function HomePage() {
  const stats = getStats();
  const companies = listCompanies();
  const activeIds = new Set(listCampaigns().map((c) => c.company_id));
  const statusRank = (s: string) =>
    s === "报名中" || s === "提前批报名中"
      ? 0
      : s === "公告已发布"
        ? 1
        : s === "未发现 2027 公告"
          ? 2
          : s === "已截止"
            ? 3
            : 4;
  const pick = (list: typeof companies) =>
    [...list]
      .sort(
        (a, b) =>
          statusRank(a.recruitment_status) - statusRank(b.recruitment_status) ||
          Number(activeIds.has(b.id)) - Number(activeIds.has(a.id)) ||
          (a.priority ?? "").localeCompare(b.priority ?? "") ||
          (b.checked_date ?? "").localeCompare(a.checked_date ?? ""),
      )
      .slice(0, 3);
  const fujian = pick(companies.filter((c) => c.category === "福建国企"));
  const central = pick(companies.filter((c) => c.category === "央企"));
  const recent = listRecentJobs(2);
  const jobs = listJobs().slice(0, 3);

  return (
    <>
      <section className="hero hero-v2">
        <div className="container hero-v2-grid">
          <div className="hero-copy">
            <div className="hero-badge">2027 届国企秋招 · AI 智能体应用</div>
            <h1>国企秋招智能体</h1>
            <p className="hero-tagline">把「我能不能报」查成一条有证据的结论。</p>
            <p className="hero-lead">
              核对报名资格、追踪公告变化、模拟岗位面试、合并跨企业备考、预检投递材料——每条结论都能打开原文。
            </p>

            <form className="hero-search" action="/jobs" method="get">
              <input
                className="input"
                name="q"
                placeholder="搜企业或岗位，如 福建、移动"
                aria-label="搜索企业或岗位"
              />
              <select className="select hero-region" name="region" defaultValue="全部" aria-label="地区">
                <option value="全部">全部地区</option>
                <option value="福建">福建</option>
                <option value="全国">全国</option>
              </select>
              <button className="btn btn-primary" type="submit">
                查找岗位
              </button>
            </form>

            <div className="hero-quick">
              <a href="/jobs?region=%E7%A6%8F%E5%BB%BA">福建机会</a>
              <a href="/jobs?type=position">只看具体岗位</a>
              <a href="/jobs?major=%E8%AE%A1%E7%AE%97%E6%9C%BA%E7%B1%BB">计算机类</a>
              <a href="/companies?category=%E5%A4%AE%E4%BC%81">重点央企</a>
            </div>

            <a className="hero-agent" href="/agent">
              进入智能体工作台 →
            </a>
          </div>

          <aside className="hero-preview" aria-label="最近收录">
            <div className="preview-head">
              <span>最近收录</span>
              <a href="/jobs">全部岗位 →</a>
            </div>
            {(recent.length ? recent : jobs.slice(0, 2)).map((j) => (
              <a className="preview-row" key={j.id} href={"/jobs/" + j.id}>
                <div>
                  <div className="preview-title">{j.title}</div>
                  <div className="preview-meta">{j.company_name}</div>
                </div>
                <span className={`badge ${j.job_level === "position" ? "badge-green" : "badge-amber"}`}>
                  {j.job_level === "position" ? "岗位" : "方向"}
                </span>
              </a>
            ))}
            <div className="preview-foot">核验日 {stats.lastChecked ?? "—"} · 具体岗位逐条核验</div>
          </aside>
        </div>
      </section>

      <section className="container stat-strip" aria-label="数据概况">
        <span>
          <strong>{stats.companies}</strong> 家企业
        </span>
        <span>
          <strong>{stats.jobs}</strong> 条具体岗位
        </span>
        <span>
          <strong>{stats.directions}</strong> 条招聘方向
        </span>
        <span className="stat-strip-note">核验日 {stats.lastChecked ?? "—"} · 岗位逐条核验后上架</span>
      </section>

      <section className="section section-tight">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="section-kicker">FUJIAN</div>
              <h2 className="section-title">福建机会</h2>
              <p className="section-desc">福建国企目录 8 家，以下为优先展示的 3 家；目录不代表当前在招，具体岗位另行核验。</p>
            </div>
            <a className="section-link" href="/companies?category=%E7%A6%8F%E5%BB%BA%E5%9B%BD%E4%BC%81">
              查看全部
            </a>
          </div>
          <div className="company-grid">
            {fujian.map((c) => (
              <a className="company-row" key={c.id} href={`/companies/${c.id}`}>
                <span className="company-row-main">
                  <span className="company-row-name">{c.name}</span>
                  <span className="company-row-meta">
                    {c.region ?? "—"} · {c.recruitment_status} · 记录 {c.checked_date ?? "—"}
                  </span>
                </span>
                <span className="badge badge-navy">{c.category}</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="section-kicker">CENTRAL SOES</div>
              <h2 className="section-title">重点央企</h2>
              <p className="section-desc">央企目录 27 家，覆盖运营商、军工院所、电子与能源；优先展示 3 家。</p>
            </div>
            <a className="section-link" href="/companies?category=%E5%A4%AE%E4%BC%81">
              查看全部
            </a>
          </div>
          <div className="company-grid">
            {central.map((c) => (
              <a className="company-row" key={c.id} href={`/companies/${c.id}`}>
                <span className="company-row-main">
                  <span className="company-row-name">{c.name}</span>
                  <span className="company-row-meta">
                    {c.region ?? "—"} · {c.recruitment_status} · 记录 {c.checked_date ?? "—"}
                  </span>
                </span>
                <span className="badge badge-navy">{c.category}</span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="section-kicker">FIVE CAPABILITIES</div>
              <h2 className="section-title">五项能力，一个工作台</h2>
            </div>
            <a className="section-link" href="/agent">
              进入工作台
            </a>
          </div>
          <div className="cap-list">
            {CAPABILITIES.map((cap) => (
              <a className="cap-row" key={cap.letter} href="/agent">
                <span className="cap-row-letter">{cap.letter}</span>
                <span className="cap-row-body">
                  <span className="cap-row-name">{cap.name}</span>
                  <span className="cap-row-desc">{cap.desc}</span>
                </span>
                <span className="cap-row-status">
                  <i className="dot amber" />
                  {cap.status}
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="container home-jobs-cta">
        <a className="home-jobs-link" href="/jobs">
          <span className="home-jobs-main">
            <strong>岗位库</strong>
            <span className="note">
              {stats.jobs} 条具体岗位 · {stats.directions} 条招聘方向 · 每条都能打开原文
            </span>
          </span>
          <span className="home-jobs-go">查看全部 →</span>
        </a>
      </section>
    </>
  );
}
