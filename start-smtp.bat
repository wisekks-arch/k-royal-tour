@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   K-Royal Tour SMTP 메일 발송 서버 시작
echo   주소: http://localhost:3005
echo ============================================
if exist "d:\92.SW\tour\node.exe" (
  "d:\92.SW\tour\node.exe" server.js
) else (
  node server.js
)
pause
