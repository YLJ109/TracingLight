using System;
namespace TracingLight {
    static class Smoke {
        [STAThread] static void Main() {
            var session=Environment.GetEnvironmentVariable("TL_WINDOW_TEST");
            Guid id;
            if (!Guid.TryParse(session,out id)) return;
            int port;
            if (Int32.TryParse(Environment.GetEnvironmentVariable("TL_EXAM_PROBE_PORT"),out port) && port>1024 && port<=65535 && port!=5000) {
                ExamSmoke.Run(port,id);
                return;
            }
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER",
                System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"isolated-profile"));
            Program.Run(@"Local\TracingLight.Smoke."+id);
        }
    }
}
