# Setup PC kiosk Windows: install software, siapkan server/.env, build, uji printer, autostart.
# Jalankan lewat setup-kiosk.bat. Aman dijalankan ulang (mis. setelah git pull untuk build ulang).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot\kiosk-env.ps1"
Set-Location $root

function Step([string]$text) { Write-Host "`n=== $text" -ForegroundColor Cyan }
function Install-App([string]$id, [string]$name) {
  Write-Host "Menginstall $name ..."
  winget install --id $id -e --silent --accept-source-agreements --accept-package-agreements
  Update-Path
}

Step '1/6 Install software'
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  throw 'winget tidak ada. Install "App Installer" dari Microsoft Store, lalu jalankan ulang.'
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Install-App 'OpenJS.NodeJS.LTS' 'Node.js' } else { Write-Host "Node.js sudah ada ($(node -v))" }
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) { Install-App 'Cloudflare.cloudflared' 'cloudflared' } else { Write-Host 'cloudflared sudah ada' }
$soffice = @("$env:ProgramFiles\LibreOffice\program\soffice.exe", "${env:ProgramFiles(x86)}\LibreOffice\program\soffice.exe") | Where-Object { Test-Path $_ }
if (-not $soffice) { Install-App 'TheDocumentFoundation.LibreOffice' 'LibreOffice (untuk cetak DOCX)' } else { Write-Host 'LibreOffice sudah ada' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js belum terbaca. Tutup jendela ini lalu jalankan setup-kiosk.bat sekali lagi.' }

Step '2/6 Konfigurasi server/.env'
$envFile = Join-Path $root 'server\.env'
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $root 'server\.env.example') $envFile
  Write-Host 'server/.env dibuat dari contoh. Isi DATABASE_URL, DIRECT_URL, JWT_SECRET, KIOSK_KEY_PEPPER, simpan, lalu jalankan setup-kiosk.bat lagi.' -ForegroundColor Yellow
  Start-Process notepad $envFile
  exit 1
}
Set-EnvValue $envFile 'NODE_ENV' 'production'
Set-EnvValue $envFile 'TRUST_PROXY' '1'
Set-EnvValue $envFile 'PRINTER_MODE' 'windows'
if ((Get-EnvValue $envFile 'DATA_DIR') -in @('', '/data')) { Set-EnvValue $envFile 'DATA_DIR' './data' }
if ((Get-EnvValue $envFile 'PAYMENT_PROVIDER' 'mock') -eq 'mock' -and (Get-EnvValue $envFile 'ALLOW_MOCK_PAYMENT') -ne 'true') {
  Set-EnvValue $envFile 'ALLOW_MOCK_PAYMENT' 'true'
  Write-Host 'PERHATIAN: pembayaran masih SIMULASI (ALLOW_MOCK_PAYMENT=true). Ganti ke Midtrans sebelum operasi nyata.' -ForegroundColor Yellow
}
Write-Host 'NODE_ENV=production, TRUST_PROXY=1, PRINTER_MODE=windows'

Step '3/6 Install dependency (npm install)'
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install gagal' }

Step '4/6 Build'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build gagal' }

Step '5/6 Uji printer'
Write-Host 'Pastikan printer sudah terpasang dan dijadikan printer DEFAULT di Windows.'
if ((Read-Host 'Cetak 1 halaman uji sekarang? (y/n)') -eq 'y') {
  npm run printer:test -w server -- 1
  if ($LASTEXITCODE -ne 0) { Write-Host 'Uji printer gagal. Cek driver / printer default, lalu coba: npm run printer:test -w server -- 1' -ForegroundColor Yellow }
}

Step '6/6 Autostart & daya'
if ((Read-Host 'Jalankan kiosk otomatis setiap Windows login? (y/n)') -eq 'y') {
  $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Cetakin Kiosk.lnk'
  $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $sc.TargetPath = Join-Path $root 'start-kiosk.bat'
  $sc.WorkingDirectory = $root
  $sc.WindowStyle = 7
  $sc.Save()
  Write-Host "Shortcut dibuat: $lnk"
}
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0
Write-Host 'Sleep & layar mati dimatikan (saat dicolok listrik).'

Write-Host "`nSetup selesai. Jalankan start-kiosk.bat untuk menyalakan kiosk." -ForegroundColor Green
