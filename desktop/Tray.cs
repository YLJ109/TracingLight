using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace TracingLight {
    sealed partial class Desktop {
        readonly NotifyIcon tray = new NotifyIcon();
        readonly ContextMenuStrip trayMenu = new ContextMenuStrip { ShowImageMargin=false };
        bool exitRequested;
        AppPrompt prompt;
        void ShowPagePrompt(object sender,CoreWebView2ScriptDialogOpeningEventArgs e) {
            var kind=e.Kind;
            bool leaving=kind==CoreWebView2ScriptDialogKind.Beforeunload;
            if ((leaving && ExamActive) || !Local(e.Uri) || prompt!=null || Disposing) return;
            // WebView2 callbacks cannot run a nested modal loop. Return before showing our dialog.
            var pending=e.GetDeferral();
            BeginInvoke(new Action(()=>{
                if (IsDisposed || prompt!=null || (leaving && ExamActive)) { pending.Complete(); return; }
                try {
                    bool alert=kind==CoreWebView2ScriptDialogKind.Alert;
                    bool input=kind==CoreWebView2ScriptDialogKind.Prompt;
                    using (prompt=new AppPrompt(Icon,leaving?"重新加载页面？":alert?"溯光提示":input?"请输入":"确认操作",
                        leaving?"未保存的修改可能会丢失。建议先留在当前页面，确认保存后再重新加载。":e.Message,
                        leaving?"留在此页":alert?"知道了":"确定",leaving?"重新加载":alert?null:"取消",
                        input?e.DefaultText??"":null)) {
                        var answer=prompt.ShowDialog(this);
                        if (answer==(leaving?DialogResult.No:DialogResult.Yes)) {
                            if (input) e.ResultText=prompt.InputText;
                            e.Accept();
                        }
                    }
                } finally { prompt=null; pending.Complete(); }
            }));
        }
        void InitializeTray() {
            tray.Icon = Icon;
            tray.Text = Text;
            trayMenu.Items.Add("打开溯光", null, (s,e)=>RestoreWindow());
            trayMenu.Items.Add(new ToolStripSeparator());
            trayMenu.Items.Add("退出应用", null, (s,e)=>{
                exitRequested=true;
                Close();
            });
            tray.ContextMenuStrip=trayMenu;
            tray.MouseClick+=(s,e)=>{ if (e.Button==MouseButtons.Left) RestoreWindow(); };
        }
        public void RestoreWindow() {
            if (IsDisposed || Disposing) return;
            if (prompt!=null) { prompt.Activate(); return; }
            if (!Visible) Show();
            if (WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
            tray.Visible=false;
            Activate();
            if (HasPage) web.Focus();
        }
        protected override void OnFormClosing(FormClosingEventArgs e) {
            if (ExamActive && e.CloseReason==CloseReason.UserClosing) {
                e.Cancel=true;
                return;
            }
            if (e.CloseReason==CloseReason.UserClosing && !exitRequested) {
                e.Cancel=true;
                if (prompt!=null) { prompt.Activate(); return; }
                using (prompt=new AppPrompt(Icon,"关闭溯光？",FullScreen ?
                    "当前处于全屏状态。切换到后台或退出可能中断正在进行的任务。" :
                    "最小化后，溯光会在后台继续运行。点击系统托盘中的溯光图标即可恢复窗口。",
                    "最小化到托盘","退出应用")) {
                    DialogResult choice;
                    try { choice=prompt.ShowDialog(this); }
                    finally { prompt=null; }
                    if (choice==DialogResult.Yes) {
                        tray.Visible=true;
                        Hide();
                        return;
                    }
                    if (choice!=DialogResult.No) return;
                    e.Cancel=false;
                }
            }
            base.OnFormClosing(e);
            if (!e.Cancel) {
                lifetime.Cancel();
                tray.Visible=false;
                tray.Dispose();
                trayMenu.Dispose();
            }
        }
    }

    sealed class AppPrompt : Form {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int key,ref int value,int bytes);
        [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr hwnd);
        readonly Icon mark;
        readonly string note;
        readonly Choice primary,secondary;
        readonly Choice cancel = new Choice("取消",DialogResult.Cancel,false);
        readonly TextBox input;
        public string InputText { get { return input==null?"":input.Text; } }
        float scale;
        int Px(int n) { return (int)Math.Round(scale*n); }
        public AppPrompt(Icon logo,string heading,string detail,string accept,string alternate,string initial=null) {
            mark=logo;
            note=detail??"";
            Text=heading;
            AccessibleDescription=note;
            primary=new Choice(accept,DialogResult.Yes,true);
            secondary=new Choice(alternate??"",DialogResult.No,false){Visible=alternate!=null};
            if(alternate=="取消")cancel.AccessibleName="关闭";
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.CenterParent;
            ShowInTaskbar=false;
            DoubleBuffered=true;
            BackColor=Color.White;
            ClientSize=new Size(398,192);
            Font=new Font("Microsoft YaHei UI",10);
            if(initial!=null) {
                input=new TextBox { Text=initial,AccessibleName=heading };
                Controls.Add(input);
            }
            Controls.AddRange(new Control[]{primary,secondary,cancel});
            AcceptButton=primary;
            CancelButton=cancel;
        }
        protected override CreateParams CreateParams {
            get { var p=base.CreateParams; p.ClassStyle|=0x20000; return p; }
        }
        protected override void OnLoad(EventArgs e) {
            base.OnLoad(e);
            scale=GetDpiForWindow(Owner.Handle)/96f;
            var contentSize=TextRenderer.MeasureText(note,Font,new Size(Px(352),0),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);
            int height=Math.Max(Px(44),Math.Min(contentSize.Height,Px(180)));
            int bottom=Px(84)+height;
            if (input!=null) {
                input.SetBounds(Px(24),bottom,Px(350),Px(32));
                bottom+=Px(44);
            }
            ClientSize=new Size(Px(398),bottom+Px(64));
            int rounded=2;
            DwmSetWindowAttribute(Handle,33,ref rounded,4);
            secondary.SetBounds(Px(116),bottom,Px(108),Px(40));
            primary.SetBounds(Px(234),bottom,Px(140),Px(40));
            cancel.SetBounds(Px(342),Px(14),Px(38),Px(36));
            CenterToParent();
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            e.Graphics.DrawIcon(mark,new Rectangle(Px(24),Px(23),Px(36),Px(36)));
            using (var title=new Font(Font.FontFamily,13,FontStyle.Bold))
                TextRenderer.DrawText(e.Graphics,Text,title,new Rectangle(Px(70),Px(22),Px(250),Px(38)),
                    Color.FromArgb(15,45,47),TextFormatFlags.VerticalCenter|TextFormatFlags.Left);
            int available=(input==null?primary.Top:input.Top)-Px(76);
            TextRenderer.DrawText(e.Graphics,note,Font,new Rectangle(Px(23),Px(68),Px(352),available),
                Color.FromArgb(73,97,100),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis);
        }

        sealed class Choice : Button {
            readonly bool primary;
            readonly bool cancel;
            bool over;
            public Choice(string caption,DialogResult result,bool filled) {
                Text=AccessibleName=caption;
                DialogResult=result;
                cancel=result==DialogResult.Cancel;
                primary=filled;
                FlatStyle=FlatStyle.Flat;
                FlatAppearance.BorderSize=0;
                Cursor=Cursors.Hand;
                SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);
            }
            protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); over=true; Invalidate(); }
            protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); over=false; Invalidate(); }
            protected override void OnPaint(PaintEventArgs e) {
                var g=e.Graphics;
                g.Clear(Color.White);
                g.SmoothingMode=SmoothingMode.AntiAlias;
                Color fill=primary ? (over?Color.FromArgb(0,97,84):Color.FromArgb(0,117,101))
                    : over?Color.FromArgb(227,241,239):cancel?Color.White:Color.FromArgb(241,246,246);
                using (var shape=new GraphicsPath())
                using (var brush=new SolidBrush(fill)) {
                    int d=Height-2;
                    shape.AddArc(1,1,d,d,90,180);
                    shape.AddArc(Width-d-1,1,d,d,270,180);
                    shape.CloseFigure();
                    g.FillPath(brush,shape);
                    if (Focused && ShowFocusCues) g.DrawPath(Pens.Teal,shape);
                }
                if (cancel) {
                    float x=Width/2f,y=Height/2f,d=Height/8f;
                    using (var pen=new Pen(Color.FromArgb(63,81,83),Height/24f)) {
                        g.DrawLine(pen,x-d,y-d,x+d,y+d);
                        g.DrawLine(pen,x+d,y-d,x-d,y+d);
                    }
                } else TextRenderer.DrawText(g,Text,Font,ClientRectangle,primary?Color.White:Color.FromArgb(37,63,65),
                    TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
            }
        }
    }
}
