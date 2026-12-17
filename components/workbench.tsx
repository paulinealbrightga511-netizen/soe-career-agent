"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Workspace, { type JobOption } from "./workspace";
import ChangePanel, { type EventOption } from "./change-panel";
import InterviewRoom from "./interview-room";
import PlanBoard from "./plan-board";
import MaterialCheck from "./material-check";
import { currentJob, rememberJob } from "./job-context";
import { PROFILE_KEY } from "./profile-form";
import {
  newRunId,
  readTaskContext,
  readTaskState,
  taskFromUrl,
  writeTaskContext,
  type TaskContext,
  type TaskId,
} from "./task-store";

const TABS = [
  { id: "A", label: "资格核对", hint: "这个岗位我能不能报" },
  { id: "B", label: "变化影响", hint: "公告改了，对我有什么影响" },
  { id: "C", label: "模拟面试", hint: "按岗位练一轮" },
  { id: "D", label: "备考计划", hint: "把几个岗位排进 7 天" },
  { id: "E", label: "材料预检", hint: "投递前查缺件" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function profileVersionOf(): number {
  try {
    const raw = localStorage.getItem(PROFILE_KEY) ?? "";
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) | 0;
    return Math.abs(h);
  } catch {
    return 0;
  }
}

export default function Workbench({
  jobs,
  events,
  demo = false,
  initialJobId,
}: {
  jobs: JobOption[];
  events: EventOption[];
  demo?: boolean;
  initialJobId?: string;
}) {
  const fallback = initialJobId && jobs.some((j) => j.id === initialJobId) ? initialJobId : jobs[0]?.id ?? "";
  const [ctx, setCtx] = useState<TaskContext>(() => ({
    task: "A",
    activeJobId: fallback,
    selectedJobIds: fallback ? [fallback] : [],
    profileVersion: 0,
    dataMode: demo ? "demo" : "real",
    runId: newRunId(),
    resultVersion: 0,
  }));
  const [visited, setVisited] = useState<Set<TabId>>(() => new Set<TabId>(["A"]));
  const [notice, setNotice] = useState("");
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const fromUrl = taskFromUrl();
    const stored = readTaskContext();
    const legacy = readTaskState();
    const task = fromUrl?.task ?? stored?.task ?? legacy?.task ?? "A";
    const wanted = [fromUrl?.jobId, stored?.activeJobId, legacy?.jobId, fallback].find(
      (id) => id && jobs.some((j) => j.id === id),
    );
    const activeJobId = wanted ?? fallback;
    const storedSelected = (stored?.selectedJobIds ?? []).filter((id) => jobs.some((j) => j.id === id));
    const selectedJobIds = (storedSelected.length ? storedSelected : activeJobId ? [activeJobId] : []).slice(0, 3);
    setCtx((prev) => ({
      ...prev,
      task,
      activeJobId,
      selectedJobIds,
      dataMode: demo ? "demo" : "real",
      runId: stored?.runId ?? prev.runId,
    }));
    setVisited(new Set<TabId>([task]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, demo, fallback]);

  useEffect(() => {
    const sync = () => {
      const v = profileVersionOf();
      setCtx((prev) => {
        if (prev.profileVersion === v) return prev;
        // 首次挂载只是把 0 补成真实版本，不算“上下文变化”；之后画像变更才让旧结果过期。
        const changed = prev.profileVersion !== 0;
        const next = {
          ...prev,
          profileVersion: v,
          resultVersion: changed ? prev.resultVersion + 1 : prev.resultVersion,
        };
        writeTaskContext(next);
        return next;
      });
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  function update(patch: Partial<TaskContext>) {
    setCtx((prev) => {
      const next = { ...prev, ...patch };
      writeTaskContext(next);
      return next;
    });
  }

  const current = useMemo(() => jobs.find((j) => j.id === ctx.activeJobId), [jobs, ctx.activeJobId]);

  function selectTab(id: TabId) {
    update({ task: id });
    setVisited((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }

  function changeJob(id: string) {
    if (id === ctx.activeJobId) return;
    const prev = current;
    const next = jobs.find((j) => j.id === id);
    rememberJob(id);
    update({
      activeJobId: id,
      selectedJobIds: ctx.selectedJobIds.length ? ctx.selectedJobIds : [id],
      resultVersion: ctx.resultVersion + 1,
      runId: newRunId(),
    });
    if (prev) {
      setNotice(
        `岗位已切换到「${next?.title ?? id}」。${prev.title} 的旧结果会保留并标注“已过期”，不会当成本岗位结论。`,
      );
    }
  }

  function changeSelected(ids: string[]) {
    update({ selectedJobIds: Array.from(new Set(ids)).slice(0, 3) });
  }

  return (
    <div>
      <div className="wb-tabs" role="tablist" aria-label="五项能力">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={ctx.task === t.id}
            className={`wb-tab${ctx.task === t.id ? " active" : ""}`}
            onClick={() => selectTab(t.id)}
          >
            <span className="wb-tab-name">{t.label}</span>
            <span className="wb-tab-hint">{t.hint}</span>
          </button>
        ))}
      </div>

      <div className="wb-context">
        <span>当前岗位</span>
        <strong>{current ? `${current.company_name}｜${current.title}` : "未选择"}</strong>
        <a href={current ? `/jobs/${current.id}` : "/jobs"}>查看原文</a>
        {demo && <span className="badge badge-amber">演示模式 · 虚构画像/模拟变更</span>}
        {!demo && (
          <span className="badge" title="岗位或画像变化会让旧结果标为过期">
            上下文 v{ctx.resultVersion}
          </span>
        )}
      </div>

      {notice && (
        <div className="toast toast-info wb-notice">
          <span>{notice}</span>
          <button type="button" className="wb-notice-x" onClick={() => setNotice("")} aria-label="关闭提示">
            ×
          </button>
        </div>
      )}

      <div className="wb-panel">
        {visited.has("A") && (
          <div hidden={ctx.task !== "A"}>
            <Workspace
              jobs={jobs}
              demo={demo}
              activeJobId={ctx.activeJobId}
              profileVersion={ctx.profileVersion}
              contextVersion={ctx.resultVersion}
              onJobChange={changeJob}
            />
          </div>
        )}
        {visited.has("B") && (
          <div hidden={ctx.task !== "B"}>
            <ChangePanel
              events={events}
              demo={demo}
              job={
                current
                  ? {
                      id: current.id,
                      title: current.title,
                      company_name: current.company_name,
                      campaign_id: current.campaign_id ?? "",
                    }
                  : null
              }
            />
          </div>
        )}
        {visited.has("C") && (
          <div hidden={ctx.task !== "C"}>
            <InterviewRoom
              key={`C-${ctx.activeJobId}`}
              jobs={jobs}
              initialJobId={ctx.activeJobId}
              onJobChange={changeJob}
            />
          </div>
        )}
        {visited.has("D") && (
          <div hidden={ctx.task !== "D"}>
            <PlanBoard
              jobs={jobs.map((j) => ({
                id: j.id,
                title: j.title,
                company_name: j.company_name,
                job_family: j.job_family ?? null,
              }))}
              activeJobId={ctx.activeJobId}
              selectedJobIds={ctx.selectedJobIds}
              onSelectedChange={changeSelected}
              contextVersion={ctx.resultVersion}
            />
          </div>
        )}
        {visited.has("E") && (
          <div hidden={ctx.task !== "E"}>
            <MaterialCheck
              jobs={jobs}
              demo={demo}
              activeJobId={ctx.activeJobId}
              onJobChange={changeJob}
            />
          </div>
        )}
      </div>

      <p className="note" style={{ marginTop: 16 }}>
        五个任务共用同一个岗位与画像；切换岗位不会删除旧结果，但旧结果会标注“已过期”，需要重新核对。
      </p>
    </div>
  );
}

export { currentJob };
