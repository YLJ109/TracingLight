# Requires a running local service. Uses a separate WebView profile and a unique activation event.
param([string]$Preview,[string]$EdgePreview)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ((Invoke-WebRequest 'http://127.0.0.1:5000/' -TimeoutSec 5).StatusCode -ne 200) { throw 'Start the local service first.' }
$exe = & "$root/desktop/build.ps1" -Smoke
if (!$exe -or !(Test-Path -LiteralPath $exe)) { throw 'Smoke build missing' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class TLWindowTest {
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,int msg,int w,int l);
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h,int msg,int w,int l);
 [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr h);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr dc,int flags);
}
'@
function Wait-WindowCondition($name,[scriptblock]$condition) {
    $end = [DateTime]::UtcNow.AddSeconds(12)
    do {
        Start-Sleep -Milliseconds 120
        if (& $condition) {return}
    } while ([DateTime]::UtcNow -lt $end)
    throw "Timed out: $name"
}
function Find-WindowControl($handle,$label) {
    $element=[Windows.Automation.AutomationElement]::FromHandle($handle)
    $filter=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$label)
    $element.FindFirst([Windows.Automation.TreeScope]::Descendants,$filter)
}
function Invoke-WindowControl($handle,$label) {
    Wait-WindowCondition $label { $null -ne (Find-WindowControl $handle $label) }
    $control=Find-WindowControl $handle $label
    if ($control.Current.NativeWindowHandle -and $control.Current.ClassName -like 'WindowsForms*.BUTTON.*') {
        if (![TLWindowTest]::PostMessage([IntPtr]$control.Current.NativeWindowHandle,0xF5,0,0)) { throw "Click failed: $label" }
    } else {
        if (!$control.GetCurrentPropertyValue([Windows.Automation.AutomationElement]::IsInvokePatternAvailableProperty)) { throw "No invoke action on $label ($($control.Current.ClassName))" }
        $control.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    }
}
function Start-ShellProbe {
    $info=[Diagnostics.ProcessStartInfo]::new($exe)
    $info.UseShellExecute=$false
    $info.EnvironmentVariables["TL_WINDOW_TEST"]=$session
    [Diagnostics.Process]::Start($info)
}
function Get-CloseDialog {
    $dialog = [TLWindowTest]::GetLastActivePopup($handle)
    if ($dialog -ne $handle -and [TLWindowTest]::IsWindowVisible($dialog)) { return $dialog }
}
$session=[guid]::NewGuid().ToString()
$probe=Start-ShellProbe
try {
    Wait-WindowCondition 'startup' { $probe.Refresh(); $probe.MainWindowHandle -ne 0 }
    $handle=$probe.MainWindowHandle
    Wait-WindowCondition 'login page' { $null -ne (Find-WindowControl $handle '学生端') }
    $rect=[Windows.Automation.AutomationElement]::FromHandle($handle).Current.BoundingRectangle
    if ($EdgePreview) {
        $band=[Drawing.Bitmap]::new([int]$rect.Width,118)
        $canvas=[Drawing.Graphics]::FromImage($band)
        $dc=$canvas.GetHdc()
        try { if (![TLWindowTest]::PrintWindow($handle,$dc,2)) { throw 'Window preview failed' } }
        finally { $canvas.ReleaseHdc($dc); $canvas.Dispose() }
        $crop=$band.Clone([Drawing.Rectangle]::new(($band.Width-310),0,310,118),$band.PixelFormat)
        try {
            $crop.Save($EdgePreview,[Drawing.Imaging.ImageFormat]::Png)
            if ($crop.GetPixel(306,80).ToArgb() -eq [Drawing.Color]::FromArgb(224,248,246).ToArgb() -and
                $crop.GetPixel(302,80).ToArgb() -ne $crop.GetPixel(306,80).ToArgb()) {throw 'Exposed border padding'}
        } finally { $crop.Dispose();$band.Dispose() }
    }
    $l=[int]$rect.Left+1; $t=[int]$rect.Top+1; $r=[int]$rect.Right-2; $b=[int]$rect.Bottom-2
    $x=[int](($l+$r)/2); $y=[int](($t+$b)/2)
    foreach ($item in @(@($l,$y,10),@($r,$y,11),@($x,$t,12),@($l,$t,13),@($r,$t,14),@($x,$b,15),@($l,$b,16),@($r,$b,17))) {
        $point=(($item[1] -shl 16) -bor ($item[0] -band 65535))
        if ([TLWindowTest]::SendMessage($handle,0x84,0,$point).ToInt32() -ne $item[2]) { throw "Resize region $($item[2])" }
    }
    Invoke-WindowControl $handle '最大化'
    Wait-WindowCondition 'maximize' { [TLWindowTest]::IsZoomed($handle) }
    Invoke-WindowControl $handle '还原'
    Wait-WindowCondition 'restore' { ![TLWindowTest]::IsZoomed($handle) }
    Invoke-WindowControl $handle '最小化'
    Wait-WindowCondition 'minimize' { [TLWindowTest]::IsIconic($handle) }
    $second=Start-ShellProbe
    Wait-WindowCondition 'reopen' { $second.HasExited -and ![TLWindowTest]::IsIconic($handle) }
    Write-Output 'Resize edges and corners, maximize, restore, minimize and single instance OK'
    Invoke-WindowControl $handle '关闭'
    Wait-WindowCondition 'prompt' { Get-CloseDialog }
    $dialog=Get-CloseDialog
    if ($Preview) {
        Start-Sleep -Milliseconds 250
        $bounds=[Windows.Automation.AutomationElement]::FromHandle($dialog).Current.BoundingRectangle
        $bitmap=[Drawing.Bitmap]::new([int]$bounds.Width,[int]$bounds.Height)
        $g=[Drawing.Graphics]::FromImage($bitmap)
        $dc=$g.GetHdc()
        try { if (![TLWindowTest]::PrintWindow($dialog,$dc,2)) {throw 'Preview failed'} }
        finally { $g.ReleaseHdc($dc);$g.Dispose() }
        $bitmap.Save($Preview,[Drawing.Imaging.ImageFormat]::Png)
        $bitmap.Dispose()
    }
    Invoke-WindowControl $dialog '取消'
    Wait-WindowCondition 'cancel' { !(Get-CloseDialog) -and [TLWindowTest]::IsWindowVisible($handle) }
    [void][TLWindowTest]::PostMessage($handle,0x10,0,0)
    Wait-WindowCondition 'close via OS' { Get-CloseDialog }
    Invoke-WindowControl (Get-CloseDialog) '最小化到托盘'
    Wait-WindowCondition 'hide' { ![TLWindowTest]::IsWindowVisible($handle) -and !$probe.HasExited }
    $second=Start-ShellProbe
    Wait-WindowCondition 'activate hidden instance' { $second.HasExited -and [TLWindowTest]::IsWindowVisible($handle) }
    Invoke-WindowControl $handle '关闭'
    Wait-WindowCondition 'exit prompt' { Get-CloseDialog }
    Invoke-WindowControl (Get-CloseDialog) '退出应用'
    Wait-WindowCondition 'exit' { $probe.HasExited }
    if ($probe.ExitCode -ne 0) {throw 'Unexpected exit'}
    Write-Output 'Close prompt, cancel, tray, reopen same window and full exit OK'
} finally {
    # Only the isolated instance launched by this script.
    if (!$probe.HasExited) { $probe.Kill(); $probe.WaitForExit() }
    $probe.Dispose()
}
