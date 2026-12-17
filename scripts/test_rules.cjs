/*
 * v4 整改 A01 / E01 / C03 的纯规则回归。
 * 运行：npm run test:rules  （tsc 编译到 .test-build 后执行）
 * 每个用例输出 编号 / 输入 / 预期 / 实际，失败时进程退出码非 0。
 */
const assert = require("node:assert/strict");
const { evaluate } = require("../.test-build/lib/eligibility.js");
const { checkMaterials, requiredFor, parseMaterialName } = require("../.test-build/lib/materials.js");
const { buildReport } = require("../.test-build/lib/report.js");

let pass = 0;
let fail = 0;

function run(id, name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`PASS ${id} ${name}`);
  } catch (err) {
    fail += 1;
    console.log(`FAIL ${id} ${name}`);
    console.log(`     ${err instanceof Error ? err.message : String(err)}`);
  }
}

function job(over = {}) {
  return {
    id: "test-job",
    campaign_id: "test-campaign",
    title: "测试岗位",
    employer_name: "测试单位",
    job_family: null,
    locations: "福建",
    graduation_years: "2027 届",
    education: "本科及以上",
    majors: ["计算机类"],
    related_majors: [],
    major_note: null,
    headcount: null,
    requirements: [],
    materials: [],
    process: [],
    application_url: null,
    deadline: null,
    deadline_precision: "unknown",
    status: "报名中",
    summary: null,
    checked_at: null,
    job_level: "position",
    review_status: "verified",
    majors_unrestricted: false,
    ...over,
  };
}

function profile(over = {}) {
  return {
    graduationYear: 2027,
    graduationMonth: 6,
    degree: "本科",
    school: "测试大学",
    majorCategory: "计算机类",
    major: "软件工程",
    certificates: [],
    employmentStatus: "未就业",
    ...over,
  };
}

const check = (result, id) => result.checks.find((c) => c.id === id);

// ---------------------------------------------------------------------------
// A01 学历与就业分支
// ---------------------------------------------------------------------------

run("A-01", "博士岗位允许博士、拒绝本科", () => {
  const j = job({ education: "博士" });
  const doctor = evaluate(j, profile({ degree: "博士" }));
  assert.equal(check(doctor, "education").status, "符合");
  const bachelor = evaluate(j, profile({ degree: "本科" }));
  assert.equal(check(bachelor, "education").status, "不符合");
});

run("A-02", "本科、硕士、博士集合包含三者", () => {
  const j = job({ education: "本科、硕士、博士" });
  for (const degree of ["本科", "硕士", "博士"]) {
    assert.equal(check(evaluate(j, profile({ degree })), "education").status, "符合", degree);
  }
});

run("A-03", "2027 届或 2026 届未就业：2027 不附加限制，2026 已就业不符合", () => {
  const j = job({ graduation_years: "2027 届；2026 届未就业" });
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2027, employmentStatus: "已就业" })), "graduation").status,
    "符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, employmentStatus: "未就业" })), "graduation").status,
    "符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, employmentStatus: "已就业" })), "graduation").status,
    "不符合",
  );
});

run("A-04", "2026 届未落实工作单位：已就业不得判符合", () => {
  const j = job({ graduation_years: "2026 届未落实工作单位" });
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, employmentStatus: "已就业" })), "graduation").status,
    "不符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, employmentStatus: "未就业" })), "graduation").status,
    "符合",
  );
});

run("A-05", "日期区间同时要求未就业：两个条件都要满足", () => {
  const j = job({ graduation_years: "2026 年 1 月至 2027 年 7 月毕业且未就业", requirements: [] });
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, graduationMonth: 6, employmentStatus: "未就业" })), "graduation")
      .status,
    "符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, graduationMonth: 6, employmentStatus: "已就业" })), "graduation")
      .status,
    "不符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, graduationMonth: undefined })), "graduation").status,
    "待确认",
  );
});

run("A-06", "缺月份/未知就业/专业不明确返回待确认", () => {
  const j = job({ graduation_years: "2026 届未就业" });
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2026, employmentStatus: "未知" })), "graduation").status,
    "待确认",
  );
  const unclear = job({ education: "大专" });
  assert.equal(check(evaluate(unclear, profile()), "education").status, "待确认");
  const noMajor = job({ majors: [] });
  assert.equal(check(evaluate(noMajor, profile()), "major").status, "待确认");
});

run("A-07", "人工结构化条件优先于自动提取", () => {
  const j = job({
    education: "本科",
    eligibility_rules: JSON.stringify({
      version: "manual-test",
      degree: { kind: "min", min: "硕士" },
      graduation: { branches: [{ years: [2027] }] },
    }),
  });
  const result = evaluate(j, profile({ degree: "本科" }));
  assert.equal(check(result, "education").status, "不符合");
  assert.equal(result.ruleSource, "structured");
});

run("A-08", "区间 + 初次就业（中国银行口径）", () => {
  const j = job({ graduation_years: "2027 届（2026-01-01 至 2027-07-31 毕业且初次就业）" });
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2027, graduationMonth: 6, employmentStatus: "未就业" })), "graduation")
      .status,
    "符合",
  );
  assert.equal(
    check(evaluate(j, profile({ graduationYear: 2027, graduationMonth: 6, employmentStatus: "已就业" })), "graduation")
      .status,
    "不符合",
  );
});

// ---------------------------------------------------------------------------
// E01 材料可选、必需、长描述
// ---------------------------------------------------------------------------

run("E-01", "“英语证书（如有）”未上传不报必需缺失", () => {
  const j = job({ materials: ["英语证书（如有）"] });
  const { items, overall } = checkMaterials(j, [], 2027);
  const item = items.find((x) => x.source === "official");
  assert.ok(item, "可选材料应保留在清单里");
  assert.equal(item.required, false);
  assert.equal(item.status, "可选，未提供");
  assert.notEqual(overall, "发现需补正项目");
});

run("E-02", "明确要求简历而未上传应报缺失", () => {
  const j = job({ materials: ["个人简历"] });
  const { items, overall } = checkMaterials(j, [], 2027);
  const item = items.find((x) => x.source === "official");
  assert.equal(item.required, true);
  assert.equal(item.status, "缺失");
  assert.equal(overall, "发现需补正项目");
});

run("E-03", "超长材料要求不被丢弃", () => {
  const long = "请提供由学校教务部门盖章的本科和研究生阶段完整成绩单原件扫描件";
  const parsed = parseMaterialName(long);
  assert.ok(parsed, "长句应保留");
  assert.equal(parsed.needsReview, true);
  const j = job({ materials: [long] });
  const { items } = checkMaterials(j, [], 2027);
  assert.equal(items.filter((x) => x.source === "official").length, 1);
});

run("E-04", "同名文件不能判为合格", () => {
  const j = job({ materials: ["个人简历"] });
  const { items, overall } = checkMaterials(
    j,
    [{ name: "简历.docx", size: 1200, kind: "DOCX", text: "这是我的课程作业，内容与求职无关。" }],
    2027,
  );
  const item = items.find((x) => x.source === "official");
  assert.equal(item.status, "需人工复核");
  assert.ok(!item.issues.includes("内容合格"));
  assert.equal(overall, "找到疑似文件，内容待确认");
});

run("E-05", "解析失败/截断显示检查限制", () => {
  const j = job({ materials: ["个人简历"] });
  const { items, warnings } = checkMaterials(
    j,
    [
      { name: "简历.pdf", size: 900, kind: "PDF", error: "解析超时", truncated: true },
    ],
    2027,
  );
  const item = items.find((x) => x.source === "official");
  assert.equal(item.status, "需人工复核");
  assert.ok(item.issues.some((s) => s.includes("解析超时")));
  assert.ok(item.issues.some((s) => s.includes("4000")));
  assert.ok(warnings.some((w) => w.includes("4000")));
});

run("E-06", "总评区分未找到/疑似文件/未列明", () => {
  const missing = checkMaterials(job({ materials: ["成绩单"] }), [], 2027);
  assert.equal(missing.overall, "发现需补正项目");
  const noOfficial = checkMaterials(job({ materials: ["以官网为准"] }), [], 2027);
  assert.equal(noOfficial.overall, "公告未列明材料，以下为通用建议");
  const matched = checkMaterials(
    job({ materials: ["成绩单"] }),
    [{ name: "成绩单.pdf", size: 900, kind: "PDF", text: "高等数学 90 分，大学英语 85 分。" }],
    2027,
  );
  assert.equal(matched.overall, "找到疑似文件，内容待确认");
});

run("E-07", "官方材料与通用建议去重", () => {
  const { items } = requiredFor(job({ materials: ["个人简历"] }));
  assert.equal(items.filter((x) => x.name === "个人简历").length, 1);
  assert.equal(items.find((x) => x.name === "个人简历").source, "official");
});

// ---------------------------------------------------------------------------
// C03 报告引用与未回答题目
// ---------------------------------------------------------------------------

const plan = [
  { id: "q1", text: "介绍项目" },
  { id: "q2", text: "讲一次冲突" },
  { id: "q3", text: "为什么选这个岗位" },
];
const answers = new Map([
  ["q1", ["我在校园项目里负责后端，把延迟从 3 秒降到 1 秒。"]],
  ["q2", ["需求临时变更时，我先确认影响范围再和组长重排优先级。"]],
]);

run("C-01", "有效引用保留模型判定", () => {
  const report = buildReport({
    plan,
    answeredQids: ["q1", "q2"],
    answersByQid: answers,
    model: {
      overall: "整体可用",
      items: [
        { qid: "q1", verdict: "证据充分", quote: "把延迟从 3 秒降到 1 秒", comment: "有结果" },
      ],
    },
    fallbackOverall: "fallback",
  });
  const item = report.items.find((x) => x.qid === "q1");
  assert.equal(item.verdict, "证据充分");
  assert.equal(item.quote, "把延迟从 3 秒降到 1 秒");
});

run("C-02", "引用不到原话降为需补充", () => {
  const report = buildReport({
    plan,
    answeredQids: ["q1", "q2"],
    answersByQid: answers,
    model: {
      items: [
        { qid: "q1", verdict: "证据充分", quote: "我独立完成了整个系统架构", comment: "架构能力强" },
      ],
    },
    fallbackOverall: "fallback",
  });
  const item = report.items.find((x) => x.qid === "q1");
  assert.equal(item.verdict, "需补充");
  assert.equal(item.quote, "");
  assert.ok(item.comment.includes("证据不足"));
});

run("C-03", "未回答题目不输出确定评价", () => {
  const report = buildReport({
    plan,
    answeredQids: ["q1", "q2"],
    answersByQid: answers,
    model: {
      items: [{ qid: "q3", verdict: "证据充分", quote: "为什么选这个岗位", comment: "动机清晰" }],
    },
    fallbackOverall: "fallback",
  });
  assert.equal(report.items.some((x) => x.qid === "q3"), false);
});

run("C-04", "重复 qid 去重、缺失 qid 补人工复核项", () => {
  const report = buildReport({
    plan,
    answeredQids: ["q1", "q2"],
    answersByQid: answers,
    model: {
      items: [
        { qid: "q1", verdict: "部分充分", quote: "延迟从 3 秒降到 1 秒", comment: "有数据" },
        { qid: "q1", verdict: "证据充分", quote: "校园项目", comment: "重复" },
      ],
    },
    fallbackOverall: "fallback",
  });
  assert.equal(report.items.filter((x) => x.qid === "q1").length, 1);
  assert.equal(report.items.find((x) => x.qid === "q2").verdict, "需补充");
});

run("C-05", "引用只差标点/空白仍算有效", () => {
  const report = buildReport({
    plan,
    answeredQids: ["q1", "q2"],
    answersByQid: answers,
    model: {
      items: [{ qid: "q1", verdict: "部分充分", quote: "延迟 从3秒降到1秒", comment: "有数据" }],
    },
    fallbackOverall: "fallback",
  });
  assert.equal(report.items.find((x) => x.qid === "q1").verdict, "部分充分");
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
