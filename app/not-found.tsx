export default function NotFound() {
  return (
    <section className="container error-page">
      <div className="error-code">404</div>
      <h1>找不到这个页面</h1>
      <p>可能是链接过期，或这个岗位已经下架。可以去岗位库重新筛选，或回到首页。</p>
      <div className="error-actions">
        <a className="btn btn-primary" href="/jobs">
          去岗位库
        </a>
        <a className="btn btn-ghost" href="/">
          回首页
        </a>
        <a className="btn btn-ghost" href="/companies">
          企业目录
        </a>
      </div>
    </section>
  );
}
