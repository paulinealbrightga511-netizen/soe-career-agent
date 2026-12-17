"use client";

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="container error-page">
      <h1>页面加载失败</h1>
      <p>
        可能是刚刚更新了版本、网络中断，或浏览器缓存了旧资源。刷新通常就能恢复；如果仍然打不开，说明服务端确实异常，请稍后再试。
      </p>
      <div className="error-actions">
        <button className="btn btn-primary" type="button" onClick={() => location.reload()}>
          刷新页面
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => reset()}>
          重试
        </button>
        <a className="btn btn-ghost" href="/">
          回首页
        </a>
      </div>
      {error?.digest && <p className="note">错误编号：{error.digest}</p>}
    </section>
  );
}
