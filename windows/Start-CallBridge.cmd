@echo off
setlocal
set "APP=%~dp0"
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
set "CALL_BRIDGE_BIND=127.0.0.1"
set "CALL_BRIDGE_UNSAFE_TEST_ONLY="
set "CALL_BRIDGE_TLS_CERT="
set "CALL_BRIDGE_TLS_KEY="
set "CALL_BRIDGE_DISCOVERY="
if exist "%DATA%\enable-discovery.flag" set "CALL_BRIDGE_DISCOVERY=1"
if exist "%DATA%\lan-enabled.json" (
 for /f "delims=" %%A in ('"%APP%runtime\node.exe" "%APP%local-server\read-lan-config.mjs" "%DATA%"') do set "CALL_BRIDGE_BIND=%%A"
 if "%CALL_BRIDGE_BIND%"=="127.0.0.1" echo LAN configuration will be validated.
)
if not "%CALL_BRIDGE_BIND%"=="127.0.0.1" (
 set "CALL_BRIDGE_TLS_CERT=%DATA%\tls-cert.pem"
 set "CALL_BRIDGE_TLS_KEY=%DATA%\tls-key.pem"
)
"%APP%runtime\node.exe" "%APP%local-server\server.mjs"
if errorlevel 1 goto failed
exit /b 0
:failed
echo Call Bridge failed to start. See error above.
pause
exit /b 1
