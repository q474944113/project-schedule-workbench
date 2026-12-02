$ErrorActionPreference = 'Stop'
$runScript = Join-Path $PSScriptRoot 'run-feishu-weekly-local.ps1'
$taskName = 'Project Schedule Workbench - Weekly Feishu Report'
$taskArguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $runScript + '"'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArguments
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Friday -At 3:00PM
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
Write-Host 'Registered the weekly Feishu report for Friday 3:00 PM.'
