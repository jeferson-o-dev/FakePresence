@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Discord Status Customizado
node server.js
pause
