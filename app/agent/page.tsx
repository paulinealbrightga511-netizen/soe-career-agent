import Workbench from "@/components/workbench";
import { type EventOption } from "@/components/change-panel";
import { type JobOption } from "@/components/workspace";
import { listJobs } from "@/lib/queries";
import { listChangeEvents } from "@/lib/changes";

export const dynamic = "force-dynamic";

export default async function AgentPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string; job?: string }>;
}) {
  const { demo, job } = await searchParams;

  const jobs: JobOption[] = listJobs().map((j) => ({
    id: j.id,
    title: j.title,
    company_name: j.company_name ?? "",
    campaign_id: j.campaign_id,
    locations: j.locations,
    education: j.education,
    status: j.status,
    majors: j.majors,
    related_majors: j.related_majors,
    deadline: j.deadline,
    job_family: j.job_family,
  }));

  const events: EventOption[] = listChangeEvents().map((e) => ({
    id: e.id,
    campaignId: e.campaign_id,
    title: e.campaign_title ?? "",
    company: e.company_name ?? "",
    createdAt: e.created_at,
    simulated: e.is_simulated === 1,
    diffs: e.diffs ?? [],
    oldLabel: e.old_label ?? "",
    newLabel: e.new_label ?? "",
  }));

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 智能体工作台
          </div>
          <h1>智能体工作台</h1>
          <p>
            五个任务共用一个岗位与画像：资格核对、变化影响、模拟面试、备考计划、材料预检。
            切换任务时，当前岗位会一起带过去，不会默认跳回列表第一个。
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingTop: 26, paddingBottom: 72 }}>
        <Workbench jobs={jobs} events={events} demo={demo === "1"} initialJobId={job} />
      </section>
    </>
  );
}
