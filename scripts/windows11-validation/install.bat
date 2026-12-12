@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0guest.ps1"
exit /b 0
