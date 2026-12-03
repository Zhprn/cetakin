@echo off
rem Setup PC kiosk: install software, konfigurasi, build, uji printer, autostart
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kiosk-setup.ps1"
pause
