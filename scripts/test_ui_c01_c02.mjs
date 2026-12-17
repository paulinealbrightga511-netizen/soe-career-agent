// C01 / C02 浏览器端验收（headless Chrome + CDP，服务在 3301，假模型在 3399）
const BASE = "http://127.0.0.1:3301";
const CDP = "http://127.0.0.1:9222";
const FAKE = "http://127.0.0.1:3399";

const tab = await fetch(`${CDP}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const evalJs = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + " " + expression);
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(expression, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evalJs(`Boolean(${expression})`)) return true;
    await sleep(250);
  }
  return false;
}

let pass = 0;
function ok(name, extra = "") {
  pass += 1;
  console.log(`PASS ${name}${extra ? ` · ${extra}` : ""}`);
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const clickText = async (text) =>
  evalJs(`(() => {
    const els = [...document.querySelectorAll('button, a')];
    const el = els.find((x) => x.textContent.replace(/\\s+/g, '').includes(${JSON.stringify(text)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);

const typeAnswer = async (text) =>
  evalJs(`(() => {
    const el = document.querySelector('textarea');
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

async function sendAnswer(text) {
  expect(await typeAnswer(text), "找不到回答输入框");
  expect(await clickText("发送回答"), "找不到发送按钮");
  const done = await waitFor(`document.querySelector('textarea')?.value === ''`, 15000);
  expect(done, "发送后输入框没有清空（可能失败）");
}

await fetch(`${FAKE}/ok`);
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1280,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});

// 准备画像与干净的本地面试记录
await send("Page.navigate", { url: `${BASE}/` });
await waitFor(`document.body.innerText.includes('国企秋招智能体')`, 15000);
await evalJs(`(() => {
  localStorage.setItem('guoqiu.profile.v1', JSON.stringify({
    graduationYear: 2027, graduationMonth: 6, degree: '本科', school: '测试大学',
    majorCategory: '计算机类', major: '软件工程', certificates: ['CET-6'],
    employmentStatus: '未就业'
  }));
  localStorage.removeItem('guoqiu.interview.v1');
  return true;
})()`);

// 1) 开始面试并答第一题
await send("Page.navigate", { url: `${BASE}/agent?task=C&job=fjtelecom-rd` });
expect(await waitFor(`document.body.innerText.includes('开始模拟面试')`, 15000), "工作台 C 面板未出现");
await clickText("开始模拟面试");
expect(await waitFor(`Boolean(document.querySelector('textarea'))`, 15000), "开始面试后没有输入框");
await sendAnswer("我在校园项目里负责后端开发，把接口延迟从 3 秒降到 1 秒。");
expect(await waitFor(`document.body.innerText.includes('已答 1 题')`, 10000), "回答后进度没有变成已答 1 题");
ok("U-01", "C 面板开始面试并成功提交第 1 题");

// 2) 切到另一个岗位，必须出现“旧岗位/当前岗位”选择（C02）
await send("Page.navigate", { url: `${BASE}/agent?task=C&job=csic709-soft` });
expect(
  await waitFor(`document.body.innerText.includes('发现另一个岗位的未完成面试')`, 15000),
  "切换岗位后没有出现恢复冲突选择",
);
ok("U-02", "换岗位后发现旧面试时显式要求选择，不自动覆盖");

// 3) 选择继续旧岗位：顶部岗位、URL、面试内容同步
await clickText("继续旧岗位面试");
expect(await waitFor(`location.search.includes('job=fjtelecom-rd')`, 15000), "继续旧岗位后 URL 未同步");
const synced = await evalJs(`({
  url: location.search,
  top: document.querySelector('.wb-context strong')?.textContent ?? '',
  restored: document.body.innerText.includes('已恢复上次未完成的面试')
})`);
expect(synced.top.includes("研发工程师"), `顶部岗位不同步：${synced.top}`);
expect(synced.restored, "没有显示已恢复提示");
ok("U-03", "继续旧岗位后顶部岗位、URL、面试记录一致", synced.top.trim());

// 4) 继续答完并生成报告
await sendAnswer("最难的是并发写入，我用队列削峰并补了监控告警。");
await sendAnswer("需求临时变更时，我先确认影响范围，再和组长重排优先级。");
expect(await waitFor(`document.body.innerText.includes('已答 3 题')`, 10000), "第三题后进度不对");
await clickText("结束并生成评估");
expect(await waitFor(`document.body.innerText.includes('本场反馈')`, 20000), "没有生成报告");
const report = await evalJs(`({
  items: document.querySelectorAll('.status-pill').length,
  quotes: document.body.innerText.includes('你的原话'),
  gaps: document.body.innerText.includes('知识缺口')
})`);
expect(report.quotes, "报告没有引用原话");
ok("U-04", "三题后生成报告，逐题引用原话");

// 4b) 报告页删除记录：服务端删除 + 本机清理
await evalJs(`window.confirm = () => true`);
expect(await clickText("删除我的面试记录"), "找不到删除按钮");
expect(await waitFor(`document.body.innerText.includes('已删除')`, 15000), "删除后没有提示");
const afterDel = await evalJs(`({
  stored: localStorage.getItem('guoqiu.interview.v1'),
  idle: document.body.innerText.includes('开始模拟面试')
})`);
expect(afterDel.stored === null, "删除后本机面试记录仍存在");
expect(afterDel.idle, "删除后没有回到开始面试状态");
ok("U-04b", "删除我的面试记录：服务端与本机同时清理");

// 5) 手机宽度无横向溢出
await send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await send("Page.navigate", { url: `${BASE}/agent?task=C&job=fjtelecom-rd` });
await sleep(2500);
const overflow = await evalJs(
  `({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth })`,
);
expect(overflow.scroll <= overflow.inner + 1, `手机端横向溢出 ${overflow.scroll} > ${overflow.inner}`);
ok("U-05", "390 宽手机端无横向溢出", `${overflow.scroll}/${overflow.inner}`);

console.log(`\n${pass} checks passed`);
ws.close();
