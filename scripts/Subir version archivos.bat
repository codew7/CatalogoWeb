@echo off
chcp 65001 >nul
rem Pone una version nueva en los .js y .css de los catalogos y de pedidos,
rem para que los clientes no vean la copia guardada en cache. Usar antes del commit y push.
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
    echo ERROR: no esta instalado Node.js. Descargalo de https://nodejs.org
    pause
    exit /b 1
)
node scripts\subir-version-archivos.mjs
echo.
pause
