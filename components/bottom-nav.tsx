"use client";

import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/jobs", label: "找岗位" },
  { href: "/companies", label: "企业目录" },
  { href: "/agent", label: "智能体" },
  { href: "/me", label: "我的求职" },
];

export default function BottomNav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="bottom-nav" aria-label="底部导航">
      {ITEMS.map((it) => {
        const active = path === it.href || path.startsWith(it.href + "/");
        return (
          <a key={it.href} href={it.href} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
            {it.label}
          </a>
        );
      })}
    </nav>
  );
}
