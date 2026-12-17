# 国企秋招智能体 · State-owned Career Agent

面向 2027 届计算机类学生的国企秋招求职智能体：把"我能不能报"拆成**可核对的硬条件**，输出「符合 / 不符合 / 待确认」，每条结论都能打开公告原文；再串起公告变化追踪、岗位模拟面试、跨企业 7 天备考、投递材料预检五项能力。

> 校级学生 AI 创作评选 · AI 智能体应用赛道 **二等奖**
> 核心原则：**宁可显示未知，不编造确定。**

| 首页（手机 390×844） | 智能体工作台（桌面 1280×900） |
|---|---|
| ![首页](docs/screenshots/mobile-home.png) | ![工作台](docs/screenshots/desktop-workbench.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots)。

---

## 目录

- [功能一览](#功能一览)
- [设计原则](#设计原则)
- [技术架构](#技术架构)
- [值得一说的工程点](#值得一说的工程点)
- [数据口径](#数据口径)
- [快速开始](#快速开始)
- [环境变量](#环境变量)
- [测试](#测试)
- [部署](#部署)
- [目录结构](#目录结构)
- [已知限制](#已知限制)

---

## 功能一览

| 能力 | 做什么 | 技术要点 |
|---|---|---|
| **A 资格核对** | 按公告逐条判断学历、届别、专业、就业状态 | 规则引擎（学历集合 / 最低学历 / 毕业日期区间 / anyOf-allOf 分支），大模型只负责解释与追问，模型不可用时自动降级为规则结果 |
| **B 变化追踪** | 公告延期、条件修改的差异与个人影响 | 版本快照 + 字段 diff；模拟事件与真实数据分离并全程标注 |
| **C 模拟面试** | 按岗位与项目经历出题、追问、出报告 | 会话归属校验、题目版本 CAS、稳定 requestId 重试回放、报告引用校验与失败重试 |
| **D 跨企业备考** | 最多 3 个岗位合并成 7 天计划 | 拓扑排序 + 容量排程 + 未排入原因；计划可保存、刷新恢复、重新排程 |
| **E 材料预检** | 对照公告清单查缺件、格式与字段冲突 | 公告要求与通用建议分区；PDF/DOCX 在可终止的 Worker 中解析（超时、内存、并发上限） |

另有：企业目录（39 家，逐家标注招聘状态与核验依据）、岗位库（筛选抽屉 / 专业横滑 / 加载更多）、我的求职（本机记录与删除入口）、桌宠「柔柔」。

| 岗位库 | 岗位详情 | 企业目录 |
|---|---|---|
| ![岗位库](docs/screenshots/mobile-jobs.png) | ![详情](docs/screenshots/mobile-job-detail.png) | ![企业目录](docs/screenshots/mobile-companies.png) |

---

## 设计原则

1. **规则判定，模型解释**：资格能不能报由确定性规则给出，可复现、可审计；大模型只把结论说成人话、给出追问建议。
2. **每条结论可追溯**：岗位条件、企业状态都绑定 `evidence`（原文摘录 + 来源 URL + 核验日期），详情页可一键打开原公告。
3. **未知就写未知**：公告没写截止日期 → 显示"未公布"；专业没写 → "专业条件待确认"；没核验的企业状态就是"未核验"。
4. **优雅降级**：模型超时 / 预算耗尽 / 并发过高 → 直接返回规则结果，核心能力不受影响。

---

## 技术架构

```
浏览器（桌面 / 手机）
   │  Next.js App Router（Server Components + 少量 Client 交互组件）
   ▼
nginx（限速限连、扫描路径拦截、静态资源缓存）
   ▼
Next.js standalone（Node 24）
   ├─ 规则引擎  lib/eligibility.ts   学历 / 届别 / 就业状态 / 专业类映射
   ├─ 备考排程  lib/plan.ts          拓扑排序 + 容量装箱 + 未排入原因
   ├─ 材料预检  lib/materials.ts     官方要求 vs 通用建议；Worker 解析
   ├─ 面试会话  lib/interview.ts     题目版本、回答 CAS、报告状态机
   ├─ 会话      lib/session.ts       HMAC 签名 HttpOnly Cookie
   ├─ 限流      lib/rate-limit.ts    IP / 会话分钟 / 会话日，SQLite 持久化
   ├─ 幂等      lib/idempotency.ts   sid + 路由 + 请求体摘要，原子占位
   ├─ 预算      lib/budget.ts        ¥20/日，原子预留 + 结算
   └─ 模型      lib/llm.ts           DeepSeek deepseek-flash，JSON mode
   ▼
SQLite（node:sqlite，WAL）  企业 / 批次 / 岗位 / 证据 / 面试 / 预算 / 限流 / 幂等
```

- **Next.js 16.4** App Router + **React 19** + **TypeScript**
- **Node 24** 内置 `node:sqlite`，零原生依赖
- 无第三方 UI 框架，设计变量与组件样式在 `app/globals.css`
- 数据种子在 `data/*.seed.json`，首次运行时自动建表并幂等导入

---

## 值得一说的工程点

- **规则引擎 + 大模型的边界**：`lib/eligibility.ts` 将条件建模为 allowedDegrees / minDegree / graduationWindow / anyOf / allOf 等结构；无法可靠结构化的条件返回「待确认」，模型不得补门槛。
- **移动端实测压缩**：390×844 下首页 5777px → **2477px**，岗位库首个结果 601px → **335px**，企业目录 6446px → **2177px**，全程无横向溢出。
- **可恢复**：计划保存到 localStorage（岗位集合 / 每日分钟 / ISO 日期）刷新自动恢复；面试会话刷新可重建进度与对话，跨会话访问一律 404。
- **并发与幂等**：面试回答带 `expectedQuestionId` + `expectedRevision` 做事务内 CAS；6 类写接口有幂等（2 分钟内相同请求回放结果）；4 路模型并发上限，超出降级规则结果。
- **安全**：HMAC 签名会话、三层限流持久化到 SQLite、所有 POST 同源校验、AI 预算账本、上传 ZIP 炸弹预检 + Worker 隔离解析、CSP Report-Only、nginx 限速限连与扫描路径 444。
- **诚实的测试**：规则与接口有可重复的测试脚本（`scripts/test_*.cjs`），覆盖学历集合、就业分支、可选材料、面试版本冲突、发布审核过滤等用例。

验收记录详见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

---

## 数据口径

| 指标 | 数量 |
|---|---|
| 企业目录 | 39 家（央企 31 + 福建国企 8） |
| 招聘批次 | 13 |
| 岗位记录 | 26 条（**15 条具体岗位** + 11 条招聘方向） |
| 原文证据 | 24 条 |
| 企业招聘状态（2026-10-30 核验） | 报名中 11 · 公告已发布 10 · 已截止 3 · 未发现 2027 公告 3 · 提前批 1 · 未核验 11 |

- 具体岗位必须有明确岗位名称、需求专业、投递入口与原文摘录；否则只标"招聘方向"。
- 公告没写截止日期就 `null`，页面显示"截止未公布"，不猜日期。
- 32 家"未核验"企业中逐条核实了 21 家，其余 11 家因官网 412 拦截 / 公告纯图片 / 前端渲染 / 站点维护而保持"未核验"，企业详情页写明原因。
- 数据由人工核验后写入种子文件；本项目**不**自动抓取全网公告，也**不**代表当前在招。

---

## 快速开始

需要 **Node.js 24+**（依赖内置 `node:sqlite`）。

```bash
npm ci
npm run dev          # http://127.0.0.1:3100
```

生产模式：

```bash
npm run build
npm run start        # http://127.0.0.1:3100
```

> 生产模式（`next start`）下会话模块会校验 `SESSION_SECRET`，请先设置环境变量（见下节）。
> 数据库 `data/app.db` 会在首次请求时自动创建并从 `data/*.seed.json` 导入；想重置数据删掉 `data/app.db*` 即可。

### 环境变量

复制 `.env.example` 为 `.env.local`：

| 变量 | 必填 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 否 | 不配置时，AI 解释 / 面试出题 / 计划解释会降级为规则结果与固定题库 |
| `DEEPSEEK_BASE_URL` | 否 | 默认 `https://api.deepseek.com`，可指向兼容 OpenAI 协议的服务 |
| `DEEPSEEK_MODEL` | 否 | 默认 `deepseek-flash` |
| `SESSION_SECRET` | 生产必填 | ≥16 字符随机串；生产环境缺失会拒绝启动会话模块 |
| `AI_DAILY_CAP_CNY` | 否 | 模型每日预算上限，默认 20 |
| `DATABASE_PATH` | 否 | SQLite 文件路径，默认 `./data/app.db` |
| `ALLOWED_ORIGINS` | 否 | 额外允许的跨源写请求来源（逗号分隔） |

---

## 测试

```bash
npm run test:rules   # 规则与解析单元测试（无需模型、无需数据库）
npm run test:p0      # 接口级回归（需先起本地服务并使用测试数据库）
npm run fake:llm     # 本地假模型服务，用于无真实 API Key 的端到端调试
```

`npm run test:rules` 包括学历集合 / 毕业日期区间 / 就业分支、可选材料、报告引用校验等用例。

---

## 部署

### 方式一：Docker

```bash
docker build -t guoqiu-agent .
docker run -d --name guoqiu -p 3000:3000 \
  -e SESSION_SECRET="$(openssl rand -hex 24)" \
  -e DEEPSEEK_API_KEY="sk-..." \
  -v guoqiu-data:/app/data \
  guoqiu-agent
```

### 方式二：Node 直接运行（standalone）

```bash
npm ci
npm run build
cp -r .next/static .next/standalone/.next/static
cp -r public .next/standalone/public
cd .next/standalone
SESSION_SECRET=<random> PORT=3000 HOSTNAME=0.0.0.0 node server.js
```

> GitHub Pages 只能托管静态页面，本项目是 SSR + API + SQLite，**不能**直接跑在 GitHub Pages 上；GitHub 用于托管源码，在线运行请用上面的 Node / Docker 方式或自己的服务器。

---

## 目录结构

```
app/                  页面与 API 路由（jobs / companies / agent / interview / plan / materials / me / about）
components/           Client 组件（工作台、面试室、备考计划、材料预检、桌宠…）
lib/                  规则引擎、排程、材料解析、会话、限流、幂等、预算、模型调用
data/                 种子 JSON（企业 / 批次 / 岗位 / 证据 / 来源 / 专业目录 / 学习任务）
scripts/              测试脚本、假模型服务、解析 Worker
docs/                 架构说明与界面截图
public/               静态资源（宠物素材、示例简历/成绩单）
```

---

## 已知限制

- **线上演示已下线**（比赛结束）；按上面的方式可本地运行。
- 仅支持 **HTTP** 的参赛部署未配置 HTTPS（证书 / 域名限制）；生产使用请自行加 TLS 反向代理。
- 招聘变化（B）的示例事件为**模拟数据**，页面已标注；真实公告的自动采集与审核队列尚未实现。
- 岗位 / 企业数据为人工核验的种子，**不代表当前在招**，也不能替代企业官方审核。
- AI 生成内容（面试题、解释、计划说明）均为模拟或建议，不代表企业官方结论。

---

## 许可

[MIT](LICENSE) © 2026 国企秋招智能体
