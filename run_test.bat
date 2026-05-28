@echo off
set PORT=3456
cd /d D:\WORK2\read-evaluation-app
node server.js > server_out.log 2>&1
pause
