# Sobe a API (porta 8000) e o frontend (porta 5173) para desenvolvimento, no Windows.
# Uso (PowerShell, na raiz do repositório):  .\scripts\dev.ps1
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
$api = Start-Process -PassThru -NoNewWindow -WorkingDirectory "$raiz\backend" `
  -FilePath "uv" -ArgumentList "run", "uvicorn", "app.main:app", "--reload", "--port", "8000"
try {
  Push-Location "$raiz\frontend"
  pnpm install
  pnpm dev
} finally {
  Pop-Location
  if (-not $api.HasExited) { Stop-Process -Id $api.Id -Force }
}
