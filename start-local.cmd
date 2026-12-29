@echo off
chcp 65001 >nul
echo 启动「舟山潮汐渔情」本地开发环境...
start "Zhoushan Tide Backend (3001)" cmd /k "cd /d %~dp0backend && node server.js"
timeout /t 2 /nobreak >nul
start "Zhoushan Tide Frontend (5173)" cmd /k "cd /d %~dp0frontend && npm.cmd run dev"
echo.
echo 前端预览地址: http://localhost:5173
echo 后端接口地址: http://localhost:3001/api/health
echo.
pause
