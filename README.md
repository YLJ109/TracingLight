# 溯光 TracingLight

面向高校的课程教学与学习平台。学生可以学习课程、完成作业与考试并订正错题。教师和助教可以组织教学、跟踪进度。成绩由教师复核并公布。

[在线体验](https://m9zkhbptgd.coze.site/) · [产品官网](https://ylj109.github.io/TracingLight/) · [客户端下载](https://github.com/YLJ109/TracingLight/releases) · [部署手册](docs/部署.md) · [回归测试](docs/回归测试清单.md)

![当前版本的溯光学生首页，使用隔离演示数据](docs/screenshots/student-home.png)

## 客户端

| 平台 | 使用方式 |
| --- | --- |
| 网页 | 浏览器访问已部署的教学服务 |
| Windows x64 | 安装桌面客户端并连接教学服务 |
| Android | 安装签名 APK，填写可信 HTTPS 服务地址 |

Linux 和 macOS 支持部署 Web 服务，并可通过浏览器使用客户端功能。

## 部署

Windows 使用 PowerShell 运行 `./setup.bat` 和 `./start.bat`。Linux、macOS 和 Docker 的启动方式见 [部署手册](docs/部署.md)。默认服务地址为 http://127.0.0.1:5000。

项目使用 Next.js、React、TypeScript、Drizzle 和 SQLite。Node.js 24 与 pnpm 10.11.0 为 CI 基线。环境变量见 [.env.example](.env.example)。演示账号由服务端开关控制，只用于演示库。

## 开发与运维

| 目录 | 职责 |
| --- | --- |
| `src/app`、`src/features` | 路由和教学交互 |
| `src/services`、`src/modules/jobs` | 业务规则与后台任务 |
| `src/storage/database` | 数据结构和初始化 |
| `android`、`desktop` | 客户端源码与安装包构建 |
| `services`、`tests` | 运行维护与测试 |
| `site` | GitHub Pages 静态官网 |

运行 `pnpm validate` 检查类型和静态规则，运行 `pnpm build` 生成生产构建。上线前按 [恢复演练手册](docs/上线与恢复演练.md) 核对数据备份和回退流程。

## 角色与业务流程

| 角色 | 主要工作 |
| --- | --- |
| 学生 | 查看今日待办、学习课程资料、提交作业和考试、查看已公布成绩及错题 |
| 教师 | 管理课程与班级、发布教学任务、监考、复核评分并公布成绩 |
| 助教 | 在分配的课程范围内协助教学 |
| 管理员 | 管理组织、账号、课程、平台配置和模型用量 |

典型教学流程为教师发布任务、学生作答提交、后台批改、教师复核公布、学生订正。考试的开放时间、名单、答卷版本与截止时间以服务端为准。AI 答疑仅检索当前用户可访问的课程资料。

## 从源码运行

建议使用 Node.js 24 和 pnpm 10.11.0。首次初始化前，将项目根目录的 .env.example 复制为 .env 并按注释配置。Windows 也可执行 setup.bat 完成安装、初始化和构建。

```sh
pnpm install --frozen-lockfile
pnpm seed --if-missing
pnpm build
pnpm start
```

初始化命令会创建演示库，已有数据库会保留。需要空库时，可用 pnpm db:empty --help 查看参数。执行 pnpm dev 可启动开发服务。默认地址为 http://127.0.0.1:5000。

## 配置与生产边界

| 配置 | 用途 |
| --- | --- |
| JWT_SECRET | 会话签名密钥。每个部署实例应使用独立、持久化的随机值 |
| DATABASE_PATH | 活动 SQLite 文件。部署环境应挂载持久存储 |
| TL_HOST、PORT | 服务监听地址与端口 |
| COOKIE_SECURE | 公网 HTTPS 部署启用安全 Cookie |
| TL_ENABLE_DEMO_LOGIN | 仅在隔离演示环境打开 |
| AI_PROVIDER、DEEPSEEK_API_KEY | 模型供应商及凭据。仅在服务端配置 |

推荐先在测试环境按 [部署手册](docs/部署.md) 启动 Docker Compose，验证登录、作业提交和教师公布，再配置正式环境的 HTTPS 入口。默认 SQLite 写入由一个服务实例负责。数据库、上传文件和环境配置应分别纳入备份。客户端安装包从 [GitHub Releases](https://github.com/YLJ109/TracingLight/releases) 下载，并以同一版本的 SHA256 校验文件核对。

## CI、发布与验收

- **持续集成**覆盖 Windows、Linux 和 macOS，执行类型检查、静态检查、相关业务回归、生产构建和启动检查。Linux 另跑 Docker Compose 启动测试。
- **官网部署**由 GitHub Pages 工作流发布 site 目录。页面中的下载入口指向 GitHub Release 附件。
- **发版前检查**包含角色权限、提交回执、教师复核与公布、客户端安装升级和故障恢复。实机验收范围见 [回归测试清单](docs/回归测试清单.md)。
- **问题反馈**请提供系统平台、客户端版本、页面入口、复现步骤和预期结果。请将登录凭据、学生答卷和模型密钥从日志与截图中移除。
