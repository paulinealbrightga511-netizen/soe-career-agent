import PlanBoard, { type Plan } from "@/components/plan-board";
import { listJobs } from "@/lib/queries";
import { buildPlan } from "@/lib/plan";

export const dynamic = "force-dynamic";

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string; job?: string }>;
}) {
  const { demo, job } = await searchParams;
  const all = listJobs();
  const jobs = all.map((j) => ({
    id: j.id,
    title: j.title,
    company_name: j.company_name ?? "",
    job_family: j.job_family,
  }));

  let initialPlan: Plan | null = null;
  if (demo === "1" && jobs.length >= 2) {
    const picked = jobs.slice(0, 2);
    const p = buildPlan(
      picked.map((j) => ({
        id: j.id,
        title: j.title,
        company_name: j.company_name,
        job_family: j.job_family,
      })),
      120,
    );
    initialPlan = {
      ...p,
      summary: `示例：按每天 120 分钟（留 ${p.bufferMinutes} 分钟机动），把 ${picked.length} 个岗位的 ${p.merged.length} 个知识点排成 7 天。排程由程序计算，未经模型改写；切换时间后会重新排程并提示差异。`,
      aiGenerated: false,
    };
  }

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 跨企业备考
          </div>
          <h1>跨企业备考合并</h1>
          <p>
            最多 3 个目标岗位、未来 7 天。程序按你的时间容量排程，把真正重复的内容合并，企业专项内容单列；放不下的任务会明确列出来，不偷偷加时长。
          </p>
        </div>
      </section>
      <section className="container" style={{ paddingTop: 32, paddingBottom: 72 }}>
        <PlanBoard jobs={jobs} demo={demo === "1"} initialPlan={initialPlan} initialJobId={job} />
      </section>
    </>
  );
}
