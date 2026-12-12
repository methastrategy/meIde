param([int]$AppPid, [string]$Dialog, [string]$Folder)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty, $AppPid)
$root = [Windows.Automation.AutomationElement]::RootElement
$window = $null
for ($attempt = 0; $attempt -lt 80 -and -not $window; $attempt++) {
  $window = $root.FindAll([Windows.Automation.TreeScope]::Children, $condition) | Where-Object {
    $_.Current.ClassName -eq '#32770' -and $_.Current.Name.StartsWith($Dialog)
  } | Select-Object -First 1
  if (-not $window) { Start-Sleep -Milliseconds 125 }
}
if (-not $window) { throw "Could not find the $Dialog dialog." }
if ($Folder) {
  Add-Type -AssemblyName System.Windows.Forms
  $shell = New-Object -ComObject WScript.Shell
  if (-not $shell.AppActivate('Open Folder')) { throw 'Could not focus the folder picker.' }
  [Windows.Forms.SendKeys]::SendWait('%d')
  Start-Sleep -Milliseconds 250
  [Windows.Forms.Clipboard]::SetText($Folder)
  [Windows.Forms.SendKeys]::SendWait('^v')
  [Windows.Forms.SendKeys]::SendWait('{ENTER}')
  Start-Sleep -Milliseconds 350
}
$id = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, '1')
$button = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $id)
if (-not $button) { throw "Could not find the $Dialog confirmation button." }
$button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
