/*
 * S05 解析 worker / 上传字节上限回归。
 * 运行：npm run test:rules（会先 tsc 编译到 .test-build）
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parseInWorker, parseStats } = require("../.test-build/lib/parse.js");
const { readBodyLimited, BodyTooLargeError } = require("../.test-build/lib/body.js");

let pass = 0;
let fail = 0;

async function run(id, name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`PASS ${id} ${name}`);
  } catch (err) {
    fail += 1;
    console.log(`FAIL ${id} ${name}`);
    console.log(`     ${err instanceof Error ? err.message : String(err)}`);
  }
}

(async () => {
  const sample = path.join(process.cwd(), "public", "samples", "成绩单-2026.docx");

  await run("S05-01", "DOCX 在 worker 中解析并返回文本", async () => {
    const buf = fs.readFileSync(sample);
    const r = await parseInWorker("DOCX", buf);
    assert.equal(r.error, undefined, `解析失败：${r.error}`);
    assert.ok((r.text ?? "").length > 0, "没有提取到文本");
    assert.ok(typeof r.truncated === "boolean");
  });

  await run("S05-02", "超时会终止 worker 并返回 timedOut", async () => {
    const buf = fs.readFileSync(sample);
    const r = await parseInWorker("DOCX", buf, 20);
    assert.equal(r.timedOut, true, "20ms 内应超时");
    assert.ok((r.error ?? "").includes("超时"), `错误文案不对：${r.error}`);
  });

  await run("S05-03", "并发解析不超过 2 个", async () => {
    const buf = fs.readFileSync(sample);
    await Promise.all(Array.from({ length: 5 }, () => parseInWorker("DOCX", buf)));
    const stats = parseStats();
    assert.ok(stats.peak <= 2, `并发峰值 ${stats.peak} 超过 2`);
    assert.equal(stats.active, 0, "结束后仍有活跃 worker");
  });

  await run("S05-04", "无 Content-Length 的请求也按实际字节拒绝", async () => {
    const chunk = new Uint8Array(8);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const req = new Request("http://test.local/upload", {
      method: "POST",
      body: stream,
      duplex: "half",
    });
    await assert.rejects(() => readBodyLimited(req, 10), (err) => err instanceof BodyTooLargeError);
  });

  await run("S05-05", "限内请求正常读出全部字节", async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const req = new Request("http://test.local/upload", {
      method: "POST",
      body: payload,
    });
    const buf = await readBodyLimited(req, 10);
    assert.equal(buf.length, 5);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
