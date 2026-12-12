@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy.ps1" prod
set "result=%errorlevel%"
pause
exit /b %result%
