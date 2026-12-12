"""Contratos da Estrutura metálica: Vigas de piso (EM-001)."""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.projetos import ResumoDeDocumento

VIGA_DE_PISO = "floor_beam"
NOMES = {VIGA_DE_PISO: "Viga de piso"}

# Números sem valor finito viram texto ("∞"), como na tabela do original; o JSON não leva infinito.
Numero = float | str | None


class EntradaDaVigaDePiso(BaseModel):
    """Os campos da página Vigas de piso, como a pessoa os deixou (inclusive os escondidos).

    ``travada``, ``apoio_na_mesa`` e ``concentrada_kN`` decidem quais campos valem na conta, como
    os interruptores da página original.
    """

    model_config = ConfigDict(allow_inf_nan=False)

    perfil: str = Field(default="W 200 x 15,0", max_length=120)
    aco: str = Field(default="ASTM A572 Gr 50", max_length=60)
    tipo: str = Field(default="Viga de piso principal", max_length=60)
    vao_m: float = 4.0
    largura_influencia_m: float = 1.0
    travada: bool = False
    lb_m: float = 1.0
    pe_kN_m2: float = 0.45
    sc_kN_m2: float = 5.0
    linear_extra_kN_m: float = 0.0
    concentrada_kN: float = 0.0
    apoio_na_mesa: bool = False
    comprimento_apoio_mm: float = 100.0
    base_equipamento_mm: float = 150.0
    mesa_travada_contra_giro: bool = False
    anglo: bool = False
    norma: str = Field(default="NBR8800_2024", max_length=40)
    uso_vibracao: str = Field(default="Pessoas caminham (plataforma, passarela, escritório)", max_length=120)
    flecha_apoio_mm: float = 0.0


class LinhaDeVerificacao(BaseModel):
    nome: str
    solicitante: Numero
    resistente: Numero
    unidade: str
    referencia: str
    formula: str
    status: str
    aproveitamento: Numero
    tipo: str
    obrigatoria: bool


class PerfilMaisLeve(BaseModel):
    perfil: str
    massa_kg_m: float
    aproveitamento_maximo: float
    status: str


class ResultadoDaVigaDePiso(BaseModel):
    status: str
    aproveitamento_maximo: float
    peso_proprio_kN_m: float
    cargas_kN_m: dict[str, float]
    momento_sd_kNm: float
    momento_rd_kNm: float
    cortante_sd_kN: float
    cortante_rd_kN: float
    combinacao_momento: str
    combinacao_cortante: str
    cb: float
    lb_m: float
    flecha_mm: float
    vao_por_flecha: Numero
    flecha_sobrecarga_mm: float
    reacao_caracteristica_kN: float
    reacao_calculo_kN: float
    reacao_minima_ligacao_kN: float | None
    frequencia_Hz: Numero
    flecha_vibracao_mm: float
    frequencia_piso_Hz: Numero
    verificacoes: list[LinhaDeVerificacao]
    # As primitivas 2D do núcleo (``cena_3d.desenho_para_dicionario``): a tela as desenha em SVG e
    # o memorial, em PNG.
    desenho: dict[str, Any]
    mais_leve: PerfilMaisLeve | None


class PerfilDaLista(BaseModel):
    nome: str
    familia: str
    massa_kg_m: float


class NormaDeCalculo(BaseModel):
    valor: str
    rotulo: str


class UsoDoPiso(BaseModel):
    uso: str
    frequencia_minima_Hz: float
    flecha_maxima_mm: float | None
    item: str


class LegendaDaBase(BaseModel):
    """A base técnica do projeto, de onde vêm os valores iniciais (``legenda_da_base`` do original)."""

    versao: int
    cliente: str
    vento: str
    avisos: list[str]
    sobrecarga_kN_m2: float
    anglo: bool


class CatalogoDaVigaDePiso(BaseModel):
    perfis: list[PerfilDaLista]
    acos: list[str]
    tipos: list[str]
    normas: list[NormaDeCalculo]
    usos: list[UsoDoPiso]
    padrao: EntradaDaVigaDePiso


class ResumoDaVigaDePiso(BaseModel):
    perfil: str
    vao_m: float
    status: str
    aproveitamento_maximo: float


class VigaDePisoGravada(BaseModel):
    documento: ResumoDeDocumento
    entrada: EntradaDaVigaDePiso
    resumo: ResumoDaVigaDePiso
    registro_id: str | None = None


class VigasDePisoDoProjeto(BaseModel):
    vigas: list[VigaDePisoGravada]
    padrao: EntradaDaVigaDePiso
    base: LegendaDaBase | None


class GravacaoDaVigaDePiso(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    entrada: EntradaDaVigaDePiso
    versao: int = Field(default=0, ge=0)
