@echo off
powershell.exe -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath 'powershell.exe' -ArgumentList '-NoProfile -ExecutionPolicy RemoteSigned -File C:\OEM\guest.ps1'"
exit /b 0
