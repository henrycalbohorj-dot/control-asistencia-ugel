@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js 22 o superior: https://nodejs.org & pause & exit /b 1)
where py >nul 2>nul || (echo Falta Python: https://www.python.org/downloads/ & pause & exit /b 1)
py -m pip install -r recolector\requirements.txt || (pause & exit /b 1)
pushd backend
call npm ci --omit=dev --no-audit --no-fund || (popd & pause & exit /b 1)
chcp 65001 >nul
node scripts\preparar.js
popd
pause
