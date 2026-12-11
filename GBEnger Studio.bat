@echo off
rem GBEnger Studio: de dois cliques neste arquivo para abrir o programa no navegador.
rem Na primeira vez ele instala o que falta e compila a tela (alguns minutos). Depois abre direto.
rem Feche esta janela para encerrar o programa.
chcp 65001 >nul
title GBEnger Studio
cd /d "%~dp0"
set "ENDERECO=http://127.0.0.1:8765"
set "GBENGER_MODO_DE_ACESSO=local"

rem Atalho na area de trabalho (inclusive a do OneDrive), criado uma vez.
powershell -NoProfile -Command "$d = [Environment]::GetFolderPath('Desktop'); $l = Join-Path $d 'GBEnger Studio.lnk'; if (-not (Test-Path $l)) { $s = (New-Object -ComObject WScript.Shell).CreateShortcut($l); $s.TargetPath = '%~f0'; $s.WorkingDirectory = '%~dp0'; $s.IconLocation = '%SystemRoot%\System32\shell32.dll,12'; $s.Description = 'Abrir o GBEnger Studio'; $s.Save(); Write-Host 'Atalho criado na area de trabalho.' }"

rem Ja esta aberto? So abre o navegador.
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing %ENDERECO%/api/v1/system/health -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  start "" %ENDERECO%
  exit /b 0
)

rem --- uv (Python e as dependencias do calculo)
where uv >nul 2>&1
if errorlevel 1 (
  echo Instalando o uv, que cuida do Python do programa...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
  set "PATH=%USERPROFILE%\.local\bin;%PATH%"
)
where uv >nul 2>&1
if errorlevel 1 (
  echo Nao foi possivel instalar o uv. Veja https://docs.astral.sh/uv/ e tente de novo.
  pause
  exit /b 1
)

rem --- a tela: compila quando falta ou quando o codigo mudou (git pull)
set "VERSAO=sem-git"
for /f %%v in ('git rev-parse HEAD 2^>nul') do set "VERSAO=%%v"
set "COMPILADA="
if exist "frontend\dist\versao.txt" set /p COMPILADA=<"frontend\dist\versao.txt"
if exist "frontend\dist\index.html" if "%COMPILADA%"=="%VERSAO%" goto servidor

where pnpm >nul 2>&1
if errorlevel 1 (
  where corepack >nul 2>&1
  if errorlevel 1 (
    echo Falta o Node.js para montar a tela. Instale a versao LTS de https://nodejs.org e abra de novo.
    pause
    exit /b 1
  )
  call corepack enable pnpm
)
echo Montando a tela do programa (so na primeira vez e depois de atualizar)...
pushd frontend
call pnpm install --frozen-lockfile || call pnpm install
call pnpm build
popd
if not exist "frontend\dist\index.html" (
  echo A tela nao foi montada. Veja as mensagens acima.
  pause
  exit /b 1
)
>"frontend\dist\versao.txt" echo %VERSAO%

:servidor
echo Preparando o calculo...
pushd backend
call uv sync --quiet
rem Abre o navegador assim que o servidor responder.
start "" /b powershell -NoProfile -Command "for ($i = 0; $i -lt 180; $i++) { try { Invoke-WebRequest -UseBasicParsing %ENDERECO%/api/v1/system/health -TimeoutSec 2 | Out-Null; Start-Process '%ENDERECO%'; break } catch { Start-Sleep 1 } }"
echo.
echo GBEnger Studio aberto em %ENDERECO%
echo Feche esta janela para encerrar o programa.
echo.
uv run uvicorn app.main:app --host 127.0.0.1 --port 8765
popd
pause
