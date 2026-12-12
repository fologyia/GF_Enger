"""Contratos de catálogos, referências e ferramentas da biblioteca."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.projetos import PacoteDeProjeto, Projeto, ResumoDeDocumento


class Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


TipoCatalogo = Literal["profiles", "materials"]


class CampoCatalogo(BaseModel):
    id: str
    rotulo: str
    unidade: str = ""
    tipo: Literal["numero", "texto", "longo", "lista"] = "texto"
    obrigatorio: bool = False


class ItemCatalogo(BaseModel):
    nome: str
    grupo: str
    origem: str
    editavel: bool
    desenho: bool = False
    dados: dict[str, Any]


class CatalogoPublico(BaseModel):
    itens: list[ItemCatalogo]
    campos: list[CampoCatalogo]
    colisoes: dict[str, list[str]] = Field(default_factory=dict)
    criterios: list[str] = Field(default_factory=list)
    grupos: list[str]
    aplicacoes: list[str] = Field(default_factory=list)


class EdicaoCatalogo(Entrada):
    dados: dict[str, str | float | list[str]]


class LoteCatalogo(Entrada):
    origem: str = Field(min_length=1, max_length=250)
    tabela: str = Field(min_length=1, max_length=400000)


class ResultadoCatalogo(BaseModel):
    cadastrados: list[str]
    rejeitados: list[tuple[str, str]] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)


class PropriedadesDeMaterial(Entrada):
    Sut_MPa: float | None = None
    Sy_MPa: float | None = None
    E_GPa: float | None = None
    nu: float | None = None
    densidade_kg_m3: float | None = None
    temperatura_min_C: float | None = None
    temperatura_max_C: float | None = None


class DadosDeMaterial(Entrada):
    nome: str = Field(min_length=1, max_length=250)
    familia: str = ""
    condicao: str = ""
    forma_produto: str = ""
    propriedades: PropriedadesDeMaterial = Field(default_factory=PropriedadesDeMaterial)
    origem_tipo: str
    fonte: str = ""
    documento: str = ""
    edicao: str = ""
    pagina_clausula: str = ""
    lote: str = ""
    data_verificacao: str = ""
    responsavel_verificacao: str = ""
    aplicabilidade: str = ""
    observacoes: str = ""
    vinculacoes: list[str] = Field(default_factory=list, max_length=500)


class VersaoBiblioteca(Entrada):
    versao: int = Field(ge=0)


class EdicaoMaterial(VersaoBiblioteca):
    material: DadosDeMaterial


class MaterialDoProjeto(DadosDeMaterial):
    id: str
    origem_registro: str
    avaliacao: dict[str, Any]


class ComponenteDeMaterial(BaseModel):
    id: str
    nome: str


class MateriaisDoProjeto(BaseModel):
    documento: ResumoDeDocumento | None
    materiais: list[MaterialDoProjeto]
    referencia: list[dict[str, Any]]
    campos: list[CampoCatalogo]
    tipos_origem: list[str]
    componentes: list[ComponenteDeMaterial]


class CategoriaDeUnidade(BaseModel):
    id: str
    unidades: list[str]
    padrao: tuple[str, str]


class PedidoDeConversao(Entrada):
    categoria: str
    origem: str
    destino: str
    valor: float


class ConversaoDeUnidade(BaseModel):
    resultado: float
    equivalencias: list[tuple[str, float]]


class PedidoDeRoteiro(Entrada):
    objetivo: str
    dados_disponiveis: str
    componente: str | None = None
    valores: dict[str, float | str] = Field(default_factory=dict, max_length=24)


class NovoProjetoAssistido(PedidoDeRoteiro):
    nome: str = Field(min_length=1, max_length=200)
    descricao: str = Field(default="", max_length=6000)
    regime: str = Field(default="", max_length=200)
    conferidos: list[str] = Field(default_factory=list, max_length=30)


class RotaDoAssistente(BaseModel):
    chave: str
    titulo: str
    pagina: str
    entrada: str
    saida: str


class OpcoesDoAssistente(BaseModel):
    objetivos: list[str]
    dados_disponiveis: list[str]
    componentes: list[str]
    regimes: list[str]
    checklist: list[str]


class CampoDoAssistente(BaseModel):
    id: str
    rotulo: str
    categoria: str = ""
    unidade: str = ""
    padrao: str | float = 0
    opcoes: list[tuple[str, str]] = Field(default_factory=list)


class RoteiroDoAssistente(BaseModel):
    rota: RotaDoAssistente
    sequencia: list[RotaDoAssistente]
    campos: list[CampoDoAssistente]
    normalizados: dict[str, str | float]
    resumo: dict[str, str | float]


class ProjetoAssistido(BaseModel):
    projeto: Projeto
    roteiro: RoteiroDoAssistente


class ArquivoDeNorma(BaseModel):
    id: str
    nome: str
    tamanho_bytes: int
    norma_id: str | None
    codigo: str
    segmento: str
    paginas: int
    cobertura: float
    necessita_ocr: bool
    sha256: str


class ReferenciaNormativa(BaseModel):
    id: str
    codigo: str
    titulo: str
    segmento: str
    aplicacao: str
    quando_consultar: str
    pontos_chave: list[str]
    palavras_chave: list[str] = Field(default_factory=list)
    nota_edicao: str
    fonte_url: str
    modulos: list[str]


class BibliotecaNormativa(BaseModel):
    catalogo: list[ReferenciaNormativa]
    segmentos: list[str]
    arquivos: list[ArquivoDeNorma]
    duplicados: dict[str, list[str]]


class BuscaEmNormas(Entrada):
    consulta: str = Field(min_length=2, max_length=240)
    segmentos: list[str] = Field(default_factory=list, max_length=30)


class ResultadoDeBusca(BaseModel):
    arquivo_id: str
    nome: str
    norma_id: str | None
    codigo: str
    segmento: str
    pagina: int
    ocorrencias: int
    trecho: str


class VinculoNormativo(VersaoBiblioteca):
    norma_id: str


class ItemDeCarteira(Entrada):
    id_original: str = Field(pattern=r"^[0-9a-f]{32}$")
    pacote: PacoteDeProjeto


class BackupDeCarteira(Entrada):
    formato: Literal["gbenger-studio/carteira/v1"] = "gbenger-studio/carteira/v1"
    criado_em: datetime
    projetos: list[ItemDeCarteira] = Field(max_length=1000)


class ResultadoRestauracao(BaseModel):
    importados: list[str]
    ignorados: list[str]
    avisos: list[str]


class BackupLocal(BaseModel):
    id: str
    nome: str
    criado_em: datetime
    tamanho_bytes: int
