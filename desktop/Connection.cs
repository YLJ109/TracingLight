using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace TracingLight {
    sealed class ConnectionCard : Panel {
        static readonly Color Ink=Color.FromArgb(16,53,54), Muted=Color.FromArgb(78,104,106),
            Teal=Color.FromArgb(0,112,95), Tint=Color.FromArgb(232,247,243);
        internal readonly TextBox Address=new TextBox { BorderStyle=BorderStyle.None, MaxLength=300,
            AccessibleName="服务地址", ForeColor=Ink, TabIndex=0 };
        internal readonly Button Submit=ActionButton("连接服务",true,1);
        internal readonly Button LocalButton=ActionButton(ServiceAddress.DefaultAction,false,2);
        internal readonly Button Back=ActionButton("返回",false,3);
        readonly Icon logo;
        readonly ProgressBar progress=new ProgressBar { Style=ProgressBarStyle.Marquee, MarqueeAnimationSpeed=28,
            Visible=false, AccessibleName="正在连接" };
        string message="";
        bool busy;
        string previousAddress;
        int dpi=96;
        int ScalePx(int n) { return (int)Math.Round(dpi*n/96.0); }
        static Button ActionButton(string label,bool primary,int index) {
            var button=new Button { Text=label, AccessibleName=label, FlatStyle=FlatStyle.Flat,
                BackColor=primary?Teal:Tint, ForeColor=primary?Color.White:Teal,
                TabIndex=index, Cursor=Cursors.Hand };
            button.FlatAppearance.BorderSize=0;
            button.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(0,91,80):Color.FromArgb(211,240,234);
            button.Resize+=(s,e)=>{
                using (var path=Rounded(button.ClientRectangle,button.Height/2)) {
                    var previous=button.Region;
                    button.Region=new Region(path);
                    if (previous!=null) previous.Dispose();
                }
            };
            return button;
        }
        internal ConnectionCard(Icon mark) {
            logo=mark;
            BackColor=Color.White;
            Font=new Font("Microsoft YaHei UI",10);
            DoubleBuffered=true;
            Address.Enter+=(s,e)=>Invalidate();
            Address.Leave+=(s,e)=>Invalidate();
            Address.TextChanged+=(s,e)=>UpdateCaption();
            Controls.AddRange(new Control[]{Address,Submit,LocalButton,Back,progress});
        }
        void UpdateCaption() {
            Submit.Text=Submit.AccessibleName=busy?"正在连接…":Address.Text==previousAddress?"重新连接":"连接并保存";
        }
        internal void ShowMessage(string text,bool checking,bool canReturn) {
            message=text;
            busy=checking;
            progress.Visible=busy;
            if (checking) previousAddress=Address.Text;
            Address.ReadOnly=busy;
            Submit.Enabled=LocalButton.Enabled=Back.Enabled=!busy;
            Back.Visible=canReturn;
            UpdateCaption();
            AccessibleDescription=text;
            Invalidate();
        }
        static GraphicsPath Rounded(Rectangle box,int radius) {
            int d=radius*2;
            var path=new GraphicsPath();
            path.AddArc(box.X,box.Y,d,d,180,90);
            path.AddArc(box.Right-d,box.Y,d,d,270,90);
            path.AddArc(box.Right-d,box.Bottom-d,d,d,0,90);
            path.AddArc(box.X,box.Bottom-d,d,d,90,90);
            path.CloseFigure();
            return path;
        }
        internal void CenterIn(Size client,int nextDpi) {
            dpi=nextDpi;
            var w=ScalePx(528);
            var h=ScalePx(390);
            SetBounds((client.Width-w)/2,(client.Height-h)/2,w,h);
            using (var path=Rounded(ClientRectangle,ScalePx(24))) {
                var old=Region;
                Region=new Region(path);
                if (old!=null) old.Dispose();
            }
            Address.SetBounds(ScalePx(50),ScalePx(214)-Address.PreferredHeight/2,ScalePx(428),Address.PreferredHeight);
            Back.SetBounds(ScalePx(36),ScalePx(304),ScalePx(82),ScalePx(44));
            LocalButton.SetBounds(ScalePx(174),ScalePx(304),ScalePx(142),ScalePx(44));
            Submit.SetBounds(ScalePx(328),ScalePx(304),ScalePx(164),ScalePx(44));
            progress.SetBounds(ScalePx(36),ScalePx(366),ScalePx(456),ScalePx(5));
        }
        void Draw(Graphics g,string text,int x,int y,int height,float pt,bool bold,Color color) {
            using (var font=new Font(Font.FontFamily,pt,bold?FontStyle.Bold:FontStyle.Regular)) {
                var area=new Rectangle(ScalePx(x),ScalePx(y),Width-ScalePx(x+32),ScalePx(height));
                TextRenderer.DrawText(g,text,font,area,color,TextFormatFlags.Left|TextFormatFlags.VerticalCenter|
                    TextFormatFlags.NoPrefix|TextFormatFlags.WordBreak|TextFormatFlags.EndEllipsis);
            }
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.DrawIcon(logo,new Rectangle(ScalePx(35),ScalePx(30),ScalePx(36),ScalePx(36)));
            Draw(g,"溯光  TracingLight",79,28,40,12,true,Ink);
            Draw(g,"连接教学平台",34,76,44,19,true,Ink);
            Draw(g,ServiceAddress.HelpText,35,120,28,10,false,Muted);
            Draw(g,"服务地址",35,156,26,10,true,Ink);
            using (var path=Rounded(new Rectangle(ScalePx(36),ScalePx(190),ScalePx(456),ScalePx(48)),ScalePx(10)))
            using (var pen=new Pen(Address.Focused?Teal:Color.FromArgb(178,205,202),Address.Focused?2:1))
                g.DrawPath(pen,path);
            Draw(g,message,35,244,46,9.5f,false,busy?Teal:Color.FromArgb(150,75,28));
        }
    }

    static class ServiceAddress {
#if CLOUD
        const string ProfileDirectory="DesktopCloud";
        internal const string DefaultOrigin="https://m9zkhbptgd.coze.site";
        internal const string DefaultAction="使用默认云端";
        internal const string HelpText="使用默认云端服务，或填写其他溯光 HTTPS 地址。";
#elif LOCAL_STANDARD
        const string ProfileDirectory="DesktopLocalStandard";
        internal const string DefaultOrigin=Desktop.LocalService;
        internal const string DefaultAction="使用本机服务";
        internal const string HelpText="确认溯光本地正式版服务正在运行。";
#else
        const string ProfileDirectory="DesktopRelease";
        internal const string DefaultOrigin=Desktop.LocalService;
        internal const string DefaultAction="使用本机服务";
        internal const string HelpText="使用学校提供的 HTTPS 地址，或连接已启动的本机服务。";
#endif
        static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TracingLight",ProfileDirectory);
        static readonly string Config=Path.Combine(Root,"service.txt");
        internal static bool TryParse(string value,out string origin) {
            origin=null;
            string raw=(value??"").Trim();
#if !CLOUD
            if (raw==Desktop.LocalService || raw==Desktop.LocalService+"/") {
                origin=Desktop.LocalService;
                return true;
            }
#endif
            Uri uri;
            if (raw.Length>300 || !Regex.IsMatch(raw,@"\Ahttps://(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::[0-9]{1,5})?/?\z",
                RegexOptions.IgnoreCase|RegexOptions.CultureInvariant) ||
                !Uri.TryCreate(raw,UriKind.Absolute,out uri) || uri.Scheme!=Uri.UriSchemeHttps ||
                uri.IsLoopback || uri.Port<=0 || uri.Host.EndsWith(".") || uri.Host.EndsWith(".localhost") ||
                uri.HostNameType==UriHostNameType.Basic || uri.UserInfo.Length!=0 || uri.AbsolutePath!="/" ||
                uri.Query.Length!=0 || uri.Fragment.Length!=0) return false;
            IPAddress ip;
            if (IPAddress.TryParse(uri.DnsSafeHost,out ip)) {
                if (ip.IsIPv4MappedToIPv6) ip=ip.MapToIPv4();
                if (IPAddress.IsLoopback(ip) || IPAddress.Any.Equals(ip) || IPAddress.IPv6Any.Equals(ip)) return false;
            }
            origin=uri.GetLeftPart(UriPartial.Authority);
            return true;
        }
        internal static string Profile(string origin) {
            using (var hash=SHA256.Create()) {
                string key=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(origin))).Replace("-","");
                return Path.Combine(Root,"Profiles",key);
            }
        }
        internal static string Read() {
            if (!File.Exists(Config)) return DefaultOrigin;
            string origin;
            if (new FileInfo(Config).Length>1024 || !TryParse(File.ReadAllText(Config),out origin))
                throw new ApplicationException("已保存的地址无效，请重新设置。");
            return origin;
        }
        internal static void Save(string origin) {
            Directory.CreateDirectory(Root);
            string temp=Path.Combine(Root,Guid.NewGuid().ToString("N")+".tmp");
            try {
                File.WriteAllText(temp,origin);
                if (File.Exists(Config)) File.Replace(temp,Config,null);
                else File.Move(temp,Config);
            } finally {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
        internal static async Task Verify(string origin,CancellationToken token) {
            bool local=origin==Desktop.LocalService;
            using (var client=new HttpClient(new HttpClientHandler {
                AllowAutoRedirect=false,UseCookies=false,UseProxy=!local,
                AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate
            })) {
                client.Timeout=TimeSpan.FromSeconds(local?3:10);
                client.MaxResponseContentBufferSize=1024*1024;
                using (var response=await client.GetAsync(origin+"/",token)) {
                    var type=response.Content.Headers.ContentType;
                    string page=response.StatusCode==HttpStatusCode.OK && type!=null &&
                        String.Equals(type.MediaType,"text/html",StringComparison.OrdinalIgnoreCase)
                        ? await response.Content.ReadAsStringAsync() : "";
                    if (!page.Contains("<title>溯光 TracingLight") || !page.Contains("/_next/static/") || !page.Contains("/logo.png"))
                        throw new ApplicationException("未识别到溯光登录页，请核对服务地址。");
                }
            }
        }
    }

    sealed partial class Desktop {
        ConnectionCard connection;
        bool returnToPage;
        bool initialConfigError;

        void InitializeConnection() {
            connection=new ConnectionCard(Icon);
            Controls.Add(connection);
            connection.Submit.Click+=(s,e)=>Connect();
            connection.LocalButton.Click+=(s,e)=>{ connection.Address.Text=ServiceAddress.DefaultOrigin; Connect(); };
            connection.Back.Click+=(s,e)=>ReturnToPage();
            var settings=new ToolStripMenuItem("服务地址") { ShortcutKeyDisplayString="Ctrl+," };
            settings.Click+=(s,e)=>{ RestoreWindow(); ChangeService(); };
            trayMenu.Items.Insert(1,settings);
            trayMenu.Opening+=(s,e)=>settings.Enabled=CanChangeService();
            try { Origin=ServiceAddress.Read(); }
            catch (Exception error) {
                Origin=null;
                initialConfigError=true;
                connection.ShowMessage(error is ApplicationException ? error.Message : "无法读取上次的服务配置。",false,false);
            }
            connection.Address.Text=Origin??"";
        }

        bool CanChangeService() {
            return !connecting && !FullScreen && !ExamActive && prompt==null && !Disposing && !IsDisposed;
        }
        void ChangeService() {
            if (!CanChangeService()) return;
            if (HasPage) {
                returnToPage=true;
                connection.Address.Text=Origin;
                DisplayConnection("切换服务将关闭当前页面，请先保存进度。",false);
            }
            connection.Address.Focus();
            connection.Address.SelectAll();
        }
        void ReturnToPage() {
            if (!returnToPage || !CanChangeService()) return;
            returnToPage=false;
            HasPage=true;
            actions.Visible=connection.Visible=false;
            AcceptButton=null;
            web.Visible=true;
            web.Focus();
        }
        void DisplayConnection(string message,bool busy) {
            if (IsDisposed || Disposing || ExamActive) return;
            HasPage=false;
            web.Visible=status.Visible=retry.Visible=false;
            actions.Visible=connection.Visible=true;
            connection.ShowMessage(message,busy,returnToPage);
            AcceptButton=connection.Submit;
            LayoutStatus();
            if (!busy) connection.Address.Focus();
        }
        async void Connect() {
            if (!CanChangeService()) return;
            if (initialConfigError) {
                initialConfigError=false;
                DisplayConnection(connection.AccessibleDescription,false);
                return;
            }
            string target;
            if (!ServiceAddress.TryParse(connection.Address.Text,out target)) {
                DisplayConnection("请输入完整的 HTTPS 地址，不含账号、页面路径或参数。",false);
                return;
            }
            connecting=true;
            bool verified=false;
            DisplayConnection("正在检查溯光服务…",true);
            try {
                await ServiceAddress.Verify(target,lifetime.Token);
                verified=true;
                lifetime.Token.ThrowIfCancellationRequested();
                if (ExamActive || FullScreen) return;
                if (target!=Origin || connected) {
                    if (target!=Origin) {
                        ServiceAddress.Save(target);
                        Origin=target;
                        home="/";
                    }
                    returnToPage=false;
                    connected=false;
                    Controls.Remove(web);
                    web.Dispose();
                    web=NewBrowser();
                    Controls.Add(web);
                }
                if (!connected) await Prepare();
                lifetime.Token.ThrowIfCancellationRequested();
                returnToPage=false;
                web.CoreWebView2.Navigate(Origin+home);
            } catch (WebView2RuntimeNotFoundException) {
                DisplayConnection("请安装 Microsoft Edge WebView2 运行时后重试。",false);
            } catch (Exception error) {
                if (lifetime.IsCancellationRequested) return;
                string message=target==LocalService ? "本机服务未连接。可启动本机服务或填写学校地址。"
                    : "无法连接，请检查网络、服务地址和 HTTPS 证书。";
                if (verified) message="服务已连接，但无法打开页面。请检查 WebView2 运行时。";
                if (error is IOException || error is UnauthorizedAccessException) message="无法访问本地配置，请检查用户目录权限。";
                if (error is ApplicationException) message=error.Message;
                DisplayConnection(message,false);
            } finally { connecting=false; }
        }
    }
}
