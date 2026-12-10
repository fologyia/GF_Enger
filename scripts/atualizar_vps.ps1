# Atualiza o GBEnger Studio na VPS (srv2238535.hstgr.cloud) com o commit atual.
# Da raiz do repositório:  powershell -File scripts/atualizar_vps.ps1
# Usa a chave ~/.ssh/gbenger_hostinger_ed25519. Os dados da VPS ficam guardados antes da troca e
# voltam sozinhos se a nova versão não subir (scripts/vps_ativar.sh).
$ErrorActionPreference = "Stop"
$vps = "root@189.12.99.124"
$chave = Join-Path $HOME ".ssh/gbenger_hostinger_ed25519"
$hosts = Join-Path $HOME ".ssh/gbenger_hostinger_known_hosts"
$opcoes = @("-i", $chave, "-o", "UserKnownHostsFile=$hosts", "-o", "StrictHostKeyChecking=yes", "-o", "BatchMode=yes")
$release = "r" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$pacote = Join-Path $env:TEMP "gbenger-$release.tar.gz"

Push-Location frontend
pnpm build
if ($LASTEXITCODE -ne 0) { throw "A tela não compilou." }
Pop-Location
python scripts/empacotar_release.py $pacote
if ($LASTEXITCODE -ne 0) { throw "O pacote não foi montado." }
scp @opcoes $pacote "${vps}:/root/gbenger-$release.tar.gz"
scp @opcoes scripts/vps_ativar.sh "${vps}:/root/gbenger-ativar-$release.sh"
ssh @opcoes $vps "bash /root/gbenger-ativar-$release.sh $release"
if ($LASTEXITCODE -ne 0) { throw "A ativação falhou; a VPS voltou à versão anterior." }
Remove-Item $pacote
Write-Host "Atualizado: https://srv2238535.hstgr.cloud ($release)"
