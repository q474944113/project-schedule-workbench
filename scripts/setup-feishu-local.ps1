$ErrorActionPreference = 'Stop'

$configDir = Join-Path $env:LOCALAPPDATA 'ProjectScheduleWorkbench'
$configPath = Join-Path $configDir 'feishu-secrets.json'
$runScript = Join-Path $PSScriptRoot 'run-feishu-reminder-local.ps1'
$weeklyRunScript = Join-Path $PSScriptRoot 'run-feishu-weekly-local.ps1'
$taskName = 'Project Schedule Workbench - Feishu Reminder'
$weeklyTaskName = 'Project Schedule Workbench - Weekly Feishu Report'

New-Item -ItemType Directory -Force -Path $configDir | Out-Null

Write-Host 'Enter Feishu app settings. The App Secret is hidden and is not written into the project.'
$values = [ordered]@{}
$values.FEISHU_APP_ID = Read-Host 'App ID'
$values.FEISHU_APP_SECRET = Read-Host 'App Secret' -AsSecureString
$values.FEISHU_OPEN_ID = Read-Host 'Feishu Open ID'
$supabaseUrl = Read-Host 'Supabase URL (press Enter for the default)'
$values.SUPABASE_URL = if ($supabaseUrl) { $supabaseUrl } else { 'https://ldwwlqqxycempshfbphl.supabase.co' }
$supabaseKey = Read-Host 'Supabase Key (press Enter for the default)'
$values.SUPABASE_KEY = if ($supabaseKey) { $supabaseKey } else { 'sb_publishable__oLtPp1Y9qTYsEDbm3snAg_uq-WLGsQ' }

$encrypted = [ordered]@{}
foreach ($entry in $values.GetEnumerator()) {
  $secure = if ($entry.Value -is [Security.SecureString]) { $entry.Value } else { ConvertTo-SecureString ([string]$entry.Value) -AsPlainText -Force }
  $encrypted[$entry.Key] = ConvertFrom-SecureString $secure
}
$encrypted | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath $configPath

$taskArguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $runScript + '"'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $taskArguments
$trigger = New-ScheduledTaskTrigger -Daily -At 10:00AM
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
$weeklyTaskArguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $weeklyRunScript + '"'
$weeklyAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $weeklyTaskArguments
$weeklyTrigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Friday -At 3:00PM
Register-ScheduledTask -TaskName $weeklyTaskName -Action $weeklyAction -Trigger $weeklyTrigger -Principal $principal -Force | Out-Null

Write-Host 'Configured a local Feishu reminder for 10:00 every day.'
Write-Host "Encrypted config: $configPath"
Write-Host 'You can run the task manually from Windows Task Scheduler to test it.'
