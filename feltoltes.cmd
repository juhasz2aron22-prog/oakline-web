@echo off
rem OAKLINE - egyedi darabok feltoltese (dupla kattintassal indithato)
chcp 65001 >nul
cd /d "%~dp0"
node feltolt.mjs %*
echo.
pause
