@echo off
cd /d "%~dp0fraud-site"
set PATH=%~dp0node;%PATH%
start "" cmd /c "timeout /t 4 >nul & start http://localhost:3000"
call npm start
pause