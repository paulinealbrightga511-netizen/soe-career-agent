// C03 浏览器端：报告失败 -> 保留回答 -> 重试成功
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
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(expression, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evalJs(`Boolean(${expression})`)) return true;
    await sleep(250);
  }
  return false;
}
const clickText = async (text) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll('button, a')].find((x) => x.textContent.replace(/\\s+/g, '').includes(${JSON.stringify(text)}));
    if (!el) return false; el.click(); return true;
  })()`);
const typeAnswer = async (text) =>
  evalJs(`(() => {
    const el = document.querySelector('textarea'); if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
async function sendAnswer(text) {
  if (!(await typeAnswer(text))) throw new Error("没有输入框");
  if (!(await clickText("发送回答"))) throw new Error("没有发送按钮");
  if (!(await waitFor(`document.querySelector('textarea')?.value === ''`, 15000))) throw new Error("发送失败");
}

async function main() {
  await fetch(`${FAKE}/ok`);
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${BASE}/` });
  await waitFor(`document.body.innerText.includes('国企秋招智能体')`);
  await evalJs(`(() => {
    localStorage.setItem('guoqiu.profile.v1', JSON.stringify({
      graduationYear: 2027, graduationMonth: 6, degree: '本科', school: '测试大学',
      majorCategory: '计算机类', major: '软件工程', certificates: [], employmentStatus: '未就业'
    }));
    localStorage.removeItem('guoqiu.interview.v1');
    return true;
  })()`);
  await send("Page.navigate", { url: `${BASE}/agent?task=C&job=fjtelecom-rd` });
  await waitFor(`document.body.innerText.includes('开始模拟面试')`);
  await clickText("开始模拟面试");
  await waitFor(`Boolean(document.querySelector('textarea'))`);

  const answers = [
    "我在项目里负责后端接口，把平均延迟从 3 秒降到 1 秒。",
    "并发写入时我用队列削峰，压测错误率降到千分之一。",
    "需求变更时先确认影响范围，再和组长重排优先级。",
  ];
  for (const a of answers) await sendAnswer(a);
  if (!(await waitFor(`document.body.innerText.includes('已答 3 题')`))) throw new Error("回答数不对");

  await fetch(`${FAKE}/fail`);
  await clickText("结束并生成评估");
  const failed = await waitFor(`document.body.innerText.includes('报告生成失败')`, 20000);
  console.log(failed ? "PASS U-06 报告失败提示出现" : "FAIL U-06 没有失败提示");
  const state = await evalJs(`({
    retry: document.body.innerText.includes('重试生成评估'),
    answered: document.body.innerText.includes('已答 3 题'),
    report: document.body.innerText.includes('本场反馈')
  })`);
  console.log(
    state.retry && state.answered && !state.report
      ? "PASS U-07 失败后保留回答、可重试、不显示假报告"
      : `FAIL U-07 ${JSON.stringify(state)}`,
  );

  await fetch(`${FAKE}/ok`);
  await clickText("重试生成评估");
  const retried = await waitFor(`document.body.innerText.includes('本场反馈')`, 20000);
  console.log(retried ? "PASS U-08 重试后生成报告" : "FAIL U-08 重试后没有报告");

  if (!(failed && state.retry && state.answered && !state.report && retried)) process.exitCode = 1;
  ws.close();
}
main().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
