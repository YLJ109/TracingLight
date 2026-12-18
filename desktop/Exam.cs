using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace TracingLight {
    sealed partial class Desktop {
        // The host and HTML fullscreen states are independent. The page may exit HTML
        // fullscreen to show its proctor lock while the native window stays on screen.
        string examApi;
        bool ExamActive { get { return examApi!=null; } }
        void ConfigureExam(CoreWebView2 core) {
            core.ContainsFullScreenElementChanged+=(s,e)=>{
                bool html=core.ContainsFullScreenElement;
                if (html && !ExamActive && Local(core.Source)) {
                    var match=Regex.Match(new Uri(core.Source).AbsolutePath,@"^/student/exams/([0-9]+)/take/?$");
                    if (match.Success) {
                        examApi=Origin+"/api/student/exams/"+match.Groups[1].Value+"/";
                        core.Settings.AreBrowserAcceleratorKeysEnabled=false;
                        core.Settings.IsSwipeNavigationEnabled=false;
                    }
                }
                SetFullScreen(ExamActive || html);
                SendState();
            };
            core.WebResourceResponseReceived+=CheckExamReceipt;
            core.ProcessFailed+=(s,e)=>{
                if (!ExamActive || (e.ProcessFailedKind!=CoreWebView2ProcessFailedKind.RenderProcessExited &&
                    e.ProcessFailedKind!=CoreWebView2ProcessFailedKind.BrowserProcessExited)) return;
                examApi=null;
                SetFullScreen(false);
                ShowStatus("考试页面已中断，请重新进入考试核对作答。",true);
            };
        }
        static bool Flag(Dictionary<string,object> result,string field) {
            object value;
            return result!=null && result.TryGetValue(field,out value) && value is bool && (bool)value;
        }
        async void CheckExamReceipt(object sender,CoreWebView2WebResourceResponseReceivedEventArgs e) {
            if (!ExamActive || e.Request.Method!="POST") return;
            var session=examApi;
            bool submit=e.Request.Uri==session+"submit";
            if (!submit && e.Request.Uri!=session+"proctor") return;
            if (e.Response.StatusCode==401) {
                // An expired login cannot receive a receipt. Remove the paper before allowing reauthentication.
                EndExam();
                web.CoreWebView2.Navigate(Origin+"/");
                return;
            }
            if (e.Response.StatusCode!=200) return;
            try {
                // Only read the small completion receipt, never the question paper or outgoing answers.
                using (var stream=await e.Response.GetContentAsync()) {
                    if (stream==null || !Object.ReferenceEquals(session,examApi) || IsDisposed) return;
                    using (var reader=new StreamReader(stream)) {
                        var json=await reader.ReadToEndAsync();
                        if (!Object.ReferenceEquals(session,examApi) || IsDisposed || json.Length>16384) return;
                        var result=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(json);
                        object value;
                        DateTimeOffset timestamp;
                        if (!Flag(result,"ok")) return;
                        bool finished=submit
                            ? result.TryGetValue("submitted_at",out value) && DateTimeOffset.TryParse(value as string,out timestamp)
                            : Flag(result,"auto_submitted") || Flag(result,"finished");
                        if (finished) EndExam();
                    }
                }
            } catch (Exception err) {
                // An unreadable response cannot release the window. The next heartbeat can confirm completion.
                System.Diagnostics.Trace.TraceWarning("Exam receipt unavailable: "+err.GetType().Name);
            }
        }
        void EndExam() {
            examApi=null;
            var core=web.CoreWebView2;
            core.PostWebMessageAsString("exam-ended");
            core.Settings.AreBrowserAcceleratorKeysEnabled=true;
            core.Settings.IsSwipeNavigationEnabled=true;
            SetFullScreen(core.ContainsFullScreenElement);
            SendState();
        }
        void AttemptedExit() {
            if (web.CoreWebView2!=null && web.CoreWebView2.ContainsFullScreenElement)
                web.CoreWebView2.PostWebMessageAsString("attempted-exit");
        }
        protected override void WndProc(ref Message m) {
            // A title-bar close is WM_SYSCOMMAND, but shell taskbar close can send WM_CLOSE directly.
            if (ExamActive && m.Msg==0x10) {
                AttemptedExit();
                m.Result=IntPtr.Zero;
                return;
            }
            if (ExamActive && m.Msg==0x112) {
                switch (m.WParam.ToInt32() & 0xfff0) {
                    case 0xf020: case 0xf060:
                        AttemptedExit();
                        m.Result=IntPtr.Zero;
                        return;
                    case 0xf000: case 0xf010: case 0xf030:
                    case 0xf090: case 0xf100: case 0xf120:
                        m.Result=IntPtr.Zero;
                        return;
                }
            }
            base.WndProc(ref m);
        }
    }
}
