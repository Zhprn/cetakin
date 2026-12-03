# Helper baca/tulis server/.env. Ditulis UTF-8 tanpa BOM: BOM membuat key pertama tidak terbaca oleh node --env-file.
function Get-EnvValue([string]$file, [string]$key, [string]$default = '') {
  foreach ($line in [IO.File]::ReadAllLines($file)) {
    if ($line -match "^$key=(.*)$") { $default = $Matches[1].Trim() }
  }
  return $default
}

function Set-EnvValue([string]$file, [string]$key, [string]$value) {
  $out = New-Object System.Collections.Generic.List[string]
  $found = $false
  foreach ($line in [IO.File]::ReadAllLines($file)) {
    if ($line -match "^$key=") { $out.Add("$key=$value"); $found = $true } else { $out.Add($line) }
  }
  if (-not $found) { $out.Add("$key=$value") }
  [IO.File]::WriteAllLines($file, $out, (New-Object Text.UTF8Encoding $false))
}

function Update-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
