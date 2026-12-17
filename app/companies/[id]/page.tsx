import { notFound } from "next/navigation";
import { getCompany, listCampaigns, listJobs } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CompanyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const company = getCompany(id);
  if (!company) notFound();
  const campaigns = listCampaigns(company.id);
  const jobs = listJobs({ companyId: company.id });
  const statusNote =
    company.recruitment_status === "未核验"
      ? "目录里的“未核验”指：企业性质来源已定位，但尚未逐条复核，也没有确认当前是否有适合 2027 届计算机类学生的在招岗位。目录继续保留该企业，是为了不把“暂未发现公告”误写成“不招”。"
      : `当前状态「${company.recruitment_status}」来自官网检索（${company.checked_date ?? "待补日期"}）。状态随时会变，投递前请以官方最新页面为准。`;

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / <a href="/companies">企业目录</a> /{" "}
            {company.name}
          </div>
          <h1>{company.name}</h1>
          <p>
            {company.category} · {company.region ?? "—"} · 目录核验日{" "}
            {company.checked_date ?? "—"}
          </p>
        </div>
      </section>

      <section className="container detail-grid">
        <div className="detail-body">
          <h2>企业与归属</h2>
          <dl className="kv">
            <dt>企业性质</dt>
            <dd>
              {company.category}
              <span className="badge badge-amber" style={{ marginLeft: 8 }}>
                {company.recruitment_status}
              </span>
            </dd>
            <dt>覆盖地区</dt>
            <dd>{company.region ?? "—"}</dd>
            <dt>目录优先级</dt>
            <dd>{company.priority ?? "—"}</dd>
            <dt>性质核验</dt>
            <dd>{company.ownership_verification ?? "待核验"}</dd>
            <dt>状态依据</dt>
            <dd>
              {company.status_evidence ?? "尚未核验招聘状态"}
              {company.status_source && (
                <div style={{ marginTop: 6 }}>
                  <a
                    href={company.status_source}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: 12, color: "var(--navy)" }}
                  >
                    查看核验页面 ↗
                  </a>
                </div>
              )}
            </dd>
            <dt>官方入口</dt>
            <dd>
              {company.official_url ? (
                <a
                  href={company.official_url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "var(--navy)" }}
                >
                  企业官网 ↗
                </a>
              ) : (
                <span style={{ color: "var(--ink-faint)" }}>
                  官网待补（不猜域名）
                </span>
              )}
            </dd>
            <dt>招聘入口</dt>
            <dd>
              {company.recruitment_url ? (
                <a
                  href={company.recruitment_url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: "var(--navy)" }}
                >
                  官方招聘页 ↗
                </a>
              ) : (
                <span style={{ color: "var(--ink-faint)" }}>
                  暂未取得官方招聘入口
                </span>
              )}
            </dd>
          </dl>

          <h2>当前状态说明</h2>
          <p style={{ fontSize: 14, color: "var(--ink-soft)" }}>{statusNote}</p>

          <h2>岗位情况</h2>
          {jobs.length ? (
            <div style={{ display: "grid", gap: 10 }}>
              {jobs.map((j) => (
                <a
                  className="side-card"
                  key={j.id}
                  href={`/jobs/${j.id}`}
                  style={{ display: "block", padding: 18 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      alignItems: "baseline",
                    }}
                  >
                    <strong style={{ fontFamily: "var(--serif)" }}>{j.title}</strong>
                    <span className="badge badge-green">{j.status}</span>
                  </div>
                  <div className="note" style={{ marginTop: 6 }}>
                    {j.job_family ?? "—"} · {j.locations ?? "—"} ·{" "}
                    {j.education ?? "学历以公告为准"}
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ textAlign: "left", padding: 24 }}>
              <p className="empty-title" style={{ fontSize: 15 }}>
                {campaigns.length ? "公告已收录，岗位细节待核验" : "该企业暂无已核验岗位"}
              </p>
              <p className="empty-desc" style={{ margin: 0 }}>
                {campaigns.length
                  ? `已记录 ${campaigns.length} 个批次公告，但尚未整理出可逐条核对的岗位字段。`
                  : "岗位必须同时具备官方原文、截止时间、专业学历要求与官方投递入口，才会进入岗位库并关联到本页。"}
              </p>
            </div>
          )}
        </div>

        <aside>
          <div className="side-card">
            <h3>性质证据</h3>
            {company.ownership_source ? (
              <div className="source-list">
                <a
                  href={company.ownership_source}
                  target="_blank"
                  rel="noreferrer"
                >
                  国资委央企名录 / 官方来源 ↗
                </a>
                <span className="note">
                  性质证据只证明企业归属，不证明岗位存在。
                </span>
              </div>
            ) : (
              <p className="note">暂无来源链接，标记为待补。</p>
            )}
          </div>
          <div className="side-card">
            <h3>核验记录</h3>
            <div className="source-list">
              <span>目录收录：2026-10-29</span>
              <span>最近复核：{company.checked_date ?? "—"}</span>
              <span>复核人：项目组</span>
            </div>
          </div>
          <div className="side-card">
            <h3>提醒</h3>
            <p className="note" style={{ margin: 0 }}>
              本站不是招聘平台，不代投、不收费。所有报名请回到企业官方系统完成，并保留提交回执。
            </p>
          </div>
        </aside>
      </section>
    </>
  );
}
