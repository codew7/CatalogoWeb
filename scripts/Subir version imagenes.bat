@echo off
chcp 65001 >nul
rem Sube la version de las imagenes (CACHE_VERSION) en todos los catalogos.
rem Doble clic: 2.2 -> 2.3. Para elegir una: arrastrar o escribir "Subir version imagenes.bat 3.0"
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
    echo ERROR: no esta instalado Node.js. Descargalo de https://nodejs.org
    pause
    exit /b 1
)
node scripts\subir-version-imagenes.mjs %*
echo.
pause
