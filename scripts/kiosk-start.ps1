# Nyalakan kiosk: tunnel Cloudflare -> server (port 4000) -> browser layar penuh.
# Tunnel tetap: bila service "cloudflared" terpasang (cloudflared service install <token>), PUBLIC_URL di .env dipakai apa adanya.
# Tanpa service: quick tunnel *.trycloudflare.com, alamatnya baru tiap start dan otomatis ditulis ke PUBLIC_URL.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot\kiosk-env.ps1"
Set-Location $root
Update-Path

$envFile = Join-Path $root 'server\.env'
if (-not (Test-Path $envFile)) { throw 'server/.env belum ada. Jalankan setup-kiosk.bat dulu.' }
$port = Get-EnvValue $envFile 'PORT' '4000'
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Wait-Http([string]$url, [int]$seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    try { if ((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { return $true } } catch {}
    Start-Sleep 1
  }
  return $false
}

if (-not (Test-Path 'server\dist\index.js') -or -not (Test-Path 'web\dist\index.html')) {
  Write-Host 'Belum di-build, build dulu...'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Build gagal' }
}

# Matikan server lama (start-kiosk dijalankan ulang) agar PUBLIC_URL baru terbaca
Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }

Write-Host 'Menyalakan tunnel Cloudflare...'
$service = Get-Service cloudflared -ErrorAction SilentlyContinue
if ($service) {
  if ($service.Status -ne 'Running') { Start-Service cloudflared }
  $url = Get-EnvValue $envFile 'PUBLIC_URL'
} else {
  Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
  $tlog = Join-Path $logs 'tunnel.log'
  Remove-Item $tlog -ErrorAction SilentlyContinue
  Start-Process cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', "http://localhost:$port" `
    -RedirectStandardError $tlog -RedirectStandardOutput (Join-Path $logs 'tunnel.out.log') -WindowStyle Hidden
  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep 1
    try { $m = [regex]::Match((Get-Content $tlog -Raw -ErrorAction Stop), 'https://[a-z0-9-]+\.trycloudflare\.com'); if ($m.Success) { $url = $m.Value } } catch {}
  }
  if (-not $url) { throw "Tunnel gagal (cek koneksi internet). Log: $tlog" }
  Set-EnvValue $envFile 'PUBLIC_URL' $url
}
Write-Host "Alamat publik: $url" -ForegroundColor Green

Write-Host 'Menyalakan server (jendela "Cetakin Server", jangan ditutup)...'
Start-Process cmd.exe -ArgumentList '/k', 'title Cetakin Server && npm start' -WorkingDirectory $root -WindowStyle Minimized
if (-not (Wait-Http "http://localhost:$port/api/health" 90)) { throw 'Server tidak menyala. Buka jendela "Cetakin Server" untuk melihat error-nya.' }
if (-not (Wait-Http "$url/api/health" 60)) { Write-Host 'Server jalan, tapi alamat publik belum bisa diakses. HP mungkin belum bisa scan.' -ForegroundColor Yellow }

$browser = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { throw "Chrome/Edge tidak ditemukan. Buka $url secara manual." }
# Profil browser terpisah supaya mode kiosk tidak bentrok dengan Chrome yang sedang dipakai. Keluar: Alt+F4.
Start-Process $browser -ArgumentList '--kiosk', $url, '--edge-kiosk-type=fullscreen', "--user-data-dir=$env:LOCALAPPDATA\CetakinKiosk", '--no-first-run', '--disable-pinch', '--overscroll-history-navigation=0'
Write-Host "Kiosk berjalan. Admin: $url/admin" -ForegroundColor Green
