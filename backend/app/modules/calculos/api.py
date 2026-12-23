"""Cadernos de Cálculos: guardar, listar e abrir. A conta é do navegador."""

from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile
from fastapi.concurrency import run_in_threadpool

from app.dependencias_de_conta import Configuracao, UsuarioAtual
from app.modules.calculos import armazem, excel, ler_excel
from app.schemas import cadernos as s

EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

router = APIRouter(prefix="/notebooks", tags=["cálculos"])


@router.get("")
def listar(conta: UsuarioAtual, config: Configuracao) -> list[s.CadernoNaLista]:
    """Os cadernos da conta, do último mexido para o primeiro."""
    return armazem.listar(config.data_dir, conta)


@router.post("", status_code=201)
def criar(pedido: s.NovoCaderno, conta: UsuarioAtual, config: Configuracao) -> s.Caderno:
    return armazem.criar(config.data_dir, conta, pedido)


@router.post("/excel", response_class=Response, responses={200: {"content": {EXCEL: {}}}})
def baixar_em_excel(planilha: s.PlanilhaDoCaderno, conta: UsuarioAtual) -> Response:
    """O caderno em .xlsx: as fórmulas que o navegador escreveu, com os valores já calculados."""
    return Response(excel.montar(planilha), media_type=EXCEL)


@router.post("/read-excel")
async def ler_do_excel(arquivo: Annotated[UploadFile, File()], conta: UsuarioAtual) -> s.PlanilhaLida:
    """Abre uma planilha e devolve as células, com valor, fórmula e formato. Nada é gravado."""
    dados = await arquivo.read(ler_excel.MAIOR_ARQUIVO + 1)
    return await run_in_threadpool(ler_excel.ler, arquivo.filename or "", dados)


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
