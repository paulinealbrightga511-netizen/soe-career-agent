import type { Metadata } from "next";
import RouPet from "@/components/rou-pet";
import BottomNav from "@/components/bottom-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "国企秋招智能体｜学生 AI 创作作品",
  description:
    "面向 2027 届计算机类学生的国企秋招求职智能体：岗位核验、资格查证、变化追踪、模拟面试、联合备考与材料预检。",
  robots: { index: false, follow: false },
  other: {
    "ai-generated": "partial",
    "content-origin": "human-ai-collaboration",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="site-header">
          <div className="container header-inner">
            <a className="brand" href="/">
              <span className="brand-mark">秋</span>
              <span className="brand-text">
                <span className="brand-title">国企秋招智能体</span>
                <span className="brand-sub">State-owned Career Agent</span>
              </span>
            </a>
            <nav className="nav">
              <a href="/">首页</a>
              <a href="/jobs">找岗位</a>
              <a href="/companies">企业目录</a>
              <a href="/agent">智能体</a>
              <a href="/me">我的求职</a>
              <a href="/about">关于</a>
            </nav>
            <div className="header-cta">
              <span className="header-note">2027 届 · 秋招季</span>
              <a className="btn btn-primary btn-sm" href="/agent">
                开始核验
              </a>
            </div>
          </div>
        </header>
        <main>{children}</main>
        <BottomNav />
        <footer className="site-footer">
          <div className="container footer-inner">
            <div className="footer-note">
              <strong>国企秋招求职智能体</strong> · 学生 AI 创作评选参赛作品（AI 智能体应用赛道）。
              <br />
              本站招聘信息以企业官方公告为准，未核验内容一律标注，不以模型推测替代事实。AI
              生成内容均带可见标识；页面含机器可读的生成标识元数据。
            </div>
            <div className="footer-links">
              <a href="/companies">企业目录</a>
              <a href="/about">数据与边界</a>
              <a href="/agent">智能体</a>
            </div>
          </div>
        </footer>
        <RouPet />
      </body>
    </html>
  );
}
