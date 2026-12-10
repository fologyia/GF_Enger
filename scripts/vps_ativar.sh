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
UV_PYTHON_INSTALL_DIR=/opt/gbenger/python uv sync --locked --no-dev --link-mode copy --python 3.12
chmod -R a+rX "$release"
# As figuras do núcleo (memorial, mapas, diagramas) escrevem acentos e letras gregas com uma fonte
# TrueType do sistema; sem nenhuma, o Pillow cai na embutida e "tração" sai "tra��o".
if ! dpkg -s fonts-dejavu-core >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends fonts-dejavu-core
fi
install -d -m 0700 "$backup"
printf '%s\n' "$previous" > "$backup/versao-anterior"
secret=$(mktemp /var/tmp/gbenger-deploy-password.XXXXXXXX)
parado=0
trocado=0
voltar() {
    status=$?
    rm -f -- "$secret"
    if [ "$status" -ne 0 ] && [ "$parado" -eq 1 ]; then
        echo "Falhou: voltando a versão anterior e os dados guardados." >&2
        systemctl stop gbenger || true
        if [ "$trocado" -eq 1 ]; then
            ln -sfn -- "$previous" "$next"
            mv -Tf -- "$next" "$current"
        fi
        rm -rf -- "$live"
        tar -xzf "$backup/dados.tar.gz" -C /var/lib
        systemctl start gbenger
    fi
}
trap voltar EXIT
cp /etc/gbenger/studio-password "$secret"
chown gbenger:gbenger "$secret"
systemctl stop gbenger
parado=1
tar -czf "$backup/dados.tar.gz" -C /var/lib gbenger
tar -tzf "$backup/dados.tar.gz" >/dev/null
ln -sfn -- "$release" "$next"
mv -Tf -- "$next" "$current"
trocado=1
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
runuser -u gbenger -- "$release/backend/.venv/bin/python" "$release/scripts/servir_online.py" \
    --frontend "$release/frontend/dist" --dados "$live" --senha-arquivo "$secret" --somente-preparar
systemctl start gbenger
gb_request() {
    printf 'user = "studio:%s"\n' "$(cat /etc/gbenger/studio-password)" |
        curl --config - -fsS --retry 15 --retry-connrefused --retry-delay 1 "$1"
}
gb_request http://127.0.0.1:18777/api/v1/system/health |
    python3 -c 'import json, sys; assert json.load(sys.stdin)["situacao"] == "ok"'
gb_request http://127.0.0.1:18777/api/v1/projects | python3 -c 'import json, sys; assert isinstance(json.load(sys.stdin), list)'
gb_request http://127.0.0.1:18777/api/v1/assemblies/examples | python3 -c 'import json, sys; assert json.load(sys.stdin)'
printf 'Versão ativa: %s (commit %s)\nDados anteriores: %s\n' "$release" "$(cat "$release/VERSAO")" "$backup/dados.tar.gz"
