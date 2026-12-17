import CompanyList from "@/components/company-list";
import { countByCategory, listCompanies } from "@/lib/queries";

export const dynamic = "force-dynamic";

const CATEGORIES = ["全部", "央企", "福建国企"];

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category } = await searchParams;
  const active = category && CATEGORIES.includes(category) ? category : "全部";
  const companies = listCompanies(active === "全部" ? undefined : active);
  const counts = countByCategory();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  // 传给客户端组件前转成普通对象（node:sqlite 行是 null 原型）
  const rows = companies.map((c) => ({
    id: c.id,
    name: c.name,
    category: c.category,
    region: c.region ?? null,
    recruitment_status: c.recruitment_status,
    checked_date: c.checked_date ?? null,
    priority: c.priority ?? null,
  }));

  return (
    <>
      <section className="page-head">
        <div className="container">
          <div className="breadcrumb">
            <a href="/">首页</a> / 企业目录
          </div>
          <h1>企业目录</h1>
          <p>
            共 {total} 家：央企{" "}
            {counts["央企"] ?? 0} 家、福建国企 {counts["福建国企"] ?? 0}{" "}
            家。目录只记录企业性质证据与归属，不代表当前在招；具体岗位以核验后的公告为准。
          </p>
        </div>
      </section>

      <section className="container" style={{ paddingBottom: 84 }}>
        <div className="filter-bar">
          {CATEGORIES.map((c) => (
            <a
              key={c}
              className={`filter-chip${active === c ? " active" : ""}`}
              href={c === "全部" ? "/companies" : `/companies?category=${encodeURIComponent(c)}`}
            >
              {c}
              {c !== "全部" && (
                <span style={{ opacity: 0.6, marginLeft: 6 }}>
                  {counts[c] ?? 0}
                </span>
              )}
            </a>
          ))}
        </div>

        <p className="jobs-count" style={{ marginTop: 14 }}>
          {companies.length} 家企业{active !== "全部" ? `（${active}）` : ""} · 目录不等于在招
        </p>
        <CompanyList companies={rows} category={active} pageSize={9} />
      </section>
    </>
  );
}
