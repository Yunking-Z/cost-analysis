@echo off
chcp 65001 >nul
title 成本分析系统 - 停止
echo 正在停止成本分析系统...

:: 查找并杀掉 server.js 进程
for /f "tokens=2 delims=," %%a in ('wmic process where "CommandLine like '%%server.js%%' and not CommandLine like '%%wmic%%'" get ProcessId /format:csv ^| findstr /r "[0-9]"') do (
    echo   杀掉进程 PID=%%a
    taskkill /F /PID %%a >nul 2>&1
)

:: 备用：杀掉占用9530端口的进程
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":9530" ^| findstr "LISTENING"') do (
    echo   杀掉端口进程 PID=%%a
    taskkill /F /PID %%a >nul 2>&1
)

timeout /t 2 /nobreak >nul
echo 停止完成
