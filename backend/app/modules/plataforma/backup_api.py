"""Backup portátil da carteira e cópia física do SQLite na estação local."""

import re
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

from fastapi import APIRouter, Depends, Response
from fastapi.responses import FileResponse

from app.api.v1.projetos import listar_projetos
from app.dependencias_de_conta import Administrador, Configuracao, UsuarioAtual
from app.erros import FalhaDaApi
from app.models import tabelas as t
from app.modules import pacote, registros
from app.modules.liberacao import exigir_modulo
from app.repositories.banco import Banco
from app.schemas import bibliotecas as s
from app.schemas.projetos import SecaoNoPacote

router = APIRouter(tags=["backup da estação"], dependencies=[Depends(exigir_modulo("plataforma"))])


@router.get("/platform/backup/portfolio", response_model=s.BackupDeCarteira)
def exportar_carteira(response: Response, banco: Banco, conta: UsuarioAtual) -> s.BackupDeCarteira:
    agora = datetime.now(UTC)
    response.headers["Content-Disposition"] = f'attachment; filename="carteira-{agora.date()}.gbenger.json"'
    return s.BackupDeCarteira(criado_em=agora, projetos=[
        s.ItemDeCarteira(id_original=p.id, pacote=pacote.exportar(p, registros.listar(banco, p.id)))
        for p in listar_projetos(banco, conta)
    ])


@router.post("/platform/backup/portfolio/restore", response_model=s.ResultadoRestauracao)
def restaurar(backup: s.BackupDeCarteira, banco: Banco, conta: UsuarioAtual) -> s.ResultadoRestauracao:
    importados = []
    ignorados = []
    secoes: list[SecaoNoPacote] = []
    try:
        for item in backup.projetos:
            id_ = item.id_original
            existe = banco.get(t.Projeto, id_)
            if existe and existe.dono_id != conta.id and conta.papel != "admin":
                id_ = uuid5(NAMESPACE_URL, f"gbenger-backup:{conta.id}/{id_}").hex
                existe = banco.get(t.Projeto, id_)
            if existe:
                ignorados.append(item.pacote.projeto.nome)
                continue
            projeto = pacote.preparar_importacao(banco, item.pacote, dono_id=conta.id, projeto_id=id_)
            importados.append(projeto.nome)
            secoes.extend(item.pacote.secoes)
        banco.flush()
    except ValueError as erro:
        raise FalhaDaApi(422, "pacote_invalido", str(erro)) from erro
    avisos = pacote.devolver_secoes(secoes)
    banco.commit()
    return s.ResultadoRestauracao(importados=importados, ignorados=ignorados, avisos=avisos)


def _pasta_local(config: Configuracao) -> Path:
    if config.modo_de_acesso != "local" or config.database_url:
        raise FalhaDaApi(403, "backup_banco_local", "O backup do banco SQLite está disponível na estação local.")
    pasta = config.data_dir / "backups"
    pasta.mkdir(parents=True, exist_ok=True)
    return pasta


def _metadados(arquivo: Path) -> s.BackupLocal:
    estado = arquivo.stat()
    carimbo = datetime.fromtimestamp(estado.st_mtime, UTC)
    return s.BackupLocal(
        id=arquivo.stem, nome=f"studio-{carimbo:%Y%m%d-%H%M%S}.sqlite3",
        criado_em=carimbo, tamanho_bytes=estado.st_size,
    )


@router.get("/platform/backup/database", response_model=list[s.BackupLocal])
def listar_backups(config: Configuracao, conta: Administrador) -> list[s.BackupLocal]:
    return sorted(
        [_metadados(p) for p in _pasta_local(config).glob("*.sqlite3") if re.fullmatch(r"[0-9a-f]{32}", p.stem)],
        key=lambda x: x.criado_em, reverse=True,
    )


@router.post("/platform/backup/database", response_model=s.BackupLocal, status_code=201)
def criar_backup(config: Configuracao, conta: Administrador) -> s.BackupLocal:
    pasta = _pasta_local(config)
    id_ = uuid4().hex
    preparo = pasta / f"{id_}.tmp"
    destino = pasta / f"{id_}.sqlite3"
    origem = (config.data_dir / "studio.sqlite3").resolve().as_uri()
    try:
        with (
            closing(sqlite3.connect(f"{origem}?mode=ro", uri=True, timeout=15.)) as banco,
            closing(sqlite3.connect(preparo)) as copia,
        ):
            banco.backup(copia)
        preparo.rename(destino)
    except (OSError, sqlite3.Error) as erro:
        raise FalhaDaApi(500, "backup_banco_falhou", "Não foi possível concluir o backup do banco local.") from erro
    finally:
        preparo.unlink(missing_ok=True)
    return _metadados(destino)


@router.get("/platform/backup/database/{backup_id}", response_class=FileResponse,
            responses={200: {"content": {"application/vnd.sqlite3": {}}}})
def baixar_backup(backup_id: str, config: Configuracao, conta: Administrador) -> FileResponse:
    pasta = _pasta_local(config)
    if re.fullmatch(r"[0-9a-f]{32}", backup_id):
        arquivo = pasta / f"{backup_id}.sqlite3"
        if arquivo.is_file():
            return FileResponse(arquivo, filename=_metadados(arquivo).nome, media_type="application/vnd.sqlite3")
    raise FalhaDaApi(404, "backup_banco_ausente", "Backup local não encontrado.")
