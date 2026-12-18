# Windows x64 用户级安装包

在 Windows 上从项目根目录执行以下命令。首条命令生成发行客户端，第二条命令将其打包，最后一条命令执行隔离安装测试。

```powershell
pwsh -NoProfile -File desktop/build.ps1 -Release
pwsh -NoProfile -File desktop/installer/build.ps1
pwsh -NoProfile -File tests/windows-installer-smoke.ps1
Get-FileHash -Algorithm SHA256 -LiteralPath data/cache/windows-distribution/TracingLight-1.0.2-Setup.exe
```

默认产物为 `data/cache/windows-distribution/TracingLight-1.0.2-Setup.exe`。编译器首次从 [NSIS 3.11 便携包](https://community.chocolatey.org/packages/nsis.portable/3.11.0) 提取原版 ZIP，不执行包内安装脚本。每次编译都先验证 ZIP 的 SHA-256，再在独立缓存目录解压编译。编译器缓存位于 `data/cache/windows-installer/verified.zip`。离线构建可预先提供同一校验值的原版压缩包。

安装包使用 NSIS Unicode 引导程序，在 Windows x64 上安装 64 位客户端。构建时检查客户端和 WebView2Loader 的 PE 架构，仅打包 `desktop/release/bin` 中的主程序、圆角图标、三个 WebView2 DLL 及两份许可说明。目标机器需有 .NET Framework 4.8 和 WebView2 Evergreen 运行时。安装包不启动或部署教学服务器，不含服务器数据库、密钥及本机用户配置。当前安装包未签名。

双击安装到 `%LOCALAPPDATA%\Programs\TracingLight`，当前用户的开始菜单和桌面会获得快捷方式。已有同名快捷方式会保留。升级前请先从系统托盘退出已安装的客户端，运行新包即可升级。安装程序拒绝降级，遇到文件占用会尝试恢复旧文件。若存储故障或断电留下 `.prior` 或 `.new`，请保留现场并核对两个目录中的文件版本再恢复。

通过 Windows 设置中的“已安装的应用”卸载，也可运行安装目录内的 `Uninstall.exe`。卸载仅清理列出的客户端文件和仍指向该程序的快捷方式。独立用户数据目录 `%LOCALAPPDATA%\TracingLight\DesktopRelease` 保留。共用电脑请先在客户端退出账号。

测试脚本将相同安装逻辑编译到一次性缓存目录，隔离应用目录、开始菜单及桌面，不写当前用户的卸载注册表项。测试核对安装后文件摘要、两个不同位置的文件锁回滚、升级、拒绝降级、重装和卸载，以及第三方快捷方式和额外文档保留。本机已完成实际安装和版本升级，并核对注册表中的卸载入口。安装向导交互和真实卸载仍需在目标环境验收。
