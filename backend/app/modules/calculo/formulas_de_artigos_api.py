"""Fórmulas de artigos: a leitura do que se digita ou cola, e a biblioteca delas."""

from fastapi import APIRouter

from app.calculo.formulas.artigos.arvore import ErroDeLeitura
from app.calculo.formulas.artigos.entrada import ler_colagem
from app.calculo.formulas.artigos.escrita import latex_da_formula
from app.calculo.formulas.artigos.leitor import ler_com_duvidas
from app.dependencias_de_conta import Configuracao, UsuarioAtual
from app.erros import FalhaDaApi
from app.modules.calculo import formulas_salvas
from app.schemas import formulas_de_artigos as s

router = APIRouter(prefix="/formulas/articles", tags=["fórmulas de artigos"])


def _lida(texto: str, erro: str) -> s.FormulaLida:
    if erro:
        return s.FormulaLida(texto=texto, erro=erro)
    try:
        formula, duvidas = ler_com_duvidas(texto)
    except ErroDeLeitura as falha:
        return s.FormulaLida(texto=texto, erro=str(falha))
    return s.FormulaLida(
        texto=texto, latex=latex_da_formula(formula), nome=formula.nome, letras=list(formula.letras),
        duvidas=[
            s.DuvidaDaLeitura(tipo=d.tipo, texto=d.texto, letra=d.letra or "", sugestao=d.sugestao or "")
            for d in duvidas
        ],
    )


@router.post("/read")
def ler(pedido: s.PedidoDeLeitura) -> s.LeituraDeFormulas:
    """Reconhece o formato e devolve cada fórmula pronta para a folha, ou por que não deu."""
    try:
        colagem = ler_colagem(pedido.colado)
    except ErroDeLeitura as erro:
        raise FalhaDaApi(422, "colagem_invalida", str(erro)) from erro
    return s.LeituraDeFormulas.model_validate({
        "formato": colagem.formato, "formulas": [_lida(*x) for x in colagem.formulas],
    })


@router.get("")
def listar(conta: UsuarioAtual, config: Configuracao, parte: s.ParteDoMontador = "solidos") -> list[s.FormulaSalva]:
    """As fórmulas salvas da parte, na última versão."""
    return formulas_salvas.listar(config.data_dir, parte, conta)


@router.post("", status_code=201)
def salvar(pedido: s.PedidoDeSalvamento, conta: UsuarioAtual, config: Configuracao) -> s.FormulaSalva:
    """Guarda a folha identificada. Assunto e subtítulo iguais viram versão nova."""
    return formulas_salvas.salvar(config.data_dir, pedido, conta)


@router.get("/{id_}")
def obter(id_: str, conta: UsuarioAtual, config: Configuracao) -> s.FormulaSalvaCompleta:
    """A fórmula com o desenho dela, para abrir ou juntar numa folha."""
    return formulas_salvas.obter(config.data_dir, id_, conta)


@router.delete("/{id_}", status_code=204)
def apagar(id_: str, conta: UsuarioAtual, config: Configuracao) -> None:
    """Tira da biblioteca. Montagem que já usa a fórmula tem cópia própria."""
    formulas_salvas.apagar(config.data_dir, id_, conta)
