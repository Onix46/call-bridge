@echo off
setlocal
set "APP=%~dp0"
if exist "%APP%CallBridgeTray.exe" (
 start "" "%APP%CallBridgeTray.exe" %*
 exit /b
)
set "DATA=%LOCALAPPDATA%\CallBridge"
if not exist "%DATA%" mkdir "%DATA%"
if not exist "%APP%runtime\node.exe" (
 echo Missing bundled Node.js runtime.
 pause
 exit /b 1
)
cd /d "%DATA%"
if not exist local-config.json (
 "%APP%runtime\node.exe" "%APP%local-server\init.mjs"
 if errorlevel 1 goto failed
)
set "CALL_BRIDGE_OPEN_ADMIN=1"
if /i "%~1"=="--background" set "CALL_BRIDGE_OPEN_ADMIN="
set "CALL_BRIDGE_BIND=127.0.0.1"
set "CALL_BRIDGE_UNSAFE_TEST_ONLY="
set "CALL_BRIDGE_TLS_CERT="
set "CALL_BRIDGE_TLS_KEY="
set "CALL_BRIDGE_DISCOVERY="
if exist "%DATA%\enable-discovery.flag" set "CALL_BRIDGE_DISCOVERY=1"
"%APP%runtime\node.exe" "%APP%local-server\windows-launch.mjs"
if errorlevel 1 goto failed
exit /b 0
:failed
echo Call Bridge failed to start. See error above.
pause
exit /b 1
