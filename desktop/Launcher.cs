using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Timer=System.Windows.Forms.Timer;

// A Windows GUI entry point prevents Windows Terminal from creating a tab
// before PowerShell can apply -WindowStyle Hidden.
static class Launcher {
    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length < 1 || !File.Exists(args[0]) ||
                !String.Equals(Path.GetFileName(args[0]),"pwsh.exe",StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请使用 PowerShell 7 重新创建启动快捷方式。");
            string bin=AppDomain.CurrentDomain.BaseDirectory;
            string desktop = Directory.GetParent(bin.TrimEnd('\\')).FullName;
            string script = Path.Combine(desktop,"launch.ps1");
            if (!File.Exists(script)) throw new FileNotFoundException("找不到项目启动脚本。",script);
            var info = new ProcessStartInfo(args[0]) {
                UseShellExecute=false, CreateNoWindow=true,
                WorkingDirectory=Path.GetDirectoryName(desktop),
                Arguments="-NoProfile -NonInteractive -File \"" + script + "\" -Shortcut"
            };
            if (Array.IndexOf(args,"-Terminal") >= 0) info.Arguments+=" -Terminal";
            if (Array.IndexOf(args,"-Demo") >= 0) info.Arguments+=" -Demo";
            bool standard=Array.IndexOf(args,"-Standard") >= 0;
            if (standard) info.Arguments+=" -Standard";
            string installed=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs","TracingLight","溯光 TracingLight.exe");
            bool release=File.Exists(installed);
            string client=release?installed:Path.Combine(bin,"溯光 TracingLight.exe");
            if (standard) client=Path.Combine(info.WorkingDirectory,"data","cache","windows-sdk","local-standard-client","溯光 TracingLight.exe");
            if (RestoreClient(standard?"LocalStandard":release?"Release":"5000") || ClientVisible(client)) {
                using (Process.Start(info)) { }
                return 0;
            }

            bool ownsSplash;
            using (var single=new Mutex(true,@"Local\TracingLight.Desktop.LaunchSplash",out ownsSplash)) {
                if (!ownsSplash) {
                    using (Process.Start(info)) { }
                    return 0;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var splash=new StartupWindow(info,client)) Application.Run(splash);
                single.ReleaseMutex();
            }
            return 0;
        } catch (Exception e) {
            MessageBox.Show(e.Message,"溯光启动提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }

    internal static bool ClientVisible(string path) {
        using (var self=Process.GetCurrentProcess()) {
            foreach (var candidate in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(path))) {
                using (candidate) {
                    try {
                        if (candidate.SessionId==self.SessionId && candidate.MainWindowHandle!=IntPtr.Zero &&
                            String.Equals(candidate.MainModule.FileName,path,StringComparison.OrdinalIgnoreCase)) return true;
                    } catch (InvalidOperationException) { }
                      catch (System.ComponentModel.Win32Exception) { }
                }
            }
        }
        return false;
    }

    static bool RestoreClient(string profile) {
        EventWaitHandle restore;
        if (!EventWaitHandle.TryOpenExisting(@"Local\TracingLight.Desktop."+profile+".Restore",out restore)) return false;
        using (restore) return restore.Set();
    }
}

sealed class StartupWindow : Form {
    readonly Timer check=new Timer { Interval=120 };
    readonly ProcessStartInfo start;
    readonly string client;
    Process launcher;

    internal StartupWindow(ProcessStartInfo start,string client) {
        this.start=start;
        this.client=client;
        Text="溯光 · 正在启动";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.FixedDialog;
        StartPosition=FormStartPosition.CenterScreen;
        MaximizeBox=false;
        MinimizeBox=false;
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(344,170);
        BackColor=Color.FromArgb(245,251,250);
        var title=new Label {
            AutoSize=false, Text="溯光  TracingLight", TextAlign=ContentAlignment.MiddleCenter,
            Font=new Font("Microsoft YaHei UI",15,FontStyle.Bold), ForeColor=Color.FromArgb(16,53,54),
            Bounds=new Rectangle(16,60,312,34)
        };
        var message=new Label {
            Text="正在启动教学服务和桌面客户端…", TextAlign=ContentAlignment.MiddleCenter,
            ForeColor=Color.FromArgb(78,104,106), Bounds=new Rectangle(16,103,312,20)
        };
        var mark=new PictureBox { Image=Icon.ToBitmap(), SizeMode=PictureBoxSizeMode.Zoom, Bounds=new Rectangle(151,16,42,42) };
        var progress=new ProgressBar { Style=ProgressBarStyle.Marquee, MarqueeAnimationSpeed=28,
            Bounds=new Rectangle(80,136,184,5), AccessibleName="正在启动" };
        Controls.AddRange(new Control[]{mark,title,message,progress});
        Disposed+=(sender,args)=>{ check.Dispose(); if (launcher!=null) launcher.Dispose(); mark.Image.Dispose(); };
        Shown+=(sender,args)=>BeginInvoke(new Action(StartLauncher));
        check.Tick+=(sender,args)=>{
            if (Launcher.ClientVisible(client) || launcher.HasExited) Close();
        };
    }

    void StartLauncher() {
        try {
            launcher=Process.Start(start);
            check.Start();
        } catch (Exception error) {
            MessageBox.Show(this,error.Message,"溯光启动提示",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            Close();
        }
    }
}
