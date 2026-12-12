param([int]$AppPid, [string]$Dialog)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class TestDialogs {
    private delegate bool EnumCallback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumCallback callback, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int length);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    public static IntPtr Find(uint appPid, string titlePrefix) {
        var matched = new List<IntPtr>();
        IntPtr owned = IntPtr.Zero;
        EnumWindows((window, data) => {
            if (!IsWindowVisible(window)) return true;
            var name = new StringBuilder(256);
            var title = new StringBuilder(256);
            GetClassName(window, name, name.Capacity);
            GetWindowText(window, title, title.Capacity);
            if (name.ToString() != "#32770" ||
                !title.ToString().StartsWith(titlePrefix, StringComparison.OrdinalIgnoreCase)) return true;
            matched.Add(window);
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            var owner = GetWindow(window, 4U);
            uint ownerPid = 0;
            if (owner != IntPtr.Zero) GetWindowThreadProcessId(owner, out ownerPid);
            if (pid == appPid || ownerPid == appPid) owned = window;
            return true;
        }, IntPtr.Zero);
        return owned != IntPtr.Zero ? owned : matched.Count == 1 ? matched[0] : IntPtr.Zero;
    }
}
"@
$window = [IntPtr]::Zero
for ($attempt = 0; $attempt -lt 80 -and $window -eq [IntPtr]::Zero; $attempt++) {
    $window = [TestDialogs]::Find([uint32]$AppPid,$Dialog)
    if ($window -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 125 }
}
if ($window -eq [IntPtr]::Zero) { throw "Could not find the $Dialog dialog." }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$native = [Windows.Automation.AutomationElement]::FromHandle($window)
$okName = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'OK')
$okId = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,'1')
$isButton = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
$matches = [Windows.Automation.AndCondition]::new($isButton,[Windows.Automation.OrCondition]::new($okName,$okId))
$ok = $native.FindFirst([Windows.Automation.TreeScope]::Descendants,$matches)
$invoker = $null
if ($ok -and $ok.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$invoker)) {
    $invoker.Invoke()
    exit 0
}
$button = [TestDialogs]::GetDlgItem($window,1)
if ($button -ne [IntPtr]::Zero) {
    if (-not [TestDialogs]::PostMessage($window,0x111,[IntPtr]1,$button)) { throw "Could not confirm the $Dialog dialog." }
    exit 0
}
Add-Type -AssemblyName System.Windows.Forms
$shell = New-Object -ComObject WScript.Shell
if (-not $shell.AppActivate($native.Current.Name)) { throw "Could not focus the $Dialog dialog." }
[Windows.Forms.SendKeys]::SendWait('{ENTER}')
