"""Contratos da carteira e dos dados técnicos do projeto."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.cenas import CenaParaVisualizar
from app.schemas.projetos import ResumoDeDocumento


class DadosValidados(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Cadastro(DadosValidados):
    codigo: str = ""
    processo: str = ""
    regime_operacao: str = ""
    cliente: str = ""
    unidade_industrial: str = ""
    area: str = ""
    tag_equipamento: str = ""
    tipo_projeto: str = ""
    objetivo: str = ""
    verificador: str = ""
    aprovador: str = ""
    base_projeto: dict[str, str] = Field(default_factory=dict)
    criterios_projeto: dict[str, Any] = Field(default_factory=dict)
    componentes: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    normas: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    documentos_entrada: list[dict[str, Any]] = Field(default_factory=list, max_length=500)
    configuracao_memorial: dict[str, Any] = Field(default_factory=dict)


class EdicaoCadastro(DadosValidados):
    versao: int = Field(ge=0)
    cadastro: Cadastro
    nome: str | None = Field(default=None, min_length=1, max_length=200)
    descricao: str | None = None
    responsavel: str | None = Field(default=None, max_length=200)
    motivo: str = Field(default="Cadastro do projeto", max_length=500)


class MudancaDeSituacao(DadosValidados):
    versao: int = Field(ge=0)
    destino: str
    motivo: str = Field(default="", max_length=500)


class Planejamento(DadosValidados):
    prioridade: str = "Média"
    inicio: str = ""
    prazo: str = ""
    horas_previstas: float | None = None
    progresso_manual: float | None = None
    disciplina: str = ""
    projetistas: str = ""


class EdicaoPlanejamento(DadosValidados):
    versao: int = Field(ge=0)
    planejamento: Planejamento


class Tarefa(DadosValidados):
    titulo: str = Field(min_length=1, max_length=200)
    descricao: str = ""
    responsavel: str = ""
    prioridade: str = "Média"
    status: str = "A fazer"
    inicio: str = ""
    prazo: str = ""
    horas_previstas: float | None = None
    horas_realizadas: float | None = None
    peso: float = 1
    entregavel_id: str = ""


class EdicaoTarefa(DadosValidados):
    versao: int = Field(ge=0)
    tarefa: Tarefa


class ItemChecklist(DadosValidados):
    item: str = Field(min_length=1, max_length=200)
    categoria: str = ""
    responsavel: str = ""
    status: str = "Aberto"
    prazo: str = ""
    observacao: str = ""


class EdicaoChecklist(DadosValidados):
    versao: int = Field(ge=0)
    item: ItemChecklist


class Versao(DadosValidados):
    versao: int = Field(ge=0)


class ModeloChecklist(Versao):
    modelo: str


class AchadoParaChecklist(Versao):
    chave: str


class RevisaoDoProjeto(Versao):
    motivo: str = Field(min_length=1, max_length=500)


class RestauracaoDoProjeto(RevisaoDoProjeto):
    numero: int = Field(ge=1)


class VentoDoProjeto(DadosValidados):
    v0_m_s: float = 35
    s1: float = 1
    categoria: str = "III"
    grupo_s3: str = "3"
    s3_cliente: float | None = None


class BaseDoProjeto(DadosValidados):
    cliente: Literal["nenhum", "anglo"]
    local: str = ""
    vento: VentoDoProjeto
    tipo_de_estrutura: str
    sobrecarga_local: str
    sobrecarga_kN_m2: float = Field(ge=0, le=10000)
    classe_de_agressividade: str
    vida_util_anos: float | None = Field(default=50, ge=1, le=500)
    observacoes: str = ""
    atualizado_em: str = ""


class EdicaoBase(Versao):
    base: BaseDoProjeto


class VibracaoAnglo(DadosValidados):
    ne_hz: float = Field(gt=0, le=100000)
    nm_hz: float = Field(gt=0, le=100000)
    rotacao_rpm: float | None = Field(default=None, gt=0, le=1000000)


class CurvaDeVento(DadosValidados):
    classe: str
    valores_kN_m2: list[float]


class VisaoDaBase(BaseModel):
    documento: ResumoDeDocumento | None
    base: BaseDoProjeto | None
    padroes: dict[str, BaseDoProjeto]
    opcoes: dict[str, list[str]]
    anglo: dict[str, Any]
    resumo: dict[str, Any] | None = None
    curvas: list[CurvaDeVento] = Field(default_factory=list)
    cena: CenaParaVisualizar | None = None


class Grandeza(DadosValidados):
    grandeza: str = ""
    valor: str = ""
    unidade: str = ""
    fonte: str = ""


class CapituloExterno(DadosValidados):
    modelo: str = "Personalizado"
    titulo: str = Field(min_length=1, max_length=200)
    peca: str = ""
    componente_id: str = ""
    resumo: str = ""
    metodo: str = ""
    premissas: str = ""
    equacoes: str = ""
    referencias: str = ""
    conclusao: str = ""
    responsavel: str = ""
    documento: str = ""
    preenchimento: Literal["A preencher", "Informado"] = "A preencher"
    resultado_tecnico: Literal["Pendente", "Atende", "Não atende", "Inconclusivo", "Atenção"] = "Pendente"
    entradas: list[Grandeza] = Field(default_factory=list, max_length=200)
    resultados: list[Grandeza] = Field(default_factory=list, max_length=200)


class EdicaoExterno(Versao):
    capitulo: CapituloExterno


class ExternoPublicado(BaseModel):
    documento: ResumoDeDocumento
    capitulo: CapituloExterno
    registro_id: str | None


class VisaoDosExternos(BaseModel):
    documentos: list[ExternoPublicado]
    modelos: dict[str, dict[str, list[Grandeza]]]
    escopo: list[dict[str, Any]]


class PainelDoProjeto(BaseModel):
    documento: ResumoDeDocumento | None
    cadastro: Cadastro
    planejamento: dict[str, Any]
    tarefas: list[dict[str, Any]]
    checklist: list[dict[str, Any]]
    resumo_checklist: dict[str, Any]
    modelos_checklist: list[dict[str, Any]]
    papeis: dict[str, str]
    situacao: str
    transicoes: list[dict[str, Any]]
    carteira: dict[str, Any]
    validacao: dict[str, Any]
    integridade: dict[str, Any]
    roteiro: dict[str, Any]
    proximos_passos: list[dict[str, Any]]


class Carteira(BaseModel):
    projetos: list[dict[str, Any]]
    indicadores: dict[str, int]
    agenda: list[dict[str, Any]]
    equipe: list[dict[str, Any]]
    recentes: list[ResumoDeDocumento]
    notificacoes: list[dict[str, Any]]


class OrigemDoVinculo(DadosValidados):
    tipo: Literal["documento", "registro"]
    id: str = Field(min_length=1, max_length=36)
    caminho: str = Field(min_length=1, max_length=240)


class GrandezaVinculada(DadosValidados):
    tipo: Literal["numero", "texto", "booleano"]
    dimensao: str = Field(min_length=1, max_length=64)
    unidade: str = Field(max_length=24)
    valor: bool | float | str


class Vinculo(DadosValidados):
    id: str
    destino: str
    entrada: str
    modo: Literal["dinamico", "fixado", "copia"]
    origem: OrigemDoVinculo | None
    revisao: int | None
    dado: GrandezaVinculada


class PedidoDeVinculo(Versao):
    destino: str = Field(min_length=1, max_length=32)
    entrada: str = Field(min_length=1, max_length=240)
    modo: Literal["dinamico", "fixado", "copia"]
    origem: OrigemDoVinculo
    revisao: int = Field(ge=1)


class CampoVinculavel(BaseModel):
    origem: OrigemDoVinculo
    revisao: int
    titulo: str
    dado: GrandezaVinculada


class EstadoDoVinculo(Vinculo):
    situacao: Literal["em_dia", "desatualizado", "quebrado", "ciclo", "fixado", "copia"]


class ExecucaoDeDocumentos(BaseModel):
    documento: ResumoDeDocumento | None
    vinculos: list[EstadoDoVinculo]
    fontes: list[CampoVinculavel]
    resultados: dict[str, dict[str, Any]]


class CriacaoDeVerificacao(Versao):
    nome: str = Field(min_length=1, max_length=200)
    altura_m: float = Field(gt=0, le=10000)
    pisos: int = Field(ge=1, le=1000)


class ExecucaoDeVerificacao(Versao):
    documento_id: str = Field(min_length=1, max_length=32)
