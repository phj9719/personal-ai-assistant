@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" dev
set "result=%errorlevel%"
pause
exit /b %result%
