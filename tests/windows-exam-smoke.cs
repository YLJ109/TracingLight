using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
namespace TracingLight {
    static class ExamSmoke {
        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int message,int command,int point);
        static Desktop app;
        static WebView2 web;
        static string log;
        static string stage;
        static void Checkpoint(string name) {
            stage=name;
            File.AppendAllText(log,name+"\n");
        }
        static async Task Until(string js) {
            for(int i=0;i<100;i++) {
                if(web.CoreWebView2!=null && web.Visible && await web.ExecuteScriptAsync("!!("+js+")")=="true") return;
                await Task.Delay(100);
            }
                    if(web.CoreWebView2!=null)
                        Checkpoint(await web.ExecuteScriptAsync("({entry:location.pathname==='/student/exams/1',take:location.pathname.endsWith('/take'),fullscreen:!!document.fullscreenElement,lock:!!document.querySelector('#exam-lock-title'),paper:!!document.querySelector('[data-exam]'),draft:Object.keys(localStorage).some(k=>k.startsWith('tl:exam:'))})"));
            throw new TimeoutException();
        }
        static async Task Click(string expression) {
            await Until(expression);
            await web.ExecuteScriptAsync("("+expression+").scrollIntoView({block:'center',behavior:'instant'})");
            await Until("(()=>{const b="+expression+";if(!b||b.disabled||document.fonts.status!=='loaded')return false;const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()");
            string pt=await web.ExecuteScriptAsync("(()=>{const r=("+expression+").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
            foreach(string kind in new[]{"mousePressed","mouseReleased"})
                await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent","{\"type\":\""+kind+"\",\"button\":\"left\",\"clickCount\":1,"+pt.Substring(1));
        }
        static string Button(string name) {return "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='"+name+"')";}
        static async Task ReloadPrompt(bool accept) {
            await web.ExecuteScriptAsync("setTimeout(()=>location.reload(),10)");
            for(int i=0;i<50;i++) {
                await Task.Delay(100);
                var dialog=Application.OpenForms.OfType<AppPrompt>().FirstOrDefault();
                if (dialog==null || !dialog.Visible) continue;
                if (dialog.Text!="重新加载页面？") throw new Exception("wrong prompt");
                string preview=Environment.GetEnvironmentVariable("TL_PROMPT_PREVIEW");
                if (!accept && !String.IsNullOrEmpty(preview)) {
                    using(var image=new Bitmap(dialog.Width,dialog.Height)) {
                        dialog.DrawToBitmap(image,dialog.ClientRectangle);
                        image.Save(preview,System.Drawing.Imaging.ImageFormat.Png);
                    }
                }
                dialog.Controls.OfType<Button>().Single(b=>b.Text==(accept?"重新加载":"留在此页")).PerformClick();
                return;
            }
            throw new TimeoutException();
        }
        static void Full() {
            if (!app.Visible || app.WindowState==FormWindowState.Minimized || app.Bounds!=Screen.FromControl(app).Bounds)
                throw new InvalidOperationException("not fullscreen");
        }
        static async Task Exercise() {
            string mode=Environment.GetEnvironmentVariable("TL_EXAM_CASE");
            if (mode=="resume") {
                Checkpoint("relaunch with same isolated profile");
                await Click(Button("继续作答"));
                await Click(Button("点击开始全屏考试"));
                await Until("document.fullscreenElement && document.querySelector('[id^=exam-q-] button[aria-pressed=true]')");
                await Until("!Object.keys(localStorage).some(k=>k.startsWith('tl:exam:'))");
                await Task.Delay(250);
                Full();
                Checkpoint("resumed and synced after process restart: PASS");
                return;
            }
            Checkpoint("isolated login");
            await Until("document.querySelector('#captcha')?.value.length===4");
            await Click("document.querySelector('button[type=submit]')");
            await Until("location.pathname==='/student/learn' && document.querySelector('.app-shell')");
            Checkpoint("start synthetic attempt");
            await web.ExecuteScriptAsync("location.href='/student/exams/1'");
            await Click(Button("进入考试"));
            Checkpoint("entry button clicked");
            if (mode=="optional") {
                await Until("document.querySelector('[data-exam]') && !document.querySelector('#exam-lock-title') && !document.querySelector('tl-caption').hidden");
                await Click("document.querySelector('[id^=exam-q-] button[aria-pressed]')");
                await Until("document.body.textContent.includes('已保存 ')");
                await web.ExecuteScriptAsync("window.tlPreviousPage=true");
                Checkpoint("custom prompt: stay");
                await ReloadPrompt(false);
                await Until("window.tlPreviousPage && document.querySelector('[data-exam]')");
                Checkpoint("custom prompt: reload");
                await ReloadPrompt(true);
                await Until("!window.tlPreviousPage && document.querySelector('[data-exam]')");
                SendMessage(app.Handle,0x112,0xF020,0);
                if (app.WindowState!=FormWindowState.Minimized) throw new Exception("teacher setting ignored");
                Checkpoint("optional fullscreen: PASS");
                return;
            }
            if (mode=="automatic") app.WindowState=FormWindowState.Maximized;
            await Click(Button("点击开始全屏考试"));
            await Until("document.fullscreenElement");
            await Task.Delay(400);
            Full();
            Checkpoint("enter fullscreen and select answer");
            if (mode=="interrupted") {
                await Until("document.body.textContent.includes('已保存 ')");
                await web.ExecuteScriptAsync("const savedFetch=window.fetch;window.fetch=(...a)=>String(a[0]).endsWith('/answer')?Promise.reject(new TypeError('offline')):savedFetch(...a)");
            }
            await Click("document.querySelector('[id^=exam-q-] button[aria-pressed]')");
            if (mode=="interrupted") {
                await Until("Object.keys(localStorage).some(k=>k.startsWith('tl:exam:')) && document.body.textContent.includes('本机已加密暂存')");
                await Task.Delay(1000);
                Checkpoint("INTERRUPTED");
                Environment.Exit(0);
            }
            foreach (string kind in new[]{"rawKeyDown","keyUp"})
                await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\""+kind+"\",\"code\":\"F11\",\"key\":\"F11\",\"windowsVirtualKeyCode\":122}");
            await Until("document.querySelector('#exam-lock-title') && !document.fullscreenElement");
            await Task.Delay(300);
            Checkpoint("page locked after F11, verify host still fullscreen");
            Full();
            await Until("document.querySelector('tl-caption')?.hidden");
            await Click(Button("返回全屏继续答题"));
            await Until("document.fullscreenElement && !document.querySelector('#exam-lock-title')");
            if (mode=="automatic") {
                Checkpoint("exits 2 and 3 keep native lock, fourth submits");
                for(int n=2;n<=4;n++) {
                    if (n==2) {
                        Checkpoint("temporary focus change to a blank test window");
                        using (var other=new Form { Size=new Size(200,100),ShowInTaskbar=false,Text="Focus test" }) {
                            other.Show(app);
                            other.Activate();
                            await Until("document.querySelector('#exam-lock-title') && !document.fullscreenElement");
                        }
                        app.Activate();
                        web.Focus();
                    } else await web.ExecuteScriptAsync("document.exitFullscreen()");
                    if(n<4) {
                        await Until("document.querySelector('#exam-lock-title') && !document.fullscreenElement");
                        Full();
                        await Task.Delay(250);
                        await Click(Button("返回全屏继续答题"));
                        await Until("document.fullscreenElement && !document.querySelector('#exam-lock-title')");
                    }
                }
                await Until("document.body.textContent.includes('提交成功') && !document.querySelector('tl-caption').hidden");
                if(app.WindowState!=FormWindowState.Maximized) throw new Exception("maximized state lost");
                Checkpoint("automatic submission: PASS");
                return;
            }
            Checkpoint("minimize and window close blocked");
            SendMessage(app.Handle,0x112,0xF020,0);
            SendMessage(app.Handle,0x112,0xF060,0);
            SendMessage(app.Handle,0x10,0,0);
            await Task.Delay(250);
            Full();
            if (app.OwnedForms.Length>0) throw new Exception("unexpected dialog");
            await Until("document.querySelector('#exam-lock-title') && document.body.textContent.includes('已退出全屏 2 次')");
            await Click(Button("返回全屏继续答题"));
            await Until("document.fullscreenElement && !document.querySelector('#exam-lock-title')");
            Checkpoint("reload and back navigation blocked");
            await web.ExecuteScriptAsync("location.reload()");
            await Task.Delay(400);
            await web.ExecuteScriptAsync("history.back()");
            await Task.Delay(400);
            Full();
            await Until("location.pathname==='/student/exams/1/take' && document.fullscreenElement && !document.querySelector('#exam-lock-title')");
            Checkpoint("simulated dropped submit");
            await web.ExecuteScriptAsync("const originalFetch=window.fetch;window.fetch=(...a)=>String(a[0]).endsWith('/submit')?Promise.reject(new TypeError('offline')):originalFetch(...a)");
            await Click(Button("交卷"));
            await Click(Button("确认交卷"));
            await Until("document.body.textContent.includes('网络异常')");
            Full();
            await web.ExecuteScriptAsync("window.fetch=originalFetch");
            Checkpoint("manual retry and server receipt");
            await Click(Button("确认交卷"));
            await Until("document.body.textContent.includes('提交成功') && !document.fullscreenElement && !document.querySelector('tl-caption')?.hidden && !localStorage.getItem('tl-desktop-exam')");
            await Task.Delay(200);
            if (app.Bounds==Screen.FromControl(app).Bounds) throw new Exception("did not restore");
            Checkpoint("PASS");
        }
        internal static void Run(int port,Guid id) {
            log=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,id+".txt");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            app=new Desktop("http://127.0.0.1:"+port);
            foreach(Control c in app.Controls) if (c is WebView2) web=(WebView2)c;
            app.Shown+=async (s,e)=>{
                try {await Exercise(); Environment.ExitCode=0;}
                catch(Exception error){
                    Checkpoint("FAIL "+stage+" "+error.GetType().Name);
                    Environment.ExitCode=1;
                }
                finally {app.Dispose();Application.ExitThread();}
            };
            Application.Run(app);
        }
    }
}
