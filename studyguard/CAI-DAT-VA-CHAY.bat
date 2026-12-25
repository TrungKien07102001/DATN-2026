@echo off
chcp 65001 >nul
title StudyGuard - Cai dat va chay
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [!] May chua cai Node.js.
  echo     Hay tai ban LTS tai https://nodejs.org , cai xong thi bam dup lai file nay.
  start "" https://nodejs.org/
  pause
  exit /b 1
)

if exist "node_modules\electron\dist" goto run

echo.
echo === Dang cai thu vien lan dau (chi 1 lan, mat 3-10 phut) ===
call npm install
if exist "node_modules\electron\dist" goto run

echo.
echo === Mang cham / loi tai Electron - thu lai bang may chu du phong ===
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
call npm install --registry=https://registry.npmmirror.com
if exist "node_modules\electron\dist" goto run

echo.
echo [!] Cai dat chua thanh cong. Kiem tra Internet roi bam dup lai file nay.
echo     Trong luc cho, co the dung ban 1 file: bam dup StudyGuard.html
pause
exit /b 1

:run
echo.
echo === Dang mo StudyGuard... ===
call npm start
