@echo off
rem Nyalakan kiosk: tunnel + server + browser layar penuh
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kiosk-start.ps1"
if errorlevel 1 pause
