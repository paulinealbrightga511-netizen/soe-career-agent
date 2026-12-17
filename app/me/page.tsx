import ClearLocal from "@/components/clear-local";

export const dynamic = "force-static";

export default function MePage() {
  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 我的求职
          </div>
          <h1>我的求职</h1>
          <p>
            本页只展示本设备的记录，不做账号系统。画像、当前岗位与任务状态保存在浏览器；面试记录保存在服务器，按匿名会话归属。
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingTop: 24, paddingBottom: 72, display: "grid", gap: 16, maxWidth: 820 }}>
        <div className="side-card">
          <h3>本设备保存了什么</h3>
          <ul className="check-req" style={{ lineHeight: 2 }}>
            <li>画像：届别、学历、专业类与证书（浏览器）</li>
            <li>当前岗位与当前任务标签（浏览器会话）</li>
            <li>保存的 7 天备考计划（浏览器，可删除）</li>
            <li>面试进行中的会话编号（浏览器，用于刷新后恢复）</li>
            <li>面试记录与报告（服务器，按匿名会话归属）</li>
          </ul>
          <p className="note" style={{ marginTop: 12 }}>
            刷新页面后，未完成的面试会按会话编号自动恢复；换浏览器或清除 Cookie 后，服务器上的面试记录将无法再找回。这是匿名会话的代价，也是隐私边界。
          </p>
        </div>

        <div className="side-card">
          <h3>继续上次的事</h3>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            <a className="btn btn-primary" href="/agent">
              回到智能体
            </a>
            <a className="btn btn-ghost" href="/plan">
              继续备考计划
            </a>
            <a className="btn btn-ghost" href="/jobs">
              找岗位
            </a>
          </div>
        </div>

        <div className="side-card">
          <h3>隐私与删除</h3>
          <p className="note">
            清除后，本机画像、当前岗位、任务状态会立即消失；服务器面试记录仍会保留到清理策略执行。
          </p>
          <ClearLocal />
        </div>
      </section>
    </>
  );
}
