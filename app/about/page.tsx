import { getStats, listSources } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default function AboutPage() {
  const sources = listSources();
  const stats = getStats();
  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 数据与边界
          </div>
          <h1>数据与边界</h1>
          <p>
            这个页面说明数据从哪里来、哪些内容还没核验、AI 生成内容如何标识。它是作品的使用说明书，也是自我约束。
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingTop: 36, paddingBottom: 72 }}>
        <div className="detail-body" style={{ maxWidth: 820 }}>
          <h2>来源优先级</h2>
          <p style={{ fontSize: 14, color: "var(--ink-soft)" }}>
            企业官方公告与附件 &gt; 国资委／官方招聘平台 &gt; 高校就业网 &gt;
            综合平台与非官方公众号。转载信息尽量回到官方原文；截图只是线索，不当作已核验。
          </p>

          <h2>已登记来源（{sources.length} 个）</h2>
          <div className="source-list" style={{ gap: 0 }}>
            {sources.map((s) => (
              <div
                key={s.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 16,
                  padding: "12px 0",
                  borderBottom: "1px dashed var(--line-soft)",
                  fontSize: 13.5,
                }}
              >
                <div>
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.name} ↗
                  </a>
                  <div className="note">{s.note ?? "—"}</div>
                </div>
                <span className="badge badge-amber" style={{ alignSelf: "flex-start" }}>
                  {s.access_mode === "manual_review" ? "人工核验" : s.access_mode}
                </span>
              </div>
            ))}
          </div>

          <h2>事实、建议、未知，三种颜色</h2>
          <p style={{ fontSize: 14, color: "var(--ink-soft)" }}>
            求职信息最怕“看起来都对”。本站把官方事实、用户自报和 AI
            建议分开展示；没有原文依据的结论，不写成确定答案。
          </p>
          <div className="band" style={{ margin: "20px 0 8px" }}>
            <div>
              <h2>每条结论都能追溯</h2>
              <p>
                资格结论、岗位条件、截止日期与材料清单，都尽量绑定公告原文与核验日期。查不到就标“待确认”，不拿模型推测补事实。
              </p>
            </div>
            <div className="band-list">
              <div className="band-item">
                <b>01</b> 每条资格结论可打开岗位原文与附件片段
              </div>
              <div className="band-item">
                <b>02</b> 公告没写的信息标“未公开”，不默认“无限制”
              </div>
              <div className="band-item">
                <b>03</b> AI 生成的题目、计划与解释带可见标识
              </div>
            </div>
          </div>

          <h2>首版覆盖与边界</h2>
          <p style={{ fontSize: 14, color: "var(--ink-soft)" }}>
            当前目录 {stats.companies} 家企业、{stats.jobs} 条具体岗位、{stats.directions} 条招聘方向。目录是企业入口的覆盖，不等于当前在招；具体岗位另行核验后才上架。
          </p>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="side-card">
              <h3>本版做什么</h3>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--ink-soft)", lineHeight: 2 }}>
                <li>已核验企业目录与逐岗证据的岗位库</li>
                <li>资格查证、变化追踪、文字模拟面试</li>
                <li>3 个岗位 × 7 天联合备考计划</li>
                <li>文本 PDF / DOCX 材料预检</li>
              </ul>
            </div>
            <div className="side-card">
              <h3>本版不做什么</h3>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--ink-soft)", lineHeight: 2 }}>
                <li>不覆盖“全国所有国企”，不做自动投递</li>
                <li>不做语音视频面试、不做证件真伪识别</li>
                <li>不把抓取失败当作“招聘结束”</li>
                <li>不替企业做资格审核，最终以官方为准</li>
              </ul>
            </div>
          </div>

          <h2>AI 生成内容标识</h2>
          <p style={{ fontSize: 14, color: "var(--ink-soft)" }}>
            页面中由模型生成的题目、计划、解释与建议，均显示“AI 生成”标识，并保留生成时间与依据来源。页面元数据同时声明内容为“人机协作”产出。我们不会删除、篡改或隐匿任何人工智能生成合成内容标识。
          </p>

          <h2>不做什么</h2>
          <ul style={{ fontSize: 14, color: "var(--ink-soft)", lineHeight: 2 }}>
            <li>不替企业做资格审核，不承诺录用结果</li>
            <li>不自动投递、不向招聘单位发送任何信息</li>
            <li>不把未公开信息写成“无限制”</li>
            <li>不使用真实学生简历做公开演示</li>
          </ul>
        </div>
      </section>
    </>
  );
}
