"use client";

export type TaskId = "A" | "B" | "C" | "D" | "E";

const KEY = "guoqiu.task.v1";
const KEY_V2 = "guoqiu.task.v2";

export type TaskState = { task: TaskId; jobId: string };

/** F01：五个工具共用的唯一任务上下文。 */
export type TaskContext = {
  task: TaskId;
  activeJobId: string;
  selectedJobIds: string[];
  profileVersion: number;
  dataMode: "real" | "demo";
  runId: string;
  resultVersion: number;
};

function isTask(v: unknown): v is TaskId {
  return typeof v === "string" && ["A", "B", "C", "D", "E"].includes(v);
}

export function newRunId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function readTaskContext(): TaskContext | null {
  try {
    const raw = sessionStorage.getItem(KEY_V2);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<TaskContext>;
    if (!isTask(v.task)) return null;
    return {
      task: v.task,
      activeJobId: typeof v.activeJobId === "string" ? v.activeJobId : "",
      selectedJobIds: Array.isArray(v.selectedJobIds)
        ? v.selectedJobIds.filter((x): x is string => typeof x === "string").slice(0, 3)
        : [],
      profileVersion: typeof v.profileVersion === "number" ? v.profileVersion : 0,
      dataMode: v.dataMode === "demo" ? "demo" : "real",
      runId: typeof v.runId === "string" && v.runId ? v.runId : newRunId(),
      resultVersion: typeof v.resultVersion === "number" ? v.resultVersion : 0,
    };
  } catch {
    /* ignore */
  }
  return null;
}

function syncUrl(task: TaskId, jobId: string) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("task", task);
    if (jobId) url.searchParams.set("job", jobId);
    window.history.replaceState(null, "", url.toString());
  } catch {
    /* ignore */
  }
}

export function writeTaskContext(ctx: TaskContext) {
  try {
    sessionStorage.setItem(KEY_V2, JSON.stringify(ctx));
  } catch {
    /* ignore */
  }
  syncUrl(ctx.task, ctx.activeJobId);
}

/** 兼容旧调用（面试恢复）：只更新 task/activeJobId，保留其余上下文。 */
export function writeTaskState(state: TaskState) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
  const current = readTaskContext();
  const next: TaskContext = {
    task: state.task,
    activeJobId: state.jobId,
    selectedJobIds: current?.selectedJobIds ?? [],
    profileVersion: current?.profileVersion ?? 0,
    dataMode: current?.dataMode ?? "real",
    runId: current?.runId ?? newRunId(),
    resultVersion: current?.resultVersion ?? 0,
  };
  writeTaskContext(next);
}

export function readTaskState(): TaskState | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<TaskState>;
    if (isTask(v.task)) {
      return { task: v.task, jobId: typeof v.jobId === "string" ? v.jobId : "" };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function taskFromUrl(): TaskState | null {
  try {
    const p = new URLSearchParams(window.location.search);
    const task = p.get("task");
    const jobId = p.get("job") ?? "";
    if (isTask(task)) return { task, jobId };
  } catch {
    /* ignore */
  }
  return null;
}
