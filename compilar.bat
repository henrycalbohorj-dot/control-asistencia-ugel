@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js 22 o superior: https://nodejs.org & pause & exit /b 1)
pushd backend
call npm ci --no-audit --no-fund || (popd & pause & exit /b 1)
call npm run build || (popd & pause & exit /b 1)
popd
pushd frontend
call npm ci --no-audit --no-fund || (popd & pause & exit /b 1)
call npm run build || (popd & pause & exit /b 1)
popd
if exist backend\public rmdir /s /q backend\public
xcopy /e /i /q /y frontend\out backend\public >nul
echo Listo. Ahora ejecuta instalar.bat
pause
