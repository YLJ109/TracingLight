# 原项目 AI 执行服务

Next.js 保留三端页面、业务权限、客观题规则、结构化结果校验、成绩事务和教师公布逻辑。服务只执行文字模型请求，不直接打开教学数据库。

## 启动

根目录 `.env.ai.local` 配置随机 `AI_SERVICE_TOKEN`（至少 32 字符）。使用 DeepSeek 时，在根目录 `.env.deepseek.local` 设置 `AI_PROVIDER=deepseek` 和 `DEEPSEEK_API_KEY`。Compose 仅向 Worker 注入此文件，修改后重新创建 Worker。直接运行 Python 时需在其进程环境中提供这两个变量。旧部署仍可在 `.env.ai.local` 配置 `ZHIPU_API_KEY`、`ZHIPU_BASE_URL` 和 `ZHIPU_MODEL`。保护这些文件的读取权限，禁止提交。

```powershell
docker compose --env-file .env.ai.local -f services/ai/compose.yaml up -d --build
```

需要使用任务模式时，在 Next.js 环境设置：

```dotenv
AI_EXECUTION_MODE=worker
AI_SERVICE_URL=http://127.0.0.1:58081
AI_SERVICE_TOKEN=<与服务配置相同的随机密钥>
```

按 setup.bat → start.bat 启动 Web。未设置 worker 时默认直连。任务模式的文字请求携带提供方标识和模型名。普通模式读取管理端的模型选择，缺省使用 Web 端的环境配置。DeepSeek 固定使用 `deepseek-flash` 并关闭思考。Worker 的提供方与任务不一致时拒绝执行。密钥和服务地址由 Worker 本地配置，任务不携带这些字段。流式答疑始终由 Web 直连。DeepSeek 模式下，图片等多段消息也由 Web 直连。Web 和 Worker 应使用同一份配置。

## 当前实现

- FastAPI 内部接口提交/查询/取消任务，Bearer 服务身份认证。
- SQLite 独立任务文件持久化请求、状态与结果；Redis 只承载 Celery 消息。
- Dispatcher 每10秒派发待执行/租约超时任务；重复消息通过事务领取和执行代次隔离。
- Linux Celery Worker 执行 LangGraph 模型节点；完成后原 Node 服务读取结果并进行业务校验和成绩落库。
- 没有稳定任务 ID 的调用在超时或取消后尝试取消任务。批量批改的租约可被接管，原调用不取消共用任务。
- 原模型调用接口保持兼容。教师批量批改提交到 `/api/teacher/grading-jobs`，返回 202。页面通过 `?active=1&stream=1` 或 `?id=任务编号&stream=1` 订阅按学生划分的任务状态。SSE 中断后通过 GET 查询恢复，离开页面会关闭订阅，后台继续处理。反向代理应关闭该路径的响应缓冲。

## 交付边界

Node 的 grading_job 表持久化批量请求，按输入摘要去重，启动后接续过期任务，已完成题目沿原逻辑跳过。每次成绩事务重新检查答案、题目、作业、规则、课程成员和已有成绩，防止过期结果覆盖；failed/partial 任务再次提交可重试。Node 单实例运行。

批量批改通过 `gradingExecution` 把逻辑任务、请求内容和校验轮次映射成稳定的 Worker 请求 ID。租约接管后同一请求可复用已提交任务。显式重试、新的校验轮次和批改任务外的请求可能使用新 ID。模型执行期间发生故障仍可能重调，成绩写入继续受版本和租约保护。

Worker 收到模型返回值后保存响应检查点。若此时进程中断，后续接管者会核对提供方和模型，直接校验已保存的内容。检查点落盘前的网络中断仍可能导致重复调用。任务完成、失败或取消时移除检查点。课程资料检索与授权仍由 Web 端负责。

## 任务保留期

`AI_JOB_RETENTION_DAYS` 默认为 `0`，关闭自动清理。需要启用时在 Compose 的环境文件中配置正整数天数并重建派发器。旧任务库首次打开会增加完成时间和响应检查点两列，已有终态任务从迁移日开始计算保留期。升级前备份任务库，并同步更新 API、Worker 和派发器。

每轮派发最多清理 100 条过期终态任务的输入和结果，保留 UUID 防重放。同一 ID 再次提交返回 410。排队中和执行中的任务不受影响。关闭清理只能阻止后续删除，已清理内容需要从合规备份恢复。该策略不清理 Web 端成绩或批改记录。

## 隔离队列回归

在仓库根目录运行 `.venv/Scripts/python.exe -B services/ai/scripts/smoke_redis.py`。需要本机可执行 `redis-server` 和项目 Python 依赖。脚本在随机回环端口启动独立 Redis，核对进程归属后使用临时任务库、Celery solo Worker、两次派发和合成模型验证过期租约恢复与取消。退出时回收本次进程和目录。为兼容 Windows Redis 3，脚本禁用 Worker 远程控制，部署默认配置保持不变。Linux 容器、远控及真实模型的队列执行须单独验收。

内部任务库含输入和输出，部署需受控卷与备份，禁止公开接口或卷。
