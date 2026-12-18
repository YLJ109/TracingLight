# 溯光 TracingLight

面向高校的课程教学与学习平台。学生可以学习课程、完成作业与考试并订正错题。教师和助教可以组织教学、跟踪进度。成绩由教师复核并公布。

[产品官网](https://ylj109.github.io/TracingLight/) · [客户端下载](https://github.com/YLJ109/TracingLight/releases) · [部署手册](docs/部署.md) · [回归测试](docs/回归测试清单.md)

![溯光学生工作台](docs/screenshots/student-overview.png)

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
