/*
 * P0 接口回归（Q01 / C01 / C02 / C03）。
 * 前置：
 *   1) 启动 scripts/fake_llm.cjs（127.0.0.1:3399）
 *   2) 用临时库启动 next start，环境变量：
 *      DATABASE_PATH=...\_tmp\p0-test.db
 *      SESSION_SECRET=test-secret
 *      DEEPSEEK_API_KEY=test-key
 *      DEEPSEEK_BASE_URL=http://127.0.0.1:3399
 * 运行：node scripts/test_p0_api.cjs
 */
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");

const BASE = process.env.BASE_URL || "http://127.0.0.1:3301";
const DB_PATH = process.env.TEST_DB_PATH || path.join(process.cwd(), "_tmp", "p0-test.db");
const FAKE = "http://127.0.0.1:3399";
// 每次运行用独立测试 IP，避免重复跑时撞到按 IP 的限流桶。
const RUN_IP = `10.99.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`;

let passed = 0;
function ok(id, name, extra = "") {
  passed += 1;
  console.log(`PASS ${id} ${name}${extra ? ` · ${extra}` : ""}`);
}
function expect(cond, msg) {
  assert.ok(cond, msg);
}

class Jar {
  constructor() {
    this.cookies = new Map();
  }
  absorb(res) {
    const list =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];
    for (const line of list) {
      const pair = String(line).split(";")[0];
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function request(pathname, { method = "GET", body, jar, form, ip } = {}) {
  const headers = {};
  if (jar && jar.cookies.size) headers.cookie = jar.header();
  headers["x-forwarded-for"] = ip || RUN_IP;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload, redirect: "manual" });
  if (jar) jar.absorb(res);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, headers: res.headers, text, data };
}

function dbOne(sql, ...params) {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    return db.prepare(sql).get(...params);
  } finally {
    db.close();
  }
}

async function waitForServer() {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/`, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("服务未在 90 秒内就绪");
}

function insertPendingJob() {
  const db = new DatabaseSync(DB_PATH);
  try {
    const campaign = db.prepare("SELECT id FROM campaigns ORDER BY id LIMIT 1").get();
    expect(campaign, "缺少可用的 campaign");
    db.prepare(
      `INSERT OR REPLACE INTO jobs
       (id, campaign_id, title, employer_name, job_family, locations, graduation_years, education,
        majors, related_majors, major_note, headcount, requirements_json, materials_json, process_json,
        application_url, deadline, deadline_precision, status, review_status, summary, checked_at,
        job_level, majors_unrestricted, eligibility_rules)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      "q01-pending-test",
      campaign.id,
      "待审核测试岗位 Q01",
      "测试单位",
      "技术类",
      "福州",
      "2027 届",
      "本科及以上",
      JSON.stringify(["计算机类"]),
      JSON.stringify([]),
      null,
      "1",
      JSON.stringify(["2027 届本科及以上"]),
      JSON.stringify(["个人简历"]),
      JSON.stringify([]),
      null,
      null,
      "unknown",
      "报名中",
      "pending",
      "仅供测试，不应出现在任何公开入口。",
      "2026-10-31",
      "position",
      0,
      null,
    );
  } finally {
    db.close();
  }
}

const PROFILE = {
  graduationYear: 2027,
  graduationMonth: 6,
  degree: "本科",
  school: "测试大学",
  majorCategory: "计算机类",
  major: "软件工程",
  certificates: ["CET-6"],
  employmentStatus: "未就业",
};

const ANSWERS = [
  "我在校园项目里负责后端开发，把接口平均延迟从 3 秒降到 1 秒，并补了监控告警。",
  "最难的是并发写入。我先把热点数据拆表，再用队列削峰，压测时错误率降到千分之一。",
  "需求临时变更时，我先确认影响范围和截止时间，把必须砍的功能列出来，再和组长重排优先级。",
];

async function startInterview(jar, jobId = "fjtelecom-rd") {
  const res = await request("/api/interview/start", {
    method: "POST",
    jar,
    body: { jobId, profile: PROFILE },
  });
  expect(res.status === 200, `开始面试失败：${res.status} ${res.text.slice(0, 200)}`);
  return res.data;
}

async function answer(jar, session, text, requestId) {
  return request("/api/interview/answer", {
    method: "POST",
    jar,
    body: {
      sessionId: session.sessionId,
      answer: text,
      requestId,
      expectedQuestionId: session.questionId,
      expectedRevision: session.revision,
    },
  });
}

async function main() {
  await waitForServer();
  // 触发种子后再插入待审核记录。
  await request("/");
  await new Promise((r) => setTimeout(r, 300));
  insertPendingJob();

  // -------------------------------------------------------------------------
  // Q01 公开查询统一
  // -------------------------------------------------------------------------
  const jobsPage = await request("/jobs");
  expect(jobsPage.status === 200, "岗位库页面应可访问");
  expect(!jobsPage.text.includes("待审核测试岗位 Q01"), "岗位库不得出现 pending 记录");
  const plain = jobsPage.text.replace(/\\/g, "");
  const countMatch = plain.match(/"children":\[(\d+)," 条具体岗位 · ",(\d+)," 条招聘方向/);
  expect(countMatch, "岗位库应渲染具体岗位/方向计数");
  expect(countMatch[1] === "15", `具体岗位数应为 15，实际 ${countMatch[1]}`);
  expect(countMatch[2] === "11", `招聘方向数应为 11，实际 ${countMatch[2]}`);
  ok("Q-01", "列表不暴露 pending，统计口径一致");

  const pendingDetail = await request("/jobs/q01-pending-test");
  expect(pendingDetail.status === 404, `pending 详情应 404，实际 ${pendingDetail.status}`);
  ok("Q-02", "直接按 ID 访问 pending 详情返回 404");

  const pendingElig = await request("/api/eligibility", {
    method: "POST",
    jar: new Jar(),
    body: { jobId: "q01-pending-test", profile: PROFILE },
  });
  expect(pendingElig.status === 404, `pending 资格接口应 404，实际 ${pendingElig.status}`);
  ok("Q-03", "资格接口不能绕过公开规则");

  const pendingStart = await request("/api/interview/start", {
    method: "POST",
    jar: new Jar(),
    body: { jobId: "q01-pending-test", profile: PROFILE },
  });
  expect(pendingStart.status === 404, `pending 面试接口应 404，实际 ${pendingStart.status}`);
  ok("Q-04", "面试接口不能绕过公开规则");

  const fd = new FormData();
  fd.set("jobId", "q01-pending-test");
  fd.set("year", "2027");
  const pendingMat = await request("/api/materials/check", {
    method: "POST",
    jar: new Jar(),
    form: fd,
  });
  expect(pendingMat.status === 404, `pending 材料接口应 404，实际 ${pendingMat.status}`);
  ok("Q-05", "材料接口不能绕过公开规则");

  const verified = await request("/jobs/fjtelecom-rd");
  expect(verified.status === 200 && verified.text.includes("研发工程师"), "已审核岗位详情应可访问");
  const direction = await request("/jobs/cnd-2027-supply");
  expect(direction.status === 200 && direction.text.includes("招聘方向"), "招聘方向详情应可访问并标注");
  ok("Q-06", "已审核岗位与招聘方向仍公开");

  // -------------------------------------------------------------------------
  // A01 真实种子数据的资格判断
  // -------------------------------------------------------------------------
  const elig = (jobId, profile, ip) =>
    request("/api/eligibility", { method: "POST", jar: new Jar(), ip, body: { jobId, profile } });
  const checkOf = (res, id) => (res.data?.checks ?? []).find((c) => c.id === id);

  const doctorJob = await elig("csic709-sys", { ...PROFILE, degree: "本科" }, "10.0.0.11");
  expect(doctorJob.status === 200, `博士岗位资格接口失败：${doctorJob.status}`);
  expect(checkOf(doctorJob, "education")?.status === "不符合", "博士岗位不应接受本科");
  ok("A-API-01", "博士岗位拒绝本科（真实种子）");

  const bocBusy = await elig(
    "boc-soft-it",
    { ...PROFILE, graduationYear: 2026, graduationMonth: 6, employmentStatus: "已就业" },
    "10.0.0.12",
  );
  expect(checkOf(bocBusy, "graduation")?.status === "不符合", "中行区间+初次就业不应接受已就业");
  const bocFree = await elig(
    "boc-soft-it",
    { ...PROFILE, graduationYear: 2026, graduationMonth: 6, employmentStatus: "未就业" },
    "10.0.0.13",
  );
  expect(checkOf(bocFree, "graduation")?.status === "符合", "中行区间内未就业应判符合");
  ok("A-API-02", "中行日期区间 + 初次就业按 allOf 判断");

  const cmccBusy = await elig(
    "cmcc-2027-tech",
    { ...PROFILE, graduationYear: 2026, graduationMonth: 6, employmentStatus: "已就业" },
    "10.0.0.14",
  );
  expect(checkOf(cmccBusy, "graduation")?.status === "不符合", "移动 2026 届已就业不应符合");
  const cmccFree = await elig(
    "cmcc-2027-tech",
    { ...PROFILE, graduationYear: 2026, graduationMonth: 6, employmentStatus: "未就业" },
    "10.0.0.15",
  );
  expect(checkOf(cmccFree, "graduation")?.status === "符合", "移动 2026 届未就业应判符合");
  const cmcc2027Busy = await elig(
    "cmcc-2027-tech",
    { ...PROFILE, graduationYear: 2027, employmentStatus: "已就业" },
    "10.0.0.16",
  );
  expect(checkOf(cmcc2027Busy, "graduation")?.status === "符合", "移动 2027 届不应被附加未就业限制");
  ok("A-API-03", "2027 届/2026 届未就业分支按 anyOf 判断");

  // -------------------------------------------------------------------------
  // E01 材料接口：官方清单解析、可选/必需与去重
  // -------------------------------------------------------------------------
  const fs = require("node:fs");
  const samplePath = path.join(process.cwd(), "public", "samples", "成绩单-2026.docx");
  if (fs.existsSync(samplePath)) {
    const fd2 = new FormData();
    fd2.set("jobId", "sgit-ai");
    fd2.set("year", "2027");
    fd2.append("files", new File([fs.readFileSync(samplePath)], "成绩单-2026.docx"));
    const mat = await request("/api/materials/check", { method: "POST", jar: new Jar(), form: fd2, ip: "10.0.0.21" });
    expect(mat.status === 200, `材料接口失败：${mat.status} ${mat.text.slice(0, 120)}`);
    const official = (mat.data.items ?? []).filter((x) => x.source === "official");
    const transcript = official.find((x) => x.name.includes("成绩单"));
    expect(transcript?.status === "需人工复核", "同名成绩单只能判疑似文件，不能判合格");
    expect(mat.data.overall === "发现需补正项目", "其他必需材料缺失时应报需补正");
    ok("E-API-01", "材料接口按官方清单判缺件，同名文件不判合格");
  } else {
    console.log("SKIP E-API-01 示例材料不存在");
  }

  // -------------------------------------------------------------------------
  // S03 首次会话 / start 回放
  // -------------------------------------------------------------------------
  const jarE = new Jar();
  const boot = await request("/api/session", { jar: jarE });
  expect(boot.status === 200 && boot.data.established === true, "会话引导应建立新会话");
  expect(jarE.cookies.size > 0, "会话引导应下发 Cookie");
  const startBody = { jobId: "fjtelecom-rd", profile: PROFILE };
  const st1 = await request("/api/interview/start", { method: "POST", jar: jarE, body: startBody });
  const st2 = await request("/api/interview/start", { method: "POST", jar: jarE, body: startBody });
  expect(st1.status === 200 && st2.status === 200, "start 两次都应 200");
  expect(st2.headers.get("x-idempotent-replay") === "1", "第二次 start 应走幂等回放");
  expect(st2.data.sessionId === st1.data.sessionId, "回放必须返回同一场面试，不能新建");
  expect(st2.data.question === st1.data.question, "回放题目应一致");
  const bootAgain = await request("/api/session", { jar: jarE });
  expect(bootAgain.data.established === false, "已有会话时不应重复建立");
  ok("S-03a", "先建会话再 start，重试回放同一场面试");

  const jarF = new Jar();
  await request("/api/session", { jar: jarF });
  const st3 = await request("/api/interview/start", { method: "POST", jar: jarF, body: startBody });
  expect(st3.data.sessionId !== st1.data.sessionId, "不同会话同画像必须拿到不同面试");
  ok("S-03b", "不同会话相同画像拿到不同面试 ID");

  // -------------------------------------------------------------------------
  // C01 版本推进 / 重试 / 多标签
  // -------------------------------------------------------------------------
  const jarA = new Jar();
  const sA = await startInterview(jarA);
  expect(sA.revision === 0 && sA.questionId === "q1", "开始面试应返回 revision=0 / q1");

  const r1 = `r-${sA.sessionId}-1`;
  const a1 = await answer(jarA, sA, ANSWERS[0], r1);
  expect(a1.status === 200, `第一次回答失败：${a1.status} ${a1.text.slice(0, 200)}`);
  expect(a1.data.type === "next" && a1.data.revision === 1, "回答后版本应 +1 并进入下一题");
  ok("C-01", "回答推进一次，返回新 revision / questionId");

  const replay = await answer(jarA, sA, ANSWERS[0], r1);
  expect(replay.status === 200, "同一 requestId 重试应回放结果");
  expect(replay.headers.get("x-idempotent-replay") === "1", "重试响应应带回放标记");
  ok("C-02", "响应丢失后用同一 requestId 重试，原样回放");

  const stale = await answer(jarA, sA, ANSWERS[1], `r-${sA.sessionId}-stale`);
  expect(stale.status === 409 && stale.data.code === "stale", "旧 revision 应 409 stale");
  ok("C-03", "旧版本（多标签/慢请求）被拒绝，不重复记回答");

  const conflict = await request("/api/interview/answer", {
    method: "POST",
    jar: jarA,
    body: {
      sessionId: sA.sessionId,
      answer: "同一个 requestId 但内容不同",
      requestId: r1,
      expectedQuestionId: "q1",
      expectedRevision: 0,
    },
  });
  expect(conflict.status === 409, `同一 requestId 不同内容应冲突，实际 ${conflict.status}`);
  ok("C-04", "同一 requestId 携带不同内容返回冲突，不回放旧答案");

  const stateAfter1 = await request(`/api/interview/state?id=${encodeURIComponent(sA.sessionId)}`, { jar: jarA });
  expect(stateAfter1.status === 200, "状态接口应可读");
  expect(stateAfter1.data.answered === 1, `重试/冲突后回答数应仍为 1，实际 ${stateAfter1.data.answered}`);
  expect(stateAfter1.data.jobId === "fjtelecom-rd" && stateAfter1.data.jobTitle, "状态应带岗位上下文");
  expect(typeof stateAfter1.data.revision === "number", "状态应带 revision");
  ok("C-05", "状态恢复带 jobId / jobTitle / revision，重试不增加回答数");

  const q2 = {
    sessionId: sA.sessionId,
    questionId: stateAfter1.data.currentQuestionId,
    revision: stateAfter1.data.revision,
  };
  const [c1, c2] = await Promise.all([
    answer(jarA, q2, ANSWERS[1], `r-${sA.sessionId}-race-1`),
    answer(jarA, { ...q2, questionId: q2.questionId }, ANSWERS[1], `r-${sA.sessionId}-race-2`),
  ]);
  const statuses = [c1.status, c2.status].sort();
  expect(statuses[0] === 200 && statuses[1] === 409, `并发双击应一成一拒，实际 ${statuses.join(",")}`);
  ok("C-06", "并发双击只有一次推进");

  const stateAfter2 = await request(`/api/interview/state?id=${encodeURIComponent(sA.sessionId)}`, { jar: jarA });
  expect(stateAfter2.data.answered === 2, `并发后应只有 2 条回答，实际 ${stateAfter2.data.answered}`);
  const a3 = await answer(
    jarA,
    { sessionId: sA.sessionId, questionId: stateAfter2.data.currentQuestionId, revision: stateAfter2.data.revision },
    ANSWERS[2],
    `r-${sA.sessionId}-3`,
  );
  expect(a3.status === 200, `第三题回答失败：${a3.status}`);
  ok("C-07", "顺序回答第三题成功");

  // 跨会话访问：B 不能读 A 的面试。
  const jarC = new Jar();
  const cross = await request(`/api/interview/state?id=${encodeURIComponent(sA.sessionId)}`, { jar: jarC });
  expect(cross.status === 404, "其他会话读取面试应 404");
  const crossAnswer = await request("/api/interview/answer", {
    method: "POST",
    jar: jarC,
    body: {
      sessionId: sA.sessionId,
      answer: "跨会话提交",
      requestId: `r-${sA.sessionId}-cross`,
      expectedQuestionId: "q1",
      expectedRevision: 0,
    },
  });
  expect(crossAnswer.status === 404, "其他会话提交回答应 404");
  ok("C-08", "跨会话读写被拒绝");

  // 追问不能被算成“多答了一题”：answered 口径必须是不同题目数。
  const jarD = new Jar();
  const sD = await startInterview(jarD);
  const short = await answer(jarD, sD, "做过项目", `r-${sD.sessionId}-short`);
  expect(short.status === 200 && short.data.type === "followup", "短回答应触发追问");
  expect(short.data.answered === 1, `追问后 answered 应为 1 题，实际 ${short.data.answered}`);
  const follow = await answer(
    jarD,
    { sessionId: sD.sessionId, questionId: short.data.questionId, revision: short.data.revision },
    "我在项目里负责后端接口和数据库设计，最终把延迟降到 1 秒以内。",
    `r-${sD.sessionId}-short-2`,
  );
  expect(follow.status === 200, "追问后的回答应成功");
  expect(follow.data.answered === 1, `同一题追问不应增加题目数，实际 ${follow.data.answered}`);
  const stateD = await request(`/api/interview/state?id=${encodeURIComponent(sD.sessionId)}`, { jar: jarD });
  expect(stateD.data.answered === 1, "状态接口的 answered 也必须是题目数");
  ok("C-08b", "追问轮次不计入已答题目数（接口/状态一致）");

  // -------------------------------------------------------------------------
  // C03 报告成功 / 失败 / 重试
  // -------------------------------------------------------------------------
  const finishA = await request("/api/interview/finish", {
    method: "POST",
    jar: jarA,
    body: { sessionId: sA.sessionId },
  });
  expect(finishA.status === 200, `报告生成失败：${finishA.status} ${finishA.text.slice(0, 200)}`);
  expect(finishA.data.reportStatus === "ready", "成功后报告状态应为 ready");
  expect(finishA.data.report.items.length === 3, `应只评估 3 道已答题目，实际 ${finishA.data.report.items.length}`);
  expect(
    finishA.data.report.items.every((it) => it.quote && it.verdict === "证据充分"),
    "假模型给出有效引用时保留判定",
  );
  const doneState = await request(`/api/interview/state?id=${encodeURIComponent(sA.sessionId)}`, { jar: jarA });
  expect(doneState.data.status === "finished" && doneState.data.report, "结束后状态应为 finished 且有报告");
  const finishAgain = await request("/api/interview/finish", {
    method: "POST",
    jar: jarA,
    body: { sessionId: sA.sessionId },
  });
  expect(finishAgain.status === 200 && finishAgain.data.report, "重复结束应回放报告");
  ok("C-09", "报告成功生成、只评估已答题目、重复结束回放");

  // 失败路径：模型 500 -> failed，可重试，回答不丢。
  const jarB = new Jar();
  const sB = await startInterview(jarB);
  let cur = sB;
  for (let i = 0; i < 3; i++) {
    const res = await answer(jarB, cur, ANSWERS[i], `r-${sB.sessionId}-${i}`);
    expect(res.status === 200, `B 会话第 ${i + 1} 题回答失败：${res.status}`);
    cur = {
      sessionId: sB.sessionId,
      questionId: res.data.questionId,
      revision: res.data.revision,
    };
  }

  await fetch(`${FAKE}/fail`);
  const failFinish = await request("/api/interview/finish", {
    method: "POST",
    jar: jarB,
    body: { sessionId: sB.sessionId },
  });
  expect(failFinish.status === 503, `模型失败应 503，实际 ${failFinish.status}`);
  expect(failFinish.data.reportStatus === "failed", "失败后报告状态应为 failed");
  const failState = await request(`/api/interview/state?id=${encodeURIComponent(sB.sessionId)}`, { jar: jarB });
  expect(failState.data.status === "active", "报告失败不应把面试置为 finished");
  expect(failState.data.reportStatus === "failed" && !failState.data.report, "失败时不应保存正式报告");
  expect(failState.data.answered === 3, "失败后回答数不应丢失");
  ok("C-10", "报告失败：状态 failed、面试仍 active、回答保留");

  const failAgain = await request("/api/interview/finish", {
    method: "POST",
    jar: jarB,
    body: { sessionId: sB.sessionId },
  });
  expect(failAgain.status === 503, "仍失败时应可再次重试，而不是卡在 pending");
  await fetch(`${FAKE}/ok`);
  const retryFinish = await request("/api/interview/finish", {
    method: "POST",
    jar: jarB,
    body: { sessionId: sB.sessionId },
  });
  expect(retryFinish.status === 200, `恢复后重试应成功，实际 ${retryFinish.status}`);
  expect(retryFinish.data.reportStatus === "ready", "重试成功后报告状态应为 ready");
  ok("C-11", "报告失败后可重试成功，不重复记录回答");

  // -------------------------------------------------------------------------
  // S04 删除当前会话的个人记录
  // -------------------------------------------------------------------------
  const jarG = new Jar();
  await request("/api/session", { jar: jarG });
  let curG = await startInterview(jarG);
  for (let i = 0; i < 3; i++) {
    const res = await answer(jarG, curG, ANSWERS[i], `r-${curG.sessionId}-del-${i}`);
    expect(res.status === 200, `删除用例第 ${i + 1} 题回答失败：${res.status}`);
    curG = { sessionId: curG.sessionId, questionId: res.data.questionId, revision: res.data.revision };
  }
  const finG = await request("/api/interview/finish", {
    method: "POST",
    jar: jarG,
    body: { sessionId: curG.sessionId },
  });
  expect(finG.status === 200, `删除用例报告生成失败：${finG.status}`);
  const sidG = jarG.cookies.get("gq_sid").split(".")[0];
  expect(sidG, "缺少会话 sid");
  expect(
    (dbOne("SELECT COUNT(*) AS n FROM interview_sessions WHERE session_id = ?", sidG).n ?? 0) === 1,
    "删除前应有 1 场面试",
  );
  expect(
    (dbOne("SELECT COUNT(*) AS n FROM api_requests WHERE sid = ?", sidG).n ?? 0) >= 1,
    "删除前应有该会话的结果缓存",
  );

  const del = await request("/api/privacy/delete", { method: "POST", jar: jarG, body: {} });
  expect(del.status === 200, `删除接口失败：${del.status}`);
  expect(del.data.deleted.sessions === 1, "应删除 1 场面试");
  const delState = await request(`/api/interview/state?id=${encodeURIComponent(curG.sessionId)}`, {
    jar: jarG,
  });
  expect(delState.status === 404, "删除后状态接口应 404");
  expect(
    (dbOne("SELECT COUNT(*) AS n FROM interview_sessions WHERE session_id = ?", sidG).n ?? 0) === 0,
    "数据库中面试记录应清零",
  );
  expect(
    (dbOne("SELECT COUNT(*) AS n FROM api_requests WHERE sid = ?", sidG).n ?? 0) === 0,
    "结果缓存应按 sid 清零",
  );
  expect(
    (dbOne("SELECT COUNT(*) AS n FROM interview_sessions WHERE id = ?", sA.sessionId).n ?? 0) === 1,
    "删除当前会话不应影响其他会话",
  );
  const delAgain = await request("/api/privacy/delete", { method: "POST", jar: jarG, body: {} });
  expect(delAgain.data.deleted.sessions === 0, "重复删除应为 0，不报错");
  const delAnon = await request("/api/privacy/delete", { method: "POST", jar: new Jar(), body: {} });
  expect(delAnon.status === 200 && delAnon.data.deleted.sessions === 0, "无会话删除应安全返回 0");
  ok("S-04a", "删除面试记录、结果缓存，且不影响其他会话");

  // S05：没有 Content-Length 的 chunked 请求也按实际读取字节拒绝。
  // 放在最后：服务端会 cancel 上传，连接可能被重置，不影响前面的接口用例。
  const big = new Uint8Array(9 * 1024 * 1024);
  const bigStream = new ReadableStream({
    start(controller) {
      controller.enqueue(big);
      controller.enqueue(big);
      controller.close();
    },
  });
  const bigRes = await fetch(`${BASE}/api/materials/check`, {
    method: "POST",
    headers: {
      "content-type": "multipart/form-data; boundary=test",
      "x-forwarded-for": "10.0.0.31",
      connection: "close",
    },
    body: bigStream,
    duplex: "half",
  });
  expect(bigRes.status === 413, `超限上传应 413，实际 ${bigRes.status}`);
  ok("S-05a", "无 Content-Length 的 18MB 请求按实际字节拒绝");

  // 无效引用降级（直接构造：把假模型返回的 quote 改坏不在 HTTP 层做，单测已覆盖）。
  console.log(`\n${passed} checks passed`);
}

main().catch((err) => {
  console.error(`FAIL ${err.message}`);
  process.exit(1);
});
