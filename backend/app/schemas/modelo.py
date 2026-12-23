"""Contratos do modelo importado e das consultas de engenharia."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.cargas import Resultado
from app.schemas.projetos import DocumentoRecente, ResumoDeDocumento
from app.schemas.tempo import Instante

TIPO_MODELO = "structural_model"
Consulta = Literal["esforcos_modelo", "reacoes_nas_bases", "nomes_das_barras", "colunas_do_modelo",
                   "sensores_do_modelo", "modelo_3d", "lista_de_material"]
Arquivo = Literal["solidworks", "robot", "sensores", "lista", "renomeacao"]
Origem = Literal["SolidWorks", "Robot"]
Eixo = Literal["Y", "Z"]

TIPOS_RESULTADO = {
    "esforcos_modelo": "model_forces", "reacoes_nas_bases": "model_reactions",
    "colunas_do_modelo": "model_columns", "sensores_do_modelo": "model_sensors",
    "modelo_3d": "model_view", "lista_de_material": "model_bom",
}
NOMES = {
    TIPO_MODELO: "Modelo estrutural",
    "model_forces": "Esforços do modelo", "model_reactions": "Reações nas bases",
    "model_columns": "Pilares do modelo", "model_sensors": "Sensores do modelo",
    "model_view": "Modelo em 3D", "model_bom": "Lista de material",
}


class CasoNoSolidWorks(BaseModel):
    codigo: str
    nome: str = ""
    no_plano: bool = False
    forcas: str = ""
    barras: int = 0
    reacoes: str = ""


class VistaModelo(BaseModel):
    documento: ResumoDeDocumento | None = None
    origem: Origem = "SolidWorks"
    eixo: Eixo = "Y"
    geometria: str = ""
    casos_solidworks: list[str] = Field(default_factory=list)
    barras_solidworks: int = 0
    robot: str = ""
    revisao_robot: str = ""
    barras_robot: int = 0
    casos_robot: int = 0
    codigos_robot: list[str] = Field(default_factory=list)
    casos_plano: list[str] = Field(default_factory=list)
    sensores: bool = False
    materiais: bool = False
    plano: bool = False
    #: O que a conferência do plano aponta antes de levar os casos ao SolidWorks.
    avisos_do_plano: list[str] = Field(default_factory=list)
    corpos: int = 0
    itens_da_lista: int = 0
    #: Cada caso do plano e o que já voltou do SolidWorks para ele.
    ensaios: list[CasoNoSolidWorks] = Field(default_factory=list)
    arquivos: dict[str, str] = Field(default_factory=dict)
    estados: list[str] = Field(default_factory=list)
    fontes: dict[str, int] = Field(default_factory=dict)
    resultados: dict[str, ResumoDeDocumento] = Field(default_factory=dict)
    desatualizados: list[str] = Field(default_factory=list)
    avisos: list[str] = Field(default_factory=list)


FaseDaSequencia = Literal["preparar", "cargas", "solidworks", "verificar", "memorial"]
EstadoDaEtapa = Literal["ok", "atencao", "erro", "pendente"]


class DetalheDaEtapa(BaseModel):
    """Um texto da etapa: a chave ``model.flow.<chave>`` do catálogo de idiomas e os valores dele."""

    chave: str
    valores: dict[str, str | int] = Field(default_factory=dict)


class FerramentaDaEtapa(BaseModel):
    modulo: str
    ferramenta: str
    #: Quantos documentos dela o projeto já tem.
    quantidade: int = 0


class EtapaDaSequencia(BaseModel):
    id: str
    fase: FaseDaSequencia
    modulo: str
    ferramenta: str
    estado: EstadoDaEtapa
    detalhes: list[DetalheDaEtapa] = Field(default_factory=list)
    #: Depende do projeto: não conta no andamento nem prende a sequência.
    opcional: bool = False
    desatualizada: bool = False
    #: As outras ferramentas da mesma etapa (as ligações, as verificações complementares).
    outras: list[FerramentaDaEtapa] = Field(default_factory=list)


class SequenciaDaEstrutura(BaseModel):
    origem: Origem
    etapas: list[EtapaDaSequencia]
    proxima: str
    concluidas: int
    total: int
    #: A verificação das barras, registrada, em dia e com todos os casos do plano; o uso é em fração.
    atende: bool | None = None
    uso: float | None = None


class EstruturaNaLista(BaseModel):
    """Um projeto na tela da área de estruturas metálicas."""

    projeto_id: str
    nome: str
    atualizado_em: Instante
    documentos: int
    #: A versão da foto; vazia enquanto não há estrutura para desenhar.
    foto: str
    #: Segue a sequência, da base técnica ao memorial; falso para quem só tem cálculos avulsos.
    na_sequencia: bool
    #: O último documento de estrutura que mudou.
    ultimo: DocumentoRecente | None


class ParametroDoTipo(BaseModel):
    """O que vale para todas as barras de um tipo, salvo o que a barra informar."""

    tipo: str = Field(max_length=40)
    aco: str = Field(default="", max_length=60)
    lx_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    ly_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    lb_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    cb: float = Field(default=1.0, ge=1.0, le=3.0, allow_inf_nan=False)
    b2: float = Field(default=1.0, ge=1.0, le=2.0, allow_inf_nan=False)


class Alteracao(BaseModel):
    versao: int = Field(ge=0)
    origem: Origem | None = None
    eixo: Eixo | None = None
    remover_caso: str | None = Field(default=None, max_length=160)
    nomes: dict[str, Any] | None = None
    itens: list[dict[str, Any]] | None = None
    membros: list[dict[str, Any]] | None = None
    ajustes_sensores: dict[str, Any] | None = None
    dados_robot: dict[str, Any] | None = None
    parametros: list[ParametroDoTipo] | None = Field(default=None, max_length=10)
    norma: str | None = Field(default=None, max_length=40)
    aplicar_sugestoes: bool | None = None
    acao_diagnostico: Literal["trocar_nomes", "bases_automaticas"] | None = None
    geometria_de: Literal["frame_loads", "open_wind", "load_plan"] | None = None


class Opcoes(BaseModel):
    estados: list[str] = Field(default_factory=list, max_length=10)
    caso: str = Field(default="", max_length=160)
    base_pilares: Literal["Rotulada (pino)", "Engastada"] = "Rotulada (pino)"
    recomendar: bool = True
    eixos: Literal["fundação", "modelo"] = "fundação"
    nivel: int | None = Field(default=None, ge=0)
    cor: Literal["tipo", "perfil", "normal", "utilizacao", "vento", "unica"] = "tipo"
    rotulos: bool = False
    cargas: bool = False
    reacoes: bool = True
    perfis: bool = True
    guardas: bool = True
    chapas: bool = True
    simplificar_escadas: bool = False
    grupos_ocultos: list[Literal["Pilar", "Viga", "Contraventamento"]] = Field(default_factory=list, max_length=3)
    barra: str = Field(default="", max_length=250)
    direcao_vento: Literal[0, 45, 90, 135, 180, 225, 270, 315] = 0
    azimute: float | None = Field(default=None, allow_inf_nan=False)
    elevacao: float | None = Field(default=None, allow_inf_nan=False)
    familia_servico: str = Field(default="", max_length=100)
    limite_horizontal: str = Field(default="", max_length=160)
    limite_vertical: str = Field(default="", max_length=160)


class ConsultaModelo(Resultado):
    tem_registro: bool = False


class SalvarConsulta(BaseModel):
    versao: int = Field(ge=0)
    fontes: dict[str, int]
    opcoes: Opcoes


class ConferenciaRobot(BaseModel):
    completa: bool
    decimal_virgula: bool
    tabelas: list[dict[str, Any]]
    alternativas: dict[str, list[str]]
    avisos: list[str]
    unidades: dict[str, list[str]]
