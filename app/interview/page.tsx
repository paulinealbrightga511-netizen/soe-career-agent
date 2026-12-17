import InterviewRoom from "@/components/interview-room";
import { listJobs } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function InterviewPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string; job?: string }>;
}) {
  const { demo, job } = await searchParams;
  const jobs = listJobs().map((j) => ({
    id: j.id,
    title: j.title,
    company_name: j.company_name ?? "",
  }));

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 岗位模拟面试
          </div>
          <h1>岗位模拟面试</h1>
          <p>
            根据岗位要求与你的项目经历出 5–7 道题，追问来自你的回答而不是预写脚本。题目由 AI
            生成，标注“模拟题”，不声称是企业真题。
          </p>
          <p className="note">
            面试记录与报告保存在服务器并绑定当前匿名会话，直到你在报告中点“删除我的面试记录”。
            删除会清除面试记录、报告与结果缓存；服务器备份中的旧副本会按备份周期滞后清理。
          </p>
        </div>
      </section>
      <section className="container" style={{ paddingTop: 32, paddingBottom: 72 }}>
        <InterviewRoom jobs={jobs} demo={demo === "1"} initialJobId={job} />
      </section>
    </>
  );
}
