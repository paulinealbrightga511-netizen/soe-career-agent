// F01 浏览器验收：五个标签共用岗位上下文；旧结果保留并标过期
const BASE = "http://127.0.0.1:3301";
const CDP = "http://127.0.0.1:9222";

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
let pass = 0;
function ok(name, extra = "") {
  pass += 1;
  console.log(`PASS ${name}${extra ? ` · ${extra}` : ""}`);
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const clickText = (text) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll('button, a')].find((x) => x.textContent.replace(/\\s+/g, '').includes(${JSON.stringify(text)}));
    if (!el) return false; el.click(); return true;
  })()`);
const clickTab = (text) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll('.wb-tab')].find((x) => x.textContent.includes(${JSON.stringify(text)}));
    if (!el) return false; el.click(); return true;
  })()`);

async function main() {
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${BASE}/` });
  await waitFor(`document.body.innerText.includes('国企秋招智能体')`);
  await evalJs(`(() => {
    localStorage.setItem('guoqiu.profile.v1', JSON.stringify({
      graduationYear: 2027, graduationMonth: 6, degree: '本科', school: '测试大学',
      majorCategory: '计算机类', major: '软件工程', certificates: [], employmentStatus: '未就业'
    }));
    sessionStorage.removeItem('guoqiu.task.v2');
    sessionStorage.removeItem('guoqiu.task.v1');
    localStorage.removeItem('guoqiu.interview.v1');
    localStorage.removeItem('guoqiu.plan.v1');
    return true;
  })()`);

  await send("Page.navigate", { url: `${BASE}/agent?task=A&job=fjtelecom-rd` });
  expect(await waitFor(`document.body.innerText.includes('开始核对资格')`), "工作台未加载");
  expect(await clickText("开始核对资格"), "找不到核对按钮");
  expect(await waitFor(`document.body.innerText.includes('逐条核对')`, 25000), "资格结果没有出现");
  const top1 = await evalJs(`document.querySelector('.wb-context strong')?.textContent ?? ''`);
  expect(top1.includes("研发工程师"), `初始岗位不对：${top1}`);
  ok("F-01", "能力 A 完成核对，顶部岗位为研发工程师");

  expect(await clickTab("变化影响"), "找不到变化影响标签");
  await sleep(1200);
  const b = await evalJs(`({
    top: document.querySelector('.wb-context strong')?.textContent ?? '',
    label: document.body.innerText.includes('当前岗位：'),
    empty: document.body.innerText.includes('暂无变化记录')
  })`);
  expect(b.top.includes("研发工程师"), `B 顶部岗位不同步：${b.top}`);
  expect(b.label, "B 没有显示当前岗位");
  expect(b.empty, "当前岗位所属批次没有变化时，不应展示其他岗位的事件");
  ok("F-02", "能力 B 接收当前岗位，无相关变化时不借用其他岗位");

  expect(await clickTab("备考计划"), "找不到备考计划标签");
  await sleep(1200);
  const d1 = await evalJs(`document.body.innerText.includes('当前岗位不在备考计划里')`);
  expect(d1 === false, "初始计划应包含当前岗位");
  ok("F-03", "能力 D 选中集合来自任务上下文");

  expect(await clickTab("资格核对"), "找不到资格核对标签");
  await sleep(800);
  await evalJs(`(() => {
    const el = document.querySelector('select[aria-label="选择要核对的岗位"]');
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(el, 'csic709-soft');
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(1200);
  const after = await evalJs(`({
    top: document.querySelector('.wb-context strong')?.textContent ?? '',
    stale: document.body.innerText.includes('这份结果对应的是旧岗位或旧画像'),
    stillResult: document.body.innerText.includes('逐条核对')
  })`);
  expect(after.top.includes("软件工程师"), `切换后顶部岗位不同步：${after.top}`);
  expect(after.stillResult, "旧结果被直接清空了，应该保留并标过期");
  expect(after.stale, "旧结果没有标过期");
  ok("F-04", "切换岗位后旧结果保留并明确标注已过期");

  expect(await clickTab("备考计划"), "找不到备考计划标签");
  await sleep(1000);
  expect(
    await evalJs(`document.body.innerText.includes('当前岗位不在备考计划里')`),
    "计划没有提示当前岗位不在集合里",
  );
  ok("F-05", "计划保留旧岗位集合，但提示当前岗位不在计划里");

  const planButtons = await evalJs(
    `[...document.querySelectorAll('button')].map((b) => b.textContent.replace(/\\s+/g, '')).filter(Boolean)`,
  );
  expect(await clickText("生成7天计划"), `找不到生成计划按钮：${JSON.stringify(planButtons)}`);
  expect(await waitFor(`document.body.innerText.includes('确认并保存计划')`, 25000), "计划没有生成");
  expect(await clickText("确认并保存计划"), "找不到保存计划按钮");
  expect(await waitFor(`document.body.innerText.includes('已保存到本机浏览器')`, 10000), "计划没有保存");
  ok("F-05b", "计划生成并保存成功（程序排程）");

  expect(await clickTab("变化影响"), "找不到变化影响标签");
  await sleep(800);
  const b2 = await evalJs(`document.querySelector('.wb-context strong')?.textContent ?? ''`);
  expect(b2.includes("软件工程师"), `B 没有随上下文切换：${b2}`);
  ok("F-06", "B 顶部岗位随任务上下文更新");

  expect(await clickTab("材料预检"), "找不到材料预检标签");
  await sleep(800);
  const e = await evalJs(`document.querySelector('select#job')?.value ?? ''`);
  expect(e === "csic709-soft", `材料预检岗位未同步：${e}`);
  ok("F-07", "能力 E 接收当前岗位");

  // 对当前岗位重新核对后，过期提示应消失
  expect(await clickTab("资格核对"), "找不到资格核对标签");
  await sleep(500);
  await evalJs(`document.querySelector('.wb-notice-x')?.click()`);
  expect(await clickText("开始核对资格"), "找不到重新核对按钮");
  expect(
    await waitFor(
      `document.body.innerText.includes('逐条核对') && !document.body.innerText.includes('这份结果对应的是旧岗位或旧画像')`,
      25000,
    ),
    "重新核对后仍显示过期",
  );
  ok("F-08", "对当前岗位重新核对后过期提示消失");

  console.log(`\n${pass} checks passed`);
  ws.close();
}
main().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
