import { notFound } from "next/navigation";
import { getCampaign, getEvidence, getJob } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function JobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = getJob(id);
  if (!job) notFound();
  const campaign = getCampaign(job.campaign_id);
  const evidence = getEvidence(job.id, job.campaign_id);

  return (
    <>
      <section className="page-head page-head-compact">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / <a href="/jobs">岗位库</a> / {job.title}
          </div>
          <h1>{job.title}</h1>
          <p className="page-head-sub">
            {job.company_name} · {job.job_family ?? "—"} · {job.locations ?? "—"} ·{" "}
            {job.education ?? "学历以公告为准"}
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingTop: 24 }}>
        {job.job_level === "direction" && (
          <div className="toast toast-info">
            这是<strong>招聘方向</strong>，不是已核验的具体岗位：公告尚未逐岗给出岗位编码与完整条件。
            资格结论中的“待确认”项需到官方岗位页核对后再下判断。
          </div>
        )}
      </section>

      <section className="container detail-grid">
        <div className="detail-body">
          <h2>岗位概况</h2>
          <p style={{ fontSize: 14.5, color: "var(--ink-soft)" }}>{job.summary}</p>
          <dl className="kv" style={{ marginTop: 18 }}>
            <dt>招聘单位</dt>
            <dd>{job.employer_name}</dd>
            <dt>所属批次</dt>
            <dd>{job.campaign_title}</dd>
            <dt>届别</dt>
            <dd>{job.graduation_years ?? "以公告为准"}</dd>
            <dt>学历</dt>
            <dd>{job.education ?? "以公告为准"}</dd>
            <dt>专业要求</dt>
            <dd>
              {job.majors_unrestricted
                ? "公告明确：专业不限"
                : job.majors.length
                  ? job.majors.join("、")
                  : "公告未逐岗限定，专业条件待确认"}
              {job.major_note && (
                <div className="note" style={{ marginTop: 6 }}>
                  {job.major_note}
                </div>
              )}
            </dd>
            <dt>招聘人数</dt>
            <dd>{job.headcount ?? "未公布"}</dd>
            <dt>截止时间</dt>
            <dd>
              {job.deadline ?? "公告未公布明确截止，以官方报名系统为准"}
            </dd>
            <dt>状态</dt>
            <dd>
              <span className="badge badge-green">{job.status}</span>
            </dd>
          </dl>

          <h2>硬性条件（公告原文归纳）</h2>
          <ul style={{ fontSize: 14, color: "var(--ink-soft)", lineHeight: 2, paddingLeft: 18 }}>
            {job.requirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          <h2>流程</h2>
          <ol style={{ fontSize: 14, color: "var(--ink-soft)", lineHeight: 2, paddingLeft: 18 }}>
            {job.process.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>

          <details className="evidence-fold">
            <summary>
              原文依据（{evidence.length} 条）
              <span className="evidence-hint">公告摘录与来源</span>
            </summary>
            <div className="evidence-list">
              {evidence.map((e) => (
                <blockquote className="evidence-quote" key={e.id}>
                  <div className="evidence-quote-head">
                    {e.field_name} · 核验 {e.checked_at}
                  </div>
                  {e.excerpt}
                  <div style={{ marginTop: 8 }}>
                    <a href={e.source_url} target="_blank" rel="noreferrer">
                      查看来源 ↗
                    </a>
                  </div>
                </blockquote>
              ))}
              {!evidence.length && (
                <p className="note">该岗位暂无逐条证据，尚未通过审核，不应作为投递依据。</p>
              )}
            </div>
          </details>
        </div>

        <aside>
          <div className="side-card">
            <h3>官方入口</h3>
            {job.application_url ? (
              <a
                className="btn btn-primary"
                style={{ width: "100%" }}
                href={job.application_url}
                target="_blank"
                rel="noreferrer"
              >
                前往官方报名 ↗
              </a>
            ) : (
              <p className="note">暂无官方入口。</p>
            )}
            <p className="note" style={{ marginTop: 12 }}>
              本站不代投、不收费。请在官方系统完成提交并保留回执。
            </p>
          </div>

          <div className="side-card">
            <h3>用这个岗位继续</h3>
            <div style={{ display: "grid", gap: 8 }}>
              <a className="btn btn-primary" href={`/agent?job=${job.id}`}>
                核对我能否报名
              </a>
              <a className="btn btn-ghost" href={`/interview?job=${job.id}`}>
                练这个岗位的面试
              </a>
              <a className="btn btn-ghost" href={`/plan?job=${job.id}`}>
                加入 7 天备考
              </a>
              <a className="btn btn-ghost" href={`/materials?job=${job.id}`}>
                检查投递材料
              </a>
            </div>
            <p className="note" style={{ marginTop: 10 }}>
              会带着这个岗位进入对应能力，不会默认换成列表里的第一个。
            </p>
          </div>
          <div className="side-card">
            <h3>批次信息</h3>
            <div className="source-list">
              <span>{campaign?.title}</span>
              <span>发布：{campaign?.published_at ?? "—"}</span>
              <span>核验：{campaign?.checked_at ?? "—"}</span>
              <span>状态：{campaign?.status}</span>
              {campaign?.source_url && (
                <a href={campaign.source_url} target="_blank" rel="noreferrer">
                  公告来源 ↗
                </a>
              )}
            </div>
            {campaign?.note && (
              <p className="note" style={{ marginTop: 10 }}>
                {campaign.note}
              </p>
            )}
          </div>
        </aside>
      </section>

      <div className="job-action-bar" aria-label="岗位快捷操作">
        <a className="btn btn-primary" href={`/agent?job=${job.id}`}>
          核对资格
        </a>
        <a className="btn btn-ghost" href={`/interview?job=${job.id}`}>
          练面试
        </a>
      </div>
    </>
  );
}
