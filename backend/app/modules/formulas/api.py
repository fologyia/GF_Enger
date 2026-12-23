"""Fórmulas de artigos: a leitura do que se digita ou cola, e a biblioteca delas."""

from fastapi import APIRouter

from app.calculo.formulas import montador
from app.calculo.formulas.artigos.arvore import ErroDeLeitura
from app.calculo.formulas.artigos.entrada import ler_colagem
from app.calculo.formulas.artigos.escrita import latex_da_formula, texto_da_formula
from app.calculo.formulas.artigos.faixa import Pedida
from app.calculo.formulas.artigos.leitor import ler_com_duvidas
from app.dependencias_de_conta import Configuracao, UsuarioAtual
from app.erros import FalhaDaApi
from app.modules.formulas import biblioteca as formulas_salvas
from app.modules.liberacao import Acesso, AcessoAosModulos
from app.schemas import formulas_de_artigos as s

router = APIRouter(prefix="/formulas/articles", tags=["fórmulas de artigos"])
#: O que cada área recebe: serve a quem tem o módulo da área, sem precisar do módulo Fórmulas.
router_publico = APIRouter(prefix="/formulas/received", tags=["fórmulas de artigos"])


def _titulos(acesso: AcessoAosModulos) -> dict[str, tuple[str, str]]:
    modulos = {m.id: (m.titulo.pt_br, m.titulo.en) for m in acesso.catalogo}
    return {
        formulas_salvas.MONTADOR: ("Montador de fórmulas", "Formula builder"),
        **{id_: modulos[id_] for id_ in formulas_salvas.MODULOS_QUE_RECEBEM if id_ in modulos},
        formulas_salvas.GERAL: ("Geral", "General"),
    }


def _pode_receber(acesso: AcessoAosModulos, area: str) -> None:
    """A área de um módulo abre para quem tem esse módulo; as outras, para quem tem as Fórmulas."""
    if area in formulas_salvas.MODULOS_QUE_RECEBEM and acesso.motivo(area) is None:
        return
    if area == formulas_salvas.MONTADOR and acesso.motivo("calculo") is None:
        return
    acesso.exigir("formulas")


@router_publico.get("")
def recebidas(conta: UsuarioAtual, config: Configuracao, acesso: Acesso, area: str = "geral") -> list[s.FormulaSalva]:
    """As fórmulas enviadas a uma área, de todas as partes, na última versão."""
    _pode_receber(acesso, area)
    return formulas_salvas.recebidas(config.data_dir, area, conta)


@router_publico.get("/{id_}")
def recebida(
    id_: str, conta: UsuarioAtual, config: Configuracao, acesso: Acesso, area: str = "geral",
) -> s.FormulaSalvaCompleta:
    """Uma fórmula enviada à área, com o desenho dela, para abrir numa folha do projeto."""
    _pode_receber(acesso, area)
    return formulas_salvas.obter(config.data_dir, id_, conta, area)


def _lida(texto: str, erro: str, digitada: bool) -> s.FormulaLida:
    if erro:
        return s.FormulaLida(texto=texto, erro=erro)
    try:
        formula, duvidas = ler_com_duvidas(texto)
    except ErroDeLeitura as falha:
        return s.FormulaLida(texto=texto, erro=str(falha))
    return s.FormulaLida(
        # A que veio de outro formato volta escrita como uma pessoa escreveria, sem parênteses a mais.
        texto=texto if digitada or duvidas else texto_da_formula(formula),
        latex=latex_da_formula(formula), nome=formula.nome, letras=list(formula.letras),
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
        "formato": colagem.formato, "formulas": [
            _lida(*x, digitada=colagem.formato == "texto") for x in colagem.formulas
        ],
    })


@router.post("/repeated-letters")
def letras_repetidas(pedido: s.PedidoDeRepetidas) -> list[str]:
    """As letras de uma fórmula salva que a montagem já usava: quem inseriu diz se são a mesma."""
    try:
        return montador.letras_repetidas(pedido.parte, pedido.estado, pedido.no)
    except (KeyError, TypeError, ValueError) as erro:
        raise FalhaDaApi(422, "montagem_invalida", "Esta montagem não pode ser lida.") from erro


def _escrito(valor: s.ValorDoCaso | None) -> tuple[float, str] | None:
    return None if valor is None else (valor.valor, valor.unidade)


@router.post("/range")
def testar_faixa(pedido: s.PedidoDeFaixaDoResultado) -> s.FaixaTestada:
    """Do resultado para as incógnitas: quanto cada uma pode valer, sozinha e em par."""
    try:
        return s.FaixaTestada.model_validate(montador.testar_faixa(
            pedido.parte, pedido.estado, pedido.no, _escrito(pedido.minimo), _escrito(pedido.maximo),
            [Pedida(x.nome, _escrito(x.de), _escrito(x.ate)) for x in pedido.incognitas], pedido.par,
        ))
    except montador.ErroDoMontador as erro:
        raise FalhaDaApi(422, "faixa_invalida", str(erro)) from erro


@router.post("/cases")
def casos(pedido: s.PedidoDeCasos) -> s.ResultadoDeCasos:
    """A folha calculada para vários valores: a tabela de casos e as curvas do gráfico."""
    try:
        return s.ResultadoDeCasos.model_validate(montador.calcular_casos(
            pedido.parte, pedido.estado,
            [{k: (v.valor, v.unidade) for k, v in caso.items()} for caso in pedido.casos],
        ))
    except montador.ErroDoMontador as erro:
        raise FalhaDaApi(422, "casos_invalidos", str(erro)) from erro


@router.get("/areas")
def areas(config: Configuracao, acesso: Acesso) -> list[s.AreaDeDestino]:
    """Para onde se pode mandar uma fórmula: as áreas do programa e as escritas à mão."""
    return formulas_salvas.areas(config.data_dir, _titulos(acesso))


@router.get("")
def listar(
    conta: UsuarioAtual, config: Configuracao, parte: s.ParteDoMontador = "solidos", all: bool = False,
) -> list[s.FormulaSalva]:
    """As fórmulas salvas da parte, na última versão. Com ``all``, as de todas, da última salva para a primeira."""
    if all:
        return formulas_salvas.todas(config.data_dir, conta)
    return formulas_salvas.listar(config.data_dir, parte, conta)


@router.post("", status_code=201)
def salvar(
    pedido: s.PedidoDeSalvamento, conta: UsuarioAtual, config: Configuracao, acesso: Acesso,
) -> s.FormulaSalva:
    """Guarda a folha identificada, com as áreas que a recebem. Assunto e subtítulo iguais viram versão nova."""
    titulos = {id_: pt for id_, (pt, _) in _titulos(acesso).items()}
    return formulas_salvas.salvar(config.data_dir, pedido, conta, titulos)


@router.get("/{id_}")
def obter(id_: str, conta: UsuarioAtual, config: Configuracao) -> s.FormulaSalvaCompleta:
    """A fórmula com o desenho dela, para abrir ou juntar numa folha."""
    return formulas_salvas.obter(config.data_dir, id_, conta)


@router.delete("/{id_}", status_code=204)
def apagar(id_: str, conta: UsuarioAtual, config: Configuracao) -> None:
    """Tira da biblioteca. Montagem que já usa a fórmula tem cópia própria."""
    formulas_salvas.apagar(config.data_dir, id_, conta)
