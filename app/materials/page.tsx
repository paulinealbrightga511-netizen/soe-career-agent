import fs from "node:fs";
import path from "node:path";
import MaterialCheck, { type Result } from "@/components/material-check";
import { checkMaterials, type FileInfo } from "@/lib/materials";
import { listJobs } from "@/lib/queries";

export const dynamic = "force-dynamic";

const SAMPLES = ["简历-张同学.docx", "成绩单-2026.docx"];

export default async function MaterialsPage({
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
  }));

  let initialResult: Result | null = null;
  if (demo === "1" && all.length) {
    const job = all[0];
    const files: FileInfo[] = [];
    for (const name of SAMPLES) {
      const buf = fs.readFileSync(path.join(process.cwd(), "public", "samples", name));
      try {
        const mammoth = await import("mammoth");
        const out = await mammoth.extractRawText({ buffer: buf });
        files.push({ name, size: buf.length, kind: "DOCX", text: out.value.slice(0, 4000) });
      } catch {
        files.push({ name, size: buf.length, kind: "DOCX", error: "无法解析" });
      }
    }
    const r = checkMaterials(job, files, 2027);
    initialResult = {
      ...r,
      jobTitle: job.title,
      files: files.map((f) => ({
        name: f.name,
        size: f.size,
        kind: f.kind,
        chars: f.text?.length ?? 0,
        error: f.error,
      })),
    } as Result;
  }

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 投递材料预检
          </div>
          <h1>投递材料预检</h1>
          <p>
            对照材料清单检查缺件、格式与明显冲突。这是完整性与一致性辅助，不替企业审核资格，也不鉴定证书真伪。
          </p>
        </div>
      </section>
      <section className="container" style={{ paddingTop: 32, paddingBottom: 72 }}>
        <MaterialCheck jobs={jobs} demo={demo === "1"} initialResult={initialResult} initialJobId={job} />
      </section>
    </>
  );
}
