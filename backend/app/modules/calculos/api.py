"""Cadernos de Cálculos: guardar, listar e abrir. A conta é do navegador."""

from fastapi import APIRouter, Response

from app.dependencias_de_conta import Configuracao, UsuarioAtual
from app.modules.calculos import armazem
from app.schemas import cadernos as s

router = APIRouter(prefix="/notebooks", tags=["cálculos"])


@router.get("")
def listar(conta: UsuarioAtual, config: Configuracao) -> list[s.CadernoNaLista]:
    """Os cadernos da conta, do último mexido para o primeiro."""
    return armazem.listar(config.data_dir, conta)


@router.post("", status_code=201)
def criar(pedido: s.NovoCaderno, conta: UsuarioAtual, config: Configuracao) -> s.Caderno:
    return armazem.criar(config.data_dir, conta, pedido)


@router.get("/{id_}")
def abrir(id_: str, conta: UsuarioAtual, config: Configuracao) -> s.Caderno:
    return armazem.obter(config.data_dir, conta, id_)


@router.put("/{id_}")
def salvar(id_: str, pedido: s.SalvarCaderno, conta: UsuarioAtual, config: Configuracao) -> s.CadernoNaLista:
    """Grava por cima da versão que a tela abriu. Se outra janela salvou antes, devolve 409."""
    return armazem.salvar(config.data_dir, conta, id_, pedido)


@router.patch("/{id_}")
def mudar(id_: str, pedido: s.MudarCaderno, conta: UsuarioAtual, config: Configuracao) -> s.CadernoNaLista:
    """Troca o nome ou a pasta."""
    return armazem.mudar(config.data_dir, conta, id_, pedido)


@router.delete("/{id_}", status_code=204)
def excluir(id_: str, conta: UsuarioAtual, config: Configuracao) -> Response:
    armazem.excluir(config.data_dir, conta, id_)
    return Response(status_code=204)


@router.post("/{id_}/restore")
def restaurar(id_: str, conta: UsuarioAtual, config: Configuracao) -> s.CadernoNaLista:
    """Desfaz a exclusão."""
    return armazem.restaurar(config.data_dir, conta, id_)
