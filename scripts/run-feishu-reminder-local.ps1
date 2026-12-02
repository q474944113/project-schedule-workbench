$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $env:LOCALAPPDATA 'ProjectScheduleWorkbench\feishu-secrets.json'
if (-not (Test-Path -LiteralPath $configPath)) {
  throw "Feishu local configuration not found. Run setup-feishu-local.ps1 first."
}

$encrypted = Get-Content -Raw -LiteralPath $configPath | ConvertFrom-Json
foreach ($name in @('FEISHU_APP_ID','FEISHU_APP_SECRET','FEISHU_OPEN_ID','SUPABASE_URL','SUPABASE_KEY')) {
  $value = ConvertTo-SecureString $encrypted.$name
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
  try { [Environment]::SetEnvironmentVariable($name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr), 'Process') }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

node (Join-Path $PSScriptRoot 'feishu-reminder.mjs')
