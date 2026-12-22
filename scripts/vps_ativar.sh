#!/bin/bash
# Ativa um pacote do GBEnger Studio na VPS (roda como root, chamado por scripts/atualizar_vps.ps1).
#   bash vps_ativar.sh <release>    com o pacote em /root/gbenger-<release>.tar.gz
# Guarda os dados em /var/backups/gbenger/<release>/dados.tar.gz, troca o link /opt/gbenger/app,
# prepara o banco (regra 8: banco de estrutura antiga vai para descartados/) e confere a saúde.
# Qualquer falha depois de parar o serviço volta a versão anterior e os dados guardados.
set -euo pipefail
umask 077
release_id=$1
pacote=/root/gbenger-$release_id.tar.gz
release=/opt/gbenger/releases/$release_id
backup=/var/backups/gbenger/$release_id
current=/opt/gbenger/app
next=/opt/gbenger/.app-$release_id
live=/var/lib/gbenger
exec 9>/run/lock/gbenger-deploy.lock
flock -n 9
test -f "$pacote" && test -L "$current" && test -d "$live"
previous=$(readlink -f "$current")
test ! -e "$release"
install -d -m 0755 "$release"
tar -xzf "$pacote" -C "$release"
cd "$release/backend"
UV_PYTHON_INSTALL_DIR=/opt/gbenger/python UV_COMPILE_BYTECODE=1 uv sync --locked --no-dev --link-mode copy --python 3.12
# O serviço não escreve no release: sem o bytecode pronto, cada partida compila tudo de novo (mais de 12 s).
.venv/bin/python -m compileall -q -j 0 app core ../scripts >/dev/null
chmod -R a+rX "$release"
# As figuras do núcleo (memorial, mapas, diagramas) escrevem acentos e letras gregas com uma fonte
# TrueType do sistema; sem nenhuma, o Pillow cai na embutida e "tração" sai "tra��o".
if ! dpkg -s fonts-dejavu-core >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends fonts-dejavu-core
fi
install -d -m 0700 "$backup"
printf '%s\n' "$previous" > "$backup/versao-anterior"
parado=0
trocado=0
voltar() {
    status=$?
    if [ "$status" -ne 0 ] && [ "$parado" -eq 1 ]; then
        echo "Falhou: voltando a versão anterior e os dados guardados." >&2
        systemctl stop gbenger || true
        if [ "$trocado" -eq 1 ]; then
            ln -sfn -- "$previous" "$next"
            mv -Tf -- "$next" "$current"
            # A troca só ocorre após o arquivo de backup ter sido escrito e conferido.
            rm -rf -- "$live"
            tar -xzf "$backup/dados.tar.gz" -C /var/lib
        fi
        systemctl start gbenger
    fi
}
trap voltar EXIT
systemctl stop gbenger
parado=1
tar -czf "$backup/dados.tar.gz" -C /var/lib gbenger
tar -tzf "$backup/dados.tar.gz" >/dev/null
"$previous/backend/.venv/bin/python" "$release/scripts/exportar_projetos_vps.py" \
    --backend "$previous/backend" --dados "$live" --saida "$backup/projetos"
if [ -d "$backup/projetos" ]; then
    PYTHONPATH="$release/backend" "$release/backend/.venv/bin/python" - "$backup/projetos" <<'PY'
import sys
from pathlib import Path
from app.schemas.projetos import PacoteDeProjeto

arquivos = sorted(Path(sys.argv[1]).glob("*.gbenger.json"))
for arquivo in arquivos:
    PacoteDeProjeto.model_validate_json(arquivo.read_text(encoding="utf-8"))
print(f"Projetos compatíveis com a nova versão: {len(arquivos)}")
PY
fi
ln -sfn -- "$release" "$next"
mv -Tf -- "$next" "$current"
trocado=1
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
runuser -u gbenger -- "$release/backend/.venv/bin/python" "$release/scripts/servir_online.py" \
    --frontend "$release/frontend/dist" --dados "$live" --somente-preparar
systemctl start gbenger
curl -fsS --retry 60 --retry-connrefused --retry-all-errors --retry-delay 1 http://127.0.0.1:18777/api/v1/system/health |
    python3 -c 'import json, sys; assert json.load(sys.stdin)["situacao"] == "ok"'
[[ "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:18777/api/v1/projects)" == 401 ]]
[[ "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:18777/api/v1/assemblies/examples)" == 401 ]]
printf 'Versão ativa: %s (commit %s)\nDados anteriores: %s\n' "$release" "$(cat "$release/VERSAO")" "$backup/dados.tar.gz"
