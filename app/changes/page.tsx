import ChangePanel, { type EventOption } from "@/components/change-panel";
import { listChangeEvents } from "@/lib/changes";

export const dynamic = "force-dynamic";

export default async function ChangesPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const { demo } = await searchParams;
  const events = listChangeEvents();
  const options: EventOption[] = events.map((e) => ({
    id: e.id,
    campaignId: e.campaign_id,
    title: e.campaign_title ?? "",
    company: e.company_name ?? "",
    createdAt: e.created_at,
    simulated: e.is_simulated === 1,
    diffs: e.diffs ?? [],
    oldLabel: e.old_label ?? "",
    newLabel: e.new_label ?? "",
  }));

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 招聘变化追踪
          </div>
          <h1>招聘变化追踪</h1>
          <p>
            公告会改：延期、补录、专业范围收窄、批次取消。这里保留每次版本快照与字段差异，并用你的画像重算“这条变化对你意味着什么”。
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingTop: 32, paddingBottom: 72 }}>
        <div className="toast toast-info" style={{ marginBottom: 22 }}>
          演示说明：当前没有企业真实改公告的案例，下方 2 条变更均为<strong>模拟数据</strong>，
          已在版本号、卡片和结果页标注。系统对真实变更的处理流程与这里完全一致。
        </div>

        <ChangePanel events={options} demo={demo === "1"} />

        <div style={{ marginTop: 44 }}>
          <div className="section-kicker" style={{ marginBottom: 12 }}>
            CHANGE LOG
          </div>
          <h2 className="section-title" style={{ fontSize: 22, marginBottom: 18 }}>
            变更记录
          </h2>
          <div style={{ display: "grid", gap: 14 }}>
            {events.map((e) => (
              <article className="side-card" key={e.id} style={{ padding: 22 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ fontFamily: "var(--serif)", fontSize: 17, fontWeight: 700 }}>
                      {e.company_name} · {e.campaign_title}
                    </div>
                    <div className="note" style={{ marginTop: 4 }}>
                      {e.old_label} → {e.new_label} · 记录于 {e.created_at}
                    </div>
                  </div>
                  {e.is_simulated === 1 ? (
                    <span className="badge badge-red">模拟数据</span>
                  ) : (
                    <span className="badge badge-green">真实变更</span>
                  )}
                </div>
                <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
                  {(e.diffs ?? []).map((d) => (
                    <div key={d.field} style={{ fontSize: 13.5, color: "var(--ink-soft)" }}>
                      <strong style={{ color: "var(--ink)" }}>{d.field}</strong>：{d.before}{" "}
                      <span style={{ color: "var(--gold)" }}>→</span> {d.after}
                    </div>
                  ))}
                </div>
                {e.new_note && (
                  <p className="note" style={{ marginTop: 10 }}>
                    {e.new_note}
                  </p>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
