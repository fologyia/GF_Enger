"""Contratos da bancada de ligações, bases e verificações da estrutura metálica."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.cargas import Tabela
from app.schemas.cenas import CenaParaVisualizar
from app.schemas.padrao_metalica import ResultadoPadrao
from app.schemas.projetos import ResumoDeDocumento

Ferramenta = Literal[
    "ligacoes_estruturais", "projeto_parafusos", "emenda_pilar", "ligacao_rigida", "nos_tubulares",
    "ligacao_contraventamento", "placa_de_base", "fadiga_estrutural", "incendio",
    "contraventamento_estrutura",
    "degrau_escada",
    "escada_marinheiro",
    "estruturas_aco",
    "forcas_localizadas",
    "monovia",
    "viga_mista",
    "aberturas_alma",
    "tercas",
]
TIPOS = {
    "contraventamento_estrutura": "steel_frame_bracing",
    "degrau_escada": "steel_grating_stair",
    "escada_marinheiro": "steel_fixed_ladder",
    "estruturas_aco": "steel_member",
    "forcas_localizadas": "steel_web_forces",
    "monovia": "steel_monorail",
    "viga_mista": "steel_composite",
    "aberturas_alma": "steel_web_openings",
    "tercas": "steel_purlins",
    "ligacoes_estruturais": "steel_connection",
    "projeto_parafusos": "steel_bolts",
    "emenda_pilar": "steel_splice",
    "ligacao_rigida": "steel_moment_joint",
    "nos_tubulares": "steel_tubular_joint",
    "ligacao_contraventamento": "steel_brace_joint",
    "placa_de_base": "steel_base_plate",
    "fadiga_estrutural": "steel_fatigue",
    "incendio": "steel_fire",
}
NOMES = {
    "steel_frame_bracing": "Contraventamento",
    "steel_grating_stair": "Escada em grade",
    "steel_fixed_ladder": "Escada marinheiro",
    "steel_member": "Barras, treliças e pórticos",
    "steel_web_forces": "Forças localizadas na alma",
    "steel_monorail": "Viga de monovia",
    "steel_composite": "Viga mista",
    "steel_web_openings": "Aberturas na alma",
    "steel_purlins": "Terças e travessas",
    "steel_connection": "Ligações estruturais",
    "steel_bolts": "Projeto de parafusos",
    "steel_splice": "Emenda de pilar",
    "steel_moment_joint": "Ligação rígida viga–pilar",
    "steel_tubular_joint": "Nós de treliça tubular",
    "steel_brace_joint": "Ligação de contraventamento",
    "steel_base_plate": "Placas de base",
    "steel_fatigue": "Fadiga da estrutura",
    "steel_fire": "Estrutura em incêndio",
}


class ModoDaVerificacao(BaseModel):
    modo: str
    titulo: str
    entrada: dict[str, Any]
    esquema: dict[str, Any]
    opcoes: dict[str, list[str]]
    predefinicoes: dict[str, dict[str, dict[str, Any]]] = Field(default_factory=dict)


class PedidoDaVerificacaoMetalica(BaseModel):
    modo: str = Field(min_length=1, max_length=80)
    entrada: dict[str, Any]


class ForcasParaChapaDeNo(BaseModel):
    direcao: str
    andar: int
    P_tracao_kN: float
    P_compressao_kN: float
    theta_graus: float
    criterio_anglo: bool


class DesenhoDaVerificacao(BaseModel):
    """Um desenho vetorial do núcleo: a tela o desenha e deixa editar as cotas nele."""

    titulo: str
    desenho: dict[str, Any]


class ResultadoDaVerificacaoMetalica(BaseModel):
    status: str
    resumo: str
    aproveitamento: float | str | None = None
    tabelas: list[Tabela] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)
    imagens: list[tuple[str, str]] = Field(default_factory=list)
    vistas: list[DesenhoDaVerificacao] = Field(default_factory=list)
    cena: CenaParaVisualizar | None = None
    desenhos: list[dict[str, Any]] = Field(default_factory=list)
    arquivos: list[str] = Field(default_factory=list)
    resultado_padrao: ResultadoPadrao | None = None
    indicadores: list[tuple[str, str]] = Field(default_factory=list)
    forcas_para_chapa: ForcasParaChapaDeNo | None = None
    cotas_do_esqueleto: list[float] = Field(default_factory=list)
    #: As linhas que o responsável técnico pode dispensar com justificativa (placa de base).
    dispensaveis: list[str] = Field(default_factory=list)


class Repasse(BaseModel):
    chave: str
    titulo: str
    campos: dict[str, Any]
    motivo: str = ""
    #: O que a tela mostra do repasse (os pés de uma placa padronizada, a família de combinações).
    detalhes: dict[str, Any] = Field(default_factory=dict)


class FontesDaVerificacaoMetalica(BaseModel):
    fontes: dict[str, int]
    repasses: list[Repasse]


class PedidoComFonte(PedidoDaVerificacaoMetalica):
    repasse: str = Field(default="", max_length=300)
    fontes: dict[str, int] = Field(default_factory=dict)


class GravacaoDaVerificacaoMetalica(PedidoComFonte):
    nome: str = Field(min_length=1, max_length=120, pattern=r"\S")
    versao: int = Field(default=0, ge=0)


class VerificacaoMetalicaGravada(BaseModel):
    documento: ResumoDeDocumento
    pedido: PedidoDaVerificacaoMetalica
    atual: bool
    repasse: str = ""


class TentativaDaBase(BaseModel):
    chumbador: str
    espessura_mm: float
    status: str
    aproveitamento: float | None = None
    pendencias: list[str] = Field(default_factory=list)


class BaseMaisLeve(BaseModel):
    """A busca da base mais leve que atende todas as combinações (e todos os pés da placa)."""

    encontrada: bool
    #: A base achada, em pt-BR (a tela compõe a frase dela com os campos abaixo).
    descricao: str = ""
    chumbador: str = ""
    comprimento_mm: float | None = None
    largura_mm: float | None = None
    espessura_mm: float | None = None
    #: Os campos da entrada para adotar a base achada (vazio quando é a atual ou não há).
    adotar: dict[str, Any] = Field(default_factory=dict)
    massa_kg: float | None = None
    massa_atual_kg: float | None = None
    aproveitamento: float | None = None
    tentativas: list[TentativaDaBase] = Field(default_factory=list)
