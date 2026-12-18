using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace TracingLight {
    // Retain WS_THICKFRAME and the system move/size loop, but let the page fill the caption.
    class Window : Form {
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd,int msg,IntPtr wParam,IntPtr lParam);
        [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr hwnd);
        [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int index, int dpi);
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
        const int NcCalcSize = 0x83, NcHitTest = 0x84, WmDpiChanged = 0x2E0;
        protected bool FullScreen;
        protected bool HasPage;
        Rectangle previous;
        FormWindowState previousState;
        protected int Px(int value) { return (int)Math.Round(value * GetDpiForWindow(Handle) / 96.0); }
        protected Window() {
            Text = "溯光 TracingLight";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(224,248,246);
            StartPosition = FormStartPosition.CenterScreen;
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            Size = new Size(Math.Min(1440, area.Width * 9/10), Math.Min(900, area.Height * 9/10));
            DoubleBuffered = true;
        }
        protected override void OnHandleCreated(EventArgs e) {
            base.OnHandleCreated(e);
            int rounded = 2;
            DwmSetWindowAttribute(Handle, 33, ref rounded, sizeof(int));
            UpdateInsets();
        }
        void UpdateInsets() {
            var minimum = FullScreen ? Size.Empty : new Size(Px(760),Px(500));
            if (minimum!=MinimumSize) MinimumSize=minimum;
        }
        protected void SetFullScreen(bool enabled) {
            if (enabled == FullScreen) return;
            FullScreen = enabled;
            if (enabled) {
                var target = Screen.FromControl(this).Bounds;
                previousState = WindowState;
                previous = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = target;
            } else {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = previous;
                WindowState = previousState;
            }
            UpdateInsets();
        }
        protected void ToggleMaximize() {
            if (!FullScreen) WindowState = WindowState == FormWindowState.Maximized ?
                FormWindowState.Normal : FormWindowState.Maximized;
        }
        // The WebView fills the client area. Only start the OS sizing loop on a real edge press.
        protected void ResizeFromPage(int direction) {
            if (direction<1 || direction>8 || FullScreen || !HasPage || IsZoomed(Handle) ||
                (MouseButtons & MouseButtons.Left)==0 || !ContainsFocus) return;
            Point mouse=Cursor.Position;
            Point local=PointToClient(mouse);
            int margin=Px(24);
            if (local.X>margin && local.Y>margin && local.X<ClientSize.Width-margin &&
                local.Y<ClientSize.Height-margin) return;
            ReleaseCapture();
            PostMessage(Handle,0x112,new IntPtr(0xf000+direction),new IntPtr((mouse.Y<<16)|(mouse.X&0xffff)));
        }
        protected override void WndProc(ref Message m) {
            if (m.Msg == NcCalcSize && m.WParam != IntPtr.Zero) {
                if (!FullScreen && IsZoomed(m.HWnd)) {
                    // Maximized windows extend beyond the work area by the invisible sizing border.
                    int top = Marshal.ReadInt32(m.LParam,4);
                    base.WndProc(ref m);
                    int dpi = GetDpiForWindow(m.HWnd);
                    Marshal.WriteInt32(m.LParam,4,top + GetSystemMetricsForDpi(33,dpi) + GetSystemMetricsForDpi(92,dpi));
                }
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == NcHitTest && !FullScreen) {
                var point = PointToClient(new Point(unchecked((int)m.LParam.ToInt64())));
                int edge = IsZoomed(m.HWnd)?0:Px(5), corner = Px(12), x=point.X, y=point.Y;
                int right=ClientSize.Width-x, bottom=ClientSize.Height-y;
                if (edge>0 && (x<edge || y<edge || right<=edge || bottom<=edge)) {
                    int hit = y<corner ? (x<corner?13:right<=corner?14:12)
                        : bottom<=corner ? (x<corner?16:right<=corner?17:15) : (x<edge?10:11);
                    m.Result = new IntPtr(hit);
                    return;
                }
                if (!HasPage && y<Px(52)) {
                    m.Result = new IntPtr(2);
                    return;
                }
            }
            base.WndProc(ref m);
            if (m.Msg == WmDpiChanged) UpdateInsets();
        }
    }
}
