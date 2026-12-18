# 溯光原项目重构方案

日期：2026-12-11。状态：基线和初始化保护已实施，磁盘 SQLite 驱动以显式开关接入；现有库仍使用原驱动，AI 服务尚未接入。本方案替代原 Vue/PostgreSQL V2 方案。

## 1. 固定目标与边界

- 在当前仓库原地重构：保留 Next.js、React、TypeScript、SQLite、Drizzle。
- 保留学生端、教师端、管理端及现有路由、账号、业务数据和文件。页面主题、Logo、布局、菜单、控件、移动端和护眼模式沿用原实现。
- 新增 Python AI 服务：FastAPI、LangGraph、必要的 LangChain 模型与文档适配器；Redis、Celery 提供异步执行能力。
- 每次交付一个原有业务的完整闭环，保留旧入口兼容；不得用新工作台替代三端，不用静态数据冒充功能。
- 用户已授权实施；依照下面的阶段和验收推进，保留已有未提交修改与业务数据。

## 2. 实际基线

本次读取 package.json、数据库客户端、schema、server.ts 和全部页面路径：当前声明 Next.js 16.1.1、React 19.2.3、Drizzle 0.45.1、sql.js；共 57 个 page.tsx（含登录、共享助教和动态详情）。版本是仓库声明，不代表推荐最新版本。

业务库为 data/tracinglight.db。现有 sql.js 将库加载进内存并整库导出写盘，不适合直接让 Python/Celery 与 Node 同时操作文件。已有 grading.service.ts、AI 契约和测试应继续利用，先做基线回归。

页面存在不等于功能已验收。实施前逐页登记：路由、角色、操作、API、数据表、权限、错误状态、截图、回归用例；没有前端入口的能力单独标记，不擅自删除。

## 3. 三端功能范围

| 端 | 保留与验收范围 |
|---|---|
| 学生 | 首页与学习概览、今日学习、推荐、学习页、材料阅读、作业列表/作答/提交/反馈、同伴互评、考试列表/详情/作答/结果、AI 助教、多会话、错题、知识图谱、公告、通知、个人资料 |
| 教师 | 首页、学生列表/详情、课程详情、作业创建/详情/批改/监控/互评、考试创建/详情/监控/批改/单生详情/报告、题库、AI 出题、批改配置、材料管理、学情分析、公告、讨论列表/详情、个人资料 |
| 管理 | 首页与仪表盘、用户、组织结构、课程、批改队列、统计分析、备份、系统设置 |
| 共享 | 登录/退出/会话、角色与课程权限、公共助教及批改详情、文件访问、主题/护眼/响应式、错误提示、审计 |

schema 中还有学习计划与日程、签到积分、商城兑换、装饰、讨论、申诉等数据。对应 API、入口、实际可用程度需盘点后纳入矩阵，不能因缺独立页面而漏迁。

最重要的联动验收：教师发布作业 → 学生提交 → AI 给出批改建议 → 教师复核并公布 → 学生查看 → 错题与学习分析更新。考试另测自动保存、截止时间、重复提交、成绩公布与申诉。

## 4. 总体架构与技术职责

```text
浏览器：原学生端 / 教师端 / 管理端
                  ↓ 同源 HTTP / SSE
Next.js：原页面 + API + 业务模块 + 权限 + Drizzle
                  ↓                  ↓
业务 SQLite / 文件存储          内部 FastAPI
                                     ↓
                             Redis 队列 → Celery Worker
                                            ↓
                              LangGraph → 模型 / 检索 / 工具
                                            ↓
                                受认证的业务结果回写接口
```

Next.js 是业务与权限唯一入口，Python 不复制用户系统，不直接写业务库。FastAPI 只暴露内部的 AI 执行、恢复、取消和健康接口。Celery 管调度、重试和隔离，LangGraph 管一次任务内部的步骤、状态和人工中断。普通 CRUD 不经过 Agent。

| 技术 | 决策与用途 |
|---|---|
| Next.js / React / TS | 保留现有 App Router 与组件，首先维持版本基线，再独立做安全与兼容升级 |
| Tailwind / Radix / 原组件 | 继续使用现有设计系统，不引入另一套 UI 框架 |
| Drizzle + better-sqlite3 | 推荐替换 sql.js 驱动，保留 SQLite 格式与业务 schema；先验证原生模块、事务和现有查询兼容性 |
| FastAPI + Pydantic | 内部 AI HTTP 契约、参数与结构化结果校验 |
| LangGraph | 出题、批改、RAG、学习建议的可恢复工作流 |
| LangChain | 按需引入模型/embedding/文档适配器，不用通用 Agent 替代确定性业务流程 |
| Redis | Celery broker、限流、短期状态与事件通知；不得作为成绩和任务最终状态的唯一存储 |
| Celery | 批量批改、材料处理、报告等耗时任务；Linux 容器运行 Worker |
| pnpm / uv | 分别管理 TS 与 Python 依赖，提交锁文件 |
| Docker Compose | 单机部署 web、AI API、worker、dispatcher、Redis；保留 setup.bat → start.bat 入口 |
| OpenAPI / Zod | Python 契约生成 TS 类型；业务边界仍做运行时校验 |
| Playwright / pytest / TS 测试 | 三端真实流程、AI 工作流、业务权限和数据回归 |

先维持一个 Node 业务写入进程；不部署共享同一 SQLite 的多机 web 副本。不默认引入 Kubernetes、Kafka、微服务网关、第二套 ORM 或第二套账号系统。

## 5. SQLite 的可靠性改造

1. 停写窗口中让旧 sql.js 完成最终落盘；备份数据库及上传文件，记录校验值与表行数，做恢复演练。
2. 在副本上替换驱动；执行 integrity_check、foreign_key_check，核对主键、外键、JSON/布尔/时间字段及核心业务结果。
3. 使用磁盘 SQLite，启用 WAL、foreign_keys、合理 busy_timeout；短事务、批量写入、必要索引；不得在事务中等待模型或网络。
4. 将嵌入式建表和运行时补列整理为版本化迁移，已有库建立 baseline，新安装与老库升级分别验证。
5. 业务库只由 Node 模块持有；Python 经内部 API 获取授权任务快照、提交结果。AI 不拿整库权限。
6. 工作流 checkpoint 使用独立 SQLite 文件，由专属单并发执行队列持有。首期限制 AI 持久工作流为一个执行进程；并行推理可作为子任务，但不让多个 Worker 争写 checkpoint。以后扩容必须单独评估存储方案。
7. RAG 索引也是独立文件，单索引写入者。业务数据、checkpoint、检索索引拥有各自迁移与备份规则。
8. 运行中使用 SQLite backup API 或经过验证的一致性备份方法；不能只复制正在使用的 .db 而漏掉 WAL。单机本地盘/容器本地卷，不放 NFS/SMB。

SQLite 保留意味着接受单机写入上限；Redis 与更多 Worker 不会消除这个上限。压测以真实课程规模、集中考试提交和批改回写为依据，不预先承诺并发人数。依据：[SQLite WAL](https://www.sqlite.org/wal.html)、[Drizzle SQLite 驱动](https://orm.drizzle.team/docs/sqlite/get-started-sqlite)。

## 6. 模块边界与目录

保留 src/app 的 URL 结构，逐个抽取业务，不先移动整个仓库。

```text
src/
  app/                         # 原 student / teacher / admin / api 路由
  components/                  # 原 UI、AppShell、移动导航、图表
  modules/
    identity/                  # 账号、会话、角色、授权
    organization/              # 学校、学院、专业、班级
    teaching/                  # 课程、成员、公告
    assessment/                # 题库、作业、考试、提交、成绩、申诉
    learning/                  # 错题、掌握度、计划、学习记录
    knowledge/                 # 材料、版本、引用、索引状态
    assistant/                 # 对话与 AI 业务入口
    community/                 # 讨论、互评相关协作
    engagement/                # 签到、积分、兑换
    operations/                # 后台设置、审计、备份
    jobs/                      # 任务、outbox、事件、取消与恢复
  infrastructure/              # SQLite、Redis、文件、内部 AI 客户端
  storage/database/            # 迁移期保留原 schema/入口，避免一次性改调用方
services/ai/
  pyproject.toml / uv.lock
  src/tracinglight_ai/
    api/                       # 内部契约和鉴权
    workflows/                 # generate / grade / tutor / ingest
    retrieval/                 # 切片、检索、权限范围、引用
    providers/                 # 模型适配、超时、预算
    runtime/                   # Celery、checkpoint、取消、恢复
    contracts/                 # Pydantic 输入输出
  tests/
contracts/                     # OpenAPI 导出与类型生成
tests/                         # 集成、浏览器、AI 评测
services/ai/                   # Docker、Compose、健康检查
docs/refactoring-plan.md
setup.bat / start.bat
```

模块按需要包含公开入口、service、repository、schema/types，不生成空层级。路由只处理协议、校验、授权调用与错误映射；业务事务归 service；SQL 归所属模块 repository。禁止别的模块绕过公开接口任意改成绩、积分、任务表。

## 7. 可靠任务与跨语言契约

提交任务：Next.js 在同一事务写业务请求、job、outbox → dispatcher 经鉴权调用 FastAPI 入队 → Worker 用 jobId 获取带版本的输入快照 → 执行图 → 回写建议结果 → Node 校验权限、版本和幂等键后落库。

- 不由 TS 手工拼 Celery 消息协议。派发响应丢失可以重派，Python 接受重复消息但只允许有效执行租约。
- job 记录状态、类型、拥有者、课程、输入版本、尝试次数、lease/heartbeat、取消标记、错误码和时间；outbox 支持重试、退避与死信人工处理。
- 状态建议 queued/running/waiting_review/succeeded/failed/cancel_requested/cancelled；人工审阅与计算完成分开表示。
- 回写带 jobId、attempt、输入版本和唯一结果键，拒绝旧执行者和过期答案覆盖；事务内保证同一结果只生效一次。
- AI 进程崩溃后通过 lease 到期和 checkpoint 恢复，先检查副作用是否已提交。取消需要协作式检查与最终回写拦截，不能只删除队列消息。
- Celery 采用至少一次交付假设。acks_late、预取、重试和 Redis visibility timeout 按任务上限配置，并用杀进程/重复消息验证。
- 队列区分 interactive、grading、ingestion，限制每用户/课程并发与预算；长任务不阻塞答疑。首期持久图集中到一个 checkpoint owner，避免多个队列各自写同一文件。
- 内部接口使用短时服务身份与签名任务上下文，限制网络访问；不能仅信任客户端传来的 userId/role/courseId。
- 事件有单调序号；SSE 支持 Last-Event-ID、断线补齐、权限重验和完成状态查询。Redis 推送只作通知，关键事件持久化；Token 可合并，避免每个 Token 写 SQLite。

Redis 故障时已创建的任务留在 outbox 等待恢复；普通教学 CRUD 可用，依赖 Redis 的安全限流不得静默失效。Celery 的重复执行边界见[官方任务说明](https://docs.celeryq.dev/en/stable/userguide/tasks.html)与[Redis broker 说明](https://docs.celeryq.dev/en/stable/getting-started/backends-and-brokers/redis.html)。

## 8. LangGraph 业务工作流

| 工作流 | 主要节点 | 人工与数据边界 |
|---|---|---|
| 出题 | 校验课程/知识点 → 检索材料 → 生成 → 格式/分值/重复检查 → 草稿 | 教师选择后才入题库/发布；保留原出题页与参数 |
| 批改 | 固定答案版本与评分规则 → 客观题确定性判分 → 主观题模型建议 → 分值范围与证据校验 → 待复核 | 沿用统一批改服务；教师公布后学生才看到正式成绩 |
| 助教 | 会话权限 → 识别问题 → 授权检索 → 回答与引用 → 记录对话 | 无证据说明不足；考试期间按教学政策限制泄题 |
| 资料入库 | 校验文件 → 解析/OCR按需 → 结构化切片 → 索引 → 质量检查 → 发布版本 | 失败可重试，旧有效版本继续服务 |
| 学习建议 | 汇总授权学习数据 → 找薄弱点 → 形成可执行建议 → 学生确认 | 不自动改成绩或执行管理操作 |

采用明确状态图，不默认组建多 Agent。保存 prompt/model/workflow/rubric/document 版本、耗时和用量，不保存模型私有思维链。模型输出视为不可信数据；结构不合法时有限修复，仍失败则交人工，不无限重试。

LangGraph checkpoint 支持中断恢复，但副作用仍要幂等；其线程状态与长期业务记录不是同一层数据。[官方持久化说明](https://docs.langchain.com/oss/python/langgraph/persistence)。

## 9. SQLite 条件下的 RAG

业务 SQLite 保存材料版本、权限、解析状态、文件摘要和引用元信息。检索索引可重建，不成为业务事实源。

首期：SQLite FTS5 + 按课程过滤的语义检索适配层。中文分词/召回用真实教材评测；语义索引候选 sqlite-vec，但必须验证 Windows/Linux、向量维度、过滤语义与性能后才锁定依赖。适配层不可缺失时悄悄用随机向量代替。

流程：上传 → MIME/大小/路径校验 → 解析 TXT/Markdown/PDF/DOCX（逐种验收）→ 保留页码/标题层级 → 切片 → embedding → 版本化索引 → 关键词与向量召回融合 → 可选 rerank → 带原文引用回答。

所有查询先限制组织、课程、成员与发布状态，后取候选；防止先全库检索再泄漏片段。删除/撤权后立即拒绝读取，并异步清理索引。引用需定位文件、版本、页码/片段，不仅给文件名。

区分：关键词检索已可用、向量检索已可用、真实模型问答已验收；缺 embedding 配置时明确展示不可用状态。OCR 和 rerank 根据材料样本及评测结果启用，不为堆栈默认部署。

## 10. 原界面保持一致的执行规则

- 保留 globals.css、Logo/favicon、AppShell、mobile-tab-bar 与原 UI 组件；不复制另一套主题。
- 保留三端菜单、URL、角色入口、卡片/表格结构、表单字段、按钮位置、弹窗尺寸、图表与富文本行为。
- 清理重复说明和无意义技术旁白，保留错误原因、字段说明、评分依据等必要文案。
- 新增进度、重试、引用、人工复核只嵌入相应原页面，不新增占据首页的“技术工作台”。
- 固定测试账号和数据，记录桌面/移动端、护眼模式与关键断点基线；截图差异与实际交互分别验收。
- 菜单可见性之外，还要验证直接访问页面和 API 的角色/课程/对象级权限。

## 11. 安全、运行与交付

账号与 JWT 继续采用原体系，密钥持久化且不硬编码；审查 cookie、CSRF、会话失效、密码哈希、对象级授权。角色不够，教师必须拥有对应课程，学生只能访问自己的作答和可见成绩。

上传文件移出可公开绕过鉴权的位置；历史链接用受控兼容路由保留。模型密钥由服务端配置注入，日志脱敏；记录管理员改配置、教师改分/公布、恢复备份等审计事件。

文件默认本地持久卷，抽象存储接口；已有 S3 依赖不等于必须新增对象存储服务。Docker 采用非 root、健康检查、资源上限、优雅退出；SQLite 放本地 volume，不使用临时容器层。Windows 开发只把 Python Worker/Redis 放 Linux 容器，保持原启动入口并防止重复启动。

CI：冻结依赖安装 → TS/ESLint 与 Python Ruff/pytest → 临时 SQLite 迁移与真实 Redis 集成 → 三端 Playwright → 构建镜像 → 依赖/密钥检查。模型 Mock 测试和真实模型评测分别标注；CI 不连接个人业务库。

CD：版本化镜像 → 测试环境恢复副本与迁移演练 → 备份 → 受控发布 → 健康及业务冒烟 → 回滚。数据库采用可兼容的增量迁移；代码回滚不能冒充数据回滚。没有部署目标与发布授权时只提供流水线配置，不发布生产。

观测：requestId/jobId/runId 关联日志；队列等待、失败率、重试、SQLite busy/事务耗时、SSE 断连、模型耗时/用量/费用、磁盘和备份年龄。告警阈值通过基线压测制定。

## 12. 实施顺序与完成标准

| 阶段 | 交付 | 完成门槛 |
|---|---|---|
| 0 基线 | 57 页面功能矩阵、API/表归属、原版截图、备份恢复 | 三端核心路径可重现；既有缺陷单独记录 |
| 1 SQLite | 驱动适配、迁移基线、事务与索引 | 副本数据一致；重复提交/重启/断电恢复测试；旧界面不变 |
| 2 第一条闭环 | 原批改入口接可靠任务、Redis/Celery、LangGraph | 提交→建议→教师复核→公布→学生查看全部通过；Worker 中断/重复回写无重复成绩 |
| 3 教师 AI | 出题、题库保存、批量批改、配置、队列管理 | 原页面参数和功能完整；生成失败与部分失败可恢复 |
| 4 RAG/助教 | 资料版本、解析、检索、引用、流式多会话 | 撤权不泄漏、引用可定位、断线恢复；真实模型评测通过 |
| 5 学习闭环 | 错题、掌握度、推荐、计划与分析联动 | 数据来源明确；成绩公布/撤回后的衍生数据一致 |
| 6 全量收口 | 考试、互评、讨论、积分、管理备份等模块边界整理 | 功能矩阵无漏项；三端视觉/交互与权限回归；部署恢复演练 |

每阶段先兼容再切换，按功能开关保留可回退路径，但不得同时双写旧/新成绩来源。阶段顺序不是删减功能的理由，未验收功能明确列出。

首个实施目标建议是阶段 0 → 1 → 2，利用现有统一批改链路验证新基础设施；不要先做一套空菜单或资料演示。

## 13. 参考与尚待验证

- [LangGraph 官方仓库](https://github.com/langchain-ai/langgraph)：参考图状态、恢复和人工中断。
- [FastAPI 官方模板](https://github.com/fastapi/full-stack-fastapi-template)：仅参考服务部署与工程实践，不照搬 PostgreSQL/前端。
- SQLite、Drizzle、Celery、LangGraph 官方文档链接见对应章节。
- 新依赖具体版本及许可在实施时核对并锁定；本方案不采用浮动 latest，不将仓库现有版本称为当前最新。
- 待实测：原生 SQLite 驱动兼容、现有数据迁移、checkpoint 单进程吞吐、中文检索质量、真实模型评分质量、原系统全部页面与性能基线。
- 本轮已建立可重复执行的备份和页面/API清单，修复种子覆盖与无效知识点引用、安装脚本数据库类型、启动时强杀旧服务的问题。可通过 services/maintenance/backup.py 重新生成检查清单；不声称新架构、RAG 或三端重构已经完成。

## 14. 当前实施结果与阻碍

- 完整扫描得到 58 个页面、98 个 API；之前 rg 得到 57 页，是因为全局 logs/ 忽略规则误伤了 admin/logs 页面。现已对 src 下 logs 目录解除忽略，原页面内容不变。
- 已用 SQLite backup API 生成独立备份并重新打开检查，56 张表，integrity_check=ok；发现 100 条 knowledge_mastery_log → knowledge_point 外键违规。历史数据尚未修复，不能自动删除或虚构关联。
- 新种子数据改用实际知识点 ID，隔离新库 integrity/foreign_key 检查通过。已有数据库初始化拒绝覆盖测试通过。
- 原 17 项 AI 回归通过（合成模型响应），2 项数据库初始化保护/新库外键回归、TypeScript 检查及 Next.js 生产构建通过；三端浏览器基线尚未完成。
- better-sqlite3 12.6.2 和 13.2.0 原生安装在此 Windows 环境失败：缺少 Visual Studio C++ 构建工具。已用现有锁文件恢复依赖，package.json/pnpm-lock.yaml 没有新增驱动变更，运行驱动仍为 sql.js。
- v2 目录仍因此前执行策略阻断删除而残留，已从旧项目 TypeScript 检查中排除，避免 Vue 文件影响旧项目构建；没有恢复 V2 开发。
- 下一步：核实历史异常记录处理方案，在可构建环境验证磁盘 SQLite 驱动；完成三端浏览器基线后，再接可靠任务与批改闭环。

## 15. 磁盘 SQLite 兼容实现

- `src/storage/database/bootstrap-schema.ts` 从原 db.ts 原样抽取建表定义，两种驱动共用；没有重建用户数据库。
- 新增 `native.ts`，采用 better-sqlite3 12.6.2（可选依赖）与 Drizzle；WAL、FULL 同步、5 秒 busy timeout、外键约束、事务内增量列兼容和 schema_migrations 基线。
- `TRACINGLIGHT_SQLITE_DRIVER=native` 显式启用，默认 `sqljs`；原 `getDb/initDb/saveDb/closeDb` 调用方式保留。native 模式提交即落盘，saveDb 不再导出整库。
- 缺少原生二进制时，native 模式明确失败，不静默回退。Windows 默认路径不依赖成功编译原生模块。
- 启用前先以只读连接检查现有库，发现外键异常即拒绝迁移；没有修改现有 .env、DATABASE_PATH 或正式业务文件。
- `prepare_sqlite_copy.py --source ... --target ...` 只能生成新文件，拒绝同路径及已存在目标；未知外键异常拒绝处理。已识别的掌握度异常完整 JSON 归档至候选库 migration_quarantine，再从候选库业务表隔离。
- 本机候选库：`data/backups/native-candidate-20261211/tracinglight.db`。原库 SHA-256 保持 `08705C668EEE1D927D5374ED84C2905C85C2DBD9236DBFBA260F1F6686208708`。掌握度 1,520 条拆为 1,420 条正常记录与 100 条隔离记录，其他表行数不变，候选外键违规为 0。
- 专用 Linux 验证镜像只复制 src/tests/tsconfig，不包含 .env、业务数据库、上传文件和 v2。命令：`docker build -f tests/sqlite-validation.Dockerfile -t tracinglight-sqlite-validation:local .`，随后 `docker run --rm tracinglight-sqlite-validation:local`。
- 候选库及驱动不是已上线状态；真正切换前仍需三端浏览器回归、完整备份恢复与 Windows 运行路径验证。
- 实测：Linux 容器 22 项测试通过（原 AI 17 项 + 原生库 5 项），覆盖即时落盘、事务回滚、嵌套事务、唯一约束、异常库拒绝及 SIGKILL 后提交保留。Windows 原驱动 17 项回归、Python 3 项保护测试、TypeScript、相关 lint 与生产构建通过。
- 迁移候选库在 Linux 新驱动上读取成功，用户/课程/作业/考试数量一致，完整性与外键检查通过；额外逐值核对 54 张其他业务表一致，全部 1,520 条掌握度记录可从正常表与隔离表完整重组。
- Tabbit 浏览器验证了原项目学生、教师、管理员演示登录和角色菜单；学生学情概览与管理员总览呈现真实副本数据。教师材料页已能进入，但截图时课程仍在加载，不计为材料功能完整验收。尚未完成 58 页面、移动端、写入闭环与像素对比。
- 浏览器发现待排查项：页面切换有 InvalidStateError，登录页刚出现时立即切角色可能被初始化默认账号覆盖；等待账号字段完成初始化后管理员登录成功。没有因此修改前端布局或放宽验收。
- 历史本地 3000 验证服务通过 start.bat 启动，DATABASE_PATH 指向 `data/backups/native-candidate-20261211/browser-validation.db`，仍为 sqljs 驱动；该副本供界面验证，不能当成正式数据库已切换。原 data/tracinglight.db 哈希复查未变。

## 16. AI 任务执行底座（已实现，默认未切换）

- 新增 `services/ai`：uv 锁文件、FastAPI 内部提交/查询/取消接口、SQLite 独立任务状态、Celery Worker、Redis broker、周期派发器、LangGraph 模型节点和 Docker Compose。
- 原 `ZhipuClient.invoke` 增加 `AI_EXECUTION_MODE=worker` 可选通道；原出题/主观题批改复用现有提示词、结构校验、分值校验和成绩事务。原流式助教继续直接模型通道。三端页面未修改。
- 执行领取使用数据库事务、租约和 attempt，重复消息不重复完成，旧执行结果不得覆盖新 attempt；取消后拒绝结果落任务库。Node 目前等待任务结果后按原服务写成绩，不直接把 Celery 暴露给浏览器。
- 已启动 `tracinglight-ai` 的 Redis/API/Worker/dispatcher，API 本机 58081；随机内部密钥只在被忽略的 `.env.ai.local`，模型 Key 留空，未调用收费模型。原 Next.js 环境未切换。
- 必要检查通过：Python 合成提供者冒烟（鉴权、提交去重、冲突拒绝、LangGraph 成功、重复执行、取消）；真实 Redis/Celery 队列派发和安全失败回传；原 17 项 AI 回归及 TypeScript。未运行全量重复测试。
- 此版本尚不满足持久业务闭环：Node 重启后的成绩回写恢复、答案版本防过期写入、前端202任务交互、checkpoint、RAG、任务清理与管理配置同步仍需实现。不能称完整异步批改已验收。启用说明见 `services/ai/README.md`。

## 17. 批改任务接入原页面

- 新增 Node `grading_job` 表与 jobs 模块、`/api/teacher/grading-jobs` 提交/查询接口。任务绑定教师、作业、学生与输入摘要；202 返回后后台执行。状态含 queued/running/succeeded/partial/failed，失败或部分成功可再次提交重试。
- 原作业列表、作业详情、逐生批改台三个入口改用持久任务并查询结果，保留原布局、按钮和提示；修复列表/详情不检查失败响应仍提示完成的行为。后台处理不依赖页面存活。
- Node 服务启动后轮询持久任务，租约/心跳与 attempt 控制领取和终态写入；重启后恢复过期任务，原批改接口继续执行教师/课程/学生权限检查，并跳过已完成题目。
- 成绩事务比较答案/作业/题目/规则/课程/成员版本与既有成绩快照；批改过程中输入改变或教师改分时拒绝旧模型结果。正式成绩仍由教师公布。
- 必要回归 19 项通过：原 17 项 + 推理期间答案变化拒绝落库 + 已保存成绩但任务终态未保存的恢复场景（无重复成绩）。后者模拟持久状态，不等同于整机断电测试。
- Python 模型任务ID尚未与Node逐题结果绑定，崩溃时可能重调模型但不重复计分；SSE、checkpoint、模型配置同步、RAG仍未完成。浏览器完整批改闭环/真实模型尚未验收。
