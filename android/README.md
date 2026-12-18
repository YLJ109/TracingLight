# 溯光 Android

安装包的应用名为「溯光」，图标复用网站 Logo。Android WebView 加载同一套教学界面，学生、教师、助教和管理员继续使用原有账户与服务端权限。

签名发行版使用包名 `cn.tracinglight.mobile`，可与原来的 `cn.tracinglight.app` 同时安装。发行版无需 USB，网络不可达时显示本机连接页，支持重试、设置服务地址与恢复默认服务。也可长按桌面图标选择「服务地址」。换服务会清除登录状态。课程和考试需要访问教学服务器。

## 签名发行版

### 自动发现版

使用当前电脑公开的局域网 CA 证书制作安装包，使用原发布密钥签名。以下命令中的 `auto.invalid` 是构建选项，运行时不访问该域名。

```powershell
$out = New-Item -ItemType Directory -Force -Path data/cache/mobile-distribution
./android/release.ps1 -Server https://auto.invalid -LanCA "$env:LOCALAPPDATA/TracingLight/Lan/issuer.crt" -Output "$($out.FullName)/TracingLight-1.0.3-LAN.apk"
```

从[桌面快捷方式](../desktop/README.md)启动教学服务，手机连接同一 Wi-Fi 或电脑加入手机热点。首次自动发现并验证服务后，应用会保存电脑地址。下次先尝试该地址，连不上时才重新发现。长按溯光图标选择「服务地址」，可输入电脑私网 IP，或点「自动查找局域网电脑」立即重新发现。手动指定其他学校的 HTTPS 服务会清除当前登录状态。

自动发现包与电脑的 CA 对应，电脑换 IP 无需换包。应用在手机回环地址转发加密的 TCP 流量，WebView 使用稳定的 HTTPS 来源，证书只信任到该来源。电脑更换 CA 时需要重新制作安装包。无需打开 USB 调试或安装系统根证书。演示账号目录的授权方式见[局域网说明](../services/lan/README.md)。

### 固定地址版

使用 [局域网 HTTPS 服务](../services/lan/README.md) 时，先生成服务证书，再执行下列命令。仅首次在没有发行密钥的机器上加 `-InitializeSigningKey`。更换机器时应恢复原来的密钥。

```powershell
$out = New-Item -ItemType Directory -Force -Path data/cache/mobile-distribution
./android/release.ps1 -Server "https://${Bind}:5000" -LanCA "$env:LOCALAPPDATA/TracingLight/Lan/issuer.crt" -Output "$($out.FullName)/TracingLight-1.0.3.apk"
```

自建 CA 的公共证书只用于构建时指定的私网 IP，其他 HTTPS 地址仍由系统证书链验证。无需在手机系统里安装根证书。切换到学校公开受信任的 HTTPS 服务时可省略 `-LanCA`。更换自建证书或绑定 IP 要使用原签名重新打包。覆盖安装前核对签名指纹，不要卸载旧版本来绕过签名检查。

发行密钥保存在当前 Windows 用户的 `.android/TracingLightRelease`，密钥库的随机密码由当前用户的 Windows DPAPI 保护。请在迁移或重装 Windows 前使用安全存储备份密钥库和相应的密码凭据。复制受保护的密码文件不能保证在其他系统上恢复。不要把密钥、口令、用户配置打入安装包或提交到仓库。

## USB 调试版

仅调试包通过开发电脑的 USB 调试连接访问 5000 服务。开发电脑运行 `adb reverse tcp:5000 tcp:5000` 后，调试包访问 `http://127.0.0.1:5000`。

## 本地构建

使用 PowerShell 7、JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0。在仓库根目录运行下面的命令，输出目录需已存在。构建会拒绝覆盖已有安装包。

```powershell
.\android\build.ps1 -Sdk 'D:/AI-Tools/android-sdk' -Output 'data/cache/tracinglight-local.apk'
adb install -r data/cache/tracinglight-local.apk
```

调试签名保存在当前用户的 `.android` 目录。

## 脱离 USB 运行

先在手机浏览器中打开学校的 HTTPS 服务，确认当前网络可达且证书受信任。下面的示例域名需要替换成真实服务地址。仅允许来源地址，不能带路径、查询参数、账号或本机回环地址。此命令仍使用调试签名。

```powershell
.\android\build.ps1 -Sdk 'D:/AI-Tools/android-sdk' -Server 'https://learning.example.edu' -Output 'data/cache/tracinglight-https.apk'
```

正式签名还需提供 `-SigningKey` 和 `-SigningAlias`，并从当前进程环境传入 `TRACINGLIGHT_ANDROID_STORE_PASS`。密钥使用独立密码时，同时传入 `TRACINGLIGHT_ANDROID_KEY_PASS`。可通过 `-ExpectedSignerSha256` 指定预先核实的签名证书 SHA-256 指纹，格式为 64 位十六进制字符，无冒号。签名验证或指纹比对失败时不会导出安装包。发布包和已安装的调试包签名不同，不能互相覆盖安装。

```powershell
.\android\build.ps1 -Sdk $env:ANDROID_HOME -Server $schoolOrigin -SigningKey $keyStorePath -SigningAlias $keyAlias -ExpectedSignerSha256 $trustedCertificateSha256 -Output 'data/cache/tracinglight-signed.apk'
```

HTTPS 模式拒绝明文 HTTP，页面在配置的服务来源内打开。无法连接服务时，应用显示重连入口。发布前拔掉 USB，使用学校网络或已授权的移动网络独立启动。验证登录、完全关闭重开后的会话恢复、课堂资料、考试入口、断网重连、退出和再次启动。应用需要联网使用。

应用登录会话的有效期为 30 天。应用通过 WebView 的 Cookie 与服务端保持登录，并记录上次登录的角色入口。退出登录后清除会话。

附件输入会打开 Android 系统文件选择器，支持页面要求的单选或多选，浏览器仅接收用户选中的文件。定位签到由同源页面发起，需通过应用确认和 Android 位置授权，拒绝或取消后页面仍可按原流程提示。系统提供近似位置时，能否完成签到仍取决于服务端精度要求。应用仅向配置的服务来源转交视频权限，需用户确认并通过 Android 摄像头授权。真实取流、人脸检测、屏幕共享和定位签到均需逐项验收。

下载私有作业附件时，系统会要求确认保存位置。仅同源 `/api/assignment-attachments/` 下符合文件编号格式的下载会使用当前登录会话，服务端重新检查访问权限。下载拒绝重定向，单文件上限 20 MiB。验收时检查取消保存、本人下载、已交卷教师查看、无权限拒绝和下载中断。系统文件选择器或存储提供者可能在失败时留下空文件或不完整文件，请删除后重试。

## 离线检查

运行 `pwsh -NoProfile -File tests/android-build-smoke.ps1 -Sdk $env:ANDROID_HOME`。脚本在临时目录创建测试证书，检查回环地址拒绝、签名指纹、APK 内 HTTPS 地址、明文限制与防覆盖，结束后清理密钥和 APK。附件测试使用 JVM 模拟网络响应，覆盖登录 Cookie、跨来源、响应类型、拒绝重定向、超限及截断。演练不连接手机或真实服务，系统保存选择器仍需真机验收。
