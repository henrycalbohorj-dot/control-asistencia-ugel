@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Sistema de Asistencia - no cierres esta ventana
set ABRIR=si
node backend\dist\main.js
pause
