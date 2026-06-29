@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo Starting Cost Analysis System on port 9530...

"%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2\node.exe" server.js

echo.
echo Server stopped.
pause
