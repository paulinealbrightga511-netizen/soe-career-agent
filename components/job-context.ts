export const JOB_KEY = "guoqiu.job.v1";

export function rememberJob(id: string) {
  try {
    localStorage.setItem(JOB_KEY, id);
  } catch {
    /* ignore */
  }
}

export function currentJob(): string | null {
  try {
    return localStorage.getItem(JOB_KEY);
  } catch {
    return null;
  }
}
