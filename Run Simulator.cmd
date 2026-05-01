@echo off
setlocal

cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-simulator.ps1"

if errorlevel 1 (
  echo.
  echo Simulator failed to start. Press any key to close this window.
  pause >nul
)