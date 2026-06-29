@echo off
cd /d "%~dp0"

set "NODE_EXE=%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo Starting KZ Launcher in background...
echo Browser will open at http://localhost:9600 shortly.
echo You may close this window now.

powershell -WindowStyle Hidden -Command "Start-Process '%NODE_EXE%' -ArgumentList 'launcher.js' -WindowStyle Hidden"

exit
