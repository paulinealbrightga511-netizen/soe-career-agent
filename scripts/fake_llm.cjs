/*
 * 仅用于本地/测试环境的假模型服务，避免测试消耗真实 DeepSeek 额度。
 * 监听 127.0.0.1:3399，提供 OpenAI 兼容的 /chat/completions。
 * POST /fail 或 /ok 控制下一次及之后的报告调用是否失败。
 */
const http = require("node:http");

let mode = "ok";

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  if (req.url === "/fail") {
    mode = "fail";
    res.end("fail");
    return;
  }
  if (req.url === "/ok") {
    mode = "ok";
    res.end("ok");
    return;
  }
  if (req.url !== "/chat/completions") {
    res.statusCode = 404;
    res.end();
    return;
  }

  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (mode === "fail") {
      sendJson(res, 500, { error: "fake model failure" });
      return;
    }
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    const system = body.messages?.find((m) => m.role === "system")?.content ?? "";
    const user = body.messages?.find((m) => m.role === "user")?.content ?? "";
    let content;

    if (system.includes("出 5 到 7 道")) {
      content = {
        questions: [
          { type: "项目", text: "请介绍你最近做的一个项目，你个人负责什么？", focus: "项目真实性" },
          { type: "技术", text: "这个项目里最难的技术点是什么，你怎么解决的？", focus: "技术深度" },
          { type: "情境", text: "如果需求临时变更、时间不够，你会怎么处理？", focus: "协作沟通" },
          { type: "技术", text: "你如何保证接口的性能和稳定性？", focus: "工程质量" },
          { type: "情境", text: "举例说明一次你发现自己的方案有问题并修正。", focus: "反思能力" },
          { type: "项目", text: "如果重做一次，你会改哪里？", focus: "复盘能力" },
        ],
      };
    } else if (system.includes("评估员")) {
      let parsed = {};
      try {
        parsed = JSON.parse(user);
      } catch {
        /* ignore */
      }
      const qa = parsed["题目与回答"] ?? [];
      content = {
        overall: "假模型评估：回答有结构，结果可验证。",
        items: qa.map((x) => {
          const answer = String((x["回答"] ?? [])[0] ?? "");
          return {
            qid: x.qid,
            verdict: "证据充分",
            quote: answer.slice(0, 10),
            comment: "假模型：引用了回答原文。",
          };
        }),
        strengths: ["能说清结果"],
        improvements: ["补充个人贡献"],
        gaps: ["系统设计"],
        retry: "再练一次",
      };
    } else {
      content = { action: "next" };
    }

    sendJson(res, 200, {
      choices: [{ message: { content: JSON.stringify(content) } }],
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
    });
  });
});

server.listen(3399, "127.0.0.1", () => console.log("fake llm on http://127.0.0.1:3399"));
