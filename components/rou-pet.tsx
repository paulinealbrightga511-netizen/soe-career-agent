"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; content: string };

const DESKTOP = { boxW: 148, boxH: 108, petW: 70 };
const COMPACT = { boxW: 120, boxH: 96, petW: 56 };

const QUICK = [
  ["核对资格", "/agent"],
  ["看变化", "/changes"],
  ["练面试", "/interview"],
  ["排备考", "/plan"],
  ["查材料", "/materials"],
] as const;

function rand(min: number, max: number) {
  return Math.round(min + Math.random() * Math.max(0, max - min));
}

export default function RouPet() {
  const [mounted, setMounted] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [vw, setVw] = useState(1280);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [dir, setDir] = useState<"left" | "right">("right");
  const [moving, setMoving] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const compact = vw <= 680;
  const { boxW, boxH, petW } = compact ? COMPACT : DESKTOP;
  const petH = Math.round((petW * 72) / 86);

  useEffect(() => {
    setMounted(true);
    setVw(window.innerWidth);
    // 柔柔默认显示；只有用户主动「退出柔柔」后才收起为「显示柔柔」入口。
    const saved = localStorage.getItem("guoqiu.rou.hidden");
    const deepLink = new URLSearchParams(window.location.search).has("rou");
    setHidden(!deepLink && saved === "1");
    setReduceMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Place at the corner (and re-clamp whenever the viewport changes).
  useEffect(() => {
    if (!mounted) return;
    setPos((p) => {
      const maxX = Math.max(8, boxW - petW - 10);
      const maxY = Math.max(30, boxH - petH - 4);
      const isFirst = !ready;
      return {
        x: isFirst ? maxX : Math.min(Math.max(8, p.x), maxX),
        y: isFirst ? maxY : Math.min(Math.max(30, p.y), maxY),
      };
    });
    if (!ready) setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, boxW, boxH, petW, petH]);

  useEffect(() => {
    if (!chatOpen) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, chatOpen]);

  const paused = hidden || menuOpen || chatOpen || hovering || running;

  // Wander inside the corner box.
  useEffect(() => {
    if (!mounted || !ready || paused || reduceMotion) return;
    const id = setInterval(() => {
      if (Math.random() < 0.35) {
        setMoving(false);
        return;
      }
      const nextX = rand(8, boxW - petW - 8);
      const nextY = rand(compact ? 24 : 46, boxH - petH - 2);
      setDir(nextX >= pos.x ? "right" : "left");
      setPos({ x: nextX, y: nextY });
      setMoving(true);
      if (moveTimer.current) clearTimeout(moveTimer.current);
      moveTimer.current = setTimeout(() => setMoving(false), 2500);
    }, 3200);
    return () => {
      clearInterval(id);
      if (moveTimer.current) clearTimeout(moveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, ready, paused, reduceMotion, compact, boxW, boxH, petW, petH]);

  // Run left-right across the bottom of the viewport.
  useEffect(() => {
    if (!running) return;
    let x = 0;
    let d: 1 | -1 = 1;
    setDir("right");
    const maxX = Math.max(0, vw - petW);
    const step = 4.2;
    runTimer.current = setInterval(() => {
      x += d * step;
      if (x >= maxX) {
        x = maxX;
        d = -1;
        setDir("left");
      } else if (x <= 0) {
        x = 0;
        d = 1;
        setDir("right");
      }
      setPos({ x, y: 6 });
    }, 24);
    return () => {
      if (runTimer.current) clearInterval(runTimer.current);
      runTimer.current = null;
    };
  }, [running, vw, petW]);

  // Close panels when clicking outside.
  useEffect(() => {
    if (!menuOpen && !chatOpen) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setChatOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen, chatOpen]);

  const openChat = useCallback(() => {
    setMenuOpen(false);
    setChatOpen(true);
    setMessages((m) =>
      m.length
        ? m
        : [{ role: "assistant", content: "我是柔柔。想先做哪件事？点下面的按钮，或者直接问我。" }],
    );
  }, []);

  // Deep links: ?rou=menu / ?rou=chat / ?rou=run
  useEffect(() => {
    if (!mounted || hidden) return;
    const mode = new URLSearchParams(window.location.search).get("rou");
    if (mode === "chat") openChat();
    if (mode === "menu") setMenuOpen(true);
    if (mode === "run") setRunning(true);
  }, [mounted, hidden, openChat]);

  function stopRun() {
    setRunning(false);
    setMenuOpen(false);
    setMoving(false);
    setDir("right");
    setPos({ x: Math.max(8, boxW - petW - 10), y: Math.max(30, boxH - petH - 4) });
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || sending) return;
    const next: Msg[] = [...messages, { role: "user", content }];
    setMessages(next);
    setDraft("");
    setSending(true);
    try {
      const res = await fetch("/api/pet-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: next.slice(-6),
          sessionId: localStorage.getItem("guoqiu.session.v1") ?? "anon",
        }),
      });
      const data = await res.json();
      setMessages((m) => [
        ...m,
        { role: "assistant", content: res.ok ? data.reply : "我有点累了，稍后再试。五项能力不受影响。" },
      ]);
    } catch {
      setMessages((m) => [...m, { role: "assistant", content: "网络不太好，稍后再试。" }]);
    } finally {
      setSending(false);
    }
  }

  function exitPet() {
    setHidden(true);
    setMenuOpen(false);
    setChatOpen(false);
    setRunning(false);
    localStorage.setItem("guoqiu.rou.hidden", "1");
  }

  function restorePet() {
    setHidden(false);
    localStorage.removeItem("guoqiu.rou.hidden");
  }

  if (!mounted) return null;

  if (hidden) {
    return (
      <button type="button" onClick={restorePet} className="rou-restore" aria-label="显示柔柔" title="显示柔柔">
        显示柔柔
      </button>
    );
  }

  const img = running || chatOpen || menuOpen ? "hover-right.gif" : moving ? `walk-${dir}.gif` : `idle-${dir}.gif`;

  return (
    <div
      ref={rootRef}
      className={`rou-root${running ? " running" : ""}`}
      style={
        running
          ? { width: "100vw", height: petH + 16, right: 0, left: 0, bottom: 0 }
          : { width: boxW, height: boxH }
      }
      onPointerEnter={() => setHovering(true)}
      onPointerLeave={() => setHovering(false)}
    >
      {chatOpen && !running && (
        <div className="rou-chat" role="dialog" aria-label="和柔柔对话">
          <div className="rou-chat-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/rou/hover-right.gif" alt="" width={34} height={29} />
            <div>
              <strong>柔柔</strong>
              <span>站点小助手 · AI 生成内容会标注</span>
            </div>
            <button type="button" className="rou-x" onClick={() => setChatOpen(false)} aria-label="收起对话">
              ×
            </button>
          </div>

          <div className="rou-chat-body" ref={scrollRef}>
            {messages.map((m, i) => (
              <div key={i} className={`rou-msg ${m.role === "user" ? "me" : "her"}`}>
                {m.content}
              </div>
            ))}
            {sending && <div className="rou-msg her">柔柔正在想…</div>}
          </div>

          <div className="rou-quick">
            {QUICK.map(([label, href]) => (
              <a key={href} href={href} className="rou-chip">
                {label}
              </a>
            ))}
          </div>

          <form
            className="rou-input"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="问柔柔一句…"
              aria-label="输入消息"
              maxLength={200}
            />
            <button type="submit" disabled={sending || !draft.trim()}>
              发送
            </button>
          </form>
        </div>
      )}

      {menuOpen && !chatOpen && !running && (
        <div className="rou-menu" role="menu">
          <a href="/agent" role="menuitem">
            进入工作台
          </a>
          <button type="button" role="menuitem" onClick={openChat}>
            和小柔聊两句
          </button>
          <button type="button" role="menuitem" onClick={() => setRunning(true)}>
            让柔柔跑一跑
          </button>
          <button type="button" role="menuitem" onClick={exitPet} className="danger">
            退出柔柔
          </button>
        </div>
      )}

      {running && (
        <button type="button" className="rou-stop" onClick={stopRun}>
          停下，回角落
        </button>
      )}

      <button
        type="button"
        className="rou-pet"
        style={{
          left: running ? pos.x : pos.x,
          top: running ? 6 : pos.y,
          width: petW,
          height: petH,
          transition:
            running || reduceMotion
              ? "none"
              : "left 2.4s ease-in-out, top 2.4s ease-in-out",
        }}
        onClick={() => {
          if (running) {
            stopRun();
            return;
          }
          setChatOpen(false);
          setMenuOpen((v) => !v);
        }}
        aria-label={running ? "让柔柔停下" : "柔柔：打开菜单"}
        title={running ? "点我停下" : "点我：工作台 / 聊天 / 奔跑 / 退出"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/rou/${img}`} alt="柔柔" width={petW} height={petH} draggable={false} />
      </button>
    </div>
  );
}
