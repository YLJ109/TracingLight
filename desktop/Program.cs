using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("溯光 TracingLight")]
[assembly: AssemblyProduct("溯光 TracingLight")]
[assembly: AssemblyVersion("1.0.2.0")]
[assembly: AssemblyFileVersion("1.0.2.0")]
[assembly: AssemblyInformationalVersion("1.0.2")]

namespace TracingLight {
    static class Program {
        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int processId);
        [STAThread] static void Main() {
#if RELEASE
            // Do not inherit a shared profile path from a developer or test session.
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",null);
#if CLOUD
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            Run(@"Local\TracingLight.Desktop.Cloud");
#elif LOCAL_STANDARD
            Run(@"Local\TracingLight.Desktop.LocalStandard");
#else
            Run(@"Local\TracingLight.Desktop.Release");
#endif
#else
            Run(@"Local\TracingLight.Desktop.5000");
#endif
        }
        internal static void Run(string key) {
            bool owner;
            using (var restore = new EventWaitHandle(false,EventResetMode.AutoReset,key+".Restore"))
            using (var singleton = new Mutex(true,key,out owner)) {
                if (!owner) {
                    var self = Process.GetCurrentProcess();
                    foreach (var other in Process.GetProcessesByName(self.ProcessName)) {
                        if (other.Id == self.Id || other.SessionId != self.SessionId) continue;
#if RELEASE
                        try {
                            if (!String.Equals(other.MainModule.FileName,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase)) continue;
                        } catch (System.ComponentModel.Win32Exception) { continue; }
#endif
                        AllowSetForegroundWindow(other.Id);
                        break;
                    }
                    restore.Set();
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var window = new Desktop()) {
                    var handle = window.Handle;
                    var listener = ThreadPool.RegisterWaitForSingleObject(restore,(state,timedOut)=>{
                        if (!window.IsHandleCreated || window.IsDisposed) return;
                        try { window.BeginInvoke(new Action(window.RestoreWindow)); }
                        catch (InvalidOperationException) { /* Window closed during activation. */ }
                    },null,Timeout.Infinite,false);
                    try { Application.Run(window); }
                    finally { listener.Unregister(null); }
                }
            }
        }
    }

    sealed partial class Desktop : Window {
        internal const string LocalService = "http://127.0.0.1:5000";
        string Origin;
#if RELEASE
        string profile { get { return ServiceAddress.Profile(Origin); } }
#else
        readonly string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"TracingLight","Desktop");
#endif
        static WebView2 NewBrowser() {
            return new WebView2 { Dock=DockStyle.Fill, Visible=false, DefaultBackgroundColor=Color.FromArgb(224,248,246) };
        }
        WebView2 web = NewBrowser();
        readonly Label status = new Label { AutoSize=true, ForeColor=Color.FromArgb(12,68,65), Font=new Font("Microsoft YaHei UI",12) };
        readonly ProgressBar loading = new ProgressBar { Style=ProgressBarStyle.Marquee, MarqueeAnimationSpeed=28,
            Visible=false, AccessibleName="正在加载页面" };
        readonly Button retry = new Button { Text="重新连接", Width=118, Height=38, FlatStyle=FlatStyle.Flat, Visible=false };
        readonly FlowLayoutPanel actions = new FlowLayoutPanel { WrapContents=false, Size=new Size(132,36) };
        readonly CancellationTokenSource lifetime = new CancellationTokenSource();
        bool connected, connecting;
        string home = "/";
        public Desktop(string origin=LocalService) {
            Origin=origin;
#if CLOUD
            Text="溯光云端版";
#elif LOCAL_STANDARD
            Text="溯光本地正式版";
#endif
            Controls.AddRange(new Control[]{web,status,retry,actions,loading});
            foreach (string label in new[]{"最小化","最大化","关闭"}) {
                var button = new Button { FlatStyle=FlatStyle.Flat, AccessibleName=label, Margin=Padding.Empty,
                    Size=new Size(44,36), Font=new Font("Segoe MDL2 Assets",10),
                    Text=label=="最小化"?"\uE921":label=="最大化"?"\uE922":"\uE8BB" };
                button.FlatAppearance.BorderSize=0;
                button.Click += (sender,e)=>Command(label=="关闭"?"close":label=="最小化"?"minimize":"maximize");
                actions.Controls.Add(button);
            }
            retry.Click += (s,e)=>Connect();
            Resize += (s,e)=>{ LayoutStatus(); SendState(); };
            Shown += (s,e)=>Connect();
            InitializeTray();
#if RELEASE
            InitializeConnection();
#endif
        }
        void LayoutStatus() {
            status.Location = new Point((ClientSize.Width-status.Width)/2, ClientSize.Height/2-40);
            retry.Location = new Point((ClientSize.Width-retry.Width)/2, ClientSize.Height/2+8);
            if (IsHandleCreated) loading.SetBounds((ClientSize.Width-Px(184))/2,ClientSize.Height/2-8,Px(184),Px(5));
            actions.Location = new Point(ClientSize.Width-actions.Width-12,12);
#if RELEASE
            if (connection!=null && IsHandleCreated) connection.CenterIn(ClientSize,Px(96));
#endif
        }
        void ShowStatus(string message,bool failed) {
#if RELEASE
            DisplayConnection(message,!failed);
#else
            HasPage=false;
            web.Visible=false;
            actions.Visible=status.Visible=true;
            retry.Visible=failed;
            loading.Visible=!failed;
            status.Text=message;
            LayoutStatus();
#endif
        }
        bool Local(string address) {
            Uri u;
            return Uri.TryCreate(address,UriKind.Absolute,out u) && u.GetLeftPart(UriPartial.Authority)==Origin;
        }
        void Command(string message) {
            if (FullScreen) return;
            if (message.Length==8 && message.StartsWith("resize-",StringComparison.Ordinal)) {
                ResizeFromPage(message[7]-'0');
                return;
            }
            switch (message) {
#if RELEASE
                case "service": BeginInvoke(new Action(ChangeService)); break;
#endif
                case "close": BeginInvoke(new Action(Close)); break;
                case "minimize": WindowState=FormWindowState.Minimized; break;
                case "maximize": ToggleMaximize(); break;
                case "ready": SendState(); break;
            }
        }
        string lastState;
        void SendState() {
            if (!connected || web.IsDisposed || web.CoreWebView2==null || !Local(web.CoreWebView2.Source)) return;
            var state=ExamActive?"exam":FullScreen?"fullscreen":WindowState==FormWindowState.Maximized?"maximized":"normal";
            if (state==lastState) return;
            web.CoreWebView2.PostWebMessageAsString(state);
            lastState=state;
        }
        async Task Prepare() {
            var env=await CoreWebView2Environment.CreateAsync(null,profile);
            lifetime.Token.ThrowIfCancellationRequested();
            await web.EnsureCoreWebView2Async(env);
            var core=web.CoreWebView2;
            core.Settings.IsNonClientRegionSupportEnabled=true;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
#if LOCAL_STANDARD
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
#endif
            core.Settings.IsBuiltInErrorPageEnabled=false;
            core.Settings.AreDefaultScriptDialogsEnabled=false;
            core.ScriptDialogOpening+=ShowPagePrompt;
            core.Settings.IsZoomControlEnabled=true;
            core.Settings.UserAgent+=" TracingLightDesktop/1";
            core.WebMessageReceived+=(s,e)=>{
                if (!Local(e.Source) || !Local(core.Source)) return;
                if (e.WebMessageAsJson.StartsWith("\"",StringComparison.Ordinal)) Command(e.TryGetWebMessageAsString());
            };
            core.NavigationStarting+=(s,e)=>{
                if (ExamActive) { e.Cancel=true; return; }
                if (Local(e.Uri)) { lastState=null; return; }
                e.Cancel=true;
                if (e.IsUserInitiated && !e.IsRedirected) OpenExternal(e.Uri);
#if RELEASE
                if (!HasPage && !ExamActive) ShowStatus("服务跳转到了其他地址，请核对学校提供的网址。",true);
#endif
            };
            core.NewWindowRequested+=(s,e)=>{
                e.Handled=true;
                if (!e.IsUserInitiated || ExamActive) return;
                if (Local(e.Uri)) core.Navigate(e.Uri); else OpenExternal(e.Uri);
            };
            ConfigureExam(core);
            core.NavigationCompleted+=(s,e)=>{
                if (e.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (!e.IsSuccess || e.HttpStatusCode>=400) {
                    SetFullScreen(false);
#if RELEASE
                    ShowStatus("页面未能加载，请检查网络或服务地址后重试。",true);
#else
                    ShowStatus("无法加载溯光，请检查本机 5000 服务。",true);
#endif
                    return;
                }
                HasPage=true;
                status.Visible=retry.Visible=actions.Visible=loading.Visible=false;
#if RELEASE
                connection.Visible=false;
                AcceptButton=null;
#endif
                web.Visible=true;
                web.Focus();
                lastState=null;
                SendState();
            };
            core.SourceChanged+=(s,e)=>{
                if (!Local(core.Source)) return;
                string route=new Uri(core.Source).AbsolutePath.Split('/')[1];
                home=route=="student"?"/student/learn":route=="teacher"?"/teacher/analytics":
                    route=="admin" || route=="ta"?"/"+route:"/";
            };
            using (var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("window.js"))) {
                string script=reader.ReadToEnd().Replace(LocalService,Origin);
#if RELEASE
                script=script.Replace("const serviceSettings = false;", "const serviceSettings = true;");
#endif
                await core.AddScriptToExecuteOnDocumentCreatedAsync(script);
            }
            connected=true;
        }
        static void OpenExternal(string url) {
            Uri uri;
            if (!Uri.TryCreate(url,UriKind.Absolute,out uri) || (uri.Scheme!="https" && uri.Scheme!="http")) return;
#if RELEASE
            if (uri.Scheme!="https" || uri.IsLoopback || uri.UserInfo.Length!=0 || String.IsNullOrEmpty(uri.Host)) return;
#endif
            try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true}); }
            catch (System.ComponentModel.Win32Exception) { MessageBox.Show("请先设置默认浏览器。","溯光"); }
        }
#if !RELEASE
        async void Connect() {
            if (connecting) return;
            connecting=true;
            ShowStatus("正在打开溯光…",false);
            try {
                if (!connected) await Prepare();
                if (Origin==LocalService) await Service.EnsureReady(lifetime.Token);
                lifetime.Token.ThrowIfCancellationRequested();
                web.CoreWebView2.Navigate(Origin+home);
            } catch (WebView2RuntimeNotFoundException) {
                ShowStatus("请安装 Microsoft Edge WebView2 运行时。",true);
            } catch (Exception error) {
                if (!lifetime.IsCancellationRequested)
                    ShowStatus(error is ApplicationException ? error.Message : "启动失败，请检查 WebView2 和本机服务。",true);
            } finally { connecting=false; }
        }
#endif
    }

#if !RELEASE
    static class Service {
        static Process launched;
        static async Task<bool> Ready(HttpClient client,CancellationToken token) {
            try {
                using (var response=await client.GetAsync(Desktop.LocalService+"/",token)) {
                    if (!response.IsSuccessStatusCode || !(await response.Content.ReadAsStringAsync()).Contains("TracingLight"))
                        throw new ApplicationException("端口 5000 正在响应其他内容，请检查溯光服务。");
                    return true;
                }
            } catch (HttpRequestException e) {
                var cause=e.GetBaseException() as System.Net.Sockets.SocketException;
                if (cause!=null && cause.SocketErrorCode==System.Net.Sockets.SocketError.ConnectionRefused) return false;
                throw;
            }
        }
        public static async Task EnsureReady(CancellationToken token) {
            using (var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseProxy=false})) {
                client.Timeout=TimeSpan.FromSeconds(6);
                if (await Ready(client,token)) return;
                if (launched==null || launched.HasExited) {
                    string root=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"..",".."));
                    foreach (string file in new[]{".next/BUILD_ID","src/server.ts",".env","node_modules/tsx/package.json"})
                        if (!File.Exists(Path.Combine(root,file))) throw new ApplicationException("请先在溯光项目中完成 setup.bat 部署。");
                    var info=new ProcessStartInfo("node.exe","--import tsx src/server.ts") {
                        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true
                    };
                    info.EnvironmentVariables["NODE_ENV"]="production";
                    info.EnvironmentVariables["TL_HOST"]="127.0.0.1";
                    info.EnvironmentVariables["PORT"]="5000";
                    info.EnvironmentVariables["COOKIE_SECURE"]="false";
                    launched=Process.Start(info);
                }
                for (int i=0;i<30;i++) {
                    await Task.Delay(400,token);
                    if (await Ready(client,token)) return;
                    if (launched.HasExited) break;
                }
                throw new ApplicationException("本机服务启动失败，请运行 start.bat 检查配置。");
            }
        }
    }
#endif
}
