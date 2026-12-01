@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy RemoteSigned -STA -File "%~dp0Network-Wizard.ps1"
set "WIZARD_EXIT=%ERRORLEVEL%"
if "%WIZARD_EXIT%"=="0" exit /b 0
echo.
echo Call Bridge Network Wizard could not start or complete.
echo See the error above.
pause
exit /b %WIZARD_EXIT%
