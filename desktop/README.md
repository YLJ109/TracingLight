# 溯光 TracingLight 桌面端

## 安装版

在 Windows x64 上双击[安装程序](installer/README.md)安装。客户端需要 WebView2 Evergreen 和 .NET Framework 4.8。安装后不需要源代码、Node.js 或 PowerShell。教学服务需单独运行，默认连接本机 127.0.0.1 的 5000 端口。按 `Ctrl+,` 或选择托盘的「服务地址」可切换到受信任的 HTTPS 教学服务。不同服务分开保存登录和浏览器数据。考试锁定期间不可切换。

安装版应用数据保存在 `%LOCALAPPDATA%\TracingLight\DesktopRelease`。只有开发版会尝试从项目目录启动服务。退出程序时可选择收进托盘。

## 云端版

云端版默认打开 `https://m9zkhbptgd.coze.site/`，使用独立的登录状态和服务地址设置。按 `Ctrl+,` 或从托盘打开「服务地址」，可绑定其他受信任的溯光 HTTPS 域名。使用 `pwsh -NoProfile -File desktop/build.ps1 -Cloud` 构建。将输出目录完整复制或解压后双击「溯光云端版.exe」。目标机需要 Windows x64、.NET Framework 4.8 和 WebView2 Evergreen。

## 同机部署

首次构建本地双版本时，设置 `$env:TL_DESKTOP_BUILD_DIR='data/cache/desktop-standard-build'` 后执行 `pnpm build`，再执行 `./desktop/build.ps1 -LocalStandard` 构建正式版客户端。用 `./desktop/shortcuts.ps1 -Demo` 和 `./desktop/shortcuts.ps1 -Standard` 创建相应的桌面快捷方式。演示账号可在演示版登录页快捷填入，教师允许的演示考试可跳过摄像头。

本地正式版只监听回环地址，可以手动使用同一套演示账号登录。首次生成的考试不允许跳过摄像头，教师可以按场次修改。两版首次启动时分别创建数据库、会话密钥和文件目录，分别保存到 `data/desktop-demo` 与 `data/desktop-standard`。原有项目数据保留。两版使用 5000 端口，切换前请退出正在运行的版本。

先用 `setup.bat` 完成本机部署，安装客户端或构建开发版后，使用 PowerShell 7 执行 `./desktop/shortcuts.ps1`。仅在演示环境加 `-Demo`。两个快捷方式调用项目目录中的 `desktop/launch.ps1`，依赖本机 Node.js 和生产构建，无需 Docker。移动项目或更换 PowerShell 路径后需重新创建快捷方式。

| 入口 | 启动与退出 |
| --- | --- |
| 溯光 | 隐藏终端。收进托盘后教学服务继续运行。选择「退出应用」时随客户端停止本次启动的服务，手机也会断开。 |
| 溯光（带终端） | 显示服务日志。退出客户端后服务仍运行。关闭终端会停止服务，并向本机客户端发送关闭请求。 |

两个入口冷启动时都会显示加载窗口。进入桌面客户端后，点击站内链接会在窗口顶部显示进度条，切页完成后自动收起。

先直接启动再点「带终端」，会显示原服务的终端，此后由终端控制服务退出。重复打开任一入口都复用正在运行的服务。通过 `start.bat` 等独立启动的服务仍由原入口管理。已保存的局域网配置会自动启用，前端、后端和 HTTPS 网关共用一个 Node 进程。首次配置见[局域网部署](../services/lan/README.md)。

## 开发版

桌面端适用 Windows 10 1809 以上或 Windows 11 x64，需要 .NET Framework 4.8、PowerShell 7 和 Edge WebView2 Evergreen 运行时。先按[项目说明](../README.md)部署。首次构建下载锁定版本的微软 WebView2 SDK 并核对 SHA-256，后续复用本机缓存。

在项目根目录运行以下命令。

```powershell
pwsh -NoProfile -File desktop/build.ps1 -Shortcut
& ".\desktop\bin\溯光 TracingLight.exe"
```

保留程序旁的 DLL、图标、微软许可文件与项目目录。客户端优先连接本机 127.0.0.1 的 5000 服务。端口无服务时尝试从当前项目启动生产服务，检查到其他内容时提示处理端口冲突。关闭客户端不会停止后台教学服务。此版本未签发 Windows 发布证书。

## 窗口与账号

- 拖动顶部空白处移动窗口，双击切换最大化和还原。四边和四角可以缩放。
- 有未保存内容时，重新加载提示默认选择「留在此页」。点关闭或按 Alt+F4，可退出应用或收进系统托盘。单击托盘图标或重开快捷方式恢复原窗口。右击托盘图标可直接退出。
- 网页、Windows 和安卓分别保存会话。新登录的 Windows 和安卓会话有效期 30 天，网页为 7 天。退出只清除当前客户端登录，改密、禁用或修改角色仍按服务端规则使旧会话失效。
- 应用数据存放在当前 Windows 用户的本地应用数据目录下的 TracingLight/Desktop。切勿在未同步答卷时清除配置文件。

## 考试与恢复

教师启用全屏作答时，学生点击进入全屏后，桌面窗口隐藏标题控件，拒绝普通关闭、最小化和导航。窗口锁定与网页全屏独立。监考页收到全屏退出事件时按教师设置处理。配置为最多允许三次时，第四次退出触发强制交卷。启用锁定后不要在考试中尝试系统任务切换。

交卷结果以本场考试提交接口或监考接口的成功回执为准。网络失败时保留窗口与重试入口。倒计时采用服务器个人截止时间。断线期间可在原设备暂存加密草稿，恢复后需重新通过准入、答卷和版本校验。换设备可恢复服务器确认过的作答。恢复后请核对最后几题。清除存储、草稿过期、设备存储不可用或写入完成前突然断电，都可能导致尚未同步的输入无法恢复。

重新启动客户端时会尝试恢复有效会话并回到未完成考试的入场页。也可通过「我的考试」选择「继续作答」。重新入场沿用原考次和已累计次数。教师可核对重新入场和心跳中断。仅凭心跳中断无法判定故意退出。新版本有入场、重入或心跳记录的考次到期后由后台按已保存作答交卷。服务离线时将在恢复后检查，不自动处理历史无入场信号的遗留答卷。

锁定只针对当前应用窗口。操作系统的关机、强制结束进程、其他设备及系统级切换仍可能发生。正式考场应结合受管设备策略和人工监考。

## 回归

启动方式测试需先关闭 5000 服务，执行 `pwsh -NoProfile -File tests/windows-launch-smoke.ps1`。测试使用独立数据库和 WebView 配置。另行启动 5000 服务后可运行以下窗口测试。考试测试使用独立的临时数据库、会话、回环端口和模拟学生账号，不使用正式考试。测试会显示独立窗口。

```powershell
pwsh -NoProfile -File tests/windows-shell-smoke.ps1
node --import tsx tests/windows-exam-smoke.cjs
node --import tsx tests/android-session-smoke.cjs
node --import tsx tests/exam-recovery-smoke.cjs
```
