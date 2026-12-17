# 架构与实现说明

## 1. 请求链路

```
Client (React 19 / Next App Router)
   │ fetch
nginx  ── 限速限连 · 扫描路径 444 · /rou 与 /samples 30 天缓存 · 14MB→16MB 请求体上限
   │ proxy_pass 127.0.0.1:3000
Next.js standalone (Node 24)
   ├─ app/**/page.tsx         Server Components 渲染
   ├─ app/api/**/route.ts     REST API（输入校验 → 同源校验 → 限流 → 幂等 → 业务）
   └─ lib/*.ts                纯函数规则 / SQLite / 模型调用
   │
SQLite（node:sqlite，WAL）
```

## 2. 数据模型（`lib/db.ts`）

| 表 | 作用 |
|---|---|
| `companies` | 企业目录：性质、地区、官网、招聘入口、`recruitment_status`、`status_evidence`、`status_source` |
| `campaigns` | 招聘批次（企业 1:N） |
| `jobs` | 岗位/方向：`job_level`（position / direction）、`review_status`、学历、专业、届别、截止 |
| `evidence` | 原文证据：`job_id` / `campaign_id` 可为空（批次级证据）、`field_name`、`excerpt`、`source_url`、`checked_at` |
| `sources` / `majors` / `study` | 来源台账、专业目录、学习任务模板 |
| `interview_sessions` | 面试会话：`plan_json`、`transcript_json`、`report_json`、`session_id`（匿名签名会话） |
| `interview_requests` | 回答幂等：`request_id` 主键 |
| `ai_spend` | 每日模型预算账本（按北京时间切日） |
| `rate_buckets` | 限流计数（key / count / reset_at，重启不清零） |
| `api_requests` | 幂等记录（key / route / status / body / created_at） |

种子：`data/*.seed.json`，进程首次请求时执行 `INSERT … ON CONFLICT DO NOTHING` 幂等导入；
企业核实字段只在 `status_evidence` 为空时回填，避免重启覆盖人工更正。

## 3. 五项能力的实现要点

### A 资格核对（`lib/eligibility.ts` + `app/api/eligibility`）

- 条件建模：`allowedDegrees` / `minDegree` / `graduationWindow`（起止年月）/ `anyOf` / `allOf` 分支
- 届别 + 就业状态：`2027 届 或 2026 届未就业` 表达为 anyOf；日期区间可叠加 "未就业" allOf
- 无法可靠结构化的要求 → `待确认`（不默认"不限"）
- 输出每条 `check` 带 `status`（符合/不符合/待确认）、`reason`、对应 `evidenceId`
- 大模型只生成 `summary` 与 `next_steps`；默认 summary 来自规则；预算耗尽 / 超时 / 并发过高时自动降级

### B 变化追踪（`lib/changes.ts` + `app/api/change-impact`）

- `announcement_versions` 存两版快照，计算字段 diff
- `change_events.is_simulated` 区分模拟事件，页面全程标注
- 当前两条示例事件为**模拟数据**（无真实采集管线）

### C 模拟面试（`lib/interview.ts` + `lib/report.ts` + `app/api/interview/*`）

- 状态：active → finished；报告状态 pending / ready / failed
- 回答：`expectedQuestionId` + `expectedRevision` 做事务内 CAS；`requestId` 保证网络重试只记一次
- 报告：只评估已答题目；引用必须在原话中可找到，否则降级"需补充"；失败可重试、回答不丢
- 恢复：`GET /api/interview/state?id=` 校验匿名会话归属后返回进度与转写
- 前端在恢复记录与当前岗位不一致时弹选择（继续旧岗位 / 开始当前岗位）

### D 跨企业备考（`lib/plan.ts`）

- 输入：最多 3 个岗位、每日分钟数
- 拓扑排序保证先修顺序；容量装箱（预留 20% 机动）；排不下的任务列原因
- 计划保存到 localStorage（岗位集合 / 分钟 / ISO 日期），刷新自动恢复

### E 材料预检（`lib/materials.ts` + `lib/parse.ts` + `scripts/parse-worker.mjs`）

- 对比"公告列出的材料"与上传文件：`required` / `requiredWhen` 全流程传递
- 公告未列明 → 归入"通用建议"，不报缺失
- PDF / DOCX 在 Worker 中解析：10s 超时 terminate、128MB 内存上限、并发 2
- DOCX 解析前读 ZIP 中央目录：条目 > 2000 或解压估算 > 60MB 直接拒绝
- 文本截断 4000 字并标记 `truncated`

## 4. 安全与可靠性（上线版）

| 项 | 实现 |
|---|---|
| 会话 | `lib/session.ts`：HMAC-SHA256 签名 HttpOnly Cookie，7 天过期，`timingSafeEqual` 比较；生产缺 `SESSION_SECRET` 拒绝启动 |
| 归属 | 面试 answer / finish / state 全部校验 `session_id`，跨会话 404 |
| 限流 | `lib/rate-limit.ts`：route+IP/分钟、route+会话/分钟、route+会话/天；SQLite `rate_buckets` 持久化 |
| 幂等 | `lib/idempotency.ts`：sid + 路由 + 请求体摘要；原子占位（UPDATE 过期/非 pending → INSERT OR IGNORE → 看 changes）；2 分钟窗口 |
| 同源 | `lib/origin.ts`：POST 的 Origin/Referer host 必须等于 Host，否则 403 |
| 预算 | `lib/budget.ts`：¥20/日，`BEGIN IMMEDIATE` 原子预留，按预留日结算，缺 usage 时保留预留 |
| 并发 | `lib/llm.ts`：同时最多 4 路模型调用，超出抛 BusyError → 调用方降级 |
| 上传 | 实际读取字节 ≤16MB（不依赖 Content-Length）；单文件 5MB、最多 3 个、合计 15MB |
| 响应头 | nosniff / Referrer-Policy / X-Frame-Options / Permissions-Policy / CSP Report-Only |
| 证据 | 岗位条件、企业状态均绑定原文摘录 + 来源 URL + 核验日期 |

## 5. 测试与验收

```bash
npm run test:rules   # 规则单元测试（25 例通过）+ 解析 worker 测试（5 例通过）
npm run test:p0      # 接口级回归：会话隔离、幂等、面试 CAS、Q01 发布审核过滤等
npm run fake:llm     # 本地假模型服务（无需 API Key）
```

- 规则测试覆盖：学历集合（本科/硕士/博士）、毕业日期区间边界、届别 anyOf、就业状态 allOf、可选材料、报告引用校验。
- 接口回归覆盖：S-01/S-02 跨会话隔离、S-03 幂等回放、C-01 版本冲突、Q-01 待审核记录不公开。
- 移动端实测（390×844）：首页 2477px、岗位库 2382px（首个结果 335px）、详情 2432px、企业目录 2177px、工作台 1760px、我的求职 1478px；全站无横向溢出。
- 线上性能（2 核 2G）：`/jobs` p50 68ms / p95 167ms（并发 3）。

## 6. 已知限制

- 仅 HTTP 的参赛部署没有 HTTPS；GitHub Pages 不能运行 SSR + SQLite，需要 Node / Docker / 服务器。
- 招聘变化的事件为模拟数据；未实现公告自动采集与审核队列。
- 数据为人工核验的种子（39 家企业 / 15 条具体岗位 + 11 条方向），不代表当前在招。
- 模型输出仅作解释与建议，不构成企业官方审核结论。
